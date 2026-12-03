import { getDb } from '../../db/client.ts';
import { decryptSensitivePii } from './piiCrypto.ts';
import { getDefaultPrefixForCountry } from '../../../src/lib/targetingCatalog.ts';

// Known virtual SMS online receiver prefixes, toll-free & fake burner numbers
const KNOWN_BURNER_PHONE_PREFIXES = [
  '+1555', // North America fictional test block
  '+1201555',
  '+1212555',
  '+1310555',
  '+1415555',
  '+1800',
  '+1888',
  '+1877',
  '+1866',
  '+1855',
  '+1844',
  '+1833',
  '+1900',
  '+4470', // UK personal numbering / VoIP diversion
  '+44800',
  '+44808',
  '+44845',
  '+44870',
  '+33800', // France toll-free / shared cost
  '+33805',
  '+33809',
  '+3389',
  '+336446', // Known French temporary SMS receiver pool
  '+337568', // Known virtual VoIP app range
  '+46700',
  '+3712',
  '+3725',
];

const REPEATED_DIGIT_REGEX = /(\d)\1{6,}/; // e.g., +22999999999 or +2290100000000

export interface TwilioConfig {
  enabled: boolean;
  accountSid: string;
  authToken: string;
  fromNumber: string;
  authTokenConfigured: boolean;
}

export interface PhoneValidationResult {
  valid: boolean;
  normalizedPhone: string;
  lineType?: 'mobile' | 'voip' | 'landline' | 'toll_free' | 'unknown';
  carrier?: string;
  lookupSource?: 'twilio_lookup_v2' | 'local_numbering_plan';
  reason?: string;
}

const twilioLookupCache = new Map<string, { result: PhoneValidationResult; cachedAt: number }>();
const TWILIO_CACHE_TTL_MS = 15 * 60 * 1000;
const MAX_TWILIO_CACHE = 2000;

export function getTwilioRuntimeConfig(): TwilioConfig {
  let dbSid = '';
  let dbToken = '';
  let dbFrom = '';
  let dbEnabled = '';

  try {
    const db = getDb();
    const rows = db
      .prepare(
        "SELECT key, value FROM system_settings WHERE key IN ('twilio_account_sid', 'twilio_auth_token', 'twilio_from_number', 'twilio_enabled')"
      )
      .all() as Array<{ key: string; value: string }>;
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    dbSid = (map.twilio_account_sid || '').trim();
    dbToken = decryptSensitivePii(map.twilio_auth_token);
    dbFrom = (map.twilio_from_number || '').trim();
    dbEnabled = (map.twilio_enabled || '').trim();
  } catch {}

  const accountSid = dbSid || process.env.TWILIO_ACCOUNT_SID?.trim() || '';
  const authToken = dbToken || process.env.TWILIO_AUTH_TOKEN?.trim() || '';
  const fromNumber = dbFrom || process.env.TWILIO_FROM_NUMBER?.trim() || '';
  const enabledFlag = dbEnabled ? dbEnabled === 'true' : process.env.TWILIO_ENABLED === 'true';

  return {
    enabled: Boolean(enabledFlag && accountSid && authToken),
    accountSid,
    authToken,
    fromNumber,
    authTokenConfigured: Boolean(authToken && authToken.length > 0),
  };
}

export function normalizePhoneNumber(raw: string, countryCode = 'BJ'): string {
  let clean = String(raw || '').trim().replace(/[\s\-().]/g, '');
  if (!clean) return '';

  const upperCountry = countryCode.toUpperCase();
  const prefix = getDefaultPrefixForCountry(upperCountry) || '+229';
  const prefixDigits = prefix.slice(1);

  if (clean.startsWith('00')) {
    clean = '+' + clean.slice(2);
  } else if (!clean.startsWith('+')) {
    const minWithPrefix = prefixDigits.length === 1 ? 11 : prefixDigits.length + 7;
    if (clean.startsWith(prefixDigits) && clean.length >= minWithPrefix) {
      clean = '+' + clean;
    } else if (
      (upperCountry === 'BJ' && /^01\d{8}$/.test(clean)) ||
      (upperCountry === 'CI' && /^(01|05|07)\d{8}$/.test(clean))
    ) {
      // Benin (+229 01...) and Côte d'Ivoire (+225 01/05/07...) 10-digit mobile numbers keep the leading 0 in E.164
      clean = prefix + clean;
    } else if (clean.startsWith('0') && clean.length >= 8) {
      clean = prefix + clean.slice(1);
    } else {
      clean = prefix + clean;
    }
  }

  return clean;
}

