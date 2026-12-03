import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { getDb } from '../db/client.ts';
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
communityRouter.get('/workspace', authenticateSession, (req: AuthRequest, res) => {
  try {
    const data = getCommunityWorkspaceData(req.user!.id);
    res.json(data);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur chargement WhatsAds Community.' });
  }
});

// Filtered Leaderboard
communityRouter.get('/leaderboard', authenticateSession, (req: AuthRequest, res) => {
  const countryCode = req.query.countryCode ? String(req.query.countryCode) : undefined;
  const channelType = req.query.channelType ? String(req.query.channelType) : undefined;
  const limit = req.query.limit ? Number(req.query.limit) : 20;
  res.json({ leaderboard: getCommunityLeaderboard({ countryCode, channelType, limit }) });
});

// User Referrals Summary
communityRouter.get('/referrals', authenticateSession, (req: AuthRequest, res) => {
  res.json(getUserReferralSummary(req.user!.id));
});

// Claim completed challenge
communityRouter.post('/challenges/:id/claim', authenticateSession, (req: AuthRequest, res) => {
  try {
    const result = claimCommunityChallenge(req.user!.id, req.params.id);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de réclamer ce défi.' });
  }
});

// Redeem XP reward
communityRouter.post('/rewards/:id/redeem', authenticateSession, (req: AuthRequest, res) => {
  try {
    const result = redeemCommunityReward(req.user!.id, req.params.id);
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
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur validation certification.' });
  }
});

// Public Certificate Verification
communityRouter.get('/public/certificates/:code', (req, res) => {
  const cert = verifyPublicCertificate(req.params.code);
  if (!cert) {
    res.status(404).json({ valid: false, error: 'Certificat WhatsAds introuvable ou invalide.' });
    return;
  }
  res.json(cert);
});

// Admin Community Management
communityRouter.get('/admin/overview', authenticateSession, requireRoles(...ADMIN_ROLES), (_req: AuthRequest, res) => {
  res.json(getAdminCommunityOverview());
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
  res.json({ id: req.params.id, active: next === 1 });
});
