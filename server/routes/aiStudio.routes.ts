import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import express, { Router } from 'express';
import { getDb, withTransaction } from '../db/client.ts';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
} from '../db/supabaseCache.service.ts';
import { deleteRemotePostgresRow, schedulePostgresTablesSync } from '../db/sync.service.ts';
import {
  ADMIN_ROLES,
  authenticateSession,
  requireRoles,
  type AuthRequest,
} from '../modules/identity/auth.middleware.ts';
import { logAudit } from '../modules/audit/audit.service.ts';
import {
  deleteFromCloudflareR2,
  fetchFromCloudflareR2,
  uploadBufferToCloudflareR2,
} from '../modules/media/cloudflare.service.ts';
import { optimizeMediaBufferBeforeCloudflare } from '../modules/media/mediaOptimizer.service.ts';
import {
  assertCanAffordCombinedStudioCost,
  assertCanAffordCutoutZeroLoss,
  assertCanAffordPromptRewriteAi,
  assertCanAffordVoiceoverTts,
  assertExternalAiPreviewAllowance,
  assertStudioFeatureQuotaAvailable,
  assertValidStudioCampaignBinding,
  computePureAiVideoCreditCost,
  type StudioVideoResolution,
  computeUnlockCreditCost,
  consumeComposedVideoBillingAtomic,
  consumeCutoutZeroLossCredits,
  consumePromptRewriteAiCredits,
  consumeStudioUnlockBalance,
  consumeVoiceoverTtsCredits,
  ensureAiStudioWallet,
  getAiStudioAdminConfig,
  getAiStudioAssetDownloadEligibility,
  getFullStudioWalletStatus,
  getProviderHealthStatus,
  getStudioPricingCatalogForCurrency,
  purchaseAiStudioWithWallet,
  purgeExpiredAiStudioMediaFiles,
  refundComposedVideoBilling,
  resolveVisualBillingMode,
  setAiStudioAutoRenew,
  StudioInsufficientWalletError,
  updateAiStudioAdminConfig,
  type AiStudioMode,
  type AiStudioPlanId,
} from '../modules/ai-studio/studioConfigAndBilling.service.ts';
import {
  analyzeCampaignObjectiveForMotion,
  compose25DCommercialVideo,
  composeMultiSceneStoryboardVideo,
  ensureSeededOfficialAudioTracks,
  generateMusicTrackWithLyria,
  generatePureAiVideoWithWan21,
  generateStoryboardVariantScenes,
  generateStudioVisualAsset,
  generateVoiceoverWithGeminiTts,
  generateWatermarkedPreviewVideo,
  hasCachedPromptRewrite,
  remixStudioVideoAudioAndOverlay,
  removeBackgroundPreviewBuffer,
  rewriteStudioPromptWithAi,
  synthesizeStudioAudioBuffer,
  transcodeUploadedAudioToMp3,
  transcodeUploadedVoiceoverToMp3,
  tryGenerateFluxBackdropBuffer,
  type StudioAspectRatio,
  type StudioAudioMood,
  type StudioBackdropStyle,
  type StudioVertical,
} from '../modules/ai-studio/studioMediaEngine.service.ts';
import {
  deleteCustomBackdropAsset,
  listCustomBackdrops,
  prepareCustomBackdropPreview,
  resolveCustomBackdropBuffer,
  sanitizeSceneMetaInput,
  saveCustomBackdropAsset,
  type CustomBackdropCategory,
} from '../modules/ai-studio/studioCustomBackdrops.service.ts';
import {
  decomposeRasterFourPass,
  decomposeSvgBufferLocal,
  decomposeVectorAiOrEpsBuffer,
} from '../modules/ai-studio/localAssetDecomposer.service.ts';
import {
  sanitizeStudioEditableLayers,
  sanitizeStudioSceneColorSettings,
} from '../../src/types/studioLayers.ts';
import type { StudioColorOverrides } from '../modules/ai-studio/studioBackdropRenderer.service.ts';
import {
  AUDIO_MOOD_METADATA,
  getAudioCatalogCount,
  getAudioCatalogTrackTypeCounts,
  getCatalogTrackById,
  searchAudioCatalog,
  type AudioTrackType,
} from '../modules/ai-studio/studioAudioCatalog.service.ts';
import {
  createAdminStudioTemplate,
  deleteAdminStudioTemplate,
  getStudioTemplateById,
  getStudioTemplatesSummary,
  listAdminCustomTemplates,
  mutateAndPublishCommunityTemplate,
  searchStudioTemplates,
  type CatalogLayoutStyle,
  type StudioMotionPreset,
  type StudioTransitionStyle,
  type TemplateCategory,
  type TemplateEventType,
} from '../modules/ai-studio/studioTemplates.service.ts';
import {
  SUPPORTED_CURRENCY_CODES,
  formatSmartCurrencyAmount,
  normalizeCurrencyCode,
} from '../modules/finance/currencyPricing.service.ts';
import { getUserPrimaryCurrency } from '../modules/finance/ledger.service.ts';
import { formatStudioPriceLabel } from '../../src/lib/formatters.ts';
import {
  clampStudioLayerPositions,
  clampStudioTextStyle,
  clampVideoEditorTransform,
  DEFAULT_PRO_MOTION_CONFIG,
  MOTION_ATMOSPHERE_EFFECTS,
  MOTION_IN_EFFECTS,
  MOTION_LOOP_EFFECTS,
  MOTION_OUT_EFFECTS,
  MOTION_TEXT_EFFECTS,
  type StudioProMotionConfig,
} from '../../src/lib/studioMotionCatalog.ts';
import {
  detectVideoCutSegments,
  probeEditorVideoSource,
  renderProEditedVideo,
  resolveSafeEditorSourcePaths,
  saveUploadedEditorSourceBuffer,
  type VideoColorGradeId,
  type VideoCutSegment,
} from '../modules/ai-studio/studioMotionRenderer.service.ts';
import {
  buildVideoBlueprintFromPrompt,
  VIDEO_BLUEPRINT_RECIPES,
  type BlueprintAspectRatio,
} from '../../src/lib/studioVideoBlueprint.ts';
import {
  normalizeStoryboardFitMode,
  normalizeStoryboardMotionPreset,
  normalizeStoryboardQuality,
  normalizeStoryboardTransition,
  renderMultiClipStoryboardVideo,
  saveUploadedStoryboardImageBuffer,
  type StoryboardClipInput,
} from '../modules/ai-studio/studioStoryboardRenderer.service.ts';
import {
  FLUX_BLUEPRINT_MODEL_PRESETS,
  generateAiVideoBlueprintWithFlux,
  isFluxBlueprintConfigured,
  resolveFluxBlueprintCreditCost,
} from '../modules/ai-studio/studioBlueprintAi.service.ts';
import {
  normalizeCaptionPosition,
  normalizeCaptionStyle,
  sanitizeCaptionCues,
} from '../../src/lib/studioCaptions.ts';
import {
  buildExportPackPlan,
  type StudioExportAspectRatio,
} from '../../src/lib/studioExportPack.ts';

export const aiStudioRouter = Router();

const VALID_MOTION_IN_SET = new Set<string>(MOTION_IN_EFFECTS.map((m) => m.id));
const VALID_MOTION_LOOP_SET = new Set<string>(MOTION_LOOP_EFFECTS.map((m) => m.id));
const VALID_MOTION_ATMO_SET = new Set<string>(MOTION_ATMOSPHERE_EFFECTS.map((m) => m.id));
const VALID_MOTION_TEXT_SET = new Set<string>(MOTION_TEXT_EFFECTS.map((m) => m.id));
const VALID_MOTION_OUT_SET = new Set<string>(MOTION_OUT_EFFECTS.map((m) => m.id));
const VALID_VIDEO_GRADES = new Set<string>([
  'none',
  'cinema_warm',
  'vivid_punch',
  'bw_noir',
  'luxury_gold',
  'fresh_teal',
]);

function sanitizeStudioProMotionConfig(raw: unknown): StudioProMotionConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  return {
    motionIn: (VALID_MOTION_IN_SET.has(String(obj.motionIn || ''))
      ? String(obj.motionIn)
      : DEFAULT_PRO_MOTION_CONFIG.motionIn) as StudioProMotionConfig['motionIn'],
    motionLoop: (VALID_MOTION_LOOP_SET.has(String(obj.motionLoop || ''))
      ? String(obj.motionLoop)
      : DEFAULT_PRO_MOTION_CONFIG.motionLoop) as StudioProMotionConfig['motionLoop'],
    atmosphere: (VALID_MOTION_ATMO_SET.has(String(obj.atmosphere || ''))
      ? String(obj.atmosphere)
      : DEFAULT_PRO_MOTION_CONFIG.atmosphere) as StudioProMotionConfig['atmosphere'],
    motionText: (VALID_MOTION_TEXT_SET.has(String(obj.motionText || ''))
      ? String(obj.motionText)
      : DEFAULT_PRO_MOTION_CONFIG.motionText) as StudioProMotionConfig['motionText'],
    motionOut: (VALID_MOTION_OUT_SET.has(String(obj.motionOut || ''))
      ? String(obj.motionOut)
      : DEFAULT_PRO_MOTION_CONFIG.motionOut) as StudioProMotionConfig['motionOut'],
    cameraSpeed: Math.max(0.6, Math.min(1.8, Number(obj.cameraSpeed ?? 1) || 1)),
    turbulenceIntensity: Math.max(0, Math.min(100, Math.round(Number(obj.turbulenceIntensity ?? 25) || 0))),
    recipeId: typeof obj.recipeId === 'string' ? obj.recipeId.slice(0, 48) : undefined,
  };
}

const ALLOWED_VISUAL_MODES = new Set([
  'prompt',
  'prompt_local',
  'enhance',
  'enhance_ai',
  'bg_replace_local',
  'bg_replace',
  'studio_shot_local',
  'studio_shot',
  'mannequin',
  'mannequin_local',
  'catalog',
  'catalog_ai',
]);

const ALLOWED_AUDIO_MOODS = new Set<StudioAudioMood>(
  Object.keys(AUDIO_MOOD_METADATA) as StudioAudioMood[]
);

function mapStudioErrorStatus(err: unknown): number {
  const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
  if (
    msg.includes('crédit') ||
    msg.includes('solde') ||
    msg.includes('insufficient') ||
    msg.includes('essai') ||
    msg.includes('aperçus')
  ) {
    return 402;
  }
  if (msg.includes('limite') || msg.includes('plafond')) {
    return 429;
  }
  if (msg.includes('désactiv') || msg.includes('suspendu') || msg.includes('interdit')) {
    return 403;
  }
  return 400;
}

function sendBufferWithRange(
  req: AuthRequest,
  res: {
    status: (code: number) => {
      end: () => void;
      send: (body?: Buffer) => void;
    };
    setHeader: (name: string, value: string) => void;
    send: (body?: Buffer) => void;
  },
  buffer: Buffer,
  mimeType: string,
  cacheControl: string
): void {
  const total = buffer.byteLength;
  res.setHeader('Content-Type', mimeType);
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Disposition', 'inline');
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('X-Content-Type-Options', 'nosniff');

  const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range.trim() : '';
  if (!rangeHeader) {
    res.setHeader('Content-Length', String(total));
    res.send(buffer);
    return;
  }

  const match = /^bytes=(\d*)-(\d*)$/i.exec(rangeHeader);
  if (!match || total === 0) {
    res.setHeader('Content-Range', `bytes */${total}`);
    res.status(416).end();
    return;
  }
  const [, rawStart, rawEnd] = match;
  let start = rawStart ? Number.parseInt(rawStart, 10) : 0;
  let end = rawEnd ? Number.parseInt(rawEnd, 10) : total - 1;
  if (!rawStart && rawEnd) {
    const suffixLen = Number.parseInt(rawEnd, 10);
    if (!Number.isFinite(suffixLen) || suffixLen <= 0) {
      res.setHeader('Content-Range', `bytes */${total}`);
      res.status(416).end();
      return;
    }
    start = Math.max(0, total - suffixLen);
    end = total - 1;
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= total || end < start) {
    res.setHeader('Content-Range', `bytes */${total}`);
    res.status(416).end();
    return;
  }
  end = Math.min(end, total - 1);
  const chunk = buffer.subarray(start, end + 1);
  res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
  res.setHeader('Content-Length', String(chunk.byteLength));
  res.status(206).send(chunk);
}

// 1. User Studio Wallet, Free Trial, Credits & Multi-Currency Pricing
aiStudioRouter.get('/wallet', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      `ai_wallet_${req.user!.id}`,
      ['ai_studio_wallets', 'ai_studio_transactions', 'wallets'],
      10_000
    );
    const currency = typeof req.query.currency === 'string' ? req.query.currency : undefined;
    const status = getFullStudioWalletStatus(req.user!.id, currency);
    res.json(status);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement AI Studio.' });
  }
});

// 1b. Campaign & Draft Bindings Required for Every AI Studio Action
aiStudioRouter.get('/campaign-bindings', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      `ai_bindings_${req.user!.id}`,
      ['campaign_drafts', 'campaigns', 'reservations'],
      10_000
    );
    const db = getDb();
    const drafts = db
      .prepare(
        `SELECT id, mode, current_step, payload_json, updated_at
         FROM campaign_drafts
         WHERE user_id = ?
         ORDER BY updated_at DESC
         LIMIT 25`
      )
      .all(req.user!.id) as Array<{
      id: string;
      mode: string;
      current_step: number;
      payload_json: string;
      updated_at: string;
    }>;

    const campaigns = db
      .prepare(
        `SELECT id, title, channel_type, status, moderation_status, created_at
         FROM campaigns
         WHERE advertiser_user_id = ?
         ORDER BY created_at DESC
         LIMIT 30`
      )
      .all(req.user!.id) as Array<{
      id: string;
      title: string;
      channel_type: string;
      status: string;
      moderation_status: string;
      created_at: string;
    }>;

    const countPubStmt = db.prepare(
      `SELECT COUNT(*) as cnt FROM reservations WHERE campaign_id = ? AND status IN ('published_declared', 'completed')`
    );

    res.json({
      drafts: drafts.map((d) => {
        let title = 'Brouillon de campagne';
        let channelType = 'whatsapp_status';
        let brandName = '';
        try {
          const parsed = JSON.parse(d.payload_json || '{}');
          if (parsed.title) title = String(parsed.title);
          else if (parsed.creative?.headline) title = String(parsed.creative.headline);
          if (parsed.channelType) channelType = String(parsed.channelType);
          if (parsed.brandName) brandName = String(parsed.brandName);
        } catch {}
        return {
          id: d.id,
          title,
          channelType,
          brandName,
          mode: d.mode,
          currentStep: Number(d.current_step || 1),
          updatedAt: d.updated_at,
        };
      }),
      campaigns: campaigns.map((c) => {
        const pub = countPubStmt.get(c.id) as { cnt: number } | undefined;
        return {
          id: c.id,
          title: c.title,
          channelType: c.channel_type,
          status: c.status,
          moderationStatus: c.moderation_status,
          publishedPostsCount: Number(pub?.cnt || 0),
          createdAt: c.created_at,
        };
      }),
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement des campagnes liées.' });
  }
});

// 1c. Create a Campaign Draft Directly Inside AI Studio so Free/Paid Creation Prepares a Real Campaign
aiStudioRouter.post('/quick-draft', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const db = getDb();
    const body = req.body ?? {};
    const title = String(body.title || 'Brouillon Campagne Studio').trim().slice(0, 90) || 'Brouillon Campagne Studio';
    const channelType = String(body.channelType || 'whatsapp_status').slice(0, 40);
    const objective = String(body.objective || 'sales').slice(0, 40);
    const countryCode = String(body.countryCode || req.user!.countryCode || 'BJ').slice(0, 6);
    const draftId = randomUUID();
    const now = new Date().toISOString();

    const payload = {
      draftId,
      title,
      channelType,
      objective,
      countryCode,
      createdFrom: 'ai_studio',
      creative: {
        headline: title,
      },
    };

    db.prepare(`
      INSERT INTO campaign_drafts (id, user_id, mode, current_step, payload_json, updated_at)
      VALUES (?, ?, 'assisted', 1, ?, ?)
    `).run(draftId, req.user!.id, JSON.stringify(payload), now);

    schedulePostgresTablesSync(['campaign_drafts'], 250);

    res.status(201).json({
      draft: {
        id: draftId,
        title,
        channelType,
        objective,
        countryCode,
        updatedAt: now,
      },
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de créer le brouillon de campagne.' });
  }
});

// 2. Purchase Credit Pack or Monthly Plan via WhatsAds Wallet (Double-Entry)
aiStudioRouter.post('/purchase', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const { purchaseType, code, currency } = req.body ?? {};
    if (purchaseType !== 'pack' && purchaseType !== 'plan') {
      res.status(400).json({ error: 'Type d’achat invalide (pack ou plan attendu).' });
      return;
    }
    const result = purchaseAiStudioWithWallet({
      userId: req.user!.id,
      purchaseType,
      code: String(code || '').trim(),
      currency: typeof currency === 'string' ? currency : undefined,
    });
    const status = getFullStudioWalletStatus(req.user!.id, result.currency);
    res.json({ ...result, status });
  } catch (err: unknown) {
    if (err instanceof StudioInsufficientWalletError) {
      res.status(402).json({
        error: err.message,
        code: err.code,
        requiredAmountMinor: err.requiredAmountMinor,
        availableMinor: err.availableMinor,
        deficitMinor: err.deficitMinor,
        gatewayMinMinor: err.gatewayMinMinor,
        suggestedDepositMinor: err.suggestedDepositMinor,
        currency: err.currency,
      });
      return;
    }
    res.status(400).json({ error: err instanceof Error ? err.message : 'Achat AI Studio impossible.' });
  }
});

// 2b. Toggle Subscription Auto-Renewal
aiStudioRouter.post('/subscription/auto-renew', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const autoRenew = Boolean(req.body?.autoRenew);
    const result = setAiStudioAutoRenew(req.user!.id, autoRenew);
    const status = getFullStudioWalletStatus(req.user!.id);
    res.json({ ok: true, autoRenew: result.autoRenew, status });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Modification impossible.' });
  }
});

// 3. Official 640+ Royalty-Free Audio Catalog (Musique & Instru) + User Custom Audio Library
aiStudioRouter.get('/audio-library', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'ai_audio_lib',
      ['ai_studio_audio_tracks', 'ai_studio_assets'],
      15_000
    );
    const db = getDb();
    const mood = typeof req.query.mood === 'string' ? req.query.mood : 'all';
    const trackTypeParam = typeof req.query.trackType === 'string' ? req.query.trackType : 'all';
    const sector = typeof req.query.sector === 'string' ? req.query.sector : '';
    const q = typeof req.query.q === 'string' ? req.query.q : '';
    const durationSec = req.query.durationSec ? Number(req.query.durationSec) : 0;
    const page = req.query.page ? Number(req.query.page) : 1;
    const limit = req.query.limit ? Number(req.query.limit) : 24;

    const catalogPage = searchAudioCatalog({
      trackType: trackTypeParam,
      mood,
      sector,
      q,
      durationSec,
      page,
      limit,
    });

    // Include custom admin/Lyria/MP3 tracks stored in DB + R2 not in the deterministic catalog
    const customOfficialRows = db
      .prepare(
        `SELECT id, title, COALESCE(track_type, 'musique') as track_type, mood, COALESCE(genre, '') as genre,
                COALESCE(sector_tags_json, '[]') as sector_tags_json, COALESCE(source_engine, 'polyphonic_studio') as source_engine,
                bpm, duration_sec, mime_type, audio_url, is_official, created_at
         FROM ai_studio_audio_tracks
         WHERE active = 1 AND id NOT LIKE 'wa_cat_%' AND id NOT IN ('wa_track_afrobeats','wa_track_promo','wa_track_luxury','wa_track_street','wa_track_electro','wa_track_corp')
         ORDER BY created_at DESC`
      )
      .all() as Array<{
      id: string;
      title: string;
      track_type: string;
      mood: string;
      genre: string;
      sector_tags_json: string;
      source_engine: string;
      bpm: number;
      duration_sec: number;
      mime_type: string;
      audio_url: string;
      is_official: number;
      created_at: string;
    }>;

    const qLower = q.trim().toLowerCase();
    const filteredCustom = customOfficialRows.filter((t) => {
      if (trackTypeParam === 'musique' && t.track_type !== 'musique') return false;
      if (trackTypeParam === 'instru' && t.track_type !== 'instru') return false;
      if (mood && mood !== 'all' && t.mood !== mood) return false;
      if (qLower && !`${t.title} ${t.genre} ${t.mood}`.toLowerCase().includes(qLower)) return false;
      return true;
    });

    const userAudios = db
      .prepare(
        `SELECT id, title, mode, duration_sec, mime_type, status, unlocked_url, metadata_json, created_at
         FROM ai_studio_assets
         WHERE user_id = ? AND asset_kind = 'audio' AND status IN ('unlocked', 'preview_locked') AND COALESCE(storage_purged, 0) = 0
         ORDER BY created_at DESC
         LIMIT 25`
      )
      .all(req.user!.id) as Array<{
      id: string;
      title: string;
      mode: string;
      duration_sec: number | null;
      mime_type: string;
      status: string;
      unlocked_url: string | null;
      metadata_json: string;
      created_at: string;
    }>;

    const mappedCustom =
      page === 1
        ? filteredCustom.map((t) => {
            let parsedSectors: string[] = [];
            try {
              parsedSectors = JSON.parse(t.sector_tags_json || '[]');
            } catch {}
            return {
              id: t.id,
              title: t.title,
              trackType: (t.track_type === 'instru' ? 'instru' : 'musique') as AudioTrackType,
              mood: t.mood,
              categoryLabel: t.source_engine === 'lyria_ai' ? 'Lyria AI' : t.source_engine === 'admin_upload' ? 'Import Studio MP3' : 'Piste Admin',
              genre: t.genre || (t.track_type === 'instru' ? 'Instru Studio' : 'Musique Studio'),
              sectorTags: parsedSectors,
              sourceEngine: t.source_engine,
              bpm: Number(t.bpm || 116),
              durationSec: Number(t.duration_sec || 15),
              tags: ['officiel', t.track_type, t.mood],
              estimatedKb: Math.round((t.duration_sec || 15) * 16),
              mimeType: t.mime_type,
              audioUrl: `/api/v1/ai-studio/audio/${t.id}/stream`,
              isOfficial: true,
              createdAt: t.created_at,
            };
          })
        : [];

    const catalogCounts = getAudioCatalogTrackTypeCounts();
    const customMusique = customOfficialRows.filter((t) => t.track_type !== 'instru').length;
    const customInstru = customOfficialRows.filter((t) => t.track_type === 'instru').length;

    res.json({
      officialTracks: [
        ...mappedCustom,
        ...catalogPage.tracks.map((t) => ({
          id: t.id,
          title: t.title,
          trackType: t.trackType,
          mood: t.mood,
          categoryLabel: t.categoryLabel,
          genre: t.genre,
          sectorTags: t.sectorTags,
          sourceEngine: t.sourceEngine,
          bpm: t.bpm,
          durationSec: t.durationSec,
          tags: t.tags,
          estimatedKb: t.estimatedKb,
          mimeType: 'audio/mpeg',
          audioUrl: t.audioUrl,
          isOfficial: true,
        })),
      ],
      totalOfficial: catalogPage.total + filteredCustom.length,
      catalogCount: getAudioCatalogCount() + customOfficialRows.length,
      counts: {
        all: catalogCounts.all + customOfficialRows.length,
        musique: catalogCounts.musique + customMusique,
        instru: catalogCounts.instru + customInstru,
      },
      page: catalogPage.page,
      totalPages: catalogPage.totalPages,
      categories: catalogPage.categories,
      userTracks: userAudios.map((u) => {
        let trackType: AudioTrackType | 'voiceover' = 'musique';
        try {
          const parsed = JSON.parse(u.metadata_json || '{}');
          if (parsed.trackType === 'voiceover' || u.mode === 'voiceover_tts' || u.mode === 'voiceover_mic') {
            trackType = 'voiceover';
          } else if (parsed.trackType === 'instru') {
            trackType = 'instru';
          }
        } catch {
          if (u.mode === 'voiceover_tts' || u.mode === 'voiceover_mic') trackType = 'voiceover';
        }
        return {
          id: u.id,
          title: u.title,
          trackType,
          status: u.status,
          durationSec: Number(u.duration_sec || 15),
          mimeType: u.mime_type,
          audioUrl: `/api/v1/ai-studio/audio/${u.id}/stream`,
          downloadable: false,
          createdAt: u.created_at,
        };
      }),
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur bibliothèque audio.' });
  }
});

// Stream official or catalog track inline only (standalone audio download is strictly forbidden)
aiStudioRouter.get('/audio/:trackId/stream', authenticateSession, async (req: AuthRequest, res) => {
  try {
    if (req.query.download || req.query.attachment) {
      res.status(403).json({
        error:
          'Le téléchargement d’une piste audio seule est interdit. Associez le son à votre vidéo publicitaire : le fichier vidéo+son mixé sera téléchargeable après publication.',
      });
      return;
    }

    const trackId = req.params.trackId;
    const db = getDb();

    // Check if trackId belongs to a user-synthesized audio asset (authenticated inline playback only)
    const userAudioAsset = db
      .prepare(
        `SELECT id, user_id, mime_type, storage_purged, preview_data_base64, clean_data_base64, r2_preview_key, r2_clean_key, unlocked_media_asset_id
         FROM ai_studio_assets
         WHERE id = ? AND asset_kind = 'audio'`
      )
      .get(trackId) as
      | {
          id: string;
          user_id: string;
          mime_type: string;
          storage_purged: number;
          preview_data_base64: string | null;
          clean_data_base64: string | null;
          r2_preview_key: string | null;
          r2_clean_key: string | null;
          unlocked_media_asset_id: string | null;
        }
      | undefined;

    if (userAudioAsset) {
      if (userAudioAsset.user_id !== req.user!.id && !ADMIN_ROLES.includes(req.user!.role)) {
        res.status(403).json({ error: 'Accès interdit à cette piste audio.' });
        return;
      }
      if (userAudioAsset.storage_purged) {
        res.status(404).json({ error: 'Piste audio expirée.' });
        return;
      }

      let audioBuf: Buffer | null = null;
      let audioMime = userAudioAsset.mime_type || 'audio/mpeg';
      const rawB64 = userAudioAsset.clean_data_base64 || userAudioAsset.preview_data_base64;
      if (rawB64) {
        audioBuf = Buffer.from(rawB64, 'base64');
      } else if (userAudioAsset.r2_clean_key || userAudioAsset.r2_preview_key) {
        const remote = await fetchFromCloudflareR2((userAudioAsset.r2_clean_key || userAudioAsset.r2_preview_key)!);
        if (remote) {
          audioBuf = remote.buffer;
          audioMime = remote.contentType || audioMime;
        }
      } else if (userAudioAsset.unlocked_media_asset_id) {
        const ma = db
          .prepare('SELECT data_base64, mime_type, provider, public_id FROM media_assets WHERE id = ?')
          .get(userAudioAsset.unlocked_media_asset_id) as
          | { data_base64: string | null; mime_type: string; provider: string; public_id: string }
          | undefined;
        if (ma?.data_base64) {
          audioBuf = Buffer.from(ma.data_base64, 'base64');
          audioMime = ma.mime_type || audioMime;
        } else if (ma?.public_id) {
          const remote = await fetchFromCloudflareR2(ma.public_id, ma.provider);
          if (remote) {
            audioBuf = remote.buffer;
            audioMime = ma.mime_type || remote.contentType || audioMime;
          }
        }
      }

      if (!audioBuf) {
        res.status(404).json({ error: 'Flux audio introuvable.' });
        return;
      }

      sendBufferWithRange(req, res, audioBuf, audioMime, 'no-store, no-cache, must-revalidate, private');
      return;
    }

    let track = db
      .prepare('SELECT data_base64, mime_type, audio_url, r2_key, active FROM ai_studio_audio_tracks WHERE id = ?')
      .get(trackId) as
      | { data_base64: string | null; mime_type: string; audio_url: string | null; r2_key: string | null; active: number }
      | undefined;

    if (track && track.active === 1 && !track.data_base64) {
      const r2Custom = await fetchFromCloudflareR2(track.r2_key || `whatsads/studio-audio/${trackId}.mp3`);
      if (r2Custom) {
        sendBufferWithRange(req, res, r2Custom.buffer, track.mime_type || r2Custom.contentType || 'audio/mpeg', 'no-store, private');
        return;
      }
    }

    if (!track || !track.data_base64) {
      const catTrack = getCatalogTrackById(trackId);
      if (catTrack) {
        const synth = await synthesizeStudioAudioBuffer({
          mood: catTrack.mood,
          durationSec: catTrack.durationSec,
          bpm: catTrack.bpm,
          trackType: catTrack.trackType,
          recipe: catTrack.recipe,
        });
        const storageKey = track?.r2_key || `whatsads/studio-audio/${catTrack.id}.mp3`;
        const stored = await uploadBufferToCloudflareR2({
          key: storageKey,
          buffer: synth.buffer,
          contentType: synth.mimeType || 'audio/mpeg',
        });
        const now = new Date().toISOString();
        db.prepare(`
          INSERT INTO ai_studio_audio_tracks (
            id, title, track_type, mood, genre, sector_tags_json, source_engine, bpm, duration_sec, mime_type, audio_url, r2_key, data_base64, is_official, created_by, active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'polyphonic_studio', ?, ?, ?, ?, ?, NULL, 1, 'system', 1, ?)
          ON CONFLICT(id) DO UPDATE SET r2_key = excluded.r2_key, data_base64 = NULL, track_type = excluded.track_type
        `).run(
          catTrack.id,
          catTrack.title,
          catTrack.trackType,
          catTrack.mood,
          catTrack.genre,
          JSON.stringify(catTrack.sectorTags || []),
          synth.bpm,
          synth.durationSec,
          synth.mimeType,
          catTrack.audioUrl,
          storageKey,
          now
        );
        sendBufferWithRange(req, res, synth.buffer, synth.mimeType || 'audio/mpeg', 'no-store, private');
        return;
      }
    }

    if (!track || track.active !== 1 || !track.data_base64) {
      res.status(404).json({ error: 'Piste audio introuvable.' });
      return;
    }

    const buf = Buffer.from(track.data_base64, 'base64');
    sendBufferWithRange(req, res, buf, track.mime_type || 'audio/mpeg', 'no-store, private');
  } catch {
    res.status(500).json({ error: 'Erreur lecture audio.' });
  }
});

// 3b. Search 1040+ Global Product & Service Commercial Templates + Community Remixes
aiStudioRouter.get('/templates', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'ai_studio_templates_list',
      ['ai_studio_templates'],
      15_000
    );
    const result = searchStudioTemplates({
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      offerType: typeof req.query.offerType === 'string' ? req.query.offerType : undefined,
      eventType: typeof req.query.eventType === 'string' ? req.query.eventType : undefined,
      channel: typeof req.query.channel === 'string' ? req.query.channel : undefined,
      q: typeof req.query.q === 'string' ? req.query.q : undefined,
      onlyCommunity: req.query.onlyCommunity === '1',
      page: req.query.page ? Number(req.query.page) : 1,
      limit: req.query.limit ? Number(req.query.limit) : 18,
    });
    res.json(result);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement templates.' });
  }
});

// 3c. Dual Prompt Rewriter: Free Internal Engine vs Paid Admin-Configured AI Engine (Must be bound to a campaign/draft)
aiStudioRouter.post('/rewrite-prompt', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const body = req.body ?? {};
    const engine = body.engine === 'ai' ? 'ai' : 'internal';
    const userId = req.user!.id;
    const userRole = req.user!.role;

    try {
      assertValidStudioCampaignBinding({
        userId,
        userRole,
        campaignId: body.campaignId,
        draftId: body.draftId,
      });
    } catch (bindErr) {
      res.status(400).json({
        error: bindErr instanceof Error ? bindErr.message : 'Action liée à une campagne requise.',
        campaignBindingRequired: true,
      });
      return;
    }

    const rawPromptStr = String(body.prompt || '');
    const parsedVertical = (typeof body.vertical === 'string' ? body.vertical : 'general') as StudioVertical;
    const parsedChannelScope = typeof body.channelScope === 'string' ? body.channelScope : undefined;
    const parsedPriceTag = typeof body.priceTag === 'string' ? body.priceTag : undefined;
    const parsedMode = typeof body.mode === 'string' ? body.mode : undefined;
    const parsedLang = typeof body.language === 'string' ? body.language : 'fr';
    const parsedBrand = typeof body.brandName === 'string' ? body.brandName : undefined;

    if (engine === 'ai') {
      const cfg = getAiStudioAdminConfig();
      if (!cfg.enabled) {
        res.status(503).json({ error: 'AI Studio est temporairement en maintenance.' });
        return;
      }
      if (!cfg.allowGeminiCopyEnrichment) {
        res.status(403).json({
          error:
            'La réécriture de prompt par IA avancée est désactivée par l’administrateur. Utilisez l’Optimiseur Interne Gratuit.',
        });
        return;
      }
      try {
        assertStudioFeatureQuotaAvailable({
          userId,
          mode: 'prompt_rewrite_ai',
          userRole,
        });
      } catch (quotaErr) {
        const msg = quotaErr instanceof Error ? quotaErr.message : 'Accès réécriture IA refusé.';
        res.status(msg.includes('Limite') ? 429 : 403).json({ error: msg });
        return;
      }
      const isCached = hasCachedPromptRewrite({
        rawPrompt: rawPromptStr,
        brandName: parsedBrand,
        vertical: parsedVertical,
        channelScope: parsedChannelScope,
        priceTag: parsedPriceTag,
        mode: parsedMode,
        language: parsedLang,
      });
      if (!isCached) {
        try {
          assertCanAffordPromptRewriteAi({ userId, userRole });
        } catch (creditErr) {
          const msg = creditErr instanceof Error ? creditErr.message : 'Crédits insuffisants.';
          res.status(msg.includes('Limite') ? 429 : msg.includes('désactiv') || msg.includes('suspendu') ? 403 : 402).json({ error: msg });
          return;
        }
      }
    }

    const result = await rewriteStudioPromptWithAi({
      userId,
      rawPrompt: rawPromptStr,
      brandName: parsedBrand,
      vertical: parsedVertical,
      channelScope: parsedChannelScope,
      priceTag: parsedPriceTag,
      mode: parsedMode,
      language: parsedLang,
      engine,
    });

    let creditsSpent = 0;
    let remainingCredits: number | undefined;
    if (engine === 'ai' && result.providerUsed === 'gemini_flash_prompt_coach' && !result.cached) {
      const charge = consumePromptRewriteAiCredits({
        userId,
        userRole,
        referenceId: randomUUID(),
      });
      creditsSpent = charge.creditsSpent;
      remainingCredits = charge.remainingCredits;
    }

    res.json({
      ...result,
      creditsSpent,
      remainingCredits,
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur réécriture prompt.' });
  }
});

