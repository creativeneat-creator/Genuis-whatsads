import { Router } from 'express';
import { createHash, randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import {
  isTrackableExternalWebUrl,
  registerOrUpdateCanonicalAsset,
} from '../modules/asset-registry/assetRegistry.service.ts';
import { getDb, withTransaction } from '../db/client.ts';
import {
  authenticateSession,
  requireRoles,
  ADMIN_ROLES,
  type AuthRequest,
} from '../modules/identity/auth.middleware.ts';
import { validateTargeting } from '../modules/targeting/targeting.service.ts';
import {
  getCloudflareStorageStatus,
  isAllowedDocumentMime,
  isAllowedMediaMime,
  signCloudflareUploadUrl,
  uploadBufferToCloudflareR2,
  validateCreativeMediaSpecs,
} from '../modules/media/cloudflare.service.ts';
import {
  normalizeUploadTarget,
  serveMediaAssetHttpRequest,
} from '../modules/media/mediaAccess.service.ts';
import { optimizeMediaBufferBeforeCloudflare } from '../modules/media/mediaOptimizer.service.ts';
import { runSmartCreativeStudio } from '../modules/creative-studio/studio.service.ts';
import { generateCampaignForecast, simulateAdvertiserProfitability, simulatePublisherRevenue } from '../modules/forecast/forecast.service.ts';
import {
  computeEffectiveCommissionBps,
  getCampaignEscrowBreakdown,
  getUserPrimaryCurrency,
  releaseCampaignUnusedEscrow,
  reserveCampaignBudget,
  settleForfaitReservation,
} from '../modules/finance/ledger.service.ts';
import {
  MIN_VIEWS_FOR_CPV_CPM,
  convertCurrencyMinor,
  getCurrencyPricingPolicy,
  getDefaultCurrencyForCountryCode,
  getExchangeRateInfo,
  normalizeCurrencyCode,
} from '../modules/finance/currencyPricing.service.ts';
import { getAntiVpnSettings } from '../modules/security/geoRisk.service.ts';
import {
  createTrackingLink,
  evaluateCampaignAbVariants,
  getOrCreateTrackingPostbackSecret,
  recordTrackingEvent,
} from '../modules/tracking/tracking.service.ts';
import { matchPublishersForCampaign } from '../modules/reputation/reputation.service.ts';
import { broadcastToUsers, sendNotification } from '../modules/notifications/notifications.service.ts';
import { recordWeeklyActivityStreak, rewardReferralIfQualified } from '../modules/community/community.service.ts';
import { processCampaignAutoRenewals } from '../modules/campaigns/renewal.service.ts';
import {
  getCampaignCollectiveGoalState,
  stopCampaignWithEscrowProtection,
} from '../modules/campaigns/collectiveGoal.service.ts';
import { logAudit } from '../modules/audit/audit.service.ts';
import { triggerBridgeWebhookAsync } from '../modules/bridge/geniisBridge.service.ts';
import { createHmac } from 'node:crypto';
import {
  calculateYouTubeProrataBreakdown,
  normalizeYouTubePackId,
} from '../modules/youtube/youtubePricing.service.ts';
import { deleteRemotePostgresRow, schedulePostgresTablesSync } from '../db/sync.service.ts';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
  invalidatePublicTrustCache,
} from '../db/supabaseCache.service.ts';
import { resolvePublicBaseUrl } from '../modules/site/siteConfig.service.ts';
import { autoApproveExpiredTikTokDrafts } from '../modules/tiktok/tiktokUgc.service.ts';
import {
  getAiStudioAssetDownloadEligibility,
  grantCampaignStudioCashbackIfEligible,
} from '../modules/ai-studio/studioConfigAndBilling.service.ts';
import type { CreativeData, TargetingGroup } from '../../src/types/whatsads.ts';
import {
  sanitizeExpressCheckoutConfig,
  syncCampaignExpressProduct,
} from '../modules/local-commerce/expressCheckout.service.ts';
import { SENSITIVE_KEYWORD_PATTERNS } from '../../shared/webAdsTaxonomy.ts';

function canManageCampaign(
  db: ReturnType<typeof getDb>,
  user: NonNullable<AuthRequest['user']>,
  camp: { advertiser_user_id: string; client_id?: string | null }
): boolean {
  if (ADMIN_ROLES.includes(user.role)) return true;
  if (camp.advertiser_user_id === user.id) return true;
  if (camp.client_id) {
    const clientRow = db
      .prepare('SELECT owner_user_id FROM agency_clients WHERE id = ?')
      .get(camp.client_id) as { owner_user_id: string } | undefined;
    if (clientRow && clientRow.owner_user_id === user.id) return true;
  }
  return false;
}

export const campaignsRouter = Router();

// Auto-save / retrieve campaign draft
campaignsRouter.get('/drafts', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('campaign_drafts', ['campaign_drafts'], 15_000);
    const db = getDb();
    const rows = db
      .prepare('SELECT id, mode, current_step, payload_json, updated_at FROM campaign_drafts WHERE user_id = ? ORDER BY updated_at DESC')
      .all(req.user!.id);
    res.json({ drafts: rows.map((r: Record<string, unknown>) => ({ ...r, payload: JSON.parse(String(r.payload_json)) })) });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur lecture brouillons.' });
  }
});

campaignsRouter.put('/drafts/:draftId', authenticateSession, (req: AuthRequest, res) => {
  const { mode, currentStep, payload } = req.body ?? {};
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db.prepare('SELECT user_id FROM campaign_drafts WHERE id = ?').get(req.params.draftId) as
    | { user_id: string }
    | undefined;

  if (existing && existing.user_id !== req.user!.id) {
    res.status(403).json({ error: 'Accès interdit à ce brouillon.' });
    return;
  }

  db.prepare(`
    INSERT INTO campaign_drafts (id, user_id, mode, current_step, payload_json, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET mode = excluded.mode, current_step = excluded.current_step, payload_json = excluded.payload_json, updated_at = excluded.updated_at
  `).run(req.params.draftId, req.user!.id, mode || 'express', Number(currentStep || 1), JSON.stringify(payload || {}), now);

  schedulePostgresTablesSync(['campaign_drafts'], 200);
  res.json({ saved: true, updatedAt: now });
});

campaignsRouter.delete('/drafts/:draftId', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const db = getDb();
    db.prepare('DELETE FROM campaign_drafts WHERE id = ? AND user_id = ?').run(req.params.draftId, req.user!.id);
    await deleteRemotePostgresRow('campaign_drafts', req.params.draftId);
    res.json({ deleted: true });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression brouillon.' });
  }
});

// Cloudflare R2 signature & media validation
campaignsRouter.get('/media/cloudflare-status', authenticateSession, (_req, res) => {
  res.json(getCloudflareStorageStatus());
});

campaignsRouter.post('/media/sign-upload', authenticateSession, (req: AuthRequest, res) => {
  const safeName = String(req.body?.fileName || 'media')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .slice(0, 80);
  const contentType = req.body?.mimeType ? String(req.body.mimeType).slice(0, 100) : undefined;
  if (contentType && !isAllowedMediaMime(contentType)) {
    res.status(400).json({ error: 'Type de fichier média non autorisé.' });
    return;
  }
  const uploadTarget = normalizeUploadTarget(req.body?.folder, req.body?.visibility);
  const key = `${uploadTarget.keyPrefix}/${req.user!.id}/${randomUUID()}_${safeName}`;
  const signed = signCloudflareUploadUrl({
    key,
    contentType,
  });
  res.json({
    ...signed,
    folder: uploadTarget.folder,
    visibility: uploadTarget.visibility,
  });
});

campaignsRouter.post('/media/validate', authenticateSession, (req, res) => {
  const result = validateCreativeMediaSpecs(req.body ?? {});
  res.json(result);
});

// Direct file upload compressed natively (photos, audios/music, videos) before Cloudflare R2 (or local media_assets fallback)
// Direct file upload compressed natively (photos, audios/music, videos) before Cloudflare R2 (or local media_assets fallback)
campaignsRouter.post('/media/upload', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const { fileName, mimeType, dataBase64, resourceType, folder, visibility, commitMode, retentionDays, sha256Hex, thumbnailDataUrl } = req.body ?? {};
    if (!dataBase64 || typeof dataBase64 !== 'string') {
      res.status(400).json({ error: 'Fichier média manquant.' });
      return;
    }
    const uploadTarget = normalizeUploadTarget(folder, visibility);
    const safeFolder = uploadTarget.folder;
    const isDocFolder = safeFolder === 'docs' || safeFolder === 'private' || uploadTarget.visibility === 'private';
    const safeMime = String(mimeType || 'image/jpeg').toLowerCase().split(';')[0].trim().slice(0, 100);
    if (!isAllowedMediaMime(safeMime) && !(isDocFolder && isAllowedDocumentMime(safeMime))) {
      res.status(400).json({ error: 'Format de fichier non autorisé (utilisez JPG, PNG, WebP, GIF, MP4, WebM, MOV, audio MP3/AAC/M4A/WAV/OGG ou PDF/document pour un dossier privé).' });
      return;
    }
    const cleanBase64 = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
    const rawBuffer = Buffer.from(cleanBase64, 'base64');
    if (rawBuffer.byteLength === 0 || rawBuffer.byteLength > 90 * 1024 * 1024) {
      res.status(400).json({ error: 'Fichier invalide ou supérieur à 90 Mo avant compression serveur.' });
      return;
    }

    let storageTier: 'committed_30d' | 'ephemeral_24h' | 'permanent' = 'permanent';
    let expiresAt: string | null = null;
    const now = new Date();
    const nowIso = now.toISOString();

    if (commitMode === 'campaign_launch' || safeFolder === 'ads') {
      const days = Math.max(1, Math.min(90, Number(retentionDays) || 30));
      storageTier = 'committed_30d';
      expiresAt = new Date(now.getTime() + days * 24 * 60 * 60 * 1000).toISOString();
    } else if (commitMode === 'ephemeral') {
      storageTier = 'ephemeral_24h';
      expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
    }

    const safeSha256 =
      typeof sha256Hex === 'string' && /^[a-fA-F0-9]{32,64}$/.test(sha256Hex.trim())
        ? sha256Hex.trim().toLowerCase()
        : null;

    const db = getDb();
    if (safeSha256) {
      const existing = db
        .prepare(
          `SELECT id, secure_url, resource_type, mime_type, size_bytes, public_id, provider
           FROM media_assets
           WHERE owner_user_id = ? AND sha256_hash = ? AND COALESCE(storage_purged, 0) = 0
           LIMIT 1`
        )
        .get(req.user!.id, safeSha256) as {
          id: string;
          secure_url: string;
          resource_type: string;
          mime_type: string;
          size_bytes: number;
          public_id: string;
          provider: string;
        } | undefined;

      if (existing) {
        db.prepare('UPDATE media_assets SET expires_at = ?, storage_tier = ? WHERE id = ?')
          .run(expiresAt, storageTier, existing.id);
        schedulePostgresTablesSync(['media_assets'], 200);

        res.status(200).json({
          id: existing.id,
          provider: existing.provider,
          visibility: uploadTarget.visibility,
          publicStreamUrl: uploadTarget.visibility === 'public' ? `/api/v1/media/public/${existing.id}` : null,
          storedInCloudflare: existing.provider === 'cloudflare_r2' || existing.provider === 'backblaze_b2',
          storedInCloud: existing.provider === 'cloudflare_r2' || existing.provider === 'backblaze_b2',
          secureUrl: existing.secure_url,
          resourceType: existing.resource_type,
          mimeType: existing.mime_type,
          sizeBytes: existing.size_bytes,
          compressed: true,
          savedPercent: 0,
          expiresAt,
          storageTier,
        });
        return;
      }
    }

    const optimized = await optimizeMediaBufferBeforeCloudflare({
      buffer: rawBuffer,
      mimeType: safeMime,
      resourceType: typeof resourceType === 'string' ? resourceType : undefined,
    });

    if (optimized.buffer.byteLength === 0 || optimized.buffer.byteLength > 28 * 1024 * 1024) {
      res.status(400).json({ error: 'Fichier supérieur à 28 Mo même après compression automatique maximale.' });
      return;
    }

    const assetId = randomUUID();
    const rawSafeName = String(fileName || 'media').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 72) || 'media';
    const baseStem = rawSafeName.replace(/\.[a-zA-Z0-9]{1,6}$/, '') || 'media';
    const finalFileName = `${baseStem}.${optimized.extension}`;
    const objectKey = `${uploadTarget.keyPrefix}/${req.user!.id}/${assetId}_${finalFileName}`;
    let r2Upload: Awaited<ReturnType<typeof uploadBufferToCloudflareR2>>;
    try {
      r2Upload = await uploadBufferToCloudflareR2({
        key: objectKey,
        buffer: optimized.buffer,
        contentType: optimized.mimeType,
      });
    } catch (storageErr: unknown) {
      res.status(503).json({
        error: storageErr instanceof Error ? storageErr.message : 'Stockage Backblaze B2 indisponible.',
        code: 'STORAGE_UNAVAILABLE',
      });
      return;
    }
    const effectiveVisibility = optimized.resourceType === 'document' ? 'private' : uploadTarget.visibility;
    const publicStreamUrl = effectiveVisibility === 'public' ? `/api/v1/media/public/${assetId}` : null;
    const fallbackUrl =
      effectiveVisibility === 'public' && (uploadTarget.folder === 'public' || uploadTarget.folder === 'storefronts')
        ? publicStreamUrl!
        : `/api/v1/campaigns/media/asset/${assetId}`;
    const secureUrl =
      effectiveVisibility === 'public' && r2Upload.uploaded && r2Upload.publicUrl
        ? r2Upload.publicUrl
        : fallbackUrl;
    const safeThumbUrl =
      optimized.resourceType === 'document'
        ? null
        : typeof thumbnailDataUrl === 'string' &&
          thumbnailDataUrl.startsWith('data:image/') &&
          thumbnailDataUrl.length <= 4096
        ? thumbnailDataUrl
        : optimized.resourceType === 'image'
        ? secureUrl
        : null;

    db.prepare(`
      INSERT INTO media_assets (
        id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
        data_base64, resource_type, mime_type, size_bytes, moderation_status,
        expires_at, storage_tier, sha256_hash, storage_purged, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 'approved', ?, ?, ?, 0, ?)
    `).run(
      assetId,
      req.user!.id,
      r2Upload.provider,
      objectKey,
      secureUrl,
      safeThumbUrl,
      optimized.resourceType,
      optimized.mimeType,
      optimized.compressedBytes,
      expiresAt,
      storageTier,
      safeSha256,
      nowIso
    );

    schedulePostgresTablesSync(['media_assets'], 200);

    res.status(201).json({
      id: assetId,
      provider: r2Upload.provider,
      visibility: uploadTarget.visibility,
      publicStreamUrl,
      storedInCloudflare: r2Upload.uploaded,
      storedInCloud: r2Upload.uploaded,
      secureUrl,
      resourceType: optimized.resourceType,
      mimeType: optimized.mimeType,
      sizeBytes: optimized.compressedBytes,
      originalBytes: optimized.originalBytes,
      compressed: optimized.compressed,
      savedPercent: optimized.savedPercent,
      codec: optimized.codec,
      expiresAt,
      storageTier,
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur téléversement média.' });
  }
});

/**
 * Promotes all linked media_assets and ai_studio_assets to an exact 30-day retention window
 * starting from the campaign launch timestamp, ensuring zero premature purge during campaign lifetime.
 */
function promoteCampaignAssets30DayRetention(campaignId: string, creativeJson: string, variantsJson?: string | null): void {
  try {
    const db = getDb();
    const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString();

    const mediaIdMatches = new Set<string>();
    const assetIdMatches = new Set<string>();

    const searchBlob = `${creativeJson} ${variantsJson || ''}`;
    const mediaIdRegex = /\/api\/v1\/(?:campaigns\/media\/asset|media\/public)\/([a-zA-Z0-9_-]{8,64})/g;
    let m: RegExpExecArray | null;
    while ((m = mediaIdRegex.exec(searchBlob)) !== null) {
      if (m[1]) mediaIdMatches.add(m[1]);
    }
    const studioPreviewRegex = /\/api\/v1\/ai-studio\/preview\/([a-zA-Z0-9_-]{8,64})/g;
    while ((m = studioPreviewRegex.exec(searchBlob)) !== null) {
      if (m[1]) assetIdMatches.add(m[1]);
    }

    try {
      const parsedCreative = JSON.parse(creativeJson || '{}');
      if (Array.isArray(parsedCreative.studioAssetIds)) {
        for (const id of parsedCreative.studioAssetIds) {
          if (typeof id === 'string' && id.trim()) assetIdMatches.add(id.trim());
        }
      }
      if (parsedCreative.audioAssetId) {
        assetIdMatches.add(String(parsedCreative.audioAssetId));
      }
    } catch (parseErr) {
      console.error('[WhatsAds Media] creative_json invalide lors de la rétention:', parseErr instanceof Error ? parseErr.message : parseErr);
    }

    for (const mediaId of mediaIdMatches) {
      db.prepare(`
        UPDATE media_assets
        SET expires_at = ?, storage_tier = 'committed_30d', storage_purged = 0
        WHERE id = ?
      `).run(expiresAt, mediaId);
    }

    for (const assetId of assetIdMatches) {
      db.prepare(`
        UPDATE ai_studio_assets
        SET expires_at = ?, campaign_id = COALESCE(campaign_id, ?), storage_purged = 0
        WHERE id = ? OR unlocked_media_asset_id = ?
      `).run(expiresAt, campaignId, assetId, assetId);
    }

    if (mediaIdMatches.size > 0 || assetIdMatches.size > 0) {
      schedulePostgresTablesSync(['media_assets', 'ai_studio_assets'], 300);
    }
  } catch (err) {
    console.error('[WhatsAds Media] Échec prolongation rétention médias campagne:', err instanceof Error ? err.message : err);
  }
}

