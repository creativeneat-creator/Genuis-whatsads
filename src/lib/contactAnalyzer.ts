import { COUNTRY_PREFIX_CATALOG, getDefaultPrefixForCountry } from './targetingCatalog.ts';

export interface CountryWeightBreakdownItem {
  countryCode: string;
  countryName: string;
  prefix: string;
  count: number;
  pct: number;
}

export interface ContactAnalysisResult {
  totalContactsScanned: number;
  recognizedCount: number;
  countryWeights: Record<string, number>;
  prefixes: string[];
  breakdown: CountryWeightBreakdownItem[];
}

// Sorted longest prefix first so +229 matches before +2/+1
const SORTED_CATALOG = [...COUNTRY_PREFIX_CATALOG].sort((a, b) => b.prefix.length - a.prefix.length);

// Extra regional & diaspora prefixes mapped to nearest recognized WhatsAds catalog or ISO code
const EXTRA_PREFIX_MAP: Array<{ prefix: string; countryCode: string; countryName: string }> = [
  { prefix: '+234', countryCode: 'NG', countryName: 'Nigeria' },
  { prefix: '+233', countryCode: 'GH', countryName: 'Ghana' },
  { prefix: '+212', countryCode: 'MA', countryName: 'Maroc' },
  { prefix: '+216', countryCode: 'TN', countryName: 'Tunisie' },
  { prefix: '+213', countryCode: 'DZ', countryName: 'Algérie' },
  { prefix: '+242', countryCode: 'CG', countryName: 'Congo-Brazzaville' },
  { prefix: '+224', countryCode: 'GN', countryName: 'Guinée' },
  { prefix: '+32', countryCode: 'BE', countryName: 'Belgique' },
  { prefix: '+44', countryCode: 'GB', countryName: 'Royaume-Uni' },
].sort((a, b) => b.prefix.length - a.prefix.length);

function cleanPhoneToken(raw: string): string {
  let s = String(raw || '').trim();
  // Keep leading + or digits only
  s = s.replace(/[\s().-]/g, '');
  if (s.startsWith('00')) {
    s = `+${s.slice(2)}`;
  }
  return s;
}

function classifyPhonePrefix(
  rawPhone: string,
  defaultCountryCode: string
): { countryCode: string; countryName: string; prefix: string } | null {
  const cleaned = cleanPhoneToken(rawPhone);
  const digitsOnly = cleaned.replace(/\D/g, '');
  if (digitsOnly.length < 7 || digitsOnly.length > 16) return null;

  if (cleaned.startsWith('+')) {
    for (const c of SORTED_CATALOG) {
      if (cleaned.startsWith(c.prefix)) {
        return { countryCode: c.countryCode, countryName: c.countryName, prefix: c.prefix };
      }
    }
    for (const ext of EXTRA_PREFIX_MAP) {
      if (cleaned.startsWith(ext.prefix)) {
        return { countryCode: ext.countryCode, countryName: ext.countryName, prefix: ext.prefix };
      }
    }
    // Check 3-digit or 2-digit country calling prefix even if unrecognized
    return null;
  }

  // Local phone number without country prefix -> belongs to publisher's primary country
  const fallbackCode = String(defaultCountryCode || 'BJ').toUpperCase();
  const defCat = COUNTRY_PREFIX_CATALOG.find((c) => c.countryCode === fallbackCode);
  return {
    countryCode: fallbackCode,
    countryName: defCat?.countryName || fallbackCode,
    prefix: defCat?.prefix || getDefaultPrefixForCountry(fallbackCode),
  };
}

/**
 * Pure client-side aggregation: receives raw phone strings ONLY in browser memory,
 * extracts ONLY country calling prefixes & % distribution, and discards every phone number immediately.
 */
