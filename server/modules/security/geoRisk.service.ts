import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { Request } from 'express';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { invalidateDynamicConfigCache } from '../../db/supabaseCache.service.ts';

export interface GeoCoherenceResult {
  triggerChallenge: boolean;
  riskScore: number;
  reasons: string[];
  detectedCountry: string | null;
  expectedCountry: string;
  isVpnOrDatacenter: boolean;
  ispOrOrg: string | null;
  ipAddress: string;
}

export interface GeoChallengePayload {
  token: string;
  question: string;
  expiresAt: string;
  detectedCountry: string | null;
  expectedCountry: string;
  reasons: string[];
}

interface IpIntelEntry {
  countryCode: string | null;
  isVpnOrDatacenter: boolean;
  ispOrOrg: string | null;
  cachedAt: number;
}

const ipIntelCache = new Map<string, IpIntelEntry>();
const MAX_IP_CACHE = 2000;
const IP_CACHE_TTL_MS = 30 * 60 * 1000;

// Track used challenge IDs to guarantee single-use anti-replay protection
const consumedChallengeIds = new Map<string, number>();
const MAX_CONSUMED_CHALLENGES = 5000;

let cachedGeoSecret: string | null = null;

function getGeoChallengeSecret(): string {
  const envSecret =
    process.env.GEO_CHALLENGE_SECRET?.trim() ||
    process.env.SESSION_SECRET?.trim() ||
    process.env.OTP_HMAC_SECRET?.trim();
  if (envSecret) return envSecret;
  if (cachedGeoSecret) return cachedGeoSecret;

  try {
    const db = getDb();
    const row = db
      .prepare("SELECT value FROM system_settings WHERE key = 'geo_challenge_hmac_secret'")
      .get() as { value: string } | undefined;
    if (row?.value) {
      cachedGeoSecret = row.value;
      return cachedGeoSecret;
    }
    const generated = randomBytes(32).toString('hex');
    db.prepare(
      `INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('geo_challenge_hmac_secret', ?, ?)`
    ).run(generated, new Date().toISOString());
    invalidateDynamicConfigCache(['system_settings']);
    schedulePostgresTablesSync(['system_settings'], 250);
    cachedGeoSecret = generated;
    return cachedGeoSecret;
  } catch {
    cachedGeoSecret = randomBytes(32).toString('hex');
    return cachedGeoSecret;
  }
}

const DATACENTER_OR_VPN_PATTERN =
  /\b(digitalocean|amazon|aws|ec2|google\s*cloud|gcp|microsoft|azure|ovh|hetzner|linode|akamai|vultr|contabo|scaleway|m247|leaseweb|mullvad|nordvpn|proton\s*vpn|expressvpn|surfshark|cyberghost|windscribe|private\s*internet\s*access|tor\s*exit|datacenter|data\s*center|hosting|colocation|colo|vps|proxy\s*network|oracle\s*cloud|alibaba\s*cloud|tencent\s*cloud|choopa|frantech|buyvm|hostinger)\b/i;

export function extractClientIp(req: Pick<Request, 'headers' | 'ip' | 'socket'>): string {
  const cfIp = String(req.headers['cf-connecting-ip'] || '').trim();
  if (cfIp) return cfIp;

  const xff = String(req.headers['x-forwarded-for'] || '').trim();
  if (xff) {
    const first = xff.split(',')[0]?.trim();
    if (first) return first;
  }

  const realIp = String(req.headers['x-real-ip'] || '').trim();
  if (realIp) return realIp;

  const rawIp = String(req.ip || req.socket?.remoteAddress || '').trim();
  return rawIp.replace(/^::ffff:/i, '');
}

export function isPrivateOrLoopbackIp(ip: string): boolean {
  const clean = ip.trim().replace(/^::ffff:/i, '').toLowerCase();
  if (!clean || clean === '::1' || clean === 'localhost') return true;
  if (clean.startsWith('127.') || clean.startsWith('10.') || clean.startsWith('192.168.')) return true;
  if (clean.startsWith('fc') || clean.startsWith('fd') || clean.startsWith('fe80:')) return true;
  const parts = clean.split('.').map(Number);
  if (parts.length === 4 && parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) {
    return true;
  }
  return false;
}

function getHeaderCountry(headers: IncomingHttpHeaders): string | null {
  const candidates = [
    headers['cf-ipcountry'],
    headers['x-appengine-country'],
    headers['x-country-code'],
    headers['x-vercel-ip-country'],
  ];
  for (const val of candidates) {
    const raw = Array.isArray(val) ? val[0] : val;
    if (typeof raw === 'string') {
      const code = raw.trim().toUpperCase();
      if (/^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1') {
        return code;
      }
      if (code === 'T1') {
        return 'T1'; // Cloudflare Tor indicator
      }
    }
  }
  return null;
}

