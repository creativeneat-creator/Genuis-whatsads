import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { getDb } from '../db/client.ts';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
} from '../db/supabaseCache.service.ts';
import { deleteRemotePostgresRow, schedulePostgresTablesSync } from '../db/sync.service.ts';
import {
  ADMIN_ROLES,
  authenticateSession,
  extractSessionTokenFromRequest,
  requireRoles,
  type AuthRequest,
} from '../modules/identity/auth.middleware.ts';
import { hashToken } from '../modules/identity/auth.service.ts';
import { logAudit } from '../modules/audit/audit.service.ts';
import {
  deleteFromCloudflareR2,
  fetchFromCloudflareR2,
  uploadBufferToCloudflareR2,
} from '../modules/media/cloudflare.service.ts';
import { optimizeMediaBufferBeforeCloudflare } from '../modules/media/mediaOptimizer.service.ts';
import {
  assertCanAffordCutoutZeroLoss,
  assertCanAffordPromptRewriteAi,
  assertStudioFeatureQuotaAvailable,
  assertValidStudioCampaignBinding,
  computeUnlockCreditCost,
  consumeCutoutZeroLossCredits,
  consumePromptRewriteAiCredits,
  consumePureAiVideoCredits,
  consumeStudioUnlockBalance,
  ensureAiStudioWallet,
  getAiStudioAdminConfig,
  getAiStudioAssetDownloadEligibility,
  getFullStudioWalletStatus,
  getProviderHealthStatus,
  getStudioPricingCatalogForCurrency,
  purchaseAiStudioWithWallet,
  purgeExpiredAiStudioMediaFiles,
  updateAiStudioAdminConfig,
  type AiStudioMode,
} from '../modules/ai-studio/studioConfigAndBilling.service.ts';
import {
  analyzeCampaignObjectiveForMotion,
  compose25DCommercialVideo,
  ensureSeededOfficialAudioTracks,
  generateMusicTrackWithLyria,
  generateStudioVisualAsset,
  generateWatermarkedPreviewVideo,
  removeBackgroundPreviewBuffer,
  rewriteStudioPromptWithAi,
  synthesizeStudioAudioBuffer,
  transcodeUploadedAudioToMp3,
  type StudioAspectRatio,
  type StudioAudioMood,
  type StudioBackdropStyle,
  type StudioVertical,
} from '../modules/ai-studio/studioMediaEngine.service.ts';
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
  getStudioTemplateById,
  getStudioTemplatesSummary,
  mutateAndPublishCommunityTemplate,
  searchStudioTemplates,
  type CatalogLayoutStyle,
  type StudioMotionPreset,
  type StudioTransitionStyle,
} from '../modules/ai-studio/studioTemplates.service.ts';
import { SUPPORTED_CURRENCY_CODES, formatSmartCurrencyAmount } from '../modules/finance/currencyPricing.service.ts';

export const aiStudioRouter = Router();

const ALLOWED_VISUAL_MODES = new Set([
  'prompt',
  'enhance',
  'bg_replace',
  'studio_shot',
  'mannequin',
  'catalog',
]);

