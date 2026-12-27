import { Router } from 'express';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
} from '../db/supabaseCache.service.ts';
import {
  ADMIN_ROLES,
  authenticateSession,
  requireRoles,
  type AuthRequest,
} from '../modules/identity/auth.middleware.ts';
import { isFeatureEnabled } from '../modules/asset-registry/assetRegistry.service.ts';
import {
  WebAdsInsufficientWalletError,
  adminSanctionWebsite,
  adminUpdatePlacement,
  adminUpdateWebCampaign,
  adminUpdateWebsite,
  analyzePublisherWebsiteQuality,
  buildWhatsAdsConsentScript,
  buildWhatsAdsTagScript,
  computeWebCampaignForecast,
  createWebCampaign,
  createWebPlacement,
  deleteWebPlacement,
  getAdminWebCenterOverview,
  getAdvertiserWebAnalytics,
  getAgencyWebAnalytics,
  getPublisherWebAnalytics,
  getWebAdsGlobalPolicy,
  listAdvertiserWebCampaigns,
  listDirectDealMarketplace,
  listPublisherWebDeals,
  listPublisherWebsites,
  recordWebAdEvent,
  registerPublisherWebsite,
  selectAdForPlacement,
  setWebCampaignStatus,
  updatePublisherWebsite,
  updateWebAdsGlobalPolicy,
  updateWebPlacement,
  verifyPublisherWebsite,
  type WebAdEventType,
  type WebAdFormat,
  type WebBillingModel,
  type WebDealType,
} from '../modules/web-ads/webAds.service.ts';
import type {
  AdSensitivityLevel,
  AudioAutoplayPolicy,
  CategoryFilterMode,
  FallbackBehavior,
  SiteAgeRating,
  WebAdMediaType,
} from '../../shared/webAdsTaxonomy.ts';

function resolveBaseUrl(req: { protocol: string; get: (h: string) => string | undefined }): string {
  const proto = req.get('x-forwarded-proto')?.split(',')[0]?.trim() || req.protocol || 'https';
  const envFallback = (process.env.PUBLIC_APP_URL || process.env.APP_URL || '').replace(/^https?:\/\//i, '').split('/')[0];
  const host = req.get('x-forwarded-host')?.split(',')[0]?.trim() || req.get('host') || envFallback || 'whatsads.app';
  return `${proto}://${host}`;
}

function resolveVisitorContext(req: {
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, unknown>;
  ip?: string;
}) {
  const countryRaw =
    (typeof req.query?.countryCode === 'string' && req.query.countryCode) ||
    req.headers['cf-ipcountry'] ||
    req.headers['x-vercel-ip-country'] ||
    '';
  const countryCode = String(countryRaw).trim().toUpperCase().slice(0, 2) || undefined;
  const userAgent = String(req.headers['user-agent'] || '');
  const fwd = String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim();
  return { countryCode, userAgent, visitorIp: fwd || undefined };
}

export const webAdsRouter = Router();

// Ultra-lightweight Zero-CLS publisher JS tag (public, cached 1h)
webAdsRouter.get('/tag.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.send(buildWhatsAdsTagScript(resolveBaseUrl(req)));
});

webAdsRouter.get('/consent.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.send(buildWhatsAdsConsentScript(resolveBaseUrl(req)));
});

// Domain isolation guard for serving & mutations
webAdsRouter.use((_req, res, next) => {
  if (!isFeatureEnabled('web_ads_enabled')) {
    res.status(503).json({ error: 'Le moteur WhatsAds Web est temporairement en maintenance (moteur Social actif).' });
    return;
  }
  next();
});

// Public ad serving & Live Ad Preview (strictly non-billable in preview)
webAdsRouter.options('/serve/:placementKey', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.status(204).end();
});

webAdsRouter.get('/serve/:placementKey', (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', 'no-store');
  const ctx = resolveVisitorContext(req);
  const ad = selectAdForPlacement({
    placementKey: String(req.params.placementKey || ''),
    baseUrl: resolveBaseUrl(req),
    isPreview: req.query.preview === '1',
    countryCode: ctx.countryCode,
    userAgent: ctx.userAgent,
    visitorIp: ctx.visitorIp,
  });
  if (!ad) {
    res.status(404).json({ error: 'Emplacement introuvable.' });
    return;
  }
  res.json({ ad });
});

