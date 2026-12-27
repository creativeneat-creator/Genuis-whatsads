import { Router } from 'express';
import { safeInlineJson } from '../utils/safeHtml.ts';
import { randomUUID } from 'node:crypto';
import { getDb, withTransaction } from '../db/client.ts';
import { authenticateSession, requireRoles, ADMIN_ROLES, type AuthRequest } from '../modules/identity/auth.middleware.ts';
import { clawbackPublisherRewardMinor } from '../modules/finance/ledger.service.ts';
import { logWorthAudit } from '../modules/worth/policy.service.ts';
import { sendNotification } from '../modules/notifications/notifications.service.ts';
import { deleteRemotePostgresRow, schedulePostgresTablesSync } from '../db/sync.service.ts';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
  invalidateDynamicConfigCache,
} from '../db/supabaseCache.service.ts';
import { recordForensicIncident } from '../modules/security/forensicDossier.service.ts';
import {
  buildYouTubeAuthorizeUrl,
  DEFAULT_YOUTUBE_PACKS,
  DEFAULT_YOUTUBE_SCOPES,
  exchangeYouTubeAuthCode,
  getYouTubeAdminConfig,
  getYouTubeApiCredentials,
  getYouTubeProtectionRules,
  saveConnectedYouTubeAccount,
  testYouTubeDataApiConnection,
  verifyYouTubeChannelViaApi,
  verifyYouTubeOAuthState,
  verifyYouTubeVideoViaApi,
} from '../modules/youtube/youtubePricing.service.ts';

export const youtubeRouter = Router();

const ALLOWED_YT_ACTIONS = new Set(['views_30s', 'subscribe', 'like', 'comment', 'watch_and_sub']);

