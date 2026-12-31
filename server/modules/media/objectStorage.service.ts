import { createHash, createHmac } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, withTransaction } from '../../db/client.ts';

export type StorageProviderId = 'backblaze_b2' | 'cloudflare_r2';
export type StoredAssetProvider = StorageProviderId | 'local_ephemeral';

export type MediaVisibility = 'public' | 'private';

export interface StorageRuntimeSettings {
  activeProvider: StorageProviderId;
  b2Enabled: boolean;
  r2Enabled: boolean;
  autoFailoverEnabled: boolean;
  zeroBase64InSupabase: boolean;
  bucketPrivateMode: boolean;
  updatedAt: string | null;
}

export interface BackblazeConfigStatus {
  configured: boolean;
  enabled: boolean;
  bucketName: string | null;
  endpointHost: string | null;
  region: string | null;
  publicUrl: string | null;
  bucketPrivateMode: boolean;
  provider: 'backblaze_b2';
}

export interface CloudflareR2ConfigStatus {
  configured: boolean;
  enabled: boolean;
  bucketName: string | null;
  accountId: string | null;
  publicUrl: string | null;
  bucketPrivateMode: boolean;
  provider: 'cloudflare_r2';
}

export interface DualStorageOverview {
  settings: StorageRuntimeSettings;
  backblaze: BackblazeConfigStatus;
  cloudflare: CloudflareR2ConfigStatus;
  effectiveUploadProvider: StoredAssetProvider;
  stats: {
    mediaAssetsTotal: number;
    mediaAssetsBackblaze: number;
    mediaAssetsCloudflare: number;
    mediaAssetsLocalEphemeral: number;
    mediaAssetsPublicCount: number;
    mediaAssetsPrivateCount: number;
    mediaAssetsWithBase64: number;
    mediaAssetsBytesBackblaze: number;
    mediaAssetsBytesCloudflare: number;
    studioAssetsWithBlobs: number;
    studioAudioWithBlobs: number;
    trackingLinksWithQrBlob: number;
  };
}

interface S3TargetCredentials {
  provider: StorageProviderId;
  host: string;
  region: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicUrl: string | null;
  cdnProxyUrl: string | null;
  accountId?: string;
}

export const STORAGE_SETTING_KEYS = {
  ACTIVE_PROVIDER: 'media_storage_active_provider',
  B2_ENABLED: 'media_storage_b2_enabled',
  R2_ENABLED: 'media_storage_r2_enabled',
  AUTO_FAILOVER: 'media_storage_auto_failover',
  ZERO_BASE64_SUPABASE: 'media_storage_zero_base64_supabase',
  BUCKET_PRIVATE_MODE: 'media_storage_bucket_private',
} as const;

function getLocalBlobRoot(): string {
  const dbDir = process.env.WHATSADS_DB_PATH
    ? path.dirname(path.resolve(process.env.WHATSADS_DB_PATH))
    : path.resolve(process.cwd(), 'data');
  const root = path.resolve(dbDir, 'local_media_blobs');
  if (!fs.existsSync(root)) {
    fs.mkdirSync(root, { recursive: true });
  }
  return root;
}

function resolveLocalBlobPath(rawKey: string): string | null {
  const root = getLocalBlobRoot();
  const segments = String(rawKey || '')
    .split('/')
    .map((s) => s.replace(/[^a-zA-Z0-9._-]/g, '_'))
    .filter((s) => Boolean(s) && s !== '.' && s !== '..');
  if (segments.length === 0) return null;
  const resolved = path.resolve(root, ...segments);
  if (!resolved.startsWith(root + path.sep)) {
    return null;
  }
  return resolved;
}

export function writeLocalEphemeralBlob(key: string, _buffer: Buffer): boolean {
  console.warn(
    `[WhatsAds Storage] Stockage local strictement désactivé — écriture refusée pour ${key}. Backblaze B2 requis.`
  );
  return false;
}

export function readLocalEphemeralBlob(key: string): Buffer | null {
  try {
    const filePath = resolveLocalBlobPath(key);
    if (!filePath || !fs.existsSync(filePath)) return null;
    return fs.readFileSync(filePath);
  } catch {
    return null;
  }
}

export function deleteLocalEphemeralBlob(key: string): boolean {
  try {
    const filePath = resolveLocalBlobPath(key);
    if (!filePath || !fs.existsSync(filePath)) return false;
    fs.unlinkSync(filePath);
    return true;
  } catch {
    return false;
  }
}

function isPublicSafeHost(hostname: string): boolean {
  const h = String(hostname || '').trim().toLowerCase();
  if (!h || h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) {
    return false;
  }
  if (h === '::1' || h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80')) {
    return false;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (ipv4Match) {
    const a = Number(ipv4Match[1]);
    const b = Number(ipv4Match[2]);
    if (a === 127 || a === 10 || a === 0) return false;
    if (a === 169 && b === 254) return false;
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && b === 168) return false;
    if (a >= 224) return false;
  }
  return /^[a-z0-9.-]{3,253}$/.test(h) && h.includes('.');
}

