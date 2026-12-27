import { getDb } from '../../db/client.ts';
import { decryptSensitivePii } from '../security/piiCrypto.ts';
import { getTikTokRedirectUri, signTikTokOAuthState, type TikTokOAuthStatePayload } from './tiktok.crypto.ts';

export const DEFAULT_TIKTOK_SCOPES = ['user.info.basic', 'user.info.profile', 'user.info.stats', 'video.list'];

export function getTikTokAppCredentials(): {
  clientKey: string;
  clientSecret: string;
  configured: boolean;
  callbackUrl: string;
} {
  let dbClientKey = '';
  let dbClientSecret = '';
  try {
    const db = getDb();
    const kRow = db.prepare("SELECT value FROM system_settings WHERE key = 'tiktok_client_key'").get() as { value: string } | undefined;
    const sRow = db.prepare("SELECT value FROM system_settings WHERE key = 'tiktok_client_secret'").get() as { value: string } | undefined;
    dbClientKey = kRow?.value?.trim() || '';
    dbClientSecret = decryptSensitivePii(sRow?.value);
  } catch {
    // ignore transient db busy
  }

  const clientKey = dbClientKey || process.env.TIKTOK_CLIENT_KEY?.trim() || '';
  const clientSecret = dbClientSecret || process.env.TIKTOK_CLIENT_SECRET?.trim() || '';

  return {
    clientKey,
    clientSecret,
    configured: Boolean(clientKey && clientSecret),
    callbackUrl: getTikTokRedirectUri(),
  };
}

export function buildTikTokAuthorizeUrl(params: {
  statePayload: TikTokOAuthStatePayload;
  scopes?: string[];
}): { configured: boolean; url?: string; callbackUrl: string; error?: string; requestedScopes: string[] } {
  const creds = getTikTokAppCredentials();
  const requestedScopes = (params.scopes && params.scopes.length > 0 ? params.scopes : DEFAULT_TIKTOK_SCOPES).filter(Boolean);

  if (!creds.configured) {
    return {
      configured: false,
      callbackUrl: creds.callbackUrl,
      requestedScopes,
      error:
        'Connexion TikTok en attente de configuration (renseignez Client Key et Client Secret TikTok dans le Back-Office Admin).',
    };
  }

  const state = signTikTokOAuthState(params.statePayload);
  const query = new URLSearchParams({
    client_key: creds.clientKey,
    scope: requestedScopes.join(','),
    response_type: 'code',
    redirect_uri: creds.callbackUrl,
    state,
  });

  return {
    configured: true,
    callbackUrl: creds.callbackUrl,
    requestedScopes,
    url: `https://www.tiktok.com/v2/auth/authorize/?${query.toString()}`,
  };
}

export interface TikTokTokenResponse {
  open_id: string;
  scope: string;
  access_token: string;
  expires_in: number;
  refresh_token: string;
  refresh_expires_in: number;
  token_type: string;
}

export async function exchangeTikTokAuthCode(code: string): Promise<TikTokTokenResponse> {
  const creds = getTikTokAppCredentials();
  if (!creds.configured) {
    throw new Error('Identifiants TikTok API manquants.');
  }

  const resp = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    signal: AbortSignal.timeout(12_000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: creds.clientKey,
      client_secret: creds.clientSecret,
      code,
      grant_type: 'authorization_code',
      redirect_uri: creds.callbackUrl,
    }),
  });

  const data = (await resp.json()) as Partial<TikTokTokenResponse> & {
    error?: string;
    error_description?: string;
  };

  if (!resp.ok || !data.access_token || !data.open_id) {
    throw new Error(data.error_description || data.error || 'Échec de l’échange OAuth TikTok.');
  }

  return {
    open_id: data.open_id,
    scope: data.scope || '',
    access_token: data.access_token,
    expires_in: Number(data.expires_in || 86400),
    refresh_token: data.refresh_token || '',
    refresh_expires_in: Number(data.refresh_expires_in || 31536000),
    token_type: data.token_type || 'Bearer',
  };
}

export async function refreshTikTokAccessToken(refreshToken: string): Promise<TikTokTokenResponse> {
  const creds = getTikTokAppCredentials();
  if (!creds.configured) {
    throw new Error('Identifiants TikTok API manquants.');
  }

  const resp = await fetch('https://open.tiktokapis.com/v2/oauth/token/', {
    method: 'POST',
    signal: AbortSignal.timeout(12_000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_key: creds.clientKey,
      client_secret: creds.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refreshToken,
    }),
  });

  const data = (await resp.json()) as Partial<TikTokTokenResponse> & {
    error?: string;
    error_description?: string;
  };

  if (!resp.ok || !data.access_token) {
    throw new Error(data.error_description || data.error || 'Échec du rafraîchissement de session TikTok.');
  }

  return {
    open_id: data.open_id || '',
    scope: data.scope || '',
    access_token: data.access_token,
    expires_in: Number(data.expires_in || 86400),
    refresh_token: data.refresh_token || refreshToken,
    refresh_expires_in: Number(data.refresh_expires_in || 31536000),
    token_type: data.token_type || 'Bearer',
  };
}

