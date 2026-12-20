import { randomBytes, randomUUID } from 'node:crypto';
import { getDb, withTransaction } from '../../db/client.ts';
import { ensureUserWallet } from '../identity/auth.service.ts';
import { postDoubleEntryTransaction } from '../finance/ledger.service.ts';
import { sendNotification } from '../notifications/notifications.service.ts';
import { logAudit } from '../audit/audit.service.ts';

export type CommunityLevel = 'bronze' | 'silver' | 'gold' | 'platinum' | 'legend';

export function computeCommunityLevel(xp: number): CommunityLevel {
  if (xp >= 3000) return 'legend';
  if (xp >= 1500) return 'platinum';
  if (xp >= 700) return 'gold';
  if (xp >= 250) return 'silver';
  return 'bronze';
}

export function getIsoWeekKey(date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, '0')}`;
}

export function ensureCommunityProfile(userId: string) {
  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT OR IGNORE INTO community_profiles (user_id, xp_points, community_level, current_streak_weeks, longest_streak_weeks, commission_discount_bps, free_withdrawals_remaining, updated_at)
    VALUES (?, 0, 'bronze', 0, 0, 0, 0, ?)
  `).run(userId, now);

  return db.prepare('SELECT * FROM community_profiles WHERE user_id = ?').get(userId) as {
    user_id: string;
    xp_points: number;
    community_level: CommunityLevel;
    current_streak_weeks: number;
    longest_streak_weeks: number;
    commission_discount_bps: number;
    free_withdrawals_remaining: number;
    marketplace_boost_until: string | null;
    discount_expires_at: string | null;
    last_active_week: string | null;
    updated_at: string;
  };
}

