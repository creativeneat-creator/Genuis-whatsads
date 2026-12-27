import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import QRCode from 'qrcode';
import { getDb, withTransaction } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { invalidateDynamicConfigCache } from '../../db/supabaseCache.service.ts';
import { settleBillableTrackingEvent, settleSponsoredAdminTrackingEvent } from '../finance/ledger.service.ts';
import { computePublisherTrustScore } from '../reputation/reputation.service.ts';
import { recordPublisherAudienceSignal } from '../targeting/audienceLearning.service.ts';
import { broadcastToUsers, sendNotification } from '../notifications/notifications.service.ts';
import { recordWeeklyActivityStreak, rewardReferralIfQualified } from '../community/community.service.ts';
import { extractRequestTelemetry, WORLD_COUNTRY_META } from './telemetry.service.ts';
import { decryptSensitivePii, encryptSensitivePii } from '../security/piiCrypto.ts';
import { applyTikTokWhatsAppBridge } from '../tiktok/tiktokUgc.service.ts';
import {
  checkAndAutoCloseCampaignIfGoalReached,
  getCampaignCollectiveGoalState,
} from '../campaigns/collectiveGoal.service.ts';
import {
  evaluateAdvancedAntiVpnSignals,
  getAntiVpnSettings,
  isMobileCarrierNetwork,
} from '../security/geoRisk.service.ts';
import { recordForensicIncident } from '../security/forensicDossier.service.ts';
import {
  extractTargetCountriesFromCampaign,
  resolveMultiCountryRateSchedule,
} from '../finance/multiCountryPricing.service.ts';
import { triggerBridgeWebhookAsync } from '../bridge/geniisBridge.service.ts';

const BOT_UA_REGEX = /(bot|crawler|spider|headless|phantom|selenium|puppeteer|playwright|curl|wget|python-requests|httpclient)/i;
const LINK_PREVIEW_UA_REGEX = /^(?:WhatsApp\/\d)|(?:facebookexternalhit|facebot|telegrambot|twitterbot|slackbot|discordbot|linkedinbot|pinterestbot|snapchat)/i;

export function isLinkPreviewBot(userAgent?: string | null): boolean {
  const ua = String(userAgent || '').trim();
  if (!ua) return false;
  if (LINK_PREVIEW_UA_REGEX.test(ua)) return true;
  if (/whatsapp\//i.test(ua) && !/mozilla\/5\.0/i.test(ua) && !/applewebkit/i.test(ua)) {
    return true;
  }
  return false;
}

export function getTrackingLinkPreviewInfo(code: string): {
  found: boolean;
  title: string;
  destinationUrl: string;
} | null {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT tl.destination_url, c.title
       FROM tracking_links tl
       JOIN campaigns c ON c.id = tl.campaign_id
       WHERE tl.code = ?`
    )
    .get(code) as { destination_url: string; title: string } | undefined;
  if (!row) return null;
  return { found: true, title: row.title || 'Offre WhatsAds', destinationUrl: row.destination_url };
}

export function buildClickTransitionGateHtml(params: {
  code: string;
  campaignTitle?: string | null;
}): string {
  const safeCode = String(params.code || '').replace(/[^a-zA-Z0-9_-]/g, '');
  const titleSafe = String(params.campaignTitle || 'Redirection WhatsAds').replace(/[<>&"']/g, '');
  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="robots" content="noindex,nofollow" />
  <title>${titleSafe}</title>
  <noscript><meta http-equiv="refresh" content="0;url=/t/${safeCode}?direct=1" /></noscript>
  <style>
    body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0f172a;color:#e2e8f0;font-family:system-ui,-apple-system,sans-serif}
    .box{text-align:center;padding:24px}
    .sp{width:28px;height:28px;border:3px solid #334155;border-top-color:#10b981;border-radius:50%;animation:r .7s linear infinite;margin:0 auto 12px}
    @keyframes r{to{transform:rotate(360deg)}}
  </style>
</head>
<body>
  <div class="box"><div class="sp"></div><div style="font-size:13px;opacity:.85">Redirection sécurisée...</div></div>
  <script>
  (function(){
    var code=${JSON.stringify(safeCode)};
    var directUrl='/t/'+code+'?direct=1';
    var done=false;
    var timer=setTimeout(function(){if(!done){done=true;window.location.replace(directUrl);}},650);
    try{
      var lid='';
      try{
        lid=localStorage.getItem('__wa_lid')||'';
        if(!lid){
          lid=(window.crypto&&crypto.randomUUID)?crypto.randomUUID():('wa_'+Math.random().toString(36).slice(2)+Date.now().toString(36));
          localStorage.setItem('__wa_lid',lid);
        }
      }catch(e){}
      var gl='';
      try{
        var c=document.createElement('canvas');
        var ctx=c.getContext('webgl')||c.getContext('experimental-webgl');
        if(ctx){
          var dbg=ctx.getExtension('WEBGL_debug_renderer_info');
          gl=dbg?String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL)||''):String(ctx.getParameter(ctx.RENDERER)||'');
        }
      }catch(e){}
      var payload={
        lid:lid,
        scr:(screen.width||0)+'x'+(screen.height||0)+'x'+(screen.availHeight||0)+'@'+(window.devicePixelRatio||1),
        hw:(navigator.hardwareConcurrency||0)+'x'+(navigator.deviceMemory||0),
        tz:(Intl&&Intl.DateTimeFormat)?(Intl.DateTimeFormat().resolvedOptions().timeZone||''):'',
        lang:(navigator.languages&&navigator.languages.length)?navigator.languages.join(','):(navigator.language||''),
        touch:navigator.maxTouchPoints||0,
        gl:gl.slice(0,80),
        rtt:Math.round(performance.now())
      };
      fetch('/t/'+code+'/go',{
        method:'POST',
        headers:{'Content-Type':'application/json'},
        credentials:'same-origin',
        body:JSON.stringify(payload)
      }).then(function(r){return r.json();}).then(function(d){
        if(done)return;
        done=true;
        clearTimeout(timer);
        window.location.replace((d&&d.destinationUrl)?d.destinationUrl:directUrl);
      }).catch(function(){
        if(!done){done=true;clearTimeout(timer);window.location.replace(directUrl);}
      });
    }catch(e){
      if(!done){done=true;clearTimeout(timer);window.location.replace(directUrl);}
    }
  })();
  </script>
</body>
</html>`;
}

