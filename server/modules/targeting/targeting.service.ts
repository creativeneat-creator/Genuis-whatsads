import { getDb } from '../../db/client.ts';
import { getDefaultPrefixForCountry, prefixToCountryCode } from '../../../src/lib/targetingCatalog.ts';
import type { TargetingCondition, TargetingGroup } from '../../../src/types/whatsads.ts';

const FORBIDDEN_FIELDS = new Set([
  'ethnicity',
  'ethnie',
  'religion',
  'race',
  'political_opinion',
  'health_status',
  'sexual_orientation',
  'social_class',
  'inferred_income',
  'wealth',
  'patrimoine',
]);

const FORBIDDEN_KEYWORDS = [
  'ethnie',
  'religion',
  'musulman',
  'chretien',
  'animiste',
  'classe sociale',
  'riche',
  'pauvre',
  'patrimoine',
  'revenu mensuel',
];

export interface TargetingValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  naturalLanguageSummary: string;
  estimatedAudience: number;
  matchedPublishersCount: number;
  privacyThresholdMet: boolean;
  privacyMinAudience: number;
  policyVersion: string;
}

export interface TargetablePublisher {
  country_code?: string | null;
  region?: string | null;
  city?: string | null;
  district?: string | null;
  bio?: string | null;
  contact_country_prefixes_json?: string | null;
  audience_country_weights_json?: string | null;
  measured_geo_json?: string | null;
  measured_hours_json?: string | null;
  calibration_clicks?: number | null;
  calibrated_at?: string | null;
  languages_json?: string | null;
  categories_json?: string | null;
  interests_json?: string | null;
  age_brackets_json?: string | null;
  education_levels_json?: string | null;
  professions_json?: string | null;
  accepted_formats_json?: string | null;
  refused_categories_json?: string | null;
  channel_types?: string[];
}

export interface PublisherTargetingEvaluation {
  matched: boolean;
  scoreBoost: number;
  matchedReasons: string[];
  audienceFactor: number;
}

function parseStrArray(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((v) => String(v).toLowerCase()) : [];
  } catch {
    return [];
  }
}

export function getEffectiveCountryWeights(pub: TargetablePublisher): {
  weights: Record<string, number>;
  source: 'measured' | 'declared_weights' | 'prefixes_fallback';
} {
  // Priority 1: Real clicks / calibration signal measured by Tracking WhatsAds
  if (pub.measured_geo_json) {
    try {
      const parsed = JSON.parse(pub.measured_geo_json) as Record<string, { count?: number; pct?: number }>;
      if (parsed && typeof parsed === 'object') {
        let totalClicks = 0;
        const measured: Record<string, number> = {};
        for (const [k, v] of Object.entries(parsed)) {
          const code = k.trim().toUpperCase();
          const cnt = Number(v?.count || 0);
          const pct = Number(v?.pct || 0);
          totalClicks += cnt;
          if (/^[A-Z]{2}$/.test(code) && pct > 0) {
            measured[code] = pct;
          }
        }
        if (Object.keys(measured).length > 0 && (totalClicks >= 3 || (pub.calibrated_at && totalClicks >= 1))) {
          return { weights: measured, source: 'measured' };
        }
      }
    } catch {
      // ignore invalid json
    }
  }

  // Priority 2: Publisher local contact prefix analysis / manual % weights
  if (pub.audience_country_weights_json) {
    try {
      const parsed = JSON.parse(pub.audience_country_weights_json) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object') {
        const declared: Record<string, number> = {};
        let sum = 0;
        for (const [k, v] of Object.entries(parsed)) {
          const code = k.trim().toUpperCase();
          const pct = Number(v || 0);
          if (/^[A-Z]{2}$/.test(code) && pct > 0) {
            declared[code] = pct;
            sum += pct;
          }
        }
        if (sum > 0) {
          return { weights: declared, source: 'declared_weights' };
        }
      }
    } catch {
      // ignore
    }
  }

  // Priority 3: Fallback from country_code + contact prefixes
  const prefixes = parseStrArray(pub.contact_country_prefixes_json);
  const countries = Array.from(
    new Set([
      ...(pub.country_code ? [pub.country_code.trim().toUpperCase()] : []),
      ...prefixes.map((p) => (prefixToCountryCode(p) || '').toUpperCase()).filter(Boolean),
    ])
  );
  const fallback: Record<string, number> = {};
  if (countries.length > 0) {
    const share = Math.round(100 / countries.length);
    for (const cc of countries) fallback[cc] = share;
  }
  return { weights: fallback, source: 'prefixes_fallback' };
}

