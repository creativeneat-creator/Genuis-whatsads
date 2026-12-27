import { Router } from 'express';
import { ensureOperationalTablesFreshFromSupabase } from '../db/supabaseCache.service.ts';
import {
  ADMIN_ROLES,
  authenticateSession,
  requireRoles,
  type AuthRequest,
} from '../modules/identity/auth.middleware.ts';
import {
  buildWhatsAdsSdkScript,
  createSdkApp,
  getAdminSdkOverview,
  getSdkAppAnalytics,
  listUserSdkApps,
  recordSdkAppEvent,
  updateSdkApp,
  type SdkConsentMode,
  type SdkFormat,
  type SdkPlatform,
} from '../modules/app-growth/appGrowth.service.ts';

function resolveBaseUrl(req: { protocol: string; get: (h: string) => string | undefined }): string {
  const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'https';
  const envFallback = (process.env.PUBLIC_APP_URL || process.env.APP_URL || '').replace(/^https?:\/\//i, '').split('/')[0];
  const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || envFallback || 'whatsads.app';
  return `${proto}://${host}`;
}

export const appGrowthRouter = Router();

// Public universal App Growth & Consent SDK script
appGrowthRouter.get('/sdk.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.send(buildWhatsAdsSdkScript(resolveBaseUrl(req)));
});

// Public SDK event ingestion (respects consentMode + bot filtering)
appGrowthRouter.options('/events', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.status(204).end();
});

appGrowthRouter.post('/events', (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  try {
    const b = req.body || {};
    const countryHeader =
      String(req.headers['cf-ipcountry'] || req.headers['x-vercel-ip-country'] || b.countryCode || 'ZZ')
        .trim()
        .toUpperCase()
        .slice(0, 2);
    const result = recordSdkAppEvent({
      appKey: String(b.appKey || ''),
      eventName: String(b.eventName || 'custom'),
      format: typeof b.format === 'string' ? b.format : 'none',
      consentGranted: b.consentGranted !== false,
      countryCode: countryHeader,
      deviceOs: typeof b.deviceOs === 'string' ? b.deviceOs : 'unknown',
      deviceType: typeof b.deviceType === 'string' ? b.deviceType : 'mobile',
      metadata: b.metadata && typeof b.metadata === 'object' ? b.metadata : {},
      ip: String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim(),
      userAgent: String(req.headers['user-agent'] || ''),
      headers: req.headers,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Événement SDK invalide.' });
  }
});

// Authenticated user routes
appGrowthRouter.get('/apps', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('sdk_apps_list', ['sdk_apps'], 10_000);
    res.json({ apps: listUserSdkApps(req.user!.id) });
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement applications SDK.' });
  }
});

appGrowthRouter.post('/apps', authenticateSession, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const app = createSdkApp({
      ownerUserId: req.user!.id,
      appName: String(b.appName || ''),
      platform: b.platform as SdkPlatform,
      bundleId: typeof b.bundleId === 'string' ? b.bundleId : '',
      consentMode: b.consentMode as SdkConsentMode,
      allowedFormats: Array.isArray(b.allowedFormats) ? (b.allowedFormats as SdkFormat[]) : undefined,
    });
    res.status(201).json({ app });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de créer l’application.' });
  }
});

appGrowthRouter.patch('/apps/:id', authenticateSession, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const app = updateSdkApp({
      id: String(req.params.id),
      ownerUserId: req.user!.id,
      isAdmin,
      consentMode: b.consentMode as SdkConsentMode | undefined,
      allowedFormats: Array.isArray(b.allowedFormats) ? (b.allowedFormats as SdkFormat[]) : undefined,
      status: b.status === 'active' || b.status === 'paused' || b.status === 'suspended' ? b.status : undefined,
    });
    res.json({ app });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour application.' });
  }
});

appGrowthRouter.get('/apps/:id/analytics', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('sdk_apps_analytics', ['sdk_apps', 'sdk_app_events'], 10_000);
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const includeRawIp = req.user!.role !== 'publisher';
    res.json(getSdkAppAnalytics(String(req.params.id), req.user!.id, isAdmin, includeRawIp));
  } catch (err) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Analytics introuvables.' });
  }
});

// Admin overview
appGrowthRouter.get('/admin/overview', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('sdk_apps_admin', ['sdk_apps', 'sdk_app_events'], 10_000);
    res.json(getAdminSdkOverview());
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement overview SDK.' });
  }
});