function sanitizeHttpsPublicUrl(rawUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:' || !isPublicSafeHost(parsed.hostname)) {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

function sanitizeB2Credentials(): S3TargetCredentials | null {
  const rawEndpoint = (process.env.B2_ENDPOINT || '').trim();
  const bucketName = (process.env.B2_BUCKET_NAME || '').trim();
  const accessKeyId = (process.env.B2_KEY_ID || process.env.B2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = (process.env.B2_APPLICATION_KEY || process.env.B2_SECRET_ACCESS_KEY || '').trim();
  const rawPublicUrl = (process.env.B2_PUBLIC_URL || '').trim();
  const rawCdnProxyUrl = (process.env.B2_CDN_PROXY_URL || '').trim();
  const explicitRegion = (process.env.B2_REGION || '').trim();

  if (!bucketName || !accessKeyId || !secretAccessKey || (!rawEndpoint && !explicitRegion)) {
    return null;
  }
  if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucketName)) {
    return null;
  }

  let host = '';
  if (rawEndpoint) {
    try {
      const urlObj = new URL(rawEndpoint.startsWith('http') ? rawEndpoint : `https://${rawEndpoint}`);
      if (urlObj.protocol !== 'https:' || !isPublicSafeHost(urlObj.hostname)) {
        return null;
      }
      host = urlObj.hostname.toLowerCase();
    } catch {
      return null;
    }
  } else if (/^[a-z0-9-]{3,32}$/i.test(explicitRegion)) {
    host = `s3.${explicitRegion.toLowerCase()}.backblazeb2.com`;
  } else {
    return null;
  }

  const parsedRegionMatch = /^s3\.([a-z0-9-]+)\.backblazeb2\.com$/i.exec(host);
  const region =
    (explicitRegion && /^[a-z0-9-]{2,32}$/i.test(explicitRegion) ? explicitRegion.toLowerCase() : '') ||
    parsedRegionMatch?.[1]?.toLowerCase() ||
    'us-west-004';

  return {
    provider: 'backblaze_b2',
    host,
    region,
    bucketName,
    accessKeyId,
    secretAccessKey,
    publicUrl: sanitizeHttpsPublicUrl(rawPublicUrl),
    cdnProxyUrl: sanitizeHttpsPublicUrl(rawCdnProxyUrl),
  };
}

function sanitizeR2Credentials(): S3TargetCredentials | null {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || '';
  const bucketName = process.env.CLOUDFLARE_R2_BUCKET_NAME?.trim() || '';
  const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY?.trim() || '';
  const rawPublicUrl = process.env.CLOUDFLARE_R2_PUBLIC_URL?.trim() || '';
  const rawCdnProxyUrl = process.env.CLOUDFLARE_R2_CDN_PROXY_URL?.trim() || '';

  if (!accountId || !bucketName || !accessKeyId || !secretAccessKey) {
    return null;
  }

  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(accountId) || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucketName)) {
    return null;
  }

  return {
    provider: 'cloudflare_r2',
    host: `${accountId}.r2.cloudflarestorage.com`,
    region: 'auto',
    bucketName,
    accessKeyId,
    secretAccessKey,
    publicUrl: sanitizeHttpsPublicUrl(rawPublicUrl),
    cdnProxyUrl: sanitizeHttpsPublicUrl(rawCdnProxyUrl),
    accountId,
  };
}

export function resolveStorageKeyVisibility(input: {
  public_id?: string | null;
  resource_type?: string | null;
}): MediaVisibility {
  const key = String(input.public_id || '').trim().toLowerCase();
  const rType = String(input.resource_type || '').trim().toLowerCase();
  if (
    rType === 'document' ||
    key.startsWith('whatsads/proofs/') ||
    key.startsWith('whatsads/docs/') ||
    key.startsWith('whatsads/private/') ||
    key.startsWith('whatsads/kyc/') ||
    key.includes('/proofs/') ||
    key.includes('/docs/') ||
    key.includes('/private/') ||
    key.includes('/kyc/')
  ) {
    return 'private';
  }
  return 'public';
}

function resolveDirectPublicUrlForKey(
  creds: S3TargetCredentials,
  rawKey: string,
  settings: StorageRuntimeSettings
): string | null {
  // Never issue direct bucket/CDN URLs for private assets (proofs, KYC, docs, private files)
  if (resolveStorageKeyVisibility({ public_id: rawKey }) === 'private') {
    return null;
  }
  const safeKey = encodeObjectKey(rawKey);
  if (!safeKey) return null;

  // If a dedicated Cloudflare Worker / CDN proxy signing URL is configured, it works even on a private bucket
  if (creds.cdnProxyUrl) {
    return `${creds.cdnProxyUrl}/${safeKey}`;
  }
  // If the bucket itself is private (default for security), suppress direct raw bucket URLs (they would 401/403)
  if (settings.bucketPrivateMode) {
    return null;
  }
  return creds.publicUrl ? `${creds.publicUrl}/${safeKey}` : null;
}

export function getStorageRuntimeSettings(): StorageRuntimeSettings {
  const defaultBucketPrivate = process.env.B2_BUCKET_VISIBILITY?.trim().toLowerCase() === 'public' ? false : true;
  const defaults: StorageRuntimeSettings = {
    activeProvider: 'backblaze_b2',
    b2Enabled: true,
    r2Enabled: false,
    autoFailoverEnabled: false,
    zeroBase64InSupabase: true,
    bucketPrivateMode: defaultBucketPrivate,
    updatedAt: null,
  };

  try {
    const db = getDb();
    const keys = Object.values(STORAGE_SETTING_KEYS);
    const placeholders = keys.map(() => '?').join(', ');
    const rows = db
      .prepare(`SELECT key, value, updated_at FROM system_settings WHERE key IN (${placeholders})`)
      .all(...keys) as Array<{ key: string; value: string; updated_at: string }>;

    const map = new Map<string, string>();
    let latestUpdated: string | null = null;
    for (const row of rows) {
      map.set(row.key, String(row.value));
      if (!latestUpdated || String(row.updated_at) > latestUpdated) {
        latestUpdated = String(row.updated_at);
      }
    }

    const activeRaw = map.get(STORAGE_SETTING_KEYS.ACTIVE_PROVIDER);
    const activeProvider: StorageProviderId =
      activeRaw === 'cloudflare_r2' ? 'cloudflare_r2' : 'backblaze_b2';

    const parseBool = (key: string, fallback: boolean): boolean => {
      const v = map.get(key);
      if (v === undefined) return fallback;
      return v === '1' || v === 'true';
    };

    const defaultBucketPrivate = process.env.B2_BUCKET_VISIBILITY?.trim().toLowerCase() === 'public' ? false : true;

    return {
      activeProvider,
      b2Enabled: parseBool(STORAGE_SETTING_KEYS.B2_ENABLED, true),
      r2Enabled: parseBool(STORAGE_SETTING_KEYS.R2_ENABLED, false),
      autoFailoverEnabled: parseBool(STORAGE_SETTING_KEYS.AUTO_FAILOVER, false),
      zeroBase64InSupabase: parseBool(STORAGE_SETTING_KEYS.ZERO_BASE64_SUPABASE, true),
      bucketPrivateMode: parseBool(STORAGE_SETTING_KEYS.BUCKET_PRIVATE_MODE, defaultBucketPrivate),
      updatedAt: latestUpdated,
    };
  } catch {
    return defaults;
  }
}