const DEMOGRAPHIC_FACTORS: Record<string, number> = {
  age_bracket: 0.55,
  gender: 0.5,
  profession_family: 0.45,
  education_level: 0.55,
};

function evaluateCondition(
  pub: TargetablePublisher,
  cond: TargetingCondition
): { matched: boolean; scoreBoost: number; reason: string | null; factor: number } {
  const vals = (cond.values || []).map((v) => String(v).trim().toLowerCase()).filter(Boolean);
  if (vals.length === 0) return { matched: true, scoreBoost: 0, reason: null, factor: 1 };

  const isNotIn = cond.operator === 'not_in';

  // Gender remains audience-level ratio only (privacy-first, no individual viewer profiling)
  if (cond.field === 'gender') {
    const baseFactor = isNotIn ? 0.85 : Math.min(0.95, DEMOGRAPHIC_FACTORS.gender * Math.max(1, vals.length * 0.75));
    return {
      matched: true,
      scoreBoost: 2,
      reason: `Segment audience ciblé (${cond.field})`,
      factor: baseFactor,
    };
  }

  let fieldMatches = false;
  let matchLabel = '';
  let factor = 1;

  switch (cond.field) {
    case 'country': {
      const c = (pub.country_code || '').toLowerCase();
      const prefixes = parseStrArray(pub.contact_country_prefixes_json);
      const prefixCountries = prefixes.map((p) => (prefixToCountryCode(p) || '').toLowerCase()).filter(Boolean);
      const { weights, source } = getEffectiveCountryWeights(pub);
      const upperVals = Array.from(new Set(vals.map((v) => v.toUpperCase())));
      const matchedSharePct = upperVals.reduce((sum, code) => sum + (weights[code] || 0), 0);

      if (isNotIn) {
        const excludedShare = Math.min(100, matchedSharePct);
        fieldMatches = !(excludedShare >= 80 || (Boolean(c) && vals.includes(c) && excludedShare === 0));
        factor = Math.max(0.1, (100 - excludedShare) / 100);
        if (fieldMatches) matchLabel = `Pays exclu respecté (${upperVals.join(', ')})`;
        return { matched: fieldMatches, scoreBoost: fieldMatches ? 4 : 0, reason: matchLabel || null, factor };
      }

      fieldMatches = matchedSharePct > 0 || (Boolean(c) && vals.includes(c)) || prefixCountries.some((pc) => vals.includes(pc));
      if (fieldMatches) {
        factor = matchedSharePct > 0 ? Math.max(0.1, Math.min(1, matchedSharePct / 100)) : 1;
        const pctTag = matchedSharePct > 0 ? ` · ${Math.round(matchedSharePct)}% ${source === 'measured' ? 'mesurés' : 'contacts'}` : '';
        matchLabel = `Pays / Contacts ciblés (${upperVals.join(', ')}${pctTag})`;
      }
      break;
    }
    case 'contact_prefix': {
      const prefixes = parseStrArray(pub.contact_country_prefixes_json);
      const normPrefixes = prefixes.map((p) => p.replace(/\s+/g, ''));
      const normVals = vals.map((v) => (v.startsWith('+') ? v : `+${v}`).replace(/\s+/g, ''));
      const { weights } = getEffectiveCountryWeights(pub);
      const valCountries = Array.from(new Set(normVals.map((p) => prefixToCountryCode(p)).filter((x): x is string => Boolean(x))));
      const sharePct = valCountries.reduce((sum, code) => sum + (weights[code] || 0), 0);

      fieldMatches = normPrefixes.some((p) => normVals.includes(p)) || sharePct > 0;
      if (fieldMatches) {
        factor = sharePct > 0 ? Math.max(0.1, Math.min(1, sharePct / 100)) : 1;
        matchLabel = `Préfixe téléphone contacts (${normVals.join(', ')}${sharePct > 0 ? ` · ${Math.round(sharePct)}%` : ''})`;
      }
      break;
    }
    case 'region': {
      const r = (pub.region || '').toLowerCase();
      fieldMatches = Boolean(r) && vals.some((v) => r.includes(v) || v.includes(r));
      if (fieldMatches) matchLabel = `Région ciblée (${pub.region})`;
      break;
    }
    case 'city': {
      const c = (pub.city || '').toLowerCase();
      fieldMatches = Boolean(c) && vals.some((v) => c.includes(v) || v.includes(c));
      if (fieldMatches) matchLabel = `Ville ciblée (${pub.city})`;
      break;
    }
    case 'district': {
      const d = (pub.district || '').toLowerCase();
      fieldMatches = Boolean(d) && vals.some((v) => d.includes(v) || v.includes(d));
      if (fieldMatches) matchLabel = `Quartier ciblé (${pub.district})`;
      break;
    }
    case 'language': {
      const langs = parseStrArray(pub.languages_json);
      fieldMatches = langs.some((l) => vals.includes(l));
      if (fieldMatches) matchLabel = `Langue ciblée (${vals.join(', ')})`;
      break;
    }
    case 'interest': {
      const cats = parseStrArray(pub.categories_json);
      const interests = parseStrArray(pub.interests_json);
      const refused = parseStrArray(pub.refused_categories_json);
      const bio = (pub.bio || '').toLowerCase();
      const combined = [...cats, ...interests];
      const hitRefused = !isNotIn && vals.some((v) => refused.some((r) => r.includes(v) || v.includes(r)));
      fieldMatches = !hitRefused && vals.some((v) => combined.some((c) => c.includes(v) || v.includes(c)) || bio.includes(v));
      if (fieldMatches) matchLabel = `Intérêt / Catégorie (${vals.join(', ')})`;
      break;
    }
    case 'age_bracket': {
      const ages = parseStrArray(pub.age_brackets_json);
      if (ages.length === 0) {
        const baseFactor = isNotIn ? 0.85 : Math.min(0.95, DEMOGRAPHIC_FACTORS.age_bracket * Math.max(1, vals.length * 0.75));
        return { matched: true, scoreBoost: 2, reason: 'Segment âge estimé (non déclaré)', factor: baseFactor };
      }
      fieldMatches = vals.some((v) => ages.some((a) => a === v || a.includes(v) || v.includes(a)));
      factor = isNotIn ? 0.85 : Math.min(0.95, DEMOGRAPHIC_FACTORS.age_bracket * Math.max(1, vals.length * 0.75));
      if (fieldMatches) matchLabel = `Tranche d'âge audience (${vals.join(', ')})`;
      break;
    }
    case 'education_level': {
      const edus = parseStrArray(pub.education_levels_json);
      if (edus.length === 0) {
        const baseFactor = isNotIn ? 0.85 : Math.min(0.95, DEMOGRAPHIC_FACTORS.education_level * Math.max(1, vals.length * 0.75));
        return { matched: true, scoreBoost: 2, reason: "Niveau d'études estimé (non déclaré)", factor: baseFactor };
      }
      fieldMatches = vals.some((v) => edus.some((e) => e.includes(v) || v.includes(e)));
      factor = isNotIn ? 0.85 : Math.min(0.95, DEMOGRAPHIC_FACTORS.education_level * Math.max(1, vals.length * 0.75));
      if (fieldMatches) matchLabel = `Niveau d'études (${vals.join(', ')})`;
      break;
    }
    case 'profession_family': {
      const profs = parseStrArray(pub.professions_json);
      if (profs.length === 0) {
        const baseFactor = isNotIn ? 0.85 : Math.min(0.95, DEMOGRAPHIC_FACTORS.profession_family * Math.max(1, vals.length * 0.75));
        return { matched: true, scoreBoost: 2, reason: 'Profession estimée (non déclarée)', factor: baseFactor };
      }
      fieldMatches = vals.some((v) => profs.some((p) => p.includes(v) || v.includes(p)));
      factor = isNotIn ? 0.85 : Math.min(0.95, DEMOGRAPHIC_FACTORS.profession_family * Math.max(1, vals.length * 0.75));
      if (fieldMatches) matchLabel = `Profession audience (${vals.join(', ')})`;
      break;
    }
    case 'channel': {
      const chans = (pub.channel_types || []).map((c) => c.toLowerCase());
      fieldMatches = chans.some((c) => vals.includes(c));
      if (fieldMatches) matchLabel = `Canal ciblé (${vals.join(', ')})`;
      break;
    }
    case 'format': {
      const fmts = parseStrArray(pub.accepted_formats_json);
      fieldMatches = fmts.some((f) => vals.includes(f));
      if (fieldMatches) matchLabel = `Format accepté (${vals.join(', ')})`;
      break;
    }
    default:
      fieldMatches = true;
  }

  const matched = isNotIn ? !fieldMatches : fieldMatches;
  return {
    matched,
    scoreBoost: matched && !isNotIn && matchLabel ? 8 : 0,
    reason: matched && matchLabel ? matchLabel : null,
    factor: matched ? factor : 0,
  };
}

