import { Router } from 'express';
import { authenticateSession, type AuthRequest } from '../modules/identity/auth.middleware.ts';
import { isFeatureEnabled } from '../modules/asset-registry/assetRegistry.service.ts';
import {
  addBusinessProduct,
  createBusinessOrderOrLead,
  deleteBusinessProduct,
  generateBusinessQrKit,
  getBusinessByIdForOwner,
  getBusinessDashboardStats,
  getPublishedBusinessBySlug,
  linkCreativeToCampaign,
  listBusinessOrders,
  listBusinessProducts,
  listUserBusinesses,
  listUserStudioAssetsForCommerce,
  recordBusinessEvent,
  updateBusinessOrderStatus,
  upsertBusiness,
} from '../modules/local-commerce/localCommerce.service.ts';

function resolveBaseUrlFromReq(req: { protocol: string; get: (h: string) => string | undefined }): string {
  const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'https';
  const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || 'whatsads.onrender.com';
  return `${proto}://${host}`;
}

export const localCommerceRouter = Router();

// Guard domain isolation flag
localCommerceRouter.use((_req, res, next) => {
  if (!isFeatureEnabled('local_commerce_enabled')) {
    res.status(503).json({ error: 'Le module Local Commerce est temporairement en maintenance.' });
    return;
  }
  next();
});

// =============================================================================
// Public lightweight tracking & WhatsApp Order Verified endpoints (no auth)
// =============================================================================
localCommerceRouter.post('/public/:slug/event', (req, res) => {
  try {
    const biz = getPublishedBusinessBySlug(String(req.params.slug || ''));
    if (!biz) {
      res.status(404).json({ error: 'Vitrine introuvable.' });
      return;
    }
    const allowed = new Set([
      'local_store_view',
      'local_product_view',
      'local_whatsapp_click',
      'local_phone_click',
    ]);
    const ev = String(req.body?.eventType || '');
    if (!allowed.has(ev)) {
      res.status(400).json({ error: 'Événement invalide.' });
      return;
    }
    recordBusinessEvent({
      businessId: biz.id,
      productId: typeof req.body?.productId === 'string' ? req.body.productId : null,
      eventType: ev as 'local_store_view' | 'local_product_view' | 'local_whatsapp_click' | 'local_phone_click',
      sourceCampaignId: typeof req.body?.sourceCampaignId === 'string' ? req.body.sourceCampaignId : null,
      countryCode: biz.countryCode,
      deviceType: /mobile|android|iphone/i.test(String(req.headers['user-agent'] || '')) ? 'mobile' : 'desktop',
    });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Erreur tracking.' });
  }
});

localCommerceRouter.post('/public/:slug/order', (req, res) => {
  try {
    const result = createBusinessOrderOrLead({
      slug: String(req.params.slug || ''),
      productId: typeof req.body?.productId === 'string' ? req.body.productId : null,
      customerName: typeof req.body?.customerName === 'string' ? req.body.customerName : '',
      customerPhone: typeof req.body?.customerPhone === 'string' ? req.body.customerPhone : '',
      note: typeof req.body?.note === 'string' ? req.body.note : '',
      quantity: req.body?.quantity != null ? Number(req.body.quantity) : 1,
      sourceCampaignId: typeof req.body?.sourceCampaignId === 'string' ? req.body.sourceCampaignId : null,
      kind: req.body?.kind === 'quote' ? 'quote' : 'whatsapp',
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de créer la commande.' });
  }
});

// =============================================================================
// Authenticated merchant workspace routes
// =============================================================================
localCommerceRouter.get('/my-businesses', authenticateSession, (req: AuthRequest, res) => {
  const userId = req.user!.id;
  const businesses = listUserBusinesses(userId);
  const studioAssets = listUserStudioAssetsForCommerce(userId);
  res.json({ businesses, studioAssets });
});

localCommerceRouter.post('/businesses', authenticateSession, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const saved = upsertBusiness({
      id: typeof b.id === 'string' && b.id ? b.id : undefined,
      ownerUserId: req.user!.id,
      businessName: String(b.businessName || ''),
      slug: typeof b.slug === 'string' ? b.slug : undefined,
      category: typeof b.category === 'string' ? b.category : undefined,
      tagline: typeof b.tagline === 'string' ? b.tagline : undefined,
      description: typeof b.description === 'string' ? b.description : undefined,
      countryCode: typeof b.countryCode === 'string' ? b.countryCode : req.user!.countryCode,
      city: typeof b.city === 'string' ? b.city : undefined,
      addressText: typeof b.addressText === 'string' ? b.addressText : undefined,
      whatsappPhone: typeof b.whatsappPhone === 'string' ? b.whatsappPhone : undefined,
      callPhone: typeof b.callPhone === 'string' ? b.callPhone : undefined,
      emailPublic: typeof b.emailPublic === 'string' ? b.emailPublic : undefined,
      websiteUrl: typeof b.websiteUrl === 'string' ? b.websiteUrl : undefined,
      logoUrl: typeof b.logoUrl === 'string' ? b.logoUrl : undefined,
      coverImageUrl: typeof b.coverImageUrl === 'string' ? b.coverImageUrl : undefined,
      themeColor: typeof b.themeColor === 'string' ? b.themeColor : undefined,
      currency: typeof b.currency === 'string' ? b.currency : undefined,
      status: b.status === 'draft' || b.status === 'paused' || b.status === 'published' ? b.status : undefined,
      publicBaseUrl: resolveBaseUrlFromReq(req),
    });
    res.status(b.id ? 200 : 201).json({ business: saved });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible d’enregistrer la vitrine.' });
  }
});

