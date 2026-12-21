import { Router, type Response } from 'express';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
} from '../db/supabaseCache.service.ts';
import {
  authenticateSession,
  requireRoles,
  ADMIN_ROLES,
  type AuthRequest,
} from '../modules/identity/auth.middleware.ts';
import {
  dispatchQueuedAssetEventsToGeniis,
  ensureSelfPlatformCanonicalAsset,
  getEcosystemV2Overview,
  getFeatureFlags,
  listCanonicalAssets,
  normalizeAssetUrl,
  queueAssetIntegrationEvent,
  registerOrUpdateCanonicalAsset,
  setFeatureFlag,
  getRollupTotals,
} from '../modules/asset-registry/assetRegistry.service.ts';
import {
  GENIIS_BRIDGE_CLIENT_ID,
  verifyBridgeJwt,
  verifyInboundGeniisHmacSignature,
} from '../modules/bridge/geniisBridge.service.ts';

function resolveBaseUrlFromReq(req: { protocol: string; get: (h: string) => string | undefined }): string {
  const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'https';
  const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || 'whatsads.onrender.com';
  return `${proto}://${host}`;
}

export const v2CoreRouter = Router();

/**
 * Public-safe feature flag check for UI isolation (no sensitive data).
 */
v2CoreRouter.get('/flags', async (_req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    res.json({ flags: getFeatureFlags() });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur chargement flags.' });
  }
});

/**
 * User-scoped Digital Assets Registry (PDF §29) — lets any advertiser/publisher
 * view and register their own websites, social profiles, or business links for SEO tracking.
 */
v2CoreRouter.get('/my-assets', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('v2_my_assets', ['canonical_assets'], 10_000);
    const assets = listCanonicalAssets({
      ownerUserId: req.user!.id,
      includePlatformSelf: false,
      limit: 100,
    });
    res.json({ assets });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur chargement de vos actifs.' });
  }
});

v2CoreRouter.post('/my-assets', authenticateSession, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const validKinds = ['website', 'domain', 'local_store', 'social_profile', 'landing_page'];
    const rawKind = String(b.assetKind || '');
    const assetKind = (validKinds.includes(rawKind) ? rawKind : rawKind === 'business' || rawKind === 'local_storefront' ? 'local_store' : 'website') as
      | 'website'
      | 'domain'
      | 'local_store'
      | 'social_profile'
      | 'landing_page';
    const url = normalizeAssetUrl(String(b.url || ''));
    if (!url) {
      res.status(400).json({ error: 'URL d’actif invalide.' });
      return;
    }
    const label = String(b.label || url).trim().slice(0, 100);
    const idSeed = `${req.user!.id.slice(0, 6)}_${Date.now().toString(36)}`;
    const asset = registerOrUpdateCanonicalAsset({
      canonicalSiteId: `wa_u_${idSeed}`,
      assetKind,
      ownerUserId: req.user!.id,
      label,
      url,
      countryCode: req.user!.countryCode || 'BJ',
      verificationStatus: 'pending',
      metadata: { registeredBy: 'user_registry' },
    });
    res.status(201).json({ asset });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur enregistrement actif.' });
  }
});

/**
 * Admin Ecosystem V2 overview: feature flags, canonical assets (incl. WhatsAds self),
 * sync stats, Supabase low-egress rollup efficiency, Local Commerce KPIs, and RMND breakdown.
 */
v2CoreRouter.get(
  '/overview',
  authenticateSession,
  requireRoles(...ADMIN_ROLES),
  async (req: AuthRequest, res) => {
    try {
      await Promise.all([
        ensureDynamicConfigFreshFromSupabase(),
        ensureOperationalTablesFreshFromSupabase(
          'v2_ecosystem_overview',
          ['canonical_assets', 'asset_integration_events', 'daily_traffic_rollups'],
          10_000
        ),
      ]);
      const overview = getEcosystemV2Overview(resolveBaseUrlFromReq(req));
      res.json(overview);
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur chargement écosystème V2.' });
    }
  }
);

/**
 * Toggle domain isolation feature flag (admin only).
 */
v2CoreRouter.patch(
  '/flags/:flagKey',
  authenticateSession,
  requireRoles(...ADMIN_ROLES),
  (req: AuthRequest, res) => {
    try {
      const enabled = Boolean(req.body?.enabled);
      const updated = setFeatureFlag(String(req.params.flagKey), enabled, req.user?.id);
      res.json({ flag: updated });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur feature flag.' });
    }
  }
);

/**
 * Force registration of WhatsAds self-platform asset & flush outbound queue to GENIUS/GENIIS SEO.
 */