webAdsRouter.get('/preview/:placementKey', (req, res) => {
  const ctx = resolveVisitorContext(req);
  const ad = selectAdForPlacement({
    placementKey: String(req.params.placementKey || ''),
    baseUrl: resolveBaseUrl(req),
    isPreview: true,
    countryCode: ctx.countryCode,
    userAgent: ctx.userAgent,
    visitorIp: ctx.visitorIp,
  });
  if (!ad) {
    res.status(404).json({ error: 'Emplacement introuvable.' });
    return;
  }
  res.json({ ad, billingGuarantee: 'Mode simulation : aucune facturation annonceur ni rémunération éditeur.' });
});

webAdsRouter.options('/track', (_req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.status(204).end();
});

webAdsRouter.post('/track', (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const b = req.body || {};
  const allowed = new Set<string>([
    'web_ad_impression',
    'web_ad_viewable_impression',
    'web_ad_click',
    'web_lead',
    'web_signup',
    'web_purchase',
    'web_whatsapp_click',
    'web_phone_click',
    'web_conversion_validated',
  ]);
  if (!allowed.has(String(b.eventType || '')) || !b.requestId || !b.placementKey) {
    res.status(400).json({ error: 'Événement invalide.' });
    return;
  }
  const countryCode = String(
    req.headers['cf-ipcountry'] || req.headers['x-vercel-ip-country'] || b.countryCode || ''
  )
    .trim()
    .toUpperCase()
    .slice(0, 2);
  const result = recordWebAdEvent({
    requestId: String(b.requestId).slice(0, 64),
    placementKey: String(b.placementKey).slice(0, 48),
    webCampaignId: typeof b.webCampaignId === 'string' ? b.webCampaignId : null,
    eventType: String(b.eventType) as WebAdEventType,
    isPreview: Boolean(b.isPreview),
    ip: String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim(),
    userAgent: String(req.headers['user-agent'] || ''),
    countryCode: countryCode || undefined,
    headers: req.headers,
    metadata: b.metadata && typeof b.metadata === 'object' ? (b.metadata as Record<string, unknown>) : undefined,
  });
  res.json(result);
});

// Forecast scenarios (Prudent / Central / Favorable — non-guaranteed estimates)
webAdsRouter.post('/forecast', authenticateSession, (req, res) => {
  const b = req.body || {};
  const forecast = computeWebCampaignForecast({
    budgetTotalMinor: Number(b.budgetTotalMinor || 15000),
    budgetDailyMinor: b.budgetDailyMinor != null ? Number(b.budgetDailyMinor) : undefined,
    billingModel: (b.billingModel || 'CPM') as WebBillingModel,
    bidMinor: b.bidMinor != null ? Number(b.bidMinor) : undefined,
    currency: typeof b.currency === 'string' ? b.currency : 'XOF',
    countryCodes: Array.isArray(b.countryCodes) ? b.countryCodes : undefined,
    formats: Array.isArray(b.formats) ? b.formats : undefined,
    targetSiteCategories: Array.isArray(b.targetSiteCategories) ? b.targetSiteCategories : undefined,
    conversionGoal: typeof b.conversionGoal === 'string' ? b.conversionGoal : undefined,
  });
  res.json({ forecast });
});

// Direct Deal Express Marketplace (publicly browsable by logged-in advertisers)
webAdsRouter.get('/marketplace', authenticateSession, async (_req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('web_ads_marketplace', ['websites', 'web_placements'], 15_000);
    res.json({ placements: listDirectDealMarketplace() });
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement marketplace Web.' });
  }
});

// Publisher Web Center
webAdsRouter.get('/my-sites', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('web_ads_my_sites', ['websites', 'web_placements'], 10_000);
    res.json(listPublisherWebsites(req.user!.id));
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement de vos sites.' });
  }
});

webAdsRouter.get('/my-deals', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('web_ads_my_deals', ['web_deals', 'websites', 'web_placements'], 10_000);
    res.json({ deals: listPublisherWebDeals(req.user!.id) });
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement deals Web.' });
  }
});