export async function revokeTikTokToken(accessToken: string): Promise<void> {
  const creds = getTikTokAppCredentials();
  if (!creds.configured || !accessToken) return;
  try {
    await fetch('https://open.tiktokapis.com/v2/oauth/revoke/', {
      method: 'POST',
      signal: AbortSignal.timeout(12_000),
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_key: creds.clientKey,
        client_secret: creds.clientSecret,
        token: accessToken,
      }),
    });
  } catch {
    // Best-effort remote revocation; local revocation always completes
  }
}

export interface TikTokUserProfile {
  open_id: string;
  union_id?: string;
  avatar_url?: string;
  display_name?: string;
  username?: string;
  follower_count?: number;
  following_count?: number;
  likes_count?: number;
  video_count?: number;
}

export async function fetchTikTokUserInfo(accessToken: string, scopesGranted: string): Promise<TikTokUserProfile> {
  const scopeSet = new Set(
    scopesGranted
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  const fields = ['open_id', 'union_id', 'avatar_url', 'display_name'];
  if (scopeSet.has('user.info.profile') || scopeSet.size === 0) {
    fields.push('username');
  }
  if (scopeSet.has('user.info.stats')) {
    fields.push('follower_count', 'following_count', 'likes_count', 'video_count');
  }

  const resp = await fetch(`https://open.tiktokapis.com/v2/user/info/?fields=${encodeURIComponent(fields.join(','))}`, {
    method: 'GET',
    signal: AbortSignal.timeout(12_000),
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  const payload = (await resp.json()) as {
    data?: { user?: TikTokUserProfile };
    error?: { code?: string; message?: string };
  };

  if (!resp.ok || !payload.data?.user) {
    throw new Error(payload.error?.message || 'Impossible de lire le profil TikTok autorisé.');
  }

  return payload.data.user;
}

export interface TikTokVideoItem {
  id: string;
  title?: string;
  cover_image_url?: string;
  share_url?: string;
  view_count?: number;
  like_count?: number;
  comment_count?: number;
  share_count?: number;
  create_time?: number;
}

export async function fetchTikTokVideoList(accessToken: string, scopesGranted: string, maxCount = 20): Promise<TikTokVideoItem[]> {
  const scopeSet = new Set(
    scopesGranted
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  if (!scopeSet.has('video.list')) {
    return [];
  }

  const fields = 'id,title,cover_image_url,share_url,view_count,like_count,comment_count,share_count,create_time';
  const resp = await fetch(`https://open.tiktokapis.com/v2/video/list/?fields=${encodeURIComponent(fields)}`, {
    method: 'POST',
    signal: AbortSignal.timeout(12_000),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ max_count: Math.min(20, Math.max(1, maxCount)) }),
  });

  const payload = (await resp.json()) as {
    data?: { videos?: TikTokVideoItem[] };
    error?: { code?: string; message?: string };
  };

  if (!resp.ok || !payload.data) {
    throw new Error(payload.error?.message || 'Erreur lors de la lecture des vidéos TikTok.');
  }

  return payload.data.videos || [];
}

export async function queryTikTokVideosByIds(
  accessToken: string,
  videoIds: string[],
  scopesGranted: string
): Promise<TikTokVideoItem[]> {
  const scopeSet = new Set(
    scopesGranted
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );
  if (!scopeSet.has('video.list') || videoIds.length === 0) {
    return [];
  }

  const fields = 'id,title,cover_image_url,share_url,view_count,like_count,comment_count,share_count,create_time';
  const resp = await fetch(`https://open.tiktokapis.com/v2/video/query/?fields=${encodeURIComponent(fields)}`, {
    method: 'POST',
    signal: AbortSignal.timeout(12_000),
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      filters: { video_ids: videoIds.slice(0, 20) },
    }),
  });

  const payload = (await resp.json()) as {
    data?: { videos?: TikTokVideoItem[] };
    error?: { code?: string; message?: string };
  };

  if (!resp.ok || !payload.data) {
    throw new Error(payload.error?.message || 'Impossible de récupérer les compteurs vidéo TikTok.');
  }

  return payload.data.videos || [];
}
