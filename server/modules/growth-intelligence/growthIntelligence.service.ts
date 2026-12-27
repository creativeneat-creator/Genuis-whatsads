import dns from 'node:dns/promises';
import net from 'node:net';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import {
  extractSeoSnapshot,
  listCanonicalAssets,
} from '../asset-registry/assetRegistry.service.ts';
import {
  isSafePublicDomain,
  normalizeDomain,
} from '../web-ads/webAds.service.ts';
import {
  listBudgetGuardAlerts,
  listPlacementSuggestions,
} from '../web-ads/webIntelligence.service.ts';
import { recordForensicIncident } from '../security/forensicDossier.service.ts';
import { getUserPrimaryCurrency } from '../finance/ledger.service.ts';

function resolveUserCurrency(userId: string, isAdmin: boolean): string {
  if (isAdmin || !userId) return 'XOF';
  try {
    return getUserPrimaryCurrency(userId, 'XOF');
  } catch {
    return 'XOF';
  }
}

// =============================================================================
// 1. TRAFFIC INTELLIGENCE — 9 Canonical Channels + Prudent Anti-Bounce Rules
// =============================================================================
export type TrafficChannelKey =
  | 'organic'
  | 'paid'
  | 'direct'
  | 'social'
  | 'referral'
  | 'external_campaign'
  | 'ai_engine'
  | 'app'
  | 'suspicious';

export const TRAFFIC_CHANNEL_LABELS: Record<TrafficChannelKey, string> = {
  organic: 'Organique (moteurs de recherche)',
  paid: 'Publicitaire (WhatsAds / Ads)',
  direct: 'Direct',
  social: 'Réseaux sociaux',
  referral: 'Référent (sites partenaires)',
  external_campaign: 'Campagnes externes (UTM / QR)',
  ai_engine: 'Moteurs IA (ChatGPT, Perplexity, Gemini…)',
  app: 'Applications (SDK)',
  suspicious: 'Suspect / Invalide',
};

const AI_ENGINE_HOSTS = [
  'chatgpt.com',
  'chat.openai.com',
  'openai.com',
  'perplexity.ai',
  'claude.ai',
  'gemini.google.com',
  'bard.google.com',
  'copilot.microsoft.com',
  'you.com',
  'poe.com',
  'phind.com',
];

const SEARCH_ENGINE_HOSTS = [
  'google.',
  'bing.com',
  'yahoo.com',
  'duckduckgo.com',
  'ecosia.org',
  'qwant.com',
  'yandex.',
  'baidu.com',
  'brave.com',
];

const SOCIAL_HOSTS = [
  'whatsapp.com',
  'wa.me',
  'tiktok.com',
  'facebook.com',
  'fb.com',
  'm.facebook.com',
  'l.facebook.com',
  'instagram.com',
  'youtube.com',
  'youtu.be',
  't.me',
  'telegram.org',
  'linkedin.com',
  'x.com',
  'twitter.com',
  'snapchat.com',
  'pinterest.com',
];

function hostMatchesList(host: string, list: string[]): boolean {
  for (const entry of list) {
    if (entry.endsWith('.')) {
      if (host.includes(entry)) return true;
    } else if (host === entry || host.endsWith(`.${entry}`)) {
      return true;
    }
  }
  return false;
}

export function classifyTrafficChannel(input: {
  referrerHost?: string | null;
  pageUrl?: string | null;
  sourceModule?: string | null;
  sourceChannel?: string | null;
  qualityStatus?: string | null;
  isBotFlagged?: boolean | number | null;
  hasPaidCampaignId?: boolean;
}): { channel: TrafficChannelKey; label: string; provider: string | null } {
  const quality = String(input.qualityStatus || 'green').toLowerCase();
  if (quality === 'blocked' || Number(input.isBotFlagged || 0) === 1) {
    return {
      channel: 'suspicious',
      label: TRAFFIC_CHANNEL_LABELS.suspicious,
      provider: quality === 'blocked' ? 'blocked_shield' : 'bot_flagged',
    };
  }

  const srcMod = String(input.sourceModule || '').toLowerCase();
  const srcCh = String(input.sourceChannel || '').toLowerCase();
  if (srcMod === 'sdk_app' || srcCh === 'app' || srcCh === 'sdk') {
    return {
      channel: 'app',
      label: TRAFFIC_CHANNEL_LABELS.app,
      provider: 'whatsads_sdk',
    };
  }

  const rawRef = String(input.referrerHost || '').trim().toLowerCase();
  let refHost = rawRef.replace(/^www\./, '');
  if (refHost.includes('://')) {
    try {
      refHost = new URL(refHost).hostname.toLowerCase().replace(/^www\./, '');
    } catch {
      refHost = '';
    }
  }

  // Check URL query params for UTM / AI hints
  let utmSource = '';
  let utmMedium = '';
  if (input.pageUrl && typeof input.pageUrl === 'string') {
    try {
      const parsed = new URL(input.pageUrl, 'https://placeholder.local');
      utmSource = String(parsed.searchParams.get('utm_source') || '').toLowerCase();
      utmMedium = String(parsed.searchParams.get('utm_medium') || '').toLowerCase();
    } catch {
      // Ignore malformed page URLs
    }
  }

  if (
    AI_ENGINE_HOSTS.some((h) => refHost === h || refHost.endsWith(`.${h}`)) ||
    ['chatgpt', 'chatgpt.com', 'perplexity', 'claude', 'gemini', 'copilot'].some((k) => utmSource.includes(k))
  ) {
    return {
      channel: 'ai_engine',
      label: TRAFFIC_CHANNEL_LABELS.ai_engine,
      provider: refHost || utmSource || 'ai_engine',
    };
  }

  if (
    input.hasPaidCampaignId ||
    utmSource === 'whatsads' ||
    ['cpc', 'cpm', 'vcpm', 'cpa', 'cpl', 'cpv', 'cpd', 'paid', 'ads', 'display'].includes(utmMedium) ||
    ['web_ad', 'paid', 'social_ad', 'ads'].includes(srcCh)
  ) {
    return {
      channel: 'paid',
      label: TRAFFIC_CHANNEL_LABELS.paid,
      provider: utmSource || srcCh || 'whatsads',
    };
  }

  if (
    (utmSource && utmSource !== 'direct') ||
    ['qr', 'qr_code', 'newsletter', 'email', 'sms', 'external_campaign', 'affiliate'].includes(srcCh) ||
    ['email', 'newsletter', 'qr', 'campaign'].includes(utmMedium)
  ) {
    return {
      channel: 'external_campaign',
      label: TRAFFIC_CHANNEL_LABELS.external_campaign,
      provider: utmSource || srcCh || 'utm',
    };
  }

  if (
    hostMatchesList(refHost, SOCIAL_HOSTS) ||
    ['whatsapp', 'whatsapp_status', 'tiktok', 'facebook', 'instagram', 'youtube', 'telegram', 'social'].includes(srcCh)
  ) {
    return {
      channel: 'social',
      label: TRAFFIC_CHANNEL_LABELS.social,
      provider: refHost || srcCh || 'social',
    };
  }

  if (hostMatchesList(refHost, SEARCH_ENGINE_HOSTS) || srcCh === 'organic') {
    return {
      channel: 'organic',
      label: TRAFFIC_CHANNEL_LABELS.organic,
      provider: refHost || 'search_engine',
    };
  }

  if (refHost && refHost.includes('.')) {
    return {
      channel: 'referral',
      label: TRAFFIC_CHANNEL_LABELS.referral,
      provider: refHost,
    };
  }

  return {
    channel: 'direct',
    label: TRAFFIC_CHANNEL_LABELS.direct,
    provider: null,
  };
}

/**
 * Prudent & explainable visit risk evaluator:
 * A quick bounce (< 5s) ALONE is explicitly NEVER classified as a bot or fraud!
 * Downgrading to 'suspect' or 'high_risk' requires >= 2 independent signals.
 */
