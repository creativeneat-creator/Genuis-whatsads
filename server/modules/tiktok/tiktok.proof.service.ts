import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { getDb, withTransaction } from '../../db/client.ts';
import { logWorthAudit } from '../worth/policy.service.ts';
import { submitAndEvaluateWorthProof } from '../worth/evidenceEngine.service.ts';
import {
  getCampaignEscrowBreakdown,
  holdWorthReservationGains,
  settleWorthDocumentedViews,
} from '../finance/ledger.service.ts';
import { sendNotification } from '../notifications/notifications.service.ts';
import { uploadBufferToCloudflareR2, isAllowedMediaMime } from '../media/cloudflare.service.ts';
import { compressImageBuffer } from '../media/mediaOptimizer.service.ts';
import {
  checkAndAutoCloseCampaignIfGoalReached,
  getCampaignCollectiveGoalState,
  reconcileStoppedCampaignEscrow,
} from '../campaigns/collectiveGoal.service.ts';
import { recordForensicIncident } from '../security/forensicDossier.service.ts';
import { decryptTikTokToken, encryptTikTokToken, isSafeHttpUrl } from './tiktok.crypto.ts';
import {
  fetchTikTokUserInfo,
  fetchTikTokVideoList,
  queryTikTokVideosByIds,
  refreshTikTokAccessToken,
  revokeTikTokToken,
  type TikTokTokenResponse,
  type TikTokUserProfile,
} from './tiktok.api.ts';

export interface ScopedTikTokAccountDTO {
  id: string;
  userId: string;
  ownerRole: string;
  authorizedClientId: string | null;
  authorizedClientName: string | null;
  tiktokOpenId: string;
  username: string | null;
  displayName: string | null;
  avatarUrl: string | null;
  scopesGranted: string[];
  followerCount: number;
  followingCount: number;
  likesCount: number;
  videoCount: number;
  tokenExpiresAt: string;
  status: string;
  lastSyncedAt: string | null;
  createdAt: string;
}

export function extractTikTokVideoId(input: string): string {
  const clean = input.trim();
  const match = clean.match(/\/video\/(\d+)/i) || clean.match(/^(\d{10,25})$/);
  if (match && match[1]) return match[1];
  const hashSlug = createHash('sha256').update(clean).digest('hex').slice(0, 16);
  return `tt_${hashSlug}`;
}

export function saveConnectedTikTokAccount(params: {
  userId: string;
  ownerRole: string;
  authorizedClientId?: string | null;
  tokens: TikTokTokenResponse;
  profile: TikTokUserProfile;
}): ScopedTikTokAccountDTO {
  const db = getDb();
  const now = new Date().toISOString();

  let verifiedClientId: string | null = null;
  if (params.authorizedClientId && (params.ownerRole === 'agency' || params.ownerRole === 'super_admin')) {
    const clientRow = db
      .prepare('SELECT id, owner_user_id FROM agency_clients WHERE id = ?')
      .get(params.authorizedClientId) as { id: string; owner_user_id: string } | undefined;
    if (clientRow && (clientRow.owner_user_id === params.userId || params.ownerRole === 'super_admin')) {
      verifiedClientId = clientRow.id;
    }
  }

  const openId = params.profile.open_id || params.tokens.open_id;
  const expiresAt = new Date(Date.now() + Math.max(60, params.tokens.expires_in) * 1000).toISOString();
  const refreshExpiresAt = new Date(Date.now() + Math.max(3600, params.tokens.refresh_expires_in) * 1000).toISOString();
  const accessEnc = encryptTikTokToken(params.tokens.access_token);
  const refreshEnc = params.tokens.refresh_token ? encryptTikTokToken(params.tokens.refresh_token) : null;
  const id = randomUUID();

  db.prepare(`
    INSERT INTO tiktok_connected_accounts (
      id, user_id, owner_role, authorized_client_id, tiktok_open_id, tiktok_union_id,
      username, display_name, avatar_url, scopes_granted,
      follower_count, following_count, likes_count, video_count,
      access_token_enc, refresh_token_enc, token_expires_at, refresh_expires_at,
      status, last_synced_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)
    ON CONFLICT(user_id, tiktok_open_id, owner_role) DO UPDATE SET
      authorized_client_id = COALESCE(excluded.authorized_client_id, tiktok_connected_accounts.authorized_client_id),
      tiktok_union_id = COALESCE(excluded.tiktok_union_id, tiktok_connected_accounts.tiktok_union_id),
      username = COALESCE(excluded.username, tiktok_connected_accounts.username),
      display_name = COALESCE(excluded.display_name, tiktok_connected_accounts.display_name),
      avatar_url = COALESCE(excluded.avatar_url, tiktok_connected_accounts.avatar_url),
      scopes_granted = excluded.scopes_granted,
      follower_count = excluded.follower_count,
      following_count = excluded.following_count,
      likes_count = excluded.likes_count,
      video_count = excluded.video_count,
      access_token_enc = excluded.access_token_enc,
      refresh_token_enc = COALESCE(excluded.refresh_token_enc, tiktok_connected_accounts.refresh_token_enc),
      token_expires_at = excluded.token_expires_at,
      refresh_expires_at = excluded.refresh_expires_at,
      status = 'active',
      last_synced_at = excluded.last_synced_at,
      updated_at = excluded.updated_at
  `).run(
    id,
    params.userId,
    params.ownerRole,
    verifiedClientId,
    openId,
    params.profile.union_id || null,
    params.profile.username || null,
    params.profile.display_name || null,
    params.profile.avatar_url || null,
    params.tokens.scope || '',
    Number(params.profile.follower_count || 0),
    Number(params.profile.following_count || 0),
    Number(params.profile.likes_count || 0),
    Number(params.profile.video_count || 0),
    accessEnc,
    refreshEnc,
    expiresAt,
    refreshExpiresAt,
    now,
    now,
    now
  );

  // Sync publisher_channels table when a creator connects TikTok so marketplace reach reflects real follower_count
  if (params.ownerRole === 'publisher') {
    const pub = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(params.userId) as { id: string } | undefined;
    if (pub) {
      const ch = db
        .prepare("SELECT id FROM publisher_channels WHERE publisher_id = ? AND channel_type = 'tiktok' LIMIT 1")
        .get(pub.id) as { id: string } | undefined;
      const handle = params.profile.username ? `@${params.profile.username.replace(/^@/, '')}` : params.profile.display_name || openId;
      const followers = Math.max(0, Number(params.profile.follower_count || 0));
      if (ch) {
        db.prepare(
          'UPDATE publisher_channels SET handle_or_name = ?, declared_reach = CASE WHEN ? > 0 THEN ? ELSE declared_reach END, metadata_json = ?, active = 1 WHERE id = ?'
        ).run(handle, followers, followers, JSON.stringify({ tiktokHandle: handle, tiktokOpenId: openId }), ch.id);
      } else {
        db.prepare(
          "INSERT INTO publisher_channels (id, publisher_id, channel_type, handle_or_name, declared_reach, reach_source, metadata_json, active, created_at) VALUES (?, ?, 'tiktok', ?, ?, 'TIKTOK_OAUTH_API', ?, 1, ?)"
        ).run(randomUUID(), pub.id, handle, followers, JSON.stringify({ tiktokHandle: handle, tiktokOpenId: openId }), now);
      }
    }
  }

  logWorthAudit({
    actorUserId: params.userId,
    actorRole: params.ownerRole,
    action: 'WHATSADS_TIKTOK_ACCOUNT_CONNECTED',
    targetType: 'tiktok_connected_account',
    targetId: openId,
    details: {
      ownerRole: params.ownerRole,
      authorizedClientId: verifiedClientId,
      scopesGranted: params.tokens.scope,
      followerCount: Number(params.profile.follower_count || 0),
    },
  });

  const saved = listScopedTikTokAccounts(params.userId, params.ownerRole, verifiedClientId || undefined).find(
    (a) => a.tiktokOpenId === openId
  );
  if (!saved) {
    throw new Error('Compte TikTok introuvable après sauvegarde.');
  }
  return saved;
}

