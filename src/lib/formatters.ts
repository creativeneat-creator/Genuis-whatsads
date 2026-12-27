export const SUPPORTED_CURRENCIES = [
  { code: 'XOF', label: 'FCFA UEMOA (XOF)', symbol: 'FCFA', flag: '🌍', region: 'Afrique de l’Ouest (Bénin, Sénégal, Côte d’Ivoire...)' },
  { code: 'XAF', label: 'FCFA CEMAC (XAF)', symbol: 'FCFA', flag: '🌍', region: 'Afrique Centrale (Cameroun, Gabon, Congo...)' },
  { code: 'EUR', label: 'Euro (€)', symbol: '€', flag: '🇪🇺', region: 'France & Union Européenne' },
  { code: 'USD', label: 'Dollar US ($)', symbol: '$', flag: '🇺🇸', region: 'États-Unis & International' },
  { code: 'CAD', label: 'Dollar Canadien (CA$)', symbol: 'CA$', flag: '🇨🇦', region: 'Canada' },
  { code: 'GNF', label: 'Franc Guinéen (GNF)', symbol: 'GNF', flag: '🇬🇳', region: 'Guinée' },
  { code: 'NGN', label: 'Naira Nigérian (₦)', symbol: '₦', flag: '🇳🇬', region: 'Nigéria' },
] as const;

export type CurrencyCode = typeof SUPPORTED_CURRENCIES[number]['code'];

const MINOR_FACTORS: Record<string, number> = {
  XOF: 1,
  XAF: 1,
  EUR: 100,
  USD: 100,
  CAD: 100,
  GNF: 1,
  NGN: 1,
};

// Conversion factors against XOF base (1 XOF = value in target currency)
export const EXCHANGE_RATES_FROM_XOF: Record<string, number> = {
  XOF: 1,
  XAF: 1,
  EUR: 1 / 655.957,
  USD: 1 / 615,
  CAD: 1 / 450,
  GNF: 14.5,
  NGN: 2.5,
};

export function getDefaultCurrencyForCountry(countryCode?: string | null): CurrencyCode {
  const code = (countryCode || 'BJ').toUpperCase().trim();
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

export function convertMoney(amountInBase: number, fromCurrency = 'XOF', toCurrency = 'XOF'): number {
  if (fromCurrency === toCurrency || !amountInBase) return amountInBase;
  // Convert from fromCurrency to XOF base
  const rateFrom = EXCHANGE_RATES_FROM_XOF[fromCurrency] ?? 1;
  const amountInXof = fromCurrency === 'XOF' ? amountInBase : amountInBase / rateFrom;
  // Convert from XOF to toCurrency
  const rateTo = EXCHANGE_RATES_FROM_XOF[toCurrency] ?? 1;
  return toCurrency === 'XOF' ? amountInXof : amountInXof * rateTo;
}

export function getUserPreferredCurrency(fallbackCountryCode?: string | null): CurrencyCode {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem('whatsads_user_preferred_currency') as CurrencyCode;
    if (saved && SUPPORTED_CURRENCIES.some((c) => c.code === saved)) {
      return saved;
    }
  }
  return getDefaultCurrencyForCountry(fallbackCountryCode);
}

export function setUserPreferredCurrency(currency: CurrencyCode): void {
  if (typeof window !== 'undefined') {
    localStorage.setItem('whatsads_user_preferred_currency', currency);
    window.dispatchEvent(new CustomEvent('whatsads:currency_changed', { detail: { currency } }));
  }
}

export function getMinorFactorForCurrency(currency = 'XOF'): 1 | 100 {
  return (MINOR_FACTORS[String(currency || 'XOF').toUpperCase()] ?? 1) === 100 ? 100 : 1;
}

export function getCurrencyDisplaySymbol(currency = 'XOF'): string {
  const upper = String(currency || 'XOF').toUpperCase();
  const found = SUPPORTED_CURRENCIES.find((c) => c.code === upper);
  return found ? found.symbol : upper;
}

export function normalizeSupportedCurrency(raw?: string | null): CurrencyCode {
  const upper = String(raw || 'XOF').toUpperCase().trim();
  const found = SUPPORTED_CURRENCIES.find((c) => c.code === upper);
  return found ? found.code : 'XOF';
}

export function getCurrencyMinimumThresholds(currency = 'XOF'): {
  minCampaignBudgetMinor: number;
  minDepositModalMinor: number;
  defaultMinWithdrawalMinor: number;
} {
  const cur = normalizeSupportedCurrency(currency);
  switch (cur) {
    case 'EUR':
    case 'USD':
      return { minCampaignBudgetMinor: 100, minDepositModalMinor: 200, defaultMinWithdrawalMinor: 1000 };
    case 'CAD':
      return { minCampaignBudgetMinor: 100, minDepositModalMinor: 300, defaultMinWithdrawalMinor: 1500 };
    case 'GNF':
      return { minCampaignBudgetMinor: 1500, minDepositModalMinor: 7500, defaultMinWithdrawalMinor: 35000 };
    case 'NGN':
      return { minCampaignBudgetMinor: 250, minDepositModalMinor: 1250, defaultMinWithdrawalMinor: 6000 };
    case 'XAF':
    case 'XOF':
    default:
      return { minCampaignBudgetMinor: 100, minDepositModalMinor: 500, defaultMinWithdrawalMinor: 2500 };
  }
}

