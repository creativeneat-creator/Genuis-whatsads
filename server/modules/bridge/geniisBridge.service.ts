import { createHash, createHmac, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { ensureUserWallet, hashToken } from '../identity/auth.service.ts';
import { decryptSensitivePii, encryptSensitivePii } from '../security/piiCrypto.ts';
import { getUserPrimaryCurrency } from '../finance/ledger.service.ts';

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
] as const;

export type BridgeScope = (typeof BRIDGE_SUPPORTED_SCOPES)[number];

export type BridgeWebhookEvent =
  | 'campaign.submitted'
  | 'campaign.approved'
  | 'campaign.rejected'
  | 'campaign.paused'
  | 'campaign.stats_updated';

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

export function ensureGeniisBridgeClientSeeded(): void {
  const db = getDb();
  const now = new Date().toISOString();
  const envClientSecret = (process.env.GENIIS_OAUTH_CLIENT_SECRET || '').trim();
  const envWebhookSecret = (process.env.WHATSADS_WEBHOOK_SECRET || '').trim();

  const existing = db
    .prepare('SELECT * FROM oauth_bridge_clients WHERE client_id = ?')
    .get(GENIIS_BRIDGE_CLIENT_ID) as OAuthBridgeClientRow | undefined;

  const envUris = resolveEnvGeniisRedirectUris();
  const initialUris = Array.from(new Set([...envUris, ...GENIIS_ALLOWED_REDIRECT_URIS]));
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

  if (envClientSecret && !verifyBridgeClientSecret(envClientSecret, existing.client_secret_hash)) {
    nextSecretHash = hashBridgeClientSecret(envClientSecret);
    updated = true;
  }
  if (envWebhookSecret) {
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
  for (const envUri of envUris) {
    if (!nextUris.includes(envUri)) {
      nextUris.push(envUri);
      updated = true;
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
      throw new Error(`Redirect URI invalide : "${c}". Utilisez une URL HTTPS complète (ex. https://geniis.onrender.com/auth/whatsads/callback).`);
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

  if (origins.size === 0) {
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
  const envWebhookSecret = (process.env.WHATSADS_WEBHOOK_SECRET || '').trim();

  return {
    id: row.id,
    clientId: row.client_id,
    name: row.name,
    clientSecretHash: row.client_secret_hash,
    redirectUris: Array.isArray(redirectUris) ? redirectUris : [],
    scopes: Array.isArray(scopes) ? scopes : [],
    hasClientSecretConfigured: Boolean(envClientSecret || row.client_secret_hash),
    hasWebhookSecretConfigured: Boolean(envWebhookSecret || row.webhook_secret),
    active: row.active === 1,
    updatedAt: row.updated_at,
  };
}

export function resolveWebhookSigningSecret(clientId = GENIIS_BRIDGE_CLIENT_ID): string {
  const envSecret = (process.env.WHATSADS_WEBHOOK_SECRET || '').trim();
  if (envSecret) return envSecret;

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

  if (doClient) {
    plainClientSecret = `wac_sec_${randomBytes(28).toString('hex')}`;
    const hash = hashBridgeClientSecret(plainClientSecret);
    db.prepare('UPDATE oauth_bridge_clients SET client_secret_hash = ?, updated_at = ? WHERE client_id = ?').run(
      hash,
      now,
      GENIIS_BRIDGE_CLIENT_ID
    );
  }
  if (doWebhook) {
    plainWebhookSecret = `whsec_${randomBytes(28).toString('hex')}`;
    db.prepare('UPDATE oauth_bridge_clients SET webhook_secret = ?, updated_at = ? WHERE client_id = ?').run(
      encryptSensitivePii(plainWebhookSecret),
      now,
      GENIIS_BRIDGE_CLIENT_ID
    );
  }

  schedulePostgresTablesSync(['oauth_bridge_clients'], 250);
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
}): boolean {
  const sigHeader = String(params.signatureHeader || '').trim();
  if (!sigHeader) return true; // Optional header unless provided

  const hexProvided = sigHeader.toLowerCase().startsWith('sha256=')
    ? sigHeader.slice(7).trim()
    : sigHeader;
  if (!/^[a-f0-9]{64}$/i.test(hexProvided)) {
    return false;
  }

  const secret =
    (process.env.GENIIS_WEBHOOK_SECRET || '').trim() ||
    resolveWebhookSigningSecret(params.clientId || GENIIS_BRIDGE_CLIENT_ID);
  const expected = createHmac('sha256', secret).update(params.rawBody, 'utf8').digest('hex');

  const a = Buffer.from(hexProvided.toLowerCase(), 'utf8');
  const b = Buffer.from(expected.toLowerCase(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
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
}): Promise<{ dispatched: boolean; delivered?: boolean; deliveryId?: string; httpStatus?: number; reason?: string }> {
  try {
    const db = getDb();
    const intent = db
      .prepare(`
        SELECT id, client_id, draft_id, campaign_id, webhook_callback_url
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
}): void {
  setImmediate(() => {
    void dispatchBridgeWebhookEvent(params).catch(() => {});
  });
}