// Stream media assets cleanly from PRIVATE Backblaze B2 / Cloudflare R2 buckets:
// - Public assets (ads, storefronts, avatars, watermarked variants) stream with CDN-cacheable headers
// - Private assets (proofs, docs, KYC, Studio audio/clean masters) require authenticated owner/admin/linked campaign access
campaignsRouter.get('/media/asset/:id', async (req, res) => {
  try {
    await serveMediaAssetHttpRequest({ req, res, mode: 'standard' });
  } catch {
    res.status(500).json({ error: 'Erreur lors de la récupération du média.' });
  }
});

// Smart Creative Studio (Server-side @google/genai with cache & quota)
campaignsRouter.post('/studio/assist', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const { taskType, headline, bodyText, brandName, objective, language, destinationUrl } = req.body ?? {};
    const result = await runSmartCreativeStudio({
      userId: req.user!.id,
      taskType: taskType || 'variants',
      headline: String(headline || ''),
      bodyText: String(bodyText || ''),
      brandName: String(brandName || ''),
      objective: String(objective || 'traffic'),
      language: String(language || 'fr'),
      destinationUrl: String(destinationUrl || ''),
    });
    res.json(result);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erreur Smart Creative Studio.';
    res.status(400).json({ error: msg });
  }
});

// Validate targeting rules & privacy threshold
campaignsRouter.post('/targeting/validate', authenticateSession, async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const { countryCode, targeting } = req.body ?? {};
    const result = validateTargeting(String(countryCode || 'BJ'), targeting as TargetingGroup);
    res.json(result);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur validation ciblage.' });
  }
});

// Resolve best matching Admin Pricing Rule (country, region, city, age, gender, interest, channel, billing, agency, publisherTier)
campaignsRouter.post('/pricing/resolve', authenticateSession, async (req: AuthRequest, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  const { resolveCampaignPricing } = await import('../modules/campaigns/pricingResolver.service.ts');
  const body = req.body ?? {};
  const result = resolveCampaignPricing({
    countryCode: body.countryCode,
    targetCountries: body.targetCountries,
    billingCurrency: body.billingCurrency,
    region: body.region,
    city: body.city,
    ageBracket: body.ageBracket,
    gender: body.gender,
    interest: body.interest,
    channelType: body.channelType,
    billingModel: body.billingModel,
    isAgency: body.isAgency,
    userRole: req.user!.role,
    publisherTier: body.publisherTier,
  });
  res.json(result);
});

// Generate Campaign Forecast before payment
campaignsRouter.post('/forecast', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase('campaign_forecast', ['publisher_profiles', 'campaigns'], 20_000);
    const { countryCode, targetCountries, channelType, billingModel, budgetMinor, unitPriceMinor, currency, avgOrderValueMinor, campaignId, targeting } = req.body ?? {};
    const result = generateCampaignForecast({
      userId: req.user!.id,
      campaignId,
      countryCode: String(countryCode || 'BJ'),
      targetCountries: Array.isArray(targetCountries) ? targetCountries.map(String) : undefined,
      channelType: channelType || 'whatsapp_status',
      billingModel: billingModel || 'CPC',
      budgetMinor: Math.max(0, Math.round(Number(budgetMinor || 0))),
      unitPriceMinor: Math.max(0.1, Math.round(Number(unitPriceMinor || 25) * 100) / 100),
      currency: String(currency || 'XOF'),
      avgOrderValueMinor: avgOrderValueMinor ? Math.round(Number(avgOrderValueMinor)) : undefined,
      targeting: targeting as TargetingGroup | undefined,
    });
    schedulePostgresTablesSync(['forecasts'], 250);
    res.json(result);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur calcul prévisionnel.' });
  }
});

// Revenue Simulators (Zero wallet/ledger side effects - powered by real admin and network data)
campaignsRouter.post('/simulate/advertiser', async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const body = req.body ?? {};
    const result = simulateAdvertiserProfitability({
      budgetMinor: Number(body.budgetMinor || 0),
      unitPriceMinor: body.unitPriceMinor !== undefined ? Number(body.unitPriceMinor) : undefined,
      productSalePriceMinor: Number(body.productSalePriceMinor || 5000),
      marginPercent: Number(body.marginPercent || 35),
      conversionRatePercent: Number(body.conversionRatePercent || 2.5),
      leadRatePercent: Number(body.leadRatePercent || 8),
      billingModel: body.billingModel ? String(body.billingModel) : 'CPV',
      channelType: body.channelType ? String(body.channelType) : 'whatsapp_status',
      countryCode: body.countryCode ? String(body.countryCode) : 'BJ',
      targetCountries: Array.isArray(body.targetCountries) ? body.targetCountries.map(String) : undefined,
      billingCurrency: body.billingCurrency ? String(body.billingCurrency) : undefined,
      billingCountryCode: body.billingCountryCode ? String(body.billingCountryCode) : undefined,
      interests: Array.isArray(body.interests) ? body.interests.map(String) : undefined,
      category: body.category ? String(body.category) : undefined,
      language: body.language ? String(body.language) : undefined,
      languages: Array.isArray(body.languages) ? body.languages.map(String) : undefined,
      ageBracket: body.ageBracket ? String(body.ageBracket) : undefined,
      city: body.city ? String(body.city) : undefined,
      objective: body.objective ? String(body.objective) : undefined,
      creativeFormat: body.creativeFormat ? String(body.creativeFormat) : undefined,
      durationDays: body.durationDays !== undefined ? Number(body.durationDays) : undefined,
      autoRenew24h: body.autoRenew24h !== undefined ? Boolean(body.autoRenew24h) : undefined,
      isFlashBrief: body.isFlashBrief !== undefined ? Boolean(body.isFlashBrief) : undefined,
      isLocalBusiness: body.isLocalBusiness !== undefined ? Boolean(body.isLocalBusiness) : undefined,
      isLiveCampaign: body.isLiveCampaign !== undefined ? Boolean(body.isLiveCampaign) : undefined,
      retargetingEnabled: body.retargetingEnabled !== undefined ? Boolean(body.retargetingEnabled) : undefined,
      abEnabled: body.abEnabled !== undefined ? Boolean(body.abEnabled) : undefined,
      worthSchedulePreset: body.worthSchedulePreset ? String(body.worthSchedulePreset) : undefined,
      maxBillableViewsCap: body.maxBillableViewsCap !== undefined && body.maxBillableViewsCap !== '' ? Number(body.maxBillableViewsCap) : undefined,
      ecomPlatform: body.ecomPlatform ? String(body.ecomPlatform) : undefined,
      youtubePack: body.youtubePack ? String(body.youtubePack) : undefined,
      youtubeActionType: body.youtubeActionType ? String(body.youtubeActionType) : undefined,
      targetViews: body.targetViews !== undefined ? Number(body.targetViews) : undefined,
      targetSubscribers: body.targetSubscribers !== undefined ? Number(body.targetSubscribers) : undefined,
      targetFollowers: body.targetFollowers !== undefined ? Number(body.targetFollowers) : undefined,
      targetLikes: body.targetLikes !== undefined ? Number(body.targetLikes) : undefined,
      targetComments: body.targetComments !== undefined ? Number(body.targetComments) : undefined,
      tiktokBioLink: body.tiktokBioLink !== undefined ? Boolean(body.tiktokBioLink) : undefined,
      tiktokQrOverlay: body.tiktokQrOverlay !== undefined ? Boolean(body.tiktokQrOverlay) : undefined,
      syncGoalsToBudget: body.syncGoalsToBudget !== undefined ? Boolean(body.syncGoalsToBudget) : undefined,
      webSharePct: body.webSharePct !== undefined ? Number(body.webSharePct) : undefined,
      webBrandSafety: body.webBrandSafety ? String(body.webBrandSafety) : undefined,
      webSmartLinkEnabled: body.webSmartLinkEnabled !== undefined ? Boolean(body.webSmartLinkEnabled) : undefined,
      webSdkEnabled: body.webSdkEnabled !== undefined ? Boolean(body.webSdkEnabled) : undefined,
    });
    res.json(result);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur simulateur annonceur.' });
  }
});

campaignsRouter.post('/simulate/publisher', async (req, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  const body = req.body ?? {};
  const { applyTierPriceMultiplier, getPublisherTierMap, resolveEffectiveTierConfig } = await import(
    '../modules/reputation/tiers.service.ts'
  );
  const tierMap = getPublisherTierMap();
  const tierCfg = resolveEffectiveTierConfig(body.publisherTier, tierMap);
  const bm = body.billingModel ? String(body.billingModel).toUpperCase() : 'CPV';
  const baseUnitRate = body.unitRateMinor !== undefined && Number(body.unitRateMinor) > 0 ? Number(body.unitRateMinor) : undefined;
  const effectiveUnitRate = baseUnitRate && body.publisherTier
    ? applyTierPriceMultiplier(baseUnitRate, tierCfg.pricePercent)
    : baseUnitRate;
  const modelSplit = computeEffectiveCommissionBps(bm);
  const effectiveCommissionBps =
    body.commissionBps !== undefined
      ? Number(body.commissionBps)
      : modelSplit.commissionBps;

  const result = simulatePublisherRevenue({
    declaredAudience: Number(body.declaredAudience || 500),
    campaignsPerMonth: Number(body.campaignsPerMonth || 8),
    unitRateMinor: effectiveUnitRate,
    estimatedUnitsPerCampaign: body.estimatedUnitsPerCampaign ? Number(body.estimatedUnitsPerCampaign) : undefined,
    commissionBps: effectiveCommissionBps,
    payoutFeeBps: body.payoutFeeBps !== undefined ? Number(body.payoutFeeBps) : undefined,
    validationDelayDays: Number(body.validationDelayDays || 1),
    billingModel: bm,
    channelType: body.channelType ? String(body.channelType) : 'whatsapp_status',
    countryCode: body.countryCode ? String(body.countryCode) : 'BJ',
    interests: Array.isArray(body.interests) ? body.interests.map(String) : undefined,
    category: body.category ? String(body.category) : undefined,
    language: body.language ? String(body.language) : undefined,
    ageBracket: body.ageBracket ? String(body.ageBracket) : undefined,
    city: body.city ? String(body.city) : undefined,
    objective: body.objective ? String(body.objective) : undefined,
    creativeFormat: body.creativeFormat ? String(body.creativeFormat) : undefined,
    durationDays: body.durationDays !== undefined ? Number(body.durationDays) : undefined,
    autoRenew24h: body.autoRenew24h !== undefined ? Boolean(body.autoRenew24h) : undefined,
    isFlashBrief: body.isFlashBrief !== undefined ? Boolean(body.isFlashBrief) : undefined,
    isLocalBusiness: body.isLocalBusiness !== undefined ? Boolean(body.isLocalBusiness) : undefined,
    isLiveCampaign: body.isLiveCampaign !== undefined ? Boolean(body.isLiveCampaign) : undefined,
    retargetingEnabled: body.retargetingEnabled !== undefined ? Boolean(body.retargetingEnabled) : undefined,
    abEnabled: body.abEnabled !== undefined ? Boolean(body.abEnabled) : undefined,
    worthSchedulePreset: body.worthSchedulePreset ? String(body.worthSchedulePreset) : undefined,
    maxBillableViewsCap: body.maxBillableViewsCap !== undefined && body.maxBillableViewsCap !== '' ? Number(body.maxBillableViewsCap) : undefined,
    ecomPlatform: body.ecomPlatform ? String(body.ecomPlatform) : undefined,
    youtubePack: body.youtubePack ? String(body.youtubePack) : undefined,
    youtubeActionType: body.youtubeActionType ? String(body.youtubeActionType) : undefined,
    targetViews: body.targetViews !== undefined ? Number(body.targetViews) : undefined,
    targetSubscribers: body.targetSubscribers !== undefined ? Number(body.targetSubscribers) : undefined,
    targetFollowers: body.targetFollowers !== undefined ? Number(body.targetFollowers) : undefined,
    targetLikes: body.targetLikes !== undefined ? Number(body.targetLikes) : undefined,
    targetComments: body.targetComments !== undefined ? Number(body.targetComments) : undefined,
    tiktokBioLink: body.tiktokBioLink !== undefined ? Boolean(body.tiktokBioLink) : undefined,
    tiktokQrOverlay: body.tiktokQrOverlay !== undefined ? Boolean(body.tiktokQrOverlay) : undefined,
    webSharePct: body.webSharePct !== undefined ? Number(body.webSharePct) : undefined,
    webBrandSafety: body.webBrandSafety ? String(body.webBrandSafety) : undefined,
    webSmartLinkEnabled: body.webSmartLinkEnabled !== undefined ? Boolean(body.webSmartLinkEnabled) : undefined,
    webSdkEnabled: body.webSdkEnabled !== undefined ? Boolean(body.webSdkEnabled) : undefined,
  });
  res.json({
    ...result,
    publisherTier: tierCfg.tierKey,
    tierPricePercent: tierCfg.pricePercent,
    effectiveUnitRateMinor: result.unitRateMinor,
  });
});

// List user's campaigns (strict ownership isolation)
campaignsRouter.get('/', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'campaigns_list',
      ['campaigns', 'reservations', 'tracking_events', 'publisher_profiles', 'worth_cases', 'campaign_ab_variants'],
      15_000
    );
    processCampaignAutoRenewals();
    const db = getDb();
    const rows = db
      .prepare(`
        SELECT c.*,
          (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'click' AND te.status = 'validated') as valid_clicks,
          (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'lead' AND te.status = 'validated') as valid_leads,
          (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'conversion' AND te.status = 'validated') as valid_conversions,
          (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.status = 'rejected') as blocked_fraud_events,
          (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'impression' AND te.status = 'validated') as tracked_impressions,
          COALESCE((SELECT SUM(r.reported_views) FROM reservations r WHERE r.campaign_id = c.id AND r.status IN ('accepted', 'published_declared', 'completed')), 0) as reported_views,
          COALESCE((SELECT SUM(r.verified_views) FROM reservations r WHERE r.campaign_id = c.id AND r.status IN ('accepted', 'published_declared', 'completed')), 0) + (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'impression' AND te.status = 'validated') as verified_views,
          MAX(
            COALESCE((SELECT SUM(CASE WHEN COALESCE(r.reported_views, 0) > 0 THEN r.reported_views ELSE COALESCE(pp.declared_audience_size, 0) END) FROM reservations r JOIN publisher_profiles pp ON pp.id = r.publisher_id WHERE r.campaign_id = c.id AND r.status IN ('published_declared', 'completed')), 0),
            (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = c.id AND te.event_type = 'impression' AND te.status = 'validated')
          ) as estimated_views
        FROM campaigns c
        WHERE c.advertiser_user_id = ?
        ORDER BY c.created_at DESC
      `)
      .all(req.user!.id) as Array<Record<string, unknown>>;

    res.json({
      campaigns: rows.map((r) => ({
        ...r,
        targeting: JSON.parse(String(r.targeting_json || '{}')),
        creative: JSON.parse(String(r.creative_json || '{}')),
        variants: JSON.parse(String(r.variants_json || '[]')),
        collectiveGoal: (() => {
          const cg = getCampaignCollectiveGoalState(String(r.id));
          if (!cg) return null;
          return {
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
          };
        })(),
        escrowSummary: (() => {
          const eb = getCampaignEscrowBreakdown(String(r.id));
          if (!eb) return null;
          return {
            escrowRemainingMinor: eb.escrowRemainingMinor,
            lockedCommitmentMinor: eb.lockedCommitmentMinor,
            releasableNowMinor: eb.releasableNowMinor,
            alreadyReleasedMinor: eb.alreadyReleasedMinor,
            acceptedOrPublishedCount: eb.acceptedOrPublishedCount,
            openWorthCasesCount: eb.openWorthCasesCount,
            pendingViewsReservationsCount: eb.pendingViewsReservationsCount,
          };
        })(),
      })),
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement campagnes.' });
  }
});

