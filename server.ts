import 'dotenv/config';
import './server/utils/expressAsyncPatch.ts';

// Global process resilience handlers to prevent unexpected termination from dropping HTTP connections
process.on('uncaughtException', (err) => {
  console.error('[WhatsAds Process Resilience] Uncaught exception safely intercepted:', err);
  try {
    getDb().exec('PRAGMA wal_checkpoint(PASSIVE);');
  } catch {}
});
process.on('unhandledRejection', (reason) => {
  console.error('[WhatsAds Process Resilience] Unhandled promise rejection safely intercepted:', reason);
});

import express from 'express';
import compression from 'compression';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { WebSocketServer } from 'ws';
import { runMigrations } from './server/db/migrations.ts';
import { seedReferenceData } from './server/db/seed.ts';
import { seedTemporaryTestAccounts, purgeAutomatedTestArtifacts } from './server/modules/identity/testAccounts.seed.ts';
import {
  deleteRemoteAutomatedTestArtifacts,
  ensurePerformanceIndexesInPostgres,
  flushPostgresSyncNow,
  restoreDatabaseFromPostgresIfNeeded,
  runAutomatedRetentionMaintenance,
  schedulePostgresRowSync,
  schedulePostgresTablesSync,
  syncDatabaseToPostgres,
  syncReferenceAggregates,
} from './server/db/sync.service.ts';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
  ensureUserSessionFreshFromSupabase,
  invalidatePublicTrustCache,
  refreshPublicCreatorFromSupabaseIfNeeded,
} from './server/db/supabaseCache.service.ts';
import { getDb, repairDatabaseIfMalformed } from './server/db/client.ts';
import { getPgStatusSnapshot } from './server/db/postgres.ts';
import {
  getBackblazeStorageStatus,
  getCloudflareR2StorageStatus,
  getStorageRuntimeSettings,
} from './server/modules/media/objectStorage.service.ts';
import { extractSessionTokenFromRequest, parseCookieHeader } from './server/modules/identity/auth.middleware.ts';
import { hashToken } from './server/modules/identity/auth.service.ts';
import { registerUserSocket, unregisterUserSocket } from './server/modules/notifications/notifications.service.ts';
import { processCampaignAutoRenewals } from './server/modules/campaigns/renewal.service.ts';
import { processScheduledAutoPayouts } from './server/modules/finance/payments.service.ts';
import { inspectTreasuryAnomalies } from './server/modules/finance/anomaly.service.ts';
import {
  buildClickTransitionGateHtml,
  getTrackingLinkPreviewInfo,
  isLinkPreviewBot,
  recordTrackingEvent,
} from './server/modules/tracking/tracking.service.ts';
import {
  recordForensicIncident,
} from './server/modules/security/forensicDossier.service.ts';
import {
  signVisitorCookieId,
  verifySignedVisitorCookie,
} from './server/modules/security/geoRisk.service.ts';
import {
  detectCountryFromHeaders,
  registerCalibrationVisit,
  renderCalibrationPageHtml,
} from './server/modules/targeting/audienceLearning.service.ts';
import { authRouter } from './server/modules/identity/auth.routes.ts';
import { campaignsRouter } from './server/routes/campaigns.routes.ts';
import { publicMediaRouter } from './server/modules/media/mediaAccess.service.ts';
import { publishersRouter } from './server/routes/publishers.routes.ts';
import { financeRouter } from './server/routes/finance.routes.ts';
import { workspaceRouter } from './server/routes/workspace.routes.ts';
import { worthRouter } from './server/routes/worth.routes.ts';
import { tiktokRouter } from './server/routes/tiktok.routes.ts';
import { youtubeRouter } from './server/routes/youtube.routes.ts';
import { socialRouter } from './server/routes/social.routes.ts';
import { communityRouter } from './server/routes/community.routes.ts';
import { complianceRouter } from './server/routes/compliance.routes.ts';
import { purgeExpiredAiStudioMediaFiles } from './server/modules/ai-studio/studioConfigAndBilling.service.ts';
import { advisorRouter } from './server/routes/advisor.routes.ts';
import { aiStudioRouter } from './server/routes/aiStudio.routes.ts';
import { bridgeRouter } from './server/routes/bridge.routes.ts';
import { v2CoreRouter, v2BridgeAssetsRouter } from './server/routes/v2Core.routes.ts';
import { localCommerceRouter } from './server/routes/localCommerce.routes.ts';
import { webAdsRouter } from './server/routes/webAds.routes.ts';
import { webIntelRouter, webBridgeIntelRouter } from './server/routes/webIntelligence.routes.ts';
import { appGrowthRouter } from './server/routes/appGrowth.routes.ts';
import { smartLinksRouter } from './server/routes/smartLinks.routes.ts';
import { buildWhatsAdsSdkScript } from './server/modules/app-growth/appGrowth.service.ts';
import { resolveSmartLinkRedirect } from './server/modules/smart-links/smartLinks.service.ts';
import { ensureDefaultRevenuePolicySeeded } from './server/modules/web-ads/webIntelligence.service.ts';
import {
  buildWhatsAdsConsentScript,
  buildWhatsAdsTagScript,
  recordWebsiteCalibrationProbe,
} from './server/modules/web-ads/webAds.service.ts';
import {
  ensureDefaultFeatureFlagsSeeded,
  ensureSelfPlatformCanonicalAsset,
} from './server/modules/asset-registry/assetRegistry.service.ts';
import { renderLocalExplorerHtml, renderLocalStorefrontHtml } from './server/modules/local-commerce/localCommerce.service.ts';
import {
  buildExpressCheckoutPageHtml,
  buildOrderReceiptPageHtml,
  getPublicExpressCheckoutByTrackingCode,
  getPublicReceiptByCode,
} from './server/modules/local-commerce/expressCheckout.service.ts';
import { getGeniisAllowedOrigins } from './server/modules/bridge/geniisBridge.service.ts';
import { trackingAndDocsRouter } from './server/routes/openapi.ts';
import { renderRobotsTxt, renderSitemapXml, resolvePublicBaseUrl } from './server/modules/site/siteConfig.service.ts';
import {
  detectSearchBot,
  ensureTodayAuditAndBaselineSeeds,
  getIndexNowKey,
  injectDynamicSeoIntoHtml,
  logBotCrawl,
  renderBotHomepageSsrHtml,
  renderCertifiedBadgeSvg,
  renderCreatorShowcaseSsrHtml,
  renderProgrammaticGeoChannelHtml,
  runDailySeoAudit,
} from './server/modules/seo/seoEngine.service.ts';

// 1x1 transparent GIF for real campaign impression pixel tracking (/i/:code.gif)
const TRANSPARENT_1X1_GIF = Buffer.from(
  'R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7',
  'base64'
);

