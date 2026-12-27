import { Router } from 'express';
import { getDb } from '../db/client.ts';
import { schedulePostgresTablesSync } from '../db/sync.service.ts';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
  invalidateDynamicConfigCache,
  invalidateSessionCache,
} from '../db/supabaseCache.service.ts';
import { authenticateSession, requireRoles, ADMIN_ROLES, type AuthRequest } from '../modules/identity/auth.middleware.ts';
import {
  getSanctionRules,
  saveSanctionRules,
  recordPublisherAgreement,
  applyPublisherSanction,
  getSanctionsHistory,
  getDetectedViolationsQueue,
  runAutoSanctionAuditSweep,
  revokePublisherSanction,
  getWitnessAgreementsList,
  getWitnessCertificate,
  getSanctionedWebsitesQueue,
} from '../modules/compliance/compliance.service.ts';

export const complianceRouter = Router();

// Get sanction rule configuration
complianceRouter.get('/sanction-rules', authenticateSession, async (_req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    res.json({ rules: getSanctionRules() });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture règles de sanction.' });
  }
});

// Update sanction rule configuration (Admin)
complianceRouter.put('/sanction-rules', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  const updated = saveSanctionRules(req.body ?? {}, req.user!.id);
  invalidateDynamicConfigCache(['system_settings']);
  schedulePostgresTablesSync(['system_settings'], 200);
  res.json({ saved: true, rules: updated });
});

// Publisher agrees to campaign terms and generates witness document
complianceRouter.post('/approve-terms', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const { campaignId, signerName } = req.body ?? {};
    if (!campaignId || !signerName || typeof signerName !== 'string' || signerName.trim().length < 2) {
      res.status(400).json({ error: 'ID de campagne et nom du signataire requis.' });
      return;
    }

    await ensureOperationalTablesFreshFromSupabase('compliance_campaign_check', ['campaigns'], 15_000);
    const campaign = getDb().prepare('SELECT id FROM campaigns WHERE id = ?').get(String(campaignId));
    if (!campaign) {
      res.status(404).json({ error: 'Campagne introuvable.' });
      return;
    }

    const result = recordPublisherAgreement({
      userId: req.user!.id,
      campaignId: String(campaignId),
      ipAddress: req.ip || null,
      userAgent: req.headers['user-agent'] || null,
      signerName: signerName.trim(),
    });

    schedulePostgresTablesSync(['consents'], 200);
    res.status(201).json(result);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur approbation conditions.' });
  }
});

// Admin gets detected violations queue (Semi-Auto / Worth alerts)
complianceRouter.get('/violations-queue', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'compliance_violations',
      ['worth_cases', 'worth_proofs', 'worth_proof_analysis', 'publisher_profiles', 'campaigns', 'users'],
      15_000
    );
    res.json({ queue: getDetectedViolationsQueue() });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur file infractions.' });
  }
});

// Admin executes automated sweep across pending violations
complianceRouter.post('/sanctions/auto-sweep', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'compliance_violations',
      ['worth_cases', 'worth_proofs', 'worth_proof_analysis', 'publisher_profiles', 'campaigns', 'users'],
      10_000
    );
    const queueBefore = getDetectedViolationsQueue();
    const result = runAutoSanctionAuditSweep(req.user!.id);
    for (const item of queueBefore) {
      if (item.publisherUserId) invalidateSessionCache(undefined, item.publisherUserId);
    }
    schedulePostgresTablesSync(['worth_cases', 'publisher_profiles', 'reputation_history', 'users', 'notifications', 'audit_logs'], 200);
    res.json({ success: true, ...result });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur audit automatique.' });
  }
});

// Admin applies a sanction to an editor (Manual or Semi-Auto)
complianceRouter.post('/sanctions/apply', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  const { publisherUserId, campaignId, sanctionType, severityLevel, reason, automatic } = req.body ?? {};
  if (!publisherUserId || !sanctionType || !reason) {
    res.status(400).json({ error: 'ID éditeur, type de sanction et motif requis.' });
    return;
  }

  const allowedTypes = ['warning', 'earnings_penalty', 'temporary_ban', 'tier_demotion', 'permanent_ban'];
  if (!allowedTypes.includes(sanctionType)) {
    res.status(400).json({ error: 'Type de sanction invalide.' });
    return;
  }

  const result = applyPublisherSanction({
    publisherUserId,
    campaignId: campaignId || undefined,
    sanctionType,
    severityLevel: Number(severityLevel || 1) as 1 | 2 | 3 | 4,
    reason: String(reason).trim(),
    adminUserId: req.user!.id,
    automatic: Boolean(automatic),
  });

  invalidateSessionCache(undefined, publisherUserId);
  schedulePostgresTablesSync(['publisher_profiles', 'reputation_history', 'users', 'notifications', 'audit_logs'], 200);
  res.json(result);
});

// Admin revokes a sanction and rehabilitates an editor
complianceRouter.post('/sanctions/revoke', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  const { publisherUserId, reason } = req.body ?? {};
  if (!publisherUserId || !reason) {
    res.status(400).json({ error: 'ID éditeur et motif de réhabilitation requis.' });
    return;
  }

  const result = revokePublisherSanction({
    publisherUserId,
    reason: String(reason).trim(),
    adminUserId: req.user!.id,
  });

  invalidateSessionCache(undefined, publisherUserId);
  schedulePostgresTablesSync(['publisher_profiles', 'reputation_history', 'users', 'notifications', 'audit_logs'], 200);
  res.json(result);
});

// Admin gets sanction history logs
complianceRouter.get('/sanctions/history', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('compliance_history', ['users', 'publisher_profiles', 'reputation_history'], 15_000);
    const limit = Math.min(Number(req.query?.limit || 50), 100);
    res.json({ history: getSanctionsHistory(limit) });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur historique sanctions.' });
  }
});

// Admin gets sanctioned or bot-flagged websites (WhatsAds Web Shield)
complianceRouter.get('/sanctioned-websites', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('compliance_websites', ['websites', 'users'], 15_000);
    const limit = Math.min(Number(req.query?.limit || 100), 200);
    res.json({ websites: getSanctionedWebsitesQueue(limit) });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture sites Web sanctionnés.' });
  }
});

// Admin gets list of signed witness agreements
complianceRouter.get('/witness-agreements', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('compliance_consents', ['consents', 'users', 'campaigns'], 15_000);
    const limit = Math.min(Number(req.query?.limit || 50), 100);
    res.json({ agreements: getWitnessAgreementsList(limit) });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur liste certificats.' });
  }
});

// Get single witness certificate HTML (owner or admin only)
complianceRouter.get('/witness-document/:id', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('compliance_consents', ['consents', 'users', 'campaigns'], 15_000);
    const doc = getWitnessCertificate(req.params.id);
    if (!doc) {
      res.status(404).send('Certificat introuvable ou non autorisé.');
      return;
    }
    const isOwner = doc.userId === req.user!.id;
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    if (!isOwner && !isAdmin) {
      res.status(403).send('Accès refusé à ce certificat.');
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(doc.witnessHtml);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).send('Erreur lecture certificat.');
  }
});

