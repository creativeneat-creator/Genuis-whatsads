import { getDb } from '../../db/client.ts';
import { invalidateDynamicConfigCache } from '../../db/supabaseCache.service.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { computeEffectiveCommissionBps } from './ledger.service.ts';

export const SUPPORTED_CURRENCY_CODES = ['XOF', 'XAF', 'EUR', 'USD', 'CAD', 'GNF', 'NGN'] as const;
export type SupportedCurrencyCode = (typeof SUPPORTED_CURRENCY_CODES)[number];
export const MIN_VIEWS_FOR_CPV_CPM = 1000;

export interface CurrencyPricingPolicy {
  currency: SupportedCurrencyCode;
  label: string;
  symbol: string;
  minorFactor: 1 | 100;
  minCpvMinor: number;
  minCpmMinor: number;
  minPublisherNetCpvMinor: number;
  minCpcMinor: number;
  minCpdMinor: number;
  promoMinPayoutMinor: number;
  standardMinPayoutMinor: number;
  fastTrackMaxMinor: number;
  sampleBudgetMinor: number;
  updatedAt: string;
}

export interface ResolvedPublicPricingSnapshot {
  countryCode: string;
  countryName: string;
  currency: SupportedCurrencyCode;
  currencySymbol: string;
  minorFactor: 1 | 100;
  minCpvMinor: number;
  minCpmMinor: number;
  minPublisherNetCpvMinor: number;
  minCpcMinor: number;
  minCpdMinor: number;
  promoMinPayoutMinor: number;
  standardMinPayoutMinor: number;
  fastTrackMaxMinor: number;
  sampleBudgetMinor: number;
  sampleBudgetViews: number;
  formatted: {
    minCpv: string;
    minCpm: string;
    minPublisherNetCpv: string;
    minCpc: string;
    minCpd: string;
    promoMinPayout: string;
    standardMinPayout: string;
    fastTrackMax: string;
    sampleBudget: string;
  };
  pricingSource: 'country_rule' | 'currency_policy';
  publisherNetBps: number;
}

const CURRENCY_META: Record<
  SupportedCurrencyCode,
  { label: string; symbol: string; minorFactor: 1 | 100 }
> = {
  XOF: { label: 'FCFA UEMOA (XOF)', symbol: 'FCFA', minorFactor: 1 },
  XAF: { label: 'FCFA CEMAC (XAF)', symbol: 'FCFA', minorFactor: 1 },
  EUR: { label: 'Euro (€)', symbol: '€', minorFactor: 100 },
  USD: { label: 'Dollar US ($)', symbol: '$', minorFactor: 100 },
  CAD: { label: 'Dollar Canadien (CA$)', symbol: 'CA$', minorFactor: 100 },
  GNF: { label: 'Franc Guinéen (GNF)', symbol: 'GNF', minorFactor: 1 },
  NGN: { label: 'Naira Nigérian (₦)', symbol: '₦', minorFactor: 1 },
};

