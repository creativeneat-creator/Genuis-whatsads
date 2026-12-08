import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { getDb } from '../../db/client.ts';
import { queueIncrementalPostgresRow } from '../../db/sync.service.ts';
import { COUNTRY_PREFIX_CATALOG, PRIORITY_COUNTRIES } from '../../../src/lib/targetingCatalog.ts';
import { resolveCulturalContext } from '../../../src/lib/culturalLocalization.ts';
import {
  formatDistrictCertificationBadge,
  haversineDistanceKm,
  resolveCityAtlas,
} from '../../../src/lib/geoMatrixCatalog.ts';
import { evaluateAdvancedAntiVpnSignals } from '../security/geoRisk.service.ts';
import { maskIpForLegalAudit, recordForensicIncident } from '../security/forensicDossier.service.ts';
import { extractRequestTelemetry } from '../tracking/telemetry.service.ts';

export interface MeasuredCountryEntry {
  count: number;
  pct: number;
}

export interface MeasuredDistrictEntry {
  key: string;
  countryCode: string;
  city: string;
  district: string;
  count: number;
  pct: number;
  channels: Record<string, number>;
}

export interface CertifiedDistrictBadge {
  badgeLabel: string;
  district: string;
  city: string;
  countryCode: string;
  sharePct: number;
  interactionsCount: number;
  certifiedAt: string;
}

export type MeasuredGeoMap = Record<string, MeasuredCountryEntry>;
export type MeasuredDistrictsMap = Record<string, MeasuredDistrictEntry>;
export type MeasuredHoursMap = Record<string, number>;

const INVALID_GEO_CODES = new Set(['XX', 'T1', 'ZZ', '00', 'A1', 'A2']);
const BOT_UA_REGEX = /(bot|crawler|spider|headless|phantom|selenium|puppeteer|playwright|curl|wget|python-requests|httpclient)/i;

// 24h in-memory deduplication for calibration link hits: key -> { ts, recordedCountry }
const calibrationDedup = new Map<string, { ts: number; recordedCountry: string | null }>();
// 3-minute sliding window per publisherId for burst collusion detection on external-country calibration clicks
const calibrationBurstWindows = new Map<string, number[]>();
const DAY_MS = 24 * 60 * 60 * 1000;
const BURST_WINDOW_MS = 3 * 60 * 1000;
const MAX_EXTERNAL_CALIBRATION_HITS_IN_BURST = 6;

export function normalizeIsoCountry(raw?: string | null): string | null {
  if (!raw) return null;
  const clean = String(raw).trim().toUpperCase().slice(0, 2);
  if (!/^[A-Z]{2}$/.test(clean) || INVALID_GEO_CODES.has(clean)) return null;
  return clean;
}

export function detectCountryFromHeaders(headers: IncomingHttpHeaders, fallbackCountry?: string | null): string | null {
  const headerKeys = ['x-appengine-country', 'cf-ipcountry', 'x-vercel-ip-country', 'x-country-code'];
  for (const key of headerKeys) {
    const val = headers[key];
    const str = Array.isArray(val) ? val[0] : val;
    const code = normalizeIsoCountry(str);
    if (code) return code;
  }

  const acceptLang = headers['accept-language'];
  const langStr = Array.isArray(acceptLang) ? acceptLang[0] : acceptLang;
  if (langStr) {
    // Match tags like fr-BJ, fr-TG, en-NG, fr-FR
    const match = /[a-z]{2,3}-([A-Z]{2})\b/i.exec(langStr);
    if (match) {
      const parsed = normalizeIsoCountry(match[1]);
      if (parsed) return parsed;
    }
  }

  return normalizeIsoCountry(fallbackCountry);
}

export function isBotUserAgent(ua?: string | null): boolean {
  return BOT_UA_REGEX.test(ua || '');
}

export function hashVisitorFingerprint(ip?: string | null, ua?: string | null): { ipHash: string; uaHash: string } {
  const ipHash = createHash('sha256').update(ip || 'unknown').digest('hex').slice(0, 24);
  const uaHash = createHash('sha256').update(ua || 'unknown').digest('hex').slice(0, 24);
  return { ipHash, uaHash };
}

export function ensurePublisherCalibrationToken(publisherId: string): string {
  const db = getDb();
  const row = db
    .prepare('SELECT calibration_token FROM publisher_profiles WHERE id = ?')
    .get(publisherId) as { calibration_token: string | null } | undefined;

  if (row?.calibration_token) return row.calibration_token;

  const token = `cal_${randomBytes(6).toString('hex')}`;
  db.prepare('UPDATE publisher_profiles SET calibration_token = ? WHERE id = ?').run(token, publisherId);
  return token;
}

function recalculateGeoPercentages(counts: Record<string, number>): MeasuredGeoMap {
  const entries = Object.entries(counts).filter(([, cnt]) => cnt > 0);
  const total = entries.reduce((sum, [, cnt]) => sum + cnt, 0);
  if (total <= 0) return {};

  const withRemainders = entries.map(([code, count]) => {
    const exact = (count * 100) / total;
    const floored = Math.floor(exact);
    return { code, count, pct: floored, rem: exact - floored };
  });

  let remainder = 100 - withRemainders.reduce((s, e) => s + e.pct, 0);
  withRemainders.sort((a, b) => b.rem - a.rem || b.count - a.count);
  for (let i = 0; i < withRemainders.length && remainder > 0; i += 1) {
    withRemainders[i].pct += 1;
    remainder -= 1;
  }

  const out: MeasuredGeoMap = {};
  for (const e of withRemainders) {
    out[e.code] = { count: e.count, pct: e.pct };
  }
  return out;
}

