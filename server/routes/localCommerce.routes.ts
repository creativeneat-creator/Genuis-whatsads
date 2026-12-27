import { Router, type Request, type Response, type NextFunction } from 'express';
import { ensureOperationalTablesFreshFromSupabase } from '../db/supabaseCache.service.ts';
import { ADMIN_ROLES, authenticateSession, type AuthRequest } from '../modules/identity/auth.middleware.ts';
import { isFeatureEnabled } from '../modules/asset-registry/assetRegistry.service.ts';
import {
  addBusinessProduct,
  adminUpdateBusinessAffiliateConfig,
  createBusinessOrderOrLead,
  deleteBusinessForUser,
  deleteBusinessProduct,
  generateBusinessQrKit,
  getBusinessAffiliateSummary,
  getBusinessByIdForOwner,
  getBusinessDashboardStats,
  getBusinessRoasSummary,
  getPublicAffiliateStorefronts,
  getPublisherAffiliateDashboard,
  getPublishedBusinessBySlug,
  linkCreativeToCampaign,
  listAllBusinessesForAdmin,
  listBusinessOrders,
  listBusinessProducts,
  listUserBusinesses,
  listUserStudioAssetsForCommerce,
  recordBusinessEvent,
  searchPublicLocalCommerce,
  settleBusinessOrderAffiliatePayout,
  updateBusinessOrderStatus,
  updateBusinessProduct,
  upsertBusiness,
} from '../modules/local-commerce/localCommerce.service.ts';
import {
  createExpressHold,
  getPublicExpressCheckoutByTrackingCode,
  getPublicReceiptByCode,
  listUserExpressProductTemplates,
  reportExpressCheckoutIssue,
  submitExpressOrder,
  submitExpressRestockAlert,
} from '../modules/local-commerce/expressCheckout.service.ts';
import type { ExpressPaymentMethodCode } from '../../shared/expressCheckout.ts';

function resolveBaseUrlFromReq(req: { protocol: string; get: (h: string) => string | undefined }): string {
  const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'https';
  const envFallback = (process.env.PUBLIC_APP_URL || process.env.APP_URL || '').replace(/^https?:\/\//i, '').split('/')[0];
  const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || envFallback || 'whatsads.app';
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
// Public Mini-Google Discovery Search (no auth, zero affiliate/private exposure)
// =============================================================================
localCommerceRouter.get('/public/search', async (req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('local_commerce_public', ['businesses', 'business_products'], 15_000);
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const country = typeof req.query.country === 'string' ? req.query.country : null;
    const city = typeof req.query.city === 'string' ? req.query.city : null;
    const category = typeof req.query.category === 'string' ? req.query.category : null;
    const delivery = typeof req.query.delivery === 'string' ? req.query.delivery : null;
    const promo = req.query.promo === '1' || req.query.promo === 'true';
    const limit = req.query.limit != null ? Number(req.query.limit) : 24;
    const result = searchPublicLocalCommerce({ q, country, city, category, delivery, promo, limit });
    res.setHeader('Cache-Control', 'public, max-age=15');
    res.json(result);
  } catch {
    res.status(500).json({ error: 'Erreur lors de la recherche.' });
  }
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
      affiliateRef: typeof req.body?.affiliateRef === 'string' ? req.body.affiliateRef : null,
      countryCode: biz.countryCode,
      city: biz.city,
      deviceType: /mobile|android|iphone/i.test(String(req.headers['user-agent'] || '')) ? 'mobile' : 'desktop',
    });
    res.json({ ok: true });
  } catch {
    res.status(500).json({ error: 'Erreur tracking.' });
  }
});

