import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import QRCode from 'qrcode';
import { getDb, withTransaction } from '../db/client.ts';
import { deleteRemotePostgresRow, schedulePostgresTablesSync, syncReferenceAggregates } from '../db/sync.service.ts';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureMarketplaceFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
  invalidateDynamicConfigCache,
  refreshPublicCreatorFromSupabaseIfNeeded,
  sendJsonWithEtag,
} from '../db/supabaseCache.service.ts';
import { authenticateSession, requireRoles, type AuthRequest } from '../modules/identity/auth.middleware.ts';
import { computePublisherTrustScore, matchPublishersForCampaign } from '../modules/reputation/reputation.service.ts';
import { evaluatePublisherVerifiedBadge } from '../modules/reputation/verification.service.ts';
import { createTrackingLink } from '../modules/tracking/tracking.service.ts';
import { sendNotification } from '../modules/notifications/notifications.service.ts';
import { recordWeeklyActivityStreak, rewardReferralIfQualified } from '../modules/community/community.service.ts';
import { processCampaignAutoRenewals } from '../modules/campaigns/renewal.service.ts';
import {
  checkAndAutoCloseCampaignIfGoalReached,
  getCampaignCollectiveGoalState,
  inviteWaveTwoPublisherOnReject,
  reconcileStoppedCampaignEscrow,
} from '../modules/campaigns/collectiveGoal.service.ts';
import {
  confirmCalibrationCountry,
  ensurePublisherCalibrationToken,
  normalizeCountryWeights,
  parseCertifiedDistrictBadges,
  parseCountryWeights,
  parseMeasuredGeo,
} from '../modules/targeting/audienceLearning.service.ts';
import { evaluateAdvancedAntiVpnSignals } from '../modules/security/geoRisk.service.ts';
import { recordForensicIncident } from '../modules/security/forensicDossier.service.ts';
import { resolvePublisherRealityProfile } from '../modules/finance/multiCountryPricing.service.ts';
import { getDefaultPrefixForCountry } from '../../src/lib/targetingCatalog.ts';
import { getPublisherContactsAnalytics } from '../modules/tracking/telemetry.service.ts';
import {
  getPublisherWithdrawalPolicy,
  getUserPayoutPreference,
  upsertUserPayoutPreference,
} from '../modules/finance/payments.service.ts';
import { logAudit } from '../modules/audit/audit.service.ts';
import { resolvePublicBaseUrl, rewriteAssistedSharePayloadBaseUrl } from '../modules/site/siteConfig.service.ts';
import {
  applyTierPriceMultiplier,
  evaluatePublisherEligibility,
  getPublisherTierMap,
  listPublisherTierConfigs,
  normalizeInfluencerStatus,
  resolveEffectiveTierConfig,
  safeParseInfluencerEvidence,
} from '../modules/reputation/tiers.service.ts';
import { buildPublisherYouTubeInstructions } from '../modules/youtube/youtubePricing.service.ts';
import { ensurePublisherPublicSlug, getPublicCreatorBySlug, slugifyText } from '../modules/seo/seoEngine.service.ts';
import {
  autoApproveExpiredTikTokDrafts,
  buildTikTokUgcKitPayload,
  generateTikTokCommentCode,
  normalizeSafeMediaOrWebUrl,
} from '../modules/tiktok/tiktokUgc.service.ts';
import type { CreativeData } from '../../src/types/whatsads.ts';

export const publishersRouter = Router();

// Public non-PII creator showcase endpoint
publishersRouter.get('/public/:slug', async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await refreshPublicCreatorFromSupabaseIfNeeded(String(req.params.slug));
    const creator = getPublicCreatorBySlug(String(req.params.slug), true);
    if (!creator) {
      res.status(404).json({ error: 'Vitrine créateur introuvable ou désactivée.' });
      return;
    }
    sendJsonWithEtag(req, res, { creator });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement vitrine créateur.' });
  }
});

// Public / Authenticated Publisher Tier Catalog & Eligibility Rules (Universal + Specific)
publishersRouter.get('/tiers', async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    sendJsonWithEtag(req, res, { tiers: listPublisherTierConfigs(true) });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement paliers.' });
  }
});

// Public 1-tap country & district confirmation from WhatsApp Calibration Status landing page
publishersRouter.post('/calibrate/:token/confirm', (req, res) => {
  try {
    const {
      countryCode,
      city,
      district,
      lat,
      lng,
      trafficSource,
      browserTimezone,
      browserLocale,
      latencyMs,
      webrtcLeak,
      autoTelemetryOnly,
    } = req.body ?? {};
    if (!countryCode || typeof countryCode !== 'string') {
      res.status(400).json({ error: 'Code pays requis.' });
      return;
    }

    const vpnCheck = evaluateAdvancedAntiVpnSignals({
      ipAddress: req.ip || '0.0.0.0',
      headers: req.headers,
      browserTimezone: typeof browserTimezone === 'string' ? browserTimezone : null,
      browserLocale: typeof browserLocale === 'string' ? browserLocale : null,
      latencyMs: typeof latencyMs === 'number' ? latencyMs : null,
      webrtcLeak: Boolean(webrtcLeak),
      claimedCountryCode: countryCode,
    });

    if (vpnCheck.isVpnOrProxy) {
      const db = getDb();
      const pubRow = db
        .prepare('SELECT id, user_id, public_name, city, district FROM publisher_profiles WHERE calibration_token = ?')
        .get(req.params.token) as
        | { id: string; user_id: string; public_name: string; city: string | null; district: string | null }
        | undefined;
      recordForensicIncident({
        userId: pubRow?.user_id || null,
        userRole: 'publisher',
        actorType: 'subscriber',
        subscriberRef: `CAL-${req.params.token.slice(0, 8)}`,
        channelType: typeof trafficSource === 'string' && trafficSource ? trafficSource : 'whatsapp_status',
        sourceModule: 'calibration_geo_shield',
        incidentCategory: 'anti_vpn_shield',
        methodCode: vpnCheck.primaryMethodCode || 'CALIBRATION_VPN_SPOOF',
        severity: 'high',
        actionTaken: 'silently_ignored_calibration_spoof',
        cause: vpnCheck.reasons[0] || 'Signal VPN ou conflit fuseau/latence lors du calibrage',
        reason: vpnCheck.reasons.join(' | ') || 'Tentative de calibrage géo sous VPN/proxy neutralisée.',
        ipAddress: req.ip || null,
        countryClaimed: countryCode,
        countryDetected: vpnCheck.detectedCountry,
        ispOrAsn: vpnCheck.ispOrOrg,
        browserTimezone: typeof browserTimezone === 'string' ? browserTimezone : null,
        browserLocale: typeof browserLocale === 'string' ? browserLocale : null,
        latencyMs: vpnCheck.latencyMs,
        webrtcLeak: vpnCheck.webrtcLeak,
        userAgent: req.headers['user-agent'] || null,
        requestPath: `/api/v1/publishers/calibrate/${req.params.token}/confirm`,
        httpStatus: 200,
        headers: req.headers,
        rawEvidence: {
          publisherId: pubRow?.id || null,
          publisherName: pubRow?.public_name || null,
          city: typeof city === 'string' && city ? city : pubRow?.city || null,
          district: typeof district === 'string' && district ? district : pubRow?.district || null,
          trafficSource: typeof trafficSource === 'string' && trafficSource ? trafficSource : 'whatsapp_status',
          vpnSignals: vpnCheck.reasons,
          vpnRiskScore: vpnCheck.riskScore,
        },
      });
      schedulePostgresTablesSync(['legal_forensic_incidents', 'legal_user_dossiers'], 250);
      res.json({ ok: true, calibrated: false });
      return;
    }

    const result = confirmCalibrationCountry({
      token: req.params.token,
      countryCode,
      city: typeof city === 'string' ? city : null,
      district: typeof district === 'string' ? district : null,
      lat: typeof lat === 'number' ? lat : null,
      lng: typeof lng === 'number' ? lng : null,
      trafficSource: typeof trafficSource === 'string' ? trafficSource : null,
      ip: req.ip || '0.0.0.0',
      userAgent: req.headers['user-agent'] || '',
      headers: req.headers,
      autoTelemetryOnly: Boolean(autoTelemetryOnly),
    });
    if (!result) {
      res.status(404).json({ error: 'Lien de calibrage introuvable.' });
      return;
    }
    try {
      computePublisherTrustScore(result.publisherId);
    } catch {
      // non-blocking trust refresh
    }
    schedulePostgresTablesSync(['publisher_profiles', 'reputation_history'], 250);
    res.json({ ok: true, ...result });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur de calibrage.' });
  }
});