// 1. Initialize Relational Database, Restore from PostgreSQL/Supabase if fresh container, Seed & Sync
async function initializePersistenceAndSeeds() {
  runMigrations();
  let restoreConnectionError = false;
  let restoredFromRemote = false;
  if (process.env.DATABASE_URL?.trim()) {
    let bootRestoreWindowExpired = false;
    const restorePromise = restoreDatabaseFromPostgresIfNeeded({
      shouldAbortDestructiveReset: () => bootRestoreWindowExpired,
    });
    const restoreRes = await Promise.race([
      restorePromise,
      new Promise<{
        restored: boolean;
        tablesRestored: number;
        recordsRestored: number;
        reason: string;
        connectionError: boolean;
        timedOut?: boolean;
      }>((resolve) =>
        setTimeout(() => {
          bootRestoreWindowExpired = true;
          resolve({
            restored: false,
            tablesRestored: 0,
            recordsRestored: 0,
            reason: 'Démarrage rapide sur le cache local pendant la vérification Supabase.',
            connectionError: true,
            timedOut: true,
          });
        }, 4_000)
      ),
    ]);
    restoreConnectionError = Boolean(restoreRes.connectionError);
    restoredFromRemote = Boolean(restoreRes.restored);
    if (restoreRes.restored) {
      console.log(`[WhatsAds DB] ${restoreRes.reason}`);
    } else if ('timedOut' in restoreRes && restoreRes.timedOut) {
      void restorePromise
        .then((lateRes) => {
          if (lateRes.restored) {
            invalidatePublicTrustCache();
            console.log(`[WhatsAds DB] ${lateRes.reason}`);
          }
        })
        .catch(() => {});
    }
  }
  seedReferenceData();
  if (process.env.NODE_ENV !== 'production' || process.env.ENABLE_DEMO_ACCOUNTS === '1') {
    seedTemporaryTestAccounts();
  }
  const autoPurgeRes = purgeAutomatedTestArtifacts({ onlyIfNotAlreadyPurged: true });
  if (
    !autoPurgeRes.skipped &&
    (autoPurgeRes.deletedUsers > 0 || autoPurgeRes.deletedPublishers > 0 || autoPurgeRes.deletedCampaigns > 0)
  ) {
    console.log(
      `[WhatsAds DB] Purge auto des résidus de tests : ${autoPurgeRes.deletedUsers} utilisateur(s), ${autoPurgeRes.deletedPublishers} éditeur(s), ${autoPurgeRes.deletedCampaigns} campagne(s) supprimé(s) (4 comptes démo conservés).`
    );
    if (process.env.DATABASE_URL?.trim() && !restoreConnectionError) {
      void deleteRemoteAutomatedTestArtifacts();
    }
  }
  const startupAgg = syncReferenceAggregates(true);
  try {
    getDb().exec('PRAGMA wal_checkpoint(PASSIVE);');
  } catch {}
  const startupRenewed = processCampaignAutoRenewals();
  setInterval(() => {
    try {
      const renewed = processCampaignAutoRenewals();
      if (
        renewed &&
        (Number(renewed.renewedReservations || 0) > 0 ||
          Number(renewed.expiredCampaigns || 0) > 0 ||
          Number(renewed.settledCpdDays || 0) > 0)
      ) {
        schedulePostgresTablesSync([
          'campaigns',
          'reservations',
          'wallets',
          'ledger_transactions',
          'ledger_entries',
          'publisher_profiles',
          'advertiser_profiles',
          'notifications',
          'referrals',
        ]);
        invalidatePublicTrustCache();
      }
      inspectTreasuryAnomalies();
    } catch {}
    void processScheduledAutoPayouts()
      .then((res) => {
        if (res.triggered > 0) {
          schedulePostgresTablesSync([
            'payouts',
            'wallets',
            'ledger_transactions',
            'ledger_entries',
            'notifications',
          ]);
        }
      })
      .catch(() => {});
  }, 5 * 60 * 1000).unref();
  setInterval(() => {
    try {
      getDb().exec('PRAGMA wal_checkpoint(PASSIVE);');
    } catch {}
  }, 60 * 1000).unref();
  if (process.env.DATABASE_URL?.trim() && !restoreConnectionError) {
    if (!restoredFromRemote) {
      syncDatabaseToPostgres()
        .then(() => ensurePerformanceIndexesInPostgres())
        .catch((err) => {
          console.warn('Startup PostgreSQL/Supabase sync deferred:', err instanceof Error ? err.message : err);
        });
    } else {
      void ensurePerformanceIndexesInPostgres().catch(() => {});
      const startupDirty: string[] = [];
      if (startupAgg.walletsEnsured > 0) startupDirty.push('wallets');
      if (startupAgg.notificationPrefsEnsured > 0) startupDirty.push('notification_preferences');
      if (
        startupRenewed &&
        (Number(startupRenewed.renewedReservations || 0) > 0 ||
          Number(startupRenewed.expiredCampaigns || 0) > 0 ||
          Number(startupRenewed.settledCpdDays || 0) > 0)
      ) {
        startupDirty.push(
          'campaigns',
          'reservations',
          'wallets',
          'ledger_transactions',
          'ledger_entries',
          'publisher_profiles',
          'advertiser_profiles',
          'notifications',
          'referrals'
        );
      }
      if (startupDirty.length > 0) {
        schedulePostgresTablesSync(startupDirty, 1000);
      }
    }
  }
  try {
    ensureTodayAuditAndBaselineSeeds();
  } catch {}
  void purgeExpiredAiStudioMediaFiles().catch(() => {});
  setInterval(() => {
    void purgeExpiredAiStudioMediaFiles().catch(() => {});
  }, 30 * 60 * 1000).unref();
  setInterval(() => {
    try {
      runDailySeoAudit('daily_scheduler');
      schedulePostgresTablesSync(['seo_daily_audits', 'seo_keywords_radar', 'seo_competitors'], 1000);
    } catch {}
  }, 24 * 60 * 60 * 1000).unref();
  // Lightweight automated retention maintenance (never runs blocking VACUUM FULL)
  setTimeout(() => {
    void runAutomatedRetentionMaintenance().catch(() => {});
  }, 90 * 1000).unref();
  setInterval(() => {
    void runAutomatedRetentionMaintenance().catch(() => {});
  }, 6 * 60 * 60 * 1000).unref();
}

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(compression({ threshold: 1024 }));
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(self), camera=(self)');
  if (req.path.startsWith('/bridge/')) {
    res.setHeader(
      'Content-Security-Policy',
      `frame-ancestors 'self' ${getGeniisAllowedOrigins().join(' ')}`
    );
  }
  next();
});

// Automatic WebP content negotiation + cache headers for /src/assets/images/*
app.get('/src/assets/images/:filename', (req, res, next) => {
  // Never intercept Vite ES module transform requests (?import, ?url, ?raw, ?inline)
  if (
    req.headers['sec-fetch-dest'] === 'script' ||
    (req.query &&
      ('import' in req.query || 'url' in req.query || 'raw' in req.query || 'inline' in req.query))
  ) {
    next();
    return;
  }
  const filename = String(req.params.filename || '').trim();
  if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
    res.status(400).end();
    return;
  }
  const accept = String(req.headers.accept || '');
  const imagesDir = path.resolve(process.cwd(), 'src/assets/images');
  const distImagesDir = path.resolve(process.cwd(), 'dist/src/assets/images');
  const resolveAssetFile = (name: string) => {
    const devPath = path.join(imagesDir, name);
    if (fs.existsSync(devPath) && fs.statSync(devPath).isFile()) return devPath;
    const prodPath = path.join(distImagesDir, name);
    if (fs.existsSync(prodPath) && fs.statSync(prodPath).isFile()) return prodPath;
    return null;
  };
  if (accept.includes('image/webp') && /\.(png|jpe?g)$/i.test(filename)) {
    const webpName = filename.replace(/\.(png|jpe?g)$/i, '.webp');
    const webpPath = resolveAssetFile(webpName);
    if (webpPath) {
      res.setHeader('Vary', 'Accept, Sec-Fetch-Dest');
      res.setHeader('Content-Type', 'image/webp');
      res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
      res.sendFile(webpPath);
      return;
    }
  }
  const fallbackPath = resolveAssetFile(filename);
  if (fallbackPath) {
    res.setHeader('Vary', 'Accept, Sec-Fetch-Dest');
    res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
    res.sendFile(fallbackPath);
    return;
  }
  next();
});
const LARGE_JSON_PREFIXES = [
  '/api/v1/campaigns/media',
  '/api/v1/ai-studio',
  '/api/v1/worth',
  '/api/v1/advisor/upload-screenshot',
  '/api/v1/advisor/admin/upload-knowledge',
  '/api/v1/seo',
  '/api/v1/media',
  '/api/v1/compliance',
  '/api/v1/publishers',
  '/api/v1/bridge',
];
const WEBHOOK_RAW_BODY_PREFIXES = ['/api/v1/webhooks', '/api/v1/payments/webhook', '/api/v1/bridge/webhooks'];
const saveRawBody = (req: express.Request, _res: express.Response, buf: Buffer) => {
  (req as express.Request & { rawBody?: string }).rawBody = buf.toString('utf8');
};
const largeJsonParser = express.json({ limit: '45mb' });
const standardJsonParser = express.json({ limit: '2mb' });
const webhookJsonParser = express.json({ limit: '2mb', verify: saveRawBody });
app.use((req, res, next) => {
  const pathUrl = req.originalUrl || req.url || '';
  if (WEBHOOK_RAW_BODY_PREFIXES.some((prefix) => pathUrl.startsWith(prefix))) {
    webhookJsonParser(req, res, next);
  } else if (LARGE_JSON_PREFIXES.some((prefix) => pathUrl.startsWith(prefix))) {
    largeJsonParser(req, res, next);
  } else {
    standardJsonParser(req, res, next);
  }
});