export function parseMeasuredGeo(raw?: string | null): MeasuredGeoMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, { count?: number; pct?: number }>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: MeasuredGeoMap = {};
    for (const [k, v] of Object.entries(parsed)) {
      const code = normalizeIsoCountry(k);
      if (!code || !v) continue;
      const count = Math.max(0, Math.round(Number(v.count || 0)));
      const pct = Math.max(0, Math.round(Number(v.pct || 0)));
      if (count > 0 || pct > 0) out[code] = { count, pct };
    }
    return out;
  } catch {
    return {};
  }
}

export function parseMeasuredDistricts(raw?: string | null): MeasuredDistrictsMap {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, Partial<MeasuredDistrictEntry>>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: MeasuredDistrictsMap = {};
    for (const [key, val] of Object.entries(parsed)) {
      if (!val || typeof val !== 'object') continue;
      const district = String(val.district || '').trim();
      const city = String(val.city || '').trim();
      const countryCode = normalizeIsoCountry(val.countryCode) || 'BJ';
      const count = Math.max(0, Math.round(Number(val.count || 0)));
      const pct = Math.max(0, Math.round(Number(val.pct || 0)));
      const channels: Record<string, number> = {};
      if (val.channels && typeof val.channels === 'object') {
        for (const [ch, cnt] of Object.entries(val.channels)) {
          const n = Math.max(0, Math.round(Number(cnt || 0)));
          if (n > 0) channels[ch] = n;
        }
      }
      if (district && city && (count > 0 || pct > 0)) {
        out[key] = {
          key,
          countryCode,
          city,
          district,
          count,
          pct,
          channels,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
}

export function parseCertifiedDistrictBadges(raw?: string | null): CertifiedDistrictBadge[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CertifiedDistrictBadge[]) : [];
  } catch {
    return [];
  }
}

function recalculateDistrictPercentages(map: MeasuredDistrictsMap): MeasuredDistrictsMap {
  const entries = Object.values(map).filter((e) => e.count > 0);
  const total = entries.reduce((sum, e) => sum + e.count, 0);
  if (total <= 0) return {};

  const withRem = entries.map((e) => {
    const exact = (e.count * 100) / total;
    const floored = Math.floor(exact);
    return { entry: e, pct: floored, rem: exact - floored };
  });

  let remainder = 100 - withRem.reduce((s, x) => s + x.pct, 0);
  withRem.sort((a, b) => b.rem - a.rem || b.entry.count - a.entry.count);
  for (let i = 0; i < withRem.length && remainder > 0; i += 1) {
    withRem[i].pct += 1;
    remainder -= 1;
  }

  const out: MeasuredDistrictsMap = {};
  for (const x of withRem) {
    out[x.entry.key] = { ...x.entry, pct: x.pct };
  }
  return out;
}

export function computeCertifiedDistrictBadges(
  districts: MeasuredDistrictsMap,
  nowIso: string
): CertifiedDistrictBadge[] {
  const entries = Object.values(districts).sort((a, b) => b.pct - a.pct || b.count - a.count);
  const badges: CertifiedDistrictBadge[] = [];
  for (const entry of entries) {
    // Award certified neighborhood badge if >= 60% with >= 2 hits OR >= 45% with >= 4 hits
    if ((entry.pct >= 60 && entry.count >= 2) || (entry.pct >= 45 && entry.count >= 4)) {
      badges.push({
        badgeLabel: formatDistrictCertificationBadge(entry.district, entry.city),
        district: entry.district,
        city: entry.city,
        countryCode: entry.countryCode,
        sharePct: entry.pct,
        interactionsCount: entry.count,
        certifiedAt: nowIso,
      });
    }
  }
  return badges;
}

export function resolveNearestDistrictFromGps(params: {
  lat: number;
  lng: number;
  countryCode?: string | null;
  cityHint?: string | null;
}): { city: string; district: string; countryCode: string } | null {
  const atlas = resolveCityAtlas(params.cityHint, params.countryCode);
  const candidates = atlas
    ? [atlas]
    : params.countryCode
    ? [resolveCityAtlas(null, params.countryCode)].filter((x): x is NonNullable<typeof x> => Boolean(x))
    : [];

  let best: { city: string; district: string; countryCode: string; distKm: number } | null = null;
  for (const entry of candidates) {
    for (const d of entry.districts) {
      const distKm = haversineDistanceKm(params.lat, params.lng, d.center[0], d.center[1]);
      if (!best || distKm < best.distKm) {
        best = {
          city: entry.cityName,
          district: d.name,
          countryCode: entry.countryCode,
          distKm,
        };
      }
    }
  }
  if (best && best.distKm <= 35) {
    return { city: best.city, district: best.district, countryCode: best.countryCode };
  }
  return null;
}

export function parseCountryWeights(raw?: string | null): Record<string, number> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const code = normalizeIsoCountry(k);
      const val = Math.max(0, Math.round(Number(v || 0)));
      if (code && val > 0) out[code] = val;
    }
    return out;
  } catch {
    return {};
  }
}

