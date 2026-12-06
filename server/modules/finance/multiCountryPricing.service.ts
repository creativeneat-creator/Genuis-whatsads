import { getDb } from '../../db/client.ts';
import {
  convertCurrencyMinor,
  normalizeCurrencyCode,
  resolvePublicPricingSnapshot,
  type SupportedCurrencyCode,
} from './currencyPricing.service.ts';
import {
  normalizeCountryWeights,
  normalizeIsoCountry,
  parseCountryWeights,
  parseMeasuredGeo,
} from '../targeting/audienceLearning.service.ts';

export interface MultiCountryCampaignContext {
  targetCountries: string[];
  isMultiCountry: boolean;
  countryRatesMinor: Record<string, number>;
}

export function extractTargetCountriesFromCampaign(params: {
  countryCode?: string | null;
  creativeJson?: string | null;
  targetingJson?: string | null;
}): string[] {
  const result: string[] = [];
  const pushCode = (raw: unknown) => {
    const code = normalizeIsoCountry(typeof raw === 'string' ? raw : '');
    if (code && !result.includes(code)) result.push(code);
  };

  if (params.creativeJson) {
    try {
      const creative = JSON.parse(params.creativeJson) as { targetCountries?: unknown };
      if (Array.isArray(creative?.targetCountries)) {
        for (const c of creative.targetCountries) {
          pushCode(c);
        }
      }
    } catch {
      // ignore malformed JSON
    }
  }

  if (params.targetingJson) {
    try {
      const targeting = JSON.parse(params.targetingJson) as {
        conditions?: Array<{ field?: string; operator?: string; value?: unknown }>;
      };
      if (Array.isArray(targeting?.conditions)) {
        for (const cond of targeting.conditions) {
          if (cond?.field === 'country') {
            if (Array.isArray(cond.value)) {
              for (const v of cond.value) pushCode(v);
            } else if (typeof cond.value === 'string') {
              pushCode(cond.value);
            }
          }
        }
      }
    } catch {
      // ignore malformed JSON
    }
  }

  if (result.length === 0) {
    pushCode(params.countryCode || 'BJ');
  }
  return result.length > 0 ? result : ['BJ'];
}

export function resolveCountryUnitRateMinor(params: {
  countryCode: string;
  channelType: string;
  billingModel: string;
  campaignCurrency: string;
}): number {
  const db = getDb();
  const cc = normalizeIsoCountry(params.countryCode) || 'BJ';
  const ch = String(params.channelType || 'whatsapp_status').trim().toLowerCase();
  const bm = String(params.billingModel || 'CPV').trim().toLowerCase();
  const targetCurrency: SupportedCurrencyCode = normalizeCurrencyCode(params.campaignCurrency);

  const rule = db
    .prepare(`
      SELECT min_rate_minor, recommended_rate_minor, currency
      FROM pricing_rules
      WHERE active = 1
        AND UPPER(country_code) = ?
        AND LOWER(billing_model) = ?
        AND (LOWER(channel_type) = ? OR LOWER(channel_type) = 'all')
        AND COALESCE(interest, 'ALL') = 'ALL'
        AND COALESCE(region, 'ALL') = 'ALL'
        AND COALESCE(city, 'ALL') = 'ALL'
        AND COALESCE(is_agency_rate, 0) = 0
      ORDER BY CASE WHEN LOWER(channel_type) = ? THEN 0 ELSE 1 END, updated_at DESC
      LIMIT 1
    `)
    .get(cc, bm, ch, ch) as
    | { min_rate_minor: number; recommended_rate_minor: number; currency: string }
    | undefined;

  if (rule && Number(rule.recommended_rate_minor || rule.min_rate_minor) > 0) {
    const rawRate = Number(rule.recommended_rate_minor || rule.min_rate_minor);
    return convertCurrencyMinor(rawRate, normalizeCurrencyCode(rule.currency), targetCurrency, {
      allowDecimals: bm === 'cpv',
    });
  }

  const snapshot = resolvePublicPricingSnapshot({ countryCode: cc });
  const baseRate =
    bm === 'cpv'
      ? snapshot.minCpvMinor
      : bm === 'cpm'
      ? snapshot.minCpmMinor
      : bm === 'cpd' || bm === 'forfait'
      ? snapshot.minCpdMinor
      : bm === 'cpl'
      ? snapshot.minCpcMinor * 4
      : bm === 'cpa'
      ? snapshot.minCpcMinor * 10
      : snapshot.minCpcMinor;

  return convertCurrencyMinor(baseRate, snapshot.currency, targetCurrency, {
    allowDecimals: bm === 'cpv',
  });
}

