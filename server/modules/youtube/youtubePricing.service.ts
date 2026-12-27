import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { invalidateDynamicConfigCache } from '../../db/supabaseCache.service.ts';
import { decryptSensitivePii, encryptSensitivePii } from '../security/piiCrypto.ts';
import { resolvePublicBaseUrl } from '../site/siteConfig.service.ts';
import type {
  YouTubeAdminPricingConfig,
  YouTubePackConfig,
  YouTubePackId,
  YouTubePricingBreakdown,
} from '../../../src/types/whatsads.ts';

let cachedYtStateSecret: string | null = null;

function getYouTubeStateSecret(): string {
  const envSecret = process.env.OAUTH_STATE_SECRET?.trim();
  if (envSecret) return envSecret;
  if (cachedYtStateSecret) return cachedYtStateSecret;
  try {
    const db = getDb();
    const row = db
      .prepare("SELECT value FROM system_settings WHERE key = 'oauth_state_secret'")
      .get() as { value: string } | undefined;
    const stored = decryptSensitivePii(row?.value);
    if (stored) {
      cachedYtStateSecret = stored;
      return stored;
    }
    const generated = randomBytes(32).toString('hex');
    db.prepare(`INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES ('oauth_state_secret', ?, ?)`).run(
      encryptSensitivePii(generated),
      new Date().toISOString()
    );
    invalidateDynamicConfigCache(['system_settings']);
    schedulePostgresTablesSync(['system_settings'], 250);
    cachedYtStateSecret = generated;
    return generated;
  } catch {
    if (!cachedYtStateSecret) {
      cachedYtStateSecret = randomBytes(32).toString('hex');
    }
    return cachedYtStateSecret;
  }
}

export const DEFAULT_YOUTUBE_PACKS: YouTubePackConfig[] = [
  {
    id: 'views_only',
    label: 'Pack Visibilité Vues Vidéo (≥ 30s)',
    badge: 'Vues P3',
    description: 'Booste les vues réelles sur votre vidéo YouTube (≥ 30s Proof-of-Watch), calculées au prorata exact du tarif pour 1 000 vues.',
    defaultActionType: 'views_30s',
    defaultViews: 1000,
    defaultSubscribers: 0,
    defaultLikes: 0,
    defaultComments: 0,
  },
  {
    id: 'views_likes',
    label: 'Pack Boost Engagement (Vues + Likes)',
    badge: 'Vues + Likes',
    description: 'Combine vues YouTube certifiées ≥ 30s et likes authentiques pour accélérer l’algorithme de recommandation.',
    defaultActionType: 'like',
    defaultViews: 1200,
    defaultSubscribers: 0,
    defaultLikes: 100,
    defaultComments: 0,
  },
  {
    id: 'subscribers_30d',
    label: 'Pack Abonnés Certifiés (Verrou 30j)',
    badge: 'Abonnés 30j',
    description: 'Développe votre base d’abonnés avec maintien obligatoire 30 jours et récupération automatique des gains en cas de désabonnement.',
    defaultActionType: 'subscribe',
    defaultViews: 1000,
    defaultSubscribers: 50,
    defaultLikes: 50,
    defaultComments: 0,
  },
  {
    id: 'full_growth',
    label: 'Pack Croissance Complète Power-Boost',
    badge: 'Tout-en-un',
    description: 'Le pack ultime : Vues YouTube ≥ 30s + Abonnés maintenus 30j + Likes + Commentaires qualifiés pour un lancement viral complet.',
    defaultActionType: 'watch_and_sub',
    defaultViews: 1500,
    defaultSubscribers: 100,
    defaultLikes: 250,
    defaultComments: 25,
  },
  {
    id: 'custom',
    label: 'Pack Sur-Mesure (Quantités libres)',
    badge: 'Sur-mesure',
    description: 'Choisissez ou saisissez librement vos objectifs (ex : 1 200 vues, 1 500 vues, 35 abonnés, 80 likes, 15 commentaires) avec prorata exact.',
    defaultActionType: 'watch_and_sub',
    defaultViews: 1200,
    defaultSubscribers: 25,
    defaultLikes: 100,
    defaultComments: 10,
  },
];