// Create & launch campaign (Express 3 min or Advanced 15 steps)
campaignsRouter.post('/', authenticateSession, requireRoles('advertiser', 'agency', 'super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'campaign_create_deps',
      ['agency_clients', 'wallets', 'publisher_profiles', 'publisher_channels', 'brand_safety_rules'],
      10_000
    );
    const body = req.body ?? {};
    const title = String(body.title || '').trim();
    const mode = body.mode === 'advanced' ? 'advanced' : 'express';
    const objective = String(body.objective || 'traffic');
    const billingModel = String(body.billingModel || 'CPC');
    const channelType = String(body.channelType || 'whatsapp_status');
    const rawTargetList: unknown[] =
      Array.isArray(body.targetCountries) && body.targetCountries.length > 0
        ? body.targetCountries
        : [body.countryCode || 'BJ'];
    const cleanedTargetCountries: string[] = Array.from(
      new Set<string>(
        rawTargetList
          .map((c: unknown) => String(c || '').trim().toUpperCase().slice(0, 2))
          .filter((c: string) => /^[A-Z]{2}$/.test(c))
      )
    );
    const targetCountries: string[] = cleanedTargetCountries.length > 0 ? cleanedTargetCountries : ['BJ'];
    const countryCode: string = targetCountries[0];
    const requestedCurrency = normalizeCurrencyCode(String(body.currency || 'XOF'));
    const isAdminActor = ADMIN_ROLES.includes(req.user!.role);
    const skipPayment = isAdminActor && Boolean(body.skipPayment);
    const antiVpnCfg = getAntiVpnSettings();
    const userPrimaryCurrency = getUserPrimaryCurrency(req.user!.id, requestedCurrency);
    const currency =
      !isAdminActor && antiVpnCfg.enabled && antiVpnCfg.strictBillingLock
        ? userPrimaryCurrency
        : requestedCurrency;
    const creative = (body.creative || {}) as CreativeData;
    const sanitizedExpress = creative?.expressCheckout
      ? sanitizeExpressCheckoutConfig(creative.expressCheckout, currency)
      : undefined;
    if (sanitizedExpress) {
      creative.expressCheckout = sanitizedExpress;
    }
    if (creative && targetCountries.length > 0) {
      (creative as unknown as Record<string, unknown>).targetCountries = targetCountries;
    }
    const isYouTubeChannel = channelType === 'youtube';
    const youtubePack = isYouTubeChannel
      ? normalizeYouTubePackId(body.youtubePack ?? creative.youtubePack)
      : null;
    const youtubeTargetViews = isYouTubeChannel
      ? Math.max(0, Math.round(Number(body.youtubeTargetViews ?? creative.youtubeTargetViews ?? 0)))
      : 0;
    const youtubeTargetSubscribers = isYouTubeChannel
      ? Math.max(0, Math.round(Number(body.youtubeTargetSubscribers ?? creative.youtubeTargetSubscribers ?? 0)))
      : 0;
    const youtubeTargetLikes = isYouTubeChannel
      ? Math.max(0, Math.round(Number(body.youtubeTargetLikes ?? creative.youtubeTargetLikes ?? 0)))
      : 0;
    const youtubeTargetComments = isYouTubeChannel
      ? Math.max(0, Math.round(Number(body.youtubeTargetComments ?? creative.youtubeTargetComments ?? 0)))
      : 0;

    const youtubeBreakdown = isYouTubeChannel
      ? calculateYouTubeProrataBreakdown({
          packId: youtubePack,
          targetViews: youtubeTargetViews,
          targetSubscribers: youtubeTargetSubscribers,
          targetLikes: youtubeTargetLikes,
          targetComments: youtubeTargetComments,
          currency,
          billingModel,
        })
      : null;

    if (isYouTubeChannel && creative) {
      creative.youtubePack = youtubePack || undefined;
      creative.youtubePackLabel = youtubeBreakdown?.packLabel;
      creative.youtubeTargetViews = youtubeTargetViews;
      creative.youtubeTargetSubscribers = youtubeTargetSubscribers;
      creative.youtubeTargetLikes = youtubeTargetLikes;
      creative.youtubeTargetComments = youtubeTargetComments;
      creative.youtubePricingBreakdown = youtubeBreakdown || undefined;
    }

    const rawBudget = Number(body.budgetTotalMinor ?? (skipPayment ? 0 : youtubeBreakdown?.totalBudgetMinor || 0));
    const budgetTotalMinor =
      isYouTubeChannel && !skipPayment && youtubeBreakdown && youtubeBreakdown.totalBudgetMinor > 0
        ? youtubeBreakdown.totalBudgetMinor
        : Math.round(rawBudget);
    const rawUnitPrice = Number(body.unitPriceMinor ?? (skipPayment ? 0 : 25));
    const parsedUnitPriceMinor = Number.isFinite(rawUnitPrice)
      ? Math.max(0, Math.round(rawUnitPrice * 100) / 100)
      : 0;
    const unitPriceMinor =
      isYouTubeChannel && !skipPayment && youtubeBreakdown && youtubeBreakdown.effectiveUnitPriceMinor > 0
        ? youtubeBreakdown.effectiveUnitPriceMinor
        : parsedUnitPriceMinor;
    const targeting = (body.targeting ?? { id: 'root', logic: 'AND', conditions: [] }) as TargetingGroup;
    const selectedPublisherIds = Array.isArray(body.selectedPublisherIds) ? (body.selectedPublisherIds as string[]) : [];
    const launchNow = Boolean(body.launchNow);
    const durationDays = Math.max(1, Math.min(365, Math.round(Number(body.durationDays || 3))));

    if (!title || title.length < 3) {
      res.status(400).json({ error: 'Titre de campagne requis (min. 3 caractères).' });
      return;
    }

    const compiledVideoUrl = (creative as unknown as Record<string, unknown> | undefined)?.compiledVideoUrl;
    if (
      creative?.mediaType === 'audio' &&
      !(typeof compiledVideoUrl === 'string' && compiledVideoUrl.trim().length > 0) &&
      launchNow
    ) {
      res.status(400).json({
        error: 'Une piste audio seule ne peut pas être diffusée comme média principal. Mixez-la avec un visuel en vidéo 2.5D avant de lancer la campagne.',
      });
      return;
    }

    const db = getDb();
    const ksCamp = db.prepare("SELECT value FROM system_settings WHERE key = 'killswitch_campaigns_launch'").get() as { value: string } | undefined;
    if (ksCamp?.value === 'true' && !isAdminActor) {
      res.status(503).json({ error: 'La création de nouvelles campagnes est temporairement suspendue par la modération.' });
      return;
    }
    const ksChan = db.prepare("SELECT value FROM system_settings WHERE key = ?").get(`killswitch_${channelType}`) as { value: string } | undefined;
    if (ksChan?.value === 'true' && !isAdminActor) {
      res.status(503).json({ error: `Le canal publicitaire "${channelType}" est temporairement indisponible pour maintenance planifiée.` });
      return;
    }

    if (!Number.isInteger(budgetTotalMinor) || (!skipPayment && budgetTotalMinor <= 0) || (skipPayment && budgetTotalMinor < 0)) {
      res.status(400).json({ error: 'Budget total invalide (entier positif en unités mineures).' });
      return;
    }

    const bmUpper = String(billingModel || '').toUpperCase();
    const isViewBillingModel = bmUpper === 'CPV' || bmUpper === 'CPM';

    if (!skipPayment && isYouTubeChannel && isViewBillingModel && youtubeTargetViews < MIN_VIEWS_FOR_CPV_CPM) {
      res.status(400).json({
        error: `Volume minimum obligatoire : ${MIN_VIEWS_FOR_CPV_CPM.toLocaleString('fr-FR')} vues pour toute campagne YouTube en ${bmUpper}.`,
      });
      return;
    }

    if (!skipPayment && !isYouTubeChannel && bmUpper !== 'FORFAIT') {
      const rule = db
        .prepare(`
          SELECT min_rate_minor, currency
          FROM pricing_rules
          WHERE channel_type = ? AND UPPER(billing_model) = UPPER(?) AND active = 1
          ORDER BY (UPPER(country_code) = UPPER(?)) DESC, (UPPER(currency) = UPPER(?)) DESC
          LIMIT 1
        `)
        .get(channelType, billingModel, countryCode, currency) as { min_rate_minor: number; currency: string } | undefined;
      const ccRow = db
        .prepare('SELECT currency FROM countries_compliance WHERE UPPER(country_code) = UPPER(?) LIMIT 1')
        .get(countryCode) as { currency?: string } | undefined;
      const targetCountryCurr = normalizeCurrencyCode(
        ccRow?.currency || getDefaultCurrencyForCountryCode(countryCode)
      );
      const sourceCurr = rule ? normalizeCurrencyCode(rule.currency) : targetCountryCurr;
      const targetPolicy = getCurrencyPricingPolicy(sourceCurr);
      const policyFloorInSource =
        bmUpper === 'CPV'
          ? targetPolicy.minCpvMinor
          : bmUpper === 'CPM'
          ? targetPolicy.minCpmMinor
          : bmUpper === 'CPC'
          ? targetPolicy.minCpcMinor
          : bmUpper === 'CPD'
          ? targetPolicy.minCpdMinor
          : 0;
      const rawFloorInSource =
        rule && Number(rule.min_rate_minor) > 0 ? Number(rule.min_rate_minor) : policyFloorInSource;
      const effectiveMinRate =
        rawFloorInSource > 0
          ? convertCurrencyMinor(rawFloorInSource, sourceCurr, currency, { allowDecimals: true })
          : 0;
      if (effectiveMinRate > 0 && unitPriceMinor < effectiveMinRate) {
        res.status(400).json({
          error: `Le tarif unitaire (${unitPriceMinor}) est inférieur au plancher autorisé (${effectiveMinRate} ${currency}) pour ${channelType} / ${bmUpper} (marché ${countryCode}).`,
        });
        return;
      }
    }

    if (!skipPayment && !isYouTubeChannel && isViewBillingModel) {
      if (unitPriceMinor <= 0) {
        res.status(400).json({ error: `Le tarif unitaire doit être strictement positif pour le modèle ${bmUpper}.` });
        return;
      }
      const requiredMinBudget =
        bmUpper === 'CPV'
          ? Math.ceil(unitPriceMinor * MIN_VIEWS_FOR_CPV_CPM)
          : Math.ceil(unitPriceMinor);
      const impliedViews =
        bmUpper === 'CPV'
          ? Math.floor(budgetTotalMinor / unitPriceMinor + 1e-6)
          : Math.floor((budgetTotalMinor / unitPriceMinor) * 1000 + 1e-6);
      if (budgetTotalMinor < requiredMinBudget || impliedViews < MIN_VIEWS_FOR_CPV_CPM) {
        res.status(400).json({
          error: `Volume minimum obligatoire : ${MIN_VIEWS_FOR_CPV_CPM.toLocaleString('fr-FR')} vues pour toute campagne ${bmUpper} (budget minimum requis à ce tarif : ${requiredMinBudget.toLocaleString('fr-FR')} ${currency}).`,
        });
        return;
      }
    }

    if (['whatsapp_status', 'tiktok', 'youtube'].includes(channelType) && ['CPM', 'CPV'].includes(bmUpper) && !['WORTH_P3_ESCROW', 'WHATSADS_P3_ESCROW', 'WHATSADS_TIKTOK_P3', 'WHATSADS_YOUTUBE_P3'].includes(String(body.worthProofMode || ''))) {
      body.worthProofMode = channelType === 'tiktok' ? 'WHATSADS_TIKTOK_P3' : channelType === 'youtube' ? 'WHATSADS_YOUTUBE_P3' : 'WHATSADS_P3_ESCROW';
    }

    // 1. Validate targeting compliance
    const targetCheck = validateTargeting(countryCode, targeting);
    if (!targetCheck.valid) {
      res.status(400).json({ error: targetCheck.errors.join(' '), details: targetCheck });
      return;
    }

    // 2. Brand safety check on destination URL & text
    const safetyRules = db.prepare('SELECT rule_type, pattern, reason FROM brand_safety_rules WHERE active = 1').all() as Array<{
      rule_type: string;
      pattern: string;
      reason: string;
    }>;
    const rawExpressForSafety = (creative?.expressCheckout ?? null) as {
      title?: string;
      description?: string;
      externalBuyUrl?: string;
      warrantyNote?: string;
      deliveryNote?: string;
      upsellItems?: Array<{ title?: string; name?: string }>;
    } | null;
    const expressSafetyText = rawExpressForSafety
      ? [
          rawExpressForSafety.title,
          rawExpressForSafety.description,
          rawExpressForSafety.externalBuyUrl,
          rawExpressForSafety.warrantyNote,
          rawExpressForSafety.deliveryNote,
          ...(Array.isArray(rawExpressForSafety.upsellItems)
            ? rawExpressForSafety.upsellItems.map((u) => `${u?.title || ''} ${u?.name || ''}`)
            : []),
        ]
          .filter(Boolean)
          .join(' ')
      : '';
    const combinedText = `${title} ${creative?.headline || ''} ${creative?.bodyText || ''} ${creative?.destinationUrl || ''} ${expressSafetyText}`.toLowerCase();
    for (const rule of safetyRules) {
      if (combinedText.includes(rule.pattern.toLowerCase())) {
        res.status(400).json({ error: `Brand Safety Center : contenu bloqué (${rule.reason})` });
        return;
      }
    }

    const campaignId = randomUUID();
    const now = new Date().toISOString();
    const startDate = body.startDate ? String(body.startDate) : now;
    const computedEndDate =
      body.endDate || new Date(new Date(startDate).getTime() + durationDays * 24 * 3600 * 1000).toISOString();
    const matchedSensitivePattern = SENSITIVE_KEYWORD_PATTERNS.find((pat) => pat.regex.test(combinedText));
    const creativeFlags = creative as unknown as { isAdult?: boolean; sensitive?: boolean };
    const requiresManualModeration =
      !isAdminActor &&
      (Boolean(body.requiresReview) ||
        Boolean(matchedSensitivePattern) ||
        Boolean(creativeFlags?.isAdult || creativeFlags?.sensitive));
    const status = !launchNow ? 'draft' : requiresManualModeration ? 'paused' : 'active';
    const moderationStatus = !launchNow
      ? 'pending_review'
      : requiresManualModeration
        ? 'pending_review'
        : 'approved';

    const requestedOrganizationId = body.organizationId ? String(body.organizationId).trim() : null;
    let resolvedOrganizationId: string | null = null;
    if (requestedOrganizationId) {
      const orgMember = db
        .prepare("SELECT organization_id FROM organization_members WHERE organization_id = ? AND user_id = ? AND status = 'active'")
        .get(requestedOrganizationId, req.user!.id) as { organization_id: string } | undefined;
      if (!orgMember && !isAdminActor) {
        res.status(403).json({ error: 'Accès refusé à cette organisation.' });
        return;
      }
      resolvedOrganizationId = requestedOrganizationId;
    }

    const requestedClientId = body.clientId ? String(body.clientId).trim() : null;
    let resolvedClientId: string | null = null;
    let resolvedClientName: string | null = body.clientName ? String(body.clientName).trim() : null;
    if (requestedClientId) {
      const clientRow = db
        .prepare('SELECT id, name, company_name, owner_user_id, budget_cap_minor, currency FROM agency_clients WHERE id = ?')
        .get(requestedClientId) as
        | { id: string; name: string; company_name: string | null; owner_user_id: string; budget_cap_minor: number; currency: string }
        | undefined;
      if (!clientRow) {
        res.status(404).json({ error: 'Client agence introuvable.' });
        return;
      }
      if (clientRow.owner_user_id !== req.user!.id && !isAdminActor) {
        res.status(403).json({ error: 'Accès refusé à ce client agence.' });
        return;
      }
      resolvedClientId = clientRow.id;
      if (!resolvedClientName) {
        resolvedClientName = clientRow.company_name ? `${clientRow.name} (${clientRow.company_name})` : clientRow.name;
      }
      if (launchNow && Number(clientRow.budget_cap_minor || 0) > 0) {
        const monthPrefix = now.slice(0, 7);
        const socialMonthRows = db
          .prepare(`
            SELECT budget_total_minor, currency
            FROM campaigns
            WHERE client_id = ? AND substr(created_at, 1, 7) = ? AND status IN ('active', 'completed', 'paused', 'stopping')
          `)
          .all(clientRow.id, monthPrefix) as Array<{ budget_total_minor: number; currency: string }>;
        const webMonthRows = db
          .prepare(`
            SELECT wc.budget_total_minor, wc.currency
            FROM web_campaigns wc
            LEFT JOIN campaigns c ON c.id = wc.campaign_id
            WHERE COALESCE(wc.client_id, c.client_id) = ? AND substr(wc.created_at, 1, 7) = ? AND wc.status IN ('active', 'completed', 'paused')
          `)
          .all(clientRow.id, monthPrefix) as Array<{ budget_total_minor: number; currency: string }>;
        const clientCurr = clientRow.currency || currency;
        const allocatedMinor = [...socialMonthRows, ...webMonthRows].reduce(
          (sum, r) => sum + convertCurrencyMinor(Number(r.budget_total_minor || 0), String(r.currency || clientCurr), clientCurr),
          0
        );
        const requestedMinorInClientCurr = convertCurrencyMinor(budgetTotalMinor, currency, clientCurr);
        if (allocatedMinor + requestedMinorInClientCurr > Number(clientRow.budget_cap_minor)) {
          res.status(400).json({
            error: `Plafond mensuel dépassé pour le client ${clientRow.name} (${allocatedMinor.toLocaleString()} + ${requestedMinorInClientCurr.toLocaleString()} > ${Number(clientRow.budget_cap_minor).toLocaleString()} ${clientCurr}).`,
          });
          return;
        }
      }
    }

    const rawAbVariants = Array.isArray(body.abVariants) ? body.abVariants : [];
    const cleanedAbVariants = rawAbVariants
      .filter((v: Record<string, unknown>) => v && String(v.headline || '').trim().length > 0)
      .slice(0, 3)
      .map((v: Record<string, unknown>, idx: number, arr: unknown[]) => ({
        id: randomUUID(),
        label: String(v.variantLabel || v.label || ['A', 'B', 'C'][idx] || `V${idx + 1}`).slice(0, 12),
        headline: String(v.headline || '').trim().slice(0, 140),
        bodyText: v.bodyText ? String(v.bodyText).trim().slice(0, 600) : '',
        ctaText: v.ctaText ? String(v.ctaText).trim().slice(0, 60) : '',
        mediaUrl: v.mediaUrl ? String(v.mediaUrl).trim().slice(0, 500) : '',
        weightPercent: Number(v.weightPercent || Math.floor(100 / Math.max(1, arr.length))),
      }));
    const abTestEnabled = cleanedAbVariants.length >= 2 ? 1 : 0;
    const abAutoAllocate = body.abAutoAllocate === false ? 0 : 1;
    const retargetSourceCampaignId = body.retargetSourceCampaignId ? String(body.retargetSourceCampaignId).trim() : null;
    const ecommerceConfigJson = body.ecommerceConfig ? JSON.stringify(body.ecommerceConfig) : null;

    let resolvedPaymentMethodId: string | null = null;
    let resolvedPaymentMethodName: string | null = null;
    if (body.paymentMethodId && !skipPayment) {
      const pmRow = db
        .prepare('SELECT id, name, active FROM advertiser_payment_methods WHERE id = ?')
        .get(String(body.paymentMethodId)) as { id: string; name: string; active: number } | undefined;
      if (!pmRow || pmRow.active !== 1) {
        res.status(400).json({ error: 'Le mode de paiement sélectionné est invalide ou désactivé par l’administrateur.' });
        return;
      }
      resolvedPaymentMethodId = pmRow.id;
      resolvedPaymentMethodName = pmRow.name;
    }

    if (launchNow && !skipPayment) {
      const advWallet = db
        .prepare("SELECT available_minor FROM wallets WHERE owner_type = 'advertiser' AND owner_id = ? AND currency = ?")
        .get(req.user!.id, currency) as { available_minor?: number } | undefined;
      const currentAvailable = Number(advWallet?.available_minor || 0);

      if (currentAvailable < budgetTotalMinor) {
        res.status(402).json({
          error: `Solde insuffisant pour réserver et lancer la campagne (actuel : ${currentAvailable} ${currency}, requis : ${budgetTotalMinor} ${currency}). Veuillez approvisionner votre portefeuille via le paiement sécurisé multi-modes.`,
          code: 'INSUFFICIENT_WALLET_BALANCE',
          requiredAmountMinor: budgetTotalMinor,
          availableMinor: currentAvailable,
          currency,
        });
        return;
      }
    }

    const splitCfg = computeEffectiveCommissionBps(billingModel);
    const escrowCertificateCode = `ESC-${campaignId.slice(0, 8).toUpperCase()}`;
    const countryRatesJson =
      body.countryRates && typeof body.countryRates === 'object' ? JSON.stringify(body.countryRates) : null;

    withTransaction((database) => {
      if (launchNow && !skipPayment) {
        reserveCampaignBudget({
          advertiserUserId: req.user!.id,
          campaignId,
          currency,
          amountMinor: budgetTotalMinor,
        });
      }

      database
        .prepare(`
          INSERT INTO campaigns (
            id, advertiser_user_id, organization_id, client_id, client_name, title, mode, objective, billing_model,
            channel_type, currency, budget_total_minor, unit_price_minor, commission_bps, escrow_certificate_code, country_code,
            country_rates_json, targeting_json, targeting_summary, creative_json, variants_json,
            ab_test_enabled, ab_auto_allocate, retarget_source_campaign_id, ecommerce_config_json,
            is_local_business, is_live_campaign, is_admin_sponsored, is_flash_brief, live_quota_limit,
            payment_method_id, payment_method_name,
            youtube_pack, youtube_target_views, youtube_target_subscribers, youtube_target_likes, youtube_target_comments, youtube_pricing_breakdown_json,
            moderation_status, status, duration_days, start_date, end_date, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `)
        .run(
          campaignId,
          req.user!.id,
          resolvedOrganizationId,
          resolvedClientId,
          resolvedClientName,
          title,
          mode,
          objective,
          billingModel,
          channelType,
          currency,
          budgetTotalMinor,
          Math.max(0, unitPriceMinor),
          splitCfg.commissionBps,
          escrowCertificateCode,
          countryCode,
          countryRatesJson,
          JSON.stringify(targeting || { id: 'root', logic: 'AND', conditions: [] }),
          targetCheck.naturalLanguageSummary,
          JSON.stringify(creative || {}),
          JSON.stringify(cleanedAbVariants.length > 0 ? cleanedAbVariants : (body.variants || [])),
          abTestEnabled,
          abAutoAllocate,
          retargetSourceCampaignId,
          ecommerceConfigJson,
          body.isLocalBusiness ? 1 : 0,
          body.isLiveCampaign ? 1 : 0,
          skipPayment ? 1 : 0,
          body.isFlashBrief ? 1 : 0,
          body.liveQuotaLimit ? Number(body.liveQuotaLimit) : null,
          resolvedPaymentMethodId,
          resolvedPaymentMethodName,
          youtubePack,
          youtubeTargetViews,
          youtubeTargetSubscribers,
          youtubeTargetLikes,
          youtubeTargetComments,
          youtubeBreakdown ? JSON.stringify(youtubeBreakdown) : null,
          moderationStatus,
          status,
          durationDays,
          startDate,
          computedEndDate,
          now,
          now
        );

      for (const variant of cleanedAbVariants) {
        database
          .prepare(`
            INSERT INTO campaign_ab_variants (
              id, campaign_id, variant_label, headline, body_text, cta_text, media_url, weight_percent, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .run(
            variant.id,
            campaignId,
            variant.label,
            variant.headline,
            variant.bodyText || null,
            variant.ctaText || null,
            variant.mediaUrl || null,
            variant.weightPercent,
            now,
            now
          );
      }

      const proofMode =
        channelType === 'tiktok' && ['CPV', 'CPM'].includes(billingModel.toUpperCase())
          ? 'WHATSADS_TIKTOK_P3'
          : channelType === 'tiktok'
          ? 'WHATSADS_TIKTOK_ATTRIBUTION'
          : channelType === 'youtube'
          ? 'WHATSADS_YOUTUBE_P3'
          : channelType === 'whatsapp_status' && ['CPV', 'CPM'].includes(billingModel.toUpperCase())
          ? 'WHATSADS_P3_ESCROW'
          : channelType === 'whatsapp_status'
          ? 'WHATSADS_HYBRID'
          : 'STANDARD_P4';
      const reqLevel = ['WHATSADS_P3_ESCROW', 'WHATSADS_TIKTOK_P3', 'WHATSADS_YOUTUBE_P3'].includes(proofMode) ? 'P3' : 'P4';
      const effectiveViewsCap = body.maxBillableViewsCap
        ? Math.max(10, Math.round(Number(body.maxBillableViewsCap)))
        : isYouTubeChannel && youtubeTargetViews > 0
        ? youtubeTargetViews
        : null;
      database
        .prepare(`
          INSERT OR IGNORE INTO worth_campaign_profiles (
            id, campaign_id, proof_mode, required_proof_level, schedule_preset,
            max_billable_views_cap, min_authenticity_score, policy_version, status, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 75, 'v1.0.0', 'active', ?, ?)
        `)
        .run(
          randomUUID(),
          campaignId,
          proofMode,
          reqLevel,
          String(body.worthSchedulePreset || 'standard_6h_18h_24h'),
          effectiveViewsCap,
          now,
          now
        );
    });

    // Generate default campaign Tracking WhatsAds link + QR code + 1x1 impression pixel
    const appBaseUrl = resolvePublicBaseUrl(req);

    let safeDestinationUrl = 'https://whatsads.app';
    const rawDestUrl = typeof creative?.destinationUrl === 'string' ? creative.destinationUrl.trim() : '';
    let hasRealDestinationUrl = false;
    if (rawDestUrl) {
      try {
        const parsedDest = new URL(rawDestUrl);
        const hostLower = parsedDest.hostname.toLowerCase().replace(/^www\./, '');
        const isPlaceholderHost = hostLower === 'exemple-boutique.com' || hostLower === 'example.com';
        if ((parsedDest.protocol === 'http:' || parsedDest.protocol === 'https:') && !isPlaceholderHost) {
          safeDestinationUrl = parsedDest.toString();
          hasRealDestinationUrl = true;
        }
      } catch {
        hasRealDestinationUrl = false;
      }
    }
    if (!hasRealDestinationUrl && sanitizedExpress?.enabled) {
      if (sanitizedExpress.externalBuyUrl) {
        try {
          const parsedBuy = new URL(sanitizedExpress.externalBuyUrl);
          if (parsedBuy.protocol === 'http:' || parsedBuy.protocol === 'https:') {
            safeDestinationUrl = parsedBuy.toString();
          }
        } catch {
          // keep fallback
        }
      } else if (sanitizedExpress.whatsappNumber) {
        const digits = sanitizedExpress.whatsappNumber.replace(/[^\d]/g, '');
        if (digits.length >= 6) safeDestinationUrl = `https://wa.me/${digits}`;
      }
    }

    // Sync Express Product into business_products so orders, stock & restock alerts work seamlessly
    if (sanitizedExpress?.enabled && sanitizedExpress.mode !== 'external_link') {
      try {
        const synced = syncCampaignExpressProduct({
          campaignId,
          advertiserUserId: req.user!.id,
          express: sanitizedExpress,
          brandName: typeof creative.brandName === 'string' ? creative.brandName : resolvedClientName || undefined,
          fallbackTitle: title,
          fallbackImageUrl: typeof creative.mediaUrl === 'string' ? creative.mediaUrl : undefined,
          currency,
          countryCode,
          clientId: resolvedClientId,
          organizationId: resolvedOrganizationId,
        });
        sanitizedExpress.linkedBusinessId = synced.businessId;
        sanitizedExpress.linkedProductId = synced.productId;
        creative.expressCheckout = sanitizedExpress;
        const markLocal = sanitizedExpress.syncToStorefront !== false ? 1 : body.isLocalBusiness ? 1 : 0;
        db.prepare('UPDATE campaigns SET creative_json = ?, is_local_business = ? WHERE id = ?').run(
          JSON.stringify(creative),
          markLocal,
          campaignId
        );
      } catch (syncErr) {
        console.error('[WhatsAds Express] Erreur synchronisation produit:', syncErr instanceof Error ? syncErr.message : syncErr);
      }
    }

    const baseTrackLink = await createTrackingLink({
      campaignId,
      destinationUrl: safeDestinationUrl,
      appBaseUrl,
    });

    // Auto-register valid external website destination URL in Canonical Asset Registry for Genuis SEO tracking
    if (isTrackableExternalWebUrl(safeDestinationUrl, appBaseUrl)) {
      try {
        const lpHash = createHash('sha256')
          .update(`${req.user!.id}|${safeDestinationUrl}`)
          .digest('hex')
          .slice(0, 12);
        registerOrUpdateCanonicalAsset({
          canonicalSiteId: `wa_lp_soc_${lpHash}`,
          assetKind: 'landing_page',
          ownerUserId: req.user!.id,
          label: String(title || safeDestinationUrl).trim().slice(0, 120),
          url: safeDestinationUrl,
          countryCode: req.user!.countryCode || 'BJ',
          verificationStatus: 'pending',
          metadata: {
            source: 'social_campaign',
            campaignId,
          },
        });
      } catch {
        // Non-blocking: never prevent campaign creation if SEO registry write fails
      }
    }

    const rawDraftId = typeof body.draftId === 'string' && body.draftId.trim() ? body.draftId.trim().slice(0, 64) : null;
    const studioIdsToLink = new Set<string>(
      Array.isArray(creative?.studioAssetIds)
        ? creative.studioAssetIds.filter((s: unknown): s is string => typeof s === 'string' && s.trim().length > 0).map((s: string) => s.trim())
        : []
    );

    const referencedMediaIds = new Set<string>();
    const extractMediaIdFromUrl = (u?: unknown) => {
      if (typeof u !== 'string') return;
      const m = /\/api\/v1\/campaigns\/media\/asset\/([a-zA-Z0-9-]+)/.exec(u);
      if (m?.[1]) referencedMediaIds.add(m[1]);
    };
    extractMediaIdFromUrl(creative?.mediaUrl);
    extractMediaIdFromUrl((creative as unknown as Record<string, unknown> | undefined)?.compiledVideoUrl);
    for (const v of cleanedAbVariants) {
      extractMediaIdFromUrl(v.mediaUrl);
    }

    if (studioIdsToLink.size > 0 || rawDraftId || referencedMediaIds.size > 0) {
      const updateAssetByIdStmt = db.prepare(
        'UPDATE ai_studio_assets SET campaign_id = ? WHERE id = ? AND user_id = ?'
      );
      for (const sid of Array.from(studioIdsToLink).slice(0, 15)) {
        updateAssetByIdStmt.run(campaignId, sid, req.user!.id);
      }
      if (rawDraftId) {
        db.prepare(
          'UPDATE ai_studio_assets SET campaign_id = COALESCE(campaign_id, ?) WHERE draft_id = ? AND user_id = ?'
        ).run(campaignId, rawDraftId, req.user!.id);
        db.prepare(
          'UPDATE ai_studio_jobs SET campaign_id = COALESCE(campaign_id, ?) WHERE draft_id = ? AND user_id = ?'
        ).run(campaignId, rawDraftId, req.user!.id);
      }
      if (referencedMediaIds.size > 0) {
        const updateByMediaStmt = db.prepare(
          'UPDATE ai_studio_assets SET campaign_id = ? WHERE unlocked_media_asset_id = ? AND user_id = ?'
        );
        for (const mid of referencedMediaIds) {
          updateByMediaStmt.run(campaignId, mid, req.user!.id);
        }
      }
      schedulePostgresTablesSync(['ai_studio_assets', 'ai_studio_jobs'], 250);
    }

    if (launchNow && !skipPayment) {
      try {
        grantCampaignStudioCashbackIfEligible({
          userId: req.user!.id,
          campaignId,
          budgetTotalMinor,
          currency,
        });
      } catch {
        // non-blocking bonus
      }
    }

    // Smart Matching / manual publisher proposals (computing real matchScore & matchReasons)
    const computedMatches = matchPublishersForCampaign({
      countryCode,
      channelType,
      format: creative?.format || 'image',
      unitPriceMinor,
      language: creative?.language || 'fr',
      targeting,
    });
    const matchByPubId = new Map(computedMatches.map((m) => [m.publisherId, m]));

    let matchedIds = selectedPublisherIds;
    if (matchedIds.length === 0 && launchNow) {
      matchedIds = computedMatches.slice(0, 5).map((m) => m.publisherId);
    }

    const validPubs: Array<{ id: string; user_id: string; public_name: string }> = [];
    for (const pubId of matchedIds) {
      const pub = db.prepare(`
        SELECT pp.id, pp.user_id, pp.public_name
        FROM publisher_profiles pp
        JOIN publisher_channels pc ON pc.publisher_id = pp.id AND pc.channel_type = ? AND pc.active = 1
        WHERE pp.id = ?
        LIMIT 1
      `).get(channelType, pubId) as
        | { id: string; user_id: string; public_name: string }
        | undefined;
      if (pub) validPubs.push(pub);
    }

    if (validPubs.length > 0) {
      const perPubBudget = Math.floor(budgetTotalMinor / validPubs.length);
      const remainderBudget = budgetTotalMinor - perPubBudget * validPubs.length;

      validPubs.forEach((pub, idx) => {
        const allocatedBudget = idx === 0 ? perPubBudget + remainderBudget : perPubBudget;
        const matchMeta = matchByPubId.get(pub.id);
        const realScore = matchMeta ? matchMeta.matchScore : 75;
        const realReasons =
          matchMeta && matchMeta.matchReasons.length > 0
            ? matchMeta.matchReasons
            : ['Sélection directe annonceur · Compatibilité canal'];

        const resId = randomUUID();
        db.prepare(`
          INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, slots_reserved, status, match_score, match_reasons_json, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, 1, 'proposed', ?, ?, ?, ?)
        `).run(resId, campaignId, pub.id, channelType, allocatedBudget, realScore, JSON.stringify(realReasons), now, now);

        sendNotification({
          userId: pub.user_id,
          title: 'Nouvelle proposition de campagne',
          body: `La campagne "${title}" vous propose un budget alloué de ${allocatedBudget} ${currency} (Score match ${realScore}%).`,
          channel: 'in_app',
          linkView: 'publisher',
        });
      });
    }

    if (launchNow) {
      try {
        recordWeeklyActivityStreak(req.user!.id);
        rewardReferralIfQualified(req.user!.id);
      } catch (gamificationErr) {
        console.error('[WhatsAds Campaigns] Erreur mise à jour streak/parrainage:', gamificationErr instanceof Error ? gamificationErr.message : gamificationErr);
      }

      if (body.isFlashBrief) {
        try {
          const targetPublishers = db
            .prepare(`
              SELECT DISTINCT pp.user_id
              FROM publisher_profiles pp
              JOIN users u ON u.id = pp.user_id
              JOIN publisher_channels pc ON pc.publisher_id = pp.id AND pc.channel_type = ? AND pc.active = 1
              WHERE u.status = 'active' AND UPPER(pp.country_code) = ?
              LIMIT 100
            `)
            .all(channelType, countryCode) as Array<{ user_id: string }>;

          const pubUserIds = new Set<string>(validPubs.map((p) => p.user_id));
          for (const tp of targetPublishers) {
            pubUserIds.add(tp.user_id);
          }

          for (const pubUid of pubUserIds) {
            sendNotification({
              userId: pubUid,
              title: `⚡ Flash Brief Urgent (${countryCode}) : ${title}`,
              body: `Nouvelle campagne express ${billingModel} · ${unitPriceMinor} ${currency}/action · Places limitées !`,
              channel: 'in_app',
              dedupKey: `flash_brief_${campaignId}_${pubUid}`,
              linkView: 'publisher',
            });
          }

          broadcastToUsers(pubUserIds, 'campaign:flash_brief', {
            campaignId,
            title,
            countryCode,
            billingModel,
            unitPriceMinor,
            currency,
            channelType,
          });
        } catch (flashErr) {
          console.error('[WhatsAds Campaigns] Erreur diffusion notification Flash Brief:', flashErr instanceof Error ? flashErr.message : flashErr);
        }
      }
    }

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: launchNow ? 'CAMPAIGN_LAUNCHED' : 'CAMPAIGN_SAVED',
      targetType: 'campaign',
      targetId: campaignId,
      details: { budgetTotalMinor, billingModel, channelType, isFlashBrief: Boolean(body.isFlashBrief) },
    });

    if (launchNow) {
      const variantsForRetention = JSON.stringify(
        cleanedAbVariants.length > 0 ? cleanedAbVariants : Array.isArray(body.variants) ? body.variants : []
      );
      promoteCampaignAssets30DayRetention(campaignId, JSON.stringify(body.creative || {}), variantsForRetention);
    }

    schedulePostgresTablesSync(
      [
        'campaigns',
        'campaign_ab_variants',
        'worth_campaign_profiles',
        'tracking_links',
        'reservations',
        'wallets',
        'ledger_transactions',
        'ledger_entries',
        'notifications',
        'community_profiles',
        'referrals',
        'worth_proof_sessions',
        ...(sanitizedExpress?.enabled && sanitizedExpress.mode !== 'external_link'
          ? ['businesses', 'business_products']
          : []),
      ],
      200
    );
    invalidatePublicTrustCache();

    res.status(201).json({
      campaignId,
      status,
      trackingLink: baseTrackLink,
      targetingSummary: targetCheck.naturalLanguageSummary,
      proposedPublishersCount: matchedIds.length,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erreur lors de la création de la campagne.';
    res.status(400).json({ error: msg });
  }
});