export function evaluatePrudentVisitRisk(signals: {
  dwellMs?: number | null;
  knownBotUa?: boolean;
  vpnRiskScore?: number | null;
  referrerMismatch?: boolean;
  repeatClicksInMinute?: number | null;
  webrtcLeak?: boolean;
  mobileCarrierCgnat?: boolean;
}): {
  riskLevel: 'normal' | 'watch' | 'suspect' | 'high_risk';
  signalCount: number;
  isFastBounceOnly: boolean;
  reasons: string[];
  explanation: string;
} {
  const reasons: string[] = [];
  if (signals.knownBotUa) {
    reasons.push('Signature d’agent automatisé identifiée');
  }
  const vpnScore = Number(signals.vpnRiskScore || 0);
  if (vpnScore >= 70 && !signals.mobileCarrierCgnat) {
    reasons.push(`Risque proxy/VPN élevé (${Math.round(vpnScore)}/100)`);
  }
  if (signals.referrerMismatch) {
    reasons.push('Incohérence entre le domaine déclaré et la page référente');
  }
  const burst = Number(signals.repeatClicksInMinute || 0);
  if (burst >= 6 && !signals.mobileCarrierCgnat) {
    reasons.push(`Rafale anormale de ${burst} actions en moins d’une minute`);
  }
  if (signals.webrtcLeak && vpnScore >= 50) {
    reasons.push('Écart réseau détecté (IP publique vs signal navigateur)');
  }

  const fastBounce = typeof signals.dwellMs === 'number' && signals.dwellMs >= 0 && signals.dwellMs < 5000;
  const signalCount = reasons.length;

  if (signalCount === 0) {
    return {
      riskLevel: 'normal',
      signalCount: 0,
      isFastBounceOnly: fastBounce,
      reasons: fastBounce
        ? ['Départ rapide observé seul : classé neutre (ex. clic direct vers WhatsApp ou numéro copié).']
        : [],
      explanation: fastBounce
        ? 'Un départ rapide ne suffit jamais à classer une visite en robot ou fraude. Aucun signal suspect indépendant détecté.'
        : 'Visite conforme : aucun signal d’anomalie indépendant détecté.',
    };
  }

  if (signalCount === 1) {
    return {
      riskLevel: 'watch',
      signalCount: 1,
      isFastBounceOnly: false,
      reasons,
      explanation: 'Un seul signal faible détecté : visite mise en simple observation prudente (non sanctionnée automatiquement).',
    };
  }

  if (signalCount === 2) {
    return {
      riskLevel: 'suspect',
      signalCount: 2,
      isFastBounceOnly: false,
      reasons,
      explanation: 'Deux signaux indépendants concordants : vérification renforcée recommandée avant facturation.',
    };
  }

  return {
    riskLevel: 'high_risk',
    signalCount,
    isFastBounceOnly: false,
    reasons,
    explanation: 'Au moins trois signaux indépendants concordants : trafic protégé et écarté de la facturation.',
  };
}

export function getTrafficIntelligenceSummary(params: {
  userId: string;
  isAdmin: boolean;
  role: string;
  days?: number;
}) {
  const db = getDb();
  const days = Math.max(1, Math.min(90, Math.round(Number(params.days || 30))));
  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();

  // Pull compact subset of recent web_ad_events scoped by RBAC (including agency_clients)
  const isAdvOrAgency = params.role === 'advertiser' || params.role === 'agency';
  const webWhere = params.isAdmin
    ? 'WHERE e.created_at >= ? AND e.is_preview = 0'
    : isAdvOrAgency
      ? 'WHERE e.created_at >= ? AND e.is_preview = 0 AND (c.advertiser_user_id = ? OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?) OR w.publisher_user_id = ?)'
      : 'WHERE e.created_at >= ? AND e.is_preview = 0 AND w.publisher_user_id = ?';
  const webArgs: Array<string> = params.isAdmin
    ? [sinceIso]
    : isAdvOrAgency
      ? [sinceIso, params.userId, params.userId, params.userId]
      : [sinceIso, params.userId];

  const webEvents = db
    .prepare(`
      SELECT e.referrer_host, e.page_url, e.web_campaign_id, e.quality_status, e.is_bot_flagged, e.quality_reason, e.event_type, e.country_code
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      ${webWhere}
      ORDER BY e.created_at DESC
      LIMIT 2500
    `)
    .all(...webArgs) as Array<Record<string, unknown>>;

  const bizWhere = params.isAdmin
    ? 'WHERE be.created_at >= ?'
    : 'WHERE be.created_at >= ? AND b.owner_user_id = ?';
  const bizArgs: Array<string> = params.isAdmin ? [sinceIso] : [sinceIso, params.userId];
  const bizEvents = db
    .prepare(`
      SELECT be.source_campaign_id, be.event_type, be.country_code
      FROM business_events be
      INNER JOIN businesses b ON b.id = be.business_id
      ${bizWhere}
      ORDER BY be.created_at DESC
      LIMIT 1500
    `)
    .all(...bizArgs) as Array<Record<string, unknown>>;

  const sdkWhere = params.isAdmin
    ? 'WHERE se.created_at >= ?'
    : 'WHERE se.created_at >= ? AND sa.owner_user_id = ?';
  const sdkArgs: Array<string> = params.isAdmin ? [sinceIso] : [sinceIso, params.userId];
  const sdkCountRow = db
    .prepare(`
      SELECT
        COUNT(*) AS total,
        SUM(CASE WHEN se.quality_status = 'blocked' THEN 1 ELSE 0 END) AS blocked
      FROM sdk_app_events se
      INNER JOIN sdk_apps sa ON sa.id = se.app_id
      ${sdkWhere}
    `)
    .get(...sdkArgs) as { total?: number; blocked?: number } | undefined;

  const counts: Record<TrafficChannelKey, { count: number; label: string; topProviders: Record<string, number> }> = {
    organic: { count: 0, label: TRAFFIC_CHANNEL_LABELS.organic, topProviders: {} },
    paid: { count: 0, label: TRAFFIC_CHANNEL_LABELS.paid, topProviders: {} },
    direct: { count: 0, label: TRAFFIC_CHANNEL_LABELS.direct, topProviders: {} },
    social: { count: 0, label: TRAFFIC_CHANNEL_LABELS.social, topProviders: {} },
    referral: { count: 0, label: TRAFFIC_CHANNEL_LABELS.referral, topProviders: {} },
    external_campaign: { count: 0, label: TRAFFIC_CHANNEL_LABELS.external_campaign, topProviders: {} },
    ai_engine: { count: 0, label: TRAFFIC_CHANNEL_LABELS.ai_engine, topProviders: {} },
    app: { count: 0, label: TRAFFIC_CHANNEL_LABELS.app, topProviders: {} },
    suspicious: { count: 0, label: TRAFFIC_CHANNEL_LABELS.suspicious, topProviders: {} },
  };

  const qualityBreakdown = { green: 0, yellow: 0, orange: 0, blocked: 0 };
  const reasonMap = new Map<string, number>();

  for (const e of webEvents) {
    const qs = String(e.quality_status || 'green');
    if (qs === 'green') qualityBreakdown.green += 1;
    else if (qs === 'yellow') qualityBreakdown.yellow += 1;
    else if (qs === 'orange') qualityBreakdown.orange += 1;
    else qualityBreakdown.blocked += 1;

    if (qs !== 'green' && e.quality_reason) {
      const r = String(e.quality_reason).slice(0, 60);
      reasonMap.set(r, (reasonMap.get(r) || 0) + 1);
    }

    const cls = classifyTrafficChannel({
      referrerHost: e.referrer_host ? String(e.referrer_host) : null,
      pageUrl: e.page_url ? String(e.page_url) : null,
      qualityStatus: qs,
      isBotFlagged: Number(e.is_bot_flagged || 0),
      hasPaidCampaignId: Boolean(e.web_campaign_id),
    });
    counts[cls.channel].count += 1;
    if (cls.provider) {
      counts[cls.channel].topProviders[cls.provider] =
        (counts[cls.channel].topProviders[cls.provider] || 0) + 1;
    }
  }

  for (const b of bizEvents) {
    const cls = classifyTrafficChannel({
      hasPaidCampaignId: Boolean(b.source_campaign_id),
      sourceChannel: b.source_campaign_id ? 'paid' : 'direct',
    });
    counts[cls.channel].count += 1;
    qualityBreakdown.green += 1;
  }

  const sdkTotal = Number(sdkCountRow?.total || 0);
  const sdkBlocked = Number(sdkCountRow?.blocked || 0);
  if (sdkTotal > 0) {
    counts.app.count += Math.max(0, sdkTotal - sdkBlocked);
    counts.suspicious.count += sdkBlocked;
    qualityBreakdown.green += Math.max(0, sdkTotal - sdkBlocked);
    qualityBreakdown.blocked += sdkBlocked;
  }

  const totalEvents = Object.values(counts).reduce((s, c) => s + c.count, 0);
  const channels = (Object.keys(counts) as TrafficChannelKey[]).map((key) => {
    const item = counts[key];
    const topProviders = Object.entries(item.topProviders)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
      .map(([name, count]) => ({ name, count }));
    return {
      key,
      label: item.label,
      count: item.count,
      sharePct: totalEvents > 0 ? Number(((item.count / totalEvents) * 100).toFixed(1)) : 0,
      topProviders,
    };
  });

  const validTotal = qualityBreakdown.green + qualityBreakdown.yellow;
  const qualityScorePct = totalEvents > 0 ? Math.round((validTotal / totalEvents) * 100) : 100;

  return {
    periodDays: days,
    totalEvents,
    qualityScorePct,
    qualityBreakdown,
    channels,
    aiEngineVisits: counts.ai_engine.count,
    suspiciousReasons: Array.from(reasonMap.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([reason, count]) => ({ reason, count })),
    prudentRuleNote:
      'Règle de prudence active : un rebond rapide seul ne classe jamais une visite en robot ou fraude. Au moins deux signaux indépendants sont requis avant mise en quarantaine.',
  };
}

