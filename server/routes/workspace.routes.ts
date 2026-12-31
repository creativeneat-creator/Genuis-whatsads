import { Router } from 'express';
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getDb, withTransaction } from '../db/client.ts';
import {
  deleteRemoteAutomatedTestArtifacts,
  deleteRemotePostgresRow,
  deleteRemoteTestAccounts,
  getDatabaseInventory,
  purgeSupabaseBloatAndVacuum,
  queueIncrementalPostgresRow,
  schedulePostgresTablesSync,
  syncDatabaseToPostgres,
  syncReferenceAggregates,
  syncTablesToPostgresNow,
} from '../db/sync.service.ts';
import {
  getDualStorageOverview,
  migrateStorageObjects,
  updateStorageRuntimeSettings,
  type StorageProviderId,
} from '../modules/media/objectStorage.service.ts';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureMarketplaceFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
  ensureReferenceAndGeoFreshFromSupabase,
  getCachedPublicTrustCounters,
  invalidateDynamicConfigCache,
  invalidateSessionCache,
  queryDatabaseInventoryFromSupabase,
  queryGenuisAnalyticsFromSupabase,
  querySeoColdLogsFromSupabase,
  sendJsonWithEtag,
} from '../db/supabaseCache.service.ts';
import { purgeAutomatedTestArtifacts, purgeTemporaryTestAccounts } from '../modules/identity/testAccounts.seed.ts';
import { authenticateSession, extractSessionTokenFromRequest, requireCapability, requireRoles, ADMIN_ROLES, type AuthRequest } from '../modules/identity/auth.middleware.ts';
import { DEFAULT_ROLE_CAPABILITIES } from '../modules/identity/roleCapabilities.ts';
import { getCampaignEscrowBreakdown, releaseCampaignUnusedEscrow, settleWorthDocumentedViews, verifyLedgerIntegrity } from '../modules/finance/ledger.service.ts';
import { decryptSensitivePii, encryptSensitivePii } from '../modules/security/piiCrypto.ts';
import {
  getUserLegalDossierDetail,
  judgeLegalIncidentOrDossier,
  listLegalForensicOverview,
  type ForensicSeverity,
  type LegalVerdictStatus,
} from '../modules/security/forensicDossier.service.ts';
import { logAudit } from '../modules/audit/audit.service.ts';
import { broadcastGlobalEvent, sendNotification } from '../modules/notifications/notifications.service.ts';
import {
  buildGeniisTrafficAnalyticsReport,
  getGeniisAllowedOrigins,
  triggerBridgeWebhookAsync,
} from '../modules/bridge/geniisBridge.service.ts';
import {
  getOrProvisionVapidKeys,
  getUserPushSubscriptionStatus,
  removePushSubscription,
  savePushSubscription,
} from '../modules/notifications/webPush.service.ts';
import {
  getAdminPublishersContacts,
  getAgencySpectatorsAnalytics,
  WORLD_COUNTRY_META,
} from '../modules/tracking/telemetry.service.ts';
import { getUserPayoutPreference, parsePaymentMethodRow, upsertUserPayoutPreference } from '../modules/finance/payments.service.ts';
import { computePublisherTrustScore } from '../modules/reputation/reputation.service.ts';
import { invalidateSiteSettingsRamCache, resolvePublicBaseUrl } from '../modules/site/siteConfig.service.ts';
import {
  checkAndAutoCloseCampaignIfGoalReached,
  getAdaptiveSolidarityPolicyMatrix,
  getAntiMonopolyBaseGraceHours,
  getCampaignCollectiveGoalState,
  reconcileStoppedCampaignEscrow,
} from '../modules/campaigns/collectiveGoal.service.ts';
import {
  evaluatePublisherEligibility,
  getPublisherTierMap,
  listPublisherTierConfigs,
  normalizeInfluencerStatus,
  resolveEffectiveTierConfig,
  safeParseInfluencerEvidence,
} from '../modules/reputation/tiers.service.ts';
import { ensureUserWallet, generateOtpCode, hashOtpCode, hashToken } from '../modules/identity/auth.service.ts';
import { detectCountryFromHeaders } from '../modules/targeting/audienceLearning.service.ts';
import { validatePhoneRealness } from '../modules/security/disposablePhone.service.ts';
import { sendTwilioOtpSms } from '../modules/notifications/twilioSms.service.ts';
import {
  getAdminSiteSettings,
  getDynamicLegalContent,
  getOtpConfig,
  getPublicSiteConfig,
  saveAdminSiteSettings,
  saveDynamicLegalContent,
  sendSmtpEmail,
} from '../modules/site/siteConfig.service.ts';
import { getYouTubeAdminConfig, getYouTubeProtectionRules } from '../modules/youtube/youtubePricing.service.ts';
import {
  convertCurrencyMinor,
  getAdminFxRates,
  getCurrencyPricingPolicies,
  getExchangeRateInfo,
  normalizeCurrencyCode,
  resolvePublicPricingSnapshot,
  syncXofWithdrawalSettingsToCurrencyPolicy,
  updateAdminFxRates,
  updateCurrencyPricingPolicy,
} from '../modules/finance/currencyPricing.service.ts';
import { COUNTRY_PREFIX_CATALOG } from '../../src/lib/targetingCatalog.ts';
import { SUPPORTED_CURRENCIES } from '../../src/lib/formatters.ts';
import {
  extractClientIp,
  getAdminGeoTruthTelemetry,
  resolveGeoTruthBillingCountry,
  updateAntiVpnSettings,
} from '../modules/security/geoRisk.service.ts';
import {
  createFaqItem,
  deleteFaqItem,
  getAdminFaqItems,
  getPublicFaqItems,
  recordFaqInteraction,
  updateFaqItem,
} from '../modules/site/faq.service.ts';
import {
  actionGoogleTrend,
  applySeoAuditFix,
  assertSafePublicHttpUrl,
  buildAuditChecksWithProposals,
  buildGa4ComparisonAndDecisions,
  buildWarRoomVisitorIntelligence,
  compressAllHeavyWarRoomMedia,
  compressWarRoomMediaAsset,
  crawlCompetitorSite,
  createSeoFaqFromKeyword,
  discoverCountryKeywords,
  fetchAndSyncGoogleTrends,
  generateVisitorAiDeepAnalysis,
  getIndexNowKey,
  inspectSpeedAndLcpAssets,
  integrateKeywordTarget,
  isSeoAutoPilotEnabled,
  listGoogleTrends,
  pingIndexNow,
  previewSeoFaqFromKeyword,
  resolveBehavioralGeoAndUa,
  runDailySeoAudit,
  runGooglePageSpeedAudit,
  saveGa4SnapshotAndCompare,
  SEO_CHANNEL_CATALOG,
  SEO_PRIORITY_COUNTRIES,
  setSeoAutoPilotEnabled,
} from '../modules/seo/seoEngine.service.ts';
import {
  getGscAdminConfig,
  importExternalKeywordMetrics,
  saveGscAdminConfig,
  syncGoogleSearchConsoleData,
  testGoogleSearchConsoleConnection,
} from '../modules/seo/googleSearchConsole.service.ts';
import {
  detectTextLanguage,
  normalizeLangCode,
  resolveDefaultLanguageFromCountry,
  translateBatchFree,
} from '../modules/i18n/freeTranslator.service.ts';

export const workspaceRouter = Router();

// Public Reference Endpoints (Countries, Compliance, Geography, Zero-Fake Live Platform Counters)
workspaceRouter.get('/reference/countries', async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const db = getDb();
    const countries = db.prepare('SELECT * FROM countries_compliance ORDER BY country_name ASC').all();
    sendJsonWithEtag(req, res, {
      countries: countries.map((c: Record<string, unknown>) => ({
        ...c,
        feexpayMethods: JSON.parse(String(c.feexpay_methods_json || '[]')),
        restrictedSectors: JSON.parse(String(c.restricted_sectors_json || '[]')),
      })),
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture pays.' });
  }
});

export interface CountryAvailabilityItem {
  publishersCount: number;
  totalReach: number;
  feexpaySupported: boolean;
  minLegalAge: number;
  restrictedSectors: string[];
}

export interface LanguageAvailabilityItem {
  publishersCount: number;
  totalReach: number;
}

function getLanguageAvailabilityMap(): Record<string, LanguageAvailabilityItem> {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT pp.languages_json, pp.declared_audience_size
      FROM publisher_profiles pp
      JOIN users u ON u.id = pp.user_id
      WHERE u.status = 'active'
    `)
    .all() as Array<{ languages_json: string; declared_audience_size: number }>;

  const map: Record<string, LanguageAvailabilityItem> = {};
  for (const r of rows) {
    let langs: string[] = [];
    try {
      langs = JSON.parse(r.languages_json || '["fr"]');
    } catch {
      langs = ['fr'];
    }
    const audience = Number(r.declared_audience_size || 0);
    for (const l of langs) {
      const code = String(l || '').toLowerCase().trim();
      if (!code) continue;
      const prev = map[code] || { publishersCount: 0, totalReach: 0 };
      map[code] = {
        publishersCount: prev.publishersCount + 1,
        totalReach: prev.totalReach + audience,
      };
    }
  }
  return map;
}

function getCountryAvailabilityMap(): Record<string, CountryAvailabilityItem> {
  const db = getDb();
  const pubRows = db
    .prepare(`
      SELECT UPPER(pp.country_code) as country_code,
             COUNT(DISTINCT pp.id) as publisher_count,
             COALESCE(SUM(pp.declared_audience_size), 0) as total_reach
      FROM publisher_profiles pp
      JOIN users u ON u.id = pp.user_id
      WHERE u.status = 'active'
      GROUP BY UPPER(pp.country_code)
    `)
    .all() as Array<{ country_code: string; publisher_count: number; total_reach: number }>;

  const compRows = db
    .prepare('SELECT country_code, feexpay_supported, min_legal_age, restricted_sectors_json FROM countries_compliance')
    .all() as Array<{
      country_code: string;
      feexpay_supported: number;
      min_legal_age: number;
      restricted_sectors_json: string | null;
    }>;

  const map: Record<string, CountryAvailabilityItem> = {};
  for (const r of compRows) {
    const cc = String(r.country_code || '').toUpperCase();
    if (!cc) continue;
    let restrictedSectors: string[] = [];
    try {
      restrictedSectors = JSON.parse(String(r.restricted_sectors_json || '[]'));
    } catch {
      restrictedSectors = [];
    }
    map[cc] = {
      publishersCount: 0,
      totalReach: 0,
      feexpaySupported: Number(r.feexpay_supported || 0) === 1,
      minLegalAge: Number(r.min_legal_age || 18),
      restrictedSectors: Array.isArray(restrictedSectors) ? restrictedSectors : [],
    };
  }
  for (const p of pubRows) {
    const cc = String(p.country_code || '').toUpperCase();
    if (!cc) continue;
    const prev = map[cc];
    map[cc] = {
      publishersCount: Number(p.publisher_count || 0),
      totalReach: Number(p.total_reach || 0),
      feexpaySupported: prev?.feexpaySupported ?? false,
      minLegalAge: prev?.minLegalAge ?? 18,
      restrictedSectors: prev?.restrictedSectors ?? [],
    };
  }
  return map;
}

workspaceRouter.get('/reference/country-availability', async (req, res) => {
  try {
    await Promise.all([ensureDynamicConfigFreshFromSupabase(), ensureMarketplaceFreshFromSupabase()]);
    sendJsonWithEtag(req, res, {
      countryAvailability: getCountryAvailabilityMap(),
      dataPolicy: 'REAL_DATABASE_COUNTS_ONLY',
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture pays.' });
  }
});

workspaceRouter.get('/reference/language-availability', async (req, res) => {
  try {
    await ensureMarketplaceFreshFromSupabase();
    sendJsonWithEtag(req, res, {
      languageAvailability: getLanguageAvailabilityMap(),
      dataPolicy: 'REAL_DATABASE_COUNTS_ONLY',
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture langues.' });
  }
});

workspaceRouter.get('/reference/geo', async (req, res) => {
  try {
    await ensureReferenceAndGeoFreshFromSupabase();
    const db = getDb();
    const { countryCode } = req.query;
    const rows = countryCode
      ? db.prepare('SELECT * FROM geo_locations WHERE country_code = ? ORDER BY level, name').all(String(countryCode).toUpperCase())
      : db.prepare('SELECT * FROM geo_locations ORDER BY country_code, level, name').all();
    sendJsonWithEtag(req, res, { locations: rows });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture géographie.' });
  }
});

workspaceRouter.get('/reference/platform-summary', async (req, res) => {
  try {
    await Promise.all([
      ensureDynamicConfigFreshFromSupabase(),
      ensureMarketplaceFreshFromSupabase(),
      ensureOperationalTablesFreshFromSupabase('platform_summary', ['campaigns', 'tracking_events'], 30_000),
    ]);
    const db = getDb();
    const countriesCount = (db.prepare('SELECT COUNT(*) as cnt FROM countries_compliance').get() as { cnt: number }).cnt;
    const publishersCount = (db.prepare('SELECT COUNT(*) as cnt FROM publisher_profiles').get() as { cnt: number }).cnt;
    const activeCampaignsCount = (db.prepare("SELECT COUNT(*) as cnt FROM campaigns WHERE status = 'active'").get() as { cnt: number }).cnt;
    const validatedEventsCount = (db.prepare("SELECT COUNT(*) as cnt FROM tracking_events WHERE status = 'validated'").get() as { cnt: number }).cnt;

    sendJsonWithEtag(req, res, {
      countriesCount,
      publishersCount,
      activeCampaignsCount,
      validatedEventsCount,
      dataPolicy: 'REAL_DATABASE_COUNTS_ONLY',
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture résumé.' });
  }
});

workspaceRouter.get('/reference/simulator-benchmarks', async (req, res) => {
  try {
  await Promise.all([ensureDynamicConfigFreshFromSupabase(), ensureMarketplaceFreshFromSupabase()]);
  const db = getDb();
  const targetCountryRaw = req.query.country ? String(req.query.country).toUpperCase().trim().slice(0, 2) : '';
  const requestedBillingCountry = req.query.billingCountry
    ? String(req.query.billingCountry).toUpperCase().trim().slice(0, 2)
    : '';
  const requestedCurrency = req.query.currency ? String(req.query.currency).toUpperCase().trim() : '';
  const browserTz = req.query.tz ? String(req.query.tz).trim() : '';
  const browserLocale = req.query.locale ? String(req.query.locale).trim() : '';

  const geoTruth = await resolveGeoTruthBillingCountry({
    ipAddress: extractClientIp(req),
    headers: req.headers,
    browserTimezone: browserTz || null,
    browserLocale: browserLocale || null,
    skipExternalLookup: Boolean(req.query.skipExternal),
  });

  const billingCountry = requestedBillingCountry || geoTruth.billingCountryCode || detectCountryFromHeaders(req.headers) || 'BJ';
  const targetCountry = targetCountryRaw || billingCountry;

  const resolvedPricing = resolvePublicPricingSnapshot({
    countryCode: billingCountry,
    currencyOverride: requestedCurrency || undefined,
  });
  const targetMarketPricing = resolvePublicPricingSnapshot({
    countryCode: targetCountry,
  });
  const { list: currencyPoliciesList } = getCurrencyPricingPolicies();
  const fxInfo = getExchangeRateInfo(targetMarketPricing.currency, resolvedPricing.currency);
  const convertTargetRate = (v: number) =>
    targetMarketPricing.currency !== resolvedPricing.currency
      ? convertCurrencyMinor(v, targetMarketPricing.currency, resolvedPricing.currency, { allowDecimals: true })
      : v;

  const rules = db
    .prepare('SELECT country_code, channel_type, billing_model, min_rate_minor, recommended_rate_minor, max_rate_minor, currency FROM pricing_rules WHERE active = 1 ORDER BY country_code, channel_type')
    .all() as Array<{
      country_code: string;
      channel_type: string;
      billing_model: string;
      min_rate_minor: number;
      recommended_rate_minor: number;
      max_rate_minor: number;
      currency: string;
    }>;

  const channelStats = db
    .prepare(`
      SELECT
        channel_type,
        COUNT(DISTINCT publisher_id) as publisher_count,
        ROUND(AVG(declared_reach)) as avg_reach,
        SUM(declared_reach) as total_reach
      FROM publisher_channels
      WHERE active = 1
      GROUP BY channel_type
    `)
    .all() as Array<{
      channel_type: string;
      publisher_count: number;
      avg_reach: number;
      total_reach: number;
    }>;

  const billingModels = [
    {
      id: 'CPV',
      label: `CPV · Vue (dès ${resolvedPricing.formatted.minCpv})`,
      description: 'Vues documentées P3 & TikTok',
      unitLabel: 'vue documentée',
      defaultRate: convertTargetRate(targetMarketPricing.minCpvMinor),
    },
    {
      id: 'CPM',
      label: 'CPM · 1 000 Vues',
      description: `Plancher ${resolvedPricing.formatted.minCpm} / 1 000 vues`,
      unitLabel: '1 000 vues',
      defaultRate: convertTargetRate(targetMarketPricing.minCpmMinor),
    },
    {
      id: 'CPC',
      label: 'CPC · Clic qualifié',
      description: 'Clics filtrés anti-bot P4',
      unitLabel: 'clic qualifié',
      defaultRate: convertTargetRate(targetMarketPricing.minCpcMinor),
    },
    {
      id: 'CPL',
      label: 'CPL · Prospect',
      description: 'Formulaires & leads vérifiés',
      unitLabel: 'prospect vérifié',
      defaultRate: convertTargetRate(Math.round(targetMarketPricing.minCpcMinor * 8)),
    },
    {
      id: 'CPA',
      label: 'CPA · Vente',
      description: 'Paiement à l’achat confirmé',
      unitLabel: 'vente validée',
      defaultRate: convertTargetRate(Math.round(targetMarketPricing.minCpdMinor * 0.72)),
    },
    {
      id: 'FORFAIT',
      label: 'FORFAIT · Story',
      description: 'Diffusion 24h tarif fixe garanti',
      unitLabel: 'story / post',
      defaultRate: convertTargetRate(Math.round(targetMarketPricing.minCpdMinor * 4)),
    },
    {
      id: 'CPD',
      label: 'CPD · Par Jour',
      description: 'Journée complète vérifiée 24h',
      unitLabel: 'jour de diffusion',
      defaultRate: convertTargetRate(targetMarketPricing.minCpdMinor),
    },
  ];

  const countries = db
    .prepare('SELECT country_code, country_name, currency, feexpay_supported FROM countries_compliance ORDER BY country_name ASC')
    .all() as Array<{ country_code: string; country_name: string; currency: string; feexpay_supported: number }>;

  const settingsRows = db
    .prepare(`
      SELECT key, value FROM system_settings
      WHERE key IN (
        'promo_low_payout_limit_count',
        'payout_fee_bps',
        'fast_track_enabled',
        'fast_track_min_trust_score',
        'payout_late_sla_hours'
      )
    `)
    .all() as Array<{ key: string; value: string }>;
  const sm = Object.fromEntries(settingsRows.map((r) => [r.key, r.value]));
  const promoLimitCount = Math.max(0, Math.round(Number(sm.promo_low_payout_limit_count ?? 100)));
  const usedRow = db
    .prepare("SELECT COUNT(DISTINCT publisher_id) as cnt FROM payouts WHERE status IN ('requested', 'first_approved', 'processing', 'completed', 'paid')")
    .get() as { cnt: number };
  const pioneerSlotsUsed = Number(usedRow?.cnt || 0);

  const webSiteCounts = db
    .prepare(`
      SELECT
        COUNT(*) AS total_sites,
        SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_sites,
        SUM(CASE WHEN verification_status = 'verified' AND status = 'active' THEN 1 ELSE 0 END) AS verified_sites
      FROM websites
    `)
    .get() as { total_sites: number; active_sites: number; verified_sites: number } | undefined;

  const webPlacementCountRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM web_placements WHERE active = 1`)
    .get() as { cnt: number } | undefined;

  const webCampaignCountRow = db
    .prepare(`SELECT COUNT(*) AS cnt FROM web_campaigns WHERE status = 'active'`)
    .get() as { cnt: number } | undefined;

  const webEventAggRow = db
    .prepare(`
      SELECT
        SUM(CASE WHEN event_type IN ('web_ad_impression', 'web_ad_viewable_impression') AND quality_status != 'blocked' THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN event_type = 'web_ad_click' AND quality_status != 'blocked' THEN 1 ELSE 0 END) AS clicks
      FROM web_ad_events
    `)
    .get() as { impressions: number | null; clicks: number | null } | undefined;

  const totalWebImpressions = Number(webEventAggRow?.impressions || 0);
  const totalWebClicks = Number(webEventAggRow?.clicks || 0);
  const avgWebCtrPct = totalWebImpressions > 0 ? Number(((totalWebClicks / totalWebImpressions) * 100).toFixed(2)) : 0;

  const webMediaStats = {
    activeSitesCount: Number(webSiteCounts?.active_sites || 0),
    verifiedSitesCount: Number(webSiteCounts?.verified_sites || 0),
    activePlacementsCount: Number(webPlacementCountRow?.cnt || 0),
    activeWebCampaignsCount: Number(webCampaignCountRow?.cnt || 0),
    totalWebImpressions,
    totalWebClicks,
    avgWebCtrPct,
  };

  sendJsonWithEtag(req, res, {
    rules,
    channelStats,
    webMediaStats,
    billingModels,
    countries: countries.map((c) => ({
      countryCode: c.country_code,
      countryName: c.country_name,
      currency: c.currency,
      feexpaySupported: Number(c.feexpay_supported || 0) === 1,
    })),
    withdrawalPolicySummary: {
      promoLimitCount,
      pioneerSlotsUsed,
      pioneerSlotsRemaining: Math.max(0, promoLimitCount - pioneerSlotsUsed),
      promoMinMinor: resolvedPricing.promoMinPayoutMinor,
      standardMinMinor: resolvedPricing.standardMinPayoutMinor,
      payoutFeeBps: Math.max(0, Math.round(Number(sm.payout_fee_bps ?? 150))),
      fastTrackEnabled: (sm.fast_track_enabled ?? 'true') !== 'false',
      fastTrackMaxMinor: resolvedPricing.fastTrackMaxMinor,
      fastTrackMinTrustScore: Math.max(0, Math.round(Number(sm.fast_track_min_trust_score ?? 75))),
      slaHours: Math.max(1, Math.round(Number(sm.payout_late_sla_hours ?? 24))),
      batchWaves: ['10h00', '15h00', '20h00 UTC+1'],
      formattedPromoMin: resolvedPricing.formatted.promoMinPayout,
      formattedStandardMin: resolvedPricing.formatted.standardMinPayout,
      formattedFastTrackMax: resolvedPricing.formatted.fastTrackMax,
    },
    resolvedPricing,
    targetMarketPricing,
    fxMeta: {
      billingCountryCode: resolvedPricing.countryCode,
      billingCurrency: resolvedPricing.currency,
      targetCountryCode: targetCountry,
      targetMarketCurrency: targetMarketPricing.currency,
      converted: targetMarketPricing.currency !== resolvedPricing.currency,
      majorRate: fxInfo.majorRate,
      summaryText: fxInfo.summaryText,
    },
    currencyPolicies: currencyPoliciesList,
    currency: resolvedPricing.currency,
    youtubeConfig: getYouTubeAdminConfig(resolvedPricing.currency),
    countryAvailability: getCountryAvailabilityMap(),
    languageAvailability: getLanguageAvailabilityMap(),
    dataPolicy: 'REAL_ADMIN_PRICING_AND_NETWORK_STATS',
  });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur simulateur.' });
  }
});

workspaceRouter.get('/reference/youtube-config', async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const currency = req.query.currency ? String(req.query.currency).toUpperCase() : 'XOF';
    sendJsonWithEtag(req, res, {
      youtubeConfig: getYouTubeAdminConfig(currency),
      protectionRules: getYouTubeProtectionRules(),
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur configuration YouTube.' });
  }
});

workspaceRouter.get('/reference/channel-status', async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const db = getDb();
    const rows = db
      .prepare("SELECT key, value FROM system_settings WHERE key LIKE 'killswitch_%'")
      .all() as Array<{ key: string; value: string }>;
    const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));
    sendJsonWithEtag(req, res, {
      campaignsLaunchPaused: map.killswitch_campaigns_launch === 'true',
      feexpayPaused: map.killswitch_feexpay === 'true',
      payoutsPaused: map.killswitch_payouts === 'true',
      pausedChannels: {
        whatsapp_status: map.killswitch_whatsapp_status === 'true',
        whatsapp_channel: map.killswitch_whatsapp_channel === 'true',
        tiktok: map.killswitch_tiktok === 'true',
        youtube: map.killswitch_youtube === 'true',
        facebook: map.killswitch_facebook === 'true',
        instagram: map.killswitch_instagram === 'true',
        telegram: map.killswitch_telegram === 'true',
        web_partner: map.killswitch_web_partner === 'true',
      },
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur statut canaux.' });
  }
});

// Agency Multi-Client Center & Financial Configuration
workspaceRouter.get('/agency/overview', authenticateSession, requireRoles('agency', 'super_admin'), async (req: AuthRequest, res) => {
  try {
  await ensureOperationalTablesFreshFromSupabase(
    'agency_overview',
    ['organizations', 'organization_members', 'agency_clients', 'campaigns', 'reservations', 'wallets', 'agency_invoices'],
    15_000
  );
  const db = getDb();
  let orgs = db
    .prepare(`
      SELECT o.* FROM organizations o
      JOIN organization_members om ON om.organization_id = o.id
      WHERE om.user_id = ? AND om.status = 'active'
    `)
    .all(req.user!.id) as Array<Record<string, unknown>>;

  if (orgs.length === 0 && req.user!.role === 'agency') {
    const newOrgId = randomUUID();
    const now = new Date().toISOString();
    const u = db.prepare('SELECT full_name, country_code, phone FROM users WHERE id = ?').get(req.user!.id) as
      | { full_name: string; country_code: string; phone: string | null }
      | undefined;
    db.prepare(`
      INSERT INTO organizations (id, name, org_type, owner_user_id, country_code, legal_rep_name, default_currency, phone, client_fee_bps, verified, created_at)
      VALUES (?, ?, 'agency', ?, ?, ?, 'XOF', ?, 1000, 0, ?)
    `).run(newOrgId, `${u?.full_name || 'Agence'} Studio`, req.user!.id, u?.country_code || 'BJ', u?.full_name || null, u?.phone || null, now);
    db.prepare(`
      INSERT INTO organization_members (id, organization_id, user_id, member_role, client_scope_json, status, created_at)
      VALUES (?, ?, ?, 'owner', '[]', 'active', ?)
    `).run(randomUUID(), newOrgId, req.user!.id, now);
    orgs = db.prepare('SELECT * FROM organizations WHERE id = ?').all(newOrgId) as Array<Record<string, unknown>>;
    schedulePostgresTablesSync(['organizations', 'organization_members'], 250);
  }

  const primaryOrg = orgs[0];
  const defaultFeeBps = Number(primaryOrg?.client_fee_bps ?? 1000);
  const members = primaryOrg
    ? db
        .prepare(`
          SELECT om.*, u.full_name, u.email
          FROM organization_members om
          JOIN users u ON u.id = om.user_id
          WHERE om.organization_id = ?
        `)
        .all(String(primaryOrg.id))
    : [];

  const campaigns = db
    .prepare(`
      SELECT c.id, c.title, c.client_id, COALESCE(ac.name, c.client_name) as client_name,
             c.objective, c.billing_model, c.channel_type, c.country_code,
             c.budget_total_minor, c.budget_spent_minor, c.currency, c.status,
             c.moderation_status, c.moderation_note, c.creative_json, c.duration_days, c.created_at,
             (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'click' AND te.status = 'validated') as valid_clicks,
             (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'lead' AND te.status = 'validated') as valid_leads,
             (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'conversion' AND te.status = 'validated') as valid_conversions,
             COALESCE((SELECT SUM(r.reported_views) FROM reservations r WHERE r.campaign_id = c.id AND r.status IN ('accepted', 'published_declared', 'completed')), 0) as reported_views,
             COALESCE((SELECT SUM(r.verified_views) FROM reservations r WHERE r.campaign_id = c.id AND r.status IN ('accepted', 'published_declared', 'completed')), 0) + (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'impression' AND te.status = 'validated') as verified_views,
             MAX(
               COALESCE((SELECT SUM(CASE WHEN COALESCE(r.reported_views, 0) > 0 THEN r.reported_views ELSE COALESCE(pp.declared_audience_size, 0) END) FROM reservations r JOIN publisher_profiles pp ON pp.id = r.publisher_id WHERE r.campaign_id = c.id AND r.status IN ('published_declared', 'completed')), 0),
               (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'impression' AND te.status = 'validated')
             ) as estimated_views
      FROM campaigns c
      LEFT JOIN agency_clients ac ON ac.id = c.client_id
      WHERE c.advertiser_user_id = ?
      ORDER BY c.created_at DESC
    `)
    .all(req.user!.id) as Array<Record<string, unknown>>;

  const webCampaignRows = db
    .prepare(`
      SELECT wc.id, wc.campaign_id, wc.title, wc.objective, wc.billing_model, wc.currency,
             wc.budget_total_minor, wc.budget_spent_minor, wc.status, wc.created_at,
             wc.country_codes_json, wc.formats_json,
             COALESCE(wc.client_id, c.client_id) as client_id,
             COALESCE(ac.name, c.client_name) as client_name,
             (SELECT COUNT(*) FROM web_ad_events we WHERE we.web_campaign_id = wc.id AND we.event_type = 'web_ad_click' AND we.quality_status != 'blocked') as valid_clicks,
             (SELECT COUNT(*) FROM web_ad_events we WHERE we.web_campaign_id = wc.id AND we.event_type IN ('web_lead', 'web_signup') AND we.quality_status != 'blocked') as valid_leads,
             (SELECT COUNT(*) FROM web_ad_events we WHERE we.web_campaign_id = wc.id AND we.event_type IN ('web_purchase', 'web_conversion_validated') AND we.quality_status != 'blocked') as valid_conversions,
             (SELECT COUNT(*) FROM web_ad_events we WHERE we.web_campaign_id = wc.id AND we.event_type = 'web_ad_impression' AND we.quality_status != 'blocked') as verified_views
      FROM web_campaigns wc
      LEFT JOIN campaigns c ON c.id = wc.campaign_id
      LEFT JOIN agency_clients ac ON ac.id = COALESCE(wc.client_id, c.client_id)
      WHERE wc.advertiser_user_id = ?
         OR COALESCE(wc.client_id, c.client_id) IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
      ORDER BY wc.created_at DESC
    `)
    .all(req.user!.id, req.user!.id) as Array<Record<string, unknown>>;

  const clientRows = db
    .prepare(`
      SELECT * FROM agency_clients
      WHERE owner_user_id = ?
      ORDER BY created_at DESC
    `)
    .all(req.user!.id) as Array<Record<string, unknown>>;

  const clients = clientRows.map((cl) => {
    const cid = String(cl.id);
    const clientCurr = String(cl.currency || 'XOF');
    const linkedCampaigns = campaigns.filter(
      (c) => String(c.client_id || '') === cid || (!c.client_id && String(c.client_name || '').toLowerCase() === String(cl.name).toLowerCase())
    );
    const linkedWebCampaigns = webCampaignRows.filter(
      (wc) => String(wc.client_id || '') === cid || (!wc.client_id && String(wc.client_name || '').toLowerCase() === String(cl.name).toLowerCase())
    );
    const socialBudgetMinor = linkedCampaigns.reduce(
      (s, c) => s + convertCurrencyMinor(Number(c.budget_total_minor || 0), String(c.currency || clientCurr), clientCurr),
      0
    );
    const webBudgetMinor = linkedWebCampaigns.reduce(
      (s, wc) => s + convertCurrencyMinor(Number(wc.budget_total_minor || 0), String(wc.currency || clientCurr), clientCurr),
      0
    );
    const totalBudgetMinor = socialBudgetMinor + webBudgetMinor;
    const socialSpentMinor = linkedCampaigns.reduce(
      (s, c) => s + convertCurrencyMinor(Number(c.budget_spent_minor || 0), String(c.currency || clientCurr), clientCurr),
      0
    );
    const webSpentMinor = linkedWebCampaigns.reduce(
      (s, wc) => s + convertCurrencyMinor(Number(wc.budget_spent_minor || 0), String(wc.currency || clientCurr), clientCurr),
      0
    );
    const totalSpentMinor = socialSpentMinor + webSpentMinor;
    const effectiveFeeBps = cl.custom_fee_bps !== null && cl.custom_fee_bps !== undefined ? Number(cl.custom_fee_bps) : defaultFeeBps;
    const estimatedFeeMinor = Math.round((totalSpentMinor * effectiveFeeBps) / 10000);
    const validClicks =
      linkedCampaigns.reduce((s, c) => s + Number(c.valid_clicks || 0), 0) +
      linkedWebCampaigns.reduce((s, wc) => s + Number(wc.valid_clicks || 0), 0);
    const validLeads =
      linkedCampaigns.reduce((s, c) => s + Number(c.valid_leads || 0), 0) +
      linkedWebCampaigns.reduce((s, wc) => s + Number(wc.valid_leads || 0), 0);
    const validConversions =
      linkedCampaigns.reduce((s, c) => s + Number(c.valid_conversions || 0), 0) +
      linkedWebCampaigns.reduce((s, wc) => s + Number(wc.valid_conversions || 0), 0);
    const reportedViews = linkedCampaigns.reduce((s, c) => s + Number(c.reported_views || 0), 0);
    const verifiedViews =
      linkedCampaigns.reduce((s, c) => s + Number(c.verified_views || 0), 0) +
      linkedWebCampaigns.reduce((s, wc) => s + Number(wc.verified_views || 0), 0);
    const estimatedViews =
      linkedCampaigns.reduce((s, c) => s + Number(c.estimated_views || 0), 0) +
      linkedWebCampaigns.reduce((s, wc) => s + Number(wc.verified_views || 0), 0);

    const capMinor = Number(cl.budget_cap_minor || 0);
    const currentMonthPrefix = new Date().toISOString().slice(0, 7);
    const spentThisMonthMinor =
      linkedCampaigns
        .filter((c) => String(c.created_at || '').startsWith(currentMonthPrefix))
        .reduce((s, c) => s + convertCurrencyMinor(Number(c.budget_spent_minor || 0), String(c.currency || clientCurr), clientCurr), 0) +
      linkedWebCampaigns
        .filter((wc) => String(wc.created_at || '').startsWith(currentMonthPrefix))
        .reduce((s, wc) => s + convertCurrencyMinor(Number(wc.budget_spent_minor || 0), String(wc.currency || clientCurr), clientCurr), 0);
    const usagePercent = capMinor > 0 ? Math.min(100, Math.round((spentThisMonthMinor / capMinor) * 100)) : 0;
    const capAlertLevel = capMinor > 0 ? (usagePercent >= 100 ? 'cap_100' : usagePercent >= 80 ? 'warning_80' : 'ok') : 'ok';

    return {
      ...cl,
      share_active: Number(cl.share_active || 0) === 1,
      effectiveFeeBps,
      campaignsCount: linkedCampaigns.length + linkedWebCampaigns.length,
      webCampaignsCount: linkedWebCampaigns.length,
      totalBudgetMinor,
      totalSpentMinor,
      webSpentMinor,
      spentThisMonthMinor,
      usagePercent,
      capAlertLevel,
      estimatedFeeMinor,
      validClicks,
      validLeads,
      validConversions,
      reportedViews,
      verifiedViews,
      estimatedViews,
    };
  });

  const wallet = db
    .prepare("SELECT available_minor, reserved_minor, spent_minor, currency FROM wallets WHERE owner_type = 'advertiser' AND owner_id = ? ORDER BY available_minor DESC LIMIT 1")
    .get(req.user!.id) as { available_minor?: number; reserved_minor?: number; spent_minor?: number; currency?: string } | undefined;

  const agencyPrimaryCurrency = String(wallet?.currency || 'XOF');
  const totalManagedBudgetMinor =
    campaigns.reduce((s, c) => s + Number(c.budget_total_minor || 0), 0) +
    webCampaignRows.reduce(
      (s, wc) => s + convertCurrencyMinor(Number(wc.budget_total_minor || 0), String(wc.currency || agencyPrimaryCurrency), agencyPrimaryCurrency),
      0
    );
  const totalManagedSpentMinor =
    campaigns.reduce((s, c) => s + Number(c.budget_spent_minor || 0), 0) +
    webCampaignRows.reduce(
      (s, wc) => s + convertCurrencyMinor(Number(wc.budget_spent_minor || 0), String(wc.currency || agencyPrimaryCurrency), agencyPrimaryCurrency),
      0
    );
  const totalAgencyFeesEarnedMinor = Math.round((totalManagedSpentMinor * defaultFeeBps) / 10000);
  const invoices = db
    .prepare(`
      SELECT ai.*, ac.name as client_name
      FROM agency_invoices ai
      LEFT JOIN agency_clients ac ON ac.id = ai.client_id
      WHERE ai.agency_user_id = ?
      ORDER BY ai.issued_at DESC
      LIMIT 40
    `)
    .all(req.user!.id);

  const enrichedAgencyCampaigns = campaigns.map((c) => {
    const cg = getCampaignCollectiveGoalState(String(c.id));
    return {
      ...c,
      collectiveGoal: cg
        ? {
            isViewGoal: cg.isViewGoal,
            targetViews: cg.targetViews,
            totalVerifiedViews: cg.totalVerifiedViews,
            remainingViews: cg.remainingViews,
            progressPercent: cg.progressPercent,
            activePublishersCount: cg.totalParticipatingPublishers,
            engagedPublishersCount: cg.engagedPublishersCount,
            pendingSiblingsCount: cg.pendingSiblingsCount,
            solidarityHoldActive: cg.solidarityHoldActive,
            solidarityRatio: cg.solidarityRatio,
            graceHours: cg.graceHours,
            graceHoursRemaining: cg.graceHoursRemaining,
            gracePolicyLabel: cg.gracePolicyLabel,
            durationDays: cg.durationDays,
          }
        : null,
    };
  });

  res.json({
    organizations: orgs,
    members,
    clients,
    campaigns: enrichedAgencyCampaigns,
    webCampaigns: webCampaignRows,
    invoices,
    financialSummary: {
      defaultFeeBps,
      totalManagedBudgetMinor,
      totalManagedSpentMinor,
      totalAgencyFeesEarnedMinor,
      walletAvailableMinor: Number(wallet?.available_minor || 0),
      walletReservedMinor: Number(wallet?.reserved_minor || 0),
      currency: String(wallet?.currency || primaryOrg?.default_currency || 'XOF'),
    },
  });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement espace agence.' });
  }
});