// Read single campaign details (owner, agency owner, or admin)
campaignsRouter.get('/:campaignId', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('campaign_detail', ['campaigns', 'campaign_ab_variants'], 10_000);
    const db = getDb();
    const row = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(req.params.campaignId) as
      | Record<string, unknown>
      | undefined;
    if (!row) {
      res.status(404).json({ error: 'Campagne introuvable.' });
      return;
    }
    if (
      !canManageCampaign(db, req.user!, {
        advertiser_user_id: String(row.advertiser_user_id || ''),
        client_id: row.client_id ? String(row.client_id) : null,
      })
    ) {
      res.status(403).json({ error: 'Accès refusé à cette campagne.' });
      return;
    }
    res.json({
      campaign: {
        ...row,
        targeting: JSON.parse(String(row.targeting_json || '{}')),
        creative: JSON.parse(String(row.creative_json || '{}')),
        variants: JSON.parse(String(row.variants_json || '[]')),
      },
    });
  } catch (err: unknown) {
    console.error('[WhatsAds API 500]', err);
    res.status(500).json({ error: 'Erreur lecture campagne.' });
  }
});

// Edit & optionally launch an existing saved draft campaign (status === 'draft')
campaignsRouter.put('/:campaignId', authenticateSession, requireRoles('advertiser', 'agency', 'super_admin', 'ops_admin'), async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'campaign_draft_update',
      ['campaigns', 'agency_clients', 'wallets', 'publisher_profiles', 'publisher_channels', 'brand_safety_rules'],
      5_000
    );
    const db = getDb();
    const existingCamp = db
      .prepare('SELECT * FROM campaigns WHERE id = ?')
      .get(req.params.campaignId) as Record<string, unknown> | undefined;
    if (!existingCamp) {
      res.status(404).json({ error: 'Campagne introuvable.' });
      return;
    }
    if (
      !canManageCampaign(db, req.user!, {
        advertiser_user_id: String(existingCamp.advertiser_user_id || ''),
        client_id: existingCamp.client_id ? String(existingCamp.client_id) : null,
      })
    ) {
      res.status(403).json({ error: 'Accès refusé à cette campagne.' });
      return;
    }
    if (String(existingCamp.status) !== 'draft') {
      res.status(409).json({
        error: 'Seuls les brouillons enregistrés peuvent être modifiés via ce formulaire. Utilisez l’éditeur produit express ou les actions de statut.',
      });
      return;
    }

    const body = req.body ?? {};
    const title = String(body.title ?? existingCamp.title ?? '').trim();
    if (!title || title.length < 3) {
      res.status(400).json({ error: 'Titre de campagne requis (min. 3 caractères).' });
      return;
    }
    const mode = (body.mode ?? existingCamp.mode) === 'advanced' ? 'advanced' : 'express';
    const objective = String(body.objective ?? existingCamp.objective ?? 'traffic');
    const billingModel = String(body.billingModel ?? existingCamp.billing_model ?? 'CPC');
    const channelType = String(body.channelType ?? existingCamp.channel_type ?? 'whatsapp_status');

    const rawTargetList: unknown[] =
      Array.isArray(body.targetCountries) && body.targetCountries.length > 0
        ? body.targetCountries
        : [body.countryCode ?? existingCamp.country_code ?? 'BJ'];
    const cleanedTargetCountries: string[] = Array.from(
      new Set<string>(
        rawTargetList
          .map((c: unknown) => String(c || '').trim().toUpperCase().slice(0, 2))
          .filter((c: string) => /^[A-Z]{2}$/.test(c))
      )
    );
    const targetCountries = cleanedTargetCountries.length > 0 ? cleanedTargetCountries : ['BJ'];
    const countryCode = targetCountries[0];

    const isAdminActor = ADMIN_ROLES.includes(req.user!.role);
    const skipPayment = isAdminActor && Boolean(body.skipPayment ?? Number(existingCamp.is_admin_sponsored || 0) === 1);
    const requestedCurrency = normalizeCurrencyCode(String(body.currency ?? existingCamp.currency ?? 'XOF'));
    const antiVpnCfg = getAntiVpnSettings();
    const userPrimaryCurrency = getUserPrimaryCurrency(String(existingCamp.advertiser_user_id), requestedCurrency);
    const currency =
      !isAdminActor && antiVpnCfg.enabled && antiVpnCfg.strictBillingLock
        ? userPrimaryCurrency
        : requestedCurrency;

    const creative = (body.creative ?? JSON.parse(String(existingCamp.creative_json || '{}'))) as CreativeData;
    const sanitizedExpress = creative?.expressCheckout
      ? sanitizeExpressCheckoutConfig(creative.expressCheckout, currency)
      : undefined;
    if (sanitizedExpress) {
      creative.expressCheckout = sanitizedExpress;
    }
    if (creative && targetCountries.length > 0) {
      (creative as unknown as Record<string, unknown>).targetCountries = targetCountries;
    }

    const isYouTubeChannel = channelType === 'youtube';
    const youtubePack = isYouTubeChannel ? normalizeYouTubePackId(body.youtubePack ?? creative.youtubePack) : null;
    const youtubeTargetViews = isYouTubeChannel ? Math.max(0, Math.round(Number(body.youtubeTargetViews ?? creative.youtubeTargetViews ?? 0))) : 0;
    const youtubeTargetSubscribers = isYouTubeChannel ? Math.max(0, Math.round(Number(body.youtubeTargetSubscribers ?? creative.youtubeTargetSubscribers ?? 0))) : 0;
    const youtubeTargetLikes = isYouTubeChannel ? Math.max(0, Math.round(Number(body.youtubeTargetLikes ?? creative.youtubeTargetLikes ?? 0))) : 0;
    const youtubeTargetComments = isYouTubeChannel ? Math.max(0, Math.round(Number(body.youtubeTargetComments ?? creative.youtubeTargetComments ?? 0))) : 0;
    const youtubeBreakdown = isYouTubeChannel
      ? calculateYouTubeProrataBreakdown({
          packId: youtubePack,
          targetViews: youtubeTargetViews,
          targetSubscribers: youtubeTargetSubscribers,
          targetLikes: youtubeTargetLikes,
          targetComments: youtubeTargetComments,
          currency,
          billingModel,
        })
      : null;

    const rawBudget = Number(body.budgetTotalMinor ?? existingCamp.budget_total_minor ?? (skipPayment ? 0 : youtubeBreakdown?.totalBudgetMinor || 0));
    const budgetTotalMinor =
      isYouTubeChannel && !skipPayment && youtubeBreakdown && youtubeBreakdown.totalBudgetMinor > 0
        ? youtubeBreakdown.totalBudgetMinor
        : Math.round(rawBudget);
    const rawUnitPrice = Number(body.unitPriceMinor ?? existingCamp.unit_price_minor ?? (skipPayment ? 0 : 25));
    const unitPriceMinor =
      isYouTubeChannel && !skipPayment && youtubeBreakdown && youtubeBreakdown.effectiveUnitPriceMinor > 0
        ? youtubeBreakdown.effectiveUnitPriceMinor
        : Number.isFinite(rawUnitPrice)
        ? Math.max(0, Math.round(rawUnitPrice * 100) / 100)
        : 0;

    if (!Number.isInteger(budgetTotalMinor) || (!skipPayment && budgetTotalMinor <= 0) || (skipPayment && budgetTotalMinor < 0)) {
      res.status(400).json({ error: 'Budget total invalide (entier positif en unités mineures).' });
      return;
    }

    const targeting = (body.targeting ?? JSON.parse(String(existingCamp.targeting_json || '{"id":"root","logic":"AND","conditions":[]}'))) as TargetingGroup;
    const launchNow = Boolean(body.launchNow);
    const durationDays = Math.max(1, Math.min(365, Math.round(Number(body.durationDays ?? existingCamp.duration_days ?? 3))));

    const targetCheck = validateTargeting(countryCode, targeting);
    if (!targetCheck.valid) {
      res.status(400).json({ error: targetCheck.errors.join(' '), details: targetCheck });
      return;
    }

    const safetyRules = db.prepare('SELECT rule_type, pattern, reason FROM brand_safety_rules WHERE active = 1').all() as Array<{
      rule_type: string;
      pattern: string;
      reason: string;
    }>;
    const combinedText = `${title} ${creative?.headline || ''} ${creative?.bodyText || ''} ${creative?.destinationUrl || ''}`.toLowerCase();
    for (const rule of safetyRules) {
      if (combinedText.includes(rule.pattern.toLowerCase())) {
        res.status(400).json({ error: `Brand Safety Center : contenu bloqué (${rule.reason})` });
        return;
      }
    }

    const now = new Date().toISOString();
    const startDate = body.startDate ? String(body.startDate) : launchNow ? now : String(existingCamp.start_date || now);
    const computedEndDate =
      body.endDate || new Date(new Date(startDate).getTime() + durationDays * 24 * 3600 * 1000).toISOString();
    const matchedSensitivePattern = SENSITIVE_KEYWORD_PATTERNS.find((pat) => pat.regex.test(combinedText));
    const creativeFlags = creative as unknown as { isAdult?: boolean; sensitive?: boolean };
    const requiresManualModeration =
      !isAdminActor &&
      (Boolean(body.requiresReview) ||
        Boolean(matchedSensitivePattern) ||
        Boolean(creativeFlags?.isAdult || creativeFlags?.sensitive));
    const status = !launchNow ? 'draft' : requiresManualModeration ? 'paused' : 'active';
    const moderationStatus = !launchNow ? 'pending_review' : requiresManualModeration ? 'pending_review' : 'approved';

    const requestedClientId =
      body.clientId !== undefined
        ? body.clientId
          ? String(body.clientId).trim()
          : null
        : existingCamp.client_id
        ? String(existingCamp.client_id)
        : null;
    let resolvedClientName: string | null =
      body.clientName !== undefined
        ? body.clientName
          ? String(body.clientName).trim()
          : null
        : existingCamp.client_name
        ? String(existingCamp.client_name)
        : null;

    if (requestedClientId) {
      const clientRow = db
        .prepare('SELECT id, name, company_name, owner_user_id, budget_cap_minor, currency FROM agency_clients WHERE id = ?')
        .get(requestedClientId) as
        | { id: string; name: string; company_name: string | null; owner_user_id: string; budget_cap_minor: number; currency: string }
        | undefined;
      if (!clientRow || (!isAdminActor && clientRow.owner_user_id !== req.user!.id)) {
        res.status(403).json({ error: 'Client agence introuvable ou accès refusé.' });
        return;
      }
      if (!resolvedClientName) {
        resolvedClientName = clientRow.company_name ? `${clientRow.name} (${clientRow.company_name})` : clientRow.name;
      }
      if (launchNow && Number(clientRow.budget_cap_minor || 0) > 0) {
        const monthPrefix = now.slice(0, 7);
        const socialMonthRows = db
          .prepare(`
            SELECT budget_total_minor, currency
            FROM campaigns
            WHERE client_id = ? AND id != ? AND substr(created_at, 1, 7) = ? AND status IN ('active', 'completed', 'paused', 'stopping')
          `)
          .all(clientRow.id, String(existingCamp.id), monthPrefix) as Array<{ budget_total_minor: number; currency: string }>;
        const clientCurr = clientRow.currency || currency;
        const allocatedMinor = socialMonthRows.reduce(
          (sum, r) => sum + convertCurrencyMinor(Number(r.budget_total_minor || 0), String(r.currency || clientCurr), clientCurr),
          0
        );
        const requestedMinorInClientCurr = convertCurrencyMinor(budgetTotalMinor, currency, clientCurr);
        if (allocatedMinor + requestedMinorInClientCurr > Number(clientRow.budget_cap_minor)) {
          res.status(400).json({
            error: `Plafond mensuel dépassé pour le client ${clientRow.name}.`,
          });
          return;
        }
      }
    }

    const splitCfg = computeEffectiveCommissionBps(billingModel);
    const campaignId = String(existingCamp.id);
    const ownerId = String(existingCamp.advertiser_user_id);

    if (launchNow && !skipPayment) {
      const advWallet = db
        .prepare("SELECT available_minor FROM wallets WHERE owner_type = 'advertiser' AND owner_id = ? AND currency = ?")
        .get(ownerId, currency) as { available_minor?: number } | undefined;
      const currentAvailable = Number(advWallet?.available_minor || 0);
      if (currentAvailable < budgetTotalMinor) {
        res.status(402).json({
          error: `Solde insuffisant pour réserver et lancer la campagne (actuel : ${currentAvailable} ${currency}, requis : ${budgetTotalMinor} ${currency}).`,
          code: 'INSUFFICIENT_WALLET_BALANCE',
          requiredAmountMinor: budgetTotalMinor,
          availableMinor: currentAvailable,
          currency,
        });
        return;
      }
    }

    withTransaction((database) => {
      if (launchNow && !skipPayment) {
        reserveCampaignBudget({
          advertiserUserId: ownerId,
          campaignId,
          currency,
          amountMinor: budgetTotalMinor,
        });
      }

      const updateRes = database
        .prepare(`
          UPDATE campaigns
          SET client_id = ?, client_name = ?, title = ?, mode = ?, objective = ?, billing_model = ?,
              channel_type = ?, currency = ?, budget_total_minor = ?, unit_price_minor = ?, commission_bps = ?,
              country_code = ?, targeting_json = ?, targeting_summary = ?, creative_json = ?,
              is_local_business = ?, is_live_campaign = ?, is_admin_sponsored = ?, is_flash_brief = ?,
              youtube_pack = ?, youtube_target_views = ?, youtube_target_subscribers = ?, youtube_target_likes = ?,
              youtube_target_comments = ?, youtube_pricing_breakdown_json = ?,
              moderation_status = ?, status = ?, duration_days = ?, start_date = ?, end_date = ?, updated_at = ?
          WHERE id = ? AND status = 'draft'
        `)
        .run(
          requestedClientId,
          resolvedClientName,
          title,
          mode,
          objective,
          billingModel,
          channelType,
          currency,
          budgetTotalMinor,
          Math.max(0, unitPriceMinor),
          splitCfg.commissionBps,
          countryCode,
          JSON.stringify(targeting),
          targetCheck.naturalLanguageSummary,
          JSON.stringify(creative || {}),
          body.isLocalBusiness ? 1 : 0,
          body.isLiveCampaign ? 1 : 0,
          skipPayment ? 1 : 0,
          body.isFlashBrief ? 1 : 0,
          youtubePack,
          youtubeTargetViews,
          youtubeTargetSubscribers,
          youtubeTargetLikes,
          youtubeTargetComments,
          youtubeBreakdown ? JSON.stringify(youtubeBreakdown) : null,
          moderationStatus,
          status,
          durationDays,
          startDate,
          computedEndDate,
          now,
          campaignId
        );

      if (updateRes.changes === 0) {
        const conflict = new Error('Ce brouillon a déjà été modifié ou lancé.');
        conflict.name = 'DraftAlreadyActivatedError';
        throw conflict;
      }
    });

    const appBaseUrl = resolvePublicBaseUrl(req);
    let safeDestinationUrl = typeof creative?.destinationUrl === 'string' && /^https?:\/\//i.test(creative.destinationUrl)
      ? creative.destinationUrl.trim()
      : 'https://whatsads.app';

    if (sanitizedExpress?.enabled && sanitizedExpress.mode !== 'external_link') {
      try {
        const synced = syncCampaignExpressProduct({
          campaignId,
          advertiserUserId: ownerId,
          express: sanitizedExpress,
          brandName: typeof creative.brandName === 'string' ? creative.brandName : resolvedClientName || undefined,
          fallbackTitle: title,
          fallbackImageUrl: typeof creative.mediaUrl === 'string' ? creative.mediaUrl : undefined,
          currency,
          countryCode,
          clientId: requestedClientId,
          organizationId: existingCamp.organization_id ? String(existingCamp.organization_id) : null,
        });
        sanitizedExpress.linkedBusinessId = synced.businessId;
        sanitizedExpress.linkedProductId = synced.productId;
        creative.expressCheckout = sanitizedExpress;
        db.prepare('UPDATE campaigns SET creative_json = ? WHERE id = ?').run(JSON.stringify(creative), campaignId);
      } catch (syncErr) {
        console.error('[WhatsAds Express] Erreur synchronisation produit (PUT brouillon):', syncErr instanceof Error ? syncErr.message : syncErr);
      }
    }

    let trackLink = db
      .prepare('SELECT id, code, destination_url FROM tracking_links WHERE campaign_id = ? LIMIT 1')
      .get(campaignId) as { id: string; code: string; destination_url: string } | undefined;
    if (!trackLink) {
      const createdLink = await createTrackingLink({
        campaignId,
        destinationUrl: safeDestinationUrl,
        appBaseUrl,
      });
      trackLink = { id: createdLink.id, code: createdLink.code, destination_url: safeDestinationUrl };
    } else if (safeDestinationUrl !== 'https://whatsads.app') {
      db.prepare('UPDATE tracking_links SET destination_url = ? WHERE campaign_id = ?').run(safeDestinationUrl, campaignId);
    }

    if (launchNow && !skipPayment) {
      try {
        grantCampaignStudioCashbackIfEligible({
          userId: ownerId,
          campaignId,
          budgetTotalMinor,
          currency,
        });
      } catch {}
    }
    if (launchNow) {
      promoteCampaignAssets30DayRetention(campaignId, JSON.stringify(creative || {}), String(existingCamp.variants_json || '[]'));
    }

    schedulePostgresTablesSync(
      ['campaigns', 'tracking_links', 'wallets', 'ledger_transactions', 'ledger_entries', 'businesses', 'business_products'],
      200
    );
    invalidatePublicTrustCache();

    res.json({
      campaignId,
      status,
      trackingLink: {
        id: trackLink.id,
        code: trackLink.code,
        shortUrl: `${appBaseUrl}/t/${trackLink.code}`,
      },
      targetingSummary: targetCheck.naturalLanguageSummary,
    });
  } catch (err: unknown) {
    if (err instanceof Error && err.name === 'DraftAlreadyActivatedError') {
      res.status(409).json({ error: err.message });
      return;
    }
    const msg = err instanceof Error ? err.message : 'Erreur lors de la mise à jour du brouillon.';
    res.status(400).json({ error: msg });
  }
});