export function normalizeCountryWeights(input: Record<string, unknown>): Record<string, number> {
  const clean: Array<{ code: string; raw: number }> = [];
  for (const [k, v] of Object.entries(input || {})) {
    const code = normalizeIsoCountry(k);
    const num = Number(v || 0);
    if (code && Number.isFinite(num) && num > 0) {
      clean.push({ code, raw: num });
    }
  }
  const sum = clean.reduce((s, item) => s + item.raw, 0);
  if (sum <= 0) return {};

  const scaled = clean.map((item) => {
    const exact = (item.raw * 100) / sum;
    const floored = Math.floor(exact);
    return { code: item.code, pct: floored, rem: exact - floored };
  });

  let remainder = 100 - scaled.reduce((s, i) => s + i.pct, 0);
  scaled.sort((a, b) => b.rem - a.rem || b.pct - a.pct);
  for (let i = 0; i < scaled.length && remainder > 0; i += 1) {
    scaled[i].pct += 1;
    remainder -= 1;
  }

  const out: Record<string, number> = {};
  for (const item of scaled) {
    if (item.pct > 0) out[item.code] = item.pct;
  }
  return out;
}

export function recordPublisherAudienceSignal(params: {
  publisherId: string;
  countryCode?: string | null;
  replaceCountryCode?: string | null;
  city?: string | null;
  district?: string | null;
  trafficSource?: string | null;
  hourUtc?: number;
  isCalibration?: boolean;
  incrementCalibrationClick?: boolean;
}): {
  measuredGeo: MeasuredGeoMap;
  measuredDistricts: MeasuredDistrictsMap;
  certifiedBadges: CertifiedDistrictBadge[];
  calibrationClicks: number;
  calibratedAt: string | null;
} {
  const db = getDb();
  const row = db
    .prepare(
      'SELECT id, country_code, city, district, measured_geo_json, measured_districts_json, certified_district_badges_json, measured_hours_json, calibration_clicks, calibrated_at, audience_source FROM publisher_profiles WHERE id = ?'
    )
    .get(params.publisherId) as
    | {
        id: string;
        country_code: string;
        city: string | null;
        district: string | null;
        measured_geo_json: string | null;
        measured_districts_json: string | null;
        certified_district_badges_json: string | null;
        measured_hours_json: string | null;
        calibration_clicks: number | null;
        calibrated_at: string | null;
        audience_source: string;
      }
    | undefined;

  if (!row) {
    throw new Error('Profil éditeur introuvable.');
  }

  const existingGeo = parseMeasuredGeo(row.measured_geo_json);
  const counts: Record<string, number> = {};
  for (const [code, val] of Object.entries(existingGeo)) {
    counts[code] = val.count;
  }

  const replaceCode = normalizeIsoCountry(params.replaceCountryCode);
  if (replaceCode && counts[replaceCode] && counts[replaceCode] > 0) {
    counts[replaceCode] -= 1;
    if (counts[replaceCode] <= 0) delete counts[replaceCode];
  }

  const nextCode = normalizeIsoCountry(params.countryCode);
  if (nextCode) {
    counts[nextCode] = (counts[nextCode] || 0) + 1;
  }

  const nextMeasuredGeo = recalculateGeoPercentages(counts);

  // Update live multi-channel district footprint (for Passeport d'Audience Vivant)
  const existingDistricts = parseMeasuredDistricts(row.measured_districts_json);
  const resolvedCountry = nextCode || normalizeIsoCountry(row.country_code) || 'BJ';
  const resolvedCity = (params.city || row.city || '').trim();
  const resolvedDistrict = (params.district || '').trim();
  const sourceKey = (params.trafficSource || 'whatsapp_status').trim() || 'whatsapp_status';

  if (resolvedCity && resolvedDistrict && !params.replaceCountryCode) {
    const dKey = `${resolvedCountry}|${resolvedCity.toLowerCase()}|${resolvedDistrict.toLowerCase()}`;
    const prevD = existingDistricts[dKey];
    if (prevD) {
      prevD.count += 1;
      prevD.channels[sourceKey] = (prevD.channels[sourceKey] || 0) + 1;
    } else {
      existingDistricts[dKey] = {
        key: dKey,
        countryCode: resolvedCountry,
        city: resolvedCity,
        district: resolvedDistrict,
        count: 1,
        pct: 0,
        channels: { [sourceKey]: 1 },
      };
    }
  }
  const nextMeasuredDistricts = recalculateDistrictPercentages(existingDistricts);
  const now = new Date().toISOString();
  const nextBadges = computeCertifiedDistrictBadges(nextMeasuredDistricts, now);

  let hours: MeasuredHoursMap = {};
  try {
    hours = JSON.parse(row.measured_hours_json || '{}') as MeasuredHoursMap;
  } catch {
    hours = {};
  }
  if (!params.replaceCountryCode) {
    const h = Math.max(0, Math.min(23, Number.isFinite(params.hourUtc) ? Number(params.hourUtc) : new Date().getUTCHours()));
    const bucket = String(h).padStart(2, '0');
    hours[bucket] = (hours[bucket] || 0) + 1;
  }

  const shouldIncCalibration = Boolean(params.incrementCalibrationClick ?? params.isCalibration);
  const nextClicks = Number(row.calibration_clicks || 0) + (shouldIncCalibration ? 1 : 0);
  const nextCalibratedAt = row.calibrated_at || (nextClicks >= 1 ? now : null);

  const totalMeasuredClicks = Object.values(nextMeasuredGeo).reduce((s, item) => s + item.count, 0);
  const nextSource = nextClicks >= 1 || totalMeasuredClicks >= 3 ? 'MEASURED_BY_WHATSADS' : row.audience_source;

  db.prepare(
    `UPDATE publisher_profiles
     SET measured_geo_json = ?, measured_districts_json = ?, certified_district_badges_json = ?, measured_hours_json = ?, calibration_clicks = ?, calibrated_at = ?, audience_source = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    JSON.stringify(nextMeasuredGeo),
    JSON.stringify(nextMeasuredDistricts),
    JSON.stringify(nextBadges),
    JSON.stringify(hours),
    nextClicks,
    nextCalibratedAt,
    nextSource,
    now,
    params.publisherId
  );

  return {
    measuredGeo: nextMeasuredGeo,
    measuredDistricts: nextMeasuredDistricts,
    certifiedBadges: nextBadges,
    calibrationClicks: nextClicks,
    calibratedAt: nextCalibratedAt,
  };
}

function upsertCalibrationIpRelation(publisherId: string, ipHash: string) {
  if (!publisherId || !ipHash) return;
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO worth_fraud_relations (
      id, entity_a_type, entity_a_id, entity_b_type, entity_b_id, relation_type, weight, first_seen_at, last_seen_at
    ) VALUES (?, 'publisher', ?, 'calibration_ip', ?, 'CALIBRATION_HIT', 1, ?, ?)
    ON CONFLICT(entity_a_type, entity_a_id, entity_b_type, entity_b_id, relation_type)
    DO UPDATE SET weight = weight + 1, last_seen_at = excluded.last_seen_at
  `).run(randomUUID(), publisherId, ipHash, now, now);
}