export function recordWeeklyActivityStreak(userId: string): void {
  const db = getDb();
  const profile = ensureCommunityProfile(userId);
  const currentWeek = getIsoWeekKey();
  if (profile.last_active_week === currentWeek) return;

  const prevWeek = getIsoWeekKey(new Date(Date.now() - 7 * 24 * 60 * 60 * 1000));
  const nextStreak = profile.last_active_week === prevWeek ? profile.current_streak_weeks + 1 : 1;
  const longest = Math.max(profile.longest_streak_weeks, nextStreak);
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE community_profiles
    SET current_streak_weeks = ?, longest_streak_weeks = ?, last_active_week = ?, updated_at = ?
    WHERE user_id = ?
  `).run(nextStreak, longest, currentWeek, now, userId);
}

function getUserCurrency(userId: string): string {
  const db = getDb();
  const user = db.prepare('SELECT country_code, role FROM users WHERE id = ?').get(userId) as
    | { country_code: string; role: string }
    | undefined;
  if (!user) return 'XOF';
  const cc = db
    .prepare('SELECT currency FROM countries_compliance WHERE country_code = ?')
    .get(user.country_code) as { currency: string } | undefined;
  return cc?.currency ?? 'XOF';
}

function creditPlatformBonusToUser(params: {
  userId: string;
  amountMinor: number;
  idempotencyKey: string;
  txType: string;
  referenceType: string;
  referenceId: string;
  description: string;
}): { credited: boolean; currency: string } {
  if (!Number.isInteger(params.amountMinor) || params.amountMinor <= 0) {
    return { credited: false, currency: 'XOF' };
  }
  const db = getDb();
  const user = db.prepare('SELECT id, role FROM users WHERE id = ?').get(params.userId) as
    | { id: string; role: string }
    | undefined;
  if (!user) return { credited: false, currency: 'XOF' };

  const currency = getUserCurrency(params.userId);
  const ownerType = user.role === 'publisher' ? 'publisher' : 'advertiser';
  const userWalletId = ensureUserWallet(ownerType, params.userId, currency);
  const platWalletId = ensureUserWallet('platform', 'whatsads_platform', currency);

  const txRes = postDoubleEntryTransaction({
    idempotencyKey: params.idempotencyKey,
    txType: params.txType,
    referenceType: params.referenceType,
    referenceId: params.referenceId,
    currency,
    description: params.description,
    createdBy: params.userId,
    postings: [
      { walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: params.amountMinor },
      { walletId: userWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: params.amountMinor },
    ],
  });

  return { credited: !txRes.deduplicated, currency };
}

export function getUserCommunityMetrics(userId: string): Record<string, number> {
  const db = getDb();
  const pub = db
    .prepare('SELECT id, calibration_clicks FROM publisher_profiles WHERE user_id = ?')
    .get(userId) as { id: string; calibration_clicks: number } | undefined;

  let activeChannels = 0;
  let completedReservations = 0;
  let approvedProofs = 0;
  if (pub) {
    activeChannels = (
      db.prepare('SELECT COUNT(*) as cnt FROM publisher_channels WHERE publisher_id = ? AND active = 1').get(pub.id) as {
        cnt: number;
      }
    ).cnt;
    completedReservations = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM reservations WHERE publisher_id = ? AND status IN ('completed', 'accepted')")
        .get(pub.id) as { cnt: number }
    ).cnt;
    approvedProofs = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt
           FROM worth_proofs wp
           JOIN worth_decisions wd ON wd.proof_id = wp.id
           WHERE wp.publisher_id = ? AND wd.decision_code IN ('A_AUTO_APPROVE', 'B_APPROVE_WITH_HOLD', 'ADMIN_APPROVED')`
        )
        .get(pub.id) as { cnt: number }
    ).cnt;
  }

  const activeReferrals = (
    db.prepare('SELECT COUNT(*) as cnt FROM referrals WHERE referrer_user_id = ?').get(userId) as { cnt: number }
  ).cnt;

  const campaignsLaunchedSocial = (
    db.prepare('SELECT COUNT(*) as cnt FROM campaigns WHERE advertiser_user_id = ?').get(userId) as { cnt: number }
  ).cnt;

  let verifiedWebsites = 0;
  let webEventsValid = 0;
  let webDealsCount = 0;
  let webCampaignsLaunched = 0;
  try {
    verifiedWebsites = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM websites WHERE publisher_user_id = ? AND verification_status = 'verified'")
        .get(userId) as { cnt: number }
    ).cnt;
  } catch {}
  try {
    webEventsValid = (
      db
        .prepare(
          `SELECT COUNT(*) as cnt
           FROM web_ad_events e
           JOIN websites w ON w.id = e.website_id
           WHERE w.publisher_user_id = ? AND COALESCE(e.is_preview, 0) = 0 AND e.quality_status = 'green' AND COALESCE(e.is_bot_flagged, 0) = 0`
        )
        .get(userId) as { cnt: number }
    ).cnt;
  } catch {}
  try {
    webDealsCount = (
      db
        .prepare('SELECT COUNT(*) as cnt FROM web_deals WHERE publisher_user_id = ? OR advertiser_user_id = ?')
        .get(userId, userId) as { cnt: number }
    ).cnt;
  } catch {}
  try {
    webCampaignsLaunched = (
      db.prepare('SELECT COUNT(*) as cnt FROM web_campaigns WHERE advertiser_user_id = ?').get(userId) as { cnt: number }
    ).cnt;
  } catch {}

  return {
    calibration_clicks: Number(pub?.calibration_clicks || 0),
    active_channels: Number(activeChannels || 0) + Number(verifiedWebsites || 0),
    completed_reservations: Number(completedReservations || 0),
    approved_proofs: Number(approvedProofs || 0),
    active_referrals: Number(activeReferrals || 0),
    campaigns_launched: Number(campaignsLaunchedSocial || 0) + Number(webCampaignsLaunched || 0),
    verified_websites: Number(verifiedWebsites || 0),
    web_events_valid: Number(webEventsValid || 0),
    web_deals_count: Number(webDealsCount || 0),
    web_campaigns_launched: Number(webCampaignsLaunched || 0),
  };
}

export function getUserReferralCode(userId: string): string {
  return `WA-${userId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8).toUpperCase()}`;
}

export function resolveReferrerUserByCode(rawCode: string): string | null {
  const clean = rawCode.trim();
  if (clean.length < 4) return null;
  const db = getDb();

  if (clean.toUpperCase().startsWith('WA-')) {
    const suffix = clean.slice(3).toLowerCase();
    if (suffix.length < 4) return null;
    const rows = db.prepare('SELECT id FROM users').all() as Array<{ id: string }>;
    const match = rows.find((u) => u.id.replace(/[^a-zA-Z0-9]/g, '').toLowerCase().startsWith(suffix));
    return match?.id || null;
  }

  const refUser = db.prepare('SELECT id FROM users WHERE id LIKE ?').get(`${clean}%`) as { id: string } | undefined;
  return refUser?.id || null;
}