async function lookupPublicIpIntelligence(ip: string): Promise<IpIntelEntry> {
  const now = Date.now();
  const cached = ipIntelCache.get(ip);
  if (cached && now - cached.cachedAt < IP_CACHE_TTL_MS) {
    return cached;
  }

  if (ipIntelCache.size >= MAX_IP_CACHE) {
    const firstKey = ipIntelCache.keys().next().value;
    if (firstKey) ipIntelCache.delete(firstKey);
  }

  try {
    const resp = await fetch(`https://ipwho.is/${encodeURIComponent(ip)}`, {
      signal: AbortSignal.timeout(1800),
    });
    if (resp.ok) {
      const data = (await resp.json()) as {
        success?: boolean;
        country_code?: string;
        connection?: { isp?: string; org?: string; domain?: string };
        security?: { vpn?: boolean; proxy?: boolean; tor?: boolean; hosting?: boolean };
      };
      if (data.success !== false) {
        const ispOrOrg = [data.connection?.isp, data.connection?.org].filter(Boolean).join(' / ') || null;
        const flaggedSecurity = Boolean(
          data.security?.vpn || data.security?.proxy || data.security?.tor || data.security?.hosting
        );
        const flaggedOrg = Boolean(ispOrOrg && DATACENTER_OR_VPN_PATTERN.test(ispOrOrg));
        const entry: IpIntelEntry = {
          countryCode: data.country_code ? data.country_code.toUpperCase() : null,
          isVpnOrDatacenter: flaggedSecurity || flaggedOrg,
          ispOrOrg,
          cachedAt: now,
        };
        ipIntelCache.set(ip, entry);
        return entry;
      }
    }
  } catch {
    // Graceful non-blocking fallback if external geo service is unreachable
  }

  const fallback: IpIntelEntry = {
    countryCode: null,
    isVpnOrDatacenter: false,
    ispOrOrg: null,
    cachedAt: now,
  };
  ipIntelCache.set(ip, fallback);
  return fallback;
}

export async function evaluateGeoCoherence(params: {
  ipAddress: string;
  headers?: IncomingHttpHeaders;
  expectedCountryCode: string;
  skipExternalLookup?: boolean;
}): Promise<GeoCoherenceResult> {
  const expectedCountry = String(params.expectedCountryCode || 'BJ').trim().toUpperCase();
  const ip = String(params.ipAddress || '').trim().replace(/^::ffff:/i, '');
  const headers = params.headers || {};

  const reasons: string[] = [];
  let riskScore = 0;
  let detectedCountry = getHeaderCountry(headers);
  let isVpnOrDatacenter = false;
  let ispOrOrg: string | null = null;

  if (detectedCountry === 'T1') {
    isVpnOrDatacenter = true;
    riskScore += 70;
    reasons.push('Connexion via réseau anonymisé (Tor) détectée.');
    detectedCountry = null;
  }

  // Proxy chain & header heuristics
  const viaHeader = String(headers['via'] || '').trim();
  const forwardedFor = String(headers['x-forwarded-for'] || '').trim();
  const forwardedOrg = String(headers['x-asn-org'] || headers['x-isp-org'] || '').trim();
  if (forwardedOrg) {
    ispOrOrg = forwardedOrg;
    if (DATACENTER_OR_VPN_PATTERN.test(forwardedOrg)) {
      isVpnOrDatacenter = true;
      riskScore += 55;
      reasons.push(`Connexion provenant d’un centre de données ou VPN (${forwardedOrg}).`);
    }
  }

  if (viaHeader && /proxy|tor|vpn/i.test(viaHeader)) {
    isVpnOrDatacenter = true;
    riskScore += 45;
    reasons.push('En-tête proxy réseau détecté.');
  }
  if (forwardedFor && forwardedFor.split(',').length >= 4) {
    riskScore += 25;
    reasons.push('Chaîne de relais IP inhabituellement longue.');
  }

  // Query live IP intelligence only for public non-local IPs
  if (!params.skipExternalLookup && ip && !isPrivateOrLoopbackIp(ip)) {
    const intel = await lookupPublicIpIntelligence(ip);
    if (!detectedCountry && intel.countryCode) {
      detectedCountry = intel.countryCode;
    }
    if (intel.ispOrOrg && !ispOrOrg) {
      ispOrOrg = intel.ispOrOrg;
    }
    if (intel.isVpnOrDatacenter && !isVpnOrDatacenter) {
      isVpnOrDatacenter = true;
      riskScore += 55;
      reasons.push(
        intel.ispOrOrg
          ? `IP identifiée comme VPN ou hébergeur/datacenter (${intel.ispOrOrg}).`
          : 'IP identifiée comme VPN, proxy ou centre de données.'
      );
    }
  }

  // Compare detected IP country with selected phone country
  if (detectedCountry && expectedCountry && detectedCountry !== expectedCountry) {
    riskScore += 45;
    reasons.push(
      `Incohérence géographique : indicatif téléphone ${expectedCountry} mais connexion localisée en ${detectedCountry}.`
    );
  }

  const triggerChallenge = isVpnOrDatacenter || (Boolean(detectedCountry) && detectedCountry !== expectedCountry) || riskScore >= 45;

  return {
    triggerChallenge,
    riskScore: Math.min(100, riskScore),
    reasons,
    detectedCountry,
    expectedCountry,
    isVpnOrDatacenter,
    ispOrOrg,
    ipAddress: ip || 'unknown',
  };
}