export function updateStorageRuntimeSettings(
  patch: Partial<Omit<StorageRuntimeSettings, 'updatedAt'>>
): StorageRuntimeSettings {
  const current = getStorageRuntimeSettings();
  const next: StorageRuntimeSettings = {
    activeProvider:
      patch.activeProvider === 'cloudflare_r2' || patch.activeProvider === 'backblaze_b2'
        ? patch.activeProvider
        : current.activeProvider,
    b2Enabled: typeof patch.b2Enabled === 'boolean' ? patch.b2Enabled : current.b2Enabled,
    r2Enabled: typeof patch.r2Enabled === 'boolean' ? patch.r2Enabled : current.r2Enabled,
    autoFailoverEnabled:
      typeof patch.autoFailoverEnabled === 'boolean' ? patch.autoFailoverEnabled : current.autoFailoverEnabled,
    zeroBase64InSupabase:
      typeof patch.zeroBase64InSupabase === 'boolean'
        ? patch.zeroBase64InSupabase
        : current.zeroBase64InSupabase,
    bucketPrivateMode:
      typeof patch.bucketPrivateMode === 'boolean' ? patch.bucketPrivateMode : current.bucketPrivateMode,
    updatedAt: new Date().toISOString(),
  };

  const db = getDb();
  const now = next.updatedAt!;
  const entries: Array<[string, string]> = [
    [STORAGE_SETTING_KEYS.ACTIVE_PROVIDER, next.activeProvider],
    [STORAGE_SETTING_KEYS.B2_ENABLED, next.b2Enabled ? '1' : '0'],
    [STORAGE_SETTING_KEYS.R2_ENABLED, next.r2Enabled ? '1' : '0'],
    [STORAGE_SETTING_KEYS.AUTO_FAILOVER, next.autoFailoverEnabled ? '1' : '0'],
    [STORAGE_SETTING_KEYS.ZERO_BASE64_SUPABASE, next.zeroBase64InSupabase ? '1' : '0'],
    [STORAGE_SETTING_KEYS.BUCKET_PRIVATE_MODE, next.bucketPrivateMode ? '1' : '0'],
  ];

  withTransaction((txDb) => {
    const stmt = txDb.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `);
    for (const [k, v] of entries) {
      stmt.run(k, v, now);
    }
  });

  // Return refreshed snapshot from DB
  void db;
  return getStorageRuntimeSettings();
}

export function getBackblazeStorageStatus(): BackblazeConfigStatus {
  const creds = sanitizeB2Credentials();
  const settings = getStorageRuntimeSettings();
  const rawEndpoint = (process.env.B2_ENDPOINT || '').trim() || null;
  const rawBucket = (process.env.B2_BUCKET_NAME || '').trim() || null;
  const rawRegion = (process.env.B2_REGION || '').trim() || null;
  const rawPublicUrl = (process.env.B2_PUBLIC_URL || '').trim() || null;

  return {
    configured: Boolean(creds),
    enabled: settings.b2Enabled,
    bucketName: creds?.bucketName || rawBucket,
    endpointHost: creds?.host || rawEndpoint,
    region: creds?.region || rawRegion,
    publicUrl: creds?.cdnProxyUrl || (settings.bucketPrivateMode ? null : creds?.publicUrl || rawPublicUrl),
    bucketPrivateMode: settings.bucketPrivateMode,
    provider: 'backblaze_b2',
  };
}

export function getCloudflareR2StorageStatus(): CloudflareR2ConfigStatus {
  const creds = sanitizeR2Credentials();
  const settings = getStorageRuntimeSettings();
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || null;
  const bucketName = process.env.CLOUDFLARE_R2_BUCKET_NAME?.trim() || null;
  const rawPublicUrl = process.env.CLOUDFLARE_R2_PUBLIC_URL?.trim() || null;

  return {
    configured: Boolean(creds),
    enabled: settings.r2Enabled,
    bucketName: creds?.bucketName || bucketName,
    accountId: creds?.accountId || accountId,
    publicUrl: creds?.cdnProxyUrl || (settings.bucketPrivateMode ? null : creds?.publicUrl || rawPublicUrl),
    bucketPrivateMode: settings.bucketPrivateMode,
    provider: 'cloudflare_r2',
  };
}

function getProviderCredentials(provider: StorageProviderId): S3TargetCredentials | null {
  return provider === 'backblaze_b2' ? sanitizeB2Credentials() : sanitizeR2Credentials();
}

function isProviderUsable(provider: StorageProviderId, settings: StorageRuntimeSettings): boolean {
  const creds = getProviderCredentials(provider);
  if (!creds) return false;
  return provider === 'backblaze_b2' ? settings.b2Enabled : settings.r2Enabled;
}

export function resolveEffectiveUploadProvider(preferred?: StorageProviderId): StorageProviderId | null {
  const settings = getStorageRuntimeSettings();
  if (preferred && isProviderUsable(preferred, settings)) {
    return preferred;
  }
  if (isProviderUsable(settings.activeProvider, settings)) {
    return settings.activeProvider;
  }
  if (settings.autoFailoverEnabled) {
    const secondary: StorageProviderId =
      settings.activeProvider === 'backblaze_b2' ? 'cloudflare_r2' : 'backblaze_b2';
    if (isProviderUsable(secondary, settings)) {
      return secondary;
    }
  }
  return null;
}

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function encodeObjectKey(rawKey: string): string {
  return rawKey
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function buildSigV4SigningKey(secretAccessKey: string, dateStamp: string, region: string, service = 's3'): Buffer {
  const kDate = hmacSha256(`AWS4${secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  return hmacSha256(kService, 'aws4_request');
}

function formatAmzDates(date = new Date()): { amzDate: string; dateStamp: string } {
  const iso = date.toISOString().replace(/[:-]|\.\d{3}/g, '');
  return {
    amzDate: iso,
    dateStamp: iso.slice(0, 8),
  };
}

export function signObjectUploadUrl(params: {
  key: string;
  contentType?: string;
  expiresInSec?: number;
  preferredProvider?: StorageProviderId;
}): {
  configured: boolean;
  provider: StorageProviderId | 'local_ephemeral';
  bucketName?: string;
  key?: string;
  uploadUrl?: string;
  publicUrl?: string | null;
  expiresInSec?: number;
} {
  const targetProvider = resolveEffectiveUploadProvider(params.preferredProvider);
  if (!targetProvider) {
    return { configured: false, provider: getStorageRuntimeSettings().activeProvider };
  }
  const creds = getProviderCredentials(targetProvider);
  if (!creds) {
    return { configured: false, provider: targetProvider };
  }

  const safeKey = encodeObjectKey(params.key);
  const canonicalUri = `/${creds.bucketName}/${safeKey}`;
  const expires = Math.max(60, Math.min(3600, Math.round(params.expiresInSec || 900)));
  const { amzDate, dateStamp } = formatAmzDates();
  const credentialScope = `${dateStamp}/${creds.region}/s3/aws4_request`;

  const queryParams: Array<[string, string]> = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
    ['X-Amz-Credential', `${creds.accessKeyId}/${credentialScope}`],
    ['X-Amz-Date', amzDate],
    ['X-Amz-Expires', String(expires)],
    ['X-Amz-SignedHeaders', 'host'],
  ];
  queryParams.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));

  const canonicalQueryString = queryParams
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

  const canonicalHeaders = `host:${creds.host}\n`;
  const canonicalRequest = [
    'PUT',
    canonicalUri,
    canonicalQueryString,
    canonicalHeaders,
    'host',
    'UNSIGNED-PAYLOAD',
  ].join('\n');

  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = buildSigV4SigningKey(creds.secretAccessKey, dateStamp, creds.region);
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  const uploadUrl = `https://${creds.host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;

  const settings = getStorageRuntimeSettings();
  return {
    configured: true,
    provider: targetProvider,
    bucketName: creds.bucketName,
    key: params.key,
    uploadUrl,
    publicUrl: resolveDirectPublicUrlForKey(creds, params.key, settings),
    expiresInSec: expires,
  };
}

async function putObjectToS3(
  creds: S3TargetCredentials,
  key: string,
  buffer: Buffer,
  contentType: string
): Promise<{ publicUrl: string | null }> {
  const safeKey = encodeObjectKey(key);
  const canonicalUri = `/${creds.bucketName}/${safeKey}`;
  const { amzDate, dateStamp } = formatAmzDates();
  const payloadHash = sha256Hex(buffer);
  const credentialScope = `${dateStamp}/${creds.region}/s3/aws4_request`;

  const canonicalHeaders =
    `content-type:${contentType}\n` +
    `host:${creds.host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = ['PUT', canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = buildSigV4SigningKey(creds.secretAccessKey, dateStamp, creds.region);
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const timeoutMs = buffer.byteLength > 2 * 1024 * 1024 ? 20_000 : 10_000;
  const response = await fetch(`https://${creds.host}${canonicalUri}`, {
    method: 'PUT',
    headers: {
      'Content-Type': contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
    body: new Uint8Array(buffer),
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    const label = creds.provider === 'backblaze_b2' ? 'Backblaze B2' : 'Cloudflare R2';
    throw new Error(`Échec de l’envoi vers ${label} (${response.status}).`);
  }

  return {
    publicUrl: resolveDirectPublicUrlForKey(creds, key, getStorageRuntimeSettings()),
  };
}

async function getObjectStreamFromS3(
  creds: S3TargetCredentials,
  key: string,
  rangeHeader?: string
): Promise<{
  status: number;
  body: ReadableStream<Uint8Array>;
  contentType: string;
  contentLength: string | null;
  contentRange: string | null;
} | null> {
  const safeKey = encodeObjectKey(key);
  if (!safeKey) return null;

  const cleanRange =
    typeof rangeHeader === 'string' && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())
      ? rangeHeader.trim()
      : undefined;

  const canonicalUri = `/${creds.bucketName}/${safeKey}`;
  const { amzDate, dateStamp } = formatAmzDates();
  const payloadHash = sha256Hex('');
  const credentialScope = `${dateStamp}/${creds.region}/s3/aws4_request`;

  const canonicalHeaders =
    `host:${creds.host}\n` +
    (cleanRange ? `range:${cleanRange}\n` : '') +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = cleanRange
    ? 'host;range;x-amz-content-sha256;x-amz-date'
    : 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = ['GET', canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = buildSigV4SigningKey(creds.secretAccessKey, dateStamp, creds.region);
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  try {
    const reqHeaders: Record<string, string> = {
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    };
    if (cleanRange) {
      reqHeaders['Range'] = cleanRange;
    }
    const response = await fetch(`https://${creds.host}${canonicalUri}`, {
      method: 'GET',
      headers: reqHeaders,
      signal: AbortSignal.timeout(30_000),
    });
    if ((!response.ok && response.status !== 206) || !response.body) return null;
    return {
      status: response.status,
      body: response.body,
      contentType: response.headers.get('content-type') || 'application/octet-stream',
      contentLength: response.headers.get('content-length'),
      contentRange: response.headers.get('content-range'),
    };
  } catch {
    return null;
  }
}

async function getObjectFromS3(
  creds: S3TargetCredentials,
  key: string
): Promise<{ buffer: Buffer; contentType: string } | null> {
  const safeKey = encodeObjectKey(key);
  if (!safeKey) return null;

  const canonicalUri = `/${creds.bucketName}/${safeKey}`;
  const { amzDate, dateStamp } = formatAmzDates();
  const payloadHash = sha256Hex('');
  const credentialScope = `${dateStamp}/${creds.region}/s3/aws4_request`;

  const canonicalHeaders =
    `host:${creds.host}\n` + `x-amz-content-sha256:${payloadHash}\n` + `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = ['GET', canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = buildSigV4SigningKey(creds.secretAccessKey, dateStamp, creds.region);
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  try {
    const response = await fetch(`https://${creds.host}${canonicalUri}`, {
      method: 'GET',
      headers: {
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
        Authorization: authorization,
      },
      signal: AbortSignal.timeout(12_000),
    });
    if (!response.ok) return null;
    const arr = await response.arrayBuffer();
    return {
      buffer: Buffer.from(arr),
      contentType: response.headers.get('content-type') || 'application/octet-stream',
    };
  } catch {
    return null;
  }
}

async function headObjectOnS3(creds: S3TargetCredentials, key: string): Promise<boolean> {
  const safeKey = encodeObjectKey(key);
  if (!safeKey) return false;

  const canonicalUri = `/${creds.bucketName}/${safeKey}`;
  const { amzDate, dateStamp } = formatAmzDates();
  const payloadHash = sha256Hex('');
  const credentialScope = `${dateStamp}/${creds.region}/s3/aws4_request`;

  const canonicalHeaders =
    `host:${creds.host}\n` + `x-amz-content-sha256:${payloadHash}\n` + `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = ['HEAD', canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = buildSigV4SigningKey(creds.secretAccessKey, dateStamp, creds.region);
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  try {
    const response = await fetch(`https://${creds.host}${canonicalUri}`, {
      method: 'HEAD',
      headers: {
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
        Authorization: authorization,
      },
      signal: AbortSignal.timeout(6000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

async function deleteObjectFromS3(creds: S3TargetCredentials, key: string): Promise<boolean> {
  const safeKey = encodeObjectKey(key);
  if (!safeKey) return false;

  const canonicalUri = `/${creds.bucketName}/${safeKey}`;
  const { amzDate, dateStamp } = formatAmzDates();
  const payloadHash = sha256Hex('');
  const credentialScope = `${dateStamp}/${creds.region}/s3/aws4_request`;

  const canonicalHeaders =
    `host:${creds.host}\n` + `x-amz-content-sha256:${payloadHash}\n` + `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = ['DELETE', canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = buildSigV4SigningKey(creds.secretAccessKey, dateStamp, creds.region);
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');
  const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  try {
    const response = await fetch(`https://${creds.host}${canonicalUri}`, {
      method: 'DELETE',
      headers: {
        'x-amz-content-sha256': payloadHash,
        'x-amz-date': amzDate,
        Authorization: authorization,
      },
      signal: AbortSignal.timeout(6000),
    });
    return response.ok || response.status === 204 || response.status === 404;
  } catch {
    return false;
  }
}