// 3d. Instant Background Removal & Guided Cutout Refinement for Photo Editor (Strictly bound to a campaign/draft)
aiStudioRouter.post('/remove-background', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const userId = req.user!.id;
    const userRole = req.user!.role;
    const body = req.body ?? {};
    try {
      assertValidStudioCampaignBinding({
        userId,
        userRole,
        campaignId: body.campaignId,
        draftId: body.draftId,
      });
    } catch (bindErr) {
      res.status(400).json({
        error: bindErr instanceof Error ? bindErr.message : 'Action liée à une campagne requise.',
        campaignBindingRequired: true,
      });
      return;
    }

    const raw = body.imageBase64;
    if (!raw || typeof raw !== 'string') {
      res.status(400).json({ error: 'Aucune image fournie pour le détourage.' });
      return;
    }

    const clientCutoutPrecomputed = Boolean(body.clientCutoutPrecomputed);
    const isRefinementStroke = Boolean(
      !clientCutoutPrecomputed &&
      typeof body.baseCutoutBase64 === 'string' &&
      body.baseCutoutBase64.trim().length > 0
    );
    try {
      assertCanAffordCutoutZeroLoss({
        userId,
        userRole,
        skipQuotaCheck: isRefinementStroke,
        isRefinementStroke,
      });
    } catch (quotaOrCreditErr) {
      const msg = quotaOrCreditErr instanceof Error ? quotaOrCreditErr.message : 'Accès détourage refusé.';
      const statusCode = msg.includes('Limite mensuelle') ? 429 : msg.includes('suspendue') ? 403 : 402;
      res.status(statusCode).json({ error: msg });
      return;
    }

    const focusBoxRaw = body.focusBox;
    const focusBox =
      focusBoxRaw &&
      typeof focusBoxRaw === 'object' &&
      Number.isFinite(Number(focusBoxRaw.x)) &&
      Number.isFinite(Number(focusBoxRaw.y)) &&
      Number.isFinite(Number(focusBoxRaw.w)) &&
      Number.isFinite(Number(focusBoxRaw.h))
        ? {
            x: Math.max(0, Math.min(1, Number(focusBoxRaw.x))),
            y: Math.max(0, Math.min(1, Number(focusBoxRaw.y))),
            w: Math.max(0.05, Math.min(1, Number(focusBoxRaw.w))),
            h: Math.max(0.05, Math.min(1, Number(focusBoxRaw.h))),
          }
        : null;

    const result = await removeBackgroundPreviewBuffer(raw, {
      focusBox,
      baseCutoutBase64: typeof body.baseCutoutBase64 === 'string' ? body.baseCutoutBase64 : undefined,
      protectMaskBase64: typeof body.protectMaskBase64 === 'string' ? body.protectMaskBase64 : undefined,
      eraseMaskBase64: typeof body.eraseMaskBase64 === 'string' ? body.eraseMaskBase64 : undefined,
      smartExpand: body.smartExpand !== false,
      edgeTightness: Number.isFinite(Number(body.edgeTightness)) ? Number(body.edgeTightness) : 0,
      decontaminateColors: body.decontaminateColors !== false,
    });

    // Deduct credits only when real AI ONNX/model segmentation succeeded (never bill on raw fallback)
    let creditsSpent = 0;
    let remainingCredits: number | undefined;
    if (result.aiSucceeded) {
      try {
        const charge = consumeCutoutZeroLossCredits({
          userId,
          userRole,
          referenceId: randomUUID(),
          isRefinementStroke,
        });
        creditsSpent = charge.creditsSpent;
        remainingCredits = charge.remainingCredits;
      } catch (chargeErr) {
        res.status(402).json({
          error: chargeErr instanceof Error ? chargeErr.message : 'Crédits insuffisants pour le détourage.',
        });
        return;
      }
    }

    res.json({
      ...result,
      creditsSpent,
      remainingCredits,
      cutoutFallback: !result.aiSucceeded,
    });
  } catch (err: unknown) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Impossible de détourer cette image.',
    });
  }
});

// 4. Generate Visual or Custom Audio Creation (Stores locked watermarked preview until validated/unlocked)
aiStudioRouter.post('/generate', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const cfg = getAiStudioAdminConfig();
    if (!cfg.enabled) {
      res.status(503).json({ error: 'AI Studio est temporairement en maintenance.' });
      return;
    }

    const userId = req.user!.id;
    const wallet = ensureAiStudioWallet(userId);
    const db = getDb();

    const startOfMonth = `${new Date().toISOString().slice(0, 7)}-01T00:00:00.000Z`;
    const monthJobs = db
      .prepare("SELECT COUNT(*) as cnt FROM ai_studio_jobs WHERE user_id = ? AND created_at >= ? AND status != 'failed'")
      .get(userId, startOfMonth) as { cnt: number };

    if (Number(monthJobs.cnt || 0) >= cfg.maxMonthlyGenerationsPerUser) {
      res.status(429).json({
        error: `Plafond mensuel de sécurité atteint (${cfg.maxMonthlyGenerationsPerUser} générations/mois).`,
      });
      return;
    }

    const body = req.body ?? {};
    let resolvedBinding: { resolvedCampaignId: string | null; resolvedDraftId: string | null };
    try {
      resolvedBinding = assertValidStudioCampaignBinding({
        userId,
        userRole: req.user!.role,
        campaignId: body.campaignId,
        draftId: body.draftId,
      });
    } catch (bindErr) {
      res.status(400).json({
        error: bindErr instanceof Error ? bindErr.message : 'Chaque création AI Studio doit être liée à une campagne ou un brouillon.',
        campaignBindingRequired: true,
      });
      return;
    }

    const rawMode = String(body.mode || 'prompt');
    const requestedRenderEngine =
      body.renderEngine === 'internal'
        ? 'internal'
        : body.renderEngine === 'ai'
        ? 'ai'
        : undefined;
    const effectiveBillingMode: AiStudioMode =
      rawMode === 'audio'
        ? 'audio'
        : resolveVisualBillingMode(rawMode, requestedRenderEngine, cfg.providerRoutingMode);

    const modeRule = cfg.usagePricing?.[effectiveBillingMode];
    if (modeRule && modeRule.enabled === false) {
      res.status(403).json({ error: `Le mode « ${modeRule.label} » est désactivé par l’administrateur.` });
      return;
    }
    try {
      assertStudioFeatureQuotaAvailable({
        userId,
        mode: effectiveBillingMode,
        userRole: req.user!.role,
      });
    } catch (quotaErr) {
      const msg = quotaErr instanceof Error ? quotaErr.message : 'Limite mensuelle atteinte pour cette fonctionnalité.';
      res.status(msg.includes('désactiv') || msg.includes('suspendu') ? 403 : 429).json({
        error: msg,
      });
      return;
    }

    const draftId = resolvedBinding.resolvedDraftId;
    const campaignId = resolvedBinding.resolvedCampaignId;
    const vertical = (typeof body.vertical === 'string' ? body.vertical : 'general') as StudioVertical;
    const aspectRatio = (
      body.aspectRatio === '1:1' || body.aspectRatio === '16:9' || body.aspectRatio === '4:5'
        ? body.aspectRatio
        : '9:16'
    ) as StudioAspectRatio;

    const now = new Date().toISOString();
    const jobId = randomUUID();
    const assetId = randomUUID();
    const retentionDays = Math.max(7, cfg.retentionDays || 30);
    const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString();

    // Audio synthesis flow (uses Admin usagePricing.audio — strictly inline preview & video-mixing only, NEVER standalone download)
    if (rawMode === 'audio') {
      const mood = ALLOWED_AUDIO_MOODS.has(body.mood) ? (body.mood as StudioAudioMood) : 'afrobeats_upbeat';
      const trackType: AudioTrackType = body.trackType === 'instru' ? 'instru' : 'musique';
      const durationSec = Math.max(8, Math.min(30, Math.round(Number(body.durationSec || 15))));
      const bpm = body.bpm ? Math.max(70, Math.min(165, Math.round(Number(body.bpm)))) : undefined;
      const trackTitle = String(
        body.title || `${trackType === 'instru' ? 'Instru' : 'Musique'} Studio ${mood.replace(/_/g, ' ')} (${durationSec}s)`
      ).slice(0, 80);

      const synth = await synthesizeStudioAudioBuffer({ mood, durationSec, bpm, trackType });
      const optimized = await optimizeMediaBufferBeforeCloudflare({
        buffer: synth.buffer,
        mimeType: synth.mimeType,
        resourceType: 'audio',
      });

      const unlockCost = computeUnlockCreditCost({
        mode: 'audio',
        assetKind: 'audio',
        planCode: wallet.planCode,
      });

      let unlockedMediaAssetId: string | null = null;
      let unlockedUrl: string | null = null;
      let status: 'preview_locked' | 'unlocked' = 'preview_locked';
      let r2TempAudioKey: string | null = null;
      let previewAudioB64: string | null = null;
      let cleanAudioB64: string | null = null;

      let uploadedR2Key: string | null = null;
      let uploadedProvider: string = 'backblaze_b2';
      let unlockedAudioMime = optimized.mimeType;

      if (unlockCost === 0) {
        const mediaId = randomUUID();
        const objectKey = `whatsads/ads/${userId}/${mediaId}_studio_audio.${optimized.extension}`;
        const r2 = await uploadBufferToCloudflareR2({
          key: objectKey,
          buffer: optimized.buffer,
          contentType: optimized.mimeType,
        });
        // Always proxy via protected backend endpoint — never expose raw storage URL for audio
        const proxyAudioUrl = `/api/v1/ai-studio/audio/${assetId}/stream`;
        unlockedUrl = proxyAudioUrl;
        uploadedProvider = r2.provider;
        if (r2.uploaded) uploadedR2Key = objectKey;
        unlockedMediaAssetId = mediaId;
        status = 'unlocked';
      } else {
        const tempKey = `whatsads/studio-temp/${userId}/${assetId}_audio.${optimized.extension}`;
        const r2Temp = await uploadBufferToCloudflareR2({
          key: tempKey,
          buffer: optimized.buffer,
          contentType: optimized.mimeType,
        });
        r2TempAudioKey = tempKey;
        if (r2Temp.uploaded) {
          uploadedR2Key = tempKey;
        }
      }

      try {
        withTransaction((txDb) => {
          if (unlockCost === 0 && unlockedMediaAssetId && uploadedR2Key !== r2TempAudioKey) {
            const mediaObjectKey = `whatsads/ads/${userId}/${unlockedMediaAssetId}_studio_audio.${optimized.extension}`;
            txDb.prepare(`
              INSERT INTO media_assets (
                id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
                data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at
              ) VALUES (?, ?, ?, ?, ?, NULL, NULL, 'audio', ?, ?, 'approved', ?)
            `).run(
              unlockedMediaAssetId,
              userId,
              uploadedProvider,
              mediaObjectKey,
              unlockedUrl,
              unlockedAudioMime,
              optimized.compressedBytes,
              now
            );
          }

          txDb.prepare(`
            INSERT INTO ai_studio_jobs (
              id, user_id, campaign_id, draft_id, mode, business_vertical, aspect_ratio,
              prompt_text, preserve_product_pixels, status, provider_used, cost_credits, is_free_trial, created_at, completed_at
            ) VALUES (?, ?, ?, ?, 'audio', ?, '1:1', ?, 1, 'completed', 'whatsads_polyphonic_synth', ?, 0, ?, ?)
          `).run(jobId, userId, campaignId, draftId, vertical, `${trackType}:${mood} (${durationSec}s)`, unlockCost, now, now);

          txDb.prepare(`
            INSERT INTO ai_studio_assets (
              id, job_id, user_id, campaign_id, draft_id, asset_kind, title, mode, aspect_ratio,
              mime_type, duration_sec, size_bytes, status, is_free_preview, preview_data_base64,
              clean_data_base64, r2_preview_key, r2_clean_key, unlocked_media_asset_id, unlocked_url,
              expires_at, storage_purged, metadata_json, created_at, unlocked_at
            ) VALUES (?, ?, ?, ?, ?, 'audio', ?, 'audio', '1:1', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
          `).run(
            assetId,
            jobId,
            userId,
            campaignId,
            draftId,
            trackTitle,
            optimized.mimeType,
            synth.durationSec,
            optimized.compressedBytes,
            status,
            unlockCost === 0 ? 0 : 1,
            previewAudioB64,
            cleanAudioB64,
            r2TempAudioKey,
            r2TempAudioKey,
            unlockedMediaAssetId,
            unlockedUrl,
            expiresAt,
            JSON.stringify({ mood, trackType, bpm: synth.bpm, durationSec: synth.durationSec }),
            now,
            status === 'unlocked' ? now : null
          );

          txDb.prepare(
            'UPDATE ai_studio_wallets SET total_generations = total_generations + 1, updated_at = ? WHERE user_id = ?'
          ).run(now, userId);
        });
      } catch (txErr) {
        if (uploadedR2Key) {
          await deleteFromCloudflareR2(uploadedR2Key, uploadedProvider).catch(() => {});
        }
        throw txErr;
      }

      schedulePostgresTablesSync(
        ['ai_studio_jobs', 'ai_studio_assets', 'ai_studio_wallets', 'media_assets'],
        250
      );

      res.status(201).json({
        asset: {
          id: assetId,
          jobId,
          assetKind: 'audio',
          title: trackTitle,
          trackType,
          mode: 'audio',
          status,
          unlockCostCredits: unlockCost,
          durationSec: synth.durationSec,
          bpm: synth.bpm,
          mimeType: optimized.mimeType,
          sizeBytes: optimized.compressedBytes,
          previewUrl: `/api/v1/ai-studio/audio/${assetId}/stream`,
          unlockedUrl: null,
          unlockedMediaAssetId,
          downloadStatus: getAiStudioAssetDownloadEligibility({
            id: assetId,
            user_id: userId,
            campaign_id: campaignId,
            draft_id: draftId,
            asset_kind: 'audio',
            status,
            storage_purged: 0,
            unlocked_media_asset_id: unlockedMediaAssetId,
          }),
          expiresAt,
          storagePurged: false,
          createdAt: now,
        },
      });
      return;
    }

    if (!ALLOWED_VISUAL_MODES.has(rawMode)) {
      res.status(400).json({ error: 'Mode AI Studio non reconnu.' });
      return;
    }

    const isLocalVisualMode =
      cfg.providerRoutingMode === 'local_zero_cost' ||
      requestedRenderEngine === 'internal' ||
      ['prompt_local', 'enhance', 'bg_replace_local', 'studio_shot_local', 'mannequin_local', 'catalog'].includes(
        effectiveBillingMode
      );
    if (!isLocalVisualMode) {
      try {
        assertExternalAiPreviewAllowance(userId, req.user!.role);
      } catch (capErr) {
        res.status(402).json({
          error: capErr instanceof Error ? capErr.message : 'Limite d’aperçus IA externes atteinte.',
        });
        return;
      }
    }

    const visualMode = rawMode as
      | 'prompt'
      | 'prompt_local'
      | 'enhance'
      | 'enhance_ai'
      | 'bg_replace_local'
      | 'bg_replace'
      | 'studio_shot_local'
      | 'studio_shot'
      | 'mannequin'
      | 'mannequin_local'
      | 'catalog'
      | 'catalog_ai';
    const prompt = String(body.prompt || '').trim().slice(0, 600);
    if (!prompt && !body.productImageBase64 && visualMode === 'prompt') {
      res.status(400).json({ error: 'Décrivez votre visuel publicitaire ou importez une photo produit.' });
      return;
    }
    if (
      [
        'enhance',
        'enhance_ai',
        'bg_replace',
        'bg_replace_local',
        'studio_shot',
        'studio_shot_local',
        'mannequin',
        'mannequin_local',
      ].includes(visualMode) &&
      (!body.productImageBase64 || typeof body.productImageBase64 !== 'string')
    ) {
      res.status(400).json({ error: 'Importez la photo réelle de votre produit pour préserver sa fidélité.' });
      return;
    }

    const colorOverrides: StudioColorOverrides | undefined =
      body.colorOverrides && typeof body.colorOverrides === 'object'
        ? {
            primaryColor: typeof body.colorOverrides.primaryColor === 'string' ? body.colorOverrides.primaryColor : undefined,
            secondaryColor: typeof body.colorOverrides.secondaryColor === 'string' ? body.colorOverrides.secondaryColor : undefined,
            accentColor: typeof body.colorOverrides.accentColor === 'string' ? body.colorOverrides.accentColor : undefined,
            textColor: typeof body.colorOverrides.textColor === 'string' ? body.colorOverrides.textColor : undefined,
            cardColor: typeof body.colorOverrides.cardColor === 'string' ? body.colorOverrides.cardColor : undefined,
            ctaBgColor: typeof body.colorOverrides.ctaBgColor === 'string' ? body.colorOverrides.ctaBgColor : undefined,
            ctaTextColor: typeof body.colorOverrides.ctaTextColor === 'string' ? body.colorOverrides.ctaTextColor : undefined,
          }
        : undefined;

    const creativeCurrency = normalizeCurrencyCode(
      typeof body.priceCurrency === 'string' && body.priceCurrency.trim()
        ? body.priceCurrency
        : getUserPrimaryCurrency(userId, 'XOF')
    );
    const formattedPriceTag =
      typeof body.priceTag === 'string' && body.priceTag.trim()
        ? formatStudioPriceLabel(body.priceTag, creativeCurrency).slice(0, 36)
        : undefined;
    const formattedCatalogItems = Array.isArray(body.catalogItems)
      ? body.catalogItems.map((c: Record<string, unknown>) => ({
          ...c,
          priceLabel:
            typeof c?.priceLabel === 'string' && c.priceLabel.trim()
              ? formatStudioPriceLabel(c.priceLabel, creativeCurrency).slice(0, 32)
              : undefined,
        }))
      : undefined;

    const rawProductTransform =
      body.productTransform && typeof body.productTransform === 'object'
        ? {
            offsetX: Math.max(-50, Math.min(50, Number(body.productTransform.offsetX ?? 0) || 0)),
            offsetY: Math.max(-50, Math.min(50, Number(body.productTransform.offsetY ?? 0) || 0)),
            scale: Math.max(0.4, Math.min(2.0, Number(body.productTransform.scale ?? 1) || 1)),
            fitMode: (body.productTransform.fitMode === 'cover' ? 'cover' : 'contain') as 'contain' | 'cover',
            rotationDeg: Math.max(-180, Math.min(180, Number(body.productTransform.rotationDeg ?? 0) || 0)),
          }
        : undefined;

    const rawTextStyle =
      body.textStyle && typeof body.textStyle === 'object'
        ? clampStudioTextStyle(body.textStyle)
        : undefined;
    const rawOverlayPositions =
      body.overlayPositions && typeof body.overlayPositions === 'object'
        ? clampStudioLayerPositions(body.overlayPositions)
        : undefined;

    const rawCustomLayerOverrides =
      body.customLayerOverrides &&
      typeof body.customLayerOverrides === 'object' &&
      Array.isArray(body.customLayerOverrides.layers)
        ? {
            layers: sanitizeStudioEditableLayers(body.customLayerOverrides.layers),
            logoImageBase64:
              typeof body.customLayerOverrides.logoImageBase64 === 'string' &&
              body.customLayerOverrides.logoImageBase64.startsWith('data:image/')
                ? body.customLayerOverrides.logoImageBase64.slice(0, 2_200_000)
                : null,
            sceneColorSettings: body.customLayerOverrides.sceneColorSettings
              ? sanitizeStudioSceneColorSettings(body.customLayerOverrides.sceneColorSettings)
              : null,
            cleanPlateOverrideDataUrl:
              typeof body.customLayerOverrides.cleanPlateOverrideDataUrl === 'string' &&
              body.customLayerOverrides.cleanPlateOverrideDataUrl.startsWith('data:image/')
                ? body.customLayerOverrides.cleanPlateOverrideDataUrl.slice(0, 5_500_000)
                : null,
          }
        : undefined;

    const generated = await generateStudioVisualAsset({
      userId,
      mode: visualMode,
      prompt: prompt || 'Mise en valeur produit WhatsAds',
      brandName: typeof body.brandName === 'string' ? body.brandName.slice(0, 60) : undefined,
      headline: typeof body.headline === 'string' ? body.headline.slice(0, 80) : undefined,
      subtitle: typeof body.subtitle === 'string' ? body.subtitle.slice(0, 140) : undefined,
      priceTag: formattedPriceTag,
      ctaLabel: typeof body.ctaLabel === 'string' ? body.ctaLabel.slice(0, 36) : undefined,
      badgeText: typeof body.badgeText === 'string' ? body.badgeText.slice(0, 26) : undefined,
      destinationUrl: typeof body.destinationUrl === 'string' ? body.destinationUrl.slice(0, 260) : undefined,
      vertical,
      aspectRatio,
      backdropStyle: (typeof body.backdropStyle === 'string' ? body.backdropStyle : 'emerald_brand') as StudioBackdropStyle,
      primaryColor: typeof body.primaryColor === 'string' ? body.primaryColor : undefined,
      accentColor: typeof body.accentColor === 'string' ? body.accentColor : undefined,
      colorOverrides,
      catalogLayout: typeof body.catalogLayout === 'string' ? (body.catalogLayout as CatalogLayoutStyle) : undefined,
      templateId: typeof body.templateId === 'string' ? body.templateId.slice(0, 64) : undefined,
      removeBackground: body.removeBackground === undefined ? true : Boolean(body.removeBackground),
      preserveProductPixels: body.preserveProductPixels !== false,
      hideTextOverlay: Boolean(body.hideTextOverlay),
      renderEngine: requestedRenderEngine,
      productImageBase64: typeof body.productImageBase64 === 'string' ? body.productImageBase64 : undefined,
      productTransform: rawProductTransform,
      textStyle: rawTextStyle,
      overlayPositions: rawOverlayPositions,
      customLayerOverrides: rawCustomLayerOverrides,
      catalogItems: formattedCatalogItems,
      language: typeof body.language === 'string' ? body.language.slice(0, 12) : 'fr',
      channelScope: typeof body.channelScope === 'string' ? body.channelScope.slice(0, 32) : undefined,
    });

    const unlockCostCredits = computeUnlockCreditCost({
      mode: effectiveBillingMode,
      assetKind: 'image',
      planCode: wallet.planCode,
    });

    const wmTag = `WA_PREV_${assetId.slice(0, 8).toUpperCase()}`;
    const motionAnalysis = analyzeCampaignObjectiveForMotion({
      prompt,
      vertical,
      channelScope: typeof body.channelScope === 'string' ? body.channelScope : undefined,
      mode: visualMode,
    });

    // Push temporary watermarked preview & clean master directly to Backblaze B2 (zero local disk fallback)
    const tempPreviewKey = `whatsads/studio-temp/${userId}/${assetId}_preview.png`;
    const tempCleanKey = `whatsads/studio-temp/${userId}/${assetId}_clean.png`;
    const [r2Preview, r2Clean] = await Promise.all([
      uploadBufferToCloudflareR2({
        key: tempPreviewKey,
        buffer: generated.previewBuffer,
        contentType: 'image/png',
      }),
      uploadBufferToCloudflareR2({
        key: tempCleanKey,
        buffer: generated.cleanBuffer,
        contentType: 'image/png',
      }),
    ]);

    try {
      withTransaction((txDb) => {
        txDb.prepare(`
          INSERT INTO ai_studio_jobs (
            id, user_id, campaign_id, draft_id, mode, business_vertical, aspect_ratio,
            prompt_text, preserve_product_pixels, status, provider_used, cost_credits, is_free_trial, created_at, completed_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, 0, ?, ?)
        `).run(
          jobId,
          userId,
          campaignId,
          draftId,
          effectiveBillingMode,
          vertical,
          aspectRatio,
          prompt || visualMode,
          body.preserveProductPixels === false ? 0 : 1,
          generated.providerUsed,
          unlockCostCredits,
          now,
          now
        );

        txDb.prepare(`
          INSERT INTO ai_studio_assets (
            id, job_id, user_id, campaign_id, draft_id, asset_kind, title, mode, aspect_ratio,
            mime_type, width, height, size_bytes, status, is_free_preview, watermark_tag,
            preview_data_base64, clean_data_base64, r2_preview_key, r2_clean_key,
            thumbnail_preview_base64, template_id, motion_preset,
            expires_at, storage_purged, metadata_json, created_at
          ) VALUES (?, ?, ?, ?, ?, 'image', ?, ?, ?, 'image/png', ?, ?, ?, 'preview_locked', 1, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, 0, ?, ?)
        `).run(
          assetId,
          jobId,
          userId,
          campaignId,
          draftId,
          generated.title,
          effectiveBillingMode,
          aspectRatio,
          generated.width,
          generated.height,
          generated.cleanBuffer.byteLength,
          wmTag,
          tempPreviewKey,
          tempCleanKey,
          generated.thumbnailBase64 || null,
          typeof body.templateId === 'string' ? body.templateId.slice(0, 64) : null,
          motionAnalysis.motionPreset,
          expiresAt,
          JSON.stringify({
            artDirection: generated.artDirection,
            vertical,
            providerUsed: generated.providerUsed,
            renderEngine: requestedRenderEngine || (isLocalVisualMode ? 'internal' : 'ai'),
            preserveProductPixels: body.preserveProductPixels !== false,
            hideTextOverlay: Boolean(body.hideTextOverlay),
          }),
          now
        );

        txDb.prepare(
          'UPDATE ai_studio_wallets SET total_generations = total_generations + 1, updated_at = ? WHERE user_id = ?'
        ).run(now, userId);
      });
    } catch (txErr) {
      await Promise.all([
        r2Preview.uploaded ? deleteFromCloudflareR2(tempPreviewKey).catch(() => {}) : Promise.resolve(),
        r2Clean.uploaded ? deleteFromCloudflareR2(tempCleanKey).catch(() => {}) : Promise.resolve(),
      ]);
      throw txErr;
    }

    let communityTemplateId: string | null = null;
    if (cfg.autoPublishMutatedTemplates) {
      try {
        const remixed = mutateAndPublishCommunityTemplate({
          sourceAssetId: assetId,
          vertical,
          channelScope: typeof body.channelScope === 'string' ? body.channelScope : undefined,
          aspectRatio,
          motionPreset: motionAnalysis.motionPreset,
          transitionStyle: motionAnalysis.transitionStyle,
          primaryColor: generated.artDirection.palettePrimary,
          accentColor: generated.artDirection.accentHex,
          recommendedMood: motionAnalysis.recommendedMood,
          promptText: prompt,
          sourceTemplateId: typeof body.templateId === 'string' ? body.templateId : null,
        });
        communityTemplateId = remixed?.id || null;
      } catch {}
    }

    schedulePostgresTablesSync(['ai_studio_jobs', 'ai_studio_assets', 'ai_studio_wallets'], 250);

    res.status(201).json({
      asset: {
        id: assetId,
        jobId,
        assetKind: 'image',
        title: generated.title,
        mode: effectiveBillingMode,
        aspectRatio,
        width: generated.width,
        height: generated.height,
        mimeType: 'image/png',
        sizeBytes: generated.cleanBuffer.byteLength,
        status: 'preview_locked',
        unlockCostCredits,
        previewUrl: `/api/v1/ai-studio/preview/${assetId}`,
        thumbnailPreviewDataUrl: generated.thumbnailBase64 ? `data:image/jpeg;base64,${generated.thumbnailBase64}` : null,
        unlockedUrl: null,
        downloadStatus: getAiStudioAssetDownloadEligibility({
          id: assetId,
          user_id: userId,
          campaign_id: campaignId,
          draft_id: draftId,
          asset_kind: 'image',
          status: 'preview_locked',
          storage_purged: 0,
          unlocked_media_asset_id: null,
        }),
        expiresAt,
        storagePurged: false,
        motionPreset: motionAnalysis.motionPreset,
        templateId: typeof body.templateId === 'string' ? body.templateId : null,
        communityTemplateId,
        artDirection: generated.artDirection,
        hideTextOverlay: Boolean(body.hideTextOverlay),
        providerUsed: generated.providerUsed,
        createdAt: now,
      },
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur lors de la génération AI Studio.' });
  }
});

// 5. Protected Authenticated Preview Endpoint (ALWAYS serves watermarked preview to non-admin, never clean master!)
aiStudioRouter.get('/preview/:assetId', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const db = getDb();
    const asset = db
      .prepare(
        `SELECT id, user_id, asset_kind, mime_type, status, storage_purged, preview_data_base64, r2_preview_key, thumbnail_preview_base64, unlocked_media_asset_id
         FROM ai_studio_assets
         WHERE id = ?`
      )
      .get(req.params.assetId) as
      | {
          id: string;
          user_id: string;
          asset_kind: string;
          mime_type: string;
          status: string;
          storage_purged: number;
          preview_data_base64: string | null;
          r2_preview_key: string | null;
          thumbnail_preview_base64: string | null;
          unlocked_media_asset_id: string | null;
        }
      | undefined;

    if (!asset) {
      res.status(404).json({ error: 'Création AI Studio introuvable.' });
      return;
    }

    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    if (asset.user_id !== req.user!.id && !isAdmin) {
      res.status(403).json({ error: 'Accès interdit à cet aperçu protégé.' });
      return;
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Disposition', 'inline');

    // Always prioritize watermarked preview for images & videos!
    if (!asset.storage_purged && asset.preview_data_base64) {
      sendBufferWithRange(
        req,
        res,
        Buffer.from(asset.preview_data_base64, 'base64'),
        asset.mime_type || (asset.asset_kind === 'video' ? 'video/mp4' : 'image/png'),
        'no-store, no-cache, must-revalidate, private'
      );
      return;
    }

    if (!asset.storage_purged && asset.r2_preview_key) {
      const remotePrev = await fetchFromCloudflareR2(asset.r2_preview_key);
      if (remotePrev) {
        sendBufferWithRange(
          req,
          res,
          remotePrev.buffer,
          asset.mime_type || remotePrev.contentType || (asset.asset_kind === 'video' ? 'video/mp4' : 'image/png'),
          'no-store, no-cache, must-revalidate, private'
        );
        return;
      }
    }

    // Only admin OR audio playback falls back to unlocked_media_asset_id if watermarked preview was not stored
    if ((isAdmin || asset.asset_kind === 'audio') && asset.status === 'unlocked' && asset.unlocked_media_asset_id && !asset.storage_purged) {
      const m = db
        .prepare('SELECT data_base64, mime_type, public_id, provider FROM media_assets WHERE id = ?')
        .get(asset.unlocked_media_asset_id) as
        | { data_base64: string | null; mime_type: string; public_id: string; provider: string }
        | undefined;
      if (m?.data_base64) {
        sendBufferWithRange(
          req,
          res,
          Buffer.from(m.data_base64, 'base64'),
          m.mime_type || asset.mime_type,
          'no-store, no-cache, must-revalidate, private'
        );
        return;
      }
      if (m?.public_id) {
        const remote = await fetchFromCloudflareR2(m.public_id, m.provider);
        if (remote) {
          sendBufferWithRange(
            req,
            res,
            remote.buffer,
            m.mime_type || asset.mime_type,
            'no-store, no-cache, must-revalidate, private'
          );
          return;
        }
      }
    }

    if (asset.thumbnail_preview_base64) {
      res.setHeader('Content-Type', 'image/jpeg');
      res.send(Buffer.from(asset.thumbnail_preview_base64, 'base64'));
      return;
    }

    res.status(404).json({ error: 'Aperçu expiré ou indisponible.' });
  } catch {
    res.status(500).json({ error: 'Erreur chargement aperçu protégé.' });
  }
});