export function reportSuspiciousTrafficIncident(params: {
  userId: string;
  userEmail: string;
  userName: string;
  userRole: string;
  websiteId?: string | null;
  campaignId?: string | null;
  description: string;
  observedUrl?: string | null;
}) {
  const cleanDesc = String(params.description || '').trim().slice(0, 500);
  if (cleanDesc.length < 10) {
    throw new Error('Veuillez décrire l’anomalie observée (au moins 10 caractères).');
  }
  const incidentId = recordForensicIncident({
    userId: params.userId,
    userEmail: params.userEmail,
    userName: params.userName,
    userRole: params.userRole,
    actorType: params.userRole === 'advertiser' ? 'advertiser' : 'publisher',
    campaignId: params.campaignId || null,
    channelType: 'web_ads',
    sourceModule: 'growth_traffic_intelligence',
    incidentCategory: 'user_report',
    methodCode: 'USER_SUSPICIOUS_TRAFFIC_REPORT',
    severity: 'medium',
    actionTaken: 'queued_for_investigation',
    cause: 'Signalement manuel de trafic suspect',
    reason: cleanDesc,
    requestPath: params.observedUrl ? String(params.observedUrl).slice(0, 200) : null,
    rawEvidence: {
      websiteId: params.websiteId || null,
      campaignId: params.campaignId || null,
      observedUrl: params.observedUrl ? String(params.observedUrl).slice(0, 200) : null,
    },
  });
  return { incidentId, status: 'queued_for_investigation' };
}

