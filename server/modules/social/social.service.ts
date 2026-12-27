import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { invalidateDynamicConfigCache } from '../../db/supabaseCache.service.ts';
import { decryptSensitivePii, encryptSensitivePii } from '../security/piiCrypto.ts';
import { resolvePublicBaseUrl } from '../site/siteConfig.service.ts';

let cachedSocialStateSecret: string | null = null;

function getSocialStateSecret(): string {
  const envSecret = process.env.OAUTH_STATE_SECRET?.trim();
  if (envSecret) return envSecret;
  if (cachedSocialStateSecret) return cachedSocialStateSecret;
  try {
    const db = getDb();
    const row = db
      .prepare("SELECT value FROM system_settings WHERE key = 'oauth_state_secret'")
      .get() as { value: string } | undefined;
    const stored = decryptSensitivePii(row?.value);
    if (stored) {
      cachedSocialStateSecret = stored;
      return stored;
    }
    const generated = randomBytes(32).toString('hex');
    db.prepare(
      `INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('oauth_state_secret', ?, ?)`
    ).run(encryptSensitivePii(generated), new Date().toISOString());
    invalidateDynamicConfigCache(['system_settings']);
    schedulePostgresTablesSync(['system_settings'], 250);
    cachedSocialStateSecret = generated;
    return generated;
  } catch {
    if (!cachedSocialStateSecret) {
      cachedSocialStateSecret = randomBytes(32).toString('hex');
    }
    return cachedSocialStateSecret;
  }
}

function getAppBaseUrl(): string {
  return resolvePublicBaseUrl();
}

function readSetting(key: string): string {
  try {
    const db = getDb();
    const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key) as { value: string } | undefined;
    const raw = row?.value?.trim() || '';
    if (!raw) return '';
    if (/(secret|token|password|pass|api_key|private_key)/i.test(key)) {
      return decryptSensitivePii(raw);
    }
    return raw;
  } catch {
    return '';
  }
}

export interface InstagramCredentials {
  appId: string;
  appSecret: string;
  configured: boolean;
  viaMetaFallback: boolean;
  callbackUrl: string;
}

export function getInstagramAppCredentials(): InstagramCredentials {
  const igAppId = readSetting('instagram_app_id') || process.env.INSTAGRAM_APP_ID?.trim() || '';
  const igAppSecret = readSetting('instagram_app_secret') || process.env.INSTAGRAM_APP_SECRET?.trim() || '';

  const fbAppId = readSetting('facebook_app_id') || process.env.FACEBOOK_APP_ID?.trim() || '';
  const fbAppSecret = readSetting('facebook_app_secret') || process.env.FACEBOOK_APP_SECRET?.trim() || '';

  const usingDirect = Boolean(igAppId && igAppSecret);
  const appId = usingDirect ? igAppId : fbAppId;
  const appSecret = usingDirect ? igAppSecret : fbAppSecret;

  return {
    appId,
    appSecret,
    configured: Boolean(appId && appSecret),
    viaMetaFallback: !usingDirect && Boolean(fbAppId && fbAppSecret),
    callbackUrl: `${getAppBaseUrl()}/api/v1/social/instagram/oauth/callback`,
  };
}

export interface TelegramCredentials {
  botToken: string;
  botUsername: string;
  configured: boolean;
}

export function getTelegramBotCredentials(): TelegramCredentials {
  const botToken = readSetting('telegram_bot_token') || process.env.TELEGRAM_BOT_TOKEN?.trim() || '';
  const rawUsername = readSetting('telegram_bot_username') || process.env.TELEGRAM_BOT_USERNAME?.trim() || '';
  const botUsername = rawUsername.replace(/^@+/, '');

  return {
    botToken,
    botUsername,
    configured: Boolean(botToken),
  };
}

export interface InstagramOAuthStatePayload {
  userId: string;
  role: string;
}