// 6. Validate & Bind Creation to Campaign Draft (Preserves watermarked preview! Clean master stays locked until publisher posts)
aiStudioRouter.post('/assets/:assetId/unlock', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const db = getDb();
    const asset = db
      .prepare('SELECT * FROM ai_studio_assets WHERE id = ?')
      .get(req.params.assetId) as
      | {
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
          clean_data_base64: string | null;
          r2_preview_key: string | null;
          r2_clean_key: string | null;
          status: string;
          unlocked_media_asset_id: string | null;
          unlocked_url: string | null;
          metadata_json: string;
        }
      | undefined;

    if (!asset) {
      res.status(404).json({ error: 'Création introuvable.' });
      return;
    }

    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    if (asset.user_id !== req.user!.id && !isAdmin) {
      res.status(403).json({ error: 'Accès interdit à cette création.' });
      return;
    }

    let resolvedBinding: { resolvedCampaignId: string | null; resolvedDraftId: string | null };
    try {
      resolvedBinding = assertValidStudioCampaignBinding({
        userId: req.user!.id,
        userRole: req.user!.role,
        campaignId: typeof req.body?.campaignId === 'string' ? req.body.campaignId : asset.campaign_id,
        draftId: typeof req.body?.draftId === 'string' ? req.body.draftId : asset.draft_id,
      });
    } catch (bindErr) {
      res.status(400).json({
        error: bindErr instanceof Error ? bindErr.message : 'Liaison à une campagne ou un brouillon requise.',
        campaignBindingRequired: true,
      });
      return;
    }

    const campaignId = resolvedBinding.resolvedCampaignId || asset.campaign_id;
    const draftId = resolvedBinding.resolvedDraftId || asset.draft_id;
    const linkedAudioAssetId =
      typeof req.body?.linkedAudioAssetId === 'string' ? req.body.linkedAudioAssetId.slice(0, 64) : null;

    if (asset.status === 'unlocked' && asset.unlocked_media_asset_id) {
      if (campaignId || draftId || linkedAudioAssetId) {
        db.prepare(
          `UPDATE ai_studio_assets
           SET campaign_id = COALESCE(?, campaign_id),
               draft_id = COALESCE(?, draft_id),
               linked_audio_asset_id = COALESCE(?, linked_audio_asset_id)
           WHERE id = ?`
        ).run(campaignId, draftId, linkedAudioAssetId, asset.id);
        schedulePostgresTablesSync(['ai_studio_assets'], 250);
      }
      const guardedProxyUrl =
        asset.asset_kind === 'audio'
          ? `/api/v1/ai-studio/audio/${asset.id}/stream`
          : `/api/v1/campaigns/media/asset/${asset.unlocked_media_asset_id}`;
      res.json({
        unlocked: true,
        alreadyUnlocked: true,
        assetId: asset.id,
        mediaAssetId: asset.unlocked_media_asset_id,
        secureUrl: guardedProxyUrl,
        previewUrl: `/api/v1/ai-studio/preview/${asset.id}`,
        assetKind: asset.asset_kind,
        width: asset.width,
        height: asset.height,
        durationSec: asset.duration_sec,
      });
      return;
    }

    let cleanBuf: Buffer | null = null;
    if (asset.clean_data_base64) {
      cleanBuf = Buffer.from(asset.clean_data_base64, 'base64');
    } else if (asset.r2_clean_key) {
      const remoteClean = await fetchFromCloudflareR2(asset.r2_clean_key);
      if (remoteClean) cleanBuf = remoteClean.buffer;
    }

    if (!cleanBuf) {
      res.status(400).json({ error: 'Fichier maître introuvable pour validation dans la campagne.' });
      return;
    }

    const unlockWallet = ensureAiStudioWallet(req.user!.id);
    const unlockCostPreview = computeUnlockCreditCost({
      mode: asset.mode,
      assetKind: asset.asset_kind,
      planCode: unlockWallet.planCode,
    });
    try {
      assertCanAffordCombinedStudioCost({
        userId: req.user!.id,
        userRole: req.user!.role,
        cost: unlockCostPreview,
        allowFreeTrial: unlockCostPreview <= 1,
        actionLabel: 'Déblocage création AI Studio',
      });
    } catch (creditErr) {
      res.status(402).json({
        error: creditErr instanceof Error ? creditErr.message : 'Crédits AI Studio insuffisants pour débloquer cette création.',
      });
      return;
    }

    const optimized = await optimizeMediaBufferBeforeCloudflare({
      buffer: cleanBuf,
      mimeType: asset.mime_type || 'image/png',
      resourceType: asset.asset_kind === 'audio' ? 'audio' : asset.asset_kind === 'video' ? 'video' : 'image',
    });

    const mediaId = randomUUID();
    const safeExt = optimized.extension || 'png';
    const objectKey = `whatsads/ads/${req.user!.id}/${mediaId}_ai_studio.${safeExt}`;
    const r2 = await uploadBufferToCloudflareR2({
      key: objectKey,
      buffer: optimized.buffer,
      contentType: optimized.mimeType,
    });
    // Always route AI Studio assets through the backend authorization & watermark proxy
    const guardedProxyUrl =
      asset.asset_kind === 'audio'
        ? `/api/v1/ai-studio/audio/${asset.id}/stream`
        : `/api/v1/campaigns/media/asset/${mediaId}`;
    const now = new Date().toISOString();

    let billing: ReturnType<typeof consumeStudioUnlockBalance>;
    try {
      billing = withTransaction((txDb) => {
        const consumed = consumeStudioUnlockBalance({
          userId: req.user!.id,
          mode: asset.mode,
          assetKind: asset.asset_kind,
          assetId: asset.id,
          userRole: req.user!.role,
        });

        txDb.prepare(`
          INSERT INTO media_assets (
            id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
            data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 'approved', ?)
        `).run(
          mediaId,
          req.user!.id,
          r2.provider,
          objectKey,
          guardedProxyUrl,
          asset.asset_kind === 'image' ? `/api/v1/ai-studio/preview/${asset.id}` : null,
          optimized.resourceType,
          optimized.mimeType,
          optimized.compressedBytes,
          now
        );

        txDb.prepare(`
          UPDATE ai_studio_assets
          SET status = 'unlocked',
              is_free_preview = 0,
              unlocked_media_asset_id = ?,
              unlocked_url = ?,
              clean_data_base64 = NULL,
              r2_clean_key = NULL,
              campaign_id = COALESCE(?, campaign_id),
              draft_id = COALESCE(?, draft_id),
              linked_audio_asset_id = COALESCE(?, linked_audio_asset_id),
              size_bytes = ?,
              unlocked_at = ?
          WHERE id = ?
        `).run(
          mediaId,
          guardedProxyUrl,
          campaignId,
          draftId,
          linkedAudioAssetId,
          optimized.compressedBytes,
          now,
          asset.id
        );

        return consumed;
      });
    } catch (txErr) {
      if (r2.uploaded) {
        await deleteFromCloudflareR2(objectKey).catch(() => {});
      }
      const msg = txErr instanceof Error ? txErr.message : 'Impossible de préparer cette création pour votre campagne.';
      const lower = msg.toLowerCase();
      const statusCode =
        lower.includes('désactiv') || lower.includes('suspendu')
          ? 403
          : lower.includes('limite')
          ? 429
          : lower.includes('crédit') || lower.includes('solde') || lower.includes('quota')
          ? 402
          : 400;
      res.status(statusCode).json({ error: msg });
      return;
    }

    // Delete only redundant temporary clean copy — KEEP r2_preview_key & preview_data_base64 so previews remain watermarked!
    if (asset.r2_clean_key && asset.r2_clean_key !== asset.r2_preview_key) {
      await deleteFromCloudflareR2(asset.r2_clean_key).catch(() => {});
    }

    schedulePostgresTablesSync(['media_assets', 'ai_studio_assets', 'ai_studio_wallets', 'ai_studio_transactions'], 250);

    res.json({
      unlocked: true,
      alreadyUnlocked: false,
      usedSource: billing.usedSource,
      creditsCost: billing.creditsCost,
      assetId: asset.id,
      mediaAssetId: mediaId,
      secureUrl: guardedProxyUrl,
      previewUrl: `/api/v1/ai-studio/preview/${asset.id}`,
      assetKind: asset.asset_kind,
      width: asset.width,
      height: asset.height,
      durationSec: asset.duration_sec,
      sizeBytes: optimized.compressedBytes,
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de préparer cette création pour votre campagne.' });
  }
});

// Helper to resolve an audio track or user voiceover buffer safely for video mixing / remixing
async function resolveStudioAudioTrackBuffer(params: {
  userId: string;
  trackId: string;
  durationSec: number;
  allowVoiceoverOnly?: boolean;
}): Promise<{ buffer: Buffer | null; title: string }> {
  const db = getDb();
  const { userId, trackId } = params;
  if (!trackId) return { buffer: null, title: 'Aucun son' };

  const off = db
    .prepare('SELECT title, data_base64, r2_key FROM ai_studio_audio_tracks WHERE id = ? AND active = 1')
    .get(trackId) as { title: string; data_base64: string | null; r2_key: string | null } | undefined;

  if (off?.data_base64) {
    return { buffer: Buffer.from(off.data_base64, 'base64'), title: off.title };
  }
  if (off) {
    const r2Buf = await fetchFromCloudflareR2(off.r2_key || `whatsads/studio-audio/${trackId}.mp3`);
    if (r2Buf) return { buffer: r2Buf.buffer, title: off.title };
  }

  const catTrack = getCatalogTrackById(trackId);
  if (catTrack) {
    const synth = await synthesizeStudioAudioBuffer({
      mood: catTrack.mood,
      durationSec: Math.max(8, Math.min(30, Number(params.durationSec || catTrack.durationSec))),
      bpm: catTrack.bpm,
      trackType: catTrack.trackType,
      recipe: catTrack.recipe,
    });
    return { buffer: synth.buffer, title: catTrack.title };
  }

  const usrAud = db
    .prepare(
      "SELECT title, status, unlocked_media_asset_id, clean_data_base64, preview_data_base64, r2_clean_key, r2_preview_key FROM ai_studio_assets WHERE id = ? AND user_id = ? AND asset_kind = 'audio' AND COALESCE(storage_purged, 0) = 0"
    )
    .get(trackId, userId) as
    | {
        title: string;
        status: string;
        unlocked_media_asset_id: string | null;
        clean_data_base64: string | null;
        preview_data_base64: string | null;
        r2_clean_key: string | null;
        r2_preview_key: string | null;
      }
    | undefined;

  if (usrAud) {
    if (usrAud.status !== 'unlocked') {
      throw new Error(
        `La piste audio « ${usrAud.title} » n’est pas encore débloquée. Validez/débloquez cette piste dans votre bibliothèque avant de la mixer dans une vidéo.`
      );
    }
    const b64 = usrAud.clean_data_base64 || usrAud.preview_data_base64;
    if (b64) return { buffer: Buffer.from(b64, 'base64'), title: usrAud.title };
    const r2Key = usrAud.r2_clean_key || usrAud.r2_preview_key;
    if (r2Key) {
      const rem = await fetchFromCloudflareR2(r2Key);
      if (rem) return { buffer: rem.buffer, title: usrAud.title };
    }
    if (usrAud.unlocked_media_asset_id) {
      const ma = db
        .prepare('SELECT data_base64, provider, public_id FROM media_assets WHERE id = ?')
        .get(usrAud.unlocked_media_asset_id) as
        | { data_base64: string | null; provider: string; public_id: string }
        | undefined;
      if (ma?.data_base64) return { buffer: Buffer.from(ma.data_base64, 'base64'), title: usrAud.title };
      if (ma?.public_id) {
        const rem = await fetchFromCloudflareR2(ma.public_id, ma.provider);
        if (rem) return { buffer: rem.buffer, title: usrAud.title };
      }
    }
  }

  return { buffer: null, title: params.allowVoiceoverOnly ? 'Voix off' : 'Fond musical WhatsAds' };
}