export function getUserReferralSummary(userId: string) {
  const db = getDb();
  const code = getUserReferralCode(userId);
  const rows = db
    .prepare(`
      SELECT r.id, r.referred_user_id, r.referral_code, r.bonus_minor, r.currency, r.status, r.created_at,
             u.full_name, u.role, u.country_code
      FROM referrals r
      JOIN users u ON u.id = r.referred_user_id
      WHERE r.referrer_user_id = ?
      ORDER BY r.created_at DESC
      LIMIT 50
    `)
    .all(userId) as Array<{
    id: string;
    referred_user_id: string;
    referral_code: string;
    bonus_minor: number;
    currency: string;
    status: string;
    created_at: string;
    full_name: string;
    role: string;
    country_code: string;
  }>;

  const referrals = rows.map((r) => {
    const parts = (r.full_name || 'Membre').trim().split(/\s+/);
    const maskedName = parts.length > 1 ? `${parts[0]} ${parts[1][0]}.` : parts[0];
    return {
      id: r.id,
      maskedName,
      role: r.role,
      countryCode: r.country_code,
      bonusMinor: r.bonus_minor,
      currency: r.currency,
      status: r.status,
      createdAt: r.created_at,
    };
  });

  const totalEarnedMinor = rows.filter((r) => r.status === 'rewarded').reduce((s, r) => s + Number(r.bonus_minor || 0), 0);

  return {
    referralCode: code,
    totalReferrals: referrals.length,
    rewardedCount: referrals.filter((r) => r.status === 'rewarded').length,
    totalEarnedMinor,
    referrals,
  };
}

export function rewardReferralIfQualified(referredUserId: string): { rewarded: boolean; bonusMinor: number } {
  const db = getDb();
  const referral = db
    .prepare("SELECT * FROM referrals WHERE referred_user_id = ? AND status = 'pending'")
    .get(referredUserId) as
    | { id: string; referrer_user_id: string; referred_user_id: string; currency: string }
    | undefined;
  if (!referral || referral.referrer_user_id === referredUserId) {
    return { rewarded: false, bonusMinor: 0 };
  }

  const bonusMinor = 500;
  const credit = creditPlatformBonusToUser({
    userId: referral.referrer_user_id,
    amountMinor: bonusMinor,
    idempotencyKey: `referral_bonus_${referral.id}`,
    txType: 'REFERRAL_BONUS',
    referenceType: 'referral',
    referenceId: referral.id,
    description: `Prime parrainage WhatsAds (filleul qualifié)`,
  });

  if (credit.credited) {
    db.prepare("UPDATE referrals SET status = 'rewarded', bonus_minor = ?, currency = ? WHERE id = ?").run(
      bonusMinor,
      credit.currency,
      referral.id
    );
    const prof = ensureCommunityProfile(referral.referrer_user_id);
    const nextXp = prof.xp_points + 100;
    db.prepare('UPDATE community_profiles SET xp_points = ?, community_level = ?, updated_at = ? WHERE user_id = ?').run(
      nextXp,
      computeCommunityLevel(nextXp),
      new Date().toISOString(),
      referral.referrer_user_id
    );
    sendNotification({
      userId: referral.referrer_user_id,
      title: 'Prime de parrainage créditée !',
      body: `Votre filleul est désormais actif. +${bonusMinor} ${credit.currency} et +100 XP ajoutés à votre compte.`,
      channel: 'in_app',
      dedupKey: `ref_reward_${referral.id}`,
    });
    return { rewarded: true, bonusMinor };
  }

  return { rewarded: false, bonusMinor: 0 };
}