// Agency Per-Client & Per-Spectator Real-Time Analytics (strictly scoped to agency clients/campaigns)
workspaceRouter.get('/agency/spectators-analytics', authenticateSession, requireRoles('agency', 'super_admin'), async (req: AuthRequest, res) => {
  await ensureOperationalTablesFreshFromSupabase('agency_spectators', ['campaigns', 'tracking_events', 'agency_clients'], 15_000);
  const { clientId, campaignId, publisherId, countryCode, status, windowMinutes } = req.query;
  const isAdmin = ADMIN_ROLES.includes(req.user!.role);
  const data = getAgencySpectatorsAnalytics({
    agencyUserId: req.user!.id,
    isAdmin,
    clientId: clientId ? String(clientId) : undefined,
    campaignId: campaignId ? String(campaignId) : undefined,
    publisherId: publisherId ? String(publisherId) : undefined,
    countryCode: countryCode ? String(countryCode) : undefined,
    status: status ? String(status) : undefined,
    windowMinutes: windowMinutes ? Number(windowMinutes) : undefined,
  });
  res.json(data);
});

// Agency Proforma & Grouped Monthly Invoices
workspaceRouter.get('/agency/invoices', authenticateSession, requireRoles('agency', 'super_admin'), async (req: AuthRequest, res) => {
  await ensureOperationalTablesFreshFromSupabase('agency_invoices', ['agency_invoices', 'agency_clients', 'organizations'], 15_000);
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT ai.*, ac.name as client_name, ac.company_name as client_company_name
      FROM agency_invoices ai
      LEFT JOIN agency_clients ac ON ac.id = ai.client_id
      WHERE ai.agency_user_id = ?
      ORDER BY ai.issued_at DESC
      LIMIT 50
    `)
    .all(req.user!.id);
  res.json({ invoices: rows });
});

workspaceRouter.post('/agency/invoices/generate', authenticateSession, requireRoles('agency', 'super_admin'), (req: AuthRequest, res) => {
  const { invoiceType, clientId, periodMonth, taxRatePercent, notes } = req.body ?? {};
  const type = invoiceType === 'monthly_grouped' ? 'monthly_grouped' : 'proforma';
  const month = typeof periodMonth === 'string' && /^\d{4}-\d{2}$/.test(periodMonth)
    ? periodMonth
    : new Date().toISOString().slice(0, 7);
  const db = getDb();

  const org = db
    .prepare(`
      SELECT o.id, o.name, o.client_fee_bps
      FROM organizations o
      JOIN organization_members om ON om.organization_id = o.id
      WHERE om.user_id = ? AND om.status = 'active'
      LIMIT 1
    `)
    .get(req.user!.id) as { id: string; name: string; client_fee_bps: number } | undefined;

  const defaultFeeBps = Number(org?.client_fee_bps ?? 1000);
  const targetClient = clientId
    ? (db
        .prepare('SELECT id, name, company_name, custom_fee_bps, currency FROM agency_clients WHERE id = ? AND owner_user_id = ?')
        .get(String(clientId), req.user!.id) as
        | { id: string; name: string; company_name: string | null; custom_fee_bps: number | null; currency: string }
        | undefined)
    : undefined;

  const campRows = targetClient
    ? (db
        .prepare(`
          SELECT id, title, client_id, billing_model, channel_type, budget_total_minor, budget_spent_minor, currency
          FROM campaigns
          WHERE advertiser_user_id = ? AND client_id = ? AND substr(created_at, 1, 7) = ?
        `)
        .all(req.user!.id, targetClient.id, month) as Array<Record<string, unknown>>)
    : (db
        .prepare(`
          SELECT c.id, c.title, c.client_id, COALESCE(ac.name, c.client_name, 'Direct') as client_label,
                 c.billing_model, c.channel_type, c.budget_total_minor, c.budget_spent_minor, c.currency
          FROM campaigns c
          LEFT JOIN agency_clients ac ON ac.id = c.client_id
          WHERE c.advertiser_user_id = ? AND substr(c.created_at, 1, 7) = ?
        `)
        .all(req.user!.id, month) as Array<Record<string, unknown>>);

  const webCampRows = targetClient
    ? (db
        .prepare(`
          SELECT wc.id, wc.title, COALESCE(wc.client_id, c.client_id) as client_id,
                 COALESCE(ac.name, c.client_name, ?) as client_label,
                 wc.billing_model, 'web_ads' as channel_type,
                 wc.budget_total_minor, wc.budget_spent_minor, wc.currency
          FROM web_campaigns wc
          LEFT JOIN campaigns c ON c.id = wc.campaign_id
          LEFT JOIN agency_clients ac ON ac.id = COALESCE(wc.client_id, c.client_id)
          WHERE (wc.advertiser_user_id = ? OR COALESCE(wc.client_id, c.client_id) = ?)
            AND COALESCE(wc.client_id, c.client_id) = ?
            AND substr(wc.created_at, 1, 7) = ?
        `)
        .all(targetClient.name, req.user!.id, targetClient.id, targetClient.id, month) as Array<Record<string, unknown>>)
    : (db
        .prepare(`
          SELECT wc.id, wc.title, COALESCE(wc.client_id, c.client_id) as client_id,
                 COALESCE(ac.name, c.client_name, 'Direct') as client_label,
                 wc.billing_model, 'web_ads' as channel_type, wc.budget_total_minor, wc.budget_spent_minor, wc.currency
          FROM web_campaigns wc
          LEFT JOIN campaigns c ON c.id = wc.campaign_id
          LEFT JOIN agency_clients ac ON ac.id = COALESCE(wc.client_id, c.client_id)
          WHERE (
            wc.advertiser_user_id = ?
            OR COALESCE(wc.client_id, c.client_id) IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
          )
            AND substr(wc.created_at, 1, 7) = ?
        `)
        .all(req.user!.id, req.user!.id, month) as Array<Record<string, unknown>>);

  const currency = targetClient?.currency || String(campRows[0]?.currency || webCampRows[0]?.currency || 'XOF');

  const lineItems = [...campRows, ...webCampRows].map((c) => {
    const rawBaseMinor =
      type === 'proforma'
        ? Math.max(Number(c.budget_total_minor || 0), Number(c.budget_spent_minor || 0))
        : Number(c.budget_spent_minor || 0);
    const amountMinor = convertCurrencyMinor(rawBaseMinor, String(c.currency || currency), currency);
    return {
      campaignId: String(c.id),
      title: String(c.title),
      clientName: String(c.client_label || targetClient?.name || 'Client'),
      billingModel: String(c.billing_model || 'CPC'),
      channelType: String(c.channel_type || 'whatsapp_status'),
      amountMinor,
    };
  });

  const subtotalMinor = lineItems.reduce((s, li) => s + li.amountMinor, 0);
  const appliedFeeBps = targetClient?.custom_fee_bps ?? defaultFeeBps;
  const agencyFeeMinor = Math.round((subtotalMinor * appliedFeeBps) / 10000);
  const safeTaxRate = Math.max(0, Math.min(30, Number(taxRatePercent || 0)));
  const taxMinor = Math.round(((subtotalMinor + agencyFeeMinor) * safeTaxRate) / 100);
  const totalMinor = subtotalMinor + agencyFeeMinor + taxMinor;

  const id = randomUUID();
  const now = new Date().toISOString();
  const dueAt = new Date(Date.now() + 15 * 24 * 60 * 60 * 1000).toISOString();
  const invoiceNumber = `WA-${type === 'proforma' ? 'PRF' : 'FAC'}-${month.replace('-', '')}-${randomBytes(2).toString('hex').toUpperCase()}`;

  db.prepare(`
    INSERT INTO agency_invoices (
      id, invoice_number, agency_user_id, organization_id, client_id, invoice_type, period_month,
      currency, subtotal_minor, agency_fee_minor, tax_minor, total_minor, line_items_json, status, notes, issued_at, due_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'issued', ?, ?, ?, ?)
  `).run(
    id,
    invoiceNumber,
    req.user!.id,
    org?.id || null,
    targetClient?.id || null,
    type,
    month,
    currency,
    subtotalMinor,
    agencyFeeMinor,
    taxMinor,
    totalMinor,
    JSON.stringify(lineItems),
    notes ? String(notes).trim() : null,
    now,
    dueAt,
    now
  );

  schedulePostgresTablesSync(['agency_invoices'], 300);

  res.status(201).json({
    id,
    invoiceNumber,
    invoiceType: type,
    periodMonth: month,
    currency,
    subtotalMinor,
    agencyFeeMinor,
    taxMinor,
    totalMinor,
    lineItems,
    issuedAt: now,
    dueAt,
  });
});

workspaceRouter.put('/agency/financial-settings', authenticateSession, requireRoles('agency', 'super_admin'), (req: AuthRequest, res) => {
  const { organizationId, clientFeeBps, billingAddress, phone } = req.body ?? {};
  const db = getDb();
  const orgMember = db
    .prepare("SELECT organization_id FROM organization_members WHERE organization_id = ? AND user_id = ? AND status = 'active'")
    .get(String(organizationId || ''), req.user!.id) as { organization_id: string } | undefined;
  if (!orgMember) {
    res.status(403).json({ error: 'Organisation introuvable ou accès refusé.' });
    return;
  }
  const safeFeeBps = Math.max(0, Math.min(5000, Math.round(Number(clientFeeBps ?? 1000))));
  db.prepare(`
    UPDATE organizations
    SET client_fee_bps = ?,
        billing_address = COALESCE(?, billing_address),
        phone = COALESCE(?, phone)
    WHERE id = ?
  `).run(safeFeeBps, billingAddress !== undefined ? String(billingAddress) : null, phone !== undefined ? String(phone) : null, orgMember.organization_id);

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'AGENCY_FINANCIAL_SETTINGS_UPDATED',
    targetType: 'organization',
    targetId: orgMember.organization_id,
    details: { clientFeeBps: safeFeeBps },
  });
  schedulePostgresTablesSync(['organizations', 'audit_logs'], 300);
  res.json({ updated: true, clientFeeBps: safeFeeBps });
});

workspaceRouter.get('/agency/clients', authenticateSession, requireRoles('agency', 'super_admin'), async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('agency_clients', ['agency_clients', 'organizations'], 15_000);
    const db = getDb();
    const rows = db.prepare(`
      SELECT ac.id, ac.name, ac.company_name, ac.country_code, ac.currency, ac.billing_mode,
             ac.budget_cap_minor, ac.custom_fee_bps, ac.share_token, ac.share_active, ac.status,
             COALESCE(o.client_fee_bps, 1000) as default_fee_bps
      FROM agency_clients ac
      LEFT JOIN organizations o ON o.id = ac.organization_id
      WHERE ac.owner_user_id = ?
      ORDER BY ac.name ASC
    `).all(req.user!.id);
    res.json({ clients: rows });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture clients agence.' });
  }
});

workspaceRouter.post('/agency/clients', authenticateSession, requireRoles('agency', 'super_admin'), (req: AuthRequest, res) => {
  const {
    organizationId,
    name,
    companyName,
    contactName,
    email,
    phone,
    whatsappNumber,
    countryCode,
    city,
    sector,
    billingMode,
    budgetCapMinor,
    customFeeBps,
    currency,
    notes,
  } = req.body ?? {};

  if (!name || String(name).trim().length < 2) {
    res.status(400).json({ error: 'Le nom du client est requis (min. 2 caractères).' });
    return;
  }
  const db = getDb();
  const id = randomUUID();
  const shareToken = randomBytes(18).toString('hex');
  const now = new Date().toISOString();

  let resolvedOrgId: string | null = organizationId ? String(organizationId) : null;
  if (!resolvedOrgId) {
    const firstOrg = db
      .prepare("SELECT organization_id FROM organization_members WHERE user_id = ? AND status = 'active' LIMIT 1")
      .get(req.user!.id) as { organization_id: string } | undefined;
    resolvedOrgId = firstOrg?.organization_id || null;
  }

  db.prepare(`
    INSERT INTO agency_clients (
      id, organization_id, owner_user_id, name, company_name, contact_name, email, phone, whatsapp_number,
      country_code, city, sector, billing_mode, budget_cap_minor, custom_fee_bps, currency,
      share_token, share_active, notes, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 'active', ?, ?)
  `).run(
    id,
    resolvedOrgId,
    req.user!.id,
    String(name).trim(),
    companyName ? String(companyName).trim() : null,
    contactName ? String(contactName).trim() : null,
    email ? String(email).trim() : null,
    phone ? String(phone).trim() : null,
    whatsappNumber ? String(whatsappNumber).trim() : null,
    String(countryCode || 'BJ').toUpperCase(),
    city ? String(city).trim() : null,
    sector ? String(sector).trim() : null,
    ['agency_wallet', 'client_direct', 'retainer'].includes(String(billingMode)) ? String(billingMode) : 'agency_wallet',
    Math.max(0, Math.round(Number(budgetCapMinor || 0))),
    customFeeBps !== undefined && customFeeBps !== null && String(customFeeBps) !== ''
      ? Math.max(0, Math.min(5000, Math.round(Number(customFeeBps))))
      : null,
    String(currency || 'XOF').toUpperCase(),
    shareToken,
    notes ? String(notes).trim() : null,
    now,
    now
  );

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'AGENCY_CLIENT_CREATED',
    targetType: 'agency_client',
    targetId: id,
    details: { name, billingMode, budgetCapMinor },
  });

  schedulePostgresTablesSync(['agency_clients', 'audit_logs'], 300);
  res.status(201).json({ id, shareToken, created: true });
});

workspaceRouter.put('/agency/clients/:id', authenticateSession, requireRoles('agency', 'super_admin'), (req: AuthRequest, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT id, owner_user_id FROM agency_clients WHERE id = ?').get(req.params.id) as
    | { id: string; owner_user_id: string }
    | undefined;
  if (!existing || (existing.owner_user_id !== req.user!.id && !ADMIN_ROLES.includes(req.user!.role))) {
    res.status(404).json({ error: 'Client introuvable ou accès refusé.' });
    return;
  }

  const b = req.body ?? {};
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE agency_clients
    SET name = COALESCE(?, name),
        company_name = ?,
        contact_name = ?,
        email = ?,
        phone = ?,
        whatsapp_number = ?,
        country_code = COALESCE(?, country_code),
        city = ?,
        sector = ?,
        billing_mode = COALESCE(?, billing_mode),
        budget_cap_minor = COALESCE(?, budget_cap_minor),
        custom_fee_bps = ?,
        currency = COALESCE(?, currency),
        share_active = COALESCE(?, share_active),
        notes = ?,
        status = COALESCE(?, status),
        updated_at = ?
    WHERE id = ?
  `).run(
    b.name ? String(b.name).trim() : null,
    b.companyName !== undefined ? (b.companyName ? String(b.companyName).trim() : null) : null,
    b.contactName !== undefined ? (b.contactName ? String(b.contactName).trim() : null) : null,
    b.email !== undefined ? (b.email ? String(b.email).trim() : null) : null,
    b.phone !== undefined ? (b.phone ? String(b.phone).trim() : null) : null,
    b.whatsappNumber !== undefined ? (b.whatsappNumber ? String(b.whatsappNumber).trim() : null) : null,
    b.countryCode ? String(b.countryCode).toUpperCase() : null,
    b.city !== undefined ? (b.city ? String(b.city).trim() : null) : null,
    b.sector !== undefined ? (b.sector ? String(b.sector).trim() : null) : null,
    b.billingMode && ['agency_wallet', 'client_direct', 'retainer'].includes(String(b.billingMode)) ? String(b.billingMode) : null,
    b.budgetCapMinor !== undefined ? Math.max(0, Math.round(Number(b.budgetCapMinor))) : null,
    b.customFeeBps !== undefined && b.customFeeBps !== null && String(b.customFeeBps) !== ''
      ? Math.max(0, Math.min(5000, Math.round(Number(b.customFeeBps))))
      : null,
    b.currency ? String(b.currency).toUpperCase() : null,
    b.shareActive !== undefined ? (b.shareActive ? 1 : 0) : null,
    b.notes !== undefined ? (b.notes ? String(b.notes).trim() : null) : null,
    b.status ? String(b.status) : null,
    now,
    existing.id
  );

  schedulePostgresTablesSync(['agency_clients'], 300);
  res.json({ updated: true });
});

workspaceRouter.post('/agency/clients/:id/rotate-token', authenticateSession, requireRoles('agency', 'super_admin'), (req: AuthRequest, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT id, owner_user_id FROM agency_clients WHERE id = ?').get(req.params.id) as
    | { id: string; owner_user_id: string }
    | undefined;
  if (!existing || (existing.owner_user_id !== req.user!.id && !ADMIN_ROLES.includes(req.user!.role))) {
    res.status(404).json({ error: 'Client introuvable ou accès refusé.' });
    return;
  }
  const newToken = randomBytes(18).toString('hex');
  db.prepare('UPDATE agency_clients SET share_token = ?, updated_at = ? WHERE id = ?').run(
    newToken,
    new Date().toISOString(),
    existing.id
  );
  schedulePostgresTablesSync(['agency_clients'], 300);
  res.json({ shareToken: newToken });
});

workspaceRouter.delete('/agency/clients/:id', authenticateSession, requireRoles('agency', 'super_admin'), async (req: AuthRequest, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT id, owner_user_id FROM agency_clients WHERE id = ?').get(req.params.id) as
    | { id: string; owner_user_id: string }
    | undefined;
  if (!existing || (existing.owner_user_id !== req.user!.id && !ADMIN_ROLES.includes(req.user!.role))) {
    res.status(404).json({ error: 'Client introuvable ou accès refusé.' });
    return;
  }
  db.prepare('UPDATE campaigns SET client_id = NULL WHERE client_id = ?').run(existing.id);
  db.prepare('UPDATE businesses SET client_id = NULL WHERE client_id = ?').run(existing.id);
  db.prepare('UPDATE web_campaigns SET client_id = NULL WHERE client_id = ?').run(existing.id);
  db.prepare('UPDATE agency_invoices SET client_id = NULL WHERE client_id = ?').run(existing.id);
  db.prepare('UPDATE tiktok_connected_accounts SET authorized_client_id = NULL WHERE authorized_client_id = ?').run(
    existing.id
  );
  db.prepare('DELETE FROM agency_clients WHERE id = ?').run(existing.id);
  await deleteRemotePostgresRow('agency_clients', existing.id);
  schedulePostgresTablesSync(
    ['campaigns', 'businesses', 'web_campaigns', 'agency_invoices', 'tiktok_connected_accounts'],
    300
  );
  res.json({ deleted: true });
});