function escapeHtml(input: string): string {
  return input.replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

// 1. Publisher submits YouTube Proof-of-Watch (>= minWatchSeconds) or Engagement Action (subscribe/like/comment)
youtubeRouter.post('/reservations/:reservationId/verify-action', authenticateSession, requireRoles('publisher'), async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'youtube_verify_action',
      ['publisher_profiles', 'reservations', 'campaigns'],
      10_000
    );
    const db = getDb();
    const ksYoutube = db
      .prepare("SELECT value FROM system_settings WHERE key = 'killswitch_youtube'")
      .get() as { value: string } | undefined;
    if (ksYoutube?.value === 'true') {
      res.status(503).json({
        error: 'Le canal YouTube est temporairement gelé par l’administration. Vérifications suspendues.',
      });
      return;
    }
    const pub = db
      .prepare('SELECT id, user_id, public_name, trust_score FROM publisher_profiles WHERE user_id = ?')
      .get(req.user!.id) as
      | { id: string; user_id: string; public_name: string; trust_score: number }
      | undefined;

    if (!pub) {
      res.status(404).json({ error: 'Profil éditeur introuvable.' });
      return;
    }

    const reservation = db
      .prepare(`
        SELECT r.id, r.campaign_id, r.publisher_id, r.status, r.allocated_budget_minor,
               c.title as campaign_title, c.channel_type, c.billing_model, c.unit_price_minor, c.currency,
               c.advertiser_user_id, c.creative_json
        FROM reservations r
        JOIN campaigns c ON c.id = r.campaign_id
        WHERE r.id = ? AND r.publisher_id = ?
      `)
      .get(req.params.reservationId, pub.id) as
      | {
          id: string;
          campaign_id: string;
          publisher_id: string;
          status: string;
          allocated_budget_minor: number;
          campaign_title: string;
          channel_type: string;
          billing_model: string;
          unit_price_minor: number;
          currency: string;
          advertiser_user_id: string;
          creative_json: string;
        }
      | undefined;

    if (!reservation) {
      res.status(404).json({ error: 'Réservation introuvable pour cet éditeur.' });
      return;
    }

    if (reservation.channel_type !== 'youtube') {
      res.status(400).json({ error: 'Cette action est réservée aux campagnes du canal YouTube.' });
      return;
    }

    const b = req.body ?? {};
    const actionType = ALLOWED_YT_ACTIONS.has(String(b.actionType || ''))
      ? String(b.actionType)
      : 'views_30s';
    const watchSeconds = Math.max(0, Math.round(Number(b.watchSeconds || 0)));
    const youtubeVideoUrl = b.youtubeVideoUrl ? String(b.youtubeVideoUrl).trim().slice(0, 500) : null;
    const proofId = b.proofId ? String(b.proofId).trim() : null;
    const evidenceNote = b.evidenceNote ? String(b.evidenceNote).trim().slice(0, 500) : null;

    if (youtubeVideoUrl && !/^https?:\/\/(www\.)?(youtube\.com|youtu\.be)\//i.test(youtubeVideoUrl)) {
      res.status(400).json({ error: 'URL vidéo YouTube invalide (utilisez youtube.com ou youtu.be).' });
      return;
    }

    const protectionRules = getYouTubeProtectionRules();

    if ((actionType === 'views_30s' || actionType === 'watch_and_sub') && watchSeconds < protectionRules.minWatchSeconds) {
      res.status(400).json({
        error: `Proof-of-Watch YouTube insuffisant : un minimum de ${protectionRules.minWatchSeconds} secondes de lecture réelle sur la vidéo YouTube est requis (CPV YouTube non lié aux vues Statut WhatsApp).`,
      });
      return;
    }

    let apiVerification: Awaited<ReturnType<typeof verifyYouTubeVideoViaApi>> | null = null;
    if (protectionRules.autoVerifyApi && youtubeVideoUrl) {
      apiVerification = await verifyYouTubeVideoViaApi(youtubeVideoUrl);
      if (apiVerification.checked && !apiVerification.valid && apiVerification.notFound) {
        res.status(400).json({
          error: apiVerification.reason || 'Vidéo YouTube introuvable ou privée via YouTube Data API v3.',
        });
        return;
      }
    }

    const combinedEvidenceNote =
      apiVerification?.checked && apiVerification.valid
        ? [
            evidenceNote,
            `API v3 vérifiée (${apiVerification.videoId}: « ${apiVerification.title || 'OK'} » · ${(apiVerification.viewCount || 0).toLocaleString('fr-FR')} vues)`,
          ]
            .filter(Boolean)
            .join(' · ')
            .slice(0, 500)
        : evidenceNote;

    const now = new Date();
    const nowIso = now.toISOString();
    const lockUntilIso = new Date(now.getTime() + protectionRules.retentionDays * 24 * 3600 * 1000).toISOString();
    const protectionId = randomUUID();
    const ytPricing = getYouTubeAdminConfig(reservation.currency || 'XOF');
    let serverActionRewardMinor = Number(reservation.unit_price_minor || 0);
    if (actionType === 'subscribe') {
      serverActionRewardMinor = ytPricing.subscriberPriceMinor;
    } else if (actionType === 'like') {
      serverActionRewardMinor = ytPricing.likePriceMinor;
    } else if (actionType === 'comment') {
      serverActionRewardMinor = ytPricing.commentPriceMinor;
    } else if (actionType === 'watch_and_sub') {
      serverActionRewardMinor = Math.max(serverActionRewardMinor, Math.round(ytPricing.pricePer1000ViewsMinor / 1000)) + ytPricing.subscriberPriceMinor;
    } else {
      serverActionRewardMinor = Math.max(serverActionRewardMinor, Math.round(ytPricing.pricePer1000ViewsMinor / 1000));
    }
    const maxAllowedBudget = Math.max(0, Number(reservation.allocated_budget_minor || 0));
    const estimatedRewardMinor = Math.max(
      0,
      maxAllowedBudget > 0 ? Math.min(Math.round(serverActionRewardMinor), maxAllowedBudget) : Math.round(serverActionRewardMinor)
    );

    db.prepare(`
      INSERT INTO youtube_action_protections (
        id, campaign_id, reservation_id, publisher_id, user_id, proof_id,
        youtube_video_url, action_type, watch_seconds, reward_minor, currency,
        status, lock_until, clawed_back_minor, penalty_trust_delta, evidence_note,
        verified_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active_hold_30d', ?, 0, 0, ?, ?, ?, ?)
    `).run(
      protectionId,
      reservation.campaign_id,
      reservation.id,
      pub.id,
      pub.user_id,
      proofId,
      youtubeVideoUrl,
      actionType,
      watchSeconds,
      estimatedRewardMinor,
      reservation.currency || 'XOF',
      lockUntilIso,
      combinedEvidenceNote,
      nowIso,
      nowIso,
      nowIso
    );

    logWorthAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'YOUTUBE_ACTION_VERIFIED_30D_LOCK',
      targetType: 'youtube_action_protection',
      targetId: protectionId,
      details: {
        campaignId: reservation.campaign_id,
        reservationId: reservation.id,
        actionType,
        watchSeconds,
        retentionDays: protectionRules.retentionDays,
        lockUntil: lockUntilIso,
        apiVerification: apiVerification?.checked ? apiVerification : undefined,
      },
    });

    schedulePostgresTablesSync(['youtube_action_protections', 'worth_audit_logs'], 200);

    res.status(201).json({
      protectionId,
      status: 'active_hold_30d',
      actionType,
      watchSeconds,
      retentionDays: protectionRules.retentionDays,
      lockUntil: lockUntilIso,
      apiVerification,
      antiCheatNotice: `Verrou anti-désabonnement ${protectionRules.retentionDays} jours actif : tout désabonnement avant l’échéance entraîne une rétrogradation de -${protectionRules.unsubscribePenaltyPts} pts du Score de Confiance WhatsAds et la récupération des gains.`,
      cpvScopeNotice: `CPV YouTube validé exclusivement sur la vidéo YouTube (≥ ${protectionRules.minWatchSeconds}s de lecture), indépendant des vues Statut WhatsApp.`,
    });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur vérification action YouTube.' });
  }
});

