import { Router, type Response } from 'express';
import { getDb } from '../db/client.ts';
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
import {
  analyzeLandingPagePreLaunch,
  buildAiIntelligenceDiagnostics,
  getAdvertiserComparisonMatrix,
  getGrowthHubOverview,
  getTrafficIntelligenceSummary,
  getUnifiedRevenueIntelligence,
  recordGrowthHubTaskAction,
  reportSuspiciousTrafficIncident,
} from '../modules/growth-intelligence/growthIntelligence.service.ts';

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
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement Smart Matching.' });
  }
});

// Adaptive 65-85% Revenue Policy & Shadow Mode
webIntelRouter.get('/revenue-policy', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('web_intel_policy', ['web_revenue_policies'], 10_000);
    res.json({ policy: getActiveOrLatestRevenuePolicy() });
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement politique adaptative.' });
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
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    res.json({ suggestions: listPlacementSuggestions(req.user!.id, websiteId, isAdmin) });
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement suggestions.' });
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
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement alertes Budget Guard.' });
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
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement contestations.' });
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

// =============================================================================
// Growth Intelligence Suite: Traffic (9 channels), 4-State Revenue, Advertiser
// Matrix, Pre-Launch Landing Page Intelligence, AI Diagnostics & Growth Hub
// =============================================================================
webIntelRouter.get('/traffic-intelligence', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'growth_traffic_intel',
      ['websites', 'web_campaigns', 'businesses', 'sdk_apps'],
      15_000
    );
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const days = req.query.days ? Number(req.query.days) : 30;
    res.json(
      getTrafficIntelligenceSummary({
        userId: req.user!.id,
        isAdmin,
        role: req.user!.role,
        days,
      })
    );
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement Traffic Intelligence.' });
  }
});

webIntelRouter.post('/traffic-intelligence/report', authenticateSession, (req: AuthRequest, res) => {
  try {
    const result = reportSuspiciousTrafficIncident({
      userId: req.user!.id,
      userEmail: req.user!.email,
      userName: req.user!.fullName || req.user!.email,
      userRole: req.user!.role,
      websiteId: typeof req.body?.websiteId === 'string' ? req.body.websiteId : null,
      campaignId: typeof req.body?.campaignId === 'string' ? req.body.campaignId : null,
      description: String(req.body?.description || ''),
      observedUrl: typeof req.body?.observedUrl === 'string' ? req.body.observedUrl : null,
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur signalement trafic.' });
  }
});

webIntelRouter.get('/revenue-intelligence', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'growth_revenue_intel',
      ['websites', 'web_campaigns', 'businesses', 'business_orders'],
      15_000
    );
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const days = req.query.days ? Number(req.query.days) : 30;
    res.json(
      getUnifiedRevenueIntelligence({
        userId: req.user!.id,
        isAdmin,
        role: req.user!.role,
        days,
      })
    );
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement Revenue Intelligence.' });
  }
});

webIntelRouter.get('/advertiser-matrix', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'growth_adv_matrix',
      ['websites', 'web_placements', 'web_campaigns'],
      15_000
    );
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const days = req.query.days ? Number(req.query.days) : 30;
    res.json(
      getAdvertiserComparisonMatrix({
        userId: req.user!.id,
        isAdmin,
        days,
      })
    );
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement comparatif annonceur.' });
  }
});

webIntelRouter.post('/landing-page/analyze', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const report = await analyzeLandingPagePreLaunch({
      url: String(b.url || ''),
      adHeadline: typeof b.adHeadline === 'string' ? b.adHeadline : undefined,
      adBody: typeof b.adBody === 'string' ? b.adBody : undefined,
      ctaText: typeof b.ctaText === 'string' ? b.ctaText : undefined,
    });
    res.json(report);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur analyse landing page.' });
  }
});

webIntelRouter.get('/ai-diagnostics', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'growth_ai_diagnostics',
      ['websites', 'web_placements', 'web_campaigns', 'campaign_ab_variants', 'businesses', 'business_orders'],
      15_000
    );
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const days = req.query.days ? Number(req.query.days) : 30;
    res.json(
      buildAiIntelligenceDiagnostics({
        userId: req.user!.id,
        isAdmin,
        role: req.user!.role,
        days,
      })
    );
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement diagnostics IA.' });
  }
});