export async function uploadBufferToActiveStorage(params: {
  key: string;
  buffer: Buffer;
  contentType: string;
  preferredProvider?: StorageProviderId;
}): Promise<{
  uploaded: boolean;
  provider: StoredAssetProvider;
  key: string;
  publicUrl: string | null;
}> {
  const settings = getStorageRuntimeSettings();
  const primary = resolveEffectiveUploadProvider(params.preferredProvider);
  const candidates: StorageProviderId[] = [];
  if (primary) {
    candidates.push(primary);
    if (settings.autoFailoverEnabled) {
      const secondary: StorageProviderId = primary === 'backblaze_b2' ? 'cloudflare_r2' : 'backblaze_b2';
      if (isProviderUsable(secondary, settings)) {
        candidates.push(secondary);
      }
    }
  }

  let lastErr: unknown = null;
  for (const provider of candidates) {
    const creds = getProviderCredentials(provider);
    if (!creds) continue;
    try {
      const putRes = await putObjectToS3(creds, params.key, params.buffer, params.contentType);
      return {
        uploaded: true,
        provider,
        key: params.key,
        publicUrl: putRes.publicUrl,
      };
    } catch (err) {
      lastErr = err;
      console.warn(
        `[WhatsAds Storage] Upload failed on ${provider} for ${params.key}:`,
        err instanceof Error ? err.message : err
      );
    }
  }

  // Zero local disk / zero SQLite fallback: fail explicitly when Backblaze B2 is unavailable
  const detail =
    candidates.length === 0
      ? 'Variables Backblaze B2 manquantes ou stockage désactivé (B2_ENDPOINT / B2_REGION, B2_BUCKET_NAME, B2_KEY_ID, B2_APPLICATION_KEY).'
      : lastErr instanceof Error
        ? lastErr.message
        : 'Échec de l’envoi vers Backblaze B2.';
  throw new Error(`Stockage Backblaze B2 indisponible (aucun enregistrement local autorisé) : ${detail}`);
}