export function resolveMultiCountryRateSchedule(params: {
  targetCountries: string[];
  channelType: string;
  billingModel: string;
  campaignCurrency: string;
  campaignUnitPriceMinor: number;
  countryRatesJson?: string | null;
}): Record<string, number> {
  const countries = params.targetCountries.length > 0 ? params.targetCountries : ['BJ'];
  let explicitRates: Record<string, number> = {};
  if (params.countryRatesJson) {
    try {
      const parsed = JSON.parse(params.countryRatesJson) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        for (const [k, v] of Object.entries(parsed)) {
          const cc = normalizeIsoCountry(k);
          const n = Number(v);
          if (cc && Number.isFinite(n) && n > 0) {
            explicitRates[cc] = n;
          }
        }
      }
    } catch {
      explicitRates = {};
    }
  }

  const schedule: Record<string, number> = {};
  for (let i = 0; i < countries.length; i += 1) {
    const cc = countries[i];
    if (explicitRates[cc] && explicitRates[cc] > 0) {
      schedule[cc] = explicitRates[cc];
      continue;
    }
    if (i === 0 && params.campaignUnitPriceMinor > 0) {
      schedule[cc] = params.campaignUnitPriceMinor;
      continue;
    }
    if (countries.length === 1 && params.campaignUnitPriceMinor > 0) {
      schedule[cc] = params.campaignUnitPriceMinor;
      continue;
    }
    schedule[cc] = resolveCountryUnitRateMinor({
      countryCode: cc,
      channelType: params.channelType,
      billingModel: params.billingModel,
      campaignCurrency: params.campaignCurrency,
    });
  }
  return schedule;
}

export interface PublisherRealityProfile {
  effectiveWeights: Record<string, number>;
  declaredWeights: Record<string, number>;
  measuredWeights: Record<string, number>;
  campaignSondeCounts: Record<string, number>;
  totalRealSamples: number;
  realityMode: 'unverified_vcf_capped' | 'reality_blending' | 'telemetry_authoritative' | 'home_fallback';
}

