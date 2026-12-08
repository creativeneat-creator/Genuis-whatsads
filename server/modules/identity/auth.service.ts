import { createHash, createHmac, randomBytes, randomInt, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { invalidateDynamicConfigCache } from '../../db/supabaseCache.service.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { decryptSensitivePii } from '../security/piiCrypto.ts';
import { getOtpConfig } from '../site/siteConfig.service.ts';

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return timingSafeEqual(derived, keyBuf);
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export function generateSessionToken(): { rawToken: string; tokenHash: string } {
  const rawToken = randomBytes(32).toString('hex');
  return { rawToken, tokenHash: hashToken(rawToken) };
}

export function generateOtpCode(length = 6): string {
  const safeLen = length === 4 || length === 8 ? length : 6;
  const min = Math.pow(10, safeLen - 1);
  const max = Math.pow(10, safeLen);
  return String(randomInt(min, max)).padStart(safeLen, '0');
}

let cachedOtpPepper: string | null = null;

export function getOtpHmacSecret(): string {
  const envSecret =
    process.env.OTP_HMAC_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.PII_ENCRYPTION_KEY?.trim();
  if (envSecret) return envSecret;
  if (cachedOtpPepper) return cachedOtpPepper;

  try {
    const db = getDb();
    const row = db
      .prepare("SELECT value FROM system_settings WHERE key = 'otp_hmac_pepper'")
      .get() as { value: string } | undefined;
    if (row?.value) {
      cachedOtpPepper = row.value;
      return cachedOtpPepper;
    }
    const generated = randomBytes(32).toString('hex');
    db.prepare(
      `INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('otp_hmac_pepper', ?, ?)`
    ).run(generated, new Date().toISOString());
    invalidateDynamicConfigCache(['system_settings']);
    schedulePostgresTablesSync(['system_settings'], 300);
    cachedOtpPepper = generated;
    return cachedOtpPepper;
  } catch {
    cachedOtpPepper = randomBytes(32).toString('hex');
    return cachedOtpPepper;
  }
}

export function hashOtpCode(code: string, userId: string): string {
  const secret = getOtpHmacSecret();
  return createHmac('sha256', secret).update(`wa_otp_v2:${userId}:${code.trim()}`).digest('hex');
}

export function verifyOtpCodeHash(code: string, userId: string, storedHash: string): boolean {
  const trimmed = code.trim();
  if (!/^\d{4,8}$/.test(trimmed)) return false;
  const expectedHash = hashOtpCode(trimmed, userId);
  const a = Buffer.from(expectedHash, 'hex');
  const b = Buffer.from(storedHash, 'hex');
  if (a.length === b.length && timingSafeEqual(a, b)) {
    return true;
  }
  // Legacy v1 compatibility for any pre-upgrade active OTP challenge
  const legacyHash = createHmac('sha256', `wa_otp_salt_${userId}`).update(trimmed).digest('hex');
  const la = Buffer.from(legacyHash, 'hex');
  if (la.length === b.length && timingSafeEqual(la, b)) {
    return true;
  }
  return false;
}

// RFC 6238 TOTP (Base32 secret + 6-digit 30s window) without external deps
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function generateTotpSecret(): string {
  const bytes = randomBytes(20);
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += BASE32_ALPHABET[bytes[i] % 32];
  }
  return out;
}