export const DEFAULT_CURRENCY_POLICIES: Record<SupportedCurrencyCode, Omit<CurrencyPricingPolicy, 'updatedAt'>> = {
  XOF: {
    currency: 'XOF',
    ...CURRENCY_META.XOF,
    minCpvMinor: 2.5,
    minCpmMinor: 2500,
    minPublisherNetCpvMinor: 1,
    minCpcMinor: 25,
    minCpdMinor: 2500,
    promoMinPayoutMinor: 500,
    standardMinPayoutMinor: 2500,
    fastTrackMaxMinor: 50000,
    sampleBudgetMinor: 25000,
  },
  XAF: {
    currency: 'XAF',
    ...CURRENCY_META.XAF,
    minCpvMinor: 2.5,
    minCpmMinor: 2500,
    minPublisherNetCpvMinor: 1,
    minCpcMinor: 25,
    minCpdMinor: 2500,
    promoMinPayoutMinor: 500,
    standardMinPayoutMinor: 2500,
    fastTrackMaxMinor: 50000,
    sampleBudgetMinor: 25000,
  },
  EUR: {
    currency: 'EUR',
    ...CURRENCY_META.EUR,
    minCpvMinor: 2, // 0,02 € / vue
    minCpmMinor: 1000, // 10 € / 1 000 vues
    minPublisherNetCpvMinor: 1, // 0,01 € / vue net
    minCpcMinor: 20, // 0,20 € / clic
    minCpdMinor: 1500, // 15 € / jour
    promoMinPayoutMinor: 200, // 2 € Pioneer 100
    standardMinPayoutMinor: 1000, // 10 € standard
    fastTrackMaxMinor: 15000, // 150 € Fast-Track
    sampleBudgetMinor: 5000, // 50 € exemple
  },
  USD: {
    currency: 'USD',
    ...CURRENCY_META.USD,
    minCpvMinor: 2, // 0,02 $ / vue
    minCpmMinor: 1000, // 10 $ / 1 000 vues
    minPublisherNetCpvMinor: 1, // 0,01 $ / vue net
    minCpcMinor: 20, // 0,20 $ / clic
    minCpdMinor: 1500, // 15 $ / jour
    promoMinPayoutMinor: 200, // 2 $ Pioneer 100
    standardMinPayoutMinor: 1000, // 10 $ standard
    fastTrackMaxMinor: 15000, // 150 $ Fast-Track
    sampleBudgetMinor: 5000, // 50 $ exemple
  },
  CAD: {
    currency: 'CAD',
    ...CURRENCY_META.CAD,
    minCpvMinor: 3, // 0,03 CA$ / vue
    minCpmMinor: 1200, // 12 CA$ / 1 000 vues
    minPublisherNetCpvMinor: 1, // 0,01 CA$ / vue net
    minCpcMinor: 25, // 0,25 CA$ / clic
    minCpdMinor: 2000, // 20 CA$ / jour
    promoMinPayoutMinor: 300, // 3 CA$ Pioneer 100
    standardMinPayoutMinor: 1500, // 15 CA$ standard
    fastTrackMaxMinor: 20000, // 200 CA$ Fast-Track
    sampleBudgetMinor: 6000, // 60 CA$ exemple
  },
  GNF: {
    currency: 'GNF',
    ...CURRENCY_META.GNF,
    minCpvMinor: 35,
    minCpmMinor: 35000,
    minPublisherNetCpvMinor: 15,
    minCpcMinor: 350,
    minCpdMinor: 35000,
    promoMinPayoutMinor: 7500,
    standardMinPayoutMinor: 35000,
    fastTrackMaxMinor: 750000,
    sampleBudgetMinor: 350000,
  },
  NGN: {
    currency: 'NGN',
    ...CURRENCY_META.NGN,
    minCpvMinor: 6,
    minCpmMinor: 6000,
    minPublisherNetCpvMinor: 2.5,
    minCpcMinor: 60,
    minCpdMinor: 6000,
    promoMinPayoutMinor: 1250,
    standardMinPayoutMinor: 6000,
    fastTrackMaxMinor: 125000,
    sampleBudgetMinor: 60000,
  },
};

export const DEFAULT_FX_XOF_PER_MAJOR: Record<SupportedCurrencyCode, number> = {
  XOF: 1,
  XAF: 1,
  EUR: 655.957,
  USD: 615,
  CAD: 450,
  GNF: 0.07, // ~14.3 GNF = 1 XOF
  NGN: 0.4, // ~2.5 NGN = 1 XOF
};

export function normalizeCurrencyCode(raw?: string | null): SupportedCurrencyCode {
  const upper = String(raw || '').toUpperCase().trim();
  if ((SUPPORTED_CURRENCY_CODES as readonly string[]).includes(upper)) {
    return upper as SupportedCurrencyCode;
  }
  return 'XOF';
}

export function getMinorFactor(currency?: string | null): 1 | 100 {
  const cur = normalizeCurrencyCode(currency);
  return CURRENCY_META[cur].minorFactor;
}