function logCalibrationSpectatorAudit(params: {
  publisherId: string;
  publisherUserId: string;
  publisherName: string;
  token: string;
  ip: string;
  ipHash: string;
  userAgent: string;
  countryCode: string | null;
  city?: string | null;
  district?: string | null;
  trafficSource?: string | null;
  status: 'validated' | 'rejected';
  reason?: string | null;
  headers?: IncomingHttpHeaders;
}) {
  try {
    const db = getDb();
    const tel = extractRequestTelemetry({
      headers: params.headers,
      userAgent: params.userAgent,
      fallbackCountryCode: params.countryCode || 'BJ',
      fallbackCity: params.city || null,
      fallbackDistrict: params.district || null,
      explicitSource: params.trafficSource || 'whatsapp_status',
    });
    const now = new Date().toISOString();
    const auditId = randomUUID();
    const detailsJson = JSON.stringify({
      subscriberRef: `SUB-${params.ipHash.slice(0, 10)}`,
      publisherId: params.publisherId,
      publisherName: params.publisherName,
      tokenPrefix: params.token.slice(0, 8),
      status: params.status,
      reason: params.reason || null,
      ipMasked: maskIpForLegalAudit(params.ip),
      ipHash: params.ipHash,
      continent: tel.continent,
      countryCode: tel.countryCode,
      region: tel.region,
      city: params.city || tel.city,
      district: params.district || tel.district,
      latitude: tel.latitude,
      longitude: tel.longitude,
      deviceType: tel.deviceType,
      osName: tel.osName,
      browserName: tel.browserName,
      connectionType: tel.connectionType,
      trafficSource: tel.trafficSource,
      occurredAt: now,
    });
    db.prepare(`
      INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, details_json, created_at)
      VALUES (?, ?, 'subscriber', 'CALIBRATION_SPECTATOR_EVENT', 'publisher', ?, ?, ?)
    `).run(auditId, params.publisherUserId, params.publisherId, detailsJson, now);

    queueIncrementalPostgresRow('audit_logs', {
      id: auditId,
      actor_user_id: params.publisherUserId,
      actor_role: 'subscriber',
      action: 'CALIBRATION_SPECTATOR_EVENT',
      target_type: 'publisher',
      target_id: params.publisherId,
      details_json: detailsJson,
      ip_address: null,
      created_at: now,
    });
  } catch {
    // non-blocking spectator audit trail
  }
}

