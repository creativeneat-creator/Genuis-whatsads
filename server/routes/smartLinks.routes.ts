import { Router } from 'express';
import { ensureOperationalTablesFreshFromSupabase } from '../db/supabaseCache.service.ts';
import {
  ADMIN_ROLES,
  authenticateSession,
  requireRoles,
  type AuthRequest,
} from '../modules/identity/auth.middleware.ts';
import {
  createSmartLink,
  deleteSmartLink,
  generateSmartLinkQr,
  getSmartLinkAnalytics,
  listUserSmartLinks,
} from '../modules/smart-links/smartLinks.service.ts';

function resolveBaseUrl(req: { protocol: string; get: (h: string) => string | undefined }): string {
  const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'https';
  const envFallback = (process.env.PUBLIC_APP_URL || process.env.APP_URL || '').replace(/^https?:\/\//i, '').split('/')[0];
  const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || envFallback || 'whatsads.app';
  return `${proto}://${host}`;
}

export const smartLinksRouter = Router();

smartLinksRouter.get('/', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('smart_links_list', ['smart_links'], 10_000);
    const isAdmin = ADMIN_ROLES.includes(req.user!.role) && req.query.scope === 'all';
    res.json({ links: listUserSmartLinks(req.user!.id, isAdmin) });
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement Smart Links.' });
  }
});

smartLinksRouter.post('/', authenticateSession, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const link = createSmartLink({
      ownerUserId: req.user!.id,
      businessId: typeof b.businessId === 'string' && b.businessId ? b.businessId : null,
      productId: typeof b.productId === 'string' && b.productId ? b.productId : null,
      title: String(b.title || 'Smart Link'),
      targetUrlDefault: String(b.targetUrlDefault || ''),
      targetUrlAndroid: typeof b.targetUrlAndroid === 'string' ? b.targetUrlAndroid : null,
      targetUrlIos: typeof b.targetUrlIos === 'string' ? b.targetUrlIos : null,
      targetUrlWhatsapp: typeof b.targetUrlWhatsapp === 'string' ? b.targetUrlWhatsapp : null,
      countryRoutes: b.countryRoutes && typeof b.countryRoutes === 'object' ? b.countryRoutes : {},
      utmSource: typeof b.utmSource === 'string' ? b.utmSource : 'whatsads',
      utmMedium: typeof b.utmMedium === 'string' ? b.utmMedium : 'smart_link',
      utmCampaign: typeof b.utmCampaign === 'string' ? b.utmCampaign : undefined,
      customCode: typeof b.customCode === 'string' ? b.customCode : undefined,
    });
    const base = resolveBaseUrl(req);
    res.status(201).json({ link, shortUrl: `${base}/s/${encodeURIComponent(link.shortCode)}` });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur création Smart Link.' });
  }
});

smartLinksRouter.get('/analytics', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('smart_links_analytics', ['smart_links', 'smart_link_events'], 10_000);
    const isAdmin = ADMIN_ROLES.includes(req.user!.role) && req.query.scope === 'all';
    const includeRawIp = req.user!.role !== 'publisher';
    res.json(getSmartLinkAnalytics(req.user!.id, isAdmin, includeRawIp));
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur analytics Smart Links.' });
  }
});

smartLinksRouter.get('/admin/overview', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('smart_links_admin', ['smart_links', 'smart_link_events'], 10_000);
    res.json({
      links: listUserSmartLinks(req.user!.id, true),
      analytics: getSmartLinkAnalytics(req.user!.id, true),
    });
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur overview Smart Links.' });
  }
});

smartLinksRouter.delete('/:id', authenticateSession, (req: AuthRequest, res) => {
  const isAdmin = ADMIN_ROLES.includes(req.user!.role);
  const ok = deleteSmartLink(String(req.params.id), req.user!.id, isAdmin);
  if (!ok) {
    res.status(404).json({ error: 'Smart Link introuvable.' });
    return;
  }
  res.json({ ok: true });
});

smartLinksRouter.get('/:id/qr', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('smart_links_list', ['smart_links'], 10_000);
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const data = await generateSmartLinkQr(String(req.params.id), req.user!.id, resolveBaseUrl(req), isAdmin);
    res.json(data);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de générer le QR.' });
  }
});