// Forecast vs Reality comparison for a specific campaign
campaignsRouter.get('/:campaignId/forecast-reality', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'campaign_forecast_reality',
      ['campaigns', 'forecasts', 'tracking_events', 'reservations', 'publisher_profiles'],
      15_000
    );
    const db = getDb();
    const camp = db.prepare('SELECT * FROM campaigns WHERE id = ?').get(req.params.campaignId) as
      | { id: string; advertiser_user_id: string; client_id?: string | null; budget_spent_minor: number }
      | undefined;

    if (!camp || !canManageCampaign(db, req.user!, camp)) {
      res.status(404).json({ error: 'Campagne introuvable ou accès refusé.' });
      return;
    }

    const initialForecast = db
      .prepare('SELECT payload_json, created_at FROM forecasts WHERE campaign_id = ? ORDER BY created_at ASC LIMIT 1')
      .get(camp.id) as { payload_json: string; created_at: string } | undefined;

    const actuals = db
      .prepare(`
        SELECT
          SUM(CASE WHEN event_type = 'impression' AND status = 'validated' THEN 1 ELSE 0 END) as impressions,
          SUM(CASE WHEN event_type = 'click' AND status = 'validated' THEN 1 ELSE 0 END) as clicks,
          SUM(CASE WHEN event_type = 'lead' AND status = 'validated' THEN 1 ELSE 0 END) as leads,
          SUM(CASE WHEN event_type = 'conversion' AND status = 'validated' THEN 1 ELSE 0 END) as conversions,
          COALESCE(SUM(CASE WHEN event_type = 'conversion' AND status = 'validated' THEN conversion_value_minor ELSE 0 END), 0) as revenue_minor
        FROM tracking_events WHERE campaign_id = ?
      `)
      .get(camp.id) as { impressions: number; clicks: number; leads: number; conversions: number; revenue_minor: number };

    const viewsSummary = db
      .prepare(`
        SELECT
          COALESCE(SUM(r.reported_views), 0) as reported_views,
          COALESCE(SUM(r.verified_views), 0) as verified_views,
          COALESCE(SUM(CASE WHEN COALESCE(r.reported_views, 0) > 0 THEN r.reported_views ELSE COALESCE(pp.declared_audience_size, 0) END), 0) as estimated_views
        FROM reservations r
        LEFT JOIN publisher_profiles pp ON pp.id = r.publisher_id
        WHERE r.campaign_id = ? AND r.status IN ('accepted', 'published_declared', 'completed')
      `)
      .get(camp.id) as { reported_views: number; verified_views: number; estimated_views: number };

    const trackedImpressions = actuals.impressions || 0;
    res.json({
      campaignId: camp.id,
      initialForecast: initialForecast ? JSON.parse(initialForecast.payload_json) : null,
      actualResults: {
        impressions: trackedImpressions,
        clicks: actuals.clicks || 0,
        leads: actuals.leads || 0,
        conversions: actuals.conversions || 0,
        reportedViews: viewsSummary?.reported_views || 0,
        verifiedViews: (viewsSummary?.verified_views || 0) + trackedImpressions,
        estimatedViews: Math.max(viewsSummary?.estimated_views || 0, trackedImpressions),
        spendMinor: camp.budget_spent_minor,
        revenueMinor: actuals.revenue_minor || 0,
      },
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement prévisionnel vs réel.' });
  }
});