webAdsRouter.post('/sites', authenticateSession, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const website = registerPublisherWebsite({
      publisherUserId: req.user!.id,
      domain: String(b.domain || ''),
      siteName: typeof b.siteName === 'string' ? b.siteName : undefined,
      category: typeof b.category === 'string' ? b.category : undefined,
      subCategories: Array.isArray(b.subCategories) ? b.subCategories : undefined,
      countryCode: typeof b.countryCode === 'string' ? b.countryCode : req.user!.countryCode,
      language: typeof b.language === 'string' ? b.language : 'fr',
      languages: Array.isArray(b.languages) ? b.languages : undefined,
      audienceCountries: Array.isArray(b.audienceCountries) ? b.audienceCountries : undefined,
      monthlyVisitorsTier: typeof b.monthlyVisitorsTier === 'string' ? b.monthlyVisitorsTier : undefined,
      ageRating: (b.ageRating === '16+' || b.ageRating === '18+' ? b.ageRating : 'general') as SiteAgeRating,
      allowedMediaTypes: Array.isArray(b.allowedMediaTypes) ? (b.allowedMediaTypes as WebAdMediaType[]) : undefined,
      categoryFilterMode: (b.categoryFilterMode === 'allowlist' ? 'allowlist' : 'blocklist') as CategoryFilterMode,
      allowedAdCategories: Array.isArray(b.allowedAdCategories) ? b.allowedAdCategories : undefined,
      blockedAdCategories: Array.isArray(b.blockedAdCategories) ? b.blockedAdCategories : undefined,
      blockedDomains: Array.isArray(b.blockedDomains) ? b.blockedDomains : undefined,
      blockedKeywords: Array.isArray(b.blockedKeywords) ? b.blockedKeywords : undefined,
      maxAdsPerPage: b.maxAdsPerPage != null ? Number(b.maxAdsPerPage) : undefined,
      audioAutoplayPolicy: typeof b.audioAutoplayPolicy === 'string' ? (b.audioAutoplayPolicy as AudioAutoplayPolicy) : undefined,
      fallbackBehavior: typeof b.fallbackBehavior === 'string' ? (b.fallbackBehavior as FallbackBehavior) : undefined,
      allowCompetingAds: typeof b.allowCompetingAds === 'boolean' ? b.allowCompetingAds : undefined,
      verificationMethod: b.verificationMethod === 'dns' || b.verificationMethod === 'file' ? b.verificationMethod : 'html_meta',
    });
    res.status(201).json({ website });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur ajout du site.' });
  }
});

webAdsRouter.patch('/sites/:id', authenticateSession, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const website = updatePublisherWebsite(String(req.params.id), req.user!.id, {
      siteName: typeof b.siteName === 'string' ? b.siteName : undefined,
      category: typeof b.category === 'string' ? b.category : undefined,
      subCategories: Array.isArray(b.subCategories) ? b.subCategories : undefined,
      countryCode: typeof b.countryCode === 'string' ? b.countryCode : undefined,
      language: typeof b.language === 'string' ? b.language : undefined,
      languages: Array.isArray(b.languages) ? b.languages : undefined,
      audienceCountries: Array.isArray(b.audienceCountries) ? b.audienceCountries : undefined,
      monthlyVisitorsTier: typeof b.monthlyVisitorsTier === 'string' ? b.monthlyVisitorsTier : undefined,
      ageRating: b.ageRating === 'general' || b.ageRating === '16+' || b.ageRating === '18+' ? b.ageRating : undefined,
      allowedMediaTypes: Array.isArray(b.allowedMediaTypes) ? (b.allowedMediaTypes as WebAdMediaType[]) : undefined,
      categoryFilterMode: b.categoryFilterMode === 'allowlist' || b.categoryFilterMode === 'blocklist' ? b.categoryFilterMode : undefined,
      allowedAdCategories: Array.isArray(b.allowedAdCategories) ? b.allowedAdCategories : undefined,
      blockedAdCategories: Array.isArray(b.blockedAdCategories) ? b.blockedAdCategories : undefined,
      blockedDomains: Array.isArray(b.blockedDomains) ? b.blockedDomains : undefined,
      blockedKeywords: Array.isArray(b.blockedKeywords) ? b.blockedKeywords : undefined,
      maxAdsPerPage: b.maxAdsPerPage != null ? Number(b.maxAdsPerPage) : undefined,
      audioAutoplayPolicy: typeof b.audioAutoplayPolicy === 'string' ? (b.audioAutoplayPolicy as AudioAutoplayPolicy) : undefined,
      fallbackBehavior: typeof b.fallbackBehavior === 'string' ? (b.fallbackBehavior as FallbackBehavior) : undefined,
      allowCompetingAds: typeof b.allowCompetingAds === 'boolean' ? b.allowCompetingAds : undefined,
      status: b.status === 'active' || b.status === 'paused' ? b.status : undefined,
    });
    res.json({ website });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour du site.' });
  }
});