v2CoreRouter.post(
  '/assets/sync-now',
  authenticateSession,
  requireRoles(...ADMIN_ROLES),
  async (req: AuthRequest, res) => {
    try {
      ensureSelfPlatformCanonicalAsset(resolveBaseUrlFromReq(req));
      const result = await dispatchQueuedAssetEventsToGeniis(
        typeof req.body?.webhookUrl === 'string' ? req.body.webhookUrl : undefined
      );
      res.json({
        ok: true,
        ...result,
        assets: listCanonicalAssets({ limit: 100 }),
      });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur de synchronisation.' });
    }
  }
);

/**
 * GENIUS/GENIIS SEO Bridge — Canonical Assets Endpoints (NO private financial/wallet/PII data).
 */
export const v2BridgeAssetsRouter = Router();

async function respondBridgeAssets(res: Response, baseUrl: string, ownerUserId?: string): Promise<void> {
  await ensureOperationalTablesFreshFromSupabase(
    'v2_bridge_assets',
    ['canonical_assets', 'daily_traffic_rollups'],
    10_000
  );
  ensureSelfPlatformCanonicalAsset(baseUrl);
  const assets = listCanonicalAssets({
    ownerUserId,
    includePlatformSelf: true,
    limit: 200,
  });
  const platformRollup = getRollupTotals({ scopeType: 'platform', days: 30 });
  const localRollup = getRollupTotals({ scopeType: 'local_store', days: 30 });

  res.json({
    source_product: 'whatsads',
    schema_version: '2.0',
    self_platform_tracked: true,
    assets: assets.map((a) => ({
      canonical_site_id: a.canonicalSiteId,
      asset_kind: a.assetKind,
      label: a.label,
      url: a.url,
      domain: a.domain,
      country_code: a.countryCode,
      verification_status: a.verificationStatus,
      is_self_platform: a.isSelfPlatform,
      seo_sync_status: a.seoSyncStatus,
      updated_at: a.updatedAt,
    })),
    compact_rollups_30d: {
      platform: platformRollup,
      local_commerce: localRollup,
    },
  });
}

v2BridgeAssetsRouter.get('/assets', async (req, res) => {
  try {
    // Allow either valid Bridge OAuth JWT, valid HMAC signature, or authenticated admin session
    const authHeader = String(req.headers.authorization || '');
    const sigHeader = String(req.headers['x-geniis-signature'] || '');
    let ownerUserId: string | undefined;
    let isAuthorized = false;

    if (authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      const claims = verifyBridgeJwt(token);
      if (claims?.sub) {
        isAuthorized = true;
        ownerUserId = claims.sub;
      }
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
        const isAdmin = ADMIN_ROLES.includes(u.role);
        void respondBridgeAssets(res, resolveBaseUrlFromReq(req), isAdmin ? undefined : u.id).catch((err) => {
          if (!res.headersSent) {
            res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur registre d’actifs.' });
          }
        });
      });
    }

    await respondBridgeAssets(res, resolveBaseUrlFromReq(req), ownerUserId);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur registre d’actifs.' });
  }
});

v2BridgeAssetsRouter.post('/assets/events', (req, res) => {
  try {
    const rawBody = JSON.stringify(req.body || {});
    const sigHeader = String(req.headers['x-geniis-signature'] || '');
    const ok = verifyInboundGeniisHmacSignature({
      rawBody,
      signatureHeader: sigHeader,
      clientId: GENIIS_BRIDGE_CLIENT_ID,
    });
    if (!ok) {
      res.status(401).json({ error: 'Signature HMAC GENIIS invalide.' });
      return;
    }

    const eventType = String(req.body?.event_type || '');
    const allowed = ['seo.audit.completed', 'seo.issue.detected', 'seo.recommendation.created'];
    if (!allowed.includes(eventType)) {
      res.status(400).json({ error: 'Type d’événement non autorisé.' });
      return;
    }

    const id = queueAssetIntegrationEvent({
      eventType: eventType as 'seo.audit.completed' | 'seo.issue.detected' | 'seo.recommendation.created',
      canonicalAssetId: typeof req.body?.canonical_asset_id === 'string' ? req.body.canonical_asset_id : null,
      direction: 'inbound',
      targetProduct: 'whatsads',
      payload: typeof req.body?.payload === 'object' && req.body.payload ? req.body.payload : {},
      idempotencyKey:
        typeof req.body?.idempotency_key === 'string' && req.body.idempotency_key.trim()
          ? req.body.idempotency_key.trim().slice(0, 80)
          : undefined,
    });

    res.json({ ok: true, event_id: id });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur réception événement.' });
  }
});