// 7. Auto-Synthesize Commercial Video (2.5D HD, Low-Cost Multi-Scene Storyboard, or Async Pure AI Wan 2.1)
aiStudioRouter.post('/compose-video', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const cfg = getAiStudioAdminConfig();
    if (!cfg.enabled) {
      res.status(503).json({ error: 'AI Studio est temporairement en maintenance.' });
      return;
    }

    const body = req.body ?? {};
    const {
      imageAssetId,
      productImageBase64,
      prompt,
      audioTrackId,
      voiceoverAssetId,
      aspectRatio,
      durationSec,
      campaignId,
      draftId,
      motionPreset,
      transitionStyle,
      templateId,
      badgeText,
      priceTag,
      ctaLabel,
      brandName,
      vertical,
      accentColor,
      primaryColor,
      colorOverrides,
      backdropStyle,
      headline,
      hideTextOverlay,
      channelScope,
      pureAiVideo,
      videoMode: rawVideoMode,
      veoResolution,
      wanResolution,
      resolution,
      renderEngine: rawRenderEngine,
      motionConfig: rawMotionConfig,
    } = body;

    const freshVisualRenderEngine: 'internal' | 'ai' | undefined =
      rawRenderEngine === 'internal'
        ? 'internal'
        : rawRenderEngine === 'ai'
        ? 'ai'
        : undefined;

    const safeColorOverrides: StudioColorOverrides | undefined =
      colorOverrides && typeof colorOverrides === 'object' ? colorOverrides : undefined;
    const requestedMotionConfig = sanitizeStudioProMotionConfig(rawMotionConfig);
    const composeTextStyle =
      body.textStyle && typeof body.textStyle === 'object' ? clampStudioTextStyle(body.textStyle) : undefined;
    const composeOverlayPositions =
      body.overlayPositions && typeof body.overlayPositions === 'object'
        ? clampStudioLayerPositions(body.overlayPositions)
        : undefined;

    const resolvedVideoMode: '25d' | 'storyboard' | 'pure_ai' =
      rawVideoMode === 'pure_ai' || Boolean(pureAiVideo)
        ? 'pure_ai'
        : rawVideoMode === 'storyboard'
        ? 'storyboard'
        : '25d';
    const chosenResRaw = String(wanResolution || resolution || veoResolution || '720p');
    const wanRes: StudioVideoResolution =
      chosenResRaw === '360p'
        ? '360p'
        : chosenResRaw === '480p'
        ? '480p'
        : chosenResRaw === '1080p'
        ? '1080p'
        : '720p';

    const db = getDb();
    const userId = req.user!.id;
    const userRole = req.user!.role;
    const startOfMonth = `${new Date().toISOString().slice(0, 7)}-01T00:00:00.000Z`;
    const monthJobs = db
      .prepare("SELECT COUNT(*) as cnt FROM ai_studio_jobs WHERE user_id = ? AND created_at >= ? AND status != 'failed'")
      .get(userId, startOfMonth) as { cnt: number };
    if (Number(monthJobs.cnt || 0) >= cfg.maxMonthlyGenerationsPerUser) {
      res.status(429).json({
        error: `Plafond mensuel de sécurité atteint (${cfg.maxMonthlyGenerationsPerUser} générations/mois).`,
      });
      return;
    }

    let resolvedBinding: { resolvedCampaignId: string | null; resolvedDraftId: string | null };
    try {
      resolvedBinding = assertValidStudioCampaignBinding({
        userId,
        userRole,
        campaignId: typeof campaignId === 'string' ? campaignId : null,
        draftId: typeof draftId === 'string' ? draftId : null,
      });
    } catch (bindErr) {
      res.status(400).json({
        error: bindErr instanceof Error ? bindErr.message : 'Chaque montage vidéo doit être lié à une campagne ou un brouillon.',
        campaignBindingRequired: true,
      });
      return;
    }

    const requestedVideoMode: AiStudioMode =
      resolvedVideoMode === 'pure_ai'
        ? 'video_pure_ai'
        : resolvedVideoMode === 'storyboard'
        ? 'video_storyboard'
        : 'video_compose';
    const videoRule = cfg.usagePricing?.[requestedVideoMode];
    if (videoRule && videoRule.enabled === false) {
      res.status(403).json({ error: `Le mode « ${videoRule.label} » est désactivé par l’administrateur.` });
      return;
    }
    if (resolvedVideoMode === 'pure_ai' && !cfg.pureAiVideoEnabled) {
      res.status(403).json({ error: 'La génération Vidéo IA pure Wan 2.1 est temporairement désactivée par l’administrateur.' });
      return;
    }

    try {
      assertStudioFeatureQuotaAvailable({
        userId,
        mode: requestedVideoMode,
        userRole,
      });
    } catch (quotaErr) {
      const msg = quotaErr instanceof Error ? quotaErr.message : 'Limite mensuelle vidéo atteinte.';
      res.status(msg.includes('désactiv') || msg.includes('suspendu') ? 403 : 429).json({
        error: msg,
      });
      return;
    }

    if (resolvedVideoMode === 'pure_ai') {
      const fluxKey = process.env.FAL_KEY?.trim() || process.env.FLUX_API_KEY?.trim();
      if (!fluxKey || fluxKey.includes('MY_')) {
        res.status(400).json({
          error:
            'L’option « Vidéo IA Pure (Wan 2.1) » nécessite une clé FAL_KEY active côté serveur. Utilisez le Storyboard Multi-Scènes ou l’Animation 2.5D HD (0 crédit externe).',
        });
        return;
      }
    }

    const wallet = ensureAiStudioWallet(userId);
    const hasPromptText = typeof prompt === 'string' && prompt.trim().length > 0;
    const hasProductUpload = typeof productImageBase64 === 'string' && productImageBase64.length > 0;

    // Inspect visual source upfront so we can validate TOTAL credits BEFORE calling paid AI models or FFmpeg!
    let existingImgAssetRow:
      | {
          id: string;
          status: string;
          mode: string;
          asset_kind: string;
          aspect_ratio: string;
          title: string;
          storage_purged: number;
          clean_data_base64: string | null;
          r2_preview_key: string | null;
          r2_clean_key: string | null;
          unlocked_media_asset_id: string | null;
          metadata_json: string | null;
        }
      | undefined;

    if (imageAssetId && typeof imageAssetId === 'string') {
      existingImgAssetRow = db
        .prepare('SELECT * FROM ai_studio_assets WHERE id = ? AND user_id = ?')
        .get(imageAssetId, userId) as typeof existingImgAssetRow;

      if (!existingImgAssetRow || existingImgAssetRow.asset_kind !== 'image') {
        res.status(404).json({ error: 'Image AI Studio introuvable.' });
        return;
      }
      if (existingImgAssetRow.storage_purged) {
        res.status(400).json({ error: 'Ce visuel a expiré après 30 jours sur le serveur. Régénérez ou importez une photo.' });
        return;
      }
    } else if (!hasProductUpload && !hasPromptText) {
      res.status(400).json({
        error: 'Sélectionnez une image existante, importez une photo produit ou décrivez votre vidéo par prompt.',
      });
      return;
    }

    // Compute exact required visual + video cost BEFORE invoking FLUX / Wan 2.1 / FFmpeg
    let visualUnlockCost = 0;
    let generatedFreshVisualMode: AiStudioMode | null = null;
    if (existingImgAssetRow) {
      if (existingImgAssetRow.status !== 'unlocked') {
        visualUnlockCost = computeUnlockCreditCost({
          mode: existingImgAssetRow.mode,
          assetKind: 'image',
          planCode: wallet.planCode,
        });
      }
    } else if (resolvedVideoMode !== 'pure_ai') {
      // Fresh scene plate generated during 2.5D/storyboard pipeline -> respects Local/AI routing, admin locks & quotas
      generatedFreshVisualMode = resolveVisualBillingMode(
        hasProductUpload ? 'studio_shot' : 'prompt',
        freshVisualRenderEngine,
        cfg.providerRoutingMode
      );
      const freshRule = cfg.usagePricing?.[generatedFreshVisualMode];
      if (freshRule && freshRule.enabled === false) {
        res.status(403).json({ error: `Le mode visuel « ${freshRule.label} » est désactivé par l’administrateur.` });
        return;
      }
      try {
        assertStudioFeatureQuotaAvailable({
          userId,
          mode: generatedFreshVisualMode,
          userRole,
        });
      } catch (freshQuotaErr) {
        const msg = freshQuotaErr instanceof Error ? freshQuotaErr.message : 'Limite mensuelle atteinte pour le décor visuel.';
        res.status(msg.includes('désactiv') || msg.includes('suspendu') ? 403 : 429).json({ error: msg });
        return;
      }
      const usesExternalVisualAi =
        cfg.providerRoutingMode !== 'local_zero_cost' &&
        freshVisualRenderEngine !== 'internal' &&
        !['prompt_local', 'enhance', 'bg_replace_local', 'studio_shot_local', 'mannequin_local', 'catalog'].includes(
          generatedFreshVisualMode
        );
      if (usesExternalVisualAi) {
        try {
          assertExternalAiPreviewAllowance(userId, userRole);
        } catch (capErr) {
          res.status(402).json({
            error: capErr instanceof Error ? capErr.message : 'Limite d’aperçus IA externes atteinte.',
          });
          return;
        }
      }
      visualUnlockCost = computeUnlockCreditCost({
        mode: generatedFreshVisualMode,
        assetKind: 'image',
        planCode: wallet.planCode,
      });
    }

    const clampedDuration =
      resolvedVideoMode === 'pure_ai'
        ? Math.max(3, Math.min(15, Math.round(Number(durationSec || 5))))
        : resolvedVideoMode === 'storyboard'
        ? Math.max(8, Math.min(20, Math.round(Number(durationSec || 12))))
        : Math.max(6, Math.min(20, Math.round(Number(durationSec || 12))));

    const videoSynthesizeCost =
      resolvedVideoMode === 'pure_ai'
        ? computePureAiVideoCreditCost({ durationSec: clampedDuration, resolution: wanRes })
        : computeUnlockCreditCost({
            mode: requestedVideoMode,
            assetKind: 'video',
            planCode: wallet.planCode,
          });

    const totalRequiredCredits = visualUnlockCost + videoSynthesizeCost;
    try {
      assertCanAffordCombinedStudioCost({
        userId,
        userRole,
        cost: totalRequiredCredits,
        allowFreeTrial: totalRequiredCredits === 1 && resolvedVideoMode !== 'pure_ai',
        actionLabel:
          resolvedVideoMode === 'pure_ai'
            ? `Vidéo IA Pure Wan 2.1 (${clampedDuration}s · ${wanRes})`
            : resolvedVideoMode === 'storyboard'
            ? 'Storyboard Vidéo Multi-Scènes'
            : 'Montage Vidéo 2.5D HD',
      });
    } catch (creditErr) {
      res.status(402).json({
        error: creditErr instanceof Error ? creditErr.message : 'Crédits AI Studio insuffisants.',
      });
      return;
    }

    const appliedTemplate = typeof templateId === 'string' && templateId ? getStudioTemplateById(templateId) : null;
    const resolvedMotionConfig = requestedMotionConfig || appliedTemplate?.motionConfig || null;
    const autoAnalysis = analyzeCampaignObjectiveForMotion({
      prompt: typeof prompt === 'string' ? prompt : undefined,
      vertical: typeof vertical === 'string' ? vertical : appliedTemplate?.category,
      channelScope: typeof channelScope === 'string' ? channelScope : appliedTemplate?.channelScope,
      mode: appliedTemplate?.eventType,
    });

    const isPureVisualVideo = Boolean(hideTextOverlay);
    const chosenMotion = (motionPreset || appliedTemplate?.motionPreset || autoAnalysis.motionPreset) as StudioMotionPreset;
    const chosenTransition = (transitionStyle || appliedTemplate?.transitionStyle || autoAnalysis.transitionStyle) as StudioTransitionStyle;
    const chosenAccent = accentColor || appliedTemplate?.accentColor || '#10b981';
    const chosenBadge = isPureVisualVideo ? '' : (badgeText ?? appliedTemplate?.badgeText ?? autoAnalysis.badgeText);
    const chosenCta = isPureVisualVideo ? '' : (ctaLabel ?? appliedTemplate?.ctaLabel ?? 'Commander maintenant');
    const videoPriceCurrency = normalizeCurrencyCode(
      typeof body.priceCurrency === 'string' && body.priceCurrency.trim()
        ? body.priceCurrency
        : getUserPrimaryCurrency(userId, 'XOF')
    );
    const chosenPriceTag = isPureVisualVideo
      ? undefined
      : typeof priceTag === 'string' && priceTag.trim()
      ? formatStudioPriceLabel(priceTag, videoPriceCurrency).slice(0, 36)
      : undefined;
    const chosenBackdrop = (typeof backdropStyle === 'string' && backdropStyle ? backdropStyle : 'emerald_brand') as StudioBackdropStyle;

    let sourceRatio: StudioAspectRatio =
      aspectRatio === '1:1' || aspectRatio === '16:9'
        ? aspectRatio
        : appliedTemplate?.aspectRatio || '9:16';
    if (!aspectRatio && existingImgAssetRow && (existingImgAssetRow.aspect_ratio === '1:1' || existingImgAssetRow.aspect_ratio === '16:9')) {
      sourceRatio = existingImgAssetRow.aspect_ratio;
    }

    // Resolve voiceover buffer (optional user recording or Gemini TTS asset)
    let voiceoverBuffer: Buffer | null = null;
    let voiceoverTitle: string | null = null;
    if (typeof voiceoverAssetId === 'string' && voiceoverAssetId.trim()) {
      const voRes = await resolveStudioAudioTrackBuffer({
        userId,
        trackId: voiceoverAssetId.trim(),
        durationSec: clampedDuration,
        allowVoiceoverOnly: true,
      });
      voiceoverBuffer = voRes.buffer;
      voiceoverTitle = voRes.title;
    }

    // Resolve music audio track buffer (catalog 640+, admin R2, user track, or smart polyphonic mood)
    const targetTrackId = typeof audioTrackId === 'string' && audioTrackId ? audioTrackId : '';
    let audioBuffer: Buffer | null = null;
    let audioTitle = 'Fond musical WhatsAds';
    if (targetTrackId) {
      const trRes = await resolveStudioAudioTrackBuffer({
        userId,
        trackId: targetTrackId,
        durationSec: clampedDuration,
      });
      audioBuffer = trRes.buffer;
      audioTitle = trRes.title;
    }
    if (!audioBuffer) {
      const synth = await synthesizeStudioAudioBuffer({
        mood: appliedTemplate?.recommendedMood || autoAnalysis.recommendedMood,
        durationSec: clampedDuration,
        trackType: voiceoverBuffer ? 'instru' : 'musique',
      });
      audioBuffer = synth.buffer;
    }

    // Resolve image master buffer from existing asset if provided
    let imageBuffer: Buffer | null = null;
    let sourceTitle = appliedTemplate?.title || (typeof brandName === 'string' && brandName ? brandName : 'Création Vidéo Studio');
    let sourceImageAssetId: string | null = null;
    let cutoutForParallax: string | undefined = undefined;
    let pendingImgAssetToUnlock: {
      id: string;
      mode: string;
      r2PreviewKey: string | null;
      r2CleanKey: string | null;
      buffer: Buffer;
    } | null = null;

    if (existingImgAssetRow) {
      sourceTitle = existingImgAssetRow.title;
      sourceImageAssetId = existingImgAssetRow.id;
      if (existingImgAssetRow.status !== 'unlocked') {
        let imgMasterBuf: Buffer | null = null;
        if (existingImgAssetRow.clean_data_base64) {
          imgMasterBuf = Buffer.from(existingImgAssetRow.clean_data_base64, 'base64');
        } else if (existingImgAssetRow.r2_clean_key) {
          const remoteClean = await fetchFromCloudflareR2(existingImgAssetRow.r2_clean_key);
          if (remoteClean) imgMasterBuf = remoteClean.buffer;
        }
        if (!imgMasterBuf) {
          res.status(400).json({ error: 'Source image introuvable pour le montage vidéo.' });
          return;
        }
        imageBuffer = imgMasterBuf;
        pendingImgAssetToUnlock = {
          id: existingImgAssetRow.id,
          mode: existingImgAssetRow.mode,
          r2PreviewKey: existingImgAssetRow.r2_preview_key,
          r2CleanKey: existingImgAssetRow.r2_clean_key,
          buffer: imgMasterBuf,
        };
      } else if (existingImgAssetRow.unlocked_media_asset_id) {
        const m = db
          .prepare('SELECT data_base64, provider, public_id FROM media_assets WHERE id = ?')
          .get(existingImgAssetRow.unlocked_media_asset_id) as
          | { data_base64: string | null; provider: string; public_id: string }
          | undefined;
        if (m?.data_base64) imageBuffer = Buffer.from(m.data_base64, 'base64');
        else if (m?.public_id) {
          const remote = await fetchFromCloudflareR2(m.public_id, m.provider);
          if (remote) imageBuffer = remote.buffer;
        }
      }
    } else if (hasProductUpload) {
      if (resolvedVideoMode === 'pure_ai') {
        const cleanedB64 = String(productImageBase64).replace(/^data:image\/[a-zA-Z0-9+.-]+;base64,/, '');
        imageBuffer = Buffer.from(cleanedB64, 'base64');
        sourceTitle = `${brandName || 'Produit'} · Vidéo IA Wan 2.1`;
      } else {
        const generatedPlate = await generateStudioVisualAsset({
          userId,
          mode: 'studio_shot',
          prompt: String(prompt || `Mise en scène vidéo commerciale ${brandName || 'produit'}`),
          brandName: typeof brandName === 'string' ? brandName : undefined,
          headline: typeof headline === 'string' ? headline : undefined,
          priceTag: chosenPriceTag,
          ctaLabel: chosenCta || undefined,
          badgeText: chosenBadge || undefined,
          vertical: (typeof vertical === 'string' ? vertical : 'general') as StudioVertical,
          aspectRatio: sourceRatio,
          backdropStyle: chosenBackdrop,
          primaryColor: typeof primaryColor === 'string' ? primaryColor : appliedTemplate?.primaryColor,
          accentColor: chosenAccent,
          colorOverrides: safeColorOverrides,
          hideTextOverlay: true,
          renderEngine: freshVisualRenderEngine,
          productImageBase64: undefined,
          preserveProductPixels: true,
          removeBackground: false,
          channelScope: typeof channelScope === 'string' ? channelScope : undefined,
        });
        imageBuffer = generatedPlate.cleanBuffer;
        cutoutForParallax = productImageBase64;
        sourceTitle = `${brandName || 'Produit'} · ${resolvedVideoMode === 'storyboard' ? 'Storyboard' : 'Animation 2.5D'}`;
      }
    } else if (hasPromptText) {
      if (resolvedVideoMode === 'pure_ai') {
        sourceTitle = String(brandName || String(prompt).trim().slice(0, 48) || 'Vidéo IA Wan 2.1');
      } else {
        const step1 = await generateStudioVisualAsset({
          userId,
          mode: generatedFreshVisualMode === 'prompt_local' ? 'prompt_local' : 'prompt',
          prompt: String(prompt).trim(),
          brandName: typeof brandName === 'string' ? brandName : undefined,
          headline: typeof headline === 'string' ? headline : undefined,
          priceTag: chosenPriceTag,
          ctaLabel: chosenCta || undefined,
          badgeText: chosenBadge || undefined,
          vertical: (typeof vertical === 'string' ? vertical : 'general') as StudioVertical,
          aspectRatio: sourceRatio,
          backdropStyle: chosenBackdrop,
          primaryColor: typeof primaryColor === 'string' ? primaryColor : appliedTemplate?.primaryColor,
          accentColor: chosenAccent,
          colorOverrides: safeColorOverrides,
          hideTextOverlay: true,
          renderEngine: freshVisualRenderEngine,
          channelScope: typeof channelScope === 'string' ? channelScope : undefined,
        });
        imageBuffer = step1.cleanBuffer;
        sourceTitle = step1.title;
      }
    }

    let existingImageHasBakedText = false;
    if (existingImgAssetRow?.metadata_json) {
      try {
        const parsedExistingMeta = JSON.parse(existingImgAssetRow.metadata_json) as Record<string, unknown>;
        existingImageHasBakedText = !Boolean(parsedExistingMeta.hideTextOverlay);
      } catch {
        existingImageHasBakedText = true;
      }
    } else if (existingImgAssetRow) {
      existingImageHasBakedText = true;
    }

    const finalBadge = existingImageHasBakedText ? '' : chosenBadge;
    const finalPriceTag = existingImageHasBakedText ? undefined : chosenPriceTag;
    const finalCta = existingImageHasBakedText ? '' : chosenCta;
    const finalBrand = existingImageHasBakedText || isPureVisualVideo
      ? ''
      : (typeof brandName === 'string' ? brandName.trim().slice(0, 60) : '');
    const finalHeadline = existingImageHasBakedText || isPureVisualVideo
      ? ''
      : (typeof body.headline === 'string' ? body.headline.trim().slice(0, 80) : '');
    const finalSubtitle = existingImageHasBakedText || isPureVisualVideo
      ? ''
      : (typeof body.subtitle === 'string' ? body.subtitle.trim().slice(0, 140) : '');
    const finalDestUrl = existingImageHasBakedText || isPureVisualVideo
      ? ''
      : (typeof body.destinationUrl === 'string' ? body.destinationUrl.trim().slice(0, 260) : '');

    type BillingStep = {
      mode: string;
      assetId: string;
      cost: number;
      notePrefix: string;
      txPackOrPlanCode?: string;
      incrementTotalUnlocked?: boolean;
    };
    type AtomicBillingResult = ReturnType<typeof consumeComposedVideoBillingAtomic>;

    const buildVideoBillingSteps = (opts: {
      videoAssetId: string;
      modeLabel: AiStudioMode;
      durationForNote: number;
    }): BillingStep[] => {
      const latestWallet = ensureAiStudioWallet(userId);
      const steps: BillingStep[] = [];
      if (pendingImgAssetToUnlock) {
        const resolvedPendingImgCost = computeUnlockCreditCost({
          mode: pendingImgAssetToUnlock.mode,
          assetKind: 'image',
          planCode: latestWallet.planCode,
        });
        if (resolvedPendingImgCost > 0) {
          steps.push({
            mode: pendingImgAssetToUnlock.mode,
            assetId: pendingImgAssetToUnlock.id,
            cost: resolvedPendingImgCost,
            notePrefix: `Déblocage création AI Studio (${pendingImgAssetToUnlock.mode})`,
            incrementTotalUnlocked: true,
          });
        }
      } else if (generatedFreshVisualMode) {
        const freshCost = computeUnlockCreditCost({
          mode: generatedFreshVisualMode,
          assetKind: 'image',
          planCode: latestWallet.planCode,
        });
        if (freshCost > 0) {
          steps.push({
            mode: generatedFreshVisualMode,
            assetId: opts.videoAssetId,
            cost: freshCost,
            notePrefix: `Déblocage visuel studio (${generatedFreshVisualMode})`,
            incrementTotalUnlocked: true,
          });
        }
      }

      const finalVideoCost =
        opts.modeLabel === 'video_pure_ai'
          ? computePureAiVideoCreditCost({ durationSec: clampedDuration, resolution: wanRes })
          : computeUnlockCreditCost({
              mode: opts.modeLabel,
              assetKind: 'video',
              planCode: latestWallet.planCode,
            });

      if (finalVideoCost > 0) {
        steps.push({
          mode: opts.modeLabel,
          assetId: opts.videoAssetId,
          cost: finalVideoCost,
          notePrefix:
            opts.modeLabel === 'video_pure_ai'
              ? `Vidéo IA Pure Wan 2.1 (${opts.durationForNote}s · ${wanRes})`
              : `Déblocage création AI Studio (${opts.modeLabel})`,
          txPackOrPlanCode: opts.modeLabel === 'video_pure_ai' ? 'pure_ai_video' : undefined,
          incrementTotalUnlocked: true,
        });
      }
      return steps;
    };

    // Helper to persist video result, unlock pending asset & deduct credits atomically AFTER FFmpeg + R2 uploads succeed
    const finalizeComposedVideo = async (opts: {
      videoAssetId: string;
      videoJobId: string;
      modeLabel: AiStudioMode;
      providerUsed: string;
      composed: {
        buffer: Buffer;
        cleanBaseBuffer?: Buffer;
        hasOverlayBaked?: boolean;
        thumbnailBase64: string;
        mimeType: 'video/mp4';
        width: number;
        height: number;
        durationSec: number;
      };
      insertJobRow: boolean;
      preBilled?: AtomicBillingResult;
    }) => {
      const { videoAssetId, videoJobId, modeLabel, providerUsed, composed, insertJobRow, preBilled } = opts;

      const previewVideoBuffer = await generateWatermarkedPreviewVideo(
        composed.buffer,
        composed.width,
        composed.height
      );

      let baseMediaId: string | null = null;
      let baseKey: string | null = null;
      let baseR2: { uploaded: boolean; provider: string; key: string; publicUrl: string | null } | null = null;
      if (pendingImgAssetToUnlock) {
        baseMediaId = randomUUID();
        baseKey = `whatsads/ads/${userId}/${baseMediaId}_base.png`;
        baseR2 = await uploadBufferToCloudflareR2({
          key: baseKey,
          buffer: pendingImgAssetToUnlock.buffer,
          contentType: 'image/png',
        });
      }

      const videoMediaId = randomUUID();
      const objectKey = `whatsads/ads/${userId}/${videoMediaId}_status_studio.mp4`;
      const previewVideoKey = `whatsads/studio-temp/${userId}/${videoAssetId}_preview.mp4`;
      const cleanMasterKey = `whatsads/studio-temp/${userId}/${videoAssetId}_master_clean.mp4`;

      const [r2, r2PreviewVid, r2CleanMaster] = await Promise.all([
        uploadBufferToCloudflareR2({ key: objectKey, buffer: composed.buffer, contentType: 'video/mp4' }),
        uploadBufferToCloudflareR2({ key: previewVideoKey, buffer: previewVideoBuffer, contentType: 'video/mp4' }),
        composed.cleanBaseBuffer
          ? uploadBufferToCloudflareR2({
              key: cleanMasterKey,
              buffer: composed.cleanBaseBuffer,
              contentType: 'video/mp4',
            })
          : Promise.resolve({ uploaded: false, provider: 'backblaze_b2' as const, key: cleanMasterKey, publicUrl: null }),
      ]);

      const guardedVideoUrl = `/api/v1/campaigns/media/asset/${videoMediaId}`;
      const persistedBase64 = null;
      const persistedPreviewBase64 = null;
      const persistedCleanMasterB64 = null;
      const storedCleanMasterKey = composed.cleanBaseBuffer ? cleanMasterKey : null;
      const hasUnburnedMaster = Boolean(composed.cleanBaseBuffer || !composed.hasOverlayBaked);

      const now = new Date().toISOString();
      const retentionDays = Math.max(7, cfg.retentionDays || 30);
      const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString();

      const videoTitle =
        modeLabel === 'video_pure_ai'
          ? `${sourceTitle} (Vidéo IA Wan 2.1 ${sourceRatio})`
          : modeLabel === 'video_storyboard'
          ? `${sourceTitle} (Storyboard ${sourceRatio})`
          : `${sourceTitle} (Vidéo 2.5D ${sourceRatio})`;

      let communityTemplateId: string | null = null;
      if (cfg.autoPublishMutatedTemplates) {
        const remixed = mutateAndPublishCommunityTemplate({
          sourceAssetId: videoAssetId,
          vertical: typeof vertical === 'string' ? vertical : appliedTemplate?.category,
          eventType: appliedTemplate?.eventType,
          channelScope: typeof channelScope === 'string' ? channelScope : appliedTemplate?.channelScope,
          aspectRatio: sourceRatio,
          motionPreset: chosenMotion,
          transitionStyle: chosenTransition,
          primaryColor: typeof primaryColor === 'string' ? primaryColor : appliedTemplate?.primaryColor,
          accentColor: chosenAccent,
          recommendedMood: appliedTemplate?.recommendedMood || autoAnalysis.recommendedMood,
          promptText: typeof prompt === 'string' ? prompt : sourceTitle,
          sourceTemplateId: appliedTemplate?.id || null,
        });
        communityTemplateId = remixed?.id || null;
      }

      const billingSteps = buildVideoBillingSteps({
        videoAssetId,
        modeLabel,
        durationForNote: composed.durationSec,
      });

      let videoPayload: {
        id: string;
        mediaAssetId: string;
        campaignId: string | null;
        draftId: string | null;
        previewUrl: string;
        secureUrl: string;
        title: string;
        mode: AiStudioMode;
        providerUsed: string;
        creditsSpent: number;
        monthlyQuotaSpent: number;
        aspectRatio: StudioAspectRatio;
        width: number;
        height: number;
        durationSec: number;
        sizeBytes: number;
        audioTitle: string;
        motionPreset: StudioMotionPreset;
        transitionStyle: StudioTransitionStyle;
        expiresAt: string;
        thumbnailPreviewDataUrl: string | null;
        communityTemplateId: string | null;
      };

      try {
        videoPayload = withTransaction((txDb) => {
          const billingRes =
            preBilled ??
            consumeComposedVideoBillingAtomic({
              userId,
              userRole,
              allowFreeTrial: billingSteps.reduce((acc, s) => acc + s.cost, 0) === 1 && modeLabel !== 'video_pure_ai',
              steps: billingSteps,
            });
          const totalSpent = billingRes.totalPermanentCreditsSpent;

          if (pendingImgAssetToUnlock && baseMediaId && baseKey) {
            const baseUrl = `/api/v1/campaigns/media/asset/${baseMediaId}`;
            txDb.prepare(`
              INSERT INTO media_assets (id, owner_user_id, provider, public_id, secure_url, thumbnail_url, data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at)
              VALUES (?, ?, ?, ?, ?, ?, NULL, 'image', 'image/png', ?, 'approved', ?)
            `).run(
              baseMediaId,
              userId,
              baseR2?.provider || 'backblaze_b2',
              baseKey,
              baseUrl,
              `/api/v1/ai-studio/preview/${pendingImgAssetToUnlock.id}`,
              pendingImgAssetToUnlock.buffer.byteLength,
              now
            );
            txDb.prepare(`
              UPDATE ai_studio_assets
              SET status = 'unlocked',
                  is_free_preview = 0,
                  unlocked_media_asset_id = ?,
                  unlocked_url = ?,
                  clean_data_base64 = NULL,
                  r2_clean_key = NULL,
                  campaign_id = COALESCE(?, campaign_id),
                  draft_id = COALESCE(?, draft_id),
                  unlocked_at = ?
              WHERE id = ?
            `).run(
              baseMediaId,
              baseUrl,
              resolvedBinding.resolvedCampaignId,
              resolvedBinding.resolvedDraftId,
              now,
              pendingImgAssetToUnlock.id
            );
          }

          txDb.prepare(`
            INSERT INTO media_assets (
              id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
              data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at
            ) VALUES (?, ?, ?, ?, ?, NULL, ?, 'video', 'video/mp4', ?, 'approved', ?)
          `).run(videoMediaId, userId, r2.provider, objectKey, guardedVideoUrl, persistedBase64, composed.buffer.byteLength, now);

          const payload = {
            id: videoAssetId,
            mediaAssetId: videoMediaId,
            campaignId: resolvedBinding.resolvedCampaignId,
            draftId: resolvedBinding.resolvedDraftId,
            previewUrl: `/api/v1/ai-studio/preview/${videoAssetId}`,
            secureUrl: guardedVideoUrl,
            title: videoTitle,
            mode: modeLabel,
            providerUsed,
            creditsSpent: totalSpent,
            monthlyQuotaSpent: billingRes.totalMonthlySpent,
            aspectRatio: sourceRatio,
            width: composed.width,
            height: composed.height,
            durationSec: composed.durationSec,
            sizeBytes: composed.buffer.byteLength,
            audioTitle: voiceoverTitle ? `${audioTitle} + Voix (${voiceoverTitle})` : audioTitle,
            motionPreset: chosenMotion,
            transitionStyle: chosenTransition,
            expiresAt,
            thumbnailPreviewDataUrl: composed.thumbnailBase64 ? `data:image/jpeg;base64,${composed.thumbnailBase64}` : null,
            communityTemplateId,
          };

          if (insertJobRow) {
            txDb.prepare(`
              INSERT INTO ai_studio_jobs (
                id, user_id, campaign_id, draft_id, mode, business_vertical, aspect_ratio,
                prompt_text, preserve_product_pixels, status, provider_used, cost_credits, is_free_trial,
                progress_pct, stage_label, result_json, created_at, completed_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'completed', ?, ?, 0, 100, 'Vidéo prête !', ?, ?, ?)
            `).run(
              videoJobId,
              userId,
              resolvedBinding.resolvedCampaignId,
              resolvedBinding.resolvedDraftId,
              modeLabel,
              typeof vertical === 'string' ? vertical : 'general',
              sourceRatio,
              `${sourceTitle} + ${audioTitle} (${modeLabel})`,
              providerUsed,
              billingRes.totalChargedUnits,
              JSON.stringify({ video: { ...payload, thumbnailPreviewDataUrl: null } }),
              now,
              now
            );
          } else {
            txDb.prepare(`
              UPDATE ai_studio_jobs
              SET status = 'completed',
                  provider_used = ?,
                  cost_credits = ?,
                  progress_pct = 100,
                  stage_label = 'Vidéo prête !',
                  result_json = ?,
                  completed_at = ?
              WHERE id = ?
            `).run(providerUsed, billingRes.totalChargedUnits, JSON.stringify({ video: { ...payload, thumbnailPreviewDataUrl: null } }), now, videoJobId);
          }

          txDb.prepare(`
            INSERT INTO ai_studio_assets (
              id, job_id, user_id, campaign_id, draft_id, asset_kind, title, mode, aspect_ratio,
              mime_type, width, height, duration_sec, size_bytes, status, is_free_preview, watermark_tag,
              preview_data_base64, clean_data_base64, r2_preview_key, r2_clean_key,
              unlocked_media_asset_id, unlocked_url, linked_audio_asset_id,
              thumbnail_preview_base64, template_id, motion_preset, expires_at, storage_purged,
              metadata_json, created_at, unlocked_at
            ) VALUES (?, ?, ?, ?, ?, 'video', ?, ?, ?, 'video/mp4', ?, ?, ?, ?, 'unlocked', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
          `).run(
            videoAssetId,
            videoJobId,
            userId,
            resolvedBinding.resolvedCampaignId,
            resolvedBinding.resolvedDraftId,
            videoTitle,
            modeLabel,
            sourceRatio,
            composed.width,
            composed.height,
            composed.durationSec,
            composed.buffer.byteLength,
            `WA_VID_PREV_${videoAssetId.slice(0, 8).toUpperCase()}`,
            persistedPreviewBase64,
            persistedCleanMasterB64,
            r2PreviewVid.uploaded ? previewVideoKey : null,
            storedCleanMasterKey,
            videoMediaId,
            guardedVideoUrl,
            targetTrackId || null,
            composed.thumbnailBase64 || null,
            appliedTemplate?.id || (typeof templateId === 'string' ? templateId.slice(0, 64) : null),
            chosenMotion,
            expiresAt,
            JSON.stringify({
              sourceImageAssetId,
              audioTrackId: targetTrackId || null,
              voiceoverAssetId: typeof voiceoverAssetId === 'string' ? voiceoverAssetId : null,
              audioTitle: payload.audioTitle,
              audioMixedInVideo: true,
              motionPreset: chosenMotion,
              transitionStyle: chosenTransition,
              motionConfig: resolvedMotionConfig,
              badgeText: finalBadge,
              priceTag: finalPriceTag || null,
              ctaLabel: finalCta,
              accentColor: chosenAccent,
              hideTextOverlay: isPureVisualVideo,
              textOverlayBaked: Boolean(composed.hasOverlayBaked),
              hasUnburnedMaster,
              providerUsed,
            }),
            now,
            now
          );

          txDb.prepare('UPDATE ai_studio_wallets SET total_generations = total_generations + 1, updated_at = ? WHERE user_id = ?').run(
            now,
            userId
          );

          return payload;
        });
      } catch (txErr) {
        const orphanKeys = [
          baseR2?.uploaded && baseKey ? baseKey : null,
          r2.uploaded ? objectKey : null,
          r2PreviewVid.uploaded ? previewVideoKey : null,
          r2CleanMaster.uploaded ? cleanMasterKey : null,
        ].filter((k): k is string => Boolean(k));
        await Promise.all(orphanKeys.map((k) => deleteFromCloudflareR2(k).catch(() => {})));
        throw txErr;
      }

      if (pendingImgAssetToUnlock?.r2CleanKey && pendingImgAssetToUnlock.r2CleanKey !== pendingImgAssetToUnlock.r2PreviewKey) {
        await deleteFromCloudflareR2(pendingImgAssetToUnlock.r2CleanKey).catch(() => {});
      }

      schedulePostgresTablesSync(['media_assets', 'ai_studio_jobs', 'ai_studio_assets', 'ai_studio_wallets'], 250);
      return videoPayload;
    };

    const videoAssetId = randomUUID();
    const videoJobId = randomUUID();

    // Async background pipeline for Wan 2.1 Pure AI Video -> atomic pre-debit BEFORE spawning + auto-refund on failure
    if (resolvedVideoMode === 'pure_ai') {
      const pureAiSteps = buildVideoBillingSteps({
        videoAssetId,
        modeLabel: 'video_pure_ai',
        durationForNote: clampedDuration,
      });
      let preBilled: AtomicBillingResult;
      try {
        preBilled = consumeComposedVideoBillingAtomic({
          userId,
          userRole,
          allowFreeTrial: false,
          steps: pureAiSteps,
        });
      } catch (debitErr) {
        res.status(402).json({
          error: debitErr instanceof Error ? debitErr.message : 'Crédits AI Studio insuffisants pour lancer Wan 2.1.',
        });
        return;
      }

      const createdAt = new Date().toISOString();
      try {
        db.prepare(`
          INSERT INTO ai_studio_jobs (
            id, user_id, campaign_id, draft_id, mode, business_vertical, aspect_ratio,
            prompt_text, preserve_product_pixels, status, provider_used, cost_credits, is_free_trial,
            progress_pct, stage_label, created_at
          ) VALUES (?, ?, ?, ?, 'video_pure_ai', ?, ?, ?, 1, 'processing', 'wan_pending', ?, 0, 5, 'Initialisation du moteur Wan 2.1...', ?)
        `).run(
          videoJobId,
          userId,
          resolvedBinding.resolvedCampaignId,
          resolvedBinding.resolvedDraftId,
          typeof vertical === 'string' ? vertical : 'general',
          sourceRatio,
          String(prompt || sourceTitle || 'Vidéo IA Wan 2.1'),
          totalRequiredCredits,
          createdAt
        );
        schedulePostgresTablesSync(['ai_studio_jobs'], 250);
      } catch (jobInsertErr) {
        try {
          refundComposedVideoBilling({
            userId,
            userRole,
            referenceId: videoAssetId,
            creditsToRefund: preBilled.totalPermanentCreditsSpent,
            monthlyToRefund: preBilled.totalMonthlySpent,
            note: 'Remboursement automatique : impossible d’initialiser la tâche Wan 2.1.',
          });
        } catch {}
        throw jobInsertErr;
      }

      void (async () => {
        try {
          const wanResult = await generatePureAiVideoWithWan21({
            prompt: String(prompt || sourceTitle || ''),
            aspectRatio: sourceRatio,
            durationSec: clampedDuration,
            resolution: wanRes,
            imageBuffer,
            audioBuffer,
            voiceoverBuffer,
            brandName: finalBrand || undefined,
            headline: finalHeadline || undefined,
            subtitle: finalSubtitle || undefined,
            vertical: (typeof vertical === 'string' ? vertical : 'general') as StudioVertical,
            channelScope: typeof channelScope === 'string' ? channelScope : undefined,
            badgeText: finalBadge,
            priceTag: finalPriceTag,
            ctaLabel: finalCta,
            destinationUrl: finalDestUrl || undefined,
            accentColor: chosenAccent,
            colorOverrides: safeColorOverrides,
            textStyle: composeTextStyle,
            overlayPositions: composeOverlayPositions,
            hideTextOverlay: isPureVisualVideo,
            emitUnburnedCleanMaster: true,
            onProgress: (pct, stage) => {
              try {
                db.prepare('UPDATE ai_studio_jobs SET progress_pct = ?, stage_label = ? WHERE id = ?').run(
                  Math.max(5, Math.min(98, Math.round(pct))),
                  stage.slice(0, 120),
                  videoJobId
                );
              } catch {}
            },
          });
          await finalizeComposedVideo({
            videoAssetId,
            videoJobId,
            modeLabel: 'video_pure_ai',
            providerUsed: `wan_${wanResult.modelUsed}`,
            composed: wanResult,
            insertJobRow: false,
            preBilled,
          });
        } catch (bgErr) {
          const errMsg = bgErr instanceof Error ? bgErr.message : 'Erreur génération Wan 2.1.';
          try {
            refundComposedVideoBilling({
              userId,
              userRole,
              referenceId: videoAssetId,
              creditsToRefund: preBilled.totalPermanentCreditsSpent,
              monthlyToRefund: preBilled.totalMonthlySpent,
              note: `Remboursement automatique suite à échec Wan 2.1 (${errMsg.slice(0, 90)})`,
            });
          } catch {}
          try {
            db.prepare(
              `UPDATE ai_studio_jobs SET status = 'failed', progress_pct = 0, stage_label = 'Échec de génération', error_message = ?, completed_at = ? WHERE id = ?`
            ).run(errMsg, new Date().toISOString(), videoJobId);
            schedulePostgresTablesSync(['ai_studio_jobs'], 250);
          } catch {}
        }
      })();

      res.status(202).json({
        async: true,
        jobId: videoJobId,
        status: 'processing',
        progressPct: 5,
        stageLabel: 'Initialisation du moteur Wan 2.1...',
        estimatedCredits: totalRequiredCredits,
      });
      return;
    }

    const asyncModeLabel: AiStudioMode =
      resolvedVideoMode === 'storyboard' ? 'video_storyboard' : 'video_compose';
    const initialStageLabel =
      resolvedVideoMode === 'storyboard'
        ? 'Génération des scènes Storyboard...'
        : 'Rendu Vidéo 2.5D HD en cours...';
    const createdAt = new Date().toISOString();

    db.prepare(`
      INSERT INTO ai_studio_jobs (
        id, user_id, campaign_id, draft_id, mode, business_vertical, aspect_ratio,
        prompt_text, preserve_product_pixels, status, provider_used, cost_credits, is_free_trial,
        progress_pct, stage_label, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'processing', ?, ?, 0, 10, ?, ?)
    `).run(
      videoJobId,
      userId,
      resolvedBinding.resolvedCampaignId,
      resolvedBinding.resolvedDraftId,
      asyncModeLabel,
      typeof vertical === 'string' ? vertical : 'general',
      sourceRatio,
      `${sourceTitle} + ${audioTitle} (${asyncModeLabel})`,
      resolvedVideoMode === 'storyboard' ? 'whatsads_storyboard_pending' : 'whatsads_ffmpeg_25d_pending',
      totalRequiredCredits,
      initialStageLabel,
      createdAt
    );
    schedulePostgresTablesSync(['ai_studio_jobs'], 250);

    void (async () => {
      try {
        if (resolvedVideoMode === 'storyboard') {
          const variants = await generateStoryboardVariantScenes({
            prompt: String(prompt || sourceTitle || 'Présentation commerciale produit'),
            aspectRatio: sourceRatio,
            brandName: typeof brandName === 'string' ? brandName : undefined,
            vertical: (typeof vertical === 'string' ? vertical : 'general') as StudioVertical,
            baseSceneBuffer: imageBuffer!,
          });
          try {
            db.prepare('UPDATE ai_studio_jobs SET progress_pct = 55, stage_label = ? WHERE id = ?').run(
              'Assemblage vidéo Storyboard Multi-Scènes...',
              videoJobId
            );
          } catch {}
          const sceneBuffers = [imageBuffer!, ...variants];
          const composed = await composeMultiSceneStoryboardVideo({
            sceneBuffers,
            audioBuffer: audioBuffer!,
            voiceoverBuffer,
            aspectRatio: sourceRatio,
            durationSec: clampedDuration,
            transitionStyle: chosenTransition,
            brandName: finalBrand || undefined,
            headline: finalHeadline || undefined,
            subtitle: finalSubtitle || undefined,
            badgeText: finalBadge,
            priceTag: finalPriceTag,
            ctaLabel: finalCta,
            destinationUrl: finalDestUrl || undefined,
            accentColor: chosenAccent,
            colorOverrides: safeColorOverrides,
            textStyle: composeTextStyle,
            overlayPositions: composeOverlayPositions,
            productCutoutBase64: cutoutForParallax,
            hideTextOverlay: isPureVisualVideo,
            emitUnburnedCleanMaster: true,
          });
          await finalizeComposedVideo({
            videoAssetId,
            videoJobId,
            modeLabel: 'video_storyboard',
            providerUsed: variants.length > 0 ? 'whatsads_storyboard_flux' : 'whatsads_storyboard_local',
            composed,
            insertJobRow: false,
          });
          return;
        }

        try {
          db.prepare('UPDATE ai_studio_jobs SET progress_pct = 45, stage_label = ? WHERE id = ?').run(
            'Encodage MP4 2.5D + mixage audio...',
            videoJobId
          );
        } catch {}

        const composed = await compose25DCommercialVideo({
          imageBuffer: imageBuffer!,
          audioBuffer: audioBuffer!,
          voiceoverBuffer,
          aspectRatio: sourceRatio,
          durationSec: clampedDuration,
          motionPreset: chosenMotion,
          transitionStyle: chosenTransition,
          brandName: finalBrand || undefined,
          headline: finalHeadline || undefined,
          subtitle: finalSubtitle || undefined,
          badgeText: finalBadge,
          priceTag: finalPriceTag,
          ctaLabel: finalCta,
          destinationUrl: finalDestUrl || undefined,
          accentColor: chosenAccent,
          colorOverrides: safeColorOverrides,
          textStyle: composeTextStyle,
          overlayPositions: composeOverlayPositions,
          productCutoutBase64: cutoutForParallax,
          hideTextOverlay: isPureVisualVideo,
          emitUnburnedCleanMaster: true,
          motionConfig: resolvedMotionConfig,
        });

        await finalizeComposedVideo({
          videoAssetId,
          videoJobId,
          modeLabel: 'video_compose',
          providerUsed: 'whatsads_ffmpeg_25d_video',
          composed,
          insertJobRow: false,
        });
      } catch (bgErr) {
        const errMsg = bgErr instanceof Error ? bgErr.message : 'Erreur montage vidéo MP4.';
        try {
          db.prepare(
            `UPDATE ai_studio_jobs SET status = 'failed', progress_pct = 0, stage_label = 'Échec du montage vidéo', error_message = ?, completed_at = ? WHERE id = ?`
          ).run(errMsg, new Date().toISOString(), videoJobId);
          schedulePostgresTablesSync(['ai_studio_jobs'], 250);
        } catch {}
      }
    })();

    res.status(202).json({
      async: true,
      jobId: videoJobId,
      status: 'processing',
      progressPct: 10,
      stageLabel: initialStageLabel,
      estimatedCredits: totalRequiredCredits,
    });
    return;
  } catch (err: unknown) {
    res.status(mapStudioErrorStatus(err)).json({ error: err instanceof Error ? err.message : 'Erreur montage vidéo MP4.' });
  }
});

// 7b. Poll Asynchronous AI Studio Video Job Status (Wan 2.1 / Heavy Jobs)
aiStudioRouter.get('/jobs/:jobId', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      `ai_job_${req.params.jobId}`,
      ['ai_studio_jobs'],
      2_000
    );
    const db = getDb();
    const row = db
      .prepare('SELECT * FROM ai_studio_jobs WHERE id = ?')
      .get(req.params.jobId) as
      | {
          id: string;
          user_id: string;
          mode: string;
          status: string;
          progress_pct: number | null;
          stage_label: string | null;
          error_message: string | null;
          result_json: string | null;
          cost_credits: number;
          completed_at: string | null;
        }
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Tâche AI Studio introuvable.' });
      return;
    }
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    if (row.user_id !== req.user!.id && !isAdmin) {
      res.status(403).json({ error: 'Accès interdit à cette tâche.' });
      return;
    }

    let parsedResult: Record<string, unknown> = {};
    if (row.result_json) {
      try {
        parsedResult = JSON.parse(row.result_json);
      } catch {}
    }

    res.json({
      id: row.id,
      mode: row.mode,
      status: row.status,
      progressPct: Number(row.progress_pct ?? (row.status === 'completed' ? 100 : 0)),
      stageLabel: row.stage_label || null,
      errorMessage: row.error_message || null,
      costCredits: Number(row.cost_credits || 0),
      completedAt: row.completed_at,
      ...parsedResult,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suivi de la tâche.' });
  }
});

// 7c. 0-Credit Video Remix (Swap Music, Add/Swap Voice-over, or Update Overlay Text on Existing Master Video)
aiStudioRouter.post('/videos/:assetId/remix', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const db = getDb();
    const asset = db
      .prepare('SELECT * FROM ai_studio_assets WHERE id = ?')
      .get(req.params.assetId) as
      | {
          id: string;
          user_id: string;
          campaign_id: string | null;
          draft_id: string | null;
          asset_kind: string;
          title: string;
          mode: string;
          aspect_ratio: string;
          width: number | null;
          height: number | null;
          duration_sec: number | null;
          storage_purged: number;
          clean_data_base64: string | null;
          r2_clean_key: string | null;
          r2_preview_key: string | null;
          unlocked_media_asset_id: string | null;
          linked_audio_asset_id: string | null;
          motion_preset: string | null;
          expires_at: string | null;
          metadata_json: string;
        }
      | undefined;

    if (!asset || asset.asset_kind !== 'video') {
      res.status(404).json({ error: 'Vidéo AI Studio introuvable.' });
      return;
    }
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    if (asset.user_id !== req.user!.id && !isAdmin) {
      res.status(403).json({ error: 'Accès interdit à ce remix vidéo.' });
      return;
    }
    if (asset.storage_purged) {
      res.status(400).json({ error: 'Cette vidéo a expiré après 30 jours sur le serveur.' });
      return;
    }

    // Protect moderated/live campaigns from silent post-approval media mutation
    let linkedCampaign: { id: string; status: string; moderation_status: string } | undefined;
    if (asset.campaign_id) {
      linkedCampaign = db
        .prepare('SELECT id, status, moderation_status FROM campaigns WHERE id = ?')
        .get(asset.campaign_id) as { id: string; status: string; moderation_status: string } | undefined;
    }
    if (!linkedCampaign && asset.unlocked_media_asset_id) {
      const pattern = `%${asset.unlocked_media_asset_id}%`;
      linkedCampaign = db
        .prepare(
          `SELECT id, status, moderation_status FROM campaigns WHERE advertiser_user_id = ? AND (creative_json LIKE ? OR variants_json LIKE ?) LIMIT 1`
        )
        .get(asset.user_id, pattern, pattern) as { id: string; status: string; moderation_status: string } | undefined;
    }
    if (
      linkedCampaign &&
      !isAdmin &&
      (linkedCampaign.moderation_status === 'approved' ||
        ['active', 'completed', 'paused', 'stopping'].includes(linkedCampaign.status))
    ) {
      res.status(400).json({
        error:
          'Cette vidéo est liée à une campagne déjà validée ou en cours. Créez un nouveau brouillon pour générer une variante sans modifier le média validé.',
      });
      return;
    }

    let cleanVideoBuf: Buffer | null = null;
    let usedUnburnedMaster = false;
    // Prefer un-burned clean video master so text badges/CTA can be cleanly re-applied without double burn-in
    if (asset.clean_data_base64) {
      cleanVideoBuf = Buffer.from(asset.clean_data_base64, 'base64');
      usedUnburnedMaster = true;
    } else if (asset.r2_clean_key) {
      const rem = await fetchFromCloudflareR2(asset.r2_clean_key);
      if (rem) {
        cleanVideoBuf = rem.buffer;
        usedUnburnedMaster = true;
      }
    }
    if (!cleanVideoBuf && asset.unlocked_media_asset_id) {
      const m = db
        .prepare('SELECT data_base64, provider, public_id FROM media_assets WHERE id = ?')
        .get(asset.unlocked_media_asset_id) as
        | { data_base64: string | null; provider: string; public_id: string }
        | undefined;
      if (m?.data_base64) cleanVideoBuf = Buffer.from(m.data_base64, 'base64');
      else if (m?.public_id) {
        const rem = await fetchFromCloudflareR2(m.public_id, m.provider);
        if (rem) cleanVideoBuf = rem.buffer;
      }
    }
    if (!cleanVideoBuf) {
      res.status(404).json({ error: 'Fichier vidéo maître introuvable pour le remix.' });
      return;
    }

    const body = req.body ?? {};
    let meta: Record<string, unknown> = {};
    try {
      meta = JSON.parse(asset.metadata_json || '{}');
    } catch {}

    const duration = Math.max(3, Math.min(25, Number(asset.duration_sec || 12)));
    const explicitMuteAudio = body.audioTrackId === '' || Boolean(body.muteOriginalAudio);
    const nextAudioTrackId =
      typeof body.audioTrackId === 'string'
        ? body.audioTrackId
        : (asset.linked_audio_asset_id || '');
    const nextVoiceoverId =
      typeof body.voiceoverAssetId === 'string'
        ? body.voiceoverAssetId
        : typeof meta.voiceoverAssetId === 'string'
        ? meta.voiceoverAssetId
        : '';

    const musRes = nextAudioTrackId
      ? await resolveStudioAudioTrackBuffer({ userId: asset.user_id, trackId: nextAudioTrackId, durationSec: duration })
      : { buffer: null, title: 'Aucun fond musical' };
    const voRes = nextVoiceoverId
      ? await resolveStudioAudioTrackBuffer({ userId: asset.user_id, trackId: nextVoiceoverId, durationSec: duration, allowVoiceoverOnly: true })
      : { buffer: null, title: '' };

    // Prevent double text burn-in if video already had overlay baked and no separate unburned master exists
    const textOverlayLockedBecauseBaked = Boolean(!usedUnburnedMaster && meta.textOverlayBaked && !body.hideTextOverlay);
    const suppressRedundantTextOverlay =
      Boolean(body.hideTextOverlay) ||
      textOverlayLockedBecauseBaked;
    const remixColorOverrides: StudioColorOverrides | undefined =
      body.colorOverrides && typeof body.colorOverrides === 'object'
        ? body.colorOverrides
        : undefined;

    const remixPriceCurrency = normalizeCurrencyCode(
      typeof body.priceCurrency === 'string' && body.priceCurrency.trim()
        ? body.priceCurrency
        : getUserPrimaryCurrency(asset.user_id, 'XOF')
    );
    const remixed = await remixStudioVideoAudioAndOverlay({
      sourceVideoBuffer: cleanVideoBuf,
      audioBuffer: musRes.buffer,
      voiceoverBuffer: voRes.buffer,
      muteOriginalAudio: explicitMuteAudio,
      width: Number(asset.width || 720),
      height: Number(asset.height || 1280),
      durationSec: duration,
      brandName: body.brandName !== undefined ? String(body.brandName || '') : undefined,
      headline: body.headline !== undefined ? String(body.headline || '') : undefined,
      subtitle: body.subtitle !== undefined ? String(body.subtitle || '') : undefined,
      badgeText: body.badgeText !== undefined ? String(body.badgeText || '') : undefined,
      priceTag:
        body.priceTag !== undefined
          ? formatStudioPriceLabel(String(body.priceTag || ''), remixPriceCurrency)
          : undefined,
      ctaLabel: body.ctaLabel !== undefined ? String(body.ctaLabel || '') : undefined,
      destinationUrl: body.destinationUrl !== undefined ? String(body.destinationUrl || '') : undefined,
      accentColor: typeof body.accentColor === 'string' ? body.accentColor : undefined,
      colorOverrides: remixColorOverrides,
      textStyle: body.textStyle && typeof body.textStyle === 'object' ? clampStudioTextStyle(body.textStyle) : undefined,
      overlayPositions: body.overlayPositions && typeof body.overlayPositions === 'object' ? clampStudioLayerPositions(body.overlayPositions) : undefined,
      hideTextOverlay: suppressRedundantTextOverlay,
    });

    const previewRemixedBuffer = await generateWatermarkedPreviewVideo(
      remixed.buffer,
      remixed.width,
      remixed.height
    );

    const prevMedia = asset.unlocked_media_asset_id
      ? (db
          .prepare('SELECT provider, public_id FROM media_assets WHERE id = ?')
          .get(asset.unlocked_media_asset_id) as { provider: string; public_id: string } | undefined)
      : undefined;

    const now = new Date().toISOString();
    const mediaId = asset.unlocked_media_asset_id || randomUUID();
    const objectKey = `whatsads/ads/${asset.user_id}/${mediaId}_${Date.now()}_remix_studio.mp4`;
    const previewKey = asset.r2_preview_key || `whatsads/studio-temp/${asset.user_id}/${asset.id}_preview.mp4`;

    const [r2Clean, r2Prev] = await Promise.all([
      uploadBufferToCloudflareR2({ key: objectKey, buffer: remixed.buffer, contentType: 'video/mp4' }),
      uploadBufferToCloudflareR2({ key: previewKey, buffer: previewRemixedBuffer, contentType: 'video/mp4' }),
    ]);

    const guardedUrl = `/api/v1/campaigns/media/asset/${mediaId}`;
    const updatedMeta: Record<string, unknown> = {
      ...meta,
      audioTrackId: nextAudioTrackId || null,
      voiceoverAssetId: nextVoiceoverId || null,
      audioTitle: voRes.buffer ? `${musRes.title} + Voix (${voRes.title})` : musRes.title,
      ...(body.brandName !== undefined ? { brandName: String(body.brandName || '').slice(0, 60) } : {}),
      ...(body.headline !== undefined ? { headline: String(body.headline || '').slice(0, 80) } : {}),
      ...(body.subtitle !== undefined ? { subtitle: String(body.subtitle || '').slice(0, 140) } : {}),
      ...(body.badgeText !== undefined ? { badgeText: String(body.badgeText || '').slice(0, 26) } : {}),
      ...(body.priceTag !== undefined ? { priceTag: String(body.priceTag || '').slice(0, 32) || null } : {}),
      ...(body.ctaLabel !== undefined ? { ctaLabel: String(body.ctaLabel || '').slice(0, 36) } : {}),
      ...(body.destinationUrl !== undefined ? { destinationUrl: String(body.destinationUrl || '').slice(0, 260) } : {}),
      ...(typeof body.accentColor === 'string' ? { accentColor: body.accentColor } : {}),
      hideTextOverlay: suppressRedundantTextOverlay,
      textOverlayBaked: suppressRedundantTextOverlay
        ? (textOverlayLockedBecauseBaked ? Boolean(meta.textOverlayBaked) : false)
        : Boolean(remixed.hasOverlayBaked),
      hasUnburnedMaster: usedUnburnedMaster || Boolean(meta.hasUnburnedMaster),
      lastRemixedAt: now,
    };

    try {
      withTransaction((txDb) => {
        if (asset.unlocked_media_asset_id) {
          txDb.prepare(
            `UPDATE media_assets SET provider = ?, public_id = ?, data_base64 = NULL, size_bytes = ? WHERE id = ?`
          ).run(r2Clean.provider, objectKey, remixed.buffer.byteLength, mediaId);
        } else {
          txDb.prepare(`
            INSERT INTO media_assets (id, owner_user_id, provider, public_id, secure_url, data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at)
            VALUES (?, ?, ?, ?, ?, NULL, 'video', 'video/mp4', ?, 'approved', ?)
          `).run(mediaId, asset.user_id, r2Clean.provider, objectKey, guardedUrl, remixed.buffer.byteLength, now);
        }

        txDb.prepare(`
          UPDATE ai_studio_assets
          SET unlocked_media_asset_id = ?,
              unlocked_url = ?,
              linked_audio_asset_id = ?,
              preview_data_base64 = NULL,
              r2_preview_key = ?,
              thumbnail_preview_base64 = COALESCE(?, thumbnail_preview_base64),
              size_bytes = ?,
              metadata_json = ?
          WHERE id = ?
        `).run(
          mediaId,
          guardedUrl,
          nextAudioTrackId || null,
          previewKey,
          remixed.thumbnailBase64 || null,
          remixed.buffer.byteLength,
          JSON.stringify(updatedMeta),
          asset.id
        );
      });
    } catch (txErr) {
      if (r2Clean.uploaded) {
        await deleteFromCloudflareR2(objectKey, r2Clean.provider).catch(() => {});
      }
      throw txErr;
    }

    if (prevMedia?.public_id && prevMedia.public_id !== objectKey) {
      await deleteFromCloudflareR2(prevMedia.public_id, prevMedia.provider).catch(() => {});
    }

    schedulePostgresTablesSync(['media_assets', 'ai_studio_assets'], 250);

    res.json({
      remixed: true,
      creditsSpent: 0,
      textOverlayApplied: !suppressRedundantTextOverlay,
      textOverlayLockedBecauseBaked,
      video: {
        id: asset.id,
        mediaAssetId: mediaId,
        campaignId: asset.campaign_id,
        draftId: asset.draft_id,
        previewUrl: `/api/v1/ai-studio/preview/${asset.id}`,
        secureUrl: guardedUrl,
        title: asset.title,
        mode: asset.mode,
        aspectRatio: asset.aspect_ratio,
        width: remixed.width,
        height: remixed.height,
        durationSec: remixed.durationSec,
        sizeBytes: remixed.buffer.byteLength,
        audioTitle: updatedMeta.audioTitle,
        hideTextOverlay: Boolean(updatedMeta.hideTextOverlay),
        expiresAt: asset.expires_at,
        thumbnailPreviewDataUrl: remixed.thumbnailBase64 ? `data:image/jpeg;base64,${remixed.thumbnailBase64}` : null,
      },
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur remix vidéo.' });
  }
});