// Bounded sliding-window rate limiter with periodic expired bucket cleanup
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
const MAX_RATE_BUCKETS = 10000;
function pruneRateBuckets(now: number): void {
  for (const [k, v] of rateBuckets.entries()) {
    if (v.resetAt < now) {
      rateBuckets.delete(k);
    }
  }
  if (rateBuckets.size > MAX_RATE_BUCKETS) {
    const excess = rateBuckets.size - MAX_RATE_BUCKETS;
    let deleted = 0;
    for (const k of rateBuckets.keys()) {
      rateBuckets.delete(k);
      deleted += 1;
      if (deleted >= excess) break;
    }
  }
}
setInterval(() => pruneRateBuckets(Date.now()), 60_000).unref();

function rateLimit(maxRequests: number, windowMs: number) {
  return (req: express.Request, res: express.Response, next: express.NextFunction): void => {
    const key = `${req.ip}:${req.baseUrl}`;
    const now = Date.now();
    if (rateBuckets.size >= MAX_RATE_BUCKETS) {
      pruneRateBuckets(now);
    }
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt < now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      next();
      return;
    }
    if (bucket.count >= maxRequests) {
      recordForensicIncident({
        actorType: 'visitor',
        channelType: 'platform_api',
        sourceModule: 'express_rate_limiter',
        incidentCategory: 'rate_limit_abuse',
        methodCode: 'RATE_LIMIT_429_BLOCKED',
        severity: 'medium',
        actionTaken: 'http_429_throttled',
        cause: `Limite de débit dépassée (${maxRequests} req/${Math.round(windowMs / 1000)}s)`,
        reason: 'Rafale de requêtes bloquée par la protection anti-abus.',
        ipAddress: req.ip || null,
        userAgent: req.headers['user-agent'] || null,
        requestPath: req.originalUrl,
        httpStatus: 429,
        headers: req.headers,
      });
      res.status(429).json({ error: 'Trop de requêtes. Veuillez patienter quelques instants.' });
      return;
    }
    bucket.count += 1;
    next();
  };
}

// Ensure API endpoints are never cached by browsers or intermediate proxies by default (ETag routes override cleanly)
app.use('/api/v1', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  next();
});

// 2. Centralized Versioned API (/api/v1)
app.use('/api/v1/auth', rateLimit(40, 60_000), authRouter);
app.use('/api/v1/media', rateLimit(240, 60_000), publicMediaRouter);
app.use('/api/v1/campaigns/simulate', rateLimit(30, 60_000));
app.use('/api/v1/campaigns', campaignsRouter);
app.use('/api/v1/publishers', rateLimit(120, 60_000), publishersRouter);
app.use('/api/v1/finance/withdraw', rateLimit(10, 60_000));
app.use('/api/v1/finance/webhooks/feexpay', rateLimit(30, 60_000));
app.use('/api/v1/finance', rateLimit(90, 60_000), financeRouter);
app.use('/api/v1/tracking', rateLimit(120, 60_000), trackingAndDocsRouter);
app.use('/api/v1/worth', rateLimit(60, 60_000), worthRouter);
app.use('/api/v1/public/contact', rateLimit(10, 60_000));
app.use('/api/v1/public/analytics', rateLimit(60, 60_000));
app.use('/api/v1/public/translate', rateLimit(25, 60_000));
app.use('/api/v1/public/faqs/:id/feedback', rateLimit(15, 60_000));
app.use('/api/v1/tiktok', rateLimit(90, 60_000), tiktokRouter);
app.use('/api/v1/youtube', rateLimit(90, 60_000), youtubeRouter);
app.use('/api/v1/social', rateLimit(90, 60_000), socialRouter);
app.use('/api/v1/community', rateLimit(90, 60_000), communityRouter);
app.use('/api/v1/compliance', rateLimit(60, 60_000), complianceRouter);
app.use('/api/v1/advisor/chat', rateLimit(20, 60_000));
app.use('/api/v1/advisor', rateLimit(90, 60_000), advisorRouter);
app.use('/api/v1/ai-studio', rateLimit(60, 60_000), aiStudioRouter);
app.use('/api/v1/bridge', rateLimit(80, 60_000), v2BridgeAssetsRouter, webBridgeIntelRouter, bridgeRouter);
app.use('/api/v1/v2', rateLimit(60, 60_000), v2CoreRouter);
app.use('/api/v1/local-commerce', rateLimit(90, 60_000), localCommerceRouter);
app.use('/api/v1/web-ads', rateLimit(120, 60_000), webAdsRouter);
app.use('/api/v1/web-intel', rateLimit(60, 60_000), webIntelRouter);
app.use('/api/v1/sdk', rateLimit(120, 60_000), appGrowthRouter);
app.use('/api/v1/smart-links', rateLimit(90, 60_000), smartLinksRouter);
app.get('/whatsads.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.send(buildWhatsAdsTagScript(resolvePublicBaseUrl(req)));
});
app.get('/whatsads-sdk.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.send(buildWhatsAdsSdkScript(resolvePublicBaseUrl(req)));
});
app.get('/whatsads-consent.js', (req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600, stale-while-revalidate=86400');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
  res.send(buildWhatsAdsConsentScript(resolvePublicBaseUrl(req)));
});
const trackingPublicRateLimit = rateLimit(120, 60_000);
app.use('/api/v1/impression', trackingPublicRateLimit);
app.use('/api/v1/lead', trackingPublicRateLimit);
app.use('/api/v1/postback', trackingPublicRateLimit);
app.use('/api/v1/conversions/webhook', trackingPublicRateLimit);
app.use('/api/v1/world-traffic', trackingPublicRateLimit);
app.use('/api/v1/geo-matrix-prefs', trackingPublicRateLimit);
app.use('/api/v1', trackingAndDocsRouter);
app.use('/api/v1', workspaceRouter);

// Health endpoint
app.get('/api/v1/health', (_req, res) => {
  const pgStatus = getPgStatusSnapshot();
  const storageSettings = getStorageRuntimeSettings();
  const r2Status = getCloudflareR2StorageStatus();
  const b2Status = getBackblazeStorageStatus();
  const activeMediaProvider =
    storageSettings.activeProvider === 'cloudflare_r2' && storageSettings.r2Enabled && r2Status.configured
      ? 'cloudflare_r2'
      : storageSettings.b2Enabled && b2Status.configured
      ? 'backblaze_b2'
      : storageSettings.r2Enabled && r2Status.configured
      ? 'cloudflare_r2'
      : 'local_ephemeral';

  res.json({
    status: pgStatus.circuitOpen ? 'degraded_local_cache' : 'ok',
    version: '1.0.0',
    firebase: false,
    cloudflare: r2Status.configured,
    backblaze: b2Status.configured,
    mediaProvider: activeMediaProvider,
    trackingModule: 'Tracking WhatsAds',
    persistentDatabaseConfigured: pgStatus.configured,
    persistentDatabaseConnected: pgStatus.configured && !pgStatus.circuitOpen,
    persistentDatabaseCircuitOpen: pgStatus.circuitOpen,
    persistentDatabaseQuotaWarning: pgStatus.quotaOrDiskWarning,
    persistentDatabasePausedUntil: pgStatus.pausedUntil,
    cartoTilesConfigured: Boolean((process.env.CARTO_API_KEY || '').trim()),
  });
});

// Geo-Matrix CARTO / OSM Map Tiles Proxy (keeps CARTO_API_KEY strictly server-side)
const mapTileCache = new Map<string, { buf: Buffer; contentType: string; expiresAt: number }>();
const MAX_MAP_TILE_CACHE_ENTRIES = 400;
const MAX_MAP_TILE_CACHE_BYTES = 24 * 1024 * 1024;
let mapTileCacheBytes = 0;

