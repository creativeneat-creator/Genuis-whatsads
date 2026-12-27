import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { invalidateDynamicConfigCache } from '../../db/supabaseCache.service.ts';
import { decryptSensitivePii, encryptSensitivePii } from '../security/piiCrypto.ts';
import { resolvePublicBaseUrl } from '../site/siteConfig.service.ts';

let cachedPersistedStateSecret: string | null = null;
let cachedPersistedEncSeed: string | null = null;

function readOrCreateSystemSecret(settingKey: string): string {
  try {
    const db = getDb();
    const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(settingKey) as { value: string } | undefined;
    if (row?.value?.trim()) {
      const raw = row.value.trim();
      return settingKey === 'oauth_state_secret' ? decryptSensitivePii(raw) || raw : raw;
    }
    const generated = randomBytes(32).toString('hex');
    const toStore = settingKey === 'oauth_state_secret' ? encryptSensitivePii(generated) : generated;
    db.prepare(`INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES (?, ?, ?)`).run(
      settingKey,
      toStore,
      new Date().toISOString()
    );
    invalidateDynamicConfigCache(['system_settings']);
    schedulePostgresTablesSync(['system_settings'], 250);
    return generated;
  } catch {
    return randomBytes(32).toString('hex');
  }
}

function getEncryptionKeyBuffer(): Buffer {
  const envRaw =
    process.env.TIKTOK_TOKEN_ENCRYPTION_KEY?.trim() ||
    process.env.OAUTH_STATE_SECRET?.trim();
  let raw = envRaw || '';
  if (!raw) {
    if (!cachedPersistedEncSeed) {
      cachedPersistedEncSeed = readOrCreateSystemSecret('pii_encryption_seed');
    }
    raw = cachedPersistedEncSeed;
  }
  return createHash('sha256').update(`whatsads_tiktok_enc:${raw}`).digest();
}

function getOAuthStateSecret(): string {
  const envSecret =
    process.env.OAUTH_STATE_SECRET?.trim() ||
    process.env.TIKTOK_TOKEN_ENCRYPTION_KEY?.trim();
  if (envSecret) return envSecret;
  if (!cachedPersistedStateSecret) {
    cachedPersistedStateSecret = readOrCreateSystemSecret('oauth_state_secret');
  }
  return cachedPersistedStateSecret;
}

export function encryptTikTokToken(plaintext: string): string {
  if (!plaintext) return '';
  const iv = randomBytes(12);
  const key = getEncryptionKeyBuffer();
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptTikTokToken(payload: string | null | undefined): string {
  if (!payload || typeof payload !== 'string') return '';
  const parts = payload.split('.');
  if (parts.length !== 3) return '';
  const [ivB64, tagB64, encB64] = parts;
  try {
    const key = getEncryptionKeyBuffer();
    const iv = Buffer.from(ivB64, 'base64url');
    const tag = Buffer.from(tagB64, 'base64url');
    const encrypted = Buffer.from(encB64, 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function getAppBaseUrl(): string {
  return resolvePublicBaseUrl();
}

export function getTikTokRedirectUri(): string {
  return `${getAppBaseUrl()}/api/v1/tiktok/oauth/callback`;
}

export interface TikTokOAuthStatePayload {
  userId: string;
  role: 'publisher' | 'advertiser' | 'agency' | string;
  authorizedClientId?: string | null;
}

export function signTikTokOAuthState(payload: TikTokOAuthStatePayload): string {
  const data = Buffer.from(
    JSON.stringify({
      ...payload,
      provider: 'tiktok',
      nonce: randomBytes(12).toString('hex'),
      ts: Date.now(),
    })
  ).toString('base64url');
  const sig = createHmac('sha256', getOAuthStateSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyTikTokOAuthState(stateRaw: string): TikTokOAuthStatePayload | null {
  const parts = stateRaw.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = createHmac('sha256', getOAuthStateSecret()).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as {
      provider?: string;
      userId?: string;
      role?: string;
      authorizedClientId?: string | null;
      ts?: number;
    };
    if (parsed.provider !== 'tiktok' || !parsed.userId || !parsed.role) return null;
    if (!parsed.ts || Date.now() - parsed.ts > 15 * 60 * 1000) return null;
    return {
      userId: parsed.userId,
      role: parsed.role,
      authorizedClientId: parsed.authorizedClientId || null,
    };
  } catch {
    return null;
  }
}

export function isSafeHttpUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