export function getCurrencyMeta(currency?: string | null): {
  code: SupportedCurrencyCode;
  label: string;
  symbol: string;
  minorFactor: 1 | 100;
} {
  const code = normalizeCurrencyCode(currency);
  return { code, ...CURRENCY_META[code] };
}

export function getAdminFxRates(): {
  ratesXofPerMajor: Record<SupportedCurrencyCode, number>;
  updatedAt: string;
} {
  const db = getDb();
  const row = db
    .prepare("SELECT value, updated_at FROM system_settings WHERE key = 'fx_rates_json'")
    .get() as { value: string; updated_at?: string } | undefined;

  let parsed: Partial<Record<SupportedCurrencyCode, number>> = {};
  if (row?.value) {
    try {
      parsed = JSON.parse(row.value) as Partial<Record<SupportedCurrencyCode, number>>;
    } catch {
      parsed = {};
    }
  }

  const rates = { ...DEFAULT_FX_XOF_PER_MAJOR };
  for (const code of SUPPORTED_CURRENCY_CODES) {
    if (code === 'XOF') {
      rates.XOF = 1;
      continue;
    }
    const candidate = Number(parsed[code]);
    if (Number.isFinite(candidate) && candidate > 0) {
      rates[code] = candidate;
    }
  }

  return {
    ratesXofPerMajor: rates,
    updatedAt: row?.updated_at || new Date().toISOString(),
  };
}