export function getCommunityLeaderboard(filters?: { countryCode?: string; channelType?: string; limit?: number }) {
  const db = getDb();
  const limit = Math.min(50, Math.max(5, Number(filters?.limit || 20)));
  const where: string[] = ["u.status = 'active'"];
  const args: Array<string | number> = [];

  if (filters?.countryCode && filters.countryCode !== 'ALL') {
    where.push('UPPER(pp.country_code) = UPPER(?)');
    args.push(filters.countryCode);
  }
  if (filters?.channelType && filters.channelType !== 'ALL') {
    where.push(
      'EXISTS (SELECT 1 FROM publisher_channels pc WHERE pc.publisher_id = pp.id AND pc.channel_type = ? AND pc.active = 1)'
    );
    args.push(filters.channelType);
  }

  const rows = db
    .prepare(`
      SELECT pp.id as publisher_id, pp.user_id, pp.public_name, pp.avatar_url, pp.country_code, pp.city,
             pp.trust_score, pp.publisher_tier, pp.calibration_clicks,
             COALESCE(cp.xp_points, 0) as xp_points,
             COALESCE(cp.community_level, 'bronze') as community_level,
             COALESCE(cp.current_streak_weeks, 0) as current_streak_weeks,
             cp.marketplace_boost_until,
             (SELECT COUNT(*) FROM reservations r WHERE r.publisher_id = pp.id AND r.status IN ('accepted', 'completed')) as missions_count,
             (SELECT COUNT(*) FROM community_user_certifications cuc WHERE cuc.user_id = pp.user_id AND cuc.passed = 1) as certs_count
      FROM publisher_profiles pp
      JOIN users u ON u.id = pp.user_id
      LEFT JOIN community_profiles cp ON cp.user_id = pp.user_id
      WHERE ${where.join(' AND ')}
      LIMIT 200
    `)
    .all(...args) as Array<{
    publisher_id: string;
    user_id: string;
    public_name: string;
    avatar_url: string | null;
    country_code: string;
    city: string | null;
    trust_score: number;
    publisher_tier: string;
    calibration_clicks: number;
    xp_points: number;
    community_level: CommunityLevel;
    current_streak_weeks: number;
    marketplace_boost_until: string | null;
    missions_count: number;
    certs_count: number;
  }>;

  const nowMs = Date.now();
  const ranked = rows
    .map((r) => {
      const boosted = r.marketplace_boost_until ? new Date(r.marketplace_boost_until).getTime() > nowMs : false;
      const communityScore =
        Math.round(r.trust_score * 10) +
        r.xp_points +
        r.missions_count * 40 +
        r.certs_count * 120 +
        r.current_streak_weeks * 30 +
        (boosted ? 150 : 0);

      return {
        publisherId: r.publisher_id,
        userId: r.user_id,
        publicName: r.public_name,
        avatarUrl: r.avatar_url,
        countryCode: r.country_code,
        city: r.city,
        trustScore: r.trust_score,
        publisherTier: r.publisher_tier || 'standard',
        xpPoints: r.xp_points,
        communityLevel: r.community_level,
        streakWeeks: r.current_streak_weeks,
        missionsCount: r.missions_count,
        certificationsCount: r.certs_count,
        boosted,
        communityScore,
      };
    })
    .sort((a, b) => b.communityScore - a.communityScore)
    .slice(0, limit)
    .map((entry, idx) => ({ ...entry, rank: idx + 1 }));

  return ranked;
}