app.get('/api/v1/public/map-tiles/status', (_req, res) => {
  const hasKey = Boolean((process.env.CARTO_API_KEY || '').trim());
  res.json({ cartoProxyEnabled: hasKey });
});

app.get('/api/v1/public/map-tiles/:style/:z/:x/:y.png', async (req, res) => {
  const style = req.params.style === 'dark_all' ? 'dark_all' : req.params.style === 'voyager' ? 'voyager' : null;
  const z = Number(req.params.z);
  const x = Number(req.params.x);
  const y = Number(req.params.y);

  if (
    !style ||
    !Number.isInteger(z) ||
    !Number.isInteger(x) ||
    !Number.isInteger(y) ||
    z < 0 ||
    z > 20 ||
    x < 0 ||
    y < 0 ||
    x >= Math.pow(2, z) ||
    y >= Math.pow(2, z)
  ) {
    res.status(400).end();
    return;
  }

  const cartoKey = (process.env.CARTO_API_KEY || '').trim();
  const cacheKey = `${style}:${z}:${x}:${y}:${cartoKey ? 'keyed' : 'anon'}`;
  const now = Date.now();
  const cached = mapTileCache.get(cacheKey);
  if (cached && cached.expiresAt > now) {
    res.setHeader('Content-Type', cached.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(cached.buf);
    return;
  }

  const upstreamUrl = cartoKey
    ? `https://basemaps.cartocdn.com/${
        style === 'voyager' ? 'rastertiles/voyager' : 'dark_all'
      }/${z}/${x}/${y}.png?key=${encodeURIComponent(cartoKey)}`
    : style === 'voyager'
    ? `https://tile.openstreetmap.org/${z}/${x}/${y}.png`
    : `https://basemaps.cartocdn.com/dark_all/${z}/${x}/${y}.png`;

  try {
    const upstream = await fetch(upstreamUrl, {
      headers: {
        'User-Agent': 'WhatsAds-GeoMatrix/1.0 (+https://whatsads.com)',
        Accept: 'image/png,image/*,*/*;q=0.8',
      },
      signal: AbortSignal.timeout(8000),
    });

    if (!upstream.ok) {
      res.status(502).end();
      return;
    }

    const arrayBuf = await upstream.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    const contentType = upstream.headers.get('content-type') || 'image/png';

    const existingTile = mapTileCache.get(cacheKey);
    if (existingTile) {
      mapTileCacheBytes = Math.max(0, mapTileCacheBytes - existingTile.buf.byteLength);
      mapTileCache.delete(cacheKey);
    }
    while (
      mapTileCache.size >= MAX_MAP_TILE_CACHE_ENTRIES ||
      (mapTileCacheBytes + buf.byteLength > MAX_MAP_TILE_CACHE_BYTES && mapTileCache.size > 0)
    ) {
      const oldestKey = mapTileCache.keys().next().value;
      if (!oldestKey) break;
      const oldEntry = mapTileCache.get(oldestKey);
      if (oldEntry) mapTileCacheBytes = Math.max(0, mapTileCacheBytes - oldEntry.buf.byteLength);
      mapTileCache.delete(oldestKey);
    }
    mapTileCache.set(cacheKey, { buf, contentType, expiresAt: now + 15 * 60 * 1000 });
    mapTileCacheBytes += buf.byteLength;

    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(buf);
  } catch {
    res.status(502).end();
  }
});

function sanitizeTrackingRedirectUrl(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
  } catch {
    return '/';
  }
  return 'https://whatsads.app';
}

function resolveOrMintVisitorCookie(req: express.Request, res: express.Response): string {
  const cookies = parseCookieHeader(req.headers.cookie);
  const existingVid = verifySignedVisitorCookie(cookies['__wa_vid']);
  if (existingVid) return existingVid;
  const freshVid = randomUUID().replace(/-/g, '');
  const signed = signVisitorCookieId(freshVid);
  const isHttps = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.cookie('__wa_vid', signed, {
    httpOnly: true,
    sameSite: isHttps ? 'none' : 'lax',
    maxAge: 30 * 24 * 60 * 60 * 1000,
    path: '/',
    secure: isHttps,
  });
  return freshVid;
}

// Coalesce high-frequency public tracking table syncs (at most once per 30s) to slash Supabase egress & MVCC bloat
const queuedPublicSyncTables = new Set<string>();
let publicSyncFlushTimer: ReturnType<typeof setTimeout> | null = null;
function queueCoalescedPublicTablesSync(tables: string[], delayMs = 30_000): void {
  for (const t of tables) queuedPublicSyncTables.add(t);
  if (publicSyncFlushTimer) return;
  publicSyncFlushTimer = setTimeout(() => {
    publicSyncFlushTimer = null;
    if (queuedPublicSyncTables.size === 0) return;
    const batch = Array.from(queuedPublicSyncTables);
    queuedPublicSyncTables.clear();
    schedulePostgresTablesSync(batch, 500);
  }, delayMs);
  publicSyncFlushTimer.unref?.();
}

// 3. Tracking WhatsAds Redirect Endpoint (/t/:code) with CGNAT-safe device handshake & preview bot filtering
app.get('/t/:code', rateLimit(90, 60_000), async (req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'track_public',
      ['tracking_links', 'campaigns', 'reservations', 'publisher_profiles'],
      10_000
    );
    res.setHeader('Accept-CH', 'Sec-CH-UA-Model, Sec-CH-UA-Platform, Sec-CH-UA-Platform-Version');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');

    const ua = String(req.headers['user-agent'] || '');
    if (req.query.format !== 'json' && isLinkPreviewBot(ua)) {
      const info = getTrackingLinkPreviewInfo(req.params.code);
      if (!info) {
        res.status(404).send('Lien introuvable.');
        return;
      }
      const expressBot = getPublicExpressCheckoutByTrackingCode(req.params.code);
      const escAttr = (v: string) =>
        String(v || '')
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
      const safeTitle = escAttr(expressBot?.title || info.title);
      const safeDesc = escAttr(
        expressBot?.description ||
          (expressBot
            ? `${expressBot.brandName} — Commande instantanée certifiée`
            : info.title)
      );
      const ogImg = expressBot?.imageUrl
        ? `<meta property="og:image" content="${escAttr(expressBot.imageUrl)}" />`
        : '';
      const ogPrice = expressBot
        ? `<meta property="product:price:amount" content="${escAttr(String(expressBot.comparePriceMinor && expressBot.comparePriceMinor > expressBot.priceMinor ? expressBot.priceMinor : expressBot.priceMinor))}" /><meta property="product:price:currency" content="${escAttr(expressBot.currency)}" />`
        : '';
      res
        .status(200)
        .type('html')
        .send(
          `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8" /><title>${safeTitle}</title><meta property="og:title" content="${safeTitle}" /><meta property="og:description" content="${safeDesc}" /><meta property="og:type" content="${expressBot ? 'product' : 'website'}" />${ogImg}${ogPrice}</head><body>${safeTitle}</body></html>`
        );
      return;
    }

    const visitorToken = resolveOrMintVisitorCookie(req, res);

    if (req.query.format === 'json' || req.query.direct === '1') {
      const detectedCountry = detectCountryFromHeaders(req.headers);
      const result = recordTrackingEvent({
        trackingCode: req.params.code,
        eventType: 'click',
        ip: req.ip || '0.0.0.0',
        userAgent: ua,
        headers: req.headers,
        countryCode: detectedCountry,
        variantId: typeof req.query.v === 'string' ? req.query.v : null,
        visitorToken,
      });

      const safeRedirect = sanitizeTrackingRedirectUrl(result.destinationUrl);
      if (!result.deduplicated) {
        if (result.eventId) {
          schedulePostgresRowSync('tracking_events', result.eventId, 3_000);
        }
        queueCoalescedPublicTablesSync([
          'tracking_links',
          'campaigns',
          'reservations',
          'publisher_profiles',
          'wallets',
          'ledger_transactions',
          'ledger_entries',
          'fraud_alerts',
          'notifications',
        ]);
        invalidatePublicTrustCache();
      }

      if (req.query.format === 'json') {
        res.json(result);
        return;
      }
      res.redirect(302, safeRedirect);
      return;
    }

    const info = getTrackingLinkPreviewInfo(req.params.code);
    if (!info) {
      res.status(404).json({ error: 'Lien Tracking WhatsAds introuvable.' });
      return;
    }

    // Serve Instant Checkout Card ("Annonce-Boutique Instantanée") when enabled on campaign
    await ensureOperationalTablesFreshFromSupabase(
      'track_express_public',
      ['businesses', 'business_products'],
      10_000
    );
    const expressPayload = getPublicExpressCheckoutByTrackingCode(req.params.code);
    if (expressPayload) {
      res
        .status(200)
        .type('html')
        .send(buildExpressCheckoutPageHtml(expressPayload, resolvePublicBaseUrl(req)));
      return;
    }

    res
      .status(200)
      .type('html')
      .send(
        buildClickTransitionGateHtml({
          code: req.params.code,
          campaignTitle: info.title,
        })
      );
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Lien introuvable.' });
  }
});