// Public/Authenticated Marketplace (never exposes private PII like email/phone/street address)
publishersRouter.get('/marketplace', async (req, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureMarketplaceFreshFromSupabase();
    const { countryCode, city, channelType, language, category, interest, publisherTier, verifiedOnly, minTrustScore } =
      req.query;
    const db = getDb();
    const tierMap = getPublisherTierMap();

  let sql = `
    SELECT id, user_id, public_name, avatar_url, bio, country_code, region, city, district,
           languages_json, categories_json, interests_json, age_brackets_json,
           education_levels_json, professions_json, accepted_formats_json,
           availability_slots_per_day, availability_hours,
           declared_audience_size, audience_source, calibration_clicks,
           certified_district_badges_json,
           base_rate_cpc_minor, base_rate_cpl_minor, base_rate_cpa_minor, base_rate_forfait_minor,
           currency, verification_status, is_premium, trust_score,
           COALESCE(publisher_tier, 'standard') as publisher_tier,
           COALESCE(influencer_status, 'none') as influencer_status
    FROM publisher_profiles
    WHERE 1=1
  `;
  const params: Array<string | number> = [];

  if (countryCode) {
    sql += ' AND UPPER(country_code) = ?';
    params.push(String(countryCode).toUpperCase());
  }
  if (city) {
    sql += ' AND LOWER(city) LIKE ?';
    params.push(`%${String(city).toLowerCase()}%`);
  }
  if (minTrustScore) {
    sql += ' AND trust_score >= ?';
    params.push(Number(minTrustScore));
  }
  if (publisherTier) {
    sql += " AND COALESCE(publisher_tier, 'standard') = ?";
    params.push(String(publisherTier));
  }
  if (verifiedOnly === 'true' || verifiedOnly === '1') {
    sql += " AND verification_status = 'verified'";
  }
  sql += ' ORDER BY CASE WHEN publisher_tier = \'influencer\' THEN 0 WHEN publisher_tier = \'creator\' THEN 1 ELSE 2 END, trust_score DESC LIMIT 100';

  const rows = db.prepare(sql).all(...params) as Array<Record<string, unknown>>;

  const filtered = rows
    .map((r) => {
      const channels = db
        .prepare(
          'SELECT channel_type, handle_or_name, declared_reach, verified_reach, reach_source FROM publisher_channels WHERE publisher_id = ? AND active = 1'
        )
        .all(String(r.id)) as Array<{
        channel_type: string;
        handle_or_name: string;
        declared_reach: number;
        verified_reach: number | null;
        reach_source: string;
      }>;
      const tierCfg = resolveEffectiveTierConfig(r.publisher_tier, tierMap);
      const baseCpc = Number(r.base_rate_cpc_minor || 0);
      const baseCpl = Number(r.base_rate_cpl_minor || 0);
      const baseCpa = Number(r.base_rate_cpa_minor || 0);
      const baseForfait = Number(r.base_rate_forfait_minor || 0);

      let verifiedSites: Array<{
        domain: string;
        site_name: string;
        category: string;
        monthly_views_est: number;
        allow_direct_deals: number;
      }> = [];
      try {
        verifiedSites = db
          .prepare(`
            SELECT domain, site_name, category,
                   COALESCE(monthly_views_est, 0) as monthly_views_est,
                   COALESCE(allow_direct_deals, 1) as allow_direct_deals
            FROM websites
            WHERE publisher_user_id = ?
              AND verification_status = 'verified'
              AND status = 'active'
              AND COALESCE(sanction_status, 'none') NOT IN ('suspended', 'banned')
          `)
          .all(String(r.user_id)) as Array<{
            domain: string;
            site_name: string;
            category: string;
            monthly_views_est: number;
            allow_direct_deals: number;
          }>;
      } catch {}

      const hasVerifiedWebsite = verifiedSites.length > 0;
      const webCategories = Array.from(new Set(verifiedSites.map((s) => String(s.category || '')).filter(Boolean)));
      const webDirectDealAvailable = verifiedSites.some((s) => Number(s.allow_direct_deals ?? 1) === 1);
      const webMonthlyViewsEst = verifiedSites.reduce((sum, s) => sum + Number(s.monthly_views_est || 0), 0);
      const verifiedWebsiteDomains = verifiedSites.map((s) => String(s.domain));

      const mergedChannels = [...channels];
      if (hasVerifiedWebsite && !mergedChannels.some((c) => c.channel_type === 'web_partner')) {
        mergedChannels.push({
          channel_type: 'web_partner',
          handle_or_name: verifiedSites[0].domain,
          declared_reach: webMonthlyViewsEst,
          verified_reach: webMonthlyViewsEst || null,
          reach_source: 'WHATSADS_VERIFIED_WEBSITE',
        });
      }

      return {
        id: String(r.id),
        publicName: String(r.public_name || 'Éditeur WhatsAds'),
        avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
        bio: r.bio ? String(r.bio) : null,
        countryCode: String(r.country_code || 'BJ'),
        region: r.region ? String(r.region) : null,
        city: r.city ? String(r.city) : null,
        district: r.district ? String(r.district) : null,
        languages: JSON.parse(String(r.languages_json || '[]')) as string[],
        categories: JSON.parse(String(r.categories_json || '[]')) as string[],
        interests: JSON.parse(String(r.interests_json || '[]')) as string[],
        ageBrackets: JSON.parse(String(r.age_brackets_json || '[]')) as string[],
        educationLevels: JSON.parse(String(r.education_levels_json || '[]')) as string[],
        professions: JSON.parse(String(r.professions_json || '[]')) as string[],
        acceptedFormats: JSON.parse(String(r.accepted_formats_json || '[]')) as string[],
        availabilitySlotsPerDay: Number(r.availability_slots_per_day || 3),
        availabilityHours: r.availability_hours ? String(r.availability_hours) : null,
        declaredAudienceSize: Number(r.declared_audience_size || 0),
        calibrationClicks: Number(r.calibration_clicks || 0),
        audienceSource: String(r.audience_source || 'DECLARED_BY_PUBLISHER'),
        baseRateCpcMinor: baseCpc,
        baseRateCplMinor: baseCpl,
        baseRateCpaMinor: baseCpa,
        baseRateForfaitMinor: baseForfait,
        effectiveRateCpcMinor: applyTierPriceMultiplier(baseCpc, tierCfg.pricePercent),
        effectiveRateCplMinor: applyTierPriceMultiplier(baseCpl, tierCfg.pricePercent),
        effectiveRateCpaMinor: applyTierPriceMultiplier(baseCpa, tierCfg.pricePercent),
        effectiveRateForfaitMinor: applyTierPriceMultiplier(baseForfait, tierCfg.pricePercent),
        currency: String(r.currency || 'XOF'),
        verificationStatus: String(r.verification_status || 'pending'),
        isPremium: r.is_premium === 1,
        trustScore: Number(r.trust_score || 50),
        publisherTier: tierCfg.tierKey,
        publisherTierLabel: tierCfg.label,
        tierPricePercent: tierCfg.pricePercent,
        influencerStatus: normalizeInfluencerStatus(r.influencer_status),
        certifiedDistrictBadges: parseCertifiedDistrictBadges(
          r.certified_district_badges_json ? String(r.certified_district_badges_json) : '[]'
        ),
        channels: mergedChannels,
        hasVerifiedWebsite,
        websitesCount: verifiedSites.length,
        webCategories,
        webDirectDealAvailable,
        webMonthlyViewsEst,
        verifiedWebsiteDomains,
      };
    })
    .filter((p) => {
      if (language && !p.languages.includes(String(language))) return false;
      if (category && !p.categories.includes(String(category)) && !p.webCategories.includes(String(category))) return false;
      if (interest && !p.interests.includes(String(interest))) return false;
      if (channelType && !p.channels.some((c) => c.channel_type === String(channelType))) return false;
      return true;
    });

  sendJsonWithEtag(req, res, { publishers: filtered, tiers: Array.from(tierMap.values()) });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement marketplace éditeurs.' });
  }
});

// Smart Matching recommendations for an advertiser
publishersRouter.post('/match', authenticateSession, (req, res) => {
  const { countryCode, city, channelType, format, unitPriceMinor, language, targeting } = req.body ?? {};
  const matches = matchPublishersForCampaign({
    countryCode: String(countryCode || 'BJ'),
    city: city ? String(city) : undefined,
    channelType: String(channelType || 'whatsapp_status'),
    format: String(format || 'image'),
    unitPriceMinor: Number(unitPriceMinor || 25),
    language: language ? String(language) : 'fr',
    targeting,
  });
  res.json({ matches });
});