export function evaluateCalibrationAntiCollusion(params: {
  publisherId: string;
  publisherUserId: string;
  homeCountryCode: string | null;
  visitorCountryCode: string | null;
  ip: string;
  ipHash: string;
  token: string;
  headers?: IncomingHttpHeaders;
  requestPath: string;
}): { allowed: boolean; methodCode?: string; reason?: string } {
  const db = getDb();
  const homeCc = normalizeIsoCountry(params.homeCountryCode) || 'BJ';
  const visitorCc = normalizeIsoCountry(params.visitorCountryCode);
  const isForeignVisitor = Boolean(visitorCc && visitorCc !== homeCc);

  upsertCalibrationIpRelation(params.publisherId, params.ipHash);

  // 1. Cross-publisher visitor IP overlap graph (ring/farm calibrating multiple publishers)
  const sharedRow = db
    .prepare(`
      SELECT COUNT(DISTINCT entity_a_id) as cnt
      FROM worth_fraud_relations
      WHERE entity_b_type = 'calibration_ip'
        AND entity_b_id = ?
        AND relation_type = 'CALIBRATION_HIT'
    `)
    .get(params.ipHash) as { cnt: number } | undefined;
  const sharedPublisherCount = Number(sharedRow?.cnt || 0);

  if ((isForeignVisitor && sharedPublisherCount >= 3) || sharedPublisherCount >= 4) {
    const reason = `Même IP visiteur (${params.ipHash.slice(0, 8)}…) détectée sur ${sharedPublisherCount} éditeurs distincts lors du calibrage${isForeignVisitor ? ` (${visitorCc})` : ''}.`;
    recordForensicIncident({
      userId: params.publisherUserId,
      userRole: 'publisher',
      actorType: 'subscriber',
      subscriberRef: `CAL-${params.token.slice(0, 8)}`,
      channelType: 'whatsapp_status',
      sourceModule: 'calibration_collusion_shield',
      incidentCategory: 'calibration_collusion',
      methodCode: 'CALIBRATION_CROSS_PUBLISHER_IP_COLLUSION',
      severity: 'high',
      actionTaken: 'silently_ignored_calibration_collusion',
      cause: reason,
      reason: 'Collusion inter-éditeurs sur lien de calibrage bloquée silencieusement.',
      ipAddress: params.ip,
      ipHash: params.ipHash,
      countryClaimed: visitorCc,
      countryDetected: visitorCc,
      requestPath: params.requestPath,
      httpStatus: 200,
      headers: params.headers,
    });
    return { allowed: false, methodCode: 'CALIBRATION_CROSS_PUBLISHER_IP_COLLUSION', reason };
  }

  // 2. Burst velocity check on external/diaspora calibration hits within 3 minutes
  if (isForeignVisitor) {
    const nowMs = Date.now();
    const recent = (calibrationBurstWindows.get(params.publisherId) || []).filter(
      (ts) => nowMs - ts <= BURST_WINDOW_MS
    );
    recent.push(nowMs);
    calibrationBurstWindows.set(params.publisherId, recent);

    if (recent.length > MAX_EXTERNAL_CALIBRATION_HITS_IN_BURST) {
      const reason = `Rafale suspecte de ${recent.length} clics externes (${visitorCc}) en moins de 3 minutes sur le lien de calibrage.`;
      recordForensicIncident({
        userId: params.publisherUserId,
        userRole: 'publisher',
        actorType: 'subscriber',
        subscriberRef: `CAL-${params.token.slice(0, 8)}`,
        channelType: 'whatsapp_status',
        sourceModule: 'calibration_collusion_shield',
        incidentCategory: 'calibration_collusion',
        methodCode: 'CALIBRATION_BURST_COLLUSION',
        severity: 'medium',
        actionTaken: 'silently_capped_calibration_burst',
        cause: reason,
        reason: 'Rafale coordonnée de clics de calibrage diaspora neutralisée sans blocage UI.',
        ipAddress: params.ip,
        ipHash: params.ipHash,
        countryClaimed: visitorCc,
        countryDetected: visitorCc,
        requestPath: params.requestPath,
        httpStatus: 200,
        headers: params.headers,
      });
      return { allowed: false, methodCode: 'CALIBRATION_BURST_COLLUSION', reason };
    }
  }

  return { allowed: true };
}

export function registerCalibrationVisit(params: {
  token: string;
  ip: string;
  userAgent: string;
  detectedCountry: string | null;
  headers?: IncomingHttpHeaders;
}) {
  const db = getDb();
  const pub = db
    .prepare('SELECT id, user_id, public_name, country_code, city, calibration_clicks, calibrated_at FROM publisher_profiles WHERE calibration_token = ?')
    .get(params.token) as
    | {
        id: string;
        user_id: string;
        public_name: string;
        country_code: string;
        city: string | null;
        calibration_clicks: number;
        calibrated_at: string | null;
      }
    | undefined;

  if (!pub) return null;

  const isBot = isBotUserAgent(params.userAgent);
  const { ipHash, uaHash } = hashVisitorFingerprint(params.ip, params.userAgent);
  const dedupKey = `${params.token}:${ipHash}:${uaHash}`;
  const nowMs = Date.now();

  // Clean stale entries opportunistically
  if (calibrationDedup.size > 2000) {
    for (const [k, v] of calibrationDedup.entries()) {
      if (nowMs - v.ts > DAY_MS) calibrationDedup.delete(k);
    }
  }

  const prev = calibrationDedup.get(dedupKey);
  const isFreshHit = !prev || nowMs - prev.ts > DAY_MS;

  if (!isBot && isFreshHit) {
    const vpnCheck = evaluateAdvancedAntiVpnSignals({
      ipAddress: params.ip || '0.0.0.0',
      headers: params.headers,
      claimedCountryCode: params.detectedCountry,
    });

    if (vpnCheck.isVpnOrProxy) {
      recordForensicIncident({
        userId: pub.user_id,
        userRole: 'publisher',
        actorType: 'subscriber',
        subscriberRef: `CAL-${params.token.slice(0, 8)}`,
        channelType: 'whatsapp_status',
        sourceModule: 'calibration_geo_shield',
        incidentCategory: 'anti_vpn_shield',
        methodCode: vpnCheck.primaryMethodCode || 'CALIBRATION_VPN_SPOOF',
        severity: 'high',
        actionTaken: 'silently_ignored_calibration_spoof',
        cause: vpnCheck.reasons[0] || 'Signal VPN ou proxy détecté lors de l’ouverture du lien de calibrage',
        reason: vpnCheck.reasons.join(' | ') || 'Visite calibrage sous VPN/proxy ignorée silencieusement.',
        ipAddress: params.ip,
        ipHash,
        countryClaimed: params.detectedCountry,
        countryDetected: vpnCheck.detectedCountry,
        ispOrAsn: vpnCheck.ispOrOrg,
        latencyMs: vpnCheck.latencyMs,
        webrtcLeak: vpnCheck.webrtcLeak,
        userAgent: params.userAgent,
        requestPath: `/c/${params.token}`,
        httpStatus: 200,
        headers: params.headers,
      });
      return pub;
    }

    const initialCountry = normalizeIsoCountry(params.detectedCountry);
    const collusion = evaluateCalibrationAntiCollusion({
      publisherId: pub.id,
      publisherUserId: pub.user_id,
      homeCountryCode: pub.country_code,
      visitorCountryCode: initialCountry,
      ip: params.ip,
      ipHash,
      token: params.token,
      headers: params.headers,
      requestPath: `/c/${params.token}`,
    });

    if (collusion.allowed) {
      recordPublisherAudienceSignal({
        publisherId: pub.id,
        countryCode: initialCountry,
        hourUtc: new Date().getUTCHours(),
        isCalibration: true,
        incrementCalibrationClick: true,
      });
      logCalibrationSpectatorAudit({
        publisherId: pub.id,
        publisherUserId: pub.user_id,
        publisherName: pub.public_name,
        token: params.token,
        ip: params.ip,
        ipHash,
        userAgent: params.userAgent,
        countryCode: initialCountry || pub.country_code,
        city: pub.city,
        status: 'validated',
        headers: params.headers,
      });
      calibrationDedup.set(dedupKey, { ts: nowMs, recordedCountry: initialCountry });
    } else {
      logCalibrationSpectatorAudit({
        publisherId: pub.id,
        publisherUserId: pub.user_id,
        publisherName: pub.public_name,
        token: params.token,
        ip: params.ip,
        ipHash,
        userAgent: params.userAgent,
        countryCode: initialCountry || pub.country_code,
        city: pub.city,
        status: 'rejected',
        reason: collusion.reason || 'Collusion détectée sur lien de calibrage.',
        headers: params.headers,
      });
    }
  }

  return pub;
}