export function updateAdminFxRates(
  updates: Partial<Record<SupportedCurrencyCode | string, number>>
): { ratesXofPerMajor: Record<SupportedCurrencyCode, number>; updatedAt: string } {
  const db = getDb();
  const { ratesXofPerMajor } = getAdminFxRates();
  const next = { ...ratesXofPerMajor, XOF: 1 };

  for (const code of SUPPORTED_CURRENCY_CODES) {
    if (code === 'XOF') continue;
    const raw = updates[code];
    const num = Number(raw);
    if (Number.isFinite(num) && num > 0) {
      next[code] = Math.round(num * 100000) / 100000;
    }
  }

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES ('fx_rates_json', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(JSON.stringify(next), now);

  invalidateDynamicConfigCache(['system_settings']);
  schedulePostgresTablesSync(['system_settings'], 250);
  return { ratesXofPerMajor: next, updatedAt: now };
}

export function getExchangeRateInfo(
  fromCurrency: string,
  toCurrency: string
): {
  fromCurrency: SupportedCurrencyCode;
  toCurrency: SupportedCurrencyCode;
  majorRate: number;
  minorRate: number;
  summaryText: string;
} {
  const from = normalizeCurrencyCode(fromCurrency);
  const to = normalizeCurrencyCode(toCurrency);
  if (from === to) {
    return {
      fromCurrency: from,
      toCurrency: to,
      majorRate: 1,
      minorRate: 1,
      summaryText: `1 ${CURRENCY_META[from].symbol} = 1 ${CURRENCY_META[to].symbol}`,
    };
  }

  const { ratesXofPerMajor } = getAdminFxRates();
  const fromXofPerMajor = ratesXofPerMajor[from];
  const toXofPerMajor = ratesXofPerMajor[to];
  const majorRate = fromXofPerMajor / toXofPerMajor;
  const fromFactor = CURRENCY_META[from].minorFactor;
  const toFactor = CURRENCY_META[to].minorFactor;
  const minorRate = (fromXofPerMajor / fromFactor) / (toXofPerMajor / toFactor);

  // Format user-friendly readable exchange hint: show whichever direction is >= 1
  let summaryText = '';
  if (majorRate >= 1) {
    const clean = majorRate >= 10 ? Math.round(majorRate) : Math.round(majorRate * 100) / 100;
    summaryText = `1 ${from} ≈ ${clean.toLocaleString('fr-FR')} ${CURRENCY_META[to].symbol}`;
  } else {
    const inverse = 1 / majorRate;
    const clean = inverse >= 10 ? Math.round(inverse) : Math.round(inverse * 100) / 100;
    summaryText = `1 ${to} ≈ ${clean.toLocaleString('fr-FR')} ${CURRENCY_META[from].symbol}`;
  }

  return {
    fromCurrency: from,
    toCurrency: to,
    majorRate,
    minorRate,
    summaryText,
  };
}

export function convertCurrencyMinor(
  amountMinor: number,
  fromCurrency: string,
  toCurrency: string,
  options?: { minOneIfPositive?: boolean; allowDecimals?: boolean }
): number {
  const numeric = Number(amountMinor || 0);
  if (!Number.isFinite(numeric) || numeric <= 0) return 0;

  const from = normalizeCurrencyCode(fromCurrency);
  const to = normalizeCurrencyCode(toCurrency);
  if (from === to) {
    return options?.allowDecimals ? numeric : Math.round(numeric);
  }

  const { minorRate } = getExchangeRateInfo(from, to);
  const raw = numeric * minorRate;

  if (options?.allowDecimals) {
    const toFactor = CURRENCY_META[to].minorFactor;
    if (toFactor === 1) {
      return raw < 10 ? Math.max(0.5, Math.round(raw * 10) / 10) : Math.round(raw);
    }
    return Math.max(1, Math.round(raw));
  }

  const rounded = Math.round(raw);
  return options?.minOneIfPositive === false ? Math.max(0, rounded) : Math.max(1, rounded);
}

export function getDefaultCurrencyForCountryCode(countryCode?: string | null): SupportedCurrencyCode {
  const code = String(countryCode || 'BJ').toUpperCase().trim();
  switch (code) {
    case 'BJ':
    case 'CI':
    case 'SN':
    case 'TG':
    case 'BF':
    case 'ML':
    case 'NE':
    case 'GW':
      return 'XOF';
    case 'CM':
    case 'GA':
    case 'CG':
    case 'TD':
    case 'CF':
    case 'GQ':
      return 'XAF';
    case 'GN':
      return 'GNF';
    case 'NG':
      return 'NGN';
    case 'FR':
    case 'DE':
    case 'BE':
    case 'IT':
    case 'ES':
    case 'PT':
    case 'NL':
    case 'LU':
    case 'IE':
    case 'AT':
    case 'FI':
    case 'GR':
    case 'SK':
    case 'SI':
    case 'EE':
    case 'LV':
    case 'LT':
    case 'CY':
    case 'MT':
    case 'HR':
    case 'MC':
    case 'AD':
    case 'SM':
    case 'VA':
      return 'EUR';
    case 'CA':
      return 'CAD';
    case 'US':
    default:
      return 'USD';
  }
}

export function formatSmartCurrencyAmount(
  amountMinor: number,
  currency: string = 'XOF',
  options?: { useSymbol?: boolean; forceDecimals?: boolean }
): string {
  const cur = normalizeCurrencyCode(currency);
  const meta = CURRENCY_META[cur];
  const major = Number(amountMinor || 0) / meta.minorFactor;
  const rounded = Math.round(major * 1000) / 1000;
  const hasFractional = Math.abs(rounded - Math.round(rounded)) > 0.0001;
  let decimals = 0;
  if (hasFractional) {
    const twoDec = Math.round(rounded * 100) / 100;
    decimals = Math.abs(rounded - twoDec) > 0.0001 ? 3 : Math.abs(twoDec * 10 - Math.round(twoDec * 10)) > 0.0001 ? 2 : meta.minorFactor === 100 ? 2 : 1;
  } else if (options?.forceDecimals && meta.minorFactor === 100) {
    decimals = 2;
  }

  const numStr = rounded
    .toLocaleString('fr-FR', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })
    .replace(/[\u00A0\u202F]/g, ' ');

  const unit = options?.useSymbol === false ? cur : meta.symbol;
  return `${numStr} ${unit}`;
}

