import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import type { Request } from 'express';
import { getDb } from '../../db/client.ts';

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