// =============================================================================
// 2. REVENUE & CONVERSION INTELLIGENCE — 4 States + Publisher/Placement Matrix
// =============================================================================
export function getUnifiedRevenueIntelligence(params: {
  userId: string;
  isAdmin: boolean;
  role: string;
  days?: number;
}) {
  const db = getDb();
  const days = Math.max(1, Math.min(90, Math.round(Number(params.days || 30))));
  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();

  const isPub = params.role === 'publisher' || params.role === 'creator' || params.role === 'influencer';
  const currency = resolveUserCurrency(params.userId, params.isAdmin);
  const webScopeSql = params.isAdmin
    ? 'e.created_at >= ? AND e.is_preview = 0'
    : isPub
      ? 'e.created_at >= ? AND e.is_preview = 0 AND w.publisher_user_id = ?'
      : 'e.created_at >= ? AND e.is_preview = 0 AND (c.advertiser_user_id = ? OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))';
  const webScopeArgs: string[] = params.isAdmin
    ? [sinceIso]
    : isPub
      ? [sinceIso, params.userId]
      : [sinceIso, params.userId, params.userId];
  const valueCol = isPub ? 'e.publisher_earning_minor' : 'e.cost_minor';

  const webRevRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN e.quality_status = 'green' THEN ${valueCol} ELSE 0 END), 0) AS confirmed_minor,
        COALESCE(SUM(CASE WHEN e.quality_status = 'yellow' THEN ${valueCol} ELSE 0 END), 0) AS pending_minor,
        COALESCE(SUM(CASE WHEN e.quality_status IN ('orange', 'blocked') THEN ${valueCol} ELSE 0 END), 0) AS invalidated_minor,
        SUM(CASE WHEN e.event_type = 'web_ad_click' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS green_clicks,
        SUM(CASE WHEN e.event_type = 'web_ad_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS green_imps,
        SUM(CASE WHEN e.event_type IN ('web_lead', 'web_signup', 'web_purchase', 'web_conversion_validated') AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS conversions
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${webScopeSql}
    `)
    .get(...webScopeArgs) as Record<string, unknown>;

  const orderScopeSql = params.isAdmin
    ? 'o.created_at >= ?'
    : 'o.created_at >= ? AND b.owner_user_id = ?';
  const orderScopeArgs: string[] = params.isAdmin ? [sinceIso] : [sinceIso, params.userId];
  const orderRevRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN o.status = 'confirmed_sale' THEN o.declared_amount_minor ELSE 0 END), 0) AS confirmed_minor,
        COALESCE(SUM(CASE WHEN o.status IN ('whatsapp_initiated', 'quote_requested') THEN o.declared_amount_minor ELSE 0 END), 0) AS pending_minor,
        COALESCE(SUM(CASE WHEN o.status = 'cancelled' THEN o.declared_amount_minor ELSE 0 END), 0) AS invalidated_minor,
        SUM(CASE WHEN o.status = 'confirmed_sale' THEN 1 ELSE 0 END) AS confirmed_orders,
        SUM(CASE WHEN o.status IN ('whatsapp_initiated', 'quote_requested') THEN 1 ELSE 0 END) AS pending_orders
      FROM business_orders o
      INNER JOIN businesses b ON b.id = o.business_id
      WHERE ${orderScopeSql}
    `)
    .get(...orderScopeArgs) as Record<string, unknown>;

  const webConfirmedMinor = Math.round(Number(webRevRow?.confirmed_minor || 0));
  const webPendingMinor = Math.round(Number(webRevRow?.pending_minor || 0));
  const webInvalidatedMinor = Math.round(Number(webRevRow?.invalidated_minor || 0));

  const salesConfirmedMinor = Math.round(Number(orderRevRow?.confirmed_minor || 0));
  const salesPendingMinor = Math.round(Number(orderRevRow?.pending_minor || 0));
  const salesInvalidatedMinor = Math.round(Number(orderRevRow?.invalidated_minor || 0));

  // Strictly separate Ad Spend (cost_minor) from Revenue (publisher earnings / storefront sales)
  const confirmedMinor = isPub
    ? webConfirmedMinor + salesConfirmedMinor
    : params.isAdmin
      ? webConfirmedMinor + salesConfirmedMinor
      : salesConfirmedMinor;
  const pendingMinor = isPub
    ? webPendingMinor + salesPendingMinor
    : params.isAdmin
      ? webPendingMinor + salesPendingMinor
      : salesPendingMinor;
  const invalidatedMinor = isPub
    ? webInvalidatedMinor + salesInvalidatedMinor
    : params.isAdmin
      ? webInvalidatedMinor + salesInvalidatedMinor
      : salesInvalidatedMinor;

  const adSpend = isPub
    ? null
    : {
        confirmedMinor: webConfirmedMinor,
        pendingMinor: webPendingMinor,
        protectedInvalidatedMinor: webInvalidatedMinor,
      };

  const confirmedOrders = Number(orderRevRow?.confirmed_orders || 0);
  const pendingOrders = Number(orderRevRow?.pending_orders || 0);
  const webConversions = Number(webRevRow?.conversions || 0);
  const greenClicks = Number(webRevRow?.green_clicks || 0);
  const greenImps = Number(webRevRow?.green_imps || 0);

  // Estimated pipeline revenue is strictly separated from ledger balances
  const avgOrderValue = confirmedOrders > 0 ? Math.round(salesConfirmedMinor / confirmedOrders) : 0;
  const estimatedPipelineMinor = Math.round(pendingOrders * avgOrderValue * 0.25);

  const totalVisitsProxy = Math.max(greenClicks, greenImps > 0 ? Math.round(greenImps * 0.02) : 0);
  const revenuePerVisitMinor = totalVisitsProxy > 0 ? Math.round(confirmedMinor / totalVisitsProxy) : 0;

  return {
    periodDays: days,
    currency,
    roleScope: isPub ? 'publisher' : params.isAdmin ? 'platform' : 'advertiser',
    states: {
      confirmedMinor,
      pendingMinor,
      estimatedMinor: estimatedPipelineMinor,
      invalidatedMinor,
    },
    adSpend,
    salesRevenue: {
      confirmedMinor: salesConfirmedMinor,
      pendingMinor: salesPendingMinor,
      invalidatedMinor: salesInvalidatedMinor,
    },
    counts: {
      impressions: greenImps,
      validClicks: greenClicks,
      webConversions,
      confirmedOrders,
      pendingOrders,
    },
    ratios: {
      ctrPct: greenImps > 0 ? Number(((greenClicks / greenImps) * 100).toFixed(2)) : 0,
      conversionRatePct: greenClicks > 0 ? Number(((webConversions / greenClicks) * 100).toFixed(2)) : 0,
      cpaMinor: !isPub && webConversions > 0 ? Math.round(webConfirmedMinor / webConversions) : null,
      ecpmMinor: greenImps > 0 ? Math.round((webConfirmedMinor / greenImps) * 1000) : 0,
      revenuePerVisitMinor,
    },
    separationNote: isPub
      ? 'Les revenus estimés sont strictement indicatifs et ne sont jamais ajoutés à votre solde réel ou au grand livre comptable.'
      : 'Les dépenses publicitaires sont strictement séparées de votre chiffre d’affaires vitrine. Les revenus estimés restent purement indicatifs.',
  };
}

export function getAdvertiserComparisonMatrix(params: {
  userId: string;
  isAdmin: boolean;
  days?: number;
}) {
  const db = getDb();
  const days = Math.max(1, Math.min(90, Math.round(Number(params.days || 30))));
  const sinceIso = new Date(Date.now() - days * 86_400_000).toISOString();
  const scopeSql = params.isAdmin
    ? 'e.created_at >= ? AND e.is_preview = 0'
    : 'e.created_at >= ? AND e.is_preview = 0 AND (c.advertiser_user_id = ? OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))';
  const args: string[] = params.isAdmin ? [sinceIso] : [sinceIso, params.userId, params.userId];

  const bySiteRaw = db
    .prepare(`
      SELECT
        w.id AS website_id,
        w.domain,
        w.site_name,
        w.category,
        w.quality_score,
        SUM(CASE WHEN e.event_type = 'web_ad_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN e.event_type = 'web_ad_viewable_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS viewable,
        SUM(CASE WHEN e.event_type = 'web_ad_click' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN e.event_type IN ('web_lead', 'web_signup', 'web_purchase', 'web_conversion_validated') AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS conversions,
        SUM(CASE WHEN e.quality_status = 'blocked' THEN 1 ELSE 0 END) AS blocked,
        COALESCE(SUM(CASE WHEN e.quality_status = 'green' THEN e.cost_minor ELSE 0 END), 0) AS spend_minor
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${scopeSql}
      GROUP BY w.id, w.domain, w.site_name, w.category, w.quality_score
      ORDER BY conversions DESC, clicks DESC, impressions DESC
      LIMIT 20
    `)
    .all(...args) as Array<Record<string, unknown>>;

  const byPlacementRaw = db
    .prepare(`
      SELECT
        p.id AS placement_id,
        p.name AS placement_name,
        p.format,
        w.domain,
        SUM(CASE WHEN e.event_type = 'web_ad_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN e.event_type = 'web_ad_click' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN e.event_type IN ('web_lead', 'web_signup', 'web_purchase', 'web_conversion_validated') AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS conversions,
        COALESCE(SUM(CASE WHEN e.quality_status = 'green' THEN e.cost_minor ELSE 0 END), 0) AS spend_minor
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      INNER JOIN web_placements p ON p.id = e.placement_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${scopeSql}
      GROUP BY p.id, p.name, p.format, w.domain
      ORDER BY conversions DESC, clicks DESC, impressions DESC
      LIMIT 20
    `)
    .all(...args) as Array<Record<string, unknown>>;

  const underperformingRaw = db
    .prepare(`
      SELECT
        c.id AS campaign_id,
        c.title,
        c.status,
        c.billing_model,
        SUM(CASE WHEN e.event_type = 'web_ad_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN e.event_type = 'web_ad_click' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN e.event_type IN ('web_lead', 'web_signup', 'web_purchase', 'web_conversion_validated') AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS conversions,
        COALESCE(SUM(CASE WHEN e.quality_status = 'green' THEN e.cost_minor ELSE 0 END), 0) AS spend_minor
      FROM web_campaigns c
      LEFT JOIN web_ad_events e ON e.web_campaign_id = c.id AND e.created_at >= ? AND e.is_preview = 0
      WHERE ${params.isAdmin ? "c.status = 'active'" : "c.status = 'active' AND (c.advertiser_user_id = ? OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))"}
      GROUP BY c.id, c.title, c.status, c.billing_model
      LIMIT 25
    `)
    .all(...(params.isAdmin ? [sinceIso] : [sinceIso, params.userId, params.userId])) as Array<Record<string, unknown>>;

  const underperformingCampaigns = underperformingRaw
    .map((r) => {
      const imps = Number(r.impressions || 0);
      const clicks = Number(r.clicks || 0);
      const convs = Number(r.conversions || 0);
      const spend = Number(r.spend_minor || 0);
      const ctr = imps > 0 ? Number(((clicks / imps) * 100).toFixed(2)) : 0;
      const issues: string[] = [];
      if (imps >= 200 && ctr < 0.5) issues.push(`CTR faible (${ctr}% < 0,5%)`);
      if (clicks >= 25 && convs === 0) issues.push(`${clicks} clics sans conversion enregistrée`);
      if (spend >= 10000 && convs === 0) issues.push('Dépense engagée sans conversion confirmée');
      return {
        campaignId: String(r.campaign_id),
        title: String(r.title),
        billingModel: String(r.billing_model),
        impressions: imps,
        clicks,
        conversions: convs,
        spendMinor: spend,
        ctrPct: ctr,
        issues,
      };
    })
    .filter((c) => c.issues.length > 0);

  return {
    periodDays: days,
    publishers: bySiteRaw.map((r) => {
      const imps = Number(r.impressions || 0);
      const clicks = Number(r.clicks || 0);
      const convs = Number(r.conversions || 0);
      const spend = Number(r.spend_minor || 0);
      const blocked = Number(r.blocked || 0);
      return {
        websiteId: String(r.website_id),
        domain: String(r.domain),
        siteName: String(r.site_name),
        category: String(r.category || ''),
        qualityScore: Number(r.quality_score || 75),
        impressions: imps,
        viewabilityPct: imps > 0 ? Math.round((Number(r.viewable || 0) / imps) * 100) : 0,
        clicks,
        ctrPct: imps > 0 ? Number(((clicks / imps) * 100).toFixed(2)) : 0,
        conversions: convs,
        spendMinor: spend,
        cpaMinor: convs > 0 ? Math.round(spend / convs) : null,
        invalidTrafficPct: imps + blocked > 0 ? Number(((blocked / (imps + blocked)) * 100).toFixed(1)) : 0,
      };
    }),
    placements: byPlacementRaw.map((r) => {
      const imps = Number(r.impressions || 0);
      const clicks = Number(r.clicks || 0);
      const convs = Number(r.conversions || 0);
      const spend = Number(r.spend_minor || 0);
      return {
        placementId: String(r.placement_id),
        name: String(r.placement_name),
        format: String(r.format),
        domain: String(r.domain),
        impressions: imps,
        clicks,
        ctrPct: imps > 0 ? Number(((clicks / imps) * 100).toFixed(2)) : 0,
        conversions: convs,
        spendMinor: spend,
        cpaMinor: convs > 0 ? Math.round(spend / convs) : null,
      };
    }),
    underperformingCampaigns,
  };
}

// =============================================================================
// 3. LANDING PAGE INTELLIGENCE — Pre-Launch SSRF-Safe Conversion Diagnostic
// =============================================================================
export interface LandingPageIssue {
  category: 'speed' | 'technical' | 'mobile' | 'seo' | 'conversion' | 'coherence';
  severity: 'low' | 'medium' | 'high';
  title: string;
  recommendation: string;
}

function isPrivateOrReservedIp(ipRaw: string): boolean {
  const ip = String(ipRaw || '').trim().toLowerCase();
  if (!ip) return true;
  if (ip.startsWith('::ffff:')) {
    const tail = ip.slice(7);
    if (net.isIPv4(tail)) return isPrivateOrReservedIp(tail);
    const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(tail);
    if (hexMatch) {
      const hi = parseInt(hexMatch[1], 16);
      const lo = parseInt(hexMatch[2], 16);
      const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
      return isPrivateOrReservedIp(ipv4);
    }
    return true;
  }
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map((n) => Number(n));
    if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
    const [a, b] = parts;
    if (a === 0) return true;
    if (a === 10) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true;
    if (a === 192 && b === 168) return true;
    if (a === 198 && (b === 18 || b === 19)) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const norm = ip.split('%')[0];
    if (norm === '::' || norm === '::1') return true;
    if (norm.startsWith('fc') || norm.startsWith('fd')) return true;
    if (/^fe[89ab]/i.test(norm)) return true;
    if (norm.startsWith('ff')) return true;
    return false;
  }
  return true;
}