export function getCommunityWorkspaceData(userId: string) {
  const db = getDb();
  const profile = ensureCommunityProfile(userId);
  const metrics = getUserCommunityMetrics(userId);

  const challengesRows = db
    .prepare('SELECT * FROM community_challenges WHERE active = 1 ORDER BY reward_xp ASC')
    .all() as Array<{
    id: string;
    code: string;
    title: string;
    description: string;
    category: string;
    metric_key: string;
    target_value: number;
    reward_xp: number;
    reward_bonus_minor: number;
    reward_commission_discount_bps: number;
    period: string;
  }>;

  const claimsRows = db
    .prepare('SELECT challenge_id, claimed_at FROM community_challenge_claims WHERE user_id = ?')
    .all(userId) as Array<{ challenge_id: string; claimed_at: string }>;
  const claimedMap = new Map(claimsRows.map((c) => [c.challenge_id, c.claimed_at]));

  const challenges = challengesRows.map((ch) => {
    const current = metrics[ch.metric_key] ?? 0;
    const claimedAt = claimedMap.get(ch.id) || null;
    const completed = current >= ch.target_value;
    return {
      id: ch.id,
      code: ch.code,
      title: ch.title,
      description: ch.description,
      category: ch.category,
      metricKey: ch.metric_key,
      currentValue: current,
      targetValue: ch.target_value,
      progressPercent: Math.min(100, Math.round((current / Math.max(1, ch.target_value)) * 100)),
      rewardXp: ch.reward_xp,
      rewardBonusMinor: ch.reward_bonus_minor,
      rewardCommissionDiscountBps: ch.reward_commission_discount_bps,
      period: ch.period,
      completed,
      claimed: Boolean(claimedAt),
      claimedAt,
    };
  });

  const rewards = db
    .prepare('SELECT * FROM community_rewards WHERE active = 1 ORDER BY cost_xp ASC')
    .all() as Array<{
    id: string;
    code: string;
    title: string;
    description: string;
    reward_type: string;
    cost_xp: number;
    value_minor: number;
    duration_days: number;
  }>;

  const redemptions = db
    .prepare(`
      SELECT rr.*, cr.title, cr.reward_type, cr.code as reward_code
      FROM community_reward_redemptions rr
      JOIN community_rewards cr ON cr.id = rr.reward_id
      WHERE rr.user_id = ?
      ORDER BY rr.redeemed_at DESC
      LIMIT 20
    `)
    .all(userId);

  const certRows = db
    .prepare('SELECT * FROM community_certifications WHERE active = 1 ORDER BY created_at ASC')
    .all() as Array<{
    id: string;
    code: string;
    title: string;
    subtitle: string;
    description: string;
    track: string;
    questions_json: string;
    passing_score: number;
    reward_xp: number;
  }>;

  const userCerts = db
    .prepare('SELECT * FROM community_user_certifications WHERE user_id = ?')
    .all(userId) as Array<{
    id: string;
    certification_id: string;
    certificate_code: string;
    score_percent: number;
    passed: number;
    issued_at: string;
  }>;
  const userCertMap = new Map(userCerts.map((uc) => [uc.certification_id, uc]));

  const certifications = certRows.map((c) => {
    const rawQuestions = JSON.parse(c.questions_json || '[]') as Array<{
      id: string;
      prompt: string;
      options: string[];
      correctIndex: number;
    }>;
    const earned = userCertMap.get(c.id);
    return {
      id: c.id,
      code: c.code,
      title: c.title,
      subtitle: c.subtitle,
      description: c.description,
      track: c.track,
      passingScore: c.passing_score,
      rewardXp: c.reward_xp,
      questions: rawQuestions.map((q) => ({ id: q.id, prompt: q.prompt, options: q.options })),
      earned: earned
        ? {
            certificateCode: earned.certificate_code,
            scorePercent: earned.score_percent,
            passed: Boolean(earned.passed),
            issuedAt: earned.issued_at,
          }
        : null,
    };
  });

  const leaderboard = getCommunityLeaderboard({ limit: 15 });
  const referrals = getUserReferralSummary(userId);

  return {
    profile: {
      xpPoints: profile.xp_points,
      communityLevel: profile.community_level,
      currentStreakWeeks: profile.current_streak_weeks,
      longestStreakWeeks: profile.longest_streak_weeks,
      commissionDiscountBps: profile.commission_discount_bps,
      freeWithdrawalsRemaining: profile.free_withdrawals_remaining,
      marketplaceBoostUntil: profile.marketplace_boost_until,
      discountExpiresAt: profile.discount_expires_at,
    },
    metrics,
    challenges,
    rewards,
    redemptions,
    certifications,
    leaderboard,
    referrals,
  };
}