export function createGeoChallenge(params: {
  expectedCountry: string;
  detectedCountry: string | null;
  reasons: string[];
  targetIdentifier: string;
}): GeoChallengePayload {
  const a = randomInt(3, 18);
  const b = randomInt(2, 14);
  const expectedAnswer = String(a + b);
  const challengeId = randomUUID();
  const expiresAtMs = Date.now() + 5 * 60 * 1000;

  const payload = {
    id: challengeId,
    ansHash: createHmac('sha256', getGeoChallengeSecret()).update(`${challengeId}:${expectedAnswer}`).digest('hex'),
    target: String(params.targetIdentifier || '').trim().toLowerCase(),
    exp: expiresAtMs,
  };

  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = createHmac('sha256', getGeoChallengeSecret()).update(encoded).digest('base64url');

  return {
    token: `${encoded}.${sig}`,
    question: `Vérification anti-robot : combien font ${a} + ${b} ?`,
    expiresAt: new Date(expiresAtMs).toISOString(),
    detectedCountry: params.detectedCountry,
    expectedCountry: params.expectedCountry,
    reasons: params.reasons,
  };
}

export function verifyGeoChallenge(params: {
  token: string;
  answer: string;
  targetIdentifier?: string;
}): { valid: boolean; reason?: string } {
  const rawToken = String(params.token || '').trim();
  const cleanAnswer = String(params.answer || '').trim().replace(/\s+/g, '');

  if (!rawToken || !cleanAnswer) {
    return { valid: false, reason: 'Réponse au contrôle de sécurité anti-robot requise.' };
  }

  const dotIdx = rawToken.indexOf('.');
  if (dotIdx <= 0) {
    return { valid: false, reason: 'Jeton de vérification géographique invalide.' };
  }

  const encoded = rawToken.slice(0, dotIdx);
  const sig = rawToken.slice(dotIdx + 1);

  const expectedSig = createHmac('sha256', getGeoChallengeSecret()).update(encoded).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    return { valid: false, reason: 'Signature du contrôle de sécurité invalide.' };
  }

  let parsed: { id?: string; ansHash?: string; target?: string; exp?: number };
  try {
    parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as typeof parsed;
  } catch {
    return { valid: false, reason: 'Jeton de sécurité corrompu.' };
  }

  if (!parsed.id || !parsed.ansHash || !parsed.exp || Date.now() > parsed.exp) {
    return { valid: false, reason: 'Contrôle de sécurité expiré. Veuillez réessayer.' };
  }

  if (
    params.targetIdentifier &&
    parsed.target &&
    parsed.target !== String(params.targetIdentifier).trim().toLowerCase()
  ) {
    return { valid: false, reason: 'Ce contrôle de sécurité ne correspond pas au numéro saisi.' };
  }

  // Cleanup expired consumed IDs & enforce single-use
  const now = Date.now();
  if (consumedChallengeIds.has(parsed.id)) {
    return { valid: false, reason: 'Ce contrôle de sécurité a déjà été utilisé.' };
  }

  const submittedHash = createHmac('sha256', getGeoChallengeSecret())
    .update(`${parsed.id}:${cleanAnswer}`)
    .digest('hex');

  const hA = Buffer.from(submittedHash, 'hex');
  const hB = Buffer.from(parsed.ansHash, 'hex');
  if (hA.length !== hB.length || !timingSafeEqual(hA, hB)) {
    return { valid: false, reason: 'Réponse incorrecte au contrôle anti-robot.' };
  }

  if (consumedChallengeIds.size >= MAX_CONSUMED_CHALLENGES) {
    for (const [k, exp] of consumedChallengeIds.entries()) {
      if (exp < now) consumedChallengeIds.delete(k);
    }
    if (consumedChallengeIds.size >= MAX_CONSUMED_CHALLENGES) {
      const oldest = consumedChallengeIds.keys().next().value;
      if (oldest) consumedChallengeIds.delete(oldest);
    }
  }
  consumedChallengeIds.set(parsed.id, parsed.exp);

  return { valid: true };
}