webAdsRouter.post('/sites/:id/verify', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const method = req.body?.method === 'dns' || req.body?.method === 'file' || req.body?.method === 'html_meta'
      ? req.body.method
      : undefined;
    const result = await verifyPublisherWebsite({
      websiteId: String(req.params.id),
      publisherUserId: req.user!.id,
      method,
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur vérification du domaine.' });
  }
});

webAdsRouter.post('/sites/:id/analyze', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const result = await analyzePublisherWebsiteQuality(String(req.params.id), req.user!.id);
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur analyse qualité du site.' });
  }
});

webAdsRouter.post('/sites/:id/placements', authenticateSession, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const placement = createWebPlacement({
      websiteId: String(req.params.id),
      publisherUserId: req.user!.id,
      name: String(b.name || 'Emplacement principal'),
      format: (b.format || 'banner') as WebAdFormat,
      width: b.width != null ? Number(b.width) : undefined,
      height: b.height != null ? Number(b.height) : undefined,
      isResponsive: Boolean(b.isResponsive),
      allowedDevices: b.allowedDevices === 'mobile' || b.allowedDevices === 'desktop' ? b.allowedDevices : 'all',
      acceptedMediaTypes: Array.isArray(b.acceptedMediaTypes) ? (b.acceptedMediaTypes as WebAdMediaType[]) : undefined,
      blockedAdCategories: Array.isArray(b.blockedAdCategories) ? b.blockedAdCategories : undefined,
      frequencyCapPerUserDay: b.frequencyCapPerUserDay != null ? Number(b.frequencyCapPerUserDay) : undefined,
      refreshIntervalSec: b.refreshIntervalSec != null ? Number(b.refreshIntervalSec) : undefined,
      themeMode: b.themeMode === 'light' || b.themeMode === 'dark' ? b.themeMode : 'auto',
      autoplayPolicy: typeof b.autoplayPolicy === 'string' ? (b.autoplayPolicy as 'inherit' | AudioAutoplayPolicy) : 'inherit',
      dealType: (b.dealType === 'direct_deal' || b.dealType === 'sponsorship' ? b.dealType : 'open') as WebDealType,
      floorCpmMinor: b.floorCpmMinor != null ? Number(b.floorCpmMinor) : undefined,
      directDealPriceMinor: b.directDealPriceMinor != null ? Number(b.directDealPriceMinor) : undefined,
      directDealDurationDays: b.directDealDurationDays != null ? Number(b.directDealDurationDays) : undefined,
      currency: typeof b.currency === 'string' ? b.currency : 'XOF',
    });
    res.status(201).json({ placement });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur création emplacement.' });
  }
});

