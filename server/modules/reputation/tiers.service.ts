import { getDb } from '../../db/client.ts';
import type {
  InfluencerEvidence,
  InfluencerStatus,
  PublisherEligibilityCheckItem,
  PublisherEligibilityResult,
  PublisherTierConfig,
  PublisherTierKey,
} from '../../../src/types/whatsads.ts';

function safeJsonArray(raw: unknown): string[] {
  try {
    const parsed = JSON.parse(String(raw || '[]'));
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : [];
  } catch {
    return [];
  }
}

export function safeParseInfluencerEvidence(raw: unknown): InfluencerEvidence {
  try {
    const parsed = JSON.parse(String(raw || '{}')) as Partial<InfluencerEvidence>;
    return {
      socialLinks: Array.isArray(parsed.socialLinks)
        ? parsed.socialLinks.map((l) => ({
            platform: String(l?.platform || 'Instagram'),
            url: String(l?.url || ''),
            handle: String(l?.handle || ''),
            followers: Math.max(0, Math.round(Number(l?.followers || 0))),
          }))
        : [],
      proofUrl: parsed.proofUrl ? String(parsed.proofUrl) : undefined,
      audienceNote: parsed.audienceNote ? String(parsed.audienceNote) : undefined,
      acceptedTechnicalAudit: Boolean(parsed.acceptedTechnicalAudit),
      submittedAt: parsed.submittedAt ? String(parsed.submittedAt) : undefined,
    };
  } catch {
    return { socialLinks: [] };
  }
}

export function parsePublisherTierRow(row: Record<string, unknown>): PublisherTierConfig {
  const key = String(row.tier_key || 'standard') as PublisherTierKey;
  return {
    tierKey: key,
    label: String(row.label || 'Particulier Simple'),
    pricePercent: Math.max(10, Math.round(Number(row.price_percent ?? 100))),
    commissionBps: Math.max(0, Math.round(Number(row.commission_bps ?? 1500))),
    minAudienceSize: Math.max(0, Math.round(Number(row.min_audience_size ?? 0))),
    minCalibrationClicks: Math.max(0, Math.round(Number(row.min_calibration_clicks ?? 0))),
    minTrustScore: Math.max(0, Math.round(Number(row.min_trust_score ?? 0))),
    minActiveChannels: Math.max(0, Math.round(Number(row.min_active_channels ?? 1))),
    minAccountAgeDays: Math.max(0, Math.round(Number(row.min_account_age_days ?? 0))),
    universalRules: safeJsonArray(row.universal_rules_json),
    specificRules: safeJsonArray(row.specific_rules_json),
    requiresTechnicalReview: Number(row.requires_technical_review ?? 1) === 1 || row.requires_technical_review === true,
    description: String(row.description || ''),
    active: Number(row.active ?? 1) === 1 || row.active === true,
    updatedAt: row.updated_at ? String(row.updated_at) : undefined,
  };
}

export function listPublisherTierConfigs(activeOnly = false): PublisherTierConfig[] {
  const db = getDb();
  const sql = activeOnly
    ? `SELECT * FROM publisher_tier_configs WHERE active = 1 ORDER BY CASE tier_key WHEN 'standard' THEN 1 WHEN 'creator' THEN 2 WHEN 'influencer' THEN 3 ELSE 4 END`
    : `SELECT * FROM publisher_tier_configs ORDER BY CASE tier_key WHEN 'standard' THEN 1 WHEN 'creator' THEN 2 WHEN 'influencer' THEN 3 ELSE 4 END`;
  const rows = db.prepare(sql).all() as Array<Record<string, unknown>>;
  return rows.map(parsePublisherTierRow);
}

export function getPublisherTierMap(): Map<PublisherTierKey, PublisherTierConfig> {
  const configs = listPublisherTierConfigs(false);
  const map = new Map<PublisherTierKey, PublisherTierConfig>();
  for (const c of configs) {
    map.set(c.tierKey, c);
  }
  if (!map.has('standard')) {
    map.set('standard', {
      tierKey: 'standard',
      label: 'Particulier Simple',
      pricePercent: 100,
      commissionBps: 1500,
      minAudienceSize: 0,
      minCalibrationClicks: 0,
      minTrustScore: 0,
      minActiveChannels: 1,
      minAccountAgeDays: 0,
      universalRules: [],
      specificRules: [],
      requiresTechnicalReview: false,
      description: 'Statut standard par défaut (100%).',
      active: true,
    });
  }
  return map;
}

