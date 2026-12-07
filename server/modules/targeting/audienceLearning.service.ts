import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { getDb } from '../../db/client.ts';
import { COUNTRY_PREFIX_CATALOG, PRIORITY_COUNTRIES } from '../../../src/lib/targetingCatalog.ts';
import { resolveCulturalContext } from '../../../src/lib/culturalLocalization.ts';
import { evaluateAdvancedAntiVpnSignals } from '../security/geoRisk.service.ts';
import { recordForensicIncident } from '../security/forensicDossier.service.ts';

export interface MeasuredCountryEntry {
  count: number;
  pct: number;
}

export type MeasuredGeoMap = Record<string, MeasuredCountryEntry>;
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
  hourUtc?: number;
  isCalibration?: boolean;
  incrementCalibrationClick?: boolean;
}): { measuredGeo: MeasuredGeoMap; calibrationClicks: number; calibratedAt: string | null } {
  const db = getDb();
  const row = db
    .prepare(
      'SELECT id, measured_geo_json, measured_hours_json, calibration_clicks, calibrated_at, audience_source FROM publisher_profiles WHERE id = ?'
    )
    .get(params.publisherId) as
    | {
        id: string;
        measured_geo_json: string | null;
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
  const now = new Date().toISOString();
  const nextCalibratedAt = row.calibrated_at || (nextClicks >= 1 ? now : null);

  const totalMeasuredClicks = Object.values(nextMeasuredGeo).reduce((s, item) => s + item.count, 0);
  const nextSource = nextClicks >= 1 || totalMeasuredClicks >= 3 ? 'MEASURED_BY_WHATSADS' : row.audience_source;

  db.prepare(
    `UPDATE publisher_profiles
     SET measured_geo_json = ?, measured_hours_json = ?, calibration_clicks = ?, calibrated_at = ?, audience_source = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    JSON.stringify(nextMeasuredGeo),
    JSON.stringify(hours),
    nextClicks,
    nextCalibratedAt,
    nextSource,
    now,
    params.publisherId
  );

  return {
    measuredGeo: nextMeasuredGeo,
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
      calibrationDedup.set(dedupKey, { ts: nowMs, recordedCountry: initialCountry });
    }
  }

  return pub;
}

export function confirmCalibrationCountry(params: {
  token: string;
  countryCode: string;
  ip: string;
  userAgent: string;
  headers?: IncomingHttpHeaders;
  autoTelemetryOnly?: boolean;
}) {
  const db = getDb();
  const pub = db
    .prepare('SELECT id, user_id, public_name, country_code FROM publisher_profiles WHERE calibration_token = ?')
    .get(params.token) as { id: string; user_id: string; public_name: string; country_code: string } | undefined;
  if (!pub) return null;

  const selectedCode = normalizeIsoCountry(params.countryCode);
  if (!selectedCode) {
    throw new Error('Code pays invalide.');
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
      hourUtc: new Date().getUTCHours(),
      isCalibration: true,
      incrementCalibrationClick: true,
    });
    calibrationDedup.set(dedupKey, { ts: Date.now(), recordedCountry: selectedCode });
    return { publisherId: pub.id, countryCode: selectedCode, ...res };
  }

  // If this was just automatic background browser telemetry on page load and GET /c/:token already counted the IP cleanly, skip mutation
  if (params.autoTelemetryOnly) {
    return { publisherId: pub.id, countryCode: prev.recordedCountry || selectedCode, deduplicated: true };
  }

  // Same visitor confirming/correcting country within 24h: do not inflate calibration_clicks
  if (prev.recordedCountry !== selectedCode) {
    const res = recordPublisherAudienceSignal({
      publisherId: pub.id,
      countryCode: selectedCode,
      replaceCountryCode: prev.recordedCountry,
      isCalibration: true,
      incrementCalibrationClick: false,
    });
    calibrationDedup.set(dedupKey, { ts: prev.ts, recordedCountry: selectedCode });
    return { publisherId: pub.id, countryCode: selectedCode, ...res };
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
    p { font-size: 13px; line-height: 1.5; color: #475569; margin: 0 0 16px; }
    .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .country-btn { display: flex; align-items: center; justify-content: space-between; min-height: 44px; padding: 10px 12px; border-radius: 14px; border: 1px solid #cbd5e1; background: #f8fafc; cursor: pointer; font-size: 12px; font-weight: 700; color: #0f172a; text-align: left; }
    .country-btn:hover { border-color: #059669; background: #ecfdf5; }
    .country-btn.selected { background: #059669; border-color: #059669; color: #fff; }
    .cprefix { font-family: ui-monospace, monospace; opacity: 0.75; font-size: 11px; }
    .other-select { margin-top: 10px; width: 100%; min-height: 44px; padding: 10px 12px; border-radius: 12px; border: 1px solid #cbd5e1; background: #fff; font-size: 12px; font-weight: 600; color: #0f172a; }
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
    <h1>Confirmez votre pays en 1 seconde</h1>
    <p>Aidez ${escapeHtml(cultural.displayCreatorName)} (${escapeHtml(cultural.activeCity)}) à recevoir des campagnes et offres vérifiées adaptées à son vrai public.</p>
    <div class="grid">${buttonsHtml}</div>
    <select class="other-select" onchange="if(this.value){confirmZone(this.value, null);}">
      <option value="">Autre pays dans le monde...</option>
      ${otherSelectHtml}
    </select>
    <div id="statusBox" class="status">Parfait ! Votre pays a bien été confirmé de manière anonyme.</div>
    <a class="creator-cta" href="/?mode=register&amp;role=publisher">
      <div>
        <strong>Vous publiez aussi des Statuts ?</strong>
        <span>Transformez vos vues WhatsApp en revenus sur WhatsAds.</span>
      </div>
      <b>Découvrir →</b>
    </a>
    <div class="privacy">100% anonyme : aucun numéro, nom ou contact n'est collecté.</div>
  </div>
  <script>
    async function measurePingMs() {
      try {
        var t0 = performance.now();
        await fetch('/api/v1/tracking/ping', { cache: 'no-store' });
        return Math.round(performance.now() - t0);
      } catch (e) {
        return null;
      }
    }
    async function sendTelemetry(code, autoTelemetryOnly) {
      try {
        var latencyMs = await measurePingMs();
        var tz = (Intl && Intl.DateTimeFormat) ? Intl.DateTimeFormat().resolvedOptions().timeZone : null;
        var loc = navigator ? (navigator.language || null) : null;
        await fetch('/api/v1/publishers/calibrate/${encodeURIComponent(params.token)}/confirm', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            countryCode: code,
            browserTimezone: tz,
            browserLocale: loc,
            latencyMs: latencyMs,
            autoTelemetryOnly: Boolean(autoTelemetryOnly)
          })
        });
      } catch (e) {}
    }
    async function confirmZone(code, btn) {
      document.querySelectorAll('.country-btn').forEach(function(b) { b.classList.remove('selected'); });
      if (btn) btn.classList.add('selected');
      await sendTelemetry(code, false);
      var box = document.getElementById('statusBox');
      box.style.display = 'block';
    }
    window.addEventListener('DOMContentLoaded', function() {
      sendTelemetry('${escapeHtml(params.defaultCountryCode)}', true);
    });
  </script>
</body>
</html>`;
}