// 7d. Voice-Over Studio: Free Microphone Recording OR Paid Gemini TTS Voiceover
aiStudioRouter.post('/voiceover', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const cfg = getAiStudioAdminConfig();
    if (!cfg.enabled) {
      res.status(503).json({ error: 'AI Studio est temporairement en maintenance.' });
      return;
    }

    const userId = req.user!.id;
    const userRole = req.user!.role;
    const body = req.body ?? {};
    const db = getDb();
    ensureAiStudioWallet(userId);

    const startOfMonth = `${new Date().toISOString().slice(0, 7)}-01T00:00:00.000Z`;
    const monthJobs = db
      .prepare("SELECT COUNT(*) as cnt FROM ai_studio_jobs WHERE user_id = ? AND created_at >= ? AND status != 'failed'")
      .get(userId, startOfMonth) as { cnt: number };

    if (Number(monthJobs.cnt || 0) >= cfg.maxMonthlyGenerationsPerUser) {
      res.status(429).json({
        error: `Plafond mensuel de sécurité atteint (${cfg.maxMonthlyGenerationsPerUser} générations/mois).`,
      });
      return;
    }

    let resolvedBinding: { resolvedCampaignId: string | null; resolvedDraftId: string | null };
    try {
      resolvedBinding = assertValidStudioCampaignBinding({
        userId,
        userRole,
        campaignId: typeof body.campaignId === 'string' ? body.campaignId : null,
        draftId: typeof body.draftId === 'string' ? body.draftId : null,
      });
    } catch (bindErr) {
      res.status(400).json({
        error: bindErr instanceof Error ? bindErr.message : 'Action liée à une campagne requise.',
        campaignBindingRequired: true,
      });
      return;
    }

    const source: 'mic_upload' | 'gemini_tts' = body.source === 'gemini_tts' ? 'gemini_tts' : 'mic_upload';
    let mp3Buffer: Buffer;
    let durationSec = 10;
    let title = String(body.title || '').trim().slice(0, 72);
    let creditsSpent = 0;
    let providerUsed = 'whatsads_mic_voiceover';

    if (source === 'mic_upload') {
      const rawB64 = typeof body.audioBase64 === 'string' ? body.audioBase64 : '';
      if (!rawB64) {
        res.status(400).json({ error: 'Enregistrement audio manquant.' });
        return;
      }
      const cleanB64 = rawB64.includes(',') ? rawB64.split(',')[1] : rawB64;
      const converted = await transcodeUploadedVoiceoverToMp3({
        rawBuffer: Buffer.from(cleanB64, 'base64'),
        mimeType: typeof body.mimeType === 'string' ? body.mimeType : 'audio/webm',
      });
      mp3Buffer = converted.buffer;
      durationSec = converted.durationSec;
      if (!title) title = `Voix Micro (${durationSec}s)`;
    } else {
      try {
        assertCanAffordVoiceoverTts({ userId, userRole });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Accès voix off IA refusé.';
        const lower = msg.toLowerCase();
        res
          .status(
            lower.includes('limite')
              ? 429
              : lower.includes('désactiv') || lower.includes('suspendu')
              ? 403
              : 402
          )
          .json({ error: msg });
        return;
      }
      const tts = await generateVoiceoverWithGeminiTts({
        scriptText: String(body.scriptText || ''),
        language: typeof body.language === 'string' ? body.language : 'fr',
        voice: typeof body.voice === 'string' ? (body.voice as 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr') : 'Kore',
        styleHint: typeof body.styleHint === 'string' ? body.styleHint : undefined,
      });
      mp3Buffer = tts.buffer;
      durationSec = tts.durationSec;
      if (!title) title = `Voix IA ${tts.voiceUsed} (${durationSec}s)`;
      providerUsed = `gemini_tts_${tts.voiceUsed}`;
    }

    const assetId = randomUUID();
    const jobId = randomUUID();
    const mediaId = randomUUID();
    const now = new Date().toISOString();
    const retentionDays = Math.max(7, cfg.retentionDays || 30);
    const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString();

    const objectKey = `whatsads/ads/${userId}/${mediaId}_voiceover.mp3`;
    const r2 = await uploadBufferToCloudflareR2({
      key: objectKey,
      buffer: mp3Buffer,
      contentType: 'audio/mpeg',
    });
    const proxyUrl = `/api/v1/ai-studio/audio/${assetId}/stream`;
    const voiceoverMode = source === 'mic_upload' ? 'voiceover_mic' : 'voiceover_tts';

    try {
      withTransaction((txDb) => {
        if (source === 'gemini_tts') {
          const charge = consumeVoiceoverTtsCredits({
            userId,
            userRole,
            referenceId: assetId,
          });
          creditsSpent = charge.creditsSpent;
        }

        txDb.prepare(`
          INSERT INTO media_assets (
            id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
            data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at
          ) VALUES (?, ?, ?, ?, ?, NULL, NULL, 'audio', 'audio/mpeg', ?, 'approved', ?)
        `).run(mediaId, userId, r2.provider, objectKey, proxyUrl, mp3Buffer.byteLength, now);

        txDb.prepare(`
          INSERT INTO ai_studio_jobs (
            id, user_id, campaign_id, draft_id, mode, business_vertical, aspect_ratio,
            prompt_text, preserve_product_pixels, status, provider_used, cost_credits, is_free_trial, progress_pct, stage_label, created_at, completed_at
          ) VALUES (?, ?, ?, ?, ?, 'general', '1:1', ?, 1, 'completed', ?, ?, 0, 100, 'Voix off prête', ?, ?)
        `).run(jobId, userId, resolvedBinding.resolvedCampaignId, resolvedBinding.resolvedDraftId, voiceoverMode, title, providerUsed, creditsSpent, now, now);

        txDb.prepare(`
          INSERT INTO ai_studio_assets (
            id, job_id, user_id, campaign_id, draft_id, asset_kind, title, mode, aspect_ratio,
            mime_type, duration_sec, size_bytes, status, is_free_preview,
            unlocked_media_asset_id, unlocked_url, expires_at, storage_purged, metadata_json, created_at, unlocked_at
          ) VALUES (?, ?, ?, ?, ?, 'audio', ?, ?, '1:1', 'audio/mpeg', ?, ?, 'unlocked', 0, ?, ?, ?, 0, ?, ?, ?)
        `).run(
          assetId,
          jobId,
          userId,
          resolvedBinding.resolvedCampaignId,
          resolvedBinding.resolvedDraftId,
          title,
          voiceoverMode,
          durationSec,
          mp3Buffer.byteLength,
          mediaId,
          proxyUrl,
          expiresAt,
          JSON.stringify({ source, trackType: 'voiceover', providerUsed }),
          now,
          now
        );

        txDb.prepare('UPDATE ai_studio_wallets SET total_generations = total_generations + 1, updated_at = ? WHERE user_id = ?').run(
          now,
          userId
        );
      });
    } catch (txErr) {
      if (r2.uploaded) {
        await deleteFromCloudflareR2(objectKey).catch(() => {});
      }
      throw txErr;
    }

    schedulePostgresTablesSync(['media_assets', 'ai_studio_jobs', 'ai_studio_assets', 'ai_studio_wallets', 'ai_studio_transactions'], 250);

    res.status(201).json({
      voiceover: {
        id: assetId,
        title,
        source,
        durationSec,
        creditsSpent,
        audioUrl: proxyUrl,
        mimeType: 'audio/mpeg',
        downloadable: false,
        createdAt: now,
      },
    });
  } catch (err: unknown) {
    res.status(mapStudioErrorStatus(err)).json({ error: err instanceof Error ? err.message : 'Erreur création voix off.' });
  }
});

// 8. List User Studio Library (Metadata + Watermarked Preview + Post-Publication 1-Time Download Eligibility)
aiStudioRouter.get('/assets', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      `ai_assets_${req.user!.id}`,
      ['ai_studio_assets', 'campaigns', 'reservations'],
      10_000
    );
    const db = getDb();
    const wallet = ensureAiStudioWallet(req.user!.id);
    const onlyUnlocked = req.query.unlocked === '1';
    const sql = onlyUnlocked
      ? `SELECT id, user_id, job_id, campaign_id, draft_id, asset_kind, title, mode, aspect_ratio, mime_type, width, height, duration_sec, size_bytes, status, unlocked_media_asset_id, unlocked_url, linked_audio_asset_id, thumbnail_preview_base64, template_id, motion_preset, expires_at, purged_at, storage_purged, download_count, download_consumed, last_downloaded_at, metadata_json, created_at, unlocked_at
         FROM ai_studio_assets
         WHERE user_id = ? AND status = 'unlocked'
         ORDER BY created_at DESC LIMIT 60`
      : `SELECT id, user_id, job_id, campaign_id, draft_id, asset_kind, title, mode, aspect_ratio, mime_type, width, height, duration_sec, size_bytes, status, unlocked_media_asset_id, unlocked_url, linked_audio_asset_id, thumbnail_preview_base64, template_id, motion_preset, expires_at, purged_at, storage_purged, download_count, download_consumed, last_downloaded_at, metadata_json, created_at, unlocked_at
         FROM ai_studio_assets
         WHERE user_id = ? AND status != 'archived'
         ORDER BY created_at DESC LIMIT 60`;

    const rows = db.prepare(sql).all(req.user!.id) as Array<{
      id: string;
      user_id: string;
      job_id: string | null;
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
      unlocked_url: string | null;
      linked_audio_asset_id: string | null;
      thumbnail_preview_base64: string | null;
      template_id: string | null;
      motion_preset: string | null;
      expires_at: string | null;
      purged_at: string | null;
      storage_purged: number;
      download_count: number;
      download_consumed: number;
      last_downloaded_at: string | null;
      metadata_json: string;
      created_at: string;
      unlocked_at: string | null;
    }>;

    res.json({
      assets: rows.map((r) => {
        let meta: Record<string, unknown> = {};
        try {
          meta = JSON.parse(r.metadata_json || '{}');
        } catch {}
        const downloadStatus = getAiStudioAssetDownloadEligibility(r);
        const safeProxyUrl =
          r.storage_purged || r.asset_kind === 'audio' || !r.unlocked_media_asset_id
            ? null
            : `/api/v1/campaigns/media/asset/${r.unlocked_media_asset_id}`;
        return {
          id: r.id,
          jobId: r.job_id,
          campaignId: downloadStatus.campaignId || r.campaign_id,
          draftId: r.draft_id,
          assetKind: r.asset_kind,
          title: r.title,
          mode: r.mode,
          aspectRatio: r.aspect_ratio,
          mimeType: r.mime_type,
          width: r.width,
          height: r.height,
          durationSec: r.duration_sec,
          sizeBytes: Number(r.size_bytes || 0),
          status: r.status,
          unlockCostCredits: computeUnlockCreditCost({
            mode: r.mode,
            assetKind: r.asset_kind,
            planCode: wallet.planCode,
          }),
          previewUrl:
            r.asset_kind === 'audio'
              ? `/api/v1/ai-studio/audio/${r.id}/stream`
              : `/api/v1/ai-studio/preview/${r.id}`,
          thumbnailPreviewDataUrl: r.thumbnail_preview_base64 ? `data:image/jpeg;base64,${r.thumbnail_preview_base64}` : null,
          unlockedMediaAssetId: r.unlocked_media_asset_id,
          unlockedUrl: safeProxyUrl,
          linkedAudioAssetId: r.linked_audio_asset_id,
          templateId: r.template_id,
          motionPreset: r.motion_preset,
          expiresAt: r.expires_at,
          purgedAt: r.purged_at,
          storagePurged: Boolean(r.storage_purged),
          downloadStatus,
          artDirection: (meta.artDirection as Record<string, unknown> | undefined) || undefined,
          hideTextOverlay: Boolean(meta.hideTextOverlay),
          metadata: meta,
          createdAt: r.created_at,
          unlockedAt: r.unlocked_at,
        };
      }),
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement bibliothèque.' });
  }
});

// 8b. Single-Use HD Download (Unlocked ONLY when campaign is validated AND published by >=1 publisher; NEVER audio alone)
aiStudioRouter.get('/assets/:assetId/download', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      `ai_dl_${req.user!.id}`,
      ['ai_studio_assets', 'campaigns', 'reservations', 'worth_proofs', 'media_assets'],
      5_000
    );
    const db = getDb();
    const asset = db
      .prepare('SELECT * FROM ai_studio_assets WHERE id = ?')
      .get(req.params.assetId) as
      | {
          id: string;
          user_id: string;
          campaign_id: string | null;
          draft_id: string | null;
          asset_kind: string;
          title: string;
          mime_type: string;
          status: string;
          storage_purged: number;
          clean_data_base64: string | null;
          r2_clean_key: string | null;
          unlocked_media_asset_id: string | null;
          download_count: number;
          download_consumed: number;
          last_downloaded_at: string | null;
        }
      | undefined;

    if (!asset) {
      res.status(404).json({ error: 'Création AI Studio introuvable.' });
      return;
    }

    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    if (asset.user_id !== req.user!.id && !isAdmin) {
      res.status(403).json({ error: 'Accès interdit à ce téléchargement.' });
      return;
    }

    if (asset.asset_kind === 'audio') {
      res.status(403).json({
        error:
          'Une piste audio seule n’est jamais téléchargeable. Mixez-la dans une vidéo AI Studio pour récupérer le fichier vidéo + son complet après publication.',
      });
      return;
    }

    const eligibility = getAiStudioAssetDownloadEligibility(asset);
    if (!isAdmin && !eligibility.canDownloadOnce) {
      res.status(eligibility.downloadConsumed ? 410 : 403).json({
        error: eligibility.lockReason || 'Téléchargement non autorisé avant publication de la campagne.',
        eligibility,
      });
      return;
    }

    const now = new Date().toISOString();
    let claimedSingleUse = false;
    if (!isAdmin) {
      const claimRes = db
        .prepare(
          `UPDATE ai_studio_assets
           SET download_count = COALESCE(download_count, 0) + 1,
               download_consumed = 1,
               last_downloaded_at = ?,
               campaign_id = COALESCE(campaign_id, ?)
           WHERE id = ? AND COALESCE(download_consumed, 0) = 0`
        )
        .run(now, eligibility.campaignId, asset.id);
      if (claimRes.changes === 0) {
        res.status(410).json({
          error: 'Téléchargement unique déjà effectué pour ce média.',
        });
        return;
      }
      claimedSingleUse = true;
    }

    const rollbackSingleUseClaim = () => {
      if (!claimedSingleUse) return;
      try {
        db.prepare(
          `UPDATE ai_studio_assets
           SET download_count = MAX(0, COALESCE(download_count, 0) - 1),
               download_consumed = 0,
               last_downloaded_at = ?
           WHERE id = ?`
        ).run(asset.last_downloaded_at, asset.id);
      } catch {}
    };

    let cleanBuf: Buffer | null = null;
    let resolvedMime = asset.mime_type || (asset.asset_kind === 'video' ? 'video/mp4' : 'image/png');

    try {
      if (asset.unlocked_media_asset_id) {
        const m = db
          .prepare('SELECT data_base64, mime_type, provider, public_id FROM media_assets WHERE id = ?')
          .get(asset.unlocked_media_asset_id) as
          | { data_base64: string | null; mime_type: string; provider: string; public_id: string }
          | undefined;
        if (m?.data_base64) {
          cleanBuf = Buffer.from(m.data_base64, 'base64');
          resolvedMime = m.mime_type || resolvedMime;
        } else if (m?.public_id) {
          const remote = await fetchFromCloudflareR2(m.public_id, m.provider);
          if (remote) {
            cleanBuf = remote.buffer;
            resolvedMime = m.mime_type || remote.contentType || resolvedMime;
          }
        }
      }

      if (!cleanBuf && asset.clean_data_base64) {
        cleanBuf = Buffer.from(asset.clean_data_base64, 'base64');
      } else if (!cleanBuf && asset.r2_clean_key) {
        const remoteClean = await fetchFromCloudflareR2(asset.r2_clean_key);
        if (remoteClean) cleanBuf = remoteClean.buffer;
      }

      if (!cleanBuf) {
        rollbackSingleUseClaim();
        res.status(404).json({ error: 'Fichier maître introuvable ou expiré sur le serveur.' });
        return;
      }

      const ext = asset.asset_kind === 'video' ? 'mp4' : resolvedMime.includes('jpeg') ? 'jpg' : 'png';
      const safeSlug =
        (asset.title || 'whatsads-media')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '')
          .slice(0, 48) || 'whatsads-media';

      res.setHeader('Content-Type', resolvedMime);
      res.setHeader('Content-Length', String(cleanBuf.byteLength));
      res.setHeader('Content-Disposition', `attachment; filename="${safeSlug}-hd.${ext}"`);
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'AI_STUDIO_ONE_TIME_DOWNLOAD',
        targetType: 'ai_studio_assets',
        targetId: asset.id,
        details: {
          assetKind: asset.asset_kind,
          campaignId: eligibility.campaignId,
          publishedPostsCount: eligibility.publishedPostsCount,
          isAdminBypass: isAdmin,
        },
      });

      if (claimedSingleUse) {
        schedulePostgresTablesSync(['ai_studio_assets'], 200);
      }

      res.send(cleanBuf);
    } catch (sendErr) {
      rollbackSingleUseClaim();
      throw sendErr;
    }
  } catch (err: unknown) {
    if (!res.headersSent) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur téléchargement HD unique.' });
    }
  }
});

aiStudioRouter.delete('/assets/:assetId', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const db = getDb();
    const existing = db
      .prepare('SELECT user_id, campaign_id, draft_id, r2_preview_key, r2_clean_key, unlocked_media_asset_id FROM ai_studio_assets WHERE id = ?')
      .get(req.params.assetId) as
      | {
          user_id: string;
          campaign_id: string | null;
          draft_id: string | null;
          r2_preview_key: string | null;
          r2_clean_key: string | null;
          unlocked_media_asset_id: string | null;
        }
      | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Création introuvable.' });
      return;
    }
    if (existing.user_id !== req.user!.id && !ADMIN_ROLES.includes(req.user!.role)) {
      res.status(403).json({ error: 'Accès interdit.' });
      return;
    }

    const assetPattern = `%${req.params.assetId}%`;
    const mediaPattern = existing.unlocked_media_asset_id ? `%${existing.unlocked_media_asset_id}%` : null;

    const usedInCampaign = Boolean(
      (existing.campaign_id &&
        db
          .prepare("SELECT id FROM campaigns WHERE id = ? AND status IN ('active', 'pending_review', 'paused', 'stopping', 'completed') LIMIT 1")
          .get(existing.campaign_id)) ||
        db
          .prepare("SELECT id FROM campaigns WHERE status IN ('active', 'pending_review', 'paused', 'stopping', 'completed') AND (creative_json LIKE ? OR variants_json LIKE ?) LIMIT 1")
          .get(assetPattern, assetPattern) ||
        (mediaPattern &&
          db
            .prepare("SELECT id FROM campaigns WHERE status IN ('active', 'pending_review', 'paused', 'stopping', 'completed') AND (creative_json LIKE ? OR variants_json LIKE ?) LIMIT 1")
            .get(mediaPattern, mediaPattern))
    );

    const usedInDraft = Boolean(
      (existing.draft_id && db.prepare('SELECT id FROM campaign_drafts WHERE id = ? LIMIT 1').get(existing.draft_id)) ||
        db.prepare('SELECT id FROM campaign_drafts WHERE payload_json LIKE ? LIMIT 1').get(assetPattern) ||
        (mediaPattern && db.prepare('SELECT id FROM campaign_drafts WHERE payload_json LIKE ? LIMIT 1').get(mediaPattern))
    );

    if (usedInCampaign || usedInDraft) {
      if (existing.r2_clean_key && existing.r2_clean_key !== existing.r2_preview_key) {
        await deleteFromCloudflareR2(existing.r2_clean_key).catch(() => {});
      }
      db.prepare(
        `UPDATE ai_studio_assets
         SET status = 'archived',
             clean_data_base64 = NULL,
             r2_clean_key = NULL
         WHERE id = ?`
      ).run(req.params.assetId);
      schedulePostgresTablesSync(['ai_studio_assets'], 250);
      res.json({ deleted: true, archivedForActiveCampaign: true });
      return;
    }

    if (existing.r2_preview_key) await deleteFromCloudflareR2(existing.r2_preview_key).catch(() => {});
    if (existing.r2_clean_key && existing.r2_clean_key !== existing.r2_preview_key) {
      await deleteFromCloudflareR2(existing.r2_clean_key).catch(() => {});
    }

    let deletedMediaId: string | null = null;
    if (existing.unlocked_media_asset_id) {
      const mediaRow = db
        .prepare('SELECT id, provider, public_id FROM media_assets WHERE id = ?')
        .get(existing.unlocked_media_asset_id) as
        | { id: string; provider: string; public_id: string }
        | undefined;
      if (mediaRow?.public_id) {
        await deleteFromCloudflareR2(mediaRow.public_id, mediaRow.provider).catch(() => {});
      }
      if (mediaRow) deletedMediaId = mediaRow.id;
    }

    db.prepare('DELETE FROM ai_studio_assets WHERE id = ?').run(req.params.assetId);
    await deleteRemotePostgresRow('ai_studio_assets', req.params.assetId);
    if (deletedMediaId) {
      db.prepare('DELETE FROM media_assets WHERE id = ?').run(deletedMediaId);
      await deleteRemotePostgresRow('media_assets', deletedMediaId);
    }
    res.json({ deleted: true });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression création.' });
  }
});

// 9. Admin Configuration, Provider Health (booleans only), Pricing Matrix, Templates & Analytics
aiStudioRouter.get('/admin/config', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureSeededOfficialAudioTracks();
    const db = getDb();
    const config = getAiStudioAdminConfig();
    const providerHealth = await getProviderHealthStatus();
    const templatesRawSummary = getStudioTemplatesSummary();
    const templatesSummary = {
      officialTotal: templatesRawSummary.officialCount,
      communityTotal: templatesRawSummary.communityRemixCount,
      adminCuratedTotal: templatesRawSummary.adminCuratedCount,
      total: templatesRawSummary.totalCount,
      sectorCount: templatesRawSummary.sectorCount,
    };
    const audioCatalogCount = getAudioCatalogCount();
    const audioCounts = getAudioCatalogTrackTypeCounts();

    const currencyPreviews = SUPPORTED_CURRENCY_CODES.map((cur) =>
      getStudioPricingCatalogForCurrency(cur)
    );

    const statsRow = db
      .prepare(
        `SELECT
          (SELECT COUNT(*) FROM ai_studio_jobs) as total_jobs,
          (SELECT COUNT(*) FROM ai_studio_assets WHERE status = 'unlocked') as total_unlocked,
          (SELECT COUNT(*) FROM ai_studio_assets WHERE status = 'preview_locked') as total_locked,
          (SELECT COUNT(*) FROM ai_studio_assets WHERE COALESCE(storage_purged, 0) = 1) as total_purged,
          (SELECT COUNT(*) FROM ai_studio_wallets WHERE free_trial_used > 0) as total_free_trials,
          (SELECT COUNT(*) FROM ai_studio_wallets WHERE plan_code != 'free') as active_subscribers`
      )
      .get() as {
      total_jobs: number;
      total_unlocked: number;
      total_locked: number;
      total_purged: number;
      total_free_trials: number;
      active_subscribers: number;
    };

    const revenueRows = db
      .prepare(
        `SELECT currency, SUM(amount_minor) as total_minor, COUNT(*) as tx_count
         FROM ai_studio_transactions
         WHERE tx_kind IN ('credit_pack', 'subscription') AND amount_minor > 0
         GROUP BY currency`
      )
      .all() as Array<{ currency: string; total_minor: number; tx_count: number }>;

    const topModes = db
      .prepare(
        `SELECT mode, COUNT(*) as cnt
         FROM ai_studio_jobs
         GROUP BY mode
         ORDER BY cnt DESC`
      )
      .all() as Array<{ mode: string; cnt: number }>;

    const officialTracksRaw = db
      .prepare(
        `SELECT id, title, COALESCE(track_type, 'musique') as track_type, mood,
                COALESCE(genre, '') as genre, COALESCE(source_engine, 'polyphonic_studio') as source_engine,
                r2_key, bpm, duration_sec, audio_url, active, created_at
         FROM ai_studio_audio_tracks
         WHERE id NOT LIKE 'wa_cat_%'
         ORDER BY created_at DESC LIMIT 60`
      )
      .all() as Array<Record<string, unknown> & { id: string }>;

    const officialTracks = officialTracksRaw.map((t) => ({
      ...t,
      audio_url: `/api/v1/ai-studio/audio/${t.id}/stream`,
    }));

    const customBackdrops = listCustomBackdrops({ includeInactive: true });
    const adminTemplates = listAdminCustomTemplates();

    res.json({
      config,
      providerHealth,
      templatesSummary,
      audioCatalogCount,
      audioCounts,
      currencyPreviews,
      analytics: {
        totalJobs: Number(statsRow.total_jobs || 0),
        totalUnlocked: Number(statsRow.total_unlocked || 0),
        totalLocked: Number(statsRow.total_locked || 0),
        totalPurged: Number(statsRow.total_purged || 0),
        totalFreeTrials: Number(statsRow.total_free_trials || 0),
        activeSubscribers: Number(statsRow.active_subscribers || 0),
        revenueByCurrency: revenueRows.map((r) => ({
          currency: r.currency,
          totalMinor: Number(r.total_minor || 0),
          formattedTotal: formatSmartCurrencyAmount(Number(r.total_minor || 0), r.currency),
          txCount: Number(r.tx_count || 0),
        })),
        topModes,
      },
      officialTracks,
      customBackdrops,
      adminTemplates,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur admin AI Studio.' });
  }
});

aiStudioRouter.put('/admin/config', authenticateSession, requireRoles(...ADMIN_ROLES), (req: AuthRequest, res) => {
  try {
    const updated = updateAiStudioAdminConfig(req.body ?? {});
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'AI_STUDIO_CONFIG_UPDATED',
      targetType: 'system_settings',
      targetId: 'ai_studio_config_json',
      details: { ...updated } as Record<string, unknown>,
    });
    res.json({ config: updated });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de mettre à jour AI Studio.' });
  }
});

aiStudioRouter.post('/admin/purge-expired', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const result = await purgeExpiredAiStudioMediaFiles();
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'AI_STUDIO_RETENTION_PURGE',
      targetType: 'ai_studio_assets',
      targetId: 'retention_30d',
      details: result,
    });
    res.json(result);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur purge stockage 30 jours.' });
  }
});