// Tracking links & events for a campaign
campaignsRouter.get('/:campaignId/tracking', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'campaign_tracking',
      ['campaigns', 'tracking_links', 'tracking_events'],
      15_000
    );
    const db = getDb();
    const camp = db.prepare('SELECT id, advertiser_user_id, client_id FROM campaigns WHERE id = ?').get(req.params.campaignId) as
      | { id: string; advertiser_user_id: string; client_id?: string | null }
      | undefined;
    if (!camp || !canManageCampaign(db, req.user!, camp)) {
      res.status(404).json({ error: 'Campagne introuvable.' });
      return;
    }

    const rawLinks = db
      .prepare('SELECT id, code, campaign_id, reservation_id, publisher_id, destination_url, utm_params, qr_data_url, created_at FROM tracking_links WHERE campaign_id = ?')
      .all(req.params.campaignId) as Array<Record<string, unknown>>;
    const baseUrl = resolvePublicBaseUrl(req);
    const links = await Promise.all(
      rawLinks.map(async (lnk) => {
        if (lnk.qr_data_url) return lnk;
        const code = String(lnk.code || '');
        const qrDataUrl = code ? await QRCode.toDataURL(`${baseUrl}/t/${code}`, { width: 256, margin: 1 }).catch(() => null) : null;
        return { ...lnk, qr_data_url: qrDataUrl };
      })
    );
    const events = db
      .prepare('SELECT id, event_type, status, rejection_reason, attribution_model, conversion_value_minor, payout_minor, created_at FROM tracking_events WHERE campaign_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(req.params.campaignId);
    res.json({ links, events });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur tracking campagne.' });
  }
});

// Live escrow & locked commitments breakdown before stopping a campaign
campaignsRouter.get('/:campaignId/escrow-status', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'campaign_escrow_status',
      ['campaigns', 'reservations', 'worth_cases', 'wallets', 'ledger_transactions', 'ledger_entries'],
      10_000
    );
    const db = getDb();
    const campRow = db
      .prepare('SELECT id, advertiser_user_id, client_id FROM campaigns WHERE id = ?')
      .get(req.params.campaignId) as { id: string; advertiser_user_id: string; client_id?: string | null } | undefined;
    const breakdown = getCampaignEscrowBreakdown(req.params.campaignId);
    if (!breakdown || !campRow || !canManageCampaign(db, req.user!, campRow)) {
      res.status(404).json({ error: 'Campagne introuvable ou accès refusé.' });
      return;
    }
    res.json(breakdown);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur séquestre campagne.' });
  }
});

// Definitive Stop with Strict Escrow Protection (only unaccepted/uncommitted escrow is returned to available_minor)
campaignsRouter.post('/:campaignId/stop', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('campaign_stop', ['campaigns', 'reservations', 'wallets'], 5_000);
    const db = getDb();
    const camp = db
      .prepare('SELECT id, advertiser_user_id, client_id FROM campaigns WHERE id = ?')
      .get(req.params.campaignId) as { id: string; advertiser_user_id: string; client_id?: string | null } | undefined;
    if (!camp || !canManageCampaign(db, req.user!, camp)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }

    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 240) : undefined;
    const result = stopCampaignWithEscrowProtection({
      campaignId: camp.id,
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      reason,
    });
    schedulePostgresTablesSync(
      ['campaigns', 'reservations', 'wallets', 'ledger_transactions', 'ledger_entries', 'worth_cases', 'notifications'],
      200
    );
    invalidatePublicTrustCache();
    triggerBridgeWebhookAsync({ campaignId: camp.id, event: 'campaign.paused', force: true });
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur lors de l’arrêt de la campagne.' });
  }
});

