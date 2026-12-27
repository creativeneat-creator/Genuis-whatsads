import { randomUUID } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import {
  getRollupTotals,
  listCanonicalAssets,
} from '../asset-registry/assetRegistry.service.ts';
import {
  assertSafePublicDomain,
  createWebPlacement,
  isSafePublicDomain,
  normalizeDomain,
  type WebAdFormat,
  type WebPlacementRecord,
} from './webAds.service.ts';

export interface RevenuePolicyWeights {
  trafficValidity: number;
  engagement: number;
  visibility: number;
  regularity: number;
  audienceRelevance: number;
  adPerformance: number;
  compliance: number;
  technicalReliability: number;
}

export const DEFAULT_REVENUE_WEIGHTS: RevenuePolicyWeights = {
  trafficValidity: 25,
  engagement: 15,
  visibility: 15,
  regularity: 10,
  audienceRelevance: 10,
  adPerformance: 10,
  compliance: 10,
  technicalReliability: 5,
};

export interface RevenuePolicyRecord {
  id: string;
  versionLabel: string;
  weights: RevenuePolicyWeights;
  minShareBps: number;
  maxShareBps: number;
  minSampleEvents: number;
  mode: 'shadow' | 'active';
  approvedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AdaptiveSiteSimulation {
  websiteId: string;
  domain: string;
  siteName: string;
  countryCode: string;
  verificationStatus: string;
  totalEvents: number;
  validEvents: number;
  blockedEvents: number;
  viewableEvents: number;
  clickEvents: number;
  confidencePct: number;
  qualityScore: number;
  beforeBps: number;
  afterBps: number;
  deltaBps: number;
  smallSampleSmoothed: boolean;
  breakdown: RevenuePolicyWeights;
  explanation: string;
}

export interface SmartMatchItem {
  webCampaignId: string;
  campaignTitle: string;
  billingModel: string;
  dealKind: string;
  placementId: string;
  placementKey: string;
  placementName: string;
  placementFormat: string;
  websiteId: string;
  siteDomain: string;
  siteName: string;
  siteCategory: string;
  siteCountry: string;
  score: number;
  fairnessBoosted: boolean;
  reasons: string[];
}

export interface PlacementSuggestionRecord {
  id: string;
  websiteId: string;
  siteDomain?: string;
  siteName?: string;
  publisherUserId: string;
  suggestedName: string;
  suggestedFormat: WebAdFormat;
  width: number;
  height: number;
  domZone: string;
  uxRiskLevel: 'low' | 'medium' | 'high';
  rationale: string;
  status: 'proposed' | 'accepted' | 'rejected';
  createdPlacementId: string | null;
  createdAt: string;
  decidedAt: string | null;
}

export interface AdSeoGuardAlertRecord {
  id: string;
  webCampaignId: string;
  campaignTitle?: string;
  campaignStatus?: string;
  advertiserUserId?: string;
  canonicalAssetId: string | null;
  destinationUrl: string;
  issueType: string;
  severity: 'low' | 'medium' | 'high';
  measuredTtfbMs: number;
  httpStatus: number;
  detail: string;
  recommendedAction: string;
  status: 'open' | 'paused_campaign' | 'dismissed';
  createdAt: string;
  resolvedAt: string | null;
}

function nowIso(): string {
  return new Date().toISOString();
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function parseWeights(raw: unknown): RevenuePolicyWeights {
  if (!raw || typeof raw !== 'string') return { ...DEFAULT_REVENUE_WEIGHTS };
  try {
    const p = JSON.parse(raw) as Partial<RevenuePolicyWeights>;
    const w: RevenuePolicyWeights = {
      trafficValidity: Number(p.trafficValidity ?? DEFAULT_REVENUE_WEIGHTS.trafficValidity),
      engagement: Number(p.engagement ?? DEFAULT_REVENUE_WEIGHTS.engagement),
      visibility: Number(p.visibility ?? DEFAULT_REVENUE_WEIGHTS.visibility),
      regularity: Number(p.regularity ?? DEFAULT_REVENUE_WEIGHTS.regularity),
      audienceRelevance: Number(p.audienceRelevance ?? DEFAULT_REVENUE_WEIGHTS.audienceRelevance),
      adPerformance: Number(p.adPerformance ?? DEFAULT_REVENUE_WEIGHTS.adPerformance),
      compliance: Number(p.compliance ?? DEFAULT_REVENUE_WEIGHTS.compliance),
      technicalReliability: Number(p.technicalReliability ?? DEFAULT_REVENUE_WEIGHTS.technicalReliability),
    };
    const sum = Object.values(w).reduce((a, b) => a + (Number.isFinite(b) && b >= 0 ? b : 0), 0);
    return sum > 0 ? w : { ...DEFAULT_REVENUE_WEIGHTS };
  } catch {
    return { ...DEFAULT_REVENUE_WEIGHTS };
  }
}

function mapPolicy(r: Record<string, unknown>): RevenuePolicyRecord {
  return {
    id: String(r.id),
    versionLabel: String(r.version_label || 'v1.0 — Adaptive PDF §17'),
    weights: parseWeights(r.weights_json),
    minShareBps: clamp(Number(r.min_share_bps || 6500), 6500, 8500),
    maxShareBps: clamp(Number(r.max_share_bps || 8500), 6500, 8500),
    minSampleEvents: clamp(Number(r.min_sample_events || 100), 20, 10_000),
    mode: String(r.mode) === 'active' ? 'active' : 'shadow',
    approvedBy: r.approved_by ? String(r.approved_by) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapSuggestion(r: Record<string, unknown>): PlacementSuggestionRecord {
  const fmt = String(r.suggested_format || 'native');
  const validFormats: WebAdFormat[] = ['banner', 'native', 'in_feed', 'local_offer', 'video', 'interstitial'];
  return {
    id: String(r.id),
    websiteId: String(r.website_id),
    siteDomain: r.site_domain ? String(r.site_domain) : undefined,
    siteName: r.site_name ? String(r.site_name) : undefined,
    publisherUserId: String(r.publisher_user_id),
    suggestedName: String(r.suggested_name),
    suggestedFormat: (validFormats.includes(fmt as WebAdFormat) ? fmt : 'native') as WebAdFormat,
    width: Number(r.width || 360),
    height: Number(r.height || 220),
    domZone: String(r.dom_zone || 'article_body'),
    uxRiskLevel: (['low', 'medium', 'high'].includes(String(r.ux_risk_level))
      ? String(r.ux_risk_level)
      : 'low') as PlacementSuggestionRecord['uxRiskLevel'],
    rationale: String(r.rationale || ''),
    status: (['proposed', 'accepted', 'rejected'].includes(String(r.status))
      ? String(r.status)
      : 'proposed') as PlacementSuggestionRecord['status'],
    createdPlacementId: r.created_placement_id ? String(r.created_placement_id) : null,
    createdAt: String(r.created_at),
    decidedAt: r.decided_at ? String(r.decided_at) : null,
  };
}

function mapGuardAlert(r: Record<string, unknown>): AdSeoGuardAlertRecord {
  return {
    id: String(r.id),
    webCampaignId: String(r.web_campaign_id),
    campaignTitle: r.campaign_title ? String(r.campaign_title) : undefined,
    campaignStatus: r.campaign_status ? String(r.campaign_status) : undefined,
    advertiserUserId: r.advertiser_user_id ? String(r.advertiser_user_id) : undefined,
    canonicalAssetId: r.canonical_asset_id ? String(r.canonical_asset_id) : null,
    destinationUrl: String(r.destination_url),
    issueType: String(r.issue_type),
    severity: (['low', 'medium', 'high'].includes(String(r.severity))
      ? String(r.severity)
      : 'medium') as AdSeoGuardAlertRecord['severity'],
    measuredTtfbMs: Number(r.measured_ttfb_ms || 0),
    httpStatus: Number(r.http_status || 0),
    detail: String(r.detail || ''),
    recommendedAction: String(r.recommended_action || ''),
    status: (['open', 'paused_campaign', 'dismissed'].includes(String(r.status))
      ? String(r.status)
      : 'open') as AdSeoGuardAlertRecord['status'],
    createdAt: String(r.created_at),
    resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
  };
}

// =============================================================================
// 1. Adaptive Publisher Revenue Policy (65%–85%) & Shadow Mode
// =============================================================================
export function ensureDefaultRevenuePolicySeeded(): RevenuePolicyRecord {
  const db = getDb();
  const existing = db
    .prepare('SELECT * FROM web_revenue_policies ORDER BY updated_at DESC LIMIT 1')
    .get() as Record<string, unknown> | undefined;
  if (existing) return mapPolicy(existing);

  const ts = nowIso();
  const id = 'pol_adaptive_v1';
  db.prepare(`
    INSERT OR IGNORE INTO web_revenue_policies (
      id, version_label, weights_json, min_share_bps, max_share_bps,
      min_sample_events, mode, approved_by, created_at, updated_at
    ) VALUES (?, ?, ?, 6500, 8500, 100, 'shadow', NULL, ?, ?)
  `).run(
    id,
    'v1.0 — Adaptive PDF §17 (65–85 %)',
    JSON.stringify(DEFAULT_REVENUE_WEIGHTS),
    ts,
    ts
  );
  schedulePostgresTablesSync(['web_revenue_policies'], 600);
  const seeded = db.prepare('SELECT * FROM web_revenue_policies WHERE id = ?').get(id) as Record<string, unknown>;
  return mapPolicy(seeded);
}

export function getActiveOrLatestRevenuePolicy(): RevenuePolicyRecord {
  return ensureDefaultRevenuePolicySeeded();
}

export function simulateAdaptiveRevenuePolicy(overrides?: {
  minShareBps?: number;
  maxShareBps?: number;
  minSampleEvents?: number;
  weights?: Partial<RevenuePolicyWeights>;
}): {
  mode: 'shadow';
  policy: RevenuePolicyRecord;
  simulations: AdaptiveSiteSimulation[];
  summary: {
    sitesCount: number;
    avgBeforePct: number;
    avgAfterPct: number;
    smallSampleProtectedCount: number;
  };
} {
  const db = getDb();
  const basePolicy = ensureDefaultRevenuePolicySeeded();

  const minShareBps = clamp(Math.round(Number(overrides?.minShareBps ?? basePolicy.minShareBps)), 6500, 8500);
  const maxShareBps = clamp(Math.round(Number(overrides?.maxShareBps ?? basePolicy.maxShareBps)), minShareBps, 8500);
  const minSampleEvents = clamp(Math.round(Number(overrides?.minSampleEvents ?? basePolicy.minSampleEvents)), 20, 10_000);
  const weights: RevenuePolicyWeights = {
    ...basePolicy.weights,
    ...(overrides?.weights || {}),
  };
  const weightSum = Math.max(
    1,
    Object.values(weights).reduce((acc, v) => acc + Math.max(0, Number(v || 0)), 0)
  );

  const sites = db
    .prepare('SELECT * FROM websites ORDER BY created_at DESC')
    .all() as Array<Record<string, unknown>>;

  const eventStatsStmt = db.prepare(`
    SELECT
      COUNT(*) AS total_events,
      SUM(CASE WHEN quality_status = 'green' THEN 1 ELSE 0 END) AS valid_events,
      SUM(CASE WHEN quality_status IN ('blocked','orange') THEN 1 ELSE 0 END) AS blocked_events,
      SUM(CASE WHEN event_type = 'web_ad_viewable_impression' THEN 1 ELSE 0 END) AS viewable_events,
      SUM(CASE WHEN event_type = 'web_ad_impression' THEN 1 ELSE 0 END) AS impression_events,
      SUM(CASE WHEN event_type = 'web_ad_click' AND quality_status = 'green' THEN 1 ELSE 0 END) AS click_events
    FROM web_ad_events
    WHERE website_id = ? AND is_preview = 0
  `);

  const simulations: AdaptiveSiteSimulation[] = [];
  let sumBefore = 0;
  let sumAfter = 0;
  let smallProtected = 0;

  for (const s of sites) {
    const siteId = String(s.id);
    const beforeBps = clamp(Number(s.revenue_share_bps || 7500), 6500, 8500);
    const verified = String(s.verification_status) === 'verified';
    const baseQual = clamp(Number(s.quality_score || 75), 0, 100);
    const agg = (eventStatsStmt.get(siteId) || {}) as Record<string, unknown>;

    const totalEvents = Number(agg.total_events || 0);
    const validEvents = Number(agg.valid_events || 0);
    const blockedEvents = Number(agg.blocked_events || 0);
    const viewableEvents = Number(agg.viewable_events || 0);
    const impressionEvents = Number(agg.impression_events || 0);
    const clickEvents = Number(agg.click_events || 0);

    // Criterion scores (0..100) derived strictly from real DB signals
    const validityScore =
      totalEvents > 0 ? clamp(Math.round((validEvents / Math.max(1, totalEvents)) * 100), 0, 100) : verified ? 80 : 65;
    const ctr = impressionEvents > 0 ? clickEvents / impressionEvents : 0;
    const engagementScore = impressionEvents > 0 ? clamp(Math.round(50 + Math.min(50, ctr * 1200)), 0, 100) : 65;
    const visibilityScore =
      impressionEvents > 0 ? clamp(Math.round((viewableEvents / Math.max(1, impressionEvents)) * 100), 0, 100) : 68;
    const regularityScore = clamp(Math.round(totalEvents >= 50 ? 85 : totalEvents > 0 ? 70 : 60), 0, 100);
    const audienceRelevanceScore = verified ? 82 : 66;
    const adPerformanceScore = clamp(Math.round((baseQual * 0.6) + (engagementScore * 0.4)), 0, 100);
    const complianceScore = verified ? (blockedEvents === 0 ? 92 : clamp(90 - blockedEvents * 4, 30, 90)) : 60;
    const technicalReliabilityScore = verified ? 86 : 70;

    const rawQuality = Math.round(
      (validityScore * weights.trafficValidity +
        engagementScore * weights.engagement +
        visibilityScore * weights.visibility +
        regularityScore * weights.regularity +
        audienceRelevanceScore * weights.audienceRelevance +
        adPerformanceScore * weights.adPerformance +
        complianceScore * weights.compliance +
        technicalReliabilityScore * weights.technicalReliability) /
        weightSum
    );

    // Anti-small-sample smoothing: blend toward fair 75% baseline when events < minSampleEvents
    const confidence = clamp(totalEvents / minSampleEvents, 0, 1);
    const smallSampleSmoothed = totalEvents < minSampleEvents;
    if (smallSampleSmoothed) smallProtected += 1;

    const targetFromScore = Math.round(minShareBps + ((maxShareBps - minShareBps) * clamp(rawQuality, 0, 100)) / 100);
    const baselineBps = clamp(7500, minShareBps, maxShareBps);
    const afterBps = clamp(
      Math.round(baselineBps * (1 - confidence) + targetFromScore * confidence),
      minShareBps,
      maxShareBps
    );

    const explanation = smallSampleSmoothed
      ? `Protection petit échantillon (${totalEvents}/${minSampleEvents} évts) : lissé vers ${(baselineBps / 100).toFixed(1)} % en attendant plus de données.`
      : `Score qualité ${rawQuality}/100 (validité ${validityScore}%, visibilité ${visibilityScore}%, conformité ${complianceScore}%) -> ${(afterBps / 100).toFixed(1)} %.`;

    sumBefore += beforeBps;
    sumAfter += afterBps;

    simulations.push({
      websiteId: siteId,
      domain: String(s.domain),
      siteName: String(s.site_name || s.domain),
      countryCode: String(s.country_code || 'BJ'),
      verificationStatus: String(s.verification_status || 'pending'),
      totalEvents,
      validEvents,
      blockedEvents,
      viewableEvents,
      clickEvents,
      confidencePct: Math.round(confidence * 100),
      qualityScore: rawQuality,
      beforeBps,
      afterBps,
      deltaBps: afterBps - beforeBps,
      smallSampleSmoothed,
      breakdown: {
        trafficValidity: validityScore,
        engagement: engagementScore,
        visibility: visibilityScore,
        regularity: regularityScore,
        audienceRelevance: audienceRelevanceScore,
        adPerformance: adPerformanceScore,
        compliance: complianceScore,
        technicalReliability: technicalReliabilityScore,
      },
      explanation,
    });
  }

  const count = sites.length;
  return {
    mode: 'shadow',
    policy: { ...basePolicy, minShareBps, maxShareBps, minSampleEvents, weights },
    simulations,
    summary: {
      sitesCount: count,
      avgBeforePct: count > 0 ? Number((sumBefore / count / 100).toFixed(2)) : 75,
      avgAfterPct: count > 0 ? Number((sumAfter / count / 100).toFixed(2)) : 75,
      smallSampleProtectedCount: smallProtected,
    },
  };
}

export function applyAdaptiveRevenuePolicy(actorUserId: string) {
  const db = getDb();
  const sim = simulateAdaptiveRevenuePolicy();
  const ts = nowIso();

  db.prepare(`
    UPDATE web_revenue_policies
    SET mode = 'active', approved_by = ?, updated_at = ?
    WHERE id = ?
  `).run(actorUserId, ts, sim.policy.id);

  const updSite = db.prepare(`
    UPDATE websites
    SET revenue_share_bps = ?, quality_score = ?, updated_at = ?
    WHERE id = ?
  `);

  for (const row of sim.simulations) {
    updSite.run(row.afterBps, row.qualityScore, ts, row.websiteId);
  }

  schedulePostgresTablesSync(['web_revenue_policies', 'websites'], 600);
  return {
    applied: true,
    updatedSites: sim.simulations.length,
    policy: getActiveOrLatestRevenuePolicy(),
    simulations: sim.simulations,
    summary: sim.summary,
  };
}

// =============================================================================
// 2. Smart Matching (Explainable 0-100 Score + Anti-Small-Sample Fairness)
// =============================================================================
function safeParseStringArray(raw: unknown, fallback: string[]): string[] {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const p = JSON.parse(raw);
    return Array.isArray(p) ? p.map((x) => String(x)) : fallback;
  } catch {
    return fallback;
  }
}

export function getSmartMatchingOverview(): {
  activeCampaigns: number;
  activePlacements: number;
  fairnessPolicy: string;
  matches: SmartMatchItem[];
} {
  const db = getDb();
  const policy = ensureDefaultRevenuePolicySeeded();

  const campaigns = db
    .prepare(
      "SELECT * FROM web_campaigns WHERE status = 'active' AND COALESCE(moderation_status, 'approved') = 'approved' ORDER BY created_at DESC LIMIT 30"
    )
    .all() as Array<Record<string, unknown>>;

  const placements = db
    .prepare(`
      SELECT p.*, w.domain AS site_domain, w.site_name, w.category AS site_category,
             w.country_code AS site_country, w.quality_score AS site_quality_score,
             w.verification_status, w.age_rating AS site_age_rating,
             w.allowed_media_types_json AS site_allowed_media_types_json,
             w.category_filter_mode AS site_category_filter_mode,
             w.allowed_ad_categories_json AS site_allowed_ad_categories_json,
             w.blocked_ad_categories_json AS site_blocked_ad_categories_json
      FROM web_placements p
      INNER JOIN websites w ON w.id = p.website_id
      WHERE p.active = 1 AND w.status = 'active'
      ORDER BY w.quality_score DESC, p.created_at DESC
      LIMIT 40
    `)
    .all() as Array<Record<string, unknown>>;

  const eventCountStmt = db.prepare(
    'SELECT COUNT(*) AS total, SUM(CASE WHEN quality_status = \'green\' THEN 1 ELSE 0 END) AS valid FROM web_ad_events WHERE website_id = ? AND is_preview = 0'
  );
  const siteStats = new Map<string, { total: number; valid: number }>();
  for (const p of placements) {
    const wid = String(p.website_id);
    if (!siteStats.has(wid)) {
      const r = (eventCountStmt.get(wid) || {}) as { total?: number; valid?: number };
      siteStats.set(wid, { total: Number(r.total || 0), valid: Number(r.valid || 0) });
    }
  }

  const matches: SmartMatchItem[] = [];
  for (const c of campaigns) {
    const cCountries = safeParseStringArray(c.country_codes_json, ['BJ']).map((x) => x.toUpperCase());
    const cFormats = safeParseStringArray(c.formats_json, ['banner', 'native']);
    const cCategory = String(c.ad_category || 'ecommerce');
    const cSensitivity = String(c.sensitivity_level || 'standard');
    const cMediaType = String(c.creative_media_type || 'image');
    const cMinQual = Number(c.min_site_quality_score ?? 50);
    const cTargetSiteCats = safeParseStringArray(c.target_site_categories_json, ['ALL']);
    const bm = String(c.billing_model || 'CPM');
    const bid = Number(c.bid_minor || 0);
    const ecpm = bm === 'CPC' ? Math.round(bid * 0.015 * 1000) : bid;

    for (const p of placements) {
      const wid = String(p.website_id);
      const stats = siteStats.get(wid) || { total: 0, valid: 0 };
      const siteCountry = String(p.site_country || 'BJ').toUpperCase();
      const siteCat = String(p.site_category || 'Média');
      const siteAgeRating = String(p.site_age_rating || 'general');
      const siteFilterMode = String(p.site_category_filter_mode || 'blocklist');
      const siteAllowedCats = safeParseStringArray(p.site_allowed_ad_categories_json, []);
      const siteBlockedCats = safeParseStringArray(p.site_blocked_ad_categories_json, []);
      const plBlockedCats = safeParseStringArray(p.blocked_ad_categories_json, []);
      const plMediaTypes = safeParseStringArray(p.accepted_media_types_json, []);
      const siteMediaTypes = safeParseStringArray(p.site_allowed_media_types_json, ['image', 'text_native', 'video', 'local_offer', 'rich_media']);
      const acceptedMedia = plMediaTypes.length > 0 ? plMediaTypes : siteMediaTypes;

      // Hard compatibility filters matching serve engine
      if (siteBlockedCats.includes(cCategory) || plBlockedCats.includes(cCategory)) continue;
      if (siteFilterMode === 'allowlist' && siteAllowedCats.length > 0 && !siteAllowedCats.includes(cCategory)) continue;
      if ((cSensitivity === 'adult_18_plus' || cCategory === 'adult_18') && siteAgeRating !== '18+') continue;
      if (!acceptedMedia.includes(cMediaType)) continue;
      if (cTargetSiteCats.length > 0 && !cTargetSiteCats.includes('ALL') && !cTargetSiteCats.includes(siteCat)) continue;

      const fmt = String(p.format || 'banner');
      const floor = Number(p.floor_cpm_minor || 250);
      const qual = clamp(Number(p.site_quality_score || 75), 0, 100);
      if (qual < cMinQual) continue;

      const verified = String(p.verification_status) === 'verified';

      const reasons: string[] = ['Verticale & média autorisés'];
      let score = 0;

      if (cCountries.includes(siteCountry) || cCountries.includes('ALL')) {
        score += 25;
        reasons.push(`Pays aligné (${siteCountry})`);
      } else {
        score += 8;
      }

      if (cFormats.includes(fmt)) {
        score += 20;
        reasons.push(`Format compatible (${fmt})`);
      } else {
        score += 6;
      }

      const validRatio = stats.total > 0 ? stats.valid / stats.total : verified ? 0.85 : 0.72;
      const qualPoints = Math.round(((qual / 100) * 0.6 + validRatio * 0.4) * 25);
      score += qualPoints;
      if (verified) reasons.push('Domaine vérifié');

      if (ecpm >= floor) {
        score += 15;
        reasons.push(`Enchère >= floor (${floor})`);
      } else {
        score += 5;
      }

      const fairnessBoosted = stats.total < policy.minSampleEvents;
      if (fairnessBoosted) {
        score += 15;
        reasons.push('Bonus équité petit éditeur (< seuil d’échantillon)');
      } else {
        score += 10;
      }

      matches.push({
        webCampaignId: String(c.id),
        campaignTitle: String(c.title || 'Campagne Web'),
        billingModel: bm,
        dealKind: String(c.deal_kind || 'standard'),
        placementId: String(p.id),
        placementKey: String(p.placement_key),
        placementName: String(p.name),
        placementFormat: fmt,
        websiteId: wid,
        siteDomain: String(p.site_domain),
        siteName: String(p.site_name || p.site_domain),
        siteCategory: siteCat,
        siteCountry,
        score: clamp(score, 0, 100),
        fairnessBoosted,
        reasons,
      });
    }
  }

  matches.sort((a, b) => b.score - a.score);
  return {
    activeCampaigns: campaigns.length,
    activePlacements: placements.length,
    fairnessPolicy: 'Double matching équitable + Brand Safety (anti-biais volume, PDF §16.1)',
    matches: matches.slice(0, 40),
  };
}

// =============================================================================
// 3. Assisted Auto-Placement (SSRF-safe HTML inspection, NEVER auto-publishes)
// =============================================================================
export async function generatePlacementSuggestionsForSite(
  websiteId: string,
  publisherUserId: string
): Promise<{
  websiteId: string;
  inspectedUrl: string;
  fetchSucceeded: boolean;
  note: string;
  suggestions: PlacementSuggestionRecord[];
}> {
  const db = getDb();
  const site = db
    .prepare('SELECT * FROM websites WHERE id = ? AND publisher_user_id = ?')
    .get(websiteId, publisherUserId) as Record<string, unknown> | undefined;
  if (!site) throw new Error('Site introuvable ou accès refusé.');

  const domain = normalizeDomain(String(site.domain || ''));
  if (!isSafePublicDomain(domain)) {
    throw new Error('Domaine non public ou refusé par la protection réseau.');
  }

  const inspectedUrl = `https://${domain}/`;
  let html = '';
  let fetchSucceeded = false;
  let note = '';

  let dnsSafe = false;
  try {
    await assertSafePublicDomain(domain);
    dnsSafe = true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : '';
    if (msg.includes('privée') || msg.includes('non autorisé')) {
      throw new Error('Domaine non public ou refusé par la protection réseau.');
    }
    note = `Site inaccessible pour analyse directe (${msg.slice(0, 80) || 'DNS indisponible'}). Propositions prudentes générées.`;
  }

  if (dnsSafe) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(inspectedUrl, {
        signal: controller.signal,
        redirect: 'manual',
        headers: { 'User-Agent': 'WhatsAds-AutoPlacement/1.0 (+https://whatsads.com)' },
      });
      clearTimeout(timer);
      if (res.ok) {
        const fullText = await res.text();
        html = fullText.slice(0, 160_000);
        fetchSucceeded = true;
        note = `Structure HTML analysée (${Math.min(fullText.length, 160_000)} octets lus).`;
      } else {
        note = `Réponse HTTP ${res.status} — propositions structurelles prudentes générées.`;
      }
    } catch (err) {
      note = `Site inaccessible pour analyse directe (${err instanceof Error ? err.message.slice(0, 80) : 'timeout'}). Propositions prudentes générées.`;
    }
  }

  const lower = html.toLowerCase();
  const hasHeader = /<header[\s>]/.test(lower);
  const hasArticle = /<article[\s>]/.test(lower);
  const hasAside = /<aside[\s>]/.test(lower);
  const hasFooter = /<footer[\s>]/.test(lower);
  const pCount = (lower.match(/<p[\s>]/g) || []).length;
  const hasViewport = /name=["']viewport["']/.test(lower);

  const candidates: Array<{
    suggestedName: string;
    suggestedFormat: WebAdFormat;
    width: number;
    height: number;
    domZone: string;
    uxRiskLevel: 'low' | 'medium';
    rationale: string;
  }> = [];

  if (hasHeader || !fetchSucceeded) {
    candidates.push({
      suggestedName: 'Bannière sous en-tête (Zero-CLS)',
      suggestedFormat: 'banner',
      width: 728,
      height: 90,
      domZone: 'below_header',
      uxRiskLevel: 'low',
      rationale: hasHeader
        ? 'Balise <header> détectée : emplacement haute visibilité sous la navigation sans masquer le contenu.'
        : 'Emplacement standard haute visibilité sous la barre de navigation (à vérifier avant validation).',
    });
  }

  if (hasArticle || pCount >= 3 || !fetchSucceeded) {
    candidates.push({
      suggestedName: 'Carte Native intégrée au contenu',
      suggestedFormat: 'native',
      width: 360,
      height: 220,
      domZone: 'article_body',
      uxRiskLevel: 'low',
      rationale:
        pCount >= 3
          ? `${pCount} paragraphes détectés : intégration native non intrusive après le 2e paragraphe.`
          : 'Zone de lecture principale adaptée au format natif léger (mobile-friendly).',
    });
  }

  if (hasAside) {
    candidates.push({
      suggestedName: 'Encart Commerce Local (barre latérale)',
      suggestedFormat: 'local_offer',
      width: 320,
      height: 160,
      domZone: 'sidebar',
      uxRiskLevel: 'low',
      rationale: 'Balise <aside> détectée : idéal pour afficher des offres locales sans déplacer le texte principal.',
    });
  } else if (hasFooter || !hasViewport) {
    candidates.push({
      suggestedName: 'Bloc In-Feed fin de page',
      suggestedFormat: 'in_feed',
      width: 480,
      height: 140,
      domZone: 'above_footer',
      uxRiskLevel: hasViewport ? 'low' : 'medium',
      rationale: hasFooter
        ? 'Balise <footer> détectée : placement de fin de lecture à fort engagement sans impact CLS.'
        : 'Balise viewport mobile absente : prévoyez une vérification manuelle du rendu sur smartphone.',
    });
  }

  const ts = nowIso();
  const created: PlacementSuggestionRecord[] = [];
  for (const cand of candidates) {
    const exists = db
      .prepare(
        "SELECT id FROM web_placement_suggestions WHERE website_id = ? AND dom_zone = ? AND status = 'proposed'"
      )
      .get(websiteId, cand.domZone);
    if (exists) continue;

    const id = randomUUID();
    db.prepare(`
      INSERT INTO web_placement_suggestions (
        id, website_id, publisher_user_id, suggested_name, suggested_format,
        width, height, dom_zone, ux_risk_level, rationale, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'proposed', ?)
    `).run(
      id,
      websiteId,
      publisherUserId,
      cand.suggestedName,
      cand.suggestedFormat,
      cand.width,
      cand.height,
      cand.domZone,
      cand.uxRiskLevel,
      cand.rationale,
      ts
    );
    const row = db
      .prepare(`
        SELECT s.*, w.domain AS site_domain, w.site_name
        FROM web_placement_suggestions s
        INNER JOIN websites w ON w.id = s.website_id
        WHERE s.id = ?
      `)
      .get(id) as Record<string, unknown>;
    created.push(mapSuggestion(row));
  }

  if (created.length > 0) {
    schedulePostgresTablesSync(['web_placement_suggestions'], 600);
  }

  return {
    websiteId,
    inspectedUrl,
    fetchSucceeded,
    note,
    suggestions: listPlacementSuggestions(publisherUserId, websiteId),
  };
}

export function listPlacementSuggestions(
  publisherUserId: string,
  websiteId?: string,
  isAdmin: boolean = false
): PlacementSuggestionRecord[] {
  const db = getDb();
  let rows: Array<Record<string, unknown>>;
  if (isAdmin && websiteId) {
    rows = db
      .prepare(`
        SELECT s.*, w.domain AS site_domain, w.site_name
        FROM web_placement_suggestions s
        INNER JOIN websites w ON w.id = s.website_id
        WHERE s.website_id = ?
        ORDER BY CASE s.status WHEN 'proposed' THEN 0 ELSE 1 END ASC, s.created_at DESC
        LIMIT 80
      `)
      .all(websiteId) as Array<Record<string, unknown>>;
  } else if (isAdmin) {
    rows = db
      .prepare(`
        SELECT s.*, w.domain AS site_domain, w.site_name
        FROM web_placement_suggestions s
        INNER JOIN websites w ON w.id = s.website_id
        ORDER BY CASE s.status WHEN 'proposed' THEN 0 ELSE 1 END ASC, s.created_at DESC
        LIMIT 80
      `)
      .all() as Array<Record<string, unknown>>;
  } else if (websiteId) {
    rows = db
      .prepare(`
        SELECT s.*, w.domain AS site_domain, w.site_name
        FROM web_placement_suggestions s
        INNER JOIN websites w ON w.id = s.website_id
        WHERE s.publisher_user_id = ? AND s.website_id = ?
        ORDER BY CASE s.status WHEN 'proposed' THEN 0 ELSE 1 END ASC, s.created_at DESC
        LIMIT 50
      `)
      .all(publisherUserId, websiteId) as Array<Record<string, unknown>>;
  } else {
    rows = db
      .prepare(`
        SELECT s.*, w.domain AS site_domain, w.site_name
        FROM web_placement_suggestions s
        INNER JOIN websites w ON w.id = s.website_id
        WHERE s.publisher_user_id = ?
        ORDER BY CASE s.status WHEN 'proposed' THEN 0 ELSE 1 END ASC, s.created_at DESC
        LIMIT 60
      `)
      .all(publisherUserId) as Array<Record<string, unknown>>;
  }
  return rows.map(mapSuggestion);
}

export function decidePlacementSuggestion(
  suggestionId: string,
  publisherUserId: string,
  decision: 'accepted' | 'rejected'
): { suggestion: PlacementSuggestionRecord; createdPlacement: WebPlacementRecord | null } {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM web_placement_suggestions WHERE id = ? AND publisher_user_id = ?')
    .get(suggestionId, publisherUserId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Proposition introuvable ou accès refusé.');
  if (String(row.status) !== 'proposed') {
    throw new Error('Cette proposition a déjà été traitée.');
  }

  const ts = nowIso();
  let createdPlacement: WebPlacementRecord | null = null;

  if (decision === 'accepted') {
    createdPlacement = createWebPlacement({
      websiteId: String(row.website_id),
      publisherUserId,
      name: String(row.suggested_name),
      format: String(row.suggested_format) as WebAdFormat,
      width: Number(row.width),
      height: Number(row.height),
      allowedDevices: 'all',
      dealType: 'open',
      floorCpmMinor: 250,
    });
    db.prepare(`
      UPDATE web_placement_suggestions
      SET status = 'accepted', created_placement_id = ?, decided_at = ?
      WHERE id = ?
    `).run(createdPlacement.id, ts, suggestionId);
    db.prepare('UPDATE web_placements SET auto_proposed = 1 WHERE id = ?').run(createdPlacement.id);
    schedulePostgresTablesSync(['web_placement_suggestions', 'web_placements'], 600);
  } else {
    db.prepare(`
      UPDATE web_placement_suggestions
      SET status = 'rejected', decided_at = ?
      WHERE id = ?
    `).run(ts, suggestionId);
    schedulePostgresTablesSync(['web_placement_suggestions'], 600);
  }

  const updated = db
    .prepare(`
      SELECT s.*, w.domain AS site_domain, w.site_name
      FROM web_placement_suggestions s
      INNER JOIN websites w ON w.id = s.website_id
      WHERE s.id = ?
    `)
    .get(suggestionId) as Record<string, unknown>;
  return { suggestion: mapSuggestion(updated), createdPlacement };
}

// =============================================================================
// 4. Ad-to-SEO Budget Guard (SSRF-safe probe of active campaign destinations)
// =============================================================================
export async function runAdToSeoBudgetGuardScan(ownerUserId?: string): Promise<{
  scannedCampaigns: number;
  newAlertsCreated: number;
  openAlerts: AdSeoGuardAlertRecord[];
}> {
  const db = getDb();
  const campaigns = ownerUserId
    ? (db
        .prepare(`
          SELECT wc.id, wc.title, wc.destination_url, wc.advertiser_user_id
          FROM web_campaigns wc
          LEFT JOIN campaigns c ON c.id = wc.campaign_id
          WHERE wc.status = 'active'
            AND (
              wc.advertiser_user_id = ?
              OR wc.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
              OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
            )
          LIMIT 30
        `)
        .all(ownerUserId, ownerUserId, ownerUserId) as Array<Record<string, unknown>>)
    : (db
        .prepare("SELECT id, title, destination_url, advertiser_user_id FROM web_campaigns WHERE status = 'active' LIMIT 30")
        .all() as Array<Record<string, unknown>>);

  let newAlerts = 0;
  const ts = nowIso();
  const probeCache = new Map<
    string,
    { httpStatus: number; ttfbMs: number; issues: Array<{ type: string; severity: 'low' | 'medium' | 'high'; detail: string; action: string }> }
  >();

  for (const c of campaigns) {
    const destUrl = String(c.destination_url || '').trim();
    let parsedDest: URL | null = null;
    try {
      parsedDest = new URL(destUrl);
    } catch {
      parsedDest = null;
    }
    if (!parsedDest || (parsedDest.protocol !== 'http:' && parsedDest.protocol !== 'https:')) continue;
    const host = normalizeDomain(parsedDest.hostname);
    if (!host || !isSafePublicDomain(host)) continue;
    try {
      await assertSafePublicDomain(parsedDest.hostname);
    } catch {
      continue;
    }

    let probe = probeCache.get(destUrl);
    if (!probe) {
      const issues: Array<{ type: string; severity: 'low' | 'medium' | 'high'; detail: string; action: string }> = [];
      let httpStatus = 0;
      let ttfbMs = 0;

      const t0 = Date.now();
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const res = await fetch(destUrl, {
          signal: controller.signal,
          redirect: 'manual',
          headers: { 'User-Agent': 'WhatsAds-BudgetGuard/1.0 (+https://whatsads.com)' },
        });
        ttfbMs = Date.now() - t0;
        httpStatus = res.status;
        clearTimeout(timer);

        if (httpStatus >= 400) {
          issues.push({
            type: 'http_error',
            severity: 'high',
            detail: `La destination répond HTTP ${httpStatus} : risque de gaspillage immédiat du budget publicitaire.`,
            action: 'Mettre la campagne en pause et corriger la page cible.',
          });
        } else {
          if (ttfbMs > 2500) {
            issues.push({
              type: 'slow_response',
              severity: 'medium',
              detail: `Temps de réponse élevé (${ttfbMs} ms > 2 500 ms) pouvant dégrader la conversion mobile.`,
              action: 'Optimiser la vitesse serveur / cache de la page avant d’augmenter le budget.',
            });
          }
          if (httpStatus >= 200 && httpStatus < 300) {
            const snippet = (await res.text()).slice(0, 64_000);
            const hasTitle = /<title[^>]*>[^<]+<\/title>/i.test(snippet);
            const hasDesc = /name=["']description["']/i.test(snippet);
            if (!hasTitle || !hasDesc) {
              issues.push({
                type: 'missing_meta',
                severity: 'low',
                detail: `Balises SEO incomplètes (${!hasTitle ? '<title> manquant' : ''}${!hasTitle && !hasDesc ? ', ' : ''}${!hasDesc ? 'meta description manquante' : ''}).`,
                action: 'Compléter les métadonnées dans GENIUS SEO pour renforcer la pertinence.',
              });
            }
          }
        }
      } catch (err) {
        ttfbMs = Date.now() - t0;
        issues.push({
          type: 'unreachable',
          severity: 'high',
          detail: `Destination inaccessible (${err instanceof Error ? err.message.slice(0, 100) : 'erreur réseau'}).`,
          action: 'Mettre la campagne en pause immédiatement pour protéger le budget.',
        });
      }

      probe = { httpStatus, ttfbMs, issues };
      probeCache.set(destUrl, probe);
    }

    const assetRow = db
      .prepare('SELECT id FROM canonical_assets WHERE domain = ? LIMIT 1')
      .get(host) as { id?: string } | undefined;

    for (const issue of probe.issues) {
      const existing = db
        .prepare("SELECT id FROM ad_seo_guard_alerts WHERE web_campaign_id = ? AND issue_type = ? AND status = 'open'")
        .get(String(c.id), issue.type);
      if (existing) continue;

      db.prepare(`
        INSERT INTO ad_seo_guard_alerts (
          id, web_campaign_id, canonical_asset_id, destination_url, issue_type,
          severity, measured_ttfb_ms, http_status, detail, recommended_action,
          status, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?)
      `).run(
        randomUUID(),
        String(c.id),
        assetRow?.id || null,
        destUrl,
        issue.type,
        issue.severity,
        probe.ttfbMs,
        probe.httpStatus,
        issue.detail,
        issue.action,
        ts
      );
      newAlerts += 1;
    }
  }

  if (newAlerts > 0) {
    schedulePostgresTablesSync(['ad_seo_guard_alerts'], 600);
  }

  return {
    scannedCampaigns: campaigns.length,
    newAlertsCreated: newAlerts,
    openAlerts: listBudgetGuardAlerts({ advertiserUserId: ownerUserId, isAdmin: !ownerUserId }),
  };
}

export function listBudgetGuardAlerts(filter: {
  advertiserUserId?: string;
  isAdmin: boolean;
}): AdSeoGuardAlertRecord[] {
  const db = getDb();
  const rows = filter.isAdmin
    ? (db
        .prepare(`
          SELECT a.*, c.title AS campaign_title, c.status AS campaign_status, c.advertiser_user_id
          FROM ad_seo_guard_alerts a
          INNER JOIN web_campaigns c ON c.id = a.web_campaign_id
          ORDER BY CASE a.status WHEN 'open' THEN 0 ELSE 1 END ASC,
                   CASE a.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END ASC,
                   a.created_at DESC
          LIMIT 60
        `)
        .all() as Array<Record<string, unknown>>)
    : (db
        .prepare(`
          SELECT a.*, c.title AS campaign_title, c.status AS campaign_status, c.advertiser_user_id
          FROM ad_seo_guard_alerts a
          INNER JOIN web_campaigns c ON c.id = a.web_campaign_id
          LEFT JOIN campaigns pc ON pc.id = c.campaign_id
          WHERE c.advertiser_user_id = ?
             OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
             OR pc.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
          ORDER BY CASE a.status WHEN 'open' THEN 0 ELSE 1 END ASC,
                   CASE a.severity WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END ASC,
                   a.created_at DESC
          LIMIT 40
        `)
        .all(filter.advertiserUserId || '', filter.advertiserUserId || '', filter.advertiserUserId || '') as Array<Record<string, unknown>>);
  return rows.map(mapGuardAlert);
}

export function pauseCampaignFromBudgetGuard(
  alertId: string,
  actorUserId: string,
  isAdmin: boolean
): AdSeoGuardAlertRecord {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT a.*, c.advertiser_user_id, c.status AS campaign_status, c.client_id, pc.client_id AS parent_client_id
      FROM ad_seo_guard_alerts a
      INNER JOIN web_campaigns c ON c.id = a.web_campaign_id
      LEFT JOIN campaigns pc ON pc.id = c.campaign_id
      WHERE a.id = ?
    `)
    .get(alertId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Alerte Budget Guard introuvable.');
  let isAllowed = isAdmin || String(row.advertiser_user_id) === actorUserId;
  if (!isAllowed) {
    const cid = row.client_id ? String(row.client_id) : row.parent_client_id ? String(row.parent_client_id) : '';
    if (cid) {
      const cl = db.prepare('SELECT owner_user_id FROM agency_clients WHERE id = ?').get(cid) as
        | { owner_user_id?: string }
        | undefined;
      isAllowed = Boolean(cl?.owner_user_id && cl.owner_user_id === actorUserId);
    }
  }
  if (!isAllowed) {
    throw new Error('Accès refusé à cette alerte.');
  }

  const ts = nowIso();
  const campStatus = String(row.campaign_status || '');
  if (!['completed', 'cancelled', 'stopped'].includes(campStatus)) {
    db.prepare("UPDATE web_campaigns SET status = 'paused', updated_at = ? WHERE id = ?").run(
      ts,
      String(row.web_campaign_id)
    );
    db.prepare("UPDATE web_deals SET status = 'paused', updated_at = ? WHERE web_campaign_id = ? AND status = 'active'").run(
      ts,
      String(row.web_campaign_id)
    );
  }
  db.prepare("UPDATE ad_seo_guard_alerts SET status = 'paused_campaign', resolved_at = ? WHERE id = ?").run(
    ts,
    alertId
  );
  schedulePostgresTablesSync(['web_campaigns', 'web_deals', 'ad_seo_guard_alerts'], 600);

  const updated = db
    .prepare(`
      SELECT a.*, c.title AS campaign_title, c.status AS campaign_status, c.advertiser_user_id
      FROM ad_seo_guard_alerts a
      INNER JOIN web_campaigns c ON c.id = a.web_campaign_id
      WHERE a.id = ?
    `)
    .get(alertId) as Record<string, unknown>;
  return mapGuardAlert(updated);
}

// =============================================================================
// 5. Cross-Product Intelligence Snapshot for GENIUS/GENIIS SEO (NO PII/FINANCE)
// =============================================================================
export function getCrossProductIntelligenceSnapshot() {
  const db = getDb();
  const policy = ensureDefaultRevenuePolicySeeded();
  const assets = listCanonicalAssets({ includePlatformSelf: true, limit: 200 });
  const byKind: Record<string, number> = {};
  for (const a of assets) {
    byKind[a.assetKind] = (byKind[a.assetKind] || 0) + 1;
  }

  const platformRollup = getRollupTotals({ scopeType: 'platform', days: 30 });
  const localRollup = getRollupTotals({ scopeType: 'local_store', days: 30 });
  const webRollup = getRollupTotals({ scopeType: 'web_placement', days: 30 });

  const matching = getSmartMatchingOverview();
  const alertStats = db
    .prepare(`
      SELECT
        SUM(CASE WHEN status = 'open' THEN 1 ELSE 0 END) AS open_alerts,
        SUM(CASE WHEN status = 'open' AND severity = 'high' THEN 1 ELSE 0 END) AS high_alerts
      FROM ad_seo_guard_alerts
    `)
    .get() as { open_alerts?: number; high_alerts?: number };

  return {
    source_product: 'whatsads',
    schema_version: '3.0',
    privacy_guarantee: 'Agrégats compacts sans données financières, portefeuilles ni PII.',
    canonical_assets: {
      total: assets.length,
      self_platform_tracked: assets.some((a) => a.isSelfPlatform),
      by_kind: byKind,
    },
    traffic_rollups_30d: {
      platform: {
        views: platformRollup.views,
        clicks: platformRollup.clicks,
        leads: platformRollup.leads,
        orders_confirmed: platformRollup.ordersConfirmed,
      },
      local_commerce: {
        views: localRollup.views,
        clicks: localRollup.clicks,
        whatsapp_clicks: localRollup.whatsappClicks,
        phone_clicks: localRollup.phoneClicks,
        leads: localRollup.leads,
        orders_confirmed: localRollup.ordersConfirmed,
      },
      web_ads: {
        views: webRollup.views,
        clicks: webRollup.clicks,
        leads: webRollup.leads,
        orders_confirmed: webRollup.ordersConfirmed,
      },
    },
    smart_matching: {
      active_campaigns: matching.activeCampaigns,
      active_placements: matching.activePlacements,
      top_matches_count: matching.matches.length,
      fairness_policy: matching.fairnessPolicy,
    },
    revenue_policy: {
      mode: policy.mode,
      min_share_pct: policy.minShareBps / 100,
      max_share_pct: policy.maxShareBps / 100,
      min_sample_events: policy.minSampleEvents,
    },
    ad_seo_guard: {
      open_alerts: Number(alertStats?.open_alerts || 0),
      high_severity_alerts: Number(alertStats?.high_alerts || 0),
    },
  };
}

// =============================================================================
// 6. Publisher 8-Criteria Quality Transparency & Contestations (PDF §17 & §18.2)
// =============================================================================
export function getPublisherQualityBreakdown(websiteId: string, publisherUserId: string, isAdmin = false) {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM websites WHERE id = ?')
    .get(websiteId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Site introuvable.');
  if (!isAdmin && String(row.publisher_user_id) !== publisherUserId) {
    throw new Error('Accès refusé.');
  }

  const sim = simulateAdaptiveRevenuePolicy();
  const entry = sim.simulations.find((s) => s.websiteId === websiteId);
  if (!entry) throw new Error('Simulation indisponible pour ce site.');

  const stats = db
    .prepare(`
      SELECT
        SUM(CASE WHEN event_type = 'web_ad_impression' AND is_preview = 0 THEN 1 ELSE 0 END) AS imps,
        SUM(CASE WHEN event_type = 'web_ad_viewable_impression' AND is_preview = 0 THEN 1 ELSE 0 END) AS viewables,
        SUM(CASE WHEN event_type = 'web_ad_click' AND quality_status = 'green' AND is_preview = 0 THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN is_preview = 0 THEN publisher_earning_minor ELSE 0 END) AS revenue_minor
      FROM web_ad_events
      WHERE website_id = ?
    `)
    .get(websiteId) as { imps?: number; viewables?: number; clicks?: number; revenue_minor?: number };

  const imps = Number(stats?.imps || 0);
  const viewables = Number(stats?.viewables || 0);
  const clicks = Number(stats?.clicks || 0);
  const revenueMinor = Number(stats?.revenue_minor || 0);

  const contestations = db
    .prepare(`
      SELECT id, reason, evidence_url, status, admin_note, created_at, resolved_at
      FROM web_score_contestations
      WHERE website_id = ?
      ORDER BY created_at DESC
      LIMIT 10
    `)
    .all(websiteId) as Array<Record<string, unknown>>;

  return {
    websiteId,
    domain: entry.domain,
    policyVersion: sim.policy.versionLabel,
    policyMode: sim.policy.mode,
    minSharePct: sim.policy.minShareBps / 100,
    maxSharePct: sim.policy.maxShareBps / 100,
    currentSharePct: entry.beforeBps / 100,
    projectedSharePct: entry.afterBps / 100,
    qualityScore: entry.qualityScore,
    confidencePct: entry.confidencePct,
    smallSampleSmoothed: entry.smallSampleSmoothed,
    explanation: entry.explanation,
    weights: sim.policy.weights,
    breakdown: entry.breakdown,
    metrics: {
      impressions: imps,
      viewableImpressions: viewables,
      viewabilityPct: imps > 0 ? Number(((viewables / imps) * 100).toFixed(1)) : 0,
      validClicks: clicks,
      ctrPct: imps > 0 ? Number(((clicks / imps) * 100).toFixed(2)) : 0,
      ecpmMinor: imps > 0 ? Math.round((revenueMinor / imps) * 1000) : 0,
      revenueMinor,
    },
    contestations: contestations.map((c) => ({
      id: String(c.id),
      reason: String(c.reason),
      evidenceUrl: c.evidence_url ? String(c.evidence_url) : null,
      status: String(c.status),
      adminNote: c.admin_note ? String(c.admin_note) : null,
      createdAt: String(c.created_at),
      resolvedAt: c.resolved_at ? String(c.resolved_at) : null,
    })),
  };
}

export function submitScoreContestation(params: {
  websiteId: string;
  publisherUserId: string;
  reason: string;
  evidenceUrl?: string;
}) {
  const db = getDb();
  const reason = String(params.reason || '').trim();
  if (reason.length < 15) {
    throw new Error('Veuillez préciser le motif de votre contestation (15 caractères minimum).');
  }
  const site = db
    .prepare('SELECT id, quality_score, revenue_share_bps FROM websites WHERE id = ? AND publisher_user_id = ?')
    .get(params.websiteId, params.publisherUserId) as Record<string, unknown> | undefined;
  if (!site) throw new Error('Site introuvable ou accès refusé.');

  const id = randomUUID();
  const ts = nowIso();
  db.prepare(`
    INSERT INTO web_score_contestations (
      id, website_id, publisher_user_id, claimed_score_before,
      claimed_share_bps_before, reason, evidence_url, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'open', ?)
  `).run(
    id,
    params.websiteId,
    params.publisherUserId,
    Number(site.quality_score || 75),
    Number(site.revenue_share_bps || 7500),
    reason.slice(0, 600),
    params.evidenceUrl ? String(params.evidenceUrl).trim().slice(0, 300) : null,
    ts
  );
  schedulePostgresTablesSync(['web_score_contestations'], 600);
  return { id, status: 'open', createdAt: ts };
}

export function listScoreContestations(options: { publisherUserId?: string; isAdmin?: boolean }) {
  const db = getDb();
  const rows = options.isAdmin
    ? (db
        .prepare(`
          SELECT c.*, w.domain AS site_domain
          FROM web_score_contestations c
          INNER JOIN websites w ON w.id = c.website_id
          ORDER BY CASE c.status WHEN 'open' THEN 0 ELSE 1 END, c.created_at DESC
          LIMIT 50
        `)
        .all() as Array<Record<string, unknown>>)
    : (db
        .prepare(`
          SELECT c.*, w.domain AS site_domain
          FROM web_score_contestations c
          INNER JOIN websites w ON w.id = c.website_id
          WHERE c.publisher_user_id = ?
          ORDER BY c.created_at DESC
          LIMIT 30
        `)
        .all(options.publisherUserId || '') as Array<Record<string, unknown>>);

  return rows.map((r) => ({
    id: String(r.id),
    websiteId: String(r.website_id),
    siteDomain: String(r.site_domain || ''),
    claimedScoreBefore: Number(r.claimed_score_before || 0),
    claimedSharePctBefore: Number(r.claimed_share_bps_before || 7500) / 100,
    reason: String(r.reason),
    evidenceUrl: r.evidence_url ? String(r.evidence_url) : null,
    status: String(r.status),
    adminNote: r.admin_note ? String(r.admin_note) : null,
    createdAt: String(r.created_at),
    resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
  }));
}

export function resolveScoreContestation(params: {
  id: string;
  adminUserId: string;
  status: 'accepted' | 'rejected';
  adminNote?: string;
  adjustedScore?: number;
}) {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM web_score_contestations WHERE id = ?')
    .get(params.id) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Contestation introuvable.');
  const ts = nowIso();
  db.prepare(`
    UPDATE web_score_contestations
    SET status = ?, admin_note = ?, resolved_by = ?, resolved_at = ?
    WHERE id = ?
  `).run(
    params.status,
    params.adminNote ? String(params.adminNote).trim().slice(0, 400) : null,
    params.adminUserId,
    ts,
    params.id
  );
  if (params.status === 'accepted' && params.adjustedScore != null) {
    const sc = clamp(Math.round(Number(params.adjustedScore)), 40, 100);
    db.prepare('UPDATE websites SET quality_score = ?, updated_at = ? WHERE id = ?').run(
      sc,
      ts,
      String(row.website_id)
    );
    schedulePostgresTablesSync(['websites'], 600);
  }
  schedulePostgresTablesSync(['web_score_contestations'], 600);
  return { id: params.id, status: params.status, resolvedAt: ts };
}