export function hasTargetingFilters(group?: TargetingGroup | null): boolean {
  if (!group) return false;
  const activeConds = (group.conditions || []).some((c) => (c.values || []).length > 0);
  if (activeConds) return true;
  return (group.groups || []).some((g) => hasTargetingFilters(g));
}

export function matchesPublisherTargeting(
  pub: TargetablePublisher,
  group?: TargetingGroup | null
): PublisherTargetingEvaluation {
  if (!group || !hasTargetingFilters(group)) {
    return { matched: true, scoreBoost: 0, matchedReasons: [], audienceFactor: 1 };
  }

  const condResults = (group.conditions || [])
    .filter((c) => (c.values || []).length > 0)
    .map((c) => evaluateCondition(pub, c));

  const subResults = (group.groups || [])
    .filter((sg) => hasTargetingFilters(sg))
    .map((sg) => ({
      matched: matchesPublisherTargeting(pub, sg).matched,
      scoreBoost: matchesPublisherTargeting(pub, sg).scoreBoost,
      reason: matchesPublisherTargeting(pub, sg).matchedReasons[0] || null,
      factor: matchesPublisherTargeting(pub, sg).audienceFactor,
    }));

  const combined = [...condResults, ...subResults];
  if (combined.length === 0) {
    return { matched: true, scoreBoost: 0, matchedReasons: [], audienceFactor: 1 };
  }

  let matched = true;
  if (group.logic === 'OR') {
    matched = combined.some((r) => r.matched);
  } else if (group.logic === 'NOT') {
    matched = !combined.some((r) => r.matched);
  } else {
    matched = combined.every((r) => r.matched);
  }

  const scoreBoost = matched
    ? Math.min(25, combined.reduce((sum, r) => sum + (r.matched ? r.scoreBoost : 0), 0))
    : 0;
  const matchedReasons = matched
    ? Array.from(new Set(combined.map((r) => r.reason).filter((x): x is string => Boolean(x))))
    : [];
  const rawFactor = combined.reduce((acc, r) => acc * (r.factor > 0 ? r.factor : 1), 1);
  const audienceFactor = Math.max(0.08, Math.min(1, rawFactor));

  return { matched, scoreBoost, matchedReasons, audienceFactor };
}