export function resolvePublisherRealityProfile(
  publisherId: string,
  opts?: { campaignId?: string }
): PublisherRealityProfile {
  const db = getDb();
  const row = db
    .prepare(
      'SELECT country_code, measured_geo_json, audience_country_weights_json, calibration_clicks FROM publisher_profiles WHERE id = ?'
    )
    .get(publisherId) as
    | {
        country_code: string | null;
        measured_geo_json: string | null;
        audience_country_weights_json: string | null;
        calibration_clicks: number | null;
      }
    | undefined;

  if (!row) {
    return {
      effectiveWeights: { BJ: 100 },
      declaredWeights: {},
      measuredWeights: {},
      campaignSondeCounts: {},
      totalRealSamples: 0,
      realityMode: 'home_fallback',
    };
  }

  const homeCc = normalizeIsoCountry(row.country_code) || 'BJ';
  const measured = parseMeasuredGeo(row.measured_geo_json);
  const declared = normalizeCountryWeights(parseCountryWeights(row.audience_country_weights_json));

  // In-Campaign "Sonde GPS": live validated human clicks/leads/conversions on the campaign
  const campaignSondeCounts: Record<string, number> = {};
  if (opts?.campaignId) {
    const sondeRows = db
      .prepare(`
        SELECT UPPER(country_code) as cc, COUNT(*) as cnt
        FROM tracking_events
        WHERE campaign_id = ?
          AND publisher_id = ?
          AND status = 'validated'
          AND is_bot_flagged = 0
          AND event_type IN ('click', 'lead', 'conversion')
          AND country_code IS NOT NULL
        GROUP BY UPPER(country_code)
      `)
      .all(opts.campaignId, publisherId) as Array<{ cc: string; cnt: number }>;
    for (const r of sondeRows) {
      const cc = normalizeIsoCountry(r.cc);
      const cnt = Math.max(0, Math.round(Number(r.cnt || 0)));
      if (cc && cnt > 0) {
        campaignSondeCounts[cc] = (campaignSondeCounts[cc] || 0) + cnt;
      }
    }
  }

  // Combine measured_geo_json counts + 2x weight for live campaign Sonde GPS hits
  const realCounts: Record<string, number> = {};
  for (const [cc, entry] of Object.entries(measured)) {
    const val = entry.count > 0 ? entry.count : entry.pct;
    if (val > 0) realCounts[cc] = (realCounts[cc] || 0) + val;
  }
  for (const [cc, cnt] of Object.entries(campaignSondeCounts)) {
    realCounts[cc] = (realCounts[cc] || 0) + cnt * 2;
  }

  const totalRealSamples = Object.values(realCounts).reduce((s, n) => s + n, 0);
  const measuredWeights = normalizeCountryWeights(realCounts);

  // Case 1: Zero real telemetry -> apply Prudent Unverified Diaspora Cap on .vcf / declared weights
  if (totalRealSamples === 0) {
    if (Object.keys(declared).length === 0) {
      return {
        effectiveWeights: { [homeCc]: 100 },
        declaredWeights: {},
        measuredWeights: {},
        campaignSondeCounts,
        totalRealSamples: 0,
        realityMode: 'home_fallback',
      };
    }

    const capped: Record<string, number> = {};
    let unverifiedForeignTotal = 0;
    for (const [cc, pct] of Object.entries(declared)) {
      if (cc === homeCc) {
        capped[cc] = pct;
      } else {
        const discounted = Math.max(1, Math.round(pct * 0.35));
        capped[cc] = discounted;
        unverifiedForeignTotal += discounted;
      }
    }
    if (unverifiedForeignTotal > 25) {
      const scale = 25 / unverifiedForeignTotal;
      unverifiedForeignTotal = 0;
      for (const cc of Object.keys(capped)) {
        if (cc !== homeCc) {
          capped[cc] = Math.max(1, Math.round(capped[cc] * scale));
          unverifiedForeignTotal += capped[cc];
        }
      }
    }
    capped[homeCc] = Math.max(1, 100 - unverifiedForeignTotal);
    return {
      effectiveWeights: normalizeCountryWeights(capped),
      declaredWeights: declared,
      measuredWeights: {},
      campaignSondeCounts,
      totalRealSamples: 0,
      realityMode: 'unverified_vcf_capped',
    };
  }

  // Case 2: Mature real telemetry (>= 25 samples or >= 8 live campaign Sonde GPS clicks) -> Telemetry Authoritative
  const totalSondeClicks = Object.values(campaignSondeCounts).reduce((s, n) => s + n, 0);
  if (totalRealSamples >= 25 || totalSondeClicks >= 8) {
    return {
      effectiveWeights: measuredWeights,
      declaredWeights: declared,
      measuredWeights,
      campaignSondeCounts,
      totalRealSamples,
      realityMode: 'telemetry_authoritative',
    };
  }

  // Case 3: Early / Growing Real Telemetry (1..24 samples) -> Progressive Loi de Réalité Blend
  const basePriorRaw: Record<string, number> =
    Object.keys(declared).length > 0 ? { ...declared } : { [homeCc]: 100 };

  // Any foreign country in .vcf still lacking real telemetry keeps a prudent 0.35x cap until proven
  const adjustedPriorRaw: Record<string, number> = {};
  let recoveredToHome = 0;
  for (const [cc, w] of Object.entries(basePriorRaw)) {
    if (cc !== homeCc && !(realCounts[cc] > 0)) {
      const kept = Math.max(1, Math.round(w * 0.35));
      adjustedPriorRaw[cc] = kept;
      recoveredToHome += Math.max(0, w - kept);
    } else {
      adjustedPriorRaw[cc] = w;
    }
  }
  adjustedPriorRaw[homeCc] = (adjustedPriorRaw[homeCc] || 0) + recoveredToHome;
  const priorWeights = normalizeCountryWeights(adjustedPriorRaw);

  const realityTrust = Math.min(0.8, 0.22 + (totalRealSamples / 25) * 0.58);
  const allCodes = new Set([...Object.keys(priorWeights), ...Object.keys(measuredWeights)]);
  const blendedRaw: Record<string, number> = {};
  for (const cc of allCodes) {
    const p = priorWeights[cc] || 0;
    const m = measuredWeights[cc] || 0;
    const val = (1 - realityTrust) * p + realityTrust * m;
    if (val > 0) blendedRaw[cc] = val;
  }

  return {
    effectiveWeights: normalizeCountryWeights(blendedRaw),
    declaredWeights: declared,
    measuredWeights,
    campaignSondeCounts,
    totalRealSamples,
    realityMode: 'reality_blending',
  };
}

export function getPublisherEffectiveCountryWeights(
  publisherId: string,
  opts?: { campaignId?: string }
): Record<string, number> {
  return resolvePublisherRealityProfile(publisherId, opts).effectiveWeights;
}

export interface WeightedViewsSettlementBreakdown {
  billableTargetedViews: number;
  outOfTargetOrganicViews: number;
  grossSettlementMinor: number;
  effectiveBlendedRateMinor: number;
  countryBreakdown: Array<{
    countryCode: string;
    weightPercent: number;
    views: number;
    unitRateMinor: number;
    grossMinor: number;
    isTargeted: boolean;
  }>;
}

/**
 * Multi-Country Weighted Audience Settlement ("Mix d'Audience Pondéré"):
 * - Targeted countries (e.g. TG + FR) are billed/paid proportionally to verified audience weights at each country's rate.
 * - Out-of-target countries (e.g. DE when advertiser only targeted TG + FR) generate 0 cost (organic bonus, zero surcharge).
 */