const ALLOWED_AUDIO_MOODS = new Set<StudioAudioMood>(
  Object.keys(AUDIO_MOOD_METADATA) as StudioAudioMood[]
);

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
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur chargement AI Studio.' });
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
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur chargement des campagnes liées.' });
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
    res.status(400).json({ error: err instanceof Error ? err.message : 'Achat AI Studio impossible.' });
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
         WHERE user_id = ? AND asset_kind = 'audio' AND status = 'unlocked' AND COALESCE(storage_purged, 0) = 0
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
              audioUrl: t.audio_url || `/api/v1/ai-studio/audio/${t.id}/stream`,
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
        let trackType: AudioTrackType = 'musique';
        try {
          const parsed = JSON.parse(u.metadata_json || '{}');
          if (parsed.trackType === 'instru') trackType = 'instru';
        } catch {}
        return {
          id: u.id,
          title: u.title,
          trackType,
          durationSec: Number(u.duration_sec || 15),
          mimeType: u.mime_type,
          audioUrl: `/api/v1/ai-studio/audio/${u.id}/stream`,
          downloadable: false,
          createdAt: u.created_at,
        };
      }),
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur bibliothèque audio.' });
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
      const { token } = extractSessionTokenFromRequest(req);
      let viewer: { id: string; role: string } | undefined;
      if (token) {
        const sRow = db
          .prepare(
            `SELECT u.id, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.revoked_at IS NULL`
          )
          .get(hashToken(token)) as { id: string; role: string } | undefined;
        viewer = sRow;
      }
      if (!viewer || (viewer.id !== userAudioAsset.user_id && !ADMIN_ROLES.includes(viewer.role as never))) {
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
        } else if (ma?.provider === 'cloudflare_r2' && ma.public_id) {
          const remote = await fetchFromCloudflareR2(ma.public_id);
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

      res.setHeader('Content-Type', audioMime);
      res.setHeader('Content-Length', String(audioBuf.byteLength));
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.send(audioBuf);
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
        res.setHeader('Content-Type', track.mime_type || r2Custom.contentType || 'audio/mpeg');
        res.setHeader('Content-Length', String(r2Custom.buffer.byteLength));
        res.setHeader('Accept-Ranges', 'bytes');
        res.setHeader('Content-Disposition', 'inline');
        res.setHeader('Cache-Control', 'no-store, private');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(r2Custom.buffer);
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
        const b64 = synth.buffer.toString('base64');
        const now = new Date().toISOString();
        db.prepare(`
          INSERT INTO ai_studio_audio_tracks (
            id, title, track_type, mood, genre, sector_tags_json, source_engine, bpm, duration_sec, mime_type, audio_url, data_base64, is_official, created_by, active, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'polyphonic_studio', ?, ?, ?, ?, ?, 1, 'system', 1, ?)
          ON CONFLICT(id) DO UPDATE SET data_base64 = excluded.data_base64, track_type = excluded.track_type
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
          b64,
          now
        );
        track = { data_base64: b64, mime_type: synth.mimeType, audio_url: catTrack.audioUrl, r2_key: null, active: 1 };
      }
    }

    if (!track || track.active !== 1 || !track.data_base64) {
      res.status(404).json({ error: 'Piste audio introuvable.' });
      return;
    }

    const buf = Buffer.from(track.data_base64, 'base64');
    res.setHeader('Content-Type', track.mime_type || 'audio/mpeg');
    res.setHeader('Content-Length', String(buf.byteLength));
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Content-Disposition', 'inline');
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(buf);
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
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur chargement templates.' });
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

    if (engine === 'ai') {
      assertCanAffordPromptRewriteAi({ userId, userRole });
    }

    const result = await rewriteStudioPromptWithAi({
      userId,
      rawPrompt: String(body.prompt || ''),
      brandName: typeof body.brandName === 'string' ? body.brandName : undefined,
      vertical: (typeof body.vertical === 'string' ? body.vertical : 'general') as StudioVertical,
      channelScope: typeof body.channelScope === 'string' ? body.channelScope : undefined,
      priceTag: typeof body.priceTag === 'string' ? body.priceTag : undefined,
      mode: typeof body.mode === 'string' ? body.mode : undefined,
      language: typeof body.language === 'string' ? body.language : 'fr',
      engine,
    });

    let creditsSpent = 0;
    let remainingCredits: number | undefined;
    if (engine === 'ai' && result.providerUsed === 'gemini_flash_prompt_coach') {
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

    const isRefinementStroke = Boolean(
      typeof body.baseCutoutBase64 === 'string' && body.baseCutoutBase64.trim().length > 0
    );
    try {
      assertCanAffordCutoutZeroLoss({
        userId,
        userRole,
        skipQuotaCheck: isRefinementStroke,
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

    // Deduct credits / record usage only on initial cutout (or paid cutout), respecting Admin limits & pricing
    let creditsSpent = 0;
    let remainingCredits: number | undefined;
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

    res.json({
      ...result,
      creditsSpent,
      remainingCredits,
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
      .prepare('SELECT COUNT(*) as cnt FROM ai_studio_jobs WHERE user_id = ? AND created_at >= ?')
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

    const mode = String(body.mode || 'prompt') as AiStudioMode;
    const modeRule = cfg.usagePricing?.[mode];
    if (modeRule && modeRule.enabled === false) {
      res.status(403).json({ error: `Le mode « ${modeRule.label} » est désactivé par l’administrateur.` });
      return;
    }
    try {
      assertStudioFeatureQuotaAvailable({
        userId,
        mode,
        userRole: req.user!.role,
      });
    } catch (quotaErr) {
      res.status(429).json({
        error: quotaErr instanceof Error ? quotaErr.message : 'Limite mensuelle atteinte pour cette fonctionnalité.',
      });
      return;
    }

    const draftId = resolvedBinding.resolvedDraftId;
    const campaignId = resolvedBinding.resolvedCampaignId;
    const vertical = (typeof body.vertical === 'string' ? body.vertical : 'general') as StudioVertical;
    const aspectRatio = (
      body.aspectRatio === '1:1' || body.aspectRatio === '16:9' ? body.aspectRatio : '9:16'
    ) as StudioAspectRatio;

    const now = new Date().toISOString();
    const jobId = randomUUID();
    const assetId = randomUUID();
    const retentionDays = Math.max(7, cfg.retentionDays || 30);
    const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString();

    // Audio synthesis flow (uses Admin usagePricing.audio — strictly inline preview & video-mixing only, NEVER standalone download)
    if (mode === 'audio') {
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

      if (unlockCost === 0) {
        const mediaId = randomUUID();
        const objectKey = `whatsads/ads/${userId}/${mediaId}_studio_audio.${optimized.extension}`;
        const r2 = await uploadBufferToCloudflareR2({
          key: objectKey,
          buffer: optimized.buffer,
          contentType: optimized.mimeType,
        });
        // Always proxy via protected backend endpoint — never expose raw R2 URL for audio
        const proxyAudioUrl = `/api/v1/ai-studio/audio/${assetId}/stream`;
        unlockedUrl = proxyAudioUrl;
        const persistedBase64 = r2.uploaded ? null : optimized.buffer.toString('base64');

        db.prepare(`
          INSERT INTO media_assets (
            id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
            data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at
          ) VALUES (?, ?, 'cloudflare_r2', ?, ?, NULL, ?, 'audio', ?, ?, 'approved', ?)
        `).run(
          mediaId,
          userId,
          objectKey,
          proxyAudioUrl,
          persistedBase64,
          optimized.mimeType,
          optimized.compressedBytes,
          now
        );
        unlockedMediaAssetId = mediaId;
        status = 'unlocked';
      } else {
        const tempKey = `whatsads/studio-temp/${userId}/${assetId}_audio.${optimized.extension}`;
        const r2Temp = await uploadBufferToCloudflareR2({
          key: tempKey,
          buffer: optimized.buffer,
          contentType: optimized.mimeType,
        });
        if (r2Temp.uploaded) {
          r2TempAudioKey = tempKey;
        } else {
          const b64 = optimized.buffer.toString('base64');
          previewAudioB64 = b64;
          cleanAudioB64 = b64;
        }
      }

      db.prepare(`
        INSERT INTO ai_studio_jobs (
          id, user_id, campaign_id, draft_id, mode, business_vertical, aspect_ratio,
          prompt_text, preserve_product_pixels, status, provider_used, cost_credits, is_free_trial, created_at, completed_at
        ) VALUES (?, ?, ?, ?, 'audio', ?, '1:1', ?, 1, 'completed', 'whatsads_polyphonic_synth', ?, 0, ?, ?)
      `).run(jobId, userId, campaignId, draftId, vertical, `${trackType}:${mood} (${durationSec}s)`, unlockCost, now, now);

      db.prepare(`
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

      db.prepare(
        'UPDATE ai_studio_wallets SET total_generations = total_generations + 1, updated_at = ? WHERE user_id = ?'
      ).run(now, userId);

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

    if (!ALLOWED_VISUAL_MODES.has(mode)) {
      res.status(400).json({ error: 'Mode AI Studio non reconnu.' });
      return;
    }

    const visualMode = mode as Exclude<AiStudioMode, 'audio' | 'video_compose' | 'video_pure_ai' | 'prompt_rewrite_ai'>;
    const prompt = String(body.prompt || '').trim().slice(0, 600);
    if (!prompt && visualMode === 'prompt') {
      res.status(400).json({ error: 'Décrivez votre visuel publicitaire ou importez une photo produit.' });
      return;
    }
    if (
      ['enhance', 'bg_replace', 'studio_shot', 'mannequin'].includes(visualMode) &&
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

    const generated = await generateStudioVisualAsset({
      userId,
      mode: visualMode,
      prompt: prompt || 'Mise en valeur produit WhatsAds',
      brandName: typeof body.brandName === 'string' ? body.brandName.slice(0, 60) : undefined,
      headline: typeof body.headline === 'string' ? body.headline.slice(0, 80) : undefined,
      priceTag: typeof body.priceTag === 'string' ? body.priceTag.slice(0, 32) : undefined,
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
      removeBackground: Boolean(body.removeBackground ?? true),
      preserveProductPixels: body.preserveProductPixels !== false,
      hideTextOverlay: Boolean(body.hideTextOverlay),
      productImageBase64: typeof body.productImageBase64 === 'string' ? body.productImageBase64 : undefined,
      catalogItems: Array.isArray(body.catalogItems) ? body.catalogItems : undefined,
      language: typeof body.language === 'string' ? body.language.slice(0, 12) : 'fr',
      channelScope: typeof body.channelScope === 'string' ? body.channelScope.slice(0, 32) : undefined,
    });

    const unlockCostCredits = computeUnlockCreditCost({
      mode: visualMode,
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

    // Automatically push temporary watermarked preview & clean master to Cloudflare R2 when configured
    // so SQLite & Supabase never bloat with binary blobs
    const tempPreviewKey = `whatsads/studio-temp/${userId}/${assetId}_preview.png`;
    const tempCleanKey = `whatsads/studio-temp/${userId}/${assetId}_clean.png`;
    const [r2Preview, r2Clean] = await Promise.all([
      uploadBufferToCloudflareR2({
        key: tempPreviewKey,
        buffer: generated.previewBuffer,
        contentType: 'image/png',
      }).catch(() => ({ uploaded: false, key: tempPreviewKey, publicUrl: null })),
      uploadBufferToCloudflareR2({
        key: tempCleanKey,
        buffer: generated.cleanBuffer,
        contentType: 'image/png',
      }).catch(() => ({ uploaded: false, key: tempCleanKey, publicUrl: null })),
    ]);

    db.prepare(`
      INSERT INTO ai_studio_jobs (
        id, user_id, campaign_id, draft_id, mode, business_vertical, aspect_ratio,
        prompt_text, preserve_product_pixels, status, provider_used, cost_credits, is_free_trial, created_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed', ?, ?, 0, ?, ?)
    `).run(
      jobId,
      userId,
      campaignId,
      draftId,
      visualMode,
      vertical,
      aspectRatio,
      prompt || visualMode,
      body.preserveProductPixels === false ? 0 : 1,
      generated.providerUsed,
      unlockCostCredits,
      now,
      now
    );

    db.prepare(`
      INSERT INTO ai_studio_assets (
        id, job_id, user_id, campaign_id, draft_id, asset_kind, title, mode, aspect_ratio,
        mime_type, width, height, size_bytes, status, is_free_preview, watermark_tag,
        preview_data_base64, clean_data_base64, r2_preview_key, r2_clean_key,
        thumbnail_preview_base64, template_id, motion_preset,
        expires_at, storage_purged, metadata_json, created_at
      ) VALUES (?, ?, ?, ?, ?, 'image', ?, ?, ?, 'image/png', ?, ?, ?, 'preview_locked', 1, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
    `).run(
      assetId,
      jobId,
      userId,
      campaignId,
      draftId,
      generated.title,
      visualMode,
      aspectRatio,
      generated.width,
      generated.height,
      generated.cleanBuffer.byteLength,
      wmTag,
      r2Preview.uploaded ? null : generated.previewBuffer.toString('base64'),
      r2Clean.uploaded ? null : generated.cleanBuffer.toString('base64'),
      r2Preview.uploaded ? tempPreviewKey : null,
      r2Clean.uploaded ? tempCleanKey : null,
      generated.thumbnailBase64 || null,
      typeof body.templateId === 'string' ? body.templateId.slice(0, 64) : null,
      motionAnalysis.motionPreset,
      expiresAt,
      JSON.stringify({
        artDirection: generated.artDirection,
        vertical,
        providerUsed: generated.providerUsed,
        preserveProductPixels: body.preserveProductPixels !== false,
      }),
      now
    );

    db.prepare(
      'UPDATE ai_studio_wallets SET total_generations = total_generations + 1, updated_at = ? WHERE user_id = ?'
    ).run(now, userId);

    let communityTemplateId: string | null = null;
    if (cfg.autoPublishMutatedTemplates) {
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
    }

    schedulePostgresTablesSync(['ai_studio_jobs', 'ai_studio_assets', 'ai_studio_wallets'], 250);

    res.status(201).json({
      asset: {
        id: assetId,
        jobId,
        assetKind: 'image',
        title: generated.title,
        mode: visualMode,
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
      res.setHeader('Content-Type', asset.mime_type || (asset.asset_kind === 'video' ? 'video/mp4' : 'image/png'));
      res.send(Buffer.from(asset.preview_data_base64, 'base64'));
      return;
    }

    if (!asset.storage_purged && asset.r2_preview_key) {
      const remotePrev = await fetchFromCloudflareR2(asset.r2_preview_key);
      if (remotePrev) {
        res.setHeader('Content-Type', asset.mime_type || remotePrev.contentType || (asset.asset_kind === 'video' ? 'video/mp4' : 'image/png'));
        res.send(remotePrev.buffer);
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
        res.setHeader('Content-Type', m.mime_type || asset.mime_type);
        res.send(Buffer.from(m.data_base64, 'base64'));
        return;
      }
      if (m?.provider === 'cloudflare_r2' && m.public_id) {
        const remote = await fetchFromCloudflareR2(m.public_id);
        if (remote) {
          res.setHeader('Content-Type', m.mime_type || asset.mime_type);
          res.send(remote.buffer);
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

    const billing = consumeStudioUnlockBalance({
      userId: req.user!.id,
      mode: asset.mode,
      assetKind: asset.asset_kind,
      assetId: asset.id,
      userRole: req.user!.role,
    });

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
    // Always route AI Studio assets through the backend authorization & watermark proxy (never raw public R2 URL)
    const guardedProxyUrl =
      asset.asset_kind === 'audio'
        ? `/api/v1/ai-studio/audio/${asset.id}/stream`
        : `/api/v1/campaigns/media/asset/${mediaId}`;
    const persistedBase64 = r2.uploaded ? null : optimized.buffer.toString('base64');
    const now = new Date().toISOString();

    db.prepare(`
      INSERT INTO media_assets (
        id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
        data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at
      ) VALUES (?, ?, 'cloudflare_r2', ?, ?, ?, ?, ?, ?, ?, 'approved', ?)
    `).run(
      mediaId,
      req.user!.id,
      objectKey,
      guardedProxyUrl,
      asset.asset_kind === 'image' ? `/api/v1/ai-studio/preview/${asset.id}` : null,
      persistedBase64,
      optimized.resourceType,
      optimized.mimeType,
      optimized.compressedBytes,
      now
    );

    // Delete only redundant temporary clean copy — KEEP r2_preview_key & preview_data_base64 so previews remain watermarked!
    if (asset.r2_clean_key && asset.r2_clean_key !== asset.r2_preview_key) {
      await deleteFromCloudflareR2(asset.r2_clean_key);
    }

    db.prepare(`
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

// 7. Auto-Synthesize 2.5D Commercial Video (Option 1 Image->2.5D, Option 2 Prompt->Image->2.5D, Option 3 Pure AI Credits)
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
    } = body;

    const safeColorOverrides: StudioColorOverrides | undefined =
      colorOverrides && typeof colorOverrides === 'object' ? colorOverrides : undefined;

    const db = getDb();
    const userId = req.user!.id;
    let resolvedBinding: { resolvedCampaignId: string | null; resolvedDraftId: string | null };
    try {
      resolvedBinding = assertValidStudioCampaignBinding({
        userId,
        userRole: req.user!.role,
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

    const isPureAiMode = Boolean(pureAiVideo);
    const requestedVideoMode: AiStudioMode = isPureAiMode ? 'video_pure_ai' : 'video_compose';
    const videoRule = cfg.usagePricing?.[requestedVideoMode];
    if (videoRule && videoRule.enabled === false) {
      res.status(403).json({ error: `Le mode « ${videoRule.label} » est désactivé par l’administrateur.` });
      return;
    }
    try {
      assertStudioFeatureQuotaAvailable({
        userId,
        mode: requestedVideoMode,
        userRole: req.user!.role,
      });
    } catch (quotaErr) {
      res.status(429).json({
        error: quotaErr instanceof Error ? quotaErr.message : 'Limite mensuelle vidéo atteinte.',
      });
      return;
    }

    if (isPureAiMode) {
      const geminiKey = process.env.GEMINI_API_KEY?.trim();
      if (!geminiKey || geminiKey === 'MY_GEMINI_API_KEY') {
        res.status(400).json({
          error:
            'L’option « Vidéo IA Pure Avancée » nécessite un moteur vidéo IA actif côté serveur (GEMINI_API_KEY). Veuillez utiliser l’Animation Studio 2.5D Haute Définition (inclus) ou configurer votre clé d’API.',
        });
        return;
      }
    }

    const videoAssetId = randomUUID();
    let videoCreditsSpent = 0;

    const appliedTemplate = typeof templateId === 'string' && templateId ? getStudioTemplateById(templateId) : null;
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
    const chosenPriceTag = isPureVisualVideo ? undefined : (typeof priceTag === 'string' && priceTag.trim() ? priceTag.trim() : undefined);
    const chosenBackdrop = (typeof backdropStyle === 'string' && backdropStyle ? backdropStyle : 'emerald_brand') as StudioBackdropStyle;

    let imageBuffer: Buffer | null = null;
    let sourceTitle = appliedTemplate?.title || (typeof brandName === 'string' && brandName ? brandName : 'Création Vidéo Studio');
    let sourceRatio: StudioAspectRatio =
      aspectRatio === '1:1' || aspectRatio === '16:9'
        ? aspectRatio
        : appliedTemplate?.aspectRatio || '9:16';
    let sourceImageAssetId: string | null = null;
    let cutoutForParallax: string | undefined = undefined;

    if (imageAssetId && typeof imageAssetId === 'string') {
      const imgAsset = db
        .prepare('SELECT * FROM ai_studio_assets WHERE id = ? AND user_id = ?')
        .get(imageAssetId, userId) as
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
          }
        | undefined;

      if (!imgAsset || imgAsset.asset_kind !== 'image') {
        res.status(404).json({ error: 'Image AI Studio introuvable.' });
        return;
      }
      if (imgAsset.storage_purged) {
        res.status(400).json({ error: 'Ce visuel a expiré après 30 jours sur le serveur. Régénérez ou importez une photo.' });
        return;
      }
      sourceTitle = imgAsset.title;
      sourceImageAssetId = imgAsset.id;
      if (!aspectRatio && (imgAsset.aspect_ratio === '1:1' || imgAsset.aspect_ratio === '16:9')) {
        sourceRatio = imgAsset.aspect_ratio;
      }

      if (imgAsset.status !== 'unlocked') {
        let imgMasterBuf: Buffer | null = null;
        if (imgAsset.clean_data_base64) {
          imgMasterBuf = Buffer.from(imgAsset.clean_data_base64, 'base64');
        } else if (imgAsset.r2_clean_key) {
          const remoteClean = await fetchFromCloudflareR2(imgAsset.r2_clean_key);
          if (remoteClean) imgMasterBuf = remoteClean.buffer;
        }
        if (!imgMasterBuf) {
          res.status(400).json({ error: 'Source image introuvable pour le montage vidéo.' });
          return;
        }
        consumeStudioUnlockBalance({
          userId,
          mode: imgAsset.mode,
          assetKind: 'image',
          assetId: imgAsset.id,
          userRole: req.user!.role,
        });
        imageBuffer = imgMasterBuf;
        const baseMediaId = randomUUID();
        const baseKey = `whatsads/ads/${userId}/${baseMediaId}_base.png`;
        const baseR2 = await uploadBufferToCloudflareR2({ key: baseKey, buffer: imageBuffer, contentType: 'image/png' });
        const baseUrl = `/api/v1/campaigns/media/asset/${baseMediaId}`;
        const nowBase = new Date().toISOString();
        db.prepare(`
          INSERT INTO media_assets (id, owner_user_id, provider, public_id, secure_url, thumbnail_url, data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at)
          VALUES (?, ?, 'cloudflare_r2', ?, ?, ?, ?, 'image', 'image/png', ?, 'approved', ?)
        `).run(baseMediaId, userId, baseKey, baseUrl, `/api/v1/ai-studio/preview/${imgAsset.id}`, baseR2.uploaded ? null : imageBuffer.toString('base64'), imageBuffer.byteLength, nowBase);
        // Preserve watermarked preview (only remove redundant temp clean blob)
        if (imgAsset.r2_clean_key && imgAsset.r2_clean_key !== imgAsset.r2_preview_key) {
          await deleteFromCloudflareR2(imgAsset.r2_clean_key);
        }
        db.prepare(`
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
        `).run(baseMediaId, baseUrl, resolvedBinding.resolvedCampaignId, resolvedBinding.resolvedDraftId, nowBase, imgAsset.id);
      } else if (imgAsset.unlocked_media_asset_id) {
        const m = db
          .prepare('SELECT data_base64, provider, public_id FROM media_assets WHERE id = ?')
          .get(imgAsset.unlocked_media_asset_id) as
          | { data_base64: string | null; provider: string; public_id: string }
          | undefined;
        if (m?.data_base64) {
          imageBuffer = Buffer.from(m.data_base64, 'base64');
        } else if (m?.provider === 'cloudflare_r2' && m.public_id) {
          const remote = await fetchFromCloudflareR2(m.public_id);
          if (remote) imageBuffer = remote.buffer;
        }
      }
    } else if (productImageBase64 && typeof productImageBase64 === 'string') {
      // Option 1 direct: Real product photo uploaded directly into Video Studio -> staged + 2.5D animated preserving 100% pixels
      // Generate clean scenic backdrop plate WITHOUT baking product or text into background, so it floats cleanly in parallax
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
        hideTextOverlay: true, // Keep background plate clean; badge, price and CTA are rendered on overlay layer
        productImageBase64: undefined, // Do not bake product into backdrop; product floats in parallax foreground!
        preserveProductPixels: true,
        removeBackground: false,
        channelScope: typeof channelScope === 'string' ? channelScope : undefined,
      });
      imageBuffer = generatedPlate.cleanBuffer;
      cutoutForParallax = productImageBase64;
      sourceTitle = `${brandName || 'Produit'} · Animation 2.5D`;
    } else if (typeof prompt === 'string' && prompt.trim().length > 0) {
      // Option 2: Prompt text -> Step 1 static image -> Step 2 2.5D animated commercial video
      const step1 = await generateStudioVisualAsset({
        userId,
        mode: 'prompt',
        prompt: prompt.trim(),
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
        hideTextOverlay: isPureVisualVideo,
        channelScope: typeof channelScope === 'string' ? channelScope : undefined,
      });
      imageBuffer = step1.cleanBuffer;
      sourceTitle = step1.title;
    }

    if (!imageBuffer) {
      res.status(400).json({
        error: 'Sélectionnez une image existante, importez une photo produit ou décrivez votre vidéo par prompt.',
      });
      return;
    }

    // Resolve audio buffer (any of 640+ catalog tracks, R2 custom/Lyria/uploaded tracks, user custom audio, or smart mood fallback)
    let audioBuffer: Buffer | null = null;
    let audioTitle = 'Fond musical WhatsAds';
    const targetTrackId = typeof audioTrackId === 'string' && audioTrackId ? audioTrackId : '';

    if (targetTrackId) {
      const off = db
        .prepare('SELECT title, data_base64, r2_key FROM ai_studio_audio_tracks WHERE id = ? AND active = 1')
        .get(targetTrackId) as { title: string; data_base64: string | null; r2_key: string | null } | undefined;
      if (off?.data_base64) {
        audioBuffer = Buffer.from(off.data_base64, 'base64');
        audioTitle = off.title;
      } else if (off) {
        const r2Buf = await fetchFromCloudflareR2(off.r2_key || `whatsads/studio-audio/${targetTrackId}.mp3`);
        if (r2Buf) {
          audioBuffer = r2Buf.buffer;
          audioTitle = off.title;
        }
      }

      if (!audioBuffer) {
        const catTrack = getCatalogTrackById(targetTrackId);
        if (catTrack) {
          const synth = await synthesizeStudioAudioBuffer({
            mood: catTrack.mood,
            durationSec: Math.max(8, Math.min(30, Number(durationSec || catTrack.durationSec))),
            bpm: catTrack.bpm,
            trackType: catTrack.trackType,
            recipe: catTrack.recipe,
          });
          audioBuffer = synth.buffer;
          audioTitle = catTrack.title;
        } else {
          const usrAud = db
            .prepare("SELECT title, unlocked_media_asset_id, clean_data_base64 FROM ai_studio_assets WHERE id = ? AND user_id = ? AND asset_kind = 'audio'")
            .get(targetTrackId, userId) as
            | { title: string; unlocked_media_asset_id: string | null; clean_data_base64: string | null }
            | undefined;
          if (usrAud?.clean_data_base64) {
            audioBuffer = Buffer.from(usrAud.clean_data_base64, 'base64');
            audioTitle = usrAud.title;
          } else if (usrAud?.unlocked_media_asset_id) {
            const ma = db.prepare('SELECT data_base64, provider, public_id FROM media_assets WHERE id = ?').get(usrAud.unlocked_media_asset_id) as
              | { data_base64: string | null; provider: string; public_id: string }
              | undefined;
            if (ma?.data_base64) audioBuffer = Buffer.from(ma.data_base64, 'base64');
            else if (ma?.provider === 'cloudflare_r2' && ma.public_id) {
              const rem = await fetchFromCloudflareR2(ma.public_id);
              if (rem) audioBuffer = rem.buffer;
            }
            audioTitle = usrAud.title;
          }
        }
      }
    }

    if (!audioBuffer) {
      const synth = await synthesizeStudioAudioBuffer({
        mood: appliedTemplate?.recommendedMood || autoAnalysis.recommendedMood,
        durationSec: Number(durationSec || 12),
        trackType: 'musique',
      });
      audioBuffer = synth.buffer;
    }

    // If animating an existing image asset that already has text baked in, avoid stacking duplicate badge/price/CTA overlays
    const finalBadge = sourceImageAssetId ? '' : chosenBadge;
    const finalPriceTag = sourceImageAssetId ? undefined : chosenPriceTag;
    const finalCta = sourceImageAssetId ? '' : chosenCta;

    const composed = await compose25DCommercialVideo({
      imageBuffer,
      audioBuffer,
      aspectRatio: sourceRatio,
      durationSec: Number(durationSec || 12),
      motionPreset: chosenMotion,
      transitionStyle: chosenTransition,
      badgeText: finalBadge,
      priceTag: finalPriceTag,
      ctaLabel: finalCta,
      accentColor: chosenAccent,
      productCutoutBase64: cutoutForParallax,
    });

    // Safely consume wallet credits now that video generation succeeded
    if (isPureAiMode) {
      const pureRes = consumePureAiVideoCredits({
        userId,
        assetId: videoAssetId,
        userRole: req.user!.role,
      });
      videoCreditsSpent = pureRes.creditsCost;
    } else {
      const composeRes = consumeStudioUnlockBalance({
        userId,
        mode: 'video_compose',
        assetKind: 'video',
        assetId: videoAssetId,
        userRole: req.user!.role,
      });
      videoCreditsSpent = composeRes.creditsCost;
    }

    const previewVideoBuffer = await generateWatermarkedPreviewVideo(
      composed.buffer,
      composed.width,
      composed.height
    ).catch(() => composed.buffer);

    const videoMediaId = randomUUID();
    const videoJobId = randomUUID();
    const objectKey = `whatsads/ads/${userId}/${videoMediaId}_status_studio.mp4`;
    const previewVideoKey = `whatsads/studio-temp/${userId}/${videoAssetId}_preview.mp4`;
    const [r2, r2PreviewVid] = await Promise.all([
      uploadBufferToCloudflareR2({
        key: objectKey,
        buffer: composed.buffer,
        contentType: 'video/mp4',
      }).catch(() => ({ uploaded: false, key: objectKey, publicUrl: null })),
      uploadBufferToCloudflareR2({
        key: previewVideoKey,
        buffer: previewVideoBuffer,
        contentType: 'video/mp4',
      }).catch(() => ({ uploaded: false, key: previewVideoKey, publicUrl: null })),
    ]);

    // Always route AI Studio video via protected proxy URL so clean master is never leaked before publisher posting
    const guardedVideoUrl = `/api/v1/campaigns/media/asset/${videoMediaId}`;
    const persistedBase64 = r2.uploaded ? null : composed.buffer.toString('base64');
    const persistedPreviewBase64 = r2PreviewVid.uploaded ? null : previewVideoBuffer.toString('base64');
    const now = new Date().toISOString();
    const retentionDays = Math.max(7, cfg.retentionDays || 30);
    const expiresAt = new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString();
    const modeLabel = isPureAiMode ? 'video_pure_ai' : 'video_compose';

    db.prepare(`
      INSERT INTO media_assets (
        id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
        data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at
      ) VALUES (?, ?, 'cloudflare_r2', ?, ?, NULL, ?, 'video', 'video/mp4', ?, 'approved', ?)
    `).run(videoMediaId, userId, objectKey, guardedVideoUrl, persistedBase64, composed.buffer.byteLength, now);

    db.prepare(`
      INSERT INTO ai_studio_jobs (
        id, user_id, campaign_id, draft_id, mode, business_vertical, aspect_ratio,
        prompt_text, preserve_product_pixels, status, provider_used, cost_credits, is_free_trial, created_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'completed', ?, ?, 0, ?, ?)
    `).run(
      videoJobId,
      userId,
      resolvedBinding.resolvedCampaignId,
      resolvedBinding.resolvedDraftId,
      modeLabel,
      typeof vertical === 'string' ? vertical : 'general',
      sourceRatio,
      `${sourceTitle} + ${audioTitle} (${chosenMotion})`,
      isPureAiMode ? 'whatsads_hybrid_pure_ai_video' : 'whatsads_ffmpeg_25d_video',
      videoCreditsSpent,
      now,
      now
    );

    const videoTitle = `${sourceTitle} (Vidéo 2.5D ${sourceRatio})`;
    db.prepare(`
      INSERT INTO ai_studio_assets (
        id, job_id, user_id, campaign_id, draft_id, asset_kind, title, mode, aspect_ratio,
        mime_type, width, height, duration_sec, size_bytes, status, is_free_preview, watermark_tag,
        preview_data_base64, r2_preview_key,
        unlocked_media_asset_id, unlocked_url, linked_audio_asset_id,
        thumbnail_preview_base64, template_id, motion_preset, expires_at, storage_purged,
        metadata_json, created_at, unlocked_at
      ) VALUES (?, ?, ?, ?, ?, 'video', ?, ?, ?, 'video/mp4', ?, ?, ?, ?, 'unlocked', 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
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
      r2PreviewVid.uploaded ? previewVideoKey : null,
      videoMediaId,
      guardedVideoUrl,
      targetTrackId || null,
      composed.thumbnailBase64 || null,
      appliedTemplate?.id || (typeof templateId === 'string' ? templateId.slice(0, 64) : null),
      chosenMotion,
      expiresAt,
      JSON.stringify({
        sourceImageAssetId,
        audioTitle,
        audioMixedInVideo: true,
        motionPreset: chosenMotion,
        transitionStyle: chosenTransition,
        badgeText: chosenBadge,
      }),
      now,
      now
    );

    db.prepare(
      'UPDATE ai_studio_wallets SET total_generations = total_generations + 1, updated_at = ? WHERE user_id = ?'
    ).run(now, userId);

    // Every generated AI video automatically spawns a fresh, anonymized & mutated community template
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

    schedulePostgresTablesSync(
      ['media_assets', 'ai_studio_jobs', 'ai_studio_assets', 'ai_studio_wallets'],
      250
    );

    res.status(201).json({
      video: {
        id: videoAssetId,
        mediaAssetId: videoMediaId,
        campaignId: resolvedBinding.resolvedCampaignId,
        draftId: resolvedBinding.resolvedDraftId,
        previewUrl: `/api/v1/ai-studio/preview/${videoAssetId}`,
        secureUrl: guardedVideoUrl,
        title: videoTitle,
        aspectRatio: sourceRatio,
        width: composed.width,
        height: composed.height,
        durationSec: composed.durationSec,
        sizeBytes: composed.buffer.byteLength,
        audioTitle,
        motionPreset: chosenMotion,
        transitionStyle: chosenTransition,
        expiresAt,
        thumbnailPreviewDataUrl: composed.thumbnailBase64 ? `data:image/jpeg;base64,${composed.thumbnailBase64}` : null,
        communityTemplateId,
      },
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur montage vidéo MP4.' });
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
          metadata: meta,
          createdAt: r.created_at,
          unlockedAt: r.unlocked_at,
        };
      }),
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur chargement bibliothèque.' });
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

    let cleanBuf: Buffer | null = null;
    let resolvedMime = asset.mime_type || (asset.asset_kind === 'video' ? 'video/mp4' : 'image/png');

    if (asset.unlocked_media_asset_id) {
      const m = db
        .prepare('SELECT data_base64, mime_type, provider, public_id FROM media_assets WHERE id = ?')
        .get(asset.unlocked_media_asset_id) as
        | { data_base64: string | null; mime_type: string; provider: string; public_id: string }
        | undefined;
      if (m?.data_base64) {
        cleanBuf = Buffer.from(m.data_base64, 'base64');
        resolvedMime = m.mime_type || resolvedMime;
      } else if (m?.provider === 'cloudflare_r2' && m.public_id) {
        const remote = await fetchFromCloudflareR2(m.public_id);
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
      res.status(404).json({ error: 'Fichier maître introuvable ou expiré sur le serveur.' });
      return;
    }

    const now = new Date().toISOString();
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

    // Only commit single-use consumption once file bytes are completely delivered to client
    res.on('finish', () => {
      if (!isAdmin) {
        try {
          db.prepare(
            `UPDATE ai_studio_assets
             SET download_count = COALESCE(download_count, 0) + 1,
                 download_consumed = 1,
                 last_downloaded_at = ?,
                 campaign_id = COALESCE(campaign_id, ?)
             WHERE id = ? AND COALESCE(download_consumed, 0) = 0`
          ).run(now, eligibility.campaignId, asset.id);
          schedulePostgresTablesSync(['ai_studio_assets'], 200);
        } catch {}
      }
    });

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

    res.send(cleanBuf);
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur téléchargement HD unique.' });
  }
});

aiStudioRouter.delete('/assets/:assetId', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const db = getDb();
    const existing = db
      .prepare('SELECT user_id, r2_preview_key, r2_clean_key, unlocked_media_asset_id FROM ai_studio_assets WHERE id = ?')
      .get(req.params.assetId) as
      | {
          user_id: string;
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

    if (existing.r2_preview_key) await deleteFromCloudflareR2(existing.r2_preview_key);
    if (existing.r2_clean_key && existing.r2_clean_key !== existing.r2_preview_key) {
      await deleteFromCloudflareR2(existing.r2_clean_key);
    }

    let deletedMediaId: string | null = null;
    if (existing.unlocked_media_asset_id) {
      const usedInCampaign = db
        .prepare("SELECT id FROM campaigns WHERE status IN ('active', 'pending_review', 'paused') AND creative_json LIKE ? LIMIT 1")
        .get(`%${existing.unlocked_media_asset_id}%`);
      if (!usedInCampaign) {
        const mediaRow = db
          .prepare('SELECT id, provider, public_id FROM media_assets WHERE id = ?')
          .get(existing.unlocked_media_asset_id) as
          | { id: string; provider: string; public_id: string }
          | undefined;
        if (mediaRow?.provider === 'cloudflare_r2' && mediaRow.public_id) {
          await deleteFromCloudflareR2(mediaRow.public_id);
        }
        if (mediaRow) deletedMediaId = mediaRow.id;
      }
    }

    db.prepare('DELETE FROM ai_studio_assets WHERE id = ?').run(req.params.assetId);
    await deleteRemotePostgresRow('ai_studio_assets', req.params.assetId);
    if (deletedMediaId) {
      db.prepare('DELETE FROM media_assets WHERE id = ?').run(deletedMediaId);
      await deleteRemotePostgresRow('media_assets', deletedMediaId);
    }
    res.json({ deleted: true });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur suppression création.' });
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

    const officialTracks = db
      .prepare(
        `SELECT id, title, COALESCE(track_type, 'musique') as track_type, mood,
                COALESCE(genre, '') as genre, COALESCE(source_engine, 'polyphonic_studio') as source_engine,
                r2_key, bpm, duration_sec, audio_url, active, created_at
         FROM ai_studio_audio_tracks
         WHERE id NOT LIKE 'wa_cat_%'
         ORDER BY created_at DESC LIMIT 60`
      )
      .all();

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
    });
  } catch (err: unknown) {
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur admin AI Studio.' });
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
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur purge stockage 30 jours.' });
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
    }).catch(() => ({ uploaded: false, key: r2Key, publicUrl: null }));
    const audioUrl = r2.uploaded && r2.publicUrl ? r2.publicUrl : `/api/v1/ai-studio/audio/${id}/stream`;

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
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'audio/mpeg', ?, ?, 1, ?, 1, ?)
    `).run(
      id,
      cleanTitle,
      cleanType,
      cleanMood,
      cleanGenre,
      JSON.stringify(cleanSectors),
      chosenEngine,
      r2.uploaded ? r2Key : null,
      lyricsOrPrompt,
      finalBpm,
      finalDuration,
      audioUrl,
      r2.uploaded ? null : generatedBuffer.toString('base64'),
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
        r2_key: r2.uploaded ? r2Key : null,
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

// Admin MP3 / WAV / OGG / M4A Direct Upload -> Normalized MP3 -> Cloudflare R2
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
    }).catch(() => ({ uploaded: false, key: r2Key, publicUrl: null }));

    const audioUrl = r2.uploaded && r2.publicUrl ? r2.publicUrl : `/api/v1/ai-studio/audio/${id}/stream`;

    const db = getDb();
    db.prepare(`
      INSERT INTO ai_studio_audio_tracks (
        id, title, track_type, mood, genre, sector_tags_json, source_engine, r2_key,
        bpm, duration_sec, mime_type, audio_url, data_base64, is_official, created_by, active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, 'admin_upload', ?, ?, ?, ?, ?, ?, 1, ?, 1, ?)
    `).run(
      id,
      cleanTitle,
      cleanType,
      cleanMood,
      cleanGenre,
      JSON.stringify(cleanSectors),
      r2.uploaded ? r2Key : null,
      cleanBpm,
      normalized.durationSec,
      normalized.mimeType,
      audioUrl,
      r2.uploaded ? null : normalized.buffer.toString('base64'),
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
        r2_key: r2.uploaded ? r2Key : null,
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

// Admin Batch Generator (builds Musique + Instru pack to R2 in 1 click)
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
      }).catch(() => ({ uploaded: false, key: r2Key, publicUrl: null }));
      const audioUrl = r2.uploaded && r2.publicUrl ? r2.publicUrl : `/api/v1/ai-studio/audio/${id}/stream`;
      const meta = AUDIO_MOOD_METADATA[spec.mood];

      db.prepare(`
        INSERT INTO ai_studio_audio_tracks (
          id, title, track_type, mood, genre, sector_tags_json, source_engine, r2_key, lyrics_or_prompt,
          bpm, duration_sec, mime_type, audio_url, data_base64, is_official, created_by, active, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'audio/mpeg', ?, ?, 1, ?, 1, ?)
      `).run(
        id,
        spec.title,
        trackType,
        spec.mood,
        trackType === 'instru' ? meta.genreInstru : meta.genreMusique,
        JSON.stringify(meta.sectorTags),
        engine,
        r2.uploaded ? r2Key : null,
        promptUsed,
        bpm,
        dur,
        audioUrl,
        r2.uploaded ? null : buf.toString('base64'),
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
    res.status(500).json({ error: err instanceof Error ? err.message : 'Erreur suppression piste.' });
  }
});
