import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { getDb } from '../db/client.ts';
import { schedulePostgresTablesSync } from '../db/sync.service.ts';
import { ensureOperationalTablesFreshFromSupabase, sendJsonWithEtag } from '../db/supabaseCache.service.ts';
import { authenticateSession, requireRoles, ADMIN_ROLES, type AuthRequest } from '../modules/identity/auth.middleware.ts';
import {
  claimCommunityChallenge,
  getAdminCommunityOverview,
  getCommunityLeaderboard,
  getCommunityWorkspaceData,
  getUserReferralSummary,
  redeemCommunityReward,
  submitCertificationQuiz,
  verifyPublicCertificate,
} from '../modules/community/community.service.ts';

export const communityRouter = Router();

// Authenticated Community Dashboard (Profile, Challenges, Rewards, Certifications, Leaderboard, Referrals)
communityRouter.get('/workspace', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'community_workspace',
      [
        'community_profiles',
        'community_challenges',
        'community_challenge_claims',
        'community_rewards',
        'community_reward_redemptions',
        'community_certifications',
        'community_user_certifications',
        'referrals',
        'publisher_profiles',
      ],
      15_000
    );
    const data = getCommunityWorkspaceData(req.user!.id);
    res.json(data);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur chargement WhatsAds Community.' });
  }
});

// Filtered Leaderboard
communityRouter.get('/leaderboard', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'community_leaderboard',
      ['community_profiles', 'publisher_profiles', 'users', 'publisher_channels'],
      20_000
    );
    const countryCode = req.query.countryCode ? String(req.query.countryCode) : undefined;
    const channelType = req.query.channelType ? String(req.query.channelType) : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 20;
    res.json({ leaderboard: getCommunityLeaderboard({ countryCode, channelType, limit }) });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement classement.' });
  }
});

// User Referrals Summary
communityRouter.get('/referrals', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('community_referrals', ['referrals', 'users'], 15_000);
    res.json(getUserReferralSummary(req.user!.id));
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement parrainages.' });
  }
});

// Claim completed challenge
communityRouter.post('/challenges/:id/claim', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('community_claim', ['community_profiles', 'community_challenge_claims', 'community_challenges', 'wallets'], 5_000);
    const result = claimCommunityChallenge(req.user!.id, req.params.id);
    schedulePostgresTablesSync(
      ['community_profiles', 'community_challenge_claims', 'wallets', 'ledger_transactions', 'ledger_entries', 'notifications'],
      200
    );
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de réclamer ce défi.' });
  }
});

// Redeem XP reward
communityRouter.post('/rewards/:id/redeem', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('community_redeem', ['community_profiles', 'community_rewards', 'community_reward_redemptions', 'wallets'], 5_000);
    const result = redeemCommunityReward(req.user!.id, req.params.id);
    schedulePostgresTablesSync(
      ['community_profiles', 'community_reward_redemptions', 'wallets', 'ledger_transactions', 'ledger_entries', 'notifications'],
      200
    );
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible d’échanger cette récompense.' });
  }
});

// Submit certification quiz
communityRouter.post('/certifications/:id/submit', authenticateSession, (req: AuthRequest, res) => {
  try {
    const answers = (req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : {}) as Record<
      string,
      number
    >;
    const result = submitCertificationQuiz(req.user!.id, req.params.id, answers);
    schedulePostgresTablesSync(['community_profiles', 'community_user_certifications', 'notifications'], 200);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur validation certification.' });
  }
});

// Public Certificate Verification
communityRouter.get('/public/certificates/:code', async (req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'public_certificates',
      ['community_user_certifications', 'community_certifications', 'users', 'publisher_profiles'],
      30_000
    );
    const cert = verifyPublicCertificate(req.params.code);
    if (!cert) {
      res.status(404).json({ valid: false, error: 'Certificat WhatsAds introuvable ou invalide.' });
      return;
    }
    sendJsonWithEtag(req, res, cert);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur vérification certificat.' });
  }
});

// Admin Community Management
communityRouter.get('/admin/overview', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'community_admin',
      [
        'community_challenges',
        'community_rewards',
        'community_certifications',
        'community_challenge_claims',
        'community_reward_redemptions',
        'community_user_certifications',
        'community_profiles',
        'referrals',
      ],
      15_000
    );
    res.json(getAdminCommunityOverview());
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur vue admin Community.' });
  }
});

communityRouter.post('/admin/challenges', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  const b = req.body ?? {};
  const title = typeof b.title === 'string' ? b.title.trim() : '';
  const description = typeof b.description === 'string' ? b.description.trim() : '';
  const metricKey = typeof b.metricKey === 'string' ? b.metricKey.trim() : 'completed_reservations';
  const targetValue = Math.max(1, Math.round(Number(b.targetValue || 1)));
  const rewardXp = Math.max(10, Math.round(Number(b.rewardXp || 100)));
  const rewardBonusMinor = Math.max(0, Math.round(Number(b.rewardBonusMinor || 0)));
  const period = ['weekly', 'monthly', 'lifetime'].includes(String(b.period)) ? String(b.period) : 'monthly';
  const category = ['reliability', 'growth', 'worth', 'social', 'referral'].includes(String(b.category))
    ? String(b.category)
    : 'reliability';

  if (!title || !description) {
    res.status(400).json({ error: 'Titre et description requis.' });
    return;
  }

  const db = getDb();
  const id = `chal_${randomUUID().slice(0, 8)}`;
  const code = `CHAL_${Date.now().toString(36).toUpperCase()}`;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO community_challenges (
      id, code, title, description, category, metric_key, target_value,
      reward_xp, reward_bonus_minor, reward_commission_discount_bps, period, active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 1, ?)
  `).run(id, code, title, description, category, metricKey, targetValue, rewardXp, rewardBonusMinor, period, now);

  schedulePostgresTablesSync(['community_challenges'], 200);
  res.status(201).json({ id, code, created: true });
});

communityRouter.patch('/admin/challenges/:id/toggle', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  const db = getDb();
  const row = db.prepare('SELECT active FROM community_challenges WHERE id = ?').get(req.params.id) as
    | { active: number }
    | undefined;
  if (!row) {
    res.status(404).json({ error: 'Défi introuvable.' });
    return;
  }
  const next = row.active === 1 ? 0 : 1;
  db.prepare('UPDATE community_challenges SET active = ? WHERE id = ?').run(next, req.params.id);
  schedulePostgresTablesSync(['community_challenges'], 200);
  res.json({ id: req.params.id, active: next === 1 });
});