import { convertCurrencyMinor } from '../finance/currencyPricing.service.ts';

export function convertXofMinorToCurrencyMinor(xofMinor: number, targetCurrency: string): number {
  const curr = String(targetCurrency || 'XOF').toUpperCase();
  if (curr === 'XOF' || curr === 'XAF') return Math.max(0, Math.round(xofMinor));
  return convertCurrencyMinor(xofMinor, 'XOF', curr, { minOneIfPositive: true });
}

export function parseQuantityPresets(raw: string | undefined | null, fallback: number[]): number[] {
  if (!raw || typeof raw !== 'string') return fallback;
  const parsed = Array.from(
    new Set(
      raw
        .split(/[\s,;]+/)
        .map((token) => Math.round(Number(token.trim())))
        .filter((n) => Number.isFinite(n) && n > 0)
    )
  ).sort((a, b) => a - b);
  return parsed.length > 0 ? parsed : fallback;
}

export function getYouTubeAdminConfig(targetCurrency = 'XOF'): YouTubeAdminPricingConfig {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT key, value FROM system_settings
      WHERE key IN (
        'default_currency',
        'youtube_price_per_1000_views_minor',
        'youtube_subscriber_price_minor',
        'youtube_like_price_minor',
        'youtube_comment_price_minor',
        'youtube_default_view_quantities',
        'youtube_default_sub_quantities',
        'youtube_default_like_quantities',
        'youtube_default_comment_quantities',
        'youtube_packs_json'
      )
    `)
    .all() as Array<{ key: string; value: string }>;

  const sm = Object.fromEntries(rows.map((r) => [r.key, r.value]));

  const baseViews1000 = Math.max(100, Math.round(Number(sm.youtube_price_per_1000_views_minor ?? 5000)));
  const baseSub = Math.max(1, Math.round(Number(sm.youtube_subscriber_price_minor ?? 150)));
  const baseLike = Math.max(1, Math.round(Number(sm.youtube_like_price_minor ?? 35)));
  const baseComment = Math.max(1, Math.round(Number(sm.youtube_comment_price_minor ?? 75)));

  const curr = String(targetCurrency || sm.default_currency || 'XOF').toUpperCase();

  let packs = DEFAULT_YOUTUBE_PACKS;
  if (sm.youtube_packs_json) {
    try {
      const parsed = JSON.parse(sm.youtube_packs_json);
      if (Array.isArray(parsed) && parsed.length > 0) {
        packs = parsed.map((p: YouTubePackConfig) => ({
          ...p,
          defaultViews: p.defaultViews > 0 && p.defaultViews < 1000 ? 1000 : p.defaultViews,
        }));
      }
    } catch {
      packs = DEFAULT_YOUTUBE_PACKS;
    }
  }

  const parsedViewPresets = parseQuantityPresets(
    sm.youtube_default_view_quantities,
    [1000, 1200, 1500, 2500, 5000, 10000]
  ).filter((q) => q >= 1000);

  return {
    baseCurrency: curr,
    pricePer1000ViewsMinor: convertXofMinorToCurrencyMinor(baseViews1000, curr),
    subscriberPriceMinor: convertXofMinorToCurrencyMinor(baseSub, curr),
    likePriceMinor: convertXofMinorToCurrencyMinor(baseLike, curr),
    commentPriceMinor: convertXofMinorToCurrencyMinor(baseComment, curr),
    defaultViewQuantities:
      parsedViewPresets.length > 0 ? parsedViewPresets : [1000, 1200, 1500, 2500, 5000, 10000],
    defaultSubQuantities: parseQuantityPresets(sm.youtube_default_sub_quantities, [25, 50, 100, 250, 500]),
    defaultLikeQuantities: parseQuantityPresets(sm.youtube_default_like_quantities, [50, 100, 250, 500, 1000]),
    defaultCommentQuantities: parseQuantityPresets(sm.youtube_default_comment_quantities, [10, 25, 50, 100, 250]),
    packs,
  };
}

export function normalizeYouTubePackId(raw?: unknown): YouTubePackId {
  const str = String(raw || '').trim() as YouTubePackId;
  if (['views_only', 'views_likes', 'subscribers_30d', 'full_growth', 'custom'].includes(str)) {
    return str;
  }
  return 'full_growth';
}

export function calculateYouTubeProrataBreakdown(params: {
  packId?: unknown;
  targetViews?: unknown;
  targetSubscribers?: unknown;
  targetLikes?: unknown;
  targetComments?: unknown;
  currency?: string;
  billingModel?: string;
  configOverride?: Partial<YouTubeAdminPricingConfig>;
}): YouTubePricingBreakdown {
  const curr = String(params.currency || 'XOF').toUpperCase();
  const baseConfig = getYouTubeAdminConfig(curr);
  const cfg: YouTubeAdminPricingConfig = {
    ...baseConfig,
    ...(params.configOverride || {}),
  };

  const packId = normalizeYouTubePackId(params.packId);
  const packMeta = cfg.packs.find((p) => p.id === packId) || DEFAULT_YOUTUBE_PACKS[3];

  const targetViews = Math.max(0, Math.round(Number(params.targetViews ?? 0)));
  const targetSubscribers = Math.max(0, Math.round(Number(params.targetSubscribers ?? 0)));
  const targetLikes = Math.max(0, Math.round(Number(params.targetLikes ?? 0)));
  const targetComments = Math.max(0, Math.round(Number(params.targetComments ?? 0)));

  // Exact prorata for views based on Admin's price per 1,000 views
  // Example: 1,200 views at 5,000 XOF / 1,000 views => Math.round((1200 / 1000) * 5000) = 6,000 XOF
  // Example: 1,500 views at 5,000 XOF / 1,000 views => Math.round((1500 / 1000) * 5000) = 7,500 XOF
  const viewsCostMinor = Math.round((targetViews / 1000) * cfg.pricePer1000ViewsMinor);
  const subscribersCostMinor = Math.round(targetSubscribers * cfg.subscriberPriceMinor);
  const likesCostMinor = Math.round(targetLikes * cfg.likePriceMinor);
  const commentsCostMinor = Math.round(targetComments * cfg.commentPriceMinor);
  const totalBudgetMinor = viewsCostMinor + subscribersCostMinor + likesCostMinor + commentsCostMinor;

  const bm = String(params.billingModel || 'CPV').toUpperCase();
  const effectiveUnitPriceMinor =
    bm === 'CPM'
      ? cfg.pricePer1000ViewsMinor
      : bm === 'CPV'
      ? Math.max(1, Math.round(cfg.pricePer1000ViewsMinor / 1000))
      : bm === 'CPA'
      ? cfg.subscriberPriceMinor
      : bm === 'CPL'
      ? cfg.commentPriceMinor
      : bm === 'FORFAIT'
      ? Math.max(1, totalBudgetMinor)
      : Math.max(1, Math.round(cfg.pricePer1000ViewsMinor / 1000));

  return {
    packId,
    packLabel: packMeta.label,
    currency: curr,
    pricePer1000ViewsMinor: cfg.pricePer1000ViewsMinor,
    subscriberPriceMinor: cfg.subscriberPriceMinor,
    likePriceMinor: cfg.likePriceMinor,
    commentPriceMinor: cfg.commentPriceMinor,
    targetViews,
    targetSubscribers,
    targetLikes,
    targetComments,
    viewsCostMinor,
    subscribersCostMinor,
    likesCostMinor,
    commentsCostMinor,
    totalBudgetMinor,
    effectiveUnitPriceMinor,
  };
}

export function buildPublisherYouTubeInstructions(order: {
  packLabel?: string | null;
  targetViews: number;
  targetSubscribers: number;
  targetLikes: number;
  targetComments: number;
  youtubeVideoUrl?: string | null;
}): string[] {
  const rules = getYouTubeProtectionRules();
  const steps: string[] = [];
  if (order.packLabel) {
    steps.push(`Pack commandé par l’annonceur : ${order.packLabel}.`);
  }
  if (order.targetViews > 0) {
    steps.push(
      `Objectif Vues Vidéo YouTube : atteindre jusqu’à ${order.targetViews.toLocaleString('fr-FR')} vues réelles sur la vidéo YouTube (lecture ≥ ${rules.minWatchSeconds} secondes obligatoire — le CPV ne concerne JAMAIS les vues sur Statut WhatsApp).`
    );
  }
  if (order.targetSubscribers > 0) {
    steps.push(
      `Objectif Abonnés : générer ${order.targetSubscribers.toLocaleString('fr-FR')} abonné(s) sur la chaîne YouTube et maintenir l’abonnement actif au minimum ${rules.retentionDays} jours (tout désabonnement anticipé entraîne -${rules.unsubscribePenaltyPts} pts de Score de Confiance + récupération des gains).`
    );
  }
  if (order.targetLikes > 0) {
    steps.push(
      `Objectif Likes : obtenir ${order.targetLikes.toLocaleString('fr-FR')} « J’aime » authentiques sur la vidéo YouTube ciblée.`
    );
  }
  if (order.targetComments > 0) {
    steps.push(
      `Objectif Commentaires : rédiger/générer ${order.targetComments.toLocaleString('fr-FR')} commentaire(s) pertinents et en rapport avec la vidéo (hors spam).`
    );
  }
  if (steps.length === 0) {
    steps.push(
      `Diffusez la vidéo YouTube auprès de votre communauté, assurez un visionnage ≥ ${rules.minWatchSeconds}s sur YouTube (hors Statut WhatsApp) et maintenez votre abonnement ${rules.retentionDays} jours.`
    );
  }
  steps.push(
    `Soumettez ensuite votre Proof-of-Watch (durée ≥ ${rules.minWatchSeconds}s) + capture YouTube / YouTube Studio dans l’onglet de vérification P3 ci-dessous.`
  );
  return steps;
}

function readYouTubeSetting(key: string): string {
  try {
    const db = getDb();
    const row = db.prepare('SELECT value FROM system_settings WHERE key = ?').get(key) as
      | { value: string }
      | undefined;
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

export interface YouTubeApiCredentials {
  apiKey: string;
  oauthClientId: string;
  oauthClientSecret: string;
  apiConfigured: boolean;
  oauthConfigured: boolean;
  viaGoogleFallback: boolean;
  callbackUrl: string;
}

export function getYouTubeApiCredentials(): YouTubeApiCredentials {
  const apiKey = readYouTubeSetting('youtube_api_key') || process.env.YOUTUBE_API_KEY?.trim() || '';
  const ytClientId =
    readYouTubeSetting('youtube_oauth_client_id') || process.env.YOUTUBE_OAUTH_CLIENT_ID?.trim() || '';
  const ytClientSecret =
    readYouTubeSetting('youtube_oauth_client_secret') || process.env.YOUTUBE_OAUTH_CLIENT_SECRET?.trim() || '';

  const googleClientId =
    readYouTubeSetting('google_oauth_client_id') || process.env.GOOGLE_OAUTH_CLIENT_ID?.trim() || '';
  const googleClientSecret =
    readYouTubeSetting('google_oauth_client_secret') || process.env.GOOGLE_OAUTH_CLIENT_SECRET?.trim() || '';

  const usingDirectOAuth = Boolean(ytClientId && ytClientSecret);
  const oauthClientId = usingDirectOAuth ? ytClientId : googleClientId;
  const oauthClientSecret = usingDirectOAuth ? ytClientSecret : googleClientSecret;

  const baseUrl = resolvePublicBaseUrl();

  return {
    apiKey,
    oauthClientId,
    oauthClientSecret,
    apiConfigured: Boolean(apiKey),
    oauthConfigured: Boolean(oauthClientId && oauthClientSecret),
    viaGoogleFallback: !usingDirectOAuth && Boolean(googleClientId && googleClientSecret),
    callbackUrl: `${baseUrl}/api/v1/youtube/oauth/callback`,
  };
}

export interface YouTubeProtectionRules {
  minWatchSeconds: number;
  retentionDays: number;
  unsubscribePenaltyPts: number;
  autoVerifyApi: boolean;
}

export function getYouTubeProtectionRules(): YouTubeProtectionRules {
  const minWatchRaw = Number(readYouTubeSetting('youtube_min_watch_seconds') || 30);
  const retentionRaw = Number(readYouTubeSetting('youtube_sub_retention_days') || 30);
  const penaltyRaw = Number(readYouTubeSetting('youtube_unsubscribe_penalty_pts') || 15);
  const autoVerifyRaw = readYouTubeSetting('youtube_auto_verify_api');

  return {
    minWatchSeconds: Number.isFinite(minWatchRaw) ? Math.max(30, Math.min(300, Math.round(minWatchRaw))) : 30,
    retentionDays: Number.isFinite(retentionRaw) ? Math.max(7, Math.min(365, Math.round(retentionRaw))) : 30,
    unsubscribePenaltyPts: Number.isFinite(penaltyRaw) ? Math.max(5, Math.min(40, Math.round(penaltyRaw))) : 15,
    autoVerifyApi: autoVerifyRaw === 'true',
  };
}

export function sanitizeYouTubePacksInput(rawPacks: unknown): YouTubePackConfig[] {
  if (!Array.isArray(rawPacks) || rawPacks.length === 0) return DEFAULT_YOUTUBE_PACKS;
  const allowedActions = new Set(['views_30s', 'subscribe', 'like', 'comment', 'watch_and_sub']);
  const sanitized: YouTubePackConfig[] = [];
  for (const fallback of DEFAULT_YOUTUBE_PACKS) {
    const match = rawPacks.find(
      (item) => item && typeof item === 'object' && (item as { id?: string }).id === fallback.id
    ) as Partial<YouTubePackConfig> | undefined;
    if (!match) {
      sanitized.push(fallback);
      continue;
    }
    sanitized.push({
      id: fallback.id,
      label: String(match.label || fallback.label).trim().slice(0, 120) || fallback.label,
      badge: String(match.badge || fallback.badge).trim().slice(0, 40) || fallback.badge,
      description: String(match.description || fallback.description).trim().slice(0, 320) || fallback.description,
      defaultActionType: allowedActions.has(String(match.defaultActionType || ''))
        ? (match.defaultActionType as YouTubePackConfig['defaultActionType'])
        : fallback.defaultActionType,
      defaultViews: (() => {
        const raw = Math.max(0, Math.round(Number(match.defaultViews ?? fallback.defaultViews)));
        return raw > 0 && raw < 1000 ? 1000 : raw;
      })(),
      defaultSubscribers: Math.max(0, Math.round(Number(match.defaultSubscribers ?? fallback.defaultSubscribers))),
      defaultLikes: Math.max(0, Math.round(Number(match.defaultLikes ?? fallback.defaultLikes))),
      defaultComments: Math.max(0, Math.round(Number(match.defaultComments ?? fallback.defaultComments))),
    });
  }
  return sanitized;
}

export async function testYouTubeDataApiConnection(apiKeyOverride?: string): Promise<{
  ok: boolean;
  sampleTitle?: string;
  sampleChannel?: string;
  viewCount?: number;
  error?: string;
}> {
  const creds = getYouTubeApiCredentials();
  const cleanOverride = apiKeyOverride && !/^[•*]+$/.test(apiKeyOverride.trim()) ? apiKeyOverride.trim() : '';
  const key = (cleanOverride || creds.apiKey).trim();
  if (!key) {
    return { ok: false, error: 'Aucune clé YouTube Data API v3 renseignée.' };
  }

  try {
    const endpoint = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=dQw4w9WgXcQ&key=${encodeURIComponent(key)}`;
    const resp = await fetch(endpoint, { signal: AbortSignal.timeout(8000) });
    const data = (await resp.json()) as {
      items?: Array<{
        snippet?: { title?: string; channelTitle?: string };
        statistics?: { viewCount?: string };
      }>;
      error?: { message?: string };
    };
    if (!resp.ok || data.error) {
      return {
        ok: false,
        error: data.error?.message || `Erreur HTTP ${resp.status} de YouTube Data API v3.`,
      };
    }
    const item = data.items?.[0];
    return {
      ok: true,
      sampleTitle: item?.snippet?.title || 'Connexion YouTube Data API v3 validée',
      sampleChannel: item?.snippet?.channelTitle || 'YouTube',
      viewCount: Number(item?.statistics?.viewCount || 0),
    };
  } catch (err: unknown) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Impossible de joindre Google YouTube Data API v3.',
    };
  }
}