// 3a-bis. CGNAT-safe Micro-Gate Handshake Collector (/t/:code/go)
app.post('/t/:code/go', rateLimit(90, 60_000), async (req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'track_public',
      ['tracking_links', 'campaigns', 'reservations', 'publisher_profiles'],
      10_000
    );
    const body = (req.body || {}) as Record<string, unknown>;
    const cookieVid = verifySignedVisitorCookie(parseCookieHeader(req.headers.cookie)['__wa_vid']);
    const clientLid = typeof body.lid === 'string' && body.lid.trim().length >= 8 ? body.lid.trim().slice(0, 64) : '';
    const visitorToken = cookieVid || (clientLid ? `lid_${clientLid}` : resolveOrMintVisitorCookie(req, res));

    const scr = typeof body.scr === 'string' ? body.scr.slice(0, 48) : '';
    const hw = typeof body.hw === 'string' ? body.hw.slice(0, 24) : '';
    const gl = typeof body.gl === 'string' ? body.gl.slice(0, 80) : '';
    const tz = typeof body.tz === 'string' ? body.tz.slice(0, 64) : '';
    const lang = typeof body.lang === 'string' ? body.lang.slice(0, 80) : '';
    const touch = body.touch !== undefined ? String(body.touch).slice(0, 8) : '';
    const rttNum = Number(body.rtt);
    const deviceSig = [scr, hw, gl, tz, lang, touch].filter(Boolean).join('|') || null;

    const detectedCountry = detectCountryFromHeaders(req.headers);
    const result = recordTrackingEvent({
      trackingCode: req.params.code,
      eventType: 'click',
      ip: req.ip || '0.0.0.0',
      userAgent: req.headers['user-agent'] || '',
      headers: req.headers,
      countryCode: detectedCountry,
      variantId: typeof req.query.v === 'string' ? req.query.v : null,
      visitorToken,
      deviceSig,
      metadata: {
        ...(tz ? { browserTimezone: tz } : {}),
        ...(lang ? { browserLocale: lang } : {}),
        ...(Number.isFinite(rttNum) && rttNum >= 0 ? { latencyMs: Math.round(rttNum) } : {}),
        ...(scr ? { screenProfile: scr } : {}),
      },
    });

    const safeRedirect = sanitizeTrackingRedirectUrl(result.destinationUrl);
    if (!result.deduplicated) {
      if (result.eventId) {
        schedulePostgresRowSync('tracking_events', result.eventId, 3_000);
      }
      queueCoalescedPublicTablesSync([
        'tracking_links',
        'campaigns',
        'reservations',
        'publisher_profiles',
        'wallets',
        'ledger_transactions',
        'ledger_entries',
        'fraud_alerts',
        'notifications',
      ]);
      invalidatePublicTrustCache();
    }

    res.json({
      ok: true,
      destinationUrl: safeRedirect,
      deduplicated: result.deduplicated,
      status: result.status,
    });
  } catch (err: unknown) {
    res.status(404).json({ error: err instanceof Error ? err.message : 'Lien introuvable.' });
  }
});

// 3a. Tracking WhatsAds Impression Pixel Endpoint (/i/:code.gif)
app.get('/i/:code.gif', rateLimit(120, 60_000), async (req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'pixel_public',
      ['tracking_links', 'campaigns', 'reservations'],
      10_000
    );
    const detectedCountry = detectCountryFromHeaders(req.headers);
    const result = recordTrackingEvent({
      trackingCode: req.params.code,
      eventType: 'impression',
      ip: req.ip || '0.0.0.0',
      userAgent: req.headers['user-agent'] || '',
      headers: req.headers,
      countryCode: detectedCountry,
    });
    if (!result.deduplicated) {
      if (result.eventId) {
        schedulePostgresRowSync('tracking_events', result.eventId, 5_000);
      }
      queueCoalescedPublicTablesSync([
        'tracking_links',
        'wallets',
        'ledger_transactions',
        'ledger_entries',
      ]);
    }
  } catch {
    // Always return valid 1x1 transparent pixel even for expired/unknown codes
  }
  res.status(200);
  res.setHeader('Content-Type', 'image/gif');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.send(TRANSPARENT_1X1_GIF);
});

// 3b. WhatsApp Status Calibration Link Endpoint (/c/:token)
app.get('/c/:token', rateLimit(40, 60_000), async (req, res, next) => {
  try {
    if (/^WA-/i.test(String(req.params.token || '').trim())) {
      next();
      return;
    }
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'cal_public',
      ['publisher_profiles', 'publisher_channels'],
      10_000
    );
    const detectedCountry = detectCountryFromHeaders(req.headers);
    const pub = registerCalibrationVisit({
      token: req.params.token,
      ip: req.ip || '0.0.0.0',
      userAgent: req.headers['user-agent'] || '',
      detectedCountry,
      headers: req.headers,
    });

    if (!pub) {
      res.status(404).send('<html><body style="font-family:sans-serif;padding:32px;text-align:center;"><h2>Lien de calibrage WhatsAds introuvable.</h2></body></html>');
      return;
    }

    schedulePostgresRowSync('publisher_profiles', pub.id, 3_000);
    queueCoalescedPublicTablesSync([
      'reputation_history',
      'worth_fraud_relations',
      'legal_forensic_incidents',
    ]);

    if (req.query.format === 'json') {
      res.json({ ok: true, publisherId: pub.id, detectedCountry });
      return;
    }

    res
      .status(200)
      .type('html')
      .send(
        renderCalibrationPageHtml({
          token: req.params.token,
          publicName: pub.public_name,
          city: pub.city,
          publisherCountryCode: pub.country_code,
          defaultCountryCode: detectedCountry || pub.country_code || 'BJ',
        })
      );
  } catch {
    res.status(500).send('<html><body style="font-family:sans-serif;padding:32px;text-align:center;"><h2>Erreur temporaire de calibrage.</h2></body></html>');
  }
});