export function classifyTwilioLineType(params: {
  rawType?: string | null;
  carrierName?: string | null;
  validNumber?: boolean;
  normalizedPhone: string;
}): PhoneValidationResult {
  if (params.validNumber === false) {
    return {
      valid: false,
      normalizedPhone: params.normalizedPhone,
      lookupSource: 'twilio_lookup_v2',
      reason: 'Ce numéro de téléphone n’existe pas auprès des opérateurs de télécommunications.',
    };
  }

  const normalizedType = String(params.rawType || '')
    .replace(/[-_\s]/g, '')
    .toLowerCase();
  const carrier = params.carrierName || undefined;

  if (normalizedType === 'mobile') {
    return {
      valid: true,
      normalizedPhone: params.normalizedPhone,
      lineType: 'mobile',
      carrier,
      lookupSource: 'twilio_lookup_v2',
    };
  }

  if (
    normalizedType === 'voip' ||
    normalizedType === 'nonfixedvoip' ||
    normalizedType === 'fixedvoip' ||
    normalizedType === 'personal' ||
    normalizedType === 'voicemail' ||
    normalizedType === 'pager'
  ) {
    return {
      valid: false,
      normalizedPhone: params.normalizedPhone,
      lineType: 'voip',
      carrier,
      lookupSource: 'twilio_lookup_v2',
      reason: 'Numéro virtuel ou VoIP détecté (strictement interdit sur WhatsAds). Veuillez utiliser une vraie carte SIM mobile.',
    };
  }

  if (normalizedType === 'landline' || normalizedType === 'tollfree' || normalizedType === 'premium' || normalizedType === 'sharedcost') {
    return {
      valid: false,
      normalizedPhone: params.normalizedPhone,
      lineType: normalizedType === 'tollfree' ? 'toll_free' : 'landline',
      carrier,
      lookupSource: 'twilio_lookup_v2',
      reason: 'Les lignes fixes, numéros verts ou surtaxés ne peuvent pas recevoir de SMS OTP. Veuillez saisir un numéro mobile.',
    };
  }

  // Twilio Lookup returned an unknown/unverified line type -> block strictly
  return {
    valid: false,
    normalizedPhone: params.normalizedPhone,
    lineType: 'unknown',
    carrier,
    lookupSource: 'twilio_lookup_v2',
    reason: 'Impossible de confirmer qu’il s’agit d’une ligne mobile cellulaire réelle (carte SIM requise).',
  };
}

function validateAfricanAndGlobalNumberingPlan(normalized: string, countryCode: string): string | null {
  const upperCountry = countryCode.toUpperCase();

  if (upperCountry === 'BJ' && normalized.startsWith('+229')) {
    const national = normalized.slice(4);
    if (national.length !== 8 && national.length !== 10) {
      return 'Un numéro mobile béninois doit comporter 8 ou 10 chiffres (ex: +229 01 XX XX XX XX).';
    }
    if (national.length === 10 && !national.startsWith('01')) {
      return 'Un numéro mobile béninois à 10 chiffres doit commencer par 01.';
    }
  } else if (upperCountry === 'CI' && normalized.startsWith('+225')) {
    const national = normalized.slice(4);
    if (national.length !== 10 || !/^(01|05|07)/.test(national)) {
      return 'Un numéro mobile ivoirien doit comporter 10 chiffres et commencer par 01, 05 ou 07.';
    }
  } else if (upperCountry === 'SN' && normalized.startsWith('+221')) {
    const national = normalized.slice(4);
    if (national.length !== 9 || !national.startsWith('7')) {
      return 'Un numéro mobile sénégalais doit comporter 9 chiffres et commencer par 7.';
    }
  } else if (upperCountry === 'TG' && normalized.startsWith('+228')) {
    const national = normalized.slice(4);
    if (national.length !== 8 || !/^[79]/.test(national)) {
      return 'Un numéro mobile togolais doit comporter 8 chiffres et commencer par 7 ou 9.';
    }
  } else if (upperCountry === 'BF' && normalized.startsWith('+226')) {
    const national = normalized.slice(4);
    if (national.length !== 8 || !/^[0567]/.test(national)) {
      return 'Un numéro mobile burkinabè doit comporter 8 chiffres valides.';
    }
  } else if (upperCountry === 'ML' && normalized.startsWith('+223')) {
    const national = normalized.slice(4);
    if (national.length !== 8 || !/^[56789]/.test(national)) {
      return 'Un numéro mobile malien doit comporter 8 chiffres (commençant par 5, 6, 7, 8 ou 9).';
    }
  } else if (upperCountry === 'NE' && normalized.startsWith('+227')) {
    const national = normalized.slice(4);
    if (national.length !== 8 || !/^[789]/.test(national)) {
      return 'Un numéro mobile nigérien doit comporter 8 chiffres (commençant par 7, 8 ou 9).';
    }
  } else if (upperCountry === 'CM' && normalized.startsWith('+237')) {
    const national = normalized.slice(4);
    if (national.length !== 9 || !national.startsWith('6')) {
      return 'Un numéro mobile camerounais doit comporter 9 chiffres et commencer par 6.';
    }
  } else if (upperCountry === 'GA' && normalized.startsWith('+241')) {
    const national = normalized.slice(4);
    if (national.length < 7 || national.length > 8) {
      return 'Un numéro mobile gabonais doit comporter 7 ou 8 chiffres.';
    }
  } else if (upperCountry === 'CD' && normalized.startsWith('+243')) {
    const national = normalized.slice(4);
    if (national.length !== 9 || !/^[89]/.test(national)) {
      return 'Un numéro mobile congolais (RDC) doit comporter 9 chiffres et commencer par 8 ou 9.';
    }
  } else if (upperCountry === 'FR' && normalized.startsWith('+33')) {
    const national = normalized.slice(3);
    if (national.length !== 9 || !/^[67]/.test(national)) {
      return 'En France, seuls les numéros mobiles (06 ou 07) sont autorisés.';
    }
  }

  return null;
}

