import { createHash, createHmac } from 'node:crypto';

export interface CloudflareConfigStatus {
  configured: boolean;
  bucketName: string | null;
  accountId: string | null;
  publicUrl: string | null;
  provider: 'cloudflare_r2';
}

interface CloudflareCredentials {
  accountId: string;
  bucketName: string;
  accessKeyId: string;
  secretAccessKey: string;
  publicUrl: string | null;
}

const ALLOWED_MEDIA_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/avif',
  'video/mp4',
  'video/webm',
  'video/quicktime',
  'video/x-m4v',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/aac',
  'audio/ogg',
  'audio/wav',
  'audio/x-wav',
  'audio/webm',
  'audio/flac',
  'audio/x-flac',
]);

export const HEAVY_DOCUMENT_CLOUDFLARE_THRESHOLD_BYTES = 1024 * 1024; // 1 Mo

const ALLOWED_DOCUMENT_MIMES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/csv',
  'application/json',
]);

export function isAllowedMediaMime(mimeType: string): boolean {
  const clean = String(mimeType || '').toLowerCase().split(';')[0].trim();
  return ALLOWED_MEDIA_MIMES.has(clean);
}

export function isAllowedDocumentMime(mimeType: string): boolean {
  const clean = String(mimeType || '').toLowerCase().split(';')[0].trim();
  return ALLOWED_DOCUMENT_MIMES.has(clean) || ALLOWED_MEDIA_MIMES.has(clean);
}

export function inferDocumentMimeFromFilename(filename: string, providedMime?: string): string {
  const ext = String(filename || '').split('.').pop()?.toLowerCase() || '';
  switch (ext) {
    case 'pdf':
      return 'application/pdf';
    case 'doc':
      return 'application/msword';
    case 'docx':
      return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    case 'xls':
      return 'application/vnd.ms-excel';
    case 'xlsx':
      return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    case 'csv':
      return 'text/csv';
    case 'md':
      return 'text/markdown';
    case 'txt':
      return 'text/plain';
    case 'json':
      return 'application/json';
    default: {
      const clean = String(providedMime || '').toLowerCase().split(';')[0].trim();
      return ALLOWED_DOCUMENT_MIMES.has(clean) ? clean : 'application/octet-stream';
    }
  }
}

function sanitizeR2Credentials(): CloudflareCredentials | null {
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || '';
  const bucketName = process.env.CLOUDFLARE_R2_BUCKET_NAME?.trim() || '';
  const accessKeyId = process.env.CLOUDFLARE_R2_ACCESS_KEY_ID?.trim() || '';
  const secretAccessKey = process.env.CLOUDFLARE_R2_SECRET_ACCESS_KEY?.trim() || '';
  const rawPublicUrl = process.env.CLOUDFLARE_R2_PUBLIC_URL?.trim() || '';

  if (!accountId || !bucketName || !accessKeyId || !secretAccessKey) {
    return null;
  }

  // Strictly validate accountId & bucketName to prevent host injection / SSRF
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(accountId) || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucketName)) {
    return null;
  }

  let safePublicUrl: string | null = null;
  if (rawPublicUrl) {
    try {
      const parsed = new URL(rawPublicUrl);
      if (parsed.protocol === 'https:') {
        safePublicUrl = parsed.toString().replace(/\/+$/, '');
      }
    } catch {
      safePublicUrl = null;
    }
  }

  return {
    accountId,
    bucketName,
    accessKeyId,
    secretAccessKey,
    publicUrl: safePublicUrl,
  };
}

export function getCloudflareStorageStatus(): CloudflareConfigStatus {
  const creds = sanitizeR2Credentials();
  const accountId = process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || null;
  const bucketName = process.env.CLOUDFLARE_R2_BUCKET_NAME?.trim() || null;
  const rawPublicUrl = process.env.CLOUDFLARE_R2_PUBLIC_URL?.trim() || null;

  return {
    configured: Boolean(creds),
    bucketName: creds?.bucketName || bucketName,
    accountId: creds?.accountId || accountId,
    publicUrl: creds?.publicUrl || rawPublicUrl,
    provider: 'cloudflare_r2',
  };
}

function sha256Hex(data: Buffer | string): string {
  return createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return createHmac('sha256', key).update(data).digest();
}

