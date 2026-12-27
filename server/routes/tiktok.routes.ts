import { Router } from 'express';
import { safeInlineJson } from '../utils/safeHtml.ts';
import { getDb } from '../db/client.ts';
import { deleteRemotePostgresRow, schedulePostgresTablesSync } from '../db/sync.service.ts';
import { ensureDynamicConfigFreshFromSupabase, ensureOperationalTablesFreshFromSupabase } from '../db/supabaseCache.service.ts';
import { authenticateSession, requireRoles, ADMIN_ROLES, type AuthRequest } from '../modules/identity/auth.middleware.ts';
import {
  buildTikTokAuthorizeUrl,
  DEFAULT_TIKTOK_SCOPES,
  exchangeTikTokAuthCode,
  fetchTikTokUserInfo,
  getTikTokAppCredentials,
} from '../modules/tiktok/tiktok.api.ts';
import { verifyTikTokOAuthState } from '../modules/tiktok/tiktok.crypto.ts';
import {
  associateTikTokVideo,
  listConnectedTikTokVideos,
  listScopedTikTokAccounts,
  recordTikTokAttributionEvent,
  recordTikTokSnapshotAndEvaluate,
  revokeConnectedTikTokAccount,
  saveConnectedTikTokAccount,
  submitTikTokLiveProofCapture,
  syncConnectedTikTokProfile,
} from '../modules/tiktok/tiktok.proof.service.ts';
import { verifyPostbackSignature } from '../modules/tracking/tracking.service.ts';

export const tiktokRouter = Router();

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

// 1. OAuth Status & Scoped Connected Accounts (strictly owner-scoped)
tiktokRouter.get('/oauth/status', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'tiktok_accounts',
      ['tiktok_connected_accounts', 'agency_clients'],
      15_000
    );
    const creds = getTikTokAppCredentials();
    const clientId = req.query.clientId ? String(req.query.clientId) : undefined;
    const accounts = listScopedTikTokAccounts(req.user!.id, req.user!.role, clientId);
    res.json({
      configured: creds.configured,
      callbackUrl: creds.callbackUrl,
      defaultScopes: DEFAULT_TIKTOK_SCOPES,
      accounts,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur statut OAuth TikTok.' });
  }
});

// 2. Build Official TikTok Login Kit Authorization URL
tiktokRouter.get('/oauth/url', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const authorizedClientId = req.query.clientId ? String(req.query.clientId).trim() : null;
    if (authorizedClientId && req.user!.role === 'agency') {
      await ensureOperationalTablesFreshFromSupabase('tiktok_oauth_clients', ['agency_clients'], 15_000);
      const db = getDb();
      const ownsClient = db
        .prepare('SELECT id FROM agency_clients WHERE id = ? AND owner_user_id = ?')
        .get(authorizedClientId, req.user!.id);
      if (!ownsClient) {
        res.status(403).json({ error: 'Client agence introuvable ou non autorisé.' });
        return;
      }
    }

    const scopesRaw = typeof req.query.scopes === 'string' ? req.query.scopes.split(',').map((s) => s.trim()).filter(Boolean) : undefined;
    const result = buildTikTokAuthorizeUrl({
      statePayload: {
        userId: req.user!.id,
        role: req.user!.role,
        authorizedClientId,
      },
      scopes: scopesRaw,
    });

    if (!result.configured) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur URL OAuth TikTok.' });
  }
});