export async function validatePhoneRealness(
  rawPhone: string,
  countryCode = 'BJ'
): Promise<PhoneValidationResult> {
  const normalized = normalizePhoneNumber(rawPhone, countryCode);

  // 1. Basic E.164 sanity (+ and between 8 and 15 digits)
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) {
    return {
      valid: false,
      normalizedPhone: normalized,
      reason: 'Numéro de téléphone invalide. Veuillez saisir un numéro complet avec indicatif (ex : +229 01 40 35 58 23).',
    };
  }

  // 2. Reject repeated dummy digits or sequence burns
  if (REPEATED_DIGIT_REGEX.test(normalized) || normalized.includes('12345678') || normalized.includes('00000000')) {
    return {
      valid: false,
      normalizedPhone: normalized,
      reason: 'Numéro de téléphone suspect ou fictif détecté.',
    };
  }

  // 3. Known VoIP / Burner / Toll-Free prefix blacklist
  for (const p of KNOWN_BURNER_PHONE_PREFIXES) {
    if (normalized.startsWith(p)) {
      return {
        valid: false,
        normalizedPhone: normalized,
        lineType: 'voip',
        reason: 'Les numéros VoIP, virtuels, surtaxés ou jetables sont strictement interdits sur WhatsAds. Veuillez utiliser une ligne mobile réelle.',
      };
    }
  }

  // 4. African & International Mobile Numbering Plan Heuristics
  const planError = validateAfricanAndGlobalNumberingPlan(normalized, countryCode);
  if (planError) {
    return {
      valid: false,
      normalizedPhone: normalized,
      reason: planError,
    };
  }

  // 5. Check short-TTL Twilio Lookup cache before calling Twilio API
  const now = Date.now();
  const cached = twilioLookupCache.get(normalized);
  if (cached && now - cached.cachedAt < TWILIO_CACHE_TTL_MS) {
    return cached.result;
  }

  // 6. Twilio Lookup v2 Carrier & Line Type Intelligence (executed BEFORE sending any SMS)
  const twilio = getTwilioRuntimeConfig();
  if (twilio.enabled && twilio.accountSid && twilio.authToken) {
    try {
      const url = `https://lookups.twilio.com/v2/PhoneNumbers/${encodeURIComponent(normalized)}?Fields=line_type_intelligence`;
      const authHeader = 'Basic ' + Buffer.from(`${twilio.accountSid}:${twilio.authToken}`).toString('base64');
      const resp = await fetch(url, {
        headers: { Authorization: authHeader },
        signal: AbortSignal.timeout(4500),
      });

      if (resp.status === 404) {
        const notFoundResult: PhoneValidationResult = {
          valid: false,
          normalizedPhone: normalized,
          lookupSource: 'twilio_lookup_v2',
          reason: 'Ce numéro de téléphone n’existe pas auprès des opérateurs de télécommunications.',
        };
        if (twilioLookupCache.size >= MAX_TWILIO_CACHE) {
          const oldest = twilioLookupCache.keys().next().value;
          if (oldest) twilioLookupCache.delete(oldest);
        }
        twilioLookupCache.set(normalized, { result: notFoundResult, cachedAt: now });
        return notFoundResult;
      }

      if (resp.ok) {
        const data = (await resp.json()) as {
          valid?: boolean;
          line_type_intelligence?: {
            type?: string;
            carrier_name?: string;
          };
        };

        const classified = classifyTwilioLineType({
          rawType: data.line_type_intelligence?.type,
          carrierName: data.line_type_intelligence?.carrier_name,
          validNumber: data.valid,
          normalizedPhone: normalized,
        });

        if (twilioLookupCache.size >= MAX_TWILIO_CACHE) {
          const oldest = twilioLookupCache.keys().next().value;
          if (oldest) twilioLookupCache.delete(oldest);
        }
        twilioLookupCache.set(normalized, { result: classified, cachedAt: now });
        return classified;
      }
    } catch {
      // Graceful fallback to local numbering plan heuristics if Twilio Lookup experiences network timeout
    }
  }

  return {
    valid: true,
    normalizedPhone: normalized,
    lineType: 'mobile',
    lookupSource: 'local_numbering_plan',
  };
}