// Public Read-Only Client Live Tracking Portal (No auth required, strictly scoped & anonymized)
workspaceRouter.get('/public/client-report/:shareToken', async (req, res) => {
  try {
  await ensureOperationalTablesFreshFromSupabase(
    'client_report',
    ['agency_clients', 'organizations', 'campaigns', 'reservations', 'web_campaigns', 'web_ad_events'],
    15_000
  );
  const token = String(req.params.shareToken || '').trim();
  if (!token || token.length < 16) {
    res.status(404).json({ error: 'Lien de suivi client invalide.' });
    return;
  }
  const db = getDb();
  const client = db
    .prepare(`
      SELECT ac.id, ac.name, ac.company_name, ac.country_code, ac.city, ac.sector, ac.currency,
             ac.budget_cap_minor, ac.billing_mode, ac.share_active, ac.status, ac.updated_at,
             o.name as agency_name, o.avatar_url as agency_logo_url
      FROM agency_clients ac
      LEFT JOIN organizations o ON o.id = ac.organization_id
      WHERE ac.share_token = ?
    `)
    .get(token) as Record<string, unknown> | undefined;

  if (!client || Number(client.share_active) !== 1 || String(client.status) !== 'active') {
    res.status(404).json({ error: 'Ce lien de suivi client est désactivé ou expiré.' });
    return;
  }

  const socialCampaigns = db
    .prepare(`
      SELECT c.id, c.title, c.objective, c.billing_model, c.channel_type, c.country_code,
             c.currency, c.budget_total_minor, c.budget_spent_minor, c.status, c.duration_days, c.start_date, c.end_date,
             (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'click' AND te.status = 'validated') as valid_clicks,
             (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'lead' AND te.status = 'validated') as valid_leads,
             (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'conversion' AND te.status = 'validated') as valid_conversions,
             COALESCE((SELECT SUM(r.reported_views) FROM reservations r WHERE r.campaign_id = c.id AND r.status IN ('accepted', 'published_declared', 'completed')), 0) as reported_views,
             COALESCE((SELECT SUM(r.verified_views) FROM reservations r WHERE r.campaign_id = c.id AND r.status IN ('accepted', 'published_declared', 'completed')), 0) + (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'impression' AND te.status = 'validated') as verified_views,
             MAX(
               COALESCE((SELECT SUM(CASE WHEN COALESCE(r.reported_views, 0) > 0 THEN r.reported_views ELSE COALESCE(pp.declared_audience_size, 0) END) FROM reservations r JOIN publisher_profiles pp ON pp.id = r.publisher_id WHERE r.campaign_id = c.id AND r.status IN ('published_declared', 'completed')), 0),
               (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'impression' AND te.status = 'validated')
             ) as estimated_views
      FROM campaigns c
      WHERE c.client_id = ?
         OR (c.client_id IS NULL AND LOWER(COALESCE(c.client_name, '')) = LOWER(?))
      ORDER BY c.created_at DESC
    `)
    .all(String(client.id), String(client.name)) as Array<Record<string, unknown>>;

  const webCampaignsRaw = db
    .prepare(`
      SELECT wc.id, wc.title, wc.objective, wc.billing_model, 'web_ads' as channel_type,
             wc.country_codes_json, wc.currency, wc.budget_total_minor, wc.budget_spent_minor,
             wc.status, wc.starts_at as start_date, wc.ends_at as end_date, wc.created_at,
             (SELECT COUNT(*) FROM web_ad_events we WHERE we.web_campaign_id = wc.id AND we.event_type = 'web_ad_click' AND we.quality_status != 'blocked') as valid_clicks,
             (SELECT COUNT(*) FROM web_ad_events we WHERE we.web_campaign_id = wc.id AND we.event_type IN ('web_lead', 'web_signup') AND we.quality_status != 'blocked') as valid_leads,
             (SELECT COUNT(*) FROM web_ad_events we WHERE we.web_campaign_id = wc.id AND we.event_type IN ('web_purchase', 'web_conversion_validated') AND we.quality_status != 'blocked') as valid_conversions,
             0 as reported_views,
             (SELECT COUNT(*) FROM web_ad_events we WHERE we.web_campaign_id = wc.id AND we.event_type = 'web_ad_impression' AND we.quality_status != 'blocked') as verified_views,
             (SELECT COUNT(*) FROM web_ad_events we WHERE we.web_campaign_id = wc.id AND we.event_type = 'web_ad_impression' AND we.quality_status != 'blocked') as estimated_views
      FROM web_campaigns wc
      LEFT JOIN campaigns c ON c.id = wc.campaign_id
      WHERE wc.client_id = ?
         OR c.client_id = ?
         OR (c.client_id IS NULL AND LOWER(COALESCE(c.client_name, '')) = LOWER(?))
      ORDER BY wc.created_at DESC
    `)
    .all(String(client.id), String(client.id), String(client.name)) as Array<Record<string, unknown>>;

  const webCampaigns = webCampaignsRaw.map((wc): Record<string, unknown> => {
    let primaryCountry = String(client.country_code || 'BJ');
    try {
      const parsed = JSON.parse(String(wc.country_codes_json || '[]'));
      if (Array.isArray(parsed) && parsed.length > 0 && parsed[0]) {
        primaryCountry = String(parsed[0]).toUpperCase();
      }
    } catch {
      // keep default
    }
    const startMs = wc.start_date ? new Date(String(wc.start_date)).getTime() : NaN;
    const endMs = wc.end_date ? new Date(String(wc.end_date)).getTime() : NaN;
    const durationDays =
      Number.isFinite(startMs) && Number.isFinite(endMs) && endMs > startMs
        ? Math.max(1, Math.round((endMs - startMs) / (24 * 3600 * 1000)))
        : 7;
    return {
      ...wc,
      country_code: primaryCountry,
      duration_days: durationDays,
    };
  });

  const campaigns = [...socialCampaigns, ...webCampaigns];

  const socialCampaignIds = socialCampaigns.map((c) => String(c.id));
  const webCampaignIds = webCampaigns.map((wc) => String(wc.id));
  let events: Array<Record<string, unknown>> = [];
  let blockedEventsCount = 0;
  if (socialCampaignIds.length > 0) {
    const placeholders = socialCampaignIds.map(() => '?').join(',');
    const socialEvents = db
      .prepare(`
        SELECT te.id, te.campaign_id, te.event_type, te.status, te.ip_hash, te.continent, te.country_code,
               te.city, te.district, te.device_type, te.os_name, te.browser_name, te.connection_type,
               te.traffic_source, te.created_at,
               c.title as campaign_title
        FROM tracking_events te
        JOIN campaigns c ON c.id = te.campaign_id
        WHERE te.campaign_id IN (${placeholders}) AND te.status = 'validated'
        ORDER BY te.created_at DESC
        LIMIT 200
      `)
      .all(...socialCampaignIds) as Array<Record<string, unknown>>;
    events.push(...socialEvents);
    const blockedRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM tracking_events WHERE campaign_id IN (${placeholders}) AND (status = 'rejected' OR is_bot_flagged = 1)`)
      .get(...socialCampaignIds) as { cnt: number };
    blockedEventsCount += Number(blockedRow?.cnt || 0);
  }

  if (webCampaignIds.length > 0) {
    const webPlaceholders = webCampaignIds.map(() => '?').join(',');
    const webEvents = db
      .prepare(`
        SELECT we.id, we.web_campaign_id as campaign_id, we.event_type, we.quality_status as status,
               we.ip_hash, we.continent, we.country_code, we.city, we.district,
               we.device_type, we.os_name, we.browser_name, we.connection_type,
               'web_ads' as traffic_source, we.created_at,
               wc.title as campaign_title
        FROM web_ad_events we
        JOIN web_campaigns wc ON wc.id = we.web_campaign_id
        WHERE we.web_campaign_id IN (${webPlaceholders})
          AND we.quality_status != 'blocked'
          AND we.is_preview = 0
        ORDER BY we.created_at DESC
        LIMIT 200
      `)
      .all(...webCampaignIds) as Array<Record<string, unknown>>;
    events.push(...webEvents);
    const webBlockedRow = db
      .prepare(`SELECT COUNT(*) as cnt FROM web_ad_events WHERE web_campaign_id IN (${webPlaceholders}) AND quality_status = 'blocked' AND is_preview = 0`)
      .get(...webCampaignIds) as { cnt: number };
    blockedEventsCount += Number(webBlockedRow?.cnt || 0);
  }

  events.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  events = events.slice(0, 200);

  const byCountry = new Map<string, number>();
  const byCity = new Map<string, number>();
  const byDistrict = new Map<string, number>();
  const byDevice = new Map<string, number>();
  const bySource = new Map<string, number>();

  const enrichedEvents = events.map((ev) => {
    const cc = String(ev.country_code || 'BJ').toUpperCase();
    const cname = WORLD_COUNTRY_META[cc]?.countryName || cc;
    byCountry.set(`${cname} (${cc})`, (byCountry.get(`${cname} (${cc})`) || 0) + 1);
    const ct = String(ev.city || WORLD_COUNTRY_META[cc]?.defaultCity || 'Non précisée');
    byCity.set(`${ct}, ${cc}`, (byCity.get(`${ct}, ${cc}`) || 0) + 1);
    if (ev.district) {
      const dst = `${String(ev.district)} (${ct})`;
      byDistrict.set(dst, (byDistrict.get(dst) || 0) + 1);
    }
    const dv = String(ev.device_type || 'mobile');
    byDevice.set(dv, (byDevice.get(dv) || 0) + 1);
    const sr = String(ev.traffic_source || 'whatsapp_status');
    bySource.set(sr, (bySource.get(sr) || 0) + 1);
    const ipHash = ev.ip_hash ? String(ev.ip_hash) : '';
    return {
      ...ev,
      subscriber_ref: ipHash ? `SUB-${ipHash.slice(0, 10)}` : `SUB-${String(ev.id).slice(0, 8)}`,
    };
  });

  const toTop = (m: Map<string, number>) =>
    Array.from(m.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

  // Client-scoped Express Checkout sales, receipts & stock status (masked buyer contacts)
  const clientBizRows = db
    .prepare('SELECT id FROM businesses WHERE client_id = ?')
    .all(String(client.id)) as Array<{ id: string }>;
  const clientBizIds = clientBizRows.map((b) => String(b.id));
  let expressConfirmedOrders = 0;
  let expressPendingOrders = 0;
  let expressConfirmedRevenueMinor = 0;
  let expressOutOfStockCount = 0;
  let expressWaitlistCount = 0;
  let expressRecentOrders: Array<{
    verificationCode: string;
    productTitle: string;
    quantity: number;
    amountMinor: number;
    currency: string;
    status: string;
    receiptUrl: string;
    createdAt: string;
  }> = [];

  if (clientBizIds.length > 0 || socialCampaignIds.length > 0) {
    const bizCond = clientBizIds.length > 0 ? `o.business_id IN (${clientBizIds.map(() => '?').join(',')})` : '0 = 1';
    const campCond = socialCampaignIds.length > 0 ? `o.source_campaign_id IN (${socialCampaignIds.map(() => '?').join(',')})` : '0 = 1';
    const ordRows = db
      .prepare(`
        SELECT o.verification_code, o.quantity, o.declared_amount_minor, o.currency, o.status, o.created_at,
               COALESCE(p.title, 'Produit') AS product_title
        FROM business_orders o
        LEFT JOIN business_products p ON p.id = o.product_id
        WHERE ${bizCond} OR ${campCond}
        ORDER BY o.created_at DESC
        LIMIT 50
      `)
      .all(...clientBizIds, ...socialCampaignIds) as Array<Record<string, unknown>>;

    for (const r of ordRows) {
      const st = String(r.status || '');
      if (st === 'confirmed_sale') {
        expressConfirmedOrders += 1;
        expressConfirmedRevenueMinor += Number(r.declared_amount_minor || 0);
      } else if (st !== 'cancelled') {
        expressPendingOrders += 1;
      }
    }
    expressRecentOrders = ordRows.slice(0, 12).map((r) => {
      const vc = String(r.verification_code || '');
      return {
        verificationCode: vc,
        productTitle: String(r.product_title || 'Produit'),
        quantity: Math.max(1, Number(r.quantity || 1)),
        amountMinor: Math.max(0, Number(r.declared_amount_minor || 0)),
        currency: String(r.currency || client.currency || 'XOF'),
        status: String(r.status || 'whatsapp_initiated'),
        receiptUrl: /^WA-[A-Z0-9]{4,10}$/.test(vc.toUpperCase()) ? `/c/${vc.toUpperCase()}` : '',
        createdAt: String(r.created_at || ''),
      };
    });

    if (clientBizIds.length > 0) {
      const prodRows = db
        .prepare(`
          SELECT track_stock, stock_qty, express_config_json
          FROM business_products
          WHERE business_id IN (${clientBizIds.map(() => '?').join(',')})
        `)
        .all(...clientBizIds) as Array<Record<string, unknown>>;
      for (const p of prodRows) {
        if (Number(p.track_stock || 0) === 1 && p.stock_qty != null && Number(p.stock_qty) <= 0) {
          expressOutOfStockCount += 1;
        }
        try {
          const parsed = JSON.parse(String(p.express_config_json || '{}'));
          if (parsed && Array.isArray(parsed.restockWaitlist)) {
            expressWaitlistCount += parsed.restockWaitlist.length;
          }
        } catch {
          // ignore malformed config
        }
      }
    }
  }

  sendJsonWithEtag(req, res, {
    client: {
      name: String(client.name),
      companyName: client.company_name ? String(client.company_name) : null,
      agencyName: client.agency_name ? String(client.agency_name) : 'Agence partenaire WhatsAds',
      agencyLogoUrl: client.agency_logo_url ? String(client.agency_logo_url) : null,
      countryCode: String(client.country_code || 'BJ'),
      city: client.city ? String(client.city) : null,
      sector: client.sector ? String(client.sector) : null,
      currency: String(client.currency || 'XOF'),
      budgetCapMinor: Number(client.budget_cap_minor || 0),
      billingMode: String(client.billing_mode || 'agency_wallet'),
    },
    summary: {
      campaignsCount: campaigns.length,
      totalBudgetMinor: campaigns.reduce((s, c) => s + Number(c.budget_total_minor || 0), 0),
      totalSpentMinor: campaigns.reduce((s, c) => s + Number(c.budget_spent_minor || 0), 0),
      validClicks: campaigns.reduce((s, c) => s + Number(c.valid_clicks || 0), 0),
      validLeads: campaigns.reduce((s, c) => s + Number(c.valid_leads || 0), 0),
      validConversions: campaigns.reduce((s, c) => s + Number(c.valid_conversions || 0), 0),
      reportedViews: campaigns.reduce((s, c) => s + Number(c.reported_views || 0), 0),
      verifiedViews: campaigns.reduce((s, c) => s + Number(c.verified_views || 0), 0),
      estimatedViews: campaigns.reduce((s, c) => s + Number(c.estimated_views || 0), 0),
      blockedEvents: blockedEventsCount,
    },
    expressCommerce: {
      confirmedOrders: expressConfirmedOrders,
      pendingOrders: expressPendingOrders,
      confirmedRevenueMinor: expressConfirmedRevenueMinor,
      outOfStockCount: expressOutOfStockCount,
      waitlistCount: expressWaitlistCount,
      currency: String(client.currency || 'XOF'),
      recentOrders: expressRecentOrders,
    },
    campaigns,
    geoAndTech: {
      byCountry: toTop(byCountry),
      byCity: toTop(byCity),
      byDistrict: toTop(byDistrict),
      byDevice: toTop(byDevice),
      bySource: toTop(bySource),
      recentEvents: enrichedEvents.slice(0, 60),
    },
    generatedAt: new Date().toISOString(),
  });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement rapport client.' });
  }
});

workspaceRouter.post('/agency/members', authenticateSession, requireRoles('agency'), (req: AuthRequest, res) => {
  const { organizationId, email, memberRole, clientScope } = req.body ?? {};
  const db = getDb();
  const ownerCheck = db
    .prepare("SELECT id FROM organization_members WHERE organization_id = ? AND user_id = ? AND member_role = 'owner'")
    .get(String(organizationId || ''), req.user!.id);
  if (!ownerCheck) {
    res.status(403).json({ error: 'Seul le propriétaire de l’agence peut gérer les collaborateurs.' });
    return;
  }

  const targetUser = db.prepare('SELECT id FROM users WHERE email = ?').get(String(email || '').toLowerCase().trim()) as
    | { id: string }
    | undefined;
  if (!targetUser) {
    res.status(404).json({ error: 'Aucun utilisateur WhatsAds trouvé avec cet email.' });
    return;
  }

  db.prepare(`
    INSERT OR REPLACE INTO organization_members (id, organization_id, user_id, member_role, client_scope_json, status, created_at)
    VALUES (?, ?, ?, ?, ?, 'active', ?)
  `).run(
    randomUUID(),
    String(organizationId),
    targetUser.id,
    String(memberRole || 'media_buyer'),
    JSON.stringify(Array.isArray(clientScope) ? clientScope : []),
    new Date().toISOString()
  );
  schedulePostgresTablesSync(['organization_members'], 300);
  res.status(201).json({ added: true });
});

// Notifications (Zero Firebase)
workspaceRouter.get('/notifications', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('notifications', ['notifications', 'notification_preferences'], 10_000);
    const db = getDb();
    const items = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(req.user!.id) as Array<{ read_at: string | null }>;
    const prefsRow = db
      .prepare('SELECT in_app, email, sms, web_push, marketing, updated_at FROM notification_preferences WHERE user_id = ?')
      .get(req.user!.id) as
      | { in_app: number; email: number; sms: number; web_push: number; marketing: number; updated_at?: string }
      | undefined;
    const preferences = prefsRow ?? {
      in_app: 1,
      email: 1,
      sms: 0,
      web_push: 1,
      marketing: 0,
    };
    const unreadCount = items.filter((i) => !i.read_at).length;
    res.json({ notifications: items, unreadCount, preferences });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture notifications.' });
  }
});

workspaceRouter.post('/notifications/read-all', authenticateSession, (req: AuthRequest, res) => {
  const db = getDb();
  const now = new Date().toISOString();
  const info = db
    .prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL')
    .run(now, req.user!.id);
  schedulePostgresTablesSync(['notifications'], 300);
  res.json({ updated: true, readCount: Number(info.changes || 0) });
});

workspaceRouter.post('/notifications/:id/read', authenticateSession, (req: AuthRequest, res) => {
  const db = getDb();
  db.prepare('UPDATE notifications SET read_at = ? WHERE id = ? AND user_id = ?').run(
    new Date().toISOString(),
    req.params.id,
    req.user!.id
  );
  schedulePostgresTablesSync(['notifications'], 300);
  res.json({ read: true });
});

workspaceRouter.put('/notifications/preferences', authenticateSession, (req: AuthRequest, res) => {
  const { inApp, email, sms, webPush, marketing } = req.body ?? {};
  const db = getDb();
  db.prepare(`
    INSERT INTO notification_preferences (user_id, in_app, email, sms, web_push, marketing, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      in_app = excluded.in_app,
      email = excluded.email,
      sms = excluded.sms,
      web_push = excluded.web_push,
      marketing = excluded.marketing,
      updated_at = excluded.updated_at
  `).run(
    req.user!.id,
    inApp !== false ? 1 : 0,
    email !== false ? 1 : 0,
    sms ? 1 : 0,
    webPush !== false ? 1 : 0,
    marketing ? 1 : 0,
    new Date().toISOString()
  );
  schedulePostgresTablesSync(['notification_preferences'], 300);
  res.json({ updated: true });
});

// Web Push VAPID public key & browser subscription endpoints
workspaceRouter.get('/notifications/push/vapid-key', authenticateSession, (req: AuthRequest, res) => {
  const status = getUserPushSubscriptionStatus(req.user!.id);
  res.json(status);
});

workspaceRouter.post('/notifications/push/subscribe', authenticateSession, (req: AuthRequest, res) => {
  const subscription = req.body?.subscription ?? req.body;
  const endpoint = String(subscription?.endpoint || '').trim();
  const p256dh = String(subscription?.keys?.p256dh || '').trim();
  const authSecret = String(subscription?.keys?.auth || '').trim();
  if (!endpoint || !p256dh || !authSecret) {
    res.status(400).json({ error: 'Souscription Web Push VAPID invalide.' });
    return;
  }
  getOrProvisionVapidKeys();
  const saved = savePushSubscription({
    userId: req.user!.id,
    endpoint,
    p256dh,
    authSecret,
    userAgent: req.headers['user-agent']?.slice(0, 180) || null,
  });
  schedulePostgresTablesSync(['push_subscriptions'], 300);
  res.status(201).json({ subscribed: true, ...saved });
});

workspaceRouter.delete('/notifications/push/subscribe', authenticateSession, (req: AuthRequest, res) => {
  const endpoint = req.body?.endpoint ? String(req.body.endpoint) : null;
  const removed = removePushSubscription(req.user!.id, endpoint);
  schedulePostgresTablesSync(['push_subscriptions'], 300);
  res.json({ unsubscribed: true, removed });
});

// Support Tickets
workspaceRouter.get('/support/tickets', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('support_tickets', ['support_tickets'], 15_000);
    const db = getDb();
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    const rows = isAdmin
      ? db.prepare('SELECT * FROM support_tickets ORDER BY created_at DESC LIMIT 100').all()
      : db.prepare('SELECT * FROM support_tickets WHERE user_id = ? ORDER BY created_at DESC').all(req.user!.id);
    res.json({ tickets: rows });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture tickets.' });
  }
});

workspaceRouter.post('/support/tickets', authenticateSession, (req: AuthRequest, res) => {
  const { subject, category, message } = req.body ?? {};
  if (!subject || !message) {
    res.status(400).json({ error: 'Sujet et message requis.' });
    return;
  }
  const db = getDb();
  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO support_tickets (id, user_id, subject, category, message, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'open', ?, ?)
  `).run(id, req.user!.id, String(subject), String(category || 'general'), String(message), now, now);
  schedulePostgresTablesSync(['support_tickets'], 300);
  res.status(201).json({ id, status: 'open' });
});

// Exhaustive Back-Office Web Admin Console
workspaceRouter.get('/admin/overview', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
  await Promise.all([
    ensureDynamicConfigFreshFromSupabase(),
    ensureOperationalTablesFreshFromSupabase(
      'admin_overview',
      ['users', 'publisher_profiles', 'campaigns', 'reservations', 'payouts', 'disputes', 'fraud_alerts', 'audit_logs', 'brand_safety_rules'],
      10_000
    ),
  ]);
  const db = getDb();
  const users = db.prepare(`
    SELECT u.id, u.email, u.role, u.full_name, u.country_code, u.email_verified, u.mfa_enabled,
           u.kyc_status, u.status, u.created_at,
           COALESCE(u.payout_method_type, pp.payout_method_type) as payout_method_type,
           COALESCE(u.payout_provider, pp.payout_provider) as payout_provider,
           COALESCE(u.payout_account, pp.payout_account) as payout_account,
           COALESCE(u.payout_account_name, pp.payout_account_name) as payout_account_name,
           COALESCE(u.payout_updated_at, pp.payout_updated_at) as payout_updated_at
    FROM users u
    LEFT JOIN publisher_profiles pp ON pp.user_id = u.id
    ORDER BY u.created_at DESC LIMIT 200
  `).all();
  const campaigns = db.prepare(`
    SELECT c.id, c.advertiser_user_id, c.title, c.mode, c.objective, c.billing_model, c.channel_type, c.currency,
           c.budget_total_minor, c.budget_spent_minor, c.country_code, c.duration_days, c.end_date,
           c.payment_method_id, c.payment_method_name, c.moderation_status, c.status, c.created_at,
           (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'click' AND te.status = 'validated') as valid_clicks,
           COALESCE((SELECT SUM(r.reported_views) FROM reservations r WHERE r.campaign_id = c.id AND r.status IN ('accepted', 'published_declared', 'completed')), 0) as reported_views,
           COALESCE((SELECT SUM(r.verified_views) FROM reservations r WHERE r.campaign_id = c.id AND r.status IN ('accepted', 'published_declared', 'completed')), 0) + (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'impression' AND te.status = 'validated') as verified_views,
           MAX(
             COALESCE((SELECT SUM(CASE WHEN COALESCE(r.reported_views, 0) > 0 THEN r.reported_views ELSE COALESCE(pp.declared_audience_size, 0) END) FROM reservations r JOIN publisher_profiles pp ON pp.id = r.publisher_id WHERE r.campaign_id = c.id AND r.status IN ('published_declared', 'completed')), 0),
             (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'impression' AND te.status = 'validated')
           ) as estimated_views
    FROM campaigns c
    ORDER BY c.created_at DESC LIMIT 200
  `).all() as Array<Record<string, unknown>>;

  const enrichedAdminCampaigns = campaigns.map((c) => {
    const cg = getCampaignCollectiveGoalState(String(c.id));
    return {
      ...c,
      collectiveGoal: cg
        ? {
            isViewGoal: cg.isViewGoal,
            targetViews: cg.targetViews,
            totalVerifiedViews: cg.totalVerifiedViews,
            remainingViews: cg.remainingViews,
            progressPercent: cg.progressPercent,
            activePublishersCount: cg.totalParticipatingPublishers,
            engagedPublishersCount: cg.engagedPublishersCount,
            pendingSiblingsCount: cg.pendingSiblingsCount,
            solidarityHoldActive: cg.solidarityHoldActive,
            solidarityRatio: cg.solidarityRatio,
            graceHours: cg.graceHours,
            graceHoursRemaining: cg.graceHoursRemaining,
            gracePolicyLabel: cg.gracePolicyLabel,
            durationDays: cg.durationDays,
          }
        : null,
    };
  });

  const viewProofs = db.prepare(`
    SELECT r.id as reservation_id, r.campaign_id, r.publisher_id, r.status, r.reported_views, r.verified_views,
           r.views_proof_url, r.views_reported_at, r.views_verification_status, r.proof_note,
           c.title as campaign_title, c.channel_type, c.billing_model,
           pp.public_name as publisher_name, pp.declared_audience_size,
           (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = r.campaign_id AND te.publisher_id = r.publisher_id AND te.event_type = 'click' AND te.status = 'validated') as valid_clicks
    FROM reservations r
    JOIN campaigns c ON c.id = r.campaign_id
    JOIN publisher_profiles pp ON pp.id = r.publisher_id
    WHERE r.reported_views > 0 OR r.views_proof_url IS NOT NULL
    ORDER BY r.views_reported_at DESC, r.updated_at DESC
    LIMIT 100
  `).all();
  const payouts = db.prepare(`
    SELECT po.*,
           u.full_name as user_full_name,
           u.email as user_email,
           COALESCE(po.payout_method_type, u.payout_method_type, pp.payout_method_type) as resolved_payout_method_type,
           COALESCE(po.payout_account_name, u.payout_account_name, pp.payout_account_name) as resolved_payout_account_name
    FROM payouts po
    LEFT JOIN users u ON u.id = po.user_id
    LEFT JOIN publisher_profiles pp ON pp.user_id = po.user_id
    ORDER BY po.created_at DESC LIMIT 100
  `).all();
  const disputes = db.prepare('SELECT * FROM disputes ORDER BY created_at DESC LIMIT 100').all();
  const fraudAlerts = db.prepare('SELECT * FROM fraud_alerts ORDER BY created_at DESC LIMIT 100').all();
  const auditLogs = db.prepare('SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 100').all();
  const brandSafetyRules = db.prepare('SELECT * FROM brand_safety_rules ORDER BY created_at DESC').all();
  const INTERNAL_ONLY_SETTING_KEYS = new Set(['pii_encryption_seed', 'oauth_state_secret', 'vapid_private_key']);
  const isSecretSettingKey = (k: string): boolean =>
    /(secret|token|password|pass|api_key|private_key)/i.test(k);

  const settingsRows = db.prepare('SELECT * FROM system_settings').all() as Array<{ key: string; value: string }>;
  const settings: Record<string, string> = {};
  for (const s of settingsRows) {
    if (INTERNAL_ONLY_SETTING_KEYS.has(s.key)) continue;
    settings[s.key] = isSecretSettingKey(s.key) && s.value ? '••••••••' : s.value;
  }

  const ledgerIntegrity = verifyLedgerIntegrity();

  // Business Intelligence real aggregations by country & channel
  const biByCountry = db
    .prepare(`
      SELECT country_code, COUNT(*) as campaigns_count,
             COALESCE(SUM(budget_total_minor), 0) as total_budget_minor,
             COALESCE(SUM(budget_spent_minor), 0) as total_spent_minor
      FROM campaigns GROUP BY country_code
    `)
    .all();

  const biByChannel = db
    .prepare(`
      SELECT channel_type, COUNT(*) as campaigns_count,
             COALESCE(SUM(budget_spent_minor), 0) as total_spent_minor
      FROM campaigns GROUP BY channel_type
    `)
    .all();

  const pubTrustStats = db
    .prepare(`
      SELECT
        COUNT(*) as total_publishers,
        COALESCE(AVG(trust_score), 80) as avg_trust_score,
        SUM(CASE WHEN trust_score >= 85 THEN 1 ELSE 0 END) as high_trust_publishers
      FROM publisher_profiles
    `)
    .get() as { total_publishers: number; avg_trust_score: number; high_trust_publishers: number } | undefined;

  const autoClosedCountRow = db
    .prepare("SELECT COUNT(*) as cnt FROM audit_logs WHERE action = 'CAMPAIGN_COLLECTIVE_GOAL_AUTO_CLOSED'")
    .get() as { cnt: number } | undefined;

  const configuredBaseGraceHours = getAntiMonopolyBaseGraceHours();
  const activeSolidarityCampaignsCount = enrichedAdminCampaigns.filter(
    (c) =>
      String((c as Record<string, unknown>).status) === 'active' &&
      Boolean((c.collectiveGoal as { solidarityHoldActive?: boolean } | null)?.solidarityHoldActive)
  ).length;
  const multiPublisherActiveCount = enrichedAdminCampaigns.filter(
    (c) =>
      String((c as Record<string, unknown>).status) === 'active' &&
      Number((c.collectiveGoal as { activePublishersCount?: number } | null)?.activePublishersCount || 0) >= 2
  ).length;

  res.json({
    users,
    campaigns: enrichedAdminCampaigns,
    viewProofs,
    payouts,
    disputes,
    fraudAlerts,
    auditLogs,
    brandSafetyRules,
    settings,
    ledgerIntegrity,
    trustAndAntiMonopolyOverview: {
      configuredBaseGraceHours,
      activeSolidarityCampaignsCount,
      multiPublisherActiveCount,
      autoClosedCollectiveCount: Number(autoClosedCountRow?.cnt || 0),
      averagePublisherTrustScore: Math.round(Number(pubTrustStats?.avg_trust_score ?? 80)),
      highTrustPublishersCount: Number(pubTrustStats?.high_trust_publishers || 0),
      totalPublishersCount: Number(pubTrustStats?.total_publishers || 0),
      adaptiveMatrix: getAdaptiveSolidarityPolicyMatrix(configuredBaseGraceHours),
    },
    fxRates: getAdminFxRates(),
    currencyPolicies: getCurrencyPricingPolicies().list,
    geoTruthTelemetry: getAdminGeoTruthTelemetry(),
    bi: { byCountry: biByCountry, byChannel: biByChannel },
  });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement admin.' });
  }
});

// Admin verify or reject publisher reported views for a reservation
workspaceRouter.post(
  '/admin/reservations/:reservationId/verify-views',
  authenticateSession,
  requireCapability('moderate_campaigns', 'super_admin', 'ops_admin', 'superviseur', 'moderator'),
  (req: AuthRequest, res) => {
    const { decision, verifiedViews } = req.body ?? {};
    const normalizedDecision = decision === 'reject' ? 'rejected' : 'verified';
    const db = getDb();
    const reservation = db
      .prepare(`
        SELECT r.id, r.campaign_id, r.publisher_id, r.status as reservation_status, r.reported_views, r.verified_views, r.allocated_budget_minor,
               pp.user_id as publisher_user_id, c.title as campaign_title, c.advertiser_user_id,
               c.status as campaign_status, c.billing_model, c.channel_type, c.unit_price_minor, c.currency, c.commission_bps,
               c.budget_total_minor, c.budget_spent_minor, c.is_admin_sponsored
        FROM reservations r
        JOIN publisher_profiles pp ON pp.id = r.publisher_id
        JOIN campaigns c ON c.id = r.campaign_id
        WHERE r.id = ?
      `)
      .get(req.params.reservationId) as
      | {
          id: string;
          campaign_id: string;
          publisher_id: string;
          reservation_status: string;
          reported_views: number;
          verified_views: number;
          allocated_budget_minor: number;
          publisher_user_id: string;
          campaign_title: string;
          advertiser_user_id: string;
          campaign_status: string;
          billing_model: string;
          channel_type: string;
          unit_price_minor: number;
          currency: string;
          commission_bps: number;
          budget_total_minor: number;
          budget_spent_minor: number;
          is_admin_sponsored?: number;
        }
      | undefined;

    if (!reservation) {
      res.status(404).json({ error: 'Réservation introuvable.' });
      return;
    }

    const prevVerifiedViews = Math.max(0, Number(reservation.verified_views || 0));
    const requestedApproved =
      normalizedDecision === 'verified'
        ? Math.max(0, Math.round(Number(verifiedViews ?? reservation.reported_views ?? 0)))
        : prevVerifiedViews;

    const collectiveState = getCampaignCollectiveGoalState(
      reservation.campaign_id,
      reservation.publisher_id
    );
    const escrowSnapshot = getCampaignEscrowBreakdown(reservation.campaign_id);
    const blockedByStoppedCampaign =
      ['cancelled', 'draft'].includes(reservation.campaign_status) ||
      ['rejected', 'cancelled'].includes(reservation.reservation_status);

    let deltaViews =
      normalizedDecision === 'verified' && !blockedByStoppedCampaign
        ? Math.max(0, requestedApproved - prevVerifiedViews)
        : 0;
    if (
      normalizedDecision === 'verified' &&
      !blockedByStoppedCampaign &&
      collectiveState &&
      collectiveState.maxBillableViewsNowForPublisher !== null
    ) {
      deltaViews = Math.min(deltaViews, collectiveState.maxBillableViewsNowForPublisher);
    }
    let approvedCount = normalizedDecision === 'verified' ? prevVerifiedViews + deltaViews : prevVerifiedViews;
    const now = new Date().toISOString();

    let settledGrossMinor = 0;
    const billingUpper = String(reservation.billing_model || '').toUpperCase();
    const supportsViewSettlement = billingUpper === 'CPV' || billingUpper === 'CPM';

    if (normalizedDecision === 'verified' && !blockedByStoppedCampaign && supportsViewSettlement && deltaViews > 0) {
      const unitP = Math.max(1, Number(reservation.unit_price_minor || (billingUpper === 'CPV' ? 1 : 1000)));
      const rawGross =
        billingUpper === 'CPV'
          ? deltaViews * unitP
          : Math.round((deltaViews * unitP) / 1000);
      const campRemaining = escrowSnapshot
        ? escrowSnapshot.escrowRemainingMinor
        : Math.max(0, Number(reservation.budget_total_minor || 0) - Number(reservation.budget_spent_minor || 0));
      const collectiveCap = collectiveState
        ? collectiveState.maxBillableBudgetNowForPublisherMinor
        : campRemaining;
      const stoppingResCap =
        reservation.campaign_status === 'stopping' && escrowSnapshot
          ? Math.max(0, Number(escrowSnapshot.reservationsLockedCaps[reservation.id] ?? 0))
          : campRemaining;
      settledGrossMinor =
        Number(reservation.is_admin_sponsored || 0) === 1
          ? rawGross
          : Math.min(rawGross, campRemaining, collectiveCap, stoppingResCap);

      if (Number(reservation.is_admin_sponsored || 0) !== 1 && settledGrossMinor < rawGross) {
        deltaViews =
          billingUpper === 'CPV'
            ? Math.max(0, Math.floor(settledGrossMinor / unitP))
            : Math.max(0, Math.floor((settledGrossMinor * 1000) / unitP));
        approvedCount = prevVerifiedViews + deltaViews;
      }

      if (settledGrossMinor > 0) {
        settleWorthDocumentedViews({
          proofId: `admin_verify_${reservation.id}_${approvedCount}`,
          campaignId: reservation.campaign_id,
          reservationId: reservation.id,
          advertiserUserId: reservation.advertiser_user_id,
          publisherUserId: reservation.publisher_user_id,
          currency: reservation.currency || 'XOF',
          grossSpendMinor: settledGrossMinor,
          commissionBps: Number(reservation.commission_bps || 1500),
          isAdminSponsored: Number(reservation.is_admin_sponsored || 0) === 1,
        });
      }
    }

    const nextResStatusForStop =
      reservation.campaign_status === 'stopping' && ['accepted', 'published_declared'].includes(reservation.reservation_status)
        ? 'completed'
        : reservation.reservation_status;

    db.prepare(`
      UPDATE reservations
      SET verified_views = ?, views_verification_status = ?, status = ?, updated_at = ?
      WHERE id = ?
    `).run(approvedCount, normalizedDecision, nextResStatusForStop, now, reservation.id);

    if (normalizedDecision === 'verified') {
      checkAndAutoCloseCampaignIfGoalReached(reservation.campaign_id);
    }
    if (reservation.campaign_status === 'stopping') {
      try {
        reconcileStoppedCampaignEscrow(reservation.campaign_id);
      } catch {}
    }

    sendNotification({
      userId: reservation.publisher_user_id,
      title: normalizedDecision === 'verified' ? 'Vues campagne vérifiées' : 'Capture de vues refusée',
      body:
        normalizedDecision === 'verified'
          ? `Vos ${approvedCount.toLocaleString('fr-FR')} vues sur « ${reservation.campaign_title} » ont été validées.`
          : `La capture de vues pour « ${reservation.campaign_title} » n’a pas été retenue. Vous pouvez soumettre une nouvelle preuve.`,
      channel: 'in_app',
    });

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: `ADMIN_VIEWS_${normalizedDecision.toUpperCase()}`,
      targetType: 'reservation',
      targetId: reservation.id,
      details: {
        verifiedViews: approvedCount,
        deltaViews,
        settledGrossMinor,
        reportedViews: reservation.reported_views,
      },
    });

    schedulePostgresTablesSync(
      ['reservations', 'campaigns', 'wallets', 'ledger_transactions', 'ledger_entries', 'notifications', 'audit_logs'],
      200
    );
    res.json({
      updated: true,
      viewsVerificationStatus: normalizedDecision,
      verifiedViews: approvedCount,
      settledGrossMinor,
    });
  }
);

// Admin update global system settings
workspaceRouter.put('/admin/settings', authenticateSession, requireRoles('super_admin', 'ops_admin', 'finance_admin'), async (req: AuthRequest, res) => {
  try {
  const settings = req.body ?? {};
  const db = getDb();
  const now = new Date().toISOString();
  const blockedInternalKeys = new Set([
    'pii_encryption_seed',
    'oauth_state_secret',
    'vapid_private_key',
    'vapid_public_key',
    'tracking_postback_secret',
    'geo_challenge_hmac_secret',
    'otp_hmac_pepper',
    'seo_indexnow_key',
  ]);
  const isSecretKey = (k: string): boolean =>
    /(secret|token|password|pass|api_key|private_key)/i.test(k);

  const stmt = db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  for (const [key, val] of Object.entries(settings)) {
    if (blockedInternalKeys.has(key)) continue;
    if (key === 'fxRates' || key === 'antiVpn') continue;
    if (val === undefined || val === null) continue;
    const strVal = typeof val === 'object' ? JSON.stringify(val) : String(val);
    if (strVal === '••••••••' || /^[•*]+$/.test(strVal.trim())) continue;
    const valueToStore =
      isSecretKey(key) && strVal.trim().length > 0 ? encryptSensitivePii(strVal.trim()) : strVal;
    stmt.run(key, valueToStore, now);
  }
  if (settings.fxRates && typeof settings.fxRates === 'object') {
    updateAdminFxRates(settings.fxRates as Record<string, number>);
  }
  if (settings.antiVpn && typeof settings.antiVpn === 'object') {
    updateAntiVpnSettings(settings.antiVpn as Record<string, boolean>);
  }
  if (
    settings.promo_min_payout_minor !== undefined ||
    settings.standard_min_payout_minor !== undefined ||
    settings.fast_track_payout_max_minor !== undefined
  ) {
    syncXofWithdrawalSettingsToCurrencyPolicy({
      promoMinPayoutMinor: settings.promo_min_payout_minor !== undefined ? Number(settings.promo_min_payout_minor) : undefined,
      standardMinPayoutMinor:
        settings.standard_min_payout_minor !== undefined ? Number(settings.standard_min_payout_minor) : undefined,
      fastTrackMaxMinor:
        settings.fast_track_payout_max_minor !== undefined ? Number(settings.fast_track_payout_max_minor) : undefined,
    });
  }
  const redactedDetails: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(settings)) {
    if (blockedInternalKeys.has(key)) continue;
    redactedDetails[key] = isSecretKey(key) ? '[MASKED]' : val;
  }
  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'ADMIN_SETTINGS_UPDATED',
    targetType: 'system_settings',
    details: redactedDetails,
  });
  invalidateSiteSettingsRamCache();
  invalidateDynamicConfigCache(['system_settings', 'pricing_rules', 'countries_compliance']);
  await syncTablesToPostgresNow(['system_settings', 'pricing_rules', 'countries_compliance']);
  broadcastGlobalEvent('system:config_updated', { scope: 'settings' });
  res.json({ updated: true, fxRates: getAdminFxRates(), geoTruthTelemetry: getAdminGeoTruthTelemetry() });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur mise à jour paramètres.' });
  }
});

// Admin Emergency Kill-Switches & Treasury Variance Circuit Breaker
workspaceRouter.get('/admin/emergency-controls', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
  await ensureDynamicConfigFreshFromSupabase();
  const db = getDb();
  const rows = db
    .prepare("SELECT key, value FROM system_settings WHERE key LIKE 'killswitch_%' OR key = 'treasury_alert_threshold_fcfa'")
    .all() as Array<{ key: string; value: string }>;
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));

  const ledgerIntegrity = verifyLedgerIntegrity();
  res.json({
    controls: {
      killswitch_feexpay: map.killswitch_feexpay === 'true',
      killswitch_payouts: map.killswitch_payouts === 'true',
      killswitch_campaigns_launch: map.killswitch_campaigns_launch === 'true',
      killswitch_whatsapp_status: map.killswitch_whatsapp_status === 'true',
      killswitch_whatsapp_channel: map.killswitch_whatsapp_channel === 'true',
      killswitch_tiktok: map.killswitch_tiktok === 'true',
      killswitch_youtube: map.killswitch_youtube === 'true',
      killswitch_facebook: map.killswitch_facebook === 'true',
      killswitch_instagram: map.killswitch_instagram === 'true',
      killswitch_telegram: map.killswitch_telegram === 'true',
      killswitch_web_partner: map.killswitch_web_partner === 'true',
      treasury_alert_threshold_fcfa: Number(map.treasury_alert_threshold_fcfa || 1000000),
    },
    treasuryHealth: {
      ledgerBalanced: ledgerIntegrity.balanced,
      varianceScore: ledgerIntegrity.balanced ? 0 : 100,
      totalCreditsMinor: ledgerIntegrity.totalCreditsMinor,
      totalDebitsMinor: ledgerIntegrity.totalDebitsMinor,
      transactionCount: ledgerIntegrity.transactionCount,
      status: ledgerIntegrity.balanced ? 'OPTIMAL' : 'CRITICAL_VARIANCE',
    },
  });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur contrôles d’urgence.' });
  }
});

const ALLOWED_KILLSWITCH_KEYS = new Set([
  'killswitch_feexpay',
  'killswitch_payouts',
  'killswitch_campaigns_launch',
  'killswitch_whatsapp_status',
  'killswitch_whatsapp_channel',
  'killswitch_tiktok',
  'killswitch_youtube',
  'killswitch_facebook',
  'killswitch_instagram',
  'killswitch_telegram',
  'killswitch_web_partner',
]);