function validateGroupRecursive(group: TargetingGroup, errors: string[], allowGender: boolean, minLegalAge: number): void {
  if (!group || !['AND', 'OR', 'NOT'].includes(group.logic)) {
    errors.push('Opérateur logique de ciblage invalide (autorisés : AND, OR, NOT).');
    return;
  }

  for (const cond of group.conditions || []) {
    if (FORBIDDEN_FIELDS.has(String(cond.field).toLowerCase())) {
      errors.push(`Critère strictement interdit détecté : "${cond.field}".`);
      continue;
    }

    if (cond.field === 'gender' && !allowGender) {
      errors.push('Le ciblage par sexe/genre est désactivé par la politique de conformité du pays sélectionné.');
    }

    if (cond.field === 'age_bracket') {
      for (const val of cond.values || []) {
        const match = /^(\d{2})/.exec(val);
        if (match && Number(match[1]) < minLegalAge) {
          errors.push(`Tranche d'âge "${val}" inférieure à l'âge légal requis (${minLegalAge} ans) pour ce pays.`);
        }
      }
    }

    for (const val of cond.values || []) {
      const lower = String(val).toLowerCase();
      for (const kw of FORBIDDEN_KEYWORDS) {
        if (lower.includes(kw)) {
          errors.push(`Terme ou proxy sensible interdit détecté dans les valeurs de ciblage ("${val}").`);
        }
      }
    }
  }

  for (const sub of group.groups || []) {
    validateGroupRecursive(sub, errors, allowGender, minLegalAge);
  }
}

const FIELD_LABELS: Record<TargetingCondition['field'], string> = {
  country: 'Pays',
  contact_prefix: 'Préfixe pays contacts',
  region: 'Région',
  city: 'Ville',
  district: 'Quartier',
  age_bracket: "Tranche d'âge",
  gender: 'Genre déclaré',
  language: 'Langue',
  profession_family: 'Profession',
  education_level: "Niveau d'études",
  interest: "Centre d'intérêt",
  channel: 'Canal',
  format: 'Format',
};

export function summarizeTargetingGroup(group: TargetingGroup): string {
  const parts: string[] = [];

  for (const c of group.conditions || []) {
    const label = FIELD_LABELS[c.field] || c.field;
    const vals = (c.values || []).join(', ');
    if (!vals) continue;
    const op = c.operator === 'not_in' ? 'exclut' : 'inclut';
    parts.push(`${label} ${op} [${vals}]`);
  }

  for (const sub of group.groups || []) {
    const subStr = summarizeTargetingGroup(sub);
    if (subStr) parts.push(`(${subStr})`);
  }

  if (parts.length === 0) return 'Audience générale conforme (aucun filtre restrictif)';
  if (group.logic === 'NOT') {
    return `SAUF (${parts.join(' ET ')})`;
  }
  const joiner = group.logic === 'OR' ? ' OU ' : ' ET ';
  return parts.join(joiner);
}

