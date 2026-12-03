import { randomUUID } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { getEffectiveCountryWeights, matchesPublisherTargeting } from '../targeting/targeting.service.ts';
import { parseCountryWeights, parseMeasuredGeo } from '../targeting/audienceLearning.service.ts';
import { getDefaultPrefixForCountry } from '../../../src/lib/targetingCatalog.ts';
import type { TargetingGroup } from '../../../src/types/whatsads.ts';
import { applyTierPriceMultiplier, getPublisherTierMap, resolveEffectiveTierConfig } from './tiers.service.ts';
import { evaluatePublisherVerifiedBadge } from './verification.service.ts';

export interface TrustScoreBreakdown {
  score: number;
  tier: 'Standard' | 'Confirmé' | 'Éligible Premium Publishers';
  factors: Array<{ label: string; delta: number; detail: string }>;
  computedAt: string;
}

export function computePublisherTrustScore(publisherId: string): TrustScoreBreakdown {
  const db = getDb();
  const pub = db.prepare('SELECT * FROM publisher_profiles WHERE id = ?').get(publisherId) as
    | {
        id: string;
        public_name: string;
        bio: string | null;
        city: string | null;
        languages_json: string;
        categories_json: string;
        verification_status: string;
        calibration_clicks?: number | null;
        calibrated_at?: string | null;
      }
    | undefined;

  if (!pub) {
    throw new Error('Profil éditeur introuvable.');
  }

  let score = 50; // Base meritocratic start
  const factors: Array<{ label: string; delta: number; detail: string }> = [];

  // 1. Profile completeness & reliability
  const langs = JSON.parse(pub.languages_json || '[]') as string[];
  const cats = JSON.parse(pub.categories_json || '[]') as string[];
  if (pub.bio && pub.city && langs.length > 0 && cats.length > 0) {
    score += 10;
    factors.push({ label: 'Fiabilité du profil', delta: 10, detail: 'Profil complet, zone, langues et catégories renseignées.' });
  } else {
    factors.push({ label: 'Profil à compléter', delta: 0, detail: 'Complétez ville, bio et catégories pour gagner +10 points.' });
  }

  if (pub.verification_status === 'verified') {
    score += 10;
    factors.push({ label: 'Identité vérifiée', delta: 10, detail: 'Vérification éditeur validée.' });
  }

  const calClicks = Number(pub.calibration_clicks || 0);
  if (pub.calibrated_at || calClicks >= 1) {
    const calBonus = calClicks >= 5 ? 8 : 5;
    score += calBonus;
    factors.push({
      label: 'Audience calibrée WhatsAds',
      delta: calBonus,
      detail: `${calClicks} clic(s) réels collectés via Statut de Calibrage WhatsAds.`,
    });
  } else {
    factors.push({
      label: 'Calibrage Statut WhatsApp',
      delta: 0,
      detail: 'Partagez votre lien de calibrage en Statut WhatsApp pour gagner jusqu’à +8 points.',
    });
  }

  // 2. Reservation commitment & cancellations
  const resStats = db
    .prepare(`
      SELECT
        COUNT(*) as total,
        SUM(CASE WHEN status IN ('published_declared', 'completed') THEN 1 ELSE 0 END) as fulfilled,
        SUM(CASE WHEN status = 'cancelled' THEN 1 ELSE 0 END) as cancelled
      FROM reservations WHERE publisher_id = ?
    `)
    .get(publisherId) as { total: number; fulfilled: number; cancelled: number };

  if (resStats.fulfilled > 0) {
    const bonus = Math.min(15, resStats.fulfilled * 3);
    score += bonus;
    factors.push({
      label: 'Respect des engagements',
      delta: bonus,
      detail: `${resStats.fulfilled} diffusion(s) confirmée(s) dans les délais.`,
    });
  }

  if (resStats.cancelled > 0) {
    const malus = Math.min(20, resStats.cancelled * 5);
    score -= malus;
    factors.push({
      label: 'Annulations',
      delta: -malus,
      detail: `${resStats.cancelled} campagne(s) annulée(s) après acceptation.`,
    });
  }

  // 3. Validated tracking quality
  const trackStats = db
    .prepare(`
      SELECT
        SUM(CASE WHEN status = 'validated' THEN 1 ELSE 0 END) as valid_events,
        SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected_events
      FROM tracking_events WHERE publisher_id = ?
    `)
    .get(publisherId) as { valid_events: number; rejected_events: number };

  const validEv = trackStats.valid_events || 0;
  const rejectedEv = trackStats.rejected_events || 0;

  if (validEv >= 5) {
    const ratio = validEv / Math.max(1, validEv + rejectedEv);
    const qualityBonus = ratio >= 0.9 ? 15 : ratio >= 0.75 ? 8 : 2;
    score += qualityBonus;
    factors.push({
      label: 'Qualité du trafic Tracking WhatsAds',
      delta: qualityBonus,
      detail: `${validEv} événement(s) validé(s) (${Math.round(ratio * 100)}% de validité).`,
    });
  }

  // 4. Justified disputes lost by publisher
  const lostDisputes = db
    .prepare(`SELECT COUNT(*) as cnt FROM disputes WHERE publisher_id = ? AND status = 'resolved_advertiser'`)
    .get(publisherId) as { cnt: number };

  if (lostDisputes.cnt > 0) {
    const disputeMalus = Math.min(25, lostDisputes.cnt * 10);
    score -= disputeMalus;
    factors.push({
      label: 'Litiges justifiés',
      delta: -disputeMalus,
      detail: `${lostDisputes.cnt} litige(s) résolu(s) en faveur de l’annonceur.`,
    });
  }

  score = Math.max(0, Math.min(100, score));
  const isPremium = score >= 80 && validEv >= 10 ? 1 : 0;
  const tier: TrustScoreBreakdown['tier'] =
    isPremium === 1 ? 'Éligible Premium Publishers' : score >= 65 ? 'Confirmé' : 'Standard';
  const now = new Date().toISOString();

  db.prepare('UPDATE publisher_profiles SET trust_score = ?, is_premium = ?, updated_at = ? WHERE id = ?').run(
    score,
    isPremium,
    now,
    publisherId
  );

  db.prepare(`
    INSERT INTO reputation_history (id, publisher_id, score, factors_json, computed_at)
    VALUES (?, ?, ?, ?, ?)
  `).run(randomUUID(), publisherId, score, JSON.stringify(factors), now);

  try {
    evaluatePublisherVerifiedBadge(publisherId, { applySync: true });
  } catch {
    // non-blocking auto-verification sync
  }

  return { score, tier, factors, computedAt: now };
}