export interface AntiVpnSettings {
  enabled: boolean;
  downgradePublicIp: boolean;
  blockTrackingPayouts: boolean;
  strictBillingLock: boolean;
}

export interface GeoTruthResolution {
  billingCountryCode: string;
  source: 'verified_account' | 'ip_geo' | 'browser_timezone' | 'browser_locale' | 'default';
  ipCountryCode: string | null;
  tzCountryCode: string | null;
  localeCountryCode: string | null;
  vpnOrProxySuspected: boolean;
  internalReasons: string[];
}

export const TIMEZONE_TO_COUNTRY: Record<string, string> = {
  'Africa/Porto-Novo': 'BJ',
  'Africa/Cotonou': 'BJ',
  'Africa/Abidjan': 'CI',
  'Africa/Dakar': 'SN',
  'Africa/Lome': 'TG',
  'Africa/Ouagadougou': 'BF',
  'Africa/Bamako': 'ML',
  'Africa/Niamey': 'NE',
  'Africa/Bissau': 'GW',
  'Africa/Douala': 'CM',
  'Africa/Libreville': 'GA',
  'Africa/Brazzaville': 'CG',
  'Africa/Ndjamena': 'TD',
  'Africa/Bangui': 'CF',
  'Africa/Malabo': 'GQ',
  'Africa/Conakry': 'GN',
  'Africa/Lagos': 'NG',
  'Europe/Paris': 'FR',
  'Europe/Brussels': 'BE',
  'Europe/Berlin': 'DE',
  'Europe/Madrid': 'ES',
  'Europe/Rome': 'IT',
  'Europe/Lisbon': 'PT',
  'Europe/Amsterdam': 'NL',
  'Europe/Luxembourg': 'LU',
  'Europe/Dublin': 'IE',
  'Europe/Vienna': 'AT',
  'Europe/Zurich': 'FR',
  'America/Toronto': 'CA',
  'America/Montreal': 'CA',
  'America/Vancouver': 'CA',
  'America/Edmonton': 'CA',
  'America/Halifax': 'CA',
  'America/New_York': 'US',
  'America/Chicago': 'US',
  'America/Denver': 'US',
  'America/Los_Angeles': 'US',
};

function parseBoolSetting(val: string | undefined, fallback: boolean): boolean {
  if (val === undefined || val === null || val === '') return fallback;
  return String(val).toLowerCase() !== 'false' && String(val) !== '0';
}

export function getAntiVpnSettings(): AntiVpnSettings {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        "SELECT key, value FROM system_settings WHERE key IN ('anti_vpn_enabled', 'anti_vpn_downgrade_public_ip', 'anti_vpn_block_tracking_payouts', 'anti_vpn_strict_billing_lock')"
      )
      .all() as Array<{ key: string; value: string }>;
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    return {
      enabled: parseBoolSetting(map.anti_vpn_enabled, true),
      downgradePublicIp: parseBoolSetting(map.anti_vpn_downgrade_public_ip, true),
      blockTrackingPayouts: parseBoolSetting(map.anti_vpn_block_tracking_payouts, true),
      strictBillingLock: parseBoolSetting(map.anti_vpn_strict_billing_lock, true),
    };
  } catch {
    return {
      enabled: true,
      downgradePublicIp: true,
      blockTrackingPayouts: true,
      strictBillingLock: true,
    };
  }
}