export function resolvePublicRedirectUrlForObject(
  key: string,
  providerHint?: string | null,
  expiresInSec = 300
): string | null {
  if (!key) return null;
  const settings = getStorageRuntimeSettings();
  const order: StorageProviderId[] = [];
  if (providerHint === 'backblaze_b2' || providerHint === 'cloudflare_r2') {
    order.push(providerHint);
  } else {
    order.push(settings.activeProvider);
    order.push(settings.activeProvider === 'backblaze_b2' ? 'cloudflare_r2' : 'backblaze_b2');
  }

  for (const provider of order) {
    const creds = getProviderCredentials(provider);
    if (!creds) continue;
    const directPublic = resolveDirectPublicUrlForKey(creds, key, settings);
    if (directPublic && !directPublic.includes('/api/v1/media/public/')) {
      return directPublic;
    }
    const safeKey = encodeObjectKey(key);
    if (!safeKey) continue;
    const canonicalUri = `/${creds.bucketName}/${safeKey}`;
    const expires = Math.max(60, Math.min(900, Math.round(expiresInSec)));
    const { amzDate, dateStamp } = formatAmzDates();
    const credentialScope = `${dateStamp}/${creds.region}/s3/aws4_request`;
    const queryParams: Array<[string, string]> = [
      ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'],
      ['X-Amz-Credential', `${creds.accessKeyId}/${credentialScope}`],
      ['X-Amz-Date', amzDate],
      ['X-Amz-Expires', String(expires)],
      ['X-Amz-SignedHeaders', 'host'],
    ];
    queryParams.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    const canonicalQueryString = queryParams
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join('&');
    const canonicalRequest = [
      'GET',
      canonicalUri,
      canonicalQueryString,
      `host:${creds.host}\n`,
      'host',
      'UNSIGNED-PAYLOAD',
    ].join('\n');
    const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
    const signingKey = buildSigV4SigningKey(creds.secretAccessKey, dateStamp, creds.region);
    const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');
    return `https://${creds.host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;
  }
  return null;
}

export async function fetchStreamFromObjectStorage(
  key: string,
  providerHint?: string | null,
  rangeHeader?: string
): Promise<
  | {
      mode: 'stream';
      status: number;
      body: ReadableStream<Uint8Array>;
      contentType: string;
      contentLength: string | null;
      contentRange: string | null;
      provider: StoredAssetProvider;
    }
  | {
      mode: 'buffer';
      buffer: Buffer;
      contentType: string;
      provider: StoredAssetProvider;
    }
  | null
> {
  if (!key) return null;

  const settings = getStorageRuntimeSettings();
  const order: StorageProviderId[] = [];
  if (providerHint === 'backblaze_b2' || providerHint === 'cloudflare_r2') {
    order.push(providerHint);
    order.push(providerHint === 'backblaze_b2' ? 'cloudflare_r2' : 'backblaze_b2');
  } else {
    order.push(settings.activeProvider);
    order.push(settings.activeProvider === 'backblaze_b2' ? 'cloudflare_r2' : 'backblaze_b2');
  }

  for (const provider of order) {
    const creds = getProviderCredentials(provider);
    if (!creds) continue;
    const obj = await getObjectStreamFromS3(creds, key, rangeHeader);
    if (obj) {
      return { mode: 'stream', ...obj, provider };
    }
  }

  const localBuf = readLocalEphemeralBlob(key);
  if (localBuf) {
    return {
      mode: 'buffer',
      buffer: localBuf,
      contentType: 'application/octet-stream',
      provider: 'local_ephemeral',
    };
  }
  return null;
}

export async function fetchFromObjectStorage(
  key: string,
  providerHint?: string | null
): Promise<{ buffer: Buffer; contentType: string; provider: StoredAssetProvider } | null> {
  if (!key) return null;

  const settings = getStorageRuntimeSettings();
  const order: StorageProviderId[] = [];
  if (providerHint === 'backblaze_b2' || providerHint === 'cloudflare_r2') {
    order.push(providerHint);
    order.push(providerHint === 'backblaze_b2' ? 'cloudflare_r2' : 'backblaze_b2');
  } else {
    order.push(settings.activeProvider);
    order.push(settings.activeProvider === 'backblaze_b2' ? 'cloudflare_r2' : 'backblaze_b2');
  }

  for (const provider of order) {
    const creds = getProviderCredentials(provider);
    if (!creds) continue;
    const obj = await getObjectFromS3(creds, key);
    if (obj) {
      return { ...obj, provider };
    }
  }

  const localBuf = readLocalEphemeralBlob(key);
  if (localBuf) {
    return {
      buffer: localBuf,
      contentType: 'application/octet-stream',
      provider: 'local_ephemeral',
    };
  }
  return null;
}

export async function deleteFromObjectStorage(key: string, providerHint?: string | null): Promise<boolean> {
  if (!key) return false;
  let anyDeleted = deleteLocalEphemeralBlob(key);

  const targets: StorageProviderId[] =
    providerHint === 'backblaze_b2' || providerHint === 'cloudflare_r2'
      ? [providerHint]
      : ['backblaze_b2', 'cloudflare_r2'];

  for (const provider of targets) {
    const creds = getProviderCredentials(provider);
    if (!creds) continue;
    const ok = await deleteObjectFromS3(creds, key);
    if (ok) anyDeleted = true;
  }

  return anyDeleted;
}

export function getDualStorageOverview(): DualStorageOverview {
  const settings = getStorageRuntimeSettings();
  const backblaze = getBackblazeStorageStatus();
  const cloudflare = getCloudflareR2StorageStatus();
  const effectiveUploadProvider: StoredAssetProvider =
    resolveEffectiveUploadProvider() ?? 'local_ephemeral';

  const db = getDb();
  const counts = db
    .prepare(
      `SELECT
         COUNT(*) AS total,
         SUM(CASE WHEN provider = 'backblaze_b2' AND COALESCE(storage_purged, 0) = 0 THEN 1 ELSE 0 END) AS b2_cnt,
         SUM(CASE WHEN provider = 'cloudflare_r2' AND COALESCE(storage_purged, 0) = 0 THEN 1 ELSE 0 END) AS r2_cnt,
         SUM(CASE WHEN provider = 'local_ephemeral' AND COALESCE(storage_purged, 0) = 0 THEN 1 ELSE 0 END) AS local_cnt,
         SUM(CASE WHEN COALESCE(storage_purged, 0) = 0 AND NOT (
           resource_type = 'document'
           OR LOWER(public_id) LIKE 'whatsads/proofs/%'
           OR LOWER(public_id) LIKE 'whatsads/docs/%'
           OR LOWER(public_id) LIKE 'whatsads/private/%'
           OR LOWER(public_id) LIKE 'whatsads/kyc/%'
         ) THEN 1 ELSE 0 END) AS public_cnt,
         SUM(CASE WHEN COALESCE(storage_purged, 0) = 0 AND (
           resource_type = 'document'
           OR LOWER(public_id) LIKE 'whatsads/proofs/%'
           OR LOWER(public_id) LIKE 'whatsads/docs/%'
           OR LOWER(public_id) LIKE 'whatsads/private/%'
           OR LOWER(public_id) LIKE 'whatsads/kyc/%'
         ) THEN 1 ELSE 0 END) AS private_cnt,
         SUM(CASE WHEN (data_base64 IS NOT NULL AND LENGTH(data_base64) > 0) OR (thumbnail_url LIKE 'data:image/%' AND LENGTH(thumbnail_url) > 2048) THEN 1 ELSE 0 END) AS b64_cnt,
         COALESCE(SUM(CASE WHEN provider = 'backblaze_b2' AND COALESCE(storage_purged, 0) = 0 THEN size_bytes ELSE 0 END), 0) AS b2_bytes,
         COALESCE(SUM(CASE WHEN provider = 'cloudflare_r2' AND COALESCE(storage_purged, 0) = 0 THEN size_bytes ELSE 0 END), 0) AS r2_bytes
       FROM media_assets`
    )
    .get() as {
      total: number;
      b2_cnt: number;
      r2_cnt: number;
      local_cnt: number;
      public_cnt: number;
      private_cnt: number;
      b64_cnt: number;
      b2_bytes: number;
      r2_bytes: number;
    };

  const studioBlobs = (
    db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM ai_studio_assets
         WHERE (preview_data_base64 IS NOT NULL AND LENGTH(preview_data_base64) > 0)
            OR (clean_data_base64 IS NOT NULL AND LENGTH(clean_data_base64) > 0)`
      )
      .get() as { cnt: number }
  ).cnt;

  const studioAudioBlobs = (
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM ai_studio_audio_tracks WHERE data_base64 IS NOT NULL AND LENGTH(data_base64) > 0`)
      .get() as { cnt: number }
  ).cnt;

  const qrBlobs = (
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM tracking_links WHERE qr_data_url IS NOT NULL AND LENGTH(qr_data_url) > 0`)
      .get() as { cnt: number }
  ).cnt;

  return {
    settings,
    backblaze,
    cloudflare,
    effectiveUploadProvider,
    stats: {
      mediaAssetsTotal: Number(counts.total || 0),
      mediaAssetsBackblaze: Number(counts.b2_cnt || 0),
      mediaAssetsCloudflare: Number(counts.r2_cnt || 0),
      mediaAssetsLocalEphemeral: Number(counts.local_cnt || 0),
      mediaAssetsPublicCount: Number(counts.public_cnt || 0),
      mediaAssetsPrivateCount: Number(counts.private_cnt || 0),
      mediaAssetsWithBase64: Number(counts.b64_cnt || 0),
      mediaAssetsBytesBackblaze: Number(counts.b2_bytes || 0),
      mediaAssetsBytesCloudflare: Number(counts.r2_bytes || 0),
      studioAssetsWithBlobs: Number(studioBlobs || 0),
      studioAudioWithBlobs: Number(studioAudioBlobs || 0),
      trackingLinksWithQrBlob: Number(qrBlobs || 0),
    },
  };
}