export async function analyzeLandingPagePreLaunch(params: {
  url: string;
  adHeadline?: string;
  adBody?: string;
  ctaText?: string;
}) {
  const rawUrl = String(params.url || '').trim();
  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`);
  } catch {
    throw new Error('URL de destination invalide.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('Seuls les liens HTTP/HTTPS publics sont analysés.');
  }
  const host = normalizeDomain(parsed.toString());
  if (!host || !isSafePublicDomain(host)) {
    throw new Error('Domaine non public ou refusé par la protection réseau.');
  }
  if (net.isIP(parsed.hostname) && isPrivateOrReservedIp(parsed.hostname)) {
    throw new Error('Domaine non public ou refusé par la protection réseau.');
  }
  let dnsResolved = false;
  try {
    const resolved = await dns.lookup(parsed.hostname, { all: true });
    if (resolved.some((entry) => isPrivateOrReservedIp(entry.address))) {
      throw new Error('Domaine non public ou refusé par la protection réseau.');
    }
    dnsResolved = resolved.length > 0;
  } catch (dnsErr: unknown) {
    if (
      dnsErr instanceof Error &&
      dnsErr.message.includes('Domaine non public')
    ) {
      throw dnsErr;
    }
    dnsResolved = false;
  }

  const issues: LandingPageIssue[] = [];
  const checks: Array<{ key: string; label: string; ok: boolean; detail: string }> = [];
  let httpStatus = 0;
  let ttfbMs = 0;
  let score = 100;
  let fetchOk = false;

  const isHttps = parsed.protocol === 'https:';
  checks.push({
    key: 'https',
    label: 'Connexion sécurisée HTTPS',
    ok: isHttps,
    detail: isHttps ? 'Protocole HTTPS actif' : 'Passage en HTTPS fortement recommandé pour la confiance.',
  });
  if (!isHttps) {
    score -= 10;
    issues.push({
      category: 'technical',
      severity: 'medium',
      title: 'Page non sécurisée (HTTP)',
      recommendation: 'Activez HTTPS pour éviter les alertes navigateur et rassurer vos visiteurs.',
    });
  }

  let html = '';
  const t0 = Date.now();
  if (!dnsResolved) {
    score -= 40;
    issues.push({
      category: 'technical',
      severity: 'high',
      title: 'Page inaccessible',
      recommendation: 'Domaine introuvable via DNS. Vérifiez le lien avant lancement.',
    });
  } else {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(parsed.toString(), {
        signal: controller.signal,
        redirect: 'manual',
        headers: { 'User-Agent': 'WhatsAds-LandingPageIntel/1.0 (+https://whatsads.com)' },
      });
      ttfbMs = Date.now() - t0;
      httpStatus = res.status;
      clearTimeout(timer);

      if (httpStatus >= 400) {
        score -= 45;
        issues.push({
          category: 'technical',
          severity: 'high',
          title: `Erreur HTTP ${httpStatus}`,
          recommendation: 'Corrigez la page cible avant de lancer la campagne pour éviter tout gaspillage de budget.',
        });
      } else if (httpStatus >= 200 && httpStatus < 400) {
        fetchOk = true;
        if (httpStatus >= 200 && httpStatus < 300) {
          html = (await res.text()).slice(0, 160_000);
        }
      }
    } catch (err) {
      ttfbMs = Date.now() - t0;
      score -= 40;
      issues.push({
        category: 'technical',
        severity: 'high',
        title: 'Page inaccessible',
        recommendation: `Impossible de joindre cette URL (${err instanceof Error ? err.message.slice(0, 80) : 'délai dépassé'}). Vérifiez le lien avant lancement.`,
      });
    }
  }

  checks.push({
    key: 'speed',
    label: 'Vitesse serveur (TTFB)',
    ok: ttfbMs > 0 && ttfbMs <= 2000,
    detail: ttfbMs > 0 ? `${ttfbMs} ms` : 'Non mesuré',
  });
  if (ttfbMs > 2500) {
    score -= 18;
    issues.push({
      category: 'speed',
      severity: 'high',
      title: `Réponse lente (${ttfbMs} ms)`,
      recommendation: 'Allégez les images et activez le cache page pour éviter les départs sur réseau mobile.',
    });
  } else if (ttfbMs > 1400) {
    score -= 8;
    issues.push({
      category: 'speed',
      severity: 'medium',
      title: `Vitesse améliorable (${ttfbMs} ms)`,
      recommendation: 'Compressez les visuels principaux pour viser moins de 1,4 s de réponse.',
    });
  }

  let coherenceScorePct: number | null = null;
  let formFieldsCount = 0;

  if (html) {
    const lower = html.toLowerCase();
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
    const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';
    const hasMetaDesc = /name=["']description["'][^>]*content=["'][^"']{15,}["']/i.test(html);
    const hasViewport = /name=["']viewport["']/i.test(lower);
    const hasH1 = /<h1[\s>]/i.test(lower);
    const hasCta =
      /(wa\.me|api\.whatsapp\.com|commander|acheter|réserver|reserver|contacter|devis|s['’]inscrire|démarrer|demarrer|découvrir|decouvrir|tel:)/i.test(
        lower
      );
    formFieldsCount = (lower.match(/<(input|select|textarea)\b(?![^>]*type=["']?(hidden|submit|button)["']?)/gi) || []).length;

    checks.push({
      key: 'mobile',
      label: 'Adaptation mobile (viewport)',
      ok: hasViewport,
      detail: hasViewport ? 'Balise viewport détectée' : 'Balise viewport absente',
    });
    if (!hasViewport) {
      score -= 15;
      issues.push({
        category: 'mobile',
        severity: 'high',
        title: 'Affichage mobile non déclaré',
        recommendation: 'Ajoutez la balise meta viewport pour que vos visiteurs smartphone puissent lire et cliquer facilement.',
      });
    }

    checks.push({
      key: 'seo',
      label: 'Balises SEO essentielles (title, meta, H1)',
      ok: Boolean(pageTitle) && hasMetaDesc && hasH1,
      detail: `${pageTitle ? 'title OK' : 'title absent'} · ${hasMetaDesc ? 'meta OK' : 'meta absente'} · ${hasH1 ? 'H1 OK' : 'H1 absent'}`,
    });
    if (!pageTitle || !hasMetaDesc) {
      score -= 8;
      issues.push({
        category: 'seo',
        severity: 'low',
        title: 'Métadonnées SEO incomplètes',
        recommendation: 'Complétez le titre et la description dans Genuis SEO pour capter aussi du trafic Google gratuit.',
      });
    }

    checks.push({
      key: 'cta',
      label: 'Appel à l’action clair (CTA / WhatsApp)',
      ok: hasCta,
      detail: hasCta ? 'Action visible détectée' : 'Aucun appel à l’action clair repéré',
    });
    if (!hasCta) {
      score -= 12;
      issues.push({
        category: 'conversion',
        severity: 'medium',
        title: 'Appel à l’action peu visible',
        recommendation: 'Ajoutez un bouton clair (« Commander », « Devis » ou bouton WhatsApp direct) dès le premier écran.',
      });
    }

    checks.push({
      key: 'form',
      label: 'Simplicité du formulaire',
      ok: formFieldsCount <= 6,
      detail: formFieldsCount > 0 ? `${formFieldsCount} champ(s) détecté(s)` : 'Aucun formulaire lourd',
    });
    if (formFieldsCount > 6) {
      score -= 10;
      issues.push({
        category: 'conversion',
        severity: 'medium',
        title: `Formulaire complexe (${formFieldsCount} champs)`,
        recommendation: 'Limitez à 3–5 champs essentiels (Nom, Téléphone/WhatsApp, Besoin) pour augmenter les conversions.',
      });
    }

    // Ad-to-page message coherence (simple token overlap, no LLM call needed)
    const adBlob = `${params.adHeadline || ''} ${params.adBody || ''}`
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
    const adTokens = Array.from(
      new Set(
        adBlob
          .split(/[^a-z0-9]+/)
          .filter((t) => t.length >= 4 && !['pour', 'avec', 'votre', 'notre', 'plus', 'dans', 'vous', 'nous', 'cette', 'sont', 'sans'].includes(t))
      )
    ).slice(0, 12);

    if (adTokens.length >= 2) {
      const pageNorm = html
        .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/gi, ' ')
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      const matched = adTokens.filter((tok) => pageNorm.includes(tok));
      coherenceScorePct = Math.round((matched.length / adTokens.length) * 100);
      checks.push({
        key: 'coherence',
        label: 'Cohérence annonce ↔ page',
        ok: coherenceScorePct >= 35,
        detail: `${coherenceScorePct}% des mots-clés clés retrouvés sur la page`,
      });
      if (coherenceScorePct < 35) {
        score -= 12;
        issues.push({
          category: 'coherence',
          severity: 'medium',
          title: 'Faible cohérence entre l’annonce et la page',
          recommendation:
            'Reprenez le titre et la promesse exacte de votre publicité dans le haut de votre page pour rassurer les visiteurs.',
        });
      }
    }
  }

  score = Math.max(0, Math.min(100, Math.round(score)));
  const readyToLaunch = fetchOk && score >= 60 && httpStatus >= 200 && httpStatus < 400;

  return {
    url: parsed.toString(),
    domain: host,
    fetchSucceeded: fetchOk,
    httpStatus,
    ttfbMs,
    score,
    coherenceScorePct,
    formFieldsCount,
    readyToLaunch,
    verdict:
      score >= 80
        ? 'Excellente page de destination — prête à convertir.'
        : score >= 60
          ? 'Correcte, quelques améliorations rapides augmenteront vos conversions.'
          : 'Risque élevé de perte de budget — corrigez les alertes critiques avant de lancer.',
    checks,
    issues,
  };
}

// =============================================================================
// 4. WHATSAPP/WEB AI INTELLIGENCE — Deterministic Analytical Diagnostics (8 Q&A)
// =============================================================================
export function buildAiIntelligenceDiagnostics(params: {
  userId: string;
  isAdmin: boolean;
  role: string;
  days?: number;
  precomputed?: {
    traffic?: ReturnType<typeof getTrafficIntelligenceSummary>;
    revenue?: ReturnType<typeof getUnifiedRevenueIntelligence>;
    matrix?: ReturnType<typeof getAdvertiserComparisonMatrix>;
  };
}) {
  const db = getDb();
  const days = Math.max(7, Math.min(90, Math.round(Number(params.days || 30))));
  const midIso = new Date(Date.now() - Math.floor(days / 2) * 86_400_000).toISOString();
  const startIso = new Date(Date.now() - days * 86_400_000).toISOString();
  const isPub = params.role === 'publisher' || params.role === 'creator' || params.role === 'influencer';

  const revCurrent =
    params.precomputed?.revenue ?? getUnifiedRevenueIntelligence({ ...params, days });
  const matrix =
    params.precomputed?.matrix ??
    getAdvertiserComparisonMatrix({ userId: params.userId, isAdmin: params.isAdmin, days });
  const traffic =
    params.precomputed?.traffic ?? getTrafficIntelligenceSummary({ ...params, days });
  const currency = revCurrent.currency || 'XOF';

  // Compare first half vs second half of period for "Why did revenue drop?"
  const revWhere = params.isAdmin
    ? 'e.is_preview = 0 AND e.created_at >= ?'
    : isPub
      ? 'e.is_preview = 0 AND e.created_at >= ? AND w.publisher_user_id = ?'
      : 'e.is_preview = 0 AND e.created_at >= ? AND (c.advertiser_user_id = ? OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))';
  const revArgs: string[] = params.isAdmin
    ? [startIso]
    : isPub
      ? [startIso, params.userId]
      : [startIso, params.userId, params.userId];
  const valCol = isPub ? 'e.publisher_earning_minor' : 'e.cost_minor';

  const splitRow = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN e.created_at < ? AND e.quality_status = 'green' THEN ${valCol} ELSE 0 END), 0) AS prev_rev,
        COALESCE(SUM(CASE WHEN e.created_at >= ? AND e.quality_status = 'green' THEN ${valCol} ELSE 0 END), 0) AS curr_rev,
        SUM(CASE WHEN e.created_at < ? AND e.event_type = 'web_ad_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS prev_imps,
        SUM(CASE WHEN e.created_at >= ? AND e.event_type = 'web_ad_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS curr_imps,
        SUM(CASE WHEN e.created_at < ? AND e.event_type = 'web_ad_click' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS prev_clicks,
        SUM(CASE WHEN e.created_at >= ? AND e.event_type = 'web_ad_click' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS curr_clicks
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${revWhere}
    `)
    .get(midIso, midIso, midIso, midIso, midIso, midIso, ...revArgs) as Record<string, unknown>;

  const prevRev = Number(splitRow?.prev_rev || 0);
  const currRev = Number(splitRow?.curr_rev || 0);
  const prevImps = Number(splitRow?.prev_imps || 0);
  const currImps = Number(splitRow?.curr_imps || 0);
  const prevClicks = Number(splitRow?.prev_clicks || 0);
  const currClicks = Number(splitRow?.curr_clicks || 0);
  const revDeltaPct = prevRev > 0 ? Number((((currRev - prevRev) / prevRev) * 100).toFixed(1)) : 0;
  const impDeltaPct = prevImps > 0 ? Number((((currImps - prevImps) / prevImps) * 100).toFixed(1)) : 0;

  // Winning A/B creative variants
  const abRows = db
    .prepare(`
      SELECT v.campaign_id, c.title AS campaign_title, v.variant_label, v.headline,
             v.impressions_count, v.clicks_count, v.conversions_count, v.is_winner
      FROM campaign_ab_variants v
      INNER JOIN campaigns c ON c.id = v.campaign_id
      WHERE ${params.isAdmin ? '1=1' : '(c.advertiser_user_id = ? OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))'}
      ORDER BY v.is_winner DESC, v.conversions_count DESC, v.clicks_count DESC
      LIMIT 6
    `)
    .all(...(params.isAdmin ? [] : [params.userId, params.userId])) as Array<Record<string, unknown>>;

  const bestPlacement = matrix.placements[0] || null;
  const bestPublisher = matrix.publishers[0] || null;
  const bestCreative = abRows[0] || null;

  const impressionsVsRevenueDiagnostic =
    currImps > prevImps && currRev <= prevRev
      ? `Vos impressions progressent (+${impDeltaPct}%) mais pas vos revenus : vérifiez le taux de visibilité, la part de trafic filtré (${traffic.qualityBreakdown.blocked} bloqués), la répartition par pays ou l’attractivité du bouton d’action sur les campagnes CPC/CPA.`
      : currImps === 0
        ? 'Pas encore assez d’impressions récentes pour établir une divergence entre volume et revenus.'
        : 'Évolution cohérente entre le volume d’impressions et les revenus mesurés.';

  return {
    generatedAt: new Date().toISOString(),
    periodDays: days,
    sourceMetrics: {
      revenueTrend: {
        previousPeriodMinor: prevRev,
        currentPeriodMinor: currRev,
        deltaPct: revDeltaPct,
        previousImpressions: prevImps,
        currentImpressions: currImps,
        previousClicks: prevClicks,
        currentClicks: currClicks,
      },
      impressionsVsRevenue: impressionsVsRevenueDiagnostic,
      topPlacements: matrix.placements.slice(0, 5),
      topPublishers: matrix.publishers.slice(0, 5),
      underperformingCampaigns: matrix.underperformingCampaigns.slice(0, 5),
      winningCreatives: abRows.map((r) => ({
        campaignId: String(r.campaign_id),
        campaignTitle: String(r.campaign_title),
        variantLabel: String(r.variant_label),
        headline: String(r.headline),
        impressions: Number(r.impressions_count || 0),
        clicks: Number(r.clicks_count || 0),
        conversions: Number(r.conversions_count || 0),
        isWinner: Number(r.is_winner || 0) === 1,
      })),
      recommendedFormats: [
        { format: 'native', label: 'Natif In-Feed', reason: 'Meilleur équilibre lisibilité mobile et taux de clic sans casser la mise en page.' },
        { format: 'banner', label: 'Bannière Zero-CLS', reason: 'Idéale sous l’en-tête pour la visibilité CPM sans décaler le contenu.' },
        { format: 'local_offer', label: 'Offre Commerce Local', reason: 'Pertinente en barre latérale pour convertir des lecteurs proches.' },
      ],
    },
    answers: [
      {
        id: 'revenue_drop',
        question: 'Pourquoi mes revenus publicitaires ont-ils évolué ?',
        answer:
          prevRev === 0 && currRev === 0
            ? 'Aucun revenu facturable enregistré sur la période. Vérifiez que vos emplacements sont actifs et que vos campagnes sont en ligne.'
            : `Variation de ${revDeltaPct >= 0 ? '+' : ''}${revDeltaPct}% (${prevRev.toLocaleString('fr-FR')} → ${currRev.toLocaleString('fr-FR')} ${currency}) avec ${currImps.toLocaleString('fr-FR')} impressions et ${currClicks.toLocaleString('fr-FR')} clics valides. Qualité du trafic : ${traffic.qualityScorePct}%.`,
      },
      {
        id: 'top_placements',
        question: 'Quels emplacements sont les plus performants ?',
        answer: bestPlacement
          ? `Meilleur emplacement : « ${bestPlacement.name} » (${bestPlacement.format} sur ${bestPlacement.domain}) — ${bestPlacement.clicks} clics, CTR ${bestPlacement.ctrPct}%, ${bestPlacement.conversions} conversion(s).`
          : 'Pas encore de données d’emplacements suffisantes sur cette période.',
      },
      {
        id: 'top_publishers',
        question: 'Quels éditeurs génèrent les meilleures conversions ?',
        answer: bestPublisher
          ? `Meilleur éditeur : ${bestPublisher.domain} (qualité ${bestPublisher.qualityScore}/100) — ${bestPublisher.conversions} conversion(s), ${bestPublisher.clicks} clics, visibilité ${bestPublisher.viewabilityPct}%.`
          : 'Aucune donnée de conversion éditeur enregistrée sur cette période.',
      },
      {
        id: 'optimize_campaigns',
        question: 'Quelles campagnes doivent être optimisées ?',
        answer:
          matrix.underperformingCampaigns.length > 0
            ? `${matrix.underperformingCampaigns.length} campagne(s) à optimiser : ${matrix.underperformingCampaigns.slice(0, 2).map((c) => `« ${c.title} » (${c.issues.join(', ')})`).join(' ; ')}.`
            : 'Aucune campagne active en sous-performance critique détectée sur la période.',
      },
      {
        id: 'best_creative',
        question: 'Quelle création publicitaire fonctionne le mieux ?',
        answer: bestCreative
          ? `Variante leader : ${String(bestCreative.variant_label)} (« ${String(bestCreative.headline)} ») sur ${String(bestCreative.campaign_title)} avec ${Number(bestCreative.conversions_count || 0)} conversion(s) et ${Number(bestCreative.clicks_count || 0)} clic(s).`
          : 'Aucun test A/B actif pour comparer plusieurs créations.',
      },
      {
        id: 'best_formats',
        question: 'Quels formats sont les plus adaptés à mon site ?',
        answer:
          'Priorisez le Natif In-Feed dans les articles longs, la Bannière Zero-CLS sous le menu et l’Offre Locale en barre latérale pour préserver la lecture mobile.',
      },
      {
        id: 'improve_conversion',
        question: 'Comment améliorer mon taux de conversion ?',
        answer: `Taux de conversion actuel : ${revCurrent.ratios.conversionRatePct}%. Lancez le diagnostic Landing Page Intelligence avant chaque campagne (objectif : vitesse < 1,5 s, bouton WhatsApp/CTA visible, formulaire <= 5 champs et cohérence exacte avec le titre de l’annonce).`,
      },
      {
        id: 'impressions_vs_revenue',
        question: 'Pourquoi mes impressions augmentent-elles sans que mes revenus progressent ?',
        answer: impressionsVsRevenueDiagnostic,
      },
    ],
  };
}