export function updateAntiVpnSettings(updates: Partial<AntiVpnSettings>): AntiVpnSettings {
  const db = getDb();
  const current = getAntiVpnSettings();
  const next: AntiVpnSettings = {
    enabled: updates.enabled !== undefined ? Boolean(updates.enabled) : current.enabled,
    downgradePublicIp:
      updates.downgradePublicIp !== undefined ? Boolean(updates.downgradePublicIp) : current.downgradePublicIp,
    blockTrackingPayouts:
      updates.blockTrackingPayouts !== undefined ? Boolean(updates.blockTrackingPayouts) : current.blockTrackingPayouts,
    strictBillingLock:
      updates.strictBillingLock !== undefined ? Boolean(updates.strictBillingLock) : current.strictBillingLock,
  };
  const now = new Date().toISOString();
  const upsert = db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  upsert.run('anti_vpn_enabled', String(next.enabled), now);
  upsert.run('anti_vpn_downgrade_public_ip', String(next.downgradePublicIp), now);
  upsert.run('anti_vpn_block_tracking_payouts', String(next.blockTrackingPayouts), now);
  upsert.run('anti_vpn_strict_billing_lock', String(next.strictBillingLock), now);
  return next;
}

export function resolveCountryFromTimezone(tz?: string | null): string | null {
  const raw = String(tz || '').trim();
  if (!raw) return null;
  if (TIMEZONE_TO_COUNTRY[raw]) return TIMEZONE_TO_COUNTRY[raw];
  const lower = raw.toLowerCase();
  for (const [k, cc] of Object.entries(TIMEZONE_TO_COUNTRY)) {
    if (k.toLowerCase() === lower) return cc;
  }
  return null;
}

export function resolveCountryFromLocale(localeHeader?: string | null): string | null {
  const raw = String(localeHeader || '').trim();
  if (!raw) return null;
  const parts = raw.split(',').map((s) => s.split(';')[0]?.trim() || '');
  for (const part of parts) {
    const match = part.match(/^[a-z]{2}[-_]([A-Z]{2})$/i);
    if (match?.[1]) {
      return match[1].toUpperCase();
    }
  }
  return null;
}

export function evaluateSyncProxySignals(
  ipAddress: string,
  headers?: IncomingHttpHeaders
): { isSuspicious: boolean; reasons: string[]; cachedCountryCode: string | null } {
  const h = headers || {};
  const cleanIp = String(ipAddress || '').trim().replace(/^::ffff:/i, '');
  const reasons: string[] = [];
  let isSuspicious = false;

  const headerCountry = getHeaderCountry(h);
  if (headerCountry === 'T1') {
    isSuspicious = true;
    reasons.push('Nœud de sortie Tor détecté');
  }

  const viaHeader = String(h['via'] || '').trim();
  if (viaHeader && /proxy|tor|vpn/i.test(viaHeader)) {
    isSuspicious = true;
    reasons.push('En-tête proxy réseau détecté');
  }

  const xff = String(h['x-forwarded-for'] || '').trim();
  if (xff && xff.split(',').length >= 4) {
    isSuspicious = true;
    reasons.push('Chaîne de relais IP anormalement longue');
  }

  const orgHeader = String(h['x-asn-org'] || h['x-isp-org'] || '').trim();
  if (orgHeader && DATACENTER_OR_VPN_PATTERN.test(orgHeader)) {
    isSuspicious = true;
    reasons.push(`ASN/Hébergeur VPN ou datacenter (${orgHeader})`);
  }

  let cachedCountryCode: string | null = headerCountry && headerCountry !== 'T1' ? headerCountry : null;
  if (cleanIp && !isPrivateOrLoopbackIp(cleanIp)) {
    const cached = ipIntelCache.get(cleanIp);
    if (cached && Date.now() - cached.cachedAt < IP_CACHE_TTL_MS) {
      if (cached.countryCode && !cachedCountryCode) {
        cachedCountryCode = cached.countryCode;
      }
      if (cached.isVpnOrDatacenter) {
        isSuspicious = true;
        reasons.push(
          cached.ispOrOrg ? `IP datacenter/VPN en cache (${cached.ispOrOrg})` : 'IP datacenter/VPN détectée'
        );
      }
    }
  }

  return { isSuspicious, reasons, cachedCountryCode };
}