// 2. Get YouTube 30-day action protections for a reservation
youtubeRouter.get('/reservations/:reservationId/status', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'youtube_status',
      ['reservations', 'campaigns', 'publisher_profiles', 'youtube_action_protections'],
      15_000
    );
    const db = getDb();
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);

    const resRow = db
      .prepare(`
        SELECT r.id, r.campaign_id, r.publisher_id, c.advertiser_user_id, pp.user_id as publisher_user_id
        FROM reservations r
        JOIN campaigns c ON c.id = r.campaign_id
        JOIN publisher_profiles pp ON pp.id = r.publisher_id
        WHERE r.id = ?
      `)
      .get(req.params.reservationId) as
      | { id: string; campaign_id: string; publisher_id: string; advertiser_user_id: string; publisher_user_id: string }
      | undefined;

    if (!resRow) {
      res.status(404).json({ error: 'Réservation introuvable.' });
      return;
    }

    if (!isAdmin && resRow.publisher_user_id !== req.user!.id && resRow.advertiser_user_id !== req.user!.id) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }

    const protections = db
      .prepare(`
        SELECT id, action_type, watch_seconds, youtube_video_url, reward_minor, currency, status,
               lock_until, clawed_back_minor, penalty_trust_delta, verified_at, checked_at
        FROM youtube_action_protections
        WHERE reservation_id = ?
        ORDER BY created_at DESC
      `)
      .all(resRow.id);

    res.json({ protections });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur statut protections YouTube.' });
  }
});

