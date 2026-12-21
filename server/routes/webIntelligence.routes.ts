import { Router, type Response } from 'express';
import { ensureOperationalTablesFreshFromSupabase } from '../db/supabaseCache.service.ts';
import {
  ADMIN_ROLES,
  authenticateSession,
  requireRoles,
  type AuthRequest,
} from '../modules/identity/auth.middleware.ts';
import { isFeatureEnabled } from '../modules/asset-registry/assetRegistry.service.ts';
import {
  GENIIS_BRIDGE_CLIENT_ID,
  verifyBridgeJwt,
  verifyInboundGeniisHmacSignature,
} from '../modules/bridge/geniisBridge.service.ts';
import {
  applyAdaptiveRevenuePolicy,
  decidePlacementSuggestion,
  generatePlacementSuggestionsForSite,
  getActiveOrLatestRevenuePolicy,
  getCrossProductIntelligenceSnapshot,
  getPublisherQualityBreakdown,
  getSmartMatchingOverview,
  listBudgetGuardAlerts,
  listPlacementSuggestions,
  listScoreContestations,
  pauseCampaignFromBudgetGuard,
  resolveScoreContestation,
  runAdToSeoBudgetGuardScan,
  simulateAdaptiveRevenuePolicy,
  submitScoreContestation,
} from '../modules/web-ads/webIntelligence.service.ts';

export const webIntelRouter = Router();

// Domain isolation guard: keeps Social engine independent
webIntelRouter.use((_req, res, next) => {
  if (!isFeatureEnabled('web_ads_enabled')) {
    res.status(503).json({
      error: 'Module WhatsAds Web Intelligence temporairement désactivé (moteur Social actif).',
    });
    return;
  }
  next();
});

// Smart Matching (explainable 0-100 pairings, no private financial/competitor leakage)
webIntelRouter.get('/matching', authenticateSession, async (_req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'web_intel_matching',
      ['websites', 'web_placements', 'web_campaigns'],
      15_000
    );
    res.json(getSmartMatchingOverview());
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur chargement Smart Matching.' });
  }
});

// Adaptive 65-85% Revenue Policy & Shadow Mode
webIntelRouter.get('/revenue-policy', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('web_intel_policy', ['web_revenue_policies'], 10_000);
    res.json({ policy: getActiveOrLatestRevenuePolicy() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur chargement politique adaptative.' });
  }
});

webIntelRouter.post('/revenue-policy/simulate', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const sim = simulateAdaptiveRevenuePolicy({
      minShareBps: b.minShareBps != null ? Number(b.minShareBps) : undefined,
      maxShareBps: b.maxShareBps != null ? Number(b.maxShareBps) : undefined,
      minSampleEvents: b.minSampleEvents != null ? Number(b.minSampleEvents) : undefined,
      weights: typeof b.weights === 'object' && b.weights ? b.weights : undefined,
    });
    res.json(sim);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur simulation Shadow Mode.' });
  }
});

webIntelRouter.post('/revenue-policy/apply', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  try {
    const result = applyAdaptiveRevenuePolicy(req.user!.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur application politique adaptative.' });
  }
});

// Assisted Auto-Placement (NEVER auto-publishes — publisher must approve)
webIntelRouter.post('/sites/:id/auto-place', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const result = await generatePlacementSuggestionsForSite(String(req.params.id), req.user!.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur analyse auto-placement.' });
  }
});

webIntelRouter.get('/placement-suggestions', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'web_intel_suggestions',
      ['websites', 'web_placements', 'web_placement_suggestions'],
      10_000
    );
    const websiteId = typeof req.query.websiteId === 'string' && req.query.websiteId ? req.query.websiteId : undefined;
    res.json({ suggestions: listPlacementSuggestions(req.user!.id, websiteId) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur chargement suggestions.' });
  }
});

webIntelRouter.post('/placement-suggestions/:id/decide', authenticateSession, (req: AuthRequest, res) => {
  try {
    const decision = req.body?.decision === 'accepted' ? 'accepted' : req.body?.decision === 'rejected' ? 'rejected' : null;
    if (!decision) {
      res.status(400).json({ error: 'Décision invalide (accepted ou rejected).' });
      return;
    }
    const result = decidePlacementSuggestion(String(req.params.id), req.user!.id, decision);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur validation proposition.' });
  }
});