export async function resolveGeoTruthBillingCountry(params: {
  ipAddress: string;
  headers?: IncomingHttpHeaders;
  browserTimezone?: string | null;
  browserLocale?: string | null;
  authenticatedUserCountryCode?: string | null;
  skipExternalLookup?: boolean;
}): Promise<GeoTruthResolution> {
  const settings = getAntiVpnSettings();
  const headers = params.headers || {};
  const ip = String(params.ipAddress || '').trim().replace(/^::ffff:/i, '');
  const internalReasons: string[] = [];

  const tzCountryCode = resolveCountryFromTimezone(params.browserTimezone);
  const localeCountryCode =
    resolveCountryFromLocale(params.browserLocale) ||
    resolveCountryFromLocale(String(headers['accept-language'] || ''));

  const syncSignals = evaluateSyncProxySignals(ip, headers);
  let ipCountryCode: string | null = syncSignals.cachedCountryCode;
  let vpnOrProxySuspected = syncSignals.isSuspicious;
  if (syncSignals.reasons.length > 0) {
    internalReasons.push(...syncSignals.reasons);
  }

  if (!params.skipExternalLookup && ip && !isPrivateOrLoopbackIp(ip) && (!ipCountryCode || !vpnOrProxySuspected)) {
    const intel = await lookupPublicIpIntelligence(ip);
    if (!ipCountryCode && intel.countryCode) {
      ipCountryCode = intel.countryCode;
    }
    if (intel.isVpnOrDatacenter) {
      vpnOrProxySuspected = true;
      internalReasons.push(
        intel.ispOrOrg ? `IP publique classée VPN/hébergeur (${intel.ispOrOrg})` : 'IP publique classée VPN/hébergeur'
      );
    }
  }

  // Detect strong geographic mismatch between IP and browser timezone/locale
  if (ipCountryCode && tzCountryCode && ipCountryCode !== tzCountryCode) {
    vpnOrProxySuspected = true;
    internalReasons.push(`Conflit IP (${ipCountryCode}) vs Fuseau navigateur (${tzCountryCode})`);
  }

  const authCountry = String(params.authenticatedUserCountryCode || '').toUpperCase().trim().slice(0, 2);
  if (/^[A-Z]{2}$/.test(authCountry) && settings.strictBillingLock) {
    return {
      billingCountryCode: authCountry,
      source: 'verified_account',
      ipCountryCode,
      tzCountryCode,
      localeCountryCode,
      vpnOrProxySuspected,
      internalReasons,
    };
  }

  // If VPN/proxy is suspected and anti-VPN IP downgrade is active, ignore IP (weight = 0)
  if (vpnOrProxySuspected && settings.enabled && settings.downgradePublicIp) {
    if (tzCountryCode) {
      return {
        billingCountryCode: tzCountryCode,
        source: 'browser_timezone',
        ipCountryCode,
        tzCountryCode,
        localeCountryCode,
        vpnOrProxySuspected,
        internalReasons,
      };
    }
    if (localeCountryCode) {
      return {
        billingCountryCode: localeCountryCode,
        source: 'browser_locale',
        ipCountryCode,
        tzCountryCode,
        localeCountryCode,
        vpnOrProxySuspected,
        internalReasons,
      };
    }
    return {
      billingCountryCode: 'BJ',
      source: 'default',
      ipCountryCode,
      tzCountryCode,
      localeCountryCode,
      vpnOrProxySuspected,
      internalReasons,
    };
  }

  if (ipCountryCode) {
    return {
      billingCountryCode: ipCountryCode,
      source: 'ip_geo',
      ipCountryCode,
      tzCountryCode,
      localeCountryCode,
      vpnOrProxySuspected,
      internalReasons,
    };
  }

  if (tzCountryCode) {
    return {
      billingCountryCode: tzCountryCode,
      source: 'browser_timezone',
      ipCountryCode,
      tzCountryCode,
      localeCountryCode,
      vpnOrProxySuspected,
      internalReasons,
    };
  }

  if (localeCountryCode) {
    return {
      billingCountryCode: localeCountryCode,
      source: 'browser_locale',
      ipCountryCode,
      tzCountryCode,
      localeCountryCode,
      vpnOrProxySuspected,
      internalReasons,
    };
  }

  return {
    billingCountryCode: 'BJ',
    source: 'default',
    ipCountryCode,
    tzCountryCode,
    localeCountryCode,
    vpnOrProxySuspected,
    internalReasons,
  };
}

