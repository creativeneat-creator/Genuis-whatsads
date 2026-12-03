import { Router } from 'express';
import { getDb } from '../db/client.ts';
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
} from '../modules/compliance/compliance.service.ts';

export const complianceRouter = Router();

// Get sanction rule configuration
complianceRouter.get('/sanction-rules', authenticateSession, (_req, res) => {
  res.json({ rules: getSanctionRules() });
});

// Update sanction rule configuration (Admin)
complianceRouter.put('/sanction-rules', authenticateSession, requireRoles(...ADMIN_ROLES), (req: any, res) => {
  const updated = saveSanctionRules(req.body ?? {}, req.user!.id);
  res.json({ saved: true, rules: updated });
});

// Publisher agrees to campaign terms and generates witness document
complianceRouter.post('/approve-terms', authenticateSession, (req: AuthRequest, res) => {
  const { campaignId, signerName } = req.body ?? {};
  if (!campaignId || !signerName || typeof signerName !== 'string' || signerName.trim().length < 2) {
    res.status(400).json({ error: 'ID de campagne et nom du signataire requis.' });
    return;
  }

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

  res.status(201).json(result);
});

// Admin gets detected violations queue (Semi-Auto / Worth alerts)
complianceRouter.get('/violations-queue', authenticateSession, requireRoles(...ADMIN_ROLES), (_req, res) => {
  res.json({ queue: getDetectedViolationsQueue() });
});

// Admin executes automated sweep across pending violations
complianceRouter.post('/sanctions/auto-sweep', authenticateSession, requireRoles(...ADMIN_ROLES), (req: any, res) => {
  const result = runAutoSanctionAuditSweep(req.user!.id);
  res.json({ success: true, ...result });
});

// Admin applies a sanction to an editor (Manual or Semi-Auto)
complianceRouter.post('/sanctions/apply', authenticateSession, requireRoles(...ADMIN_ROLES), (req: any, res) => {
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

  res.json(result);
});

// Admin revokes a sanction and rehabilitates an editor
complianceRouter.post('/sanctions/revoke', authenticateSession, requireRoles(...ADMIN_ROLES), (req: any, res) => {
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

  res.json(result);
});

// Admin gets sanction history logs
complianceRouter.get('/sanctions/history', authenticateSession, requireRoles(...ADMIN_ROLES), (req: any, res) => {
  const limit = Math.min(Number(req.query?.limit || 50), 100);
  res.json({ history: getSanctionsHistory(limit) });
});

// Admin gets list of signed witness agreements
complianceRouter.get('/witness-agreements', authenticateSession, requireRoles(...ADMIN_ROLES), (req: any, res) => {
  const limit = Math.min(Number(req.query?.limit || 50), 100);
  res.json({ agreements: getWitnessAgreementsList(limit) });
});

// Get single witness certificate HTML (owner or admin only)
complianceRouter.get('/witness-document/:id', authenticateSession, (req: AuthRequest, res) => {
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
});