workspaceRouter.put('/admin/emergency-controls', authenticateSession, requireRoles('super_admin', 'ops_admin', 'finance_admin', 'financier'), async (req: AuthRequest, res) => {
  try {
  const db = getDb();
  const b = (req.body?.controls ?? {}) as Record<string, unknown>;
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  const applied: Record<string, boolean | number> = {};
  for (const [k, v] of Object.entries(b)) {
    if (ALLOWED_KILLSWITCH_KEYS.has(k)) {
      const boolVal = v === true || v === 'true';
      stmt.run(k, boolVal ? 'true' : 'false', now);
      applied[k] = boolVal;
    } else if (k === 'treasury_alert_threshold_fcfa') {
      const numVal = Math.max(0, Math.round(Number(v || 0)));
      stmt.run(k, String(numVal), now);
      applied[k] = numVal;
    }
  }
  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'ADMIN_EMERGENCY_CONTROLS_UPDATED',
    targetType: 'system_settings',
    details: applied,
  });
  invalidateSiteSettingsRamCache();
  invalidateDynamicConfigCache(['system_settings']);
  await syncTablesToPostgresNow(['system_settings']);
  res.json({ updated: true, controls: applied });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur mise à jour contrôles.' });
  }
});


// Role capabilities defaults imported from ../modules/identity/roleCapabilities.ts

// Admin fetch roles & capabilities definitions
workspaceRouter.get('/admin/roles-capabilities', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req: AuthRequest, res) => {
  try {
  await ensureDynamicConfigFreshFromSupabase();
  const db = getDb();
  const rows = db.prepare("SELECT key, value FROM system_settings WHERE key LIKE 'role_caps_%'").all() as Array<{ key: string; value: string }>;
  const overrides: Record<string, Record<string, boolean>> = {};
  for (const r of rows) {
    const roleKey = r.key.replace('role_caps_', '');
    try {
      overrides[roleKey] = JSON.parse(r.value);
    } catch {
      // ignore parse error
    }
  }

  const result: Record<string, { label: string; description: string; capabilities: Record<string, boolean> }> = {};
  for (const [role, def] of Object.entries(DEFAULT_ROLE_CAPABILITIES)) {
    result[role] = {
      label: def.label,
      description: def.description,
      capabilities: {
        ...def.capabilities,
        ...(overrides[role] || {}),
      },
    };
  }

  res.json({ roles: result });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture rôles.' });
  }
});

// Admin update capabilities for a specific role
workspaceRouter.put('/admin/roles-capabilities/:role', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  try {
  const role = String(req.params.role || '').trim();
  if (!Object.prototype.hasOwnProperty.call(DEFAULT_ROLE_CAPABILITIES, role)) {
    res.status(400).json({ error: `Rôle inconnu : ${role}` });
    return;
  }
  const capabilities = req.body?.capabilities;
  if (!capabilities || typeof capabilities !== 'object') {
    res.status(400).json({ error: 'Capacités invalides.' });
    return;
  }

  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(`role_caps_${role}`, JSON.stringify(capabilities), now);

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'ADMIN_ROLE_CAPABILITIES_UPDATED',
    targetType: 'role_capabilities',
    targetId: role,
    details: { role, capabilities },
  });

  invalidateSiteSettingsRamCache();
  invalidateDynamicConfigCache(['system_settings']);
  await syncTablesToPostgresNow(['system_settings']);

  res.json({ updated: true, role, capabilities });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur mise à jour rôle.' });
  }
});

// User preferred currency endpoints
workspaceRouter.get('/auth/preferred-currency', authenticateSession, async (req: AuthRequest, res) => {
  try {
  await ensureDynamicConfigFreshFromSupabase();
  const db = getDb();
  const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(`user_currency_${req.user!.id}`) as { value: string } | undefined;
  let currency = row?.value;
  if (!currency) {
    const country = (req.user!.countryCode || 'BJ').toUpperCase();
    if (['BJ', 'SN', 'CI', 'TG', 'BF', 'ML', 'NE'].includes(country)) currency = 'XOF';
    else if (['CM', 'GA', 'CG', 'TD', 'CF', 'GQ'].includes(country)) currency = 'XAF';
    else if (country === 'GN') currency = 'GNF';
    else if (country === 'NG') currency = 'NGN';
    else if (['FR', 'DE', 'BE', 'IT', 'ES'].includes(country)) currency = 'EUR';
    else if (country === 'CA') currency = 'CAD';
    else if (country === 'US') currency = 'USD';
    else currency = 'XOF';
  }
  res.json({ currency });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture devise.' });
  }
});

workspaceRouter.put('/auth/preferred-currency', authenticateSession, (req: AuthRequest, res) => {
  const currency = String(req.body?.currency || '').toUpperCase().trim();
  const allowed = ['XOF', 'XAF', 'EUR', 'USD', 'CAD', 'GNF', 'NGN'];
  if (!allowed.includes(currency)) {
    res.status(400).json({ error: 'Devise non supportée.' });
    return;
  }

  const db = getDb();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(`user_currency_${req.user!.id}`, currency, now);

  invalidateDynamicConfigCache(['system_settings']);
  schedulePostgresTablesSync(['system_settings'], 250);
  res.json({ updated: true, currency });
});

// Admin moderate campaign (approved, rejected, or needs_revision with specific checklist reasons)
workspaceRouter.post('/admin/campaigns/:id/moderate', authenticateSession, requireCapability('moderate_campaigns', 'super_admin', 'ops_admin', 'superviseur', 'moderator'), (req: AuthRequest, res) => {
  const { moderationStatus, note, reasons } = req.body ?? {};
  if (!['approved', 'rejected', 'needs_revision'].includes(moderationStatus)) {
    res.status(400).json({ error: 'Décision de modération invalide.' });
    return;
  }
  const db = getDb();
  const existing = db
    .prepare('SELECT id, advertiser_user_id, title, status, currency, budget_total_minor, budget_spent_minor, COALESCE(is_admin_sponsored, 0) as is_admin_sponsored FROM campaigns WHERE id = ?')
    .get(req.params.id) as
    | {
        id: string;
        advertiser_user_id: string;
        title: string;
        status: string;
        currency: string;
        budget_total_minor: number;
        budget_spent_minor: number;
        is_admin_sponsored: number;
      }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Campagne introuvable.' });
    return;
  }
  if (['completed', 'cancelled', 'stopping'].includes(existing.status) && moderationStatus !== 'rejected') {
    res.status(400).json({ error: 'Impossible de rouvrir ou modifier la modération d’une campagne clôturée ou annulée.' });
    return;
  }
  if (existing.status === 'completed' && moderationStatus === 'rejected') {
    res.status(400).json({ error: 'Impossible de rejeter une campagne déjà terminée.' });
    return;
  }

  const nextStatus =
    moderationStatus === 'approved'
      ? 'active'
      : moderationStatus === 'rejected'
      ? 'cancelled'
      : 'paused';
  const reasonsJson = JSON.stringify(Array.isArray(reasons) ? reasons : []);
  const now = new Date().toISOString();
  let releasedMinor = 0;

  withTransaction((database) => {
    database
      .prepare('UPDATE campaigns SET moderation_status = ?, moderation_note = ?, moderation_reasons_json = ?, status = ?, updated_at = ? WHERE id = ?')
      .run(
        moderationStatus,
        note ? String(note) : null,
        reasonsJson,
        nextStatus,
        now,
        req.params.id
      );

    if (moderationStatus === 'rejected') {
      database
        .prepare(`
          UPDATE reservations
          SET status = 'cancelled',
              proof_note = COALESCE(proof_note, 'Campagne refusée par la modération WhatsAds.'),
              updated_at = ?
          WHERE campaign_id = ? AND status IN ('proposed', 'accepted', 'published_declared')
        `)
        .run(now, req.params.id);

      const breakdown = getCampaignEscrowBreakdown(req.params.id);
      if (breakdown && !breakdown.isAdminSponsored && breakdown.escrowRemainingMinor > 0) {
        const rel = releaseCampaignUnusedEscrow({
          advertiserUserId: existing.advertiser_user_id,
          campaignId: existing.id,
          currency: breakdown.currency,
          amountMinor: breakdown.escrowRemainingMinor,
          seq: breakdown.releaseTxCount + 1,
          actorUserId: req.user!.id,
          reason: `Modération refusée "${existing.title}" : déblocage séquestre non consommé`,
        });
        releasedMinor = rel.releasedMinor;
      }
    }
  });

  const titleStatus =
    moderationStatus === 'approved'
      ? 'approuvée avec succès'
      : moderationStatus === 'needs_revision'
      ? 'nécessite des modifications'
      : 'refusée & clôturée';
  const refundNote =
    moderationStatus === 'rejected' && releasedMinor > 0
      ? ` ${releasedMinor.toLocaleString('fr-FR')} ${existing.currency || 'XOF'} de séquestre ont été restitués sur votre solde disponible.`
      : '';
  sendNotification({
    userId: existing.advertiser_user_id,
    title: `Campagne "${existing.title}" : ${titleStatus}`,
    body:
      (note ||
        (moderationStatus === 'needs_revision'
          ? 'Veuillez corriger les éléments signalés par l’équipe de conformité WhatsAds.'
          : 'Statut de modération mis à jour.')) + refundNote,
    channel: 'in_app',
    dedupKey: `mod_${req.params.id}_${Date.now()}`,
    linkView: 'overview',
  });

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: `CAMPAIGN_${moderationStatus.toUpperCase()}`,
    targetType: 'campaign',
    targetId: req.params.id,
    details: { moderationStatus, note, reasons, nextStatus, releasedMinor },
  });
  schedulePostgresTablesSync(
    moderationStatus === 'rejected'
      ? ['campaigns', 'reservations', 'wallets', 'ledger_transactions', 'ledger_entries', 'notifications', 'audit_logs']
      : ['campaigns', 'notifications', 'audit_logs'],
    250
  );
  triggerBridgeWebhookAsync({
    campaignId: req.params.id,
    event: moderationStatus === 'approved' ? 'campaign.approved' : 'campaign.rejected',
    force: true,
  });
  res.json({ updated: true, moderationStatus, nextStatus, releasedMinor });
});

// Admin user action (suspend, activate, sanction, update role/KYC)
workspaceRouter.post('/admin/users/:id/action', authenticateSession, requireCapability('inspect_users', 'super_admin', 'ops_admin', 'superviseur', 'compliance_officer'), (req: AuthRequest, res) => {
  const { action, role, status, kycStatus } = req.body ?? {};
  const db = getDb();
  const now = new Date().toISOString();
  const userId = req.params.id;

  if (role && req.user!.role !== 'super_admin' && !req.user!.capabilities?.manage_user_roles) {
    res.status(403).json({ error: 'Accès refusé : attribution des rôles réservée aux rôles autorisés.' });
    return;
  }

  if (role) {
    const validRoles = [
      'super_admin',
      'ops_admin',
      'finance_admin',
      'financier',
      'superviseur',
      'moderator',
      'support',
      'analyst',
      'compliance_officer',
      'advertiser',
      'publisher',
      'agency',
    ];
    if (!validRoles.includes(String(role))) {
      res.status(400).json({ error: `Rôle utilisateur invalide: ${role}` });
      return;
    }
  }

  if (action === 'suspend') {
    db.prepare("UPDATE users SET status = 'suspended', updated_at = ? WHERE id = ?").run(now, userId);
  } else if (action === 'activate') {
    db.prepare("UPDATE users SET status = 'active', updated_at = ? WHERE id = ?").run(now, userId);
  } else if (action === 'sanction') {
    db.prepare("UPDATE users SET status = 'sanctioned', updated_at = ? WHERE id = ?").run(now, userId);
  } else {
    if (role) {
      db.prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?').run(String(role), now, userId);

      // Auto-provision role-specific profiles, organizations & wallets so new role is immediately operational
      const targetUser = db.prepare('SELECT id, full_name, country_code, phone FROM users WHERE id = ?').get(userId) as
        | { id: string; full_name: string; country_code: string; phone: string | null }
        | undefined;
      const userCountry = (targetUser?.country_code || 'BJ').toUpperCase();
      const ccRow = db
        .prepare('SELECT currency FROM countries_compliance WHERE UPPER(country_code) = ? LIMIT 1')
        .get(userCountry) as { currency?: string } | undefined;
      const currency =
        ccRow?.currency ||
        (['BJ', 'CI', 'SN', 'TG', 'BF', 'ML', 'NE'].includes(userCountry)
          ? 'XOF'
          : ['CM', 'GA', 'CG', 'TD', 'CF', 'GQ'].includes(userCountry)
          ? 'XAF'
          : userCountry === 'CA'
          ? 'CAD'
          : 'EUR');

      if (role === 'publisher') {
        const existing = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(userId);
        if (!existing) {
          const pubId = randomUUID();
          const calibrationToken = `cal_${randomBytes(6).toString('hex')}`;
          db.prepare(`
            INSERT INTO publisher_profiles (
              id, user_id, public_name, country_code, contact_country_prefixes_json,
              audience_country_weights_json, calibration_token, currency, onboarding_completed, publisher_tier, created_at, updated_at
            ) VALUES (?, ?, ?, ?, '["+229"]', '{"BJ":100}', ?, ?, 0, 'standard', ?, ?)
          `).run(pubId, userId, targetUser?.full_name || 'Éditeur WhatsAds', userCountry, calibrationToken, currency, now, now);
        }
        ensureUserWallet('publisher', userId, currency);
      } else if (role === 'advertiser' || role === 'agency') {
        const existing = db.prepare('SELECT id FROM advertiser_profiles WHERE user_id = ?').get(userId);
        if (!existing) {
          const advId = randomUUID();
          db.prepare(`
            INSERT INTO advertiser_profiles (
              id, user_id, company_name, sector, country_code, created_at, updated_at
            ) VALUES (?, ?, ?, 'general', ?, ?, ?)
          `).run(advId, userId, targetUser?.full_name || 'Entreprise', userCountry, now, now);
        }
        if (role === 'agency') {
          const existingOrgMember = db
            .prepare("SELECT organization_id FROM organization_members WHERE user_id = ? AND status = 'active' LIMIT 1")
            .get(userId);
          if (!existingOrgMember) {
            const newOrgId = randomUUID();
            db.prepare(`
              INSERT INTO organizations (id, name, org_type, country_code, phone, client_fee_bps, verified, created_at)
              VALUES (?, ?, 'agency', ?, ?, 1000, 0, ?)
            `).run(newOrgId, `${targetUser?.full_name || 'Agence'} Studio`, userCountry, targetUser?.phone || null, now);
            db.prepare(`
              INSERT INTO organization_members (id, organization_id, user_id, member_role, client_scope_json, status, created_at)
              VALUES (?, ?, ?, 'owner', '[]', 'active', ?)
            `).run(randomUUID(), newOrgId, userId, now);
          }
        }
        ensureUserWallet('advertiser', userId, currency);
      }
    }
    if (status) db.prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?').run(String(status), now, userId);
    if (kycStatus) db.prepare('UPDATE users SET kyc_status = ?, updated_at = ? WHERE id = ?').run(String(kycStatus), now, userId);
  }

  // Schedule targeted background sync to PostgreSQL / Supabase & invalidate cached session
  invalidateSessionCache(undefined, userId);
  schedulePostgresTablesSync(
    ['users', 'publisher_profiles', 'advertiser_profiles', 'organizations', 'organization_members', 'wallets', 'audit_logs'],
    200
  );

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: `ADMIN_USER_${String(action || 'UPDATE').toUpperCase()}`,
    targetType: 'user',
    targetId: userId,
    details: { action, role, status, kycStatus },
  });
  res.json({ updated: true });
});

// Admin 360° deep user dossier
workspaceRouter.get('/admin/users/:id/dossier', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
  await ensureOperationalTablesFreshFromSupabase(
    'admin_user_dossier',
    ['users', 'publisher_profiles', 'publisher_channels', 'advertiser_profiles', 'organizations', 'organization_members', 'wallets', 'campaigns', 'reservations', 'payouts', 'audit_logs', 'fraud_alerts'],
    10_000
  );
  const db = getDb();
  const userId = req.params.id;
  const user = db.prepare('SELECT id, email, phone, role, full_name, country_code, preferred_language, email_verified, phone_verified, mfa_enabled, kyc_status, status, created_at, updated_at FROM users WHERE id = ?').get(userId) as Record<string, unknown> | undefined;
  if (!user) {
    res.status(404).json({ error: 'Utilisateur introuvable.' });
    return;
  }

  let publisherProfile = null;
  let publisherChannels: unknown[] = [];
  let reputationHistory: unknown[] = [];
  let advertiserProfile = null;
  let organizations: unknown[] = [];

  if (user.role === 'publisher') {
    publisherProfile = db.prepare('SELECT * FROM publisher_profiles WHERE user_id = ?').get(userId);
    if (publisherProfile) {
      const pubId = (publisherProfile as { id: string }).id;
      publisherChannels = db.prepare('SELECT * FROM publisher_channels WHERE publisher_id = ?').all(pubId);
      reputationHistory = db.prepare('SELECT * FROM reputation_history WHERE publisher_id = ? ORDER BY computed_at DESC LIMIT 10').all(pubId);
    }
  }

  if (user.role === 'advertiser' || user.role === 'agency') {
    advertiserProfile = db.prepare('SELECT * FROM advertiser_profiles WHERE user_id = ?').get(userId);
    organizations = db.prepare(`
      SELECT o.*, om.member_role FROM organizations o
      JOIN organization_members om ON om.organization_id = o.id
      WHERE om.user_id = ?
    `).all(userId);
  }

  const rawWallets = db.prepare('SELECT * FROM wallets WHERE owner_id = ?').all(userId) as Array<Record<string, any>>;
  const wallets = rawWallets.map((w) => ({
    ...w,
    id: String(w.id),
    balance_available_minor: Number(w.available_minor ?? 0),
    balance_escrow_minor: Number(w.reserved_minor ?? 0),
    balance_pending_maturation_minor: Number(w.pending_minor ?? 0),
  }));

  const walletIds = wallets.map((w) => w.id);
  let ledgerEntries: unknown[] = [];
  if (walletIds.length > 0) {
    const placeholders = walletIds.map(() => '?').join(',');
    ledgerEntries = db.prepare(`
      SELECT le.*, COALESCE(le.direction, 'DEBIT') as entry_type, lt.tx_type, lt.description, lt.reference_type, lt.reference_id, lt.created_at as tx_time
      FROM ledger_entries le
      JOIN ledger_transactions lt ON lt.id = le.transaction_id
      WHERE le.wallet_id IN (${placeholders})
      ORDER BY le.created_at DESC LIMIT 25
    `).all(...walletIds);
  }

  const campaigns = db.prepare('SELECT * FROM campaigns WHERE advertiser_user_id = ? ORDER BY created_at DESC LIMIT 15').all(userId);

  let reservations: unknown[] = [];
  if (publisherProfile) {
    reservations = db.prepare(`
      SELECT r.*, COALESCE(r.allocated_budget_minor, 0) as payout_minor, c.title as campaign_title, c.billing_model, c.unit_price_minor
      FROM reservations r
      JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.publisher_id = ?
      ORDER BY r.created_at DESC LIMIT 15
    `).all((publisherProfile as { id: string }).id);
  }

  const auditLogs = db.prepare('SELECT * FROM audit_logs WHERE actor_user_id = ? OR target_id = ? ORDER BY created_at DESC LIMIT 20').all(userId, userId);
  const fraudAlerts = db.prepare('SELECT * FROM fraud_alerts WHERE user_id = ? ORDER BY created_at DESC LIMIT 10').all(userId);
  const payouts = (
    db.prepare('SELECT * FROM payouts WHERE user_id = ? ORDER BY created_at DESC LIMIT 20').all(userId) as Array<
      Record<string, unknown>
    >
  ).map(({ provider_payload_json: _hidden, ...rest }) => rest);
  const payoutPreference = getUserPayoutPreference(userId);
  const tierMap = getPublisherTierMap();
  const enrichedPublisherProfile = publisherProfile
    ? (() => {
        const pp = publisherProfile as Record<string, unknown>;
        const tierCfg = resolveEffectiveTierConfig(pp.publisher_tier, tierMap);
        return {
          ...pp,
          publisher_tier: tierCfg.tierKey,
          publisher_tier_label: tierCfg.label,
          tier_price_percent: tierCfg.pricePercent,
          influencer_status: normalizeInfluencerStatus(pp.influencer_status),
          influencer_evidence: safeParseInfluencerEvidence(pp.influencer_evidence_json),
        };
      })()
    : null;

  res.json({
    user,
    payoutPreference,
    payouts,
    publisherProfile: enrichedPublisherProfile,
    publisherChannels,
    reputationHistory,
    advertiserProfile,
    organizations,
    wallets,
    ledgerEntries,
    campaigns,
    reservations,
    auditLogs,
    fraudAlerts,
  });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement dossier utilisateur.' });
  }
});

workspaceRouter.delete('/admin/users/:id', authenticateSession, requireRoles('super_admin'), (req: AuthRequest, res) => {
  const db = getDb();
  const userId = req.params.id;
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  invalidateSessionCache(undefined, userId);
  void deleteRemotePostgresRow('users', userId);
  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'ADMIN_USER_DELETED',
    targetType: 'user',
    targetId: userId,
  });
  schedulePostgresTablesSync(['audit_logs'], 300);
  res.json({ deleted: true });
});

// Admin add Brand Safety rule
workspaceRouter.post('/admin/brand-safety', authenticateSession, requireRoles('super_admin', 'compliance_officer', 'moderator'), (req: AuthRequest, res) => {
  const { ruleType, pattern, reason } = req.body ?? {};
  if (!pattern || !reason) {
    res.status(400).json({ error: 'Motif et pattern requis.' });
    return;
  }
  const db = getDb();
  const id = randomUUID();
  db.prepare(`
    INSERT INTO brand_safety_rules (id, rule_type, pattern, reason, active, created_at)
    VALUES (?, ?, ?, ?, 1, ?)
  `).run(id, String(ruleType || 'blocked_keyword'), String(pattern), String(reason), new Date().toISOString());
  schedulePostgresTablesSync(['brand_safety_rules'], 250);
  res.status(201).json({ id });
});

// Admin Database Inventory (41 Enterprise Tables + Real Row Counts + Integrations Status)
workspaceRouter.get('/admin/database-inventory', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    res.json(await queryDatabaseInventoryFromSupabase(getDatabaseInventory()));
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur inventaire base de données.' });
  }
});

// Admin Trigger Full Data & PostgreSQL/Supabase Synchronization
workspaceRouter.post('/admin/database-sync', authenticateSession, requireRoles('super_admin', 'ops_admin', 'finance_admin'), async (req: AuthRequest, res) => {
  try {
    const result = await syncDatabaseToPostgres();
    invalidateDynamicConfigCache();
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_DATABASE_SYNC',
      targetType: 'database',
      details: result,
    });
    res.json({
      syncResult: result,
      inventory: await queryDatabaseInventoryFromSupabase(getDatabaseInventory()),
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lors de la synchronisation base de données.' });
  }
});

// Admin Download Complete 127-Table PostgreSQL/Supabase SQL Schema
workspaceRouter.get('/admin/postgresql-schema', authenticateSession, requireRoles(...ADMIN_ROLES), (_req, res) => {
  const schemaPath = path.resolve(process.cwd(), 'server/db/postgresql.schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  res.json({ sql });
});

// Admin 1-Click Purge of Temporary Test Accounts (before production launch)
workspaceRouter.delete('/admin/test-accounts', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  try {
    const result = purgeTemporaryTestAccounts();
    syncReferenceAggregates(false);
    await deleteRemoteTestAccounts();
    await syncTablesToPostgresNow(['system_settings']);
    invalidateSessionCache();
    invalidateDynamicConfigCache();
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_PURGE_TEST_ACCOUNTS',
      targetType: 'users',
      details: result,
    });
    res.json({ purged: true, ...result, inventory: await queryDatabaseInventoryFromSupabase(getDatabaseInventory()) });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur purge comptes de test.' });
  }
});

// Admin 1-Click Purge of Automated Test Artifacts while preserving the 4 canonical @whatsads.test demo accounts
workspaceRouter.delete('/admin/test-artifacts', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  try {
    const result = purgeAutomatedTestArtifacts();
    syncReferenceAggregates(false);
    await deleteRemoteAutomatedTestArtifacts();
    invalidateSessionCache();
    invalidateDynamicConfigCache();
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_PURGE_TEST_ARTIFACTS',
      targetType: 'database',
      details: result,
    });
    res.json({ purged: true, ...result, inventory: await queryDatabaseInventoryFromSupabase(getDatabaseInventory()) });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur purge résidus de test.' });
  }
});

// Admin Dual Storage Overview (Backblaze B2 + Cloudflare R2 + Supabase Blob Bloat Audit)
workspaceRouter.get('/admin/storage-overview', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    res.json(getDualStorageOverview());
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture configuration stockage.' });
  }
});

// Admin Update Dual Storage Toggles & Active Provider (B2 vs R2)
workspaceRouter.put('/admin/storage-config', authenticateSession, requireRoles('super_admin', 'ops_admin', 'finance_admin'), async (req: AuthRequest, res) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const patch: {
      activeProvider?: StorageProviderId;
      b2Enabled?: boolean;
      r2Enabled?: boolean;
      autoFailoverEnabled?: boolean;
      zeroBase64InSupabase?: boolean;
      bucketPrivateMode?: boolean;
    } = {};

    if (body.activeProvider !== undefined) {
      if (body.activeProvider !== 'backblaze_b2' && body.activeProvider !== 'cloudflare_r2') {
        res.status(400).json({ error: 'Fournisseur de stockage invalide (backblaze_b2 ou cloudflare_r2).' });
        return;
      }
      patch.activeProvider = body.activeProvider;
    }
    if (typeof body.b2Enabled === 'boolean') patch.b2Enabled = body.b2Enabled;
    if (typeof body.r2Enabled === 'boolean') patch.r2Enabled = body.r2Enabled;
    if (typeof body.autoFailoverEnabled === 'boolean') patch.autoFailoverEnabled = body.autoFailoverEnabled;
    if (typeof body.zeroBase64InSupabase === 'boolean') patch.zeroBase64InSupabase = body.zeroBase64InSupabase;
    if (typeof body.bucketPrivateMode === 'boolean') patch.bucketPrivateMode = body.bucketPrivateMode;

    const settings = updateStorageRuntimeSettings(patch);
    invalidateDynamicConfigCache(['system_settings']);
    await syncTablesToPostgresNow(['system_settings'], 3000).catch(() => {});

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_STORAGE_CONFIG_UPDATED',
      targetType: 'system_settings',
      details: { ...settings },
    });

    res.json({
      overview: getDualStorageOverview(),
      inventory: await queryDatabaseInventoryFromSupabase(getDatabaseInventory()),
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur mise à jour configuration stockage.' });
  }
});

// Admin 1-Click Batch Migration Between Backblaze B2 <-> Cloudflare R2
workspaceRouter.post('/admin/storage/migrate', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const fromProvider = body.fromProvider === 'cloudflare_r2' ? 'cloudflare_r2' : body.fromProvider === 'backblaze_b2' ? 'backblaze_b2' : null;
    const toProvider = body.toProvider === 'cloudflare_r2' ? 'cloudflare_r2' : body.toProvider === 'backblaze_b2' ? 'backblaze_b2' : null;

    if (!fromProvider || !toProvider || fromProvider === toProvider) {
      res.status(400).json({ error: 'Spécifiez un fournisseur source et cible distincts (backblaze_b2 / cloudflare_r2).' });
      return;
    }

    const batchSize = typeof body.batchSize === 'number' && Number.isFinite(body.batchSize) ? body.batchSize : 50;
    const deleteSource = Boolean(body.deleteSource);
    const switchActiveOnComplete = Boolean(body.switchActiveOnComplete);

    const migration = await migrateStorageObjects({
      fromProvider,
      toProvider,
      batchSize,
      deleteSource,
    });

    if (switchActiveOnComplete && migration.remainingCount === 0) {
      updateStorageRuntimeSettings({
        activeProvider: toProvider,
        ...(toProvider === 'cloudflare_r2' ? { r2Enabled: true } : { b2Enabled: true }),
      });
    }

    invalidateDynamicConfigCache([
      'media_assets',
      'ai_studio_assets',
      'ai_studio_audio_tracks',
      'ai_studio_custom_backdrops',
      'system_settings',
    ]);
    await syncTablesToPostgresNow(
      ['media_assets', 'ai_studio_assets', 'ai_studio_audio_tracks', 'ai_studio_custom_backdrops', 'system_settings'],
      6000
    ).catch(() => {});

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_STORAGE_OBJECTS_MIGRATED',
      targetType: 'media_assets',
      details: { ...migration, deleteSource, switchActiveOnComplete },
    });

    res.json({
      migration,
      overview: getDualStorageOverview(),
      inventory: await queryDatabaseInventoryFromSupabase(getDatabaseInventory()),
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur lors du transfert des médias.' });
  }
});

// Admin Purge Heavy Base64 / QR Bloat & VACUUM FULL Supabase PostgreSQL
workspaceRouter.post('/admin/database/purge-bloat', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  try {
    const body = (req.body || {}) as Record<string, unknown>;
    const rawDays = typeof body.trimColdLogsDays === 'number' && Number.isFinite(body.trimColdLogsDays)
      ? Math.max(0, Math.min(3650, Math.round(body.trimColdLogsDays)))
      : 0;
    const vacuumFull = body.vacuumFull !== false;

    const report = await purgeSupabaseBloatAndVacuum({
      trimColdLogsDays: rawDays > 0 ? rawDays : undefined,
      vacuumFull,
    });

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_DATABASE_PURGE_BLOAT_VACUUM',
      targetType: 'database',
      details: { ...report },
    });

    res.json({
      report,
      overview: getDualStorageOverview(),
      inventory: await queryDatabaseInventoryFromSupabase(getDatabaseInventory()),
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur purge & compactage Supabase.' });
  }
});

// Pricing Rules Matrix CRUD (Multi-Criteria Engine Configuration + Agency Rate Option)
workspaceRouter.get('/admin/pricing-rules', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const db = getDb();
    const rules = db.prepare('SELECT * FROM pricing_rules ORDER BY country_code ASC, is_agency_rate DESC, channel_type ASC, billing_model ASC').all();
    res.json({ rules });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture règles tarifaires.' });
  }
});