// Ad-to-SEO Budget Guard (protects advertiser spend against broken/slow landing pages)
webIntelRouter.post('/budget-guard/scan', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const result = await runAdToSeoBudgetGuardScan(isAdmin ? undefined : req.user!.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur scan Budget Guard.' });
  }
});

webIntelRouter.get('/budget-guard/alerts', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'web_intel_budget_guard',
      ['web_campaigns', 'ad_seo_guard_alerts'],
      10_000
    );
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    res.json({
      alerts: listBudgetGuardAlerts({ advertiserUserId: req.user!.id, isAdmin }),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur chargement alertes Budget Guard.' });
  }
});

webIntelRouter.post('/budget-guard/alerts/:id/pause', authenticateSession, (req: AuthRequest, res) => {
  try {
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const alert = pauseCampaignFromBudgetGuard(String(req.params.id), req.user!.id, isAdmin);
    res.json({ alert });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur mise en pause.' });
  }
});

// Publisher Quality Score Breakdown (8 weighted criteria) & Contestations (PDF §17)
webIntelRouter.get('/sites/:id/quality-breakdown', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('web_intel_quality', ['websites', 'web_placements'], 10_000);
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const breakdown = getPublisherQualityBreakdown(String(req.params.id), req.user!.id, isAdmin);
    res.json(breakdown);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur chargement détail qualité.' });
  }
});

webIntelRouter.post('/sites/:id/contest', authenticateSession, (req: AuthRequest, res) => {
  try {
    const result = submitScoreContestation({
      websiteId: String(req.params.id),
      publisherUserId: req.user!.id,
      reason: String(req.body?.reason || ''),
      evidenceUrl: typeof req.body?.evidenceUrl === 'string' ? req.body.evidenceUrl : undefined,
    });
    res.status(201).json({ contestation: result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur envoi contestation.' });
  }
});

webIntelRouter.get('/contestations', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'web_intel_contestations',
      ['websites', 'web_score_contestations'],
      10_000
    );
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    res.json({ contestations: listScoreContestations({ publisherUserId: req.user!.id, isAdmin }) });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur chargement contestations.' });
  }
});

webIntelRouter.patch('/contestations/:id', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  try {
    const status = req.body?.status === 'accepted' ? 'accepted' : 'rejected';
    const result = resolveScoreContestation({
      id: String(req.params.id),
      adminUserId: req.user!.id,
      status,
      adminNote: typeof req.body?.adminNote === 'string' ? req.body.adminNote : undefined,
      adjustedScore: req.body?.adjustedScore != null ? Number(req.body.adjustedScore) : undefined,
    });
    res.json({ contestation: result });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur résolution contestation.' });
  }
});

/**
 * Cross-Product Intelligence API for GENIUS/GENIIS SEO (NO PII, NO wallet/financial secrets).
 */
export const webBridgeIntelRouter = Router();

async function respondBridgeIntelSnapshot(res: Response): Promise<void> {
  await ensureOperationalTablesFreshFromSupabase(
    'web_bridge_intel',
    ['websites', 'web_placements', 'web_campaigns', 'web_deals', 'web_revenue_policies', 'ad_seo_guard_alerts'],
    15_000
  );
  res.json(getCrossProductIntelligenceSnapshot());
}

webBridgeIntelRouter.get('/intelligence', async (req, res) => {
  try {
    const authHeader = String(req.headers.authorization || '');
    const sigHeader = String(req.headers['x-geniis-signature'] || '');
    let isAuthorized = false;

    if (authHeader.startsWith('Bearer ')) {
      const claims = verifyBridgeJwt(authHeader.slice(7).trim());
      if (claims?.sub) isAuthorized = true;
    }

    if (!isAuthorized && sigHeader) {
      const ok = verifyInboundGeniisHmacSignature({
        rawBody: '',
        signatureHeader: sigHeader,
        clientId: GENIIS_BRIDGE_CLIENT_ID,
      });
      if (ok) isAuthorized = true;
    }

    if (!isAuthorized) {
      return authenticateSession(req as AuthRequest, res, () => {
        const u = (req as AuthRequest).user;
        if (!u) {
          res.status(401).json({ error: 'Authentification requise.' });
          return;
        }
        void respondBridgeIntelSnapshot(res).catch((err) => {
          if (!res.headersSent) {
            res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur snapshot intelligence.' });
          }
        });
      });
    }

    await respondBridgeIntelSnapshot(res);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur snapshot intelligence.' });
  }
});