export function computeWeightedViewsSettlement(params: {
  totalVerifiedViews: number;
  billingModel: string;
  targetCountries: string[];
  unitRateByCountry: Record<string, number>;
  publisherCountryWeights: Record<string, number>;
  fallbackUnitPriceMinor: number;
}): WeightedViewsSettlementBreakdown {
  const totalViews = Math.max(0, Math.round(Number(params.totalVerifiedViews || 0)));
  const bm = String(params.billingModel || 'CPV').toUpperCase();
  const targetSet = new Set(params.targetCountries.map((c) => c.toUpperCase()));
  const fallbackRate = Math.max(0.5, Number(params.fallbackUnitPriceMinor || 1));

  if (totalViews === 0) {
    return {
      billableTargetedViews: 0,
      outOfTargetOrganicViews: 0,
      grossSettlementMinor: 0,
      effectiveBlendedRateMinor: fallbackRate,
      countryBreakdown: [],
    };
  }

  const weightEntries = Object.entries(params.publisherCountryWeights).filter(([, w]) => w > 0);
  const weightSum = weightEntries.reduce((s, [, w]) => s + w, 0);

  // Single-country legacy compatibility if publisher has no external weights contradicting target
  if (
    targetSet.size <= 1 &&
    (weightEntries.length === 0 || (weightEntries.length === 1 && targetSet.has(weightEntries[0][0])))
  ) {
    const cc = params.targetCountries[0] || 'BJ';
    const rate = params.unitRateByCountry[cc] || fallbackRate;
    const gross = bm === 'CPM' ? Math.round((totalViews * rate) / 1000) : Math.round(totalViews * rate);
    return {
      billableTargetedViews: totalViews,
      outOfTargetOrganicViews: 0,
      grossSettlementMinor: gross,
      effectiveBlendedRateMinor: rate,
      countryBreakdown: [
        {
          countryCode: cc,
          weightPercent: 100,
          views: totalViews,
          unitRateMinor: rate,
          grossMinor: gross,
          isTargeted: true,
        },
      ],
    };
  }

  const normalizedEntries =
    weightSum > 0
      ? weightEntries.map(([cc, w]) => ({ countryCode: cc.toUpperCase(), pct: (w * 100) / weightSum }))
      : [{ countryCode: params.targetCountries[0] || 'BJ', pct: 100 }];

  const breakdown: WeightedViewsSettlementBreakdown['countryBreakdown'] = [];
  let assignedViews = 0;
  let billableTargetedViews = 0;
  let outOfTargetOrganicViews = 0;
  let totalGrossExact = 0;

  // Compute proportional views per country cleanly
  const provisional = normalizedEntries.map((item) => {
    const exactViews = (totalViews * item.pct) / 100;
    const floored = Math.floor(exactViews);
    return { ...item, floored, rem: exactViews - floored };
  });
  let residual = totalViews - provisional.reduce((s, x) => s + x.floored, 0);
  provisional.sort((a, b) => b.rem - a.rem || b.pct - a.pct);
  for (let i = 0; i < provisional.length && residual > 0; i += 1) {
    provisional[i].floored += 1;
    residual -= 1;
  }

  for (const item of provisional) {
    const views = item.floored;
    assignedViews += views;
    const isTargeted = targetSet.has(item.countryCode);
    const rate = isTargeted ? Number(params.unitRateByCountry[item.countryCode] || fallbackRate) : 0;
    const grossExact = isTargeted
      ? bm === 'CPM'
        ? (views * rate) / 1000
        : views * rate
      : 0;

    if (isTargeted) {
      billableTargetedViews += views;
      totalGrossExact += grossExact;
    } else {
      outOfTargetOrganicViews += views;
    }

    breakdown.push({
      countryCode: item.countryCode,
      weightPercent: Math.round(item.pct * 10) / 10,
      views,
      unitRateMinor: rate,
      grossMinor: Math.round(grossExact),
      isTargeted,
    });
  }

  const grossSettlementMinor = Math.max(0, Math.round(totalGrossExact));
  const effectiveBlendedRateMinor =
    billableTargetedViews > 0
      ? bm === 'CPM'
        ? Math.round((grossSettlementMinor * 1000) / billableTargetedViews)
        : Math.round((grossSettlementMinor / billableTargetedViews) * 100) / 100
      : 0;

  return {
    billableTargetedViews: Math.min(assignedViews, billableTargetedViews),
    outOfTargetOrganicViews,
    grossSettlementMinor,
    effectiveBlendedRateMinor,
    countryBreakdown: breakdown,
  };
}