// Publisher own profile + channels + Trust Score breakdown
publishersRouter.get('/me', authenticateSession, requireRoles('publisher', 'super_admin'), async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      `publisher_me:${req.user!.id}`,
      [
        'publisher_profiles',
        'publisher_channels',
        'reservations',
        'campaigns',
        'tracking_events',
        'reputation_history',
        'wallets',
        'payouts',
      ],
      15_000
    );
    processCampaignAutoRenewals();
    const db = getDb();
    const profile = db.prepare('SELECT * FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as
      | Record<string, unknown>
      | undefined;

    if (!profile) {
      res.status(404).json({ error: 'Profil éditeur introuvable.' });
      return;
    }

  const calibrationToken = ensurePublisherCalibrationToken(String(profile.id));
  const appBaseUrl = resolvePublicBaseUrl(req);
  const calibrationUrl = `${appBaseUrl.replace(/\/$/, '')}/c/${calibrationToken}`;
  const calibrationQrDataUrl = await QRCode.toDataURL(calibrationUrl, { width: 256, margin: 1 });

  const channels = db
    .prepare('SELECT * FROM publisher_channels WHERE publisher_id = ? ORDER BY created_at DESC')
    .all(String(profile.id));

  const trust = computePublisherTrustScore(String(profile.id));
  const verificationBadgeProgress = evaluatePublisherVerifiedBadge(String(profile.id), { applySync: false });
  autoApproveExpiredTikTokDrafts(db, { publisherId: String(profile.id) });

  const reservations = db
    .prepare(`
      SELECT r.*, c.title as campaign_title, c.objective, c.billing_model, c.unit_price_minor, c.currency, c.creative_json,
             c.budget_total_minor as campaign_budget_total_minor, c.budget_spent_minor as campaign_budget_spent_minor,
             c.escrow_certificate_code, c.status as campaign_status, COALESCE(c.is_admin_sponsored, 0) as is_admin_sponsored,
             COALESCE(c.duration_days, 3) as duration_days, c.end_date, COALESCE(c.is_flash_brief, 0) as is_flash_brief,
             c.youtube_pack, COALESCE(c.youtube_target_views, 0) as youtube_target_views,
             COALESCE(c.youtube_target_subscribers, 0) as youtube_target_subscribers,
             COALESCE(c.youtube_target_likes, 0) as youtube_target_likes,
             COALESCE(c.youtube_target_comments, 0) as youtube_target_comments,
             c.youtube_pricing_breakdown_json,
             (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = r.campaign_id AND te.publisher_id = r.publisher_id AND te.event_type = 'click' AND te.status = 'validated') as validated_clicks,
             (SELECT COUNT(*) FROM tracking_events te WHERE te.campaign_id = r.campaign_id AND te.publisher_id = r.publisher_id AND te.event_type = 'impression' AND te.status = 'validated') as tracked_impressions
      FROM reservations r
      JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.publisher_id = ?
      ORDER BY r.created_at DESC
    `)
    .all(String(profile.id)) as Array<Record<string, unknown>>;

  const cpcRule = db
    .prepare(`
      SELECT min_rate_minor, recommended_rate_minor, max_rate_minor, currency
      FROM pricing_rules
      WHERE UPPER(country_code) = UPPER(?) AND LOWER(billing_model) = 'cpc' AND active = 1
      ORDER BY CASE WHEN channel_type = 'whatsapp_status' THEN 0 ELSE 1 END, updated_at DESC
      LIMIT 1
    `)
    .get(String(profile.country_code || 'BJ')) as
    | { min_rate_minor: number; recommended_rate_minor: number; max_rate_minor: number; currency: string }
    | undefined;

  const trackPerf = db
    .prepare(`
      SELECT
        SUM(CASE WHEN status = 'validated' AND event_type = 'impression' THEN 1 ELSE 0 END) as validated_impressions,
        SUM(CASE WHEN status = 'validated' AND event_type = 'click' THEN 1 ELSE 0 END) as validated_clicks,
        SUM(CASE WHEN status = 'validated' AND event_type = 'lead' THEN 1 ELSE 0 END) as validated_leads,
        SUM(CASE WHEN status = 'validated' AND event_type = 'conversion' THEN 1 ELSE 0 END) as validated_conversions
      FROM tracking_events
      WHERE publisher_id = ?
    `)
    .get(String(profile.id)) as {
    validated_impressions: number | null;
    validated_clicks: number | null;
    validated_leads: number | null;
    validated_conversions: number | null;
  };

  const activeReservationsCount = reservations.filter((r) =>
    ['accepted', 'published_declared'].includes(String(r.status))
  ).length;
  const completedReservationsCount = reservations.filter((r) => String(r.status) === 'completed').length;

  const reputationHistory = db
    .prepare('SELECT id, score, factors_json, contested, computed_at FROM reputation_history WHERE publisher_id = ? ORDER BY computed_at DESC LIMIT 8')
    .all(String(profile.id)) as Array<{ id: string; score: number; factors_json: string; contested: number; computed_at: string }>;

  const tierMap = getPublisherTierMap();
  const currentTierCfg = resolveEffectiveTierConfig(profile.publisher_tier, tierMap);
  const allTierConfigs = Array.from(tierMap.values());
  const tierEligibility = Object.fromEntries(
    allTierConfigs.map((cfg) => [cfg.tierKey, evaluatePublisherEligibility(String(profile.id), cfg)])
  );
  const baseCpcMinor = cpcRule ? Number(cpcRule.recommended_rate_minor) : Number(profile.base_rate_cpc_minor || 25);

  const PLATFORM_CHANNELS: Array<{ channelType: string; label: string }> = [
    { channelType: 'whatsapp_status', label: 'Statut WhatsApp' },
    { channelType: 'whatsapp_channel', label: 'Chaîne WhatsApp' },
    { channelType: 'tiktok', label: 'TikTok' },
    { channelType: 'youtube', label: 'YouTube' },
    { channelType: 'instagram', label: 'Instagram' },
    { channelType: 'facebook', label: 'Facebook' },
    { channelType: 'telegram', label: 'Telegram' },
    { channelType: 'web_partner', label: 'Site Web / Blog' },
  ];
  const nowIso = new Date().toISOString();
  const pubCountryUpper = String(profile.country_code || 'BJ').toUpperCase();
  const activeChanRows = db
    .prepare(`
      SELECT c.channel_type,
             COUNT(*) as available_count,
             COALESCE(SUM(CASE WHEN c.budget_total_minor > c.budget_spent_minor THEN c.budget_total_minor - c.budget_spent_minor ELSE 0 END), 0) as remaining_minor
      FROM campaigns c
      WHERE c.status = 'active'
        AND (c.moderation_status IS NULL OR c.moderation_status = 'approved')
        AND c.budget_total_minor > c.budget_spent_minor
        AND (c.end_date IS NULL OR c.end_date > ?)
        AND (UPPER(c.country_code) = UPPER(?) OR UPPER(c.country_code) IN ('ALL', 'GLOBAL', ''))
        AND NOT EXISTS (
          SELECT 1 FROM reservations r
          WHERE r.campaign_id = c.id AND r.publisher_id = ? AND r.status IN ('accepted', 'published_declared', 'completed', 'rejected')
        )
      GROUP BY c.channel_type
    `)
    .all(nowIso, pubCountryUpper, String(profile.id)) as Array<{
      channel_type: string;
      available_count: number;
      remaining_minor: number;
    }>;

  const activeChanCountMap = new Map(
    activeChanRows.map((row) => [
      String(row.channel_type),
      { count: Number(row.available_count || 0), remainingMinor: Number(row.remaining_minor || 0) },
    ])
  );
  let hasRegisteredWebsite = false;
  try {
    const wsCnt = db
      .prepare("SELECT COUNT(*) as cnt FROM websites WHERE publisher_user_id = ? AND status != 'deleted'")
      .get(String(profile.user_id || req.user!.id)) as { cnt?: number } | undefined;
    hasRegisteredWebsite = Number(wsCnt?.cnt || 0) > 0;
  } catch (err) {
    console.warn('[publishers] websites check failed:', err);
  }
  try {
    const webCampRow = db
      .prepare(`
        SELECT COUNT(*) as available_count,
               COALESCE(SUM(CASE WHEN budget_total_minor > budget_spent_minor THEN budget_total_minor - budget_spent_minor ELSE 0 END), 0) as remaining_minor
        FROM web_campaigns
        WHERE status = 'active'
          AND (moderation_status IS NULL OR moderation_status = 'approved')
          AND budget_total_minor > budget_spent_minor
      `)
      .get() as { available_count?: number; remaining_minor?: number } | undefined;
    const wcCount = Number(webCampRow?.available_count || 0);
    const wcRem = Number(webCampRow?.remaining_minor || 0);
    if (wcCount > 0) {
      const prev = activeChanCountMap.get('web_partner') || { count: 0, remainingMinor: 0 };
      activeChanCountMap.set('web_partner', {
        count: prev.count + wcCount,
        remainingMinor: prev.remainingMinor + wcRem,
      });
    }
  } catch (err) {
    console.warn('[publishers] web_campaigns check failed:', err);
  }

  const configuredChannelTypes = Array.from(
    new Set([
      ...(channels as Array<{ channel_type: string; active?: number | boolean }>)
        .filter((c) => Number(c.active ?? 1) === 1)
        .map((c) => String(c.channel_type)),
      ...(hasRegisteredWebsite ? ['web_partner'] : []),
    ])
  );
  const channelOpportunitiesList = PLATFORM_CHANNELS.map((pc) => {
    const stats = activeChanCountMap.get(pc.channelType) || { count: 0, remainingMinor: 0 };
    const isConfiguredByPublisher = configuredChannelTypes.includes(pc.channelType);
    return {
      channelType: pc.channelType,
      label: pc.label,
      availableCount: stats.count,
      totalRemainingBudgetMinor: stats.remainingMinor,
      isConfiguredByPublisher,
    };
  });
  const missingChannelsWithAdsCount = channelOpportunitiesList
    .filter((c) => !c.isConfiguredByPublisher)
    .reduce((sum, c) => sum + c.availableCount, 0);
  const totalAvailableAdsCount = channelOpportunitiesList.reduce((sum, c) => sum + c.availableCount, 0);

  const realityProfile = resolvePublisherRealityProfile(String(profile.id));

  res.json({
    profile: {
      ...profile,
      contactCountryPrefixes: JSON.parse(String(profile.contact_country_prefixes_json || '[]')),
      audienceCountryWeights: parseCountryWeights(String(profile.audience_country_weights_json || '{}')),
      effectiveCountryWeights: realityProfile.effectiveWeights,
      realityMode: realityProfile.realityMode,
      measuredGeo: parseMeasuredGeo(String(profile.measured_geo_json || '{}')),
      measuredHours: JSON.parse(String(profile.measured_hours_json || '{}')),
      calibrationToken,
      calibrationUrl,
      calibrationQrDataUrl,
      calibrationClicks: Number(profile.calibration_clicks || 0),
      calibratedAt: profile.calibrated_at ? String(profile.calibrated_at) : null,
      languages: JSON.parse(String(profile.languages_json || '[]')),
      categories: JSON.parse(String(profile.categories_json || '[]')),
      interests: JSON.parse(String(profile.interests_json || '[]')),
      ageBrackets: JSON.parse(String(profile.age_brackets_json || '[]')),
      educationLevels: JSON.parse(String(profile.education_levels_json || '[]')),
      professions: JSON.parse(String(profile.professions_json || '[]')),
      acceptedFormats: JSON.parse(String(profile.accepted_formats_json || '[]')),
      refusedCategories: JSON.parse(String(profile.refused_categories_json || '[]')),
      onboardingCompleted: Number(profile.onboarding_completed || 0) === 1,
      verification_status: verificationBadgeProgress.currentStatus,
      verification_source: verificationBadgeProgress.verificationSource,
      auto_verified_at: verificationBadgeProgress.autoVerifiedAt,
      publisherTier: currentTierCfg.tierKey,
      influencerStatus: normalizeInfluencerStatus(profile.influencer_status),
      influencerRequestedTier: profile.influencer_requested_tier ? String(profile.influencer_requested_tier) : null,
      influencerEvidence: safeParseInfluencerEvidence(profile.influencer_evidence_json),
      influencerRequestedAt: profile.influencer_requested_at ? String(profile.influencer_requested_at) : null,
      influencerReviewedAt: profile.influencer_reviewed_at ? String(profile.influencer_reviewed_at) : null,
      influencerReviewNote: profile.influencer_review_note ? String(profile.influencer_review_note) : null,
      publicSlug: ensurePublisherPublicSlug(String(profile.id)),
      publicShowcaseEnabled: Number(profile.public_showcase_enabled ?? 1) === 1,
      showcaseViews: Number(profile.showcase_views || 0),
      badgeEmbedCount: Number(profile.badge_embed_count || 0),
    },
    verificationBadgeProgress,
    tierConfig: currentTierCfg,
    allTierConfigs,
    tierEligibility,
    effectiveRateCpcMinor: applyTierPriceMultiplier(baseCpcMinor, currentTierCfg.pricePercent),
    payoutPreference: getUserPayoutPreference(req.user!.id),
    withdrawalPolicy: getPublisherWithdrawalPolicy(
      req.user!.id,
      String(profile.id),
      String(profile.country_code || 'BJ'),
      String(profile.currency || 'XOF')
    ),
    autoPayoutConfig: {
      enabled: Number(profile.auto_payout_enabled || 0) === 1,
      day: String(profile.auto_payout_day || 'friday'),
      minMinor: Math.max(
        getPublisherWithdrawalPolicy(
          req.user!.id,
          String(profile.id),
          String(profile.country_code || 'BJ'),
          String(profile.currency || 'XOF')
        ).effectiveMinMinor,
        Number(profile.auto_payout_min_minor || 500)
      ),
      lastAutoPayoutAt: profile.last_auto_payout_at ? String(profile.last_auto_payout_at) : null,
    },
    adminPricing: cpcRule
      ? {
          minRateMinor: Number(cpcRule.min_rate_minor),
          recommendedRateMinor: Number(cpcRule.recommended_rate_minor),
          maxRateMinor: Number(cpcRule.max_rate_minor),
          currency: String(cpcRule.currency),
        }
      : null,
    verifiedMetrics: {
      validatedImpressions: Number(trackPerf?.validated_impressions || 0),
      validatedClicks: Number(trackPerf?.validated_clicks || 0),
      validatedLeads: Number(trackPerf?.validated_leads || 0),
      validatedConversions: Number(trackPerf?.validated_conversions || 0),
      totalReportedViews: reservations.reduce((s, r) => s + Number(r.reported_views || 0), 0),
      totalVerifiedViews:
        reservations.reduce((s, r) => s + Number(r.verified_views || 0), 0) +
        Number(trackPerf?.validated_impressions || 0),
      estimatedReachViews: reservations
        .filter((r) => ['published_declared', 'completed'].includes(String(r.status)))
        .reduce(
          (s, r) =>
            s +
            Math.max(
              Number(r.reported_views || 0) > 0 ? Number(r.reported_views || 0) : Number(profile.declared_audience_size || 0),
              Number(r.tracked_impressions || 0)
            ),
          0
        ),
      activeReservationsCount,
      completedReservationsCount,
    },
    reputationHistory: reputationHistory.map((h) => ({
      id: h.id,
      score: h.score,
      factors: JSON.parse(String(h.factors_json || '[]')),
      contested: h.contested === 1,
      computedAt: h.computed_at,
    })),
    channels,
    channelOpportunities: {
      configuredChannelsCount: configuredChannelTypes.length,
      configuredChannelTypes,
      totalAvailableAdsCount,
      missingChannelsWithAdsCount,
      currency: String(profile.currency || 'XOF'),
      channels: channelOpportunitiesList,
    },
    trustScore: trust,
    reservations: await Promise.all(reservations.map(async (r) => {
      const baseTs = r.published_declared_at ? new Date(String(r.published_declared_at)).getTime() : new Date(String(r.created_at)).getTime();
      const estimatedEscrowReleaseAt =
        ['accepted', 'published_declared'].includes(String(r.status))
          ? new Date(baseTs + 24 * 60 * 60 * 1000).toISOString()
          : null;
      const campTotal = Number(r.campaign_budget_total_minor || 0);
      const campSpent = Number(r.campaign_budget_spent_minor || 0);
      const campRemaining = Math.max(0, campTotal - campSpent);
      const certCode = r.escrow_certificate_code
        ? String(r.escrow_certificate_code)
        : `ESC-${String(r.campaign_id || '').slice(0, 8).toUpperCase()}`;
      const parsedCreative = JSON.parse(String(r.creative_json || '{}')) as Record<string, unknown>;
      const ytBreakdown = r.youtube_pricing_breakdown_json
        ? JSON.parse(String(r.youtube_pricing_breakdown_json))
        : parsedCreative.youtubePricingBreakdown || null;
      const ytTargetViews = Number(r.youtube_target_views || parsedCreative.youtubeTargetViews || 0);
      const ytTargetSubs = Number(r.youtube_target_subscribers || parsedCreative.youtubeTargetSubscribers || 0);
      const ytTargetLikes = Number(r.youtube_target_likes || parsedCreative.youtubeTargetLikes || 0);
      const ytTargetComments = Number(r.youtube_target_comments || parsedCreative.youtubeTargetComments || 0);
      const ytPackId = (r.youtube_pack || parsedCreative.youtubePack || null) as string | null;
      const ytPackLabel = (ytBreakdown?.packLabel || parsedCreative.youtubePackLabel || null) as string | null;
      const isYouTubeRes = String(r.channel_type || '') === 'youtube';

      let assistedSharePayload = r.assisted_share_payload_json
        ? (JSON.parse(String(r.assisted_share_payload_json)) as Record<string, unknown>)
        : null;
      if (assistedSharePayload) {
        const rewritten = rewriteAssistedSharePayloadBaseUrl(assistedSharePayload, appBaseUrl);
        assistedSharePayload = rewritten.payload;
        if (rewritten.shortUrlChanged && typeof assistedSharePayload?.trackingShortUrl === 'string') {
          try {
            assistedSharePayload.qrDataUrl = await QRCode.toDataURL(assistedSharePayload.trackingShortUrl, {
              width: 240,
              margin: 1,
            });
          } catch {
            // keep existing QR fallback on error
          }
        }
      }

      const isTikTokRes = String(r.channel_type || '') === 'tiktok';
      const fallbackCommentCode = isTikTokRes
        ? (r.tiktok_comment_code ? String(r.tiktok_comment_code) : generateTikTokCommentCode(String(profile.public_name || ''), String(r.id)))
        : null;
      const tiktokUgcKit = isTikTokRes
        ? buildTikTokUgcKitPayload({
            creative: parsedCreative as unknown as CreativeData,
            campaignTitle: String(r.campaign_title || ''),
            trackingShortUrl: String(assistedSharePayload?.trackingShortUrl || ''),
            commentCode:
              (parsedCreative as { tiktokEnableCommentCode?: boolean }).tiktokEnableCommentCode === false
                ? null
                : fallbackCommentCode,
          })
        : null;

      return {
        ...r,
        estimatedEscrowReleaseAt,
        tiktokUgcKit,
        escrowReceipt: {
          certificateCode: certCode,
          campaignTotalEscrowMinor: campTotal,
          campaignRemainingEscrowMinor: campRemaining,
          publisherAllocatedMinor: Number(r.allocated_budget_minor || 0),
          currency: String(r.currency || 'XOF'),
          securedBeforePublish: true,
          isAdminSponsored: Number(r.is_admin_sponsored || 0) === 1,
          guaranteedStatus: Number(r.is_admin_sponsored || 0) === 1 ? 'Garanti Trésorerie WhatsAds' : 'Bloqué sous Séquestre Grand Livre',
        },
        youtubeOrder: isYouTubeRes
          ? {
              packId: ytPackId || 'full_growth',
              packLabel: ytPackLabel || 'YouTube Power-Boost',
              actionType: String(parsedCreative.youtubeActionType || 'watch_and_sub'),
              youtubeVideoUrl: (parsedCreative.youtubeVideoUrl as string | undefined) || null,
              targetViews: ytTargetViews,
              targetSubscribers: ytTargetSubs,
              targetLikes: ytTargetLikes,
              targetComments: ytTargetComments,
              instructions: buildPublisherYouTubeInstructions({
                packLabel: ytPackLabel,
                targetViews: ytTargetViews,
                targetSubscribers: ytTargetSubs,
                targetLikes: ytTargetLikes,
                targetComments: ytTargetComments,
                youtubeVideoUrl: (parsedCreative.youtubeVideoUrl as string | undefined) || null,
              }),
              breakdown: ytBreakdown,
            }
          : null,
        creative: parsedCreative,
        matchReasons: JSON.parse(String(r.match_reasons_json || '[]')),
        assistedSharePayload,
        collectiveGoal: (() => {
          const cg = getCampaignCollectiveGoalState(String(r.campaign_id), String(profile.id));
          if (!cg) return null;
          return {
            isViewGoal: cg.isViewGoal,
            targetViews: cg.targetViews,
            totalVerifiedViews: cg.totalVerifiedViews,
            remainingViews: cg.remainingViews,
            progressPercent: cg.progressPercent,
            budgetTotalMinor: cg.budgetTotalMinor,
            budgetSpentMinor: cg.budgetSpentMinor,
            remainingBudgetMinor: cg.remainingBudgetMinor,
            currency: cg.currency,
            activePublishersCount: cg.totalParticipatingPublishers,
            engagedPublishersCount: cg.engagedPublishersCount,
            solidarityHoldActive: cg.solidarityHoldActive,
            solidarityRatio: cg.solidarityRatio,
            graceHoursRemaining: cg.graceHoursRemaining,
            clauseText: cg.collectiveClauseText,
          };
        })(),
      };
    })),
  });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement espace éditeur.' });
  }
});