export function getCurrencyPricingPolicies(): {
  policies: Record<SupportedCurrencyCode, CurrencyPricingPolicy>;
  list: CurrencyPricingPolicy[];
  persistedCurrencies: Set<SupportedCurrencyCode>;
} {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT key, value, updated_at FROM system_settings WHERE key IN ('currency_pricing_policies_json', 'promo_min_payout_minor', 'standard_min_payout_minor', 'min_withdrawal_minor', 'fast_track_payout_max_minor')"
    )
    .all() as Array<{ key: string; value: string; updated_at?: string }>;
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));

  let parsedRaw: Partial<Record<SupportedCurrencyCode, Partial<CurrencyPricingPolicy>>> = {};
  if (map.currency_pricing_policies_json) {
    try {
      parsedRaw = JSON.parse(map.currency_pricing_policies_json) as Partial<
        Record<SupportedCurrencyCode, Partial<CurrencyPricingPolicy>>
      >;
    } catch {
      parsedRaw = {};
    }
  }

  const now = new Date().toISOString();
  const policies = {} as Record<SupportedCurrencyCode, CurrencyPricingPolicy>;
  const persistedCurrencies = new Set<SupportedCurrencyCode>();

  for (const code of SUPPORTED_CURRENCY_CODES) {
    if (parsedRaw[code]) {
      persistedCurrencies.add(code);
    }
    const def = DEFAULT_CURRENCY_POLICIES[code];
    const saved = parsedRaw[code] ?? {};
    const policy: CurrencyPricingPolicy = {
      currency: code,
      label: CURRENCY_META[code].label,
      symbol: CURRENCY_META[code].symbol,
      minorFactor: CURRENCY_META[code].minorFactor,
      minCpvMinor: positiveOrDefault(saved.minCpvMinor, def.minCpvMinor),
      minCpmMinor: positiveOrDefault(saved.minCpmMinor, def.minCpmMinor),
      minPublisherNetCpvMinor: positiveOrDefault(saved.minPublisherNetCpvMinor, def.minPublisherNetCpvMinor),
      minCpcMinor: positiveOrDefault(saved.minCpcMinor, def.minCpcMinor),
      minCpdMinor: positiveOrDefault(saved.minCpdMinor, def.minCpdMinor),
      promoMinPayoutMinor: positiveOrDefault(saved.promoMinPayoutMinor, def.promoMinPayoutMinor),
      standardMinPayoutMinor: positiveOrDefault(saved.standardMinPayoutMinor, def.standardMinPayoutMinor),
      fastTrackMaxMinor: positiveOrDefault(saved.fastTrackMaxMinor, def.fastTrackMaxMinor),
      sampleBudgetMinor: positiveOrDefault(saved.sampleBudgetMinor, def.sampleBudgetMinor),
      updatedAt: typeof saved.updatedAt === 'string' && saved.updatedAt ? saved.updatedAt : now,
    };

    // Keep XOF synchronized with legacy global settings if currency_pricing_policies_json hasn't overridden XOF yet
    if (code === 'XOF' && !parsedRaw.XOF) {
      const legacyPromo = Number(map.promo_min_payout_minor);
      const legacyStd = Number(map.standard_min_payout_minor ?? map.min_withdrawal_minor);
      const legacyFt = Number(map.fast_track_payout_max_minor);
      if (Number.isFinite(legacyPromo) && legacyPromo > 0) policy.promoMinPayoutMinor = legacyPromo;
      if (Number.isFinite(legacyStd) && legacyStd > 0) policy.standardMinPayoutMinor = legacyStd;
      if (Number.isFinite(legacyFt) && legacyFt > 0) policy.fastTrackMaxMinor = legacyFt;
    }

    if (policy.standardMinPayoutMinor < policy.promoMinPayoutMinor) {
      policy.standardMinPayoutMinor = policy.promoMinPayoutMinor;
    }
    policies[code] = policy;
  }

  return {
    policies,
    list: SUPPORTED_CURRENCY_CODES.map((c) => policies[c]),
    persistedCurrencies,
  };
}

