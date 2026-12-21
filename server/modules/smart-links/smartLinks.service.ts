import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import QRCode from 'qrcode';
import { getDb } from '../../db/client.ts';
import {
  deleteRemotePostgresRow,
  queueIncrementalPostgresRow,
  schedulePostgresTablesSync,
} from '../../db/sync.service.ts';
import { incrementDailyRollup } from '../asset-registry/assetRegistry.service.ts';
import { resolveCountryGeo } from '../web-ads/geoCentroids.ts';
import { extractRequestTelemetry } from '../tracking/telemetry.service.ts';
import { evaluateAdvancedAntiVpnSignals } from '../security/geoRisk.service.ts';
import { computeEvidenceSha256, maskIpForLegalAudit, recordForensicIncident } from '../security/forensicDossier.service.ts';

export interface SmartLinkRecord {
  id: string;
  ownerUserId: string;
  businessId: string | null;
  productId: string | null;
  shortCode: string;
  title: string;
  targetUrlDefault: string;
  targetUrlAndroid: string | null;
  targetUrlIos: string | null;
  targetUrlWhatsapp: string | null;
  countryRoutes: Record<string, string>;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  clicksCount: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function hashValue(raw: string): string {
  return createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

/**
 * Strictly allows only http: or https: destination URLs to block javascript:/data:/open-redirect risks.
 */
export function sanitizeSafeHttpUrl(raw: string | null | undefined): string | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return null;
    return u.toString();
  } catch {
    return null;
  }
}

function safeCountryRoutes(raw: unknown): Record<string, string> {
  if (!raw) return {};
  const obj = typeof raw === 'string' ? (() => { try { return JSON.parse(raw); } catch { return {}; } })() : raw;
  if (!obj || typeof obj !== 'object') return {};
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    const cc = k.trim().toUpperCase().slice(0, 2);
    const safeUrl = sanitizeSafeHttpUrl(typeof v === 'string' ? v : '');
    if (/^[A-Z]{2}$/.test(cc) && safeUrl) {
      out[cc] = safeUrl;
    }
  }
  return out;
}