// Interactive Weekly Slots Planner (8h-12h, 12h-18h, 18h-22h)
publishersRouter.get('/slots-planner', authenticateSession, requireRoles('publisher', 'super_admin'), async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      `publisher_slots:${req.user!.id}`,
      ['publisher_profiles', 'reservations', 'campaigns'],
      15_000
    );
    const db = getDb();
    const profile = db
      .prepare('SELECT id, availability_slots_per_day FROM publisher_profiles WHERE user_id = ?')
      .get(req.user!.id) as { id: string; availability_slots_per_day: number } | undefined;
    if (!profile) {
      res.status(404).json({ error: 'Profil éditeur introuvable.' });
      return;
    }

  const reservations = db
    .prepare(`
      SELECT r.id, r.campaign_id, r.channel_type, r.status, r.allocated_budget_minor, r.created_at,
             r.published_declared_at, c.title as campaign_title, c.billing_model, c.currency, c.start_date, c.end_date
      FROM reservations r
      JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.publisher_id = ? AND r.status IN ('proposed', 'accepted', 'published_declared', 'completed')
      ORDER BY r.created_at DESC
      LIMIT 40
    `)
    .all(profile.id) as Array<Record<string, unknown>>;

  const windows = [
    { key: 'morning', label: '08h – 12h', description: 'Pic matinal WhatsApp Status' },
    { key: 'afternoon', label: '12h – 18h', description: 'Audience active midi & après-midi' },
    { key: 'evening', label: '18h – 22h', description: 'Prime time TikTok & Status soir' },
  ];

  const today = new Date();
  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(today.getTime() + i * 24 * 60 * 60 * 1000);
    const isoDate = d.toISOString().slice(0, 10);
    const label = d.toLocaleDateString('fr-FR', { weekday: 'short', day: '2-digit', month: 'short' });
    const slots = windows.map((w, wIdx) => {
      const assigned = reservations.filter((r, rIdx) => {
        const refDate = String(r.published_declared_at || r.start_date || r.created_at || '').slice(0, 10);
        const slotIndex = (rIdx + new Date(String(r.created_at)).getHours()) % 3;
        return (refDate === isoDate || (i === 0 && r.status === 'accepted')) && slotIndex === wIdx;
      });
      return {
        windowKey: w.key,
        windowLabel: w.label,
        description: w.description,
        items: assigned.map((a) => ({
          reservationId: String(a.id),
          campaignId: String(a.campaign_id),
          campaignTitle: String(a.campaign_title),
          channelType: String(a.channel_type || 'whatsapp_status'),
          billingModel: String(a.billing_model || 'CPC'),
          allocatedBudgetMinor: Number(a.allocated_budget_minor || 0),
          currency: String(a.currency || 'XOF'),
          status: String(a.status),
        })),
      };
    });
    return { date: isoDate, label, slots };
  });

  res.json({
    slotsPerDay: Number(profile.availability_slots_per_day || 3),
    windows,
    days,
  });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement planning créneaux.' });
  }
});

// Configure Publisher Auto-Payout (weekly Friday 18h automated withdrawal)
publishersRouter.put('/auto-payout', authenticateSession, requireRoles('publisher', 'super_admin'), (req: AuthRequest, res) => {
  const { enabled, day, minMinor } = req.body ?? {};
  const allowedDays = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
  const cleanDay = allowedDays.includes(String(day || '').toLowerCase()) ? String(day).toLowerCase() : 'friday';
  const db = getDb();
  const profileRow = db
    .prepare('SELECT id, country_code, currency FROM publisher_profiles WHERE user_id = ?')
    .get(req.user!.id) as { id: string; country_code: string; currency: string } | undefined;
  const policyMin = profileRow
    ? getPublisherWithdrawalPolicy(req.user!.id, profileRow.id, profileRow.country_code || 'BJ', profileRow.currency || 'XOF').effectiveMinMinor
    : 500;
  const cleanMin = Math.max(policyMin, Math.round(Number(minMinor || policyMin)));
  const now = new Date().toISOString();
  db.prepare(`
    UPDATE publisher_profiles
    SET auto_payout_enabled = ?, auto_payout_day = ?, auto_payout_min_minor = ?, updated_at = ?
    WHERE user_id = ?
  `).run(enabled ? 1 : 0, cleanDay, cleanMin, now, req.user!.id);

  schedulePostgresTablesSync(['publisher_profiles'], 200);

  res.json({
    updated: true,
    enabled: Boolean(enabled),
    day: cleanDay,
    minMinor: cleanMin,
  });
});

// Publisher "Je suis Influenceur / Créateur" technical verification application
publishersRouter.post('/me/influencer-apply', authenticateSession, requireRoles('publisher'), (req: AuthRequest, res) => {
  const b = req.body ?? {};
  const requestedTier = String(b.requestedTier || 'influencer');
  if (requestedTier !== 'creator' && requestedTier !== 'influencer') {
    res.status(400).json({ error: 'Catégorie demandée invalide (Micro-Créateur ou Influenceur Certifié).' });
    return;
  }

  const rawLinks = Array.isArray(b.socialLinks) ? b.socialLinks : [];
  const socialLinks = rawLinks
    .map((item: Record<string, unknown>) => ({
      platform: String(item?.platform || 'Instagram').trim(),
      url: String(item?.url || '').trim(),
      handle: String(item?.handle || '').trim(),
      followers: Math.max(0, Math.round(Number(item?.followers || 0))),
    }))
    .filter((l: { url: string; handle: string }) => Boolean(l.url || l.handle));

  if (socialLinks.length === 0) {
    res.status(400).json({
      error: 'Veuillez renseigner au moins un lien ou identifiant de chaîne/réseau public vérifiable (WhatsApp, Instagram, TikTok, Facebook, YouTube, Telegram).',
    });
    return;
  }

  if (!b.acceptedTechnicalAudit) {
    res.status(400).json({
      error: 'Vous devez accepter les conditions universelles et la vérification technique par l’équipe WhatsAds.',
    });
    return;
  }

  const db = getDb();
  const profile = db
    .prepare('SELECT id, public_name, publisher_tier FROM publisher_profiles WHERE user_id = ?')
    .get(req.user!.id) as { id: string; public_name: string; publisher_tier: string } | undefined;

  if (!profile) {
    res.status(404).json({ error: 'Profil éditeur introuvable.' });
    return;
  }

  const now = new Date().toISOString();
  const evidence = {
    socialLinks,
    proofUrl: b.proofUrl ? String(b.proofUrl).trim() : undefined,
    audienceNote: b.audienceNote ? String(b.audienceNote).trim().slice(0, 800) : undefined,
    acceptedTechnicalAudit: true,
    submittedAt: now,
  };

  db.prepare(`
    UPDATE publisher_profiles
    SET influencer_status = 'pending_review',
        influencer_requested_tier = ?,
        influencer_evidence_json = ?,
        influencer_requested_at = ?,
        influencer_review_note = NULL,
        updated_at = ?
    WHERE id = ?
  `).run(requestedTier, JSON.stringify(evidence), now, now, profile.id);

  // Notify technical/admin reviewers
  const admins = db
    .prepare("SELECT id FROM users WHERE status = 'active' AND role IN ('super_admin', 'ops_admin', 'compliance_officer', 'moderator')")
    .all() as Array<{ id: string }>;
  for (const adm of admins) {
    sendNotification({
      userId: adm.id,
      title: 'Nouvelle demande de statut Influenceur',
      body: `L’éditeur « ${profile.public_name} » demande la validation technique au statut ${requestedTier === 'influencer' ? 'Influenceur Certifié' : 'Micro-Créateur'}.`,
      channel: 'in_app',
      linkView: 'admin',
    });
  }

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'PUBLISHER_INFLUENCER_APPLIED',
    targetType: 'publisher_profile',
    targetId: profile.id,
    details: { requestedTier, linksCount: socialLinks.length },
  });

  schedulePostgresTablesSync(['publisher_profiles', 'notifications'], 150);

  res.status(201).json({
    applied: true,
    publisherTier: profile.publisher_tier || 'standard',
    influencerStatus: 'pending_review',
    requestedTier,
    requestedAt: now,
    message: 'Demande transmise au service technique WhatsAds. Vous restez au barème Particulier Simple (100%) jusqu’à validation officielle.',
  });
});