export function validateTargeting(countryCode: string, group: TargetingGroup): TargetingValidationResult {
  const db = getDb();
  const compliance = db
    .prepare('SELECT * FROM countries_compliance WHERE country_code = ?')
    .get(countryCode.toUpperCase()) as
    | {
        min_legal_age: number;
        allow_gender_targeting: number;
        privacy_min_audience: number;
        policy_version: string;
      }
    | undefined;

  const minAge = compliance?.min_legal_age ?? 18;
  const allowGender = compliance ? compliance.allow_gender_targeting === 1 : true;
  const minAudience = compliance?.privacy_min_audience ?? 500;
  const policyVersion = compliance?.policy_version ?? '2026.1';

  const errors: string[] = [];
  const warnings: string[] = [];

  validateGroupRecursive(group, errors, allowGender, minAge);

  // Compute real reachable audience from active verified/registered publishers matching country/weights/prefixes + targeting rules
  const upperCountry = countryCode.toUpperCase();
  const countryPrefix = getDefaultPrefixForCountry(upperCountry);
  const pubs = db
    .prepare(`
      SELECT id, declared_audience_size, country_code, region, city, district, bio,
             contact_country_prefixes_json, audience_country_weights_json, measured_geo_json,
             measured_hours_json, calibration_clicks, calibrated_at,
             languages_json, categories_json,
             interests_json, age_brackets_json, education_levels_json, professions_json,
             accepted_formats_json, refused_categories_json
      FROM publisher_profiles
      WHERE UPPER(country_code) = UPPER(?)
         OR contact_country_prefixes_json LIKE ?
         OR audience_country_weights_json LIKE ?
         OR measured_geo_json LIKE ?
    `)
    .all(upperCountry, `%"${countryPrefix}"%`, `%"${upperCountry}"%`, `%"${upperCountry}"%`) as Array<{
    id: string;
    declared_audience_size: number;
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
  }>;

  const channelsByPub = new Map<string, string[]>();
  const allChannels = db
    .prepare('SELECT publisher_id, channel_type FROM publisher_channels WHERE active = 1')
    .all() as Array<{ publisher_id: string; channel_type: string }>;
  for (const ch of allChannels) {
    const arr = channelsByPub.get(ch.publisher_id) || [];
    arr.push(ch.channel_type);
    channelsByPub.set(ch.publisher_id, arr);
  }

  let matchedPublishersCount = 0;
  let estimatedAudience = 0;

  for (const p of pubs) {
    const evalRes = matchesPublisherTargeting(
      { ...p, channel_types: channelsByPub.get(p.id) || [] },
      group
    );
    if (evalRes.matched) {
      matchedPublishersCount += 1;
      estimatedAudience += Math.round((p.declared_audience_size || 0) * evalRes.audienceFactor);
    }
  }

  // Check if hyper-narrow district + multiple filters reduce estimated pool below privacy threshold
  const allConditions: TargetingCondition[] = [];
  const collectConds = (g: TargetingGroup) => {
    for (const c of g.conditions || []) allConditions.push(c);
    for (const sg of g.groups || []) collectConds(sg);
  };
  collectConds(group);

  const hasDistrict = allConditions.some((c) => c.field === 'district' && c.values.length > 0);
  const filterCount = allConditions.filter((c) => c.values.length > 0).length;

  if (hasDistrict && filterCount >= 4 && estimatedAudience < minAudience) {
    warnings.push(
      `Seuil de confidentialité (${minAudience} personnes minimum) non atteint pour ce ciblage très fin. Élargissez à la ville ou retirez un critère pour préserver l'anonymat.`
    );
  }

  if (pubs.length === 0) {
    warnings.push(
      `Aucun éditeur encore inscrit sur ce segment (${countryCode.toUpperCase()}). Les détails granulaires d'audience restent masqués par confidentialité.`
    );
  } else if (matchedPublishersCount === 0 && filterCount > 0) {
    warnings.push(
      `Aucun éditeur ne correspond exactement à ces critères de ciblage sur ${countryCode.toUpperCase()}. Élargissez la zone ou les filtres.`
    );
  }

  const privacyThresholdMet = estimatedAudience >= minAudience || filterCount <= 2;

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    naturalLanguageSummary: summarizeTargetingGroup(group),
    estimatedAudience,
    matchedPublishersCount,
    privacyThresholdMet,
    privacyMinAudience: minAudience,
    policyVersion,
  };
}