// 3. Official TikTok OAuth Callback (handles both /callback and /callback/)
tiktokRouter.get(['/oauth/callback', '/oauth/callback/'], async (req, res) => {
  const sendPopupError = (message: string) => {
    const safeMsg = escapeHtml(message);
    res.status(400).send(`<!doctype html><html><body style="font-family:sans-serif;padding:24px;color:#0f172a;">
      <p style="color:#be123c;font-weight:600;">${safeMsg}</p>
      <script>
        if (window.opener) {
          window.opener.postMessage({ type: 'WHATSADS_TIKTOK_OAUTH_ERROR', error: ${safeInlineJson(message)} }, window.location.origin);
          setTimeout(() => window.close(), 1500);
        }
      </script>
    </body></html>`);
  };

  const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
  if (errorParam) {
    sendPopupError(typeof req.query.error_description === 'string' ? req.query.error_description : 'Autorisation TikTok annulée.');
    return;
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const stateRaw = typeof req.query.state === 'string' ? req.query.state : '';
  const state = verifyTikTokOAuthState(stateRaw);
  if (!code || !state) {
    sendPopupError('Session OAuth TikTok expirée ou invalide.');
    return;
  }

  try {
    await ensureDynamicConfigFreshFromSupabase();
    const tokens = await exchangeTikTokAuthCode(code);
    const profile = await fetchTikTokUserInfo(tokens.access_token, tokens.scope);
    const savedAccount = saveConnectedTikTokAccount({
      userId: state.userId,
      ownerRole: state.role,
      authorizedClientId: state.authorizedClientId || null,
      tokens,
      profile,
    });
    schedulePostgresTablesSync(['tiktok_connected_accounts'], 200);

    const sanitizedAccount = {
      id: savedAccount.id,
      username: savedAccount.username,
      displayName: savedAccount.displayName,
      scopesGranted: savedAccount.scopesGranted,
      followerCount: savedAccount.followerCount,
    };

    res.status(200).send(`<!doctype html><html><body style="font-family:sans-serif;padding:24px;text-align:center;color:#0f172a;">
      <p style="color:#059669;font-weight:600;">Compte TikTok connecté à WhatsAds avec succès.</p>
      <script>
        if (window.opener) {
          window.opener.postMessage({ type: 'WHATSADS_TIKTOK_OAUTH_SUCCESS', account: ${safeInlineJson(sanitizedAccount)} }, window.location.origin);
          setTimeout(() => window.close(), 400);
        }
      </script>
    </body></html>`);
  } catch (err: unknown) {
    sendPopupError(err instanceof Error ? err.message : 'Erreur lors de la connexion TikTok.');
  }
});

// 4. Sync TikTok Profile & Metrics (strict owner check)
tiktokRouter.post('/accounts/:id/refresh', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('tiktok_accounts', ['tiktok_connected_accounts', 'agency_clients'], 10_000);
    const result = await syncConnectedTikTokProfile(
      req.params.id,
      req.user!.id,
      ADMIN_ROLES.includes(req.user!.role)
    );
    schedulePostgresTablesSync(['tiktok_connected_accounts'], 200);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de synchroniser le compte TikTok.' });
  }
});

// 5. List Authorized Account Videos via Display API v2
tiktokRouter.get('/accounts/:id/videos', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase('tiktok_accounts', ['tiktok_connected_accounts', 'agency_clients'], 15_000);
    const result = await listConnectedTikTokVideos(
      req.params.id,
      req.user!.id,
      ADMIN_ROLES.includes(req.user!.role)
    );
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de lire les vidéos TikTok.' });
  }
});

// 6. Revoke & Disconnect TikTok Account
tiktokRouter.delete('/accounts/:id', authenticateSession, async (req: AuthRequest, res) => {
  try {
    const result = await revokeConnectedTikTokAccount(
      req.params.id,
      req.user!.id,
      req.user!.role,
      ADMIN_ROLES.includes(req.user!.role)
    );
    await deleteRemotePostgresRow('tiktok_connected_accounts', req.params.id);
    schedulePostgresTablesSync(['tiktok_connected_accounts'], 200);
    res.json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Impossible de révoquer le compte TikTok.' });
  }
});

