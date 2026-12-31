import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { getDb, withTransaction } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { ensureUserWallet, generateSessionToken, hashToken } from '../identity/auth.service.ts';
import { decryptSensitivePii, encryptSensitivePii } from '../security/piiCrypto.ts';
import { getUserPrimaryCurrency } from '../finance/ledger.service.ts';
import { resolveCampaignPricing } from '../campaigns/pricingResolver.service.ts';
import { buildWarRoomVisitorIntelligence } from '../seo/seoEngine.service.ts';

export const GENIIS_BRIDGE_CLIENT_ID = 'geniis_native_bridge';

export const GENIIS_ALLOWED_REDIRECT_URIS = [
  'https://ais-dev-rvlpkmypbnrw23z5xu2ugy-776104956198.europe-west2.run.app/auth/whatsads/callback',
  'https://ais-pre-rvlpkmypbnrw23z5xu2ugy-776104956198.europe-west2.run.app/auth/whatsads/callback',
] as const;

export const GENIIS_ALLOWED_ORIGINS = [
  'https://ais-dev-rvlpkmypbnrw23z5xu2ugy-776104956198.europe-west2.run.app',
  'https://ais-pre-rvlpkmypbnrw23z5xu2ugy-776104956198.europe-west2.run.app',
] as const;