// Admin AI / Polyphonic Track Generation -> R2 Storage
aiStudioRouter.post('/admin/audio-tracks', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const { title, trackType, mood, genre, sectorTags, bpm, durationSec, engine, prompt, model } = req.body ?? {};
    const cleanMood = ALLOWED_AUDIO_MOODS.has(mood) ? (mood as StudioAudioMood) : 'afrobeats_upbeat';
    const cleanType: AudioTrackType = trackType === 'instru' ? 'instru' : 'musique';
    const chosenEngine = engine === 'lyria_ai' ? 'lyria_ai' : 'polyphonic_studio';
    const cleanTitle = String(
      title || `${cleanType === 'instru' ? 'Instru' : 'Musique'} ${cleanMood.replace(/_/g, ' ')}`
    ).slice(0, 80);

    let generatedBuffer: Buffer;
    let finalBpm = bpm ? Number(bpm) : 116;
    let finalDuration = Number(durationSec || 15);
    let lyricsOrPrompt: string | null = null;

    if (chosenEngine === 'lyria_ai') {
      const lyriaRes = await generateMusicTrackWithLyria({
        prompt: String(prompt || cleanTitle),
        mood: cleanMood,
        trackType: cleanType,
        bpm: bpm ? Number(bpm) : undefined,
        durationSec: Number(durationSec || 30),
        model: model === 'lyria-3-pro-preview' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview',
      });
      generatedBuffer = lyriaRes.buffer;
      finalBpm = lyriaRes.bpm;
      finalDuration = lyriaRes.durationSec;
      lyricsOrPrompt = lyriaRes.lyricsOrPrompt;
    } else {
      const synth = await synthesizeStudioAudioBuffer({
        mood: cleanMood,
        durationSec: Number(durationSec || 15),
        bpm: bpm ? Number(bpm) : undefined,
        trackType: cleanType,
      });
      generatedBuffer = synth.buffer;
      finalBpm = synth.bpm;
      finalDuration = synth.durationSec;
      lyricsOrPrompt = prompt ? String(prompt).slice(0, 400) : null;
    }

    const id = `wa_track_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const r2Key = `whatsads/studio-audio/${id}.mp3`;
    const r2 = await uploadBufferToCloudflareR2({
      key: r2Key,
      buffer: generatedBuffer,
      contentType: 'audio/mpeg',
    });
    const audioUrl = `/api/v1/ai-studio/audio/${id}/stream`;

    const cleanGenre = String(
      genre || (cleanType === 'instru' ? AUDIO_MOOD_METADATA[cleanMood].genreInstru : AUDIO_MOOD_METADATA[cleanMood].genreMusique)
    ).slice(0, 60);
    const cleanSectors = Array.isArray(sectorTags)
      ? sectorTags.map((s) => String(s)).slice(0, 8)
      : AUDIO_MOOD_METADATA[cleanMood].sectorTags;

      const db = getDb();
      db.prepare(`
        INSERT INTO ai_studio_audio_tracks (
          id, title, track_type, mood, genre, sector_tags_json, source_engine, r2_key, lyrics_or_prompt,
          bpm, duration_sec, mime_type, audio_url, data_base64, is_official, created_by, active, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'audio/mpeg', ?, NULL, 1, ?, 1, ?)
      `).run(
        id,
        cleanTitle,
        cleanType,
        cleanMood,
        cleanGenre,
        JSON.stringify(cleanSectors),
        chosenEngine,
        r2Key,
        lyricsOrPrompt,
        finalBpm,
        finalDuration,
        audioUrl,
        req.user!.id,
        now
      );
      schedulePostgresTablesSync(['ai_studio_audio_tracks'], 250);
      res.status(201).json({
        track: {
          id,
          title: cleanTitle,
          track_type: cleanType,
          mood: cleanMood,
          genre: cleanGenre,
          source_engine: chosenEngine,
          r2_key: r2Key,
          bpm: finalBpm,
          duration_sec: finalDuration,
          audio_url: audioUrl,
        },
        storedInR2: r2.uploaded,
      });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur création piste audio.' });
    }
  });

// Admin MP3 / WAV / OGG / M4A Direct Upload -> Normalized MP3 -> Object Storage (Backblaze B2 / Cloudflare R2)
aiStudioRouter.post('/admin/audio-tracks/upload', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const { dataBase64, mimeType, title, trackType, mood, genre, bpm, sectorTags } = req.body ?? {};
    if (!dataBase64 || typeof dataBase64 !== 'string') {
      res.status(400).json({ error: 'Fichier audio manquant.' });
      return;
    }
    const cleanB64 = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
    const rawBuffer = Buffer.from(cleanB64, 'base64');
    const normalized = await transcodeUploadedAudioToMp3({
      rawBuffer,
      mimeType: typeof mimeType === 'string' ? mimeType : 'audio/mpeg',
    });

    const cleanMood = ALLOWED_AUDIO_MOODS.has(mood) ? (mood as StudioAudioMood) : 'afrobeats_upbeat';
    const cleanType: AudioTrackType = trackType === 'instru' ? 'instru' : 'musique';
    const cleanTitle = String(title || 'Piste Importée Studio').trim().slice(0, 80);
    const cleanGenre = String(genre || (cleanType === 'instru' ? 'Instru Importée' : 'Musique Importée')).slice(0, 60);
    const cleanBpm = Math.max(60, Math.min(180, Math.round(Number(bpm || 116))));
    const cleanSectors = Array.isArray(sectorTags) ? sectorTags.map((s) => String(s)).slice(0, 8) : [];

    const id = `wa_mp3_${randomUUID().slice(0, 8)}`;
    const now = new Date().toISOString();
    const r2Key = `whatsads/studio-audio/${id}.mp3`;
    const r2 = await uploadBufferToCloudflareR2({
      key: r2Key,
      buffer: normalized.buffer,
      contentType: normalized.mimeType,
    });

    const audioUrl = `/api/v1/ai-studio/audio/${id}/stream`;

    const db = getDb();
    db.prepare(`
      INSERT INTO ai_studio_audio_tracks (
        id, title, track_type, mood, genre, sector_tags_json, source_engine, r2_key,
        bpm, duration_sec, mime_type, audio_url, data_base64, is_official, created_by, active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'admin_upload', ?, ?, ?, ?, ?, NULL, 1, ?, 1, ?)
    `).run(
      id,
      cleanTitle,
      cleanType,
      cleanMood,
      cleanGenre,
      JSON.stringify(cleanSectors),
      r2Key,
      cleanBpm,
      normalized.durationSec,
      normalized.mimeType,
      audioUrl,
      req.user!.id,
      now
    );
    schedulePostgresTablesSync(['ai_studio_audio_tracks'], 250);

    res.status(201).json({
      track: {
        id,
        title: cleanTitle,
        track_type: cleanType,
        mood: cleanMood,
        genre: cleanGenre,
        source_engine: 'admin_upload',
        r2_key: r2Key,
        bpm: cleanBpm,
        duration_sec: normalized.durationSec,
        audio_url: audioUrl,
      },
      storedInR2: r2.uploaded,
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur import fichier audio.' });
  }
});

// Admin Batch Generator (builds Musique + Instru pack to Object Storage in 1 click)
aiStudioRouter.post('/admin/audio-tracks/batch-seed', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const engine = req.body?.engine === 'lyria_ai' ? 'lyria_ai' : 'polyphonic_studio';
    const trackType: AudioTrackType = req.body?.trackType === 'instru' ? 'instru' : 'musique';
    const packSpecs: Array<{ title: string; mood: StudioAudioMood; durationSec: number }> = [
      { title: `${trackType === 'instru' ? 'Instru' : 'Musique'} Afro Boutique Soleil`, mood: 'afrobeats_upbeat', durationSec: 20 },
      { title: `${trackType === 'instru' ? 'Instru' : 'Musique'} Promo Flash High Energy`, mood: 'promo_flash', durationSec: 15 },
      { title: `${trackType === 'instru' ? 'Instru' : 'Musique'} Luxe Or & Beauté`, mood: 'luxury_minimal', durationSec: 20 },
      { title: `${trackType === 'instru' ? 'Instru' : 'Musique'} Corporate Fintech & Services`, mood: 'soft_corporate', durationSec: 20 },
      { title: `${trackType === 'instru' ? 'Instru' : 'Musique'} Électro Tech & SaaS`, mood: 'electro_shop', durationSec: 20 },
      { title: `${trackType === 'instru' ? 'Instru' : 'Musique'} Street Food & Restaurant`, mood: 'street_energetic', durationSec: 15 },
    ];

    const db = getDb();
    const created: Array<{ id: string; title: string; storedInR2: boolean }> = [];
    for (const spec of packSpecs) {
      let buf: Buffer;
      let bpm = AUDIO_MOOD_METADATA[spec.mood].baseBpm;
      let dur = spec.durationSec;
      let promptUsed: string | null = null;

      if (engine === 'lyria_ai') {
        const lyria = await generateMusicTrackWithLyria({
          prompt: spec.title,
          mood: spec.mood,
          trackType,
          bpm,
          durationSec: dur,
        });
        buf = lyria.buffer;
        bpm = lyria.bpm;
        dur = lyria.durationSec;
        promptUsed = lyria.lyricsOrPrompt;
      } else {
        const synth = await synthesizeStudioAudioBuffer({
          mood: spec.mood,
          durationSec: dur,
          bpm,
          trackType,
        });
        buf = synth.buffer;
        bpm = synth.bpm;
        dur = synth.durationSec;
      }

      const id = `wa_pack_${randomUUID().slice(0, 8)}`;
      const r2Key = `whatsads/studio-audio/${id}.mp3`;
      const r2 = await uploadBufferToCloudflareR2({
        key: r2Key,
        buffer: buf,
        contentType: 'audio/mpeg',
      });
      const audioUrl = `/api/v1/ai-studio/audio/${id}/stream`;
      const meta = AUDIO_MOOD_METADATA[spec.mood];

      db.prepare(`
        INSERT INTO ai_studio_audio_tracks (
          id, title, track_type, mood, genre, sector_tags_json, source_engine, r2_key, lyrics_or_prompt,
          bpm, duration_sec, mime_type, audio_url, data_base64, is_official, created_by, active, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'audio/mpeg', ?, NULL, 1, ?, 1, ?)
      `).run(
        id,
        spec.title,
        trackType,
        spec.mood,
        trackType === 'instru' ? meta.genreInstru : meta.genreMusique,
        JSON.stringify(meta.sectorTags),
        engine,
        r2Key,
        promptUsed,
        bpm,
        dur,
        audioUrl,
        req.user!.id,
        new Date().toISOString()
      );
      created.push({ id, title: spec.title, storedInR2: r2.uploaded });
    }
    schedulePostgresTablesSync(['ai_studio_audio_tracks'], 250);
    res.status(201).json({ createdCount: created.length, tracks: created });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur génération lot audio.' });
  }
});

aiStudioRouter.delete('/admin/audio-tracks/:id', authenticateSession, requireRoles(...ADMIN_ROLES), async (req, res) => {
  try {
    const db = getDb();
    const existing = db
      .prepare('SELECT r2_key FROM ai_studio_audio_tracks WHERE id = ?')
      .get(req.params.id) as { r2_key: string | null } | undefined;
    await deleteFromCloudflareR2(existing?.r2_key || `whatsads/studio-audio/${req.params.id}.mp3`);
    db.prepare('DELETE FROM ai_studio_audio_tracks WHERE id = ?').run(req.params.id);
    await deleteRemotePostgresRow('ai_studio_audio_tracks', req.params.id);
    res.json({ deleted: true });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression piste.' });
  }
});

aiStudioRouter.post('/admin/audio-tracks/batch-delete', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = Array.from(
      new Set(rawIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((s) => s.trim()))
    ).slice(0, 150);
    if (ids.length === 0) {
      res.status(400).json({ error: 'Sélectionnez au moins une piste audio à supprimer.' });
      return;
    }
    const db = getDb();
    const deletedIds: string[] = [];
    for (const id of ids) {
      const existing = db
        .prepare('SELECT r2_key FROM ai_studio_audio_tracks WHERE id = ?')
        .get(id) as { r2_key: string | null } | undefined;
      if (!existing) continue;
      await deleteFromCloudflareR2(existing.r2_key || `whatsads/studio-audio/${id}.mp3`).catch(() => {});
      db.prepare('DELETE FROM ai_studio_audio_tracks WHERE id = ?').run(id);
      await deleteRemotePostgresRow('ai_studio_audio_tracks', id).catch(() => {});
      deletedIds.push(id);
    }
    schedulePostgresTablesSync(['ai_studio_audio_tracks'], 250);
    res.json({ deletedCount: deletedIds.length, deletedIds });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression multiple pistes.' });
  }
});

// 10. Custom Backdrops & Mannequin Scenes Factory (0 FCFA / advertiser usage)
aiStudioRouter.get('/backdrops', async (_req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('custom_backdrops_sync', ['ai_studio_custom_backdrops'], 15_000).catch(() => {});
    const backdrops = listCustomBackdrops();
    res.json({ backdrops });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement décors.' });
  }
});

aiStudioRouter.get('/backdrops/:id/image', async (req, res) => {
  try {
    const resolved = await resolveCustomBackdropBuffer(req.params.id);
    if (!resolved?.buffer) {
      res.status(404).send('Image de décor introuvable.');
      return;
    }
    res.setHeader('Content-Type', resolved.mimeType || 'image/jpeg');
    res.setHeader('Content-Length', String(resolved.buffer.byteLength));
    res.setHeader('Cache-Control', 'public, max-age=86400, stale-while-revalidate=604800');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(resolved.buffer);
  } catch {
    res.status(404).send('Erreur lecture image décor.');
  }
});

aiStudioRouter.get('/admin/backdrops', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('admin_custom_backdrops', ['ai_studio_custom_backdrops'], 10_000).catch(() => {});
    const backdrops = listCustomBackdrops({ includeInactive: true });
    res.json({ backdrops });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement décors admin.' });
  }
});

aiStudioRouter.post('/admin/backdrops/upload', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const {
      dataBase64,
      label,
      destination,
      category,
      catalogLayout,
      primaryColor,
      secondaryColor,
      cardColor,
      accentColor,
      textColor,
      ctaBgColor,
      ctaTextColor,
      anchorX,
      anchorY,
      defaultScale,
      templateCategory,
      eventType,
      aspectRatio,
      badgeText,
      ctaLabel,
      motionConfig,
      promptSkeleton,
      sourceEngine,
      promptUsed,
      sceneMeta,
    } = req.body ?? {};

    if (!dataBase64 || typeof dataBase64 !== 'string') {
      res.status(400).json({ error: 'Image de décor manquante (base64).' });
      return;
    }
    const cleanB64 = dataBase64.includes(',') ? dataBase64.split(',')[1] : dataBase64;
    const rawBuffer = Buffer.from(cleanB64, 'base64');
    if (rawBuffer.byteLength < 512 || rawBuffer.byteLength > 20 * 1024 * 1024) {
      res.status(400).json({ error: 'Fichier image invalide ou supérieur à 20 Mo.' });
      return;
    }

    const resolvedSourceEngine: 'admin_upload' | 'flux_ai' =
      sourceEngine === 'flux_ai' ? 'flux_ai' : 'admin_upload';
    const cleanPromptUsed = typeof promptUsed === 'string' && promptUsed.trim() ? promptUsed.trim().slice(0, 400) : null;
    const sanitizedSceneMeta = sanitizeSceneMetaInput(sceneMeta, rawBuffer.byteLength);

    const destMode =
      destination === 'mannequin' || destination === 'catalog' || destination === 'template' || destination === 'backdrop'
        ? destination
        : null;
    const resolvedBackdropCat: CustomBackdropCategory =
      destMode === 'mannequin'
        ? 'mannequin'
        : destMode === 'catalog'
        ? 'catalog'
        : destMode === 'template'
        ? 'studio'
        : ((category as CustomBackdropCategory) || 'studio');

    const id = `custom_${randomUUID().slice(0, 10)}`;
    const saved = await saveCustomBackdropAsset({
      id,
      label: typeof label === 'string' && label.trim() ? label.trim() : resolvedSourceEngine === 'flux_ai' ? 'Décor IA Généré' : 'Nouveau Décor Studio',
      category: resolvedBackdropCat,
      catalogLayout: destMode === 'catalog' && typeof catalogLayout === 'string' ? catalogLayout : null,
      rawImageBuffer: rawBuffer,
      primaryColor,
      secondaryColor,
      cardColor,
      accentColor,
      textColor,
      ctaBgColor,
      ctaTextColor,
      anchorX: Number(anchorX ?? 0),
      anchorY: Number(anchorY ?? 0),
      defaultScale: Number(defaultScale ?? 1),
      sourceEngine: resolvedSourceEngine,
      promptUsed: cleanPromptUsed,
      sceneMeta: sanitizedSceneMeta,
      createdBy: req.user!.id,
    });

    let createdTemplate = null;
    if (destMode === 'template') {
      const sanitizedMotion = sanitizeStudioProMotionConfig(motionConfig) || DEFAULT_PRO_MOTION_CONFIG;
      createdTemplate = createAdminStudioTemplate({
        title: saved.record.label,
        category: typeof templateCategory === 'string' ? (templateCategory as TemplateCategory) : 'ecommerce',
        eventType: typeof eventType === 'string' ? (eventType as TemplateEventType) : 'nouveau_produit',
        backdropStyle: id,
        aspectRatio: aspectRatio === '1:1' || aspectRatio === '16:9' ? aspectRatio : '9:16',
        motionConfig: sanitizedMotion,
        primaryColor: saved.record.primaryColor,
        accentColor: saved.record.accentColor,
        badgeText: typeof badgeText === 'string' && badgeText.trim() ? badgeText.trim() : 'NOUVEAUTÉ STUDIO',
        ctaLabel: typeof ctaLabel === 'string' && ctaLabel.trim() ? ctaLabel.trim() : 'Commander',
        promptSkeleton:
          typeof promptSkeleton === 'string' && promptSkeleton.trim()
            ? promptSkeleton
            : cleanPromptUsed || '',
      });
    }

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action:
        resolvedSourceEngine === 'flux_ai'
          ? 'AI_STUDIO_CUSTOM_BACKDROP_GENERATED'
          : 'AI_STUDIO_CUSTOM_BACKDROP_UPLOADED',
      targetType: 'ai_studio_custom_backdrops',
      targetId: id,
      details: {
        ...(cleanPromptUsed ? { prompt: cleanPromptUsed } : {}),
        label: saved.record.label,
        category: saved.record.category,
        destination: destMode || resolvedBackdropCat,
        templateId: createdTemplate?.id || null,
        storedInR2: saved.storedInR2,
      },
    });

    res.status(201).json({ backdrop: saved.record, template: createdTemplate, storedInR2: saved.storedInR2 });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur import décor.' });
  }
});

aiStudioRouter.post('/admin/backdrops/decompose', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const {
      fileDataBase64,
      sourceFormat,
      cleanTextFromPlate,
      accentColor,
    } = req.body ?? {};

    if (!fileDataBase64 || typeof fileDataBase64 !== 'string') {
      res.status(400).json({ error: 'Fichier source manquant pour la décomposition locale.' });
      return;
    }

    const cleanB64 = fileDataBase64.includes(',') ? fileDataBase64.split(',')[1] : fileDataBase64;
    const rawBuffer = Buffer.from(cleanB64, 'base64');
    if (rawBuffer.byteLength < 64 || rawBuffer.byteLength > 36 * 1024 * 1024) {
      res.status(400).json({ error: 'Fichier invalide ou supérieur à 35 Mo.' });
      return;
    }

    const fmt = String(sourceFormat || 'jpg').toLowerCase();
    let decomposed:
      | Awaited<ReturnType<typeof decomposeRasterFourPass>>
      | Awaited<ReturnType<typeof decomposeSvgBufferLocal>>
      | Awaited<ReturnType<typeof decomposeVectorAiOrEpsBuffer>>;

    if (fmt === 'ai' || fmt === 'eps') {
      decomposed = await decomposeVectorAiOrEpsBuffer(rawBuffer, fmt);
    } else if (fmt === 'svg') {
      decomposed = await decomposeSvgBufferLocal(rawBuffer);
    } else {
      decomposed = await decomposeRasterFourPass(rawBuffer, {
        sourceFormat: (['psd', 'png', 'jpg', 'webp'].includes(fmt) ? fmt : 'jpg') as 'psd' | 'png' | 'jpg' | 'webp',
        cleanTextFromPlate: cleanTextFromPlate !== false,
      });
    }

    const extractedBg = decomposed.sceneMeta.extractedBgColors?.[0];
    const extractedBg2 = decomposed.sceneMeta.extractedBgColors?.[1];
    const prepared = await prepareCustomBackdropPreview(decomposed.cleanPlateBuffer, {
      ...(extractedBg ? { primaryColor: extractedBg } : {}),
      ...(extractedBg2 ? { secondaryColor: extractedBg2 } : {}),
      ...(decomposed.sceneMeta.extractedBgColors?.length
        ? { extractedBgColors: decomposed.sceneMeta.extractedBgColors }
        : {}),
      accentColor: typeof accentColor === 'string' ? accentColor : undefined,
    });

    const isOrigPng =
      decomposed.originalPreviewBuffer[0] === 0x89 &&
      decomposed.originalPreviewBuffer[1] === 0x50 &&
      decomposed.originalPreviewBuffer[2] === 0x4e &&
      decomposed.originalPreviewBuffer[3] === 0x47;

    res.json({
      cleanPlateDataUrl: prepared.dataUrl,
      originalPreviewDataUrl: `data:${isOrigPng ? 'image/png' : 'image/jpeg'};base64,${decomposed.originalPreviewBuffer.toString('base64')}`,
      palette: prepared.palette,
      sceneMeta: {
        ...decomposed.sceneMeta,
        optimizedBytes: prepared.optimizedBuffer.byteLength,
      },
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erreur lors de la décomposition interne du fichier.';
    res.status(400).json({ error: msg });
  }
});

aiStudioRouter.post('/admin/backdrops/preview', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const {
      destination,
      category,
      prompt,
      primaryColor,
      secondaryColor,
      cardColor,
      accentColor,
      textColor,
      ctaBgColor,
      ctaTextColor,
      aspectRatio,
    } = req.body ?? {};

    const rawPrompt = String(prompt || '').trim();
    if (!rawPrompt) {
      res.status(400).json({ error: 'Prompt requis pour générer un aperçu.' });
      return;
    }

    const arMatch = rawPrompt.match(/--ar\s+(16:9|9:16|1:1|4:5|3:4)/i);
    const cleanedPrompt = rawPrompt
      .replace(/--(?:ar|v|version|style|stylize|s|q|quality|chaos|c|weird|w|seed)\s+[^\s]+/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();

    if (!cleanedPrompt) {
      res.status(400).json({ error: 'Décrivez la scène en texte avant les options (ex: minimalist marble podium...).' });
      return;
    }

    const resolvedRatio =
      aspectRatio === '16:9' || aspectRatio === '9:16' || aspectRatio === '1:1'
        ? aspectRatio
        : arMatch?.[1] === '16:9'
        ? '16:9'
        : arMatch?.[1] === '9:16' || arMatch?.[1] === '4:5' || arMatch?.[1] === '3:4'
        ? '9:16'
        : '1:1';

    const destMode =
      destination === 'mannequin' || destination === 'catalog' || destination === 'template' || destination === 'backdrop'
        ? destination
        : null;
    const resolvedBackdropCat: CustomBackdropCategory =
      destMode === 'mannequin'
        ? 'mannequin'
        : destMode === 'catalog'
        ? 'catalog'
        : destMode === 'template'
        ? 'studio'
        : ((category as CustomBackdropCategory) || 'studio');

    const promptGuide =
      destMode === 'mannequin'
        ? 'editorial fashion lookbook scene, natural studio pose area, stylish boutique interior, clean empty display zone in foreground'
        : destMode === 'catalog'
        ? 'minimalist architectural e-commerce catalog backdrop, subtle smooth surface gradient with clean negative space margins for product cards'
        : 'professional commercial advertising studio plate, high-end editorial decor, clean podium space in center';

    const width = resolvedRatio === '9:16' ? 576 : 1024;
    const height = resolvedRatio === '16:9' ? 576 : 1024;

    const fluxRes = await tryGenerateFluxBackdropBuffer({
      prompt: `${cleanedPrompt}, ${promptGuide}, zero watermark, zero logos, sharp focus, 8k commercial photography`,
      width,
      height,
    });

    if (!fluxRes.buffer) {
      const msg = fluxRes.error || 'Impossible de générer l’aperçu par FLUX. Vérifiez la clé FAL_KEY côté serveur.';
      console.warn('[AI Studio Admin Preview] Échec FLUX:', msg);
      res.status(400).json({ error: msg });
      return;
    }

    const prepared = await prepareCustomBackdropPreview(fluxRes.buffer, {
      primaryColor,
      secondaryColor,
      cardColor,
      accentColor,
      textColor,
      ctaBgColor,
      ctaTextColor,
    });

    res.json({
      previewDataBase64: prepared.dataUrl,
      palette: prepared.palette,
      promptUsed: cleanedPrompt,
      aspectRatio: resolvedRatio,
      destination: destMode || resolvedBackdropCat,
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : '';
    console.warn('[AI Studio Admin Preview] Erreur inattendue:', rawMsg || err);
    res.status(400).json({
      error: rawMsg
        ? `Erreur génération aperçu décor IA : ${rawMsg}`
        : 'Erreur génération aperçu décor IA.',
    });
  }
});

aiStudioRouter.post('/admin/backdrops/generate', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const {
      label,
      destination,
      category,
      catalogLayout,
      prompt,
      primaryColor,
      secondaryColor,
      cardColor,
      accentColor,
      textColor,
      ctaBgColor,
      ctaTextColor,
      anchorX,
      anchorY,
      defaultScale,
      templateCategory,
      eventType,
      aspectRatio,
      badgeText,
      ctaLabel,
      motionConfig,
      promptSkeleton,
    } = req.body ?? {};

    const cleanPrompt = String(prompt || '').trim();
    if (!cleanPrompt) {
      res.status(400).json({ error: 'Prompt de décor requis pour la génération.' });
      return;
    }

    const destMode =
      destination === 'mannequin' || destination === 'catalog' || destination === 'template' || destination === 'backdrop'
        ? destination
        : null;
    const resolvedBackdropCat: CustomBackdropCategory =
      destMode === 'mannequin'
        ? 'mannequin'
        : destMode === 'catalog'
        ? 'catalog'
        : destMode === 'template'
        ? 'studio'
        : ((category as CustomBackdropCategory) || 'studio');

    const promptGuide =
      destMode === 'mannequin'
        ? 'editorial fashion lookbook scene, natural studio pose area, stylish boutique interior, clean empty display zone in foreground'
        : destMode === 'catalog'
        ? 'minimalist architectural e-commerce catalog backdrop, subtle smooth surface gradient with clean negative space margins for product cards'
        : 'professional commercial advertising studio plate, high-end editorial decor, clean podium space in center';

    const fluxRes = await tryGenerateFluxBackdropBuffer({
      prompt: `${cleanPrompt}, ${promptGuide}, zero watermark, zero logos, sharp focus, 8k commercial photography`,
      width: 1024,
      height: 1024,
    });

    if (!fluxRes.buffer) {
      res.status(400).json({
        error: fluxRes.error || 'Impossible de générer le décor par FLUX. Vérifiez la clé FAL_KEY côté serveur.',
      });
      return;
    }

    const id = `custom_${randomUUID().slice(0, 10)}`;
    const saved = await saveCustomBackdropAsset({
      id,
      label: typeof label === 'string' && label.trim() ? label.trim() : 'Décor IA Généré',
      category: resolvedBackdropCat,
      catalogLayout: destMode === 'catalog' && typeof catalogLayout === 'string' ? catalogLayout : null,
      rawImageBuffer: fluxRes.buffer,
      primaryColor,
      secondaryColor,
      cardColor,
      accentColor,
      textColor,
      ctaBgColor,
      ctaTextColor,
      anchorX: Number(anchorX ?? 0),
      anchorY: Number(anchorY ?? 0),
      defaultScale: Number(defaultScale ?? 1),
      sourceEngine: 'flux_ai',
      promptUsed: cleanPrompt,
      createdBy: req.user!.id,
    });

    let createdTemplate = null;
    if (destMode === 'template') {
      const sanitizedMotion = sanitizeStudioProMotionConfig(motionConfig) || DEFAULT_PRO_MOTION_CONFIG;
      createdTemplate = createAdminStudioTemplate({
        title: saved.record.label,
        category: typeof templateCategory === 'string' ? (templateCategory as TemplateCategory) : 'ecommerce',
        eventType: typeof eventType === 'string' ? (eventType as TemplateEventType) : 'nouveau_produit',
        backdropStyle: id,
        aspectRatio: aspectRatio === '1:1' || aspectRatio === '16:9' ? aspectRatio : '9:16',
        motionConfig: sanitizedMotion,
        primaryColor: saved.record.primaryColor,
        accentColor: saved.record.accentColor,
        badgeText: typeof badgeText === 'string' && badgeText.trim() ? badgeText.trim() : 'NOUVEAUTÉ STUDIO',
        ctaLabel: typeof ctaLabel === 'string' && ctaLabel.trim() ? ctaLabel.trim() : 'Commander',
        promptSkeleton: typeof promptSkeleton === 'string' && promptSkeleton.trim() ? promptSkeleton : cleanPrompt,
      });
    }

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'AI_STUDIO_CUSTOM_BACKDROP_GENERATED',
      targetType: 'ai_studio_custom_backdrops',
      targetId: id,
      details: {
        prompt: cleanPrompt,
        label: saved.record.label,
        category: saved.record.category,
        destination: destMode || resolvedBackdropCat,
        templateId: createdTemplate?.id || null,
        storedInR2: saved.storedInR2,
      },
    });

    res.status(201).json({ backdrop: saved.record, template: createdTemplate, storedInR2: saved.storedInR2 });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur génération décor IA.' });
  }
});

aiStudioRouter.delete('/admin/backdrops/:id', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    await deleteCustomBackdropAsset(req.params.id);
    await deleteRemotePostgresRow('ai_studio_custom_backdrops', req.params.id);
    schedulePostgresTablesSync(['ai_studio_custom_backdrops'], 250);
    res.json({ deleted: true });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression décor.' });
  }
});

aiStudioRouter.post('/admin/backdrops/batch-delete', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = Array.from(
      new Set(rawIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((s) => s.trim()))
    ).slice(0, 150);
    if (ids.length === 0) {
      res.status(400).json({ error: 'Sélectionnez au moins un décor ou visuel à supprimer.' });
      return;
    }
    const deletedIds: string[] = [];
    for (const id of ids) {
      const removed = await deleteCustomBackdropAsset(id);
      if (removed) {
        await deleteRemotePostgresRow('ai_studio_custom_backdrops', id).catch(() => {});
        deletedIds.push(id);
      }
    }
    schedulePostgresTablesSync(['ai_studio_custom_backdrops'], 250);
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'AI_STUDIO_CUSTOM_BACKDROP_BATCH_DELETED',
      targetType: 'ai_studio_custom_backdrops',
      targetId: deletedIds[0] || 'batch',
      details: {
        deletedCount: deletedIds.length,
        deletedIds: deletedIds.slice(0, 30),
      },
    });
    res.json({ deletedCount: deletedIds.length, deletedIds });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression multiple décors.' });
  }
});

aiStudioRouter.delete('/admin/templates/:id', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const deleted = deleteAdminStudioTemplate(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Template personnalisé introuvable.' });
      return;
    }
    await deleteRemotePostgresRow('ai_studio_templates', req.params.id);
    res.json({ deleted: true });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression template.' });
  }
});

aiStudioRouter.post('/admin/templates/batch-delete', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const rawIds: unknown[] = Array.isArray(req.body?.ids) ? req.body.ids : [];
    const ids = Array.from(
      new Set(rawIds.filter((v): v is string => typeof v === 'string' && v.trim().length > 0).map((s) => s.trim()))
    ).slice(0, 150);
    if (ids.length === 0) {
      res.status(400).json({ error: 'Sélectionnez au moins un template à supprimer.' });
      return;
    }
    const deletedIds: string[] = [];
    for (const id of ids) {
      if (deleteAdminStudioTemplate(id)) {
        await deleteRemotePostgresRow('ai_studio_templates', id).catch(() => {});
        deletedIds.push(id);
      }
    }
    schedulePostgresTablesSync(['ai_studio_templates'], 250);
    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'AI_STUDIO_TEMPLATE_BATCH_DELETED',
      targetType: 'ai_studio_templates',
      targetId: deletedIds[0] || 'batch',
      details: {
        deletedCount: deletedIds.length,
        deletedIds: deletedIds.slice(0, 30),
      },
    });
    res.json({ deletedCount: deletedIds.length, deletedIds });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression multiple templates.' });
  }
});

// ============================================================================
// 11. Montage Vidéo Pro (Lightweight Server FFmpeg Editor + Anti-Leak Lock)
// ============================================================================
aiStudioRouter.get('/video/blueprint-recipes', authenticateSession, (_req: AuthRequest, res) => {
  const cfg = getAiStudioAdminConfig();
  const activeCost = resolveFluxBlueprintCreditCost({
    model: cfg.aiVideoBlueprintModel,
    fallbackCredits: cfg.aiVideoBlueprintCredits,
    modelPrices: cfg.aiVideoBlueprintModelPrices,
  });
  res.json({
    recipes: VIDEO_BLUEPRINT_RECIPES,
    aiConfig: {
      enabled: cfg.allowAiVideoBlueprint,
      creditsCost: activeCost,
      model: cfg.aiVideoBlueprintModel,
      modelPrices: cfg.aiVideoBlueprintModelPrices,
      modelPresets: FLUX_BLUEPRINT_MODEL_PRESETS,
      defaultMode: cfg.aiVideoBlueprintDefaultMode,
      fluxConfigured: isFluxBlueprintConfigured(),
    },
  });
});

aiStudioRouter.post('/video/blueprint', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const cfg = getAiStudioAdminConfig();
    if (!cfg.enabled) {
      res.status(503).json({ error: 'AI Studio est temporairement en maintenance.' });
      return;
    }

    const userId = req.user!.id;
    const userRole = req.user!.role;
    const b = (req.body || {}) as Record<string, unknown>;
    const engine: 'local' | 'ai' = b.engine === 'ai' ? 'ai' : 'local';
    const aspectRatio =
      b.aspectRatio === '1:1' || b.aspectRatio === '16:9' || b.aspectRatio === '9:16'
        ? (b.aspectRatio as BlueprintAspectRatio)
        : undefined;
    const commonInput = {
      prompt: typeof b.prompt === 'string' ? b.prompt.slice(0, 800) : undefined,
      recipeId: typeof b.recipeId === 'string' ? b.recipeId.slice(0, 64) : undefined,
      sourceDurationSec:
        typeof b.sourceDurationSec === 'number' && Number.isFinite(b.sourceDurationSec)
          ? b.sourceDurationSec
          : undefined,
      aspectRatio,
      brandName: typeof b.brandName === 'string' ? b.brandName.slice(0, 60) : undefined,
      headline: typeof b.headline === 'string' ? b.headline.slice(0, 120) : undefined,
      subtitle: typeof b.subtitle === 'string' ? b.subtitle.slice(0, 160) : undefined,
      badgeText: typeof b.badgeText === 'string' ? b.badgeText.slice(0, 50) : undefined,
      priceTag: typeof b.priceTag === 'string' ? b.priceTag.slice(0, 40) : undefined,
      ctaLabel: typeof b.ctaLabel === 'string' ? b.ctaLabel.slice(0, 50) : undefined,
    };

    let blueprint: ReturnType<typeof buildVideoBlueprintFromPrompt>['blueprint'];
    let summary: string;
    let aiReasoning: string | null = null;
    let modelUsed: string | null = null;
    let creditsSpent = 0;

    if (engine === 'ai') {
      if (!cfg.allowAiVideoBlueprint) {
        res.status(403).json({
          error:
            'Le mode Réalisateur IA (FLUX / fal.ai) est désactivé par l’administrateur. Utilisez le mode Gratuit (Local).',
        });
        return;
      }

      const aiCost = resolveFluxBlueprintCreditCost({
        model: cfg.aiVideoBlueprintModel,
        fallbackCredits: cfg.aiVideoBlueprintCredits,
        modelPrices: cfg.aiVideoBlueprintModelPrices,
      });
      if (aiCost > 0) {
        try {
          assertCanAffordCombinedStudioCost({
            userId,
            userRole,
            cost: aiCost,
            allowFreeTrial: false,
            actionLabel: `Réalisateur IA FLUX (${cfg.aiVideoBlueprintModel})`,
          });
        } catch (creditErr) {
          res.status(402).json({
            error:
              creditErr instanceof Error
                ? creditErr.message
                : 'Crédits insuffisants pour le Réalisateur IA FLUX. Utilisez le mode Gratuit (Local).',
          });
          return;
        }
      }

      let aiResult: Awaited<ReturnType<typeof generateAiVideoBlueprintWithFlux>>;
      try {
        aiResult = await generateAiVideoBlueprintWithFlux({
          model: cfg.aiVideoBlueprintModel,
          ...commonInput,
        });
      } catch (aiErr) {
        const msg = aiErr instanceof Error ? aiErr.message : 'Erreur du moteur Réalisateur IA FLUX / fal.ai.';
        const status =
          msg.includes('FAL_KEY') || msg.includes('FLUX_API_KEY')
            ? 503
            : msg.includes('429')
              ? 429
              : 502;
        res.status(status).json({ error: msg });
        return;
      }

      if (aiCost > 0) {
        const billingRes = consumeComposedVideoBillingAtomic({
          userId,
          userRole,
          allowFreeTrial: false,
          steps: [
            {
              mode: 'prompt_rewrite_ai',
              assetId: `blueprint_${randomUUID().slice(0, 12)}`,
              cost: aiCost,
              notePrefix: `Réalisateur IA FLUX (${aiResult.modelUsed})`,
              incrementTotalUnlocked: false,
            },
          ],
        });
        creditsSpent = billingRes.totalPermanentCreditsSpent;
        schedulePostgresTablesSync(['ai_studio_wallets', 'ai_studio_transactions'], 250);
      }

      blueprint = aiResult.blueprint;
      summary = aiResult.summary;
      aiReasoning = aiResult.aiReasoning;
      modelUsed = aiResult.modelUsed;
    } else {
      const localRes = buildVideoBlueprintFromPrompt(commonInput);
      blueprint = localRes.blueprint;
      summary = localRes.summary;
    }

    // Pick a real royalty-free track matching the blueprint mood from the built-in audio catalog
    let recommendedAudioTrackId: string | null = null;
    try {
      const cat = searchAudioCatalog({ mood: blueprint.audio.catalogMood, limit: 6 });
      if (cat.tracks.length > 0) {
        recommendedAudioTrackId = cat.tracks[0].id;
        blueprint.audio.musicTrackId = recommendedAudioTrackId;
      }
    } catch {
      // Optional enrichment only
    }

    res.json({
      blueprint,
      summary,
      recommendedAudioTrackId,
      engineUsed: engine,
      providerUsed: engine === 'ai' ? 'fal_flux' : 'local',
      modelUsed,
      creditsSpent,
      aiReasoning,
    });
  } catch (err: unknown) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Impossible de générer le Blueprint vidéo.',
    });
  }
});

aiStudioRouter.post(
  '/video-editor/source',
  authenticateSession,
  express.raw({ limit: '90mb', type: ['video/*', 'application/octet-stream'] }),
  async (req: AuthRequest, res) => {
    try {
      const cfg = getAiStudioAdminConfig();
      if (!cfg.enabled) {
        res.status(503).json({ error: 'AI Studio est temporairement en maintenance.' });
        return;
      }
      const rawBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const mimeType = String(req.headers['content-type'] || 'video/mp4').split(';')[0].trim();
      const meta = await saveUploadedEditorSourceBuffer({
        userId: req.user!.id,
        rawBuffer,
        mimeType,
      });
      res.status(201).json({
        sourceId: meta.sourceId,
        durationSec: meta.durationSec,
        width: meta.width,
        height: meta.height,
        hasAudio: meta.hasAudio,
      });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de charger la vidéo source.' });
    }
  }
);

aiStudioRouter.post('/video-editor/detect-cuts', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const { sourceId, sourceAssetId, noiseDb, minSilenceSec } = req.body ?? {};
    const userId = req.user!.id;

    if (typeof sourceId === 'string' && sourceId.trim()) {
      const resolved = resolveSafeEditorSourcePaths(sourceId.trim(), userId);
      const cuts = await detectVideoCutSegments({
        videoPath: resolved.videoPath,
        durationSec: resolved.meta.durationSec,
        hasAudio: resolved.meta.hasAudio,
        noiseDb: typeof noiseDb === 'number' ? noiseDb : undefined,
        minSilenceSec: typeof minSilenceSec === 'number' ? minSilenceSec : undefined,
      });
      res.json(cuts);
      return;
    }

    if (typeof sourceAssetId === 'string' && sourceAssetId.trim()) {
      const db = getDb();
      const asset = db
        .prepare('SELECT id, user_id, asset_kind, duration_sec, unlocked_media_asset_id, clean_data_base64, r2_clean_key, preview_data_base64, r2_preview_key FROM ai_studio_assets WHERE id = ? AND user_id = ?')
        .get(sourceAssetId.trim(), userId) as Record<string, unknown> | undefined;
      if (!asset || asset.asset_kind !== 'video') {
        res.status(404).json({ error: 'Vidéo AI Studio source introuvable.' });
        return;
      }
      let vidBuf: Buffer | null = null;
      if (asset.unlocked_media_asset_id) {
        const m = db
          .prepare('SELECT data_base64, provider, public_id FROM media_assets WHERE id = ?')
          .get(String(asset.unlocked_media_asset_id)) as { data_base64: string | null; provider: string; public_id: string } | undefined;
        if (m?.data_base64) vidBuf = Buffer.from(m.data_base64, 'base64');
        else if (m?.public_id) {
          const remote = await fetchFromCloudflareR2(m.public_id, m.provider).catch(() => null);
          if (remote) vidBuf = remote.buffer;
        }
      }
      if (!vidBuf && asset.r2_preview_key) {
        const remotePrev = await fetchFromCloudflareR2(String(asset.r2_preview_key)).catch(() => null);
        if (remotePrev) vidBuf = remotePrev.buffer;
      }
      if (!vidBuf && typeof asset.preview_data_base64 === 'string') {
        vidBuf = Buffer.from(asset.preview_data_base64, 'base64');
      }
      if (!vidBuf) {
        res.status(400).json({ error: 'Flux vidéo source introuvable pour analyse.' });
        return;
      }
      const tmpMeta = await saveUploadedEditorSourceBuffer({ userId, rawBuffer: vidBuf, mimeType: 'video/mp4' });
      const resolved = resolveSafeEditorSourcePaths(tmpMeta.sourceId, userId);
      const cuts = await detectVideoCutSegments({
        videoPath: resolved.videoPath,
        durationSec: resolved.meta.durationSec,
        hasAudio: resolved.meta.hasAudio,
        noiseDb: typeof noiseDb === 'number' ? noiseDb : undefined,
        minSilenceSec: typeof minSilenceSec === 'number' ? minSilenceSec : undefined,
      });
      res.json({ ...cuts, sourceId: tmpMeta.sourceId });
      return;
    }

    res.status(400).json({ error: 'Identifiant vidéo source requis.' });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur détection automatique des coupes.' });
  }
});

aiStudioRouter.post('/video-editor/render', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const cfg = getAiStudioAdminConfig();
    if (!cfg.enabled) {
      res.status(503).json({ error: 'AI Studio est temporairement en maintenance.' });
      return;
    }

    const userId = req.user!.id;
    const userRole = req.user!.role;
    const body = req.body ?? {};
    const {
      sourceId,
      sourceAssetId,
      campaignId,
      draftId,
      segments,
      aspectRatio,
      cropFocusX,
      cropFocusY,
      videoTransform: rawVideoTransform,
      motionConfig: rawEditorMotionConfig,
      textStyle: rawEditorTextStyle,
      overlayPositions: rawEditorOverlayPositions,
      speed,
      colorFilter,
      originalVolume,
      audioTrackId,
      musicVolume,
      voiceoverAssetId,
      voiceoverVolume,
      autoDucking,
      brandName,
      headline,
      subtitle,
      badgeText,
      priceTag,
      ctaLabel,
      destinationUrl,
      accentColor,
      hideTextOverlay,
      deferPermanentStorage,
    } = body;

    let resolvedBinding: { resolvedCampaignId: string | null; resolvedDraftId: string | null };
    try {
      resolvedBinding = assertValidStudioCampaignBinding({
        userId,
        userRole,
        campaignId: typeof campaignId === 'string' ? campaignId : null,
        draftId: typeof draftId === 'string' ? draftId : null,
      });
    } catch (bindErr) {
      res.status(400).json({
        error: bindErr instanceof Error ? bindErr.message : 'Chaque montage vidéo doit être lié à une campagne ou un brouillon.',
        campaignBindingRequired: true,
      });
      return;
    }

    try {
      assertStudioFeatureQuotaAvailable({
        userId,
        mode: 'video_editor',
        userRole,
      });
    } catch (quotaErr) {
      const msg = quotaErr instanceof Error ? quotaErr.message : 'Limite mensuelle atteinte pour Montage Vidéo Pro.';
      res.status(msg.includes('désactiv') || msg.includes('suspendu') ? 403 : 429).json({ error: msg });
      return;
    }

    const wallet = ensureAiStudioWallet(userId);
    const editorCreditCost = computeUnlockCreditCost({
      mode: 'video_editor',
      assetKind: 'video',
      planCode: wallet.planCode,
    });

    try {
      assertCanAffordCombinedStudioCost({
        userId,
        userRole,
        cost: editorCreditCost,
        allowFreeTrial: editorCreditCost === 1,
        actionLabel: 'Montage Vidéo Pro',
      });
    } catch (creditErr) {
      res.status(402).json({
        error: creditErr instanceof Error ? creditErr.message : 'Crédits AI Studio insuffisants.',
      });
      return;
    }

    let sourceVideoPath = '';
    let sourceDuration = 0;
    let sourceHasAudio = true;
    const db = getDb();

    if (typeof sourceId === 'string' && sourceId.trim()) {
      const resolved = resolveSafeEditorSourcePaths(sourceId.trim(), userId);
      sourceVideoPath = resolved.videoPath;
      sourceDuration = resolved.meta.durationSec;
      sourceHasAudio = resolved.meta.hasAudio;
    } else if (typeof sourceAssetId === 'string' && sourceAssetId.trim()) {
      const asset = db
        .prepare('SELECT id, user_id, asset_kind, unlocked_media_asset_id, r2_clean_key, clean_data_base64 FROM ai_studio_assets WHERE id = ? AND user_id = ?')
        .get(sourceAssetId.trim(), userId) as Record<string, unknown> | undefined;
      if (!asset || asset.asset_kind !== 'video') {
        res.status(404).json({ error: 'Vidéo AI Studio source introuvable.' });
        return;
      }
      let vidBuf: Buffer | null = null;
      if (asset.unlocked_media_asset_id) {
        const m = db
          .prepare('SELECT data_base64, provider, public_id FROM media_assets WHERE id = ?')
          .get(String(asset.unlocked_media_asset_id)) as { data_base64: string | null; provider: string; public_id: string } | undefined;
        if (m?.data_base64) vidBuf = Buffer.from(m.data_base64, 'base64');
        else if (m?.public_id) {
          const remote = await fetchFromCloudflareR2(m.public_id, m.provider).catch(() => null);
          if (remote) vidBuf = remote.buffer;
        }
      }
      if (!vidBuf) {
        res.status(400).json({ error: 'Fichier maître introuvable pour le remontage.' });
        return;
      }
      const savedMeta = await saveUploadedEditorSourceBuffer({ userId, rawBuffer: vidBuf, mimeType: 'video/mp4' });
      const resolved = resolveSafeEditorSourcePaths(savedMeta.sourceId, userId);
      sourceVideoPath = resolved.videoPath;
      sourceDuration = resolved.meta.durationSec;
      sourceHasAudio = resolved.meta.hasAudio;
    } else {
      res.status(400).json({ error: 'Importez une vidéo ou sélectionnez un montage existant.' });
      return;
    }

    // Resolve optional music & voiceover
    const targetRatio: StudioAspectRatio =
      aspectRatio === '1:1' || aspectRatio === '16:9' ? aspectRatio : '9:16';

    let musicBuffer: Buffer | null = null;
    if (typeof audioTrackId === 'string' && audioTrackId.trim()) {
      const trRes = await resolveStudioAudioTrackBuffer({
        userId,
        trackId: audioTrackId.trim(),
        durationSec: Math.min(90, Math.max(5, Math.ceil(sourceDuration))),
      });
      musicBuffer = trRes.buffer;
    }

    let voiceoverBuffer: Buffer | null = null;
    if (typeof voiceoverAssetId === 'string' && voiceoverAssetId.trim()) {
      const voRes = await resolveStudioAudioTrackBuffer({
        userId,
        trackId: voiceoverAssetId.trim(),
        durationSec: Math.min(90, Math.max(5, Math.ceil(sourceDuration))),
        allowVoiceoverOnly: true,
      });
      voiceoverBuffer = voRes.buffer;
    }

    const parsedSegments: VideoCutSegment[] = Array.isArray(segments)
      ? segments.map((s: Record<string, unknown>) => ({
          startSec: Number(s?.startSec ?? 0),
          endSec: Number(s?.endSec ?? sourceDuration),
        }))
      : [{ startSec: 0, endSec: Math.min(sourceDuration, 60) }];

    const chosenPrice =
      !hideTextOverlay && typeof priceTag === 'string' && priceTag.trim()
        ? formatStudioPriceLabel(priceTag, getUserPrimaryCurrency(userId, 'XOF')).slice(0, 36)
        : undefined;

    const parsedVideoTransform =
      rawVideoTransform && typeof rawVideoTransform === 'object'
        ? clampVideoEditorTransform(rawVideoTransform)
        : clampVideoEditorTransform({
            fitMode: 'auto_blur',
            offsetX: typeof cropFocusX === 'number' ? cropFocusX : 0,
            offsetY: typeof cropFocusY === 'number' ? cropFocusY : 0,
          });
    const parsedEditorMotion = sanitizeStudioProMotionConfig(rawEditorMotionConfig);
    const parsedEditorTextStyle =
      rawEditorTextStyle && typeof rawEditorTextStyle === 'object'
        ? clampStudioTextStyle(rawEditorTextStyle)
        : undefined;
    const parsedEditorPositions =
      rawEditorOverlayPositions && typeof rawEditorOverlayPositions === 'object'
        ? clampStudioLayerPositions(rawEditorOverlayPositions)
        : undefined;

    const rendered = await renderProEditedVideo({
      inputVideoPath: sourceVideoPath,
      sourceHasAudio,
      sourceDurationSec: sourceDuration,
      segments: parsedSegments,
      aspectRatio: targetRatio,
      cropFocusX: typeof cropFocusX === 'number' ? cropFocusX : 0,
      cropFocusY: typeof cropFocusY === 'number' ? cropFocusY : 0,
      videoTransform: parsedVideoTransform,
      motionConfig: parsedEditorMotion,
      textStyle: parsedEditorTextStyle,
      overlayPositions: parsedEditorPositions,
      speed: typeof speed === 'number' ? speed : 1,
      colorFilter: VALID_VIDEO_GRADES.has(String(colorFilter || ''))
        ? (String(colorFilter) as VideoColorGradeId)
        : 'none',
      originalVolume: typeof originalVolume === 'number' ? originalVolume : 1,
      musicBuffer,
      musicVolume: typeof musicVolume === 'number' ? musicVolume : 0.45,
      voiceoverBuffer,
      voiceoverVolume: typeof voiceoverVolume === 'number' ? voiceoverVolume : 1.15,
      autoDucking: Boolean(autoDucking),
      brandName: typeof brandName === 'string' ? brandName.trim().slice(0, 48) : undefined,
      headline: typeof headline === 'string' ? headline.trim().slice(0, 80) : undefined,
      subtitle: typeof subtitle === 'string' ? subtitle.trim().slice(0, 140) : undefined,
      badgeText: typeof badgeText === 'string' ? badgeText.trim().slice(0, 28) : undefined,
      priceTag: chosenPrice,
      ctaLabel: typeof ctaLabel === 'string' ? ctaLabel.trim().slice(0, 32) : undefined,
      destinationUrl: typeof destinationUrl === 'string' ? destinationUrl.trim().slice(0, 260) : undefined,
      accentColor: typeof accentColor === 'string' ? accentColor : '#10b981',
      hideTextOverlay: Boolean(hideTextOverlay),
    });

    // Strict anti-leak: generate heavy watermarked preview stream; ONLY watermarked preview is accessible to advertiser until campaign publication!
    const previewBuffer = await generateWatermarkedPreviewVideo(rendered.buffer, rendered.width, rendered.height);

    const videoAssetId = randomUUID();
    const videoJobId = randomUUID();
    const videoMediaId = randomUUID();
    const objectKey = `whatsads/ads/${userId}/${videoMediaId}_status_studio.mp4`;
    const previewVideoKey = `whatsads/studio-temp/${userId}/${videoAssetId}_preview.mp4`;

    const [r2, r2Preview] = await Promise.all([
      uploadBufferToCloudflareR2({ key: objectKey, buffer: rendered.buffer, contentType: 'video/mp4' }),
      uploadBufferToCloudflareR2({ key: previewVideoKey, buffer: previewBuffer, contentType: 'video/mp4' }),
    ]);

    const guardedVideoUrl = `/api/v1/campaigns/media/asset/${videoMediaId}`;
    const persistedBase64 = null;
    const persistedPreviewBase64 = null;
    const now = new Date().toISOString();
    const isDraftDefer = Boolean(deferPermanentStorage || !resolvedBinding.resolvedCampaignId);
    const retentionDays = isDraftDefer ? 1 : Math.max(7, cfg.retentionDays || 30);
    const storageTier = isDraftDefer ? 'ephemeral_24h' : 'committed_30d';
    const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString();
    const cleanTitle = `${typeof brandName === 'string' && brandName.trim() ? brandName.trim() : 'Montage Vidéo Pro'} (${targetRatio} · ${rendered.durationSec}s)`;

    let payloadResult: {
      id: string;
      mediaAssetId: string;
      campaignId: string | null;
      draftId: string | null;
      previewUrl: string;
      secureUrl: string;
      title: string;
      mode: AiStudioMode;
      aspectRatio: StudioAspectRatio;
      width: number;
      height: number;
      durationSec: number;
      sizeBytes: number;
      creditsSpent: number;
      monthlyQuotaSpent: number;
      expiresAt: string;
      thumbnailPreviewDataUrl: string | null;
    };

    try {
      payloadResult = withTransaction((txDb) => {
        const billingRes = consumeComposedVideoBillingAtomic({
          userId,
          userRole,
          allowFreeTrial: editorCreditCost === 1,
          steps:
            editorCreditCost > 0
              ? [
                  {
                    mode: 'video_editor',
                    assetId: videoAssetId,
                    cost: editorCreditCost,
                    notePrefix: `Montage Vidéo Pro (${rendered.durationSec}s · ${targetRatio})`,
                    incrementTotalUnlocked: true,
                  },
                ]
              : [],
        });

        txDb.prepare(`
          INSERT INTO media_assets (
            id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
            data_base64, resource_type, mime_type, size_bytes, moderation_status,
            expires_at, storage_tier, storage_purged, created_at
          ) VALUES (?, ?, ?, ?, ?, NULL, ?, 'video', 'video/mp4', ?, 'approved', ?, ?, 0, ?)
        `).run(videoMediaId, userId, r2.provider, objectKey, guardedVideoUrl, persistedBase64, rendered.buffer.byteLength, expiresAt, storageTier, now);

        const outPayload = {
          id: videoAssetId,
          mediaAssetId: videoMediaId,
          campaignId: resolvedBinding.resolvedCampaignId,
          draftId: resolvedBinding.resolvedDraftId,
          previewUrl: `/api/v1/ai-studio/preview/${videoAssetId}`,
          secureUrl: guardedVideoUrl,
          title: cleanTitle,
          mode: 'video_editor' as AiStudioMode,
          aspectRatio: targetRatio,
          width: rendered.width,
          height: rendered.height,
          durationSec: rendered.durationSec,
          sizeBytes: rendered.buffer.byteLength,
          creditsSpent: billingRes.totalPermanentCreditsSpent,
          monthlyQuotaSpent: billingRes.totalMonthlySpent,
          expiresAt,
          thumbnailPreviewDataUrl: rendered.thumbnailBase64 ? `data:image/jpeg;base64,${rendered.thumbnailBase64}` : null,
        };

        txDb.prepare(`
          INSERT INTO ai_studio_jobs (
            id, user_id, campaign_id, draft_id, mode, business_vertical, aspect_ratio,
            prompt_text, preserve_product_pixels, status, provider_used, cost_credits, is_free_trial,
            progress_pct, stage_label, result_json, created_at, completed_at
          ) VALUES (?, ?, ?, ?, 'video_editor', 'general', ?, ?, 1, 'completed', 'whatsads_ffmpeg_editor', ?, 0, 100, 'Montage terminé !', ?, ?, ?)
        `).run(
          videoJobId,
          userId,
          resolvedBinding.resolvedCampaignId,
          resolvedBinding.resolvedDraftId,
          targetRatio,
          cleanTitle,
          billingRes.totalChargedUnits,
          JSON.stringify({ video: { ...outPayload, thumbnailPreviewDataUrl: null } }),
          now,
          now
        );

        txDb.prepare(`
          INSERT INTO ai_studio_assets (
            id, job_id, user_id, campaign_id, draft_id, asset_kind, title, mode, aspect_ratio,
            mime_type, width, height, duration_sec, size_bytes, status, is_free_preview, watermark_tag,
            preview_data_base64, clean_data_base64, r2_preview_key, r2_clean_key,
            unlocked_media_asset_id, unlocked_url, linked_audio_asset_id,
            thumbnail_preview_base64, template_id, motion_preset, expires_at, storage_purged,
            metadata_json, created_at, unlocked_at
          ) VALUES (?, ?, ?, ?, ?, 'video', ?, 'video_editor', ?, 'video/mp4', ?, ?, ?, ?, 'unlocked', 0, ?, ?, NULL, ?, NULL, ?, ?, ?, ?, NULL, 'ken_burns_zoom', ?, 0, ?, ?, ?)
        `).run(
          videoAssetId,
          videoJobId,
          userId,
          resolvedBinding.resolvedCampaignId,
          resolvedBinding.resolvedDraftId,
          cleanTitle,
          targetRatio,
          rendered.width,
          rendered.height,
          rendered.durationSec,
          rendered.buffer.byteLength,
          `WA_EDIT_PREV_${videoAssetId.slice(0, 8).toUpperCase()}`,
          persistedPreviewBase64,
          r2Preview.uploaded ? previewVideoKey : null,
          videoMediaId,
          guardedVideoUrl,
          typeof audioTrackId === 'string' && audioTrackId ? audioTrackId : null,
          rendered.thumbnailBase64 || null,
          expiresAt,
          JSON.stringify({
            videoEditorPro: true,
            segmentsCount: parsedSegments.length,
            colorFilter: colorFilter || 'none',
            speed: speed || 1,
            hideTextOverlay: Boolean(hideTextOverlay),
          }),
          now,
          now
        );

        txDb.prepare('UPDATE ai_studio_wallets SET total_generations = total_generations + 1, updated_at = ? WHERE user_id = ?').run(
          now,
          userId
        );

        return outPayload;
      });
    } catch (txErr) {
      if (r2.uploaded) await deleteFromCloudflareR2(objectKey).catch(() => {});
      if (r2Preview.uploaded) await deleteFromCloudflareR2(previewVideoKey).catch(() => {});
      throw txErr;
    }

    schedulePostgresTablesSync(['media_assets', 'ai_studio_jobs', 'ai_studio_assets', 'ai_studio_wallets'], 250);
    res.status(201).json({ video: payloadResult });
  } catch (err: unknown) {
    res.status(mapStudioErrorStatus(err)).json({ error: err instanceof Error ? err.message : 'Erreur rendu Montage Vidéo Pro.' });
  }
});

aiStudioRouter.post(
  '/video-editor/storyboard-image',
  authenticateSession,
  express.raw({ limit: '16mb', type: ['image/*', 'application/octet-stream'] }),
  async (req: AuthRequest, res) => {
    try {
      const cfg = getAiStudioAdminConfig();
      if (!cfg.enabled) {
        res.status(503).json({ error: 'AI Studio est temporairement en maintenance.' });
        return;
      }
      const rawBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      const mimeType = String(req.headers['content-type'] || 'image/png').split(';')[0].trim();
      const meta = await saveUploadedStoryboardImageBuffer({
        userId: req.user!.id,
        rawBuffer,
        mimeType,
      });
      res.status(201).json({
        clipId: meta.clipId,
        kind: meta.kind,
        width: meta.width,
        height: meta.height,
      });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de charger cette image.' });
    }
  }
);

aiStudioRouter.post('/video-editor/storyboard-render', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const cfg = getAiStudioAdminConfig();
    if (!cfg.enabled) {
      res.status(503).json({ error: 'AI Studio est temporairement en maintenance.' });
      return;
    }

    const userId = req.user!.id;
    const userRole = req.user!.role;
    const body = (req.body || {}) as Record<string, unknown>;
    const {
      campaignId,
      draftId,
      clips: rawClips,
      aspectRatio,
      quality: rawQuality,
      transition: rawTransition,
      transitionDurationSec: rawTransitionDur,
      fitMode: rawFitMode,
      motionPreset: rawMotionPreset,
      speed: rawSpeed,
      colorFilter,
      accentColor,
      keepOriginalAudio: rawKeepOriginalAudio,
      originalVolume: rawOriginalVolume,
      autoDucking: rawAutoDucking,
      audioFadeOut: rawAudioFadeOut,
      audioTrackId,
      musicVolume,
      voiceoverAssetId,
      voiceoverVolume,
      captionsEnabled,
      captionStyle,
      captionPosition,
      captionCues: rawCaptionCues,
      title: rawTitle,
      brandName,
      deferPermanentStorage,
    } = body;

    if (!Array.isArray(rawClips) || rawClips.length === 0) {
      res.status(400).json({ error: 'Ajoutez au moins un clip (vidéo ou photo) pour assembler la vidéo.' });
      return;
    }
    if (rawClips.length > 8) {
      res.status(400).json({ error: 'Maximum 8 clips autorisés par montage multi-clips.' });
      return;
    }

    const quality = normalizeStoryboardQuality(rawQuality);
    if (quality === 'hd' && !cfg.allowHdVideoExport) {
      res.status(403).json({
        error: 'L’export Full HD 1080p est désactivé par l’administrateur. Sélectionnez la qualité Rapide.',
      });
      return;
    }

    const transition = normalizeStoryboardTransition(rawTransition);
    const fitMode = normalizeStoryboardFitMode(rawFitMode);
    const motionPreset = normalizeStoryboardMotionPreset(rawMotionPreset);
    const speed =
      typeof rawSpeed === 'number' && Number.isFinite(rawSpeed)
        ? Math.max(0.75, Math.min(1.5, rawSpeed))
        : 1.0;

    const clips: StoryboardClipInput[] = [];
    for (const item of rawClips) {
      if (!item || typeof item !== 'object') {
        res.status(400).json({ error: 'Clip storyboard invalide.' });
        return;
      }
      const rec = item as Record<string, unknown>;
      const clipId = typeof rec.clipId === 'string' ? rec.clipId.trim() : '';
      const kind = rec.kind === 'video' || rec.kind === 'image' ? rec.kind : null;
      if (!clipId || !kind) {
        res.status(400).json({ error: 'Chaque clip doit contenir un identifiant et un type (vidéo ou photo).' });
        return;
      }
      const durationSec = Math.max(1.0, Math.min(15.0, Number(rec.durationSec ?? 3.5) || 3.5));
      const trimStartSec =
        kind === 'video' && typeof rec.trimStartSec === 'number' && Number.isFinite(rec.trimStartSec)
          ? Math.max(0, rec.trimStartSec)
          : undefined;
      clips.push({ clipId, kind, durationSec, trimStartSec });
    }

    let resolvedBinding: { resolvedCampaignId: string | null; resolvedDraftId: string | null };
    try {
      resolvedBinding = assertValidStudioCampaignBinding({
        userId,
        userRole,
        campaignId: typeof campaignId === 'string' ? campaignId : null,
        draftId: typeof draftId === 'string' ? draftId : null,
      });
    } catch (bindErr) {
      res.status(400).json({
        error: bindErr instanceof Error ? bindErr.message : 'Chaque montage vidéo doit être lié à une campagne ou un brouillon.',
        campaignBindingRequired: true,
      });
      return;
    }

    try {
      assertStudioFeatureQuotaAvailable({
        userId,
        mode: 'video_editor',
        userRole,
      });
    } catch (quotaErr) {
      const msg = quotaErr instanceof Error ? quotaErr.message : 'Limite mensuelle atteinte pour Montage Vidéo Pro.';
      res.status(msg.includes('désactiv') || msg.includes('suspendu') ? 403 : 429).json({ error: msg });
      return;
    }

    const wallet = ensureAiStudioWallet(userId);
    const baseEditorCost = computeUnlockCreditCost({
      mode: 'video_editor',
      assetKind: 'video',
      planCode: wallet.planCode,
    });
    const hdExtraCost = quality === 'hd' ? Math.max(0, Math.round(cfg.hdVideoExportExtraCredits || 0)) : 0;
    const editorCreditCost = baseEditorCost + hdExtraCost;

    try {
      assertCanAffordCombinedStudioCost({
        userId,
        userRole,
        cost: editorCreditCost,
        allowFreeTrial: baseEditorCost === 1 && hdExtraCost === 0,
        actionLabel: quality === 'hd' ? 'Montage Multi-Clips Full HD 1080p' : 'Montage Multi-Clips & Sous-titres',
      });
    } catch (creditErr) {
      res.status(402).json({
        error: creditErr instanceof Error ? creditErr.message : 'Crédits AI Studio insuffisants.',
      });
      return;
    }

    const targetRatio: StudioAspectRatio =
      aspectRatio === '1:1' || aspectRatio === '16:9' ? aspectRatio : '9:16';
    const estimatedTotalSec = Math.min(
      60,
      Math.max(5, Math.ceil(clips.reduce((sum, c) => sum + c.durationSec, 0) / speed))
    );

    let musicBuffer: Buffer | null = null;
    if (typeof audioTrackId === 'string' && audioTrackId.trim()) {
      const trRes = await resolveStudioAudioTrackBuffer({
        userId,
        trackId: audioTrackId.trim(),
        durationSec: estimatedTotalSec,
      });
      musicBuffer = trRes.buffer;
    }

    let voiceoverBuffer: Buffer | null = null;
    if (typeof voiceoverAssetId === 'string' && voiceoverAssetId.trim()) {
      try {
        const voRes = await resolveStudioAudioTrackBuffer({
          userId,
          trackId: voiceoverAssetId.trim(),
          durationSec: estimatedTotalSec,
        });
        voiceoverBuffer = voRes.buffer;
      } catch {
        voiceoverBuffer = null;
      }
    }

    const safeCaptionsEnabled = Boolean(captionsEnabled);
    const safeCaptionStyle = normalizeCaptionStyle(captionStyle);
    const safeCaptionPosition = normalizeCaptionPosition(captionPosition);
    const safeCues = safeCaptionsEnabled ? sanitizeCaptionCues(rawCaptionCues, estimatedTotalSec) : [];

    const rendered = await renderMultiClipStoryboardVideo({
      userId,
      clips,
      aspectRatio: targetRatio,
      quality,
      transition,
      transitionDurationSec:
        typeof rawTransitionDur === 'number' && Number.isFinite(rawTransitionDur) ? rawTransitionDur : 0.4,
      fitMode,
      motionPreset,
      speed,
      colorFilter: VALID_VIDEO_GRADES.has(String(colorFilter || ''))
        ? (String(colorFilter) as VideoColorGradeId)
        : 'none',
      accentColor: typeof accentColor === 'string' ? accentColor : '#10b981',
      keepOriginalAudio: rawKeepOriginalAudio !== false,
      originalVolume:
        typeof rawOriginalVolume === 'number' && Number.isFinite(rawOriginalVolume) ? rawOriginalVolume : 0.9,
      autoDucking: rawAutoDucking !== false,
      audioFadeOut: rawAudioFadeOut !== false,
      musicBuffer,
      musicVolume: typeof musicVolume === 'number' && Number.isFinite(musicVolume) ? musicVolume : 0.4,
      voiceoverBuffer,
      voiceoverVolume:
        typeof voiceoverVolume === 'number' && Number.isFinite(voiceoverVolume) ? voiceoverVolume : 1.0,
      captionsEnabled: safeCaptionsEnabled && safeCues.length > 0,
      captionStyle: safeCaptionStyle,
      captionPosition: safeCaptionPosition,
      captionCues: safeCues,
    });

    // Strict anti-leak watermarking before any client preview access
    const previewBuffer = await generateWatermarkedPreviewVideo(rendered.buffer, rendered.width, rendered.height);

    const videoAssetId = randomUUID();
    const videoJobId = randomUUID();
    const videoMediaId = randomUUID();
    const objectKey = `whatsads/ads/${userId}/${videoMediaId}_storyboard_studio.mp4`;
    const previewVideoKey = `whatsads/studio-temp/${userId}/${videoAssetId}_preview.mp4`;

    const [r2, r2Preview] = await Promise.all([
      uploadBufferToCloudflareR2({ key: objectKey, buffer: rendered.buffer, contentType: 'video/mp4' }),
      uploadBufferToCloudflareR2({ key: previewVideoKey, buffer: previewBuffer, contentType: 'video/mp4' }),
    ]);

    // CRITICAL billing safety: never debit credits if Backblaze B2 upload failed
    if (!r2.uploaded || !r2Preview.uploaded) {
      if (r2.uploaded) await deleteFromCloudflareR2(objectKey, r2.provider).catch(() => {});
      if (r2Preview.uploaded) await deleteFromCloudflareR2(previewVideoKey, r2Preview.provider).catch(() => {});
      res.status(503).json({
        error:
          'Stockage média Backblaze B2 indisponible : aucun crédit n’a été débité. Réessayez dans un instant ou utilisez l’export Local 0 Mo.',
      });
      return;
    }

    const guardedVideoUrl = `/api/v1/campaigns/media/asset/${videoMediaId}`;
    const now = new Date().toISOString();
    const isDraftDefer = Boolean(deferPermanentStorage || !resolvedBinding.resolvedCampaignId);
    const retentionDays = isDraftDefer ? 1 : Math.max(7, cfg.retentionDays || 30);
    const storageTier = isDraftDefer ? 'ephemeral_24h' : 'committed_30d';
    const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString();
    const baseLabel =
      typeof rawTitle === 'string' && rawTitle.trim()
        ? rawTitle.trim().slice(0, 60)
        : typeof brandName === 'string' && brandName.trim()
        ? `${brandName.trim().slice(0, 40)} · Storyboard`
        : 'Storyboard Multi-Clips';
    const qualityTag = quality === 'hd' ? ' · 1080p HD' : '';
    const cleanTitle = `${baseLabel} (${targetRatio} · ${rendered.durationSec}s${qualityTag})`;

    let payloadResult: {
      id: string;
      mediaAssetId: string;
      campaignId: string | null;
      draftId: string | null;
      previewUrl: string;
      secureUrl: string;
      title: string;
      mode: AiStudioMode;
      aspectRatio: StudioAspectRatio;
      width: number;
      height: number;
      durationSec: number;
      sizeBytes: number;
      creditsSpent: number;
      monthlyQuotaSpent: number;
      expiresAt: string;
      thumbnailPreviewDataUrl: string | null;
    };

    try {
      payloadResult = withTransaction((txDb) => {
        const billingRes = consumeComposedVideoBillingAtomic({
          userId,
          userRole,
          allowFreeTrial: baseEditorCost === 1 && hdExtraCost === 0,
          steps:
            editorCreditCost > 0
              ? [
                  {
                    mode: 'video_editor',
                    assetId: videoAssetId,
                    cost: editorCreditCost,
                    notePrefix: `Storyboard ${rendered.clipCount} clips (${rendered.durationSec}s · ${targetRatio}${qualityTag})`,
                    incrementTotalUnlocked: true,
                  },
                ]
              : [],
        });

        txDb.prepare(`
          INSERT INTO media_assets (
            id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
            data_base64, resource_type, mime_type, size_bytes, moderation_status,
            expires_at, storage_tier, storage_purged, created_at
          ) VALUES (?, ?, ?, ?, ?, NULL, NULL, 'video', 'video/mp4', ?, 'approved', ?, ?, 0, ?)
        `).run(
          videoMediaId,
          userId,
          r2.provider,
          objectKey,
          guardedVideoUrl,
          rendered.buffer.byteLength,
          expiresAt,
          storageTier,
          now
        );

        const outPayload = {
          id: videoAssetId,
          mediaAssetId: videoMediaId,
          campaignId: resolvedBinding.resolvedCampaignId,
          draftId: resolvedBinding.resolvedDraftId,
          previewUrl: `/api/v1/ai-studio/preview/${videoAssetId}`,
          secureUrl: guardedVideoUrl,
          title: cleanTitle,
          mode: 'video_editor' as AiStudioMode,
          aspectRatio: targetRatio,
          width: rendered.width,
          height: rendered.height,
          durationSec: rendered.durationSec,
          sizeBytes: rendered.buffer.byteLength,
          creditsSpent: billingRes.totalPermanentCreditsSpent,
          monthlyQuotaSpent: billingRes.totalMonthlySpent,
          expiresAt,
          thumbnailPreviewDataUrl: rendered.thumbnailBase64
            ? `data:image/jpeg;base64,${rendered.thumbnailBase64}`
            : null,
        };

        txDb.prepare(`
          INSERT INTO ai_studio_jobs (
            id, user_id, campaign_id, draft_id, mode, business_vertical, aspect_ratio,
            prompt_text, preserve_product_pixels, status, provider_used, cost_credits, is_free_trial,
            progress_pct, stage_label, result_json, created_at, completed_at
          ) VALUES (?, ?, ?, ?, 'video_editor', 'general', ?, ?, 1, 'completed', 'whatsads_ffmpeg_storyboard', ?, 0, 100, 'Storyboard assemblé !', ?, ?, ?)
        `).run(
          videoJobId,
          userId,
          resolvedBinding.resolvedCampaignId,
          resolvedBinding.resolvedDraftId,
          targetRatio,
          cleanTitle,
          billingRes.totalChargedUnits,
          JSON.stringify({ video: { ...outPayload, thumbnailPreviewDataUrl: null }, clipCount: rendered.clipCount, captionCount: rendered.captionCount, quality, transition }),
          now,
          now
        );

        txDb.prepare(`
          INSERT INTO ai_studio_assets (
            id, job_id, user_id, campaign_id, draft_id, asset_kind, title, mode, aspect_ratio,
            mime_type, width, height, duration_sec, size_bytes, status, is_free_preview, watermark_tag,
            preview_data_base64, clean_data_base64, r2_preview_key, r2_clean_key,
            unlocked_media_asset_id, unlocked_url, linked_audio_asset_id,
            thumbnail_preview_base64, template_id, motion_preset, expires_at, storage_purged,
            metadata_json, created_at, unlocked_at
          ) VALUES (?, ?, ?, ?, ?, 'video', ?, 'video_editor', ?, 'video/mp4', ?, ?, ?, ?, 'preview_locked', 0, ?, NULL, NULL, ?, NULL, ?, ?, ?, ?, NULL, ?, ?, 0, ?, ?, NULL)
        `).run(
          videoAssetId,
          videoJobId,
          userId,
          resolvedBinding.resolvedCampaignId,
          resolvedBinding.resolvedDraftId,
          cleanTitle,
          targetRatio,
          rendered.width,
          rendered.height,
          rendered.durationSec,
          rendered.buffer.byteLength,
          `WA_SB_PREV_${videoAssetId.slice(0, 8).toUpperCase()}`,
          previewVideoKey,
          videoMediaId,
          guardedVideoUrl,
          typeof audioTrackId === 'string' && audioTrackId ? audioTrackId : null,
          rendered.thumbnailBase64 || null,
          motionPreset,
          expiresAt,
          JSON.stringify({
            storyboardMultiClip: true,
            clipCount: rendered.clipCount,
            captionCount: rendered.captionCount,
            captionStyle: safeCaptionStyle,
            captionPosition: safeCaptionPosition,
            colorFilter: colorFilter || 'none',
            quality,
            transition,
            fitMode,
            speed,
            storageProvider: r2.provider,
          }),
          now
        );

        txDb
          .prepare('UPDATE ai_studio_wallets SET total_generations = total_generations + 1, updated_at = ? WHERE user_id = ?')
          .run(now, userId);

        return outPayload;
      });
    } catch (txErr) {
      await deleteFromCloudflareR2(objectKey, r2.provider).catch(() => {});
      await deleteFromCloudflareR2(previewVideoKey, r2Preview.provider).catch(() => {});
      throw txErr;
    }

    schedulePostgresTablesSync(['media_assets', 'ai_studio_jobs', 'ai_studio_assets', 'ai_studio_wallets'], 250);
    res.status(201).json({
      video: payloadResult,
      clipCount: rendered.clipCount,
      captionCount: rendered.captionCount,
      quality,
      transition,
    });
  } catch (err: unknown) {
    res
      .status(mapStudioErrorStatus(err))
      .json({ error: err instanceof Error ? err.message : 'Erreur assemblage storyboard multi-clips.' });
  }
});

// Lightweight async job store for multi-format & A/B export packs (prevents HTTP timeouts on proxies/Cloud Run)
interface ExportPackJobState {
  jobId: string;
  packId: string;
  userId: string;
  mode: 'formats' | 'ab_variants';
  status: 'processing' | 'completed' | 'failed';
  totalItems: number;
  completedItems: number;
  progressPct: number;
  stageLabel: string;
  items: Array<{
    variantId: string;
    variantLabel: string;
    shortTag: string;
    aspectRatio: StudioExportAspectRatio;
    captionCount: number;
    video: {
      id: string;
      mediaAssetId: string;
      campaignId: string | null;
      draftId: string | null;
      previewUrl: string;
      secureUrl: string;
      title: string;
      mode: AiStudioMode;
      aspectRatio: StudioAspectRatio;
      width: number;
      height: number;
      durationSec: number;
      sizeBytes: number;
      creditsSpent: number;
      monthlyQuotaSpent: number;
      expiresAt: string;
      thumbnailPreviewDataUrl: string | null;
    };
  }>;
  error: string | null;
  createdAtMs: number;
  updatedAtMs: number;
}

const exportPackJobs = new Map<string, ExportPackJobState>();

function pruneOldExportPackJobs() {
  const cutoff = Date.now() - 30 * 60 * 1000;
  for (const [id, st] of exportPackJobs.entries()) {
    if (st.updatedAtMs < cutoff) {
      exportPackJobs.delete(id);
    }
  }
}

aiStudioRouter.get('/video-editor/export-pack/jobs/:jobId', authenticateSession, (req: AuthRequest, res) => {
  pruneOldExportPackJobs();
  const job = exportPackJobs.get(req.params.jobId);
  if (!job) {
    res.status(404).json({ error: 'Tâche d’export introuvable ou expirée.' });
    return;
  }
  const isAdmin = ADMIN_ROLES.includes(req.user!.role);
  if (job.userId !== req.user!.id && !isAdmin) {
    res.status(403).json({ error: 'Accès interdit à cette tâche d’export.' });
    return;
  }
  res.json({
    jobId: job.jobId,
    packId: job.packId,
    mode: job.mode,
    status: job.status,
    totalItems: job.totalItems,
    completedItems: job.completedItems,
    progressPct: job.progressPct,
    stageLabel: job.stageLabel,
    items: job.status === 'completed' ? job.items : [],
    error: job.error,
  });
});

aiStudioRouter.post('/video-editor/export-pack', authenticateSession, async (req: AuthRequest, res) => {
  try {
    pruneOldExportPackJobs();
    const cfg = getAiStudioAdminConfig();
    if (!cfg.enabled) {
      res.status(503).json({ error: 'AI Studio est temporairement en maintenance.' });
      return;
    }

    const userId = req.user!.id;
    const userRole = req.user!.role;
    const body = (req.body || {}) as Record<string, unknown>;
    const {
      campaignId,
      draftId,
      clips: rawClips,
      mode: rawMode,
      primaryAspectRatio: rawPrimaryRatio,
      formats: rawFormats,
      variantIds: rawVariantIds,
      quality: rawQuality,
      transition: rawTransition,
      transitionDurationSec: rawTransitionDur,
      fitMode: rawFitMode,
      motionPreset: rawMotionPreset,
      speed: rawSpeed,
      colorFilter,
      accentColor,
      keepOriginalAudio: rawKeepOriginalAudio,
      originalVolume: rawOriginalVolume,
      autoDucking: rawAutoDucking,
      audioFadeOut: rawAudioFadeOut,
      audioTrackId,
      musicVolume,
      voiceoverAssetId,
      voiceoverVolume,
      captionsEnabled,
      captionStyle,
      captionPosition,
      captionCues: rawCaptionCues,
      brandName,
      headline,
      priceTag,
      deferPermanentStorage,
      async: rawAsync,
    } = body;

    if (!Array.isArray(rawClips) || rawClips.length === 0) {
      res.status(400).json({ error: 'Ajoutez au moins un clip (vidéo ou photo) pour créer le pack.' });
      return;
    }
    if (rawClips.length > 8) {
      res.status(400).json({ error: 'Maximum 8 clips autorisés par pack.' });
      return;
    }

    const quality = normalizeStoryboardQuality(rawQuality);
    if (quality === 'hd' && !cfg.allowHdVideoExport) {
      res.status(403).json({
        error: 'L’export Full HD 1080p est désactivé par l’administrateur. Sélectionnez la qualité Rapide.',
      });
      return;
    }

    const transition = normalizeStoryboardTransition(rawTransition);
    const fitMode = normalizeStoryboardFitMode(rawFitMode);
    const motionPreset = normalizeStoryboardMotionPreset(rawMotionPreset);
    const speed =
      typeof rawSpeed === 'number' && Number.isFinite(rawSpeed)
        ? Math.max(0.75, Math.min(1.5, rawSpeed))
        : 1.0;

    const clips: StoryboardClipInput[] = [];
    for (const item of rawClips) {
      if (!item || typeof item !== 'object') {
        res.status(400).json({ error: 'Clip invalide dans le pack.' });
        return;
      }
      const rec = item as Record<string, unknown>;
      const clipId = typeof rec.clipId === 'string' ? rec.clipId.trim() : '';
      const kind = rec.kind === 'video' || rec.kind === 'image' ? rec.kind : null;
      if (!clipId || !kind) {
        res.status(400).json({ error: 'Chaque clip doit contenir un identifiant et un type.' });
        return;
      }
      const durationSec = Math.max(1.0, Math.min(15.0, Number(rec.durationSec ?? 3.5) || 3.5));
      const trimStartSec =
        kind === 'video' && typeof rec.trimStartSec === 'number' && Number.isFinite(rec.trimStartSec)
          ? Math.max(0, rec.trimStartSec)
          : undefined;
      clips.push({ clipId, kind, durationSec, trimStartSec });
    }

    const packMode: 'formats' | 'ab_variants' = rawMode === 'ab_variants' ? 'ab_variants' : 'formats';
    const primaryRatio: StudioExportAspectRatio =
      rawPrimaryRatio === '1:1' || rawPrimaryRatio === '16:9' ? rawPrimaryRatio : '9:16';

    const estimatedTotalSec = Math.min(
      60,
      Math.max(5, Math.ceil(clips.reduce((sum, c) => sum + c.durationSec, 0) / speed))
    );
    const safeCaptionsEnabled = Boolean(captionsEnabled);
    const safeCaptionStyle = normalizeCaptionStyle(captionStyle);
    const safeCaptionPosition = normalizeCaptionPosition(captionPosition);
    const baseCues = safeCaptionsEnabled ? sanitizeCaptionCues(rawCaptionCues, estimatedTotalSec) : [];

    const plan = buildExportPackPlan({
      mode: packMode,
      primaryAspectRatio: primaryRatio,
      formats: rawFormats,
      variantIds: rawVariantIds,
      baseColorFilter: typeof colorFilter === 'string' ? colorFilter : 'none',
      baseCaptionStyle: safeCaptionStyle,
      baseCues,
      priceTag: typeof priceTag === 'string' ? priceTag : undefined,
      headline: typeof headline === 'string' ? headline : undefined,
    });

    let resolvedBinding: { resolvedCampaignId: string | null; resolvedDraftId: string | null };
    try {
      resolvedBinding = assertValidStudioCampaignBinding({
        userId,
        userRole,
        campaignId: typeof campaignId === 'string' ? campaignId : null,
        draftId: typeof draftId === 'string' ? draftId : null,
      });
    } catch (bindErr) {
      res.status(400).json({
        error: bindErr instanceof Error ? bindErr.message : 'Chaque pack vidéo doit être lié à une campagne ou un brouillon.',
        campaignBindingRequired: true,
      });
      return;
    }

    try {
      assertStudioFeatureQuotaAvailable({
        userId,
        mode: 'video_editor',
        userRole,
      });
    } catch (quotaErr) {
      const msg = quotaErr instanceof Error ? quotaErr.message : 'Limite mensuelle atteinte pour Montage Vidéo Pro.';
      res.status(msg.includes('désactiv') || msg.includes('suspendu') ? 403 : 429).json({ error: msg });
      return;
    }

    const wallet = ensureAiStudioWallet(userId);
    const baseUnitCost = computeUnlockCreditCost({
      mode: 'video_editor',
      assetKind: 'video',
      planCode: wallet.planCode,
    });
    const hdExtraCost = quality === 'hd' ? Math.max(0, Math.round(cfg.hdVideoExportExtraCredits || 0)) : 0;
    const unitCost = baseUnitCost + hdExtraCost;
    const totalCost = unitCost * plan.length;

    try {
      assertCanAffordCombinedStudioCost({
        userId,
        userRole,
        cost: totalCost,
        allowFreeTrial: baseUnitCost === 1 && hdExtraCost === 0 && plan.length === 1,
        actionLabel: packMode === 'ab_variants' ? 'Variantes A/B Vidéo' : 'Pack Multi-Format Vidéo',
      });
    } catch (creditErr) {
      res.status(402).json({
        error: creditErr instanceof Error ? creditErr.message : 'Crédits AI Studio insuffisants pour ce pack.',
      });
      return;
    }

    const packId = randomUUID();
    const jobId = randomUUID();
    const jobState: ExportPackJobState = {
      jobId,
      packId,
      userId,
      mode: packMode,
      status: 'processing',
      totalItems: plan.length,
      completedItems: 0,
      progressPct: 5,
      stageLabel: 'Préparation de la file de rendu...',
      items: [],
      error: null,
      createdAtMs: Date.now(),
      updatedAtMs: Date.now(),
    };

    const runPackWorker = async (): Promise<ExportPackJobState['items']> => {
      let musicBuffer: Buffer | null = null;
      if (typeof audioTrackId === 'string' && audioTrackId.trim()) {
        jobState.stageLabel = 'Chargement de la piste musicale...';
        jobState.updatedAtMs = Date.now();
        const trRes = await resolveStudioAudioTrackBuffer({
          userId,
          trackId: audioTrackId.trim(),
          durationSec: estimatedTotalSec,
        });
        musicBuffer = trRes.buffer;
      }

      let voiceoverBuffer: Buffer | null = null;
      if (typeof voiceoverAssetId === 'string' && voiceoverAssetId.trim()) {
        try {
          const voRes = await resolveStudioAudioTrackBuffer({
            userId,
            trackId: voiceoverAssetId.trim(),
            durationSec: estimatedTotalSec,
          });
          voiceoverBuffer = voRes.buffer;
        } catch {
          voiceoverBuffer = null;
        }
      }

      const uploadedObjects: Array<{ key: string; provider: string }> = [];
      const prepared: Array<{
        jobPlan: (typeof plan)[number];
        rendered: Awaited<ReturnType<typeof renderMultiClipStoryboardVideo>>;
        videoAssetId: string;
        videoJobId: string;
        videoMediaId: string;
        objectKey: string;
        previewVideoKey: string;
        r2Provider: string;
        guardedVideoUrl: string;
        cleanTitle: string;
      }> = [];

      const baseLabel =
        typeof brandName === 'string' && brandName.trim()
          ? brandName.trim().slice(0, 36)
          : packMode === 'ab_variants'
          ? 'Variante Vidéo'
          : 'Pack Vidéo';
      const qualityTag = quality === 'hd' ? ' · 1080p HD' : '';

      try {
        for (let idx = 0; idx < plan.length; idx++) {
          const jobPlan = plan[idx];
          jobState.stageLabel = `Rendu ${idx + 1}/${plan.length} (${jobPlan.shortTag})${qualityTag}...`;
          jobState.progressPct = Math.min(85, Math.round(10 + (idx / plan.length) * 72));
          jobState.updatedAtMs = Date.now();

          const rendered = await renderMultiClipStoryboardVideo({
            userId,
            clips,
            aspectRatio: jobPlan.aspectRatio,
            quality,
            transition,
            transitionDurationSec:
              typeof rawTransitionDur === 'number' && Number.isFinite(rawTransitionDur) ? rawTransitionDur : 0.4,
            fitMode,
            motionPreset,
            speed,
            colorFilter: jobPlan.colorFilter,
            accentColor: typeof accentColor === 'string' ? accentColor : '#10b981',
            keepOriginalAudio: rawKeepOriginalAudio !== false,
            originalVolume:
              typeof rawOriginalVolume === 'number' && Number.isFinite(rawOriginalVolume) ? rawOriginalVolume : 0.9,
            autoDucking: rawAutoDucking !== false,
            audioFadeOut: rawAudioFadeOut !== false,
            musicBuffer,
            musicVolume: typeof musicVolume === 'number' && Number.isFinite(musicVolume) ? musicVolume : 0.4,
            voiceoverBuffer,
            voiceoverVolume:
              typeof voiceoverVolume === 'number' && Number.isFinite(voiceoverVolume) ? voiceoverVolume : 1.0,
            captionsEnabled: safeCaptionsEnabled && jobPlan.captionCues.length > 0,
            captionStyle: jobPlan.captionStyle,
            captionPosition: safeCaptionPosition,
            captionCues: jobPlan.captionCues,
          });

          const previewBuffer = await generateWatermarkedPreviewVideo(
            rendered.buffer,
            rendered.width,
            rendered.height
          );

          const videoAssetId = randomUUID();
          const videoJobId = randomUUID();
          const videoMediaId = randomUUID();
          const objectKey = `whatsads/ads/${userId}/${videoMediaId}_pack_${jobPlan.index}.mp4`;
          const previewVideoKey = `whatsads/studio-temp/${userId}/${videoAssetId}_preview.mp4`;

          jobState.stageLabel = `Envoi Backblaze B2 (${idx + 1}/${plan.length})...`;
          jobState.updatedAtMs = Date.now();

          const [r2, r2Preview] = await Promise.all([
            uploadBufferToCloudflareR2({ key: objectKey, buffer: rendered.buffer, contentType: 'video/mp4' }),
            uploadBufferToCloudflareR2({ key: previewVideoKey, buffer: previewBuffer, contentType: 'video/mp4' }),
          ]);
          if (r2.uploaded) uploadedObjects.push({ key: objectKey, provider: r2.provider });
          if (r2Preview.uploaded) uploadedObjects.push({ key: previewVideoKey, provider: r2Preview.provider });

          // CRITICAL billing safety: fail & roll back cleanly if Backblaze B2 fails
          if (!r2.uploaded || !r2Preview.uploaded) {
            throw new Error(
              'Stockage média Backblaze B2 indisponible : aucun crédit n’a été débité pour ce pack.'
            );
          }

          prepared.push({
            jobPlan,
            rendered,
            videoAssetId,
            videoJobId,
            videoMediaId,
            objectKey,
            previewVideoKey,
            r2Provider: r2.provider,
            guardedVideoUrl: `/api/v1/campaigns/media/asset/${videoMediaId}`,
            cleanTitle: `${baseLabel} · ${jobPlan.titleSuffix} (${rendered.durationSec}s${qualityTag})`,
          });

          jobState.completedItems = idx + 1;
          jobState.progressPct = Math.min(90, Math.round(12 + ((idx + 1) / plan.length) * 76));
          jobState.updatedAtMs = Date.now();
        }
      } catch (renderErr) {
        await Promise.all(
          uploadedObjects.map((obj) => deleteFromCloudflareR2(obj.key, obj.provider).catch(() => {}))
        );
        throw renderErr;
      }

      const now = new Date().toISOString();
      const isDraftDefer = Boolean(deferPermanentStorage || !resolvedBinding.resolvedCampaignId);
      const retentionDays = isDraftDefer ? 1 : Math.max(7, cfg.retentionDays || 30);
      const storageTier = isDraftDefer ? 'ephemeral_24h' : 'committed_30d';
      const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString();

      let outItems: ExportPackJobState['items'] = [];
      try {
        outItems = withTransaction((txDb) => {
          const billingSteps =
            unitCost > 0
              ? prepared.map((p) => ({
                  mode: 'video_editor' as AiStudioMode,
                  assetId: p.videoAssetId,
                  cost: unitCost,
                  notePrefix: `${packMode === 'ab_variants' ? 'Variante' : 'Format'} ${p.jobPlan.shortTag} (${p.rendered.durationSec}s${qualityTag})`,
                  incrementTotalUnlocked: true,
                }))
              : [];

          const billingRes = consumeComposedVideoBillingAtomic({
            userId,
            userRole,
            allowFreeTrial: baseUnitCost === 1 && hdExtraCost === 0 && prepared.length === 1,
            steps: billingSteps,
          });

          const count = Math.max(1, prepared.length);
          const baseCredits = Math.floor(billingRes.totalPermanentCreditsSpent / count);
          const remCredits = billingRes.totalPermanentCreditsSpent - baseCredits * count;
          const baseQuota = Math.floor(billingRes.totalMonthlySpent / count);
          const remQuota = billingRes.totalMonthlySpent - baseQuota * count;
          const built: ExportPackJobState['items'] = [];

          for (let idx = 0; idx < prepared.length; idx++) {
            const p = prepared[idx];
            const itemCredits = baseCredits + (idx < remCredits ? 1 : 0);
            const itemQuota = baseQuota + (idx < remQuota ? 1 : 0);
            txDb.prepare(`
              INSERT INTO media_assets (
                id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
                data_base64, resource_type, mime_type, size_bytes, moderation_status,
                expires_at, storage_tier, storage_purged, created_at
              ) VALUES (?, ?, ?, ?, ?, NULL, NULL, 'video', 'video/mp4', ?, 'approved', ?, ?, 0, ?)
            `).run(
              p.videoMediaId,
              userId,
              p.r2Provider,
              p.objectKey,
              p.guardedVideoUrl,
              p.rendered.buffer.byteLength,
              expiresAt,
              storageTier,
              now
            );

            const videoPayload = {
              id: p.videoAssetId,
              mediaAssetId: p.videoMediaId,
              campaignId: resolvedBinding.resolvedCampaignId,
              draftId: resolvedBinding.resolvedDraftId,
              previewUrl: `/api/v1/ai-studio/preview/${p.videoAssetId}`,
              secureUrl: p.guardedVideoUrl,
              title: p.cleanTitle,
              mode: 'video_editor' as AiStudioMode,
              aspectRatio: p.jobPlan.aspectRatio,
              width: p.rendered.width,
              height: p.rendered.height,
              durationSec: p.rendered.durationSec,
              sizeBytes: p.rendered.buffer.byteLength,
              creditsSpent: itemCredits,
              monthlyQuotaSpent: itemQuota,
              expiresAt,
              thumbnailPreviewDataUrl: p.rendered.thumbnailBase64
                ? `data:image/jpeg;base64,${p.rendered.thumbnailBase64}`
                : null,
            };

            txDb.prepare(`
              INSERT INTO ai_studio_jobs (
                id, user_id, campaign_id, draft_id, mode, business_vertical, aspect_ratio,
                prompt_text, preserve_product_pixels, status, provider_used, cost_credits, is_free_trial,
                progress_pct, stage_label, result_json, created_at, completed_at
              ) VALUES (?, ?, ?, ?, 'video_editor', 'general', ?, ?, 1, 'completed', 'whatsads_ffmpeg_pack', ?, 0, 100, 'Pack exporté !', ?, ?, ?)
            `).run(
              p.videoJobId,
              userId,
              resolvedBinding.resolvedCampaignId,
              resolvedBinding.resolvedDraftId,
              p.jobPlan.aspectRatio,
              p.cleanTitle,
              unitCost,
              JSON.stringify({ packId, packMode, variantId: p.jobPlan.variantId, quality, transition, video: { ...videoPayload, thumbnailPreviewDataUrl: null } }),
              now,
              now
            );

            txDb.prepare(`
              INSERT INTO ai_studio_assets (
                id, job_id, user_id, campaign_id, draft_id, asset_kind, title, mode, aspect_ratio,
                mime_type, width, height, duration_sec, size_bytes, status, is_free_preview, watermark_tag,
                preview_data_base64, clean_data_base64, r2_preview_key, r2_clean_key,
                unlocked_media_asset_id, unlocked_url, linked_audio_asset_id,
                thumbnail_preview_base64, template_id, motion_preset, expires_at, storage_purged,
                metadata_json, created_at, unlocked_at
              ) VALUES (?, ?, ?, ?, ?, 'video', ?, 'video_editor', ?, 'video/mp4', ?, ?, ?, ?, 'preview_locked', 0, ?, NULL, NULL, ?, NULL, ?, ?, ?, ?, NULL, ?, ?, 0, ?, ?, NULL)
            `).run(
              p.videoAssetId,
              p.videoJobId,
              userId,
              resolvedBinding.resolvedCampaignId,
              resolvedBinding.resolvedDraftId,
              p.cleanTitle,
              p.jobPlan.aspectRatio,
              p.rendered.width,
              p.rendered.height,
              p.rendered.durationSec,
              p.rendered.buffer.byteLength,
              `WA_PK_PREV_${p.videoAssetId.slice(0, 8).toUpperCase()}`,
              p.previewVideoKey,
              p.videoMediaId,
              p.guardedVideoUrl,
              typeof audioTrackId === 'string' && audioTrackId ? audioTrackId : null,
              p.rendered.thumbnailBase64 || null,
              motionPreset,
              expiresAt,
              JSON.stringify({
                exportPackId: packId,
                packMode,
                variantId: p.jobPlan.variantId,
                variantLabel: p.jobPlan.variantLabel,
                shortTag: p.jobPlan.shortTag,
                colorFilter: p.jobPlan.colorFilter,
                captionStyle: p.jobPlan.captionStyle,
                captionCount: p.rendered.captionCount,
                quality,
                transition,
                fitMode,
                speed,
                storageProvider: p.r2Provider,
              }),
              now
            );

            built.push({
              variantId: p.jobPlan.variantId,
              variantLabel: p.jobPlan.variantLabel,
              shortTag: p.jobPlan.shortTag,
              aspectRatio: p.jobPlan.aspectRatio,
              captionCount: p.rendered.captionCount,
              video: videoPayload,
            });
          }

          txDb
            .prepare('UPDATE ai_studio_wallets SET total_generations = total_generations + ?, updated_at = ? WHERE user_id = ?')
            .run(prepared.length, now, userId);

          return built;
        });
      } catch (txErr) {
        await Promise.all(
          uploadedObjects.map((obj) => deleteFromCloudflareR2(obj.key, obj.provider).catch(() => {}))
        );
        throw txErr;
      }

      schedulePostgresTablesSync(['media_assets', 'ai_studio_jobs', 'ai_studio_assets', 'ai_studio_wallets'], 250);
      return outItems;
    };

    if (rawAsync === true) {
      exportPackJobs.set(jobId, jobState);
      void runPackWorker()
        .then((items) => {
          jobState.items = items;
          jobState.status = 'completed';
          jobState.completedItems = items.length;
          jobState.progressPct = 100;
          jobState.stageLabel = 'Pack prêt !';
          jobState.updatedAtMs = Date.now();
        })
        .catch((err) => {
          jobState.status = 'failed';
          jobState.error = err instanceof Error ? err.message : 'Erreur export pack multi-format / variantes A/B.';
          jobState.stageLabel = 'Échec du rendu';
          jobState.updatedAtMs = Date.now();
        });

      res.status(202).json({
        jobId,
        packId,
        mode: packMode,
        status: 'processing',
        totalItems: plan.length,
        completedItems: 0,
        progressPct: 5,
        stageLabel: jobState.stageLabel,
      });
      return;
    }

    const items = await runPackWorker();
    res.status(201).json({ packId, mode: packMode, items });
  } catch (err: unknown) {
    res
      .status(mapStudioErrorStatus(err))
      .json({ error: err instanceof Error ? err.message : 'Erreur export pack multi-format / variantes A/B.' });
  }
});