// 7. Publisher / Reservation TikTok Proof Workspace (3 strictly separated families)
tiktokRouter.get('/reservations/:reservationId/workspace', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'tiktok_workspace',
      [
        'reservations',
        'campaigns',
        'publisher_profiles',
        'tiktok_video_associations',
        'tiktok_metric_snapshots',
        'worth_proofs',
        'worth_decisions',
        'tracking_events',
        'tracking_links',
        'tiktok_attribution_events',
      ],
      15_000
    );
    const db = getDb();
  const reservation = db
    .prepare(`
      SELECT r.id, r.campaign_id, r.publisher_id, r.reported_views, r.verified_views, r.views_verification_status,
             pp.user_id as publisher_user_id, c.advertiser_user_id, c.channel_type, c.billing_model, c.currency
      FROM reservations r
      JOIN publisher_profiles pp ON pp.id = r.publisher_id
      JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.id = ?
    `)
    .get(req.params.reservationId) as Record<string, unknown> | undefined;

  if (!reservation) {
    res.status(404).json({ error: 'Réservation introuvable.' });
    return;
  }

  const isAdmin = ADMIN_ROLES.includes(req.user!.role);
  const isOwnerPublisher = String(reservation.publisher_user_id) === req.user!.id;
  const isCampaignAdvertiser = String(reservation.advertiser_user_id) === req.user!.id;
  if (!isAdmin && !isOwnerPublisher && !isCampaignAdvertiser) {
    res.status(403).json({ error: 'Accès refusé.' });
    return;
  }

  const associations = db
    .prepare('SELECT * FROM tiktok_video_associations WHERE reservation_id = ? ORDER BY created_at DESC')
    .all(req.params.reservationId) as Array<Record<string, unknown>>;

  const snapshots = db
    .prepare(`
      SELECT s.*, wd.decision_code, wd.proof_level, wd.public_reason
      FROM tiktok_metric_snapshots s
      LEFT JOIN worth_decisions wd ON wd.proof_id = s.proof_id
      WHERE s.reservation_id = ?
      ORDER BY s.captured_at DESC LIMIT 30
    `)
    .all(req.params.reservationId) as Array<Record<string, unknown>>;

  const liveProofs = db
    .prepare(`
      SELECT p.id, p.proof_media_url, p.declared_views_count, p.validated_billable_views,
             p.proof_level, p.decision_code, p.submitted_at, wd.public_reason
      FROM worth_proofs p
      LEFT JOIN worth_decisions wd ON wd.proof_id = p.id
      WHERE p.reservation_id = ? AND p.channel_type = 'tiktok' AND p.capture_type = 'SCREENSHOT_PRIMARY'
      ORDER BY p.submitted_at DESC LIMIT 20
    `)
    .all(req.params.reservationId);

  const trackingTotals = db
    .prepare(`
      SELECT
        SUM(CASE WHEN te.status = 'validated' AND te.event_type = 'click' THEN 1 ELSE 0 END) as clicks,
        SUM(CASE WHEN te.status = 'validated' AND te.event_type = 'lead' THEN 1 ELSE 0 END) as leads,
        SUM(CASE WHEN te.status = 'validated' AND te.event_type = 'conversion' THEN 1 ELSE 0 END) as conversions
      FROM tracking_events te
      LEFT JOIN tracking_links tl ON tl.id = te.tracking_link_id
      WHERE tl.reservation_id = ? OR (te.campaign_id = ? AND te.publisher_id = ?)
    `)
    .get(req.params.reservationId, String(reservation.campaign_id), String(reservation.publisher_id)) as {
    clicks: number;
    leads: number;
    conversions: number;
  };

  const attributionEvents = db
    .prepare('SELECT * FROM tiktok_attribution_events WHERE reservation_id = ? ORDER BY created_at DESC LIMIT 25')
    .all(req.params.reservationId);

  res.json({
    reservation: {
      id: reservation.id,
      campaignId: reservation.campaign_id,
      billingModel: reservation.billing_model,
      currency: reservation.currency,
      reportedViews: Number(reservation.reported_views || 0),
      verifiedViews: Number(reservation.verified_views || 0),
      verificationStatus: reservation.views_verification_status,
    },
    associations,
    separatedFamilies: {
      tiktokApiData: {
        snapshots,
        latestSnapshot: snapshots[0] || null,
      },
      complementaryProofs: {
        marks: associations.map((a) => ({
          associationId: a.id,
          tiktokVideoId: a.tiktok_video_id,
          markCode: a.mark_code,
          sourceSha256: a.source_sha256,
        })),
        liveScreenshots: liveProofs,
      },
      whatsadsAttribution: {
        clicks: Number(trackingTotals?.clicks || 0),
        leads: Number(trackingTotals?.leads || 0),
        conversions: Number(trackingTotals?.conversions || 0),
        attributionEvents,
      },
    },
  });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur workspace TikTok.' });
  }
});