// 3. Admin / Anti-Cheat Sweep: Report YouTube Unsubscribe (< 30 days) -> Trust Downgrade + Gain Clawback
youtubeRouter.post(
  '/protections/:protectionId/report-unsubscribe',
  authenticateSession,
  requireRoles(...ADMIN_ROLES),
  (req: AuthRequest, res) => {
    try {
      const db = getDb();
      const row = db
        .prepare(`
          SELECT yap.*, c.advertiser_user_id, c.title as campaign_title, pp.trust_score, pp.public_name
          FROM youtube_action_protections yap
          JOIN campaigns c ON c.id = yap.campaign_id
          JOIN publisher_profiles pp ON pp.id = yap.publisher_id
          WHERE yap.id = ?
        `)
        .get(req.params.protectionId) as
        | {
            id: string;
            campaign_id: string;
            reservation_id: string;
            publisher_id: string;
            user_id: string;
            reward_minor: number;
            currency: string;
            status: string;
            lock_until: string;
            advertiser_user_id: string;
            campaign_title: string;
            trust_score: number;
            public_name: string;
          }
        | undefined;

      if (!row) {
        res.status(404).json({ error: 'Protection YouTube introuvable.' });
        return;
      }

      if (row.status === 'clawed_back' || row.status === 'unsubscribed_penalized') {
        res.status(409).json({ error: 'La pénalité et la récupération des gains ont déjà été appliquées sur cette action.' });
        return;
      }

      const protectionRules = getYouTubeProtectionRules();
      const reason = String(
        req.body?.reason ||
          `Désabonnement YouTube détecté avant la fin de la période de rétention obligatoire de ${protectionRules.retentionDays} jours.`
      ).slice(0, 400);

      const trustPenalty = Math.max(
        5,
        Math.min(40, Math.round(Number(req.body?.trustPenalty ?? protectionRules.unsubscribePenaltyPts)))
      );
      const nextTrustScore = Math.max(0, Number(row.trust_score || 50) - trustPenalty);
      const now = new Date().toISOString();

      // Balanced Double-Entry Clawback from publisher wallet
      const clawbackResult = clawbackPublisherRewardMinor({
        protectionId: row.id,
        publisherUserId: row.user_id,
        advertiserUserId: row.advertiser_user_id,
        currency: row.currency || 'XOF',
        amountMinor: Number(row.reward_minor || 0),
        actorUserId: req.user!.id,
        reason: `Anti-Triche YouTube ${protectionRules.retentionDays}j (${row.campaign_title}) : récupération gains suite au désabonnement`,
      });

      const finalStatus = clawbackResult.recoveredMinor > 0 ? 'clawed_back' : 'unsubscribed_penalized';

      withTransaction((database) => {
        database
          .prepare(`
            UPDATE youtube_action_protections
            SET status = ?, clawed_back_minor = ?, penalty_trust_delta = ?, evidence_note = ?,
                checked_at = ?, updated_at = ?
            WHERE id = ?
          `)
          .run(finalStatus, clawbackResult.recoveredMinor, -trustPenalty, reason, now, now, row.id);

        database
          .prepare('UPDATE publisher_profiles SET trust_score = ?, updated_at = ? WHERE id = ?')
          .run(nextTrustScore, now, row.publisher_id);

        database
          .prepare(`
            INSERT INTO reputation_history (id, publisher_id, score, factors_json, contested, computed_at)
            VALUES (?, ?, ?, ?, 0, ?)
          `)
          .run(
            randomUUID(),
            row.publisher_id,
            nextTrustScore,
            JSON.stringify({
              reason: 'YOUTUBE_UNSUBSCRIBE_WITHIN_30_DAYS',
              delta: -trustPenalty,
              protectionId: row.id,
              recoveredMinor: clawbackResult.recoveredMinor,
            }),
            now
          );

        database
          .prepare(`
            INSERT INTO worth_risk_signals (
              id, publisher_id, campaign_id, signal_code, severity, weight, description, evidence_json, created_at
            ) VALUES (?, ?, ?, 'YOUTUBE_UNSUBSCRIBE_30D_BREACH', 'critical', 45, ?, ?, ?)
          `)
          .run(
            randomUUID(),
            row.publisher_id,
            row.campaign_id,
            reason,
            JSON.stringify({ protectionId: row.id, recoveredMinor: clawbackResult.recoveredMinor }),
            now
          );

        database
          .prepare(`
            INSERT INTO fraud_alerts (id, severity, alert_type, campaign_id, user_id, details_json, status, created_at)
            VALUES (?, 'critical', 'YOUTUBE_UNSUBSCRIBE_30D_PENALTY', ?, ?, ?, 'open', ?)
          `)
          .run(
            randomUUID(),
            row.campaign_id,
            row.user_id,
            JSON.stringify({
              protectionId: row.id,
              trustPenalty: -trustPenalty,
              recoveredMinor: clawbackResult.recoveredMinor,
              reason,
            }),
            now
          );
      });

      logWorthAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'YOUTUBE_UNSUBSCRIBE_PENALTY_APPLIED',
        targetType: 'youtube_action_protection',
        targetId: row.id,
        details: {
          publisherId: row.publisher_id,
          trustScoreBefore: row.trust_score,
          trustScoreAfter: nextTrustScore,
          recoveredMinor: clawbackResult.recoveredMinor,
          currency: row.currency,
        },
      });

      recordForensicIncident({
        occurredAt: now,
        userId: row.user_id,
        userRole: 'publisher',
        actorType: 'publisher',
        campaignId: row.campaign_id,
        campaignTitle: row.campaign_title,
        reservationId: row.reservation_id,
        channelType: 'youtube',
        sourceModule: 'youtube_protection_30d',
        incidentCategory: 'unsubscribe_clawback',
        methodCode: 'YOUTUBE_UNSUBSCRIBE_30D',
        severity: 'critical',
        actionTaken: 'clawback_and_trust_penalty',
        cause: `Désabonnement YouTube avant l'échéance de rétention (${protectionRules.retentionDays}j)`,
        reason,
        financialImpactMinor: clawbackResult.recoveredMinor,
        currency: row.currency || 'XOF',
        ipAddress: req.ip,
        userAgent: req.headers['user-agent'] || null,
        requestPath: req.originalUrl,
        httpStatus: 200,
        headers: req.headers,
        rawEvidence: { protectionId: row.id, trustScoreBefore: row.trust_score, trustScoreAfter: nextTrustScore },
      });

      const notifRetentionDays = getYouTubeProtectionRules().retentionDays;
      sendNotification({
        userId: row.user_id,
        title: `Pénalité Anti-Triche YouTube (Désabonnement < ${notifRetentionDays} jours)`,
        body: `Un désabonnement anticipé sur la campagne « ${row.campaign_title} » a entraîné une rétrogradation de -${trustPenalty} pts sur votre Score de Confiance WhatsAds (${nextTrustScore}/100) et la récupération de ${clawbackResult.recoveredMinor} ${row.currency}.`,
        channel: 'in_app',
        linkView: 'publisher',
      });

      schedulePostgresTablesSync(
        [
          'youtube_action_protections',
          'publisher_profiles',
          'reputation_history',
          'worth_risk_signals',
          'fraud_alerts',
          'worth_audit_logs',
          'notifications',
          'wallets',
          'ledger_transactions',
          'ledger_entries',
          'legal_forensic_incidents',
          'legal_user_dossiers',
          'users',
        ],
        200
      );

      res.json({
        penalized: true,
        status: finalStatus,
        trustScoreBefore: row.trust_score,
        trustScoreAfter: nextTrustScore,
        trustPenalty: -trustPenalty,
        recoveredMinor: clawbackResult.recoveredMinor,
        currency: row.currency,
        ledgerTransactionId: clawbackResult.transactionId || null,
      });
    } catch (err: unknown) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur application pénalité YouTube.' });
    }
  }
);