export function claimCommunityChallenge(userId: string, challengeId: string) {
  const db = getDb();
  const ch = db
    .prepare('SELECT * FROM community_challenges WHERE id = ? AND active = 1')
    .get(challengeId) as
    | {
        id: string;
        code: string;
        title: string;
        metric_key: string;
        target_value: number;
        reward_xp: number;
        reward_bonus_minor: number;
        reward_commission_discount_bps: number;
      }
    | undefined;

  if (!ch) throw new Error('Défi introuvable ou inactif.');

  const existing = db
    .prepare('SELECT id FROM community_challenge_claims WHERE user_id = ? AND challenge_id = ?')
    .get(userId, challengeId);
  if (existing) throw new Error('Ce défi a déjà été réclamé.');

  const metrics = getUserCommunityMetrics(userId);
  const current = metrics[ch.metric_key] ?? 0;
  if (current < ch.target_value) {
    throw new Error(`Objectif non atteint (${current}/${ch.target_value}).`);
  }

  const now = new Date().toISOString();
  const profile = ensureCommunityProfile(userId);
  const nextXp = profile.xp_points + ch.reward_xp;
  const nextLevel = computeCommunityLevel(nextXp);
  const nextDiscountBps = Math.max(profile.commission_discount_bps, ch.reward_commission_discount_bps || 0);

  withTransaction((database) => {
    database
      .prepare(`
        INSERT INTO community_challenge_claims (id, user_id, challenge_id, progress_value, status, claimed_at)
        VALUES (?, ?, ?, ?, 'claimed', ?)
      `)
      .run(randomUUID(), userId, challengeId, current, now);

    database
      .prepare(`
        UPDATE community_profiles
        SET xp_points = ?, community_level = ?, commission_discount_bps = ?, updated_at = ?
        WHERE user_id = ?
      `)
      .run(nextXp, nextLevel, nextDiscountBps, now, userId);
  });

  recordWeeklyActivityStreak(userId);

  let creditedBonusMinor = 0;
  let currency = 'XOF';
  if (ch.reward_bonus_minor > 0) {
    const creditRes = creditPlatformBonusToUser({
      userId,
      amountMinor: ch.reward_bonus_minor,
      idempotencyKey: `community_challenge_${userId}_${challengeId}`,
      txType: 'COMMUNITY_CHALLENGE_BONUS',
      referenceType: 'community_challenge',
      referenceId: challengeId,
      description: `Récompense défi WhatsAds Community : ${ch.title}`,
    });
    if (creditRes.credited) {
      creditedBonusMinor = ch.reward_bonus_minor;
      currency = creditRes.currency;
    }
  }

  logAudit({
    actorUserId: userId,
    action: 'COMMUNITY_CHALLENGE_CLAIMED',
    targetType: 'community_challenge',
    targetId: challengeId,
    details: { xpAwarded: ch.reward_xp, creditedBonusMinor },
  });

  return {
    claimed: true,
    xpAwarded: ch.reward_xp,
    newXp: nextXp,
    newLevel: nextLevel,
    creditedBonusMinor,
    currency,
  };
}