export function listScopedTikTokAccounts(
  userId: string,
  role: string,
  clientId?: string
): ScopedTikTokAccountDTO[] {
  const db = getDb();
  let query = `
    SELECT t.id, t.user_id, t.owner_role, t.authorized_client_id, ac.name as authorized_client_name,
           t.tiktok_open_id, t.username, t.display_name, t.avatar_url, t.scopes_granted,
           t.follower_count, t.following_count, t.likes_count, t.video_count,
           t.token_expires_at, t.status, t.last_synced_at, t.created_at
    FROM tiktok_connected_accounts t
    LEFT JOIN agency_clients ac ON ac.id = t.authorized_client_id
    WHERE t.user_id = ? AND t.status != 'revoked'
  `;
  const args: Array<string> = [userId];

  if (role === 'agency' && clientId) {
    query += ' AND t.authorized_client_id = ?';
    args.push(clientId);
  }
  query += ' ORDER BY t.updated_at DESC';

  const rows = db.prepare(query).all(...args) as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    ownerRole: String(r.owner_role),
    authorizedClientId: r.authorized_client_id ? String(r.authorized_client_id) : null,
    authorizedClientName: r.authorized_client_name ? String(r.authorized_client_name) : null,
    tiktokOpenId: String(r.tiktok_open_id),
    username: r.username ? String(r.username) : null,
    displayName: r.display_name ? String(r.display_name) : null,
    avatarUrl: r.avatar_url ? String(r.avatar_url) : null,
    scopesGranted: String(r.scopes_granted || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
    followerCount: Number(r.follower_count || 0),
    followingCount: Number(r.following_count || 0),
    likesCount: Number(r.likes_count || 0),
    videoCount: Number(r.video_count || 0),
    tokenExpiresAt: String(r.token_expires_at),
    status: String(r.status),
    lastSyncedAt: r.last_synced_at ? String(r.last_synced_at) : null,
    createdAt: String(r.created_at),
  }));
}

async function getValidAccessTokenForAccount(
  accountId: string,
  callerUserId: string,
  isAdmin = false
): Promise<{
  account: { id: string; user_id: string; owner_role: string; tiktok_open_id: string; scopes_granted: string; follower_count: number };
  accessToken: string;
}> {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM tiktok_connected_accounts WHERE id = ?')
    .get(accountId) as
    | {
        id: string;
        user_id: string;
        owner_role: string;
        tiktok_open_id: string;
        scopes_granted: string;
        follower_count: number;
        access_token_enc: string;
        refresh_token_enc: string | null;
        token_expires_at: string;
        status: string;
      }
    | undefined;

  if (!row || row.status === 'revoked') {
    throw new Error('Compte TikTok connecté introuvable ou révoqué.');
  }
  if (!isAdmin && row.user_id !== callerUserId) {
    throw new Error('Accès refusé à ce compte TikTok.');
  }

  let accessToken = decryptTikTokToken(row.access_token_enc);
  const expiresMs = new Date(row.token_expires_at).getTime();

  if (Date.now() + 5 * 60 * 1000 >= expiresMs && row.refresh_token_enc) {
    const refreshToken = decryptTikTokToken(row.refresh_token_enc);
    if (refreshToken) {
      const refreshed = await refreshTikTokAccessToken(refreshToken);
      const now = new Date().toISOString();
      const nextExp = new Date(Date.now() + Math.max(60, refreshed.expires_in) * 1000).toISOString();
      db.prepare(
        'UPDATE tiktok_connected_accounts SET access_token_enc = ?, refresh_token_enc = ?, token_expires_at = ?, scopes_granted = COALESCE(NULLIF(?, \'\'), scopes_granted), updated_at = ? WHERE id = ?'
      ).run(
        encryptTikTokToken(refreshed.access_token),
        encryptTikTokToken(refreshed.refresh_token),
        nextExp,
        refreshed.scope || '',
        now,
        row.id
      );
      accessToken = refreshed.access_token;
    }
  }

  if (!accessToken) {
    throw new Error('Jeton TikTok invalide. Veuillez reconnecter votre compte.');
  }

  return { account: row, accessToken };
}