workspaceRouter.post('/admin/pricing-rules', authenticateSession, requireCapability('manage_pricing_matrix', 'super_admin', 'ops_admin', 'finance_admin', 'financier'), async (req: AuthRequest, res) => {
  try {
    const {
      countryCode,
      region,
      city,
      ageBracket,
      gender,
      interest,
      channelType,
      billingModel,
      minRateMinor,
      recommendedRateMinor,
      maxRateMinor,
      isAgencyRate,
      agencyPriceMinor,
      currency,
      taxRatePercent,
    } = req.body ?? {};
    if (!countryCode || !channelType || !billingModel || minRateMinor === undefined) {
      res.status(400).json({ error: 'Champs obligatoires manquants pour la règle de prix.' });
      return;
    }
    const db = getDb();
    const id = randomUUID();
    const now = new Date().toISOString();
    const isAg = Boolean(isAgencyRate) ? 1 : 0;
    const agPrice =
      isAg && agencyPriceMinor !== undefined && agencyPriceMinor !== null && String(agencyPriceMinor) !== ''
        ? Math.max(0, Math.round(Number(agencyPriceMinor)))
        : null;

    db.prepare(`
      INSERT INTO pricing_rules (
        id, country_code, region, city, age_bracket, gender, interest,
        channel_type, billing_model, min_rate_minor, recommended_rate_minor, max_rate_minor,
        is_agency_rate, agency_price_minor, currency, tax_rate_percent, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      id,
      String(countryCode).toUpperCase(),
      String(region || 'ALL').trim() || 'ALL',
      String(city || 'ALL').trim() || 'ALL',
      String(ageBracket || 'ALL').trim() || 'ALL',
      String(gender || 'ALL').trim() || 'ALL',
      String(interest || 'ALL').trim() || 'ALL',
      String(channelType),
      String(billingModel).toLowerCase(),
      Number(minRateMinor),
      Number(recommendedRateMinor || minRateMinor),
      Number(maxRateMinor || minRateMinor * 5),
      isAg,
      agPrice,
      String(currency || 'XOF').toUpperCase(),
      Number(taxRatePercent || 0),
      now,
      now
    );
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_PRICING_RULE_CREATED',
      targetType: 'pricing_rule',
      targetId: id,
      details: req.body,
    });
    invalidateDynamicConfigCache(['pricing_rules']);
    await syncTablesToPostgresNow(['pricing_rules']);
    res.status(201).json({ id, created: true });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur création règle tarifaire.' });
  }
});

workspaceRouter.put('/admin/pricing-rules/:id', authenticateSession, requireCapability('manage_pricing_matrix', 'super_admin', 'ops_admin', 'finance_admin', 'financier'), async (req: AuthRequest, res) => {
  const {
    countryCode,
    region,
    city,
    ageBracket,
    gender,
    interest,
    channelType,
    billingModel,
    minRateMinor,
    recommendedRateMinor,
    maxRateMinor,
    isAgencyRate,
    agencyPriceMinor,
    currency,
    taxRatePercent,
    active,
  } = req.body ?? {};
  const db = getDb();
  const now = new Date().toISOString();
  const hasAgencyPrice = agencyPriceMinor !== undefined && agencyPriceMinor !== null && String(agencyPriceMinor) !== '';
  const clearAgencyPrice = isAgencyRate === false;
  db.prepare(`
    UPDATE pricing_rules
    SET country_code = COALESCE(?, country_code),
        region = COALESCE(?, region),
        city = COALESCE(?, city),
        age_bracket = COALESCE(?, age_bracket),
        gender = COALESCE(?, gender),
        interest = COALESCE(?, interest),
        channel_type = COALESCE(?, channel_type),
        billing_model = COALESCE(?, billing_model),
        min_rate_minor = COALESCE(?, min_rate_minor),
        recommended_rate_minor = COALESCE(?, recommended_rate_minor),
        max_rate_minor = COALESCE(?, max_rate_minor),
        is_agency_rate = COALESCE(?, is_agency_rate),
        agency_price_minor = CASE WHEN ? = 1 THEN NULL WHEN ? = 1 THEN ? ELSE agency_price_minor END,
        currency = COALESCE(?, currency),
        tax_rate_percent = COALESCE(?, tax_rate_percent),
        active = COALESCE(?, active),
        updated_at = ?
    WHERE id = ?
  `).run(
    countryCode ? String(countryCode).toUpperCase() : null,
    region !== undefined ? String(region).trim() || 'ALL' : null,
    city !== undefined ? String(city).trim() || 'ALL' : null,
    ageBracket !== undefined ? String(ageBracket).trim() || 'ALL' : null,
    gender !== undefined ? String(gender).trim() || 'ALL' : null,
    interest !== undefined ? String(interest).trim() || 'ALL' : null,
    channelType ? String(channelType) : null,
    billingModel ? String(billingModel).toLowerCase() : null,
    minRateMinor !== undefined ? Number(minRateMinor) : null,
    recommendedRateMinor !== undefined ? Number(recommendedRateMinor) : null,
    maxRateMinor !== undefined ? Number(maxRateMinor) : null,
    isAgencyRate !== undefined ? (isAgencyRate ? 1 : 0) : null,
    clearAgencyPrice ? 1 : 0,
    hasAgencyPrice ? 1 : 0,
    hasAgencyPrice ? Math.max(0, Math.round(Number(agencyPriceMinor))) : null,
    currency ? String(currency).toUpperCase() : null,
    taxRatePercent !== undefined ? Number(taxRatePercent) : null,
    active !== undefined ? (active ? 1 : 0) : null,
    now,
    req.params.id
  );
  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'ADMIN_PRICING_RULE_UPDATED',
    targetType: 'pricing_rule',
    targetId: req.params.id,
    details: req.body,
  });
  invalidateDynamicConfigCache(['pricing_rules']);
  await syncTablesToPostgresNow(['pricing_rules']);
  res.json({ updated: true });
});

workspaceRouter.delete('/admin/pricing-rules/:id', authenticateSession, requireCapability('manage_pricing_matrix', 'super_admin', 'finance_admin', 'financier'), async (req: AuthRequest, res) => {
  try {
    const db = getDb();
    db.prepare('DELETE FROM pricing_rules WHERE id = ?').run(req.params.id);
    invalidateDynamicConfigCache(['pricing_rules']);
    await deleteRemotePostgresRow('pricing_rules', req.params.id);
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_PRICING_RULE_DELETED',
      targetType: 'pricing_rule',
      targetId: req.params.id,
    });
    res.json({ deleted: true });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression règle tarifaire.' });
  }
});

workspaceRouter.get('/admin/currency-policies', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const { policies, list } = getCurrencyPricingPolicies();
    res.json({ policies, list });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement politiques de devises.' });
  }
});

workspaceRouter.put(
  '/admin/currency-policies/:currency',
  authenticateSession,
  requireCapability('manage_pricing_matrix', 'super_admin', 'ops_admin', 'finance_admin', 'financier'),
  async (req: AuthRequest, res) => {
    try {
      const currency = String(req.params.currency || '').toUpperCase().trim();
      const b = req.body ?? {};
      const updated = updateCurrencyPricingPolicy(
        currency,
        {
          minCpvMinor: b.minCpvMinor !== undefined ? Number(b.minCpvMinor) : undefined,
          minCpmMinor: b.minCpmMinor !== undefined ? Number(b.minCpmMinor) : undefined,
          minPublisherNetCpvMinor:
            b.minPublisherNetCpvMinor !== undefined ? Number(b.minPublisherNetCpvMinor) : undefined,
          minCpcMinor: b.minCpcMinor !== undefined ? Number(b.minCpcMinor) : undefined,
          minCpdMinor: b.minCpdMinor !== undefined ? Number(b.minCpdMinor) : undefined,
          promoMinPayoutMinor: b.promoMinPayoutMinor !== undefined ? Number(b.promoMinPayoutMinor) : undefined,
          standardMinPayoutMinor: b.standardMinPayoutMinor !== undefined ? Number(b.standardMinPayoutMinor) : undefined,
          fastTrackMaxMinor: b.fastTrackMaxMinor !== undefined ? Number(b.fastTrackMaxMinor) : undefined,
          sampleBudgetMinor: b.sampleBudgetMinor !== undefined ? Number(b.sampleBudgetMinor) : undefined,
        },
        { syncMatchingPricingRules: b.syncMatchingPricingRules !== false }
      );
      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_CURRENCY_POLICY_UPDATED',
        targetType: 'system_settings',
        targetId: updated.currency,
        details: { ...updated },
      });
      invalidateSiteSettingsRamCache();
      invalidateDynamicConfigCache(['system_settings', 'pricing_rules', 'countries_compliance']);
      await syncTablesToPostgresNow(['system_settings', 'pricing_rules', 'countries_compliance']);
      broadcastGlobalEvent('system:config_updated', { scope: 'currency_pricing' });
      res.json({ policy: updated });
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur mise à jour politique de devise.' });
    }
  }
);

// Admin 30-Day Real Analytics, Dual Conversion Funnel, Acquisition, Fraud Savings & Operational Radar
workspaceRouter.get('/admin/analytics/time-series', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'admin_analytics_ts',
      [
        'publisher_profiles',
        'campaigns',
        'reservations',
        'tracking_events',
        'worth_proofs',
        'worth_decisions',
        'ledger_transactions',
        'ledger_entries',
        'genuis_analytics_events',
        'legal_forensic_incidents',
        'payouts',
      ],
      20_000
    );
    const db = getDb();

    const directoryReachTotal = (
      db.prepare('SELECT COALESCE(SUM(declared_audience_size), 0) as s FROM publisher_profiles').get() as { s: number }
    ).s;
    const activeCampaignReach = (
      db
        .prepare(
          `SELECT COALESCE(SUM(pp.declared_audience_size), 0) as s
           FROM publisher_profiles pp
           WHERE pp.id IN (
             SELECT DISTINCT publisher_id
             FROM reservations
             WHERE status IN ('accepted', 'published_declared', 'completed')
           )`
        )
        .get() as { s: number }
    ).s;
    const reportedViewsTotal = (
      db
        .prepare(
          "SELECT COALESCE(SUM(reported_views), 0) as s FROM reservations WHERE status IN ('accepted', 'published_declared', 'completed')"
        )
        .get() as { s: number }
    ).s;
    const trackedImpressionsTotal = (
      db.prepare("SELECT COUNT(*) as c FROM tracking_events WHERE event_type = 'impression' AND status = 'validated'").get() as {
        c: number;
      }
    ).c;
    const reservationVerifiedViews = (
      db
        .prepare(
          `SELECT COALESCE(SUM(
             CASE
               WHEN r.verified_views > 0 THEN r.verified_views
               ELSE COALESCE((
                 SELECT SUM(wp.validated_billable_views)
                 FROM worth_proofs wp
                 WHERE wp.reservation_id = r.id AND wp.decision_code IN ('A', 'B', 'C')
               ), 0)
             END
           ), 0) as s
           FROM reservations r
           WHERE r.status IN ('accepted', 'published_declared', 'completed')`
        )
        .get() as { s: number }
    ).s;
    const verifiedViewsTotal = reservationVerifiedViews + trackedImpressionsTotal;
    const clicksTotal = (
      db.prepare("SELECT COUNT(*) as c FROM tracking_events WHERE event_type = 'click'").get() as { c: number }
    ).c;
    const validClicksTotal = (
      db.prepare("SELECT COUNT(*) as c FROM tracking_events WHERE event_type = 'click' AND status = 'validated'").get() as {
        c: number;
      }
    ).c;
    const leadsTotal = (
      db.prepare("SELECT COUNT(*) as c FROM tracking_events WHERE event_type = 'lead' AND status = 'validated'").get() as {
        c: number;
      }
    ).c;
    const conversionsTotal = (
      db
        .prepare("SELECT COUNT(*) as c FROM tracking_events WHERE event_type = 'conversion' AND status = 'validated'")
        .get() as { c: number }
    ).c;
    const fraudBlockedTotal = (
      db.prepare("SELECT COUNT(*) as c FROM tracking_events WHERE is_bot_flagged = 1 OR status = 'rejected'").get() as {
        c: number;
      }
    ).c;

    // Dual Funnel: Notoriété P3 (CPV/CPM/CPD/FORFAIT) vs Performance P4 (CPC/CPL/CPA/HYBRIDE)
    const buildModelGroupFunnel = (models: string[]) => {
      const placeholders = models.map(() => '?').join(', ');
      const campRow = db
        .prepare(
          `SELECT COUNT(*) as c FROM campaigns WHERE UPPER(billing_model) IN (${placeholders}) AND status IN ('active', 'completed', 'paused')`
        )
        .get(...models) as { c: number };
      const resRow = db
        .prepare(
          `SELECT
             COUNT(*) as total_res,
             COUNT(CASE WHEN r.status IN ('published_declared', 'completed') THEN 1 END) as published_res,
             COALESCE(SUM(CASE WHEN r.status IN ('accepted', 'published_declared', 'completed') THEN r.reported_views ELSE 0 END), 0) as reported_views,
             COALESCE(SUM(CASE WHEN r.status IN ('accepted', 'published_declared', 'completed') THEN
               CASE WHEN r.verified_views > 0 THEN r.verified_views ELSE COALESCE((
                 SELECT SUM(wp.validated_billable_views) FROM worth_proofs wp WHERE wp.reservation_id = r.id AND wp.decision_code IN ('A','B','C')
               ), 0) END
             ELSE 0 END), 0) as verified_views
           FROM reservations r
           JOIN campaigns c ON c.id = r.campaign_id
           WHERE UPPER(c.billing_model) IN (${placeholders})`
        )
        .get(...models) as {
        total_res: number;
        published_res: number;
        reported_views: number;
        verified_views: number;
      };
      const reachRow = db
        .prepare(
          `SELECT COALESCE(SUM(pp.declared_audience_size), 0) as reach
           FROM publisher_profiles pp
           WHERE pp.id IN (
             SELECT DISTINCT r.publisher_id
             FROM reservations r
             JOIN campaigns c ON c.id = r.campaign_id
             WHERE UPPER(c.billing_model) IN (${placeholders})
               AND r.status IN ('accepted', 'published_declared', 'completed')
           )`
        )
        .get(...models) as { reach: number };
      const evRow = db
        .prepare(
          `SELECT
             COUNT(CASE WHEN te.event_type = 'impression' AND te.status = 'validated' THEN 1 END) as impressions,
             COUNT(CASE WHEN te.event_type = 'click' THEN 1 END) as clicks,
             COUNT(CASE WHEN te.event_type = 'click' AND te.status = 'validated' THEN 1 END) as valid_clicks,
             COUNT(CASE WHEN te.event_type = 'lead' AND te.status = 'validated' THEN 1 END) as leads,
             COUNT(CASE WHEN te.event_type = 'conversion' AND te.status = 'validated' THEN 1 END) as conversions,
             COUNT(CASE WHEN te.is_bot_flagged = 1 OR te.status = 'rejected' THEN 1 END) as fraud_blocked,
             COALESCE(SUM(CASE WHEN te.event_type = 'conversion' AND te.status = 'validated' THEN te.conversion_value_minor ELSE 0 END), 0) as revenue_minor,
             COALESCE(SUM(CASE WHEN te.status = 'validated' THEN te.payout_minor + te.commission_minor ELSE 0 END), 0) as track_settled_minor
           FROM tracking_events te
           JOIN campaigns c ON c.id = te.campaign_id
           WHERE UPPER(c.billing_model) IN (${placeholders})`
        )
        .get(...models) as {
        impressions: number;
        clicks: number;
        valid_clicks: number;
        leads: number;
        conversions: number;
        fraud_blocked: number;
        revenue_minor: number;
        track_settled_minor: number;
      };
      const worthSettled = (
        db
          .prepare(
            `SELECT COALESCE(SUM(wd.gross_settlement_minor), 0) as s
             FROM worth_decisions wd
             JOIN worth_proofs wp ON wp.id = wd.proof_id
             JOIN campaigns c ON c.id = wp.campaign_id
             WHERE UPPER(c.billing_model) IN (${placeholders})`
          )
          .get(...models) as { s: number }
      ).s;
      const ledgerSettled = (
        db
          .prepare(
            `SELECT COALESCE(SUM(le.amount_minor), 0) as s
             FROM ledger_transactions lt
             JOIN ledger_entries le ON le.transaction_id = lt.id
             JOIN reservations r ON r.id = lt.reference_id
             JOIN campaigns c ON c.id = r.campaign_id
             WHERE lt.tx_type IN ('FORFAIT_RESERVATION_SETTLEMENT', 'CPD_DAILY_SETTLEMENT')
               AND lt.reference_type = 'reservation'
               AND le.bucket = 'spent_minor'
               AND le.direction = 'CREDIT'
               AND UPPER(c.billing_model) IN (${placeholders})`
          )
          .get(...models) as { s: number }
      ).s;

      return {
        campaignsCount: campRow.c || 0,
        reservationsCount: resRow.total_res || 0,
        publishedCount: resRow.published_res || 0,
        reach: Math.max(reachRow.reach || 0, resRow.reported_views || 0),
        reportedViews: resRow.reported_views || 0,
        verifiedViews: (resRow.verified_views || 0) + (evRow.impressions || 0),
        clicks: evRow.clicks || 0,
        validClicks: evRow.valid_clicks || 0,
        leads: evRow.leads || 0,
        conversions: evRow.conversions || 0,
        fraudBlocked: evRow.fraud_blocked || 0,
        revenueMinor: evRow.revenue_minor || 0,
        settledMinor: (evRow.track_settled_minor || 0) + (worthSettled || 0) + (ledgerSettled || 0),
      };
    };

    const awarenessFunnel = buildModelGroupFunnel(['CPV', 'CPM', 'CPD', 'FORFAIT']);
    const performanceFunnel = buildModelGroupFunnel(['CPC', 'CPL', 'CPA', 'HYBRIDE']);

    // Platform Acquisition Funnel (Plateforme)
    const acqVisitors = (
      db.prepare('SELECT COUNT(DISTINCT COALESCE(session_hash, id)) as c FROM genuis_analytics_events').get() as {
        c: number;
      }
    ).c;
    const acqAuthViews = (
      db
        .prepare("SELECT COUNT(*) as c FROM genuis_analytics_events WHERE event_type IN ('auth_view', 'cta_click')")
        .get() as { c: number }
    ).c;
    const acqRegisteredUsers = (
      db
        .prepare("SELECT COUNT(*) as c FROM users WHERE status = 'active' AND role IN ('advertiser', 'publisher', 'agency')")
        .get() as { c: number }
    ).c;
    const acqVerifiedPublishers = (
      db.prepare("SELECT COUNT(*) as c FROM publisher_profiles WHERE verification_status = 'verified'").get() as {
        c: number;
      }
    ).c;
    const acqFundedAdvertisers = (
      db
        .prepare(
          "SELECT COUNT(DISTINCT owner_id) as c FROM wallets WHERE owner_type IN ('advertiser', 'agency') AND (available_minor + reserved_minor + spent_minor) > 0"
        )
        .get() as { c: number }
    ).c;
    const acqActiveCampaigns = (
      db.prepare("SELECT COUNT(*) as c FROM campaigns WHERE status IN ('active', 'completed', 'paused')").get() as {
        c: number;
      }
    ).c;

    // Anti-fraud leak breakdown & escrow savings
    const botFlagged = (
      db.prepare('SELECT COUNT(*) as c FROM tracking_events WHERE is_bot_flagged = 1').get() as { c: number }
    ).c;
    const vpnOrProxyBlocked = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM tracking_events WHERE status = 'rejected' AND (UPPER(COALESCE(rejection_reason, '')) LIKE '%VPN%' OR UPPER(COALESCE(rejection_reason, '')) LIKE '%PROXY%' OR UPPER(COALESCE(rejection_reason, '')) LIKE '%GEO%' OR UPPER(COALESCE(rejection_reason, '')) LIKE '%DATACENTER%')"
        )
        .get() as { c: number }
    ).c;
    const burstBlocked = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM tracking_events WHERE status = 'rejected' AND UPPER(COALESCE(rejection_reason, '')) LIKE '%BURST%'"
        )
        .get() as { c: number }
    ).c;
    const duplicateReplays =
      (
        db
          .prepare(
            "SELECT COALESCE(SUM(COALESCE(occurrence_count, 1)), 0) as c FROM legal_forensic_incidents WHERE method_code = 'DUPLICATE_REPLAY_IGNORED'"
          )
          .get() as { c: number }
      ).c +
      (
        db
          .prepare(
            "SELECT COUNT(*) as c FROM tracking_events WHERE status = 'rejected' AND UPPER(COALESCE(rejection_reason, '')) LIKE '%DUPLICATE%'"
          )
          .get() as { c: number }
      ).c;
    const worthRejectedProofs = (
      db.prepare("SELECT COUNT(*) as c FROM worth_proofs WHERE decision_code IN ('E', 'F')").get() as { c: number }
    ).c;
    const blockedClickSavingsMinor = (
      db
        .prepare(
          `SELECT COALESCE(SUM(c.unit_price_minor), 0) as s
           FROM tracking_events te
           JOIN campaigns c ON c.id = te.campaign_id
           WHERE (te.is_bot_flagged = 1 OR te.status = 'rejected')
             AND UPPER(c.billing_model) IN ('CPC', 'CPL', 'CPA', 'HYBRIDE')`
        )
        .get() as { s: number }
    ).s;
    const rejectedWorthSavingsMinor = (
      db
        .prepare(
          `SELECT COALESCE(SUM(wp.declared_views_count * c.unit_price_minor), 0) as s
           FROM worth_proofs wp
           JOIN campaigns c ON c.id = wp.campaign_id
           WHERE wp.decision_code IN ('E', 'F') AND UPPER(c.billing_model) IN ('CPV', 'CPM')`
        )
        .get() as { s: number }
    ).s;

    // All 8 Billing Models Breakdown
    const ALL_MODELS = ['CPV', 'CPM', 'CPC', 'CPL', 'CPA', 'CPD', 'FORFAIT', 'HYBRIDE'];
    const billingModelBreakdown = ALL_MODELS.map((model) => {
      const m = buildModelGroupFunnel([model]);
      return {
        model,
        ...m,
      };
    });

    // Operational Velocity Metrics
    const avgPublishDelayRow = db
      .prepare(
        `SELECT AVG((julianday(published_declared_at) - julianday(created_at)) * 24.0) as avg_h
         FROM reservations
         WHERE published_declared_at IS NOT NULL AND published_declared_at != ''`
      )
      .get() as { avg_h: number | null };
    const avgFirstClickRow = db
      .prepare(
        `SELECT AVG(first_delay_h) as avg_h
         FROM (
           SELECT (julianday(MIN(te.created_at)) - julianday(r.published_declared_at)) * 24.0 as first_delay_h
           FROM reservations r
           JOIN tracking_events te ON te.campaign_id = r.campaign_id AND te.publisher_id = r.publisher_id
           WHERE r.published_declared_at IS NOT NULL AND te.status = 'validated' AND te.event_type = 'click'
           GROUP BY r.id
           HAVING first_delay_h >= 0
         )`
      )
      .get() as { avg_h: number | null };
    const avgPayoutHoursRow = db
      .prepare(
        `SELECT AVG((julianday(updated_at) - julianday(created_at)) * 24.0) as avg_h
         FROM payouts
         WHERE status = 'completed'`
      )
      .get() as { avg_h: number | null };
    const pendingPayoutsCount = (
      db.prepare("SELECT COUNT(*) as c FROM payouts WHERE status IN ('requested', 'first_approved', 'processing')").get() as {
        c: number;
      }
    ).c;

    // Golden Hours Heatmap (00..23)
    const hourRows = db
      .prepare(
        `SELECT
           substr(created_at, 12, 2) as h,
           COUNT(CASE WHEN event_type = 'click' THEN 1 END) as clicks,
           COUNT(CASE WHEN event_type = 'lead' THEN 1 END) as leads,
           COUNT(CASE WHEN event_type = 'conversion' THEN 1 END) as conversions
         FROM tracking_events
         WHERE status = 'validated' AND length(created_at) >= 13
         GROUP BY h`
      )
      .all() as Array<{ h: string; clicks: number; leads: number; conversions: number }>;
    const hourMap = new Map(hourRows.map((r) => [r.h, r]));
    const goldenHoursHeatmap = Array.from({ length: 24 }, (_, idx) => {
      const hStr = String(idx).padStart(2, '0');
      const row = hourMap.get(hStr);
      const clicks = row?.clicks || 0;
      const leads = row?.leads || 0;
      const conversions = row?.conversions || 0;
      return {
        hour: idx,
        label: `${hStr}h`,
        clicks,
        leads,
        conversions,
        totalInteractions: clicks + leads + conversions,
      };
    });

    // Automated Anomaly Radar (real database alerts)
    const anomalies: Array<{
      id: string;
      severity: 'high' | 'medium' | 'info';
      title: string;
      detail: string;
      metricValue: string;
    }> = [];

    const outlierCtrRes = db
      .prepare(
        `SELECT r.id, c.title, pp.public_name, r.reported_views,
                (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = r.campaign_id AND te.publisher_id = r.publisher_id AND te.event_type = 'click' AND te.status = 'validated') as valid_clicks
         FROM reservations r
         JOIN campaigns c ON c.id = r.campaign_id
         JOIN publisher_profiles pp ON pp.id = r.publisher_id
         WHERE r.status IN ('published_declared', 'completed') AND r.reported_views > 0
         ORDER BY valid_clicks DESC
         LIMIT 5`
      )
      .all() as Array<{ id: string; title: string; public_name: string; reported_views: number; valid_clicks: number }>;
    for (const r of outlierCtrRes) {
      if (r.valid_clicks >= 5 && r.valid_clicks / Math.max(1, r.reported_views) > 0.35) {
        const ctr = ((r.valid_clicks / r.reported_views) * 100).toFixed(1);
        anomalies.push({
          id: `ctr_${r.id}`,
          severity: 'high',
          title: `CTR atypique sur "${r.title}"`,
          detail: `Éditeur ${r.public_name} : ${r.valid_clicks} clics validés pour ${r.reported_views} vues déclarées.`,
          metricValue: `${ctr}% CTR`,
        });
      }
    }

    const zeroClickHighViews = db
      .prepare(
        `SELECT r.id, c.title, pp.public_name, r.reported_views
         FROM reservations r
         JOIN campaigns c ON c.id = r.campaign_id
         JOIN publisher_profiles pp ON pp.id = r.publisher_id
         WHERE r.status IN ('published_declared', 'completed')
           AND r.reported_views >= 200
           AND NOT EXISTS (
             SELECT 1 FROM tracking_events te
             WHERE te.campaign_id = r.campaign_id AND te.publisher_id = r.publisher_id AND te.status = 'validated'
           )
         LIMIT 3`
      )
      .all() as Array<{ id: string; title: string; public_name: string; reported_views: number }>;
    for (const z of zeroClickHighViews) {
      anomalies.push({
        id: `noclick_${z.id}`,
        severity: 'medium',
        title: `Audience élevée sans clic traçable`,
        detail: `"${z.title}" (${z.public_name}) affiche ${z.reported_views} vues mais 0 clic validé.`,
        metricValue: `${z.reported_views} vues / 0 clic`,
      });
    }

    const openCasesCount = (
      db.prepare("SELECT COUNT(*) as c FROM worth_cases WHERE status IN ('open', 'investigating', 'appealed')").get() as {
        c: number;
      }
    ).c;
    if (openCasesCount > 0) {
      anomalies.push({
        id: 'worth_open_cases',
        severity: 'high',
        title: `${openCasesCount} dossier(s) WORTH en arbitrage`,
        detail: `Preuves visuelles en file de contrôle ou contestation éditeur nécessitant revue admin.`,
        metricValue: `${openCasesCount} cas`,
      });
    }

    const agingPayoutsCount = (
      db
        .prepare(
          "SELECT COUNT(*) as c FROM payouts WHERE status IN ('requested', 'first_approved') AND (julianday('now') - julianday(created_at)) * 24.0 > 24.0"
        )
        .get() as { c: number }
    ).c;
    if (agingPayoutsCount > 0) {
      anomalies.push({
        id: 'aging_payouts',
        severity: 'medium',
        title: `Retraits éditeurs hors SLA 24h`,
        detail: `${agingPayoutsCount} demande(s) de paiement dépassent le délai cible de 24h.`,
        metricValue: `${agingPayoutsCount} SLA > 24h`,
      });
    }

    // 30-day Time Series covering ALL 8 billing models
    const days: Array<{
      date: string;
      label: string;
      spendMinor: number;
      revenueMinor: number;
      clicks: number;
      validClicks: number;
      leads: number;
      impressions: number;
      conversions: number;
      fraudBlocked: number;
    }> = [];

    const now = new Date();
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 3600 * 1000);
      const dateStr = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });

      const dayStats = db
        .prepare(
          `SELECT
             COUNT(CASE WHEN event_type = 'impression' AND status = 'validated' THEN 1 END) as impressions,
             COUNT(CASE WHEN event_type = 'click' THEN 1 END) as clicks,
             COUNT(CASE WHEN event_type = 'click' AND status = 'validated' THEN 1 END) as valid_clicks,
             COUNT(CASE WHEN event_type = 'lead' AND status = 'validated' THEN 1 END) as leads,
             COUNT(CASE WHEN event_type = 'conversion' AND status = 'validated' THEN 1 END) as conversions,
             COUNT(CASE WHEN is_bot_flagged = 1 OR status = 'rejected' THEN 1 END) as fraud_blocked,
             COALESCE(SUM(CASE WHEN event_type = 'conversion' AND status = 'validated' THEN conversion_value_minor ELSE 0 END), 0) as rev,
             COALESCE(SUM(CASE WHEN status = 'validated' THEN payout_minor + commission_minor ELSE 0 END), 0) as track_spend
           FROM tracking_events
           WHERE created_at LIKE ?`
        )
        .get(`${dateStr}%`) as {
        impressions: number;
        clicks: number;
        valid_clicks: number;
        leads: number;
        conversions: number;
        fraud_blocked: number;
        rev: number;
        track_spend: number;
      };

      const worthDaySpend = (
        db
          .prepare(
            `SELECT COALESCE(SUM(gross_settlement_minor), 0) as spent
             FROM worth_decisions
             WHERE decided_at LIKE ?`
          )
          .get(`${dateStr}%`) as { spent: number }
      ).spent;

      const ledgerDaySpend = (
        db
          .prepare(
            `SELECT COALESCE(SUM(le.amount_minor), 0) as spent
             FROM ledger_transactions lt
             JOIN ledger_entries le ON le.transaction_id = lt.id
             WHERE lt.tx_type IN ('FORFAIT_RESERVATION_SETTLEMENT', 'CPD_DAILY_SETTLEMENT')
               AND le.bucket = 'spent_minor'
               AND le.direction = 'CREDIT'
               AND lt.created_at LIKE ?`
          )
          .get(`${dateStr}%`) as { spent: number }
      ).spent;

      days.push({
        date: dateStr,
        label,
        spendMinor: (dayStats.track_spend || 0) + (worthDaySpend || 0) + (ledgerDaySpend || 0),
        revenueMinor: dayStats.rev || 0,
        clicks: dayStats.clicks || 0,
        validClicks: dayStats.valid_clicks || 0,
        leads: dayStats.leads || 0,
        impressions: dayStats.impressions || 0,
        conversions: dayStats.conversions || 0,
        fraudBlocked: dayStats.fraud_blocked || 0,
      });
    }

    res.json({
      funnel: {
        reach: Math.max(activeCampaignReach, reportedViewsTotal),
        directoryReach: directoryReachTotal,
        activeCampaignReach,
        reportedViews: reportedViewsTotal,
        verifiedViews: verifiedViewsTotal,
        clicks: clicksTotal,
        validClicks: validClicksTotal,
        leads: leadsTotal,
        conversions: conversionsTotal,
        fraudBlocked: fraudBlockedTotal,
      },
      awarenessFunnel,
      performanceFunnel,
      acquisitionFunnel: {
        visitors: acqVisitors,
        authViews: acqAuthViews,
        registeredUsers: acqRegisteredUsers,
        verifiedPublishers: acqVerifiedPublishers,
        fundedAdvertisers: acqFundedAdvertisers,
        activeCampaigns: acqActiveCampaigns,
      },
      leakAndSavings: {
        botFlagged,
        vpnOrProxyBlocked,
        burstBlocked,
        duplicateReplays,
        worthRejectedProofs,
        savedBudgetMinor: (blockedClickSavingsMinor || 0) + (rejectedWorthSavingsMinor || 0),
      },
      billingModelBreakdown,
      velocityMetrics: {
        avgPublishDelayHours: avgPublishDelayRow.avg_h != null ? Number(avgPublishDelayRow.avg_h.toFixed(1)) : null,
        avgTimeToFirstClickHours: avgFirstClickRow.avg_h != null ? Number(avgFirstClickRow.avg_h.toFixed(1)) : null,
        avgPayoutProcessingHours: avgPayoutHoursRow.avg_h != null ? Number(avgPayoutHoursRow.avg_h.toFixed(1)) : null,
        pendingPayoutsCount,
      },
      goldenHoursHeatmap,
      anomalies,
      days,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur analytique.' });
  }
});

// Advertiser Profile Management & Brand Configuration
workspaceRouter.get('/advertiser/profile', authenticateSession, requireRoles('advertiser', 'agency', 'super_admin'), async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      `advertiser_profile:${req.user!.id}`,
      ['advertiser_profiles', 'users', 'organizations', 'organization_members'],
      15_000
    );
    const db = getDb();
    let profile = db.prepare('SELECT * FROM advertiser_profiles WHERE user_id = ?').get(req.user!.id) as Record<string, unknown> | undefined;
    if (!profile) {
      const id = randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO advertiser_profiles (id, user_id, company_name, sector, brand_color, country_code, created_at, updated_at)
        VALUES (?, ?, ?, 'Commerce', '#059669', ?, ?, ?)
      `).run(id, req.user!.id, req.user!.fullName || 'Entreprise', req.user!.countryCode || 'BJ', now, now);
      profile = db.prepare('SELECT * FROM advertiser_profiles WHERE user_id = ?').get(req.user!.id) as Record<string, unknown>;
      schedulePostgresTablesSync(['advertiser_profiles'], 200);
    }

    const userRow = db
      .prepare('SELECT id, full_name, email, phone, country_code FROM users WHERE id = ?')
      .get(req.user!.id) as { id: string; full_name: string; email: string; phone: string | null; country_code: string } | undefined;

    const org = db.prepare(`
      SELECT o.*, om.member_role FROM organizations o
      JOIN organization_members om ON om.organization_id = o.id
      WHERE om.user_id = ? LIMIT 1
    `).get(req.user!.id);

    res.json({
      profile,
      payoutPreference: getUserPayoutPreference(req.user!.id),
      user: userRow
        ? {
            id: userRow.id,
            fullName: userRow.full_name,
            email: userRow.email,
            phone: userRow.phone,
            countryCode: userRow.country_code,
          }
        : null,
      organization: org || null,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement profil annonceur.' });
  }
});

workspaceRouter.put('/advertiser/profile', authenticateSession, requireRoles('advertiser', 'agency', 'super_admin'), (req: AuthRequest, res) => {
  const { fullName, companyName, sector, websiteUrl, logoUrl, brandColor, city, taxId, billingAddress, phone, payoutPreference } = req.body ?? {};
  const db = getDb();
  const now = new Date().toISOString();

  if (fullName && String(fullName).trim()) {
    db.prepare('UPDATE users SET full_name = ?, updated_at = ? WHERE id = ?').run(String(fullName).trim(), now, req.user!.id);
  }
  if (phone !== undefined && phone !== null && String(phone).trim()) {
    const cleanPhone = String(phone).trim();
    const conflict = db.prepare('SELECT id FROM users WHERE phone = ? AND id != ?').get(cleanPhone, req.user!.id);
    if (!conflict) {
      db.prepare('UPDATE users SET phone = ?, updated_at = ? WHERE id = ?').run(cleanPhone, now, req.user!.id);
    }
  }

  if (payoutPreference && (payoutPreference.provider || payoutPreference.account)) {
    upsertUserPayoutPreference(req.user!.id, {
      methodType: payoutPreference.methodType,
      provider: payoutPreference.provider,
      account: payoutPreference.account,
      accountName: payoutPreference.accountName,
    });
  }

  db.prepare(`
    INSERT INTO advertiser_profiles (id, user_id, company_name, sector, website_url, logo_url, brand_color, city, tax_id, billing_address, phone, country_code, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_id) DO UPDATE SET
      company_name = COALESCE(excluded.company_name, advertiser_profiles.company_name),
      sector = COALESCE(excluded.sector, advertiser_profiles.sector),
      website_url = excluded.website_url,
      logo_url = excluded.logo_url,
      brand_color = COALESCE(excluded.brand_color, advertiser_profiles.brand_color),
      city = excluded.city,
      tax_id = excluded.tax_id,
      billing_address = excluded.billing_address,
      phone = excluded.phone,
      updated_at = excluded.updated_at
  `).run(
    randomUUID(),
    req.user!.id,
    companyName || fullName || req.user!.fullName,
    sector || 'Commerce',
    websiteUrl || null,
    logoUrl || null,
    brandColor || '#059669',
    city || null,
    taxId || null,
    billingAddress || null,
    phone || null,
    req.user!.countryCode || 'BJ',
    now,
    now
  );

  invalidateSessionCache(undefined, req.user!.id);
  schedulePostgresTablesSync(['users', 'advertiser_profiles'], 150);
  res.json({ updated: true, payoutPreference: getUserPayoutPreference(req.user!.id) });
});

// Advertiser Resubmit Campaign after Correction
workspaceRouter.put('/advertiser/campaigns/:id/resubmit', authenticateSession, requireRoles('advertiser', 'agency', 'super_admin'), (req: AuthRequest, res) => {
  const db = getDb();
  const camp = db.prepare('SELECT id, advertiser_user_id, status, moderation_status FROM campaigns WHERE id = ?').get(req.params.id) as
    | { id: string; advertiser_user_id: string; status: string; moderation_status: string }
    | undefined;

  if (!camp || (camp.advertiser_user_id !== req.user!.id && !ADMIN_ROLES.includes(req.user!.role))) {
    res.status(403).json({ error: 'Accès interdit à cette campagne.' });
    return;
  }

  const { title, creative, targeting, budgetTotalMinor } = req.body ?? {};
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE campaigns
    SET title = COALESCE(?, title),
        creative_json = CASE WHEN ? IS NOT NULL THEN ? ELSE creative_json END,
        targeting_json = CASE WHEN ? IS NOT NULL THEN ? ELSE targeting_json END,
        budget_total_minor = COALESCE(?, budget_total_minor),
        moderation_status = 'pending_review',
        status = 'draft',
        updated_at = ?
    WHERE id = ?
  `).run(
    title || null,
    creative ? 1 : null,
    creative ? JSON.stringify(creative) : null,
    targeting ? 1 : null,
    targeting ? JSON.stringify(targeting) : null,
    budgetTotalMinor ? Number(budgetTotalMinor) : null,
    now,
    camp.id
  );

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'CAMPAIGN_RESUBMITTED_FOR_REVIEW',
    targetType: 'campaign',
    targetId: camp.id,
  });

  schedulePostgresTablesSync(['campaigns'], 150);
  res.json({ resubmitted: true, status: 'draft', moderationStatus: 'pending_review' });
});

// Agency Organization Configuration, Profile & Fee settings
workspaceRouter.put('/agency/organization', authenticateSession, requireRoles('agency', 'super_admin'), (req: AuthRequest, res) => {
  const {
    organizationId,
    clientFeeBps,
    name,
    countryCode,
    city,
    registrationNumber,
    legalRepName,
    websiteUrl,
    defaultCurrency,
    avatarUrl,
    taxId,
    phone,
    billingAddress,
  } = req.body ?? {};
  const db = getDb();
  const orgMember = db
    .prepare("SELECT id FROM organization_members WHERE organization_id = ? AND user_id = ? AND status = 'active'")
    .get(organizationId, req.user!.id);
  if (!orgMember && !ADMIN_ROLES.includes(req.user!.role)) {
    res.status(403).json({ error: 'Permission refusée pour modifier cette agence.' });
    return;
  }

  const safeFeeBps =
    clientFeeBps !== undefined ? Math.max(0, Math.min(5000, Math.round(Number(clientFeeBps)))) : null;

  const cleanCountryCode =
    typeof countryCode === 'string' && /^[A-Za-z]{2}$/.test(countryCode.trim())
      ? countryCode.trim().toUpperCase()
      : null;

  const cleanCurrency =
    typeof defaultCurrency === 'string' && /^[A-Za-z]{3}$/.test(defaultCurrency.trim())
      ? defaultCurrency.trim().toUpperCase()
      : null;

  let cleanWebsiteUrl: string | null | undefined = undefined;
  if (websiteUrl !== undefined) {
    const rawSite = String(websiteUrl ?? '').trim();
    if (!rawSite) {
      cleanWebsiteUrl = null;
    } else {
      const normalized = /^https?:\/\//i.test(rawSite) ? rawSite : `https://${rawSite}`;
      try {
        const parsed = new URL(normalized);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          cleanWebsiteUrl = parsed.toString().slice(0, 255);
        } else {
          res.status(400).json({ error: 'URL du site web invalide.' });
          return;
        }
      } catch {
        res.status(400).json({ error: 'URL du site web invalide.' });
        return;
      }
    }
  }

  db.prepare(`
    UPDATE organizations
    SET client_fee_bps = COALESCE(?, client_fee_bps),
        name = COALESCE(?, name),
        country_code = COALESCE(?, country_code),
        city = CASE WHEN ? = 1 THEN ? ELSE city END,
        registration_number = CASE WHEN ? = 1 THEN ? ELSE registration_number END,
        legal_rep_name = CASE WHEN ? = 1 THEN ? ELSE legal_rep_name END,
        website_url = CASE WHEN ? = 1 THEN ? ELSE website_url END,
        default_currency = COALESCE(?, default_currency),
        avatar_url = CASE WHEN ? = 1 THEN ? ELSE avatar_url END,
        tax_id = CASE WHEN ? = 1 THEN ? ELSE tax_id END,
        phone = CASE WHEN ? = 1 THEN ? ELSE phone END,
        billing_address = CASE WHEN ? = 1 THEN ? ELSE billing_address END
    WHERE id = ?
  `).run(
    safeFeeBps,
    name ? String(name).trim().slice(0, 160) : null,
    cleanCountryCode,
    city !== undefined ? 1 : 0,
    city !== undefined ? (String(city ?? '').trim().slice(0, 120) || null) : null,
    registrationNumber !== undefined ? 1 : 0,
    registrationNumber !== undefined ? (String(registrationNumber ?? '').trim().slice(0, 120) || null) : null,
    legalRepName !== undefined ? 1 : 0,
    legalRepName !== undefined ? (String(legalRepName ?? '').trim().slice(0, 160) || null) : null,
    cleanWebsiteUrl !== undefined ? 1 : 0,
    cleanWebsiteUrl ?? null,
    cleanCurrency,
    avatarUrl !== undefined ? 1 : 0,
    avatarUrl !== undefined ? (String(avatarUrl ?? '').trim() || null) : null,
    taxId !== undefined ? 1 : 0,
    taxId !== undefined ? (String(taxId ?? '').trim().slice(0, 120) || null) : null,
    phone !== undefined ? 1 : 0,
    phone !== undefined ? (String(phone ?? '').trim().slice(0, 60) || null) : null,
    billingAddress !== undefined ? 1 : 0,
    billingAddress !== undefined ? (String(billingAddress ?? '').trim().slice(0, 255) || null) : null,
    organizationId
  );

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'AGENCY_ORGANIZATION_UPDATED',
    targetType: 'organization',
    targetId: String(organizationId || ''),
    details: { name, countryCode: cleanCountryCode, city, clientFeeBps: safeFeeBps },
  });

  schedulePostgresTablesSync(['organizations'], 150);
  res.json({ updated: true });
});