export function signInstagramOAuthState(payload: InstagramOAuthStatePayload): string {
  const data = Buffer.from(
    JSON.stringify({
      ...payload,
      provider: 'instagram',
      nonce: randomBytes(12).toString('hex'),
      ts: Date.now(),
    })
  ).toString('base64url');
  const sig = createHmac('sha256', getSocialStateSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyInstagramOAuthState(stateRaw: string): InstagramOAuthStatePayload | null {
  const parts = stateRaw.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = createHmac('sha256', getSocialStateSecret()).update(data).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as {
      provider?: string;
      userId?: string;
      role?: string;
      ts?: number;
    };
    if (parsed.provider !== 'instagram' || !parsed.userId || !parsed.role) return null;
    if (!parsed.ts || Date.now() - parsed.ts > 10 * 60 * 1000) return null;
    return { userId: parsed.userId, role: parsed.role };
  } catch {
    return null;
  }
}

export const DEFAULT_INSTAGRAM_SCOPES = ['instagram_basic', 'instagram_manage_insights', 'pages_show_list'];

export function buildInstagramAuthorizeUrl(statePayload: InstagramOAuthStatePayload): {
  configured: boolean;
  viaMetaFallback: boolean;
  callbackUrl: string;
  requestedScopes: string[];
  url?: string;
  error?: string;
} {
  const creds = getInstagramAppCredentials();
  if (!creds.configured) {
    return {
      configured: false,
      viaMetaFallback: false,
      callbackUrl: creds.callbackUrl,
      requestedScopes: DEFAULT_INSTAGRAM_SCOPES,
      error:
        'Instagram Graph API en attente de configuration (renseignez les clés Instagram ou Meta Facebook dans Configuration Globale).',
    };
  }

  const state = signInstagramOAuthState(statePayload);
  const query = new URLSearchParams({
    client_id: creds.appId,
    redirect_uri: creds.callbackUrl,
    scope: DEFAULT_INSTAGRAM_SCOPES.join(','),
    response_type: 'code',
    state,
  });

  return {
    configured: true,
    viaMetaFallback: creds.viaMetaFallback,
    callbackUrl: creds.callbackUrl,
    requestedScopes: DEFAULT_INSTAGRAM_SCOPES,
    url: `https://www.facebook.com/v19.0/dialog/oauth?${query.toString()}`,
  };
}

export async function exchangeInstagramAuthCode(code: string): Promise<{
  accessToken: string;
  expiresIn: number;
  igAccountId: string;
  igUsername: string;
  followersCount: number;
}> {
  const creds = getInstagramAppCredentials();
  if (!creds.configured) {
    throw new Error('Identifiants Instagram / Meta API manquants.');
  }

  const tokenParams = new URLSearchParams({
    client_id: creds.appId,
    client_secret: creds.appSecret,
    redirect_uri: creds.callbackUrl,
    code,
  });

  const tokenResp = await fetch(`https://graph.facebook.com/v19.0/oauth/access_token?${tokenParams.toString()}`, {
    signal: AbortSignal.timeout(12_000),
  });
  const tokenData = (await tokenResp.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: { message?: string };
  };

  if (!tokenResp.ok || !tokenData.access_token) {
    throw new Error(tokenData.error?.message || 'Échec de l’échange OAuth Instagram Graph.');
  }

  // Fetch Facebook Pages linked to Instagram Business Accounts
  const pagesResp = await fetch(
    `https://graph.facebook.com/v19.0/me/accounts?fields=id,name,instagram_business_account{id,username,followers_count}&access_token=${encodeURIComponent(tokenData.access_token)}`,
    { signal: AbortSignal.timeout(12_000) }
  );
  const pagesData = (await pagesResp.json()) as {
    data?: Array<{
      id: string;
      name?: string;
      instagram_business_account?: {
        id: string;
        username?: string;
        followers_count?: number;
      };
    }>;
  };

  const linkedPage = pagesData.data?.find((p) => p.instagram_business_account?.id);
  const ig = linkedPage?.instagram_business_account;

  if (ig?.id) {
    return {
      accessToken: tokenData.access_token,
      expiresIn: Number(tokenData.expires_in || 3600),
      igAccountId: ig.id,
      igUsername: ig.username || linkedPage?.name || ig.id,
      followersCount: Number(ig.followers_count || 0),
    };
  }

  // Fallback to Meta user profile if no IG Business page is linked yet
  const meResp = await fetch(
    `https://graph.facebook.com/v19.0/me?fields=id,name&access_token=${encodeURIComponent(tokenData.access_token)}`,
    { signal: AbortSignal.timeout(12_000) }
  );
  const meData = (await meResp.json()) as { id?: string; name?: string };
  if (!meData.id) {
    throw new Error('Aucun compte Instagram Business ou profil Meta associé trouvé.');
  }

  return {
    accessToken: tokenData.access_token,
    expiresIn: Number(tokenData.expires_in || 3600),
    igAccountId: meData.id,
    igUsername: meData.name || meData.id,
    followersCount: 0,
  };
}

export function saveConnectedInstagramAccount(params: {
  userId: string;
  igAccountId: string;
  igUsername: string;
}) {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .prepare("SELECT id FROM oauth_accounts WHERE provider = 'instagram' AND provider_user_id = ?")
    .get(params.igAccountId) as { id: string } | undefined;

  if (existing) {
    db.prepare('UPDATE oauth_accounts SET user_id = ?, email = ? WHERE id = ?').run(
      params.userId,
      params.igUsername,
      existing.id
    );
    return { id: existing.id, igAccountId: params.igAccountId, igUsername: params.igUsername };
  }

  const id = randomUUID();
  db.prepare(
    `INSERT INTO oauth_accounts (id, user_id, provider, provider_user_id, email, created_at)
     VALUES (?, ?, 'instagram', ?, ?, ?)`
  ).run(id, params.userId, params.igAccountId, params.igUsername, now);

  return { id, igAccountId: params.igAccountId, igUsername: params.igUsername };
}

export function extractTelegramUsername(rawInput: string): string | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  let candidate = trimmed;
  if (candidate.startsWith('@')) {
    candidate = candidate.slice(1);
  } else if (/^https?:\/\//i.test(candidate) || /^t\.me\//i.test(candidate) || /^telegram\.me\//i.test(candidate)) {
    const normalized = /^https?:\/\//i.test(candidate) ? candidate : `https://${candidate}`;
    try {
      const parsed = new URL(normalized);
      const host = parsed.hostname.toLowerCase();
      if (host !== 't.me' && host !== 'www.t.me' && host !== 'telegram.me' && host !== 'www.telegram.me') {
        return null;
      }
      const segments = parsed.pathname.split('/').filter(Boolean);
      if (segments.length === 0 || segments[0].startsWith('+')) {
        return null;
      }
      candidate = segments[0];
    } catch {
      return null;
    }
  }

  if (!/^[a-zA-Z0-9_]{5,32}$/.test(candidate)) {
    return null;
  }
  return candidate;
}