// Pause / Resume / Stop campaign
campaignsRouter.patch('/:campaignId/status', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const { status } = req.body ?? {};
  if (!['active', 'paused', 'completed', 'cancelled', 'stopped'].includes(status)) {
    res.status(400).json({ error: 'Statut invalide.' });
    return;
  }
  const db = getDb();
  const camp = db
    .prepare('SELECT id, advertiser_user_id, client_id, status as current_status, moderation_status, channel_type, billing_model, currency, commission_bps, budget_total_minor, budget_spent_minor, is_admin_sponsored FROM campaigns WHERE id = ?')
    .get(req.params.campaignId) as
    | {
        id: string;
        advertiser_user_id: string;
        client_id?: string | null;
        current_status: string;
        moderation_status?: string | null;
        channel_type: string;
        billing_model: string;
        currency: string;
        commission_bps: number;
        budget_total_minor: number;
        budget_spent_minor: number;
        is_admin_sponsored?: number;
      }
    | undefined;
  const isAdminActor = ADMIN_ROLES.includes(req.user!.role);
  if (!camp || !canManageCampaign(db, req.user!, camp)) {
    res.status(403).json({ error: 'Accès refusé.' });
    return;
  }

  if (status === 'cancelled' || status === 'stopped') {
    const result = stopCampaignWithEscrowProtection({
      campaignId: camp.id,
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
    });
    schedulePostgresTablesSync(
      [
        'campaigns',
        'reservations',
        'wallets',
        'ledger_transactions',
        'ledger_entries',
        'worth_cases',
        'notifications',
        'ai_studio_wallets',
        'ai_studio_transactions',
      ],
      200
    );
    invalidatePublicTrustCache();
    triggerBridgeWebhookAsync({ campaignId: camp.id, event: 'campaign.paused', force: true });
    res.json({ updated: true, status: result.finalStatus, ...result });
    return;
  }

  if (['cancelled', 'stopping', 'completed'].includes(camp.current_status) && (status === 'active' || status === 'paused')) {
    res.status(409).json({
      error: 'Cette campagne est arrêtée ou déjà clôturée : son séquestre est verrouillé ou restitué. Veuillez lancer une nouvelle campagne.',
    });
    return;
  }

  if (status === 'active' && !isAdminActor) {
    if (camp.moderation_status && camp.moderation_status !== 'approved') {
      res.status(403).json({
        error: 'Cette campagne doit d’abord être validée par la modération avant de pouvoir être activée.',
      });
      return;
    }
    const ksCamp = db.prepare("SELECT value FROM system_settings WHERE key = 'killswitch_campaigns_launch'").get() as { value: string } | undefined;
    if (ksCamp?.value === 'true') {
      res.status(503).json({ error: 'La réactivation des campagnes est temporairement suspendue par l’administration.' });
      return;
    }
    const ksChan = db.prepare("SELECT value FROM system_settings WHERE key = ?").get(`killswitch_${camp.channel_type}`) as { value: string } | undefined;
    if (ksChan?.value === 'true') {
      res.status(503).json({ error: `Le canal publicitaire "${camp.channel_type}" est temporairement gelé par l’administration.` });
      return;
    }
  }
  if (status === 'completed') {
    const openCasesRow = db
      .prepare(`
        SELECT COUNT(*) AS cnt
        FROM worth_cases
        WHERE campaign_id = ? AND status IN ('open', 'in_review', 'investigating', 'appealed')
      `)
      .get(camp.id) as { cnt?: number } | undefined;
    if (Number(openCasesRow?.cnt || 0) > 0) {
      res.status(409).json({
        error: `Clôture impossible : ${Number(openCasesRow?.cnt || 0)} litige(s) de preuve ouvert(s) bloquent encore le séquestre de cette campagne.`,
      });
      return;
    }

    if (String(camp.billing_model || '').toUpperCase() === 'FORFAIT') {
      const now = new Date().toISOString();
      const forfaitRows = db
        .prepare(`
          SELECT r.id, r.allocated_budget_minor, pp.user_id as publisher_user_id
          FROM reservations r
          JOIN publisher_profiles pp ON pp.id = r.publisher_id
          WHERE r.campaign_id = ? AND r.status IN ('published_declared', 'accepted')
        `)
        .all(camp.id) as Array<{ id: string; allocated_budget_minor: number; publisher_user_id: string }>;

      const escrowBefore = getCampaignEscrowBreakdown(camp.id);
      let remaining =
        Number(camp.is_admin_sponsored || 0) === 1
          ? Number.MAX_SAFE_INTEGER
          : escrowBefore
          ? escrowBefore.escrowRemainingMinor
          : Math.max(0, Number(camp.budget_total_minor || 0) - Number(camp.budget_spent_minor || 0));

      let failedSettlements = 0;
      for (const fRow of forfaitRows) {
        const gross = Math.min(remaining, Number(fRow.allocated_budget_minor || 0));
        if (gross > 0) {
          try {
            const settled = settleForfaitReservation({
              reservationId: fRow.id,
              campaignId: camp.id,
              advertiserUserId: camp.advertiser_user_id,
              publisherUserId: fRow.publisher_user_id,
              currency: camp.currency || 'XOF',
              grossSpendMinor: gross,
              commissionBps: Number(camp.commission_bps || 1500),
              isAdminSponsored: Number(camp.is_admin_sponsored || 0) === 1,
            });
            if (!settled.deduplicated) remaining -= gross;
            db.prepare("UPDATE reservations SET status = 'completed', updated_at = ? WHERE id = ?").run(now, fRow.id);
          } catch (settleErr) {
            failedSettlements += 1;
            console.error(
              `[WhatsAds Campaigns] Échec règlement FORFAIT réservation ${fRow.id} sur clôture campagne ${camp.id}:`,
              settleErr instanceof Error ? settleErr.message : settleErr
            );
          }
        } else {
          db.prepare("UPDATE reservations SET status = 'completed', updated_at = ? WHERE id = ?").run(now, fRow.id);
        }
      }

      db.prepare("UPDATE reservations SET status = 'cancelled', updated_at = ? WHERE campaign_id = ? AND status = 'proposed'").run(now, camp.id);

      const finalStatus = failedSettlements > 0 ? 'stopping' : 'completed';
      db.prepare('UPDATE campaigns SET status = ?, updated_at = ? WHERE id = ?').run(finalStatus, now, camp.id);

      if (failedSettlements === 0 && Number(camp.is_admin_sponsored || 0) !== 1) {
        const escrowAfter = getCampaignEscrowBreakdown(camp.id);
        const releasable = escrowAfter ? escrowAfter.escrowRemainingMinor : Math.max(0, remaining);
        if (releasable > 0) {
          try {
            releaseCampaignUnusedEscrow({
              advertiserUserId: camp.advertiser_user_id,
              campaignId: camp.id,
              currency: camp.currency || 'XOF',
              amountMinor: releasable,
              seq: (escrowAfter?.releaseTxCount || 0) + 1,
              actorUserId: req.user!.id,
              reason: `Libération séquestre clôture campagne FORFAIT ${camp.id}`,
            });
          } catch (relErr) {
            console.error(
              `[WhatsAds Campaigns] Échec libération séquestre clôture FORFAIT ${camp.id}:`,
              relErr instanceof Error ? relErr.message : relErr
            );
          }
        }
      }

      schedulePostgresTablesSync(
        ['campaigns', 'reservations', 'wallets', 'ledger_transactions', 'ledger_entries', 'ai_studio_wallets', 'ai_studio_transactions'],
        200
      );
      invalidatePublicTrustCache();
      triggerBridgeWebhookAsync({ campaignId: camp.id, event: 'campaign.paused', force: true });
      res.json({ updated: true, status: finalStatus, failedSettlements });
      return;
    }

    const stopResult = stopCampaignWithEscrowProtection({
      campaignId: camp.id,
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      reason: 'Clôture demandée via changement de statut avec protection du séquestre.',
    });
    const resolvedStatus = stopResult.finalStatus === 'cancelled' ? 'completed' : stopResult.finalStatus;
    if (stopResult.finalStatus === 'cancelled') {
      db.prepare("UPDATE campaigns SET status = 'completed', updated_at = ? WHERE id = ?").run(
        new Date().toISOString(),
        camp.id
      );
    }
    schedulePostgresTablesSync(
      [
        'campaigns',
        'reservations',
        'wallets',
        'ledger_transactions',
        'ledger_entries',
        'worth_cases',
        'notifications',
        'ai_studio_wallets',
        'ai_studio_transactions',
      ],
      200
    );
    invalidatePublicTrustCache();
    triggerBridgeWebhookAsync({ campaignId: camp.id, event: 'campaign.paused', force: true });
    res.json({ updated: true, status: resolvedStatus, ...stopResult });
    return;
  }

  const now = new Date().toISOString();
  const isActivatingDraft = status === 'active' && camp.current_status === 'draft';
  const isPaidDraftActivation =
    isActivatingDraft &&
    Number(camp.is_admin_sponsored || 0) !== 1 &&
    Number(camp.budget_total_minor || 0) > 0;

  if (isActivatingDraft && camp.client_id && Number(camp.is_admin_sponsored || 0) !== 1) {
    const clientRow = db
      .prepare('SELECT id, name, budget_cap_minor, currency FROM agency_clients WHERE id = ?')
      .get(camp.client_id) as
      | { id: string; name: string; budget_cap_minor: number; currency: string }
      | undefined;
    if (clientRow && Number(clientRow.budget_cap_minor || 0) > 0) {
      const monthPrefix = now.slice(0, 7);
      const socialMonthRows = db
        .prepare(`
          SELECT budget_total_minor, currency
          FROM campaigns
          WHERE client_id = ? AND id != ? AND substr(created_at, 1, 7) = ? AND status IN ('active', 'completed', 'paused', 'stopping')
        `)
        .all(clientRow.id, camp.id, monthPrefix) as Array<{ budget_total_minor: number; currency: string }>;
      const webMonthRows = db
        .prepare(`
          SELECT wc.budget_total_minor, wc.currency
          FROM web_campaigns wc
          LEFT JOIN campaigns c ON c.id = wc.campaign_id
          WHERE COALESCE(wc.client_id, c.client_id) = ? AND substr(wc.created_at, 1, 7) = ? AND wc.status IN ('active', 'completed', 'paused')
        `)
        .all(clientRow.id, monthPrefix) as Array<{ budget_total_minor: number; currency: string }>;
      const clientCurr = clientRow.currency || camp.currency || 'XOF';
      const allocatedMinor = [...socialMonthRows, ...webMonthRows].reduce(
        (sum, r) => sum + convertCurrencyMinor(Number(r.budget_total_minor || 0), String(r.currency || clientCurr), clientCurr),
        0
      );
      const requestedMinorInClientCurr = convertCurrencyMinor(Number(camp.budget_total_minor || 0), camp.currency || 'XOF', clientCurr);
      if (allocatedMinor + requestedMinorInClientCurr > Number(clientRow.budget_cap_minor)) {
        res.status(400).json({
          error: `Plafond mensuel dépassé pour le client ${clientRow.name} (${allocatedMinor.toLocaleString()} + ${requestedMinorInClientCurr.toLocaleString()} > ${Number(clientRow.budget_cap_minor).toLocaleString()} ${clientCurr}).`,
        });
        return;
      }
    }
  }

  if (isPaidDraftActivation) {
    const campCurr = camp.currency || 'XOF';
    const advWallet = db
      .prepare("SELECT available_minor FROM wallets WHERE owner_type = 'advertiser' AND owner_id = ? AND currency = ?")
      .get(camp.advertiser_user_id, campCurr) as { available_minor?: number } | undefined;
    const currentAvailable = Number(advWallet?.available_minor || 0);
    if (currentAvailable < Number(camp.budget_total_minor || 0)) {
      res.status(402).json({
        error: `Solde insuffisant pour réserver et lancer la campagne (actuel : ${currentAvailable} ${campCurr}, requis : ${camp.budget_total_minor} ${campCurr}).`,
        code: 'INSUFFICIENT_WALLET_BALANCE',
        requiredAmountMinor: Number(camp.budget_total_minor || 0),
        availableMinor: currentAvailable,
        currency: campCurr,
      });
      return;
    }
  }

  try {
    withTransaction((database) => {
      if (isPaidDraftActivation) {
        const existingEscrow = getCampaignEscrowBreakdown(camp.id);
        if (!existingEscrow || !existingEscrow.hasEscrowReservation) {
          reserveCampaignBudget({
            advertiserUserId: camp.advertiser_user_id,
            campaignId: camp.id,
            currency: camp.currency || 'XOF',
            amountMinor: Number(camp.budget_total_minor || 0),
          });
        }
      }
      const updateRes = isActivatingDraft
        ? database.prepare("UPDATE campaigns SET status = ?, updated_at = ? WHERE id = ? AND status = 'draft'").run(status, now, camp.id)
        : database.prepare('UPDATE campaigns SET status = ?, updated_at = ? WHERE id = ?').run(status, now, camp.id);
      if (isActivatingDraft && Number(updateRes.changes || 0) === 0) {
        throw new Error('DRAFT_ALREADY_ACTIVATED');
      }
    });
  } catch (txErr: unknown) {
    if (txErr instanceof Error && txErr.message === 'DRAFT_ALREADY_ACTIVATED') {
      res.status(409).json({ error: 'Ce brouillon a déjà été activé.' });
      return;
    }
    res.status(402).json({
      error: txErr instanceof Error ? txErr.message : 'Impossible de réserver le budget de la campagne.',
    });
    return;
  }

  if (
    isActivatingDraft &&
    Number(camp.is_admin_sponsored || 0) !== 1
  ) {
    grantCampaignStudioCashbackIfEligible({
      userId: camp.advertiser_user_id,
      campaignId: camp.id,
      budgetTotalMinor: Number(camp.budget_total_minor || 0),
      currency: camp.currency || 'XOF',
    });
    const cRow = db.prepare('SELECT creative_json, variants_json FROM campaigns WHERE id = ?').get(camp.id) as
      | { creative_json: string; variants_json: string | null }
      | undefined;
    if (cRow) {
      promoteCampaignAssets30DayRetention(camp.id, cRow.creative_json, cRow.variants_json);
    }
  }
  schedulePostgresTablesSync(
    ['campaigns', 'reservations', 'wallets', 'ledger_transactions', 'ledger_entries', 'ai_studio_wallets', 'ai_studio_transactions'],
    200
  );
  invalidatePublicTrustCache();
  if (status === 'paused' || status === 'completed') {
    triggerBridgeWebhookAsync({ campaignId: camp.id, event: 'campaign.paused', force: true });
  } else if (status === 'active') {
    triggerBridgeWebhookAsync({ campaignId: camp.id, event: 'campaign.approved', force: true });
  }
  res.json({ updated: true, status });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur mise à jour statut campagne.' });
  }
});

// Ethical Retargeting Audiences (engaged clickers/leads by country & channel without PII)
campaignsRouter.get('/retargeting-audiences', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'campaign_retargeting',
      ['campaigns', 'tracking_events'],
      20_000
    );
    const db = getDb();
    const campaigns = db
      .prepare(`
        SELECT c.id, c.title, c.channel_type, c.country_code, c.status, c.created_at,
               COUNT(CASE WHEN te.event_type IN ('click', 'lead', 'conversion') AND te.status = 'validated' THEN 1 END) as engaged_count,
               GROUP_CONCAT(DISTINCT CASE WHEN te.status = 'validated' THEN te.country_code END) as countries_csv
        FROM campaigns c
        LEFT JOIN tracking_events te ON te.campaign_id = c.id
        WHERE c.advertiser_user_id = ?
        GROUP BY c.id
        HAVING engaged_count > 0 OR c.status IN ('active', 'completed')
        ORDER BY engaged_count DESC, c.created_at DESC
        LIMIT 25
      `)
      .all(req.user!.id) as Array<{
      id: string;
      title: string;
      channel_type: string;
      country_code: string;
      status: string;
      created_at: string;
      engaged_count: number;
      countries_csv: string | null;
    }>;

    res.json({
      audiences: campaigns.map((c) => ({
        campaignId: c.id,
        campaignTitle: c.title,
        channelType: c.channel_type,
        countryCode: c.country_code,
        status: c.status,
        engagedAudienceSize: Number(c.engaged_count || 0),
        countries: c.countries_csv ? c.countries_csv.split(',').filter(Boolean) : [c.country_code],
        createdAt: c.created_at,
      })),
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur audiences retargeting.' });
  }
});

// A/B Variants breakdown & 80% Winner Allocation
campaignsRouter.get('/:campaignId/ab-variants', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'campaign_ab_variants',
      ['campaigns', 'campaign_ab_variants'],
      15_000
    );
    const db = getDb();
    const camp = db
      .prepare('SELECT id, advertiser_user_id, client_id, ab_test_enabled, ab_auto_allocate, ab_winner_variant_id FROM campaigns WHERE id = ?')
      .get(req.params.campaignId) as
      | { id: string; advertiser_user_id: string; client_id?: string | null; ab_test_enabled: number; ab_auto_allocate: number; ab_winner_variant_id: string | null }
      | undefined;
    if (!camp || !canManageCampaign(db, req.user!, camp)) {
      res.status(404).json({ error: 'Campagne introuvable.' });
      return;
    }
    const variants = db
      .prepare('SELECT * FROM campaign_ab_variants WHERE campaign_id = ? ORDER BY variant_label ASC')
      .all(camp.id);
    res.json({
      abTestEnabled: camp.ab_test_enabled === 1,
      abAutoAllocate: camp.ab_auto_allocate === 1,
      winnerVariantId: camp.ab_winner_variant_id,
      variants,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement variantes A/B.' });
  }
});

campaignsRouter.post('/:campaignId/ab-variants/evaluate', authenticateSession, async (req: AuthRequest, res) => {
  await ensureOperationalTablesFreshFromSupabase('ab_eval', ['campaigns', 'campaign_ab_variants', 'tracking_events'], 5_000);
  const db = getDb();
  const camp = db.prepare('SELECT id, advertiser_user_id, client_id FROM campaigns WHERE id = ?').get(req.params.campaignId) as
    | { id: string; advertiser_user_id: string; client_id?: string | null }
    | undefined;
  if (!camp || !canManageCampaign(db, req.user!, camp)) {
    res.status(404).json({ error: 'Campagne introuvable ou accès refusé.' });
    return;
  }
  const result = evaluateCampaignAbVariants(camp.id);
  schedulePostgresTablesSync(['campaign_ab_variants', 'campaigns'], 200);
  res.json(result);
});

// eCommerce & WhatsApp Catalog CAPI Connector Kit
campaignsRouter.get('/:campaignId/capi-kit', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'campaign_capi_kit',
      ['campaigns', 'tracking_links'],
      15_000
    );
    const db = getDb();
    const camp = db
      .prepare('SELECT id, title, advertiser_user_id, client_id, currency, creative_json, ecommerce_config_json FROM campaigns WHERE id = ?')
      .get(req.params.campaignId) as
      | { id: string; title: string; advertiser_user_id: string; client_id?: string | null; currency: string; creative_json: string; ecommerce_config_json: string | null }
      | undefined;
    if (!camp || !canManageCampaign(db, req.user!, camp)) {
      res.status(404).json({ error: 'Campagne introuvable.' });
      return;
    }

    const link = db
      .prepare('SELECT code, destination_url FROM tracking_links WHERE campaign_id = ? ORDER BY created_at ASC LIMIT 1')
      .get(camp.id) as { code: string; destination_url: string } | undefined;

    const appBaseUrl = resolvePublicBaseUrl(req);
    const trackingCode = link?.code || `camp_${camp.id.slice(0, 8)}`;
    const endpoint = `${appBaseUrl}/api/v1/tracking/postback`;

    const samplePayload = JSON.stringify({
      trackingCode,
      eventType: 'conversion',
      externalOrderId: 'ORDER-1042',
      conversionValueMinor: 15000,
      attributionModel: 'last_click',
      source: 'whatsapp_catalog',
    });
    const sampleSignature = '<hmac_sha256_hex_computed_with_your_secret>';

    res.json({
      campaignId: camp.id,
      trackingCode,
      capiEndpoint: endpoint,
      signatureHeader: 'X-WhatsAds-Signature',
      samplePayload: JSON.parse(samplePayload),
      sampleHmacSignature: sampleSignature,
      ecommerceConfig: camp.ecommerce_config_json ? JSON.parse(camp.ecommerce_config_json) : null,
      snippets: {
        whatsappCatalog: `${appBaseUrl}/t/${trackingCode}?utm_source=whatsapp_catalog`,
        shopifyWebhook: `POST ${endpoint}\nHeaders: { "Content-Type": "application/json", "X-WhatsAds-Signature": "<hmac_sha256_hex>" }\nBody: ${samplePayload}`,
        woocommerceHook: `add_action('woocommerce_thankyou', function($order_id) {\n  // POST ${endpoint} avec trackingCode="${trackingCode}" et eventType="conversion"\n});`,
      },
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur kit CAPI.' });
  }
});

campaignsRouter.post('/:campaignId/capi-test', authenticateSession, (req: AuthRequest, res) => {
  const db = getDb();
  const camp = db.prepare('SELECT id, advertiser_user_id, client_id FROM campaigns WHERE id = ?').get(req.params.campaignId) as
    | { id: string; advertiser_user_id: string; client_id?: string | null }
    | undefined;
  if (!camp || !canManageCampaign(db, req.user!, camp)) {
    res.status(404).json({ error: 'Campagne introuvable.' });
    return;
  }
  const link = db
    .prepare('SELECT code FROM tracking_links WHERE campaign_id = ? ORDER BY created_at ASC LIMIT 1')
    .get(camp.id) as { code: string } | undefined;
  if (!link) {
    res.status(400).json({ error: 'Aucun lien tracking actif sur cette campagne.' });
    return;
  }

  const eventType = req.body?.eventType === 'lead' ? 'lead' : 'conversion';
  const result = recordTrackingEvent({
    trackingCode: link.code,
    eventType,
    idempotencyKey: `capi_test_${camp.id}_${Date.now()}`,
    ip: req.ip || '127.0.0.1',
    userAgent: 'WhatsAds-CAPI-Test/1.0',
    conversionValueMinor: Number(req.body?.conversionValueMinor || 5000),
    explicitSource: String(req.body?.source || 'whatsapp_catalog'),
    metadata: { capiTest: true, catalogPlatform: req.body?.platform || 'whatsapp_catalog' },
  });
  schedulePostgresTablesSync(
    ['tracking_events', 'tracking_links', 'campaigns', 'reservations', 'wallets', 'ledger_transactions', 'ledger_entries'],
    200
  );
  res.json({ ok: true, ...result });
});