localCommerceRouter.post('/public/:slug/order', (req, res) => {
  try {
    const body = req.body || {};
    const result = createBusinessOrderOrLead({
      slug: String(req.params.slug || ''),
      productId: typeof body.productId === 'string' ? body.productId : null,
      selectedOptions:
        body.selectedOptions && typeof body.selectedOptions === 'object' && !Array.isArray(body.selectedOptions)
          ? (body.selectedOptions as Record<string, string>)
          : undefined,
      items: Array.isArray(body.items) ? body.items : undefined,
      fulfillmentMode: body.fulfillmentMode === 'pickup' ? 'pickup' : body.fulfillmentMode === 'delivery' ? 'delivery' : undefined,
      deliveryAddress: typeof body.deliveryAddress === 'string' ? body.deliveryAddress : undefined,
      customerName: typeof body.customerName === 'string' ? body.customerName : '',
      customerPhone: typeof body.customerPhone === 'string' ? body.customerPhone : '',
      note: typeof body.note === 'string' ? body.note : '',
      quantity: body.quantity != null ? Number(body.quantity) : 1,
      sourceCampaignId: typeof body.sourceCampaignId === 'string' ? body.sourceCampaignId : null,
      affiliateRef: typeof body.affiliateRef === 'string' ? body.affiliateRef : null,
      kind: body.kind === 'quote' ? 'quote' : 'whatsapp',
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de créer la commande.' });
  }
});

// =============================================================================
// Express Checkout ("Annonce-Boutique Instantanée") Public & Owner Endpoints
// =============================================================================
// Lightweight per-route IP rate limiter for sensitive unauthenticated Express Checkout mutations
function createExpressActionRateLimiter(maxRequests: number, windowMs: number, message: string) {
  const buckets = new Map<string, number[]>();
  const MAX_BUCKETS = 2000;
  let lastPruneAt = Date.now();
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = String(req.ip || req.socket?.remoteAddress || 'unknown');
    const now = Date.now();
    const cutoff = now - windowMs;
    if (now - lastPruneAt > Math.max(30_000, windowMs) || buckets.size > MAX_BUCKETS) {
      lastPruneAt = now;
      for (const [key, list] of buckets.entries()) {
        if (!list.some((ts) => ts > cutoff)) buckets.delete(key);
      }
      while (buckets.size >= MAX_BUCKETS) {
        const oldestKey = buckets.keys().next().value;
        if (!oldestKey) break;
        buckets.delete(oldestKey);
      }
    }
    const recent = (buckets.get(ip) || []).filter((ts) => ts > cutoff);
    if (recent.length >= maxRequests) {
      res.status(429).json({ error: message });
      return;
    }
    recent.push(now);
    buckets.delete(ip);
    buckets.set(ip, recent);
    next();
  };
}

const expressHoldLimiter = createExpressActionRateLimiter(
  15,
  60_000,
  'Trop de réservations temporaires. Patientez une minute.'
);
const expressOrderLimiter = createExpressActionRateLimiter(
  10,
  60_000,
  'Trop de commandes envoyées en peu de temps. Patientez une minute.'
);
const expressAlertLimiter = createExpressActionRateLimiter(
  10,
  60_000,
  'Trop de demandes d’alerte réassort. Patientez une minute.'
);
const expressReportLimiter = createExpressActionRateLimiter(
  8,
  60_000,
  'Trop de signalements envoyés. Patientez une minute.'
);

localCommerceRouter.get('/express/tracking/:code', async (req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'express_track_public',
      ['tracking_links', 'campaigns', 'businesses', 'business_products'],
      8_000
    );
    const payload = getPublicExpressCheckoutByTrackingCode(String(req.params.code || ''));
    if (!payload) {
      res.status(404).json({ error: 'Produit express introuvable pour ce lien.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(payload);
  } catch {
    res.status(500).json({ error: 'Erreur chargement produit express.' });
  }
});

localCommerceRouter.post('/express/tracking/:code/hold', expressHoldLimiter, (req, res) => {
  try {
    const b = req.body || {};
    const result = createExpressHold({
      trackingCode: String(req.params.code || ''),
      sessionKey: typeof b.sessionKey === 'string' ? b.sessionKey : '',
      selectedOptions:
        b.selectedOptions && typeof b.selectedOptions === 'object' && !Array.isArray(b.selectedOptions)
          ? (b.selectedOptions as Record<string, string>)
          : undefined,
      qty: b.qty != null ? Number(b.qty) : 1,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de réserver le stock.' });
  }
});

localCommerceRouter.post('/express/tracking/:code/order', expressOrderLimiter, (req, res) => {
  try {
    const b = req.body || {};
    const allowedPayments = new Set<ExpressPaymentMethodCode>([
      'cod',
      'mobile_money',
      'card_online',
      'bank_transfer',
      'pickup',
    ]);
    const paymentMethod: ExpressPaymentMethodCode = allowedPayments.has(b.paymentMethod)
      ? (b.paymentMethod as ExpressPaymentMethodCode)
      : 'cod';
    const result = submitExpressOrder({
      trackingCode: String(req.params.code || ''),
      baseUrl: resolveBaseUrlFromReq(req),
      sessionKey: typeof b.sessionKey === 'string' ? b.sessionKey : undefined,
      quantity: b.quantity != null ? Number(b.quantity) : 1,
      selectedOptions:
        b.selectedOptions && typeof b.selectedOptions === 'object' && !Array.isArray(b.selectedOptions)
          ? (b.selectedOptions as Record<string, string>)
          : undefined,
      upsellIds: Array.isArray(b.upsellIds) ? b.upsellIds.map((id: unknown) => String(id || '')).filter(Boolean) : undefined,
      fulfillmentMode: b.fulfillmentMode === 'pickup' ? 'pickup' : 'delivery',
      paymentMethod,
      customerName: typeof b.customerName === 'string' ? b.customerName : '',
      customerPhone: typeof b.customerPhone === 'string' ? b.customerPhone : '',
      shippingCountry: typeof b.shippingCountry === 'string' ? b.shippingCountry : '',
      shippingCity: typeof b.shippingCity === 'string' ? b.shippingCity : '',
      shippingPostalCode: typeof b.shippingPostalCode === 'string' ? b.shippingPostalCode : '',
      shippingAddress: typeof b.shippingAddress === 'string' ? b.shippingAddress : '',
      note: typeof b.note === 'string' ? b.note : '',
      lang: b.lang === 'en' ? 'en' : 'fr',
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de finaliser la commande express.' });
  }
});

localCommerceRouter.post('/express/tracking/:code/restock-alert', expressAlertLimiter, (req, res) => {
  try {
    const b = req.body || {};
    const result = submitExpressRestockAlert({
      trackingCode: String(req.params.code || ''),
      contact: typeof b.contact === 'string' ? b.contact : '',
      channel: b.channel === 'email' ? 'email' : 'whatsapp',
      variantLabel: typeof b.variantLabel === 'string' ? b.variantLabel : '',
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible d’enregistrer l’alerte de réassort.' });
  }
});

localCommerceRouter.post('/express/tracking/:code/report', expressReportLimiter, (req, res) => {
  try {
    const b = req.body || {};
    const result = reportExpressCheckoutIssue({
      trackingCode: String(req.params.code || ''),
      reason: typeof b.reason === 'string' ? b.reason : 'Signalement acheteur',
      details: typeof b.details === 'string' ? b.details : '',
      reporterContact: typeof b.reporterContact === 'string' ? b.reporterContact : '',
    });
    res.status(201).json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible d’envoyer le signalement.' });
  }
});

localCommerceRouter.get('/express/receipt/:verificationCode', async (req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'express_receipt_public',
      ['business_orders', 'businesses', 'business_products'],
      8_000
    );
    const receipt = getPublicReceiptByCode(String(req.params.verificationCode || ''));
    if (!receipt) {
      res.status(404).json({ error: 'Reçu de commande introuvable.' });
      return;
    }
    res.setHeader('Cache-Control', 'no-store');
    res.json(receipt);
  } catch {
    res.status(500).json({ error: 'Erreur chargement reçu.' });
  }
});

localCommerceRouter.get('/express/my-products', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      `express_my_products_${req.user!.id}`,
      ['businesses', 'business_products', 'ai_studio_assets'],
      8_000
    );
    const clientId = typeof req.query.clientId === 'string' ? req.query.clientId : null;
    const templates = listUserExpressProductTemplates(req.user!.id, clientId);
    const studioAssets = listUserStudioAssetsForCommerce(req.user!.id);
    res.json({ products: templates, studioAssets });
  } catch {
    res.status(500).json({ error: 'Erreur chargement de vos produits.' });
  }
});

// =============================================================================
// Authenticated merchant workspace & publisher local affiliation routes
// =============================================================================
localCommerceRouter.get('/affiliate-offers', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('local_commerce_offers', ['businesses', 'business_products'], 15_000);
    const country = typeof req.query?.country === 'string' ? req.query.country : req.user?.countryCode;
    res.json({ offers: getPublicAffiliateStorefronts(country, 30) });
  } catch {
    res.status(500).json({ error: 'Erreur chargement offres affiliées.' });
  }
});

localCommerceRouter.get('/publisher/dashboard', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'local_commerce_publisher_dash',
      ['businesses', 'business_orders', 'daily_traffic_rollups'],
      15_000
    );
    const country = typeof req.query?.country === 'string' ? req.query.country : req.user?.countryCode;
    res.json(getPublisherAffiliateDashboard(req.user!.id, country));
  } catch {
    res.status(500).json({ error: 'Erreur chargement tableau éditeur.' });
  }
});