// =============================================================================
// 5. GENUIS GROWTH HUB — Cross-Cutting Orchestrator (Zero New Tables!)
// =============================================================================
export interface GrowthHubOpportunity {
  id: string;
  pillar: 'seo' | 'ads' | 'traffic' | 'conversion';
  priority: 'high' | 'medium' | 'low';
  impactScore: number; // 1-100
  effort: 'rapide' | 'moyen' | 'avancé';
  title: string;
  detail: string;
  source: 'Genuis SEO' | 'WhatsAds Budget Guard' | 'Smart Ad Placement' | 'Traffic Intelligence' | 'Genuis AI';
  estimatedGainLabel: string;
  actionType: 'open_seo' | 'pause_campaign' | 'review_placement' | 'optimize_landing' | 'boost_campaign';
  targetId?: string | null;
  status: 'open' | 'done' | 'dismissed';
}

export function getGrowthHubOverview(params: {
  userId: string;
  isAdmin: boolean;
  role: string;
}) {
  const assets = listCanonicalAssets({
    ownerUserId: params.isAdmin ? undefined : params.userId,
    includePlatformSelf: params.isAdmin,
    limit: 50,
  });
  const traffic = getTrafficIntelligenceSummary({ ...params, days: 30 });
  const revenue = getUnifiedRevenueIntelligence({ ...params, days: 30 });
  const matrix = getAdvertiserComparisonMatrix({ userId: params.userId, isAdmin: params.isAdmin, days: 30 });
  const diagnostics = buildAiIntelligenceDiagnostics({
    ...params,
    days: 30,
    precomputed: { traffic, revenue, matrix },
  });
  const budgetAlerts = listBudgetGuardAlerts({ advertiserUserId: params.userId, isAdmin: params.isAdmin })
    .filter((a) => a.status === 'open');
  const placementSuggestions = listPlacementSuggestions(params.userId, undefined, params.isAdmin)
    .filter((s) => s.status === 'proposed');

  // Read completed/dismissed Growth Hub actions stored safely in canonical_assets.metadata_json
  const completedTaskMap: Record<string, { status: 'done' | 'dismissed'; updatedAt: string; note?: string }> = {};
  let scoredAssetsCount = 0;
  let seoScoreSum = 0;

  for (const a of assets) {
    const meta = a.metadata || {};
    const gh = meta.growthHubActions;
    if (gh && typeof gh === 'object' && !Array.isArray(gh)) {
      for (const [k, v] of Object.entries(gh as Record<string, { status?: string; updatedAt?: string; note?: string }>)) {
        if (v && (v.status === 'done' || v.status === 'dismissed')) {
          completedTaskMap[k] = {
            status: v.status,
            updatedAt: String(v.updatedAt || ''),
            note: v.note ? String(v.note) : undefined,
          };
        }
      }
    }
    const snap = extractSeoSnapshot(meta);
    if (snap?.overallScore != null) {
      seoScoreSum += snap.overallScore;
      scoredAssetsCount += 1;
    }
  }

  const seoPillarScore = scoredAssetsCount > 0 ? Math.round(seoScoreSum / scoredAssetsCount) : 50;
  const adsPenalty = Math.min(40, diagnostics.sourceMetrics.underperformingCampaigns.length * 15 + budgetAlerts.length * 10);
  const adsPillarScore = Math.max(25, Math.min(100, 85 - adsPenalty + (revenue.ratios.ctrPct >= 1.5 ? 10 : 0)));
  const trafficPillarScore = Math.max(0, Math.min(100, traffic.qualityScorePct));
  const convPillarScore = Math.max(
    30,
    Math.min(
      100,
      55 +
        (revenue.counts.confirmedOrders > 0 || revenue.counts.webConversions > 0 ? 25 : 0) +
        (revenue.states.confirmedMinor > revenue.states.invalidatedMinor ? 15 : 0)
    )
  );
  const overallGrowthScore = Math.round(
    seoPillarScore * 0.25 + adsPillarScore * 0.25 + trafficPillarScore * 0.25 + convPillarScore * 0.25
  );

  const opportunities: GrowthHubOpportunity[] = [];

  for (const alert of budgetAlerts.slice(0, 4)) {
    const id = `guard_${alert.id}`;
    opportunities.push({
      id,
      pillar: 'conversion',
      priority: alert.severity === 'high' ? 'high' : 'medium',
      impactScore: alert.severity === 'high' ? 95 : 75,
      effort: 'rapide',
      title: `Protéger le budget : ${alert.campaignTitle || 'Campagne Web'}`,
      detail: alert.detail,
      source: 'WhatsAds Budget Guard',
      estimatedGainLabel: 'Économie budget immédiate',
      actionType: 'pause_campaign',
      targetId: alert.id,
      status: completedTaskMap[id]?.status || 'open',
    });
  }

  for (const sug of placementSuggestions.slice(0, 4)) {
    const id = `place_${sug.id}`;
    opportunities.push({
      id,
      pillar: 'ads',
      priority: 'medium',
      impactScore: 78,
      effort: 'rapide',
      title: `Activer l’emplacement « ${sug.suggestedName} »`,
      detail: `${sug.siteDomain || 'Votre site'} · Format ${sug.suggestedFormat} (${sug.width}×${sug.height}). ${sug.rationale}`,
      source: 'Smart Ad Placement',
      estimatedGainLabel: 'Gain potentiel revenus +12 % à +25 %',
      actionType: 'review_placement',
      targetId: sug.id,
      status: completedTaskMap[id]?.status || 'open',
    });
  }

  for (const a of assets.slice(0, 6)) {
    const snap = a.seoSnapshot;
    if (!snap || snap.overallScore === null) {
      const id = `seo_audit_${a.canonicalSiteId}`;
      opportunities.push({
        id,
        pillar: 'seo',
        priority: 'medium',
        impactScore: 72,
        effort: 'rapide',
        title: `Lancer l’audit SEO de « ${a.label} »`,
        detail: `${a.domain || a.url} est synchronisé dans le registre canonique mais attend son premier audit Genuis SEO.`,
        source: 'Genuis SEO',
        estimatedGainLabel: 'Visibilité Google & Indexation accélérée',
        actionType: 'open_seo',
        targetId: a.canonicalSiteId,
        status: completedTaskMap[id]?.status || 'open',
      });
    } else if (snap.overallScore < 75) {
      const id = `seo_fix_${a.canonicalSiteId}`;
      opportunities.push({
        id,
        pillar: 'seo',
        priority: snap.overallScore < 55 ? 'high' : 'medium',
        impactScore: Math.max(60, 100 - snap.overallScore),
        effort: 'moyen',
        title: `Améliorer le score SEO de « ${a.label} » (${snap.overallScore}/100)`,
        detail: snap.lastIssueSummary || `${snap.issuesCount} point(s) technique(s) à corriger avant d’amplifier en publicité.`,
        source: 'Genuis SEO',
        estimatedGainLabel: 'Trafic organique gratuit en hausse',
        actionType: 'open_seo',
        targetId: a.canonicalSiteId,
        status: completedTaskMap[id]?.status || 'open',
      });
    }
  }

  if (traffic.aiEngineVisits === 0) {
    const id = 'ai_radar_citation';
    opportunities.push({
      id,
      pillar: 'traffic',
      priority: 'low',
      impactScore: 68,
      effort: 'moyen',
      title: 'Préparer vos pages pour les moteurs IA (ChatGPT, Perplexity, Gemini)',
      detail: 'Aucune visite issue des moteurs IA détectée sur 30j. Ajoutez une FAQ claire, des prix transparents et des titres explicites.',
      source: 'Traffic Intelligence',
      estimatedGainLabel: 'Nouveau canal d’acquisition gratuit',
      actionType: 'optimize_landing',
      targetId: null,
      status: completedTaskMap[id]?.status || 'open',
    });
  }

  for (const camp of diagnostics.sourceMetrics.underperformingCampaigns.slice(0, 3)) {
    const id = `camp_opt_${camp.campaignId}`;
    opportunities.push({
      id,
      pillar: 'conversion',
      priority: 'high',
      impactScore: 86,
      effort: 'rapide',
      title: `Optimiser « ${camp.title} »`,
      detail: camp.issues.join(' · '),
      source: 'Genuis AI',
      estimatedGainLabel: 'Meilleur CPA & retour sur dépense',
      actionType: 'optimize_landing',
      targetId: camp.campaignId,
      status: completedTaskMap[id]?.status || 'open',
    });
  }

  opportunities.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'open' ? -1 : 1;
    return b.impactScore - a.impactScore;
  });

  const openCount = opportunities.filter((o) => o.status === 'open').length;
  const doneCount = Object.values(completedTaskMap).filter((v) => v.status === 'done').length;

  return {
    overallGrowthScore,
    pillars: {
      seo: { label: 'Visibilité SEO', score: seoPillarScore, source: 'Genuis SEO' },
      ads: { label: 'Efficacité Pub', score: adsPillarScore, source: 'WhatsAds' },
      traffic: { label: 'Qualité Trafic', score: trafficPillarScore, source: 'Traffic Intelligence' },
      conversion: { label: 'Rentabilité & Conversions', score: convPillarScore, source: 'Revenue Intelligence' },
    },
    impactSummary: {
      confirmedRevenueMinor: revenue.states.confirmedMinor,
      pendingRevenueMinor: revenue.states.pendingMinor,
      estimatedPipelineMinor: revenue.states.estimatedMinor,
      protectedBudgetMinor: revenue.adSpend
        ? revenue.adSpend.protectedInvalidatedMinor
        : revenue.states.invalidatedMinor,
      aiEngineVisits30d: traffic.aiEngineVisits,
      openOpportunities: openCount,
      completedActions: doneCount,
    },
    opportunities,
    trafficSummary: traffic,
    revenueSummary: revenue,
    aiDiagnostics: diagnostics,
    recentCompletedActions: Object.entries(completedTaskMap)
      .sort((a, b) => b[1].updatedAt.localeCompare(a[1].updatedAt))
      .slice(0, 10)
      .map(([taskId, v]) => ({ taskId, ...v })),
  };
}