export function resolveEffectiveTierConfig(
  tierKey: unknown,
  tierMap: Map<PublisherTierKey, PublisherTierConfig>
): PublisherTierConfig {
  const normalized = String(tierKey || 'standard') as PublisherTierKey;
  const found = tierMap.get(normalized);
  if (found && found.active) return found;
  return tierMap.get('standard')!;
}

export function applyTierPriceMultiplier(baseMinor: number, pricePercent: number): number {
  const safeBase = Math.max(0, Math.round(Number(baseMinor || 0)));
  const safePct = Math.max(10, Math.round(Number(pricePercent || 100)));
  return Math.round((safeBase * safePct) / 100);
}

export function evaluatePublisherEligibility(
  publisherId: string,
  tierConfig: PublisherTierConfig
): PublisherEligibilityResult {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT pp.id, pp.avatar_url, pp.bio, pp.city, pp.declared_audience_size, pp.calibration_clicks,
             pp.trust_score, pp.created_at, pp.publisher_tier, pp.influencer_status,
             u.email_verified, u.kyc_status, u.created_at as user_created_at
      FROM publisher_profiles pp
      JOIN users u ON u.id = pp.user_id
      WHERE pp.id = ?
    `)
    .get(publisherId) as
    | {
        id: string;
        avatar_url: string | null;
        bio: string | null;
        city: string | null;
        declared_audience_size: number;
        calibration_clicks: number;
        trust_score: number;
        created_at: string;
        email_verified: number;
        kyc_status: string;
        user_created_at: string;
      }
    | undefined;

  if (!row) {
    return {
      tierKey: tierConfig.tierKey,
      label: tierConfig.label,
      eligibleForReview: false,
      checks: [],
    };
  }

  const chCount = (
    db
      .prepare('SELECT COUNT(*) as cnt FROM publisher_channels WHERE publisher_id = ? AND active = 1')
      .get(publisherId) as { cnt: number }
  ).cnt;

  const lostDisputes = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM disputes WHERE publisher_id = ? AND status = 'resolved_advertiser'")
      .get(publisherId) as { cnt: number }
  ).cnt;

  const refDateStr = row.user_created_at || row.created_at;
  const ageDays = Math.max(0, Math.floor((Date.now() - new Date(refDateStr).getTime()) / (24 * 3600 * 1000)));
  const audienceSize = Number(row.declared_audience_size || 0);
  const calClicks = Number(row.calibration_clicks || 0);
  const trustScore = Number(row.trust_score || 0);
  const emailVerified = Number(row.email_verified || 0) === 1;
  const hasCompleteProfile = Boolean(row.bio && row.bio.trim().length >= 8 && row.city);

  const checks: PublisherEligibilityCheckItem[] = [
    {
      key: 'email_verified',
      label: 'E-mail vérifié (condition universelle)',
      actual: emailVerified,
      required: true,
      passed: emailVerified,
    },
    {
      key: 'profile_complete',
      label: 'Profil complet (ville + bio)',
      actual: hasCompleteProfile,
      required: true,
      passed: hasCompleteProfile,
    },
    {
      key: 'audience_size',
      label: 'Audience cumulée',
      actual: audienceSize,
      required: tierConfig.minAudienceSize,
      passed: audienceSize >= tierConfig.minAudienceSize,
    },
    {
      key: 'calibration_clicks',
      label: 'Clics de calibrage WhatsAds',
      actual: calClicks,
      required: tierConfig.minCalibrationClicks,
      passed: calClicks >= tierConfig.minCalibrationClicks,
    },
    {
      key: 'trust_score',
      label: 'Score de confiance minimum',
      actual: trustScore,
      required: tierConfig.minTrustScore,
      passed: trustScore >= tierConfig.minTrustScore,
    },
    {
      key: 'active_channels',
      label: 'Canaux actifs connectés',
      actual: chCount,
      required: tierConfig.minActiveChannels,
      passed: chCount >= tierConfig.minActiveChannels,
    },
    {
      key: 'account_age',
      label: 'Ancienneté du compte (jours)',
      actual: ageDays,
      required: tierConfig.minAccountAgeDays,
      passed: ageDays >= tierConfig.minAccountAgeDays,
    },
    {
      key: 'clean_disputes',
      label: 'Aucun litige perdu',
      actual: lostDisputes === 0,
      required: true,
      passed: lostDisputes === 0,
    },
  ];

  return {
    tierKey: tierConfig.tierKey,
    label: tierConfig.label,
    eligibleForReview: checks.every((c) => c.passed),
    checks,
  };
}

export function normalizeInfluencerStatus(raw: unknown): InfluencerStatus {
  const s = String(raw || 'none');
  if (s === 'pending_review' || s === 'approved' || s === 'rejected') return s;
  return 'none';
}