webAdsRouter.patch('/placements/:placementId', authenticateSession, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const placement = updateWebPlacement(String(req.params.placementId), req.user!.id, {
      name: typeof b.name === 'string' ? b.name : undefined,
      format: b.format ? (b.format as WebAdFormat) : undefined,
      width: b.width != null ? Number(b.width) : undefined,
      height: b.height != null ? Number(b.height) : undefined,
      isResponsive: typeof b.isResponsive === 'boolean' ? b.isResponsive : undefined,
      allowedDevices: b.allowedDevices === 'all' || b.allowedDevices === 'mobile' || b.allowedDevices === 'desktop' ? b.allowedDevices : undefined,
      acceptedMediaTypes: Array.isArray(b.acceptedMediaTypes) ? (b.acceptedMediaTypes as WebAdMediaType[]) : undefined,
      blockedAdCategories: Array.isArray(b.blockedAdCategories) ? b.blockedAdCategories : undefined,
      frequencyCapPerUserDay: b.frequencyCapPerUserDay != null ? Number(b.frequencyCapPerUserDay) : undefined,
      refreshIntervalSec: b.refreshIntervalSec != null ? Number(b.refreshIntervalSec) : undefined,
      themeMode: b.themeMode === 'auto' || b.themeMode === 'light' || b.themeMode === 'dark' ? b.themeMode : undefined,
      autoplayPolicy: typeof b.autoplayPolicy === 'string' ? (b.autoplayPolicy as 'inherit' | AudioAutoplayPolicy) : undefined,
      dealType: b.dealType === 'open' || b.dealType === 'direct_deal' || b.dealType === 'sponsorship' ? b.dealType : undefined,
      floorCpmMinor: b.floorCpmMinor != null ? Number(b.floorCpmMinor) : undefined,
      directDealPriceMinor: b.directDealPriceMinor != null ? Number(b.directDealPriceMinor) : undefined,
      directDealDurationDays: b.directDealDurationDays != null ? Number(b.directDealDurationDays) : undefined,
      active: typeof b.active === 'boolean' ? b.active : undefined,
    });
    res.json({ placement });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour emplacement.' });
  }
});

webAdsRouter.delete('/placements/:placementId', authenticateSession, (req: AuthRequest, res) => {
  const ok = deleteWebPlacement(String(req.params.placementId), req.user!.id);
  if (!ok) {
    res.status(404).json({ error: 'Emplacement introuvable.' });
    return;
  }
  res.json({ ok: true });
});

// Advertiser Web Campaigns & Direct Deal Booking
webAdsRouter.get('/my-campaigns', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('web_ads_my_campaigns', ['web_campaigns', 'web_deals'], 10_000);
    res.json({ campaigns: listAdvertiserWebCampaigns(req.user!.id) });
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement campagnes Web.' });
  }
});