export function normalizeBridgeRedirectUri(raw: string): string | null {
  const clean = String(raw || '').trim();
  if (!clean) return null;
  try {
    const parsed = new URL(clean);
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol !== 'https:' && !isLocalHttp) {
      return null;
    }
    if (parsed.username || parsed.password || parsed.hash) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function resolveEnvGeniisRedirectUris(): string[] {
  const uris: string[] = [];
  const rawList = String(process.env.GENIIS_REDIRECT_URIS || '').trim();
  if (rawList) {
    for (const part of rawList.split(/[\s,;]+/)) {
      const norm = normalizeBridgeRedirectUri(part);
      if (norm && !uris.includes(norm)) uris.push(norm);
    }
  }
  const rawOrigins = String(process.env.FRONTEND_BRIDGE_ORIGIN || '').trim();
  if (rawOrigins) {
    for (const part of rawOrigins.split(/[\s,;]+/)) {
      const clean = part.trim();
      if (!clean) continue;
      try {
        const u = new URL(clean);
        if (
          u.protocol === 'https:' ||
          (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'))
        ) {
          const cb = `${u.origin}/auth/whatsads/callback`;
          if (!uris.includes(cb)) uris.push(cb);
        }
      } catch {}
    }
  }
  return uris;
}

export const BRIDGE_SUPPORTED_SCOPES = [
  'wallet:read',
  'ai_studio:use',
  'campaigns:write',
  'campaigns:read',
  'analytics:read',
  'storefronts:read',
  'storefronts:write',
] as const;

export type BridgeScope = (typeof BRIDGE_SUPPORTED_SCOPES)[number];

export type BridgeWebhookEvent =
  | 'campaign.submitted'
  | 'campaign.approved'
  | 'campaign.rejected'
  | 'campaign.paused'
  | 'campaign.stats_updated'
  | 'campaign.autopilot_proposal'
  | 'campaign.autopilot_applied'
  | 'campaign.retargeted'
  | 'storefront.created'
  | 'storefront.updated';

export interface OAuthBridgeClientRow {
  id: string;
  client_id: string;
  name: string;
  client_secret_hash: string;
  redirect_uris: string;
  scopes: string;
  webhook_secret: string | null;
  active: number;
  created_at: string;
  updated_at: string;
}

export interface BridgeAccessTokenClaims {
  iss: string;
  sub: string;
  aud: string;
  jti: string;
  scope: string;
  type: 'bridge_access';
  iat: number;
  exp: number;
}

export interface BridgeCampaignStatsPayload {
  campaignId: string;
  draftId: string | null;
  status: string;
  moderationStatus?: string;
  impressions: number;
  worthVerifiedViews: number;
  clicks: number;
  leadsCaptured: number;
  spentMinor: number;
  currency: string;
}

let cachedBridgeJwtSecret: string | null = null;
const lastStatsWebhookDispatchByCampaign = new Map<string, number>();

export function isAdvertiserEligibleRole(role: string | null | undefined): boolean {
  return role === 'advertiser' || role === 'agency' || role === 'super_admin' || role === 'ops_admin';
}

export function hashBridgeClientSecret(rawSecret: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(rawSecret, salt, 32).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyBridgeClientSecret(rawSecret: string, storedHash: string): boolean {
  const cleanSecret = String(rawSecret || '');
  const cleanStored = String(storedHash || '').trim();
  if (!cleanSecret || !cleanStored) return false;

  if (cleanStored.startsWith('scrypt:')) {
    const parts = cleanStored.split(':');
    if (parts.length !== 3) return false;
    const [, salt, hexDigest] = parts;
    if (!salt || !hexDigest) return false;
    try {
      const actual = scryptSync(cleanSecret, salt, 32);
      const expected = Buffer.from(hexDigest, 'hex');
      if (actual.length !== expected.length) return false;
      return timingSafeEqual(actual, expected);
    } catch {
      return false;
    }
  }

  // SHA-256 hex digest fallback for externally hashed secrets
  if (/^[a-f0-9]{64}$/i.test(cleanStored)) {
    const actual = createHash('sha256').update(cleanSecret).digest();
    const expected = Buffer.from(cleanStored.toLowerCase(), 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  return false;
}

function getBridgeJwtSigningKey(): string {
  const envKey = (process.env.OAUTH_BRIDGE_JWT_SECRET || process.env.SESSION_SECRET || '').trim();
  if (envKey.length >= 16) return envKey;
  if (cachedBridgeJwtSecret) return cachedBridgeJwtSecret;

  try {
    const db = getDb();
    const row = db
      .prepare("SELECT value FROM system_settings WHERE key = 'oauth_bridge_jwt_key'")
      .get() as { value: string } | undefined;
    if (row?.value && row.value.length >= 32) {
      cachedBridgeJwtSecret = row.value;
      return cachedBridgeJwtSecret;
    }
    const generated = randomBytes(32).toString('hex');
    db.prepare(`
      INSERT OR IGNORE INTO system_settings (key, value, updated_at)
      VALUES ('oauth_bridge_jwt_key', ?, ?)
    `).run(generated, new Date().toISOString());
    const stored = db
      .prepare("SELECT value FROM system_settings WHERE key = 'oauth_bridge_jwt_key'")
      .get() as { value: string } | undefined;
    cachedBridgeJwtSecret = stored?.value || generated;
    schedulePostgresTablesSync(['system_settings'], 300);
    return cachedBridgeJwtSecret;
  } catch {
    cachedBridgeJwtSecret = randomBytes(32).toString('hex');
    return cachedBridgeJwtSecret;
  }
}

export interface BridgeEnvOverrides {
  clientSecretRotated?: boolean;
  webhookSecretRotated?: boolean;
  redirectUrisManaged?: boolean;
  updatedAt?: string;
}

const BRIDGE_ENV_OVERRIDE_KEY = 'bridge_geniis_env_override';

export function resolveEnvWebhookSecret(): string {
  return (
    process.env.WHATSADS_WEBHOOK_SECRET ||
    process.env.GENIIS_WEBHOOK_SECRET ||
    ''
  ).trim();
}

export function getBridgeEnvOverrides(): BridgeEnvOverrides {
  try {
    const db = getDb();
    const row = db
      .prepare('SELECT value FROM system_settings WHERE key = ?')
      .get(BRIDGE_ENV_OVERRIDE_KEY) as { value: string } | undefined;
    if (!row?.value) return {};
    const parsed = JSON.parse(row.value) as BridgeEnvOverrides;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveBridgeEnvOverrides(
  patch: Partial<BridgeEnvOverrides>,
  options?: { skipSync?: boolean }
): BridgeEnvOverrides {
  const current = getBridgeEnvOverrides();
  const next: BridgeEnvOverrides = {
    ...current,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  const db = getDb();
  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(BRIDGE_ENV_OVERRIDE_KEY, JSON.stringify(next), next.updatedAt!);
  if (!options?.skipSync) {
    schedulePostgresTablesSync(['system_settings'], 250);
  }
  return next;
}

export function ensureGeniisBridgeClientSeeded(): void {
  const db = getDb();
  const now = new Date().toISOString();
  const envClientSecret = (process.env.GENIIS_OAUTH_CLIENT_SECRET || '').trim();
  const envWebhookSecret = resolveEnvWebhookSecret();
  const overrides = getBridgeEnvOverrides();

  const existing = db
    .prepare('SELECT * FROM oauth_bridge_clients WHERE client_id = ?')
    .get(GENIIS_BRIDGE_CLIENT_ID) as OAuthBridgeClientRow | undefined;

  const envUris = resolveEnvGeniisRedirectUris();
  const initialUris = Array.from(
    new Set([
      ...envUris,
      ...(process.env.NODE_ENV === 'production' ? [] : GENIIS_ALLOWED_REDIRECT_URIS),
    ])
  );
  const allowedScopesJson = JSON.stringify([...BRIDGE_SUPPORTED_SCOPES]);

  if (!existing) {
    const secretHash = envClientSecret ? hashBridgeClientSecret(envClientSecret) : '';
    const rawWebhook = envWebhookSecret || `whsec_${randomBytes(24).toString('hex')}`;
    const encryptedWebhook = encryptSensitivePii(rawWebhook);

    db.prepare(`
      INSERT INTO oauth_bridge_clients (
        id, client_id, name, client_secret_hash, redirect_uris, scopes,
        webhook_secret, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      'bridge_client_geniis',
      GENIIS_BRIDGE_CLIENT_ID,
      'Geniis · Plateforme Agentique IA (Groupe Genuis Box)',
      secretHash,
      JSON.stringify(initialUris),
      allowedScopesJson,
      encryptedWebhook,
      now,
      now
    );
    schedulePostgresTablesSync(['oauth_bridge_clients'], 300);
    return;
  }

  let updated = false;
  let nextSecretHash = existing.client_secret_hash;
  let nextWebhookCipher = existing.webhook_secret;

  if (
    envClientSecret &&
    !overrides.clientSecretRotated &&
    !verifyBridgeClientSecret(envClientSecret, existing.client_secret_hash)
  ) {
    nextSecretHash = hashBridgeClientSecret(envClientSecret);
    updated = true;
  }
  if (envWebhookSecret && !overrides.webhookSecretRotated) {
    const currentPlain = decryptSensitivePii(existing.webhook_secret);
    if (currentPlain !== envWebhookSecret) {
      nextWebhookCipher = encryptSensitivePii(envWebhookSecret);
      updated = true;
    }
  } else if (!existing.webhook_secret) {
    nextWebhookCipher = encryptSensitivePii(`whsec_${randomBytes(24).toString('hex')}`);
    updated = true;
  }

  let parsedExistingUris: string[] = [];
  try {
    const arr = JSON.parse(existing.redirect_uris || '[]');
    if (Array.isArray(arr)) {
      parsedExistingUris = arr.map((u) => String(u || '').trim()).filter(Boolean);
    }
  } catch {}

  let nextUris = parsedExistingUris.length > 0 ? [...parsedExistingUris] : [...initialUris];
  if (parsedExistingUris.length === 0) {
    updated = true;
  }
  if (!overrides.redirectUrisManaged) {
    for (const envUri of envUris) {
      if (!nextUris.includes(envUri)) {
        nextUris.push(envUri);
        updated = true;
      }
    }
  }
  const nextUrisJson = JSON.stringify(nextUris);

  if (existing.scopes !== allowedScopesJson || updated) {
    db.prepare(`
      UPDATE oauth_bridge_clients
      SET client_secret_hash = ?,
          redirect_uris = ?,
          scopes = ?,
          webhook_secret = ?,
          updated_at = ?
      WHERE client_id = ?
    `).run(nextSecretHash, nextUrisJson, allowedScopesJson, nextWebhookCipher, now, GENIIS_BRIDGE_CLIENT_ID);
    schedulePostgresTablesSync(['oauth_bridge_clients'], 300);
  }
}

export function updateGeniisBridgeRedirectUris(rawInputs: unknown): string[] {
  ensureGeniisBridgeClientSeeded();
  const candidates: string[] = [];
  if (Array.isArray(rawInputs)) {
    for (const item of rawInputs) {
      const s = String(item || '').trim();
      if (s) candidates.push(s);
    }
  } else if (typeof rawInputs === 'string') {
    for (const part of rawInputs.split(/[\r\n,;]+/)) {
      const s = part.trim();
      if (s) candidates.push(s);
    }
  }

  const normalized: string[] = [];
  for (const c of candidates) {
    const valid = normalizeBridgeRedirectUri(c);
    if (!valid) {
      throw new Error(`Redirect URI invalide : "${c}". Utilisez une URL HTTPS complète (ex. https://app.geniis.io/auth/whatsads/callback).`);
    }
    if (!normalized.includes(valid)) {
      normalized.push(valid);
    }
  }

  if (normalized.length === 0) {
    throw new Error('Veuillez fournir au moins une URL de rappel OAuth2 (Redirect URI) valide.');
  }

  const db = getDb();
  const now = new Date().toISOString();
  db.prepare('UPDATE oauth_bridge_clients SET redirect_uris = ?, updated_at = ? WHERE client_id = ?').run(
    JSON.stringify(normalized),
    now,
    GENIIS_BRIDGE_CLIENT_ID
  );
  saveBridgeEnvOverrides({ redirectUrisManaged: true });
  schedulePostgresTablesSync(['oauth_bridge_clients'], 200);
  return normalized;
}

export function getGeniisAllowedOrigins(): string[] {
  const origins = new Set<string>();
  try {
    const db = getDb();
    const row = db
      .prepare('SELECT redirect_uris FROM oauth_bridge_clients WHERE client_id = ?')
      .get(GENIIS_BRIDGE_CLIENT_ID) as { redirect_uris: string } | undefined;
    if (row?.redirect_uris) {
      const parsed = JSON.parse(row.redirect_uris);
      if (Array.isArray(parsed)) {
        for (const u of parsed) {
          try {
            origins.add(new URL(String(u)).origin);
          } catch {}
        }
      }
    }
  } catch {}

  for (const envUri of resolveEnvGeniisRedirectUris()) {
    try {
      origins.add(new URL(envUri).origin);
    } catch {}
  }

  if (origins.size === 0 && process.env.NODE_ENV !== 'production') {
    for (const def of GENIIS_ALLOWED_ORIGINS) {
      origins.add(def);
    }
  }
  return Array.from(origins);
}

export function getBridgeClientById(clientId: string): {
  id: string;
  clientId: string;
  name: string;
  clientSecretHash: string;
  redirectUris: string[];
  scopes: string[];
  hasClientSecretConfigured: boolean;
  hasWebhookSecretConfigured: boolean;
  active: boolean;
  updatedAt: string;
} | null {
  ensureGeniisBridgeClientSeeded();
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM oauth_bridge_clients WHERE client_id = ?')
    .get(String(clientId || '').trim()) as OAuthBridgeClientRow | undefined;
  if (!row) return null;

  let redirectUris: string[] = [];
  let scopes: string[] = [];
  try {
    redirectUris = JSON.parse(row.redirect_uris || '[]');
  } catch {}
  try {
    scopes = JSON.parse(row.scopes || '[]');
  } catch {}

  const envClientSecret = (process.env.GENIIS_OAUTH_CLIENT_SECRET || '').trim();
  const envWebhookSecret = resolveEnvWebhookSecret();
  const overrides = getBridgeEnvOverrides();

  return {
    id: row.id,
    clientId: row.client_id,
    name: row.name,
    clientSecretHash: row.client_secret_hash,
    redirectUris: Array.isArray(redirectUris) ? redirectUris : [],
    scopes: Array.isArray(scopes) ? scopes : [],
    hasClientSecretConfigured: Boolean(
      (envClientSecret && !overrides.clientSecretRotated) || row.client_secret_hash
    ),
    hasWebhookSecretConfigured: Boolean(
      (envWebhookSecret && !overrides.webhookSecretRotated) || row.webhook_secret
    ),
    active: row.active === 1,
    updatedAt: row.updated_at,
  };
}

export function isBridgeClientSecretValid(
  providedSecret: string,
  client: { clientSecretHash: string }
): boolean {
  const clean = String(providedSecret || '').trim();
  if (!clean) return false;
  if (verifyBridgeClientSecret(clean, client.clientSecretHash)) {
    return true;
  }
  const overrides = getBridgeEnvOverrides();
  if (overrides.clientSecretRotated) {
    return false;
  }
  const envClientSecret = (process.env.GENIIS_OAUTH_CLIENT_SECRET || '').trim();
  if (!envClientSecret) return false;
  const envBuf = Buffer.from(envClientSecret, 'utf8');
  const providedBuf = Buffer.from(clean, 'utf8');
  return envBuf.length === providedBuf.length && timingSafeEqual(envBuf, providedBuf);
}

export function resolveWebhookSigningSecret(clientId = GENIIS_BRIDGE_CLIENT_ID): string {
  const overrides = getBridgeEnvOverrides();
  const envSecret = resolveEnvWebhookSecret();
  if (envSecret && !overrides.webhookSecretRotated) return envSecret;

  ensureGeniisBridgeClientSeeded();
  const db = getDb();
  const row = db
    .prepare('SELECT webhook_secret FROM oauth_bridge_clients WHERE client_id = ?')
    .get(clientId) as { webhook_secret: string | null } | undefined;
  const decrypted = decryptSensitivePii(row?.webhook_secret);
  if (decrypted) return decrypted;

  const generated = `whsec_${randomBytes(24).toString('hex')}`;
  db.prepare('UPDATE oauth_bridge_clients SET webhook_secret = ?, updated_at = ? WHERE client_id = ?').run(
    encryptSensitivePii(generated),
    new Date().toISOString(),
    clientId
  );
  schedulePostgresTablesSync(['oauth_bridge_clients'], 250);
  return generated;
}

export function rotateGeniisBridgeCredentials(options?: {
  rotateClientSecret?: boolean;
  rotateWebhookSecret?: boolean;
}): {
  clientId: string;
  clientSecret: string | null;
  webhookSecret: string | null;
  updatedAt: string;
} {
  ensureGeniisBridgeClientSeeded();
  const db = getDb();
  const now = new Date().toISOString();
  const doClient = options?.rotateClientSecret !== false;
  const doWebhook = options?.rotateWebhookSecret !== false;

  let plainClientSecret: string | null = null;
  let plainWebhookSecret: string | null = null;
  const overridePatch: Partial<BridgeEnvOverrides> = {};

  if (doClient) {
    plainClientSecret = `wac_sec_${randomBytes(28).toString('hex')}`;
    const hash = hashBridgeClientSecret(plainClientSecret);
    db.prepare('UPDATE oauth_bridge_clients SET client_secret_hash = ?, updated_at = ? WHERE client_id = ?').run(
      hash,
      now,
      GENIIS_BRIDGE_CLIENT_ID
    );
    overridePatch.clientSecretRotated = true;
  }
  if (doWebhook) {
    plainWebhookSecret = `whsec_${randomBytes(28).toString('hex')}`;
    db.prepare('UPDATE oauth_bridge_clients SET webhook_secret = ?, updated_at = ? WHERE client_id = ?').run(
      encryptSensitivePii(plainWebhookSecret),
      now,
      GENIIS_BRIDGE_CLIENT_ID
    );
    overridePatch.webhookSecretRotated = true;
  }

  saveBridgeEnvOverrides(overridePatch, { skipSync: true });
  schedulePostgresTablesSync(['oauth_bridge_clients', 'system_settings'], 200);
  return {
    clientId: GENIIS_BRIDGE_CLIENT_ID,
    clientSecret: plainClientSecret,
    webhookSecret: plainWebhookSecret,
    updatedAt: now,
  };
}

export function parseRequestedScopes(rawScope: unknown, allowedScopes: string[]): string[] {
  const tokens = String(rawScope || '')
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (tokens.length === 0) {
    return [...allowedScopes];
  }
  const allowedSet = new Set(allowedScopes);
  const valid = tokens.filter((s) => allowedSet.has(s));
  return Array.from(new Set(valid));
}

export function isValidPkceChallenge(challenge: string): boolean {
  return /^[A-Za-z0-9\-_]{43,128}$/.test(String(challenge || '').trim());
}

export function verifyPkceS256(codeVerifier: string, storedChallenge: string): boolean {
  const cleanVerifier = String(codeVerifier || '').trim();
  const cleanChallenge = String(storedChallenge || '').trim();
  if (!/^[A-Za-z0-9\-._~]{43,128}$/.test(cleanVerifier) || !cleanChallenge) {
    return false;
  }
  const computed = createHash('sha256').update(cleanVerifier, 'ascii').digest('base64url');
  const a = Buffer.from(computed, 'utf8');
  const b = Buffer.from(cleanChallenge, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signBridgeJwt(claims: BridgeAccessTokenClaims): string {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' }), 'utf8').toString('base64url');
  const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
  const signingInput = `${header}.${payload}`;
  const sig = createHmac('sha256', getBridgeJwtSigningKey()).update(signingInput).digest('base64url');
  return `${signingInput}.${sig}`;
}

export function verifyBridgeJwt(token: string): BridgeAccessTokenClaims | null {
  const parts = String(token || '').trim().split('.');
  if (parts.length !== 3) return null;
  const [headerB64, payloadB64, sigB64] = parts;
  if (!headerB64 || !payloadB64 || !sigB64) return null;

  const signingInput = `${headerB64}.${payloadB64}`;
  const expectedSig = createHmac('sha256', getBridgeJwtSigningKey()).update(signingInput).digest();
  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }
  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    return null;
  }

  try {
    const header = JSON.parse(Buffer.from(headerB64, 'base64url').toString('utf8')) as { alg?: string };
    if (header.alg !== 'HS256') return null;

    const claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as BridgeAccessTokenClaims;
    if (claims.iss !== 'whatsads-bridge' || claims.type !== 'bridge_access') return null;
    if (!claims.sub || !claims.jti || !claims.exp) return null;
    if (Math.floor(Date.now() / 1000) >= claims.exp) return null;
    return claims;
  } catch {
    return null;
  }
}

export function buildAdvertiserAndWalletPayload(userId: string): {
  advertiser: { id: string; email: string; displayName: string; role: string; countryCode: string };
  wallet: { available_minor: number; reserved_minor: number; currency: string };
} {
  const db = getDb();
  const user = db
    .prepare('SELECT id, email, full_name, role, country_code FROM users WHERE id = ?')
    .get(userId) as
    | { id: string; email: string; full_name: string; role: string; country_code: string }
    | undefined;
  if (!user) {
    throw new Error('Compte annonceur introuvable.');
  }

  const currency = getUserPrimaryCurrency(user.id, 'XOF');
  ensureUserWallet('advertiser', user.id, currency);
  const walletRow = db
    .prepare("SELECT available_minor, reserved_minor, currency FROM wallets WHERE owner_type = 'advertiser' AND owner_id = ? AND currency = ?")
    .get(user.id, currency) as { available_minor: number; reserved_minor: number; currency: string } | undefined;

  return {
    advertiser: {
      id: user.id,
      email: user.email,
      displayName: user.full_name,
      role: user.role,
      countryCode: user.country_code,
    },
    wallet: {
      available_minor: Number(walletRow?.available_minor || 0),
      reserved_minor: Number(walletRow?.reserved_minor || 0),
      currency: walletRow?.currency || currency,
    },
  };
}

export function issueBridgeTokenPair(params: {
  clientId: string;
  userId: string;
  scopes: string[];
  accessTtlSec?: number;
  refreshTtlDays?: number;
}): {
  access_token: string;
  refresh_token: string;
  token_type: 'Bearer';
  expires_in: number;
  scope: string;
  advertiser: { id: string; email: string; displayName: string; role: string; countryCode: string };
  wallet: { available_minor: number; reserved_minor: number; currency: string };
} {
  const db = getDb();
  const accessTtlSec = params.accessTtlSec ?? 3600;
  const refreshTtlDays = params.refreshTtlDays ?? 30;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const iatSec = Math.floor(nowMs / 1000);
  const expSec = iatSec + accessTtlSec;
  const expiresAtIso = new Date(nowMs + accessTtlSec * 1000).toISOString();
  const refreshExpiresAtIso = new Date(nowMs + refreshTtlDays * 24 * 3600 * 1000).toISOString();
  const scopeStr = params.scopes.join(' ');
  const tokenRowId = randomUUID();
  const rawRefreshToken = `wa_brt_${randomBytes(32).toString('hex')}`;
  const refreshTokenHash = hashToken(rawRefreshToken);

  const accessToken = signBridgeJwt({
    iss: 'whatsads-bridge',
    sub: params.userId,
    aud: params.clientId,
    jti: tokenRowId,
    scope: scopeStr,
    type: 'bridge_access',
    iat: iatSec,
    exp: expSec,
  });
  const accessTokenHash = hashToken(accessToken);

  db.prepare(`
    INSERT INTO oauth_bridge_tokens (
      id, client_id, user_id, scope, access_token_hash, refresh_token_hash,
      expires_at, refresh_expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    tokenRowId,
    params.clientId,
    params.userId,
    scopeStr,
    accessTokenHash,
    refreshTokenHash,
    expiresAtIso,
    refreshExpiresAtIso,
    nowIso
  );
  schedulePostgresTablesSync(['oauth_bridge_tokens'], 250);

  const account = buildAdvertiserAndWalletPayload(params.userId);
  return {
    access_token: accessToken,
    refresh_token: rawRefreshToken,
    token_type: 'Bearer',
    expires_in: accessTtlSec,
    scope: scopeStr,
    ...account,
  };
}

function isPrivateOrDisallowedIp(ipRaw: string): boolean {
  const ip = ipRaw.trim().toLowerCase();
  if (!ip) return true;
  if (ip === 'localhost' || ip === '::1' || ip === '0.0.0.0') return true;
  if (ip.startsWith('::ffff:')) {
    return isPrivateOrDisallowedIp(ip.slice(7));
  }
  const version = net.isIP(ip);
  if (version === 4) {
    const octets = ip.split('.').map((n) => Number(n));
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    return false;
  }
  if (version === 6) {
    if (ip === '::' || ip === '::1' || ip.startsWith('fe80:') || ip.startsWith('fc') || ip.startsWith('fd')) {
      return true;
    }
    return false;
  }
  return true;
}

export function validateWebhookCallbackUrl(rawUrl: unknown): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  const clean = rawUrl.trim();
  if (clean.length > 500) {
    throw new Error('webhookCallbackUrl trop longue (max 500 caractères).');
  }

  let parsed: URL;
  try {
    parsed = new URL(clean);
  } catch {
    throw new Error('webhookCallbackUrl invalide.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('webhookCallbackUrl doit utiliser le protocole HTTPS.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('webhookCallbackUrl ne doit pas contenir d’identifiants intégrés.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localhost')
  ) {
    throw new Error('webhookCallbackUrl non autorisée (hôte interne/local interdit).');
  }
  if (net.isIP(host) && isPrivateOrDisallowedIp(host)) {
    throw new Error('webhookCallbackUrl non autorisée (adresse IP privée/locale interdite).');
  }

  return parsed.toString();
}

async function verifyResolvedHostIsPublic(urlObj: URL): Promise<boolean> {
  const host = urlObj.hostname.toLowerCase();
  if (net.isIP(host)) {
    return !isPrivateOrDisallowedIp(host);
  }
  try {
    const records = await dns.lookup(host, { all: true });
    if (!records || records.length === 0) return false;
    return records.every((rec) => !isPrivateOrDisallowedIp(rec.address));
  } catch {
    return false;
  }
}

export function getCampaignBridgeStats(campaignId: string): BridgeCampaignStatsPayload | null {
  const db = getDb();
  const camp = db
    .prepare(
      'SELECT id, status, moderation_status, currency, budget_spent_minor FROM campaigns WHERE id = ?'
    )
    .get(campaignId) as
    | {
        id: string;
        status: string;
        moderation_status: string;
        currency: string;
        budget_spent_minor: number;
      }
    | undefined;
  if (!camp) return null;

  const eventCounts = db
    .prepare(`
      SELECT
        SUM(CASE WHEN event_type = 'impression' AND status = 'validated' THEN 1 ELSE 0 END) as impressions,
        SUM(CASE WHEN event_type = 'click' AND status = 'validated' THEN 1 ELSE 0 END) as clicks,
        SUM(CASE WHEN event_type IN ('lead', 'conversion') AND status = 'validated' THEN 1 ELSE 0 END) as leads_captured
      FROM tracking_events
      WHERE campaign_id = ?
    `)
    .get(campaignId) as
    | { impressions: number | null; clicks: number | null; leads_captured: number | null }
    | undefined;

  const intentRow = db
    .prepare('SELECT draft_id FROM bridge_checkout_intents WHERE campaign_id = ? ORDER BY updated_at DESC LIMIT 1')
    .get(campaignId) as { draft_id: string } | undefined;

  const worthViews = db
    .prepare(`
      SELECT COALESCE(SUM(
        CASE
          WHEN decision_code IN ('A', 'B') AND validated_billable_views > 0 THEN validated_billable_views
          WHEN decision_code IN ('A', 'B') THEN declared_views_count
          ELSE 0
        END
      ), 0) as verified_views
      FROM worth_proofs
      WHERE campaign_id = ?
    `)
    .get(campaignId) as { verified_views: number | null } | undefined;

  return {
    campaignId: camp.id,
    draftId: intentRow?.draft_id ?? null,
    status: camp.status,
    moderationStatus: camp.moderation_status,
    impressions: Number(eventCounts?.impressions || 0),
    worthVerifiedViews: Number(worthViews?.verified_views || 0),
    clicks: Number(eventCounts?.clicks || 0),
    leadsCaptured: Number(eventCounts?.leads_captured || 0),
    spentMinor: Number(camp.budget_spent_minor || 0),
    currency: camp.currency || 'XOF',
  };
}

export function verifyInboundGeniisHmacSignature(params: {
  rawBody: string;
  signatureHeader: string | undefined;
  clientId?: string;
  requireSignature?: boolean;
  method?: string;
  path?: string;
  timestampHeader?: string;
}): boolean {
  const sigHeader = String(params.signatureHeader || '').trim();
  if (!sigHeader) {
    return params.requireSignature ? false : true;
  }

  const hexProvided = sigHeader.toLowerCase().startsWith('sha256=')
    ? sigHeader.slice(7).trim()
    : sigHeader;
  if (!/^[a-f0-9]{64}$/i.test(hexProvided)) {
    return false;
  }

  const cleanTs = String(params.timestampHeader || '').trim();
  const methodUpper = String(params.method || '').trim().toUpperCase();
  const cleanPath = String(params.path || '').trim();
  const isEmptyBodyGet = methodUpper === 'GET' || (!params.rawBody && Boolean(methodUpper && cleanPath));

  if (isEmptyBodyGet && (!cleanTs || !methodUpper || !cleanPath)) {
    return false;
  }

  if (cleanTs) {
    const numTs = Number(cleanTs);
    const tsMs = Number.isFinite(numTs)
      ? numTs < 1e12
        ? numTs * 1000
        : numTs
      : Date.parse(cleanTs);
    if (!Number.isFinite(tsMs) || Math.abs(Date.now() - tsMs) > 300_000) {
      return false;
    }
  }

  const canonicalPayload = isEmptyBodyGet
    ? `${cleanTs}:${methodUpper}:${cleanPath}`
    : cleanTs
      ? `${cleanTs}:${params.rawBody}`
      : params.rawBody;

  const secret = resolveWebhookSigningSecret(params.clientId || GENIIS_BRIDGE_CLIENT_ID);
  const expected = createHmac('sha256', secret).update(canonicalPayload, 'utf8').digest('hex');

  const a = Buffer.from(hexProvided.toLowerCase(), 'utf8');
  const b = Buffer.from(expected.toLowerCase(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface GenuisSeoHandshakeClaims {
  iss: 'whatsads';
  aud: 'genuis_seo';
  type: 'genuis_seo_handshake';
  jti: string;
  sub: string;
  role: string;
  email: string;
  fullName: string;
  countryCode: string;
  canonicalSiteId: string;
  assetKind: string;
  url: string;
  label: string;
  domain: string;
  iat: number;
  exp: number;
}

export function resolveGenuisSeoBaseUrl(): string | null {
  const raw = String(process.env.GENUIS_SEO_APP_URL || process.env.GENIIS_SEO_APP_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol !== 'https:' && !isLocalHttp) {
      return null;
    }
    if (parsed.username || parsed.password) {
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

export function signGenuisSeoHandshakeToken(payload: {
  userId: string;
  role: string;
  email: string;
  fullName: string;
  countryCode?: string;
  canonicalSiteId: string;
  assetKind: string;
  url: string;
  label: string;
  domain: string;
  ttlSeconds?: number;
}): { token: string; claims: GenuisSeoHandshakeClaims; expiresAt: string } {
  const iat = Math.floor(Date.now() / 1000);
  const ttl = Math.max(60, Math.min(600, Math.round(Number(payload.ttlSeconds || 300))));
  const exp = iat + ttl;
  const claims: GenuisSeoHandshakeClaims = {
    iss: 'whatsads',
    aud: 'genuis_seo',
    type: 'genuis_seo_handshake',
    jti: randomUUID(),
    sub: payload.userId,
    role: payload.role,
    email: payload.email,
    fullName: payload.fullName.slice(0, 120),
    countryCode: (payload.countryCode || 'BJ').toUpperCase().slice(0, 2),
    canonicalSiteId: payload.canonicalSiteId,
    assetKind: payload.assetKind,
    url: payload.url,
    label: payload.label.slice(0, 140),
    domain: payload.domain.slice(0, 120),
    iat,
    exp,
  };
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify(claims)).toString('base64url');
  const signingInput = `${headerB64}.${payloadB64}`;
  const sig = createHmac('sha256', getBridgeJwtSigningKey()).update(signingInput).digest('base64url');
  return {
    token: `${signingInput}.${sig}`,
    claims,
    expiresAt: new Date(exp * 1000).toISOString(),
  };
}

export function verifyGenuisSeoHandshakeToken(token: string): GenuisSeoHandshakeClaims | null {
  try {
    const clean = String(token || '').trim();
    const parts = clean.split('.');
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;
    const signingInput = `${headerB64}.${payloadB64}`;
    const expectedSig = createHmac('sha256', getBridgeJwtSigningKey()).update(signingInput).digest();
    const actualSig = Buffer.from(sigB64, 'base64url');
    if (expectedSig.length !== actualSig.length || !timingSafeEqual(expectedSig, actualSig)) {
      return null;
    }
    const claims = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as GenuisSeoHandshakeClaims;
    const now = Math.floor(Date.now() / 1000);
    if (
      claims.iss !== 'whatsads' ||
      claims.aud !== 'genuis_seo' ||
      claims.type !== 'genuis_seo_handshake' ||
      !claims.sub ||
      !claims.canonicalSiteId ||
      !claims.exp ||
      claims.exp <= now
    ) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}

export function signOutboundWhatsAdsWebhook(rawBody: string, clientId = GENIIS_BRIDGE_CLIENT_ID): string {
  const secret = resolveWebhookSigningSecret(clientId);
  const digest = createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');
  return `sha256=${digest}`;
}

export async function dispatchBridgeWebhookEvent(params: {
  campaignId: string;
  event: BridgeWebhookEvent;
  force?: boolean;
  extraPayload?: Record<string, unknown>;
}): Promise<{ dispatched: boolean; delivered?: boolean; deliveryId?: string; httpStatus?: number; reason?: string }> {
  try {
    const db = getDb();
    const intent = db
      .prepare(`
        SELECT id, client_id, draft_id, campaign_id, geniis_organization_id, webhook_callback_url
        FROM bridge_checkout_intents
        WHERE campaign_id = ? AND webhook_callback_url IS NOT NULL AND webhook_callback_url != ''
        ORDER BY updated_at DESC
        LIMIT 1
      `)
      .get(params.campaignId) as
      | {
          id: string;
          client_id: string;
          draft_id: string;
          campaign_id: string;
          geniis_organization_id: string | null;
          webhook_callback_url: string;
        }
      | undefined;

    if (!intent) {
      return { dispatched: false, reason: 'no_bridge_webhook_configured' };
    }

    if (params.event === 'campaign.stats_updated' && !params.force) {
      const nowMs = Date.now();
      const prevMs = lastStatsWebhookDispatchByCampaign.get(params.campaignId) || 0;
      if (nowMs - prevMs < 2000) {
        return { dispatched: false, reason: 'stats_webhook_throttled' };
      }
      lastStatsWebhookDispatchByCampaign.set(params.campaignId, nowMs);
    }

    const stats = getCampaignBridgeStats(params.campaignId);
    if (!stats) {
      return { dispatched: false, reason: 'campaign_not_found' };
    }

    const payload = {
      event: params.event,
      campaignId: stats.campaignId,
      draftId: intent.draft_id,
      geniisOrganizationId: intent.geniis_organization_id,
      status: stats.status,
      moderationStatus: stats.moderationStatus,
      stats: {
        impressions: stats.impressions,
        worthVerifiedViews: stats.worthVerifiedViews,
        clicks: stats.clicks,
        leadsCaptured: stats.leadsCaptured,
        spentMinor: stats.spentMinor,
        currency: stats.currency,
      },
      ...(params.extraPayload ? params.extraPayload : {}),
      emittedAt: new Date().toISOString(),
    };

    const rawBody = JSON.stringify(payload);
    const signature = signOutboundWhatsAdsWebhook(rawBody, intent.client_id);
    const deliveryId = randomUUID();
    const nowIso = new Date().toISOString();

    let safeUrl: URL;
    try {
      const validated = validateWebhookCallbackUrl(intent.webhook_callback_url);
      if (!validated) {
        return { dispatched: false, reason: 'empty_webhook_url' };
      }
      safeUrl = new URL(validated);
      const isPublic = await verifyResolvedHostIsPublic(safeUrl);
      if (!isPublic) {
        throw new Error('Résolution DNS du webhook vers une adresse IP privée interdite.');
      }
    } catch (ssrfErr) {
      const msg = ssrfErr instanceof Error ? ssrfErr.message : 'URL webhook bloquée';
      db.prepare(`
        INSERT INTO bridge_webhook_deliveries (
          id, intent_id, campaign_id, event_name, target_url, payload_json,
          signature_header, status, http_status, response_body, attempts, created_at, delivered_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'failed', 0, ?, 1, ?, NULL)
      `).run(
        deliveryId,
        intent.id,
        intent.campaign_id,
        params.event,
        intent.webhook_callback_url,
        rawBody,
        signature,
        msg.slice(0, 400),
        nowIso
      );
      schedulePostgresTablesSync(['bridge_webhook_deliveries'], 250);
      return { dispatched: true, delivered: false, deliveryId, reason: msg };
    }

    let httpStatus = 0;
    let responseText = '';
    let delivered = false;

    try {
      const response = await fetch(safeUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-WhatsAds-Signature': signature,
          'X-WhatsAds-Event': params.event,
          'User-Agent': 'WhatsAds-Bridge-Webhook/1.0',
        },
        body: rawBody,
        redirect: 'manual',
        signal: AbortSignal.timeout(7000),
      });
      httpStatus = response.status;
      responseText = (await response.text().catch(() => '')).slice(0, 400);
      delivered = response.ok;
    } catch (netErr) {
      responseText = (netErr instanceof Error ? netErr.message : 'Webhook network error').slice(0, 400);
      delivered = false;
    }

    db.prepare(`
      INSERT INTO bridge_webhook_deliveries (
        id, intent_id, campaign_id, event_name, target_url, payload_json,
        signature_header, status, http_status, response_body, attempts, created_at, delivered_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      deliveryId,
      intent.id,
      intent.campaign_id,
      params.event,
      intent.webhook_callback_url,
      rawBody,
      signature,
      delivered ? 'sent' : 'failed',
      httpStatus,
      responseText || null,
      nowIso,
      delivered ? new Date().toISOString() : null
    );
    schedulePostgresTablesSync(['bridge_webhook_deliveries'], 250);

    return { dispatched: true, delivered, deliveryId, httpStatus };
  } catch (err) {
    return {
      dispatched: false,
      reason: err instanceof Error ? err.message : 'webhook_dispatch_error',
    };
  }
}

export function triggerBridgeWebhookAsync(params: {
  campaignId: string;
  event: BridgeWebhookEvent;
  force?: boolean;
  extraPayload?: Record<string, unknown>;
}): void {
  setImmediate(() => {
    void dispatchBridgeWebhookEvent(params).catch(() => {});
  });
}

export async function dispatchStorefrontBridgeWebhookEvent(params: {
  intentId: string;
  event: 'storefront.created' | 'storefront.updated';
  businessId: string;
  externalBusinessId?: string | null;
  slug: string;
  publicUrl: string;
  business: Record<string, unknown>;
}): Promise<{ dispatched: boolean; delivered?: boolean; deliveryId?: string; httpStatus?: number; reason?: string }> {
  try {
    const db = getDb();
    const intent = db
      .prepare(`
        SELECT id, client_id, geniis_organization_id, webhook_callback_url
        FROM bridge_checkout_intents
        WHERE id = ? AND webhook_callback_url IS NOT NULL AND webhook_callback_url != ''
        LIMIT 1
      `)
      .get(params.intentId) as
      | {
          id: string;
          client_id: string;
          geniis_organization_id: string | null;
          webhook_callback_url: string;
        }
      | undefined;

    if (!intent) {
      return { dispatched: false, reason: 'no_bridge_webhook_configured' };
    }

    const payload = {
      event: params.event,
      intentId: intent.id,
      geniisOrganizationId: intent.geniis_organization_id,
      externalBusinessId: params.externalBusinessId || null,
      businessId: params.businessId,
      slug: params.slug,
      publicUrl: params.publicUrl,
      storefront: params.business,
      emittedAt: new Date().toISOString(),
    };

    const rawBody = JSON.stringify(payload);
    const signature = signOutboundWhatsAdsWebhook(rawBody, intent.client_id);
    const deliveryId = randomUUID();
    const nowIso = new Date().toISOString();

    let safeUrl: URL;
    try {
      const validated = validateWebhookCallbackUrl(intent.webhook_callback_url);
      if (!validated) return { dispatched: false, reason: 'empty_webhook_url' };
      safeUrl = new URL(validated);
      const isPublic = await verifyResolvedHostIsPublic(safeUrl);
      if (!isPublic) {
        throw new Error('Résolution DNS du webhook vers une adresse IP privée interdite.');
      }
    } catch (ssrfErr) {
      const msg = ssrfErr instanceof Error ? ssrfErr.message : 'URL webhook bloquée';
      db.prepare(`
        INSERT INTO bridge_webhook_deliveries (
          id, intent_id, campaign_id, event_name, target_url, payload_json,
          signature_header, status, http_status, response_body, attempts, created_at, delivered_at
        ) VALUES (?, ?, NULL, ?, ?, ?, ?, 'failed', 0, ?, 1, ?, NULL)
      `).run(deliveryId, intent.id, params.event, intent.webhook_callback_url, rawBody, signature, msg.slice(0, 400), nowIso);
      schedulePostgresTablesSync(['bridge_webhook_deliveries'], 250);
      return { dispatched: true, delivered: false, deliveryId, reason: msg };
    }

    let httpStatus = 0;
    let responseText = '';
    let delivered = false;
    try {
      const response = await fetch(safeUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-WhatsAds-Signature': signature,
          'X-WhatsAds-Event': params.event,
          'User-Agent': 'WhatsAds-Bridge-Webhook/1.0',
        },
        body: rawBody,
        redirect: 'manual',
        signal: AbortSignal.timeout(7000),
      });
      httpStatus = response.status;
      responseText = (await response.text().catch(() => '')).slice(0, 400);
      delivered = response.ok;
    } catch (netErr) {
      responseText = (netErr instanceof Error ? netErr.message : 'Webhook network error').slice(0, 400);
      delivered = false;
    }

    db.prepare(`
      INSERT INTO bridge_webhook_deliveries (
        id, intent_id, campaign_id, event_name, target_url, payload_json,
        signature_header, status, http_status, response_body, attempts, created_at, delivered_at
      ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      deliveryId,
      intent.id,
      params.event,
      intent.webhook_callback_url,
      rawBody,
      signature,
      delivered ? 'sent' : 'failed',
      httpStatus,
      responseText || null,
      nowIso,
      delivered ? new Date().toISOString() : null
    );
    schedulePostgresTablesSync(['bridge_webhook_deliveries'], 250);
    return { dispatched: true, delivered, deliveryId, httpStatus };
  } catch (err) {
    return { dispatched: false, reason: err instanceof Error ? err.message : 'storefront_webhook_error' };
  }
}

export function triggerStorefrontBridgeWebhookAsync(params: {
  intentId: string;
  event: 'storefront.created' | 'storefront.updated';
  businessId: string;
  externalBusinessId?: string | null;
  slug: string;
  publicUrl: string;
  business: Record<string, unknown>;
}): void {
  setImmediate(() => {
    void dispatchStorefrontBridgeWebhookEvent(params).catch(() => {});
  });
}

// ===========================================================================
// 5) WORTH DELIVERABLE PREDICTOR & BUDGET SIMULATOR
// ===========================================================================

export interface WorthDeliverablePrediction {
  budgetTotalMinor: number;
  unitPriceMinor: number;
  currency: string;
  countryCode: string;
  channelType: string;
  billingModel: string;
  estimatedWorthViewsMin: number;
  estimatedWorthViewsMax: number;
  estimatedClicksMin: number;
  estimatedClicksMax: number;
  estimatedLeadsMin: number;
  estimatedLeadsMax: number;
  estimatedDeliveryHoursMin: number;
  estimatedDeliveryHoursMax: number;
  activePublishersInZone: number;
  historicalValidationRatePct: number;
  confidenceLevel: 'high' | 'medium' | 'baseline';
  escrowProtectionPct: number;
  summaryText: string;
}

const CHANNEL_BENCHMARK_CTR: Record<string, number> = {
  whatsapp_status: 0.038,
  whatsapp_channel: 0.032,
  telegram: 0.035,
  tiktok: 0.024,
  instagram: 0.026,
  youtube: 0.019,
  facebook: 0.022,
};

export function predictCampaignWorthDeliverables(params: {
  budgetTotalMinor: number;
  unitPriceMinor?: number;
  currency?: string;
  countryCode?: string;
  channelType?: string;
  billingModel?: string;
  durationDays?: number;
}): WorthDeliverablePrediction {
  const db = getDb();
  const countryCode = String(params.countryCode || 'BJ').trim().toUpperCase().slice(0, 4) || 'BJ';
  const channelType = String(params.channelType || 'whatsapp_status').trim().toLowerCase() || 'whatsapp_status';
  const billingModel = String(params.billingModel || 'CPV').trim().toUpperCase() || 'CPV';
  const durationDays = Math.max(1, Math.min(90, Math.round(Number(params.durationDays || 3))));
  const resolvedPricing = resolveCampaignPricing({
    countryCode,
    channelType,
    billingModel,
  });
  const unitPriceMinor = Math.max(
    1,
    Number(params.unitPriceMinor || resolvedPricing.effectiveRecommendedMinor || resolvedPricing.minRateMinor || 15)
  );
  const currency = String(params.currency || resolvedPricing.currency || 'XOF').toUpperCase();
  const budgetTotalMinor = Math.max(unitPriceMinor, Math.round(Number(params.budgetTotalMinor || unitPriceMinor * 100)));

  // Real zone publisher count & audience pool
  let activePublishersInZone = 0;
  let zoneTotalAudience = 0;
  try {
    const pubStats = db
      .prepare(`
        SELECT COUNT(*) as cnt, COALESCE(SUM(pp.declared_audience_size), 0) as aud
        FROM publisher_profiles pp
        JOIN users u ON u.id = pp.user_id
        WHERE u.status = 'active'
          AND (UPPER(pp.country_code) = ? OR pp.verification_status = 'verified')
      `)
      .get(countryCode) as { cnt: number; aud: number } | undefined;
    activePublishersInZone = Number(pubStats?.cnt || 0);
    zoneTotalAudience = Number(pubStats?.aud || 0);
  } catch {}

  // Real historical WORTH approval ratio & tracking CTR if enough proofs exist
  let totalProofs = 0;
  let historicalValidationRatePct = 92;
  let historicalCtr = CHANNEL_BENCHMARK_CTR[channelType] || 0.03;
  try {
    const wp = db
      .prepare(`
        SELECT COUNT(*) as cnt,
               COALESCE(SUM(CASE WHEN decision_code IN ('A','B','C') THEN 1 ELSE 0 END), 0) as ok_cnt
        FROM worth_proofs
      `)
      .get() as { cnt: number; ok_cnt: number } | undefined;
    totalProofs = Number(wp?.cnt || 0);
    if (totalProofs >= 5 && wp && wp.ok_cnt > 0) {
      historicalValidationRatePct = Math.max(70, Math.min(99, Math.round((wp.ok_cnt / totalProofs) * 100)));
    }
    const te = db
      .prepare(`
        SELECT
          COUNT(CASE WHEN te.event_type = 'impression' AND te.status = 'validated' THEN 1 END) as imp,
          COUNT(CASE WHEN te.event_type = 'click' AND te.status = 'validated' THEN 1 END) as clk
        FROM tracking_events te
        JOIN campaigns c ON c.id = te.campaign_id
        WHERE LOWER(c.channel_type) = ?
      `)
      .get(channelType) as { imp: number; clk: number } | undefined;
    if (te && Number(te.imp || 0) >= 50 && Number(te.clk || 0) > 0) {
      const measuredCtr = Number(te.clk) / Number(te.imp);
      historicalCtr = Math.max(0.01, Math.min(0.12, Number(measuredCtr.toFixed(4))));
    }
  } catch {}

  // Compute expected certified WORTH views & clicks from billing model
  // Net spendable after standard commission (~15%) goes directly into certified outcomes
  const effectiveNetBudget = budgetTotalMinor * 0.85;
  let baseViews = 0;
  let baseClicks = 0;
  let baseLeads = 0;

  if (billingModel === 'CPV') {
    baseViews = Math.round(effectiveNetBudget / unitPriceMinor);
    baseClicks = Math.round(baseViews * historicalCtr);
    baseLeads = Math.max(1, Math.round(baseClicks * 0.16));
  } else if (billingModel === 'CPM') {
    baseViews = Math.round((effectiveNetBudget / unitPriceMinor) * 1000);
    baseClicks = Math.round(baseViews * historicalCtr);
    baseLeads = Math.max(1, Math.round(baseClicks * 0.15));
  } else if (billingModel === 'CPC') {
    baseClicks = Math.max(1, Math.round(effectiveNetBudget / unitPriceMinor));
    baseViews = Math.round(baseClicks / Math.max(0.015, historicalCtr));
    baseLeads = Math.max(1, Math.round(baseClicks * 0.22));
  } else if (billingModel === 'CPL' || billingModel === 'CPA') {
    baseLeads = Math.max(1, Math.round(effectiveNetBudget / unitPriceMinor));
    baseClicks = Math.round(baseLeads * 4.5);
    baseViews = Math.round(baseClicks / Math.max(0.015, historicalCtr));
  } else {
    // CPD / FORFAIT / HYBRIDE
    baseViews = Math.max(250, Math.round(effectiveNetBudget / Math.max(5, Math.min(unitPriceMinor, 25))));
    baseClicks = Math.max(5, Math.round(baseViews * historicalCtr));
    baseLeads = Math.max(1, Math.round(baseClicks * 0.18));
  }

  const estimatedWorthViewsMin = Math.max(10, Math.round(baseViews * 0.88));
  const estimatedWorthViewsMax = Math.max(estimatedWorthViewsMin + 5, Math.round(baseViews * 1.18));
  const estimatedClicksMin = Math.max(1, Math.round(baseClicks * 0.82));
  const estimatedClicksMax = Math.max(estimatedClicksMin + 2, Math.round(baseClicks * 1.24));
  const estimatedLeadsMin = Math.max(0, Math.floor(baseLeads * 0.75));
  const estimatedLeadsMax = Math.max(estimatedLeadsMin + 1, Math.ceil(baseLeads * 1.3));

  const speedFactor = activePublishersInZone >= 15 || zoneTotalAudience >= 15_000 ? 1 : activePublishersInZone >= 5 ? 1.35 : 1.75;
  const estimatedDeliveryHoursMin = Math.max(6, Math.round(Math.min(durationDays * 24, 12 * speedFactor)));
  const estimatedDeliveryHoursMax = Math.max(
    estimatedDeliveryHoursMin + 12,
    Math.round(Math.max(durationDays * 24, 24 * speedFactor))
  );

  const confidenceLevel: 'high' | 'medium' | 'baseline' =
    totalProofs >= 20 && activePublishersInZone >= 8
      ? 'high'
      : totalProofs >= 5 || activePublishersInZone >= 3
      ? 'medium'
      : 'baseline';

  return {
    budgetTotalMinor,
    unitPriceMinor,
    currency,
    countryCode,
    channelType,
    billingModel,
    estimatedWorthViewsMin,
    estimatedWorthViewsMax,
    estimatedClicksMin,
    estimatedClicksMax,
    estimatedLeadsMin,
    estimatedLeadsMax,
    estimatedDeliveryHoursMin,
    estimatedDeliveryHoursMax,
    activePublishersInZone,
    historicalValidationRatePct,
    confidenceLevel,
    escrowProtectionPct: 100,
    summaryText: `${estimatedWorthViewsMin.toLocaleString('fr-FR')} à ${estimatedWorthViewsMax.toLocaleString('fr-FR')} vues certifiées WORTH et ~${estimatedClicksMin.toLocaleString('fr-FR')}–${estimatedClicksMax.toLocaleString('fr-FR')} clics estimés (${estimatedDeliveryHoursMin}h–${estimatedDeliveryHoursMax}h) sous séquestre intégral.`,
  };
}

// ===========================================================================
// 6) AUTOPILOT CAMPAGNE (AGENT GENIIS + ACCORD HUMAIN EN 1 CLIC)
// ===========================================================================

export interface BridgeAutopilotProposalView {
  id: string;
  campaignId: string;
  campaignTitle: string;
  intentId: string | null;
  geniisOrganizationId: string | null;
  agentRole: string | null;
  triggerReason: string;
  diagnosisSummary: string;
  proposedAction: string;
  proposedPayload: Record<string, unknown>;
  status: 'pending_approval' | 'approved_applied' | 'rejected' | 'expired';
  decidedByActor: string | null;
  decisionNote: string | null;
  decidedAt: string | null;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export async function createAndDispatchAutopilotProposal(params: {
  campaignId: string;
  userId: string;
  agentRole?: string;
  forceTrigger?: string;
  proposedCreativeOverride?: {
    headline?: string;
    bodyText?: string;
    ctaText?: string;
    mediaUrl?: string;
  };
}): Promise<{ proposal: BridgeAutopilotProposalView; webhookResult: { dispatched: boolean; delivered?: boolean; deliveryId?: string; reason?: string } }> {
  const db = getDb();
  const camp = db
    .prepare(`
      SELECT id, advertiser_user_id, title, objective, channel_type, billing_model,
             country_code, currency, budget_total_minor, budget_spent_minor,
             creative_json, targeting_summary, status, moderation_status, created_at
      FROM campaigns
      WHERE id = ?
    `)
    .get(params.campaignId) as
    | {
        id: string;
        advertiser_user_id: string;
        title: string;
        objective: string;
        channel_type: string;
        billing_model: string;
        country_code: string;
        currency: string;
        budget_total_minor: number;
        budget_spent_minor: number;
        creative_json: string;
        targeting_summary: string;
        status: string;
        moderation_status: string;
        created_at: string;
      }
    | undefined;

  if (!camp) {
    throw new Error('Campagne introuvable.');
  }
  if (camp.advertiser_user_id !== params.userId) {
    throw new Error('Cette campagne n’appartient pas à l’annonceur Geniis connecté.');
  }

  const stats = getCampaignBridgeStats(camp.id);
  const impressions = Number(stats?.impressions || 0);
  const worthViews = Number(stats?.worthVerifiedViews || 0);
  const clicks = Number(stats?.clicks || 0);
  const effectiveViews = Math.max(impressions, worthViews);
  const ctrPct = effectiveViews > 0 ? Number(((clicks / effectiveViews) * 100).toFixed(2)) : 0;
  const spentRatioPct =
    camp.budget_total_minor > 0 ? Math.round((camp.budget_spent_minor / camp.budget_total_minor) * 100) : 0;

  let currentCreative: Record<string, unknown> = {};
  try {
    currentCreative = JSON.parse(camp.creative_json || '{}') as Record<string, unknown>;
  } catch {}

  const intentRow = db
    .prepare(
      'SELECT id, geniis_organization_id FROM bridge_checkout_intents WHERE campaign_id = ? ORDER BY updated_at DESC LIMIT 1'
    )
    .get(camp.id) as { id: string; geniis_organization_id: string | null } | undefined;

  let triggerReason = params.forceTrigger || 'creative_optimization_opportunity';
  let proposedAction = 'swap_creative_variant';
  let diagnosisSummary = `CTR actuel à ${ctrPct}% (${clicks} clics / ${effectiveViews} vues, budget consommé ${spentRatioPct}%). L’agent recommande un renouvellement d’accroche pour capter de nouveaux clics sans modifier le budget séquestré.`;
  let estimatedLiftPct = 22;

  if (!params.forceTrigger) {
    if (effectiveViews >= 150 && ctrPct < 1.8) {
      triggerReason = 'low_ctr_creative_fatigue';
      diagnosisSummary = `Fatigue créative détectée : CTR de ${ctrPct}% sur ${effectiveViews} vues. Une nouvelle accroche orientée urgence/bénéfice devrait relever le taux de clic de +25 % à +35 %.`;
      estimatedLiftPct = 30;
    } else if (spentRatioPct >= 65 && ctrPct >= 2.5) {
      triggerReason = 'high_momentum_peak_slot';
      proposedAction = 'boost_creative_cta';
      diagnosisSummary = `Forte traction détectée (${ctrPct}% CTR, ${spentRatioPct}% du budget engagé). L’agent propose d’accentuer l’appel à l’action final sans dépasser le budget séquestré (#ESC).`;
      estimatedLiftPct = 18;
    }
  }

  const baseHeadline = String(currentCreative.headline || camp.title).trim();
  const baseBody = String(currentCreative.bodyText || '').trim();
  const nextHeadline =
    params.proposedCreativeOverride?.headline?.trim() ||
    (baseHeadline.includes('Offre') ? `${baseHeadline} · Accès Direct` : `🔥 ${baseHeadline} — Offre vérifiée`).slice(0, 140);
  const nextBodyText =
    params.proposedCreativeOverride?.bodyText?.trim() ||
    (baseBody
      ? `${baseBody}\n\n⚡ Réponse immédiate et disponibilité limitée aujourd’hui.`
      : `Découvrez ${camp.title} directement via WhatsAds · Réponse rapide garantie.`).slice(0, 600);
  const nextCtaText =
    params.proposedCreativeOverride?.ctaText?.trim() ||
    (String(currentCreative.ctaText || '').toLowerCase().includes('profiter') ? 'Réserver maintenant' : 'En profiter maintenant');
  const nextMediaUrl = params.proposedCreativeOverride?.mediaUrl?.trim() || String(currentCreative.mediaUrl || '');

  const proposalId = randomUUID();
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 72 * 3600 * 1000).toISOString();
  const proposedPayload = {
    newHeadline: nextHeadline,
    newBodyText: nextBodyText,
    newCtaText: nextCtaText,
    newMediaUrl: nextMediaUrl,
    estimatedLiftPct,
    additionalCostMinor: 0,
    metricsSnapshot: {
      effectiveViews,
      clicks,
      ctrPct,
      spentRatioPct,
    },
  };

  db.prepare(`
    INSERT INTO bridge_autopilot_proposals (
      id, campaign_id, intent_id, user_id, geniis_organization_id, agent_role,
      trigger_reason, diagnosis_summary, proposed_action, proposed_payload_json,
      status, expires_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_approval', ?, ?, ?)
  `).run(
    proposalId,
    camp.id,
    intentRow?.id ?? null,
    params.userId,
    intentRow?.geniis_organization_id ?? null,
    params.agentRole?.trim().slice(0, 64) || 'geniis_marketing_agent',
    triggerReason,
    diagnosisSummary,
    proposedAction,
    JSON.stringify(proposedPayload),
    expiresAt,
    nowIso,
    nowIso
  );
  schedulePostgresTablesSync(['bridge_autopilot_proposals'], 200);

  const proposal: BridgeAutopilotProposalView = {
    id: proposalId,
    campaignId: camp.id,
    campaignTitle: camp.title,
    intentId: intentRow?.id ?? null,
    geniisOrganizationId: intentRow?.geniis_organization_id ?? null,
    agentRole: params.agentRole?.trim().slice(0, 64) || 'geniis_marketing_agent',
    triggerReason,
    diagnosisSummary,
    proposedAction,
    proposedPayload,
    status: 'pending_approval',
    decidedByActor: null,
    decisionNote: null,
    decidedAt: null,
    expiresAt,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const webhookResult = await dispatchBridgeWebhookEvent({
    campaignId: camp.id,
    event: 'campaign.autopilot_proposal',
    force: true,
    extraPayload: {
      proposal: {
        proposalId,
        agentRole: proposal.agentRole,
        triggerReason,
        diagnosisSummary,
        proposedAction,
        proposedCreative: {
          headline: nextHeadline,
          bodyText: nextBodyText,
          ctaText: nextCtaText,
          mediaUrl: nextMediaUrl || null,
        },
        estimatedLiftPct,
        additionalCostMinor: 0,
        expiresAt,
      },
    },
  });

  return { proposal, webhookResult };
}

export function listBridgeAutopilotProposals(params: {
  userId: string;
  geniisOrganizationId?: string | null;
  status?: string | null;
}): BridgeAutopilotProposalView[] {
  const db = getDb();
  const clauses = ['p.user_id = ?'];
  const args: (string | number)[] = [params.userId];
  if (params.geniisOrganizationId) {
    clauses.push('p.geniis_organization_id = ?');
    args.push(params.geniisOrganizationId);
  }
  if (params.status && params.status !== 'all') {
    clauses.push('p.status = ?');
    args.push(params.status);
  }

  const rows = db
    .prepare(`
      SELECT p.*, c.title as campaign_title
      FROM bridge_autopilot_proposals p
      JOIN campaigns c ON c.id = p.campaign_id
      WHERE ${clauses.join(' AND ')}
      ORDER BY p.created_at DESC
      LIMIT 50
    `)
    .all(...args) as Array<{
    id: string;
    campaign_id: string;
    campaign_title: string;
    intent_id: string | null;
    geniis_organization_id: string | null;
    agent_role: string | null;
    trigger_reason: string;
    diagnosis_summary: string;
    proposed_action: string;
    proposed_payload_json: string;
    status: BridgeAutopilotProposalView['status'];
    decided_by_actor: string | null;
    decision_note: string | null;
    decided_at: string | null;
    expires_at: string;
    created_at: string;
    updated_at: string;
  }>;

  return rows.map((r) => {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(r.proposed_payload_json || '{}') as Record<string, unknown>;
    } catch {}
    const isExpired =
      r.status === 'pending_approval' && new Date(r.expires_at).getTime() <= Date.now();
    return {
      id: r.id,
      campaignId: r.campaign_id,
      campaignTitle: r.campaign_title,
      intentId: r.intent_id,
      geniisOrganizationId: r.geniis_organization_id,
      agentRole: r.agent_role,
      triggerReason: r.trigger_reason,
      diagnosisSummary: r.diagnosis_summary,
      proposedAction: r.proposed_action,
      proposedPayload: parsed,
      status: isExpired ? 'expired' : r.status,
      decidedByActor: r.decided_by_actor,
      decisionNote: r.decision_note,
      decidedAt: r.decided_at,
      expiresAt: r.expires_at,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  });
}

export function decideAutopilotProposal(params: {
  proposalId: string;
  userId: string;
  decision: 'approve' | 'reject';
  actorName?: string;
  note?: string;
}): BridgeAutopilotProposalView {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT p.*, c.title as campaign_title, c.creative_json, c.variants_json
      FROM bridge_autopilot_proposals p
      JOIN campaigns c ON c.id = p.campaign_id
      WHERE p.id = ?
    `)
    .get(params.proposalId) as
    | {
        id: string;
        campaign_id: string;
        campaign_title: string;
        intent_id: string | null;
        user_id: string;
        geniis_organization_id: string | null;
        agent_role: string | null;
        trigger_reason: string;
        diagnosis_summary: string;
        proposed_action: string;
        proposed_payload_json: string;
        status: string;
        expires_at: string;
        created_at: string;
        creative_json: string;
        variants_json: string;
      }
    | undefined;

  if (!row) {
    throw new Error('Proposition Autopilot introuvable.');
  }
  if (row.user_id !== params.userId) {
    throw new Error('Accès refusé à cette proposition Autopilot.');
  }
  if (row.status !== 'pending_approval') {
    throw new Error(`Cette proposition a déjà été traitée (${row.status}).`);
  }
  if (new Date(row.expires_at).getTime() <= Date.now()) {
    db.prepare("UPDATE bridge_autopilot_proposals SET status = 'expired', updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      row.id
    );
    throw new Error('Cette proposition Autopilot a expiré.');
  }

  let proposedPayload: Record<string, unknown> = {};
  try {
    proposedPayload = JSON.parse(row.proposed_payload_json || '{}') as Record<string, unknown>;
  } catch {}

  const nowIso = new Date().toISOString();
  const nextStatus: BridgeAutopilotProposalView['status'] =
    params.decision === 'approve' ? 'approved_applied' : 'rejected';
  const actor = params.actorName?.trim().slice(0, 120) || 'geniis_human_approver';
  const note = params.note?.trim().slice(0, 300) || null;

  withTransaction((txDb) => {
    if (params.decision === 'approve') {
      let currentCreative: Record<string, unknown> = {};
      let currentVariants: Array<Record<string, unknown>> = [];
      try {
        currentCreative = JSON.parse(row.creative_json || '{}') as Record<string, unknown>;
      } catch {}
      try {
        const parsedVars = JSON.parse(row.variants_json || '[]');
        if (Array.isArray(parsedVars)) currentVariants = parsedVars;
      } catch {}

      currentVariants.push({
        ...currentCreative,
        archivedAt: nowIso,
        reason: 'replaced_by_geniis_autopilot',
      });

      const updatedCreative = {
        ...currentCreative,
        headline: String(proposedPayload.newHeadline || currentCreative.headline || row.campaign_title),
        bodyText: String(proposedPayload.newBodyText || currentCreative.bodyText || ''),
        ctaText: String(proposedPayload.newCtaText || currentCreative.ctaText || 'Découvrir'),
        mediaUrl: String(proposedPayload.newMediaUrl || currentCreative.mediaUrl || ''),
        autopilotProposalId: row.id,
        autopilotUpdatedAt: nowIso,
      };

      txDb
        .prepare('UPDATE campaigns SET creative_json = ?, variants_json = ?, updated_at = ? WHERE id = ?')
        .run(
          JSON.stringify(updatedCreative),
          JSON.stringify(currentVariants.slice(-10)),
          nowIso,
          row.campaign_id
        );
    }

    txDb
      .prepare(`
        UPDATE bridge_autopilot_proposals
        SET status = ?, decided_by_actor = ?, decision_note = ?, decided_at = ?, updated_at = ?
        WHERE id = ?
      `)
      .run(nextStatus, actor, note, nowIso, nowIso, row.id);
  });

  schedulePostgresTablesSync(['campaigns', 'bridge_autopilot_proposals'], 200);

  if (params.decision === 'approve') {
    triggerBridgeWebhookAsync({
      campaignId: row.campaign_id,
      event: 'campaign.autopilot_applied',
      force: true,
      extraPayload: {
        proposalId: row.id,
        decidedByActor: actor,
        appliedAt: nowIso,
      },
    });
  }

  return {
    id: row.id,
    campaignId: row.campaign_id,
    campaignTitle: row.campaign_title,
    intentId: row.intent_id,
    geniisOrganizationId: row.geniis_organization_id,
    agentRole: row.agent_role,
    triggerReason: row.trigger_reason,
    diagnosisSummary: row.diagnosis_summary,
    proposedAction: row.proposed_action,
    proposedPayload,
    status: nextStatus,
    decidedByActor: actor,
    decisionNote: note,
    decidedAt: nowIso,
    expiresAt: row.expires_at,
    createdAt: row.created_at,
    updatedAt: nowIso,
  };
}

// ===========================================================================
// 7) MULTI-ENTREPRISES GENIIS & GENUIS ANALYTICS DEDICATED REPORT
// ===========================================================================

export function listBridgeOrganizationsSummary(userId: string): Array<{
  geniisOrganizationId: string;
  intentsCount: number;
  submittedCampaignsCount: number;
  activeCampaignsCount: number;
  totalBudgetReservedMinor: number;
  totalSpentMinor: number;
  pendingAutopilotCount: number;
  currency: string;
  lastActivityAt: string;
}> {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT
        COALESCE(b.geniis_organization_id, 'default_workspace') as org_id,
        COUNT(DISTINCT b.id) as intents_count,
        COUNT(DISTINCT b.campaign_id) as campaigns_count,
        COUNT(DISTINCT CASE WHEN c.status = 'active' THEN c.id END) as active_count,
        COALESCE(SUM(CASE WHEN c.id IS NOT NULL THEN c.budget_total_minor ELSE 0 END), 0) as reserved_minor,
        COALESCE(SUM(CASE WHEN c.id IS NOT NULL THEN c.budget_spent_minor ELSE 0 END), 0) as spent_minor,
        MAX(b.currency) as currency,
        MAX(b.updated_at) as last_activity_at
      FROM bridge_checkout_intents b
      LEFT JOIN campaigns c ON c.id = b.campaign_id
      WHERE b.user_id = ?
      GROUP BY COALESCE(b.geniis_organization_id, 'default_workspace')
      ORDER BY last_activity_at DESC
    `)
    .all(userId) as Array<{
    org_id: string;
    intents_count: number;
    campaigns_count: number;
    active_count: number;
    reserved_minor: number;
    spent_minor: number;
    currency: string | null;
    last_activity_at: string;
  }>;

  return rows.map((r) => {
    const pendingRow = db
      .prepare(`
        SELECT COUNT(*) as cnt
        FROM bridge_autopilot_proposals
        WHERE user_id = ?
          AND COALESCE(geniis_organization_id, 'default_workspace') = ?
          AND status = 'pending_approval'
      `)
      .get(userId, r.org_id) as { cnt: number } | undefined;

    return {
      geniisOrganizationId: r.org_id,
      intentsCount: Number(r.intents_count || 0),
      submittedCampaignsCount: Number(r.campaigns_count || 0),
      activeCampaignsCount: Number(r.active_count || 0),
      totalBudgetReservedMinor: Number(r.reserved_minor || 0),
      totalSpentMinor: Number(r.spent_minor || 0),
      pendingAutopilotCount: Number(pendingRow?.cnt || 0),
      currency: r.currency || 'XOF',
      lastActivityAt: r.last_activity_at,
    };
  });
}

export interface GeniisTrafficAnalyticsReport {
  days: number;
  humanTraffic: {
    visitors30d: number;
    visitors7d: number;
    pageviews30d: number;
    pageviews7d: number;
    newVisitors30d: number;
    returningVisitors30d: number;
    avgDwellSec: number;
    avgScrollPct: number;
    geniisShareOfTrafficPct: number;
    topLandingPages: Array<{ pagePath: string; hits: number; avgDwellSec: number }>;
    byCountry: Array<{ countryCode: string; hits: number }>;
    byDevice: Array<{ deviceType: string; hits: number }>;
    dailyTrend: Array<{ day: string; geniisHits: number; totalSiteHits: number }>;
  };
  bridgeFunnel: {
    oauthStartedCount: number;
    linkedAdvertisersCount: number;
    studioGenerationsCount: number;
    preparedIntentsCount: number;
    submittedCampaignsCount: number;
    overallConversionPct: number;
  };
  organizationsAndAgents: {
    linkedOrganizationsCount: number;
    activeTokensCount: number;
    autopilotPendingCount: number;
    autopilotAppliedCount: number;
    webhooksSentCount: number;
    webhooksFailedCount: number;
    topOrganizations: Array<{
      geniisOrganizationId: string;
      intentsCount: number;
      submittedCount: number;
      budgetReservedMinor: number;
      currency: string;
      lastActivityAt: string;
    }>;
  };
  revenueAttribution: {
    totalEscrowReservedMinor: number;
    totalSpentMinor: number;
    primaryCurrency: string;
    geniisShareOfPlatformBudgetPct: number;
    worthVerifiedViews: number;
    validatedImpressions: number;
    validatedClicks: number;
    leadsCaptured: number;
  };
  hotBuyers: Array<{
    visitorKey: string;
    displayLabel: string;
    isGeniisOrigin: boolean;
    intentScore: number;
    intentTemperature: 'brulant' | 'chaud' | 'tiede' | 'froid';
    probablePersona: string;
    primaryObjective: string;
    frictionPoint: string | null;
    recommendedNextAction: string;
    countryCode: string;
    city: string;
    totalTimeSec: number;
    lastSeenAt: string;
  }>;
}

export function buildGeniisTrafficAnalyticsReport(days = 30): GeniisTrafficAnalyticsReport {
  const db = getDb();
  const safeDays = Math.max(1, Math.min(90, Math.round(days || 30)));
  const since30d = new Date(Date.now() - safeDays * 86_400_000).toISOString();
  const since7d = new Date(Date.now() - 7 * 86_400_000).toISOString();

  const geniisWhere = `
    (
      traffic_source = 'geniis_ecosystem'
      OR LOWER(COALESCE(utm_source, '')) LIKE '%geniis%'
      OR LOWER(COALESCE(referrer_host, '')) LIKE '%geniis%'
      OR LOWER(COALESCE(page_path, '')) LIKE '/bridge/%'
      OR service_tag = 'geniis_bridge'
    )
  `;

  const s30 = db
    .prepare(`
      SELECT
        COUNT(*) as hits,
        SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) as pageviews,
        COUNT(DISTINCT COALESCE(visitor_key, session_hash, id)) as visitors,
        ROUND(AVG(CASE WHEN duration_ms > 0 THEN duration_ms / 1000.0 END), 1) as avgDwell,
        ROUND(AVG(CASE WHEN scroll_depth > 0 THEN scroll_depth END), 0) as avgScroll
      FROM genuis_analytics_events
      WHERE created_at >= ? AND ${geniisWhere}
    `)
    .get(since30d) as {
    hits: number;
    pageviews: number;
    visitors: number;
    avgDwell: number | null;
    avgScroll: number | null;
  };

  const s7 = db
    .prepare(`
      SELECT
        SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) as pageviews,
        COUNT(DISTINCT COALESCE(visitor_key, session_hash, id)) as visitors
      FROM genuis_analytics_events
      WHERE created_at >= ? AND ${geniisWhere}
    `)
    .get(since7d) as { pageviews: number; visitors: number };

  const totalSiteHitsRow = db
    .prepare('SELECT COUNT(*) as c FROM genuis_analytics_events WHERE created_at >= ?')
    .get(since30d) as { c: number };

  const topLandingPages = db
    .prepare(`
      SELECT page_path as pagePath, COUNT(*) as hits,
             COALESCE(ROUND(AVG(CASE WHEN duration_ms > 0 THEN duration_ms / 1000.0 END), 1), 0) as avgDwellSec
      FROM genuis_analytics_events
      WHERE created_at >= ? AND ${geniisWhere}
      GROUP BY page_path
      ORDER BY hits DESC
      LIMIT 6
    `)
    .all(since30d) as Array<{ pagePath: string; hits: number; avgDwellSec: number }>;

  const byCountry = db
    .prepare(`
      SELECT COALESCE(country_code, 'BJ') as countryCode, COUNT(*) as hits
      FROM genuis_analytics_events
      WHERE created_at >= ? AND ${geniisWhere}
      GROUP BY country_code
      ORDER BY hits DESC
      LIMIT 6
    `)
    .all(since30d) as Array<{ countryCode: string; hits: number }>;

  const byDevice = db
    .prepare(`
      SELECT COALESCE(device_type, 'desktop') as deviceType, COUNT(*) as hits
      FROM genuis_analytics_events
      WHERE created_at >= ? AND ${geniisWhere}
      GROUP BY device_type
      ORDER BY hits DESC
    `)
    .all(since30d) as Array<{ deviceType: string; hits: number }>;

  const dailyTrend = db
    .prepare(`
      SELECT SUBSTR(created_at, 1, 10) as day,
             SUM(CASE WHEN ${geniisWhere} THEN 1 ELSE 0 END) as geniisHits,
             COUNT(*) as totalSiteHits
      FROM genuis_analytics_events
      WHERE created_at >= ?
      GROUP BY SUBSTR(created_at, 1, 10)
      ORDER BY day ASC
    `)
    .all(since7d) as Array<{ day: string; geniisHits: number; totalSiteHits: number }>;

  // Funnel 5 étapes
  const oauthHitsRow = db
    .prepare(`
      SELECT COUNT(DISTINCT COALESCE(visitor_key, session_hash, id)) as c
      FROM genuis_analytics_events
      WHERE page_path LIKE '/bridge/authorize%'
    `)
    .get() as { c: number };
  const oauthCodesRow = db.prepare('SELECT COUNT(*) as c FROM oauth_bridge_codes').get() as { c: number };
  const linkedAdvertisersRow = db
    .prepare('SELECT COUNT(DISTINCT user_id) as c FROM oauth_bridge_tokens WHERE revoked_at IS NULL')
    .get() as { c: number };
  const studioGenRow = db
    .prepare("SELECT COUNT(*) as c FROM audit_logs WHERE action LIKE 'BRIDGE_STUDIO%'")
    .get() as { c: number };
  const intentsRow = db.prepare('SELECT COUNT(*) as c FROM bridge_checkout_intents').get() as { c: number };
  const submittedRow = db
    .prepare("SELECT COUNT(*) as c FROM bridge_checkout_intents WHERE campaign_id IS NOT NULL OR status = 'submitted_for_approval'")
    .get() as { c: number };

  const oauthStartedCount = Math.max(Number(oauthHitsRow?.c || 0), Number(oauthCodesRow?.c || 0), Number(linkedAdvertisersRow?.c || 0));
  const linkedAdvertisersCount = Number(linkedAdvertisersRow?.c || 0);
  const studioGenerationsCount = Number(studioGenRow?.c || 0);
  const preparedIntentsCount = Number(intentsRow?.c || 0);
  const submittedCampaignsCount = Number(submittedRow?.c || 0);
  const funnelBase = Math.max(oauthStartedCount, preparedIntentsCount, 1);

  // Organizations & Agents
  const activeTokensCount = (
    db
      .prepare('SELECT COUNT(*) as c FROM oauth_bridge_tokens WHERE revoked_at IS NULL AND expires_at > ?')
      .get(new Date().toISOString()) as { c: number }
  ).c;
  const linkedOrgsRow = db
    .prepare("SELECT COUNT(DISTINCT COALESCE(geniis_organization_id, user_id)) as c FROM bridge_checkout_intents")
    .get() as { c: number };
  const autopilotPendingCount = (
    db.prepare("SELECT COUNT(*) as c FROM bridge_autopilot_proposals WHERE status = 'pending_approval'").get() as { c: number }
  ).c;
  const autopilotAppliedCount = (
    db.prepare("SELECT COUNT(*) as c FROM bridge_autopilot_proposals WHERE status = 'approved_applied'").get() as { c: number }
  ).c;
  const whCounts = db
    .prepare(`
      SELECT
        SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) as sent_cnt,
        SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as fail_cnt
      FROM bridge_webhook_deliveries
    `)
    .get() as { sent_cnt: number | null; fail_cnt: number | null };

  const topOrganizations = db
    .prepare(`
      SELECT
        COALESCE(b.geniis_organization_id, 'org_' || SUBSTR(b.user_id, 1, 8)) as geniisOrganizationId,
        COUNT(b.id) as intentsCount,
        SUM(CASE WHEN b.campaign_id IS NOT NULL THEN 1 ELSE 0 END) as submittedCount,
        COALESCE(SUM(CASE WHEN c.id IS NOT NULL THEN c.budget_total_minor ELSE b.estimated_cost_minor END), 0) as budgetReservedMinor,
        MAX(b.currency) as currency,
        MAX(b.updated_at) as lastActivityAt
      FROM bridge_checkout_intents b
      LEFT JOIN campaigns c ON c.id = b.campaign_id
      GROUP BY COALESCE(b.geniis_organization_id, 'org_' || SUBSTR(b.user_id, 1, 8))
      ORDER BY budgetReservedMinor DESC, lastActivityAt DESC
      LIMIT 8
    `)
    .all() as Array<{
    geniisOrganizationId: string;
    intentsCount: number;
    submittedCount: number;
    budgetReservedMinor: number;
    currency: string;
    lastActivityAt: string;
  }>;

  // Revenue Attribution & WORTH
  const campRevenue = db
    .prepare(`
      SELECT
        COALESCE(SUM(c.budget_total_minor), 0) as reserved_minor,
        COALESCE(SUM(c.budget_spent_minor), 0) as spent_minor,
        MAX(c.currency) as currency
      FROM campaigns c
      WHERE c.id IN (SELECT DISTINCT campaign_id FROM bridge_checkout_intents WHERE campaign_id IS NOT NULL)
    `)
    .get() as { reserved_minor: number; spent_minor: number; currency: string | null };

  const totalPlatformBudgetRow = db
    .prepare("SELECT COALESCE(SUM(budget_total_minor), 0) as s FROM campaigns WHERE status IN ('active', 'completed', 'paused', 'pending_review')")
    .get() as { s: number };

  const worthBridgeRow = db
    .prepare(`
      SELECT COALESCE(SUM(
        CASE
          WHEN wp.decision_code IN ('A', 'B') AND wp.validated_billable_views > 0 THEN wp.validated_billable_views
          WHEN wp.decision_code IN ('A', 'B') THEN wp.declared_views_count
          ELSE 0
        END
      ), 0) as worth_views
      FROM worth_proofs wp
      WHERE wp.campaign_id IN (SELECT DISTINCT campaign_id FROM bridge_checkout_intents WHERE campaign_id IS NOT NULL)
    `)
    .get() as { worth_views: number };

  const trackBridgeRow = db
    .prepare(`
      SELECT
        SUM(CASE WHEN te.event_type = 'impression' AND te.status = 'validated' THEN 1 ELSE 0 END) as imp,
        SUM(CASE WHEN te.event_type = 'click' AND te.status = 'validated' THEN 1 ELSE 0 END) as clk,
        SUM(CASE WHEN te.event_type IN ('lead', 'conversion') AND te.status = 'validated' THEN 1 ELSE 0 END) as leads
      FROM tracking_events te
      WHERE te.campaign_id IN (SELECT DISTINCT campaign_id FROM bridge_checkout_intents WHERE campaign_id IS NOT NULL)
    `)
    .get() as { imp: number | null; clk: number | null; leads: number | null };

  // Visitor Intelligence for New vs Returning Geniis + Hot Buyers (0-100 Score)
  const intel = buildWarRoomVisitorIntelligence({ days: safeDays, includeAdmins: false });
  const geniisProfiles = intel.visitors.filter((v) => v.isGeniisOrigin);
  const newGeniisVisitors = geniisProfiles.filter((v) => v.segment === 'new').length;
  const returningGeniisVisitors = geniisProfiles.filter((v) => v.segment !== 'new').length;

  const hotBuyers = intel.visitors
    .filter((v) => v.behaviorAnalysis.intentScore >= 50 || v.isGeniisOrigin)
    .sort((a, b) => {
      if (b.behaviorAnalysis.intentScore !== a.behaviorAnalysis.intentScore) {
        return b.behaviorAnalysis.intentScore - a.behaviorAnalysis.intentScore;
      }
      return b.lastSeenAt.localeCompare(a.lastSeenAt);
    })
    .slice(0, 8)
    .map((v) => ({
      visitorKey: v.visitorKey,
      displayLabel: v.displayLabel,
      isGeniisOrigin: v.isGeniisOrigin,
      intentScore: v.behaviorAnalysis.intentScore,
      intentTemperature: v.behaviorAnalysis.intentTemperature,
      probablePersona: v.behaviorAnalysis.probablePersona,
      primaryObjective: v.behaviorAnalysis.primaryObjective,
      frictionPoint: v.behaviorAnalysis.frictionPoint,
      recommendedNextAction: v.behaviorAnalysis.recommendedNextAction,
      countryCode: v.countryCode,
      city: v.city,
      totalTimeSec: v.totalTimeSec,
      lastSeenAt: v.lastSeenAt,
    }));

  const geniisHitsTotal = Number(s30?.hits || 0);
  const allSiteHitsTotal = Math.max(1, Number(totalSiteHitsRow?.c || 0));
  const reservedMinor = Number(campRevenue?.reserved_minor || 0);
  const platformBudgetTotal = Math.max(1, Number(totalPlatformBudgetRow?.s || 0));

  return {
    days: safeDays,
    humanTraffic: {
      visitors30d: Math.max(Number(s30?.visitors || 0), geniisProfiles.length),
      visitors7d: Number(s7?.visitors || 0),
      pageviews30d: Number(s30?.pageviews || 0),
      pageviews7d: Number(s7?.pageviews || 0),
      newVisitors30d: newGeniisVisitors,
      returningVisitors30d: returningGeniisVisitors,
      avgDwellSec: Number(s30?.avgDwell || 0),
      avgScrollPct: Number(s30?.avgScroll || 0),
      geniisShareOfTrafficPct:
        geniisHitsTotal > 0 ? Number(((geniisHitsTotal / allSiteHitsTotal) * 100).toFixed(1)) : 0,
      topLandingPages,
      byCountry,
      byDevice,
      dailyTrend,
    },
    bridgeFunnel: {
      oauthStartedCount,
      linkedAdvertisersCount,
      studioGenerationsCount,
      preparedIntentsCount,
      submittedCampaignsCount,
      overallConversionPct:
        submittedCampaignsCount > 0 ? Math.min(100, Math.round((submittedCampaignsCount / funnelBase) * 100)) : 0,
    },
    organizationsAndAgents: {
      linkedOrganizationsCount: Number(linkedOrgsRow?.c || 0),
      activeTokensCount: Number(activeTokensCount || 0),
      autopilotPendingCount: Number(autopilotPendingCount || 0),
      autopilotAppliedCount: Number(autopilotAppliedCount || 0),
      webhooksSentCount: Number(whCounts?.sent_cnt || 0),
      webhooksFailedCount: Number(whCounts?.fail_cnt || 0),
      topOrganizations,
    },
    revenueAttribution: {
      totalEscrowReservedMinor: reservedMinor,
      totalSpentMinor: Number(campRevenue?.spent_minor || 0),
      primaryCurrency: campRevenue?.currency || 'XOF',
      geniisShareOfPlatformBudgetPct:
        reservedMinor > 0 ? Number(((reservedMinor / platformBudgetTotal) * 100).toFixed(1)) : 0,
      worthVerifiedViews: Number(worthBridgeRow?.worth_views || 0),
      validatedImpressions: Number(trackBridgeRow?.imp || 0),
      validatedClicks: Number(trackBridgeRow?.clk || 0),
      leadsCaptured: Number(trackBridgeRow?.leads || 0),
    },
    hotBuyers,
  };
}

// ---------------------------------------------------------------------------
// SINGLE-USE SSO HANDOFF TICKETS & MODAL POSTMESSAGE ORIGIN VALIDATION
// ---------------------------------------------------------------------------

export const BRIDGE_SSO_DEFAULT_TTL_SEC = 60;
export const BRIDGE_SSO_MAX_TTL_SEC = 120;
const BRIDGE_SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Ensures SSO redirect targets are strictly internal relative paths.
 * Blocks absolute URLs, protocol-relative URLs (//), backslashes, and traversal.
 */
export function sanitizeBridgeSsoTargetPath(raw: unknown): string {
  if (typeof raw !== 'string') return '/';
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 300) return '/';
  if (!trimmed.startsWith('/')) return '/';
  if (trimmed.startsWith('//')) return '/';
  if (trimmed.includes('\\') || trimmed.includes('\0') || /[\r\n]/.test(trimmed)) return '/';
  if (trimmed.includes('..')) return '/';
  try {
    const base = 'https://whatsads.internal';
    const parsed = new URL(trimmed, base);
    if (parsed.origin !== base) return '/';
    const safePath = `${parsed.pathname}${parsed.search}${parsed.hash}`;
    return safePath.startsWith('/') && !safePath.startsWith('//') ? safePath : '/';
  } catch {
    return '/';
  }
}

/**
 * Resolves and validates a postMessage target origin strictly against allowed Geniis origins.
 */
export function resolveValidatedPostMessageOrigin(rawUrlOrOrigin: unknown): string | null {
  if (typeof rawUrlOrOrigin !== 'string') return null;
  const trimmed = rawUrlOrOrigin.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');
    if (parsed.protocol !== 'https:' && !isLocalHttp) return null;
    const origin = parsed.origin;
    const allowed = getGeniisAllowedOrigins();
    if (!allowed.includes(origin)) return null;
    return origin;
  } catch {
    return null;
  }
}

export function issueBridgeSsoTicket(params: {
  userId: string;
  clientId?: string | null;
  targetPath?: unknown;
  ttlSeconds?: number;
}): {
  ticket: string;
  ticketId: string;
  targetPath: string;
  expiresAt: string;
  ttlSeconds: number;
} {
  const db = getDb();
  const userRow = db
    .prepare('SELECT id, status FROM users WHERE id = ?')
    .get(params.userId) as { id: string; status: string } | undefined;
  if (!userRow || userRow.status !== 'active') {
    throw new Error('Compte utilisateur inactif ou introuvable.');
  }

  const rawTtl = Number(params.ttlSeconds ?? BRIDGE_SSO_DEFAULT_TTL_SEC);
  const ttlSeconds = Number.isFinite(rawTtl)
    ? Math.max(15, Math.min(BRIDGE_SSO_MAX_TTL_SEC, Math.floor(rawTtl)))
    : BRIDGE_SSO_DEFAULT_TTL_SEC;

  const targetPath = sanitizeBridgeSsoTargetPath(params.targetPath);
  const ticketId = randomUUID();
  const ticket = `wsso_${randomBytes(32).toString('base64url')}`;
  const ticketHash = hashToken(ticket);
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + ttlSeconds * 1000).toISOString();

  db.prepare(`
    INSERT INTO bridge_sso_tickets (
      id, ticket_hash, user_id, client_id, target_path, used_at, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?)
  `).run(
    ticketId,
    ticketHash,
    params.userId,
    params.clientId || GENIIS_BRIDGE_CLIENT_ID,
    targetPath,
    expiresAt,
    now
  );

  // Best-effort opportunistic purge of old expired tickets (1h window to keep disk lean)
  try {
    const purgeCutoff = new Date(Date.now() - 60 * 60 * 1000).toISOString();
    db.prepare(
      'DELETE FROM bridge_sso_tickets WHERE expires_at < ? OR (used_at IS NOT NULL AND used_at < ?)'
    ).run(purgeCutoff, purgeCutoff);
  } catch {}

  schedulePostgresTablesSync(['bridge_sso_tickets'], 150);

  return { ticket, ticketId, targetPath, expiresAt, ttlSeconds };
}

export function consumeBridgeSsoTicket(params: {
  rawTicket: string;
  deviceLabel?: string | null;
  ipAddress?: string | null;
  sourceMfaVerified?: boolean;
}):
  | {
      ok: true;
      ticketId: string;
      rawSessionToken: string;
      userId: string;
      userRole: string;
      targetPath: string;
      clientId: string | null;
    }
  | {
      ok: false;
      reason: 'invalid' | 'expired' | 'used' | 'user_inactive';
    } {
  const cleanTicket = String(params.rawTicket || '').trim();
  if (!cleanTicket || cleanTicket.length < 24 || cleanTicket.length > 200) {
    return { ok: false, reason: 'invalid' };
  }

  const ticketHash = hashToken(cleanTicket);
  const now = new Date().toISOString();
  const nowMs = Date.now();

  const outcome = withTransaction((db) => {
    const row = db
      .prepare(`
        SELECT t.id, t.user_id, t.client_id, t.target_path, t.used_at, t.expires_at,
               u.role, u.status, u.mfa_enabled
        FROM bridge_sso_tickets t
        JOIN users u ON u.id = t.user_id
        WHERE t.ticket_hash = ?
      `)
      .get(ticketHash) as
      | {
          id: string;
          user_id: string;
          client_id: string | null;
          target_path: string;
          used_at: string | null;
          expires_at: string;
          role: string;
          status: string;
          mfa_enabled: number;
        }
      | undefined;

    if (!row) return { ok: false as const, reason: 'invalid' as const };
    if (row.used_at) return { ok: false as const, reason: 'used' as const };
    const expMs = new Date(row.expires_at).getTime();
    if (!Number.isFinite(expMs) || expMs <= nowMs) {
      return { ok: false as const, reason: 'expired' as const };
    }
    if (row.status !== 'active') {
      return { ok: false as const, reason: 'user_inactive' as const };
    }

    const updated = db
      .prepare(`
        UPDATE bridge_sso_tickets
        SET used_at = ?
        WHERE id = ? AND used_at IS NULL
      `)
      .run(now, row.id);

    if (Number(updated.changes || 0) !== 1) {
      return { ok: false as const, reason: 'used' as const };
    }

    const { rawToken, tokenHash } = generateSessionToken();
    const sessionId = randomUUID();
    const sessionExpiresAt = new Date(nowMs + BRIDGE_SESSION_TTL_MS).toISOString();
    const mfaVerifiedFlag = row.mfa_enabled === 1 && !params.sourceMfaVerified ? 0 : 1;

    db.prepare(`
      INSERT INTO sessions (id, user_id, token_hash, device_label, ip_address, mfa_verified, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      sessionId,
      row.user_id,
      tokenHash,
      (params.deviceLabel || 'Genuis SEO SSO').slice(0, 120),
      params.ipAddress || null,
      mfaVerifiedFlag,
      sessionExpiresAt,
      now
    );

    return {
      ok: true as const,
      ticketId: row.id,
      rawSessionToken: rawToken,
      userId: row.user_id,
      userRole: row.role,
      targetPath: sanitizeBridgeSsoTargetPath(row.target_path),
      clientId: row.client_id,
    };
  });

  if (outcome.ok) {
    schedulePostgresTablesSync(['bridge_sso_tickets', 'sessions'], 200);
  }
  return outcome;
}

