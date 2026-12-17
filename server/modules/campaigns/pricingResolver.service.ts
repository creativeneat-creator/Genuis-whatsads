import { getDb } from '../../db/client.ts';
import {
  convertCurrencyMinor,
  getCurrencyPricingPolicy,
  getDefaultCurrencyForCountryCode,
  getExchangeRateInfo,
  normalizeCurrencyCode,
} from '../finance/currencyPricing.service.ts';
import {
  applyTierPriceMultiplier,
  getPublisherTierMap,
  resolveEffectiveTierConfig,
} from '../reputation/tiers.service.ts';

export interface ResolveCampaignPricingInput {
  countryCode?: string;
  targetCountries?: string[];
  billingCurrency?: string | null;
  region?: string;
  city?: string;
  ageBracket?: string;
  gender?: string;
  interest?: string;
  channelType?: string;
  billingModel?: string;
  isAgency?: boolean;
  userRole?: string;
  publisherTier?: string;
}

export interface ResolveCampaignPricingResult {
  matched: boolean;
  rule: {
    id: string;
    country_code: string;
    region: string | null;
    city: string | null;
    age_bracket: string | null;
    gender: string | null;
    interest: string | null;
    channel_type: string;
    billing_model: string;
    min_rate_minor: number;
    recommended_rate_minor: number;
    max_rate_minor: number;
    is_agency_rate: number;
    agency_price_minor: number | null;
    currency: string;
    tax_rate_percent: number;
  } | null;
  minRateMinor: number;
  recommendedRateMinor?: number;
  maxRateMinor: number;
  isAgencyRate: boolean;
  agencyPriceMinor: number | null;
  baseRecommendedMinor: number;
  effectiveRecommendedMinor: number;
  taxRatePercent: number;
  currency: string;
  targetMarketCurrency: string;
  fxConverted: boolean;
  fxSummaryText: string;
  publisherTier: string;
  publisherTierLabel: string;
  tierPricePercent: number;
}

function normalizeGender(g: string): string {
  const low = g.trim().toLowerCase();
  if (['f', 'femme', 'female', 'woman'].includes(low)) return 'f';
  if (['m', 'h', 'homme', 'male', 'man'].includes(low)) return 'm';
  return low;
}

function normalizeInterest(i: string): string {
  const low = i.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (['ecommerce', 'commerce'].includes(low)) return 'ecommerce';
  if (['mode', 'modebeaute'].includes(low)) return 'modebeaute';
  if (['tech', 'techdigital'].includes(low)) return 'techdigital';
  if (['agroalim', 'agroalimentaire', 'restauration'].includes(low)) return 'agroalimentaire';
  if (['education', 'educationemploi', 'emploi'].includes(low)) return 'education';
  if (['servicespro', 'finance', 'entrepreneuriat', 'services'].includes(low)) return 'servicespro';
  return low;
}