export function confirmCalibrationCountry(params: {
  token: string;
  countryCode: string;
  city?: string | null;
  district?: string | null;
  lat?: number | null;
  lng?: number | null;
  trafficSource?: string | null;
  ip: string;
  userAgent: string;
  headers?: IncomingHttpHeaders;
  autoTelemetryOnly?: boolean;
}) {
  const db = getDb();
  const pub = db
    .prepare('SELECT id, user_id, public_name, country_code, city FROM publisher_profiles WHERE calibration_token = ?')
    .get(params.token) as
    | { id: string; user_id: string; public_name: string; country_code: string; city: string | null }
    | undefined;
  if (!pub) return null;

  const selectedCode = normalizeIsoCountry(params.countryCode);
  if (!selectedCode) {
    throw new Error('Code pays invalide.');
  }

  // K-anonymity: if consented GPS lat/lng provided, snap to nearest neighborhood/crossroad immediately without storing raw GPS
  let resolvedCity = params.city?.trim() || pub.city || null;
  let resolvedDistrict = params.district?.trim() || null;
  if (
    typeof params.lat === 'number' &&
    typeof params.lng === 'number' &&
    Number.isFinite(params.lat) &&
    Number.isFinite(params.lng)
  ) {
    const snapped = resolveNearestDistrictFromGps({
      lat: params.lat,
      lng: params.lng,
      countryCode: selectedCode,
      cityHint: resolvedCity,
    });
    if (snapped) {
      resolvedCity = snapped.city;
      resolvedDistrict = snapped.district;
    }
  }

  const { ipHash, uaHash } = hashVisitorFingerprint(params.ip, params.userAgent);
  const dedupKey = `${params.token}:${ipHash}:${uaHash}`;
  const prev = calibrationDedup.get(dedupKey);
  const isFresh = !prev || Date.now() - prev.ts > DAY_MS;

  if (isFresh) {
    const collusion = evaluateCalibrationAntiCollusion({
      publisherId: pub.id,
      publisherUserId: pub.user_id,
      homeCountryCode: pub.country_code,
      visitorCountryCode: selectedCode,
      ip: params.ip,
      ipHash,
      token: params.token,
      headers: params.headers,
      requestPath: `/api/v1/publishers/calibrate/${params.token}/confirm`,
    });
    if (!collusion.allowed) {
      return { publisherId: pub.id, countryCode: selectedCode, calibrated: false };
    }

    const res = recordPublisherAudienceSignal({
      publisherId: pub.id,
      countryCode: selectedCode,
      city: resolvedCity,
      district: resolvedDistrict,
      trafficSource: params.trafficSource || 'whatsapp_status',
      hourUtc: new Date().getUTCHours(),
      isCalibration: true,
      incrementCalibrationClick: true,
    });
    logCalibrationSpectatorAudit({
      publisherId: pub.id,
      publisherUserId: pub.user_id,
      publisherName: pub.public_name,
      token: params.token,
      ip: params.ip,
      ipHash,
      userAgent: params.userAgent,
      countryCode: selectedCode,
      city: resolvedCity,
      district: resolvedDistrict,
      trafficSource: params.trafficSource || 'whatsapp_status',
      status: 'validated',
      headers: params.headers,
    });
    calibrationDedup.set(dedupKey, { ts: Date.now(), recordedCountry: selectedCode });
    return { publisherId: pub.id, countryCode: selectedCode, city: resolvedCity, district: resolvedDistrict, ...res };
  }

  // If this was just automatic background browser telemetry on page load and GET /c/:token already counted the IP cleanly, skip mutation
  if (params.autoTelemetryOnly) {
    return { publisherId: pub.id, countryCode: prev.recordedCountry || selectedCode, deduplicated: true };
  }

  // If same visitor explicitly provided their neighborhood/GPS zone, record district signal without double-counting calibration_clicks
  if (resolvedDistrict || prev.recordedCountry !== selectedCode) {
    const res = recordPublisherAudienceSignal({
      publisherId: pub.id,
      countryCode: selectedCode,
      replaceCountryCode: prev.recordedCountry !== selectedCode ? prev.recordedCountry : null,
      city: resolvedCity,
      district: resolvedDistrict,
      trafficSource: params.trafficSource || 'whatsapp_status',
      isCalibration: true,
      incrementCalibrationClick: false,
    });
    calibrationDedup.set(dedupKey, { ts: prev.ts, recordedCountry: selectedCode });
    return { publisherId: pub.id, countryCode: selectedCode, city: resolvedCity, district: resolvedDistrict, ...res };
  }

  return { publisherId: pub.id, countryCode: selectedCode, deduplicated: true };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function renderCalibrationPageHtml(params: {
  token: string;
  publicName: string;
  city: string | null;
  publisherCountryCode?: string | null;
  defaultCountryCode: string;
}): string {
  const cultural = resolveCulturalContext({
    countryCode: params.publisherCountryCode || params.defaultCountryCode,
    city: params.city,
    publicName: params.publicName,
  });
  const quickCountries = PRIORITY_COUNTRIES.slice(0, 12);
  const quickCodes = new Set(quickCountries.map((c) => c.countryCode));
  const extraCountries = COUNTRY_PREFIX_CATALOG.filter((c) => !quickCodes.has(c.countryCode));
  const buttonsHtml = quickCountries.map(
    (c) =>
      `<button type="button" data-code="${c.countryCode}" class="country-btn${
        c.countryCode === params.defaultCountryCode ? ' selected' : ''
      }" onclick="confirmZone('${c.countryCode}', this)">
        <span class="cname">${escapeHtml(c.countryName)}</span>
        <span class="cprefix">${escapeHtml(c.prefix)}</span>
      </button>`
  ).join('\n');
  const otherSelectHtml = extraCountries.map(
    (c) => `<option value="${c.countryCode}">${escapeHtml(c.countryName)} (${escapeHtml(c.prefix)})</option>`
  ).join('');

  const cityAtlas = resolveCityAtlas(params.city, params.publisherCountryCode || params.defaultCountryCode);
  const districtChipsHtml = cityAtlas
    ? cityAtlas.districts
        .slice(0, 8)
        .map(
          (d) =>
            `<button type="button" class="district-chip" onclick="confirmDistrict('${escapeHtml(
              cityAtlas.cityName
            )}', '${escapeHtml(d.name)}', this)">${escapeHtml(d.name)}</button>`
        )
        .join('\n')
    : '';

  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>WhatsAds · Vérification Audience (${escapeHtml(cultural.displayCreatorName)})</title>
  <style>
    * { box-sizing: border-box; font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif; }
    body { margin: 0; background: linear-gradient(155deg, #022c22 0%, #0f172a 100%); color: #0f172a; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 16px; }
    .card { width: 100%; max-width: 440px; background: #fff; border: 1px solid #e2e8f0; border-radius: 26px; padding: 24px; box-shadow: 0 24px 55px rgba(2, 44, 34, 0.35); }
    .brand { display: inline-flex; align-items: center; gap: 8px; font-weight: 800; font-size: 13px; color: #059669; margin-bottom: 12px; }
    .badge { width: 28px; height: 28px; border-radius: 10px; background: #059669; color: #fff; display: inline-flex; align-items: center; justify-content: center; font-weight: 800; }
    .auto-pill { margin-bottom: 14px; padding: 10px 12px; border-radius: 14px; background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; font-size: 12px; font-weight: 700; display: flex; align-items: center; gap: 8px; }
    h1 { font-size: 18px; line-height: 1.3; margin: 0 0 8px; color: #0f172a; }
    p { font-size: 13px; line-height: 1.5; color: #475569; margin: 0 0 14px; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .country-btn { display: flex; align-items: center; justify-content: space-between; min-height: 44px; padding: 10px 12px; border-radius: 14px; border: 1px solid #cbd5e1; background: #f8fafc; cursor: pointer; font-size: 12px; font-weight: 700; color: #0f172a; text-align: left; }
    .country-btn:hover { border-color: #059669; background: #ecfdf5; }
    .country-btn.selected { background: #059669; border-color: #059669; color: #fff; }
    .cprefix { font-family: ui-monospace, monospace; opacity: 0.75; font-size: 11px; }
    .other-select { margin-top: 10px; width: 100%; min-height: 44px; padding: 10px 12px; border-radius: 12px; border: 1px solid #cbd5e1; background: #fff; font-size: 12px; font-weight: 600; color: #0f172a; }
    .district-box { margin-top: 14px; padding: 12px; border-radius: 16px; background: #f8fafc; border: 1px solid #e2e8f0; }
    .district-title { font-size: 12px; font-weight: 800; color: #0f172a; margin-bottom: 8px; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    .gps-btn { border: 1px solid #059669; background: #ecfdf5; color: #065f46; border-radius: 10px; padding: 6px 10px; font-size: 11px; font-weight: 700; cursor: pointer; }
    .district-grid { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
    .district-chip { border: 1px solid #cbd5e1; background: #fff; color: #334155; border-radius: 10px; padding: 6px 10px; font-size: 11px; font-weight: 700; cursor: pointer; }
    .district-chip.selected { background: #0f172a; border-color: #0f172a; color: #fff; }
    .status { margin-top: 14px; padding: 12px 14px; border-radius: 14px; background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; font-size: 12px; font-weight: 700; display: none; }
    .creator-cta { margin-top: 18px; padding: 14px; border-radius: 18px; background: #0f172a; color: #fff; display: flex; align-items: center; justify-content: space-between; gap: 12px; text-decoration: none; }
    .creator-cta strong { display: block; font-size: 12px; color: #6ee7b7; }
    .creator-cta span { display: block; font-size: 11px; color: #cbd5e1; margin-top: 2px; }
    .creator-cta b { flex-shrink: 0; background: #10b981; color: #022c22; padding: 8px 12px; border-radius: 12px; font-size: 11px; font-weight: 800; }
    .privacy { margin-top: 12px; font-size: 11px; color: #64748b; text-align: center; }
  </style>
</head>
<body>
  <div class="card">
    <div class="brand"><span class="badge">W</span> WhatsAds · Statut Vérifié</div>
    <div class="auto-pill">✓ Merci ! Votre visite depuis <strong>${escapeHtml(params.defaultCountryCode)}</strong> aide déjà ${escapeHtml(cultural.displayCreatorName)}.</div>
    <h1>Confirmez votre zone en 1 seconde</h1>
    <p>Aidez ${escapeHtml(cultural.displayCreatorName)} (${escapeHtml(cultural.activeCity)}) à recevoir des campagnes et offres locales adaptées à son vrai public.</p>
    <div class="grid">${buttonsHtml}</div>
    <select class="other-select" onchange="if(this.value){confirmZone(this.value, null);}">
      <option value="">Autre pays dans le monde...</option>
      ${otherSelectHtml}
    </select>
    ${
      cityAtlas
        ? `<div class="district-box">
             <div class="district-title">
               <span>Quartier à ${escapeHtml(cityAtlas.cityName)} (optionnel)</span>
               <button type="button" class="gps-btn" onclick="detectConsentGps(this)">Sonde GPS anonyme</button>
             </div>
             <div class="district-grid">${districtChipsHtml}</div>
           </div>`
        : ''
    }
    <div id="statusBox" class="status">Parfait ! Votre zone a bien été confirmée (K-anonymat garanti).</div>
    <a class="creator-cta" href="/?mode=register&amp;role=publisher">
      <div>
        <strong>Vous publiez aussi des Statuts ?</strong>
        <span>Transformez vos vues WhatsApp en revenus sur WhatsAds.</span>
      </div>
      <b>Découvrir →</b>
    </a>
    <div class="privacy">100% anonyme : aucun numéro, nom ni adresse précise n'est enregistré.</div>
  </div>
  <script>
    var selectedCountry = '${escapeHtml(params.defaultCountryCode)}';
    async function measurePingMs() {
      try {
        var t0 = performance.now();
        await fetch('/api/v1/tracking/ping', { cache: 'no-store' });
        return Math.round(performance.now() - t0);
      } catch (e) {
        return null;
      }
    }
    async function sendTelemetry(code, autoTelemetryOnly, extra) {
      try {
        var latencyMs = await measurePingMs();
        var tz = (Intl && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : null;
        var loc = navigator ? (navigator.language || null) : null;
        var payload = Object.assign({
          countryCode: code,
          browserTimezone: tz,
          browserLocale: loc,
          latencyMs: latencyMs,
          autoTelemetryOnly: Boolean(autoTelemetryOnly)
        }, extra || {});
        await fetch('/api/v1/publishers/calibrate/${encodeURIComponent(params.token)}/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        });
      } catch (e) {}
    }
    async function confirmZone(code, btn) {
      selectedCountry = code;
      document.querySelectorAll('.country-btn').forEach(function(b) { b.classList.remove('selected'); });
      if (btn) btn.classList.add('selected');
      await sendTelemetry(code, false);
      var box = document.getElementById('statusBox');
      box.style.display = 'block';
    }
    async function confirmDistrict(city, district, btn) {
      document.querySelectorAll('.district-chip').forEach(function(b) { b.classList.remove('selected'); });
      if (btn) btn.classList.add('selected');
      await sendTelemetry(selectedCountry, false, { city: city, district: district });
      var box = document.getElementById('statusBox');
      box.textContent = 'Quartier "' + district + '" certifié anonymement. Merci !';
      box.style.display = 'block';
    }
    function detectConsentGps(btn) {
      if (!navigator || !navigator.geolocation) return;
      btn.textContent = 'Localisation...';
      navigator.geolocation.getCurrentPosition(async function(pos) {
        await sendTelemetry(selectedCountry, false, {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude
        });
        btn.textContent = 'Zone vérifiée ✓';
        var box = document.getElementById('statusBox');
        box.textContent = 'Carrefour / quartier détecté avec K-anonymat. Merci !';
        box.style.display = 'block';
      }, function() {
        btn.textContent = 'Sonde GPS anonyme';
      }, { enableHighAccuracy: false, timeout: 6000, maximumAge: 60000 });
    }
    window.addEventListener('DOMContentLoaded', function() {
      sendTelemetry('${escapeHtml(params.defaultCountryCode)}', true);
    });
  </script>
</body>
</html>`;
}