// 8. Associate TikTok Video + WhatsAds TikTok Mark to Reservation
tiktokRouter.post('/associations', authenticateSession, requireRoles('publisher', ...ADMIN_ROLES), (req: AuthRequest, res) => {
  try {
    const b = req.body ?? {};
    const saved = associateTikTokVideo({
      callerUserId: req.user!.id,
      callerRole: req.user!.role,
      reservationId: String(b.reservationId || ''),
      connectedAccountId: b.connectedAccountId ? String(b.connectedAccountId) : null,
      tiktokVideoId: b.tiktokVideoId ? String(b.tiktokVideoId) : undefined,
      videoUrl: b.videoUrl ? String(b.videoUrl) : undefined,
      coverImageUrl: b.coverImageUrl ? String(b.coverImageUrl) : null,
      title: b.title ? String(b.title) : null,
    });
    schedulePostgresTablesSync(['tiktok_video_associations', 'worth_audit_logs'], 200);
    res.status(201).json({ association: saved });
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur association vidéo TikTok.' });
  }
});

// 9. Record & Evaluate TikTok Video Metric Snapshot (via API v2 or structured snapshot)
tiktokRouter.post('/associations/:id/snapshot', authenticateSession, requireRoles('publisher', ...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const b = req.body ?? {};
    const result = await recordTikTokSnapshotAndEvaluate({
      associationId: req.params.id,
      callerUserId: req.user!.id,
      callerRole: req.user!.role,
      snapshotWindow: b.snapshotWindow ? String(b.snapshotWindow) : 'T+6h',
      manualCounts: {
        viewCount: b.viewCount !== undefined ? Number(b.viewCount) : undefined,
        likeCount: b.likeCount !== undefined ? Number(b.likeCount) : undefined,
        commentCount: b.commentCount !== undefined ? Number(b.commentCount) : undefined,
        shareCount: b.shareCount !== undefined ? Number(b.shareCount) : undefined,
        followerCount: b.followerCount !== undefined ? Number(b.followerCount) : undefined,
      },
    });
    schedulePostgresTablesSync(
      [
        'tiktok_metric_snapshots',
        'tiktok_video_associations',
        'tiktok_fraud_signals',
        'worth_proofs',
        'worth_proof_analysis',
        'worth_evidence_scores',
        'worth_decisions',
        'worth_cases',
        'worth_audit_logs',
        'reservations',
        'campaigns',
        'wallets',
        'ledger_transactions',
        'ledger_entries',
      ],
      200
    );
    res.status(201).json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur relevé TikTok.' });
  }
});

// 10. Submit Consented WhatsAds TikTok Live Proof Capture (stored in Cloudflare R2)
tiktokRouter.post('/associations/:id/live-proof', authenticateSession, requireRoles('publisher', ...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const b = req.body ?? {};
    if (!b.imageBase64 || typeof b.imageBase64 !== 'string') {
      res.status(400).json({ error: 'Capture image requise.' });
      return;
    }
    const result = await submitTikTokLiveProofCapture({
      callerUserId: req.user!.id,
      associationId: req.params.id,
      declaredViewsCount: Number(b.declaredViewsCount || 0),
      imageBase64: b.imageBase64,
      fileName: b.fileName ? String(b.fileName) : undefined,
      mimeType: b.mimeType ? String(b.mimeType) : 'image/png',
      challengeCode: b.challengeCode ? String(b.challengeCode) : null,
      ipAddress: req.ip,
    });
    schedulePostgresTablesSync(
      [
        'media_assets',
        'worth_proofs',
        'worth_proof_analysis',
        'worth_evidence_scores',
        'worth_decisions',
        'worth_cases',
        'worth_audit_logs',
        'tiktok_fraud_signals',
        'reservations',
        'campaigns',
        'wallets',
        'ledger_transactions',
        'ledger_entries',
      ],
      200
    );
    res.status(201).json(result);
  } catch (err: unknown) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Erreur preuve live TikTok.' });
  }
});