function decodeBase32(secret: string): Buffer {
  const clean = secret.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function computeTotpCode(secret: string, timeStepOffset = 0): string {
  const key = decodeBase32(secret);
  const step = Math.floor(Date.now() / 1000 / 30) + timeStepOffset;
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', key).update(buf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  return String(code % 1000000).padStart(6, '0');
}

export function verifyTotpCode(secret: string, code: string): boolean {
  const trimmed = code.trim();
  if (!/^\d{6}$/.test(trimmed)) return false;
  for (const offset of [-1, 0, 1]) {
    const expected = computeTotpCode(secret, offset);
    if (timingSafeEqual(Buffer.from(trimmed), Buffer.from(expected))) {
      return true;
    }
  }
  return false;
}

export function ensureUserWallet(ownerType: 'advertiser' | 'publisher' | 'platform', ownerId: string, currency: string): string {
  const db = getDb();
  const existing = db
    .prepare('SELECT id FROM wallets WHERE owner_type = ? AND owner_id = ? AND currency = ?')
    .get(ownerType, ownerId, currency) as { id: string } | undefined;

  if (existing) return existing.id;

  const id = randomUUID();
  db.prepare(`
    INSERT INTO wallets (id, owner_type, owner_id, currency, updated_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(id, ownerType, ownerId, currency, new Date().toISOString());
  return id;
}

// ===========================================================================
// Zero-SMS Financial Security (Withdrawal PIN, TOTP, FIDO2 Passkey, SMTP OTP)
// ===========================================================================

interface PayoutPinRecord {
  hash: string;
  failedAttempts: number;
  lockedUntil: string | null;
  updatedAt: string;
}

const TRIVIAL_PINS = new Set([
  '0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999',
  '1234', '4321', '0123', '2580',
  '00000', '11111', '12345', '54321',
  '000000', '111111', '222222', '333333', '444444', '555555', '666666', '777777', '888888', '999999',
  '123456', '654321', '012345', '112233',
]);

export function validatePayoutPinFormat(pin: string): { valid: boolean; reason?: string } {
  const clean = String(pin || '').trim();
  if (!/^\d{4,6}$/.test(clean)) {
    return { valid: false, reason: 'Le Code PIN de retrait doit contenir entre 4 et 6 chiffres.' };
  }
  if (TRIVIAL_PINS.has(clean) || /^(\d)\1+$/.test(clean)) {
    return {
      valid: false,
      reason: 'Code PIN trop simple (évitez 1234, 0000 ou les chiffres identiques). Choisissez un code plus sûr.',
    };
  }
  return { valid: true };
}

function getPayoutPinKey(userId: string): string {
  return `user_payout_pin_${userId}`;
}

export function getUserPayoutPinRecord(userId: string): PayoutPinRecord | null {
  const db = getDb();
  const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(getPayoutPinKey(userId)) as
    | { value: string }
    | undefined;
  if (!row?.value) return null;
  try {
    const parsed = JSON.parse(row.value) as Partial<PayoutPinRecord>;
    if (!parsed.hash) return null;
    return {
      hash: parsed.hash,
      failedAttempts: Number(parsed.failedAttempts || 0),
      lockedUntil: parsed.lockedUntil || null,
      updatedAt: parsed.updatedAt || '',
    };
  } catch {
    return null;
  }
}

export function saveUserPayoutPin(userId: string, rawPin: string): { updatedAt: string } {
  const formatCheck = validatePayoutPinFormat(rawPin);
  if (!formatCheck.valid) {
    throw new Error(formatCheck.reason || 'Code PIN invalide.');
  }
  const db = getDb();
  const now = new Date().toISOString();
  const record: PayoutPinRecord = {
    hash: hashPassword(rawPin.trim()),
    failedAttempts: 0,
    lockedUntil: null,
    updatedAt: now,
  };
  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(getPayoutPinKey(userId), JSON.stringify(record), now);
  invalidateDynamicConfigCache(['system_settings']);
  schedulePostgresTablesSync(['system_settings'], 200);
  return { updatedAt: now };
}

export function verifyUserPayoutPin(
  userId: string,
  rawPin: string
): { valid: boolean; locked?: boolean; reason?: string } {
  const record = getUserPayoutPinRecord(userId);
  if (!record) {
    return { valid: false, reason: 'Aucun Code PIN de retrait n’est encore configuré sur votre compte.' };
  }
  if (record.lockedUntil && new Date(record.lockedUntil).getTime() > Date.now()) {
    return {
      valid: false,
      locked: true,
      reason: 'Code PIN temporairement verrouillé après plusieurs erreurs. Réessayez dans quelques minutes ou utilisez une autre méthode (E-mail / MFA / Passkey).',
    };
  }

  const db = getDb();
  const now = new Date().toISOString();
  const clean = String(rawPin || '').trim();
  if (verifyPassword(clean, record.hash)) {
    if (record.failedAttempts > 0 || record.lockedUntil) {
      const updated: PayoutPinRecord = {
        hash: record.hash,
        failedAttempts: 0,
        lockedUntil: null,
        updatedAt: record.updatedAt || now,
      };
      db.prepare('UPDATE system_settings SET value = ?, updated_at = ? WHERE key = ?').run(
        JSON.stringify(updated),
        now,
        getPayoutPinKey(userId)
      );
      invalidateDynamicConfigCache(['system_settings']);
      schedulePostgresTablesSync(['system_settings'], 300);
    }
    return { valid: true };
  }

  const nextFails = record.failedAttempts + 1;
  const shouldLock = nextFails >= 5;
  const lockedUntil = shouldLock ? new Date(Date.now() + 15 * 60 * 1000).toISOString() : null;
  const updated: PayoutPinRecord = {
    hash: record.hash,
    failedAttempts: nextFails,
    lockedUntil,
    updatedAt: record.updatedAt || now,
  };
  db.prepare('UPDATE system_settings SET value = ?, updated_at = ? WHERE key = ?').run(
    JSON.stringify(updated),
    now,
    getPayoutPinKey(userId)
  );
  invalidateDynamicConfigCache(['system_settings']);
  schedulePostgresTablesSync(['system_settings'], 250);
  return {
    valid: false,
    locked: shouldLock,
    reason: shouldLock
      ? 'Trop de tentatives de Code PIN erronées (verrouillage 15 minutes).'
      : `Code PIN de retrait incorrect (${Math.max(0, 5 - nextFails)} tentative(s) restante(s)).`,
  };
}

const consumedFinancePasskeyTokens = new Map<string, number>();

function pruneFinancePasskeyTokens() {
  const now = Date.now();
  for (const [jti, exp] of consumedFinancePasskeyTokens.entries()) {
    if (exp < now) consumedFinancePasskeyTokens.delete(jti);
  }
}

export function createFinancePasskeyToken(userId: string): { token: string; expiresAt: string } {
  const exp = Date.now() + 5 * 60 * 1000;
  const payload = Buffer.from(
    JSON.stringify({
      uid: userId,
      jti: randomUUID(),
      exp,
      scope: 'finance_withdraw',
    })
  ).toString('base64url');
  const sig = createHmac('sha256', getOtpHmacSecret()).update(`wa_fin_pk:${payload}`).digest('base64url');
  return {
    token: `${payload}.${sig}`,
    expiresAt: new Date(exp).toISOString(),
  };
}

export function consumeFinancePasskeyToken(userId: string, token: string): { valid: boolean; reason?: string } {
  pruneFinancePasskeyTokens();
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'Jeton biométrique Passkey invalide.' };
  }
  const [payload, sig] = parts;
  const expectedSig = createHmac('sha256', getOtpHmacSecret()).update(`wa_fin_pk:${payload}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false, reason: 'Signature biométrique Passkey invalide.' };
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      uid?: string;
      jti?: string;
      exp?: number;
      scope?: string;
    };
    if (parsed.scope !== 'finance_withdraw' || parsed.uid !== userId || !parsed.jti || !parsed.exp) {
      return { valid: false, reason: 'Jeton Passkey non autorisé pour ce compte.' };
    }
    if (parsed.exp < Date.now()) {
      return { valid: false, reason: 'Validation biométrique expirée. Veuillez confirmer à nouveau.' };
    }
    if (consumedFinancePasskeyTokens.has(parsed.jti)) {
      return { valid: false, reason: 'Validation biométrique déjà utilisée.' };
    }
    consumedFinancePasskeyTokens.set(parsed.jti, parsed.exp);
    return { valid: true };
  } catch {
    return { valid: false, reason: 'Jeton Passkey illisible.' };
  }
}