localCommerceRouter.get('/admin/businesses', authenticateSession, async (req: AuthRequest, res) => {
  if (!ADMIN_ROLES.includes(req.user!.role)) {
    res.status(403).json({ error: 'Accès réservé aux administrateurs.' });
    return;
  }
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'local_commerce_admin',
      ['businesses', 'business_products', 'business_orders'],
      10_000
    );
    res.json({ businesses: listAllBusinessesForAdmin(150) });
  } catch {
    res.status(500).json({ error: 'Erreur chargement vitrines admin.' });
  }
});

localCommerceRouter.patch('/admin/businesses/:id/affiliate', authenticateSession, (req: AuthRequest, res) => {
  if (!ADMIN_ROLES.includes(req.user!.role)) {
    res.status(403).json({ error: 'Accès réservé aux administrateurs.' });
    return;
  }
  try {
    const b = req.body || {};
    const updated = adminUpdateBusinessAffiliateConfig({
      businessId: String(req.params.id),
      affiliateEnabled: b.affiliateEnabled !== undefined ? Boolean(b.affiliateEnabled) : undefined,
      affiliateDefaultBps: b.affiliateDefaultBps != null ? Number(b.affiliateDefaultBps) : undefined,
      affiliatePayoutMode:
        b.affiliatePayoutMode === 'auto_wallet' || b.affiliatePayoutMode === 'manual'
          ? b.affiliatePayoutMode
          : undefined,
      affiliateAttributionDays: b.affiliateAttributionDays != null ? Number(b.affiliateAttributionDays) : undefined,
      affiliateNote: typeof b.affiliateNote === 'string' ? b.affiliateNote : undefined,
    });
    res.json({ business: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Mise à jour impossible.' });
  }
});

localCommerceRouter.get('/my-businesses', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'local_commerce_my',
      ['businesses', 'business_products', 'ai_studio_assets'],
      10_000
    );
    const userId = req.user!.id;
    const clientId = typeof req.query?.clientId === 'string' ? req.query.clientId : null;
    const businesses = listUserBusinesses(userId, clientId);
    const studioAssets = listUserStudioAssetsForCommerce(userId);
    res.json({ businesses, studioAssets });
  } catch {
    res.status(500).json({ error: 'Erreur chargement de vos vitrines.' });
  }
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
      clientId: b.clientId !== undefined ? (b.clientId ? String(b.clientId) : null) : undefined,
      affiliateEnabled: b.affiliateEnabled !== undefined ? Boolean(b.affiliateEnabled) : undefined,
      affiliateDefaultBps: b.affiliateDefaultBps != null ? Number(b.affiliateDefaultBps) : undefined,
      affiliatePayoutMode:
        b.affiliatePayoutMode === 'auto_wallet' || b.affiliatePayoutMode === 'manual'
          ? b.affiliatePayoutMode
          : undefined,
      affiliateAttributionDays: b.affiliateAttributionDays != null ? Number(b.affiliateAttributionDays) : undefined,
      affiliateNote: typeof b.affiliateNote === 'string' ? b.affiliateNote : undefined,
      deliveryMode: typeof b.deliveryMode === 'string' ? (b.deliveryMode as any) : undefined,
      deliveryFeeMinor: b.deliveryFeeMinor != null ? Number(b.deliveryFeeMinor) : undefined,
      deliveryFreeThresholdMinor:
        b.deliveryFreeThresholdMinor === null || b.deliveryFreeThresholdMinor === ''
          ? null
          : b.deliveryFreeThresholdMinor != null
            ? Number(b.deliveryFreeThresholdMinor)
            : undefined,
      deliveryDelayLabel: typeof b.deliveryDelayLabel === 'string' ? b.deliveryDelayLabel : undefined,
      deliveryZonesText: typeof b.deliveryZonesText === 'string' ? b.deliveryZonesText : undefined,
      pickupAddressNote: typeof b.pickupAddressNote === 'string' ? b.pickupAddressNote : undefined,
      initialProducts: Array.isArray(b.initialProducts) ? b.initialProducts : undefined,
      status: b.status === 'draft' || b.status === 'paused' || b.status === 'published' ? b.status : undefined,
      publicBaseUrl: resolveBaseUrlFromReq(req),
    });
    res.status(b.id ? 200 : 201).json({ business: saved, products: listBusinessProducts(saved.id) });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible d’enregistrer la vitrine.' });
  }
});