export function aggregatePhoneNumbersLocally(
  rawPhones: string[],
  defaultCountryCode: string
): ContactAnalysisResult {
  const buckets = new Map<string, { countryCode: string; countryName: string; prefix: string; count: number }>();
  const seenNormalized = new Set<string>();
  let totalScanned = 0;

  for (const raw of rawPhones) {
    const cleaned = cleanPhoneToken(raw);
    const digits = cleaned.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 16) continue;
    // Deduplicate identical numbers within contact export
    const dedupKey = cleaned.startsWith('+') ? cleaned : digits;
    if (seenNormalized.has(dedupKey)) continue;
    seenNormalized.add(dedupKey);
    totalScanned += 1;

    const match = classifyPhonePrefix(cleaned, defaultCountryCode);
    if (!match) continue;
    const prev = buckets.get(match.countryCode);
    if (prev) {
      prev.count += 1;
    } else {
      buckets.set(match.countryCode, { ...match, count: 1 });
    }
  }

  const recognizedCount = Array.from(buckets.values()).reduce((s, b) => s + b.count, 0);
  if (recognizedCount === 0) {
    return {
      totalContactsScanned: totalScanned,
      recognizedCount: 0,
      countryWeights: {},
      prefixes: [],
      breakdown: [],
    };
  }

  const rawItems = Array.from(buckets.values()).map((b) => {
    const exact = (b.count * 100) / recognizedCount;
    const floored = Math.floor(exact);
    return { ...b, pct: floored, rem: exact - floored };
  });

  let remainder = 100 - rawItems.reduce((s, i) => s + i.pct, 0);
  rawItems.sort((a, b) => b.rem - a.rem || b.count - a.count);
  for (let i = 0; i < rawItems.length && remainder > 0; i += 1) {
    rawItems[i].pct += 1;
    remainder -= 1;
  }

  const sorted = rawItems.sort((a, b) => b.pct - a.pct || b.count - a.count);
  const countryWeights: Record<string, number> = {};
  const prefixes: string[] = [];
  const breakdown: CountryWeightBreakdownItem[] = [];

  for (const item of sorted) {
    if (item.pct <= 0) continue;
    countryWeights[item.countryCode] = item.pct;
    if (!prefixes.includes(item.prefix)) prefixes.push(item.prefix);
    breakdown.push({
      countryCode: item.countryCode,
      countryName: item.countryName,
      prefix: item.prefix,
      count: item.count,
      pct: item.pct,
    });
  }

  return {
    totalContactsScanned: totalScanned,
    recognizedCount,
    countryWeights,
    prefixes,
    breakdown,
  };
}

/**
 * Parses a vCard (.vcf) or CSV/TXT contact export completely offline in the browser.
 * Zero contact names or phone numbers ever leave the user's device.
 */
export function analyzeVcfOrCsvText(text: string, defaultCountryCode: string): ContactAnalysisResult {
  const phones: string[] = [];
  const lines = String(text || '').split(/\r?\n/);

  const isVcf = lines.some((l) => l.trim().toUpperCase().startsWith('BEGIN:VCARD') || l.trim().toUpperCase().startsWith('TEL'));

  if (isVcf) {
    for (const line of lines) {
      const upper = line.toUpperCase();
      if (upper.startsWith('TEL')) {
        const colonIdx = line.indexOf(':');
        if (colonIdx !== -1) {
          const num = line.slice(colonIdx + 1).trim();
          if (num) phones.push(num);
        }
      }
    }
  } else {
    // CSV or plain list: scan tokens resembling international or local phone numbers
    const phoneRegex = /(?:\+|00)?\d[\d\s().-]{6,18}\d/g;
    for (const line of lines) {
      const matches = line.match(phoneRegex);
      if (matches) {
        for (const m of matches) {
          phones.push(m);
        }
      }
    }
  }

  return aggregatePhoneNumbersLocally(phones, defaultCountryCode);
}

export function isNativeContactPickerSupported(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as unknown as { contacts?: { select?: unknown } };
  return Boolean(nav.contacts && typeof nav.contacts.select === 'function');
}

export async function analyzeNativeDeviceContacts(defaultCountryCode: string): Promise<ContactAnalysisResult> {
  if (!isNativeContactPickerSupported()) {
    throw new Error('Sélecteur natif indisponible sur ce navigateur. Utilisez l’import .vcf / .csv.');
  }
  const nav = navigator as unknown as {
    contacts: { select: (props: string[], opts: { multiple: boolean }) => Promise<Array<{ tel?: string[] }>> };
  };
  const selected = await nav.contacts.select(['tel'], { multiple: true });
  const rawPhones: string[] = [];
  for (const contact of selected || []) {
    if (Array.isArray(contact?.tel)) {
      for (const t of contact.tel) {
        if (typeof t === 'string') rawPhones.push(t);
      }
    }
  }
  return aggregatePhoneNumbersLocally(rawPhones, defaultCountryCode);
}

export function normalizeWeightsMap(weights: Record<string, number>): Record<string, number> {
  const entries = Object.entries(weights).filter(([, v]) => Number.isFinite(v) && v > 0);
  const sum = entries.reduce((s, [, v]) => s + v, 0);
  if (sum <= 0) return {};

  const scaled = entries.map(([k, v]) => {
    const exact = (v * 100) / sum;
    const floored = Math.floor(exact);
    return { k: k.toUpperCase(), pct: floored, rem: exact - floored };
  });
  let remainder = 100 - scaled.reduce((s, x) => s + x.pct, 0);
  scaled.sort((a, b) => b.rem - a.rem || b.pct - a.pct);
  for (let i = 0; i < scaled.length && remainder > 0; i += 1) {
    scaled[i].pct += 1;
    remainder -= 1;
  }
  const out: Record<string, number> = {};
  for (const item of scaled) {
    if (item.pct > 0) out[item.k] = item.pct;
  }
  return out;
}