// 4. Admin Overview of YouTube Campaigns, 30-day Locks & Anti-Unsubscribe Penalties
youtubeRouter.get('/admin/overview', authenticateSession, requireRoles(...ADMIN_ROLES), async (_req, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'youtube_admin_overview',
      ['youtube_action_protections', 'campaigns', 'publisher_profiles'],
      15_000
    );
    const db = getDb();
    const protections = db
      .prepare(`
        SELECT yap.*, c.title as campaign_title, c.billing_model, pp.public_name as publisher_name, pp.trust_score
        FROM youtube_action_protections yap
        JOIN campaigns c ON c.id = yap.campaign_id
        JOIN publisher_profiles pp ON pp.id = yap.publisher_id
        ORDER BY yap.created_at DESC
        LIMIT 100
      `)
      .all() as Array<Record<string, unknown>>;

    const stats = db
      .prepare(`
        SELECT
          COUNT(*) as total_actions,
          SUM(CASE WHEN status = 'active_hold_30d' THEN 1 ELSE 0 END) as active_locks,
          SUM(CASE WHEN status IN ('unsubscribed_penalized', 'clawed_back') THEN 1 ELSE 0 END) as penalized_count,
          COALESCE(SUM(clawed_back_minor), 0) as total_clawed_back_minor
        FROM youtube_action_protections
      `)
      .get() as {
      total_actions: number;
      active_locks: number;
      penalized_count: number;
      total_clawed_back_minor: number;
    };

    const youtubeCampaigns = db
      .prepare(`
        SELECT id, title, billing_model, unit_price_minor, currency, budget_total_minor, budget_spent_minor, status, created_at
        FROM campaigns
        WHERE channel_type = 'youtube'
        ORDER BY created_at DESC
        LIMIT 40
      `)
      .all();

    res.json({
      stats: {
        totalActions: Number(stats?.total_actions || 0),
        activeLocks: Number(stats?.active_locks || 0),
        penalizedCount: Number(stats?.penalized_count || 0),
        totalClawedBackMinor: Number(stats?.total_clawed_back_minor || 0),
      },
      protections,
      campaigns: youtubeCampaigns,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur vue admin YouTube.' });
  }
});