// Tips & Tricks API endpoints
const ALLOWED_TIP_ROLES = new Set(['all', 'publisher', 'advertiser', 'agency']);
const ALLOWED_TIP_TYPES = new Set(['text', 'image', 'video']);
const ALLOWED_TIP_CATEGORIES = new Set([
  'audience_growth',
  'engagement',
  'validation_rules',
  'multichannel',
  'toolkit_payments',
  'offer_creative',
  'whatsapp_conversion',
  'campaign_setup',
  'budget_protection',
  'agency_roi',
  'agency_ops',
  'agency_margin',
  'agency_kit',
  'general',
]);

function sanitizeTipMediaUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return trimmed;
    }
  } catch {
    return null;
  }
  return null;
}

interface TipRow {
  id: string;
  target_role: string;
  category: string;
  title: string;
  badge_label?: string | null;
  content_type: string;
  media_url?: string | null;
  body_text: string;
  copy_template?: string | null;
  active: number;
  pinned_priority_until?: string | null;
  created_at: string;
  updated_at?: string | null;
}

function dispatchTipNotifications(
  db: ReturnType<typeof getDb>,
  tipId: string,
  targetRole: string,
  title: string,
  bodyText: string,
  isUpdate = false
): number {
  let targetUsers: Array<{ id: string }> = [];
  if (targetRole === 'all' || !targetRole) {
    targetUsers = db.prepare('SELECT id FROM users WHERE status = ?').all('active') as Array<{ id: string }>;
  } else {
    targetUsers = db
      .prepare('SELECT id FROM users WHERE role = ? AND status = ?')
      .all(targetRole, 'active') as Array<{ id: string }>;
  }

  const notifTitle = isUpdate ? `Astuce mise à jour : ${title}` : `Nouvelle astuce : ${title}`;
  const dedupSuffix = isUpdate ? `_${Date.now()}` : '';
  for (const u of targetUsers) {
    sendNotification({
      userId: u.id,
      title: notifTitle,
      body: bodyText.slice(0, 140),
      channel: 'in_app',
      linkView: 'tips',
      dedupKey: `tip_${tipId}${dedupSuffix}_${u.id}`,
    });
  }
  return targetUsers.length;
}

workspaceRouter.get('/tips', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const db = getDb();
    const role = req.user!.role;
    const tips = db
      .prepare(
        `
        SELECT * FROM tips_and_tricks
        WHERE active = 1 AND (target_role = 'all' OR target_role = ? OR ? LIKE '%' || target_role || '%')
        ORDER BY created_at DESC
      `
      )
      .all(role, role) as unknown as TipRow[];

    const nowMs = Date.now();
    const priorityTips = tips
      .filter((t) => {
        if (!t.pinned_priority_until) return false;
        const untilMs = Date.parse(t.pinned_priority_until);
        return Number.isFinite(untilMs) && untilMs > nowMs;
      })
      .sort((a, b) => {
        const createdDiff = Date.parse(b.created_at) - Date.parse(a.created_at);
        if (Number.isFinite(createdDiff) && createdDiff !== 0) return createdDiff;
        return Date.parse(b.pinned_priority_until || '') - Date.parse(a.pinned_priority_until || '');
      });

    let pinnedTip: TipRow | null = null;
    let isPriorityPinned = false;
    let priorityRemainingSeconds = 0;

    if (priorityTips.length > 0) {
      pinnedTip = priorityTips[0];
      isPriorityPinned = true;
      priorityRemainingSeconds = Math.max(
        0,
        Math.floor((Date.parse(pinnedTip.pinned_priority_until!) - nowMs) / 1000)
      );
    } else if (tips.length > 0) {
      pinnedTip = tips[Math.floor(Math.random() * tips.length)];
    }

    res.json({ tips, pinnedTip, isPriorityPinned, priorityRemainingSeconds });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement astuces.' });
  }
});

workspaceRouter.get('/admin/tips', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (_req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const db = getDb();
    const tips = db.prepare('SELECT * FROM tips_and_tricks ORDER BY active DESC, created_at DESC').all();
    res.json({ tips });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement astuces admin.' });
  }
});

workspaceRouter.post('/admin/tips', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  const {
    targetRole,
    category,
    title,
    badgeLabel,
    contentType,
    mediaUrl,
    bodyText,
    copyTemplate,
    pinPriorityHours,
  } = req.body ?? {};

  const cleanTitle = typeof title === 'string' ? title.trim() : '';
  const cleanBody = typeof bodyText === 'string' ? bodyText.trim() : '';
  if (!cleanTitle || !cleanBody) {
    res.status(400).json({ error: 'Titre et contenu obligatoires.' });
    return;
  }

  const safeRole = ALLOWED_TIP_ROLES.has(String(targetRole)) ? String(targetRole) : 'all';
  const safeCategory = ALLOWED_TIP_CATEGORIES.has(String(category)) ? String(category) : 'general';
  const safeContentType = ALLOWED_TIP_TYPES.has(String(contentType)) ? String(contentType) : 'text';
  const safeMediaUrl = safeContentType === 'text' ? null : sanitizeTipMediaUrl(mediaUrl);
  if (safeContentType !== 'text' && typeof mediaUrl === 'string' && mediaUrl.trim() && !safeMediaUrl) {
    res.status(400).json({ error: 'URL média invalide. Utilisez un lien http(s) ou un fichier importé.' });
    return;
  }

  const cleanBadge = typeof badgeLabel === 'string' && badgeLabel.trim() ? badgeLabel.trim().slice(0, 60) : null;
  const cleanCopyTemplate =
    typeof copyTemplate === 'string' && copyTemplate.trim() ? copyTemplate.trim() : null;

  const parsedHours = Number(pinPriorityHours);
  const effectivePinHours =
    Number.isFinite(parsedHours) ? Math.min(168, Math.max(0, Math.round(parsedHours))) : 24;

  const db = getDb();
  const tipId = randomUUID();
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();
  const pinnedPriorityUntil =
    effectivePinHours > 0 ? new Date(nowMs + effectivePinHours * 3600_000).toISOString() : null;

  db.prepare(`
    INSERT INTO tips_and_tricks (
      id, target_role, category, title, badge_label, content_type, media_url, body_text, copy_template, active, pinned_priority_until, created_at, updated_at
    )
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `).run(
    tipId,
    safeRole,
    safeCategory,
    cleanTitle,
    cleanBadge,
    safeContentType,
    safeMediaUrl,
    cleanBody,
    cleanCopyTemplate,
    pinnedPriorityUntil,
    now,
    now
  );

  const notifiedCount = dispatchTipNotifications(db, tipId, safeRole, cleanTitle, cleanBody, false);

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'ADMIN_TIP_CREATED',
    targetType: 'tips_and_tricks',
    targetId: tipId,
  });

  invalidateDynamicConfigCache(['tips_and_tricks']);
  await syncTablesToPostgresNow(['tips_and_tricks']);
  schedulePostgresTablesSync(['notifications'], 200);
  res.json({ created: true, tipId, notifiedCount, pinnedPriorityUntil });
});

workspaceRouter.put('/admin/tips/:id', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM tips_and_tricks WHERE id = ?').get(req.params.id) as unknown as TipRow | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Astuce introuvable.' });
    return;
  }

  const {
    targetRole,
    category,
    title,
    badgeLabel,
    contentType,
    mediaUrl,
    bodyText,
    copyTemplate,
    active,
    rePinHours,
    notifyUsers,
  } = req.body ?? {};

  const cleanTitle = typeof title === 'string' ? title.trim() : existing.title;
  const cleanBody = typeof bodyText === 'string' ? bodyText.trim() : existing.body_text;
  if (!cleanTitle || !cleanBody) {
    res.status(400).json({ error: 'Titre et contenu obligatoires.' });
    return;
  }

  const safeRole = ALLOWED_TIP_ROLES.has(String(targetRole)) ? String(targetRole) : existing.target_role;
  const safeCategory = ALLOWED_TIP_CATEGORIES.has(String(category)) ? String(category) : existing.category;
  const safeContentType = ALLOWED_TIP_TYPES.has(String(contentType)) ? String(contentType) : existing.content_type;
  const safeMediaUrl =
    safeContentType === 'text'
      ? null
      : mediaUrl !== undefined
      ? sanitizeTipMediaUrl(mediaUrl)
      : existing.media_url || null;

  if (safeContentType !== 'text' && typeof mediaUrl === 'string' && mediaUrl.trim() && !safeMediaUrl) {
    res.status(400).json({ error: 'URL média invalide. Utilisez un lien http(s) ou un fichier importé.' });
    return;
  }

  const cleanBadge =
    badgeLabel !== undefined
      ? typeof badgeLabel === 'string' && badgeLabel.trim()
        ? badgeLabel.trim().slice(0, 60)
        : null
      : existing.badge_label || null;

  const cleanCopyTemplate =
    copyTemplate !== undefined
      ? typeof copyTemplate === 'string' && copyTemplate.trim()
        ? copyTemplate.trim()
        : null
      : existing.copy_template || null;

  const nextActive = typeof active === 'boolean' ? (active ? 1 : 0) : existing.active;
  const nowMs = Date.now();
  const now = new Date(nowMs).toISOString();

  let nextPinnedPriorityUntil = existing.pinned_priority_until || null;
  if (rePinHours !== undefined && rePinHours !== null) {
    const parsedRePin = Number(rePinHours);
    if (Number.isFinite(parsedRePin)) {
      const clamped = Math.min(168, Math.max(0, Math.round(parsedRePin)));
      nextPinnedPriorityUntil = clamped > 0 ? new Date(nowMs + clamped * 3600_000).toISOString() : null;
    }
  }

  db.prepare(`
    UPDATE tips_and_tricks
    SET target_role = ?,
        category = ?,
        title = ?,
        badge_label = ?,
        content_type = ?,
        media_url = ?,
        body_text = ?,
        copy_template = ?,
        active = ?,
        pinned_priority_until = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    safeRole,
    safeCategory,
    cleanTitle,
    cleanBadge,
    safeContentType,
    safeMediaUrl,
    cleanBody,
    cleanCopyTemplate,
    nextActive,
    nextPinnedPriorityUntil,
    now,
    req.params.id
  );

  let notifiedCount = 0;
  if (notifyUsers === true && nextActive === 1) {
    notifiedCount = dispatchTipNotifications(db, req.params.id, safeRole, cleanTitle, cleanBody, true);
  }

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'ADMIN_TIP_UPDATED',
    targetType: 'tips_and_tricks',
    targetId: req.params.id,
  });

  invalidateDynamicConfigCache(['tips_and_tricks']);
  await syncTablesToPostgresNow(['tips_and_tricks']);
  if (notifiedCount > 0) schedulePostgresTablesSync(['notifications'], 200);
  res.json({ updated: true, notifiedCount, pinnedPriorityUntil: nextPinnedPriorityUntil });
});

workspaceRouter.patch('/admin/tips/:id/toggle', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT id, active FROM tips_and_tricks WHERE id = ?').get(req.params.id) as
    | { id: string; active: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Astuce introuvable.' });
    return;
  }
  const nextActive = existing.active ? 0 : 1;
  const now = new Date().toISOString();
  db.prepare('UPDATE tips_and_tricks SET active = ?, updated_at = ? WHERE id = ?').run(nextActive, now, req.params.id);

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'ADMIN_TIP_TOGGLED',
    targetType: 'tips_and_tricks',
    targetId: req.params.id,
  });

  invalidateDynamicConfigCache(['tips_and_tricks']);
  await syncTablesToPostgresNow(['tips_and_tricks']);
  res.json({ id: req.params.id, active: Boolean(nextActive) });
});

workspaceRouter.delete('/admin/tips/:id', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  const db = getDb();
  db.prepare('DELETE FROM tips_and_tricks WHERE id = ?').run(req.params.id);
  invalidateDynamicConfigCache(['tips_and_tricks']);
  await deleteRemotePostgresRow('tips_and_tricks', req.params.id);
  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'ADMIN_TIP_DELETED',
    targetType: 'tips_and_tricks',
    targetId: req.params.id,
  });
  res.json({ deleted: true });
});

// Admin Publishers Contacts & Geographic / WhatsApp Audience Directory
workspaceRouter.get('/admin/publishers-contacts', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'admin_publishers_contacts',
      ['publisher_profiles', 'publisher_channels', 'users', 'tracking_events', 'reservations'],
      20_000
    );
    res.json(getAdminPublishersContacts());
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement répertoire éditeurs.' });
  }
});

// Public / reference app download links
workspaceRouter.get('/reference/app-links', async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const db = getDb();
    const settingsRows = db.prepare("SELECT key, value FROM system_settings WHERE key LIKE 'app_download_%'").all() as Array<{ key: string; value: string }>;
    const links: Record<string, string> = {
      apk_url: '#',
      playstore_url: '#',
      appstore_url: '#',
    };
    for (const r of settingsRows) {
      if (r.key === 'app_download_apk_url') links.apk_url = r.value;
      if (r.key === 'app_download_playstore_url') links.playstore_url = r.value;
      if (r.key === 'app_download_appstore_url') links.appstore_url = r.value;
    }
    sendJsonWithEtag(req, res, links);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur liens application.' });
  }
});

// Admin Advertiser Payment Methods CRUD
workspaceRouter.get('/admin/payment-methods', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM advertiser_payment_methods ORDER BY sort_order ASC, created_at DESC')
      .all() as Array<Record<string, unknown>>;
    res.json({ paymentMethods: rows.map(parsePaymentMethodRow) });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement modes de paiement.' });
  }
});

workspaceRouter.post('/admin/payment-methods', authenticateSession, requireCapability('manage_payment_methods', 'super_admin', 'ops_admin', 'finance_admin', 'financier'), async (req: AuthRequest, res) => {
  try {
    const b = req.body ?? {};
    const name = String(b.name || '').trim();
    if (!name || name.length < 2) {
      res.status(400).json({ error: 'Le nom du mode de paiement est requis.' });
      return;
    }
    const rawCode = String(b.code || name)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48);
    const code = `${rawCode || 'method'}_${Date.now().toString(36).slice(-4)}`;
    const countries = Array.isArray(b.supported_countries)
      ? b.supported_countries.map((c: unknown) => String(c).trim().toUpperCase()).filter(Boolean)
      : typeof b.supported_countries === 'string'
      ? b.supported_countries.split(',').map((s: string) => s.trim().toUpperCase()).filter(Boolean)
      : ['ALL'];
    const currencies = Array.isArray(b.supported_currencies)
      ? b.supported_currencies.map((c: unknown) => String(c).trim().toUpperCase()).filter(Boolean)
      : typeof b.supported_currencies === 'string'
      ? b.supported_currencies.split(',').map((s: string) => s.trim().toUpperCase()).filter(Boolean)
      : ['XOF', 'XAF', 'EUR', 'USD', 'CAD'];

    const id = randomUUID();
    const now = new Date().toISOString();
    const db = getDb();

    db.prepare(`
      INSERT INTO advertiser_payment_methods (
        id, code, name, provider_type, gateway_provider,
        supported_countries_json, supported_currencies_json,
        account_details, instructions, fee_percent,
        min_amount_minor, max_amount_minor, sort_order, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      b.code ? String(b.code).trim().toLowerCase().replace(/[^a-z0-9_]/g, '_') : code,
      name,
      String(b.provider_type || 'mobile_money'),
      String(b.gateway_provider || 'feexpay'),
      JSON.stringify(countries.length > 0 ? countries : ['ALL']),
      JSON.stringify(currencies.length > 0 ? currencies : ['XOF']),
      b.account_details ? String(b.account_details).trim() : null,
      b.instructions ? String(b.instructions).trim() : null,
      Math.max(0, Number(b.fee_percent || 0)),
      Math.max(0, Math.round(Number(b.min_amount_minor ?? 500))),
      Math.max(100, Math.round(Number(b.max_amount_minor ?? 10000000))),
      Math.round(Number(b.sort_order ?? 10)),
      b.active === false ? 0 : 1,
      now,
      now
    );

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_PAYMENT_METHOD_CREATED',
      targetType: 'advertiser_payment_method',
      targetId: id,
      details: { name, provider_type: b.provider_type },
    });

    invalidateDynamicConfigCache(['advertiser_payment_methods']);
    await syncTablesToPostgresNow(['advertiser_payment_methods']);
    const created = db.prepare('SELECT * FROM advertiser_payment_methods WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ paymentMethod: parsePaymentMethodRow(created) });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur création mode de paiement.' });
  }
});

workspaceRouter.put('/admin/payment-methods/:id', authenticateSession, requireCapability('manage_payment_methods', 'super_admin', 'ops_admin', 'finance_admin', 'financier'), async (req: AuthRequest, res) => {
  try {
    const db = getDb();
    const existing = db.prepare('SELECT * FROM advertiser_payment_methods WHERE id = ?').get(req.params.id) as
      | Record<string, unknown>
      | undefined;
    if (!existing) {
      res.status(404).json({ error: 'Mode de paiement introuvable.' });
      return;
    }

    const b = req.body ?? {};
    const now = new Date().toISOString();
    const countries =
      b.supported_countries !== undefined
        ? Array.isArray(b.supported_countries)
          ? b.supported_countries.map((c: unknown) => String(c).trim().toUpperCase()).filter(Boolean)
          : String(b.supported_countries)
              .split(',')
              .map((s) => s.trim().toUpperCase())
              .filter(Boolean)
        : null;
    const currencies =
      b.supported_currencies !== undefined
        ? Array.isArray(b.supported_currencies)
          ? b.supported_currencies.map((c: unknown) => String(c).trim().toUpperCase()).filter(Boolean)
          : String(b.supported_currencies)
              .split(',')
              .map((s) => s.trim().toUpperCase())
              .filter(Boolean)
        : null;

    db.prepare(`
      UPDATE advertiser_payment_methods
      SET name = COALESCE(?, name),
          provider_type = COALESCE(?, provider_type),
          gateway_provider = COALESCE(?, gateway_provider),
          supported_countries_json = COALESCE(?, supported_countries_json),
          supported_currencies_json = COALESCE(?, supported_currencies_json),
          account_details = ?,
          instructions = ?,
          fee_percent = COALESCE(?, fee_percent),
          min_amount_minor = COALESCE(?, min_amount_minor),
          max_amount_minor = COALESCE(?, max_amount_minor),
          sort_order = COALESCE(?, sort_order),
          active = COALESCE(?, active),
          updated_at = ?
      WHERE id = ?
    `).run(
      b.name ? String(b.name).trim() : null,
      b.provider_type ? String(b.provider_type) : null,
      b.gateway_provider ? String(b.gateway_provider) : null,
      countries ? JSON.stringify(countries.length > 0 ? countries : ['ALL']) : null,
      currencies ? JSON.stringify(currencies.length > 0 ? currencies : ['XOF']) : null,
      b.account_details !== undefined
        ? b.account_details
          ? String(b.account_details).trim()
          : null
        : ((existing.account_details as string | null) ?? null),
      b.instructions !== undefined
        ? b.instructions
          ? String(b.instructions).trim()
          : null
        : ((existing.instructions as string | null) ?? null),
      b.fee_percent !== undefined ? Math.max(0, Number(b.fee_percent)) : null,
      b.min_amount_minor !== undefined ? Math.max(0, Math.round(Number(b.min_amount_minor))) : null,
      b.max_amount_minor !== undefined ? Math.max(100, Math.round(Number(b.max_amount_minor))) : null,
      b.sort_order !== undefined ? Math.round(Number(b.sort_order)) : null,
      b.active !== undefined ? (b.active ? 1 : 0) : null,
      now,
      req.params.id
    );

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_PAYMENT_METHOD_UPDATED',
      targetType: 'advertiser_payment_method',
      targetId: req.params.id,
      details: b,
    });

    invalidateDynamicConfigCache(['advertiser_payment_methods']);
    await syncTablesToPostgresNow(['advertiser_payment_methods']);
    const updated = db.prepare('SELECT * FROM advertiser_payment_methods WHERE id = ?').get(req.params.id) as Record<string, unknown>;
    res.json({ paymentMethod: parsePaymentMethodRow(updated) });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur modification mode de paiement.' });
  }
});

workspaceRouter.delete('/admin/payment-methods/:id', authenticateSession, requireCapability('manage_payment_methods', 'super_admin', 'finance_admin', 'financier'), async (req: AuthRequest, res) => {
  try {
    const db = getDb();
    db.prepare('DELETE FROM advertiser_payment_methods WHERE id = ?').run(req.params.id);
    invalidateDynamicConfigCache(['advertiser_payment_methods']);
    await deleteRemotePostgresRow('advertiser_payment_methods', req.params.id);
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_PAYMENT_METHOD_DELETED',
      targetType: 'advertiser_payment_method',
      targetId: req.params.id,
    });
    res.json({ deleted: true });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression mode de paiement.' });
  }
});

// Admin Publisher Tiers & Influencer Technical Verification
workspaceRouter.get('/admin/publisher-tiers', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'admin_publisher_tiers',
      ['publisher_profiles', 'publisher_channels', 'users', 'reservations'],
      15_000
    );
    const db = getDb();
    const tiers = listPublisherTierConfigs(false);
    const tierMap = getPublisherTierMap();

    const rows = db
      .prepare(`
        SELECT pp.id, pp.user_id, pp.public_name, pp.avatar_url, pp.country_code, pp.city, pp.bio,
               pp.declared_audience_size, pp.calibration_clicks, pp.trust_score, pp.verification_status,
               COALESCE(pp.publisher_tier, 'standard') as publisher_tier,
               COALESCE(pp.influencer_status, 'none') as influencer_status,
               pp.influencer_requested_tier, pp.influencer_evidence_json,
               pp.influencer_requested_at, pp.influencer_reviewed_at, pp.influencer_reviewed_by, pp.influencer_review_note,
               u.full_name, u.email, u.kyc_status, u.email_verified, u.created_at as user_created_at
        FROM publisher_profiles pp
        JOIN users u ON u.id = pp.user_id
        ORDER BY
          CASE COALESCE(pp.influencer_status, 'none')
            WHEN 'pending_review' THEN 0
            WHEN 'approved' THEN 1
            WHEN 'rejected' THEN 2
            ELSE 3
          END,
          pp.influencer_requested_at DESC,
          pp.trust_score DESC
      `)
      .all() as Array<Record<string, unknown>>;

    const applications = rows.map((r) => {
      const pubId = String(r.id);
      const channels = db
        .prepare('SELECT id, channel_type, handle_or_name, declared_reach FROM publisher_channels WHERE publisher_id = ? AND active = 1')
        .all(pubId);
      const currentTierCfg = resolveEffectiveTierConfig(r.publisher_tier, tierMap);
      const targetKey = (r.influencer_requested_tier || (r.publisher_tier !== 'standard' ? r.publisher_tier : 'influencer')) as
        | 'standard'
        | 'creator'
        | 'influencer';
      const targetTierCfg = resolveEffectiveTierConfig(targetKey, tierMap);
      const eligibility = evaluatePublisherEligibility(pubId, targetTierCfg);

      return {
        publisherId: pubId,
        userId: String(r.user_id),
        publicName: String(r.public_name),
        fullName: String(r.full_name),
        email: String(r.email),
        avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
        countryCode: String(r.country_code),
        city: r.city ? String(r.city) : null,
        bio: r.bio ? String(r.bio) : null,
        kycStatus: String(r.kyc_status),
        emailVerified: Number(r.email_verified || 0) === 1,
        verificationStatus: String(r.verification_status),
        declaredAudienceSize: Number(r.declared_audience_size || 0),
        calibrationClicks: Number(r.calibration_clicks || 0),
        trustScore: Number(r.trust_score || 50),
        channelsCount: channels.length,
        channels,
        publisherTier: currentTierCfg.tierKey,
        publisherTierLabel: currentTierCfg.label,
        tierPricePercent: currentTierCfg.pricePercent,
        influencerStatus: normalizeInfluencerStatus(r.influencer_status),
        requestedTier: r.influencer_requested_tier ? String(r.influencer_requested_tier) : null,
        evidence: safeParseInfluencerEvidence(r.influencer_evidence_json),
        requestedAt: r.influencer_requested_at ? String(r.influencer_requested_at) : null,
        reviewedAt: r.influencer_reviewed_at ? String(r.influencer_reviewed_at) : null,
        reviewedBy: r.influencer_reviewed_by ? String(r.influencer_reviewed_by) : null,
        reviewNote: r.influencer_review_note ? String(r.influencer_review_note) : null,
        eligibility,
      };
    });

    res.json({ tiers, applications });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement paliers éditeurs.' });
  }
});

workspaceRouter.put('/admin/publisher-tiers/:tierKey', authenticateSession, requireRoles('super_admin', 'ops_admin', 'finance_admin'), async (req: AuthRequest, res) => {
  const tierKey = String(req.params.tierKey || '');
  if (!['standard', 'creator', 'influencer'].includes(tierKey)) {
    res.status(400).json({ error: 'Catégorie éditeur invalide.' });
    return;
  }

  const db = getDb();
  const existing = db.prepare('SELECT * FROM publisher_tier_configs WHERE tier_key = ?').get(tierKey) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Configuration de catégorie introuvable.' });
    return;
  }

  const b = req.body ?? {};
  const now = new Date().toISOString();
  const universalRules = Array.isArray(b.universalRules)
    ? b.universalRules.map((x: unknown) => String(x).trim()).filter(Boolean)
    : undefined;
  const specificRules = Array.isArray(b.specificRules)
    ? b.specificRules.map((x: unknown) => String(x).trim()).filter(Boolean)
    : undefined;

  db.prepare(`
    UPDATE publisher_tier_configs
    SET label = COALESCE(?, label),
        price_percent = COALESCE(?, price_percent),
        commission_bps = COALESCE(?, commission_bps),
        min_audience_size = COALESCE(?, min_audience_size),
        min_calibration_clicks = COALESCE(?, min_calibration_clicks),
        min_trust_score = COALESCE(?, min_trust_score),
        min_active_channels = COALESCE(?, min_active_channels),
        min_account_age_days = COALESCE(?, min_account_age_days),
        universal_rules_json = COALESCE(?, universal_rules_json),
        specific_rules_json = COALESCE(?, specific_rules_json),
        requires_technical_review = COALESCE(?, requires_technical_review),
        description = COALESCE(?, description),
        active = COALESCE(?, active),
        updated_at = ?
    WHERE tier_key = ?
  `).run(
    b.label ? String(b.label).trim() : null,
    b.pricePercent !== undefined ? Math.max(10, Math.min(1000, Math.round(Number(b.pricePercent)))) : null,
    b.commissionBps !== undefined ? Math.max(0, Math.min(5000, Math.round(Number(b.commissionBps)))) : null,
    b.minAudienceSize !== undefined ? Math.max(0, Math.round(Number(b.minAudienceSize))) : null,
    b.minCalibrationClicks !== undefined ? Math.max(0, Math.round(Number(b.minCalibrationClicks))) : null,
    b.minTrustScore !== undefined ? Math.max(0, Math.min(100, Math.round(Number(b.minTrustScore)))) : null,
    b.minActiveChannels !== undefined ? Math.max(0, Math.round(Number(b.minActiveChannels))) : null,
    b.minAccountAgeDays !== undefined ? Math.max(0, Math.round(Number(b.minAccountAgeDays))) : null,
    universalRules ? JSON.stringify(universalRules) : null,
    specificRules ? JSON.stringify(specificRules) : null,
    b.requiresTechnicalReview !== undefined ? (b.requiresTechnicalReview ? 1 : 0) : null,
    b.description !== undefined ? String(b.description).trim() : null,
    b.active !== undefined ? (b.active ? 1 : 0) : null,
    now,
    tierKey
  );

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'ADMIN_PUBLISHER_TIER_UPDATED',
    targetType: 'publisher_tier_config',
    targetId: tierKey,
    details: b,
  });

  invalidateDynamicConfigCache(['publisher_tier_configs']);
  await syncTablesToPostgresNow(['publisher_tier_configs']);
  res.json({ updated: true, tiers: listPublisherTierConfigs(false) });
});