export async function syncConnectedTikTokProfile(accountId: string, callerUserId: string, isAdmin = false) {
  const db = getDb();
  const { account, accessToken } = await getValidAccessTokenForAccount(accountId, callerUserId, isAdmin);
  const profile = await fetchTikTokUserInfo(accessToken, account.scopes_granted);
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE tiktok_connected_accounts
    SET username = COALESCE(?, username),
        display_name = COALESCE(?, display_name),
        avatar_url = COALESCE(?, avatar_url),
        follower_count = COALESCE(?, follower_count),
        following_count = COALESCE(?, following_count),
        likes_count = COALESCE(?, likes_count),
        video_count = COALESCE(?, video_count),
        last_synced_at = ?,
        updated_at = ?
    WHERE id = ?
  `).run(
    profile.username || null,
    profile.display_name || null,
    profile.avatar_url || null,
    profile.follower_count ?? null,
    profile.following_count ?? null,
    profile.likes_count ?? null,
    profile.video_count ?? null,
    now,
    now,
    account.id
  );

  if (account.owner_role === 'publisher') {
    const pub = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(account.user_id) as { id: string } | undefined;
    if (pub) {
      const followers = Math.max(0, Number(profile.follower_count || 0));
      const handle = profile.username ? `@${profile.username.replace(/^@/, '')}` : profile.display_name || account.tiktok_open_id;
      db.prepare(
        "UPDATE publisher_channels SET handle_or_name = ?, declared_reach = CASE WHEN ? > 0 THEN ? ELSE declared_reach END, metadata_json = ?, active = 1 WHERE publisher_id = ? AND channel_type = 'tiktok'"
      ).run(handle, followers, followers, JSON.stringify({ tiktokHandle: handle, tiktokOpenId: account.tiktok_open_id }), pub.id);
    }
  }

  return { synced: true, profile, lastSyncedAt: now };
}

export async function listConnectedTikTokVideos(accountId: string, callerUserId: string, isAdmin = false) {
  const { account, accessToken } = await getValidAccessTokenForAccount(accountId, callerUserId, isAdmin);
  const scopeSet = new Set(
    account.scopes_granted
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  if (!scopeSet.has('video.list')) {
    return { scopeGranted: false, videos: [] };
  }
  const videos = await fetchTikTokVideoList(accessToken, account.scopes_granted, 20);
  return { scopeGranted: true, videos };
}

export async function revokeConnectedTikTokAccount(accountId: string, callerUserId: string, callerRole: string, isAdmin = false) {
  const db = getDb();
  const row = db.prepare('SELECT id, user_id, tiktok_open_id, access_token_enc FROM tiktok_connected_accounts WHERE id = ?').get(accountId) as
    | { id: string; user_id: string; tiktok_open_id: string; access_token_enc: string }
    | undefined;
  if (!row) throw new Error('Compte TikTok introuvable.');
  if (!isAdmin && row.user_id !== callerUserId) throw new Error('Accès refusé.');

  const token = decryptTikTokToken(row.access_token_enc);
  await revokeTikTokToken(token);

  const now = new Date().toISOString();
  db.prepare(
    "UPDATE tiktok_connected_accounts SET status = 'revoked', access_token_enc = '', refresh_token_enc = NULL, updated_at = ? WHERE id = ?"
  ).run(now, row.id);

  logWorthAudit({
    actorUserId: callerUserId,
    actorRole: callerRole,
    action: 'WHATSADS_TIKTOK_ACCOUNT_REVOKED',
    targetType: 'tiktok_connected_account',
    targetId: row.id,
    details: { tiktokOpenId: row.tiktok_open_id },
  });

  return { revoked: true };
}

export function associateTikTokVideo(params: {
  callerUserId: string;
  callerRole: string;
  reservationId: string;
  connectedAccountId?: string | null;
  tiktokVideoId?: string;
  videoUrl?: string;
  coverImageUrl?: string | null;
  title?: string | null;
}) {
  const db = getDb();
  const resRow = db
    .prepare(`
      SELECT r.id, r.campaign_id, r.publisher_id, pp.user_id as publisher_user_id, c.channel_type, c.title as campaign_title
      FROM reservations r
      JOIN publisher_profiles pp ON pp.id = r.publisher_id
      JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.id = ?
    `)
    .get(params.reservationId) as
    | {
        id: string;
        campaign_id: string;
        publisher_id: string;
        publisher_user_id: string;
        channel_type: string;
        campaign_title: string;
      }
    | undefined;

  if (!resRow) throw new Error('Réservation TikTok introuvable.');
  if (resRow.publisher_user_id !== params.callerUserId && !['super_admin', 'ops_admin'].includes(params.callerRole)) {
    throw new Error('Seul l’éditeur titulaire de la réservation peut associer une vidéo TikTok.');
  }
  if (resRow.channel_type !== 'tiktok') {
    throw new Error('Cette réservation n’appartient pas à une campagne TikTok.');
  }

  const rawVideoUrl = params.videoUrl?.trim() || '';
  if (rawVideoUrl && !isSafeHttpUrl(rawVideoUrl)) {
    throw new Error('URL vidéo TikTok invalide (http/https requis).');
  }

  const videoId = params.tiktokVideoId?.trim() || (rawVideoUrl ? extractTikTokVideoId(rawVideoUrl) : '');
  if (!videoId) {
    throw new Error('Identifiant ou lien public de la vidéo TikTok requis.');
  }

  let verifiedAccountId: string | null = null;
  if (params.connectedAccountId) {
    const acc = db
      .prepare("SELECT id, user_id FROM tiktok_connected_accounts WHERE id = ? AND status = 'active'")
      .get(params.connectedAccountId) as { id: string; user_id: string } | undefined;
    if (acc && acc.user_id === resRow.publisher_user_id) {
      verifiedAccountId = acc.id;
    }
  }

  const now = new Date().toISOString();
  const assocId = randomUUID();
  const markCode = `WA-TT-${randomBytes(4).toString('hex').toUpperCase()}`;
  const sourceSha256 = createHash('sha256')
    .update(`${resRow.campaign_id}:${resRow.publisher_id}:${videoId}:${rawVideoUrl}`)
    .digest('hex');
  const sourceDhash = createHash('sha256').update(`${videoId}:${params.coverImageUrl || ''}`).digest('hex').slice(0, 16);

  // Persist WhatsAds TikTok Mark into worth_media_variants so the central engine tracks source variants consistently
  const variantId = randomUUID();
  db.prepare(`
    INSERT INTO worth_media_variants (
      id, campaign_id, publisher_id, reservation_id, base_media_url, variant_media_url,
      watermark_id, sha256_hash, dhash_hex, format, status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'tiktok_video', 'active', ?)
  `).run(
    variantId,
    resRow.campaign_id,
    resRow.publisher_id,
    resRow.id,
    rawVideoUrl || null,
    params.coverImageUrl || rawVideoUrl || null,
    markCode,
    sourceSha256,
    sourceDhash,
    now
  );

  db.prepare(`
    INSERT INTO tiktok_video_associations (
      id, campaign_id, reservation_id, publisher_id, connected_account_id,
      tiktok_video_id, video_url, cover_image_url, title, mark_code,
      source_sha256, source_dhash, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
    ON CONFLICT(campaign_id, publisher_id, tiktok_video_id) DO UPDATE SET
      connected_account_id = COALESCE(excluded.connected_account_id, tiktok_video_associations.connected_account_id),
      video_url = COALESCE(excluded.video_url, tiktok_video_associations.video_url),
      cover_image_url = COALESCE(excluded.cover_image_url, tiktok_video_associations.cover_image_url),
      title = COALESCE(excluded.title, tiktok_video_associations.title),
      updated_at = excluded.updated_at
  `).run(
    assocId,
    resRow.campaign_id,
    resRow.id,
    resRow.publisher_id,
    verifiedAccountId,
    videoId,
    rawVideoUrl || null,
    params.coverImageUrl && isSafeHttpUrl(params.coverImageUrl) ? params.coverImageUrl : null,
    params.title ? params.title.slice(0, 180) : null,
    markCode,
    sourceSha256,
    sourceDhash,
    now,
    now
  );

  // Update reservation publication proof note if empty
  db.prepare(`
    UPDATE reservations
    SET status = CASE WHEN status = 'accepted' THEN 'published_declared' ELSE status END,
        published_declared_at = COALESCE(published_declared_at, ?),
        proof_note = COALESCE(NULLIF(proof_note, ''), ?),
        updated_at = ?
    WHERE id = ?
  `).run(now, rawVideoUrl ? `Vidéo TikTok : ${rawVideoUrl}`.slice(0, 400) : null, now, resRow.id);

  const saved = db
    .prepare('SELECT * FROM tiktok_video_associations WHERE campaign_id = ? AND publisher_id = ? AND tiktok_video_id = ?')
    .get(resRow.campaign_id, resRow.publisher_id, videoId) as Record<string, unknown>;

  logWorthAudit({
    actorUserId: params.callerUserId,
    actorRole: params.callerRole,
    action: 'WHATSADS_TIKTOK_VIDEO_ASSOCIATED',
    targetType: 'tiktok_video_association',
    targetId: String(saved.id),
    details: { campaignId: resRow.campaign_id, reservationId: resRow.id, tiktokVideoId: videoId, markCode },
  });

  return saved;
}

export async function recordTikTokSnapshotAndEvaluate(params: {
  associationId: string;
  callerUserId: string;
  callerRole: string;
  snapshotWindow?: string;
  manualCounts?: {
    viewCount?: number;
    likeCount?: number;
    commentCount?: number;
    shareCount?: number;
    followerCount?: number;
  };
}) {
  const db = getDb();
  const assoc = db
    .prepare(`
      SELECT a.*, r.allocated_budget_minor, r.verified_views, r.reported_views, r.status as reservation_status,
             c.advertiser_user_id, c.title as campaign_title, c.billing_model, c.currency,
             c.unit_price_minor, c.commission_bps, c.budget_total_minor, c.budget_spent_minor, c.is_admin_sponsored,
             pp.user_id as publisher_user_id, pp.trust_score, pp.public_name as publisher_name,
             wcp.max_billable_views_cap
      FROM tiktok_video_associations a
      JOIN reservations r ON r.id = a.reservation_id
      JOIN campaigns c ON c.id = a.campaign_id
      JOIN publisher_profiles pp ON pp.id = a.publisher_id
      LEFT JOIN worth_campaign_profiles wcp ON wcp.campaign_id = a.campaign_id
      WHERE a.id = ?
    `)
    .get(params.associationId) as Record<string, unknown> | undefined;

  if (!assoc) throw new Error('Association vidéo TikTok introuvable.');
  const isAdmin = ['super_admin', 'ops_admin', 'finance_admin', 'analyst'].includes(params.callerRole);
  if (!isAdmin && String(assoc.publisher_user_id) !== params.callerUserId) {
    throw new Error('Accès refusé pour cette vidéo TikTok.');
  }

  let sourceType = 'manual_verified_fallback';
  let viewCount = Math.max(0, Math.round(Number(params.manualCounts?.viewCount ?? 0)));
  let likeCount = Math.max(0, Math.round(Number(params.manualCounts?.likeCount ?? 0)));
  let commentCount = Math.max(0, Math.round(Number(params.manualCounts?.commentCount ?? 0)));
  let shareCount = Math.max(0, Math.round(Number(params.manualCounts?.shareCount ?? 0)));
  let followerCount = Math.max(0, Math.round(Number(params.manualCounts?.followerCount ?? 0)));
  let rawApiPayload: unknown = { manualFallback: true };

  // Try official TikTok API v2 first when connected account + video.list scope are available
  if (assoc.connected_account_id) {
    try {
      const { account, accessToken } = await getValidAccessTokenForAccount(
        String(assoc.connected_account_id),
        String(assoc.publisher_user_id),
        true
      );
      const userProfile = await fetchTikTokUserInfo(accessToken, account.scopes_granted);
      if (typeof userProfile.follower_count === 'number') {
        followerCount = userProfile.follower_count;
      }
      const videos = await queryTikTokVideosByIds(accessToken, [String(assoc.tiktok_video_id)], account.scopes_granted);
      if (videos.length > 0) {
        const v = videos[0];
        sourceType = 'tiktok_api_v2';
        viewCount = Math.max(0, Number(v.view_count || 0));
        likeCount = Math.max(0, Number(v.like_count || 0));
        commentCount = Math.max(0, Number(v.comment_count || 0));
        shareCount = Math.max(0, Number(v.share_count || 0));
        rawApiPayload = { userProfile, video: v };
      }
    } catch {
      // If TikTok token expired or scope absent, fallback to provided manual observation without breaking workflow
    }
  }

  const prevSnap = db
    .prepare(
      'SELECT view_count, follower_count, captured_at FROM tiktok_metric_snapshots WHERE association_id = ? ORDER BY captured_at DESC LIMIT 1'
    )
    .get(String(assoc.id)) as { view_count: number; follower_count: number; captured_at: string } | undefined;

  const prevViews = Number(prevSnap?.view_count || assoc.verified_views || 0);
  const prevFollowers = Number(prevSnap?.follower_count || 0);
  const deltaViews = Math.max(0, viewCount - prevViews);
  const deltaFollowers = prevSnap ? followerCount - prevFollowers : 0;

  // WhatsAds TikTok Fraud AI ($0.00 local multi-signal check)
  const signals: Array<{ code: string; severity: 'low' | 'medium' | 'high' | 'critical'; weight: number; description: string }> = [];

  // Signal 1: Same tiktok_video_id submitted on another campaign or by another publisher
  const duplicateVideo = db
    .prepare('SELECT id FROM tiktok_video_associations WHERE tiktok_video_id = ? AND id != ? LIMIT 1')
    .get(String(assoc.tiktok_video_id), String(assoc.id)) as { id: string } | undefined;
  if (duplicateVideo) {
    signals.push({
      code: 'TIKTOK_DUPLICATE_VIDEO_CROSS_CAMPAIGN',
      severity: 'critical',
      weight: 55,
      description: 'Même vidéo TikTok associée à plusieurs campagnes ou éditeurs distincts.',
    });
  }

  // Signal 2: Non-monotonic view regression
  if (prevSnap && viewCount < prevViews) {
    signals.push({
      code: 'TIKTOK_NON_MONOTONIC_VIEWS_DROP',
      severity: 'high',
      weight: 30,
      description: `Compteur TikTok inférieur au relevé précédent (${viewCount} < ${prevViews}).`,
    });
  }

  // Signal 3: Velocity & engagement anomaly (spike with near-zero organic interactions)
  const engagementSum = likeCount + commentCount + shareCount;
  if (viewCount >= 5000 && engagementSum <= 2) {
    signals.push({
      code: 'TIKTOK_VIEWS_ENGAGEMENT_DIVERGENCE',
      severity: 'high',
      weight: 28,
      description: 'Volume élevé de vues TikTok sans engagement organique minimal (likes/commentaires/partages).',
    });
  }

  // Signal 4: Attribution bot click burst check
  const trackingStats = db
    .prepare(`
      SELECT
        SUM(CASE WHEN status = 'validated' AND event_type IN ('click','lead','conversion') THEN 1 ELSE 0 END) as valid_cnt,
        SUM(CASE WHEN is_bot_flagged = 1 THEN 1 ELSE 0 END) as bot_cnt
      FROM tracking_events WHERE campaign_id = ? AND publisher_id = ?
    `)
    .get(String(assoc.campaign_id), String(assoc.publisher_id)) as { valid_cnt: number; bot_cnt: number };

  if (Number(trackingStats?.bot_cnt || 0) >= 8 && Number(trackingStats?.valid_cnt || 0) === 0) {
    signals.push({
      code: 'TIKTOK_ATTRIBUTION_BOT_SURGE',
      severity: 'high',
      weight: 32,
      description: 'Trafic Tracking WhatsAds majoritairement automatisé autour du lien associé.',
    });
  }

  const totalPenalty = signals.reduce((s, x) => s + x.weight, 0);
  const baseAuthenticity = sourceType === 'tiktok_api_v2' ? 92 : 76;
  const authenticityScore = Math.max(0, Math.min(100, baseAuthenticity - totalPenalty));
  const reliabilityScore = Math.max(0, Math.min(100, Number(assoc.trust_score || 70) - Math.round(totalPenalty * 0.5)));
  const viewsDocScore = Math.max(0, Math.min(100, sourceType === 'tiktok_api_v2' ? 90 - totalPenalty : 72 - totalPenalty));

  let decisionCode: 'A' | 'B' | 'C' | 'D' | 'E' = 'A';
  let proofLevel: 'P1' | 'P2' | 'P3' | 'P4' = sourceType === 'tiktok_api_v2' ? 'P3' : 'P2';
  let publicReason = 'Relevé TikTok validé par WhatsAds Proof Intelligence.';

  if (signals.some((s) => s.severity === 'critical') || authenticityScore < 40) {
    decisionCode = 'E';
    proofLevel = 'P1';
    publicReason = 'Anomalie critique détectée sur la vidéo TikTok : relevé non facturable et dossier ouvert.';
  } else if (totalPenalty >= 28 || authenticityScore < 65) {
    decisionCode = 'D';
    proofLevel = 'P2';
    publicReason = 'Vérification complémentaire WhatsAds requise avant règlement (gains concernés cantonnés).';
  } else if (sourceType !== 'tiktok_api_v2') {
    decisionCode = 'B';
    proofLevel = 'P3';
    publicReason = 'Relevé TikTok validé avec tolérance documentaire (API scope restreint ou saisi).';
  }

  const billingUpper = String(assoc.billing_model || '').toUpperCase();
  const isViewBased = billingUpper === 'CPV' || billingUpper === 'CPM';
  const maxCap = assoc.max_billable_views_cap ? Number(assoc.max_billable_views_cap) : null;
  let billableDeltaViews = 0;

  const collectiveState = getCampaignCollectiveGoalState(String(assoc.campaign_id), String(assoc.publisher_id));
  const candidateDeltaViews = Math.max(0, viewCount - Number(assoc.verified_views || 0));
  const canSettleStopping =
    collectiveState?.status === 'stopping' &&
    ['accepted', 'published_declared', 'disputed'].includes(String(assoc.reservation_status || ''));

  if ((decisionCode === 'A' || decisionCode === 'B') && candidateDeltaViews > 0) {
    if (collectiveState && collectiveState.status !== 'active' && !canSettleStopping) {
      billableDeltaViews = 0;
      publicReason = 'Campagne déjà clôturée ou arrêtée.';
    } else if (collectiveState && collectiveState.maxBillableViewsNowForPublisher !== null) {
      billableDeltaViews = Math.max(0, Math.min(candidateDeltaViews, collectiveState.maxBillableViewsNowForPublisher));
      if (candidateDeltaViews > billableDeltaViews && collectiveState.solidarityHoldActive) {
        publicReason = `${publicReason} Partage équitable multi-éditeurs actif (${Math.round(collectiveState.solidarityRatio * 100)}% temporaire pendant encore ${collectiveState.graceHoursRemaining}h).`;
      }
    } else {
      billableDeltaViews = maxCap
        ? Math.max(0, Math.min(candidateDeltaViews, maxCap - Number(assoc.verified_views || 0)))
        : candidateDeltaViews;
    }
  }

  let grossSettlementMinor = 0;
  let publisherNetMinor = 0;
  let commissionMinor = 0;
  let financialTxId: string | null = null;
  let financialEventType = 'WHATSADS_TIKTOK_METRIC_SNAPSHOT_RECORDED';

  const unitPrice = Math.max(0, Number(assoc.unit_price_minor || 0));
  if (isViewBased && billableDeltaViews > 0 && unitPrice > 0) {
    const rawGross =
      billingUpper === 'CPV' ? billableDeltaViews * unitPrice : Math.round((billableDeltaViews * unitPrice) / 1000);
    const escrowSnapshot = getCampaignEscrowBreakdown(String(assoc.campaign_id));
    const remainingCamp = escrowSnapshot
      ? escrowSnapshot.escrowRemainingMinor
      : Math.max(0, Number(assoc.budget_total_minor || 0) - Number(assoc.budget_spent_minor || 0));
    const collectiveCapMinor = collectiveState
      ? collectiveState.maxBillableBudgetNowForPublisherMinor
      : remainingCamp;
    const stoppingResCap =
      collectiveState?.status === 'stopping' && escrowSnapshot
        ? Math.max(0, Number(escrowSnapshot.reservationsLockedCaps[String(assoc.reservation_id)] ?? 0))
        : remainingCamp;
    grossSettlementMinor = assoc.is_admin_sponsored
      ? rawGross
      : Math.min(rawGross, remainingCamp, collectiveCapMinor, stoppingResCap);

    if (!assoc.is_admin_sponsored && grossSettlementMinor < rawGross) {
      billableDeltaViews =
        billingUpper === 'CPV'
          ? Math.max(0, Math.floor(grossSettlementMinor / unitPrice))
          : Math.max(0, Math.floor((grossSettlementMinor * 1000) / unitPrice));
    }
  }

  const now = new Date().toISOString();
  const snapshotId = randomUUID();
  const proofId = randomUUID();
  const snapshotWindow = params.snapshotWindow || 'T+6h';
  let createdCaseId: string | null = null;

  withTransaction((database) => {
    if (grossSettlementMinor > 0 && (decisionCode === 'A' || decisionCode === 'B')) {
      const settled = settleWorthDocumentedViews({
        proofId,
        campaignId: String(assoc.campaign_id),
        reservationId: String(assoc.reservation_id),
        advertiserUserId: String(assoc.advertiser_user_id),
        publisherUserId: String(assoc.publisher_user_id),
        currency: String(assoc.currency || 'XOF'),
        grossSpendMinor: grossSettlementMinor,
        commissionBps: Number(assoc.commission_bps || 1500),
        isAdminSponsored: Number(assoc.is_admin_sponsored || 0) === 1,
      });
      publisherNetMinor = settled.publisherNetMinor;
      commissionMinor = settled.commissionMinor;
      financialTxId = settled.transactionId;
      financialEventType = 'WHATSADS_TIKTOK_PROOF_ACCEPTED';
    } else if (decisionCode === 'D') {
      financialEventType = 'WHATSADS_GAINS_HOLD_REQUESTED';
    } else if (decisionCode === 'E') {
      financialEventType = 'WHATSADS_TIKTOK_PROOF_REJECTED';
    }

    const sha = createHash('sha256').update(`${assoc.id}:${snapshotId}:${viewCount}:${now}`).digest('hex');

    database
      .prepare(`
        INSERT INTO worth_proofs (
          id, campaign_id, reservation_id, publisher_id, channel_type, proof_media_url,
          capture_type, declared_views_count, validated_billable_views,
          server_sha256, dhash_hex, mime_type, proof_level, decision_code, submitted_at
        ) VALUES (?, ?, ?, ?, 'tiktok', ?, ?, ?, ?, ?, ?, 'application/json', ?, ?, ?)
      `)
      .run(
        proofId,
        String(assoc.campaign_id),
        String(assoc.reservation_id),
        String(assoc.publisher_id),
        assoc.video_url ? String(assoc.video_url) : null,
        sourceType === 'tiktok_api_v2' ? 'TIKTOK_API_SNAPSHOT' : 'TIKTOK_DECLARED_SNAPSHOT',
        viewCount,
        billableDeltaViews,
        sha,
        assoc.source_dhash ? String(assoc.source_dhash) : null,
        proofLevel,
        decisionCode,
        now
      );

    database
      .prepare(`
        INSERT INTO worth_proof_analysis (
          id, proof_id, engine_mode, external_api_cost_usd, magic_bytes_valid,
          os_capture_profile, sharpness_score, creative_similarity_score,
          watermark_detected, watermark_matched_variant, ocr_views_extracted, ocr_confidence,
          forensics_flags_json, raw_analysis_json, analyzed_at
        ) VALUES (?, ?, 'local_zero_cost', 0, 1, ?, 100, 1, 1, 1, ?, 1, ?, ?, ?)
      `)
      .run(
        randomUUID(),
        proofId,
        sourceType,
        viewCount,
        JSON.stringify(signals.map((s) => s.code)),
        JSON.stringify({ sourceType, viewCount, likeCount, commentCount, shareCount, followerCount, deltaFollowers }),
        now
      );

    database
      .prepare(`
        INSERT INTO worth_evidence_scores (
          id, proof_id, authenticity_score, reliability_score, views_doc_score,
          verified_interactions_count, risk_penalty, final_confidence, scoring_version, computed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'tiktok_v1.0', ?)
      `)
      .run(
        randomUUID(),
        proofId,
        authenticityScore,
        reliabilityScore,
        viewsDocScore,
        Number(trackingStats?.valid_cnt || 0),
        totalPenalty,
        authenticityScore >= 82 ? 'high' : authenticityScore >= 62 ? 'medium' : 'low',
        now
      );

    database
      .prepare(`
        INSERT INTO worth_decisions (
          id, proof_id, decision_code, proof_level, public_reason, internal_reason,
          billable_views, gross_settlement_minor, publisher_net_minor, commission_minor,
          financial_event_type, financial_tx_id, decided_by, decided_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'whatsads_tiktok_engine', ?)
      `)
      .run(
        randomUUID(),
        proofId,
        decisionCode,
        proofLevel,
        publicReason,
        `TikTok ${sourceType} · penalty=${totalPenalty}`,
        billableDeltaViews,
        grossSettlementMinor,
        publisherNetMinor,
        commissionMinor,
        financialEventType,
        financialTxId,
        now
      );

    database
      .prepare(`
        INSERT INTO tiktok_metric_snapshots (
          id, association_id, connected_account_id, campaign_id, reservation_id, publisher_id,
          snapshot_window, source_type, view_count, like_count, comment_count, share_count, follower_count,
          delta_views, delta_followers, billable_delta_views, proof_id, raw_payload_json, captured_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        snapshotId,
        String(assoc.id),
        assoc.connected_account_id ? String(assoc.connected_account_id) : null,
        String(assoc.campaign_id),
        String(assoc.reservation_id),
        String(assoc.publisher_id),
        snapshotWindow,
        sourceType,
        viewCount,
        likeCount,
        commentCount,
        shareCount,
        followerCount,
        deltaViews,
        deltaFollowers,
        billableDeltaViews,
        proofId,
        JSON.stringify(rawApiPayload),
        now
      );

    for (const sig of signals) {
      database
        .prepare(`
          INSERT INTO tiktok_fraud_signals (
            id, association_id, snapshot_id, campaign_id, publisher_id,
            signal_code, severity, weight, description, evidence_json, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '{}', ?)
        `)
        .run(
          randomUUID(),
          String(assoc.id),
          snapshotId,
          String(assoc.campaign_id),
          String(assoc.publisher_id),
          sig.code,
          sig.severity,
          sig.weight,
          sig.description,
          now
        );
    }

    const nextReported = Math.max(Number(assoc.reported_views || 0), viewCount);
    const nextVerified = Number(assoc.verified_views || 0) + billableDeltaViews;
    database
      .prepare(`
        UPDATE reservations
        SET reported_views = ?,
            verified_views = ?,
            views_reported_at = ?,
            views_verification_status = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .run(
        nextReported,
        nextVerified,
        now,
        decisionCode === 'A' || decisionCode === 'B' ? 'whatsads_tiktok_p3_verified' : 'whatsads_tiktok_review',
        now,
        String(assoc.reservation_id)
      );

    if (decisionCode === 'D' || decisionCode === 'E') {
      createdCaseId = randomUUID();
      const suggestedHold =
        isViewBased && deltaViews > 0
          ? Math.round(deltaViews * unitPrice * 0.5)
          : Math.round(Number(assoc.allocated_budget_minor || 0) * 0.25);

      database
        .prepare(`
          INSERT INTO worth_cases (
            id, proof_id, campaign_id, reservation_id, publisher_id, channel_type,
            case_type, severity, status, held_amount_minor, currency, summary, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, 'tiktok', ?, ?, 'open', ?, ?, ?, ?, ?)
        `)
        .run(
          createdCaseId,
          proofId,
          String(assoc.campaign_id),
          String(assoc.reservation_id),
          String(assoc.publisher_id),
          decisionCode === 'E' ? 'TIKTOK_CRITICAL_ANOMALY' : 'TIKTOK_ANOMALY_REVIEW',
          decisionCode === 'E' ? 'critical' : 'high',
          suggestedHold,
          String(assoc.currency || 'XOF'),
          `${publicReason} · Signaux : ${signals.map((s) => s.code).join(', ') || 'AUCUN'}`,
          now,
          now
        );
    }
  });

  if (decisionCode === 'D' && createdCaseId) {
    const caseRow = db.prepare('SELECT held_amount_minor, currency FROM worth_cases WHERE id = ?').get(createdCaseId) as
      | { held_amount_minor: number; currency: string }
      | undefined;
    if (caseRow && caseRow.held_amount_minor > 0) {
      try {
        holdWorthReservationGains({
          caseId: createdCaseId,
          publisherUserId: String(assoc.publisher_user_id),
          currency: caseRow.currency,
          amountMinor: caseRow.held_amount_minor,
        });
      } catch {}
    }
  }

  if (signals.length > 0 || decisionCode === 'D' || decisionCode === 'E') {
    const primary = signals[0];
    recordForensicIncident({
      occurredAt: now,
      userId: String(assoc.publisher_user_id),
      userRole: 'publisher',
      actorType: 'publisher',
      subscriberRef: assoc.tiktok_video_id ? `TT-${String(assoc.tiktok_video_id)}` : null,
      campaignId: String(assoc.campaign_id),
      reservationId: String(assoc.reservation_id),
      channelType: 'tiktok',
      sourceModule: 'tiktok_proof_engine',
      incidentCategory: 'tiktok_fraud',
      methodCode: primary?.code || `TIKTOK_DECISION_${decisionCode}`,
      severity: decisionCode === 'E' ? 'critical' : primary?.severity || 'high',
      actionTaken: decisionCode === 'E' ? 'rejected_tiktok_snapshot' : decisionCode === 'D' ? 'gains_held_under_review' : 'signal_recorded',
      cause: primary?.description || `Signal TikTok ${decisionCode}`,
      reason: publicReason,
      financialImpactMinor: isViewBased && deltaViews > 0 ? Math.round(deltaViews * unitPrice) : 0,
      currency: String(assoc.currency || 'XOF'),
      rawEvidence: { snapshotId, proofId, decisionCode, signals, viewCount, deltaViews, likeCount, commentCount, shareCount },
    });
  }

  logWorthAudit({
    actorUserId: params.callerUserId,
    actorRole: params.callerRole,
    action: financialEventType,
    targetType: 'tiktok_metric_snapshot',
    targetId: snapshotId,
    details: {
      associationId: assoc.id,
      campaignId: assoc.campaign_id,
      viewCount,
      deltaViews,
      billableDeltaViews,
      followerCount,
      deltaFollowers,
      decisionCode,
    },
  });

  sendNotification({
    userId: String(assoc.advertiser_user_id),
    title:
      decisionCode === 'A' || decisionCode === 'B'
        ? `Relevé TikTok validé sur « ${assoc.campaign_title} »`
        : `Revue TikTok WhatsAds sur « ${assoc.campaign_title} »`,
    body:
      decisionCode === 'A' || decisionCode === 'B'
        ? `${viewCount.toLocaleString('fr-FR')} vues TikTok rapportées (+${billableDeltaViews.toLocaleString('fr-FR')} delta facturable).`
        : publicReason,
    channel: 'in_app',
    linkView: 'advertiser',
  });

  const autoClose = checkAndAutoCloseCampaignIfGoalReached(String(assoc.campaign_id));
  if (collectiveState?.status === 'stopping' && (decisionCode === 'A' || decisionCode === 'B')) {
    try {
      const postSnap = getCampaignEscrowBreakdown(String(assoc.campaign_id));
      const resCapLeft = Number(postSnap?.reservationsLockedCaps[String(assoc.reservation_id)] ?? 0);
      if (snapshotWindow === 'T+24h' || snapshotWindow === 'T+48h' || resCapLeft <= 0) {
        db.prepare("UPDATE reservations SET status = 'completed', updated_at = ? WHERE id = ? AND status IN ('accepted', 'published_declared')")
          .run(new Date().toISOString(), String(assoc.reservation_id));
      }
      reconcileStoppedCampaignEscrow(String(assoc.campaign_id));
    } catch {}
  }

  return {
    snapshotId,
    proofId,
    sourceType,
    viewCount,
    likeCount,
    commentCount,
    shareCount,
    followerCount,
    deltaViews,
    deltaFollowers,
    billableDeltaViews,
    decisionCode,
    proofLevel,
    publicReason,
    grossSettlementMinor,
    publisherNetMinor,
    campaignAutoClosed: autoClose.closed,
    currency: String(assoc.currency || 'XOF'),
    caseOpened: Boolean(createdCaseId),
    capturedAt: now,
  };
}

export async function submitTikTokLiveProofCapture(params: {
  callerUserId: string;
  associationId: string;
  declaredViewsCount: number;
  imageBase64: string;
  fileName?: string;
  mimeType?: string;
  challengeCode?: string | null;
  ipAddress?: string;
}) {
  const db = getDb();
  const assoc = db
    .prepare(`
      SELECT a.id, a.campaign_id, a.reservation_id, a.publisher_id, pp.user_id as publisher_user_id
      FROM tiktok_video_associations a
      JOIN publisher_profiles pp ON pp.id = a.publisher_id
      WHERE a.id = ?
    `)
    .get(params.associationId) as
    | { id: string; campaign_id: string; reservation_id: string; publisher_id: string; publisher_user_id: string }
    | undefined;

  if (!assoc || assoc.publisher_user_id !== params.callerUserId) {
    throw new Error('Association TikTok introuvable ou accès refusé.');
  }

  const mimeType = String(params.mimeType || 'image/png').toLowerCase();
  if (!isAllowedMediaMime(mimeType)) {
    throw new Error('Format de capture TikTok refusé (PNG/JPEG/WebP requis).');
  }

  const cleanB64 = params.imageBase64.includes(',') ? params.imageBase64.split(',')[1] : params.imageBase64;
  const mediaBuffer = Buffer.from(cleanB64, 'base64');
  if (mediaBuffer.byteLength === 0 || mediaBuffer.byteLength > 10 * 1024 * 1024) {
    throw new Error('Capture invalide (max 10 Mo).');
  }

  // Compress uploaded copy to WebP while keeping raw mediaBuffer intact for WORTH forensic analysis
  const compressed = await compressImageBuffer(mediaBuffer, mimeType, {
    targetFormat: 'webp',
    maxWidth: 1440,
    quality: 82,
  });
  const ext = compressed.extension || (mimeType.includes('jpeg') || mimeType.includes('jpg') ? 'jpg' : mimeType.includes('webp') ? 'webp' : 'png');
  const assetId = randomUUID();
  const objectKey = `whatsads/proofs/tiktok/${assoc.campaign_id}/${assetId}.${ext}`;
  const r2Upload = await uploadBufferToCloudflareR2({
    key: objectKey,
    buffer: compressed.buffer,
    contentType: compressed.mimeType,
  });

  const fallbackUrl = `/api/v1/campaigns/media/asset/${assetId}`;
  const proofMediaUrl = r2Upload.uploaded && r2Upload.publicUrl ? r2Upload.publicUrl : fallbackUrl;
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO media_assets (
      id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
      data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, 'image', ?, ?, 'approved', ?)
  `).run(
    assetId,
    params.callerUserId,
    r2Upload.provider,
    objectKey,
    proofMediaUrl,
    proofMediaUrl,
    compressed.mimeType,
    compressed.buffer.byteLength,
    now
  );

  const result = await submitAndEvaluateWorthProof({
    publisherUserId: params.callerUserId,
    publisherId: assoc.publisher_id,
    campaignId: assoc.campaign_id,
    reservationId: assoc.reservation_id,
    challengeCode: params.challengeCode ?? null,
    captureType: 'SCREENSHOT_PRIMARY',
    declaredViewsCount: Math.max(0, Math.round(params.declaredViewsCount)),
    mediaBuffer,
    fileName: params.fileName || `tiktok_live_proof.${ext}`,
    mimeType,
    proofMediaUrl,
    mediaAssetId: assetId,
    ipAddress: params.ipAddress,
  });

  logWorthAudit({
    actorUserId: params.callerUserId,
    actorRole: 'publisher',
    action: 'WHATSADS_TIKTOK_PROOF_SUBMITTED',
    targetType: 'worth_proof',
    targetId: result.proofId,
    details: { associationId: assoc.id, r2Stored: r2Upload.uploaded, proofMediaUrl },
  });

  return { ...result, proofMediaUrl, storedInCloudflareR2: r2Upload.uploaded };
}

export function recordTikTokAttributionEvent(params: {
  campaignId: string;
  reservationId?: string | null;
  publisherId?: string | null;
  associationId?: string | null;
  eventType: 'click' | 'lead' | 'conversion' | 'refund' | 'cancelled';
  externalRef?: string | null;
  amountMinor?: number;
  currency?: string;
  postbackVerified?: boolean;
  metadata?: Record<string, unknown>;
  actorUserId?: string | null;
  actorRole?: string | null;
}) {
  const db = getDb();
  const id = randomUUID();
  const now = new Date().toISOString();

  db.prepare(`
    INSERT INTO tiktok_attribution_events (
      id, campaign_id, reservation_id, publisher_id, association_id,
      event_type, external_ref, amount_minor, currency, postback_verified, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    params.campaignId,
    params.reservationId ?? null,
    params.publisherId ?? null,
    params.associationId ?? null,
    params.eventType,
    params.externalRef ?? null,
    Math.round(Number(params.amountMinor || 0)),
    String(params.currency || 'XOF').toUpperCase(),
    params.postbackVerified ? 1 : 0,
    JSON.stringify(params.metadata || {}),
    now
  );

  if (params.eventType === 'refund' || params.eventType === 'cancelled') {
    logWorthAudit({
      actorUserId: params.actorUserId ?? 'postback_system',
      actorRole: params.actorRole ?? 'system',
      action: `WHATSADS_TIKTOK_ATTRIBUTION_${params.eventType.toUpperCase()}`,
      targetType: 'tiktok_attribution_event',
      targetId: id,
      details: { campaignId: params.campaignId, externalRef: params.externalRef, amountMinor: params.amountMinor || 0 },
    });
  }

  return { id, createdAt: now };
}