export function formatMoney(amountMinor: number, currency = 'XOF'): string {
  const factor = MINOR_FACTORS[currency] ?? 1;
  const major = amountMinor / factor;
  const decimals = factor === 1 ? 0 : 2;
  return `${major.toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} ${currency}`;
}

export function formatSmartMoney(
  amountMinor: number,
  currency = 'XOF',
  options?: { useSymbol?: boolean; forceDecimals?: boolean }
): string {
  const cur = String(currency || 'XOF').toUpperCase();
  const factor = getMinorFactorForCurrency(cur);
  const major = Number(amountMinor || 0) / factor;
  const rounded = Math.round(major * 1000) / 1000;
  const hasFractional = Math.abs(rounded - Math.round(rounded)) > 0.0001;
  let decimals = 0;
  if (hasFractional) {
    const twoDec = Math.round(rounded * 100) / 100;
    decimals =
      Math.abs(rounded - twoDec) > 0.0001
        ? 3
        : Math.abs(twoDec * 10 - Math.round(twoDec * 10)) > 0.0001
        ? 2
        : factor === 100
        ? 2
        : 1;
  } else if (options?.forceDecimals && factor === 100) {
    decimals = 2;
  }
  const numStr = rounded
    .toLocaleString('fr-FR', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    })
    .replace(/[\u00A0\u202F]/g, ' ');
  const unit = options?.useSymbol === false ? cur : getCurrencyDisplaySymbol(cur);
  return `${numStr} ${unit}`;
}

function formatCreativeNumericString(rawNum: string): string {
  const cleaned = rawNum.replace(/[\s\u00A0\u202F]/g, '');
  const decMatch = cleaned.match(/^(\d+)[.,](\d{1,2})$/);
  if (decMatch) {
    const intPart = Number(decMatch[1]);
    const intStr = Number.isFinite(intPart)
      ? intPart.toLocaleString('fr-FR').replace(/[\u00A0\u202F]/g, ' ')
      : decMatch[1];
    return `${intStr},${decMatch[2]}`;
  }
  const digitsOnly = cleaned.replace(/[.,]/g, '');
  const parsed = Number(digitsOnly);
  if (!Number.isFinite(parsed) || digitsOnly.length === 0) return rawNum.trim();
  return parsed.toLocaleString('fr-FR').replace(/[\u00A0\u202F]/g, ' ');
}

export function formatStudioPriceLabel(
  rawPrice: string | null | undefined,
  currencyCode = 'XOF'
): string {
  const trimmed = String(rawPrice || '').trim();
  if (!trimmed) return '';

  // Already contains a currency code/symbol or shorthand suffix (ex: "15 000 F", "25 €", "12 000 FCFA")
  if (
    /\b(fcfa|cfa|xof|xaf|eur|euro|euros|usd|cad|gnf|ngn|gbp|mad|dh|chf|fr)\b|[€$£₦]|\d[\s\u00A0\u202F]*f(?:\b|\/)/i.test(
      trimmed
    )
  ) {
    return trimmed;
  }

  const symbol = getCurrencyDisplaySymbol(currencyCode || 'XOF');

  const pureNumeric = trimmed.match(/^(\d+(?:[\s\u00A0\u202F.,]\d+)*)$/);
  if (pureNumeric) {
    return `${formatCreativeNumericString(pureNumeric[1])} ${symbol}`;
  }

  const prefixedNumeric = trimmed.match(
    /^((?:d[eè]s|[aà]\s+partir\s+de|prix\s*:?|promo\s*:?|seulement|env\.?)\s+)(\d+(?:[\s\u00A0\u202F.,]\d+)*)$/i
  );
  if (prefixedNumeric) {
    return `${prefixedNumeric[1]}${formatCreativeNumericString(prefixedNumeric[2])} ${symbol}`;
  }

  const recurringNumeric = trimmed.match(
    /^(\d+(?:[\s\u00A0\u202F.,]\d+)*)(\s*\/\s*(?:mois|jour|j|h|m|an|kg|l|pcs?|pi[eè]ce|unit[eé]))$/i
  );
  if (recurringNumeric) {
    return `${formatCreativeNumericString(recurringNumeric[1])} ${symbol}${recurringNumeric[2]}`;
  }

  return trimmed;
}

export function formatCurrencyAmount(
  amountInXof: number,
  targetCurrency?: string,
  showConvertedEquivalent = false
): string {
  const currency = (targetCurrency || getUserPreferredCurrency()) as CurrencyCode;
  const factor = MINOR_FACTORS[currency] ?? 1;
  const converted = convertMoney(amountInXof, 'XOF', currency);
  const major = factor === 1 ? converted : converted / factor;
  const decimals = factor === 1 ? 0 : 2;

  const formatted = `${major.toLocaleString('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })} ${currency}`;

  if (showConvertedEquivalent && currency !== 'XOF') {
    return `${formatted} (~${Math.round(amountInXof).toLocaleString('fr-FR')} XOF)`;
  }
  return formatted;
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  if (!rawUrl) return false;
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function isSafeMediaSrc(rawUrl: string): boolean {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return true;
  }
  if (
    /^vault:\/\/[a-zA-Z0-9_-]{8,64}$/.test(trimmed) ||
    trimmed.startsWith('blob:') ||
    /^data:(image\/(png|jpeg|jpg|webp|gif|svg\+xml)|video\/(mp4|webm|quicktime)|audio\/(mpeg|mp3|wav|ogg|aac|mp4|webm));base64,/i.test(
      trimmed
    )
  ) {
    return true;
  }
  return isSafeHttpUrl(trimmed);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}