localCommerceRouter.get('/businesses/:id/details', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      `local_commerce_detail_${req.params.id}`,
      ['businesses', 'business_products', 'business_orders', 'daily_traffic_rollups', 'business_events'],
      5_000
    );
    const userId = req.user!.id;
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const biz = getBusinessByIdForOwner(String(req.params.id), userId, isAdmin);
    if (!biz) {
      res.status(404).json({ error: 'Vitrine introuvable.' });
      return;
    }
    res.json({
      business: biz,
      products: listBusinessProducts(biz.id),
      orders: listBusinessOrders(biz.id, userId, isAdmin),
      stats: getBusinessDashboardStats(biz.id, 30),
      roas: getBusinessRoasSummary(biz.id),
      affiliateSummary: getBusinessAffiliateSummary(biz.id),
    });
  } catch {
    res.status(500).json({ error: 'Erreur chargement détails vitrine.' });
  }
});

localCommerceRouter.delete('/businesses/:id', authenticateSession, (req: AuthRequest, res) => {
  const isAdmin = ADMIN_ROLES.includes(req.user!.role);
  const deleted = deleteBusinessForUser(String(req.params.id), req.user!.id, isAdmin);
  if (!deleted) {
    res.status(404).json({ error: 'Vitrine introuvable ou accès refusé.' });
    return;
  }
  res.json({ ok: true });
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
      comparePriceMinor: b.comparePriceMinor != null && b.comparePriceMinor !== '' ? Number(b.comparePriceMinor) : null,
      currency: typeof b.currency === 'string' ? b.currency : undefined,
      categoryLabel: typeof b.categoryLabel === 'string' ? b.categoryLabel : undefined,
      imageUrl: typeof b.imageUrl === 'string' ? b.imageUrl : '',
      studioAssetId: typeof b.studioAssetId === 'string' ? b.studioAssetId : null,
      affiliateCommissionBps: b.affiliateCommissionBps != null && b.affiliateCommissionBps !== '' ? Number(b.affiliateCommissionBps) : null,
      options: Array.isArray(b.options) ? b.options : undefined,
      deliveryNote: typeof b.deliveryNote === 'string' ? b.deliveryNote : '',
      isFeatured: Boolean(b.isFeatured),
    });
    res.status(201).json({ product });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur ajout produit.' });
  }
});