// Publisher Contacts & Approved Ads Action Analytics (Global, WhatsApp, Actions per Contact Segment)
publishersRouter.get('/me/contacts-analytics', authenticateSession, requireRoles('publisher'), async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      `publisher_contacts:${req.user!.id}`,
      ['publisher_profiles', 'tracking_events', 'reservations', 'campaigns'],
      15_000
    );
    const analytics = getPublisherContactsAnalytics(req.user!.id);
    if (!analytics) {
      res.status(404).json({ error: 'Profil éditeur introuvable.' });
      return;
    }
    res.json(analytics);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement statistiques contacts.' });
  }
});

// Update Publisher profile & targeting criteria (tarifs gérés exclusivement par l'Admin ; n'affecte JAMAIS les annonces actives en cours)
publishersRouter.put('/me', authenticateSession, requireRoles('publisher'), (req: AuthRequest, res) => {
  const body = req.body ?? {};
  const db = getDb();
  const profile = db.prepare('SELECT id, country_code, audience_country_weights_json FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as
    | { id: string; country_code: string; audience_country_weights_json: string }
    | undefined;
  if (!profile) {
    res.status(404).json({ error: 'Profil éditeur introuvable.' });
    return;
  }

  const nextCountry = body.countryCode ? String(body.countryCode).toUpperCase().slice(0, 4) : profile.country_code;
  const now = new Date().toISOString();

  const normalizedWeights =
    body.audienceCountryWeights && typeof body.audienceCountryWeights === 'object'
      ? normalizeCountryWeights(body.audienceCountryWeights as Record<string, unknown>)
      : parseCountryWeights(profile.audience_country_weights_json);

  const inputPrefixes = Array.isArray(body.contactCountryPrefixes)
    ? body.contactCountryPrefixes.map((p: unknown) => String(p))
    : [];
  const weightPrefixes = Object.keys(normalizedWeights).map((cc) => getDefaultPrefixForCountry(cc));
  const mergedPrefixes = Array.from(new Set([...inputPrefixes, ...weightPrefixes])).filter(Boolean);

  db.prepare(`
    UPDATE publisher_profiles
    SET public_name = ?, avatar_url = ?, bio = ?, country_code = ?, region = ?, city = ?, district = ?,
        contact_country_prefixes_json = ?, audience_country_weights_json = ?,
        languages_json = ?, categories_json = ?,
        interests_json = ?, age_brackets_json = ?, education_levels_json = ?, professions_json = ?,
        accepted_formats_json = ?, refused_categories_json = ?,
        availability_slots_per_day = ?, availability_hours = ?, declared_audience_size = ?,
        onboarding_completed = 1, updated_at = ?
    WHERE id = ?
  `).run(
    String(body.publicName || 'Éditeur WhatsAds').trim(),
    body.avatarUrl ? String(body.avatarUrl) : null,
    body.bio ? String(body.bio) : null,
    nextCountry,
    body.region ? String(body.region) : null,
    body.city ? String(body.city) : null,
    body.district ? String(body.district) : null,
    JSON.stringify(mergedPrefixes.length > 0 ? mergedPrefixes : [getDefaultPrefixForCountry(nextCountry)]),
    JSON.stringify(Object.keys(normalizedWeights).length > 0 ? normalizedWeights : { [nextCountry]: 100 }),
    JSON.stringify(Array.isArray(body.languages) && body.languages.length > 0 ? body.languages : ['fr']),
    JSON.stringify(Array.isArray(body.categories) ? body.categories : []),
    JSON.stringify(Array.isArray(body.interests) ? body.interests : []),
    JSON.stringify(Array.isArray(body.ageBrackets) ? body.ageBrackets : []),
    JSON.stringify(Array.isArray(body.educationLevels) ? body.educationLevels : []),
    JSON.stringify(Array.isArray(body.professions) ? body.professions : []),
    JSON.stringify(Array.isArray(body.acceptedFormats) && body.acceptedFormats.length > 0 ? body.acceptedFormats : ['image', 'text_image', 'story_status']),
    JSON.stringify(Array.isArray(body.refusedCategories) ? body.refusedCategories : []),
    Math.max(1, Math.min(20, Number(body.availabilitySlotsPerDay || 3))),
    String(body.availabilityHours || '08:00-21:00'),
    Math.max(0, Math.round(Number(body.declaredAudienceSize || 0))),
    now,
    profile.id
  );

  // Optional channels declared during onboarding modal
  if (Array.isArray(body.initialChannels)) {
    const existingChannels = db
      .prepare('SELECT channel_type, handle_or_name FROM publisher_channels WHERE publisher_id = ?')
      .all(profile.id) as Array<{ channel_type: string; handle_or_name: string }>;
    const existingKeys = new Set(existingChannels.map((c) => `${c.channel_type}|${c.handle_or_name.toLowerCase()}`));
    const insertCh = db.prepare(`
      INSERT INTO publisher_channels (id, publisher_id, channel_type, handle_or_name, declared_reach, reach_source, active, created_at)
      VALUES (?, ?, ?, ?, ?, 'DECLARED_BY_PUBLISHER', 1, ?)
    `);
    for (const ch of body.initialChannels) {
      const chType = String(ch?.channelType || '').trim();
      const chName = String(ch?.handleOrName || '').trim();
      const chReach = Math.max(0, Math.round(Number(ch?.declaredReach || 0)));
      if (!chType || !chName) continue;
      const key = `${chType}|${chName.toLowerCase()}`;
      if (!existingKeys.has(key)) {
        insertCh.run(randomUUID(), profile.id, chType, chName, chReach, now);
        existingKeys.add(key);
      }
    }
  }

  // Optional payout payment method sync when updated on publisher profile
  const payoutPrefInput = body.payoutPreference as
    | { methodType?: string; provider?: string; account?: string; accountName?: string }
    | undefined;
  const pMethodType = payoutPrefInput?.methodType ?? body.payoutMethodType;
  const pProvider = payoutPrefInput?.provider ?? body.payoutProvider;
  const pAccount = payoutPrefInput?.account ?? body.payoutAccount;
  const pAccountName = payoutPrefInput?.accountName ?? body.payoutAccountName;
  if (pProvider || pAccount) {
    upsertUserPayoutPreference(req.user!.id, {
      methodType: pMethodType ? String(pMethodType) : 'mobile_money',
      provider: String(pProvider || ''),
      account: String(pAccount || ''),
      accountName: pAccountName ? String(pAccountName) : '',
    });
  }

  // Note: Active / ongoing reservations (accepted, published_declared) are strictly untouched.
  const activeReservationsPreserved = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM reservations WHERE publisher_id = ? AND status IN ('accepted', 'published_declared')")
      .get(profile.id) as { cnt: number }
  ).cnt;

  const trust = computePublisherTrustScore(profile.id);
  syncReferenceAggregates(false);
  invalidateDynamicConfigCache(['publisher_profiles', 'publisher_channels']);
  schedulePostgresTablesSync(
    ['publisher_profiles', 'publisher_channels', 'reputation_history', 'countries_compliance'],
    150
  );
  res.json({ updated: true, trustScore: trust, activeReservationsPreserved, payoutPreference: getUserPayoutPreference(req.user!.id) });
});