export async function testTelegramBotConnection(botTokenOverride?: string): Promise<{
  ok: boolean;
  botId?: number;
  username?: string;
  firstName?: string;
  error?: string;
}> {
  const creds = getTelegramBotCredentials();
  const cleanOverride =
    botTokenOverride && !/^[•*]+$/.test(botTokenOverride.trim()) ? botTokenOverride.trim() : '';
  const tokenToUse = (cleanOverride || creds.botToken).trim();
  if (!tokenToUse) {
    return { ok: false, error: 'Token Bot Telegram non configuré.' };
  }

  const resp = await fetch(`https://api.telegram.org/bot${encodeURIComponent(tokenToUse)}/getMe`, {
    signal: AbortSignal.timeout(12_000),
  });
  const payload = (await resp.json()) as {
    ok?: boolean;
    description?: string;
    result?: { id: number; username?: string; first_name?: string };
  };

  if (!resp.ok || !payload.ok || !payload.result) {
    return { ok: false, error: payload.description || 'Token Bot Telegram invalide ou refusé par Telegram.' };
  }

  return {
    ok: true,
    botId: payload.result.id,
    username: payload.result.username,
    firstName: payload.result.first_name,
  };
}

export async function verifyTelegramChannelViaBot(channelInput: string): Promise<{
  verified: boolean;
  username: string;
  title?: string;
  chatType?: string;
  memberCount?: number;
  error?: string;
}> {
  const creds = getTelegramBotCredentials();
  if (!creds.configured) {
    throw new Error('Telegram Bot API non configuré par l’administrateur.');
  }

  const username = extractTelegramUsername(channelInput);
  if (!username) {
    throw new Error('Identifiant de canal Telegram invalide (utilisez @nom_canal ou https://t.me/nom_canal).');
  }

  const chatId = `@${username}`;
  const baseUrl = `https://api.telegram.org/bot${encodeURIComponent(creds.botToken)}`;

  const chatResp = await fetch(`${baseUrl}/getChat?chat_id=${encodeURIComponent(chatId)}`, {
    signal: AbortSignal.timeout(12_000),
  });
  const chatData = (await chatResp.json()) as {
    ok?: boolean;
    description?: string;
    result?: { id: number; title?: string; username?: string; type?: string };
  };

  if (!chatResp.ok || !chatData.ok || !chatData.result) {
    return {
      verified: false,
      username,
      error: chatData.description || 'Canal introuvable ou inaccessible par le bot Telegram.',
    };
  }

  let memberCount: number | undefined;
  try {
    const countResp = await fetch(`${baseUrl}/getChatMemberCount?chat_id=${encodeURIComponent(chatId)}`, {
      signal: AbortSignal.timeout(12_000),
    });
    const countData = (await countResp.json()) as { ok?: boolean; result?: number };
    if (countResp.ok && countData.ok && typeof countData.result === 'number') {
      memberCount = countData.result;
    }
  } catch {
    // Member count optional
  }

  return {
    verified: true,
    username: chatData.result.username || username,
    title: chatData.result.title,
    chatType: chatData.result.type,
    memberCount,
  };
}