localCommerceRouter.patch('/products/:productId', authenticateSession, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const product = updateBusinessProduct({
      productId: String(req.params.productId),
      ownerUserId: req.user!.id,
      isAdmin,
      itemType: b.itemType === 'service' || b.itemType === 'offer' || b.itemType === 'product' ? b.itemType : undefined,
      title: typeof b.title === 'string' ? b.title : undefined,
      description: typeof b.description === 'string' ? b.description : undefined,
      priceMinor: b.priceMinor != null && b.priceMinor !== '' ? Number(b.priceMinor) : undefined,
      comparePriceMinor:
        b.comparePriceMinor === null || b.comparePriceMinor === ''
          ? b.comparePriceMinor !== undefined
            ? null
            : undefined
          : b.comparePriceMinor != null
            ? Number(b.comparePriceMinor)
            : undefined,
      imageUrl: typeof b.imageUrl === 'string' ? b.imageUrl : undefined,
      studioAssetId: b.studioAssetId !== undefined ? (b.studioAssetId ? String(b.studioAssetId) : null) : undefined,
      affiliateCommissionBps:
        b.affiliateCommissionBps !== undefined
          ? b.affiliateCommissionBps === null || b.affiliateCommissionBps === ''
            ? null
            : Number(b.affiliateCommissionBps)
          : undefined,
      isFeatured: b.isFeatured !== undefined ? Boolean(b.isFeatured) : undefined,
      available: b.available !== undefined ? Boolean(b.available) : undefined,
      options: Array.isArray(b.options) ? b.options : undefined,
      deliveryNote: typeof b.deliveryNote === 'string' ? b.deliveryNote : undefined,
      trackStock: b.trackStock !== undefined ? Boolean(b.trackStock) : undefined,
      stockQty:
        b.stockQty !== undefined
          ? b.stockQty === null || b.stockQty === ''
            ? null
            : Number(b.stockQty)
          : undefined,
      autoDisableStockOnZero:
        b.autoDisableStockOnZero !== undefined ? Boolean(b.autoDisableStockOnZero) : undefined,
      externalBuyUrl: typeof b.externalBuyUrl === 'string' ? b.externalBuyUrl : undefined,
    });
    res.json({ product });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Mise à jour produit impossible.' });
  }
});

