import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { invalidateDynamicConfigCache } from '../../db/supabaseCache.service.ts';

let cachedKeyBuffer: Buffer | null = null;

function getPiiKeyBuffer(): Buffer {
  if (cachedKeyBuffer) return cachedKeyBuffer;

  const envSecret =
    process.env.PII_ENCRYPTION_KEY?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.OAUTH_STATE_SECRET?.trim() ||
    process.env.TIKTOK_TOKEN_ENCRYPTION_KEY?.trim();

  let secretSeed = envSecret || '';
  if (!secretSeed) {
    try {
      const db = getDb();
      const row = db
        .prepare("SELECT value FROM system_settings WHERE key = 'pii_encryption_seed'")
        .get() as { value: string } | undefined;
      if (row?.value) {
        secretSeed = row.value;
      } else {
        secretSeed = randomBytes(32).toString('hex');
        db.prepare(
          `INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('pii_encryption_seed', ?, ?)`
        ).run(secretSeed, new Date().toISOString());
        invalidateDynamicConfigCache(['system_settings']);
        schedulePostgresTablesSync(['system_settings'], 250);
      }
    } catch {
      secretSeed = randomBytes(32).toString('hex');
    }
  }

  cachedKeyBuffer = createHash('sha256').update(`whatsads_pii_aes256:${secretSeed}`).digest();
  return cachedKeyBuffer;
}

export function encryptSensitivePii(plaintext: string): string {
  const clean = String(plaintext || '').trim();
  if (!clean) return '';
  const iv = randomBytes(12);
  const key = getPiiKeyBuffer();
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc_v1:${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptSensitivePii(ciphertextOrPlain: string | null | undefined): string {
  if (!ciphertextOrPlain || typeof ciphertextOrPlain !== 'string') return '';
  const raw = ciphertextOrPlain.trim();
  if (!raw) return '';
  if (!raw.startsWith('enc_v1:')) {
    // Legacy plaintext fallback
    return raw;
  }
  const body = raw.slice('enc_v1:'.length);
  const parts = body.split('.');
  if (parts.length !== 3) return '';
  try {
    const [ivB64, tagB64, encB64] = parts;
    const key = getPiiKeyBuffer();
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64url'));
    return Buffer.concat([decipher.update(Buffer.from(encB64, 'base64url')), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}

export function maskSensitiveAccount(account: string | null | undefined): string {
  const clean = String(account || '').trim();
  if (!clean) return '';
  if (clean.includes('****')) return clean;
  if (clean.length <= 4) return '****';
  if (clean.length <= 8) return `${clean.slice(0, 2)}****${clean.slice(-2)}`;
  const prefix = clean.startsWith('+') ? clean.slice(0, 4) : clean.slice(0, 3);
  return `${prefix}****${clean.slice(-4)}`;
}