webAdsRouter.post('/campaigns', authenticateSession, (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const campaign = createWebCampaign({
      advertiserUserId: req.user!.id,
      campaignId: typeof b.campaignId === 'string' ? b.campaignId : null,
      clientId: typeof b.clientId === 'string' ? b.clientId : null,
      title: String(b.title || ''),
      objective: typeof b.objective === 'string' ? b.objective : 'traffic',
      destinationUrl: String(b.destinationUrl || ''),
      adCategory: typeof b.adCategory === 'string' ? b.adCategory : 'ecommerce',
      sensitivityLevel:
        b.sensitivityLevel === 'sensitive' || b.sensitivityLevel === 'adult_18_plus'
          ? (b.sensitivityLevel as AdSensitivityLevel)
          : 'standard',
      creativeMediaType: typeof b.creativeMediaType === 'string' ? (b.creativeMediaType as WebAdMediaType) : 'image',
      videoUrl: typeof b.videoUrl === 'string' ? b.videoUrl : '',
      audioUrl: typeof b.audioUrl === 'string' ? b.audioUrl : '',
      mediaDurationSec: b.mediaDurationSec != null ? Number(b.mediaDurationSec) : undefined,
      brandName: typeof b.brandName === 'string' ? b.brandName : '',
      brandLogoUrl: typeof b.brandLogoUrl === 'string' ? b.brandLogoUrl : '',
      pricingMode: b.pricingMode === 'both_auto' ? 'both_auto' : 'manual',
      billingModel: (b.billingModel || 'CPM') as WebBillingModel,
      bidMinor: b.bidMinor != null ? Number(b.bidMinor) : undefined,
      budgetTotalMinor: Number(b.budgetTotalMinor || 0),
      budgetDailyMinor: b.budgetDailyMinor != null ? Number(b.budgetDailyMinor) : undefined,
      currency: typeof b.currency === 'string' ? b.currency : 'XOF',
      countryCodes: Array.isArray(b.countryCodes) ? b.countryCodes : ['BJ'],
      formats: Array.isArray(b.formats) ? b.formats : ['banner', 'native'],
      targetSiteCategories: Array.isArray(b.targetSiteCategories) ? b.targetSiteCategories : undefined,
      targetLanguages: Array.isArray(b.targetLanguages) ? b.targetLanguages : undefined,
      targetDevices: b.targetDevices === 'mobile' || b.targetDevices === 'desktop' ? b.targetDevices : 'all',
      targetOs: Array.isArray(b.targetOs) ? b.targetOs : undefined,
      minSiteQualityScore: b.minSiteQualityScore != null ? Number(b.minSiteQualityScore) : undefined,
      excludedDomains: Array.isArray(b.excludedDomains) ? b.excludedDomains : undefined,
      frequencyCapPerDay: b.frequencyCapPerDay != null ? Number(b.frequencyCapPerDay) : undefined,
      startsAt: typeof b.startsAt === 'string' && b.startsAt ? b.startsAt : null,
      endsAt: typeof b.endsAt === 'string' && b.endsAt ? b.endsAt : null,
      utmCampaign: typeof b.utmCampaign === 'string' ? b.utmCampaign : '',
      conversionGoal: typeof b.conversionGoal === 'string' ? b.conversionGoal : 'click',
      targetPlacementId: typeof b.targetPlacementId === 'string' && b.targetPlacementId ? b.targetPlacementId : null,
      headline: String(b.headline || b.title || ''),
      bodyText: typeof b.bodyText === 'string' ? b.bodyText : '',
      ctaLabel: typeof b.ctaLabel === 'string' ? b.ctaLabel : 'Découvrir',
      imageUrl: typeof b.imageUrl === 'string' ? b.imageUrl : '',
      studioAssetId: typeof b.studioAssetId === 'string' ? b.studioAssetId : null,
      dealKind: b.dealKind === 'direct_deal' || b.dealKind === 'sponsorship' ? b.dealKind : 'standard',
      skipPayment: ADMIN_ROLES.includes(req.user!.role) && Boolean(b.skipPayment),
      isAdmin: ADMIN_ROLES.includes(req.user!.role),
    });
    res.status(201).json({ campaign });
  } catch (err) {
    if (err instanceof WebAdsInsufficientWalletError) {
      res.status(402).json({
        error: err.message,
        code: err.code,
        requiredAmountMinor: err.requiredAmountMinor,
        availableMinor: err.availableMinor,
        currency: err.currency,
      });
      return;
    }
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur création campagne Web.' });
  }
});

webAdsRouter.patch('/campaigns/:id/status', authenticateSession, (req: AuthRequest, res) => {
  try {
    const rawStatus = String(req.body?.status || '').trim();
    if (!['active', 'paused', 'completed', 'cancelled', 'stopped'].includes(rawStatus)) {
      res.status(400).json({ error: 'Statut de campagne Web invalide.' });
      return;
    }
    const status = rawStatus as 'active' | 'paused' | 'completed' | 'cancelled' | 'stopped';
    const campaign = setWebCampaignStatus(String(req.params.id), req.user!.id, status, {
      isAdmin: ADMIN_ROLES.includes(req.user!.role),
    });
    res.json({ campaign });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur statut campagne Web.' });
  }
});

// Publisher Web Analytics, Map Geo & Validation Log (IP strictly hidden for publishers)
webAdsRouter.get('/my-analytics', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'web_ads_pub_analytics',
      ['websites', 'web_placements', 'web_ad_events', 'daily_traffic_rollups'],
      10_000
    );
    const websiteId = typeof req.query.websiteId === 'string' && req.query.websiteId ? req.query.websiteId : undefined;
    res.json(getPublisherWebAnalytics(req.user!.id, websiteId));
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur analytics éditeur.' });
  }
});