export function redeemCommunityReward(userId: string, rewardId: string) {
  const db = getDb();
  const rw = db
    .prepare('SELECT * FROM community_rewards WHERE id = ? AND active = 1')
    .get(rewardId) as
    | {
        id: string;
        code: string;
        title: string;
        reward_type: string;
        cost_xp: number;
        value_minor: number;
        duration_days: number;
      }
    | undefined;
  if (!rw) throw new Error('Récompense introuvable ou inactive.');

  const profile = ensureCommunityProfile(userId);
  if (profile.xp_points < rw.cost_xp) {
    throw new Error(`Solde XP insuffisant (${profile.xp_points} XP disponibles, ${rw.cost_xp} XP requis).`);
  }

  const now = new Date();
  const expiresAt = new Date(now.getTime() + Math.max(1, rw.duration_days) * 86400000).toISOString();
  const redemptionId = randomUUID();
  const nextXp = profile.xp_points - rw.cost_xp;
  const nextLevel = computeCommunityLevel(nextXp);

  withTransaction((database) => {
    database
      .prepare(`
        INSERT INTO community_reward_redemptions (id, user_id, reward_id, cost_xp, status, expires_at, redeemed_at)
        VALUES (?, ?, ?, ?, 'active', ?, ?)
      `)
      .run(redemptionId, userId, rw.id, rw.cost_xp, expiresAt, now.toISOString());

    if (rw.reward_type === 'marketplace_boost') {
      database
        .prepare('UPDATE community_profiles SET xp_points = ?, community_level = ?, marketplace_boost_until = ?, updated_at = ? WHERE user_id = ?')
        .run(nextXp, nextLevel, expiresAt, now.toISOString(), userId);
    } else if (rw.reward_type === 'fee_waiver') {
      database
        .prepare(
          'UPDATE community_profiles SET xp_points = ?, community_level = ?, free_withdrawals_remaining = free_withdrawals_remaining + 1, updated_at = ? WHERE user_id = ?'
        )
        .run(nextXp, nextLevel, now.toISOString(), userId);
    } else if (rw.reward_type === 'commission_discount') {
      const discountBps = Math.max(profile.commission_discount_bps, rw.value_minor || 200);
      database
        .prepare(
          'UPDATE community_profiles SET xp_points = ?, community_level = ?, commission_discount_bps = ?, discount_expires_at = ?, updated_at = ? WHERE user_id = ?'
        )
        .run(nextXp, nextLevel, discountBps, expiresAt, now.toISOString(), userId);
    } else {
      database
        .prepare('UPDATE community_profiles SET xp_points = ?, community_level = ?, updated_at = ? WHERE user_id = ?')
        .run(nextXp, nextLevel, now.toISOString(), userId);
    }
  });

  let creditedMinor = 0;
  let currency = 'XOF';
  if (rw.reward_type === 'wallet_bonus' && rw.value_minor > 0) {
    const creditRes = creditPlatformBonusToUser({
      userId,
      amountMinor: rw.value_minor,
      idempotencyKey: `community_reward_${redemptionId}`,
      txType: 'COMMUNITY_REWARD_PAYOUT',
      referenceType: 'community_reward_redemption',
      referenceId: redemptionId,
      description: `Échange XP WhatsAds Community : ${rw.title}`,
    });
    if (creditRes.credited) {
      creditedMinor = rw.value_minor;
      currency = creditRes.currency;
    }
  }

  logAudit({
    actorUserId: userId,
    action: 'COMMUNITY_REWARD_REDEEMED',
    targetType: 'community_reward',
    targetId: rw.id,
    details: { costXp: rw.cost_xp, rewardType: rw.reward_type, creditedMinor },
  });

  return {
    redeemed: true,
    redemptionId,
    remainingXp: nextXp,
    rewardType: rw.reward_type,
    expiresAt,
    creditedMinor,
    currency,
  };
}

export function submitCertificationQuiz(
  userId: string,
  certificationId: string,
  answers: Record<string, number>
) {
  const db = getDb();
  const cert = db
    .prepare('SELECT * FROM community_certifications WHERE id = ? AND active = 1')
    .get(certificationId) as
    | {
        id: string;
        code: string;
        title: string;
        questions_json: string;
        passing_score: number;
        reward_xp: number;
      }
    | undefined;
  if (!cert) throw new Error('Certification introuvable.');

  const questions = JSON.parse(cert.questions_json || '[]') as Array<{
    id: string;
    correctIndex: number;
  }>;
  if (questions.length === 0) throw new Error('Questionnaire invalide.');

  let correct = 0;
  for (const q of questions) {
    if (Number(answers[q.id]) === q.correctIndex) correct += 1;
  }

  const scorePercent = Math.round((correct / questions.length) * 100);
  const passed = scorePercent >= cert.passing_score;
  const now = new Date().toISOString();

  const existing = db
    .prepare('SELECT * FROM community_user_certifications WHERE user_id = ? AND certification_id = ?')
    .get(userId, cert.id) as
    | { id: string; certificate_code: string; passed: number }
    | undefined;

  const certificateCode =
    existing?.certificate_code || `CERT-WA-${randomBytes(4).toString('hex').toUpperCase()}`;

  const firstTimePass = passed && (!existing || existing.passed === 0);

  withTransaction((database) => {
    if (existing) {
      database
        .prepare(
          'UPDATE community_user_certifications SET score_percent = ?, passed = ?, issued_at = ? WHERE id = ?'
        )
        .run(scorePercent, passed ? 1 : 0, now, existing.id);
    } else {
      database
        .prepare(`
          INSERT INTO community_user_certifications (id, user_id, certification_id, certificate_code, score_percent, passed, issued_at)
          VALUES (?, ?, ?, ?, ?, ?, ?)
        `)
        .run(randomUUID(), userId, cert.id, certificateCode, scorePercent, passed ? 1 : 0, now);
    }

    if (firstTimePass) {
      const profile = ensureCommunityProfile(userId);
      const nextXp = profile.xp_points + cert.reward_xp;
      database
        .prepare('UPDATE community_profiles SET xp_points = ?, community_level = ?, updated_at = ? WHERE user_id = ?')
        .run(nextXp, computeCommunityLevel(nextXp), now, userId);
    }
  });

  if (passed) {
    recordWeeklyActivityStreak(userId);
    sendNotification({
      userId,
      title: `Certification obtenue : ${cert.title}`,
      body: `Félicitations ! Votre certificat officiel ${certificateCode} (${scorePercent}%) est désormais vérifiable publiquement.`,
      channel: 'in_app',
      dedupKey: `cert_pass_${userId}_${cert.id}`,
    });
  }

  return {
    passed,
    scorePercent,
    passingScore: cert.passing_score,
    correctCount: correct,
    totalQuestions: questions.length,
    xpAwarded: firstTimePass ? cert.reward_xp : 0,
    certificateCode: passed ? certificateCode : null,
  };
}