localCommerceRouter.get('/businesses/:id/details', authenticateSession, (req: AuthRequest, res) => {
  const userId = req.user!.id;
  const biz = getBusinessByIdForOwner(String(req.params.id), userId);
  if (!biz) {
    res.status(404).json({ error: 'Vitrine introuvable.' });
    return;
  }
  res.json({
    business: biz,
    products: listBusinessProducts(biz.id),
    orders: listBusinessOrders(biz.id, userId),
    stats: getBusinessDashboardStats(biz.id, 30),
  });
});

localCommerceRouter.post('/businesses/:id/products', authenticateSession, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const product = addBusinessProduct({
      businessId: String(req.params.id),
      ownerUserId: req.user!.id,
      itemType: b.itemType === 'service' || b.itemType === 'offer' ? b.itemType : 'product',
      title: String(b.title || ''),
      description: typeof b.description === 'string' ? b.description : '',
      priceMinor: Number(b.priceMinor || 0),
      comparePriceMinor: b.comparePriceMinor != null ? Number(b.comparePriceMinor) : null,
      currency: typeof b.currency === 'string' ? b.currency : undefined,
      categoryLabel: typeof b.categoryLabel === 'string' ? b.categoryLabel : undefined,
      imageUrl: typeof b.imageUrl === 'string' ? b.imageUrl : '',
      studioAssetId: typeof b.studioAssetId === 'string' ? b.studioAssetId : null,
      isFeatured: Boolean(b.isFeatured),
    });
    res.status(201).json({ product });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur ajout produit.' });
  }
});

localCommerceRouter.delete('/products/:productId', authenticateSession, (req: AuthRequest, res) => {
  const deleted = deleteBusinessProduct(String(req.params.productId), req.user!.id);
  if (!deleted) {
    res.status(404).json({ error: 'Produit introuvable.' });
    return;
  }
  res.json({ ok: true });
});

localCommerceRouter.patch('/orders/:orderId', authenticateSession, (req: AuthRequest, res) => {
  try {
    const status = req.body?.status === 'cancelled' ? 'cancelled' : 'confirmed_sale';
    const order = updateBusinessOrderStatus({
      orderId: String(req.params.orderId),
      ownerUserId: req.user!.id,
      status,
      confirmedAmountMinor:
        req.body?.confirmedAmountMinor != null ? Number(req.body.confirmedAmountMinor) : undefined,
    });
    res.json({ order });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de mettre à jour la commande.' });
  }
});

localCommerceRouter.get('/businesses/:id/qr', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const kit = await generateBusinessQrKit(String(req.params.id), req.user!.id, resolveBaseUrlFromReq(req));
    res.json(kit);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de générer le QR code.' });
  }
});

localCommerceRouter.post('/creative-links', authenticateSession, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const link = linkCreativeToCampaign({
      userId: req.user!.id,
      campaignId: typeof b.campaignId === 'string' ? b.campaignId : null,
      draftId: typeof b.draftId === 'string' ? b.draftId : null,
      studioAssetId: typeof b.studioAssetId === 'string' ? b.studioAssetId : null,
      sourceType: b.sourceType === 'local_store' || b.sourceType === 'upload' ? b.sourceType : 'ai_studio',
      assetUrl: String(b.assetUrl || ''),
      format: typeof b.format === 'string' ? b.format : 'image',
      title: typeof b.title === 'string' ? b.title : '',
    });
    res.status(201).json(link);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur liaison créative.' });
  }
});