// 5. Admin YouTube Configuration (Pricing, Packs, Protection Rules & Data API v3 Status)
youtubeRouter.get('/admin/config', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const currency = typeof req.query.currency === 'string' ? req.query.currency : 'XOF';
    const pricingConfig = getYouTubeAdminConfig(currency);
    const protectionRules = getYouTubeProtectionRules();
    const creds = getYouTubeApiCredentials();

    res.json({
      pricingConfig,
      protectionRules,
      apiStatus: {
        apiConfigured: creds.apiConfigured,
        oauthConfigured: creds.oauthConfigured,
        viaGoogleFallback: creds.viaGoogleFallback,
        callbackUrl: creds.callbackUrl,
      },
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur config admin YouTube.' });
  }
});

// 6. Admin Test YouTube Data API v3 Key
youtubeRouter.post(
  '/admin/test-api',
  authenticateSession,
  requireRoles(...ADMIN_ROLES),
  async (req: AuthRequest, res) => {
    try {
      await ensureDynamicConfigFreshFromSupabase();
      const apiKeyInput = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : undefined;
      const result = await testYouTubeDataApiConnection(apiKeyInput || undefined);
      if (!result.ok) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ ok: false, error: 'Erreur test API YouTube.' });
    }
  }
);

// 7. Admin Reset YouTube Packs to Factory Defaults
youtubeRouter.post(
  '/admin/reset-packs',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin', 'finance_admin'),
  (_req: AuthRequest, res) => {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('youtube_packs_json', ?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
    `).run(JSON.stringify(DEFAULT_YOUTUBE_PACKS), now);
    invalidateDynamicConfigCache(['system_settings']);
    schedulePostgresTablesSync(['system_settings'], 200);
    res.json({ reset: true, packs: DEFAULT_YOUTUBE_PACKS });
  }
);

// 8. YouTube OAuth Status, Connect URL, Callback, Disconnect & Channel Data API v3 Verification
youtubeRouter.get('/oauth/status', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase('youtube_oauth', ['oauth_accounts'], 15_000);
    const creds = getYouTubeApiCredentials();
    const db = getDb();
    const accounts = db
      .prepare(
        `SELECT id, provider_user_id as channel_id, email as channel_label, created_at
         FROM oauth_accounts
         WHERE user_id = ? AND provider = 'youtube'
         ORDER BY created_at DESC`
      )
      .all(req.user!.id);

    res.json({
      configured: creds.oauthConfigured,
      apiConfigured: creds.apiConfigured,
      viaGoogleFallback: creds.viaGoogleFallback,
      callbackUrl: creds.callbackUrl,
      defaultScopes: DEFAULT_YOUTUBE_SCOPES,
      accounts,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur statut OAuth YouTube.' });
  }
});

youtubeRouter.get('/oauth/url', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const result = buildYouTubeAuthorizeUrl({
      userId: req.user!.id,
      role: req.user!.role,
    });
    if (!result.configured) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur URL OAuth YouTube.' });
  }
});

youtubeRouter.get(['/oauth/callback', '/oauth/callback/'], async (req, res) => {
  const sendPopupError = (message: string) => {
    const safeMsg = escapeHtml(message);
    res.status(400).send(`<!doctype html><html><body style="font-family:sans-serif;padding:24px;color:#0f172a;">
      <p style="color:#be123c;font-weight:600;">${safeMsg}</p>
      <script>
        if (window.opener) {
          window.opener.postMessage({ type: 'WHATSADS_YOUTUBE_OAUTH_ERROR', error: ${safeInlineJson(message)} }, window.location.origin);
          setTimeout(() => window.close(), 1500);
        }
      </script>
    </body></html>`);
  };

  const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
  if (errorParam) {
    sendPopupError(
      typeof req.query.error_description === 'string' ? req.query.error_description : 'Autorisation YouTube annulée.'
    );
    return;
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const stateRaw = typeof req.query.state === 'string' ? req.query.state : '';
  const state = verifyYouTubeOAuthState(stateRaw);
  if (!code || !state) {
    sendPopupError('Session OAuth YouTube expirée ou invalide.');
    return;
  }

  try {
    await ensureDynamicConfigFreshFromSupabase();
    const exchanged = await exchangeYouTubeAuthCode(code);
    const label = exchanged.customUrl
      ? `${exchanged.channelTitle} (${exchanged.customUrl})`
      : exchanged.channelTitle;
    const saved = saveConnectedYouTubeAccount({
      userId: state.userId,
      channelId: exchanged.channelId,
      channelLabel: label,
    });
    schedulePostgresTablesSync(['oauth_accounts'], 200);

    res.status(200).send(`<!doctype html><html><body style="font-family:sans-serif;padding:24px;text-align:center;color:#0f172a;">
      <p style="color:#059669;font-weight:600;">Chaîne YouTube connectée à WhatsAds avec succès.</p>
      <script>
        if (window.opener) {
          window.opener.postMessage({ type: 'WHATSADS_YOUTUBE_OAUTH_SUCCESS', account: ${safeInlineJson({
            id: saved.id,
            channelId: saved.channelId,
            channelLabel: saved.channelLabel,
            subscriberCount: exchanged.subscriberCount,
          })} }, window.location.origin);
          setTimeout(() => window.close(), 400);
        }
      </script>
    </body></html>`);
  } catch (err: unknown) {
    sendPopupError(err instanceof Error ? err.message : 'Erreur lors de la connexion YouTube.');
  }
});

youtubeRouter.delete('/accounts/:id', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const db = getDb();
    const existing = db
      .prepare("SELECT id, user_id FROM oauth_accounts WHERE id = ? AND provider = 'youtube'")
      .get(req.params.id) as { id: string; user_id: string } | undefined;

    if (!existing) {
      res.status(404).json({ error: 'Compte YouTube introuvable.' });
      return;
    }
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    if (existing.user_id !== req.user!.id && !isAdmin) {
      res.status(403).json({ error: 'Accès refusé.' });
      return;
    }

    db.prepare('DELETE FROM oauth_accounts WHERE id = ?').run(existing.id);
    await deleteRemotePostgresRow('oauth_accounts', existing.id);
    res.json({ disconnected: true, id: existing.id });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur déconnexion YouTube.' });
  }
});

youtubeRouter.post(
  '/verify-channel',
  authenticateSession,
  requireRoles('publisher', ...ADMIN_ROLES),
  async (req: AuthRequest, res) => {
    const channelInput = typeof req.body?.channel === 'string' ? req.body.channel : '';
    try {
      await ensureDynamicConfigFreshFromSupabase();
      const result = await verifyYouTubeChannelViaApi(channelInput);
      if (!result.verified) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ verified: false, error: err instanceof Error ? err.message : 'Erreur vérification YouTube.' });
    }
  }
);