export interface FinancialSecurityMethodsStatus {
  hasPin: boolean;
  pinLockedUntil: string | null;
  mfaEnabled: boolean;
  passkeyCount: number;
  canUseEmailOtp: boolean;
  email: string | null;
}

export function getFinancialSecurityStatus(userId: string): FinancialSecurityMethodsStatus {
  const db = getDb();
  const user = db
    .prepare('SELECT email, email_verified, mfa_enabled FROM users WHERE id = ?')
    .get(userId) as { email: string; email_verified: number; mfa_enabled: number } | undefined;
  const pkRow = db.prepare('SELECT COUNT(*) as cnt FROM webauthn_credentials WHERE user_id = ?').get(userId) as {
    cnt: number;
  };
  const pinRec = getUserPayoutPinRecord(userId);
  const hasRealEmail = Boolean(user?.email && !user.email.endsWith('@mobile.whatsads.com') && !user.email.endsWith('.local'));
  const canUseEmailOtp = Boolean(hasRealEmail && user?.email_verified === 1);

  return {
    hasPin: Boolean(pinRec),
    pinLockedUntil: pinRec?.lockedUntil && new Date(pinRec.lockedUntil).getTime() > Date.now() ? pinRec.lockedUntil : null,
    mfaEnabled: user?.mfa_enabled === 1,
    passkeyCount: Number(pkRow?.cnt || 0),
    canUseEmailOtp,
    email: hasRealEmail ? user!.email : null,
  };
}