export function matchPublishersForCampaign(params: {
  countryCode: string;
  city?: string;
  channelType: string;
  format: string;
  unitPriceMinor: number;
  language?: string;
  targeting?: TargetingGroup;
}) {
  const db = getDb();
  const upperCountry = params.countryCode.toUpperCase();
  const countryPrefix = getDefaultPrefixForCountry(upperCountry);
  const tierMap = getPublisherTierMap();
  const rows = db
    .prepare(`
      SELECT pp.id, pp.public_name, pp.avatar_url, pp.bio, pp.country_code, pp.region, pp.city, pp.district,
             pp.contact_country_prefixes_json, pp.audience_country_weights_json, pp.measured_geo_json,
             pp.measured_hours_json, pp.calibration_clicks, pp.calibrated_at,
             pp.languages_json, pp.categories_json,
             pp.interests_json, pp.age_brackets_json, pp.education_levels_json, pp.professions_json,
             pp.accepted_formats_json, pp.refused_categories_json,
             pp.availability_slots_per_day, pp.declared_audience_size, pp.audience_source,
             pp.base_rate_cpc_minor, pp.base_rate_forfait_minor, pp.currency,
             pp.trust_score, pp.is_premium, pp.verification_status,
             COALESCE(pp.publisher_tier, 'standard') as publisher_tier,
             pc.channel_type, pc.declared_reach, pc.verified_reach, pc.reach_source
      FROM publisher_profiles pp
      LEFT JOIN publisher_channels pc ON pc.publisher_id = pp.id AND pc.channel_type = ? AND pc.active = 1
      WHERE UPPER(pp.country_code) = UPPER(?)
         OR pp.contact_country_prefixes_json LIKE ?
         OR pp.audience_country_weights_json LIKE ?
         OR pp.measured_geo_json LIKE ?
      ORDER BY pp.trust_score DESC
    `)
    .all(params.channelType, upperCountry, `%"${countryPrefix}"%`, `%"${upperCountry}"%`, `%"${upperCountry}"%`) as Array<{
    id: string;
    public_name: string;
    avatar_url: string | null;
    bio: string | null;
    country_code: string;
    region: string | null;
    city: string | null;
    district: string | null;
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
    availability_slots_per_day: number;
    declared_audience_size: number;
    audience_source: string;
    base_rate_cpc_minor: number;
    base_rate_forfait_minor: number;
    currency: string;
    trust_score: number;
    is_premium: number;
    verification_status: string;
    publisher_tier: string;
    channel_type: string | null;
    declared_reach: number | null;
    verified_reach: number | null;
    reach_source: string | null;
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

  const activeSlotsRows = db
    .prepare(`
      SELECT publisher_id, COUNT(*) as active_cnt
      FROM reservations
      WHERE status IN ('accepted', 'published_declared')
      GROUP BY publisher_id
    `)
    .all() as Array<{ publisher_id: string; active_cnt: number }>;
  const activeSlotsByPub = new Map<string, number>();
  for (const r of activeSlotsRows) {
    activeSlotsByPub.set(r.publisher_id, Number(r.active_cnt || 0));
  }

  const histPerfRows = db
    .prepare(`
      SELECT publisher_id,
             SUM(CASE WHEN status = 'validated' THEN 1 ELSE 0 END) as valid_cnt,
             SUM(CASE WHEN status = 'validated' AND event_type IN ('lead', 'conversion') THEN 1 ELSE 0 END) as outcome_cnt,
             SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) as rejected_cnt
      FROM tracking_events
      WHERE publisher_id IS NOT NULL
      GROUP BY publisher_id
    `)
    .all() as Array<{ publisher_id: string; valid_cnt: number; outcome_cnt: number; rejected_cnt: number }>;
  const histPerfByPub = new Map<string, { valid: number; outcome: number; rejected: number }>();
  for (const hp of histPerfRows) {
    histPerfByPub.set(hp.publisher_id, {
      valid: Number(hp.valid_cnt || 0),
      outcome: Number(hp.outcome_cnt || 0),
      rejected: Number(hp.rejected_cnt || 0),
    });
  }

  return rows
    .map((p) => {
      const targetPub = {
        country_code: p.country_code,
        region: p.region,
        city: p.city,
        district: p.district,
        bio: p.bio,
        contact_country_prefixes_json: p.contact_country_prefixes_json,
        audience_country_weights_json: p.audience_country_weights_json,
        measured_geo_json: p.measured_geo_json,
        measured_hours_json: p.measured_hours_json,
        calibration_clicks: p.calibration_clicks,
        calibrated_at: p.calibrated_at,
        languages_json: p.languages_json,
        categories_json: p.categories_json,
        interests_json: p.interests_json,
        age_brackets_json: p.age_brackets_json,
        education_levels_json: p.education_levels_json,
        professions_json: p.professions_json,
        accepted_formats_json: p.accepted_formats_json,
        refused_categories_json: p.refused_categories_json,
        channel_types: channelsByPub.get(p.id) || (p.channel_type ? [p.channel_type] : []),
      };
      const targetEval = matchesPublisherTargeting(targetPub, params.targeting);
      return { row: p, targetPub, targetEval };
    })
    .filter(({ row: p, targetEval }) => {
      if (!targetEval.matched) return false;
      const pubChannels = channelsByPub.get(p.id) || [];
      if (params.channelType && pubChannels.length > 0 && !pubChannels.includes(params.channelType)) {
        return false;
      }
      return true;
    })
    .map(({ row: p, targetPub, targetEval }) => {
      const reasons: string[] = [];
      let matchScore = 36;

      const pubPrefixes = JSON.parse(p.contact_country_prefixes_json || '[]') as string[];
      const effectiveGeo = getEffectiveCountryWeights(targetPub);
      const targetSharePct = effectiveGeo.weights[upperCountry] || 0;

      if (targetSharePct > 0) {
        const geoBoost = Math.max(4, Math.round((targetSharePct / 100) * 18));
        matchScore += geoBoost;
        reasons.push(
          effectiveGeo.source === 'measured'
            ? `Audience réelle mesurée (${targetSharePct}% sur ${upperCountry})`
            : `Part contacts ${upperCountry} (${targetSharePct}%)`
        );
      } else if (p.country_code === upperCountry) {
        matchScore += 15;
        reasons.push(`Zone pays compatible (${p.country_code})`);
      } else if (pubPrefixes.includes(countryPrefix)) {
        matchScore += 10;
        reasons.push(`Contacts ${countryPrefix} (${upperCountry})`);
      }
      if (params.city && p.city && p.city.toLowerCase() === params.city.toLowerCase()) {
        matchScore += 15;
        reasons.push(`Ville ciblée exacte (${p.city})`);
      }

      const langs = JSON.parse(p.languages_json || '[]') as string[];
      if (params.language && langs.includes(params.language)) {
        matchScore += 10;
        reasons.push(`Langue supportée (${params.language})`);
      }

      const formats = JSON.parse(p.accepted_formats_json || '[]') as string[];
      if (formats.includes(params.format)) {
        matchScore += 8;
        reasons.push(`Format accepté (${params.format})`);
      }

      if (p.channel_type === params.channelType) {
        matchScore += 14;
        reasons.push(`Canal actif configuré (${params.channelType})`);
        if (p.verified_reach && p.verified_reach > 0) {
          matchScore += 4;
          reasons.push(`Portée canal vérifiée (${p.verified_reach.toLocaleString('fr-FR')})`);
        }
      }

      if (targetEval.scoreBoost > 0) {
        matchScore += targetEval.scoreBoost;
        for (const r of targetEval.matchedReasons) {
          if (!reasons.includes(r)) reasons.push(r);
        }
      }

      if (p.calibrated_at) {
        matchScore += 4;
      }

      const activeReservationsCount = activeSlotsByPub.get(p.id) || 0;
      const totalSlotsPerDay = Math.max(1, Number(p.availability_slots_per_day || 3));
      const remainingSlots = Math.max(0, totalSlotsPerDay - activeReservationsCount);
      if (remainingSlots > 0) {
        matchScore += 4;
      } else {
        matchScore -= 20;
        reasons.push('Capacité du jour saturée');
      }

      const perf = histPerfByPub.get(p.id);
      if (perf && perf.valid >= 5) {
        const validityRatio = perf.valid / Math.max(1, perf.valid + perf.rejected);
        if (validityRatio >= 0.85) {
          const perfBoost = perf.outcome > 0 ? 8 : 5;
          matchScore += perfBoost;
          reasons.push(`Historique Tracking performant (${perf.valid} actions valides)`);
        }
      }

      if (p.trust_score >= 70) {
        matchScore += 3;
        reasons.push(`Score de confiance élevé (${p.trust_score}/100)`);
      }

      const rawAudience = p.verified_reach ?? p.declared_reach ?? p.declared_audience_size;
      const weightedReach =
        targetSharePct > 0 ? Math.round(rawAudience * (targetSharePct / 100)) : rawAudience;

      const tierCfg = resolveEffectiveTierConfig(p.publisher_tier, tierMap);

      // Never expose private PII (email/phone/exact street address)
      return {
        publisherId: p.id,
        publicName: p.public_name,
        avatarUrl: p.avatar_url,
        countryCode: p.country_code,
        city: p.city,
        district: p.district,
        languages: langs,
        categories: JSON.parse(p.categories_json || '[]'),
        interests: JSON.parse(p.interests_json || '[]'),
        ageBrackets: JSON.parse(p.age_brackets_json || '[]'),
        educationLevels: JSON.parse(p.education_levels_json || '[]'),
        professions: JSON.parse(p.professions_json || '[]'),
        contactCountryPrefixes: pubPrefixes,
        audienceCountryWeights: parseCountryWeights(p.audience_country_weights_json),
        measuredGeo: parseMeasuredGeo(p.measured_geo_json),
        calibrationClicks: Number(p.calibration_clicks || 0),
        calibratedAt: p.calibrated_at,
        acceptedFormats: formats,
        availabilitySlotsPerDay: totalSlotsPerDay,
        activeReservationsCount,
        remainingSlots,
        historicalValidActions: perf?.valid ?? 0,
        declaredAudienceSize: weightedReach,
        verifiedReach: p.verified_reach ?? null,
        audienceSource: p.calibrated_at ? 'MEASURED_BY_WHATSADS' : p.reach_source ?? p.audience_source,
        baseRateCpcMinor: p.base_rate_cpc_minor,
        baseRateForfaitMinor: p.base_rate_forfait_minor,
        effectiveRateCpcMinor: applyTierPriceMultiplier(p.base_rate_cpc_minor, tierCfg.pricePercent),
        effectiveRateForfaitMinor: applyTierPriceMultiplier(p.base_rate_forfait_minor, tierCfg.pricePercent),
        publisherTier: tierCfg.tierKey,
        publisherTierLabel: tierCfg.label,
        tierPricePercent: tierCfg.pricePercent,
        currency: p.currency,
        trustScore: p.trust_score,
        isPremium: p.is_premium === 1,
        verificationStatus: p.verification_status,
        matchScore: Math.max(0, Math.min(100, matchScore)),
        matchReasons: reasons,
      };
    })
    .sort((a, b) => {
      const aAvail = a.remainingSlots > 0 ? 1 : 0;
      const bAvail = b.remainingSlots > 0 ? 1 : 0;
      if (aAvail !== bAvail) return bAvail - aAvail;
      return b.matchScore - a.matchScore || b.trustScore - a.trustScore;
    });
}