function mapSmartLink(r: Record<string, unknown>): SmartLinkRecord {
  return {
    id: String(r.id),
    ownerUserId: String(r.owner_user_id),
    businessId: r.business_id ? String(r.business_id) : null,
    productId: r.product_id ? String(r.product_id) : null,
    shortCode: String(r.short_code),
    title: String(r.title || ''),
    targetUrlDefault: String(r.target_url_default),
    targetUrlAndroid: r.target_url_android ? String(r.target_url_android) : null,
    targetUrlIos: r.target_url_ios ? String(r.target_url_ios) : null,
    targetUrlWhatsapp: r.target_url_whatsapp ? String(r.target_url_whatsapp) : null,
    countryRoutes: safeCountryRoutes(r.country_routes_json),
    utmSource: String(r.utm_source || 'whatsads'),
    utmMedium: String(r.utm_medium || 'smart_link'),
    utmCampaign: String(r.utm_campaign || ''),
    clicksCount: Number(r.clicks_count || 0),
    active: Number(r.active ?? 1) === 1,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function appendUtm(target: string, link: SmartLinkRecord): string {
  try {
    const u = new URL(target);
    if (link.utmSource && !u.searchParams.has('utm_source')) u.searchParams.set('utm_source', link.utmSource);
    if (link.utmMedium && !u.searchParams.has('utm_medium')) u.searchParams.set('utm_medium', link.utmMedium);
    if (link.utmCampaign && !u.searchParams.has('utm_campaign')) u.searchParams.set('utm_campaign', link.utmCampaign);
    return u.toString();
  } catch {
    return target;
  }
}

export function listUserSmartLinks(ownerUserId: string, isAdmin = false): SmartLinkRecord[] {
  const db = getDb();
  const rows = isAdmin
    ? (db.prepare('SELECT * FROM smart_links ORDER BY created_at DESC LIMIT 100').all() as Array<Record<string, unknown>>)
    : (db
        .prepare('SELECT * FROM smart_links WHERE owner_user_id = ? ORDER BY created_at DESC LIMIT 100')
        .all(ownerUserId) as Array<Record<string, unknown>>);
  return rows.map(mapSmartLink);
}

export function createSmartLink(params: {
  ownerUserId: string;
  businessId?: string | null;
  productId?: string | null;
  title: string;
  targetUrlDefault: string;
  targetUrlAndroid?: string | null;
  targetUrlIos?: string | null;
  targetUrlWhatsapp?: string | null;
  countryRoutes?: Record<string, string>;
  utmSource?: string;
  utmMedium?: string;
  utmCampaign?: string;
  customCode?: string;
}): SmartLinkRecord {
  const db = getDb();
  const defaultUrl = sanitizeSafeHttpUrl(params.targetUrlDefault);
  if (!defaultUrl) {
    throw new Error('URL de destination par défaut invalide (https:// ou http:// requis).');
  }

  if (params.productId && !params.customCode) {
    const existing = db
      .prepare('SELECT * FROM smart_links WHERE owner_user_id = ? AND product_id = ? AND active = 1 LIMIT 1')
      .get(params.ownerUserId, params.productId) as Record<string, unknown> | undefined;
    if (existing) {
      db.prepare('UPDATE smart_links SET title = ?, target_url_default = ?, updated_at = ? WHERE id = ?').run(
        String(params.title || existing.title || 'Smart Link').trim().slice(0, 100),
        defaultUrl,
        nowIso(),
        String(existing.id)
      );
      schedulePostgresTablesSync(['smart_links'], 600);
      return mapSmartLink(
        db.prepare('SELECT * FROM smart_links WHERE id = ?').get(String(existing.id)) as Record<string, unknown>
      );
    }
  }

  let shortCode = String(params.customCode || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '')
    .slice(0, 24);
  if (shortCode.length < 3) {
    shortCode = `l${randomBytes(4).toString('hex')}`;
  }
  const clash = db.prepare('SELECT id FROM smart_links WHERE short_code = ?').get(shortCode);
  if (clash) {
    shortCode = `${shortCode.slice(0, 14)}-${randomBytes(2).toString('hex')}`;
  }

  const id = randomUUID();
  const ts = nowIso();
  db.prepare(`
    INSERT INTO smart_links (
      id, owner_user_id, business_id, product_id, short_code, title,
      target_url_default, target_url_android, target_url_ios, target_url_whatsapp,
      country_routes_json, utm_source, utm_medium, utm_campaign,
      clicks_count, active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, ?, ?)
  `).run(
    id,
    params.ownerUserId,
    params.businessId || null,
    params.productId || null,
    shortCode,
    String(params.title || 'Smart Link').trim().slice(0, 100),
    defaultUrl,
    sanitizeSafeHttpUrl(params.targetUrlAndroid),
    sanitizeSafeHttpUrl(params.targetUrlIos),
    sanitizeSafeHttpUrl(params.targetUrlWhatsapp),
    JSON.stringify(safeCountryRoutes(params.countryRoutes)),
    String(params.utmSource || 'whatsads').slice(0, 40),
    String(params.utmMedium || 'smart_link').slice(0, 40),
    String(params.utmCampaign || shortCode).slice(0, 60),
    ts,
    ts
  );
  schedulePostgresTablesSync(['smart_links'], 600);
  return mapSmartLink(db.prepare('SELECT * FROM smart_links WHERE id = ?').get(id) as Record<string, unknown>);
}

export function deleteSmartLink(id: string, ownerUserId: string, isAdmin = false): boolean {
  const db = getDb();
  const res = isAdmin
    ? db.prepare('DELETE FROM smart_links WHERE id = ?').run(id)
    : db.prepare('DELETE FROM smart_links WHERE id = ? AND owner_user_id = ?').run(id, ownerUserId);
  if (res.changes > 0) {
    void deleteRemotePostgresRow('smart_links', id).catch(() => {});
    schedulePostgresTablesSync(['smart_links'], 600);
    return true;
  }
  return false;
}

export async function generateSmartLinkQr(id: string, ownerUserId: string, baseUrl: string, isAdmin = false) {
  const db = getDb();
  const row = db.prepare('SELECT * FROM smart_links WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Smart Link introuvable.');
  if (!isAdmin && String(row.owner_user_id) !== ownerUserId) throw new Error('Accès refusé.');
  const link = mapSmartLink(row);
  const shortUrl = `${baseUrl.replace(/\/+$/, '')}/s/${encodeURIComponent(link.shortCode)}`;
  const qrDataUrl = await QRCode.toDataURL(shortUrl, { width: 320, margin: 2 });
  return { shortUrl, qrDataUrl, link };
}

/**
 * Resolves a public Smart Link click (/s/:code) with OS, country & WhatsApp routing + safe URL check,
 * plus full Geo-Matrix telemetry, anti-VPN/bot detection and SHA-256 audit sealing.
 */
export function resolveSmartLinkRedirect(params: {
  shortCode: string;
  countryCode?: string;
  userAgent: string;
  referrer?: string;
  ip: string;
  headers?: IncomingHttpHeaders;
  sessionId?: string;
}): { targetUrl: string; link: SmartLinkRecord } | null {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM smart_links WHERE short_code = ? AND active = 1')
    .get(String(params.shortCode || '').trim().toLowerCase()) as Record<string, unknown> | undefined;
  if (!row) return null;

  const link = mapSmartLink(row);
  const ua = params.userAgent || '';
  const cleanIp = String(params.ip || '').trim().replace(/^::ffff:/i, '') || '0.0.0.0';
  const ipHash = hashValue(cleanIp);
  const isBot = /bot|crawler|spider|headless|selenium|playwright|puppeteer|curl|wget|python-requests/i.test(ua);

  const tel = extractRequestTelemetry({
    headers: params.headers,
    userAgent: ua,
    fallbackCountryCode: params.countryCode || 'ZZ',
    explicitSource: 'smart_links',
  });

  const vpnSignals = evaluateAdvancedAntiVpnSignals({
    ipAddress: cleanIp,
    headers: params.headers,
    claimedCountryCode: tel.countryCode,
  });

  const os = /android/i.test(ua)
    ? 'android'
    : /iphone|ipad|ipod/i.test(ua)
      ? 'ios'
      : /windows/i.test(ua)
        ? 'windows'
        : /mac/i.test(ua)
          ? 'macos'
          : 'other';
  const deviceType = /mobile|android|iphone|ipad/i.test(ua) ? 'mobile' : 'desktop';
  const cc = (tel.countryCode && tel.countryCode !== 'ZZ' ? tel.countryCode : String(params.countryCode || 'ZZ')).toUpperCase().slice(0, 2);

  let chosen = link.targetUrlDefault;
  let routeObjective = 'default_redirect';
  if (link.countryRoutes[cc]) {
    chosen = link.countryRoutes[cc];
    routeObjective = `country_route_${cc}`;
  } else if (os === 'android' && link.targetUrlAndroid) {
    chosen = link.targetUrlAndroid;
    routeObjective = 'app_install_android';
  } else if (os === 'ios' && link.targetUrlIos) {
    chosen = link.targetUrlIos;
    routeObjective = 'app_install_ios';
  } else if (deviceType === 'mobile' && link.targetUrlWhatsapp) {
    chosen = link.targetUrlWhatsapp;
    routeObjective = 'whatsapp_conversation';
  }

  const safeTarget = sanitizeSafeHttpUrl(chosen) || link.targetUrlDefault;
  const finalUrl = appendUtm(safeTarget, link);

  let refHost = tel.referrerHost || '';
  if (!refHost && params.referrer) {
    try {
      refHost = new URL(params.referrer).hostname.slice(0, 80);
    } catch {
      refHost = '';
    }
  }

  const sessionId = (params.sessionId || `sl_${ipHash.slice(0, 12)}`).slice(0, 64);
  const prior = db
    .prepare('SELECT 1 AS hit FROM smart_link_events WHERE smart_link_id = ? AND (session_id = ? OR ip_hash = ?) LIMIT 1')
    .get(link.id, sessionId, ipHash) as { hit?: number } | undefined;
  const isRepeatVisit = Boolean(prior?.hit);
  const acceptLang = String(params.headers?.['accept-language'] || '').split(',')[0].split('-')[0].trim().toLowerCase() || 'fr';

  const tsNow = nowIso();
  const eventId = randomUUID();
  const botOrVpn = isBot || vpnSignals.isHighRisk;
  const evidenceSha256 = computeEvidenceSha256({
    eventId,
    smartLinkId: link.id,
    shortCode: link.shortCode,
    countryCode: cc,
    city: tel.city,
    district: tel.district,
    ipHash,
    os,
    deviceType,
    botOrVpn,
    ts: tsNow,
  });

  if (botOrVpn) {
    recordForensicIncident({
      userId: link.ownerUserId,
      actorType: 'visitor',
      subscriberRef: `SL-${ipHash.slice(0, 10)}`,
      channelType: 'smart_links',
      sourceModule: 'smart_link_shield',
      incidentCategory: isBot ? 'bot_traffic' : 'vpn_proxy_traffic',
      methodCode: isBot ? 'SMART_LINK_BOT_BLOCKED' : vpnSignals.primaryMethodCode,
      severity: 'medium',
      actionTaken: 'blocked_no_click_credit',
      cause: `Clic suspect sur /s/${link.shortCode} (${maskIpForLegalAudit(cleanIp) || 'IP'})`,
      reason: isBot ? 'Agent robot détecté' : vpnSignals.reasons.join('; ') || 'VPN/Proxy détecté',
      ipAddress: cleanIp,
      ipHash,
      countryDetected: cc,
      ispOrAsn: vpnSignals.ispOrOrg,
      latencyMs: vpnSignals.latencyMs,
      webrtcLeak: vpnSignals.webrtcLeak,
      userAgent: ua,
      referrerHost: refHost || null,
      requestPath: `/s/${link.shortCode}`,
      httpStatus: 302,
      headers: params.headers,
    });
  }

  db.prepare(`
    INSERT INTO smart_link_events (
      id, smart_link_id, country_code, device_type, device_os,
      referrer_host, routed_target, is_bot, ip_hash, created_at,
      continent, region, city, district, latitude, longitude,
      browser_name, language, connection_type, session_id, is_repeat_visit,
      visit_objective, ip_address, isp_or_asn, latency_ms, webrtc_leak,
      vpn_risk_score, evidence_sha256
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    eventId,
    link.id,
    cc,
    deviceType,
    os,
    refHost,
    finalUrl.slice(0, 300),
    botOrVpn ? 1 : 0,
    ipHash,
    tsNow,
    tel.continent,
    tel.region,
    tel.city,
    tel.district,
    tel.latitude,
    tel.longitude,
    tel.browserName,
    acceptLang.slice(0, 16),
    tel.connectionType,
    sessionId,
    isRepeatVisit ? 1 : 0,
    routeObjective,
    cleanIp === '0.0.0.0' ? null : cleanIp,
    vpnSignals.ispOrOrg,
    vpnSignals.latencyMs,
    vpnSignals.webrtcLeak ? 1 : 0,
    vpnSignals.riskScore,
    evidenceSha256
  );

  if (!botOrVpn) {
    db.prepare('UPDATE smart_links SET clicks_count = clicks_count + 1, updated_at = ? WHERE id = ?').run(tsNow, link.id);
    incrementDailyRollup({
      scopeType: 'campaign',
      scopeId: `sl_${link.id.slice(0, 16)}`,
      countryCode: cc,
      clicks: 1,
    });
  }

  const insertedEv = db
    .prepare('SELECT * FROM smart_link_events WHERE id = ?')
    .get(eventId) as Record<string, unknown> | undefined;
  if (insertedEv) {
    queueIncrementalPostgresRow('smart_link_events', insertedEv);
  }
  schedulePostgresTablesSync(['smart_links'], 1000);
  return { targetUrl: finalUrl, link };
}

export function getSmartLinkAnalytics(ownerUserId: string, isAdmin = false, includeRawIp = true) {
  const db = getDb();
  const where = isAdmin ? '1=1' : 'l.owner_user_id = ?';
  const args = isAdmin ? [] : [ownerUserId];

  const byCountryRaw = db
    .prepare(`
      SELECT e.country_code, COUNT(*) AS clicks, SUM(CASE WHEN e.is_bot = 1 THEN 1 ELSE 0 END) AS bots
      FROM smart_link_events e
      INNER JOIN smart_links l ON l.id = e.smart_link_id
      WHERE ${where}
      GROUP BY e.country_code
      ORDER BY clicks DESC
    `)
    .all(...args) as Array<{ country_code: string; clicks: number; bots: number }>;

  const byOs = db
    .prepare(`
      SELECT e.device_os, COUNT(*) AS clicks
      FROM smart_link_events e
      INNER JOIN smart_links l ON l.id = e.smart_link_id
      WHERE ${where} AND e.is_bot = 0
      GROUP BY e.device_os
      ORDER BY clicks DESC
    `)
    .all(...args) as Array<{ device_os: string; clicks: number }>;

  const byDevice = db
    .prepare(`
      SELECT e.device_type, COUNT(*) AS clicks
      FROM smart_link_events e
      INNER JOIN smart_links l ON l.id = e.smart_link_id
      WHERE ${where} AND e.is_bot = 0
      GROUP BY e.device_type
    `)
    .all(...args) as Array<{ device_type: string; clicks: number }>;

  const dailyRaw = db
    .prepare(`
      SELECT substr(e.created_at, 1, 10) AS day, COUNT(*) AS clicks
      FROM smart_link_events e
      INNER JOIN smart_links l ON l.id = e.smart_link_id
      WHERE ${where} AND e.is_bot = 0
      GROUP BY substr(e.created_at, 1, 10)
      ORDER BY day DESC
      LIMIT 14
    `)
    .all(...args) as Array<{ day: string; clicks: number }>;

  const recentEvents = db
    .prepare(`
      SELECT e.id, l.title AS link_title, l.short_code, e.country_code, e.city, e.district,
             e.device_type, e.device_os, e.browser_name, e.language, e.referrer_host,
             e.is_repeat_visit, e.visit_objective, e.ip_address, e.vpn_risk_score,
             e.evidence_sha256, e.is_bot, e.created_at
      FROM smart_link_events e
      INNER JOIN smart_links l ON l.id = e.smart_link_id
      WHERE ${where}
      ORDER BY e.created_at DESC
      LIMIT 50
    `)
    .all(...args) as Array<Record<string, unknown>>;

  return {
    ipVisibleToViewer: includeRawIp,
    byCountry: byCountryRaw.map((c) => {
      const geo = resolveCountryGeo(c.country_code);
      return {
        countryCode: c.country_code,
        countryName: geo.name,
        lat: geo.lat,
        lng: geo.lng,
        clicks: Number(c.clicks || 0),
        blocked: Number(c.bots || 0),
      };
    }),
    byOs: byOs.map((o) => ({ os: o.device_os, clicks: Number(o.clicks || 0) })),
    byDevice: byDevice.map((d) => ({ device: d.device_type, clicks: Number(d.clicks || 0) })),
    dailySeries: dailyRaw.reverse().map((d) => ({ day: d.day, clicks: Number(d.clicks || 0) })),
    recentEvents: recentEvents.map((r) => ({
      id: String(r.id),
      linkTitle: String(r.link_title || ''),
      shortCode: String(r.short_code || ''),
      countryCode: String(r.country_code || 'ZZ'),
      city: r.city ? String(r.city) : null,
      district: r.district ? String(r.district) : null,
      deviceType: String(r.device_type || 'mobile'),
      deviceOs: String(r.device_os || 'other'),
      browserName: r.browser_name ? String(r.browser_name) : 'Navigateur Web',
      language: r.language ? String(r.language) : 'fr',
      referrerHost: String(r.referrer_host || 'direct'),
      isRepeatVisit: Number(r.is_repeat_visit || 0) === 1,
      visitObjective: r.visit_objective ? String(r.visit_objective) : 'default_redirect',
      ipAddress: includeRawIp && r.ip_address ? String(r.ip_address) : null,
      vpnRiskScore: Number(r.vpn_risk_score || 0),
      evidenceSha256: r.evidence_sha256 ? String(r.evidence_sha256) : null,
      isBot: Number(r.is_bot) === 1,
      createdAt: String(r.created_at),
    })),
  };
}