export function getAdminGeoTruthTelemetry(): {
  settings: AntiVpnSettings;
  blockedTrackingEventsCount: number;
  geoChallengeAlertsCount: number;
  recentVpnAlerts: Array<{
    id: string;
    alertType: string;
    severity: string;
    campaignId: string | null;
    details: Record<string, unknown>;
    createdAt: string;
  }>;
} {
  const db = getDb();
  const settings = getAntiVpnSettings();
  const blockedRow = db
    .prepare("SELECT COUNT(*) as cnt FROM fraud_alerts WHERE alert_type = 'VPN_OR_PROXY_TRACKING_BLOCKED'")
    .get() as { cnt: number };
  const geoRow = db
    .prepare("SELECT COUNT(*) as cnt FROM fraud_alerts WHERE alert_type LIKE 'GEO_%' OR alert_type = 'VPN_GEO_CONFLICT_DETECTED'")
    .get() as { cnt: number };

  const recentRows = db
    .prepare(
      `SELECT id, alert_type, severity, campaign_id, details_json, created_at
       FROM fraud_alerts
       WHERE alert_type IN ('VPN_OR_PROXY_TRACKING_BLOCKED', 'VPN_GEO_CONFLICT_DETECTED', 'BOT_TRAFFIC_BLOCKED')
       ORDER BY created_at DESC
       LIMIT 15`
    )
    .all() as Array<{
    id: string;
    alert_type: string;
    severity: string;
    campaign_id: string | null;
    details_json: string | null;
    created_at: string;
  }>;

  return {
    settings,
    blockedTrackingEventsCount: Number(blockedRow?.cnt || 0),
    geoChallengeAlertsCount: Number(geoRow?.cnt || 0),
    recentVpnAlerts: recentRows.map((r) => {
      let details: Record<string, unknown> = {};
      if (r.details_json) {
        try {
          details = JSON.parse(r.details_json) as Record<string, unknown>;
        } catch {
          details = {};
        }
      }
      return {
        id: r.id,
        alertType: r.alert_type,
        severity: r.severity,
        campaignId: r.campaign_id,
        details,
        createdAt: r.created_at,
      };
    }),
  };
}

export interface AdvancedAntiVpnSignalResult {
  isVpnOrProxy: boolean;
  isHighRisk: boolean;
  primaryMethodCode: string;
  riskScore: number;
  reasons: string[];
  detectedCountry: string | null;
  tzCountryCode: string | null;
  localeCountryCode: string | null;
  ispOrOrg: string | null;
  latencyMs: number | null;
  webrtcLeak: boolean;
}

const LOW_LATENCY_HUB_COUNTRIES = new Set([
  'FR', 'DE', 'BE', 'NL', 'CH', 'LU', 'GB', 'IE', 'ES', 'IT', 'PT', 'AT', 'US', 'CA',
]);

export function evaluateAdvancedAntiVpnSignals(params: {
  ipAddress: string;
  headers?: IncomingHttpHeaders;
  browserTimezone?: string | null;
  browserLocale?: string | null;
  latencyMs?: number | null;
  webrtcLeak?: boolean;
  claimedCountryCode?: string | null;
}): AdvancedAntiVpnSignalResult {
  const h = params.headers || {};
  const cleanIp = String(params.ipAddress || '').trim().replace(/^::ffff:/i, '');
  const syncSignals = evaluateSyncProxySignals(cleanIp, h);

  const reasons: string[] = [...syncSignals.reasons];
  let riskScore = syncSignals.isSuspicious ? 65 : 0;
  let primaryMethodCode = 'CLEAN';
  if (syncSignals.isSuspicious) {
    primaryMethodCode = syncSignals.reasons.some((r) => /tor/i.test(r))
      ? 'TOR_EXIT_NODE'
      : syncSignals.reasons.some((r) => /datacenter|vpn|asn/i.test(r))
      ? 'VPN_DATACENTER_IP'
      : 'PROXY_RELAY_CHAIN';
  }

  const rawTzHeader = String(h['x-wa-tz'] || '').trim();
  const rawLangHeader = String(h['x-wa-lang'] || h['accept-language'] || '').trim();
  const tzInput = params.browserTimezone || rawTzHeader || null;
  const localeInput = params.browserLocale || rawLangHeader || null;

  const tzCountryCode = resolveCountryFromTimezone(tzInput);
  const localeCountryCode = resolveCountryFromLocale(localeInput);

  const rawRttHeader = Number(h['x-wa-rtt'] ?? params.latencyMs ?? NaN);
  const latencyMs = Number.isFinite(rawRttHeader) && rawRttHeader > 0 ? Math.round(rawRttHeader) : null;

  const webrtcFlag =
    Boolean(params.webrtcLeak) ||
    String(h['x-wa-webrtc-leak'] || '').trim() === '1' ||
    String(h['x-wa-webrtc-leak'] || '').toLowerCase() === 'true';

  const detectedCountry =
    syncSignals.cachedCountryCode ||
    (params.claimedCountryCode ? String(params.claimedCountryCode).toUpperCase().slice(0, 2) : null);

  let ispOrOrg: string | null = String(h['x-asn-org'] || h['x-isp-org'] || '').trim() || null;
  if (!ispOrOrg && cleanIp && !isPrivateOrLoopbackIp(cleanIp)) {
    const cached = ipIntelCache.get(cleanIp);
    if (cached?.ispOrOrg) ispOrOrg = cached.ispOrOrg;
  }

  // 1. Browser timezone vs IP country mismatch (classic VPN masking EU/US while local clock stays Africa)
  if (detectedCountry && tzCountryCode && detectedCountry !== tzCountryCode) {
    riskScore += 45;
    reasons.push(`Conflit IP (${detectedCountry}) vs fuseau horaire réel (${tzCountryCode})`);
    if (primaryMethodCode === 'CLEAN') primaryMethodCode = 'TIMEZONE_IP_MISMATCH';
  }

  // 2. Network RTT latency anomaly: IP claims EU/US hub, but measured RTT > 220ms typical of cross-continent VPN tunnel
  if (latencyMs !== null && detectedCountry && LOW_LATENCY_HUB_COUNTRIES.has(detectedCountry) && latencyMs >= 220) {
    riskScore += 35;
    reasons.push(`Latence réseau anormale (${latencyMs} ms) incompatible avec une IP locale ${detectedCountry}`);
    if (primaryMethodCode === 'CLEAN') primaryMethodCode = 'LATENCY_GEO_SPOOF';
  } else if (latencyMs !== null && latencyMs >= 650) {
    riskScore += 25;
    reasons.push(`Latence proxy élevée (${latencyMs} ms)`);
    if (primaryMethodCode === 'CLEAN') primaryMethodCode = 'PROXY_LATENCY_ANOMALY';
  }

  // 3. WebRTC leak or mismatch flag
  if (webrtcFlag) {
    riskScore += 40;
    reasons.push('Fuite WebRTC / IP locale en conflit avec la passerelle déclarée');
    if (primaryMethodCode === 'CLEAN') primaryMethodCode = 'WEBRTC_IP_LEAK';
  }

  // 4. Secondary locale vs IP mismatch when corroborated by high latency or missing header agreement
  if (
    detectedCountry &&
    localeCountryCode &&
    detectedCountry !== localeCountryCode &&
    riskScore >= 25
  ) {
    riskScore += 15;
    reasons.push(`Locale navigateur (${localeCountryCode}) incohérente avec l’IP (${detectedCountry})`);
  }

  const isVpnOrProxy = riskScore >= 40;
  const isHighRisk = riskScore >= 60;

  return {
    isVpnOrProxy,
    isHighRisk,
    primaryMethodCode,
    riskScore: Math.min(100, riskScore),
    reasons,
    detectedCountry,
    tzCountryCode,
    localeCountryCode,
    ispOrOrg,
    latencyMs,
    webrtcLeak: webrtcFlag,
  };
}

