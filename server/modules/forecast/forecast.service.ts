import { randomUUID } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { getEffectiveCountryWeights, matchesPublisherTargeting, summarizeTargetingGroup, hasTargetingFilters } from '../targeting/targeting.service.ts';
import { getDefaultPrefixForCountry } from '../../../src/lib/targetingCatalog.ts';
import { computeEffectiveCommissionBps } from '../finance/ledger.service.ts';
import {
  MIN_VIEWS_FOR_CPV_CPM,
  convertCurrencyMinor,
  getCurrencyPricingPolicy,
  getDefaultCurrencyForCountryCode,
  getExchangeRateInfo,
  normalizeCurrencyCode,
} from '../finance/currencyPricing.service.ts';
import {
  calculateYouTubeProrataBreakdown,
  convertXofMinorToCurrencyMinor,
  getYouTubeAdminConfig,
  getYouTubeProtectionRules,
} from '../youtube/youtubePricing.service.ts';
import type { BillingModel, ChannelType, ForecastResult, ForecastScenario, TargetingGroup } from '../../../src/types/whatsads.ts';

const MODEL_VERSION = 'forecast-v1.0.0';
const MIN_COMPARABLES_FOR_HIGH_CONFIDENCE = 3;

export function generateCampaignForecast(params: {
  userId: string;
  campaignId?: string;
  countryCode: string;
  targetCountries?: string[];
  channelType: ChannelType;
  billingModel: BillingModel;
  budgetMinor: number;
  unitPriceMinor: number;
  currency: string;
  avgOrderValueMinor?: number;
  targeting?: TargetingGroup;
}): ForecastResult {
  const db = getDb();
  const now = new Date().toISOString();

  const resolvedTargets = Array.from(
    new Set(
      (Array.isArray(params.targetCountries) && params.targetCountries.length > 0
        ? params.targetCountries
        : [params.countryCode]
      )
        .map((c) => String(c || '').trim().toUpperCase().slice(0, 2))
        .filter((c) => c.length === 2)
    )
  );
  const effectiveCountries = resolvedTargets.length > 0 ? resolvedTargets : [String(params.countryCode || 'BJ').toUpperCase()];
  const upperCountry = effectiveCountries[0];
  const countryPlaceholders = effectiveCountries.map(() => '?').join(',');

  // Query ONLY real historical comparable campaigns (never fabricate history)
  const comparableCampaigns = db
    .prepare(`
      SELECT c.id, c.budget_spent_minor, c.unit_price_minor,
        (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'impression' AND te.status = 'validated') as impressions,
        COALESCE((SELECT SUM(CASE WHEN r.verified_views > 0 THEN r.verified_views ELSE r.reported_views END) FROM reservations r WHERE r.campaign_id = c.id AND r.status IN ('accepted', 'published_declared', 'completed')), 0) as res_views,
        (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'click' AND te.status = 'validated') as clicks,
        (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'lead' AND te.status = 'validated') as leads,
        (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'conversion' AND te.status = 'validated') as conversions,
        (SELECT COALESCE(SUM(te.conversion_value_minor), 0) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'conversion' AND te.status = 'validated') as revenue_minor
      FROM campaigns c
      WHERE UPPER(c.country_code) IN (${countryPlaceholders}) AND c.channel_type = ? AND c.status IN ('active', 'completed')
    `)
    .all(...effectiveCountries, params.channelType) as Array<{
    id: string;
    budget_spent_minor: number;
    unit_price_minor: number;
    impressions: number;
    res_views: number;
    clicks: number;
    leads: number;
    conversions: number;
    revenue_minor: number;
  }>;

  const comparableCount = comparableCampaigns.length;
  const insufficientData = comparableCount < MIN_COMPARABLES_FOR_HIGH_CONFIDENCE;

  // Real available publisher reach on selected countries/weights/prefixes + channel + targeting criteria
  const countryOrClauses: string[] = [];
  const countryQueryParams: string[] = [params.channelType];
  for (const tc of effectiveCountries) {
    const pfx = getDefaultPrefixForCountry(tc);
    countryOrClauses.push(
      '(UPPER(pp.country_code) = UPPER(?) OR pp.contact_country_prefixes_json LIKE ? OR pp.audience_country_weights_json LIKE ? OR pp.measured_geo_json LIKE ?)'
    );
    countryQueryParams.push(tc, `%"${pfx}"%`, `%"${tc}"%`, `%"${tc}"%`);
  }
  const pubRows = db
    .prepare(`
      SELECT pp.id, pp.country_code, pp.region, pp.city, pp.district, pp.bio,
             pp.contact_country_prefixes_json, pp.audience_country_weights_json, pp.measured_geo_json,
             pp.measured_hours_json, pp.calibration_clicks, pp.calibrated_at,
             pp.languages_json, pp.categories_json,
             pp.interests_json, pp.age_brackets_json, pp.education_levels_json, pp.professions_json,
             pp.accepted_formats_json, pp.refused_categories_json,
             pp.declared_audience_size,
             COALESCE(pc.declared_reach, pp.declared_audience_size) as effective_reach,
             pc.channel_type
      FROM publisher_profiles pp
      LEFT JOIN publisher_channels pc ON pc.publisher_id = pp.id AND pc.channel_type = ? AND pc.active = 1
      WHERE ${countryOrClauses.join(' OR ')}
    `)
    .all(...countryQueryParams) as Array<{
    id: string;
    country_code: string;
    region: string | null;
    city: string | null;
    district: string | null;
    bio: string | null;
    contact_country_prefixes_json: string;
    audience_country_weights_json: string;
    measured_geo_json: string;
    measured_hours_json: string;
    calibration_clicks: number;
    calibrated_at: string | null;
    languages_json: string;
    categories_json: string;
    interests_json: string;
    age_brackets_json: string;
    education_levels_json: string;
    professions_json: string;
    accepted_formats_json: string;
    refused_categories_json: string;
    declared_audience_size: number;
    effective_reach: number;
    channel_type: string | null;
  }>;

  const allChannels = db
    .prepare('SELECT publisher_id, channel_type FROM publisher_channels WHERE active = 1')
    .all() as Array<{ publisher_id: string; channel_type: string }>;
  const channelsByPub = new Map<string, string[]>();
  for (const ch of allChannels) {
    const arr = channelsByPub.get(ch.publisher_id) || [];
    arr.push(ch.channel_type);
    channelsByPub.set(ch.publisher_id, arr);
  }

  const targetingActive = hasTargetingFilters(params.targeting);
  const hasExplicitCountryCond = Boolean(
    params.targeting?.conditions?.some((c) => (c.field === 'country' || c.field === 'contact_prefix') && c.values.length > 0)
  );
  let matchedPubCount = 0;
  let totalTargetedReach = 0;
  for (const pr of pubRows) {
    const targetPub = { ...pr, channel_types: channelsByPub.get(pr.id) || (pr.channel_type ? [pr.channel_type] : []) };
    const evalRes = matchesPublisherTargeting(targetPub, params.targeting);
    if (evalRes.matched) {
      matchedPubCount += 1;
      let countryFactor = 1;
      if (!hasExplicitCountryCond) {
        const eff = getEffectiveCountryWeights(targetPub);
        const combinedShare = effectiveCountries.reduce((sum, tc) => sum + Number(eff.weights[tc] || 0), 0);
        if (combinedShare > 0) {
          countryFactor = Math.max(0.1, Math.min(1, combinedShare / 100));
        }
      }
      totalTargetedReach += Math.round((pr.effective_reach || 0) * evalRes.audienceFactor * countryFactor);
    }
  }
  const reachRow = { total_reach: totalTargetedReach, pub_count: matchedPubCount };

  const safeUnitPrice = Math.max(0.1, Number(params.unitPriceMinor) || 1);
  const safeBudget = Math.max(0, params.budgetMinor);

  let avgLeadRate = 0.08;
  let avgConvRate = 0.02;
  let avgCtrRate = ['whatsapp_status', 'whatsapp_channel', 'telegram'].includes(String(params.channelType).toLowerCase())
    ? 0.032
    : 0.024; // realistic conservative CTR when comparable history is absent

  if (comparableCount >= MIN_COMPARABLES_FOR_HIGH_CONFIDENCE) {
    const totalClicks = comparableCampaigns.reduce((s, c) => s + c.clicks, 0);
    const totalLeads = comparableCampaigns.reduce((s, c) => s + c.leads, 0);
    const totalConvs = comparableCampaigns.reduce((s, c) => s + c.conversions, 0);
    const totalViews = comparableCampaigns.reduce((s, c) => s + Math.max(c.impressions, c.res_views), 0);
    if (totalClicks > 0) {
      avgLeadRate = Math.max(0.01, totalLeads / totalClicks);
      avgConvRate = Math.max(0.005, totalConvs / totalClicks);
    }
    if (totalViews > 0 && totalClicks > 0) {
      avgCtrRate = Math.max(0.01, Math.min(0.35, totalClicks / totalViews));
    }
  }

  const isViewBased = params.billingModel === 'CPM' || params.billingModel === 'CPV';
  const baseClicksCapacity =
    params.billingModel === 'CPM'
      ? Math.round(((safeBudget * 1000) / safeUnitPrice) * avgCtrRate)
      : params.billingModel === 'CPV'
      ? Math.round((safeBudget / safeUnitPrice) * avgCtrRate)
      : params.billingModel === 'CPD'
      ? Math.max(15, Math.round((safeBudget / safeUnitPrice) * 18))
      : Math.floor(safeBudget / safeUnitPrice);

  const orderVal = params.avgOrderValueMinor && params.avgOrderValueMinor > 0 ? params.avgOrderValueMinor : safeUnitPrice * 18;
  const measurableImpressionsSupported =
    !['whatsapp_status', 'tiktok', 'youtube'].includes(params.channelType) ||
    (['whatsapp_status', 'tiktok', 'youtube'].includes(params.channelType) && isViewBased);

  const buildScenario = (label: 'Prudent' | 'Central' | 'Optimiste', multiplier: number): ForecastScenario => {
    const clicks = Math.max(0, Math.round(baseClicksCapacity * multiplier));
    const leads = Math.max(0, Math.round(clicks * avgLeadRate * multiplier));
    const conversions = Math.max(0, Math.round(clicks * avgConvRate * multiplier));
    const spend = Math.min(safeBudget, Math.round(safeBudget * (label === 'Prudent' ? 0.72 : label === 'Central' ? 0.9 : 1)));
    const estimatedViewsFromCtr =
      params.billingModel === 'CPV'
        ? Math.round((safeBudget / safeUnitPrice) * multiplier)
        : params.billingModel === 'CPM'
        ? Math.round(((safeBudget * 1000) / safeUnitPrice) * multiplier)
        : Math.round(clicks / Math.max(0.01, avgCtrRate));
    const resultsDenominator =
      params.billingModel === 'CPL'
        ? Math.max(1, leads)
        : params.billingModel === 'CPA'
        ? Math.max(1, conversions)
        : params.billingModel === 'CPV'
        ? Math.max(1, estimatedViewsFromCtr)
        : params.billingModel === 'CPM'
        ? Math.max(1, Math.round(estimatedViewsFromCtr / 1000))
        : params.billingModel === 'CPD'
        ? Math.max(1, Math.round(safeBudget / safeUnitPrice))
        : Math.max(1, clicks);

    const revMinor = conversions * orderVal;
    const roas = spend > 0 ? Number((revMinor / spend).toFixed(2)) : 0;
    const potentialReach = reachRow.total_reach > 0 ? Math.min(reachRow.total_reach, estimatedViewsFromCtr) : estimatedViewsFromCtr;

    return {
      label,
      potentialReach,
      measurableImpressions: measurableImpressionsSupported ? estimatedViewsFromCtr : null,
      estimatedClicks: clicks,
      estimatedLeads: leads,
      estimatedConversions: conversions,
      estimatedCostPerResultMinor: Math.round(spend / resultsDenominator),
      estimatedSpendMinor: spend,
      estimatedAttributableRevenueMinor: revMinor,
      estimatedRoas: roas,
    };
  };

  const result: ForecastResult = {
    id: randomUUID(),
    generatedAt: now,
    modelVersion: MODEL_VERSION,
    comparableCampaignsCount: comparableCount,
    dataPeriodLabel: comparableCount > 0 ? 'Historique plateforme réel consolidé' : 'Aucune campagne comparable clôturée',
    insufficientData,
    confidenceLevel: comparableCount >= 10 ? 'high' : comparableCount >= MIN_COMPARABLES_FOR_HIGH_CONFIDENCE ? 'medium' : 'low',
    recommendedTestBudgetMinor: insufficientData ? Math.min(safeBudget, safeUnitPrice * 50) : null,
    assumptions: [
      `Modèle de facturation : ${params.billingModel} (${safeUnitPrice} ${params.currency} / ${params.billingModel === 'CPV' ? 'vue documentée P3' : 'unité'})`,
      `Éditeurs compatibles détectés sur ${params.countryCode.toUpperCase()} (${params.channelType}) : ${reachRow.pub_count} · Portée estimée : ${reachRow.total_reach.toLocaleString('fr-FR')}`,
      ...(targetingActive && params.targeting
        ? [`Ciblage appliqué : ${summarizeTargetingGroup(params.targeting)}`]
        : []),
      ...(isViewBased
        ? [
            `Volume minimum officiel ${params.billingModel} : ${MIN_VIEWS_FOR_CPV_CPM.toLocaleString('fr-FR')} vues (budget plancher à ce tarif : ${Math.ceil(params.billingModel === 'CPV' ? safeUnitPrice * MIN_VIEWS_FOR_CPV_CPM : safeUnitPrice).toLocaleString('fr-FR')} ${params.currency}).`,
          ]
        : []),
      insufficientData
        ? 'Historique insuffisant : fourchettes basées sur des bornes prudentes de modèle et non sur des performances passées.'
        : `Taux moyens observés sur ${comparableCount} campagnes comparables : ${(avgLeadRate * 100).toFixed(1)}% leads, ${(avgConvRate * 100).toFixed(1)}% conversions.`,
    ],
    limits: [
      'Aucune garantie de résultat ni de revenu.',
      params.channelType === 'whatsapp_status'
        ? isViewBased
          ? 'Protocole WhatsAds P3 : les vues Statut WhatsApp facturables sont exclusivement issues de captures originales horodatées, vérifiées par WhatsAds Proof Intelligence (sans appeler ces compteurs « vues certifiées »). Les clics et conversions restent mesurés en P4 par Tracking WhatsAds.'
          : 'Sur CPC/CPL/CPA/Forfait, seuls les clics, leads et conversions (P4) sont facturés ; les vues observées peuvent être documentées via WhatsAds Proof Intelligence.'
        : params.channelType === 'tiktok'
        ? isViewBased
          ? 'Protocole WhatsAds TikTok P3 : les vues TikTok (view_count) proviennent des relevés API officiels et captures consenties, évaluées par WhatsAds Proof Intelligence (sans certification de spectateurs humains uniques). Les clics, leads et conversions sont mesurés séparément par WhatsAds Attribution.'
          : 'Sur TikTok (CPC/CPL/CPA/Forfait), les clics (lien en bio / QR), leads et ventes sont mesurés par WhatsAds Attribution ; les vues vidéo et l’évolution du compte (abonnés) sont suivies à titre informatif.'
        : params.channelType === 'youtube'
        ? (() => {
            const ytRules = getYouTubeProtectionRules();
            return isViewBased
              ? `Protocole WhatsAds YouTube Power-Boost (P3) : le CPV YouTube porte exclusivement sur les vues réelles sur la vidéo YouTube (≥ ${ytRules.minWatchSeconds}s de lecture Proof-of-Watch), et NON sur les vues Statut WhatsApp. Toutes les captures sont contrôlées par WhatsAds Proof Intelligence (OCR, dHash, anti-retouche).`
              : `Sur YouTube (CPA Abonnement/Like/Commentaire, CPC, CPL, Forfait, CPD) : les actions certifiées bénéficient d’une protection anti-triche ${ytRules.retentionDays} jours. Tout désabonnement dans les ${ytRules.retentionDays} jours rétrograde le Score de Confiance WhatsAds (-${ytRules.unsubscribePenaltyPts} pts) et récupère automatiquement les gains.`;
          })()
        : 'Mesure soumise aux règles de déduplication et d’anti-fraude Tracking WhatsAds.',
    ],
    currency: params.currency,
    scenarios: [
      buildScenario('Prudent', 0.65),
      buildScenario('Central', 0.92),
      buildScenario('Optimiste', 1.25),
    ],
  };

  db.prepare(`
    INSERT INTO forecasts (id, campaign_id, user_id, model_version, comparable_count, insufficient_data, confidence_level, payload_json, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    result.id,
    params.campaignId ?? null,
    params.userId,
    MODEL_VERSION,
    comparableCount,
    insufficientData ? 1 : 0,
    result.confidenceLevel,
    JSON.stringify(result),
    now
  );

  return result;
}

function buildSimulatorTargetingGroup(input: {
  interests?: string[];
  category?: string;
  language?: string;
  languages?: string[];
  ageBracket?: string;
  city?: string;
}): TargetingGroup | undefined {
  const conditions: TargetingGroup['conditions'] = [];
  const mergedInterests = Array.from(
    new Set([
      ...(input.interests || []).slice(0, 6),
      ...(input.category && input.category !== 'ALL' ? [input.category] : []),
    ])
  );
  if (mergedInterests.length > 0) {
    conditions.push({ id: 'sim_interest', field: 'interest', operator: 'in', values: mergedInterests });
  }

  const rawLangs = Array.isArray(input.languages) && input.languages.length > 0
    ? input.languages
    : input.language && input.language !== 'ALL'
    ? input.language.split(',').map((s) => s.trim()).filter(Boolean)
    : [];
  const cleanLangs = Array.from(
    new Set(rawLangs.map((l) => String(l).toLowerCase().trim()).filter((l) => l && l !== 'all'))
  );
  if (cleanLangs.length > 0) {
    conditions.push({ id: 'sim_language', field: 'language', operator: 'in', values: cleanLangs });
  }

  if (input.ageBracket && input.ageBracket !== 'ALL') {
    conditions.push({ id: 'sim_age', field: 'age_bracket', operator: 'in', values: [input.ageBracket] });
  }
  if (input.city && input.city.trim()) {
    conditions.push({ id: 'sim_city', field: 'city', operator: 'in', values: [input.city.trim()] });
  }
  if (conditions.length === 0) return undefined;
  return { id: 'sim_root', logic: 'AND', conditions };
}

function queryMatchingPublisherStats(params: {
  countryCode: string;
  channelType: string;
  targeting?: TargetingGroup;
}) {
  const db = getDb();
  const upperCountry = params.countryCode.toUpperCase();
  const countryPrefix = getDefaultPrefixForCountry(upperCountry);

  const pubRows = db
    .prepare(`
      SELECT pp.id, pp.country_code, pp.region, pp.city, pp.district, pp.bio,
             pp.contact_country_prefixes_json, pp.audience_country_weights_json, pp.measured_geo_json,
             pp.measured_hours_json, pp.calibration_clicks, pp.calibrated_at,
             pp.languages_json, pp.categories_json,
             pp.interests_json, pp.age_brackets_json, pp.education_levels_json, pp.professions_json,
             pp.accepted_formats_json, pp.refused_categories_json,
             pp.declared_audience_size,
             COALESCE(pc.declared_reach, pp.declared_audience_size) as effective_reach,
             pc.channel_type
      FROM publisher_profiles pp
      LEFT JOIN publisher_channels pc ON pc.publisher_id = pp.id AND pc.channel_type = ? AND pc.active = 1
      WHERE UPPER(pp.country_code) = UPPER(?)
         OR pp.contact_country_prefixes_json LIKE ?
         OR pp.audience_country_weights_json LIKE ?
         OR pp.measured_geo_json LIKE ?
    `)
    .all(params.channelType, upperCountry, `%"${countryPrefix}"%`, `%"${upperCountry}"%`, `%"${upperCountry}"%`) as Array<any>;

  const allChannels = db
    .prepare('SELECT publisher_id, channel_type FROM publisher_channels WHERE active = 1')
    .all() as Array<{ publisher_id: string; channel_type: string }>;
  const channelsByPub = new Map<string, string[]>();
  for (const ch of allChannels) {
    const arr = channelsByPub.get(ch.publisher_id) || [];
    arr.push(ch.channel_type);
    channelsByPub.set(ch.publisher_id, arr);
  }

  let matchedCount = 0;
  let totalMatchedReach = 0;

  for (const pr of pubRows) {
    const targetPub = { ...pr, channel_types: channelsByPub.get(pr.id) || (pr.channel_type ? [pr.channel_type] : []) };
    const evalRes = matchesPublisherTargeting(targetPub, params.targeting);
    if (evalRes.matched) {
      matchedCount += 1;
      const eff = getEffectiveCountryWeights(targetPub);
      const share = eff.weights[upperCountry];
      const countryFactor = share && share > 0 ? Math.max(0.1, Math.min(1, share / 100)) : 1;
      totalMatchedReach += Math.round((pr.effective_reach || 0) * evalRes.audienceFactor * countryFactor);
    }
  }

  const channelRow = db
    .prepare(`
      SELECT
        COUNT(DISTINCT publisher_id) as active_publishers_count,
        COALESCE(AVG(declared_reach), 1200) as avg_publisher_reach,
        COALESCE(SUM(declared_reach), 0) as total_reach
      FROM publisher_channels
      WHERE channel_type = ? AND active = 1
    `)
    .get(params.channelType) as { active_publishers_count: number; avg_publisher_reach: number; total_reach: number };

  const activePublishersCount = matchedCount > 0 ? matchedCount : Number(channelRow?.active_publishers_count || 0);
  const totalNetworkReach = totalMatchedReach > 0 ? totalMatchedReach : Number(channelRow?.total_reach || 0);
  const avgPublisherReach =
    matchedCount > 0
      ? Math.round(totalMatchedReach / matchedCount)
      : Math.round(Number(channelRow?.avg_publisher_reach || 1200));

  return {
    activePublishersCount,
    matchedPublishersCount: matchedCount,
    avgPublisherReach,
    totalNetworkReach,
  };
}

function resolveCountryCurrency(countryCode: string, fallback?: string): string {
  const db = getDb();
  const row = db
    .prepare('SELECT currency FROM countries_compliance WHERE UPPER(country_code) = UPPER(?) LIMIT 1')
    .get(countryCode) as { currency?: string } | undefined;
  return row?.currency || getDefaultCurrencyForCountryCode(countryCode) || fallback || 'USD';
}

function resolveChannelGoalRates(channelType: string, countryCode: string, currency: string) {
  const db = getDb();
  const ch = channelType.toLowerCase();
  const cc = countryCode.toUpperCase();

  if (ch === 'youtube') {
    const ytCfg = getYouTubeAdminConfig(currency);
    return {
      currency,
      pricePer1000ViewsMinor: ytCfg.pricePer1000ViewsMinor,
      followerOrSubPriceMinor: ytCfg.subscriberPriceMinor,
      likePriceMinor: ytCfg.likePriceMinor,
      commentPriceMinor: ytCfg.commentPriceMinor,
      source: 'ADMIN_YOUTUBE_SETTINGS',
    };
  }

  const ruleRows = db
    .prepare(`
      SELECT LOWER(billing_model) as bm, min_rate_minor, recommended_rate_minor, currency
      FROM pricing_rules
      WHERE channel_type = ? AND (UPPER(country_code) = ? OR UPPER(country_code) = 'ALL') AND active = 1
      ORDER BY CASE WHEN UPPER(country_code) = ? THEN 1 ELSE 2 END
    `)
    .all(ch, cc, cc) as Array<{ bm: string; min_rate_minor: number; recommended_rate_minor: number; currency: string }>;

  const byModel = new Map<string, { min: number; rec: number; cur: string }>();
  for (const r of ruleRows) {
    if (!byModel.has(r.bm)) {
      byModel.set(r.bm, { min: r.min_rate_minor, rec: r.recommended_rate_minor, cur: r.currency });
    }
  }

  const cpcRec = byModel.get('cpc')?.rec;
  const cpvRec = byModel.get('cpv')?.min;
  const cpmRec = byModel.get('cpm')?.min;
  const cpaMin = byModel.get('cpa')?.min;

  const fallbackXofViews1000 =
    ch === 'tiktok' ? 2500 : ch === 'instagram' ? 3500 : ch === 'facebook' ? 3000 : ch === 'telegram' ? 2500 : ch === 'whatsapp_channel' ? 2800 : 2500;
  const viewsPer1000 =
    cpvRec !== undefined
      ? Math.max(100, Math.round(cpvRec * 1000))
      : cpmRec !== undefined
      ? Math.max(100, Math.round(cpmRec))
      : convertXofMinorToCurrencyMinor(fallbackXofViews1000, currency);

  const followerPrice =
    ch === 'tiktok'
      ? Math.max(1, Math.round((cpcRec ?? convertXofMinorToCurrencyMinor(35, currency)) * 2.2))
      : cpaMin
      ? Math.max(1, Math.round(cpaMin * 0.12))
      : convertXofMinorToCurrencyMinor(75, currency);

  const likePrice = Math.max(
    1,
    Math.round((cpcRec ?? convertXofMinorToCurrencyMinor(30, currency)) * (ch === 'tiktok' ? 0.5 : 0.65))
  );
  const commentPrice = Math.max(
    1,
    Math.round((cpcRec ?? convertXofMinorToCurrencyMinor(35, currency)) * (ch === 'tiktok' ? 1.4 : 1.6))
  );

  return {
    currency,
    pricePer1000ViewsMinor: viewsPer1000,
    followerOrSubPriceMinor: followerPrice,
    likePriceMinor: likePrice,
    commentPriceMinor: commentPrice,
    source: ruleRows.length > 0 ? 'REAL_DB_PRICING_RULES' : 'PLATFORM_CURRENCY_BASELINE',
  };
}

function computeLaunchOptionsFactors(input: {
  channelType: string;
  objective?: string;
  creativeFormat?: string;
  durationDays?: number;
  autoRenew24h?: boolean;
  isFlashBrief?: boolean;
  isLocalBusiness?: boolean;
  isLiveCampaign?: boolean;
  retargetingEnabled?: boolean;
  abEnabled?: boolean;
  worthSchedulePreset?: string;
  maxBillableViewsCap?: number;
  ecomPlatform?: string;
  tiktokBioLink?: boolean;
  tiktokQrOverlay?: boolean;
}) {
  const days = Math.max(1, Math.min(365, Math.round(Number(input.durationDays || 1))));
  const autoRenewFactor = input.autoRenew24h && days > 1 ? 1 + Math.min(0.45, (days - 1) * 0.05) : 1;
  const format = String(input.creativeFormat || 'story_status').toLowerCase();
  const formatCtrBoost =
    format === 'video' || format === 'story_status'
      ? 1.12
      : format === 'qr_code' || format === 'local_offer'
      ? 1.15
      : format === 'interstitial'
      ? 1.18
      : format === 'native' || format === 'article_sponsorise' || format === 'direct_deal'
      ? 1.11
      : format === 'audio'
      ? 1.07
      : 1;
  const abCtrBoost = input.abEnabled ? 1.15 : 1;
  const localBoost = input.isLocalBusiness ? 1.08 : 1;
  const ecomBoost = input.ecomPlatform && input.ecomPlatform !== 'none' ? 1.12 : 1;
  const retargetBoost = input.retargetingEnabled ? 1.18 : 1;
  const tiktokLinkBoost =
    input.channelType === 'tiktok'
      ? (input.tiktokBioLink !== false ? 1.08 : 1) * (input.tiktokQrOverlay ? 1.07 : 1)
      : 1;
  const scheduleTrustFactor =
    input.worthSchedulePreset === 'high_assurance'
      ? 1.08
      : input.worthSchedulePreset === 'express_2h_12h_24h'
      ? 1.04
      : 1;
  const flashSpeedLabel = input.isFlashBrief ? 'Diffusion prioritaire temps réel (< 15 min)' : 'Matching standard méritocratique';

  const activeLabels: string[] = [];
  if (input.objective) activeLabels.push(`Objectif: ${input.objective}`);
  if (input.creativeFormat) activeLabels.push(`Format: ${input.creativeFormat}`);
  activeLabels.push(`${days}j`);
  if (input.autoRenew24h && days > 1) activeLabels.push('Auto-renouvellement 24h');
  if (input.isFlashBrief) activeLabels.push('Flash Brief Urgent');
  if (input.isLocalBusiness) activeLabels.push('QR Local Boutique');
  if (input.isLiveCampaign) activeLabels.push('Campagne en direct');
  if (input.retargetingEnabled) activeLabels.push('Retargeting Éthique');
  if (input.abEnabled) activeLabels.push('Tests A/B');
  if (input.worthSchedulePreset && ['whatsapp_status', 'tiktok', 'youtube'].includes(input.channelType)) {
    activeLabels.push(`Preuves P3: ${input.worthSchedulePreset}`);
  }
  if (input.maxBillableViewsCap && input.maxBillableViewsCap > 0) {
    activeLabels.push(`Plafond: ${input.maxBillableViewsCap.toLocaleString('fr-FR')} vues`);
  }
  if (input.ecomPlatform && input.ecomPlatform !== 'none') activeLabels.push(`CAPI: ${input.ecomPlatform}`);
  if (input.channelType === 'tiktok') {
    if (input.tiktokBioLink !== false) activeLabels.push('Lien Bio');
    if (input.tiktokQrOverlay) activeLabels.push('QR Vidéo');
  }

  return {
    days,
    autoRenewFactor,
    ctrLiftMultiplier: Number((formatCtrBoost * abCtrBoost * tiktokLinkBoost * (input.retargetingEnabled ? 1.1 : 1)).toFixed(3)),
    conversionLiftMultiplier: Number((localBoost * ecomBoost * scheduleTrustFactor * retargetBoost).toFixed(3)),
    flashSpeedLabel,
    appliedOptionsSummary: activeLabels.join(' · '),
  };
}

export function simulatePublisherRevenue(input: {
  declaredAudience: number;
  campaignsPerMonth: number;
  unitRateMinor?: number;
  estimatedUnitsPerCampaign?: number;
  commissionBps?: number;
  payoutFeeBps?: number;
  validationDelayDays?: number;
  billingModel?: string;
  channelType?: string;
  countryCode?: string;
  interests?: string[];
  category?: string;
  language?: string;
  ageBracket?: string;
  city?: string;
  // Campaign launch options & social objectives
  objective?: string;
  creativeFormat?: string;
  durationDays?: number;
  autoRenew24h?: boolean;
  isFlashBrief?: boolean;
  isLocalBusiness?: boolean;
  isLiveCampaign?: boolean;
  retargetingEnabled?: boolean;
  abEnabled?: boolean;
  worthSchedulePreset?: string;
  maxBillableViewsCap?: number;
  ecomPlatform?: string;
  youtubePack?: string;
  youtubeActionType?: string;
  targetViews?: number;
  targetSubscribers?: number;
  targetFollowers?: number;
  targetLikes?: number;
  targetComments?: number;
  tiktokBioLink?: boolean;
  tiktokQrOverlay?: boolean;
  webSharePct?: number;
  webBrandSafety?: string;
  webSmartLinkEnabled?: boolean;
  webSdkEnabled?: boolean;
}) {
  const db = getDb();
  const bm = String(input.billingModel || 'CPV').toUpperCase();
  const ch = String(input.channelType || 'whatsapp_status').toLowerCase();
  const cc = String(input.countryCode || 'BJ').toUpperCase();
  const currency = resolveCountryCurrency(cc, 'XOF');

  const realRule = db
    .prepare("SELECT min_rate_minor, recommended_rate_minor, max_rate_minor, currency FROM pricing_rules WHERE channel_type = ? AND LOWER(billing_model) = ? AND (country_code = ? OR country_code = 'ALL') AND active = 1 ORDER BY CASE WHEN country_code = ? THEN 1 ELSE 2 END LIMIT 1")
    .get(ch, bm.toLowerCase(), cc, cc) as
    | { min_rate_minor: number; recommended_rate_minor: number; max_rate_minor: number; currency: string }
    | undefined;

  const currencyPolicy = getCurrencyPricingPolicy(realRule?.currency || currency);
  const baseUnitRate =
    realRule?.recommended_rate_minor ??
    (bm === 'CPV'
      ? currencyPolicy.minCpvMinor
      : bm === 'CPM'
      ? currencyPolicy.minCpmMinor
      : bm === 'FORFAIT'
      ? Math.round(currencyPolicy.minCpdMinor * 2)
      : bm === 'CPD'
      ? currencyPolicy.minCpdMinor
      : currencyPolicy.minCpcMinor);

  // Légère modulation réaliste selon la précision de niche (intérêts / catégorie / langue)
  const criteriaCount =
    (input.interests?.length || 0) +
    (input.category && input.category !== 'ALL' ? 1 : 0) +
    (input.language && input.language !== 'ALL' ? 1 : 0) +
    (input.ageBracket && input.ageBracket !== 'ALL' ? 1 : 0) +
    (input.city?.trim() ? 1 : 0);
  const precisionBonusFactor = criteriaCount > 0 ? Math.min(1.25, 1 + criteriaCount * 0.05) : 1;
  const unitRate =
    input.unitRateMinor && input.unitRateMinor > 0
      ? Number(input.unitRateMinor)
      : Number((baseUnitRate * precisionBonusFactor).toFixed(2));

  const effectiveCurrency = realRule?.currency || currency;
  const audience = Math.max(50, Number(input.declaredAudience || 500));
  const launchFactors = computeLaunchOptionsFactors({
    channelType: ch,
    objective: input.objective,
    creativeFormat: input.creativeFormat,
    durationDays: input.durationDays,
    autoRenew24h: input.autoRenew24h,
    isFlashBrief: input.isFlashBrief,
    isLocalBusiness: input.isLocalBusiness,
    isLiveCampaign: input.isLiveCampaign,
    retargetingEnabled: input.retargetingEnabled,
    abEnabled: input.abEnabled,
    worthSchedulePreset: input.worthSchedulePreset,
    maxBillableViewsCap: input.maxBillableViewsCap,
    ecomPlatform: input.ecomPlatform,
    tiktokBioLink: input.tiktokBioLink,
    tiktokQrOverlay: input.tiktokQrOverlay,
  });

  const goalRates = resolveChannelGoalRates(ch, cc, effectiveCurrency);
  const targetViews = Math.max(0, Math.round(Number(input.targetViews ?? 0)));
  const targetSubsOrFollowers = Math.max(0, Math.round(Number(input.targetSubscribers ?? input.targetFollowers ?? 0)));
  const targetLikes = Math.max(0, Math.round(Number(input.targetLikes ?? 0)));
  const targetComments = Math.max(0, Math.round(Number(input.targetComments ?? 0)));
  const hasExplicitGoals = targetViews > 0 || targetSubsOrFollowers > 0 || targetLikes > 0 || targetComments > 0;

  let calculatedUnitsPerCampaign = input.estimatedUnitsPerCampaign || 0;
  let unitLabel = 'vues documentées P3';

  const ytRulesForSim = ch === 'youtube' ? getYouTubeProtectionRules() : null;
  if (!calculatedUnitsPerCampaign || calculatedUnitsPerCampaign <= 0) {
    if (bm === 'CPV') {
      calculatedUnitsPerCampaign = targetViews > 0 ? Math.min(audience, targetViews) : Math.round(audience * 0.7);
      unitLabel = ch === 'youtube' ? `vues vidéo YT (≥ ${ytRulesForSim?.minWatchSeconds ?? 30}s)` : ch === 'tiktok' ? 'vues vidéo 9:16' : 'vues documentées';
    } else if (bm === 'CPM') {
      const refViews = targetViews > 0 ? Math.min(audience * 1.5, targetViews) : audience * 0.7;
      calculatedUnitsPerCampaign = Math.max(0.1, Number((refViews / 1000).toFixed(2)));
      unitLabel = 'k-vues (1 000 vues)';
    } else if (bm === 'CPC') {
      calculatedUnitsPerCampaign = Math.max(5, Math.round(audience * 0.065 * launchFactors.ctrLiftMultiplier));
      unitLabel = 'clics qualifiés';
    } else if (bm === 'FORFAIT') {
      calculatedUnitsPerCampaign = 1;
      unitLabel = 'diffusion(s)';
    } else if (bm === 'CPD') {
      calculatedUnitsPerCampaign = launchFactors.days;
      unitLabel = 'jour(s) de diffusion';
    } else if (bm === 'CPL') {
      calculatedUnitsPerCampaign = Math.max(1, Math.round(audience * 0.015 * launchFactors.conversionLiftMultiplier));
      unitLabel = 'prospects';
    } else if (bm === 'HYBRIDE') {
      calculatedUnitsPerCampaign = Math.max(5, Math.round(audience * 0.065 * launchFactors.ctrLiftMultiplier));
      unitLabel = 'clics + ventes bonus';
    } else {
      calculatedUnitsPerCampaign = Math.max(
        1,
        targetSubsOrFollowers > 0 ? Math.min(Math.round(audience * 0.25), targetSubsOrFollowers) : Math.round(audience * 0.005)
      );
      unitLabel = ch === 'youtube' ? `actions / abonnés ${ytRulesForSim?.retentionDays ?? 30}j` : 'conversions';
    }
  }

  // Real objective reward bonus per mission when channel goals are configured (YouTube, TikTok, IG, FB, Telegram)
  let perMissionGoalsGrossMinor = 0;
  if (hasExplicitGoals) {
    if (ch === 'youtube') {
      const ytBreakdown = calculateYouTubeProrataBreakdown({
        packId: input.youtubePack,
        targetViews: Math.min(audience, targetViews),
        targetSubscribers: Math.min(Math.max(1, Math.round(audience * 0.15)), targetSubsOrFollowers),
        targetLikes: Math.min(Math.max(1, Math.round(audience * 0.3)), targetLikes),
        targetComments: Math.min(Math.max(1, Math.round(audience * 0.1)), targetComments),
        currency: effectiveCurrency,
        billingModel: bm,
      });
      perMissionGoalsGrossMinor = ytBreakdown.totalBudgetMinor;
    } else {
      const achievViews = Math.min(audience, targetViews);
      const achievFollowers = Math.min(Math.max(1, Math.round(audience * 0.2)), targetSubsOrFollowers);
      const achievLikes = Math.min(Math.max(1, Math.round(audience * 0.35)), targetLikes);
      const achievComments = Math.min(Math.max(1, Math.round(audience * 0.1)), targetComments);
      perMissionGoalsGrossMinor =
        Math.round((achievViews / 1000) * goalRates.pricePer1000ViewsMinor) +
        Math.round(achievFollowers * goalRates.followerOrSubPriceMinor) +
        Math.round(achievLikes * goalRates.likePriceMinor) +
        Math.round(achievComments * goalRates.commentPriceMinor);
    }
  }

  const split = computeEffectiveCommissionBps(bm);
  const payoutRow = db
    .prepare("SELECT value FROM system_settings WHERE key IN ('payout_fee_bps', 'payout_late_sla_hours')")
    .all() as Array<{ key: string; value: string }>;
  const settingsMap = Object.fromEntries(payoutRow.map((r) => [r.key, r.value]));
  const configuredPayoutBps = Math.max(0, Math.min(1000, Math.round(Number(settingsMap.payout_fee_bps ?? 150))));

  const webAdaptiveSharePct =
    ch === 'web_partner'
      ? Math.max(65, Math.min(85, Math.round(Number(input.webSharePct || 75))))
      : null;

  const baseGrossMinor = Math.max(
    0,
    Math.round(input.campaignsPerMonth * calculatedUnitsPerCampaign * unitRate * (bm === 'CPD' ? 1 : launchFactors.autoRenewFactor))
  );
  const flashBonusMinor = input.isFlashBrief ? Math.round(baseGrossMinor * 0.08) : 0;
  const webEcosystemBonusMinor =
    ch === 'web_partner'
      ? Math.round(baseGrossMinor * ((input.webSmartLinkEnabled ? 0.06 : 0) + (input.webSdkEnabled ? 0.09 : 0)))
      : 0;
  const goalsGrossTotalMinor = hasExplicitGoals ? Math.round(perMissionGoalsGrossMinor * Math.max(1, input.campaignsPerMonth * 0.35)) : 0;
  const grossMinor =
    hasExplicitGoals && ['youtube', 'tiktok'].includes(ch)
      ? Math.max(baseGrossMinor, goalsGrossTotalMinor) + flashBonusMinor
      : baseGrossMinor + Math.round(goalsGrossTotalMinor * 0.35) + flashBonusMinor + webEcosystemBonusMinor;

  const commBps =
    input.commissionBps !== undefined
      ? input.commissionBps
      : webAdaptiveSharePct !== null
      ? Math.round((100 - webAdaptiveSharePct) * 100)
      : split.commissionBps;
  const commissionMinor = Math.round((grossMinor * commBps) / 10000);
  const payoutBps = input.payoutFeeBps !== undefined ? input.payoutFeeBps : configuredPayoutBps;
  const feeMinor = Math.round(((grossMinor - commissionMinor) * payoutBps) / 10000);
  const netMinor = Math.max(0, grossMinor - commissionMinor - feeMinor);
  const totalUnits = Math.max(1, Number(input.campaignsPerMonth || 1) * calculatedUnitsPerCampaign);
  const netPerUnitMinor = Number((netMinor / totalUnits).toFixed(2));
  const goalsNetBonusMinor = hasExplicitGoals ? Math.max(0, Math.round(goalsGrossTotalMinor * (1 - commBps / 10000) * (1 - payoutBps / 10000))) : 0;

  const webOptSummary =
    ch === 'web_partner'
      ? [
          `Part Éditeur ${webAdaptiveSharePct}%`,
          input.webBrandSafety ? `Brand Safety: ${input.webBrandSafety}` : '',
          input.webSmartLinkEnabled ? 'Smart Link & QR' : '',
          input.webSdkEnabled ? 'App SDK / Web CAPI' : '',
        ]
          .filter(Boolean)
          .join(' · ')
      : '';

  return {
    dataClassification: 'SIMULATION_HYPOTHETIQUE_SANS_CREDIT_WALLET',
    billingModel: bm,
    channelType: ch,
    countryCode: cc,
    currency: effectiveCurrency,
    declaredAudience: audience,
    campaignsPerMonth: input.campaignsPerMonth,
    unitRateMinor: unitRate,
    estimatedUnitsPerCampaign: calculatedUnitsPerCampaign,
    unitLabel,
    grossMinor,
    feeMinor,
    netMinor,
    netPerUnitMinor,
    goalsNetBonusMinor,
    webPublisherSharePct: webAdaptiveSharePct ?? undefined,
    pendingValidationMinor: netMinor,
    potentiallyAvailableMinor: netMinor,
    validationDelayDays: input.validationDelayDays || 1,
    matchedPricingRule: realRule || null,
    appliedOptionsSummary: [launchFactors.appliedOptionsSummary, webOptSummary].filter(Boolean).join(' · '),
    disclaimer: 'Simulation indicative calculée selon les barèmes actifs de la zone, vos objectifs sélectionnés et les frais de transfert Mobile Money. Aucun wallet n’est modifié.',
  };
}

export function simulateAdvertiserProfitability(input: {
  budgetMinor: number;
  unitPriceMinor?: number;
  productSalePriceMinor: number;
  marginPercent: number;
  conversionRatePercent: number;
  leadRatePercent: number;
  billingModel?: string;
  channelType?: string;
  countryCode?: string;
  targetCountries?: string[];
  billingCurrency?: string;
  billingCountryCode?: string;
  interests?: string[];
  category?: string;
  language?: string;
  languages?: string[];
  ageBracket?: string;
  city?: string;
  // Campaign launch options & social objectives
  objective?: string;
  creativeFormat?: string;
  durationDays?: number;
  autoRenew24h?: boolean;
  isFlashBrief?: boolean;
  isLocalBusiness?: boolean;
  isLiveCampaign?: boolean;
  retargetingEnabled?: boolean;
  abEnabled?: boolean;
  worthSchedulePreset?: string;
  maxBillableViewsCap?: number;
  ecomPlatform?: string;
  youtubePack?: string;
  youtubeActionType?: string;
  targetViews?: number;
  targetSubscribers?: number;
  targetFollowers?: number;
  targetLikes?: number;
  targetComments?: number;
  tiktokBioLink?: boolean;
  tiktokQrOverlay?: boolean;
  syncGoalsToBudget?: boolean;
  webSharePct?: number;
  webBrandSafety?: string;
  webSmartLinkEnabled?: boolean;
  webSdkEnabled?: boolean;
}) {
  const db = getDb();
  const bm = String(input.billingModel || 'CPV').toUpperCase();
  const ch = String(input.channelType || 'whatsapp_status').toLowerCase();
  const cleanedTargets = Array.from(
    new Set(
      (Array.isArray(input.targetCountries) && input.targetCountries.length > 0
        ? input.targetCountries
        : [input.countryCode || 'BJ']
      )
        .map((c) => String(c || '').trim().toUpperCase().slice(0, 2))
        .filter((c) => /^[A-Z]{2}$/.test(c))
    )
  );
  const targetCountries = cleanedTargets.length > 0 ? cleanedTargets : ['BJ'];
  const cc = targetCountries[0];
  const targetDefaultCurrency = resolveCountryCurrency(cc, 'XOF');

  const targetingGroup = buildSimulatorTargetingGroup({
    interests: input.interests,
    category: input.category,
    language: input.language,
    languages: input.languages,
    ageBracket: input.ageBracket,
    city: input.city,
  });

  // Recherche multi-critères de tarification si un intérêt ou une ville est renseigné (Pays cible Y)
  const firstInterest = input.interests?.[0] || 'ALL';
  const cityParam = input.city?.trim() || 'ALL';
  const realRule = db
    .prepare(`
      SELECT min_rate_minor, recommended_rate_minor, max_rate_minor, currency
      FROM pricing_rules
      WHERE channel_type = ?
        AND LOWER(billing_model) = ?
        AND (country_code = ? OR country_code = 'ALL')
        AND (interest = ? OR interest = 'ALL')
        AND (city = ? OR city = 'ALL')
        AND active = 1
      ORDER BY
        CASE WHEN country_code = ? THEN 1 ELSE 2 END,
        CASE WHEN interest = ? AND interest != 'ALL' THEN 1 ELSE 2 END,
        CASE WHEN city = ? AND city != 'ALL' THEN 1 ELSE 2 END
      LIMIT 1
    `)
    .get(ch, bm.toLowerCase(), cc, firstInterest, cityParam, cc, firstInterest, cityParam) as
    | { min_rate_minor: number; recommended_rate_minor: number; max_rate_minor: number; currency: string }
    | undefined;

  const targetMarketCurrency = normalizeCurrencyCode(realRule?.currency || targetDefaultCurrency);
  const billingCurrency = input.billingCurrency
    ? normalizeCurrencyCode(input.billingCurrency)
    : targetMarketCurrency;
  const effectiveCurrency = billingCurrency;
  const fxInfo = getExchangeRateInfo(targetMarketCurrency, billingCurrency);

  const pubStatsList = targetCountries.map((tcc) =>
    queryMatchingPublisherStats({
      countryCode: tcc,
      channelType: ch,
      targeting: targetingGroup,
    })
  );
  const pubStats =
    pubStatsList.length <= 1
      ? pubStatsList[0]
      : {
          activePublishersCount: pubStatsList.reduce((s, p) => s + p.activePublishersCount, 0),
          matchedPublishersCount: pubStatsList.reduce((s, p) => s + p.matchedPublishersCount, 0),
          avgPublisherReach: Math.round(
            pubStatsList.reduce((s, p) => s + p.avgPublisherReach, 0) / Math.max(1, pubStatsList.length)
          ),
          totalNetworkReach: pubStatsList.reduce((s, p) => s + p.totalNetworkReach, 0),
        };

  const launchFactors = computeLaunchOptionsFactors({
    channelType: ch,
    objective: input.objective,
    creativeFormat: input.creativeFormat,
    durationDays: input.durationDays,
    autoRenew24h: input.autoRenew24h,
    isFlashBrief: input.isFlashBrief,
    isLocalBusiness: input.isLocalBusiness,
    isLiveCampaign: input.isLiveCampaign,
    retargetingEnabled: input.retargetingEnabled,
    abEnabled: input.abEnabled,
    worthSchedulePreset: input.worthSchedulePreset,
    maxBillableViewsCap: input.maxBillableViewsCap,
    ecomPlatform: input.ecomPlatform,
    tiktokBioLink: input.tiktokBioLink,
    tiktokQrOverlay: input.tiktokQrOverlay,
  });

  const rawGoalRates = resolveChannelGoalRates(
    ch,
    cc,
    ch === 'youtube' ? effectiveCurrency : targetMarketCurrency
  );
  const goalRates =
    ch !== 'youtube' && targetMarketCurrency !== effectiveCurrency
      ? {
          ...rawGoalRates,
          currency: effectiveCurrency,
          pricePer1000ViewsMinor: convertCurrencyMinor(rawGoalRates.pricePer1000ViewsMinor, targetMarketCurrency, effectiveCurrency),
          followerOrSubPriceMinor: convertCurrencyMinor(rawGoalRates.followerOrSubPriceMinor, targetMarketCurrency, effectiveCurrency),
          likePriceMinor: convertCurrencyMinor(rawGoalRates.likePriceMinor, targetMarketCurrency, effectiveCurrency),
          commentPriceMinor: convertCurrencyMinor(rawGoalRates.commentPriceMinor, targetMarketCurrency, effectiveCurrency),
        }
      : rawGoalRates;
  const targetViews = Math.max(0, Math.round(Number(input.targetViews ?? 0)));
  const isViewModel = bm === 'CPV' || bm === 'CPM';
  const effectiveTargetViews =
    isViewModel && targetViews > 0 && targetViews < MIN_VIEWS_FOR_CPV_CPM ? MIN_VIEWS_FOR_CPV_CPM : targetViews;
  const targetFollowers = Math.max(0, Math.round(Number(input.targetSubscribers ?? input.targetFollowers ?? 0)));
  const targetLikes = Math.max(0, Math.round(Number(input.targetLikes ?? 0)));
  const targetComments = Math.max(0, Math.round(Number(input.targetComments ?? 0)));
  const hasExplicitGoals = effectiveTargetViews > 0 || targetFollowers > 0 || targetLikes > 0 || targetComments > 0;

  let goalsBreakdown: {
    packId?: string;
    packLabel?: string;
    pricePer1000ViewsMinor: number;
    followerOrSubPriceMinor: number;
    likePriceMinor: number;
    commentPriceMinor: number;
    targetViews: number;
    targetFollowers: number;
    targetLikes: number;
    targetComments: number;
    viewsCostMinor: number;
    followersCostMinor: number;
    likesCostMinor: number;
    commentsCostMinor: number;
    totalGoalsBudgetMinor: number;
    pricingSource: string;
  } | null = null;

  if (ch === 'youtube') {
    const ytBreakdown = calculateYouTubeProrataBreakdown({
      packId: input.youtubePack,
      targetViews: effectiveTargetViews,
      targetSubscribers: targetFollowers,
      targetLikes,
      targetComments,
      currency: effectiveCurrency,
      billingModel: bm,
    });
    goalsBreakdown = {
      packId: ytBreakdown.packId,
      packLabel: ytBreakdown.packLabel,
      pricePer1000ViewsMinor: ytBreakdown.pricePer1000ViewsMinor,
      followerOrSubPriceMinor: ytBreakdown.subscriberPriceMinor,
      likePriceMinor: ytBreakdown.likePriceMinor,
      commentPriceMinor: ytBreakdown.commentPriceMinor,
      targetViews: ytBreakdown.targetViews,
      targetFollowers: ytBreakdown.targetSubscribers,
      targetLikes: ytBreakdown.targetLikes,
      targetComments: ytBreakdown.targetComments,
      viewsCostMinor: ytBreakdown.viewsCostMinor,
      followersCostMinor: ytBreakdown.subscribersCostMinor,
      likesCostMinor: ytBreakdown.likesCostMinor,
      commentsCostMinor: ytBreakdown.commentsCostMinor,
      totalGoalsBudgetMinor: ytBreakdown.totalBudgetMinor,
      pricingSource: goalRates.source,
    };
  } else if (hasExplicitGoals || ['tiktok', 'instagram', 'facebook', 'telegram', 'whatsapp_channel'].includes(ch)) {
    const viewsCostMinor = Math.round((effectiveTargetViews / 1000) * goalRates.pricePer1000ViewsMinor);
    const followersCostMinor = Math.round(targetFollowers * goalRates.followerOrSubPriceMinor);
    const likesCostMinor = Math.round(targetLikes * goalRates.likePriceMinor);
    const commentsCostMinor = Math.round(targetComments * goalRates.commentPriceMinor);
    goalsBreakdown = {
      pricePer1000ViewsMinor: goalRates.pricePer1000ViewsMinor,
      followerOrSubPriceMinor: goalRates.followerOrSubPriceMinor,
      likePriceMinor: goalRates.likePriceMinor,
      commentPriceMinor: goalRates.commentPriceMinor,
      targetViews: effectiveTargetViews,
      targetFollowers,
      targetLikes,
      targetComments,
      viewsCostMinor,
      followersCostMinor,
      likesCostMinor,
      commentsCostMinor,
      totalGoalsBudgetMinor: viewsCostMinor + followersCostMinor + likesCostMinor + commentsCostMinor,
      pricingSource: goalRates.source,
    };
  }

  const criteriaCount = targetingGroup?.conditions.length || 0;
  const precisionMultiplier = criteriaCount > 0 ? Math.min(1.3, 1 + criteriaCount * 0.06) : 1;

  const targetCurrencyPolicy = getCurrencyPricingPolicy(targetMarketCurrency);
  const rawDefaultTargetRate =
    realRule?.recommended_rate_minor ??
    (bm === 'CPV'
      ? targetCurrencyPolicy.minCpvMinor
      : bm === 'CPM'
      ? targetCurrencyPolicy.minCpmMinor
      : bm === 'FORFAIT'
      ? Math.round(targetCurrencyPolicy.minCpdMinor * 2)
      : bm === 'CPD'
      ? targetCurrencyPolicy.minCpdMinor
      : targetCurrencyPolicy.minCpcMinor);
  const defaultUnitRate = convertCurrencyMinor(rawDefaultTargetRate, targetMarketCurrency, effectiveCurrency, {
    allowDecimals: true,
  });
  const convertedMinRate = realRule?.min_rate_minor
    ? convertCurrencyMinor(realRule.min_rate_minor, targetMarketCurrency, effectiveCurrency, { allowDecimals: true })
    : defaultUnitRate;
  const safeUnitPrice =
    input.unitPriceMinor && Number(input.unitPriceMinor) > 0
      ? Number(input.unitPriceMinor)
      : Number((defaultUnitRate * precisionMultiplier).toFixed(2));

  const minViewsRequired = isViewModel ? MIN_VIEWS_FOR_CPV_CPM : null;
  const minBudgetFor1000ViewsMinor =
    bm === 'CPV'
      ? Math.ceil(safeUnitPrice * MIN_VIEWS_FOR_CPV_CPM)
      : bm === 'CPM'
      ? Math.ceil(safeUnitPrice)
      : 0;

  const rawBudget = Math.max(0, Math.round(input.budgetMinor));
  const unsyncedBudget =
    input.syncGoalsToBudget && goalsBreakdown && goalsBreakdown.totalGoalsBudgetMinor > 0
      ? goalsBreakdown.totalGoalsBudgetMinor
      : rawBudget;
  const safeBudget = isViewModel ? Math.max(unsyncedBudget, minBudgetFor1000ViewsMinor) : unsyncedBudget;
  const minimumViewsClamped = isViewModel && unsyncedBudget < minBudgetFor1000ViewsMinor;

  let estimatedViews = 0;
  let estimatedClicks = 0;
  let estimatedLeads = 0;
  let estimatedConversions = 0;
  let estimatedDays = launchFactors.days;
  let estimatedFollowers = 0;
  let estimatedLikes = 0;
  let estimatedComments = 0;

  const webLift =
    ch === 'web_partner'
      ? (input.webSmartLinkEnabled ? 1.12 : 1) * (input.webSdkEnabled ? 1.14 : 1)
      : 1;
  const webConvLift =
    ch === 'web_partner'
      ? (input.webSmartLinkEnabled ? 1.1 : 1) * (input.webSdkEnabled ? 1.15 : 1)
      : 1;
  const channelBaseCtr =
    ch === 'whatsapp_status' || ch === 'whatsapp_channel' || ch === 'telegram'
      ? 0.032
      : ch === 'tiktok' || ch === 'instagram' || ch === 'facebook' || ch === 'youtube'
      ? 0.024
      : ch === 'web_partner'
      ? 0.026
      : 0.02;
  const baseCtr =
    criteriaCount > 0 ? Math.min(channelBaseCtr + 0.022, channelBaseCtr + criteriaCount * 0.004) : channelBaseCtr;
  const avgCtr = Math.min(0.14, baseCtr * launchFactors.ctrLiftMultiplier * webLift);
  const effConvRate = Math.min(0.65, (input.conversionRatePercent / 100) * launchFactors.conversionLiftMultiplier * webConvLift);

  if (hasExplicitGoals && goalsBreakdown && goalsBreakdown.totalGoalsBudgetMinor > 0) {
    const budgetScale = safeBudget > 0 ? safeBudget / Math.max(1, goalsBreakdown.totalGoalsBudgetMinor) : 1;
    const scaleFactor = input.syncGoalsToBudget ? 1 : Math.max(0.1, budgetScale);
    estimatedViews = Math.round(effectiveTargetViews * scaleFactor);
    if (isViewModel && effectiveTargetViews > 0 && estimatedViews < MIN_VIEWS_FOR_CPV_CPM) {
      estimatedViews = MIN_VIEWS_FOR_CPV_CPM;
    }
    estimatedFollowers = Math.round(targetFollowers * scaleFactor);
    estimatedLikes = Math.round(targetLikes * scaleFactor);
    estimatedComments = Math.round(targetComments * scaleFactor);

    const engagementTraffic = Math.round(
      estimatedViews * avgCtr + estimatedFollowers * 0.35 + estimatedLikes * 0.12 + estimatedComments * 0.45
    );
    estimatedClicks = Math.max(0, engagementTraffic);
    estimatedLeads = Math.round(estimatedClicks * (input.leadRatePercent / 100));
    estimatedConversions = Math.round(estimatedClicks * effConvRate);
  } else if (bm === 'CPV') {
    estimatedViews = safeUnitPrice > 0 ? Math.floor(safeBudget / safeUnitPrice) : 0;
    estimatedClicks = Math.round(estimatedViews * avgCtr);
    estimatedLeads = Math.round(estimatedClicks * (input.leadRatePercent / 100));
    estimatedConversions = Math.round(estimatedClicks * effConvRate);
  } else if (bm === 'CPM') {
    estimatedViews = safeUnitPrice > 0 ? Math.floor((safeBudget * 1000) / safeUnitPrice) : 0;
    estimatedClicks = Math.round(estimatedViews * avgCtr);
    estimatedLeads = Math.round(estimatedClicks * (input.leadRatePercent / 100));
    estimatedConversions = Math.round(estimatedClicks * effConvRate);
  } else if (bm === 'CPC') {
    estimatedClicks = safeUnitPrice > 0 ? Math.floor(safeBudget / safeUnitPrice) : 0;
    estimatedViews = Math.round(estimatedClicks / avgCtr);
    estimatedLeads = Math.round(estimatedClicks * (input.leadRatePercent / 100));
    estimatedConversions = Math.round(estimatedClicks * effConvRate);
  } else if (bm === 'CPL') {
    estimatedLeads = safeUnitPrice > 0 ? Math.floor(safeBudget / safeUnitPrice) : 0;
    estimatedClicks = Math.round(estimatedLeads / Math.max(0.01, input.leadRatePercent / 100));
    estimatedViews = Math.round(estimatedClicks / avgCtr);
    estimatedConversions = Math.round(estimatedLeads * effConvRate);
  } else if (bm === 'CPA') {
    estimatedConversions = safeUnitPrice > 0 ? Math.floor(safeBudget / safeUnitPrice) : 0;
    estimatedLeads = Math.round(estimatedConversions * 3.5);
    estimatedClicks = Math.round(estimatedConversions / Math.max(0.005, effConvRate));
    estimatedViews = Math.round(estimatedClicks / avgCtr);
  } else if (bm === 'FORFAIT') {
    const publications = safeUnitPrice > 0 ? Math.floor(safeBudget / safeUnitPrice) : 0;
    const avgReach = Math.max(300, Math.round(pubStats.avgPublisherReach || 1200));
    estimatedViews = Math.round(publications * avgReach * launchFactors.autoRenewFactor);
    estimatedClicks = Math.round(estimatedViews * avgCtr);
    estimatedLeads = Math.round(estimatedClicks * (input.leadRatePercent / 100));
    estimatedConversions = Math.round(estimatedClicks * effConvRate);
  } else if (bm === 'CPD') {
    estimatedDays = safeUnitPrice > 0 ? Math.floor(safeBudget / safeUnitPrice) : launchFactors.days;
    const avgDailyReach = Math.max(350, Math.round((pubStats.avgPublisherReach || 1200) * 0.72));
    estimatedViews = estimatedDays * avgDailyReach;
    estimatedClicks = Math.round(estimatedViews * avgCtr);
    estimatedLeads = Math.round(estimatedClicks * (input.leadRatePercent / 100));
    estimatedConversions = Math.round(estimatedClicks * effConvRate);
  } else if (bm === 'HYBRIDE') {
    estimatedClicks = safeUnitPrice > 0 ? Math.floor((safeBudget * 0.7) / safeUnitPrice) : 0;
    estimatedViews = Math.round(estimatedClicks / avgCtr);
    estimatedLeads = Math.round(estimatedClicks * (input.leadRatePercent / 100));
    estimatedConversions = Math.round(estimatedClicks * effConvRate * 1.1);
  } else {
    estimatedClicks = safeUnitPrice > 0 ? Math.floor(safeBudget / safeUnitPrice) : 0;
    estimatedViews = Math.round(estimatedClicks / avgCtr);
    estimatedLeads = Math.round(estimatedClicks * (input.leadRatePercent / 100));
    estimatedConversions = Math.round(estimatedClicks * effConvRate);
  }

  // Apply P3 billable views cap if configured for view-based channels
  const viewsCap = input.maxBillableViewsCap && input.maxBillableViewsCap > 0 ? Math.round(input.maxBillableViewsCap) : 0;
  if (viewsCap > 0 && ['whatsapp_status', 'tiktok', 'youtube'].includes(ch) && ['CPV', 'CPM'].includes(bm) && estimatedViews > viewsCap) {
    estimatedViews = viewsCap;
    estimatedClicks = Math.round(estimatedViews * avgCtr);
    estimatedLeads = Math.round(estimatedClicks * (input.leadRatePercent / 100));
    estimatedConversions = Math.round(estimatedClicks * effConvRate);
  }

  // Natural social engagement estimation if goals weren't explicitly entered
  if (!hasExplicitGoals && ['youtube', 'tiktok', 'instagram', 'facebook', 'telegram', 'whatsapp_channel'].includes(ch)) {
    estimatedFollowers = Math.round(estimatedViews * (ch === 'youtube' ? 0.015 : ch === 'tiktok' ? 0.018 : 0.012));
    estimatedLikes = Math.round(estimatedViews * (ch === 'tiktok' ? 0.065 : ch === 'instagram' ? 0.055 : 0.04));
    estimatedComments = Math.round(estimatedViews * (ch === 'tiktok' ? 0.008 : 0.006));
  }

  const costPerConversionMinor = estimatedConversions > 0 ? Math.round(safeBudget / estimatedConversions) : 0;
  const revenueMinor = estimatedConversions * Math.max(0, Math.round(input.productSalePriceMinor));
  const grossMarginPerUnitMinor = Math.round(input.productSalePriceMinor * (input.marginPercent / 100));
  const totalMarginMinor = estimatedConversions * grossMarginPerUnitMinor;
  const netProfitMinor = totalMarginMinor - safeBudget;
  const roas = safeBudget > 0 ? Number((revenueMinor / safeBudget).toFixed(2)) : 0;
  const roiPercent = safeBudget > 0 ? Number(((netProfitMinor / safeBudget) * 100).toFixed(1)) : 0;
  const breakEvenConversions = grossMarginPerUnitMinor > 0 ? Math.ceil(safeBudget / grossMarginPerUnitMinor) : null;

  const webAdaptiveSharePct =
    ch === 'web_partner'
      ? Math.max(65, Math.min(85, Math.round(Number(input.webSharePct || 75))))
      : undefined;
  const webSummaryParts =
    ch === 'web_partner'
      ? [
          `Part Éditeur Web ${webAdaptiveSharePct}%`,
          input.webBrandSafety ? `Brand Safety: ${input.webBrandSafety}` : '',
          input.webSmartLinkEnabled ? 'Smart Link & QR' : '',
          input.webSdkEnabled ? 'App SDK / Web CAPI' : '',
        ].filter(Boolean)
      : [];

  return {
    dataClassification: 'SIMULATION_HYPOTHETIQUE_SANS_ECRITURE_LEDGER',
    billingModel: bm,
    channelType: ch,
    countryCode: cc,
    targetCountries,
    currency: effectiveCurrency,
    billingCurrency: effectiveCurrency,
    billingCountryCode: input.billingCountryCode || null,
    targetMarketCurrency,
    fxConversion: {
      converted: targetMarketCurrency !== effectiveCurrency,
      fromCurrency: targetMarketCurrency,
      toCurrency: effectiveCurrency,
      majorRate: fxInfo.majorRate,
      summaryText: fxInfo.summaryText,
      targetRecommendedRateInBillingMinor: defaultUnitRate,
      targetMinRateInBillingMinor: convertedMinRate,
    },
    effectiveBudgetMinor: safeBudget,
    unitPriceMinor: safeUnitPrice,
    minViewsRequired,
    minBudgetFor1000ViewsMinor,
    minimumViewsClamped,
    estimatedViews,
    estimatedClicks,
    estimatedLeads,
    estimatedConversions,
    estimatedDays,
    estimatedFollowers,
    estimatedLikes,
    estimatedComments,
    webPublisherSharePct: webAdaptiveSharePct,
    goalsBreakdown,
    appliedOptionsSummary: [launchFactors.appliedOptionsSummary, ...webSummaryParts].filter(Boolean).join(' · '),
    flashSpeedLabel: launchFactors.flashSpeedLabel,
    costPerConversionMinor,
    revenueMinor,
    totalMarginMinor,
    netProfitMinor,
    roas,
    roiPercent,
    assumedCtrPercent: Number((avgCtr * 100).toFixed(2)),
    breakEvenConversions,
    appliedCriteriaSummary: targetingGroup
      ? summarizeTargetingGroup(targetingGroup)
      : `${targetCountries.join(' + ')} · Audience large`,
    matchedPricingRule: realRule || null,
    realPublisherStats: pubStats,
    disclaimer:
      'Estimation indicative selon vos paramètres (barèmes du marché ciblé convertis dans votre devise de paiement, CTR moyen du canal et taux de conversion saisi). Les performances réelles varient selon l’offre et le créatif ; aucune réservation ni écriture comptable générée.',
  };
}