// 11. Advertiser / Agency Campaign TikTok 3-Family Synthesis (strictly owner-scoped, never exposes unrelated creators)
tiktokRouter.get('/campaigns/:id/summary', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureOperationalTablesFreshFromSupabase(
      'tiktok_summary',
      [
        'campaigns',
        'tiktok_video_associations',
        'publisher_profiles',
        'tiktok_metric_snapshots',
        'worth_proofs',
        'tracking_events',
        'tiktok_attribution_events',
      ],
      15_000
    );
    const db = getDb();
  const camp = db
    .prepare('SELECT id, advertiser_user_id, title, channel_type, billing_model, currency FROM campaigns WHERE id = ?')
    .get(req.params.id) as Record<string, unknown> | undefined;

  if (!camp) {
    res.status(404).json({ error: 'Campagne introuvable.' });
    return;
  }
  const isAdmin = ADMIN_ROLES.includes(req.user!.role);
  if (!isAdmin && String(camp.advertiser_user_id) !== req.user!.id) {
    res.status(403).json({ error: 'Accès refusé à la synthèse TikTok de cette campagne.' });
    return;
  }

  const associations = db
    .prepare(`
      SELECT a.id, a.tiktok_video_id, a.video_url, a.cover_image_url, a.title, a.mark_code, a.created_at,
             pp.public_name as publisher_name
      FROM tiktok_video_associations a
      JOIN publisher_profiles pp ON pp.id = a.publisher_id
      WHERE a.campaign_id = ?
      ORDER BY a.created_at DESC
    `)
    .all(req.params.id);

  const apiAggregate = db
    .prepare(`
      SELECT
        COALESCE(SUM(latest_views), 0) as total_reported_views,
        COALESCE(SUM(latest_likes), 0) as total_likes,
        COALESCE(SUM(latest_comments), 0) as total_comments,
        COALESCE(SUM(latest_shares), 0) as total_shares,
        COALESCE(SUM(total_billable), 0) as total_billable_views
      FROM (
        SELECT
          association_id,
          MAX(view_count) as latest_views,
          MAX(like_count) as latest_likes,
          MAX(comment_count) as latest_comments,
          MAX(share_count) as latest_shares,
          SUM(billable_delta_views) as total_billable
        FROM tiktok_metric_snapshots
        WHERE campaign_id = ?
        GROUP BY association_id
      ) sub
    `)
    .get(req.params.id) as Record<string, number>;

  const liveProofsCount = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM worth_proofs WHERE campaign_id = ? AND channel_type = 'tiktok' AND capture_type = 'SCREENSHOT_PRIMARY'")
      .get(req.params.id) as { cnt: number }
  ).cnt;

  const attribution = db
    .prepare(`
      SELECT
        SUM(CASE WHEN status = 'validated' AND event_type = 'click' THEN 1 ELSE 0 END) as clicks,
        SUM(CASE WHEN status = 'validated' AND event_type = 'lead' THEN 1 ELSE 0 END) as leads,
        SUM(CASE WHEN status = 'validated' AND event_type = 'conversion' THEN 1 ELSE 0 END) as conversions
      FROM tracking_events
      WHERE campaign_id = ?
    `)
    .get(req.params.id) as { clicks: number; leads: number; conversions: number };

  const reversalsCount = (
    db
      .prepare("SELECT COUNT(*) as cnt FROM tiktok_attribution_events WHERE campaign_id = ? AND event_type IN ('refund', 'cancelled')")
      .get(req.params.id) as { cnt: number }
  ).cnt;

  res.json({
    campaignId: camp.id,
    channelType: camp.channel_type,
    billingModel: camp.billing_model,
    currency: camp.currency,
    apiData: {
      totalReportedViews: Number(apiAggregate?.total_reported_views || 0),
      totalLikes: Number(apiAggregate?.total_likes || 0),
      totalComments: Number(apiAggregate?.total_comments || 0),
      totalShares: Number(apiAggregate?.total_shares || 0),
      totalBillableViews: Number(apiAggregate?.total_billable_views || 0),
      note: 'Vues TikTok rapportées via snapshots API/déclarés : ne constitue pas une certification d’audience humaine unique.',
      associations,
    },
    complementaryProofs: {
      associatedVideosCount: associations.length,
      liveScreenshotsCount: Number(liveProofsCount || 0),
    },
    whatsadsAttribution: {
      clicks: Number(attribution?.clicks || 0),
      leads: Number(attribution?.leads || 0),
      conversions: Number(attribution?.conversions || 0),
      reversalsCount: Number(reversalsCount || 0),
    },
  });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur synthèse TikTok.' });
  }
});