const MOBILE_CARRIER_CGNAT_PATTERN =
  /\b(mtn|moov|orange|togocom|yas|celtiis|airtel|vodafone|vodacom|sonatel|expresso|glo\b|9mobile|safaricom|telkom|camtel|nexttel|telecel|onatel|malitel|sotelma|zamtel|tigo|ethio\s*telecom|mauritel|chinguitel|inwi|maroc\s*telecom|djezzy|mobilis|ooredoo|mobile|cellular|wireless|gsm|lte|gprs|telecom)\b/i;

export function isMobileCarrierNetwork(
  ispOrOrg?: string | null,
  connectionType?: string | null,
  headers?: IncomingHttpHeaders
): boolean {
  const isp = String(ispOrOrg || headers?.['x-asn-org'] || headers?.['x-isp-org'] || '').trim();
  if (isp && DATACENTER_OR_VPN_PATTERN.test(isp)) {
    return false;
  }
  if (isp && MOBILE_CARRIER_CGNAT_PATTERN.test(isp)) {
    return true;
  }
  const conn = String(connectionType || headers?.['ect'] || headers?.['x-network-type'] || '').toLowerCase();
  if (conn && /(2g|3g|4g|5g|mobile|cellular)/.test(conn) && !isp) {
    return true;
  }
  return false;
}

export function signVisitorCookieId(vid: string): string {
  const clean = String(vid || '').trim();
  const sig = createHmac('sha256', getGeoChallengeSecret()).update(`wa_vid:${clean}`).digest('base64url');
  return `${clean}.${sig}`;
}

export function verifySignedVisitorCookie(rawValue?: string | null): string | null {
  const raw = String(rawValue || '').trim();
  const dotIdx = raw.indexOf('.');
  if (dotIdx <= 4) return null;
  const vid = raw.slice(0, dotIdx);
  const sig = raw.slice(dotIdx + 1);
  if (!/^[a-zA-Z0-9_-]{8,64}$/.test(vid)) return null;
  const expectedSig = createHmac('sha256', getGeoChallengeSecret()).update(`wa_vid:${vid}`).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return vid;
}