export async function migrateStorageObjects(params: {
  fromProvider: StorageProviderId;
  toProvider: StorageProviderId;
  batchSize?: number;
  deleteSource?: boolean;
}): Promise<{
  migratedCount: number;
  skippedCount: number;
  failedCount: number;
  remainingCount: number;
  fromProvider: StorageProviderId;
  toProvider: StorageProviderId;
  deletedFromSourceCount: number;
  errors: string[];
}> {
  const { fromProvider, toProvider } = params;
  if (fromProvider === toProvider) {
    throw new Error('Le stockage source et le stockage cible doivent être différents.');
  }
  const sourceCreds = getProviderCredentials(fromProvider);
  const targetCreds = getProviderCredentials(toProvider);
  if (!sourceCreds) {
    throw new Error(
      `Identifiants ${fromProvider === 'backblaze_b2' ? 'Backblaze B2' : 'Cloudflare R2'} manquants.`
    );
  }
  if (!targetCreds) {
    throw new Error(
      `Identifiants ${toProvider === 'backblaze_b2' ? 'Backblaze B2' : 'Cloudflare R2'} manquants.`
    );
  }

  const limit = Math.max(1, Math.min(200, Math.round(params.batchSize || 50)));
  const deleteSource = Boolean(params.deleteSource);
  const db = getDb();

  const mediaRows = db
    .prepare(
      `SELECT id, public_id, secure_url, thumbnail_url, mime_type, resource_type
       FROM media_assets
       WHERE provider = ? AND COALESCE(storage_purged, 0) = 0
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(fromProvider, limit) as Array<{
      id: string;
      public_id: string;
      secure_url: string;
      thumbnail_url: string | null;
      mime_type: string;
      resource_type: string;
    }>;

  let migratedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let deletedFromSourceCount = 0;
  const errors: string[] = [];

  const runtimeSettings = getStorageRuntimeSettings();
  for (const row of mediaRows) {
    try {
      const visibility = resolveStorageKeyVisibility({
        public_id: row.public_id,
        resource_type: row.resource_type,
      });
      const alreadyOnTarget = await headObjectOnS3(targetCreds, row.public_id);
      let nextPublicUrl = resolveDirectPublicUrlForKey(targetCreds, row.public_id, runtimeSettings);

      if (!alreadyOnTarget) {
        const fetched = await getObjectFromS3(sourceCreds, row.public_id);
        if (!fetched) {
          skippedCount += 1;
          continue;
        }
        const putRes = await putObjectToS3(
          targetCreds,
          row.public_id,
          fetched.buffer,
          row.mime_type || fetched.contentType || 'application/octet-stream'
        );
        nextPublicUrl = putRes.publicUrl;
      }

      const fallbackUrl =
        visibility === 'public'
          ? `/api/v1/media/public/${row.id}`
          : `/api/v1/campaigns/media/asset/${row.id}`;
      const wasRelativeOrSourceCdn =
        !row.secure_url ||
        row.secure_url.startsWith('/api/') ||
        (sourceCreds.publicUrl ? row.secure_url.startsWith(sourceCreds.publicUrl) : false);
      const updatedSecureUrl =
        visibility === 'private'
          ? `/api/v1/campaigns/media/asset/${row.id}`
          : wasRelativeOrSourceCdn
            ? nextPublicUrl || fallbackUrl
            : row.secure_url;
      const updatedThumbUrl =
        row.thumbnail_url && sourceCreds.publicUrl && row.thumbnail_url.startsWith(sourceCreds.publicUrl)
          ? updatedSecureUrl
          : row.thumbnail_url;

      db.prepare(
        `UPDATE media_assets
         SET provider = ?, secure_url = ?, thumbnail_url = ?, data_base64 = NULL
         WHERE id = ?`
      ).run(toProvider, updatedSecureUrl, updatedThumbUrl, row.id);

      if (deleteSource) {
        const okDel = await deleteObjectFromS3(sourceCreds, row.public_id);
        if (okDel) deletedFromSourceCount += 1;
      }
      migratedCount += 1;
    } catch (err) {
      failedCount += 1;
      if (errors.length < 5) {
        errors.push(`${row.id}: ${err instanceof Error ? err.message : 'Erreur transfert'}`);
      }
    }
  }

  // Also transfer auxiliary keys in ai_studio_assets, ai_studio_audio_tracks, and ai_studio_custom_backdrops
  const auxKeys = new Set<string>();
  const auxLimit = Math.max(limit * 4, 200);
  const studioKeyRows = db
    .prepare(
      `SELECT r2_preview_key, r2_clean_key
       FROM ai_studio_assets
       WHERE COALESCE(storage_purged, 0) = 0
         AND (r2_preview_key IS NOT NULL OR r2_clean_key IS NOT NULL)
       ORDER BY created_at DESC
       LIMIT ?`
    )
    .all(auxLimit) as Array<{ r2_preview_key: string | null; r2_clean_key: string | null }>;
  for (const r of studioKeyRows) {
    if (r.r2_preview_key) auxKeys.add(r.r2_preview_key);
    if (r.r2_clean_key) auxKeys.add(r.r2_clean_key);
  }

  const audioKeyRows = db
    .prepare(`SELECT r2_key FROM ai_studio_audio_tracks WHERE r2_key IS NOT NULL LIMIT ?`)
    .all(auxLimit) as Array<{ r2_key: string }>;
  for (const r of audioKeyRows) {
    if (r.r2_key) auxKeys.add(r.r2_key);
  }

  const backdropKeyRows = db
    .prepare(`SELECT r2_key FROM ai_studio_custom_backdrops WHERE r2_key IS NOT NULL LIMIT ?`)
    .all(auxLimit) as Array<{ r2_key: string }>;
  for (const r of backdropKeyRows) {
    if (r.r2_key) auxKeys.add(r.r2_key);
  }

  for (const key of auxKeys) {
    try {
      const existsOnTarget = await headObjectOnS3(targetCreds, key);
      if (!existsOnTarget) {
        const fetched = await getObjectFromS3(sourceCreds, key);
        if (!fetched) continue;
        await putObjectToS3(targetCreds, key, fetched.buffer, fetched.contentType || 'application/octet-stream');
        migratedCount += 1;
      } else {
        skippedCount += 1;
      }
      if (deleteSource) {
        const okDel = await deleteObjectFromS3(sourceCreds, key);
        if (okDel) deletedFromSourceCount += 1;
      }
    } catch (err) {
      failedCount += 1;
      if (errors.length < 5) {
        errors.push(`${key}: ${err instanceof Error ? err.message : 'Erreur transfert'}`);
      }
    }
  }

  const remainingRow = db
    .prepare(
      `SELECT COUNT(*) AS cnt
       FROM media_assets
       WHERE provider = ? AND COALESCE(storage_purged, 0) = 0`
    )
    .get(fromProvider) as { cnt: number };

  return {
    migratedCount,
    skippedCount,
    failedCount,
    remainingCount: Number(remainingRow.cnt || 0),
    fromProvider,
    toProvider,
    deletedFromSourceCount,
    errors,
  };
}