export function verifyPublicCertificate(certificateCode: string) {
  const db = getDb();
  const clean = certificateCode.trim().toUpperCase();
  if (!clean) return null;

  const row = db
    .prepare(`
      SELECT cuc.certificate_code, cuc.score_percent, cuc.passed, cuc.issued_at,
             cc.title as cert_title, cc.subtitle as cert_subtitle, cc.track,
             u.full_name, u.country_code,
             pp.public_name, pp.city, pp.publisher_tier, pp.trust_score
      FROM community_user_certifications cuc
      JOIN community_certifications cc ON cc.id = cuc.certification_id
      JOIN users u ON u.id = cuc.user_id
      LEFT JOIN publisher_profiles pp ON pp.user_id = u.id
      WHERE UPPER(cuc.certificate_code) = ? AND cuc.passed = 1
    `)
    .get(clean) as
    | {
        certificate_code: string;
        score_percent: number;
        passed: number;
        issued_at: string;
        cert_title: string;
        cert_subtitle: string;
        track: string;
        full_name: string;
        country_code: string;
        public_name: string | null;
        city: string | null;
        publisher_tier: string | null;
        trust_score: number | null;
      }
    | undefined;

  if (!row) return null;

  return {
    valid: true,
    certificateCode: row.certificate_code,
    holderName: row.public_name || row.full_name,
    countryCode: row.country_code,
    city: row.city,
    publisherTier: row.publisher_tier || 'standard',
    trustScore: row.trust_score ?? 60,
    certificationTitle: row.cert_title,
    certificationSubtitle: row.cert_subtitle,
    track: row.track,
    scorePercent: row.score_percent,
    issuedAt: row.issued_at,
  };
}

export function getAdminCommunityOverview() {
  const db = getDb();
  const challenges = db.prepare('SELECT * FROM community_challenges ORDER BY created_at DESC').all();
  const rewards = db.prepare('SELECT * FROM community_rewards ORDER BY cost_xp ASC').all();
  const certifications = db
    .prepare(`
      SELECT cc.*,
             (SELECT COUNT(*) FROM community_user_certifications cuc WHERE cuc.certification_id = cc.id AND cuc.passed = 1) as holders_count
      FROM community_certifications cc
      ORDER BY cc.created_at ASC
    `)
    .all();

  const stats = {
    totalMembersWithXp: (db.prepare('SELECT COUNT(*) as cnt FROM community_profiles WHERE xp_points > 0').get() as { cnt: number }).cnt,
    totalChallengesClaimed: (db.prepare('SELECT COUNT(*) as cnt FROM community_challenge_claims').get() as { cnt: number }).cnt,
    totalRewardsRedeemed: (db.prepare('SELECT COUNT(*) as cnt FROM community_reward_redemptions').get() as { cnt: number }).cnt,
    totalCertificationsIssued: (
      db.prepare('SELECT COUNT(*) as cnt FROM community_user_certifications WHERE passed = 1').get() as { cnt: number }
    ).cnt,
    totalReferrals: (db.prepare('SELECT COUNT(*) as cnt FROM referrals').get() as { cnt: number }).cnt,
    rewardedReferrals: (db.prepare("SELECT COUNT(*) as cnt FROM referrals WHERE status = 'rewarded'").get() as { cnt: number }).cnt,
  };

  return {
    stats,
    challenges,
    rewards,
    certifications,
    leaderboard: getCommunityLeaderboard({ limit: 20 }),
  };
}