function positiveOrDefault(val: unknown, fallback: number): number {
  const n = Number(val);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function getCurrencyPricingPolicy(currency?: string | null): CurrencyPricingPolicy {
  const code = normalizeCurrencyCode(currency);
  return getCurrencyPricingPolicies().policies[code];
}

export function updateCurrencyPricingPolicy(
  currencyInput: string,
  updates: Partial<{
    minCpvMinor: number;
    minCpmMinor: number;
    minPublisherNetCpvMinor: number;
    minCpcMinor: number;
    minCpdMinor: number;
    promoMinPayoutMinor: number;
    standardMinPayoutMinor: number;
    fastTrackMaxMinor: number;
    sampleBudgetMinor: number;
  }>,
  options?: { syncMatchingPricingRules?: boolean }
): CurrencyPricingPolicy {
  const code = normalizeCurrencyCode(currencyInput);
  const db = getDb();
  const { policies } = getCurrencyPricingPolicies();
  const current = policies[code];
  const now = new Date().toISOString();

  const promoMin = positiveOrDefault(updates.promoMinPayoutMinor, current.promoMinPayoutMinor);
  const stdMin = Math.max(promoMin, positiveOrDefault(updates.standardMinPayoutMinor, current.standardMinPayoutMinor));

  const next: CurrencyPricingPolicy = {
    ...current,
    minCpvMinor: positiveOrDefault(updates.minCpvMinor, current.minCpvMinor),
    minCpmMinor: positiveOrDefault(updates.minCpmMinor, current.minCpmMinor),
    minPublisherNetCpvMinor: positiveOrDefault(updates.minPublisherNetCpvMinor, current.minPublisherNetCpvMinor),
    minCpcMinor: positiveOrDefault(updates.minCpcMinor, current.minCpcMinor),
    minCpdMinor: positiveOrDefault(updates.minCpdMinor, current.minCpdMinor),
    promoMinPayoutMinor: promoMin,
    standardMinPayoutMinor: stdMin,
    fastTrackMaxMinor: positiveOrDefault(updates.fastTrackMaxMinor, current.fastTrackMaxMinor),
    sampleBudgetMinor: positiveOrDefault(updates.sampleBudgetMinor, current.sampleBudgetMinor),
    updatedAt: now,
  };

  policies[code] = next;

  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES ('currency_pricing_policies_json', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(JSON.stringify(policies), now);

  // Keep XOF legacy payout threshold settings synchronized
  if (code === 'XOF') {
    const upsertSetting = db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `);
    upsertSetting.run('promo_min_payout_minor', String(Math.round(next.promoMinPayoutMinor)), now);
    upsertSetting.run('standard_min_payout_minor', String(Math.round(next.standardMinPayoutMinor)), now);
    upsertSetting.run('min_withdrawal_minor', String(Math.round(next.standardMinPayoutMinor)), now);
    upsertSetting.run('fast_track_payout_max_minor', String(Math.round(next.fastTrackMaxMinor)), now);
  }

  // Synchronize matching base pricing_rules in this currency (CPV/CPM harmonized across ALL channels)
  if (options?.syncMatchingPricingRules !== false) {
    const syncModelRule = (billingModel: string, newMin: number, allChannels: boolean) => {
      db.prepare(`
        UPDATE pricing_rules
        SET min_rate_minor = ?,
            recommended_rate_minor = CASE WHEN recommended_rate_minor < ? THEN ? ELSE recommended_rate_minor END,
            max_rate_minor = CASE WHEN max_rate_minor < ? THEN ? ELSE max_rate_minor END,
            updated_at = ?
        WHERE ${allChannels ? '1 = 1' : "channel_type = 'whatsapp_status'"}
          AND LOWER(billing_model) = ?
          AND UPPER(currency) = ?
          AND COALESCE(interest, 'ALL') = 'ALL'
          AND COALESCE(city, 'ALL') = 'ALL'
          AND COALESCE(region, 'ALL') = 'ALL'
          AND COALESCE(is_agency_rate, 0) = 0
      `).run(newMin, newMin, newMin, newMin * 4, newMin * 4, now, billingModel, code);
    };
    syncModelRule('cpv', next.minCpvMinor, true);
    syncModelRule('cpm', next.minCpmMinor, true);
    syncModelRule('cpc', next.minCpcMinor, false);
    syncModelRule('cpd', next.minCpdMinor, false);
  }

  invalidateDynamicConfigCache(['system_settings', 'pricing_rules']);
  schedulePostgresTablesSync(['system_settings', 'pricing_rules'], 250);
  return next;
}

export function syncXofWithdrawalSettingsToCurrencyPolicy(params: {
  promoMinPayoutMinor?: number;
  standardMinPayoutMinor?: number;
  fastTrackMaxMinor?: number;
}): void {
  const db = getDb();
  const { policies } = getCurrencyPricingPolicies();
  const current = policies.XOF;
  const now = new Date().toISOString();
  const promoMin = positiveOrDefault(params.promoMinPayoutMinor, current.promoMinPayoutMinor);
  const stdMin = Math.max(promoMin, positiveOrDefault(params.standardMinPayoutMinor, current.standardMinPayoutMinor));
  policies.XOF = {
    ...current,
    promoMinPayoutMinor: promoMin,
    standardMinPayoutMinor: stdMin,
    fastTrackMaxMinor: positiveOrDefault(params.fastTrackMaxMinor, current.fastTrackMaxMinor),
    updatedAt: now,
  };
  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES ('currency_pricing_policies_json', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(JSON.stringify(policies), now);
  invalidateDynamicConfigCache(['system_settings']);
  schedulePostgresTablesSync(['system_settings'], 250);
}

export function resolvePublicPricingSnapshot(params?: {
  countryCode?: string | null;
  currencyOverride?: string | null;
}): ResolvedPublicPricingSnapshot {
  const db = getDb();
  const cc = String(params?.countryCode || 'BJ').toUpperCase().trim().slice(0, 2) || 'BJ';

  const countryRow = db
    .prepare('SELECT country_code, country_name, currency FROM countries_compliance WHERE country_code = ?')
    .get(cc) as { country_code: string; country_name: string; currency: string } | undefined;

  const rawOverride = params?.currencyOverride ? String(params.currencyOverride).toUpperCase().trim() : '';
  const hasValidOverride = (SUPPORTED_CURRENCY_CODES as readonly string[]).includes(rawOverride);
  const effectiveCurrency: SupportedCurrencyCode = hasValidOverride
    ? (rawOverride as SupportedCurrencyCode)
    : normalizeCurrencyCode(countryRow?.currency || getDefaultCurrencyForCountryCode(cc));

  const { policies, persistedCurrencies } = getCurrencyPricingPolicies();
  const policy = policies[effectiveCurrency];
  const hasPersistedPolicy = persistedCurrencies.has(effectiveCurrency);
  const policyUpdatedMs = Date.parse(policy.updatedAt || '');
  const { publisherNetBps } = computeEffectiveCommissionBps('CPV');

  // If the country natively matches the effective currency, let a more recently edited country rule override the currency policy
  const lookupPricingFloor = (model: string): number | null => {
    const row = db
      .prepare(`
        SELECT min_rate_minor, currency, created_at, updated_at
        FROM pricing_rules
        WHERE channel_type = 'whatsapp_status'
          AND LOWER(billing_model) = ?
          AND country_code = ?
          AND UPPER(currency) = ?
          AND COALESCE(interest, 'ALL') = 'ALL'
          AND COALESCE(city, 'ALL') = 'ALL'
          AND COALESCE(region, 'ALL') = 'ALL'
          AND COALESCE(is_agency_rate, 0) = 0
          AND active = 1
        ORDER BY updated_at DESC
        LIMIT 1
      `)
      .get(model, cc, effectiveCurrency) as
      | { min_rate_minor: number; currency: string; created_at?: string; updated_at?: string }
      | undefined;
    if (!row || Number(row.min_rate_minor) <= 0) {
      return null;
    }

    const ruleUpdatedMs = Date.parse(row.updated_at || '');
    const ruleCreatedMs = Date.parse(row.created_at || '');
    if (hasPersistedPolicy) {
      // Currency policy was explicitly saved by admin: only override if the country rule was edited AFTER the currency policy
      if (!Number.isFinite(ruleUpdatedMs) || !Number.isFinite(policyUpdatedMs) || ruleUpdatedMs <= policyUpdatedMs) {
        return null;
      }
    } else {
      // No currency policy saved yet: only override default policy if the country rule was explicitly edited post-seed
      if (!Number.isFinite(ruleUpdatedMs) || !Number.isFinite(ruleCreatedMs) || ruleUpdatedMs <= ruleCreatedMs) {
        return null;
      }
    }

    return Number(row.min_rate_minor);
  };

  const countryCpv = lookupPricingFloor('cpv');
  const countryCpm = lookupPricingFloor('cpm');
  const countryCpc = lookupPricingFloor('cpc');
  const countryCpd = lookupPricingFloor('cpd');

  const minCpvMinor = countryCpv ?? policy.minCpvMinor;
  const minCpmMinor = countryCpm ?? policy.minCpmMinor;
  const minCpcMinor = countryCpc ?? policy.minCpcMinor;
  const minCpdMinor = countryCpd ?? policy.minCpdMinor;

  // Publisher net floor: use the explicit admin currency policy value (or proportional net if country rule raised the CPV floor)
  const rawProportionalNet = (minCpvMinor * publisherNetBps) / 10000;
  const minPublisherNetCpvMinor =
    countryCpv !== null && countryCpv !== policy.minCpvMinor
      ? Math.max(
          policy.minorFactor === 1 ? 1 : 0.5,
          policy.minorFactor === 1 ? Math.round(rawProportionalNet * 10) / 10 : Math.round(rawProportionalNet * 100) / 100
        )
      : policy.minPublisherNetCpvMinor;

  const sampleBudgetViews = minCpvMinor > 0 ? Math.round(policy.sampleBudgetMinor / minCpvMinor) : 10000;

  return {
    countryCode: cc,
    countryName: countryRow?.country_name || cc,
    currency: effectiveCurrency,
    currencySymbol: policy.symbol,
    minorFactor: policy.minorFactor,
    minCpvMinor,
    minCpmMinor,
    minPublisherNetCpvMinor,
    minCpcMinor,
    minCpdMinor,
    promoMinPayoutMinor: policy.promoMinPayoutMinor,
    standardMinPayoutMinor: policy.standardMinPayoutMinor,
    fastTrackMaxMinor: policy.fastTrackMaxMinor,
    sampleBudgetMinor: policy.sampleBudgetMinor,
    sampleBudgetViews,
    formatted: {
      minCpv: formatSmartCurrencyAmount(minCpvMinor, effectiveCurrency),
      minCpm: formatSmartCurrencyAmount(minCpmMinor, effectiveCurrency),
      minPublisherNetCpv: formatSmartCurrencyAmount(minPublisherNetCpvMinor, effectiveCurrency),
      minCpc: formatSmartCurrencyAmount(minCpcMinor, effectiveCurrency),
      minCpd: formatSmartCurrencyAmount(minCpdMinor, effectiveCurrency),
      promoMinPayout: formatSmartCurrencyAmount(policy.promoMinPayoutMinor, effectiveCurrency),
      standardMinPayout: formatSmartCurrencyAmount(policy.standardMinPayoutMinor, effectiveCurrency),
      fastTrackMax: formatSmartCurrencyAmount(policy.fastTrackMaxMinor, effectiveCurrency),
      sampleBudget: formatSmartCurrencyAmount(policy.sampleBudgetMinor, effectiveCurrency),
    },
    pricingSource: countryCpv !== null ? 'country_rule' : 'currency_policy',
    publisherNetBps,
  };
}