workspaceRouter.post(
  '/admin/influencer-applications/:publisherId/decide',
  authenticateSession,
  requireCapability('verify_influencers', 'super_admin', 'ops_admin', 'superviseur', 'compliance_officer', 'moderator'),
  (req: AuthRequest, res) => {
    const db = getDb();
    const pub = db
      .prepare('SELECT * FROM publisher_profiles WHERE id = ?')
      .get(req.params.publisherId) as Record<string, unknown> | undefined;
    if (!pub) {
      res.status(404).json({ error: 'Profil éditeur introuvable.' });
      return;
    }

    const b = req.body ?? {};
    const decision = String(b.decision || 'approved');
    if (!['approved', 'rejected', 'downgrade_standard'].includes(decision)) {
      res.status(400).json({ error: 'Décision invalide.' });
      return;
    }

    const now = new Date().toISOString();
    const note = b.note ? String(b.note).trim().slice(0, 600) : '';
    const requestedTier = pub.influencer_requested_tier ? String(pub.influencer_requested_tier) : 'influencer';
    const requestedOrFallback = requestedTier === 'creator' ? 'creator' : 'influencer';
    const nextTier =
      decision === 'approved'
        ? b.approvedTier === 'creator' || b.approvedTier === 'influencer'
          ? String(b.approvedTier)
          : requestedOrFallback
        : 'standard';

    const nextInfluencerStatus =
      decision === 'approved' ? 'approved' : decision === 'rejected' ? 'rejected' : 'none';

    const nextVerification = decision === 'approved' ? 'verified' : String(pub.verification_status || 'pending');

    db.prepare(`
      UPDATE publisher_profiles
      SET publisher_tier = ?,
          influencer_status = ?,
          verification_status = ?,
          influencer_reviewed_at = ?,
          influencer_reviewed_by = ?,
          influencer_review_note = ?,
          updated_at = ?
      WHERE id = ?
    `).run(
      nextTier,
      nextInfluencerStatus,
      nextVerification,
      now,
      req.user!.id,
      note || (decision === 'approved' ? 'Audit technique validé par WhatsAds.' : decision === 'rejected' ? 'Critères techniques non validés.' : 'Rétrogradé au statut Particulier Simple.'),
      now,
      req.params.publisherId
    );

    try {
      computePublisherTrustScore(req.params.publisherId);
    } catch {
      // non-blocking trust refresh
    }

    const tierMap = getPublisherTierMap();
    const effectiveTier = resolveEffectiveTierConfig(nextTier, tierMap);

    sendNotification({
      userId: String(pub.user_id),
      title:
        decision === 'approved'
          ? `Félicitations ! Statut ${effectiveTier.label} validé`
          : decision === 'rejected'
          ? 'Révision demande Influenceur / Créateur'
          : 'Mise à jour de votre statut éditeur',
      body:
        decision === 'approved'
          ? `Le service technique WhatsAds a validé votre profil au rang « ${effectiveTier.label} » (${effectiveTier.pricePercent}% du barème).${note ? ` Note : ${note}` : ''}`
          : decision === 'rejected'
          ? `Votre demande n’a pas encore été validée : ${note || 'consultez les critères techniques et complétez vos preuves.'}`
          : `Votre compte a été replacé au statut Particulier Simple (100%).${note ? ` Note : ${note}` : ''}`,
      channel: 'in_app',
      linkView: 'publisher',
    });

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_INFLUENCER_DECIDED',
      targetType: 'publisher_profile',
      targetId: req.params.publisherId,
      details: { decision, nextTier, nextInfluencerStatus, note },
    });

    invalidateSessionCache(undefined, String(pub.user_id));
    schedulePostgresTablesSync(['publisher_profiles', 'notifications', 'reputation_history'], 150);

    res.json({
      decided: true,
      publisherId: req.params.publisherId,
      publisherTier: effectiveTier.tierKey,
      publisherTierLabel: effectiveTier.label,
      tierPricePercent: effectiveTier.pricePercent,
      influencerStatus: nextInfluencerStatus,
    });
  }
);

// ============================================================
// PUBLIC SITE CONFIG, TRUST RECEIPT, CONTACT & GENUIS ANALYTICS
// ============================================================

workspaceRouter.get('/public/site-config', async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const config = getPublicSiteConfig();
    const requestedCountry = req.query.country ? String(req.query.country).toUpperCase().trim().slice(0, 2) : '';
    const requestedCurrency = req.query.currency ? String(req.query.currency).toUpperCase().trim() : '';
    const browserTz = req.query.tz ? String(req.query.tz).trim() : '';
    const browserLocale = req.query.locale ? String(req.query.locale).trim() : '';

    const geoTruth = await resolveGeoTruthBillingCountry({
      ipAddress: extractClientIp(req),
      headers: req.headers,
      browserTimezone: browserTz || null,
      browserLocale: browserLocale || null,
      skipExternalLookup: Boolean(req.query.skipExternal),
    });

    const detectedCountry = requestedCountry || geoTruth.billingCountryCode || detectCountryFromHeaders(req.headers) || 'BJ';
    const detectedLanguage = resolveDefaultLanguageFromCountry(detectedCountry);
    const pricing = resolvePublicPricingSnapshot({
      countryCode: detectedCountry,
      currencyOverride: requestedCurrency || undefined,
    });
    const trustCounters = await getCachedPublicTrustCounters();
    const legalContent = getDynamicLegalContent();

    sendJsonWithEtag(req, res, {
      config,
      pricing,
      detectedLanguage,
      billingGeo: {
        billingCountryCode: pricing.countryCode,
        billingCurrency: normalizeCurrencyCode(pricing.currency),
        detectedLanguage,
      },
      faqs: getPublicFaqItems(pricing),
      legalContent,
      trust: {
        ledgerBalanced: trustCounters.ledgerBalanced,
        ledgerTransactionsCount: trustCounters.ledgerTransactionsCount,
        fraudBlockedCount: trustCounters.fraudBlockedCount,
        activeChannelsCount: trustCounters.activeChannelsCount,
        campaignsTotal: trustCounters.campaignsTotal,
        zeroContactExport: true,
        supportedCountriesCount: COUNTRY_PREFIX_CATALOG.length,
        supportedCurrenciesList: SUPPORTED_CURRENCIES.map((c) => c.code).join(', '),
        billingModelsCount: 8,
        supportedChannelsCount: legalContent.supportedChannels.length,
      },
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement configuration publique.' });
  }
});

workspaceRouter.post('/public/translate', async (req, res) => {
  try {
    const body = (req.body || {}) as {
      targetLang?: string;
      sourceLang?: string;
      texts?: unknown;
    };
    const targetLang = normalizeLangCode(body.targetLang || 'en');
    const sourceLang = body.sourceLang ? normalizeLangCode(body.sourceLang) : 'fr';
    const rawTexts = Array.isArray(body.texts)
      ? body.texts.filter((t): t is string => typeof t === 'string').slice(0, 80)
      : [];

    if (rawTexts.length === 0) {
      res.json({ targetLang, sourceLang, translations: [], cacheHits: 0, translatedCount: 0 });
      return;
    }

    const result = await translateBatchFree({
      texts: rawTexts,
      targetLang,
      sourceLang,
    });
    res.json({
      targetLang,
      sourceLang,
      translations: result.translations,
      cacheHits: result.cacheHits,
      translatedCount: result.translatedCount,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur traduction.' });
  }
});

workspaceRouter.post('/public/detect-language', (req, res) => {
  const body = (req.body || {}) as { text?: string };
  const result = detectTextLanguage(String(body.text || ''));
  res.json(result);
});

workspaceRouter.get('/public/legal-content', async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    sendJsonWithEtag(req, res, { content: getDynamicLegalContent() });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement contenu légal.' });
  }
});

workspaceRouter.post('/public/faqs/:id/feedback', (req, res) => {
  const rawAction = String(req.body?.action || 'view').trim().toLowerCase();
  if (!['view', 'yes', 'no'].includes(rawAction)) {
    res.status(400).json({ error: 'Action FAQ invalide.' });
    return;
  }
  const ok = recordFaqInteraction(String(req.params.id), rawAction as 'view' | 'yes' | 'no');
  if (!ok) {
    res.status(404).json({ error: 'Question FAQ introuvable.' });
    return;
  }
  invalidateDynamicConfigCache(['faq_items']);
  schedulePostgresTablesSync(['faq_items'], 1000);
  res.json({ recorded: true });
});

workspaceRouter.post('/public/contact', (req, res) => {
  const b = req.body ?? {};
  const name = String(b.name || '').trim();
  const email = String(b.email || '').trim().toLowerCase();
  const phone = b.phone ? String(b.phone).trim().slice(0, 40) : null;
  const topic = String(b.topic || 'general').trim().slice(0, 60);
  const message = String(b.message || '').trim();

  if (name.length < 2 || name.length > 120) {
    res.status(400).json({ error: 'Veuillez indiquer votre nom complet (min. 2 caractères).' });
    return;
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 180) {
    res.status(400).json({ error: 'Adresse email invalide.' });
    return;
  }
  if (message.length < 10 || message.length > 4000) {
    res.status(400).json({ error: 'Votre message doit contenir entre 10 et 4000 caractères.' });
    return;
  }

  const db = getDb();
  const id = randomUUID();
  const now = new Date().toISOString();
  const ipHash = hashToken(`${req.ip || '0.0.0.0'}:contact`);

  db.prepare(`
    INSERT INTO contact_messages (id, name, email, phone, topic, message, status, ip_hash, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'new', ?, ?)
  `).run(id, name, email, phone, topic, message, ipHash, now);

  // Also log conversion in Genuis Analytics if enabled
  const siteCfg = getPublicSiteConfig();
  if (siteCfg.genuisAnalyticsEnabled) {
    const dayKey = now.slice(0, 10);
    const analyticsId = randomUUID();
    const analyticsCountry = detectCountryFromHeaders(req.headers) || 'BJ';
    const analyticsDevice = /mobile|android|iphone/i.test(String(req.headers['user-agent'] || '')) ? 'mobile' : 'desktop';
    const analyticsSession = hashToken(`${req.ip || ''}:${req.headers['user-agent'] || ''}:${dayKey}`).slice(0, 24);
    const analyticsReferrer = req.headers.host || null;
    db.prepare(`
      INSERT INTO genuis_analytics_events (id, event_type, page_path, referrer_host, country_code, device_type, session_hash, created_at)
      VALUES (?, 'contact_submit', '/?page=contact', ?, ?, ?, ?, ?)
    `).run(
      analyticsId,
      analyticsReferrer,
      analyticsCountry,
      analyticsDevice,
      analyticsSession,
      now
    );
    queueIncrementalPostgresRow('genuis_analytics_events', {
      id: analyticsId,
      event_type: 'contact_submit',
      page_path: '/?page=contact',
      referrer_host: analyticsReferrer,
      country_code: analyticsCountry,
      device_type: analyticsDevice,
      session_hash: analyticsSession,
      created_at: now,
    });
  }

  // Notify admins in-app
  const admins = db
    .prepare("SELECT id FROM users WHERE role IN ('super_admin', 'ops_admin', 'support') AND status = 'active'")
    .all() as Array<{ id: string }>;
  for (const admin of admins) {
    sendNotification({
      userId: admin.id,
      title: `Nouveau message Contact · ${name}`,
      body: `[${topic}] ${message.slice(0, 120)}`,
      channel: 'in_app',
      dedupKey: `contact_${id}_${admin.id}`,
    });
  }

  // Forward via SMTP if configured (non-blocking)
  if (siteCfg.contactEmail) {
    void sendSmtpEmail({
      to: siteCfg.contactEmail,
      subject: `[WhatsAds Contact] ${topic} — ${name}`,
      text: `Nom : ${name}\nEmail : ${email}\nTéléphone : ${phone || 'Non fourni'}\nSujet : ${topic}\n\nMessage :\n${message}`,
    });
  }

  schedulePostgresTablesSync(['contact_messages', 'notifications'], 200);

  res.status(201).json({
    submitted: true,
    id,
    message: 'Votre message a bien été transmis à l’équipe WhatsAds.',
  });
});

interface QueuedAnalyticsRow {
  id: string;
  event_type: string;
  page_path: string;
  referrer_host: string | null;
  country_code: string;
  device_type: string;
  session_hash: string;
  created_at: string;
  city: string | null;
  region: string | null;
  os_name: string | null;
  browser_name: string | null;
  traffic_source: string | null;
  duration_ms: number;
  scroll_depth: number;
  service_tag: string | null;
  previous_path: string | null;
  lcp_ms: number | null;
  inp_ms: number | null;
  cls_score: number | null;
  ttfb_ms: number | null;
  utm_source: string | null;
  utm_medium: string | null;
  utm_campaign: string | null;
  user_role: string | null;
  visitor_key: string;
  ip_address: string | null;
  ip_hash: string | null;
  user_id: string | null;
  user_email: string | null;
  user_name: string | null;
  action_label: string | null;
  action_category: string | null;
  action_target: string | null;
  metadata_json: string | null;
  is_returning_client: number;
  client_visit_count: number;
}

const analyticsBuffer: QueuedAnalyticsRow[] = [];
let analyticsFlushTimer: ReturnType<typeof setTimeout> | null = null;

function flushAnalyticsBufferNow(): void {
  if (analyticsFlushTimer) {
    clearTimeout(analyticsFlushTimer);
    analyticsFlushTimer = null;
  }
  if (analyticsBuffer.length === 0) return;
  const batch = analyticsBuffer.splice(0, 100);
  try {
    withTransaction((database) => {
      const stmt = database.prepare(`
        INSERT INTO genuis_analytics_events (
          id, event_type, page_path, referrer_host, country_code, device_type, session_hash, created_at,
          city, region, os_name, browser_name, traffic_source, duration_ms, scroll_depth,
          service_tag, previous_path, lcp_ms, inp_ms, cls_score, ttfb_ms,
          utm_source, utm_medium, utm_campaign, user_role,
          visitor_key, ip_address, ip_hash, user_id, user_email, user_name,
          action_label, action_category, action_target, metadata_json, is_returning_client, client_visit_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const r of batch) {
        stmt.run(
          r.id,
          r.event_type,
          r.page_path,
          r.referrer_host,
          r.country_code,
          r.device_type,
          r.session_hash,
          r.created_at,
          r.city,
          r.region,
          r.os_name,
          r.browser_name,
          r.traffic_source,
          r.duration_ms,
          r.scroll_depth,
          r.service_tag,
          r.previous_path,
          r.lcp_ms,
          r.inp_ms,
          r.cls_score,
          r.ttfb_ms,
          r.utm_source,
          r.utm_medium,
          r.utm_campaign,
          r.user_role,
          r.visitor_key,
          r.ip_address,
          r.ip_hash,
          r.user_id,
          r.user_email,
          r.user_name,
          r.action_label,
          r.action_category,
          r.action_target,
          r.metadata_json,
          r.is_returning_client,
          r.client_visit_count
        );
      }
    });
    for (const r of batch) {
      queueIncrementalPostgresRow('genuis_analytics_events', r as unknown as Record<string, unknown>);
    }
  } catch {
    // Non-blocking telemetry drop under transient lock
  }
  if (analyticsBuffer.length > 0 && !analyticsFlushTimer) {
    analyticsFlushTimer = setTimeout(flushAnalyticsBufferNow, 2_500);
    if (typeof analyticsFlushTimer.unref === 'function') analyticsFlushTimer.unref();
  }
}

function scheduleAnalyticsFlush(): void {
  if (analyticsBuffer.length >= 25) {
    flushAnalyticsBufferNow();
    return;
  }
  if (!analyticsFlushTimer) {
    analyticsFlushTimer = setTimeout(flushAnalyticsBufferNow, 2_500);
    if (typeof analyticsFlushTimer.unref === 'function') analyticsFlushTimer.unref();
  }
}

workspaceRouter.post('/public/analytics/track', (req, res) => {
  const siteCfg = getPublicSiteConfig();
  if (!siteCfg.genuisAnalyticsEnabled) {
    res.json({ tracked: false, reason: 'disabled' });
    return;
  }

  const rawBody = req.body ?? {};
  const rawItems: Array<Record<string, unknown>> = Array.isArray(rawBody.events)
    ? rawBody.events.filter((x: unknown): x is Record<string, unknown> => Boolean(x && typeof x === 'object')).slice(0, 30)
    : [rawBody];

  if (rawItems.length === 0) {
    res.status(201).json({ tracked: true, count: 0 });
    return;
  }

  const allowedEvents = new Set([
    'pageview',
    'page_leave',
    'web_vitals',
    'service_view',
    'creator_showcase_view',
    'badge_embed',
    'funnel_step',
    'contact_submit',
    'auth_view',
    'cta_click',
    'faq_open',
    'faq_miss',
    'action',
  ]);
  const ua = String(req.headers['user-agent'] || '');
  const now = new Date().toISOString();
  const dayKey = now.slice(0, 10);
  const clientIp = extractClientIp(req) || 'unknown';
  const ipHash = clientIp !== 'unknown' ? hashToken(clientIp).slice(0, 24) : null;

  const db = getDb();
  let resolvedUser: { id: string; email: string; full_name: string; role: string } | undefined;
  try {
    const { token: rawSessionToken } = extractSessionTokenFromRequest(req);
    if (rawSessionToken) {
      resolvedUser = db
        .prepare(`
          SELECT u.id, u.email, u.full_name, u.role
          FROM sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ? AND s.revoked_at IS NULL AND s.expires_at > ?
          LIMIT 1
        `)
        .get(hashToken(rawSessionToken), now) as { id: string; email: string; full_name: string; role: string } | undefined;
    }
  } catch {
    resolvedUser = undefined;
  }

  const geniisOrigins = getGeniisAllowedOrigins();
  for (const b of rawItems) {
    const eventType = allowedEvents.has(String(b.eventType)) ? String(b.eventType) : 'pageview';
    const pagePath = String(b.pagePath || '/').trim().slice(0, 180) || '/';
    const geoUa = resolveBehavioralGeoAndUa({
      headers: req.headers,
      timezone: b.timezone ? String(b.timezone) : null,
      clientCountry: b.countryCode ? String(b.countryCode) : null,
      clientCity: b.city ? String(b.city) : null,
      referrer: typeof b.referrer === 'string' ? b.referrer : null,
      utmSource: b.utmSource ? String(b.utmSource) : null,
      pagePath,
      geniisOrigins,
    });

    const rawVisitorId = typeof b.visitorId === 'string' ? b.visitorId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) : '';
    const visitorKey = rawVisitorId.length >= 8 ? rawVisitorId : `srv_${hashToken(`${clientIp}:${ua}`).slice(0, 20)}`;
    const rawSessionId = typeof b.visitSessionId === 'string' ? b.visitSessionId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) : '';
    const sessionHash = rawSessionId.length >= 6 ? rawSessionId : hashToken(`${visitorKey}:${dayKey}`).slice(0, 24);

    const durationMs = Number.isFinite(Number(b.durationMs)) ? Math.max(0, Math.min(3_600_000, Math.round(Number(b.durationMs)))) : 0;
    const scrollDepth = Number.isFinite(Number(b.scrollDepth)) ? Math.max(0, Math.min(100, Math.round(Number(b.scrollDepth)))) : 0;
    const serviceTag = b.serviceTag
      ? String(b.serviceTag).trim().slice(0, 80)
      : geoUa.isGeniisOrigin
      ? 'geniis_bridge'
      : null;
    const previousPath = b.previousPath ? String(b.previousPath).trim().slice(0, 180) : null;
    const lcpMs = Number.isFinite(Number(b.lcpMs)) && Number(b.lcpMs) > 0 ? Math.min(60_000, Math.round(Number(b.lcpMs))) : null;
    const inpMs = Number.isFinite(Number(b.inpMs)) && Number(b.inpMs) >= 0 ? Math.min(10_000, Math.round(Number(b.inpMs))) : null;
    const clsScore = Number.isFinite(Number(b.clsScore)) && Number(b.clsScore) >= 0 ? Math.min(10, Number(Number(b.clsScore).toFixed(4))) : null;
    const ttfbMs = Number.isFinite(Number(b.ttfbMs)) && Number(b.ttfbMs) > 0 ? Math.min(30_000, Math.round(Number(b.ttfbMs))) : null;
    const utmSource = b.utmSource ? String(b.utmSource).trim().slice(0, 80) : null;
    const utmMedium = b.utmMedium ? String(b.utmMedium).trim().slice(0, 80) : null;
    const utmCampaign = b.utmCampaign ? String(b.utmCampaign).trim().slice(0, 80) : null;
    const userRole = resolvedUser?.role || (b.userRole ? String(b.userRole).trim().slice(0, 40) : null);
    const actionLabel = b.actionLabel ? String(b.actionLabel).trim().slice(0, 120) : null;
    const actionCategory = b.actionCategory ? String(b.actionCategory).trim().slice(0, 40) : null;
    const actionTarget = b.actionTarget ? String(b.actionTarget).trim().slice(0, 120) : null;
    const metadataJson = b.metadata && typeof b.metadata === 'object' ? JSON.stringify(b.metadata).slice(0, 1200) : null;
    const isReturningClient = b.isReturning ? 1 : 0;
    const clientVisitCount = Number.isFinite(Number(b.visitCount)) ? Math.max(1, Math.min(10_000, Math.round(Number(b.visitCount)))) : 1;

    if (analyticsBuffer.length >= 2000) {
      analyticsBuffer.splice(0, 200);
    }
    analyticsBuffer.push({
      id: randomUUID(),
      event_type: eventType,
      page_path: pagePath,
      referrer_host: geoUa.referrerHost,
      country_code: geoUa.countryCode,
      device_type: geoUa.deviceType,
      session_hash: sessionHash,
      created_at: now,
      city: geoUa.city,
      region: geoUa.region,
      os_name: geoUa.osName,
      browser_name: geoUa.browserName,
      traffic_source: geoUa.trafficSource,
      duration_ms: durationMs,
      scroll_depth: scrollDepth,
      service_tag: serviceTag,
      previous_path: previousPath,
      lcp_ms: lcpMs,
      inp_ms: inpMs,
      cls_score: clsScore,
      ttfb_ms: ttfbMs,
      utm_source: utmSource,
      utm_medium: utmMedium,
      utm_campaign: utmCampaign,
      user_role: userRole,
      visitor_key: visitorKey,
      ip_address: clientIp === 'unknown' ? null : clientIp,
      ip_hash: ipHash,
      user_id: resolvedUser?.id ?? null,
      user_email: resolvedUser?.email ?? null,
      user_name: resolvedUser?.full_name ?? null,
      action_label: actionLabel,
      action_category: actionCategory,
      action_target: actionTarget,
      metadata_json: metadataJson,
      is_returning_client: isReturningClient,
      client_visit_count: clientVisitCount,
    });
  }

  scheduleAnalyticsFlush();
  res.status(201).json({ tracked: true, count: rawItems.length });
});

// ============================================================
// ADMIN SITE SETTINGS, GENUIS SEO, GENUIS ANALYTICS, SMTP & OTP
// ============================================================

workspaceRouter.get('/admin/site-settings', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (_req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    res.json({ settings: getAdminSiteSettings() });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement paramètres site.' });
  }
});

workspaceRouter.put('/admin/site-settings', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  try {
    const updated = saveAdminSiteSettings(req.body ?? {}, { markAdminCustomized: true });
    try {
      runDailySeoAudit('admin_settings_update');
    } catch {
      // non-blocking
    }
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_SITE_SETTINGS_UPDATED',
      targetType: 'system_settings',
      details: {
        siteName: updated.siteName,
        seoTitle: updated.seoTitle,
        googleAnalyticsId: updated.googleAnalyticsId,
        genuisAnalyticsEnabled: updated.genuisAnalyticsEnabled,
        smtpEnabled: updated.smtpEnabled,
        otpLength: updated.otpLength,
      },
    });
    invalidateSiteSettingsRamCache();
    invalidateDynamicConfigCache(['system_settings', 'seo_daily_audits']);
    await syncTablesToPostgresNow(['system_settings', 'seo_daily_audits']);
    broadcastGlobalEvent('system:config_updated', { scope: 'site_settings' });
    res.json({ updated: true, settings: updated });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur sauvegarde paramètres site.' });
  }
});

workspaceRouter.get(
  '/admin/legal-content',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (_req, res) => {
    try {
      await ensureDynamicConfigFreshFromSupabase();
      res.json({ content: getDynamicLegalContent() });
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur chargement contenu légal.' });
    }
  }
);

workspaceRouter.put(
  '/admin/legal-content',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const updated = saveDynamicLegalContent(req.body ?? {}, { markAdminCustomized: true });
      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_LEGAL_CONTENT_UPDATED',
        targetType: 'system_settings',
        details: {
          privacyArticlesCount: updated.privacyArticles?.length,
          publisherRulesCount: updated.publisherRules?.length,
          advertiserRulesCount: updated.advertiserRules?.length,
          agencyRulesCount: updated.agencyRules?.length,
          tenClausesCount: updated.tenClauses?.length,
        },
      });
      invalidateSiteSettingsRamCache();
      invalidateDynamicConfigCache(['system_settings']);
      await syncTablesToPostgresNow(['system_settings']);
      broadcastGlobalEvent('system:config_updated', { scope: 'legal_content' });
      res.json({ updated: true, content: updated });
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur sauvegarde contenu légal.' });
    }
  }
);

workspaceRouter.post(
  '/admin/site-settings/test-smtp',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    const recipient = String(req.body?.to || req.user!.email || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
      res.status(400).json({ error: 'Adresse email destinataire invalide pour le test SMTP.' });
      return;
    }

    const cfg = getPublicSiteConfig();
    const result = await sendSmtpEmail({
      to: recipient,
      subject: `[Test SMTP] ${cfg.siteName} — Configuration opérationnelle`,
      text: `Ceci est un email de test envoyé depuis l’espace Réglages Site & SEO de ${cfg.siteName}.\n\nSi vous recevez ce message, votre serveur SMTP est correctement configuré.`,
      forceEvenIfDisabled: true,
    });

    if (!result.sent) {
      res.status(400).json({ error: result.reason || 'Impossible d’envoyer l’email de test SMTP.' });
      return;
    }

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_SMTP_TEST_SENT',
      targetType: 'system_settings',
      details: { to: recipient, messageId: result.messageId },
    });

    res.json({ sent: true, messageId: result.messageId, to: recipient });
  }
);

workspaceRouter.post(
  '/admin/site-settings/test-twilio',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    const rawPhone = String(req.body?.phone || req.user!.phone || '').trim();
    const countryCode = String(req.body?.countryCode || req.user!.countryCode || 'BJ').trim().toUpperCase();
    const phoneCheck = await validatePhoneRealness(rawPhone, countryCode);
    if (!phoneCheck.valid) {
      res.status(400).json({ error: phoneCheck.reason || 'Numéro mobile invalide pour le test Twilio.' });
      return;
    }

    const testCode = generateOtpCode(6);
    const smsRes = await sendTwilioOtpSms({
      to: phoneCheck.normalizedPhone,
      code: testCode,
      expiryMinutes: 5,
    });

    if (!smsRes.sent) {
      res.status(400).json({ error: smsRes.error || 'Impossible d’envoyer le SMS de test Twilio.' });
      return;
    }

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_TWILIO_TEST_SENT',
      targetType: 'system_settings',
      details: { to: phoneCheck.normalizedPhone, messageId: smsRes.messageId, lineType: phoneCheck.lineType, carrier: phoneCheck.carrier },
    });

    res.json({
      sent: true,
      to: phoneCheck.normalizedPhone,
      messageId: smsRes.messageId,
      lineType: phoneCheck.lineType,
      carrier: phoneCheck.carrier || null,
    });
  }
);

workspaceRouter.get(
  '/admin/site-settings/genuis-analytics',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (_req, res) => {
    try {
      const since7d = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
      const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
      await ensureOperationalTablesFreshFromSupabase(
        'genuis_analytics_bridge',
        ['oauth_bridge_tokens', 'bridge_checkout_intents', 'bridge_webhook_deliveries', 'bridge_autopilot_proposals', 'campaigns'],
        10_000
      );
      const geniisTraffic = buildGeniisTrafficAnalyticsReport(30);
      const pgAnalytics = await queryGenuisAnalyticsFromSupabase(since7d, since30d);
      if (pgAnalytics) {
        res.json({ ...pgAnalytics, geniisTraffic });
        return;
      }

      const db = getDb();

    const summary7d = db
      .prepare(`
        SELECT
          COUNT(*) as totalEvents,
          SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) as pageviews,
          SUM(CASE WHEN event_type = 'contact_submit' THEN 1 ELSE 0 END) as contactSubmits,
          COUNT(DISTINCT session_hash) as uniqueVisitors
        FROM genuis_analytics_events
        WHERE created_at >= ?
      `)
      .get(since7d) as { totalEvents: number; pageviews: number; contactSubmits: number; uniqueVisitors: number };

    const summary30d = db
      .prepare(`
        SELECT
          COUNT(*) as totalEvents,
          SUM(CASE WHEN event_type = 'pageview' THEN 1 ELSE 0 END) as pageviews,
          COUNT(DISTINCT session_hash) as uniqueVisitors
        FROM genuis_analytics_events
        WHERE created_at >= ?
      `)
      .get(since30d) as { totalEvents: number; pageviews: number; uniqueVisitors: number };

    const topPages = db
      .prepare(`
        SELECT page_path as pagePath, COUNT(*) as hits,
               ROUND(AVG(CASE WHEN duration_ms > 0 THEN duration_ms / 1000.0 END), 1) as avgDwellSec,
               ROUND(AVG(CASE WHEN scroll_depth > 0 THEN scroll_depth END), 0) as avgScrollPct
        FROM genuis_analytics_events
        WHERE created_at >= ?
        GROUP BY page_path
        ORDER BY hits DESC
        LIMIT 10
      `)
      .all(since30d) as Array<{ pagePath: string; hits: number; avgDwellSec: number | null; avgScrollPct: number | null }>;

    const byDevice = db
      .prepare(`
        SELECT COALESCE(device_type, 'desktop') as deviceType, COUNT(*) as hits
        FROM genuis_analytics_events
        WHERE created_at >= ?
        GROUP BY device_type
        ORDER BY hits DESC
      `)
      .all(since30d) as Array<{ deviceType: string; hits: number }>;

    const byCountry = db
      .prepare(`
        SELECT COALESCE(country_code, 'BJ') as countryCode, COUNT(*) as hits
        FROM genuis_analytics_events
        WHERE created_at >= ?
        GROUP BY country_code
        ORDER BY hits DESC
        LIMIT 10
      `)
      .all(since30d) as Array<{ countryCode: string; hits: number }>;

    const byCity = db
      .prepare(`
        SELECT COALESCE(city, 'Cotonou') as city, COALESCE(country_code, 'BJ') as countryCode, COUNT(*) as hits
        FROM genuis_analytics_events
        WHERE created_at >= ?
        GROUP BY city, country_code
        ORDER BY hits DESC
        LIMIT 10
      `)
      .all(since30d) as Array<{ city: string; countryCode: string; hits: number }>;

    const byOs = db
      .prepare(`
        SELECT COALESCE(os_name, 'Inconnu') as osName, COUNT(*) as hits
        FROM genuis_analytics_events
        WHERE created_at >= ?
        GROUP BY os_name
        ORDER BY hits DESC
        LIMIT 8
      `)
      .all(since30d) as Array<{ osName: string; hits: number }>;

    const byBrowser = db
      .prepare(`
        SELECT COALESCE(browser_name, 'Navigateur') as browserName, COUNT(*) as hits
        FROM genuis_analytics_events
        WHERE created_at >= ?
        GROUP BY browser_name
        ORDER BY hits DESC
        LIMIT 8
      `)
      .all(since30d) as Array<{ browserName: string; hits: number }>;

    const bySource = db
      .prepare(`
        SELECT COALESCE(traffic_source, 'direct') as source, COUNT(*) as hits
        FROM genuis_analytics_events
        WHERE created_at >= ?
        GROUP BY traffic_source
        ORDER BY hits DESC
        LIMIT 8
      `)
      .all(since30d) as Array<{ source: string; hits: number }>;

    const topServices = db
      .prepare(`
        SELECT COALESCE(service_tag, page_path) as serviceTag, COUNT(*) as hits,
               ROUND(AVG(CASE WHEN duration_ms > 0 THEN duration_ms / 1000.0 END), 1) as avgDwellSec
        FROM genuis_analytics_events
        WHERE created_at >= ? AND service_tag IS NOT NULL AND LENGTH(service_tag) > 0
        GROUP BY COALESCE(service_tag, page_path)
        ORDER BY hits DESC
        LIMIT 8
      `)
      .all(since30d) as Array<{ serviceTag: string; hits: number; avgDwellSec: number | null }>;

    const navigationFlows = db
      .prepare(`
        SELECT previous_path as fromPath, page_path as toPath, COUNT(*) as transitions
        FROM genuis_analytics_events
        WHERE created_at >= ? AND previous_path IS NOT NULL AND LENGTH(previous_path) > 0 AND previous_path != page_path
        GROUP BY previous_path, page_path
        ORDER BY transitions DESC
        LIMIT 10
      `)
      .all(since30d) as Array<{ fromPath: string; toPath: string; transitions: number }>;

    const dailyTrend = db
      .prepare(`
        SELECT SUBSTR(created_at, 1, 10) as day,
               COUNT(*) as totalHits,
               COUNT(DISTINCT session_hash) as uniqueVisitors
        FROM genuis_analytics_events
        WHERE created_at >= ?
        GROUP BY SUBSTR(created_at, 1, 10)
        ORDER BY day ASC
      `)
      .all(since7d) as Array<{ day: string; totalHits: number; uniqueVisitors: number }>;

    const contactMessages = db
      .prepare('SELECT id, name, email, phone, topic, message, status, created_at FROM contact_messages ORDER BY created_at DESC LIMIT 30')
      .all();

    res.json({
      summary7d: {
        totalEvents: Number(summary7d?.totalEvents || 0),
        pageviews: Number(summary7d?.pageviews || 0),
        contactSubmits: Number(summary7d?.contactSubmits || 0),
        uniqueVisitors: Number(summary7d?.uniqueVisitors || 0),
      },
      summary30d: {
        totalEvents: Number(summary30d?.totalEvents || 0),
        pageviews: Number(summary30d?.pageviews || 0),
        uniqueVisitors: Number(summary30d?.uniqueVisitors || 0),
      },
      topPages,
      byDevice,
      byCountry,
      byCity,
      byOs,
      byBrowser,
      bySource,
      topServices,
      navigationFlows,
      dailyTrend,
      contactMessages,
      geniisTraffic,
    });
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur chargement analytique.' });
    }
  }
);

workspaceRouter.get(
  '/admin/analytics/geniis-traffic',
  authenticateSession,
  requireRoles(...ADMIN_ROLES),
  async (req, res) => {
    try {
      const days = Number.isFinite(Number(req.query.days)) ? Math.max(1, Math.min(90, Number(req.query.days))) : 30;
      await ensureOperationalTablesFreshFromSupabase(
        'admin_geniis_traffic',
        ['oauth_bridge_tokens', 'bridge_checkout_intents', 'bridge_webhook_deliveries', 'bridge_autopilot_proposals', 'campaigns'],
        10_000
      );
      res.json(buildGeniisTrafficAnalyticsReport(days));
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur chargement trafic Geniis.' });
    }
  }
);

workspaceRouter.patch(
  '/admin/contact-messages/:id',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin', 'support'),
  (req, res) => {
    const status = String(req.body?.status || '');
    if (!['new', 'replied', 'archived'].includes(status)) {
      res.status(400).json({ error: 'Statut invalide.' });
      return;
    }
    const db = getDb();
    db.prepare('UPDATE contact_messages SET status = ? WHERE id = ?').run(status, req.params.id);
    schedulePostgresTablesSync(['contact_messages'], 200);
    res.json({ updated: true, status });
  }
);

workspaceRouter.post(
  '/admin/otp/generate',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const phone = String(req.body?.phone || '').trim();
    const purpose = String(req.body?.purpose || 'support_verify').trim().slice(0, 40);
    const deliverEmail = Boolean(req.body?.sendEmail);
    const deliverSms = Boolean(req.body?.sendSms);

    if ((!email || !email.includes('@')) && !phone) {
      res.status(400).json({ error: 'Adresse email ou numéro de téléphone utilisateur requis pour générer un OTP.' });
      return;
    }

    const db = getDb();
    const targetUser = (email && email.includes('@')
      ? db.prepare('SELECT id, email, phone, full_name FROM users WHERE LOWER(email) = ?').get(email)
      : db.prepare('SELECT id, email, phone, full_name FROM users WHERE phone = ?').get(phone)) as
      | { id: string; email: string; phone: string | null; full_name: string }
      | undefined;

    if (!targetUser) {
      res.status(404).json({ error: 'Aucun compte utilisateur enregistré avec cet identifiant.' });
      return;
    }

    const otpConfig = getOtpConfig();
    const otpCode = generateOtpCode(otpConfig.length);
    const now = new Date().toISOString();
    const expiryMinutes = otpConfig.expiryMinutes || 5;
    const expiresAt = new Date(Date.now() + expiryMinutes * 60 * 1000).toISOString();
    const challengeId = randomUUID();
    const channel: 'email' | 'sms' = deliverSms && targetUser.phone ? 'sms' : 'email';
    const target = channel === 'sms' && targetUser.phone ? targetUser.phone : targetUser.email;

    db.prepare(`
      INSERT INTO otp_challenges (id, user_id, channel, target, code_hash, purpose, expires_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(challengeId, targetUser.id, channel, target, hashOtpCode(otpCode, targetUser.id), purpose, expiresAt, now);

    sendNotification({
      userId: targetUser.id,
      title: 'Code OTP de sécurité WhatsAds',
      body: `Code généré par le support (${purpose}) : ${otpCode} — valable ${expiryMinutes} minutes.`,
      channel: 'in_app',
    });

    let emailDelivered = false;
    if (deliverEmail && !targetUser.email.endsWith('@mobile.whatsads.com')) {
      const mailRes = await sendSmtpEmail({
        to: targetUser.email,
        subject: 'Votre code OTP WhatsAds',
        text: `Bonjour ${targetUser.full_name},\n\nVoici votre code de vérification OTP WhatsAds : ${otpCode}\nMotif : ${purpose}\nValidité : ${expiryMinutes} minutes.\n\nSupport WhatsAds`,
      });
      emailDelivered = mailRes.sent;
    }

    let smsDelivered = false;
    if (deliverSms && targetUser.phone) {
      const smsRes = await sendTwilioOtpSms({
        to: targetUser.phone,
        code: otpCode,
        expiryMinutes,
      });
      smsDelivered = smsRes.sent;
    }

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_OTP_GENERATED',
      targetType: 'otp_challenge',
      targetId: challengeId,
      details: { targetUserId: targetUser.id, purpose, channel, deliverEmail, emailDelivered, deliverSms, smsDelivered },
    });

    schedulePostgresTablesSync(['otp_challenges', 'notifications'], 150);

    res.status(201).json({
      challengeId,
      otpCode,
      targetEmail: targetUser.email,
      targetPhone: targetUser.phone,
      targetName: targetUser.full_name,
      purpose,
      channel,
      length: otpConfig.length,
      expiryMinutes,
      expiresAt,
      emailDelivered,
      smsDelivered,
    });
  }
);

// ============================================================
// ADMIN DYNAMIC FAQ MANAGEMENT
// ============================================================

workspaceRouter.get('/admin/faqs', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (_req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    res.json({ faqs: getAdminFaqItems() });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement FAQ.' });
  }
});