localCommerceRouter.delete('/products/:productId', authenticateSession, (req: AuthRequest, res) => {
  const isAdmin = ADMIN_ROLES.includes(req.user!.role);
  const deleted = deleteBusinessProduct(String(req.params.productId), req.user!.id, isAdmin);
  if (!deleted) {
    res.status(404).json({ error: 'Produit introuvable.' });
    return;
  }
  res.json({ ok: true });
});

localCommerceRouter.patch('/orders/:orderId', authenticateSession, (req: AuthRequest, res) => {
  try {
    const status = req.body?.status === 'cancelled' ? 'cancelled' : 'confirmed_sale';
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const order = updateBusinessOrderStatus({
      orderId: String(req.params.orderId),
      ownerUserId: req.user!.id,
      isAdmin,
      status,
      confirmedAmountMinor:
        req.body?.confirmedAmountMinor != null ? Number(req.body.confirmedAmountMinor) : undefined,
    });
    res.json({ order, payoutWarning: order.payoutWarning || null });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de mettre à jour la commande.' });
  }
});

localCommerceRouter.post('/orders/:orderId/affiliate-payout', authenticateSession, (req: AuthRequest, res) => {
  try {
    const mode = req.body?.mode === 'wallet' ? 'wallet' : 'manual';
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const order = settleBusinessOrderAffiliatePayout({
      orderId: String(req.params.orderId),
      actorUserId: req.user!.id,
      isAdmin,
      mode,
    });
    res.json({ order });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de régler la commission.' });
  }
});

localCommerceRouter.get('/businesses/:id/qr', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const kit = await generateBusinessQrKit(String(req.params.id), req.user!.id, resolveBaseUrlFromReq(req), isAdmin);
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