export function resolveCampaignPricing(input: ResolveCampaignPricingInput): ResolveCampaignPricingResult {
  const primaryFromArray =
    Array.isArray(input.targetCountries) && input.targetCountries.length > 0
      ? String(input.targetCountries[0])
      : '';
  const cc = String(primaryFromArray || input.countryCode || 'BJ').toUpperCase().slice(0, 2);
  const requestedBillingCurrency = input.billingCurrency
    ? normalizeCurrencyCode(String(input.billingCurrency))
    : null;
  const reg = String(input.region || 'ALL').trim().toLowerCase();
  const cty = String(input.city || 'ALL').trim().toLowerCase();
  const age = String(input.ageBracket || 'ALL').trim().toLowerCase();
  const gen = String(input.gender || 'ALL').trim().toLowerCase();
  const intr = String(input.interest || 'ALL').trim().toLowerCase();
  const ch = String(input.channelType || 'whatsapp_status').trim().toLowerCase();
  const bm = String(input.billingModel || 'CPC').trim().toLowerCase();
  const wantsAgency = input.isAgency !== undefined ? Boolean(input.isAgency) : input.userRole === 'agency';
  const tierMap = getPublisherTierMap();
  const tierCfg = resolveEffectiveTierConfig(input.publisherTier, tierMap);

  const db = getDb();
  const rules = db
    .prepare('SELECT * FROM pricing_rules WHERE active = 1')
    .all() as Array<NonNullable<ResolveCampaignPricingResult['rule']>>;

  let bestRule: ResolveCampaignPricingResult['rule'] = null;
  let bestScore = -1;

  for (const r of rules) {
    const rCc = String(r.country_code || '').toUpperCase();
    const rCh = String(r.channel_type || '').toLowerCase();
    const rBm = String(r.billing_model || '').toLowerCase();
    if (rCc !== cc && rCc !== 'ALL') continue;
    if (rCh !== ch && rCh !== 'all') continue;
    if (rBm !== bm && rBm !== 'all') continue;

    const rReg = String(r.region || 'ALL').trim().toLowerCase();
    const rCty = String(r.city || 'ALL').trim().toLowerCase();
    const rAge = String(r.age_bracket || 'ALL').trim().toLowerCase();
    const rGen = normalizeGender(String(r.gender || 'ALL'));
    const normGen = normalizeGender(gen);
    const rIntr = normalizeInterest(String(r.interest || 'ALL'));
    const normIntr = normalizeInterest(intr);

    if (rReg !== 'all' && reg !== 'all' && rReg !== reg) continue;
    if (rReg !== 'all' && reg === 'all') continue;
    if (rCty !== 'all' && cty !== 'all' && rCty !== cty) continue;
    if (rCty !== 'all' && cty === 'all') continue;
    if (rAge !== 'all' && age !== 'all' && rAge !== age) continue;
    if (rAge !== 'all' && age === 'all') continue;
    if (rGen !== 'all' && normGen !== 'all' && rGen !== normGen) continue;
    if (rGen !== 'all' && normGen === 'all') continue;
    if (rIntr !== 'all' && normIntr !== 'all' && rIntr !== normIntr) continue;
    if (rIntr !== 'all' && normIntr === 'all') continue;

    let score = 0;
    if (rCc === cc) score += 10;
    if (rCh === ch) score += 10;
    if (rBm === bm) score += 10;
    if (rReg !== 'all' && rReg === reg) score += 8;
    if (rCty !== 'all' && rCty === cty) score += 12;
    if (rAge !== 'all' && rAge === age) score += 6;
    if (rGen !== 'all' && rGen === normGen) score += 5;
    if (rIntr !== 'all' && rIntr === normIntr) score += 7;
    if (wantsAgency && Boolean(r.is_agency_rate)) score += 15;
    if (!wantsAgency && Boolean(r.is_agency_rate)) continue;

    if (score > bestScore) {
      bestScore = score;
      bestRule = r;
    }
  }

  if (!bestRule) {
    const ccRow = db
      .prepare('SELECT currency FROM countries_compliance WHERE UPPER(country_code) = UPPER(?) LIMIT 1')
      .get(cc) as { currency?: string } | undefined;
    const fallbackCurrency = ccRow?.currency || getDefaultCurrencyForCountryCode(cc);
    const policy = getCurrencyPricingPolicy(fallbackCurrency);

    const policyRates =
      bm === 'cpv'
        ? {
            min: policy.minCpvMinor,
            rec: Math.round(policy.minCpvMinor * 1.4 * 100) / 100,
            max: Math.round(policy.minCpvMinor * 6 * 100) / 100,
          }
        : bm === 'cpm'
        ? { min: policy.minCpmMinor, rec: Math.round(policy.minCpmMinor * 1.6), max: Math.round(policy.minCpmMinor * 5) }
        : bm === 'cpd'
        ? { min: policy.minCpdMinor, rec: Math.round(policy.minCpdMinor * 2), max: Math.round(policy.minCpdMinor * 6) }
        : bm === 'cpl'
        ? { min: policy.minCpcMinor * 4, rec: policy.minCpcMinor * 8, max: policy.minCpcMinor * 25 }
        : bm === 'cpa'
        ? { min: policy.minCpcMinor * 10, rec: policy.minCpcMinor * 25, max: policy.minCpcMinor * 80 }
        : bm === 'forfait'
        ? { min: policy.minCpdMinor, rec: policy.minCpdMinor * 2, max: policy.minCpdMinor * 10 }
        : { min: policy.minCpcMinor, rec: Math.round(policy.minCpcMinor * 1.4), max: policy.minCpcMinor * 6 };

    const baseFallback = wantsAgency
      ? Math.max(policyRates.min, Math.round(policyRates.rec * 0.85 * 100) / 100)
      : policyRates.rec;
    const sourceCurrency = normalizeCurrencyCode(fallbackCurrency);
    const outputCurrency = requestedBillingCurrency || sourceCurrency;
    const convertVal = (v: number) =>
      sourceCurrency !== outputCurrency
        ? convertCurrencyMinor(v, sourceCurrency, outputCurrency, { allowDecimals: true })
        : v;
    const fxInfo = getExchangeRateInfo(sourceCurrency, outputCurrency);

    return {
      matched: false,
      rule: null,
      baseRecommendedMinor: convertVal(baseFallback),
      effectiveRecommendedMinor: convertVal(applyTierPriceMultiplier(baseFallback, tierCfg.pricePercent)),
      minRateMinor: convertVal(applyTierPriceMultiplier(policyRates.min, tierCfg.pricePercent)),
      maxRateMinor: convertVal(applyTierPriceMultiplier(policyRates.max, tierCfg.pricePercent)),
      taxRatePercent: outputCurrency === 'EUR' ? 20 : outputCurrency === 'XAF' ? 19.25 : 18,
      currency: outputCurrency,
      targetMarketCurrency: sourceCurrency,
      fxConverted: sourceCurrency !== outputCurrency,
      fxSummaryText: fxInfo.summaryText,
      isAgencyRate: false,
      agencyPriceMinor: null,
      publisherTier: tierCfg.tierKey,
      publisherTierLabel: tierCfg.label,
      tierPricePercent: tierCfg.pricePercent,
    };
  }

  const hasAgencyPrice =
    wantsAgency && Boolean(bestRule.is_agency_rate) && bestRule.agency_price_minor !== null;
  const baseEffective = hasAgencyPrice
    ? Number(bestRule.agency_price_minor)
    : bestRule.recommended_rate_minor;
  const sourceCurrency = normalizeCurrencyCode(bestRule.currency);
  const outputCurrency = requestedBillingCurrency || sourceCurrency;
  const convertVal = (v: number) =>
    sourceCurrency !== outputCurrency
      ? convertCurrencyMinor(v, sourceCurrency, outputCurrency, { allowDecimals: true })
      : v;
  const fxInfo = getExchangeRateInfo(sourceCurrency, outputCurrency);

  return {
    matched: true,
    rule: bestRule,
    minRateMinor: convertVal(applyTierPriceMultiplier(bestRule.min_rate_minor, tierCfg.pricePercent)),
    recommendedRateMinor: convertVal(
      applyTierPriceMultiplier(bestRule.recommended_rate_minor, tierCfg.pricePercent)
    ),
    maxRateMinor: convertVal(applyTierPriceMultiplier(bestRule.max_rate_minor, tierCfg.pricePercent)),
    isAgencyRate: Boolean(bestRule.is_agency_rate),
    agencyPriceMinor:
      bestRule.agency_price_minor !== null ? convertVal(Number(bestRule.agency_price_minor)) : null,
    baseRecommendedMinor: convertVal(baseEffective),
    effectiveRecommendedMinor: convertVal(applyTierPriceMultiplier(baseEffective, tierCfg.pricePercent)),
    taxRatePercent: bestRule.tax_rate_percent,
    currency: outputCurrency,
    targetMarketCurrency: sourceCurrency,
    fxConverted: sourceCurrency !== outputCurrency,
    fxSummaryText: fxInfo.summaryText,
    publisherTier: tierCfg.tierKey,
    publisherTierLabel: tierCfg.label,
    tierPricePercent: tierCfg.pricePercent,
  };
}