// 3c. Website Audience Calibration Probe (/cw/:token) — Sonde Consentie Quartiers & Pays
app.get('/cw/:token', rateLimit(60, 60_000), async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase('web_cal_public', ['websites'], 10_000);
    const detectedCountry = detectCountryFromHeaders(req.headers);
    const probe = recordWebsiteCalibrationProbe({
      token: String(req.params.token || ''),
      ip: String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim(),
      userAgent: String(req.headers['user-agent'] || ''),
      headers: req.headers,
      countryCode: detectedCountry,
    });
    if (!probe) {
      res.status(404).send('<html><body style="font-family:sans-serif;padding:32px;text-align:center;"><h2>Sonde de calibrage site Web introuvable.</h2></body></html>');
      return;
    }
    // Row-level sync for 'websites' is already scheduled inside recordWebsiteCalibrationProbe()
    if (req.query.format === 'json') {
      res.json({
        ok: true,
        websiteId: probe.site.id,
        domain: probe.site.domain,
        detectedCountry: probe.detectedCountry,
        city: probe.city,
        district: probe.district,
      });
      return;
    }
    const esc = (v: string) =>
      String(v || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    res.status(200).type('html').send(`<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>WhatsAds · Sonde Consentie Web (${esc(probe.site.domain)})</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 24px; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
    .card { max-width: 440px; width: 100%; background: #fff; border: 1px solid #e2e8f0; border-radius: 20px; padding: 24px; box-shadow: 0 20px 50px rgba(15,23,42,.08); }
    .pill { display: inline-block; background: #ecfdf5; border: 1px solid #a7f3d0; color: #065f46; font-size: 12px; font-weight: 700; padding: 6px 12px; border-radius: 10px; margin-bottom: 12px; }
    h1 { font-size: 18px; margin: 0 0 8px; }
    p { font-size: 13px; color: #475569; line-height: 1.5; margin: 0 0 16px; }
    .meta { background: #f1f5f9; border-radius: 12px; padding: 12px; font-size: 12px; color: #334155; }
    .btn { display: inline-block; margin-top: 16px; background: #0f172a; color: #fff; text-decoration: none; font-weight: 700; font-size: 13px; padding: 10px 16px; border-radius: 12px; }
  </style>
</head>
<body>
  <div class="card">
    <div class="pill">✓ Audience Web calibrée (K-anonymat garanti)</div>
    <h1>Merci d’avoir confirmé l’audience de ${esc(probe.site.siteName || probe.site.domain)}</h1>
    <p>Votre visite anonyme depuis <strong>${esc(probe.detectedCountry)}${probe.city ? ' · ' + esc(probe.city) : ''}${probe.district ? ' (' + esc(probe.district) + ')' : ''}</strong> contribue à la certification géographique de ce média sans collecte de données personnelles.</p>
    <div class="meta">Domaine certifié : <strong>${esc(probe.site.domain)}</strong> · Calibrations enregistrées : <strong>${probe.site.calibrationClicks}</strong></div>
    <a class="btn" href="https://${esc(probe.site.domain)}">Retourner sur ${esc(probe.site.domain)} →</a>
  </div>
</body>
</html>`);
  } catch {
    res.status(500).send('<html><body style="font-family:sans-serif;padding:32px;text-align:center;"><h2>Erreur temporaire sonde Web.</h2></body></html>');
  }
});

// Dynamic SEO endpoints (/robots.txt & /sitemap.xml) configured via Admin Site Settings
app.get('/robots.txt', async (req, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  const baseUrl = resolvePublicBaseUrl(req);
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.type('text/plain; charset=utf-8').send(renderRobotsTxt(baseUrl));
});

app.get('/sitemap.xml', async (req, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase('seo_sitemap', ['publisher_profiles', 'organizations'], 30_000);
  const baseUrl = resolvePublicBaseUrl(req);
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.type('application/xml; charset=utf-8').send(renderSitemapXml(baseUrl));
});

// IndexNow sovereign verification key file
app.get('/:key.txt', async (req, res, next) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const expectedKey = getIndexNowKey();
    if (req.params.key === expectedKey) {
      res.type('text/plain; charset=utf-8').send(expectedKey);
      return;
    }
    next();
  } catch (err) {
    next(err);
  }
});

// Programmatic Geo x Channel SEO Landing Pages (/pub/:country/:channel)
app.get('/pub/:country/:channel', async (req, res) => {
  const start = Date.now();
  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase('seo_geo_channel', ['publisher_profiles'], 30_000);
  const baseUrl = resolvePublicBaseUrl(req);
  const html = renderProgrammaticGeoChannelHtml({
    baseUrl,
    countrySlug: req.params.country,
    channelSlug: req.params.channel,
  });
  const ua = String(req.headers['user-agent'] || '');
  const bot = detectSearchBot(ua);
  if (!html) {
    if (bot) {
      logBotCrawl({ botName: bot, path: req.originalUrl, countryCode: req.params.country.toUpperCase(), statusCode: 404, renderMs: Date.now() - start, renderedSsr: true, userAgent: ua });
    }
    res.status(404).send('Page locale introuvable.');
    return;
  }
  if (bot) {
    logBotCrawl({
      botName: bot,
      path: req.originalUrl,
      countryCode: req.params.country.toUpperCase(),
      statusCode: 200,
      renderMs: Date.now() - start,
      renderedSsr: true,
      userAgent: ua,
    });
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(html);
});

// Embeddable SVG Certified Badge (/badge/:slug.svg)
app.get('/badge/:slug.svg', async (req, res) => {
  await refreshPublicCreatorFromSupabaseIfNeeded(req.params.slug);
  await ensureOperationalTablesFreshFromSupabase('seo_badges', ['publisher_profiles', 'organizations'], 30_000);
  const svg = renderCertifiedBadgeSvg(String(req.params.slug || ''));
  if (!svg) {
    res.status(404).type('text/plain').send('Badge introuvable');
    return;
  }
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.type('image/svg+xml; charset=utf-8').send(svg);
});

// Public Creator Showcase SSR for Bots (/createur/:slug) -> falls through to SPA for interactive browsers
app.get('/createur/:slug', async (req, res, next) => {
  try {
    const start = Date.now();
    const ua = String(req.headers['user-agent'] || '');
    const bot = detectSearchBot(ua);
    if (!bot) {
      next();
      return;
    }
    await ensureDynamicConfigFreshFromSupabase();
    await refreshPublicCreatorFromSupabaseIfNeeded(req.params.slug);
    const baseUrl = resolvePublicBaseUrl(req);
    const html = renderCreatorShowcaseSsrHtml(baseUrl, String(req.params.slug || ''));
    if (!html) {
      logBotCrawl({ botName: bot, path: req.originalUrl, statusCode: 404, renderMs: Date.now() - start, renderedSsr: true, userAgent: ua });
      res.status(404).send('Vitrine introuvable.');
      return;
    }
    logBotCrawl({ botName: bot, path: req.originalUrl, statusCode: 200, renderMs: Date.now() - start, renderedSsr: true, userAgent: ua });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch (err) {
    next(err);
  }
});

// Standalone Public Mini-Google Local Discovery Engine (/explorer, /explorer/:country/:city/:category)
app.get(['/explorer', '/explorer/:country', '/explorer/:country/:city', '/explorer/:country/:city/:category'], rateLimit(120, 60_000), async (req, res, next) => {
  try {
    const start = Date.now();
    const baseUrl = resolvePublicBaseUrl(req);
    const html = renderLocalExplorerHtml({
      baseUrl,
      q: typeof req.query.q === 'string' ? req.query.q : '',
      country: typeof req.params.country === 'string' ? req.params.country : typeof req.query.country === 'string' ? req.query.country : null,
      city: typeof req.params.city === 'string' ? req.params.city : typeof req.query.city === 'string' ? req.query.city : null,
      category: typeof req.params.category === 'string' ? req.params.category : typeof req.query.category === 'string' ? req.query.category : null,
      delivery: typeof req.query.delivery === 'string' ? req.query.delivery : null,
      promo: req.query.promo === '1' || req.query.promo === 'true',
    });
    const ua = String(req.headers['user-agent'] || '');
    const bot = detectSearchBot(ua);
    if (bot) {
      logBotCrawl({ botName: bot, path: req.originalUrl, statusCode: 200, renderMs: Date.now() - start, renderedSsr: true, userAgent: ua });
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=15, must-revalidate');
    res.status(200).send(html);
  } catch (err) {
    next(err);
  }
});

// Public Ultra-Fast SSR Local Commerce Storefront (/vitrine/:slug) — PageSpeed 98+ & Schema.org LocalBusiness
app.get('/vitrine/:slug', rateLimit(120, 60_000), async (req, res, next) => {
  try {
    const start = Date.now();
    const baseUrl = resolvePublicBaseUrl(req);
    const html = renderLocalStorefrontHtml(baseUrl, String(req.params.slug || ''));
    const ua = String(req.headers['user-agent'] || '');
    const bot = detectSearchBot(ua);
    if (!html) {
      if (bot) logBotCrawl({ botName: bot, path: req.originalUrl, statusCode: 404, renderMs: Date.now() - start, renderedSsr: true, userAgent: ua });
      res.status(404).setHeader('Content-Type', 'text/html; charset=utf-8').send('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Vitrine introuvable</title></head><body style="font-family:system-ui;text-align:center;padding:60px"><h1>Vitrine introuvable</h1><p>Cette vitrine locale n’est pas publiée ou n’existe plus.</p><a href="/">Retour à WhatsAds</a></body></html>');
      return;
    }
    if (bot) {
      logBotCrawl({ botName: bot, path: req.originalUrl, statusCode: 200, renderMs: Date.now() - start, renderedSsr: true, userAgent: ua });
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=10, must-revalidate');
    res.status(200).send(html);
  } catch (err) {
    next(err);
  }
});

// Public Certified Read-Only Order Receipt (/c/:verificationCode)
app.get('/c/:verificationCode', rateLimit(90, 60_000), async (req, res, next) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'receipt_public',
      ['business_orders', 'businesses', 'business_products'],
      10_000
    );
    const receipt = getPublicReceiptByCode(String(req.params.verificationCode || ''));
    if (!receipt) {
      res
        .status(404)
        .setHeader('Content-Type', 'text/html; charset=utf-8')
        .send(
          '<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reçu introuvable</title></head><body style="font-family:system-ui;background:#0f172a;color:#f8fafc;text-align:center;padding:60px 20px"><h1>Reçu introuvable</h1><p style="color:#94a3b8">Ce code de commande ne correspond à aucune transaction enregistrée.</p><a href="/" style="color:#34d399">Retour à WhatsAds</a></body></html>'
        );
      return;
    }
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).send(buildOrderReceiptPageHtml(receipt));
  } catch (err) {
    next(err);
  }
});