// Dynamic Publisher Terms & Admin-Configured Revenue Share Tiers (authenticated Publishers & Admins only)
webAdsRouter.get('/publisher-terms', authenticateSession, requireRoles('publisher', ...ADMIN_ROLES), async (_req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const policy = getWebAdsGlobalPolicy();
    res.json({
      defaultStandardShareBps: policy.defaultStandardShareBps,
      defaultCertifiedShareBps: policy.defaultCertifiedShareBps,
      defaultPremiumShareBps: policy.defaultPremiumShareBps,
      autoBotWarningThreshold: policy.autoBotWarningThreshold,
      autoBotFreezeThreshold: policy.autoBotFreezeThreshold,
      autoBotSuspendThreshold: policy.autoBotSuspendThreshold,
      antiFraudZeroPayoutPolicy: true,
      updatedAt: policy.updatedAt,
    });
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement conditions éditeur.' });
  }
});

// Advertiser Web Analytics (own campaigns + IP visible)
webAdsRouter.get('/advertiser/analytics', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'web_ads_adv_analytics',
      ['web_campaigns', 'web_ad_events', 'daily_traffic_rollups'],
      10_000
    );
    const webCampaignId = typeof req.query.webCampaignId === 'string' && req.query.webCampaignId ? req.query.webCampaignId : undefined;
    res.json(getAdvertiserWebAnalytics(req.user!.id, webCampaignId));
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur analytics annonceur.' });
  }
});

// Agency Web Analytics (organization/managed campaigns + IP visible)
webAdsRouter.get('/agency/analytics', authenticateSession, requireRoles('agency', ...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'web_ads_agency_analytics',
      ['web_campaigns', 'web_ad_events', 'daily_traffic_rollups'],
      10_000
    );
    const webCampaignId = typeof req.query.webCampaignId === 'string' && req.query.webCampaignId ? req.query.webCampaignId : undefined;
    res.json(getAgencyWebAnalytics(req.user!.id, webCampaignId));
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur analytics agence.' });
  }
});

// Dedicated Admin Web Center
webAdsRouter.get('/admin/overview', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'web_ads_admin_overview',
      ['websites', 'web_placements', 'web_campaigns', 'web_deals', 'web_ad_events'],
      10_000
    );
    res.json(getAdminWebCenterOverview());
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement Admin Web.' });
  }
});

webAdsRouter.get('/admin/policy', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    res.json({ policy: getWebAdsGlobalPolicy() });
  } catch (err) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement politique Web.' });
  }
});

webAdsRouter.put('/admin/policy', authenticateSession, requireRoles(...ADMIN_ROLES), (req, res) => {
  try {
    const b = req.body || {};
    const policy = updateWebAdsGlobalPolicy({
      allowAdult18Globally: typeof b.allowAdult18Globally === 'boolean' ? b.allowAdult18Globally : undefined,
      allowGamblingGlobally: typeof b.allowGamblingGlobally === 'boolean' ? b.allowGamblingGlobally : undefined,
      autoDetectSensitiveKeywords:
        typeof b.autoDetectSensitiveKeywords === 'boolean' ? b.autoDetectSensitiveKeywords : undefined,
      globallyBlockedCategories: Array.isArray(b.globallyBlockedCategories) ? b.globallyBlockedCategories : undefined,
      requireModerationCategories: Array.isArray(b.requireModerationCategories)
        ? b.requireModerationCategories
        : undefined,
      defaultStandardShareBps: b.defaultStandardShareBps != null ? Number(b.defaultStandardShareBps) : undefined,
      defaultCertifiedShareBps: b.defaultCertifiedShareBps != null ? Number(b.defaultCertifiedShareBps) : undefined,
      defaultPremiumShareBps: b.defaultPremiumShareBps != null ? Number(b.defaultPremiumShareBps) : undefined,
      autoBotWarningThreshold: b.autoBotWarningThreshold != null ? Number(b.autoBotWarningThreshold) : undefined,
      autoBotFreezeThreshold: b.autoBotFreezeThreshold != null ? Number(b.autoBotFreezeThreshold) : undefined,
      autoBotSuspendThreshold: b.autoBotSuspendThreshold != null ? Number(b.autoBotSuspendThreshold) : undefined,
    });
    res.json({ policy });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour politique globale.' });
  }
});