// Add publisher channel with strict mandatory specific validations
publishersRouter.post('/me/channels', authenticateSession, requireRoles('publisher'), (req: AuthRequest, res) => {
  const { channelType, handleOrName, declaredReach, metadata } = req.body ?? {};
  const db = getDb();
  const profile = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as
    | { id: string }
    | undefined;
  if (!profile) {
    res.status(404).json({ error: 'Profil éditeur introuvable.' });
    return;
  }

  const chType = String(channelType || 'whatsapp_status').trim();
  const nameOrHandle = String(handleOrName || '').trim();
  const reach = Math.round(Number(declaredReach || 0));

  if (!nameOrHandle || reach <= 0) {
    res.status(400).json({ error: 'Le nom, handle ou lien du canal ainsi qu’une audience/portée supérieure à 0 sont obligatoires.' });
    return;
  }

  const metaObj = metadata && typeof metadata === 'object' ? metadata : {};

  if (chType === 'whatsapp_status' && (!metaObj.whatsappNumber || String(metaObj.whatsappNumber).length < 8)) {
    res.status(400).json({ error: 'Pour un Statut WhatsApp, le numéro WhatsApp exact (ex: +229...) est obligatoire.' });
    return;
  }
  if (chType === 'whatsapp_channel' && (!metaObj.inviteLink || !String(metaObj.inviteLink).includes('whatsapp.com'))) {
    res.status(400).json({ error: 'Pour une Chaîne WhatsApp, le lien d’invitation valide (whatsapp.com/channel/...) est obligatoire.' });
    return;
  }
  if (chType === 'tiktok' && (!metaObj.tiktokHandle || !String(metaObj.tiktokHandle).includes('@'))) {
    res.status(400).json({ error: 'Pour TikTok, le compte ou handle (ex: @moncompte) est obligatoire.' });
    return;
  }
  if (
    chType === 'youtube' &&
    (!metaObj.youtubeUrl ||
      (!String(metaObj.youtubeUrl).includes('youtube.com') &&
        !String(metaObj.youtubeUrl).includes('youtu.be') &&
        !String(metaObj.youtubeUrl).startsWith('@')))
  ) {
    res.status(400).json({ error: 'Pour YouTube, l’URL de la chaîne (youtube.com/..., youtu.be/...) ou le @handle est obligatoire.' });
    return;
  }
  if (chType === 'telegram' && (!metaObj.telegramLink || (!String(metaObj.telegramLink).includes('t.me') && !String(metaObj.telegramLink).startsWith('@')))) {
    res.status(400).json({ error: 'Pour Telegram, le lien ou handle (t.me/... ou @...) est obligatoire.' });
    return;
  }
  if ((chType === 'facebook' || chType === 'instagram') && (!metaObj.pageUrl || !String(metaObj.pageUrl).length)) {
    res.status(400).json({ error: `Pour ${chType === 'facebook' ? 'Facebook' : 'Instagram'}, l’URL de la page ou le handle est obligatoire.` });
    return;
  }
  if (chType === 'web_partner' && (!metaObj.websiteUrl || !String(metaObj.websiteUrl).startsWith('http'))) {
    res.status(400).json({ error: 'Pour un Site Partenaire, l’URL complète du site web (https://...) est obligatoire.' });
    return;
  }

  const id = randomUUID();
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO publisher_channels (id, publisher_id, channel_type, handle_or_name, declared_reach, reach_source, metadata_json, active, created_at)
    VALUES (?, ?, ?, ?, ?, 'DECLARED_BY_PUBLISHER', ?, 1, ?)
  `).run(id, profile.id, chType, nameOrHandle, reach, JSON.stringify(metaObj), now);

  const trust = computePublisherTrustScore(profile.id);
  syncReferenceAggregates(false);

  // Unlock unallocated active matching campaigns on this newly added channel
  let unlockedProposalsCount = 0;
  try {
    const pubProfileFull = db
      .prepare('SELECT id, country_code FROM publisher_profiles WHERE id = ?')
      .get(profile.id) as { id: string; country_code: string } | undefined;
    const pubCountry = String(pubProfileFull?.country_code || 'BJ').toUpperCase();
    const candidateCampaigns = db
      .prepare(`
        SELECT c.id, c.title, c.country_code, c.channel_type, c.unit_price_minor, c.currency,
               c.budget_total_minor, c.budget_spent_minor, c.targeting_json, c.creative_json
        FROM campaigns c
        WHERE c.status = 'active'
          AND (c.moderation_status IS NULL OR c.moderation_status = 'approved')
          AND c.channel_type = ?
          AND c.budget_total_minor > c.budget_spent_minor
          AND (c.end_date IS NULL OR c.end_date > ?)
          AND (UPPER(c.country_code) = UPPER(?) OR UPPER(c.country_code) IN ('ALL', 'GLOBAL', ''))
          AND NOT EXISTS (
            SELECT 1 FROM reservations r WHERE r.campaign_id = c.id AND r.publisher_id = ?
          )
        ORDER BY c.created_at DESC
        LIMIT 8
      `)
      .all(chType, now, pubCountry, profile.id) as Array<{
        id: string;
        title: string;
        country_code: string;
        channel_type: string;
        unit_price_minor: number;
        currency: string;
        budget_total_minor: number;
        budget_spent_minor: number;
        targeting_json: string | null;
        creative_json: string | null;
      }>;

    for (const camp of candidateCampaigns) {
      if (unlockedProposalsCount >= 3) break;
      const allocAgg = db
        .prepare(`
          SELECT COUNT(*) as cnt, COALESCE(SUM(allocated_budget_minor), 0) as sum_alloc
          FROM reservations
          WHERE campaign_id = ? AND status IN ('proposed', 'accepted', 'published_declared', 'completed')
        `)
        .get(camp.id) as { cnt: number; sum_alloc: number };

      const remainingCampBudget = Math.max(0, Number(camp.budget_total_minor || 0) - Number(camp.budget_spent_minor || 0));
      const unallocated = remainingCampBudget - Number(allocAgg?.sum_alloc || 0);
      if (Number(allocAgg?.cnt || 0) >= 5 || unallocated <= 0) continue;

      let parsedTargeting: unknown = undefined;
      let parsedCreative: { format?: string; language?: string } = {};
      try {
        if (camp.targeting_json) parsedTargeting = JSON.parse(camp.targeting_json);
      } catch {}
      try {
        if (camp.creative_json) parsedCreative = JSON.parse(camp.creative_json);
      } catch {}

      const matches = matchPublishersForCampaign({
        countryCode: String(camp.country_code || pubCountry),
        channelType: chType,
        format: String(parsedCreative.format || 'image'),
        unitPriceMinor: Number(camp.unit_price_minor || 25),
        language: String(parsedCreative.language || 'fr'),
        targeting: parsedTargeting as Parameters<typeof matchPublishersForCampaign>[0]['targeting'],
      });
      const myMatch = matches.find((m) => m.publisherId === profile.id);
      if (!myMatch) continue;

      const resId = randomUUID();
      db.prepare(`
        INSERT INTO reservations (id, campaign_id, publisher_id, channel_type, allocated_budget_minor, slots_reserved, status, match_score, match_reasons_json, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 1, 'proposed', ?, ?, ?, ?)
      `).run(
        resId,
        camp.id,
        profile.id,
        chType,
        unallocated,
        myMatch.matchScore,
        JSON.stringify(myMatch.matchReasons.length > 0 ? myMatch.matchReasons : [`Nouveau canal activé (${chType})`]),
        now,
        now
      );

      sendNotification({
        userId: req.user!.id,
        title: `Nouvelle campagne débloquée (${chType})`,
        body: `Votre nouveau canal vous rend éligible à "${camp.title}" (${unallocated} ${camp.currency} alloués).`,
        channel: 'in_app',
        linkView: 'publisher',
      });
      unlockedProposalsCount += 1;
    }
  } catch {
    // Non-blocking opportunity unlock
  }

  invalidateDynamicConfigCache(['publisher_profiles', 'publisher_channels']);
  schedulePostgresTablesSync(
    ['publisher_channels', 'publisher_profiles', 'reputation_history', 'reservations', 'notifications', 'countries_compliance'],
    150
  );

  res.status(201).json({
    id,
    reachSource: 'DECLARED_BY_PUBLISHER',
    trustScore: trust,
    unlockedProposalsCount,
  });
});

// Update publisher channel (fails if currently in use on active/pending reservations)
publishersRouter.put('/me/channels/:channelId', authenticateSession, requireRoles('publisher'), (req: AuthRequest, res) => {
  const db = getDb();
  const profile = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as
    | { id: string }
    | undefined;
  if (!profile) {
    res.status(404).json({ error: 'Profil éditeur introuvable.' });
    return;
  }

  const channelRow = db.prepare('SELECT * FROM publisher_channels WHERE id = ? AND publisher_id = ?').get(req.params.channelId, profile.id) as
    | Record<string, unknown>
    | undefined;
  if (!channelRow) {
    res.status(404).json({ error: 'Canal introuvable.' });
    return;
  }

  // Check if channel is in use on active or pending reservations
  const inUse = db.prepare(`
    SELECT r.id
    FROM reservations r
    JOIN campaigns c ON c.id = r.campaign_id
    WHERE r.publisher_id = ?
      AND r.status IN ('proposed', 'accepted', 'published_declared')
      AND c.channel_type = ?
    LIMIT 1
  `).get(profile.id, String(channelRow.channel_type));

  if (inUse) {
    res.status(400).json({
      error: "Impossible de modifier ce canal : il est actuellement en cours d'utilisation sur une annonce active ou en attente.",
    });
    return;
  }

  const { channelType, handleOrName, declaredReach, metadata } = req.body ?? {};
  const chType = String(channelType || channelRow.channel_type).trim();
  const nameOrHandle = String(handleOrName || channelRow.handle_or_name).trim();
  const reach = Math.round(Number(declaredReach ?? channelRow.declared_reach));

  if (!nameOrHandle || reach <= 0) {
    res.status(400).json({ error: 'Nom et portée obligatoires.' });
    return;
  }

  const metaObj = metadata && typeof metadata === 'object' ? metadata : JSON.parse(String(channelRow.metadata_json || '{}'));

  db.prepare(`
    UPDATE publisher_channels
    SET channel_type = ?, handle_or_name = ?, declared_reach = ?, metadata_json = ?
    WHERE id = ? AND publisher_id = ?
  `).run(chType, nameOrHandle, reach, JSON.stringify(metaObj), req.params.channelId, profile.id);

  const trust = computePublisherTrustScore(profile.id);
  syncReferenceAggregates(false);
  invalidateDynamicConfigCache(['publisher_profiles', 'publisher_channels']);
  schedulePostgresTablesSync(
    ['publisher_channels', 'publisher_profiles', 'reputation_history', 'countries_compliance'],
    150
  );
  res.json({ updated: true, trustScore: trust });
});

// Delete publisher channel (fails if currently in use on active/pending reservations)
publishersRouter.delete('/me/channels/:channelId', authenticateSession, requireRoles('publisher'), async (req: AuthRequest, res) => {
  try {
    const db = getDb();
    const profile = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as
      | { id: string }
      | undefined;
    if (!profile) {
      res.status(404).json({ error: 'Profil éditeur introuvable.' });
      return;
    }

    const channelRow = db.prepare('SELECT * FROM publisher_channels WHERE id = ? AND publisher_id = ?').get(req.params.channelId, profile.id) as
      | Record<string, unknown>
      | undefined;
    if (!channelRow) {
      res.status(404).json({ error: 'Canal introuvable.' });
      return;
    }

    // Check if channel is in use on active or pending reservations
    const inUse = db.prepare(`
      SELECT r.id
      FROM reservations r
      JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.publisher_id = ?
        AND r.status IN ('proposed', 'accepted', 'published_declared')
        AND c.channel_type = ?
      LIMIT 1
    `).get(profile.id, String(channelRow.channel_type));

    if (inUse) {
      res.status(400).json({
        error: "Impossible de supprimer ce canal : il est actuellement en cours d'utilisation sur une annonce active ou en attente.",
      });
      return;
    }

    db.prepare('DELETE FROM publisher_channels WHERE id = ? AND publisher_id = ?').run(req.params.channelId, profile.id);

    const trust = computePublisherTrustScore(profile.id);
    syncReferenceAggregates(false);
    invalidateDynamicConfigCache(['publisher_profiles', 'publisher_channels']);
    await deleteRemotePostgresRow('publisher_channels', req.params.channelId);
    schedulePostgresTablesSync(['publisher_profiles', 'reputation_history', 'countries_compliance'], 150);
    res.json({ deleted: true, trustScore: trust });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression canal.' });
  }
});

// Accept / Reject campaign proposal -> generates Tracking WhatsAds link + Assisted WhatsApp Share Payload
publishersRouter.post('/reservations/:reservationId/respond', authenticateSession, requireRoles('publisher'), async (req: AuthRequest, res) => {
  await ensureOperationalTablesFreshFromSupabase('res_respond', ['reservations', 'campaigns', 'publisher_profiles'], 5_000);
  const { action, autoRenew } = req.body ?? {};
  const db = getDb();
  const profile = db.prepare('SELECT id, public_name, availability_slots_per_day FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as
    | { id: string; public_name: string; availability_slots_per_day: number }
    | undefined;

  if (!profile) {
    res.status(404).json({ error: 'Profil éditeur introuvable.' });
    return;
  }

  const reservation = db
    .prepare(`
      SELECT r.*, c.title, c.channel_type, c.status as campaign_status, c.advertiser_user_id, c.creative_json, c.currency, COALESCE(c.duration_days, 3) as duration_days, c.end_date,
             c.youtube_pack, COALESCE(c.youtube_target_views, 0) as youtube_target_views,
             COALESCE(c.youtube_target_subscribers, 0) as youtube_target_subscribers,
             COALESCE(c.youtube_target_likes, 0) as youtube_target_likes,
             COALESCE(c.youtube_target_comments, 0) as youtube_target_comments,
             c.youtube_pricing_breakdown_json
      FROM reservations r
      JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.id = ? AND r.publisher_id = ?
    `)
    .get(req.params.reservationId, profile.id) as
    | {
        id: string;
        campaign_id: string;
        status: string;
        title: string;
        channel_type: string;
        campaign_status: string;
        advertiser_user_id: string;
        creative_json: string;
        currency: string;
        duration_days: number;
        end_date: string | null;
        youtube_pack: string | null;
        youtube_target_views: number;
        youtube_target_subscribers: number;
        youtube_target_likes: number;
        youtube_target_comments: number;
        youtube_pricing_breakdown_json: string | null;
      }
    | undefined;

  if (!reservation) {
    res.status(404).json({ error: 'Proposition de campagne introuvable.' });
    return;
  }

  const now = new Date().toISOString();

  if (action === 'reject') {
    let freedForWaveTwo = 0;
    withTransaction((database) => {
      const currentRes = database
        .prepare('SELECT status, allocated_budget_minor FROM reservations WHERE id = ?')
        .get(reservation.id) as { status: string; allocated_budget_minor: number } | undefined;

      database.prepare("UPDATE reservations SET status = 'rejected', updated_at = ? WHERE id = ?").run(now, reservation.id);

      const freedMinor = Math.max(0, Number(currentRes?.allocated_budget_minor || 0));
      if (freedMinor > 0 && currentRes?.status !== 'rejected') {
        freedForWaveTwo = freedMinor;
        database
          .prepare('UPDATE reservations SET allocated_budget_minor = 0, updated_at = ? WHERE id = ?')
          .run(now, reservation.id);
      }
    });

    if (reservation.campaign_status === 'stopping' || reservation.campaign_status === 'cancelled') {
      try {
        reconcileStoppedCampaignEscrow(reservation.campaign_id);
      } catch {}
    } else if (freedForWaveTwo > 0) {
      const wave2 = inviteWaveTwoPublisherOnReject(reservation.campaign_id, freedForWaveTwo);
      if (!wave2.invitedPublisherId) {
        const siblings = db
          .prepare(`
            SELECT id FROM reservations
            WHERE campaign_id = ? AND id != ? AND status IN ('proposed', 'accepted', 'published_declared')
            ORDER BY created_at ASC
          `)
          .all(reservation.campaign_id, reservation.id) as Array<{ id: string }>;

        if (siblings.length > 0) {
          const share = Math.floor(freedForWaveTwo / siblings.length);
          const remainder = freedForWaveTwo - share * siblings.length;
          siblings.forEach((sib, idx) => {
            const delta = share + (idx === 0 ? remainder : 0);
            if (delta > 0) {
              db.prepare('UPDATE reservations SET allocated_budget_minor = allocated_budget_minor + ?, updated_at = ? WHERE id = ?').run(
                delta,
                now,
                sib.id
              );
            }
          });
        }
      }
    }

    schedulePostgresTablesSync(
      ['reservations', 'campaigns', 'wallets', 'ledger_transactions', 'ledger_entries', 'notifications'],
      150
    );
    res.json({ status: 'rejected' });
    return;
  }

  const closeCheck = checkAndAutoCloseCampaignIfGoalReached(reservation.campaign_id);
  if (reservation.campaign_status === 'stopping' || reservation.campaign_status === 'cancelled') {
    res.status(409).json({
      error: 'Cette campagne a été arrêtée par l’annonceur : aucune nouvelle acceptation n’est autorisée.',
    });
    return;
  }
  if (reservation.campaign_status !== 'active' || closeCheck.closed) {
    res.status(409).json({
      error: 'Cette campagne vient d’atteindre son objectif collectif et est automatiquement clôturée.',
    });
    return;
  }

  const ksChan = db
    .prepare('SELECT value FROM system_settings WHERE key = ?')
    .get(`killswitch_${reservation.channel_type}`) as { value: string } | undefined;
  if (ksChan?.value === 'true') {
    res.status(503).json({
      error: `Le canal « ${reservation.channel_type} » est temporairement gelé par l’administration. Acceptation suspendue.`,
    });
    return;
  }

  // Capacity check: prevent overbooking beyond availability_slots_per_day
  const activeToday = db
    .prepare(`SELECT COUNT(*) as cnt FROM reservations WHERE publisher_id = ? AND status IN ('accepted', 'published_declared')`)
    .get(profile.id) as { cnt: number };

  if (activeToday.cnt >= profile.availability_slots_per_day) {
    res.status(409).json({
      error: `Capacité journalière atteinte (${profile.availability_slots_per_day} créneaux max). Libérez un créneau ou ajustez votre disponibilité.`,
    });
    return;
  }

  const creative = JSON.parse(reservation.creative_json || '{}') as CreativeData;

  const appBaseUrl = resolvePublicBaseUrl(req);

  const trackingLink = await createTrackingLink({
    campaignId: reservation.campaign_id,
    reservationId: reservation.id,
    publisherId: profile.id,
    destinationUrl: creative.destinationUrl || 'https://whatsads.app',
    appBaseUrl,
  });

  const durationDays = Number(reservation.duration_days || 1);
  const enableAutoRenew = durationDays > 1 && Boolean(autoRenew);

  // Assisted Share Payload (Strictly compliant: manual native share, zero clandestine automation)
  const isTikTok = reservation.channel_type === 'tiktok';
  const isYouTube = reservation.channel_type === 'youtube';
  const ytTargetViews = Number(reservation.youtube_target_views || creative.youtubeTargetViews || 0);
  const ytTargetSubs = Number(reservation.youtube_target_subscribers || creative.youtubeTargetSubscribers || 0);
  const ytTargetLikes = Number(reservation.youtube_target_likes || creative.youtubeTargetLikes || 0);
  const ytTargetComments = Number(reservation.youtube_target_comments || creative.youtubeTargetComments || 0);
  const ytPackLabel = creative.youtubePackLabel || reservation.youtube_pack || 'Pack YouTube Power-Boost';

  const tiktokCommentCode =
    isTikTok && creative.tiktokEnableCommentCode !== false
      ? generateTikTokCommentCode(profile.public_name, reservation.id)
      : null;
  const tiktokUgcKit = isTikTok
    ? buildTikTokUgcKitPayload({
        creative,
        campaignTitle: reservation.title,
        trackingShortUrl: trackingLink.shortUrl,
        commentCode: tiktokCommentCode,
      })
    : null;

  const shareText = isTikTok
    ? `${creative.headline || reservation.title}\n\n${creative.bodyText || ''}\n\n🔗 ${creative.ctaText || 'Découvrir'} — Lien direct en bio (ou scannez le QR) : ${trackingLink.shortUrl}${
        tiktokCommentCode ? `\n💬 Code promo / commentaire épinglé : ${tiktokCommentCode}` : ''
      }\n#pub #sponsorise`
    : isYouTube
    ? `${creative.headline || reservation.title}\n\n${creative.bodyText || ''}\n\n▶️ Vidéo / Action YouTube certifiée : ${trackingLink.shortUrl}\n#pub #sponsorise #youtube`
    : `${creative.headline || reservation.title}\n\n${creative.bodyText || ''}\n\n${creative.ctaText || 'Découvrir'} : ${trackingLink.shortUrl}`;
  const assistedPayload = {
    shareText,
    isTikTok,
    isYouTube,
    tiktokUgcKit,
    tiktokChecklist: isTikTok
      ? [
          ...(tiktokUgcKit?.tiktokBriefMode === 'creator_ugc'
            ? [
                `Tournez votre vidéo (${tiktokUgcKit.tiktokUgcDurationSec}s · ${tiktokUgcKit.tiktokUgcFormatLabel}) selon le Storyboard 3 scènes`,
              ]
            : []),
          ...(tiktokUgcKit?.tiktokUgcRequirePreApproval
            ? ['Téléversez d’abord votre brouillon vidéo dans WhatsAds pour validation rapide (auto-validé sous 24h)']
            : []),
          'Ajoutez votre lien personnel (/t/...) dans votre bio TikTok ou téléchargez le Sticker QR transparent',
          ...(tiktokCommentCode
            ? [`Citez et épinglez en 1er commentaire votre code créateur (${tiktokCommentCode})`]
            : []),
          'Déclarez le lien public de votre vidéo TikTok + capture Analytics pour valider vos vues',
        ]
      : undefined,
    youtubeChecklist: isYouTube
      ? buildPublisherYouTubeInstructions({
          packLabel: ytPackLabel,
          targetViews: ytTargetViews,
          targetSubscribers: ytTargetSubs,
          targetLikes: ytTargetLikes,
          targetComments: ytTargetComments,
          youtubeVideoUrl: creative.youtubeVideoUrl || null,
        })
      : undefined,
    whatsappNativeShareUrl: `https://wa.me/?text=${encodeURIComponent(shareText)}`,
    trackingShortUrl: trackingLink.shortUrl,
    impressionPixelUrl: trackingLink.impressionPixelUrl,
    impressionPixelHtml: trackingLink.impressionPixelHtml,
    qrDataUrl: trackingLink.qrDataUrl,
    mediaUrl: creative.mediaUrl || null,
    autoRenew: enableAutoRenew,
    durationDays,
    endDate: reservation.end_date,
    complianceNotice: isTikTok
      ? 'Kit Créateur TikTok : les légendes TikTok ne rendent pas les liens cliquables, placez le lien court dans votre bio TikTok (et/ou posez le Sticker QR PNG dans la vidéo), épinglez votre code en 1er commentaire, puis joignez l’URL publique de votre vidéo.'
      : isYouTube
      ? 'Protocole YouTube Power-Boost : le CPV s’applique aux vues réelles sur YouTube (≥ 30s), jamais aux statuts WhatsApp. Les abonnements rémunérés sont protégés par verrou anti-désabonnement de 30 jours (pénalité Score de Confiance + récupération des gains).'
      : 'Publication assistée : partagez ce contenu manuellement via votre interface native puis confirmez la diffusion. Pour les sites web et canaux hors Statut WhatsApp, le pixel invisible permet de mesurer les vues réelles.',
  };

  db.prepare(`
    UPDATE reservations
    SET status = 'accepted', auto_renew = ?, last_renewed_at = ?, assisted_share_payload_json = ?, tiktok_comment_code = COALESCE(tiktok_comment_code, ?), updated_at = ?
    WHERE id = ?
  `).run(enableAutoRenew ? 1 : 0, enableAutoRenew ? now : null, JSON.stringify(assistedPayload), tiktokCommentCode, now, reservation.id);

  // Initialize adaptive WORTH Proof Sessions for documented display tracking (P3)
  try {
    const { ensureSessionsForReservation } = await import('../modules/worth/crypto.service.ts');
    const wp = db
      .prepare('SELECT schedule_preset FROM worth_campaign_profiles WHERE campaign_id = ?')
      .get(reservation.campaign_id) as { schedule_preset?: string } | undefined;
    ensureSessionsForReservation({
      reservationId: reservation.id,
      campaignId: reservation.campaign_id,
      publisherId: profile.id,
      schedulePreset: wp?.schedule_preset,
    });
  } catch (err) {
    console.warn('[publishers] ensureSessionsForReservation failed:', err);
  }

  sendNotification({
    userId: reservation.advertiser_user_id,
    title: 'Campagne acceptée par un éditeur',
    body: `Un éditeur a accepté la campagne "${reservation.title}"${enableAutoRenew ? ' avec renouvellement auto 24h activé' : ''}.`,
    channel: 'in_app',
  });

  schedulePostgresTablesSync(
    ['reservations', 'tracking_links', 'worth_proof_sessions', 'worth_challenges', 'notifications'],
    150
  );

  res.json({ status: 'accepted', autoRenew: enableAutoRenew, assistedSharePayload: assistedPayload, trackingLink });
});