// Public Smart Link Router (/s/:code) — safe country/Android/iOS/WhatsApp redirection + UTM + compact analytics
app.get('/s/:code', rateLimit(180, 60_000), (req, res) => {
  const result = resolveSmartLinkRedirect({
    shortCode: String(req.params.code || ''),
    countryCode: detectCountryFromHeaders(req.headers) || 'ZZ',
    userAgent: String(req.headers['user-agent'] || ''),
    referrer: String(req.headers['referer'] || ''),
    ip: String(req.headers['x-forwarded-for'] || req.ip || '').split(',')[0].trim(),
    headers: req.headers,
  });
  if (!result) {
    res
      .status(404)
      .setHeader('Content-Type', 'text/html; charset=utf-8')
      .send('<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Lien introuvable</title></head><body style="font-family:system-ui;text-align:center;padding:60px"><h1>Smart Link introuvable</h1><p>Ce lien court est inactif ou n’existe pas.</p><a href="/">Retour à WhatsAds</a></body></html>');
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer-when-downgrade');
  res.redirect(302, result.targetUrl);
});

// Dynamic Bot SSR Middleware for Homepage & Public Views (Googlebot, Bingbot, WhatsApp, GPTBot, etc.)
app.get('/', async (req, res, next) => {
  try {
    const ua = String(req.headers['user-agent'] || '');
    const bot = detectSearchBot(ua);
    if (!bot) {
      next();
      return;
    }
    await ensureDynamicConfigFreshFromSupabase();
    const start = Date.now();
    const baseUrl = resolvePublicBaseUrl(req);
    const html = renderBotHomepageSsrHtml(baseUrl, req.originalUrl || '/');
    logBotCrawl({
      botName: bot,
      path: req.originalUrl || '/',
      countryCode: detectCountryFromHeaders(req.headers),
      statusCode: 200,
      renderMs: Date.now() - start,
      renderedSsr: true,
      userAgent: ua,
    });
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch (err) {
    next(err);
  }
});

// Global sanitized API error handler with automated SQLite index self-repair
app.use('/api', (err: unknown, req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const errMsg = err instanceof Error ? err.message : String(err);
  const errCode = typeof err === 'object' && err !== null && 'code' in err ? String((err as { code?: unknown }).code || '') : '';
  if (
    errMsg.includes('malformed') ||
    errMsg.includes('SQLITE_CORRUPT') ||
    errMsg.includes('SQLITE_NOTADB')
  ) {
    console.warn('[WhatsAds DB] Malformed database error detected in request, executing self-healing database repair...');
    repairDatabaseIfMalformed();
  }
  recordForensicIncident({
    actorType: 'system',
    channelType: 'platform_api',
    sourceModule: 'express_error_handler',
    incidentCategory: 'api_exception',
    methodCode: errCode || 'API_INTERNAL_ERROR_500',
    severity: 'high',
    actionTaken: 'sanitized_500_returned',
    cause: errMsg.slice(0, 350) || 'Erreur API non gérée',
    reason: `Exception interceptée sur ${req.method} ${req.originalUrl}`,
    ipAddress: req.ip || null,
    userAgent: req.headers['user-agent'] || null,
    requestPath: req.originalUrl,
    httpStatus: 500,
    headers: req.headers,
  });
  console.error('Unhandled API error:', err);
  res.status(500).json({ error: 'Erreur interne du serveur WhatsAds.' });
});

async function startServer() {
  await initializePersistenceAndSeeds();
  const server = http.createServer(app);
  // Configure keepAliveTimeout higher than Nginx keepalive_timeout (65s) to eliminate reverse-proxy 502 socket hangup race conditions
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;
  server.requestTimeout = 120_000;

  // 4. WebSocket Server for Real-time In-App Notifications (Zero Firebase FCM)
  const wss = new WebSocketServer({ noServer: true });
  wss.on('error', (err) => {
    console.error('WebSocketServer error:', err);
  });
  server.on('upgrade', (req, socket, head) => {
    try {
      const parsed = new URL(req.url || '/', 'http://localhost');
      if (parsed.pathname === '/ws/notifications') {
        const originHeader = String(req.headers.origin || '').trim();
        if (originHeader) {
          let originAllowed = false;
          try {
            const originUrl = new URL(originHeader);
            const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
              .split(',')[0]
              .trim()
              .toLowerCase();
            const explicitAllowedOrigins = [
              process.env.APP_URL,
              process.env.PUBLIC_APP_URL,
              process.env.FRONTEND_BRIDGE_ORIGIN,
              resolvePublicBaseUrl(req),
            ]
              .map((v) => {
                try {
                  return v ? new URL(String(v).trim()).origin.toLowerCase() : '';
                } catch {
                  return '';
                }
              })
              .filter(Boolean);
            originAllowed =
              (expectedHost.length > 0 && originUrl.host.toLowerCase() === expectedHost) ||
              originUrl.hostname === 'localhost' ||
              originUrl.hostname === '127.0.0.1' ||
              explicitAllowedOrigins.includes(originUrl.origin.toLowerCase());
          } catch {
            originAllowed = false;
          }
          if (!originAllowed) {
            socket.destroy();
            return;
          }
        }
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      // Ignore malformed upgrade URLs; Vite handles its own /__vite_ws upgrades
    }
  });
  wss.on('connection', async (ws, req) => {
    try {
      const url = new URL(req.url || '', 'http://localhost');
      const queryToken = url.searchParams.get('token');
      const visitorId = url.searchParams.get('visitorId');
      const cookieFallback = extractSessionTokenFromRequest({
        headers: { cookie: req.headers.cookie },
      });
      const token = queryToken || cookieFallback.token;
      if (!token) {
        if (visitorId && /^visitor_[a-zA-Z0-9_-]{6,64}$/.test(visitorId)) {
          registerUserSocket(visitorId, ws);
          ws.send(JSON.stringify({ type: 'connection:ready', visitorId }));
          ws.on('close', () => {
            unregisterUserSocket(visitorId, ws);
          });
          return;
        }
        ws.close(4001, 'Token requis');
        return;
      }
      const tokenHash = hashToken(token);
      await ensureUserSessionFreshFromSupabase(tokenHash);
      const db = getDb();
      const session = db
        .prepare(`
          SELECT s.user_id, s.expires_at, s.revoked_at, s.mfa_verified, u.status, u.mfa_enabled
          FROM sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ?
        `)
        .get(tokenHash) as
        | {
            user_id: string;
            expires_at: string;
            revoked_at: string | null;
            mfa_verified: number;
            status: string;
            mfa_enabled: number;
          }
        | undefined;

      if (
        !session ||
        session.revoked_at ||
        new Date(session.expires_at).getTime() < Date.now() ||
        session.status !== 'active' ||
        (session.mfa_enabled === 1 && session.mfa_verified !== 1)
      ) {
        ws.close(4003, 'Session invalide');
        return;
      }

      registerUserSocket(session.user_id, ws);
      ws.send(JSON.stringify({ type: 'connection:ready', userId: session.user_id }));

      ws.on('close', () => {
        unregisterUserSocket(session.user_id, ws);
      });
    } catch {
      ws.close(4000, 'Erreur WebSocket');
    }
  });

  // 5. Explicit 404 JSON for unhandled API routes (prevents falling through to SPA HTML)
  app.all('/api/*', (_req, res) => {
    res.status(404).json({ error: 'Route API introuvable.' });
  });

  // 5b. Self-Hosted Browser AI Cutout Assets (/studio-ai-models/*) — Zero External API / CDN
  const imglyModelsDistDir = path.resolve(
    process.cwd(),
    'node_modules/@imgly/background-removal-node/dist'
  );
  const ortWebDistDir = path.resolve(process.cwd(), 'node_modules/onnxruntime-web/dist');

  app.get('/studio-ai-models/resources.json', (_req, res) => {
    try {
      const resourcesPath = path.join(imglyModelsDistDir, 'resources.json');
      const baseMap = fs.existsSync(resourcesPath)
        ? (JSON.parse(fs.readFileSync(resourcesPath, 'utf8')) as Record<string, unknown>)
        : {};
      const merged: Record<string, unknown> = { ...baseMap };
      const wasmFiles = [
        'ort-wasm-simd-threaded.wasm',
        'ort-wasm-simd.wasm',
        'ort-wasm-threaded.wasm',
        'ort-wasm.wasm',
      ];
      for (const wasmName of wasmFiles) {
        const wasmPath = path.join(ortWebDistDir, wasmName);
        if (fs.existsSync(wasmPath)) {
          const stat = fs.statSync(wasmPath);
          merged[`/onnxruntime-web/${wasmName}`] = {
            chunks: [{ hash: wasmName, offsets: [0, stat.size] }],
            size: stat.size,
            mime: 'application/wasm',
          };
        }
      }
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=86400');
      res.json(merged);
    } catch {
      res.status(500).json({ error: 'Impossible de charger la table des modèles locaux.' });
    }
  });

  app.get('/studio-ai-models/:filename', (req, res) => {
    const filename = String(req.params.filename || '').trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(filename)) {
      res.status(400).end();
      return;
    }
    const candidateWasm = path.join(ortWebDistDir, filename);
    if (filename.endsWith('.wasm') && fs.existsSync(candidateWasm)) {
      res.setHeader('Content-Type', 'application/wasm');
      res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
      res.sendFile(candidateWasm);
      return;
    }
    const candidateChunk = path.join(imglyModelsDistDir, filename);
    if (fs.existsSync(candidateChunk) && fs.statSync(candidateChunk).isFile()) {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Cache-Control', 'public, max-age=2592000, immutable');
      res.sendFile(candidateChunk);
      return;
    }
    res.status(404).end();
  });

  // 6. Vite Middleware in Dev / Static Serving in Production (with Live Dynamic SEO + Boot Hydration)
  const isSpaHtmlCandidate = (req: express.Request): boolean => {
    if (req.method !== 'GET') return false;
    const p = req.path || '/';
    if (
      p.startsWith('/api/') ||
      p.startsWith('/src/') ||
      p.startsWith('/@') ||
      p.startsWith('/node_modules/') ||
      p.startsWith('/studio-ai-models/') ||
      p.startsWith('/assets/') ||
      p.startsWith('/t/') ||
      p.startsWith('/i/') ||
      p.startsWith('/c/') ||
      p.startsWith('/cw/') ||
      p.startsWith('/s/') ||
      p.startsWith('/vitrine/') ||
      p === '/explorer' ||
      p.startsWith('/explorer/') ||
      p.startsWith('/pub/') ||
      p.startsWith('/badge/')
    ) {
      return false;
    }
    if (/\.[a-zA-Z0-9]{1,6}$/.test(p) && !p.endsWith('.html')) return false;
    const accept = String(req.headers.accept || '');
    return accept.includes('text/html') || accept === '*/*' || !accept;
  };

  if (process.env.NODE_ENV !== 'production') {
    app.get('/dev-sw.js', (_req, res) => {
      res
        .status(200)
        .setHeader('Content-Type', 'text/javascript; charset=utf-8')
        .setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, max-age=0')
        .send(
          `self.addEventListener('install', () => { self.skipWaiting(); });\n` +
            `self.addEventListener('activate', (event) => {\n` +
            `  event.waitUntil((async () => {\n` +
            `    try { await caches.delete('whatsads-images-media-cache'); } catch {}\n` +
            `    try { await self.registration.unregister(); } catch {}\n` +
            `  })());\n` +
            `});\n`
        );
    });
    app.use('/assets', express.static(path.resolve(process.cwd(), 'public/assets'), { maxAge: '7d' }));
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: false,
        hmr: false,
        watch: null,
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.get('*', async (req, res, next) => {
      if (!isSpaHtmlCandidate(req)) {
        next();
        return;
      }
      try {
        await ensureDynamicConfigFreshFromSupabase();
        const rawHtml = fs.readFileSync(path.resolve(process.cwd(), 'index.html'), 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl || '/', rawHtml);
        const seoHtml = injectDynamicSeoIntoHtml(transformed, resolvePublicBaseUrl(req), req.originalUrl || req.path || '/');
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').setHeader('Cache-Control', 'no-cache').send(seoHtml);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    const indexFile = path.join(distDir, 'index.html');
    const cachedProdHtml = fs.existsSync(indexFile) ? fs.readFileSync(indexFile, 'utf8') : '';
    app.use('/assets', express.static(path.join(distDir, 'assets'), { maxAge: '1y', immutable: true }));
    app.use('/src/assets', express.static(path.join(distDir, 'src/assets'), { maxAge: '7d' }));
    app.use(express.static(distDir, { index: false, maxAge: '1h' }));
    app.get('*', async (req, res) => {
      if (!isSpaHtmlCandidate(req)) {
        res.status(404).end();
        return;
      }
      if (!cachedProdHtml) {
        res.status(404).send('Build frontend introuvable.');
        return;
      }
      try {
        await ensureDynamicConfigFreshFromSupabase();
        const seoHtml = injectDynamicSeoIntoHtml(cachedProdHtml, resolvePublicBaseUrl(req), req.originalUrl || req.path || '/');
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').setHeader('Cache-Control', 'no-cache').send(seoHtml);
      } catch {
        res.status(200).setHeader('Content-Type', 'text/html; charset=utf-8').send(cachedProdHtml);
      }
    });
  }

  const port = process.env.NODE_ENV === 'production' ? Number(process.env.PORT || 3000) : 3000;
  try {
    ensureDefaultFeatureFlagsSeeded();
    ensureSelfPlatformCanonicalAsset();
    ensureDefaultRevenuePolicySeeded();
  } catch (err) {
    console.warn('V2 canonical asset bootstrap warning:', err instanceof Error ? err.message : err);
  }
  server.listen(port, '0.0.0.0', () => {
    console.log(`WhatsAds server v1.0.0 listening on http://0.0.0.0:${port}`);
  });

  const gracefulShutdown = async () => {
    await flushPostgresSyncNow().catch(() => {});
    try {
      const db = getDb();
      db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
      db.close();
    } catch {}
    process.exit(0);
  };
  process.once('SIGINT', gracefulShutdown);
  process.once('SIGTERM', gracefulShutdown);
}

startServer().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