// TikTok Creator UGC Drafts & Pinned-Comment Code Attribution
campaignsRouter.get('/:campaignId/tiktok-ugc', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'campaign_tiktok_ugc',
      ['campaigns', 'reservations', 'publisher_profiles', 'tracking_events'],
      15_000
    );
    const db = getDb();
    const camp = db
      .prepare('SELECT id, advertiser_user_id, channel_type, creative_json FROM campaigns WHERE id = ?')
      .get(req.params.campaignId) as
      | { id: string; advertiser_user_id: string; channel_type: string; creative_json: string }
      | undefined;

    if (!camp || (camp.advertiser_user_id !== req.user!.id && !ADMIN_ROLES.includes(req.user!.role))) {
      res.status(404).json({ error: 'Campagne introuvable ou accès refusé.' });
      return;
    }

    autoApproveExpiredTikTokDrafts(db, { campaignId: camp.id });

    const creative = JSON.parse(camp.creative_json || '{}') as CreativeData;
    const rows = db
      .prepare(`
        SELECT r.id as reservation_id, r.status, r.ugc_draft_status, r.ugc_draft_video_url, r.ugc_draft_note,
               r.ugc_draft_submitted_at, r.ugc_draft_reviewed_at, r.ugc_draft_auto_approve_at,
               r.tiktok_comment_code, COALESCE(r.tiktok_comment_leads, 0) as tiktok_comment_leads,
               r.reported_views, pp.public_name, pp.city,
               (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = r.campaign_id AND te.publisher_id = r.publisher_id AND te.event_type = 'click' AND te.status = 'validated') as validated_clicks
        FROM reservations r
        JOIN publisher_profiles pp ON pp.id = r.publisher_id
        WHERE r.campaign_id = ? AND r.status != 'rejected'
        ORDER BY CASE WHEN r.ugc_draft_status = 'submitted' THEN 0 ELSE 1 END, r.updated_at DESC
      `)
      .all(camp.id) as Array<Record<string, unknown>>;

    res.json({
      campaignId: camp.id,
      channelType: camp.channel_type,
      briefMode: creative.tiktokBriefMode === 'creator_ugc' ? 'creator_ugc' : 'ready_video',
      ugcFormat: creative.tiktokUgcFormat || 'face_cam',
      ugcDurationSec: creative.tiktokUgcDurationSec || 20,
      ugcConditions: creative.tiktokUgcConditions || '',
      requirePreApproval: Boolean(creative.tiktokUgcRequirePreApproval),
      whatsappBridgeEnabled: creative.tiktokWhatsappBridge !== false,
      commentCodeEnabled: creative.tiktokEnableCommentCode !== false,
      creators: rows,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur TikTok UGC.' });
  }
});

campaignsRouter.post('/:campaignId/tiktok-ugc/:reservationId/review', authenticateSession, (req: AuthRequest, res) => {
  const { decision, feedback } = req.body ?? {};
  if (decision !== 'approve' && decision !== 'request_revision') {
    res.status(400).json({ error: 'Décision invalide (approuver ou demander une retouche).' });
    return;
  }

  const db = getDb();
  const camp = db
    .prepare('SELECT id, title, advertiser_user_id, client_id FROM campaigns WHERE id = ?')
    .get(req.params.campaignId) as { id: string; title: string; advertiser_user_id: string; client_id?: string | null } | undefined;

  if (!camp || !canManageCampaign(db, req.user!, camp)) {
    res.status(404).json({ error: 'Campagne introuvable ou accès refusé.' });
    return;
  }

  const reservation = db
    .prepare(`
      SELECT r.id, r.status, r.ugc_draft_status, pp.user_id as publisher_user_id
      FROM reservations r
      JOIN publisher_profiles pp ON pp.id = r.publisher_id
      WHERE r.id = ? AND r.campaign_id = ?
    `)
    .get(req.params.reservationId, camp.id) as
    | { id: string; status: string; ugc_draft_status: string | null; publisher_user_id: string }
    | undefined;

  if (!reservation) {
    res.status(404).json({ error: 'Réservation créateur introuvable.' });
    return;
  }

  if (['cancelled', 'rejected', 'completed'].includes(String(reservation.status || '').toLowerCase())) {
    res.status(409).json({ error: `Revue impossible : la réservation est déjà au statut « ${reservation.status} ».` });
    return;
  }

  const currentDraftStatus = String(reservation.ugc_draft_status || '').toLowerCase();
  if (!['pending_review', 'submitted', 'revision_requested'].includes(currentDraftStatus)) {
    res.status(409).json({ error: 'Aucun brouillon vidéo TikTok soumis n’est en attente de revue pour ce créateur.' });
    return;
  }

  const now = new Date().toISOString();
  const nextStatus = decision === 'approve' ? 'approved' : 'revision_requested';
  const cleanFeedback = feedback ? String(feedback).trim().slice(0, 400) : null;

  if (decision === 'request_revision' && !cleanFeedback) {
    res.status(400).json({ error: 'Veuillez préciser en une phrase la retouche souhaitée.' });
    return;
  }

  db.prepare(`
    UPDATE reservations
    SET ugc_draft_status = ?, ugc_draft_note = COALESCE(?, ugc_draft_note), ugc_draft_reviewed_at = ?, updated_at = ?
    WHERE id = ?
  `).run(nextStatus, cleanFeedback, now, now, reservation.id);

  sendNotification({
    userId: reservation.publisher_user_id,
    title: decision === 'approve' ? 'Brouillon vidéo TikTok approuvé' : 'Retouche demandée sur votre vidéo TikTok',
    body:
      decision === 'approve'
        ? `Votre brouillon vidéo pour « ${camp.title} » est approuvé ! Vous pouvez maintenant publier sur TikTok et confirmer la diffusion.`
        : `L’annonceur demande une retouche pour « ${camp.title} » : ${cleanFeedback}`,
    channel: 'in_app',
    linkView: 'campaigns',
  });

  schedulePostgresTablesSync(['reservations', 'notifications'], 200);
  res.json({
    ok: true,
    ugcDraftStatus: nextStatus,
    ugcDraftNote: cleanFeedback,
    reviewedAt: now,
  });
});

campaignsRouter.post('/:campaignId/tiktok-ugc/confirm-comment-code', authenticateSession, (req: AuthRequest, res) => {
  const commentCode = String(req.body?.commentCode || '').trim().toUpperCase();
  if (!commentCode || commentCode.length < 3) {
    res.status(400).json({ error: 'Code commentaire créateur invalide.' });
    return;
  }

  const db = getDb();
  const camp = db
    .prepare('SELECT id, title, advertiser_user_id FROM campaigns WHERE id = ?')
    .get(req.params.campaignId) as { id: string; title: string; advertiser_user_id: string } | undefined;

  if (!camp || (camp.advertiser_user_id !== req.user!.id && !ADMIN_ROLES.includes(req.user!.role))) {
    res.status(404).json({ error: 'Campagne introuvable ou accès refusé.' });
    return;
  }

  const reservation = db
    .prepare(`
      SELECT r.id, pp.user_id as publisher_user_id, pp.public_name
      FROM reservations r
      JOIN publisher_profiles pp ON pp.id = r.publisher_id
      WHERE r.campaign_id = ? AND UPPER(r.tiktok_comment_code) = ?
      LIMIT 1
    `)
    .get(camp.id, commentCode) as { id: string; publisher_user_id: string; public_name: string } | undefined;

  if (!reservation) {
    res.status(404).json({ error: `Aucun créateur trouvé avec le code « ${commentCode} » sur cette campagne.` });
    return;
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE reservations
    SET tiktok_comment_leads = COALESCE(tiktok_comment_leads, 0) + 1, updated_at = ?
    WHERE id = ?
  `).run(now, reservation.id);

  const updated = db
    .prepare('SELECT tiktok_comment_leads FROM reservations WHERE id = ?')
    .get(reservation.id) as { tiktok_comment_leads: number };

  sendNotification({
    userId: reservation.publisher_user_id,
    title: 'Client attribué via votre code commentaire TikTok',
    body: `L’annonceur de « ${camp.title} » vient de confirmer un contact/client grâce à votre code ${commentCode}.`,
    channel: 'in_app',
  });

  schedulePostgresTablesSync(['reservations', 'notifications'], 200);
  res.json({
    ok: true,
    reservationId: reservation.id,
    publisherName: reservation.public_name,
    commentCode,
    tiktokCommentLeads: updated.tiktok_comment_leads,
  });
});

// List AI Studio visual/video creations linked to a campaign (never standalone audio; enforces 1-time post-publication download)
campaignsRouter.get('/:campaignId/studio-media', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      `camp_studio_${req.params.campaignId}`,
      ['campaigns', 'ai_studio_assets', 'reservations', 'worth_proofs'],
      5_000
    );
    const db = getDb();
    const camp = db
      .prepare('SELECT id, advertiser_user_id, title, status, moderation_status, creative_json, variants_json FROM campaigns WHERE id = ?')
      .get(req.params.campaignId) as
      | {
          id: string;
          advertiser_user_id: string;
          title: string;
          status: string;
          moderation_status: string;
          creative_json: string;
          variants_json: string;
        }
      | undefined;

    if (!camp) {
      res.status(404).json({ error: 'Campagne introuvable.' });
      return;
    }

    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    if (camp.advertiser_user_id !== req.user!.id && !isAdmin) {
      res.status(403).json({ error: 'Accès interdit aux médias de cette campagne.' });
      return;
    }

    const mediaIds = new Set<string>();
    const studioIds = new Set<string>();
    const scanText = `${camp.creative_json || ''} ${camp.variants_json || ''}`;
    const urlRegex = /\/api\/v1\/campaigns\/media\/asset\/([a-zA-Z0-9-]+)/g;
    let m: RegExpExecArray | null;
    while ((m = urlRegex.exec(scanText)) !== null) {
      if (m[1]) mediaIds.add(m[1]);
    }
    try {
      const parsedCreative = JSON.parse(camp.creative_json || '{}');
      if (Array.isArray(parsedCreative.studioAssetIds)) {
        for (const sid of parsedCreative.studioAssetIds) {
          if (typeof sid === 'string' && sid.trim()) studioIds.add(sid.trim());
        }
      }
    } catch (parseErr) {
      console.error('[WhatsAds Media] creative_json invalide (studio assets):', parseErr instanceof Error ? parseErr.message : parseErr);
    }

    const allOwnerAssets = db
      .prepare(
        `SELECT id, user_id, campaign_id, draft_id, asset_kind, title, mode, aspect_ratio, mime_type, width, height, duration_sec, size_bytes, status, unlocked_media_asset_id, linked_audio_asset_id, thumbnail_preview_base64, expires_at, storage_purged, download_count, download_consumed, last_downloaded_at, metadata_json, created_at
         FROM ai_studio_assets
         WHERE user_id = ? AND status != 'archived'
         ORDER BY created_at DESC LIMIT 100`
      )
      .all(camp.advertiser_user_id) as Array<{
      id: string;
      user_id: string;
      campaign_id: string | null;
      draft_id: string | null;
      asset_kind: string;
      title: string;
      mode: string;
      aspect_ratio: string;
      mime_type: string;
      width: number | null;
      height: number | null;
      duration_sec: number | null;
      size_bytes: number;
      status: string;
      unlocked_media_asset_id: string | null;
      linked_audio_asset_id: string | null;
      thumbnail_preview_base64: string | null;
      expires_at: string | null;
      storage_purged: number;
      download_count: number;
      download_consumed: number;
      last_downloaded_at: string | null;
      metadata_json: string;
      created_at: string;
    }>;

    const matched = allOwnerAssets.filter(
      (a) =>
        a.campaign_id === camp.id ||
        studioIds.has(a.id) ||
        (a.unlocked_media_asset_id && mediaIds.has(a.unlocked_media_asset_id))
    );

    const downloadableAssets = matched
      .filter((a) => a.asset_kind === 'image' || a.asset_kind === 'video')
      .map((a) => {
        let meta: Record<string, unknown> = {};
        try {
          meta = JSON.parse(a.metadata_json || '{}');
        } catch (metaErr) {
          console.error('[WhatsAds Media] metadata_json invalide (studio asset):', metaErr instanceof Error ? metaErr.message : metaErr);
        }
        const downloadStatus = getAiStudioAssetDownloadEligibility({
          ...a,
          campaign_id: camp.id,
        });
        return {
          id: a.id,
          assetKind: a.asset_kind as 'image' | 'video',
          title: a.title,
          mode: a.mode,
          aspectRatio: a.aspect_ratio,
          width: a.width,
          height: a.height,
          durationSec: a.duration_sec,
          sizeBytes: Number(a.size_bytes || 0),
          previewUrl: `/api/v1/ai-studio/preview/${a.id}`,
          thumbnailPreviewDataUrl: a.thumbnail_preview_base64 ? `data:image/jpeg;base64,${a.thumbnail_preview_base64}` : null,
          audioMixedTitle: typeof meta.audioTitle === 'string' ? meta.audioTitle : null,
          storagePurged: Boolean(a.storage_purged),
          downloadStatus,
          createdAt: a.created_at,
        };
      });

    const hasAudioAssetLinked =
      matched.some((a) => a.asset_kind === 'audio' || Boolean(a.linked_audio_asset_id)) ||
      downloadableAssets.some((a) => Boolean(a.audioMixedTitle));

    res.json({
      campaignId: camp.id,
      campaignTitle: camp.title,
      campaignStatus: camp.status,
      moderationStatus: camp.moderation_status,
      hasAudioAssetLinked,
      audioPolicyNote:
        'Le son seul n’est jamais téléchargeable. Votre piste audio est déjà mixée dans la vidéo (Vidéo + Son) téléchargeable 1 fois après publication.',
      assets: downloadableAssets,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement coffre médias.' });
  }
});

// Read Express Checkout product config for live post-launch editing (advertiser & agency)
campaignsRouter.get('/:id/express-product', authenticateSession, (req: AuthRequest, res) => {
  try {
    const db = getDb();
    const camp = db
      .prepare('SELECT id, advertiser_user_id, client_id, organization_id, title, currency, country_code, creative_json FROM campaigns WHERE id = ?')
      .get(String(req.params.id)) as
      | {
          id: string;
          advertiser_user_id: string;
          client_id?: string | null;
          organization_id?: string | null;
          title: string;
          currency: string;
          country_code: string;
          creative_json: string;
        }
      | undefined;
    if (!camp) {
      res.status(404).json({ error: 'Campagne introuvable.' });
      return;
    }
    if (!canManageCampaign(db, req.user!, camp)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }
    res.json({
      campaignId: camp.id,
      title: camp.title,
      currency: camp.currency || 'XOF',
      creativeJson: camp.creative_json || '{}',
      clientId: camp.client_id || null,
    });
  } catch {
    res.status(500).json({ error: 'Impossible de charger le produit express.' });
  }
});

// Live update Express Checkout product config (stock, price, autoDisableStockOnZero, bundles, payments) without recreating campaign
campaignsRouter.patch('/:id/express-product', authenticateSession, (req: AuthRequest, res) => {
  try {
    const db = getDb();
    const camp = db
      .prepare('SELECT id, advertiser_user_id, client_id, organization_id, title, currency, country_code, creative_json FROM campaigns WHERE id = ?')
      .get(String(req.params.id)) as
      | {
          id: string;
          advertiser_user_id: string;
          client_id?: string | null;
          organization_id?: string | null;
          title: string;
          currency: string;
          country_code: string;
          creative_json: string;
        }
      | undefined;
    if (!camp) {
      res.status(404).json({ error: 'Campagne introuvable.' });
      return;
    }
    if (!canManageCampaign(db, req.user!, camp)) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }

    let creative: CreativeData;
    try {
      creative = JSON.parse(camp.creative_json || '{}') as CreativeData;
    } catch {
      creative = {} as CreativeData;
    }

    const sanitized = sanitizeExpressCheckoutConfig(req.body?.expressCheckout ?? req.body, camp.currency || 'XOF');
    if (!sanitized) {
      res.status(400).json({ error: 'Informations produit invalides.' });
      return;
    }

    if (sanitized.enabled && sanitized.mode !== 'external_link') {
      const synced = syncCampaignExpressProduct({
        campaignId: camp.id,
        advertiserUserId: camp.advertiser_user_id,
        express: sanitized,
        brandName: typeof creative.brandName === 'string' ? creative.brandName : undefined,
        fallbackTitle: camp.title,
        fallbackImageUrl: typeof creative.mediaUrl === 'string' ? creative.mediaUrl : undefined,
        currency: camp.currency || 'XOF',
        countryCode: camp.country_code || 'BJ',
        clientId: camp.client_id || null,
        organizationId: camp.organization_id || null,
      });
      sanitized.linkedBusinessId = synced.businessId;
      sanitized.linkedProductId = synced.productId;
    }

    creative.expressCheckout = sanitized;
    const now = new Date().toISOString();
    db.prepare('UPDATE campaigns SET creative_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(creative),
      now,
      camp.id
    );

    // Keep tracking_links.destination_url aligned when Express destination changes
    let nextDestUrl: string | null = null;
    if (sanitized.enabled) {
      if (sanitized.externalBuyUrl) {
        try {
          const parsedBuy = new URL(sanitized.externalBuyUrl);
          if (parsedBuy.protocol === 'http:' || parsedBuy.protocol === 'https:') {
            nextDestUrl = parsedBuy.toString();
          }
        } catch {
          nextDestUrl = null;
        }
      } else if (sanitized.whatsappNumber) {
        const digits = sanitized.whatsappNumber.replace(/[^\d]/g, '');
        if (digits.length >= 6) nextDestUrl = `https://wa.me/${digits}`;
      }
    }
    const tablesToSync = ['campaigns', 'businesses', 'business_products'];
    if (nextDestUrl) {
      db.prepare('UPDATE tracking_links SET destination_url = ? WHERE campaign_id = ?').run(nextDestUrl, camp.id);
      tablesToSync.push('tracking_links');
    }
    schedulePostgresTablesSync(tablesToSync, 500);

    res.json({ ok: true, expressCheckout: sanitized });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Mise à jour produit express impossible.' });
  }
});