webAdsRouter.post('/admin/sites/:id/sanction', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const validActions = new Set(['warning', 'freeze_payout', 'suspend', 'ban', 'rehabilitate']);
    const action = validActions.has(String(b.action)) ? (String(b.action) as 'warning' | 'freeze_payout' | 'suspend' | 'ban' | 'rehabilitate') : 'warning';
    const website = adminSanctionWebsite({
      websiteId: String(req.params.id),
      action,
      reason: String(b.reason || 'Contrôle anti-bot / trafic artificiel WhatsAds Web Shield'),
      adminUserId: req.user!.id,
    });
    res.json({ website });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur sanction site Web.' });
  }
});

webAdsRouter.patch('/admin/sites/:id', authenticateSession, requireRoles(...ADMIN_ROLES), (req, res) => {
  try {
    const b = req.body || {};
    const website = adminUpdateWebsite(String(req.params.id), {
      verificationStatus:
        b.verificationStatus === 'pending' || b.verificationStatus === 'verified' || b.verificationStatus === 'rejected'
          ? b.verificationStatus
          : undefined,
      status: b.status === 'active' || b.status === 'paused' || b.status === 'suspended' ? b.status : undefined,
      qualityScore: b.qualityScore != null ? Number(b.qualityScore) : undefined,
      revenueShareBps: b.revenueShareBps != null ? Number(b.revenueShareBps) : undefined,
      category: typeof b.category === 'string' ? b.category : undefined,
      ageRating: b.ageRating === 'general' || b.ageRating === '16+' || b.ageRating === '18+' ? b.ageRating : undefined,
      adminCategoryLocked: typeof b.adminCategoryLocked === 'boolean' ? b.adminCategoryLocked : undefined,
      blockedAdCategories: Array.isArray(b.blockedAdCategories) ? b.blockedAdCategories : undefined,
      allowedMediaTypes: Array.isArray(b.allowedMediaTypes) ? (b.allowedMediaTypes as WebAdMediaType[]) : undefined,
      note: typeof b.note === 'string' ? b.note : undefined,
    });
    res.json({ website });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour site.' });
  }
});

webAdsRouter.patch('/admin/placements/:id', authenticateSession, requireRoles(...ADMIN_ROLES), (req, res) => {
  try {
    const b = req.body || {};
    const placement = adminUpdatePlacement(String(req.params.id), {
      active: typeof b.active === 'boolean' ? b.active : undefined,
      floorCpmMinor: b.floorCpmMinor != null ? Number(b.floorCpmMinor) : undefined,
      dealType: b.dealType === 'open' || b.dealType === 'direct_deal' || b.dealType === 'sponsorship' ? b.dealType : undefined,
      allowedDevices: b.allowedDevices === 'all' || b.allowedDevices === 'mobile' || b.allowedDevices === 'desktop' ? b.allowedDevices : undefined,
    });
    res.json({ placement });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour emplacement.' });
  }
});

webAdsRouter.patch('/admin/campaigns/:id', authenticateSession, requireRoles(...ADMIN_ROLES), (req, res) => {
  try {
    const b = req.body || {};
    const campaign = adminUpdateWebCampaign(String(req.params.id), {
      status:
        ['draft', 'active', 'paused', 'completed', 'cancelled', 'stopped'].includes(String(b.status))
          ? (b.status as 'draft' | 'active' | 'paused' | 'completed' | 'cancelled' | 'stopped')
          : undefined,
      adCategory: typeof b.adCategory === 'string' ? b.adCategory : undefined,
      sensitivityLevel:
        b.sensitivityLevel === 'standard' || b.sensitivityLevel === 'sensitive' || b.sensitivityLevel === 'adult_18_plus'
          ? (b.sensitivityLevel as AdSensitivityLevel)
          : undefined,
      moderationStatus:
        b.moderationStatus === 'approved' || b.moderationStatus === 'pending_review' || b.moderationStatus === 'rejected'
          ? b.moderationStatus
          : undefined,
      moderationNote: typeof b.moderationNote === 'string' ? b.moderationNote : undefined,
    });
    res.json({ campaign });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour campagne Web.' });
  }
});