export const DEFAULT_YOUTUBE_SCOPES = ['https://www.googleapis.com/auth/youtube.readonly'];

export interface YouTubeOAuthStatePayload {
  userId: string;
  role: string;
}

export function signYouTubeOAuthState(payload: YouTubeOAuthStatePayload): string {
  const data = Buffer.from(
    JSON.stringify({
      ...payload,
      provider: 'youtube',
      nonce: randomBytes(12).toString('hex'),
      ts: Date.now(),
    })
  ).toString('base64url');
  const sig = createHmac('sha256', getYouTubeStateSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyYouTubeOAuthState(stateRaw: string): YouTubeOAuthStatePayload | null {
  const parts = stateRaw.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expectedSig = createHmac('sha256', getYouTubeStateSecret()).update(data).digest('base64url');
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
    if (parsed.provider !== 'youtube' || !parsed.userId || !parsed.role) return null;
    if (!parsed.ts || Date.now() - parsed.ts > 10 * 60 * 1000) return null;
    return { userId: parsed.userId, role: parsed.role };
  } catch {
    return null;
  }
}

export function buildYouTubeAuthorizeUrl(statePayload: YouTubeOAuthStatePayload): {
  configured: boolean;
  viaGoogleFallback: boolean;
  callbackUrl: string;
  requestedScopes: string[];
  url?: string;
  error?: string;
} {
  const creds = getYouTubeApiCredentials();
  if (!creds.oauthConfigured) {
    return {
      configured: false,
      viaGoogleFallback: false,
      callbackUrl: creds.callbackUrl,
      requestedScopes: DEFAULT_YOUTUBE_SCOPES,
      error:
        'YouTube OAuth en attente de configuration (renseignez les clés YouTube OAuth ou Google OAuth dans Configuration Globale).',
    };
  }

  const state = signYouTubeOAuthState(statePayload);
  const query = new URLSearchParams({
    client_id: creds.oauthClientId,
    redirect_uri: creds.callbackUrl,
    response_type: 'code',
    scope: DEFAULT_YOUTUBE_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'select_account consent',
    state,
  });

  return {
    configured: true,
    viaGoogleFallback: creds.viaGoogleFallback,
    callbackUrl: creds.callbackUrl,
    requestedScopes: DEFAULT_YOUTUBE_SCOPES,
    url: `https://accounts.google.com/o/oauth2/v2/auth?${query.toString()}`,
  };
}

export async function exchangeYouTubeAuthCode(code: string): Promise<{
  channelId: string;
  channelTitle: string;
  customUrl: string | null;
  subscriberCount: number;
  viewCount: number;
}> {
  const creds = getYouTubeApiCredentials();
  if (!creds.oauthConfigured) {
    throw new Error('Identifiants YouTube / Google OAuth manquants.');
  }

  const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: creds.oauthClientId,
      client_secret: creds.oauthClientSecret,
      redirect_uri: creds.callbackUrl,
      grant_type: 'authorization_code',
    }),
    signal: AbortSignal.timeout(10000),
  });
  const tokenData = (await tokenResp.json()) as {
    access_token?: string;
    error_description?: string;
    error?: string;
  };
  if (!tokenResp.ok || !tokenData.access_token) {
    throw new Error(tokenData.error_description || tokenData.error || 'Échec échange OAuth YouTube.');
  }

  const chResp = await fetch(
    'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
    {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
      signal: AbortSignal.timeout(10000),
    }
  );
  const chData = (await chResp.json()) as {
    items?: Array<{
      id: string;
      snippet?: { title?: string; customUrl?: string };
      statistics?: { subscriberCount?: string; viewCount?: string };
    }>;
    error?: { message?: string };
  };

  const ch = chData.items?.[0];
  if (!chResp.ok || !ch?.id) {
    throw new Error(
      chData.error?.message || 'Aucune chaîne YouTube associée à ce compte Google n’a été trouvée.'
    );
  }

  return {
    channelId: ch.id,
    channelTitle: ch.snippet?.title || ch.id,
    customUrl: ch.snippet?.customUrl || null,
    subscriberCount: Number(ch.statistics?.subscriberCount || 0),
    viewCount: Number(ch.statistics?.viewCount || 0),
  };
}