// 12. Record TikTok Attribution Event / Reversal (signed postback or authenticated advertiser/admin)
tiktokRouter.post('/attribution/event', (req, res) => {
  const b = req.body ?? {};
  const sig = req.header('x-whatsads-signature') || req.header('x-worth-signature');
  const rawPayload = JSON.stringify(b);
  const sigValid = verifyPostbackSignature(rawPayload, sig);

  if (!sigValid) {
    res.status(401).json({ error: 'Signature HMAC postback requise pour événement TikTok Attribution externe.' });
    return;
  }

  const campaignId = String(b.campaignId || '').trim();
  const eventType = String(b.eventType || 'conversion').toLowerCase();
  if (!campaignId || !['click', 'lead', 'conversion', 'refund', 'cancelled'].includes(eventType)) {
    res.status(400).json({ error: 'Paramètres événement TikTok Attribution invalides.' });
    return;
  }

  const result = recordTikTokAttributionEvent({
    campaignId,
    reservationId: b.reservationId ? String(b.reservationId) : null,
    publisherId: b.publisherId ? String(b.publisherId) : null,
    associationId: b.associationId ? String(b.associationId) : null,
    eventType: eventType as 'click' | 'lead' | 'conversion' | 'refund' | 'cancelled',
    externalRef: b.externalRef ? String(b.externalRef) : null,
    amountMinor: b.amountMinor !== undefined ? Number(b.amountMinor) : 0,
    currency: b.currency ? String(b.currency) : 'XOF',
    postbackVerified: true,
    metadata: (b.metadata && typeof b.metadata === 'object' ? b.metadata : {}) as Record<string, unknown>,
  });

  schedulePostgresTablesSync(
    ['tiktok_attribution_events', 'campaigns', 'reservations', 'worth_audit_logs', 'notifications'],
    200
  );
  res.status(201).json({ recorded: true, ...result });
});

tiktokRouter.post('/attribution/reversal', authenticateSession, requireRoles('advertiser', 'agency', ...ADMIN_ROLES), (req: AuthRequest, res) => {
  const db = getDb();
  const b = req.body ?? {};
  const campaignId = String(b.campaignId || '').trim();
  const camp = db.prepare('SELECT id, advertiser_user_id, currency FROM campaigns WHERE id = ?').get(campaignId) as
    | { id: string; advertiser_user_id: string; currency: string }
    | undefined;

  if (!camp || (camp.advertiser_user_id !== req.user!.id && !ADMIN_ROLES.includes(req.user!.role))) {
    res.status(404).json({ error: 'Campagne introuvable ou accès refusé.' });
    return;
  }

  const eventType = b.eventType === 'cancelled' ? 'cancelled' : 'refund';
  const result = recordTikTokAttributionEvent({
    campaignId,
    reservationId: b.reservationId ? String(b.reservationId) : null,
    publisherId: b.publisherId ? String(b.publisherId) : null,
    associationId: b.associationId ? String(b.associationId) : null,
    eventType,
    externalRef: b.externalRef ? String(b.externalRef) : null,
    amountMinor: b.amountMinor !== undefined ? Number(b.amountMinor) : 0,
    currency: camp.currency || 'XOF',
    postbackVerified: true,
    metadata: { reason: b.reason ? String(b.reason).slice(0, 300) : 'Déclaration annulation/remboursement' },
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
  });

  schedulePostgresTablesSync(
    ['tiktok_attribution_events', 'campaigns', 'reservations', 'worth_audit_logs', 'notifications'],
    200
  );
  res.status(201).json({ recorded: true, eventType, ...result });
});