export function recordGrowthHubTaskAction(params: {
  userId: string;
  isAdmin: boolean;
  taskId: string;
  status: 'done' | 'dismissed';
  note?: string;
}) {
  const db = getDb();
  const cleanTaskId = String(params.taskId || '').trim().slice(0, 80);
  if (!cleanTaskId) throw new Error('Identifiant de tâche requis.');

  // Store inside the user's primary canonical_asset metadata (or self-platform asset for admin)
  const assetRow = db
    .prepare(
      params.isAdmin
        ? 'SELECT id, metadata_json FROM canonical_assets WHERE owner_user_id = ? OR is_self_platform = 1 ORDER BY is_self_platform ASC, updated_at DESC LIMIT 1'
        : 'SELECT id, metadata_json FROM canonical_assets WHERE owner_user_id = ? ORDER BY updated_at DESC LIMIT 1'
    )
    .get(params.userId) as { id: string; metadata_json: string } | undefined;

  if (!assetRow) {
    return { ok: true, taskId: cleanTaskId, status: params.status, persisted: false };
  }

  let meta: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(assetRow.metadata_json || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) meta = parsed;
  } catch {
    meta = {};
  }

  const existingActions =
    meta.growthHubActions && typeof meta.growthHubActions === 'object' && !Array.isArray(meta.growthHubActions)
      ? (meta.growthHubActions as Record<string, unknown>)
      : {};
  const ts = new Date().toISOString();
  existingActions[cleanTaskId] = {
    status: params.status,
    updatedAt: ts,
    note: params.note ? String(params.note).trim().slice(0, 180) : undefined,
  };

  // Cap stored action entries to prevent unbounded JSON growth
  const keys = Object.keys(existingActions);
  if (keys.length > 60) {
    for (const k of keys.slice(0, keys.length - 60)) {
      delete existingActions[k];
    }
  }

  meta.growthHubActions = existingActions;
  db.prepare('UPDATE canonical_assets SET metadata_json = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(meta),
    ts,
    assetRow.id
  );
  schedulePostgresTablesSync(['canonical_assets'], 600);
  return { ok: true, taskId: cleanTaskId, status: params.status, persisted: true, updatedAt: ts };
}