export function saveConnectedYouTubeAccount(params: {
  userId: string;
  channelId: string;
  channelLabel: string;
}) {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .prepare("SELECT id FROM oauth_accounts WHERE provider = 'youtube' AND provider_user_id = ?")
    .get(params.channelId) as { id: string } | undefined;

  if (existing) {
    db.prepare('UPDATE oauth_accounts SET user_id = ?, email = ? WHERE id = ?').run(
      params.userId,
      params.channelLabel,
      existing.id
    );
    return { id: existing.id, channelId: params.channelId, channelLabel: params.channelLabel };
  }

  const id = randomUUID();
  db.prepare(
    `INSERT INTO oauth_accounts (id, user_id, provider, provider_user_id, email, created_at)
     VALUES (?, ?, 'youtube', ?, ?, ?)`
  ).run(id, params.userId, params.channelId, params.channelLabel, now);

  return { id, channelId: params.channelId, channelLabel: params.channelLabel };
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    if (host === 'youtu.be' || host === 'www.youtu.be') {
      const seg = parsed.pathname.split('/').filter(Boolean)[0];
      return seg && /^[a-zA-Z0-9_-]{6,20}$/.test(seg) ? seg : null;
    }
    if (host === 'youtube.com' || host === 'www.youtube.com' || host === 'm.youtube.com') {
      const v = parsed.searchParams.get('v');
      if (v && /^[a-zA-Z0-9_-]{6,20}$/.test(v)) return v;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if ((parts[0] === 'shorts' || parts[0] === 'embed' || parts[0] === 'live') && parts[1]) {
        return /^[a-zA-Z0-9_-]{6,20}$/.test(parts[1]) ? parts[1] : null;
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function verifyYouTubeVideoViaApi(videoUrl: string): Promise<{
  checked: boolean;
  valid: boolean;
  notFound?: boolean;
  videoId?: string;
  title?: string;
  channelTitle?: string;
  viewCount?: number;
  likeCount?: number;
  commentCount?: number;
  reason?: string;
}> {
  const creds = getYouTubeApiCredentials();
  if (!creds.apiConfigured) {
    return { checked: false, valid: true, reason: 'YOUTUBE_API_KEY_NOT_CONFIGURED' };
  }
  const videoId = extractYouTubeVideoId(videoUrl);
  if (!videoId) {
    return { checked: false, valid: true, reason: 'NO_VIDEO_ID_IN_URL' };
  }
  try {
    const endpoint = `https://www.googleapis.com/youtube/v3/videos?part=snippet,statistics&id=${encodeURIComponent(videoId)}&key=${encodeURIComponent(creds.apiKey)}`;
    const resp = await fetch(endpoint, { signal: AbortSignal.timeout(7000) });
    const data = (await resp.json()) as {
      items?: Array<{
        id: string;
        snippet?: { title?: string; channelTitle?: string };
        statistics?: { viewCount?: string; likeCount?: string; commentCount?: string };
      }>;
      error?: { message?: string };
    };
    if (!resp.ok || data.error) {
      return {
        checked: false,
        valid: true,
        videoId,
        reason: data.error?.message || `HTTP_${resp.status}`,
      };
    }
    const item = data.items?.[0];
    if (!item) {
      return {
        checked: true,
        valid: false,
        notFound: true,
        videoId,
        reason: 'Vidéo YouTube introuvable ou privée sur YouTube Data API v3.',
      };
    }
    return {
      checked: true,
      valid: true,
      videoId,
      title: item.snippet?.title,
      channelTitle: item.snippet?.channelTitle,
      viewCount: Number(item.statistics?.viewCount || 0),
      likeCount: Number(item.statistics?.likeCount || 0),
      commentCount: Number(item.statistics?.commentCount || 0),
    };
  } catch {
    return { checked: false, valid: true, videoId, reason: 'NETWORK_UNAVAILABLE' };
  }
}

export async function verifyYouTubeChannelViaApi(channelInput: string): Promise<{
  verified: boolean;
  channelId?: string;
  title?: string;
  handle?: string;
  subscriberCount?: number;
  viewCount?: number;
  error?: string;
}> {
  const creds = getYouTubeApiCredentials();
  if (!creds.apiConfigured) {
    throw new Error('Clé YouTube Data API v3 non configurée par l’administrateur.');
  }

  const trimmed = channelInput.trim();
  if (!trimmed) {
    throw new Error('Renseignez une URL ou un handle YouTube (@chaine).');
  }

  let paramQuery = '';
  if (trimmed.startsWith('@')) {
    paramQuery = `forHandle=${encodeURIComponent(trimmed)}`;
  } else if (/^UC[a-zA-Z0-9_-]{20,}$/.test(trimmed)) {
    paramQuery = `id=${encodeURIComponent(trimmed)}`;
  } else {
    let parsed: URL;
    try {
      parsed = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    } catch {
      throw new Error('Format YouTube invalide. Utilisez https://youtube.com/@nom ou @nom.');
    }
    const host = parsed.hostname.toLowerCase();
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
      throw new Error('Domaine non autorisé. Utilisez uniquement youtube.com.');
    }
    const segs = parsed.pathname.split('/').filter(Boolean);
    if (segs[0]?.startsWith('@')) {
      paramQuery = `forHandle=${encodeURIComponent(segs[0])}`;
    } else if (segs[0] === 'channel' && segs[1]) {
      paramQuery = `id=${encodeURIComponent(segs[1])}`;
    } else if ((segs[0] === 'c' || segs[0] === 'user') && segs[1]) {
      paramQuery = `forUsername=${encodeURIComponent(segs[1])}`;
    } else if (segs[0]) {
      paramQuery = `forHandle=${encodeURIComponent(segs[0].startsWith('@') ? segs[0] : `@${segs[0]}`)}`;
    } else {
      throw new Error('Impossible d’extraire la chaîne YouTube depuis cette URL.');
    }
  }

  const endpoint = `https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&${paramQuery}&key=${encodeURIComponent(creds.apiKey)}`;
  const resp = await fetch(endpoint, { signal: AbortSignal.timeout(8000) });
  const data = (await resp.json()) as {
    items?: Array<{
      id: string;
      snippet?: { title?: string; customUrl?: string };
      statistics?: { subscriberCount?: string; viewCount?: string };
    }>;
    error?: { message?: string };
  };

  if (!resp.ok || data.error) {
    return {
      verified: false,
      error: data.error?.message || `Erreur YouTube Data API v3 (${resp.status}).`,
    };
  }
  const ch = data.items?.[0];
  if (!ch?.id) {
    return {
      verified: false,
      error: 'Chaîne YouTube introuvable via YouTube Data API v3.',
    };
  }

  return {
    verified: true,
    channelId: ch.id,
    title: ch.snippet?.title,
    handle: ch.snippet?.customUrl || undefined,
    subscriberCount: Number(ch.statistics?.subscriberCount || 0),
    viewCount: Number(ch.statistics?.viewCount || 0),
  };
}

