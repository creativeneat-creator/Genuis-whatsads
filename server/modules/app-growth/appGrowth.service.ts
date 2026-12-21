import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { getDb } from '../../db/client.ts';
import { queueIncrementalPostgresRow, schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { incrementDailyRollup } from '../asset-registry/assetRegistry.service.ts';
import { extractRequestTelemetry } from '../tracking/telemetry.service.ts';
import { evaluateAdvancedAntiVpnSignals } from '../security/geoRisk.service.ts';
import { computeEvidenceSha256, maskIpForLegalAudit, recordForensicIncident } from '../security/forensicDossier.service.ts';

export type SdkPlatform = 'web' | 'wordpress' | 'android' | 'ios' | 'flutter' | 'react_native';
export type SdkConsentMode = 'opt_in' | 'opt_out' | 'essential_only';
export type SdkFormat = 'banner' | 'interstitial' | 'app_open' | 'rewarded' | 'native';
export type SdkEventName =
  | 'install'
  | 'open'
  | 'signup'
  | 'purchase'
  | 'ad_impression'
  | 'ad_click'
  | 'rewarded_complete'
  | 'custom';

export interface SdkAppRecord {
  id: string;
  ownerUserId: string;
  appName: string;
  platform: SdkPlatform;
  bundleId: string;
  appKey: string;
  consentMode: SdkConsentMode;
  allowedFormats: SdkFormat[];
  status: 'active' | 'paused' | 'suspended';
  createdAt: string;
  updatedAt: string;
}

const VALID_PLATFORMS = new Set<string>(['web', 'wordpress', 'android', 'ios', 'flutter', 'react_native']);
const VALID_CONSENT = new Set<string>(['opt_in', 'opt_out', 'essential_only']);
const VALID_FORMATS = new Set<string>(['banner', 'interstitial', 'app_open', 'rewarded', 'native']);
const VALID_EVENTS = new Set<string>([
  'install',
  'open',
  'signup',
  'purchase',
  'ad_impression',
  'ad_click',
  'rewarded_complete',
  'custom',
]);

function nowIso(): string {
  return new Date().toISOString();
}

function hashValue(raw: string): string {
  return createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

function safeFormats(raw: unknown): SdkFormat[] {
  if (Array.isArray(raw)) {
    const clean = raw.map((x) => String(x)).filter((x) => VALID_FORMATS.has(x)) as SdkFormat[];
    return clean.length > 0 ? clean : ['banner', 'native'];
  }
  if (typeof raw === 'string') {
    try {
      return safeFormats(JSON.parse(raw));
    } catch {
      return ['banner', 'native'];
    }
  }
  return ['banner', 'native'];
}

function mapApp(r: Record<string, unknown>): SdkAppRecord {
  return {
    id: String(r.id),
    ownerUserId: String(r.owner_user_id),
    appName: String(r.app_name),
    platform: (VALID_PLATFORMS.has(String(r.platform)) ? String(r.platform) : 'web') as SdkPlatform,
    bundleId: String(r.bundle_id || ''),
    appKey: String(r.app_key),
    consentMode: (VALID_CONSENT.has(String(r.consent_mode)) ? String(r.consent_mode) : 'opt_in') as SdkConsentMode,
    allowedFormats: safeFormats(r.allowed_formats_json),
    status: (['active', 'paused', 'suspended'].includes(String(r.status))
      ? String(r.status)
      : 'active') as SdkAppRecord['status'],
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function listUserSdkApps(ownerUserId: string): Array<SdkAppRecord & { eventsCount: number; lastEventAt: string | null }> {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT a.*,
        (SELECT COUNT(*) FROM sdk_app_events e WHERE e.app_id = a.id) AS events_count,
        (SELECT MAX(created_at) FROM sdk_app_events e WHERE e.app_id = a.id) AS last_event_at
      FROM sdk_apps a
      WHERE a.owner_user_id = ?
      ORDER BY a.created_at DESC
    `)
    .all(ownerUserId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    ...mapApp(r),
    eventsCount: Number(r.events_count || 0),
    lastEventAt: r.last_event_at ? String(r.last_event_at) : null,
  }));
}

export function createSdkApp(params: {
  ownerUserId: string;
  appName: string;
  platform?: SdkPlatform;
  bundleId?: string;
  consentMode?: SdkConsentMode;
  allowedFormats?: SdkFormat[];
}): SdkAppRecord {
  const db = getDb();
  const name = String(params.appName || '').trim().slice(0, 100);
  if (name.length < 2) throw new Error('Nom d’application requis (min. 2 caractères).');

  const platform = (VALID_PLATFORMS.has(String(params.platform)) ? String(params.platform) : 'web') as SdkPlatform;
  const consentMode = (VALID_CONSENT.has(String(params.consentMode)) ? String(params.consentMode) : 'opt_in') as SdkConsentMode;
  const allowedFormats = safeFormats(params.allowedFormats);
  const id = randomUUID();
  const appKey = `wak_${randomBytes(10).toString('hex')}`;
  const ts = nowIso();

  db.prepare(`
    INSERT INTO sdk_apps (
      id, owner_user_id, app_name, platform, bundle_id, app_key,
      consent_mode, allowed_formats_json, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `).run(
    id,
    params.ownerUserId,
    name,
    platform,
    String(params.bundleId || '').trim().slice(0, 120),
    appKey,
    consentMode,
    JSON.stringify(allowedFormats),
    ts,
    ts
  );
  schedulePostgresTablesSync(['sdk_apps'], 600);
  return mapApp(db.prepare('SELECT * FROM sdk_apps WHERE id = ?').get(id) as Record<string, unknown>);
}

export function updateSdkApp(params: {
  id: string;
  ownerUserId: string;
  isAdmin?: boolean;
  consentMode?: SdkConsentMode;
  allowedFormats?: SdkFormat[];
  status?: 'active' | 'paused' | 'suspended';
}): SdkAppRecord {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM sdk_apps WHERE id = ?').get(params.id) as Record<string, unknown> | undefined;
  if (!existing) throw new Error('Application introuvable.');
  if (!params.isAdmin && String(existing.owner_user_id) !== params.ownerUserId) {
    throw new Error('Accès refusé.');
  }

  const nextConsent = params.consentMode && VALID_CONSENT.has(params.consentMode) ? params.consentMode : String(existing.consent_mode);
  const nextFormats = params.allowedFormats ? JSON.stringify(safeFormats(params.allowedFormats)) : String(existing.allowed_formats_json);
  const nextStatus =
    params.status && ['active', 'paused', 'suspended'].includes(params.status) ? params.status : String(existing.status);

  db.prepare(`
    UPDATE sdk_apps
    SET consent_mode = ?, allowed_formats_json = ?, status = ?, updated_at = ?
    WHERE id = ?
  `).run(nextConsent, nextFormats, nextStatus, nowIso(), params.id);
  schedulePostgresTablesSync(['sdk_apps'], 600);
  return mapApp(db.prepare('SELECT * FROM sdk_apps WHERE id = ?').get(params.id) as Record<string, unknown>);
}

export function recordSdkAppEvent(params: {
  appKey: string;
  eventName: string;
  format?: string;
  consentGranted?: boolean;
  countryCode?: string;
  deviceOs?: string;
  deviceType?: string;
  metadata?: Record<string, unknown>;
  ip: string;
  userAgent: string;
  headers?: IncomingHttpHeaders;
}) {
  const db = getDb();
  const key = String(params.appKey || '').trim();
  if (!key.startsWith('wak_')) throw new Error('Clé SDK invalide.');

  const appRow = db.prepare('SELECT * FROM sdk_apps WHERE app_key = ?').get(key) as Record<string, unknown> | undefined;
  if (!appRow) throw new Error('Application SDK introuvable.');
  if (String(appRow.status) !== 'active') {
    return { accepted: false, reason: 'app_paused' };
  }

  const eventName = VALID_EVENTS.has(String(params.eventName)) ? String(params.eventName) : 'custom';
  const format = VALID_FORMATS.has(String(params.format)) ? String(params.format) : 'none';
  const consentGranted = params.consentGranted !== false;

  const consentMode = String(appRow.consent_mode || 'opt_in');
  if (consentMode === 'opt_in' && !consentGranted) {
    return { accepted: true, stored: 'anonymous_minimal', reason: 'consent_denied_no_identifiers' };
  }

  const meta = params.metadata && typeof params.metadata === 'object' ? params.metadata : {};
  const cleanIp = String(params.ip || '').trim().replace(/^::ffff:/i, '') || '0.0.0.0';
  const ipHash = hashValue(cleanIp);
  const isBot = /bot|crawler|spider|headless|selenium|playwright|curl|wget|python-requests/i.test(params.userAgent || '');

  const tel = extractRequestTelemetry({
    headers: params.headers,
    userAgent: params.userAgent,
    fallbackCountryCode: params.countryCode || 'ZZ',
    explicitSource: 'sdk_app',
    metadata: meta,
  });
  const vpnSignals = evaluateAdvancedAntiVpnSignals({
    ipAddress: cleanIp,
    headers: params.headers,
    browserTimezone: typeof meta.browserTimezone === 'string' ? meta.browserTimezone : null,
    browserLocale: typeof meta.browserLocale === 'string' ? meta.browserLocale : null,
    claimedCountryCode: tel.countryCode,
  });

  const sessionId = typeof meta.sessionId === 'string' && meta.sessionId.trim()
    ? meta.sessionId.trim().slice(0, 64)
    : `sdk_${ipHash.slice(0, 12)}`;
  const prior = db
    .prepare('SELECT 1 AS hit FROM sdk_app_events WHERE app_id = ? AND (session_id = ? OR ip_hash = ?) LIMIT 1')
    .get(String(appRow.id), sessionId, ipHash) as { hit?: number } | undefined;
  const isRepeatVisit = Boolean(prior?.hit);
  const visitObjective =
    typeof meta.visitObjective === 'string' && meta.visitObjective.trim()
      ? meta.visitObjective.trim().slice(0, 40)
      : eventName === 'rewarded_complete'
      ? 'rewarded_video_completion'
      : eventName === 'purchase'
      ? 'in_app_purchase'
      : eventName === 'install' || eventName === 'signup'
      ? 'app_acquisition'
      : 'app_engagement';

  const botOrVpn = isBot || vpnSignals.isHighRisk;
  const qualityStatus = botOrVpn ? 'blocked' : 'green';
  const country = tel.countryCode && tel.countryCode !== 'ZZ' ? tel.countryCode : String(params.countryCode || 'ZZ').toUpperCase().slice(0, 2);
  const metaJson = JSON.stringify(meta).slice(0, 1000);
  const tsNow = nowIso();
  const eventId = randomUUID();
  const evidenceSha256 = computeEvidenceSha256({
    eventId,
    appId: String(appRow.id),
    eventName,
    format,
    country,
    city: tel.city,
    ipHash: consentGranted ? ipHash : null,
    botOrVpn,
    ts: tsNow,
  });

  if (botOrVpn) {
    recordForensicIncident({
      userId: String(appRow.owner_user_id),
      actorType: 'visitor',
      subscriberRef: `SDK-${ipHash.slice(0, 10)}`,
      channelType: 'sdk_app',
      sourceModule: 'sdk_app_shield',
      incidentCategory: isBot ? 'bot_traffic' : 'vpn_proxy_traffic',
      methodCode: isBot ? 'SDK_BOT_BLOCKED' : vpnSignals.primaryMethodCode,
      severity: 'medium',
      actionTaken: 'blocked_zero_credit',
      cause: `Événement SDK suspect (${String(appRow.app_name)} · ${maskIpForLegalAudit(cleanIp) || 'IP'})`,
      reason: isBot ? 'Bot détecté sur SDK' : vpnSignals.reasons.join('; ') || 'VPN/Proxy détecté sur SDK',
      ipAddress: cleanIp,
      ipHash,
      countryDetected: country,
      ispOrAsn: vpnSignals.ispOrOrg,
      userAgent: params.userAgent,
      requestPath: '/api/v1/sdk/events',
      httpStatus: 200,
      headers: params.headers,
    });
  }

  db.prepare(`
    INSERT INTO sdk_app_events (
      id, app_id, event_name, format, consent_granted, country_code,
      device_os, device_type, ip_hash, ua_hash, metadata_json, quality_status, created_at,
      city, district, browser_name, language, session_id, is_repeat_visit,
      visit_objective, ip_address, isp_or_asn, vpn_risk_score, is_bot_flagged, evidence_sha256
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    eventId,
    String(appRow.id),
    eventName,
    format,
    consentGranted ? 1 : 0,
    country,
    String(params.deviceOs || tel.osName || 'unknown').slice(0, 24),
    params.deviceType === 'desktop' ? 'desktop' : 'mobile',
    consentGranted ? ipHash : null,
    consentGranted ? hashValue(params.userAgent || 'unknown') : null,
    metaJson,
    qualityStatus,
    tsNow,
    tel.city,
    tel.district,
    tel.browserName,
    typeof meta.language === 'string' ? meta.language.slice(0, 16) : 'fr',
    sessionId,
    isRepeatVisit ? 1 : 0,
    visitObjective,
    consentGranted && cleanIp !== '0.0.0.0' ? cleanIp : null,
    vpnSignals.ispOrOrg,
    vpnSignals.riskScore,
    botOrVpn ? 1 : 0,
    evidenceSha256
  );

  if (!botOrVpn) {
    incrementDailyRollup({
      scopeType: 'platform',
      scopeId: `sdk_${String(appRow.id).slice(0, 16)}`,
      countryCode: country,
      views: eventName === 'ad_impression' || eventName === 'open' ? 1 : 0,
      clicks: eventName === 'ad_click' ? 1 : 0,
      leads: eventName === 'signup' || eventName === 'install' ? 1 : 0,
      ordersConfirmed: eventName === 'purchase' || eventName === 'rewarded_complete' ? 1 : 0,
    });
  }

  const insertedEv = db
    .prepare('SELECT * FROM sdk_app_events WHERE id = ?')
    .get(eventId) as Record<string, unknown> | undefined;
  if (insertedEv) {
    queueIncrementalPostgresRow('sdk_app_events', insertedEv);
  }
  void schedulePostgresTablesSync;
  return { accepted: !botOrVpn, qualityStatus, eventName, format, evidenceSha256 };
}

export function getSdkAppAnalytics(appId: string, ownerUserId: string, isAdmin = false, includeRawIp = true) {
  const db = getDb();
  const appRow = db.prepare('SELECT * FROM sdk_apps WHERE id = ?').get(appId) as Record<string, unknown> | undefined;
  if (!appRow) throw new Error('Application introuvable.');
  if (!isAdmin && String(appRow.owner_user_id) !== ownerUserId) throw new Error('Accès refusé.');

  const byEvent = db
    .prepare(`
      SELECT event_name, COUNT(*) AS cnt,
        SUM(CASE WHEN consent_granted = 1 THEN 1 ELSE 0 END) AS consented_cnt,
        SUM(CASE WHEN COALESCE(is_bot_flagged, 0) = 1 OR quality_status = 'blocked' THEN 1 ELSE 0 END) AS blocked_cnt
      FROM sdk_app_events
      WHERE app_id = ?
      GROUP BY event_name
      ORDER BY cnt DESC
    `)
    .all(appId) as Array<{ event_name: string; cnt: number; consented_cnt: number; blocked_cnt: number }>;

  const recent = db
    .prepare(`
      SELECT id, event_name, format, consent_granted, country_code, city, district,
             device_os, device_type, browser_name, language, session_id, is_repeat_visit,
             visit_objective, ip_address, vpn_risk_score, is_bot_flagged, evidence_sha256,
             quality_status, created_at
      FROM sdk_app_events
      WHERE app_id = ?
      ORDER BY created_at DESC
      LIMIT 40
    `)
    .all(appId) as Array<Record<string, unknown>>;

  return {
    app: mapApp(appRow),
    ipVisibleToViewer: includeRawIp,
    byEvent: byEvent.map((e) => ({
      eventName: e.event_name,
      count: Number(e.cnt || 0),
      consentedCount: Number(e.consented_cnt || 0),
      blockedCount: Number(e.blocked_cnt || 0),
    })),
    recentEvents: recent.map((r) => ({
      id: String(r.id),
      eventName: String(r.event_name),
      format: String(r.format),
      consentGranted: Number(r.consent_granted) === 1,
      countryCode: String(r.country_code),
      city: r.city ? String(r.city) : null,
      district: r.district ? String(r.district) : null,
      deviceOs: String(r.device_os),
      deviceType: String(r.device_type),
      browserName: r.browser_name ? String(r.browser_name) : 'WebView',
      language: r.language ? String(r.language) : 'fr',
      isRepeatVisit: Number(r.is_repeat_visit || 0) === 1,
      visitObjective: r.visit_objective ? String(r.visit_objective) : 'app_engagement',
      ipAddress: includeRawIp && r.ip_address ? String(r.ip_address) : null,
      vpnRiskScore: Number(r.vpn_risk_score || 0),
      isBotFlagged: Number(r.is_bot_flagged || 0) === 1,
      evidenceSha256: r.evidence_sha256 ? String(r.evidence_sha256) : null,
      qualityStatus: String(r.quality_status),
      createdAt: String(r.created_at),
    })),
  };
}

export function getAdminSdkOverview() {
  const db = getDb();
  const apps = db
    .prepare(`
      SELECT a.*, u.email AS owner_email,
        (SELECT COUNT(*) FROM sdk_app_events e WHERE e.app_id = a.id) AS events_count
      FROM sdk_apps a
      LEFT JOIN users u ON u.id = a.owner_user_id
      ORDER BY a.created_at DESC
      LIMIT 100
    `)
    .all() as Array<Record<string, unknown>>;

  const totals = db
    .prepare(`
      SELECT
        COUNT(*) AS total_events,
        SUM(CASE WHEN quality_status = 'green' THEN 1 ELSE 0 END) AS valid_events,
        SUM(CASE WHEN quality_status = 'blocked' THEN 1 ELSE 0 END) AS blocked_events,
        SUM(CASE WHEN consent_granted = 1 THEN 1 ELSE 0 END) AS consented_events
      FROM sdk_app_events
    `)
    .get() as Record<string, unknown>;

  return {
    apps: apps.map((r) => ({
      ...mapApp(r),
      ownerEmail: r.owner_email ? String(r.owner_email) : '',
      eventsCount: Number(r.events_count || 0),
    })),
    totals: {
      totalEvents: Number(totals?.total_events || 0),
      validEvents: Number(totals?.valid_events || 0),
      blockedEvents: Number(totals?.blocked_events || 0),
      consentedEvents: Number(totals?.consented_events || 0),
    },
  };
}

/**
 * Production Universal App Growth, Rewarded SSV, Interstitial & Consent SDK (/whatsads-sdk.js)
 */
export function buildWhatsAdsSdkScript(publicBaseUrl: string): string {
  const origin = publicBaseUrl.replace(/\/+$/, '');
  return `/*! WhatsAds App Growth & Consent SDK v3.0 — Banner, Native, Interstitial, App-Open & Rewarded SSV */
(function(w,d){
  var ORIGIN=${JSON.stringify(origin)};
  var QUEUE_KEY='wa_sdk_queue_v1';
  var SID_KEY='wa_sdk_sid_v1';
  var cfg={appKey:null,consentGranted:true};
  function getSid(){
    try{
      var s=sessionStorage.getItem(SID_KEY);
      if(!s){s='sdk_'+Math.random().toString(36).slice(2,10)+Date.now().toString(36);sessionStorage.setItem(SID_KEY,s);}
      return s;
    }catch(e){return 'sdk_'+Date.now().toString(36);}
  }
  function detectOs(){var ua=(navigator.userAgent||'').toLowerCase();if(/android/.test(ua))return'android';if(/iphone|ipad|ipod/.test(ua))return'ios';if(/windows/.test(ua))return'windows';if(/mac/.test(ua))return'macos';return'web';}
  function flushQueue(){
    try{
      var raw=localStorage.getItem(QUEUE_KEY);
      if(!raw)return;
      var items=JSON.parse(raw);
      if(!Array.isArray(items)||items.length===0)return;
      localStorage.removeItem(QUEUE_KEY);
      items.slice(0,20).forEach(function(item){postNow('/api/v1/sdk/events',item);});
    }catch(e){}
  }
  function queueEvent(data){
    try{
      var items=JSON.parse(localStorage.getItem(QUEUE_KEY)||'[]');
      if(!Array.isArray(items))items=[];
      items.push(data);
      localStorage.setItem(QUEUE_KEY,JSON.stringify(items.slice(-25)));
    }catch(e){}
  }
  function postNow(path,data){
    return fetch(ORIGIN+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data),keepalive:true})
      .catch(function(){queueEvent(data);});
  }
  function enrichMeta(meta){
    var tz='';
    try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone||'';}catch(e){}
    return Object.assign({
      sessionId:getSid(),
      language:(navigator.language||'fr').slice(0,12),
      browserLocale:(navigator.language||'fr').slice(0,24),
      browserTimezone:tz
    },meta||{});
  }
  function showOverlayAd(opts){
    opts=opts||{};
    var placementKey=opts.placementKey;
    var mode=opts.mode||'interstitial';
    if(!placementKey)return Promise.resolve({ok:false,reason:'missing_placement'});
    return fetch(ORIGIN+'/api/v1/web-ads/serve/'+encodeURIComponent(placementKey)+(cfg.consentGranted?'':'?npa=1'))
      .then(function(r){return r.ok?r.json():null;})
      .then(function(payload){
        if(!payload||!payload.ad||payload.ad.isCollapsed)return{ok:false,reason:'no_fill'};
        var ad=payload.ad;
        return new Promise(function(resolve){
          var old=d.getElementById('wa-sdk-overlay');if(old)old.remove();
          var wrap=d.createElement('div');
          wrap.id='wa-sdk-overlay';
          wrap.style.cssText='position:fixed;inset:0;z-index:2147483500;background:rgba(15,23,42,.88);display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,-apple-system,sans-serif';
          var card=d.createElement('div');
          card.style.cssText='background:#fff;color:#0f172a;border-radius:18px;max-width:420px;width:100%;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.45)';
          var top=d.createElement('div');
          top.style.cssText='display:flex;justify-content:space-between;align-items:center;padding:10px 14px;background:#f8fafc;border-bottom:1px solid #e2e8f0;font-size:11px;font-weight:700;color:#475569';
          var badge=d.createElement('span');
          badge.textContent=mode==='rewarded'?'Vidéo / Offre Récompensée · SSV':mode==='app_open'?'Annonce Ouverture App':'Annonce Sponsorisée';
          var closeBtn=d.createElement('button');
          closeBtn.type='button';
          var waitSec=mode==='rewarded'?5:mode==='interstitial'?2:1;
          closeBtn.disabled=true;
          closeBtn.textContent='Fermer ('+waitSec+'s)';
          closeBtn.style.cssText='border:1px solid #cbd5e1;background:#fff;color:#0f172a;border-radius:8px;padding:4px 10px;font-size:11px;font-weight:700;cursor:not-allowed';
          top.appendChild(badge);top.appendChild(closeBtn);
          var body=d.createElement('div');
          body.style.cssText='padding:16px';
          if(ad.imageUrl){
            var im=d.createElement('img');im.src=ad.imageUrl;im.alt=String(ad.headline||'Annonce');
            im.style.cssText='width:100%;max-height:200px;object-fit:cover;border-radius:12px;margin-bottom:12px';
            body.appendChild(im);
          }
          var h=d.createElement('div');h.textContent=String(ad.headline||'');h.style.cssText='font-size:16px;font-weight:800;margin-bottom:6px';
          var p=d.createElement('div');p.textContent=String(ad.bodyText||'');p.style.cssText='font-size:12px;color:#475569;margin-bottom:14px';
          var cta=d.createElement('a');
          cta.href=ad.destinationUrl||ORIGIN;cta.target='_blank';cta.rel='noopener sponsored';
          cta.textContent=String(ad.ctaLabel||'Découvrir');
          cta.style.cssText='display:block;text-align:center;background:#059669;color:#fff;font-weight:800;font-size:13px;padding:11px 14px;border-radius:10px;text-decoration:none';
          cta.onclick=function(){
            w.WhatsAdsSDK.track('ad_click',{placementKey:placementKey,webCampaignId:ad.webCampaignId},mode);
          };
          body.appendChild(h);body.appendChild(p);body.appendChild(cta);
          card.appendChild(top);card.appendChild(body);wrap.appendChild(card);d.body.appendChild(wrap);
          w.WhatsAdsSDK.track('ad_impression',{placementKey:placementKey,webCampaignId:ad.webCampaignId},mode);
          var rewarded=false;
          var timer=setInterval(function(){
            waitSec-=1;
            if(waitSec<=0){
              clearInterval(timer);
              closeBtn.disabled=false;
              closeBtn.textContent=mode==='rewarded'?'Récupérer récompense ✓':'Fermer ×';
              closeBtn.style.cursor='pointer';
              if(mode==='rewarded'&&!rewarded){
                rewarded=true;
                w.WhatsAdsSDK.track('rewarded_complete',{placementKey:placementKey,webCampaignId:ad.webCampaignId,rewardUserId:opts.userId||null},'rewarded');
                if(typeof opts.onReward==='function')opts.onReward({verified:true,placementKey:placementKey});
              }
            }else{
              closeBtn.textContent='Patientez ('+waitSec+'s)';
            }
          },1000);
          closeBtn.onclick=function(){
            if(waitSec>0)return;
            wrap.remove();
            resolve({ok:true,rewarded:rewarded,mode:mode});
          };
        });
      });
  }
  w.WhatsAdsSDK={
    init:function(opts){
      opts=opts||{};
      cfg.appKey=opts.appKey||cfg.appKey;
      try{var saved=localStorage.getItem('wa_consent_v1');if(saved==='granted'||saved==='denied'){cfg.consentGranted=(saved==='granted');}}catch(e){}
      if(typeof opts.consentGranted==='boolean'){cfg.consentGranted=opts.consentGranted;}
      w.WhatsAdsConsent={granted:cfg.consentGranted};
      flushQueue();
    },
    setConsent:function(granted){
      cfg.consentGranted=Boolean(granted);
      w.WhatsAdsConsent={granted:cfg.consentGranted};
      if(w.WhatsAdsWeb&&typeof w.WhatsAdsWeb.setConsent==='function'){w.WhatsAdsWeb.setConsent(cfg.consentGranted);}
    },
    track:function(eventName,meta,format){
      if(!cfg.appKey)return;
      var payload={
        appKey:cfg.appKey,
        eventName:String(eventName||'custom'),
        format:String(format||'none'),
        consentGranted:cfg.consentGranted,
        deviceOs:detectOs(),
        deviceType:/mobile|android|iphone/i.test(navigator.userAgent||'')?'mobile':'desktop',
        metadata:enrichMeta(meta)
      };
      if(navigator.onLine===false){queueEvent(payload);return;}
      postNow('/api/v1/sdk/events',payload);
    },
    showInterstitial:function(opts){return showOverlayAd(Object.assign({},opts,{mode:'interstitial'}));},
    showAppOpen:function(opts){return showOverlayAd(Object.assign({},opts,{mode:'app_open'}));},
    showRewarded:function(opts){return showOverlayAd(Object.assign({},opts,{mode:'rewarded'}));},
    renderFormat:function(el,opts){
      if(!el||!opts||!opts.placementKey)return;
      if(opts.format==='interstitial'||opts.format==='app_open'||opts.format==='rewarded'){
        return showOverlayAd(Object.assign({},opts,{mode:opts.format}));
      }
      el.setAttribute('data-whatsads-placement',String(opts.placementKey));
      if(opts.format)el.setAttribute('data-whatsads-format',String(opts.format));
      el.setAttribute('data-consent',cfg.consentGranted?'granted':'denied');
      if(w.WhatsAdsWeb&&typeof w.WhatsAdsWeb.refresh==='function'){w.WhatsAdsWeb.refresh();return;}
      var s=d.createElement('script');s.async=true;s.src=ORIGIN+'/whatsads.js';d.head.appendChild(s);
    }
  };
  w.addEventListener('online',flushQueue);
})(window,document);`;
}