function encodeR2ObjectKey(rawKey: string): string {
  return rawKey
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function buildSigV4SigningKey(secretAccessKey: string, dateStamp: string, region = 'auto', service = 's3'): Buffer {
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

export function signCloudflareUploadUrl(params: {
  key: string;
  contentType?: string;
  expiresInSec?: number;
}): {
  configured: boolean;
  provider: 'cloudflare_r2';
  bucketName?: string;
  key?: string;
  uploadUrl?: string;
  publicUrl?: string | null;
  expiresInSec?: number;
} {
  const creds = sanitizeR2Credentials();
  if (!creds) {
    return { configured: false, provider: 'cloudflare_r2' };
  }

  const safeKey = encodeR2ObjectKey(params.key);
  const host = `${creds.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${creds.bucketName}/${safeKey}`;
  const expires = Math.max(60, Math.min(3600, Math.round(params.expiresInSec || 900)));
  const { amzDate, dateStamp } = formatAmzDates();
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;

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

  const canonicalHeaders = `host:${host}\n`;
  const canonicalRequest = ['PUT', canonicalUri, canonicalQueryString, canonicalHeaders, 'host', 'UNSIGNED-PAYLOAD'].join(
    '\n'
  );

  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = buildSigV4SigningKey(creds.secretAccessKey, dateStamp);
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  const uploadUrl = `https://${host}${canonicalUri}?${canonicalQueryString}&X-Amz-Signature=${signature}`;

  return {
    configured: true,
    provider: 'cloudflare_r2',
    bucketName: creds.bucketName,
    key: params.key,
    uploadUrl,
    publicUrl: creds.publicUrl ? `${creds.publicUrl}/${safeKey}` : null,
    expiresInSec: expires,
  };
}

export async function uploadBufferToCloudflareR2(params: {
  key: string;
  buffer: Buffer;
  contentType: string;
}): Promise<{ uploaded: boolean; key: string; publicUrl: string | null }> {
  const creds = sanitizeR2Credentials();
  if (!creds) {
    return { uploaded: false, key: params.key, publicUrl: null };
  }

  const safeKey = encodeR2ObjectKey(params.key);
  const host = `${creds.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${creds.bucketName}/${safeKey}`;
  const { amzDate, dateStamp } = formatAmzDates();
  const payloadHash = sha256Hex(params.buffer);
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;

  const canonicalHeaders =
    `content-type:${params.contentType}\n` + `host:${host}\n` + `x-amz-content-sha256:${payloadHash}\n` + `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = ['PUT', canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = buildSigV4SigningKey(creds.secretAccessKey, dateStamp);
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const response = await fetch(`https://${host}${canonicalUri}`, {
    method: 'PUT',
    headers: {
      'Content-Type': params.contentType,
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
    body: new Uint8Array(params.buffer),
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    throw new Error(`Échec de l’envoi vers Cloudflare R2 (${response.status}).`);
  }

  return {
    uploaded: true,
    key: params.key,
    publicUrl: creds.publicUrl ? `${creds.publicUrl}/${safeKey}` : null,
  };
}

export async function fetchFromCloudflareR2(key: string): Promise<{ buffer: Buffer; contentType: string } | null> {
  const creds = sanitizeR2Credentials();
  if (!creds || !key) return null;

  const safeKey = encodeR2ObjectKey(key);
  if (!safeKey) return null;

  const host = `${creds.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${creds.bucketName}/${safeKey}`;
  const { amzDate, dateStamp } = formatAmzDates();
  const payloadHash = sha256Hex('');
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;

  const canonicalHeaders = `host:${host}\n` + `x-amz-content-sha256:${payloadHash}\n` + `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = ['GET', canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = buildSigV4SigningKey(creds.secretAccessKey, dateStamp);
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const response = await fetch(`https://${host}${canonicalUri}`, {
    method: 'GET',
    headers: {
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization,
    },
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) return null;
  const arr = await response.arrayBuffer();
  return {
    buffer: Buffer.from(arr),
    contentType: response.headers.get('content-type') || 'application/octet-stream',
  };
}

export async function deleteFromCloudflareR2(key: string): Promise<boolean> {
  const creds = sanitizeR2Credentials();
  if (!creds || !key) return false;

  const safeKey = encodeR2ObjectKey(key);
  if (!safeKey) return false;

  const host = `${creds.accountId}.r2.cloudflarestorage.com`;
  const canonicalUri = `/${creds.bucketName}/${safeKey}`;
  const { amzDate, dateStamp } = formatAmzDates();
  const payloadHash = sha256Hex('');
  const credentialScope = `${dateStamp}/auto/s3/aws4_request`;

  const canonicalHeaders = `host:${host}\n` + `x-amz-content-sha256:${payloadHash}\n` + `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';
  const canonicalRequest = ['DELETE', canonicalUri, '', canonicalHeaders, signedHeaders, payloadHash].join('\n');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = buildSigV4SigningKey(creds.secretAccessKey, dateStamp);
  const signature = createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  try {
    const response = await fetch(`https://${host}${canonicalUri}`, {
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

export function validateCreativeMediaSpecs(input: {
  mimeType: string;
  sizeBytes: number;
  width?: number;
  height?: number;
  durationSec?: number;
  format: string;
}): { blockingErrors: string[]; recommendations: string[] } {
  const blockingErrors: string[] = [];
  const recommendations: string[] = [];

  if (input.mimeType && !isAllowedMediaMime(input.mimeType)) {
    blockingErrors.push(`Format de fichier non pris en charge : ${input.mimeType}.`);
  }

  if (input.mimeType?.startsWith('image/') && input.sizeBytes > 10 * 1024 * 1024) {
    blockingErrors.push('Image trop volumineuse (maximum 10 Mo).');
  }
  if (input.mimeType?.startsWith('video/') && input.sizeBytes > 50 * 1024 * 1024) {
    blockingErrors.push('Vidéo trop volumineuse (maximum 50 Mo pour les connexions mobiles).');
  }
  if (input.durationSec && input.format === 'story_status' && input.durationSec > 30) {
    blockingErrors.push('Une vidéo au format Story/Statut WhatsApp ne doit pas dépasser 30 secondes.');
  }
  if (input.width && input.height) {
    if (input.width < 480 || input.height < 480) {
      recommendations.push('Image inférieure à 480px : risque de flou sur téléphone moderne.');
    }
    if (input.format === 'story_status' && input.width > input.height) {
      recommendations.push('Format Story/Statut : un format vertical (comme un écran de téléphone) est fortement conseillé.');
    }
  }

  return { blockingErrors, recommendations };
}