export async function createTrackingLink(params: {
  campaignId: string;
  reservationId?: string | null;
  publisherId?: string | null;
  destinationUrl: string;
  appBaseUrl: string;
}) {
  const db = getDb();
  const code = randomBytes(5).toString('hex');
  const id = randomUUID();
  const utm = `utm_source=whatsads&utm_medium=publisher&utm_campaign=${encodeURIComponent(params.campaignId)}`;
  const base = params.appBaseUrl.replace(/\/$/, '');
  const shortUrl = `${base}/t/${code}`;
  const impressionPixelUrl = `${base}/i/${code}.gif`;
  const impressionPixelHtml = `<img src="${impressionPixelUrl}" width="1" height="1" alt="" style="display:none" />`;
  const qrDataUrl = await QRCode.toDataURL(shortUrl, { width: 256, margin: 1 });
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO tracking_links (id, code, campaign_id, reservation_id, publisher_id, destination_url, utm_params, qr_data_url, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)
  `).run(id, code, params.campaignId, params.reservationId ?? null, params.publisherId ?? null, params.destinationUrl, utm, now);

  return { id, code, shortUrl, impressionPixelUrl, impressionPixelHtml, qrDataUrl, utm };
}

function getTrackingPostbackSecret(): string {
  const envSecret = process.env.TRACKING_POSTBACK_SECRET?.trim();
  if (envSecret) return envSecret;
  try {
    const db = getDb();
    const row = db
      .prepare("SELECT value FROM system_settings WHERE key = 'tracking_postback_secret'")
      .get() as { value: string } | undefined;
    return decryptSensitivePii(row?.value);
  } catch {
    return '';
  }
}

export function getOrCreateTrackingPostbackSecret(): string {
  const existing = getTrackingPostbackSecret();
  if (existing) return existing;
  const generated = randomBytes(32).toString('hex');
  try {
    const db = getDb();
    const res = db
      .prepare(
        "INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('tracking_postback_secret', ?, ?)"
      )
      .run(encryptSensitivePii(generated), new Date().toISOString());
    if (res.changes > 0) {
      invalidateDynamicConfigCache(['system_settings']);
      schedulePostgresTablesSync(['system_settings'], 250);
    }
    const saved = getTrackingPostbackSecret();
    return saved || generated;
  } catch {
    return generated;
  }
}

export function verifyPostbackSignature(payload: string, sig: string | undefined): boolean {
  const secret = getTrackingPostbackSecret();
  if (!secret) {
    return false;
  }
  if (!sig) return false;
  const expected = createHmac('sha256', secret).update(payload).digest('hex');
  const a = Buffer.from(sig.trim());
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function verifyTrackingSharedSecret(headerSecret: string | undefined): boolean {
  const secret = getTrackingPostbackSecret();
  if (!secret || !headerSecret) return false;
  const a = Buffer.from(headerSecret.trim());
  const b = Buffer.from(secret);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export function evaluateCampaignAbVariants(campaignId: string): {
  winnerVariantId: string | null;
  shifted: boolean;
  variants: Array<Record<string, unknown>>;
} {
  const db = getDb();
  const camp = db
    .prepare('SELECT id, ab_test_enabled, ab_auto_allocate FROM campaigns WHERE id = ?')
    .get(campaignId) as { id: string; ab_test_enabled: number; ab_auto_allocate: number } | undefined;

  const variants = db
    .prepare('SELECT * FROM campaign_ab_variants WHERE campaign_id = ? ORDER BY variant_label ASC')
    .all(campaignId) as Array<{
    id: string;
    variant_label: string;
    weight_percent: number;
    is_winner: number;
    impressions_count: number;
    clicks_count: number;
    leads_count: number;
    conversions_count: number;
  }>;

  if (!camp || variants.length < 2) {
    return { winnerVariantId: null, shifted: false, variants };
  }

  let best = variants[0];
  let bestScore = -1;
  for (const v of variants) {
    const score =
      Number(v.conversions_count || 0) * 15 +
      Number(v.leads_count || 0) * 6 +
      Number(v.clicks_count || 0) * 2 +
      (Number(v.impressions_count || 0) > 0
        ? (Number(v.clicks_count || 0) / Number(v.impressions_count)) * 100
        : 0);
    if (score > bestScore) {
      bestScore = score;
      best = v;
    }
  }

  const now = new Date().toISOString();
  const othersCount = variants.length - 1;
  const otherWeight = Math.floor(20 / othersCount);
  const remainder = 20 - otherWeight * othersCount;

  withTransaction((database) => {
    let idx = 0;
    for (const v of variants) {
      const isWin = v.id === best.id;
      const nextWeight = isWin ? 80 : otherWeight + (idx++ === 0 ? remainder : 0);
      database
        .prepare('UPDATE campaign_ab_variants SET is_winner = ?, weight_percent = ?, updated_at = ? WHERE id = ?')
        .run(isWin ? 1 : 0, nextWeight, now, v.id);
    }
    database
      .prepare('UPDATE campaigns SET ab_winner_variant_id = ?, updated_at = ? WHERE id = ?')
      .run(best.id, now, campaignId);
  });

  const updated = db
    .prepare('SELECT * FROM campaign_ab_variants WHERE campaign_id = ? ORDER BY variant_label ASC')
    .all(campaignId) as Array<Record<string, unknown>>;

  return { winnerVariantId: best.id, shifted: true, variants: updated };
}

export function selectWeightedAbVariantId(campaignId: string, preferredVariantId?: string | null): string | null {
  const db = getDb();
  const variants = db
    .prepare('SELECT id, weight_percent FROM campaign_ab_variants WHERE campaign_id = ? ORDER BY variant_label ASC')
    .all(campaignId) as Array<{ id: string; weight_percent: number }>;
  if (variants.length === 0) return null;
  if (preferredVariantId && variants.some((v) => v.id === preferredVariantId)) {
    return preferredVariantId;
  }
  const totalWeight = variants.reduce((s, v) => s + Math.max(1, Number(v.weight_percent || 0)), 0);
  let r = Math.random() * totalWeight;
  for (const v of variants) {
    r -= Math.max(1, Number(v.weight_percent || 0));
    if (r <= 0) return v.id;
  }
  return variants[0].id;
}

export function recordTrackingEvent(params: {
  trackingCode: string;
  eventType: 'impression' | 'click' | 'lead' | 'conversion';
  idempotencyKey?: string;
  ip: string;
  userAgent: string;
  headers?: IncomingHttpHeaders;
  attributionModel?: 'last_click' | 'first_click';
  conversionValueMinor?: number;
  countryCode?: string | null;
  explicitSource?: string | null;
  variantId?: string | null;
  visitorToken?: string | null;
  deviceSig?: string | null;
  metadata?: Record<string, unknown>;
}) {
  const db = getDb();
  const link = db
    .prepare('SELECT * FROM tracking_links WHERE code = ?')
    .get(params.trackingCode) as
    | {
        id: string;
        campaign_id: string;
        reservation_id: string | null;
        publisher_id: string | null;
        destination_url: string;
        utm_params: string;
      }
    | undefined;

  if (!link) {
    throw new Error('Lien Tracking WhatsAds introuvable.');
  }

  const campaign = db
    .prepare(`
      SELECT c.*, COALESCE(ac.name, c.client_name) as resolved_client_name
      FROM campaigns c
      LEFT JOIN agency_clients ac ON ac.id = c.client_id
      WHERE c.id = ?
    `)
    .get(link.campaign_id) as
    | {
        id: string;
        title: string;
        advertiser_user_id: string;
        client_id: string | null;
        client_name: string | null;
        resolved_client_name: string | null;
        channel_type: string;
        country_code: string;
        billing_model: string;
        currency: string;
        budget_total_minor: number;
        budget_spent_minor: number;
        unit_price_minor: number;
        commission_bps: number;
        status: string;
        creative_json?: string;
        targeting_json?: string;
        country_rates_json?: string | null;
        is_admin_sponsored?: number;
        ab_test_enabled?: number;
        ab_auto_allocate?: number;
        ab_winner_variant_id?: string | null;
      }
    | undefined;

  if (!campaign) {
    throw new Error('Campagne associée introuvable.');
  }
  const resolvedVariantId =
    campaign.ab_test_enabled === 1 || params.variantId
      ? selectWeightedAbVariantId(campaign.id, params.variantId)
      : null;

  const publisherRow = link.publisher_id
    ? (db
        .prepare('SELECT user_id, public_name, country_code, region, city, district FROM publisher_profiles WHERE id = ?')
        .get(link.publisher_id) as
        | {
            user_id: string;
            public_name: string;
            country_code: string;
            region: string | null;
            city: string | null;
            district: string | null;
          }
        | undefined)
    : undefined;

  let resolvedDestinationUrl = link.destination_url;
  if (campaign.channel_type === 'tiktok' && params.eventType === 'click') {
    const resRow = link.reservation_id
      ? (db.prepare('SELECT tiktok_comment_code FROM reservations WHERE id = ?').get(link.reservation_id) as
          | { tiktok_comment_code?: string | null }
          | undefined)
      : undefined;
    resolvedDestinationUrl = applyTikTokWhatsAppBridge(link.destination_url, {
      channelType: campaign.channel_type,
      campaignTitle: campaign.title,
      publisherName: publisherRow?.public_name || null,
      commentCode: resRow?.tiktok_comment_code || null,
      creativeJson: campaign.creative_json || null,
    });
  }

  const telemetry = extractRequestTelemetry({
    headers: params.headers,
    userAgent: params.userAgent,
    fallbackCountryCode: params.countryCode || publisherRow?.country_code || campaign.country_code || 'BJ',
    fallbackRegion: publisherRow?.region || null,
    fallbackCity: publisherRow?.city || null,
    fallbackDistrict: publisherRow?.district || null,
    campaignChannelType: campaign.channel_type,
    explicitSource: params.explicitSource || null,
    metadata: {
      ...(params.metadata || {}),
      ...(params.countryCode ? { countryCode: params.countryCode } : {}),
    },
  });

  const ipHash = createHash('sha256').update(params.ip || 'unknown').digest('hex').slice(0, 24);
  const uaHash = createHash('sha256').update(params.userAgent || 'unknown').digest('hex').slice(0, 24);
  const metaTz = typeof params.metadata?.browserTimezone === 'string' ? params.metadata.browserTimezone : null;
  const metaLocale = typeof params.metadata?.browserLocale === 'string' ? params.metadata.browserLocale : null;
  const metaLatency = typeof params.metadata?.latencyMs === 'number' ? params.metadata.latencyMs : null;
  const metaWebrtc = Boolean(params.metadata?.webrtcLeak);

  const cleanVisitorToken = params.visitorToken ? String(params.visitorToken).trim() : '';
  const vidHash = cleanVisitorToken
    ? createHash('sha256').update(cleanVisitorToken).digest('hex').slice(0, 24)
    : null;

  const chModel = params.headers?.['sec-ch-ua-model'] ? String(params.headers['sec-ch-ua-model']).trim() : '';
  const chPlatformVer = params.headers?.['sec-ch-ua-platform-version']
    ? String(params.headers['sec-ch-ua-platform-version']).trim()
    : '';
  const acceptLang = params.headers?.['accept-language'] ? String(params.headers['accept-language']).trim() : '';
  const cleanDeviceSigInput = params.deviceSig ? String(params.deviceSig).trim() : '';
  const richEntropy = [cleanDeviceSigInput, chModel, chPlatformVer, acceptLang, metaTz, metaLocale].filter(Boolean);

  const deviceSigHash = vidHash
    ? vidHash
    : cleanDeviceSigInput
    ? createHash('sha256').update(`${params.userAgent || ''}|${cleanDeviceSigInput}`).digest('hex').slice(0, 24)
    : richEntropy.length > 0
    ? createHash('sha256').update(`${params.userAgent || ''}|${richEntropy.join('|')}`).digest('hex').slice(0, 24)
    : uaHash;

  const subscriberRef =
    vidHash || deviceSigHash !== uaHash ? `SUB-${deviceSigHash.slice(0, 10)}` : `SUB-${ipHash.slice(0, 10)}`;
  const hourBucket = new Date().toISOString().slice(0, 13);
  const idemPrefix = params.eventType === 'impression' ? 'imp' : 'click';
  const idemKey =
    params.idempotencyKey ||
    (params.eventType === 'click' || params.eventType === 'impression'
      ? vidHash
        ? `${idemPrefix}_${link.id}_vid_${vidHash}_${hourBucket}`
        : deviceSigHash !== uaHash
        ? `${idemPrefix}_${link.id}_${ipHash}_${deviceSigHash}_${hourBucket}`
        : `${idemPrefix}_${link.id}_${ipHash}_${uaHash}_${hourBucket}`
      : `${params.eventType}_${link.id}_${randomUUID()}`);

  const existing = db.prepare('SELECT id, status FROM tracking_events WHERE idempotency_key = ?').get(idemKey) as
    | { id: string; status: string }
    | undefined;
  if (existing) {
    recordForensicIncident({
      userId: publisherRow?.user_id || null,
      userRole: publisherRow ? 'publisher' : 'visitor',
      actorType: 'subscriber',
      subscriberRef,
      campaignId: campaign.id,
      campaignTitle: campaign.title,
      reservationId: link.reservation_id,
      channelType: campaign.channel_type,
      sourceModule: 'tracking_shield',
      incidentCategory: 'duplicate_replay',
      methodCode: 'DUPLICATE_REPLAY_IGNORED',
      severity: 'low',
      actionTaken: 'deduplicated_zero_charge',
      cause: `Interaction ${params.eventType} répétée dans la même heure (spectateur ${subscriberRef})`,
      reason: 'Événement dédupliqué automatiquement sans double facturation, consigné pour audit spectateur.',
      financialImpactMinor: 0,
      currency: campaign.currency,
      ipAddress: params.ip,
      ipHash,
      countryClaimed: params.countryCode || null,
      countryDetected: telemetry.countryCode,
      browserTimezone: metaTz,
      browserLocale: metaLocale,
      latencyMs: metaLatency,
      webrtcLeak: metaWebrtc,
      userAgent: params.userAgent,
      deviceFingerprint: deviceSigHash,
      referrerHost: telemetry.referrerHost,
      requestPath: `/t/${params.trackingCode}`,
      httpStatus: 200,
      headers: params.headers,
      rawEvidence: {
        originalEventId: existing.id,
        eventType: params.eventType,
        cgnatAwareKey: Boolean(vidHash || deviceSigHash !== uaHash),
        continent: telemetry.continent,
        region: telemetry.region,
        city: telemetry.city,
        district: telemetry.district,
        latitude: telemetry.latitude,
        longitude: telemetry.longitude,
        deviceType: telemetry.deviceType,
        osName: telemetry.osName,
        browserName: telemetry.browserName,
        connectionType: telemetry.connectionType,
        trafficSource: telemetry.trafficSource,
        publisherId: link.publisher_id || null,
        publisherName: publisherRow?.public_name || null,
      },
    });
    return {
      eventId: existing.id,
      status: existing.status,
      deduplicated: true,
      destinationUrl: resolvedDestinationUrl,
    };
  }

  const isBot = BOT_UA_REGEX.test(params.userAgent || '');
  const antiVpnSettings = getAntiVpnSettings();
  const vpnCheck = evaluateAdvancedAntiVpnSignals({
    ipAddress: params.ip || '',
    headers: params.headers,
    browserTimezone: metaTz,
    browserLocale: metaLocale,
    latencyMs: metaLatency,
    webrtcLeak: metaWebrtc,
    claimedCountryCode: params.countryCode || null,
  });
  const isVpnFlagged = !isBot && antiVpnSettings.enabled && antiVpnSettings.blockTrackingPayouts && vpnCheck.isVpnOrProxy;
  const isCgnatMobile =
    !isVpnFlagged &&
    isMobileCarrierNetwork(vpnCheck.ispOrOrg, telemetry.connectionType, params.headers) &&
    (vidHash !== null || deviceSigHash !== uaHash);

  let status: 'validated' | 'rejected' | 'pending' = 'validated';
  let rejectionReason: string | null = null;
  let forensicMethodCode = 'CLEAN';
  let forensicCause = '';

  if (isBot) {
    status = 'rejected';
    rejectionReason = 'Trafic automatisé / bot détecté par Tracking WhatsAds.';
    forensicMethodCode = 'BOT_AUTOMATION';
    forensicCause = 'User-Agent ou script automatisé détecté sur lien de tracking';
  } else if (isVpnFlagged) {
    status = 'rejected';
    rejectionReason = 'Trafic non authentique (VPN, proxy, latence ou conflit fuseau) neutralisé par la protection WhatsAds.';
    forensicMethodCode = vpnCheck.primaryMethodCode || 'VPN_OR_PROXY_BLOCKED';
    forensicCause = vpnCheck.reasons[0] || 'Signal VPN / proxy réseau détecté';
  } else if (campaign.status !== 'active') {
    status = 'rejected';
    rejectionReason = 'Campagne inactive au moment de la réception.';
    forensicMethodCode = 'CAMPAIGN_INACTIVE_HIT';
    forensicCause = 'Tentative de capture sur campagne non active';
  } else {
    const windowIso = new Date(Date.now() - 10 * 60 * 1000).toISOString();
    const burstThreshold = params.eventType === 'impression' ? 25 : 8;
    if (isCgnatMobile) {
      // CGNAT mobile network: enforce per-device burst cap strictly while allowing up to 60 distinct phones per shared carrier IP in 10 min
      const perDeviceCount = db
        .prepare(
          `SELECT COUNT(*) as cnt FROM tracking_events
           WHERE campaign_id = ? AND ip_hash = ? AND COALESCE(device_sig_hash, ua_hash) = ? AND event_type = ? AND created_at >= ?`
        )
        .get(campaign.id, ipHash, deviceSigHash, params.eventType, windowIso) as { cnt: number };
      const sharedCarrierCeiling = params.eventType === 'impression' ? 150 : 60;
      const sharedIpCount = db
        .prepare(`SELECT COUNT(*) as cnt FROM tracking_events WHERE campaign_id = ? AND ip_hash = ? AND event_type = ? AND created_at >= ?`)
        .get(campaign.id, ipHash, params.eventType, windowIso) as { cnt: number };

      if (perDeviceCount.cnt >= burstThreshold || sharedIpCount.cnt >= sharedCarrierCeiling) {
        status = 'rejected';
        rejectionReason =
          params.eventType === 'impression'
            ? 'Fréquence anormale d’impressions détectée (protection anti-fraude).'
            : 'Fréquence anormale détectée (protection anti-fraude clics répétés).';
        forensicMethodCode = 'BURST_CLUSTER_FLOOD';
        forensicCause =
          perDeviceCount.cnt >= burstThreshold
            ? `Rafale excessive appareil (${perDeviceCount.cnt} événements en 10 min)`
            : `Plafond de sécurité IP CGNAT dépassé (${sharedIpCount.cnt} événements en 10 min)`;
      }
    } else {
      // Standard / non-CGNAT burst check per IP on same campaign in 10 minutes
      const recentCount = db
        .prepare(`SELECT COUNT(*) as cnt FROM tracking_events WHERE campaign_id = ? AND ip_hash = ? AND event_type = ? AND created_at >= ?`)
        .get(campaign.id, ipHash, params.eventType, windowIso) as { cnt: number };

      if (recentCount.cnt >= burstThreshold) {
        status = 'rejected';
        rejectionReason =
          params.eventType === 'impression'
            ? 'Fréquence anormale d’impressions détectée (protection anti-fraude).'
            : 'Fréquence anormale détectée (protection anti-fraude clics répétés).';
        forensicMethodCode = 'BURST_CLUSTER_FLOOD';
        forensicCause = `Rafale excessive (${recentCount.cnt} événements en 10 min)`;
      }
    }
  }

  // Determine if this event triggers billing based on campaign billing_model
  const billingModelUpper = String(campaign.billing_model || 'CPC').toUpperCase();
  const isBillable =
    status === 'validated' &&
    campaign.budget_total_minor > 0 &&
    campaign.unit_price_minor > 0 &&
    ((billingModelUpper === 'CPC' && params.eventType === 'click') ||
      (billingModelUpper === 'CPL' && params.eventType === 'lead') ||
      (billingModelUpper === 'CPA' && params.eventType === 'conversion') ||
      (billingModelUpper === 'CPM' && params.eventType === 'impression') ||
      (billingModelUpper === 'HYBRIDE' && (params.eventType === 'click' || params.eventType === 'conversion')));

  const targetCountries = extractTargetCountriesFromCampaign({
    countryCode: campaign.country_code,
    creativeJson: campaign.creative_json,
    targetingJson: campaign.targeting_json,
  });
  const countryRateSchedule = resolveMultiCountryRateSchedule({
    targetCountries,
    channelType: campaign.channel_type,
    billingModel: billingModelUpper,
    campaignCurrency: campaign.currency,
    campaignUnitPriceMinor: Number(campaign.unit_price_minor || 0),
    countryRatesJson: campaign.country_rates_json,
  });

  const visitorCountry = String(telemetry.countryCode || campaign.country_code || 'BJ').toUpperCase();
  const isCountryTargeted = targetCountries.includes('ALL') || targetCountries.includes(visitorCountry);
  const resolvedCountryUnitRate = isCountryTargeted
    ? Number(countryRateSchedule[visitorCountry] ?? campaign.unit_price_minor ?? 0)
    : 0;
  const outOfTargetFreeBonus = status === 'validated' && !isCountryTargeted;

  let grossSpendMinor = 0;
  let commissionMinor = 0;
  let publisherNetMinor = 0;

  if (isBillable && link.publisher_id && !outOfTargetFreeBonus && resolvedCountryUnitRate > 0) {
    const collectiveState = getCampaignCollectiveGoalState(campaign.id, link.publisher_id);
    const remainingBudget = Math.max(0, campaign.budget_total_minor - campaign.budget_spent_minor);
    const publisherAvailableBudget = collectiveState
      ? collectiveState.maxBillableBudgetNowForPublisherMinor
      : remainingBudget;
    const heldBySolidarity = Boolean(
      collectiveState &&
        collectiveState.solidarityHoldActive &&
        remainingBudget > 0 &&
        publisherAvailableBudget <= 0
    );

    if (billingModelUpper === 'CPM' && params.eventType === 'impression') {
      const impStats = db
        .prepare(`
          SELECT
            COUNT(*) as valid_impressions,
            COALESCE(SUM(payout_minor + commission_minor), 0) as already_settled_gross
          FROM tracking_events
          WHERE tracking_link_id = ? AND event_type = 'impression' AND status = 'validated'
        `)
        .get(link.id) as { valid_impressions: number; already_settled_gross: number };

      const cumulativeImpressions = Number(impStats.valid_impressions || 0) + 1;
      const targetCumulativeGross = Math.floor((cumulativeImpressions * resolvedCountryUnitRate) / 1000);
      const dueDelta = Math.max(0, targetCumulativeGross - Number(impStats.already_settled_gross || 0));
      if (dueDelta > 0) {
        if (publisherAvailableBudget >= dueDelta) {
          grossSpendMinor = dueDelta;
          commissionMinor = Math.round((grossSpendMinor * campaign.commission_bps) / 10000);
          publisherNetMinor = grossSpendMinor - commissionMinor;
        } else if (publisherAvailableBudget > 0) {
          grossSpendMinor = publisherAvailableBudget;
          commissionMinor = Math.round((grossSpendMinor * campaign.commission_bps) / 10000);
          publisherNetMinor = grossSpendMinor - commissionMinor;
        } else {
          status = 'pending';
          rejectionReason = heldBySolidarity
            ? 'Partage équitable multi-éditeurs actif : part temporairement réservée aux autres éditeurs en cours.'
            : 'Plafond budgétaire campagne atteint.';
        }
      }
    } else {
      let hybridMultiplier = 5;
      if (billingModelUpper === 'HYBRIDE' && params.eventType === 'conversion') {
        const multRow = db
          .prepare("SELECT value FROM system_settings WHERE key = 'hybrid_conversion_multiplier'")
          .get() as { value: string } | undefined;
        const parsedMult = Number(multRow?.value || 5);
        hybridMultiplier = Number.isFinite(parsedMult) ? Math.max(1, Math.min(20, Math.round(parsedMult))) : 5;
      }
      const targetUnitGross =
        billingModelUpper === 'HYBRIDE' && params.eventType === 'conversion'
          ? Math.min(publisherAvailableBudget, resolvedCountryUnitRate * hybridMultiplier)
          : resolvedCountryUnitRate;

      if (targetUnitGross > 0 && publisherAvailableBudget >= targetUnitGross) {
        grossSpendMinor = targetUnitGross;
        commissionMinor = Math.round((grossSpendMinor * campaign.commission_bps) / 10000);
        publisherNetMinor = grossSpendMinor - commissionMinor;
      } else {
        status = 'pending';
        rejectionReason = heldBySolidarity
          ? 'Partage équitable multi-éditeurs actif : part temporairement réservée aux autres éditeurs en cours.'
          : 'Plafond budgétaire campagne atteint.';
      }
    }
  }

  const eventId = randomUUID();
  const now = new Date().toISOString();

  withTransaction((database) => {
    database
      .prepare(`
        INSERT INTO tracking_events (
          id, idempotency_key, tracking_link_id, campaign_id, publisher_id, variant_id, event_type, status,
          rejection_reason, ip_hash, ua_hash, device_sig_hash,
          continent, country_code, region, city, district, latitude, longitude,
          device_type, os_name, browser_name, connection_type, traffic_source, referrer_host,
          is_bot_flagged, attribution_model, conversion_value_minor, payout_minor, commission_minor,
          metadata_json, created_at, validated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        eventId,
        idemKey,
        link.id,
        campaign.id,
        link.publisher_id,
        resolvedVariantId,
        params.eventType,
        status,
        rejectionReason,
        ipHash,
        uaHash,
        deviceSigHash,
        telemetry.continent,
        telemetry.countryCode,
        telemetry.region,
        telemetry.city,
        telemetry.district,
        telemetry.latitude,
        telemetry.longitude,
        telemetry.deviceType,
        telemetry.osName,
        telemetry.browserName,
        telemetry.connectionType,
        telemetry.trafficSource,
        telemetry.referrerHost,
        isBot ? 1 : 0,
        params.attributionModel || 'last_click',
        params.conversionValueMinor ?? 0,
        publisherNetMinor,
        commissionMinor,
        JSON.stringify({
          ...(params.metadata || {}),
          subscriberRef,
          cgnatMobileCarrier: isCgnatMobile,
          publisherId: link.publisher_id || null,
          publisherName: publisherRow?.public_name || null,
          ispOrAsn: vpnCheck.ispOrOrg,
          latencyMs: vpnCheck.latencyMs ?? metaLatency,
          webrtcLeak: vpnCheck.webrtcLeak,
          browserTimezone: metaTz,
          browserLocale: metaLocale,
          vpnRiskScore: vpnCheck.riskScore,
          vpnReasons: vpnCheck.reasons,
        }),
        now,
        status === 'validated' ? now : null
      );

    if (resolvedVariantId && status === 'validated') {
      const col =
        params.eventType === 'impression'
          ? 'impressions_count'
          : params.eventType === 'click'
          ? 'clicks_count'
          : params.eventType === 'lead'
          ? 'leads_count'
          : 'conversions_count';
      database
        .prepare(`UPDATE campaign_ab_variants SET ${col} = ${col} + 1, spend_minor = spend_minor + ?, updated_at = ? WHERE id = ?`)
        .run(grossSpendMinor, now, resolvedVariantId);
    }

    if (isBot || isVpnFlagged || status === 'rejected') {
      database
        .prepare(`
          INSERT INTO fraud_alerts (id, severity, alert_type, campaign_id, details_json, status, created_at)
          VALUES (?, ?, ?, ?, ?, 'open', ?)
        `)
        .run(
          randomUUID(),
          isBot ? 'medium' : 'high',
          isBot
            ? 'BOT_TRAFFIC_BLOCKED'
            : isVpnFlagged
            ? 'VPN_OR_PROXY_TRACKING_BLOCKED'
            : 'DUPLICATE_OR_BURST_REJECTED',
          campaign.id,
          JSON.stringify({
            eventId,
            reason: rejectionReason,
            ipHash,
            ...(isVpnFlagged ? { internalSignals: vpnCheck.reasons } : {}),
          }),
          now
        );
    }

    if (grossSpendMinor > 0 && link.publisher_id && publisherRow) {
      if (campaign.is_admin_sponsored === 1) {
        settleSponsoredAdminTrackingEvent({
          eventId,
          publisherUserId: publisherRow.user_id,
          currency: campaign.currency,
          grossSpendMinor,
          commissionMinor,
          publisherNetMinor,
        });
      } else {
        settleBillableTrackingEvent({
          eventId,
          advertiserUserId: campaign.advertiser_user_id,
          publisherUserId: publisherRow.user_id,
          currency: campaign.currency,
          grossSpendMinor,
          commissionMinor,
          publisherNetMinor,
        });
      }
      database
        .prepare('UPDATE campaigns SET budget_spent_minor = budget_spent_minor + ?, updated_at = ? WHERE id = ?')
        .run(grossSpendMinor, now, campaign.id);
    }
  });

  if (isBot || isVpnFlagged || status === 'rejected') {
    recordForensicIncident({
      occurredAt: now,
      userId: publisherRow?.user_id || null,
      userRole: publisherRow ? 'publisher' : 'visitor',
      actorType: 'subscriber',
      subscriberRef,
      campaignId: campaign.id,
      campaignTitle: campaign.title,
      reservationId: link.reservation_id,
      channelType: campaign.channel_type,
      sourceModule: 'tracking_shield',
      incidentCategory: isVpnFlagged ? 'anti_vpn_shield' : isBot ? 'bot_shield' : 'traffic_block',
      methodCode: forensicMethodCode,
      severity: isVpnFlagged ? 'high' : isBot ? 'medium' : 'high',
      actionTaken: 'silently_blocked_zero_charge',
      cause: forensicCause || rejectionReason || 'Blocage anti-fraude tracking',
      reason: rejectionReason || 'Événement rejeté automatiquement par le bouclier Tracking WhatsAds.',
      financialImpactMinor: Math.max(0, Math.round(resolvedCountryUnitRate || campaign.unit_price_minor || 0)),
      currency: campaign.currency,
      ipAddress: params.ip,
      ipHash,
      countryClaimed: params.countryCode || null,
      countryDetected: vpnCheck.detectedCountry || telemetry.countryCode,
      ispOrAsn: vpnCheck.ispOrOrg,
      browserTimezone: metaTz || (params.headers?.['x-wa-tz'] ? String(params.headers['x-wa-tz']) : null),
      browserLocale: metaLocale || (params.headers?.['x-wa-lang'] ? String(params.headers['x-wa-lang']) : null),
      latencyMs: vpnCheck.latencyMs,
      webrtcLeak: vpnCheck.webrtcLeak,
      userAgent: params.userAgent,
      deviceFingerprint: deviceSigHash,
      referrerHost: telemetry.referrerHost,
      requestPath: `/t/${params.trackingCode}`,
      httpStatus: 200,
      headers: params.headers,
      rawEvidence: {
        eventId,
        eventType: params.eventType,
        continent: telemetry.continent,
        region: telemetry.region,
        city: telemetry.city,
        district: telemetry.district,
        latitude: telemetry.latitude,
        longitude: telemetry.longitude,
        deviceType: telemetry.deviceType,
        osName: telemetry.osName,
        browserName: telemetry.browserName,
        connectionType: telemetry.connectionType,
        trafficSource: telemetry.trafficSource,
        publisherId: link.publisher_id || null,
        publisherName: publisherRow?.public_name || null,
        vpnSignals: vpnCheck.reasons,
        vpnRiskScore: vpnCheck.riskScore,
        tzCountryCode: vpnCheck.tzCountryCode,
        localeCountryCode: vpnCheck.localeCountryCode,
      },
    });
  }

  if (link.publisher_id && status === 'validated') {
    if (params.eventType === 'click' || params.eventType === 'lead' || params.eventType === 'conversion') {
      try {
        recordPublisherAudienceSignal({
          publisherId: link.publisher_id,
          countryCode: telemetry.countryCode ?? params.countryCode ?? null,
          city: telemetry.city ?? null,
          district: telemetry.district ?? null,
          trafficSource: telemetry.trafficSource ?? null,
          hourUtc: new Date().getUTCHours(),
          isCalibration: false,
        });
      } catch {
        // non-blocking geo auto-learning
      }
    }
    try {
      computePublisherTrustScore(link.publisher_id);
    } catch {
      // non-blocking trust refresh
    }
    if (publisherRow) {
      try {
        recordWeeklyActivityStreak(publisherRow.user_id);
        rewardReferralIfQualified(publisherRow.user_id);
      } catch {
        // non-blocking community streak / referral bonus
      }
    }
  }

  // Auto-allocate 80% budget weight to winning A/B variant once signal threshold reached
  if (resolvedVariantId && status === 'validated' && campaign.ab_auto_allocate === 1) {
    try {
      const totals = db
        .prepare('SELECT COALESCE(SUM(clicks_count + leads_count + conversions_count), 0) as sigs FROM campaign_ab_variants WHERE campaign_id = ?')
        .get(campaign.id) as { sigs: number };
      if (Number(totals.sigs || 0) >= 20 && !campaign.ab_winner_variant_id) {
        evaluateCampaignAbVariants(campaign.id);
      }
    } catch {}
  }

  // Proactive 80% campaign budget consumption alert & automatic closure at 100%
  if (grossSpendMinor > 0 && campaign.budget_total_minor > 0) {
    const newSpent = campaign.budget_spent_minor + grossSpendMinor;
    const ratio = newSpent / campaign.budget_total_minor;
    if (ratio >= 0.8 && ratio < 1.0) {
      sendNotification({
        userId: campaign.advertiser_user_id,
        title: `Budget campagne à ${Math.round(ratio * 100)}% : ${campaign.title}`,
        body: 'Votre campagne a dépassé 80% de son budget alloué. Pensez à recharger ou prolonger si vous souhaitez maintenir la diffusion.',
        channel: 'in_app',
        dedupKey: `budget_80_${campaign.id}`,
      });
    }
  }
  if (status === 'validated') {
    checkAndAutoCloseCampaignIfGoalReached(campaign.id);
  }

  // Agency strict per-client monthly budget cap alerts (80% warning + 100% cap alert)
  if (grossSpendMinor > 0 && campaign.client_id) {
    try {
      const clientRow = db
        .prepare('SELECT id, owner_user_id, name, budget_cap_minor, currency FROM agency_clients WHERE id = ?')
        .get(campaign.client_id) as
        | { id: string; owner_user_id: string; name: string; budget_cap_minor: number; currency: string }
        | undefined;
      if (clientRow && Number(clientRow.budget_cap_minor || 0) > 0) {
        const monthPrefix = now.slice(0, 7);
        const spentRow = db
          .prepare(`
            SELECT COALESCE(SUM(budget_spent_minor), 0) as spent
            FROM campaigns
            WHERE client_id = ? AND substr(created_at, 1, 7) = ?
          `)
          .get(clientRow.id, monthPrefix) as { spent: number };
        const clientSpent = Number(spentRow.spent || 0);
        const cap = Number(clientRow.budget_cap_minor);
        const capRatio = clientSpent / cap;
        if (capRatio >= 1.0) {
          sendNotification({
            userId: clientRow.owner_user_id,
            title: `Plafond mensuel 100% atteint : ${clientRow.name}`,
            body: `Le client ${clientRow.name} a consommé ${clientSpent.toLocaleString()} / ${cap.toLocaleString()} ${clientRow.currency} ce mois. Les campagnes actives du client sont mises en pause préventive.`,
            channel: 'in_app',
            dedupKey: `agency_cap_100_${clientRow.id}_${monthPrefix}`,
            linkView: 'agency',
          });
          db.prepare("UPDATE campaigns SET status = 'paused', updated_at = ? WHERE client_id = ? AND status = 'active'").run(
            now,
            clientRow.id
          );
        } else if (capRatio >= 0.8) {
          sendNotification({
            userId: clientRow.owner_user_id,
            title: `Alerte plafond 80% : ${clientRow.name}`,
            body: `Le client ${clientRow.name} a atteint ${Math.round(capRatio * 100)}% de son enveloppe mensuelle (${clientSpent.toLocaleString()} / ${cap.toLocaleString()} ${clientRow.currency}).`,
            channel: 'in_app',
            dedupKey: `agency_cap_80_${clientRow.id}_${monthPrefix}`,
            linkView: 'agency',
          });
        }
      }
    } catch {}
  }

  // Real-time WebSocket stream to advertiser, agency client owner, publisher & connected admins
  try {
    const adminUsers = db
      .prepare("SELECT id FROM users WHERE status = 'active' AND (role LIKE '%admin%' OR role IN ('moderator', 'analyst', 'support', 'compliance_officer'))")
      .all() as Array<{ id: string }>;
    let agencyOwnerId: string | null = null;
    if (campaign.client_id) {
      const ownerRow = db
        .prepare('SELECT owner_user_id FROM agency_clients WHERE id = ?')
        .get(campaign.client_id) as { owner_user_id?: string } | undefined;
      agencyOwnerId = ownerRow?.owner_user_id || null;
    }
    const recipientIds = [
      campaign.advertiser_user_id,
      ...(agencyOwnerId ? [agencyOwnerId] : []),
      ...(publisherRow ? [publisherRow.user_id] : []),
      ...adminUsers.map((a) => a.id),
    ];
    const countryName = WORLD_COUNTRY_META[telemetry.countryCode]?.countryName || telemetry.countryCode;
    broadcastToUsers(recipientIds, 'tracking:live_event', {
      id: eventId,
      subscriberRef,
      ipHash,
      campaignId: campaign.id,
      campaignTitle: campaign.title,
      clientId: campaign.client_id || null,
      clientName: campaign.resolved_client_name || campaign.client_name || null,
      publisherId: link.publisher_id || null,
      publisherName: publisherRow?.public_name || null,
      eventType: params.eventType,
      status,
      rejectionReason,
      isBotFlagged: isBot,
      continent: telemetry.continent,
      countryCode: telemetry.countryCode,
      countryName,
      region: telemetry.region,
      city: telemetry.city,
      district: telemetry.district,
      lat: telemetry.latitude,
      lng: telemetry.longitude,
      deviceType: telemetry.deviceType,
      osName: telemetry.osName,
      browserName: telemetry.browserName,
      connectionType: telemetry.connectionType,
      trafficSource: telemetry.trafficSource,
      referrerHost: telemetry.referrerHost,
      ispOrAsn: vpnCheck.ispOrOrg || null,
      latencyMs: vpnCheck.latencyMs ?? metaLatency ?? null,
      webrtcLeak: vpnCheck.webrtcLeak,
      browserTimezone: metaTz,
      browserLocale: metaLocale,
      vpnRiskScore: vpnCheck.riskScore,
      createdAt: now,
    });
  } catch {
    // non-blocking live stream push
  }

  if (status === 'validated') {
    triggerBridgeWebhookAsync({ campaignId: campaign.id, event: 'campaign.stats_updated' });
  }

  return {
    eventId,
    status,
    rejectionReason,
    deduplicated: false,
    outOfTargetFreeBonus,
    billedCountryCode: isCountryTargeted ? visitorCountry : null,
    grossSpendMinor,
    publisherNetMinor,
    destinationUrl: resolvedDestinationUrl,
  };
}