export function verifyFinancialWithdrawalAuth(params: {
  userId: string;
  payoutPin?: string;
  totpCode?: string;
  emailOtpCode?: string;
  financePasskeyToken?: string;
}): {
  verified: boolean;
  method?: 'pin' | 'totp' | 'email_otp' | 'passkey';
  missing?: boolean;
  locked?: boolean;
  reason?: string;
  methods: FinancialSecurityMethodsStatus;
} {
  const methods = getFinancialSecurityStatus(params.userId);
  const pin = typeof params.payoutPin === 'string' ? params.payoutPin.trim() : '';
  const totp = typeof params.totpCode === 'string' ? params.totpCode.trim() : '';
  const emailOtp = typeof params.emailOtpCode === 'string' ? params.emailOtpCode.trim() : '';
  const passkeyToken = typeof params.financePasskeyToken === 'string' ? params.financePasskeyToken.trim() : '';

  if (passkeyToken) {
    const pkCheck = consumeFinancePasskeyToken(params.userId, passkeyToken);
    if (!pkCheck.valid) {
      return { verified: false, reason: pkCheck.reason, methods };
    }
    return { verified: true, method: 'passkey', methods };
  }

  if (pin) {
    const pinCheck = verifyUserPayoutPin(params.userId, pin);
    if (!pinCheck.valid) {
      return { verified: false, locked: pinCheck.locked, reason: pinCheck.reason, methods };
    }
    return { verified: true, method: 'pin', methods };
  }

  if (totp) {
    const db = getDb();
    const u = db.prepare('SELECT mfa_enabled, mfa_secret FROM users WHERE id = ?').get(params.userId) as
      | { mfa_enabled: number; mfa_secret: string | null }
      | undefined;
    if (!u || u.mfa_enabled !== 1 || !u.mfa_secret) {
      return { verified: false, reason: 'Authenticator MFA non activé sur ce compte.', methods };
    }
    const decryptedSecret = decryptSensitivePii(u.mfa_secret);
    if (!verifyTotpCode(decryptedSecret, totp)) {
      return { verified: false, reason: 'Code Authenticator MFA (6 chiffres) incorrect.', methods };
    }
    return { verified: true, method: 'totp', methods };
  }

  if (emailOtp) {
    const db = getDb();
    const challenge = db
      .prepare(`
        SELECT id, code_hash, expires_at, attempts
        FROM otp_challenges
        WHERE user_id = ? AND channel = 'email' AND purpose = 'payout_confirm' AND verified_at IS NULL
        ORDER BY created_at DESC LIMIT 1
      `)
      .get(params.userId) as { id: string; code_hash: string; expires_at: string; attempts: number } | undefined;

    if (!challenge) {
      return { verified: false, reason: 'Aucun code e-mail de confirmation de retrait actif. Demandez un nouveau code.', methods };
    }
    const otpConfig = getOtpConfig();
    if (challenge.attempts >= otpConfig.maxAttempts) {
      return {
        verified: false,
        locked: true,
        reason: 'Trop de tentatives erronées sur le code e-mail. Demandez un nouveau code.',
        methods,
      };
    }
    if (new Date(challenge.expires_at).getTime() < Date.now()) {
      return {
        verified: false,
        reason: 'Code e-mail de confirmation expiré (validité 5 minutes). Demandez un nouveau code.',
        methods,
      };
    }
    if (!verifyOtpCodeHash(emailOtp, params.userId, challenge.code_hash)) {
      db.prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?').run(challenge.id);
      schedulePostgresTablesSync(['otp_challenges'], 250);
      const remaining = Math.max(0, otpConfig.maxAttempts - (challenge.attempts + 1));
      return {
        verified: false,
        reason:
          remaining > 0
            ? `Code e-mail incorrect (${remaining} tentative(s) restante(s)).`
            : 'Code e-mail incorrect. Limite de tentatives atteinte.',
        methods,
      };
    }
    db.prepare('UPDATE otp_challenges SET verified_at = ? WHERE id = ?').run(new Date().toISOString(), challenge.id);
    schedulePostgresTablesSync(['otp_challenges'], 250);
    return { verified: true, method: 'email_otp', methods };
  }

  return {
    verified: false,
    missing: true,
    reason: methods.hasPin
      ? 'Confirmez votre retrait avec votre Code PIN financier (4–6 chiffres), Passkey, Authenticator MFA ou OTP E-mail gratuit.'
      : 'Protégez votre retrait sans SMS : créez votre Code PIN financier (4–6 chiffres) ou confirmez par OTP E-mail / MFA / Passkey.',
    methods,
  };
}