webIntelRouter.get('/growth-hub', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'growth_hub_overview',
      [
        'canonical_assets',
        'websites',
        'web_placements',
        'web_campaigns',
        'web_placement_suggestions',
        'ad_seo_guard_alerts',
        'businesses',
        'business_orders',
        'campaign_ab_variants',
      ],
      12_000
    );
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    res.json(
      getGrowthHubOverview({
        userId: req.user!.id,
        isAdmin,
        role: req.user!.role,
      })
    );
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement Genuis Growth Hub.' });
  }
});

webIntelRouter.post('/growth-hub/tasks/:taskId', authenticateSession, (req: AuthRequest, res) => {
  try {
    const status = req.body?.status === 'dismissed' ? 'dismissed' : req.body?.status === 'done' ? 'done' : null;
    if (!status) {
      res.status(400).json({ error: 'Statut invalide (done ou dismissed).' });
      return;
    }
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const result = recordGrowthHubTaskAction({
      userId: req.user!.id,
      isAdmin,
      taskId: String(req.params.taskId),
      status,
      note: typeof req.body?.note === 'string' ? req.body.note : undefined,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour tâche Growth Hub.' });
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
        requireSignature: true,
        method: req.method,
        path: req.originalUrl,
        timestampHeader:
          typeof req.headers['x-geniis-timestamp'] === 'string'
            ? req.headers['x-geniis-timestamp']
            : undefined,
      });
      if (ok) isAuthorized = true;
      else {
        res.status(401).json({ error: 'Signature HMAC GENIIS invalide.' });
        return;
      }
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
            console.error("[WhatsAds API 500]", err);
            res.status(500).json({ error: 'Erreur snapshot intelligence.' });
          }
        });
      });
    }

    await respondBridgeIntelSnapshot(res);
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur snapshot intelligence.' });
  }
});

/**
 * Shared certified diagnostics feed for Genuis AI Intelligence (fail-closed HMAC or Bridge JWT).
 */
webBridgeIntelRouter.get('/intelligence/diagnostics', async (req, res) => {
  try {
    const authHeader = String(req.headers.authorization || '');
    const sigHeader = String(req.headers['x-geniis-signature'] || '');
    let isAuthorized = false;
    let scopeUserId = '';
    let scopeIsAdmin = false;
    let scopeRole = 'advertiser';

    if (authHeader.startsWith('Bearer ')) {
      const claims = verifyBridgeJwt(authHeader.slice(7).trim());
      if (claims?.sub) {
        isAuthorized = true;
        scopeUserId = claims.sub;
        const userRow = getDb()
          .prepare('SELECT role FROM users WHERE id = ?')
          .get(claims.sub) as { role?: string } | undefined;
        if (userRow?.role) {
          scopeRole = String(userRow.role);
          scopeIsAdmin = (ADMIN_ROLES as readonly string[]).includes(scopeRole);
        }
      }
    }

    if (!isAuthorized && sigHeader) {
      const ok = verifyInboundGeniisHmacSignature({
        rawBody: '',
        signatureHeader: sigHeader,
        clientId: GENIIS_BRIDGE_CLIENT_ID,
        requireSignature: true,
        method: req.method,
        path: req.originalUrl,
        timestampHeader:
          typeof req.headers['x-geniis-timestamp'] === 'string'
            ? req.headers['x-geniis-timestamp']
            : undefined,
      });
      if (ok) {
        isAuthorized = true;
        scopeIsAdmin = true;
        scopeRole = 'admin';
      } else {
        res.status(401).json({ error: 'Signature HMAC GENIIS invalide.' });
        return;
      }
    }

    if (!isAuthorized) {
      res.status(401).json({ error: 'Authentification inter-plateformes requise.' });
      return;
    }

    await ensureOperationalTablesFreshFromSupabase(
      'bridge_ai_diagnostics',
      ['websites', 'web_placements', 'web_campaigns', 'campaign_ab_variants', 'businesses', 'business_orders'],
      15_000
    );
    const days = req.query.days ? Number(req.query.days) : 30;
    res.json(
      buildAiIntelligenceDiagnostics({
        userId: scopeUserId,
        isAdmin: scopeIsAdmin,
        role: scopeRole,
        days,
      })
    );
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur diagnostics IA bridge.' });
  }
});