// Submit TikTok Creator UGC Draft Video for 24h Pre-Approval before public TikTok posting
publishersRouter.post('/reservations/:reservationId/tiktok-draft', authenticateSession, requireRoles('publisher'), (req: AuthRequest, res) => {
  const { videoUrl, note } = req.body ?? {};
  const safeVideoUrl = normalizeSafeMediaOrWebUrl(videoUrl);
  if (!safeVideoUrl) {
    res.status(400).json({ error: 'URL ou fichier vidéo du brouillon invalide.' });
    return;
  }

  const db = getDb();
  const profile = db.prepare('SELECT id, public_name FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as
    | { id: string; public_name: string }
    | undefined;
  if (!profile) {
    res.status(404).json({ error: 'Profil éditeur introuvable.' });
    return;
  }

  const reservation = db
    .prepare(`
      SELECT r.id, r.campaign_id, r.status, c.channel_type, c.title, c.advertiser_user_id
      FROM reservations r
      JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.id = ? AND r.publisher_id = ?
    `)
    .get(req.params.reservationId, profile.id) as
    | {
        id: string;
        campaign_id: string;
        status: string;
        channel_type: string;
        title: string;
        advertiser_user_id: string;
      }
    | undefined;

  if (!reservation || reservation.channel_type !== 'tiktok') {
    res.status(404).json({ error: 'Mission TikTok introuvable.' });
    return;
  }
  if (!['accepted', 'published_declared'].includes(reservation.status)) {
    res.status(400).json({ error: 'Acceptez d’abord la mission avant de déposer un brouillon vidéo.' });
    return;
  }

  const nowDate = new Date();
  const now = nowDate.toISOString();
  const autoApproveAt = new Date(nowDate.getTime() + 24 * 60 * 60 * 1000).toISOString();
  const cleanNote = note ? String(note).trim().slice(0, 400) : null;

  db.prepare(`
    UPDATE reservations
    SET ugc_draft_status = 'submitted',
        ugc_draft_video_url = ?,
        ugc_draft_note = ?,
        ugc_draft_submitted_at = ?,
        ugc_draft_auto_approve_at = ?,
        updated_at = ?
    WHERE id = ?
  `).run(safeVideoUrl, cleanNote, now, autoApproveAt, now, reservation.id);

  sendNotification({
    userId: reservation.advertiser_user_id,
    title: 'Brouillon vidéo TikTok prêt à valider',
    body: `${profile.public_name} a soumis son brouillon vidéo pour « ${reservation.title} ». Vous avez 24h pour l’approuver ou demander une retouche.`,
    channel: 'in_app',
    linkView: 'campaigns',
  });

  schedulePostgresTablesSync(['reservations', 'notifications'], 150);

  res.json({
    ugcDraftStatus: 'submitted',
    ugcDraftVideoUrl: safeVideoUrl,
    ugcDraftSubmittedAt: now,
    ugcDraftAutoApproveAt: autoApproveAt,
  });
});

// Declare publication (Preuve d'Impact Hybride)
publishersRouter.post('/reservations/:reservationId/declare-published', authenticateSession, requireRoles('publisher'), async (req: AuthRequest, res) => {
  await ensureOperationalTablesFreshFromSupabase('res_declare', ['reservations', 'campaigns'], 5_000);
  const { proofNote } = req.body ?? {};
  const db = getDb();
  const profile = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as
    | { id: string }
    | undefined;
  if (!profile) {
    res.status(404).json({ error: 'Profil éditeur introuvable.' });
    return;
  }

  autoApproveExpiredTikTokDrafts(db, { publisherId: profile.id });

  const reservation = db
    .prepare(`
      SELECT r.id, r.campaign_id, r.status, r.ugc_draft_status, c.channel_type, c.creative_json
      FROM reservations r
      JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.id = ? AND r.publisher_id = ?
    `)
    .get(req.params.reservationId, profile.id) as
    | {
        id: string;
        campaign_id: string;
        status: string;
        ugc_draft_status?: string;
        channel_type: string;
        creative_json?: string;
      }
    | undefined;

  if (!reservation || reservation.status !== 'accepted') {
    res.status(400).json({ error: 'La réservation doit être acceptée avant déclaration de diffusion.' });
    return;
  }

  if (reservation.channel_type === 'tiktok' && reservation.creative_json) {
    try {
      const creative = JSON.parse(reservation.creative_json) as CreativeData;
      if (creative.tiktokUgcRequirePreApproval && reservation.ugc_draft_status !== 'approved') {
        const msg =
          reservation.ugc_draft_status === 'submitted'
            ? 'Votre brouillon vidéo est en attente de validation par l’annonceur (auto-validé automatiquement sous 24h).'
            : reservation.ugc_draft_status === 'revision_requested'
            ? 'L’annonceur a demandé une retouche sur votre brouillon vidéo avant publication publique.'
            : 'Cette campagne demande le dépôt et la validation d’un brouillon vidéo avant publication sur TikTok.';
        res.status(400).json({ error: msg });
        return;
      }
    } catch {
      // ignore invalid JSON
    }
  }

  const now = new Date().toISOString();
  db.prepare(`
    UPDATE reservations
    SET status = 'published_declared', published_declared_at = ?, proof_note = ?, updated_at = ?
    WHERE id = ?
  `).run(now, String(proofNote || 'Diffusion confirmée manuellement via partage natif').slice(0, 400), now, reservation.id);

  computePublisherTrustScore(profile.id);
  try {
    recordWeeklyActivityStreak(req.user!.id);
    rewardReferralIfQualified(req.user!.id);
  } catch (err) {
    console.warn('[publishers] streak/referral update failed:', err);
  }

  schedulePostgresTablesSync(
    ['reservations', 'publisher_profiles', 'reputation_history', 'community_profiles', 'referrals'],
    150
  );

  res.json({
    status: 'published_declared',
    publishedDeclaredAt: now,
    hybridImpactNote: 'Déclaration horodatée enregistrée. Les clics, leads et conversions sont mesurés objectivement par Tracking WhatsAds.',
  });
});

// Report observed campaign views (e.g. WhatsApp Status view count + Cloudflare R2 screenshot proof)
publishersRouter.post('/reservations/:reservationId/report-views', authenticateSession, requireRoles('publisher'), async (req: AuthRequest, res) => {
  await ensureOperationalTablesFreshFromSupabase('res_views', ['reservations', 'campaigns'], 5_000);
  const { reportedViews, viewsProofUrl, proofNote, publicVideoUrl } = req.body ?? {};
  const count = Math.round(Number(reportedViews));
  if (!Number.isFinite(count) || count <= 0 || count > 50_000_000) {
    res.status(400).json({ error: 'Veuillez saisir un nombre de vues valide (supérieur à 0).' });
    return;
  }

  const safeProofUrl = viewsProofUrl ? String(viewsProofUrl).trim() : null;
  if (safeProofUrl && !/^(\/api\/|https?:\/\/)/i.test(safeProofUrl)) {
    res.status(400).json({ error: 'URL de capture justificative invalide.' });
    return;
  }

  const safeVideoUrl = publicVideoUrl ? String(publicVideoUrl).trim() : null;
  if (safeVideoUrl && !/^https?:\/\//i.test(safeVideoUrl)) {
    res.status(400).json({ error: 'Le lien public de la vidéo doit commencer par https:// ou http://.' });
    return;
  }

  const combinedNote = safeVideoUrl
    ? `${proofNote ? `${String(proofNote).trim()} · ` : ''}Vidéo publique : ${safeVideoUrl}`
    : proofNote
    ? String(proofNote).trim()
    : null;

  const db = getDb();
  const profile = db.prepare('SELECT id, public_name FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as
    | { id: string; public_name: string }
    | undefined;
  if (!profile) {
    res.status(404).json({ error: 'Profil éditeur introuvable.' });
    return;
  }

  const reservation = db
    .prepare(`
      SELECT r.id, r.campaign_id, r.status, c.title as campaign_title, c.advertiser_user_id, c.status as campaign_status
      FROM reservations r
      JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.id = ? AND r.publisher_id = ?
    `)
    .get(req.params.reservationId, profile.id) as
    | {
        id: string;
        campaign_id: string;
        status: string;
        campaign_title: string;
        advertiser_user_id: string;
        campaign_status: string;
      }
    | undefined;

  if (!reservation || !['accepted', 'published_declared', 'completed'].includes(reservation.status)) {
    res.status(400).json({ error: 'La campagne doit être acceptée ou diffusée pour déclarer les vues obtenues.' });
    return;
  }
  if (['cancelled', 'draft'].includes(reservation.campaign_status)) {
    res.status(409).json({ error: 'Cette campagne est définitivement arrêtée : le dépôt de vues est clôturé.' });
    return;
  }

  const now = new Date().toISOString();
  const nextStatus = reservation.status === 'accepted' ? 'published_declared' : reservation.status;
  db.prepare(`
    UPDATE reservations
    SET status = ?,
        published_declared_at = COALESCE(published_declared_at, ?),
        reported_views = ?,
        views_proof_url = COALESCE(?, views_proof_url),
        views_reported_at = ?,
        views_verification_status = 'reported',
        proof_note = COALESCE(?, proof_note),
        updated_at = ?
    WHERE id = ?
  `).run(
    nextStatus,
    now,
    count,
    safeProofUrl,
    now,
    combinedNote ? combinedNote.slice(0, 400) : null,
    now,
    reservation.id
  );

  sendNotification({
    userId: reservation.advertiser_user_id,
    title: 'Vues déclarées sur votre campagne',
    body: `${profile.public_name} a déclaré ${count.toLocaleString('fr-FR')} vues sur « ${reservation.campaign_title} »${safeProofUrl ? ' avec capture justificative' : ''}.`,
    channel: 'in_app',
  });

  schedulePostgresTablesSync(['reservations', 'notifications'], 150);

  res.json({
    updated: true,
    reportedViews: count,
    viewsProofUrl: safeProofUrl,
    viewsVerificationStatus: 'reported',
    viewsReportedAt: now,
  });
});

// Toggle 24h auto-renewal on an accepted/published multi-day (>24h) reservation
publishersRouter.post('/reservations/:reservationId/auto-renew', authenticateSession, requireRoles('publisher'), (req: AuthRequest, res) => {
  const { autoRenew } = req.body ?? {};
  const db = getDb();
  const profile = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as { id: string } | undefined;
  if (!profile) {
    res.status(404).json({ error: 'Profil éditeur introuvable.' });
    return;
  }
  const row = db
    .prepare(`
      SELECT r.id, r.status, COALESCE(c.duration_days, 1) as duration_days
      FROM reservations r
      JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.id = ? AND r.publisher_id = ?
    `)
    .get(req.params.reservationId, profile.id) as { id: string; status: string; duration_days: number } | undefined;
  if (!row) {
    res.status(404).json({ error: 'Réservation introuvable.' });
    return;
  }
  if (Number(row.duration_days || 1) <= 1) {
    res.status(400).json({ error: 'Le renouvellement automatique 24h est disponible uniquement pour les campagnes de plus de 24h.' });
    return;
  }
  const now = new Date().toISOString();
  const enabled = Boolean(autoRenew);
  db.prepare('UPDATE reservations SET auto_renew = ?, last_renewed_at = COALESCE(last_renewed_at, ?), updated_at = ? WHERE id = ?')
    .run(enabled ? 1 : 0, enabled ? now : null, now, row.id);
  schedulePostgresTablesSync(['reservations'], 150);
  res.json({ updated: true, autoRenew: enabled });
});

// Contest Trust Score
publishersRouter.post('/me/contest-score', authenticateSession, requireRoles('publisher'), (req: AuthRequest, res) => {
  const { reason } = req.body ?? {};
  const db = getDb();
  const profile = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(req.user!.id) as { id: string } | undefined;
  if (!profile) {
    res.status(404).json({ error: 'Profil introuvable.' });
    return;
  }
  const latest = db
    .prepare('SELECT id FROM reputation_history WHERE publisher_id = ? ORDER BY computed_at DESC LIMIT 1')
    .get(profile.id) as { id: string } | undefined;
  if (latest) {
    db.prepare('UPDATE reputation_history SET contested = 1, contest_reason = ? WHERE id = ?').run(
      String(reason || 'Demande de révision du score'),
      latest.id
    );
    schedulePostgresTablesSync(['reputation_history'], 150);
  }
  res.json({ contested: true });
});

// Update Publisher Public Showcase Slug & Visibility
publishersRouter.put('/me/showcase', authenticateSession, requireRoles('publisher', 'super_admin'), (req: AuthRequest, res) => {
  const db = getDb();
  const profile = db
    .prepare('SELECT id, public_name, public_slug FROM publisher_profiles WHERE user_id = ?')
    .get(req.user!.id) as { id: string; public_name: string; public_slug: string | null } | undefined;
  if (!profile) {
    res.status(404).json({ error: 'Profil éditeur introuvable.' });
    return;
  }

  const enabled = req.body?.publicShowcaseEnabled !== undefined ? Boolean(req.body.publicShowcaseEnabled) : true;
  let nextSlug = profile.public_slug || ensurePublisherPublicSlug(profile.id);
  if (typeof req.body?.publicSlug === 'string' && req.body.publicSlug.trim().length >= 3) {
    const cleaned = slugifyText(req.body.publicSlug.trim());
    if (cleaned.length >= 3) {
      const taken = db
        .prepare('SELECT id FROM publisher_profiles WHERE public_slug = ? AND id != ?')
        .get(cleaned, profile.id);
      if (taken) {
        res.status(409).json({ error: 'Ce lien personnalisé est déjà utilisé par un autre créateur.' });
        return;
      }
      nextSlug = cleaned;
    }
  }

  const now = new Date().toISOString();
  db.prepare('UPDATE publisher_profiles SET public_slug = ?, public_showcase_enabled = ?, updated_at = ? WHERE id = ?').run(
    nextSlug,
    enabled ? 1 : 0,
    now,
    profile.id
  );

  invalidateDynamicConfigCache(['publisher_profiles']);
  schedulePostgresTablesSync(['publisher_profiles'], 150);

  res.json({
    updated: true,
    publicSlug: nextSlug,
    publicShowcaseEnabled: enabled,
  });
});