workspaceRouter.post('/admin/faqs', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  try {
    const created = createFaqItem(req.body ?? {});
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_FAQ_CREATED',
      targetType: 'faq_item',
      targetId: created.id,
      details: { category: created.category, question: created.question.slice(0, 100) },
    });
    invalidateDynamicConfigCache(['faq_items']);
    await syncTablesToPostgresNow(['faq_items']);
    broadcastGlobalEvent('system:config_updated', { scope: 'faqs' });
    res.status(201).json({ faq: created });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur lors de la création de la question FAQ.' });
  }
});

workspaceRouter.put('/admin/faqs/:id', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  try {
    const updated = updateFaqItem(String(req.params.id), req.body ?? {});
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_FAQ_UPDATED',
      targetType: 'faq_item',
      targetId: updated.id,
      details: { category: updated.category, active: updated.active },
    });
    invalidateDynamicConfigCache(['faq_items']);
    await syncTablesToPostgresNow(['faq_items']);
    broadcastGlobalEvent('system:config_updated', { scope: 'faqs' });
    res.json({ faq: updated });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de mettre à jour cette question FAQ.' });
  }
});

workspaceRouter.delete('/admin/faqs/:id', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  try {
    const deleted = deleteFaqItem(String(req.params.id));
    if (!deleted) {
      res.status(404).json({ error: 'Question FAQ introuvable.' });
      return;
    }
    invalidateDynamicConfigCache(['faq_items']);
    await deleteRemotePostgresRow('faq_items', String(req.params.id));
    broadcastGlobalEvent('system:config_updated', { scope: 'faqs' });
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_FAQ_DELETED',
      targetType: 'faq_item',
      targetId: String(req.params.id),
    });
    res.json({ deleted: true });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression question FAQ.' });
  }
});

// ============================================================
// ADMIN SOVEREIGN SEO WAR ROOM, KEYWORD RADAR, COMPETITORS, BOT LOGS & GA4 COMPARATOR
// ============================================================

workspaceRouter.get('/admin/seo/war-room', authenticateSession, requireRoles('super_admin', 'ops_admin'), async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'admin_seo_war_room',
      ['seo_keywords_radar', 'seo_competitors', 'seo_daily_audits', 'publisher_profiles', 'ga4_comparison_snapshots', 'seo_google_trends'],
      15_000
    );
    const db = getDb();
    const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const keywords = db
      .prepare('SELECT * FROM seo_keywords_radar ORDER BY opportunity_score DESC, last_checked_at DESC LIMIT 80')
      .all();
    const competitors = db
      .prepare('SELECT * FROM seo_competitors ORDER BY created_at DESC LIMIT 25')
      .all();
    const audits = db
      .prepare('SELECT * FROM seo_daily_audits ORDER BY audit_date DESC LIMIT 14')
      .all() as Array<Record<string, unknown>>;
    const botCrawls = db
      .prepare('SELECT * FROM seo_bot_crawl_logs ORDER BY created_at DESC LIMIT 40')
      .all();
    const botStats = db
      .prepare(`
        SELECT bot_name as botName, COUNT(*) as hits, MAX(created_at) as lastSeen
        FROM seo_bot_crawl_logs
        WHERE created_at >= ?
        GROUP BY bot_name
        ORDER BY hits DESC
      `)
      .all(since30d);

    const ga4Snapshots = db
      .prepare('SELECT * FROM ga4_comparison_snapshots ORDER BY created_at DESC LIMIT 8')
      .all();

    const { comparison, decisions, vitals7d } = buildGa4ComparisonAndDecisions();

    const showcaseCreators = db
      .prepare(`
        SELECT id, public_name as publicName, public_slug as publicSlug, country_code as countryCode, city,
               trust_score as trustScore, COALESCE(showcase_views, 0) as showcaseViews,
               COALESCE(badge_embed_count, 0) as badgeEmbedCount,
               COALESCE(public_showcase_enabled, 1) as showcaseEnabled
        FROM publisher_profiles
        ORDER BY (COALESCE(showcase_views, 0) + COALESCE(badge_embed_count, 0)) DESC, trust_score DESC
        LIMIT 30
      `)
      .all();

    const faqMisses = db
      .prepare(`
        SELECT page_path as query, COUNT(*) as count, MAX(created_at) as lastAskedAt
        FROM genuis_analytics_events
        WHERE event_type = 'faq_miss' AND created_at >= ?
        GROUP BY page_path
        ORDER BY count DESC
        LIMIT 15
      `)
      .all(since30d);

    const topCities = db
      .prepare(`
        SELECT COALESCE(city, 'Cotonou') as city, COALESCE(country_code, 'BJ') as countryCode,
               COUNT(*) as hits,
               ROUND(AVG(CASE WHEN duration_ms > 0 THEN duration_ms / 1000.0 END), 1) as avgDwellSec
        FROM genuis_analytics_events
        WHERE created_at >= ?
        GROUP BY city, country_code
        ORDER BY hits DESC
        LIMIT 12
      `)
      .all(since30d);

    const topServices = db
      .prepare(`
        SELECT COALESCE(service_tag, page_path) as serviceTag, COUNT(*) as hits,
               ROUND(AVG(CASE WHEN duration_ms > 0 THEN duration_ms / 1000.0 END), 1) as avgDwellSec,
               ROUND(AVG(CASE WHEN scroll_depth > 0 THEN scroll_depth END), 0) as avgScrollPct
        FROM genuis_analytics_events
        WHERE created_at >= ?
        GROUP BY COALESCE(service_tag, page_path)
        ORDER BY hits DESC
        LIMIT 12
      `)
      .all(since30d);

    const navigationFlows = db
      .prepare(`
        SELECT previous_path as fromPath, page_path as toPath, COUNT(*) as transitions
        FROM genuis_analytics_events
        WHERE created_at >= ? AND previous_path IS NOT NULL AND LENGTH(previous_path) > 0 AND previous_path != page_path
        GROUP BY previous_path, page_path
        ORDER BY transitions DESC
        LIMIT 12
      `)
      .all(since30d);

    const activeFaqRow = db.prepare('SELECT COUNT(*) as cnt FROM faq_items WHERE active = 1').get() as { cnt: number };
    const coldSeo = await querySeoColdLogsFromSupabase(since30d);

    const visitorDays = Number.isFinite(Number(req.query.days)) ? Math.max(1, Math.min(90, Number(req.query.days))) : 30;
    const includeAdmins = req.query.includeAdmins !== 'false';
    const visitorIntelligence = buildWarRoomVisitorIntelligence({ days: visitorDays, includeAdmins });

    res.json({
      keywords,
      competitors,
      audits: audits.map((a) => ({
        ...a,
        ga4Comparison: JSON.parse(String(a.ga4_comparison_json || '{}')),
        autoDecisions: JSON.parse(String(a.auto_decisions_json || '[]')),
        checks: JSON.parse(String(a.checks_json || '[]')),
      })),
      liveChecks: buildAuditChecksWithProposals(),
      autoPilotEnabled: isSeoAutoPilotEnabled(),
      activeFaqCount: Number(activeFaqRow?.cnt || 0),
      botCrawls: coldSeo?.botCrawls ?? botCrawls,
      botStats: coldSeo?.botStats ?? botStats,
      ga4Snapshots,
      liveComparison: comparison,
      liveDecisions: decisions,
      vitals7d,
      showcaseCreators,
      faqMisses: coldSeo?.faqMisses ?? faqMisses,
      topCities: coldSeo?.topCities?.length ? coldSeo.topCities : topCities,
      topServices,
      navigationFlows,
      visitorIntelligence,
      indexNowKey: getIndexNowKey(),
      programmaticPagesCount: SEO_PRIORITY_COUNTRIES.length * SEO_CHANNEL_CATALOG.length,
      channelsCatalog: SEO_CHANNEL_CATALOG,
      gscConfig: getGscAdminConfig(),
      googleTrends: listGoogleTrends(),
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement SEO War Room.' });
  }
});

workspaceRouter.get(
  '/admin/seo/visitors',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  (req: AuthRequest, res) => {
    try {
      const days = Number.isFinite(Number(req.query.days)) ? Math.max(1, Math.min(90, Number(req.query.days))) : 30;
      const segRaw = String(req.query.segment || 'all');
      const segment =
        segRaw === 'new' || segRaw === 'returning' || segRaw === 'old_returning' || segRaw === 'geniis' || segRaw === 'hot_buyers'
          ? segRaw
          : 'all';
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const includeAdmins = req.query.includeAdmins !== 'false';
      const result = buildWarRoomVisitorIntelligence({ days, segment, search, includeAdmins });
      res.json(result);
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur chargement intelligence visiteurs.' });
    }
  }
);

workspaceRouter.post(
  '/admin/seo/visitors/:visitorKey/ai-analysis',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const visitorKey = String(req.params.visitorKey || '').trim();
      const days = Number.isFinite(Number(req.body?.days)) ? Math.max(1, Math.min(90, Number(req.body.days))) : 30;
      const analysis = await generateVisitorAiDeepAnalysis(visitorKey, days);
      res.json(analysis);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Analyse IA indisponible pour ce visiteur.',
      });
    }
  }
);

workspaceRouter.post(
  '/admin/seo/keywords/discover',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const result = await discoverCountryKeywords({
        countryCode: req.body?.countryCode ? String(req.body.countryCode) : 'BJ',
        channelType: req.body?.channelType ? String(req.body.channelType) : 'whatsapp_status',
        seed: req.body?.seed ? String(req.body.seed) : undefined,
        language: req.body?.language ? String(req.body.language) : undefined,
      });
      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_SEO_KEYWORDS_DISCOVERED',
        targetType: 'seo_keywords_radar',
        details: { countryCode: req.body?.countryCode || 'BJ', discovered: result.discovered },
      });
      await syncTablesToPostgresNow(['seo_keywords_radar']);
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Échec de génération de mots-clés.' });
    }
  }
);

workspaceRouter.get(
  '/admin/seo/keywords/:id/preview-faq',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  (req: AuthRequest, res) => {
    try {
      const preview = previewSeoFaqFromKeyword(String(req.params.id));
      res.json(preview);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Mot-clé introuvable.' });
    }
  }
);

workspaceRouter.post(
  '/admin/seo/keywords/:id/create-faq',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const b = req.body ?? {};
      const created = createSeoFaqFromKeyword(String(req.params.id), {
        question: typeof b.question === 'string' ? b.question : undefined,
        answer: typeof b.answer === 'string' ? b.answer : undefined,
        publishImmediately: typeof b.publishImmediately === 'boolean' ? b.publishImmediately : true,
      });
      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: created.published ? 'ADMIN_SEO_KEYWORD_TO_FAQ' : 'ADMIN_SEO_KEYWORD_TO_FAQ_DRAFT',
        targetType: 'faq_items',
        targetId: created.faqId,
        details: { keywordId: req.params.id, question: created.question, published: created.published },
      });
      invalidateDynamicConfigCache(['faq_items']);
      await syncTablesToPostgresNow(['faq_items', 'seo_keywords_radar']);
      res.status(201).json(created);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de créer la FAQ.' });
    }
  }
);

workspaceRouter.post(
  '/admin/seo/keywords/:id/integrate',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const target = String(req.body?.target || '').trim();
      if (!['local_page', 'global_seo', 'genuis_focus', 'ignore'].includes(target)) {
        return res.status(400).json({ error: 'Cible d’intégration invalide.' });
      }
      const result = integrateKeywordTarget(
        String(req.params.id),
        target as 'local_page' | 'global_seo' | 'genuis_focus' | 'ignore'
      );
      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_SEO_KEYWORD_INTEGRATED',
        targetType: 'seo_keywords_radar',
        targetId: String(req.params.id),
        details: { target, status: result.status },
      });
      invalidateSiteSettingsRamCache();
      invalidateDynamicConfigCache(['system_settings']);
      await syncTablesToPostgresNow(['system_settings', 'seo_keywords_radar']);
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible d’intégrer ce mot-clé.' });
    }
  }
);

workspaceRouter.get(
  '/admin/seo/search-console',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (_req, res) => {
    try {
      await ensureDynamicConfigFreshFromSupabase();
      res.json({ config: getGscAdminConfig() });
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur chargement configuration GSC.' });
    }
  }
);

workspaceRouter.put(
  '/admin/seo/search-console',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const config = saveGscAdminConfig((req.body ?? {}) as Record<string, unknown>);
      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_GSC_CONFIG_UPDATED',
        targetType: 'system_settings',
        details: { enabled: config.enabled, authMode: config.authMode, siteUrl: config.siteUrl },
      });
      invalidateSiteSettingsRamCache();
      invalidateDynamicConfigCache(['system_settings']);
      await syncTablesToPostgresNow(['system_settings']);
      res.json({ ok: true, config });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Configuration Google Search Console invalide.' });
    }
  }
);

workspaceRouter.post(
  '/admin/seo/search-console/test',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (_req, res) => {
    try {
      const result = await testGoogleSearchConsoleConnection();
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Échec de connexion à Google Search Console.' });
    }
  }
);

workspaceRouter.post(
  '/admin/seo/search-console/sync',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const result = await syncGoogleSearchConsoleData({
        days: req.body?.days ? Number(req.body.days) : 30,
        siteUrl: req.body?.siteUrl ? String(req.body.siteUrl) : undefined,
      });
      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_GSC_DATA_SYNCED',
        targetType: 'seo_keywords_radar',
        details: { siteUrl: result.siteUrl, syncedRows: result.syncedRows, countriesCount: result.countriesCount },
      });
      invalidateSiteSettingsRamCache();
      invalidateDynamicConfigCache(['system_settings']);
      schedulePostgresTablesSync(['seo_keywords_radar', 'system_settings'], 200);
      res.json({ ...result, config: getGscAdminConfig() });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Échec de synchronisation Search Console.' });
    }
  }
);

workspaceRouter.post(
  '/admin/seo/keywords/import-metrics',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  (req: AuthRequest, res) => {
    try {
      const sourceType = req.body?.sourceType === 'google_ads' ? 'google_ads' : 'search_console';
      const result = importExternalKeywordMetrics({
        sourceType,
        defaultCountryCode: req.body?.defaultCountryCode ? String(req.body.defaultCountryCode) : 'BJ',
        defaultChannelType: req.body?.defaultChannelType ? String(req.body.defaultChannelType) : undefined,
        csvText: req.body?.csvText ? String(req.body.csvText) : '',
      });
      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_SEO_METRICS_IMPORTED',
        targetType: 'seo_keywords_radar',
        details: { sourceType: result.sourceType, importedCount: result.importedCount },
      });
      schedulePostgresTablesSync(['seo_keywords_radar'], 200);
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Échec d’importation des volumes réels.' });
    }
  }
);

workspaceRouter.post(
  '/admin/seo/competitors',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const rawDomain = String(req.body?.domain || '').trim();
      const name = String(req.body?.name || '').trim() || rawDomain;
      const countryCode = String(req.body?.countryCode || 'BJ').toUpperCase().slice(0, 4);
      const safeUrl = await assertSafePublicHttpUrl(rawDomain);
      const domain = safeUrl.hostname.toLowerCase();

      const db = getDb();
      const id = randomUUID();
      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO seo_competitors (id, domain, name, country_code, status, created_at)
        VALUES (?, ?, ?, ?, 'active', ?)
        ON CONFLICT(domain) DO UPDATE SET name = excluded.name, country_code = excluded.country_code
      `).run(id, domain, name.slice(0, 120), countryCode, now);

      const saved = db.prepare('SELECT id FROM seo_competitors WHERE domain = ?').get(domain) as { id: string };
      const crawled = await crawlCompetitorSite(saved.id);
      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_SEO_COMPETITOR_ADDED',
        targetType: 'seo_competitors',
        targetId: saved.id,
        details: { domain },
      });
      await syncTablesToPostgresNow(['seo_competitors']);
      res.status(201).json({ competitor: crawled });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Domaine concurrent invalide.' });
    }
  }
);

workspaceRouter.post(
  '/admin/seo/competitors/:id/crawl',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const competitor = await crawlCompetitorSite(String(req.params.id));
      schedulePostgresTablesSync(['seo_competitors'], 200);
      res.json({ competitor });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible d’analyser ce concurrent.' });
    }
  }
);

workspaceRouter.delete(
  '/admin/seo/competitors/:id',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    const db = getDb();
    db.prepare('DELETE FROM seo_competitors WHERE id = ?').run(String(req.params.id));
    await deleteRemotePostgresRow('seo_competitors', String(req.params.id));
    res.json({ deleted: true });
  }
);

workspaceRouter.post(
  '/admin/seo/audit/run',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  (req: AuthRequest, res) => {
    const audit = runDailySeoAudit('admin_manual');
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_SEO_AUDIT_RUN',
      targetType: 'seo_daily_audits',
      details: { overallScore: audit.overall_score },
    });
    schedulePostgresTablesSync(['seo_daily_audits'], 200);
    res.json({ audit });
  }
);

workspaceRouter.post(
  '/admin/seo/ga4-snapshot',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  (req: AuthRequest, res) => {
    const b = req.body ?? {};
    const result = saveGa4SnapshotAndCompare({
      periodLabel: b.periodLabel === '30d' ? '30d' : '7d',
      gaSessions: Number(b.gaSessions || 0),
      gaUsers: Number(b.gaUsers || 0),
      gaPageviews: Number(b.gaPageviews || 0),
      gaConversions: Number(b.gaConversions || 0),
      gaBounceRate: Number(b.gaBounceRate || 0),
      gaTopCountries: Array.isArray(b.gaTopCountries) ? b.gaTopCountries : [],
      gaTopPages: Array.isArray(b.gaTopPages) ? b.gaTopPages : [],
    });
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_GA4_COMPARISON_SYNCED',
      targetType: 'ga4_comparison_snapshots',
      targetId: result.snapshotId,
    });
    schedulePostgresTablesSync(['ga4_comparison_snapshots'], 200);
    res.status(201).json(result);
  }
);

workspaceRouter.post(
  '/admin/seo/indexnow',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    const baseUrl = resolvePublicBaseUrl(req);
    const result = await pingIndexNow(baseUrl, Array.isArray(req.body?.urls) ? req.body.urls : undefined);
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_SEO_INDEXNOW_PING',
      targetType: 'system_settings',
      details: result,
    });
    invalidateDynamicConfigCache(['system_settings']);
    schedulePostgresTablesSync(['system_settings'], 200);
    res.json(result);
  }
);

workspaceRouter.post(
  '/admin/seo/audit/apply-fix',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const b = req.body ?? {};
      const result = applySeoAuditFix({
        checkKey: String(b.checkKey || ''),
        mode: b.mode === 'manual' ? 'manual' : 'auto',
        customValue: typeof b.customValue === 'string' ? b.customValue : undefined,
        proposalIndex: b.proposalIndex !== undefined ? Number(b.proposalIndex) : 0,
      });
      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_SEO_AUDIT_FIX_APPLIED',
        targetType: 'system_settings',
        targetId: result.checkKey,
        details: { mode: result.mode, overallScore: result.audit?.overall_score },
      });
      invalidateSiteSettingsRamCache();
      invalidateDynamicConfigCache(['system_settings', 'seo_daily_audits']);
      await syncTablesToPostgresNow(['system_settings', 'seo_daily_audits']);
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible d’appliquer la correction SEO.' });
    }
  }
);

workspaceRouter.post(
  '/admin/seo/auto-pilot',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    const enabled = Boolean(req.body?.enabled);
    setSeoAutoPilotEnabled(enabled);
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'ADMIN_SEO_AUTO_PILOT_TOGGLED',
      targetType: 'system_settings',
      details: { enabled },
    });
    invalidateSiteSettingsRamCache();
    invalidateDynamicConfigCache(['system_settings']);
    await syncTablesToPostgresNow(['system_settings']);
    res.json({ ok: true, autoPilotEnabled: enabled });
  }
);

workspaceRouter.get(
  '/admin/seo/speed-diagnostic',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  (_req, res) => {
    res.json(inspectSpeedAndLcpAssets());
  }
);

workspaceRouter.post(
  '/admin/seo/media/compress',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const b = req.body ?? {};
      if (b.compressAllHeavy === true) {
        const bulk = await compressAllHeavyWarRoomMedia();
        logAudit({
          actorUserId: req.user!.id,
          actorRole: req.user!.role,
          action: 'ADMIN_SEO_MEDIA_BULK_COMPRESSED',
          targetType: 'seo_media',
          details: { optimizedCount: bulk.optimizedCount, totalSavedKb: bulk.totalSavedKb },
        });
        schedulePostgresTablesSync(['media_assets'], 250);
        res.json(bulk);
        return;
      }

      const sourceType = b.sourceType === 'media_asset' ? 'media_asset' : 'local_file';
      const target = String(b.target || '').trim();
      if (!target) {
        res.status(400).json({ error: 'Média cible manquant.' });
        return;
      }

      const mode = b.mode === 'manual' ? 'manual' : 'auto';
      const result = await compressWarRoomMediaAsset({
        sourceType,
        target,
        mode,
        quality: b.quality !== undefined ? Number(b.quality) : undefined,
        maxWidth: b.maxWidth !== undefined ? Number(b.maxWidth) : undefined,
        crf: b.crf !== undefined ? Number(b.crf) : undefined,
        targetFormat:
          b.targetFormat === 'webp' || b.targetFormat === 'jpeg' || b.targetFormat === 'mp4' || b.targetFormat === 'keep'
            ? b.targetFormat
            : undefined,
      });

      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_SEO_MEDIA_COMPRESSED',
        targetType: sourceType,
        targetId: target.slice(0, 140),
        details: {
          mode,
          mediaType: result.mediaType,
          originalKb: result.originalKb,
          compressedKb: result.compressedKb,
          savedPercent: result.savedPercent,
        },
      });
      if (sourceType === 'media_asset') {
        schedulePostgresTablesSync(['media_assets'], 250);
      }
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur lors de la compression du média.' });
    }
  }
);

workspaceRouter.post(
  '/admin/seo/trends/sync',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const countryCode = String(req.body?.countryCode || 'BJ').toUpperCase().slice(0, 4);
      const result = await fetchAndSyncGoogleTrends({ countryCode });
      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_SEO_GOOGLE_TRENDS_SYNCED',
        targetType: 'seo_google_trends',
        details: {
          countryCode: result.countryCode,
          syncedCount: result.syncedCount,
          rssCount: result.rssCount,
          suggestCount: result.suggestCount,
        },
      });
      schedulePostgresTablesSync(['seo_google_trends'], 250);
      res.json(result);
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur synchronisation Google Trends.' });
    }
  }
);

workspaceRouter.post(
  '/admin/seo/trends/:id/action',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const action = String(req.body?.action || '').trim();
      if (action !== 'inject_seo' && action !== 'create_faq' && action !== 'generate_brief') {
        res.status(400).json({ error: 'Action tendance invalide.' });
        return;
      }
      const result = actionGoogleTrend(req.params.id, action);
      if (action !== 'generate_brief') {
        invalidateSiteSettingsRamCache();
        invalidateDynamicConfigCache(['system_settings', 'faq_items']);
        logAudit({
          actorUserId: req.user!.id,
          actorRole: req.user!.role,
          action: 'ADMIN_SEO_TREND_ACTIONED',
          targetType: 'seo_google_trends',
          targetId: req.params.id,
          details: { action },
        });
        schedulePostgresTablesSync(['seo_google_trends', 'seo_keywords_radar', 'faq_items', 'system_settings'], 250);
      }
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible d’exécuter l’action sur cette tendance.' });
    }
  }
);

workspaceRouter.post(
  '/admin/seo/pagespeed/check',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const rawUrl = String(req.body?.url || '').trim();
      const targetUrl = rawUrl || resolvePublicBaseUrl(req);
      const strategy = req.body?.strategy === 'desktop' ? 'desktop' : 'mobile';
      const result = await runGooglePageSpeedAudit(targetUrl, strategy);
      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'ADMIN_SEO_PAGESPEED_CHECKED',
        targetType: 'seo_pagespeed',
        details: {
          checkedUrl: result.checkedUrl,
          strategy: result.strategy,
          source: result.source,
          performance: result.scores.performance,
          seo: result.scores.seo,
        },
      });
      schedulePostgresTablesSync(['seo_daily_audits'], 500);
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible d’analyser la page sur PageSpeed.' });
    }
  }
);

// Legal & Compliance Department: Exhaustive Forensic Incidents & Compiled User Offense Dossiers
workspaceRouter.get(
  '/admin/legal-forensics',
  authenticateSession,
  requireRoles(...ADMIN_ROLES),
  async (req: AuthRequest, res) => {
    try {
      await ensureOperationalTablesFreshFromSupabase(
        'admin_legal_forensics',
        ['legal_forensic_incidents', 'legal_user_dossiers', 'users'],
        15_000
      );
      const overview = listLegalForensicOverview({
        q: typeof req.query.q === 'string' ? req.query.q : undefined,
        channelType: typeof req.query.channelType === 'string' ? req.query.channelType : undefined,
        actorType: typeof req.query.actorType === 'string' ? req.query.actorType : undefined,
        methodCode: typeof req.query.methodCode === 'string' ? req.query.methodCode : undefined,
        severity: typeof req.query.severity === 'string' ? req.query.severity : undefined,
        legalStatus: typeof req.query.legalStatus === 'string' ? req.query.legalStatus : undefined,
        campaignId: typeof req.query.campaignId === 'string' ? req.query.campaignId : undefined,
        publisherId: typeof req.query.publisherId === 'string' ? req.query.publisherId : undefined,
        spectatorStatus: typeof req.query.spectatorStatus === 'string' ? req.query.spectatorStatus : undefined,
      });
      res.json(overview);
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur chargement dossiers juridiques.' });
    }
  }
);

workspaceRouter.get(
  '/admin/legal-forensics/users/:userId',
  authenticateSession,
  requireRoles(...ADMIN_ROLES),
  async (req: AuthRequest, res) => {
    try {
      await ensureOperationalTablesFreshFromSupabase(
        'admin_legal_forensics',
        ['legal_forensic_incidents', 'legal_user_dossiers', 'users'],
        15_000
      );
      const detail = getUserLegalDossierDetail(req.params.userId);
      res.json(detail);
    } catch (err: unknown) {
      res.status(404).json({ error: err instanceof Error ? err.message : 'Dossier juridique introuvable.' });
    }
  }
);

workspaceRouter.post(
  '/admin/legal-forensics/judge',
  authenticateSession,
  requireRoles(...ADMIN_ROLES),
  (req: AuthRequest, res) => {
    try {
      const b = req.body ?? {};
      const validStatuses = new Set(['recorded', 'under_legal_review', 'confirmed_offense', 'escalated_legal', 'dismissed']);
      const legalStatus = String(b.legalStatus || 'under_legal_review') as LegalVerdictStatus;
      if (!validStatuses.has(legalStatus)) {
        res.status(400).json({ error: 'Statut juridique invalide.' });
        return;
      }
      const validRisks = new Set(['low', 'medium', 'high', 'critical']);
      const legalRiskLevel = validRisks.has(String(b.legalRiskLevel || ''))
        ? (String(b.legalRiskLevel) as ForensicSeverity)
        : undefined;
      const validActions = new Set(['none', 'suspend', 'ban', 'reactivate']);
      const accountAction = validActions.has(String(b.accountAction || 'none'))
        ? (String(b.accountAction) as 'none' | 'suspend' | 'ban' | 'reactivate')
        : 'none';

      const result = judgeLegalIncidentOrDossier({
        actorUserId: req.user!.id,
        actorEmail: req.user!.email,
        incidentId: typeof b.incidentId === 'string' ? b.incidentId : null,
        userId: typeof b.userId === 'string' ? b.userId : null,
        legalStatus,
        legalRiskLevel,
        legalNote: typeof b.legalNote === 'string' ? b.legalNote : null,
        accountAction,
      });
      if (typeof b.userId === 'string' && b.userId) {
        invalidateSessionCache(undefined, b.userId);
      }
      schedulePostgresTablesSync(
        ['legal_forensic_incidents', 'legal_user_dossiers', 'users', 'sessions'],
        150
      );
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur décision juridique.' });
    }
  }
);

