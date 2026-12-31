import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import express, { Router, type NextFunction, type Request, type Response } from 'express';
import { getDb, withTransaction } from '../db/client.ts';
import { schedulePostgresTablesSync } from '../db/sync.service.ts';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
  ensureUserSessionFreshFromSupabase,
  invalidatePublicTrustCache,
} from '../db/supabaseCache.service.ts';
import {
  ADMIN_ROLES,
  authenticateSession,
  extractSessionTokenFromRequest,
  requireRoles,
  type AuthRequest,
} from '../modules/identity/auth.middleware.ts';
import {
  ensureUserWallet,
  getFinancialSecurityStatus,
  hashToken,
  verifyFinancialWithdrawalAuth,
} from '../modules/identity/auth.service.ts';
import { logAudit } from '../modules/audit/audit.service.ts';
import { broadcastToAdminSockets, sendNotification } from '../modules/notifications/notifications.service.ts';
import { resolvePublicBaseUrl } from '../modules/site/siteConfig.service.ts';
import { validateTargeting } from '../modules/targeting/targeting.service.ts';
import type { TargetingGroup, UserRole } from '../../src/types/whatsads.ts';
import { resolveCampaignPricing } from '../modules/campaigns/pricingResolver.service.ts';
import { createTrackingLink } from '../modules/tracking/tracking.service.ts';
import {
  MIN_VIEWS_FOR_CPV_CPM,
  convertCurrencyMinor,
  getCurrencyPricingPolicy,
  getDefaultCurrencyForCountryCode,
  normalizeCurrencyCode,
} from '../modules/finance/currencyPricing.service.ts';
import {
  computeEffectiveCommissionBps,
  getUserPrimaryCurrency,
  reserveCampaignBudget,
} from '../modules/finance/ledger.service.ts';
import { uploadBufferToCloudflareR2 } from '../modules/media/cloudflare.service.ts';
import { optimizeMediaBufferBeforeCloudflare } from '../modules/media/mediaOptimizer.service.ts';
import {
  compose25DCommercialVideo,
  generateStudioVisualAsset,
  synthesizeStudioAudioBuffer,
  type StudioAspectRatio,
} from '../modules/ai-studio/studioMediaEngine.service.ts';
import { ensureAiStudioWallet } from '../modules/ai-studio/studioConfigAndBilling.service.ts';
import {
  BRIDGE_SUPPORTED_SCOPES,
  GENIIS_BRIDGE_CLIENT_ID,
  buildAdvertiserAndWalletPayload,
  consumeBridgeSsoTicket,
  createAndDispatchAutopilotProposal,
  decideAutopilotProposal,
  ensureGeniisBridgeClientSeeded,
  getBridgeClientById,
  getBridgeEnvOverrides,
  getCampaignBridgeStats,
  getGeniisAllowedOrigins,
  isAdvertiserEligibleRole,
  isBridgeClientSecretValid,
  isValidPkceChallenge,
  issueBridgeSsoTicket,
  issueBridgeTokenPair,
  listBridgeAutopilotProposals,
  listBridgeOrganizationsSummary,
  parseRequestedScopes,
  predictCampaignWorthDeliverables,
  resolveEnvWebhookSecret,
  resolveGenuisSeoBaseUrl,
  resolveValidatedPostMessageOrigin,
  rotateGeniisBridgeCredentials,
  sanitizeBridgeSsoTargetPath,
  triggerBridgeWebhookAsync,
  triggerStorefrontBridgeWebhookAsync,
  updateGeniisBridgeRedirectUris,
  validateWebhookCallbackUrl,
  verifyBridgeJwt,
  verifyInboundGeniisHmacSignature,
  verifyPkceS256,
} from '../modules/bridge/geniisBridge.service.ts';
import {
  getBusinessDashboardStats,
  getBusinessRoasSummary,
  listBusinessProducts,
  listUserBusinesses,
  listUserStudioAssetsForCommerce,
  upsertBusiness,
} from '../modules/local-commerce/localCommerce.service.ts';

export const bridgeRouter = Router();

// Support application/x-www-form-urlencoded (RFC 6749 OAuth token & revoke requests)
bridgeRouter.use(express.urlencoded({ extended: false, limit: '256kb' }));

const SCOPE_LABELS: Record<string, { title: string; description: string }> = {
  'wallet:read': {
    title: 'Consulter le solde Wallet',
    description: 'Lire le solde disponible, réservé et la devise du compte Annonceur WhatsAds.',
  },
  'ai_studio:use': {
    title: 'Générer des créatifs via WhatsAds AI Studio',
    description: 'Produire des affiches, animations produit 2.5D et vidéos adaptées aux canaux WhatsAds.',
  },
  'campaigns:write': {
    title: 'Préparer des brouillons et intentions de campagne',
    description: 'Créer des brouillons pré-remplis et préparer des checkouts Wallet (aucun débit sans votre validation).',
  },
  'campaigns:read': {
    title: 'Consulter le statut des campagnes',
    description: 'Suivre la modération, le statut actif/en pause et les informations des campagnes liées.',
  },
  'analytics:read': {
    title: 'Lire les statistiques WORTH & Tracking',
    description: 'Accéder aux impressions, vues certifiées WORTH, clics, leads et budget dépensé.',
  },
  'storefronts:read': {
    title: 'Consulter vos Vitrines Locales & Statistiques',
    description: 'Afficher vos vitrines WhatsAds, produits, clics WhatsApp, commandes vérifiées et ROAS dans Geniis.',
  },
  'storefronts:write': {
    title: 'Préparer & lier des Vitrines Locales depuis Geniis',
    description: 'Pré-remplir le formulaire de vitrine commerciale WhatsAds pour vos entreprises Geniis.',
  },
};

export interface BridgeBearerRequest extends Request {
  bridgeAuth?: {
    tokenId: string;
    clientId: string;
    userId: string;
    userRole: string;
    userEmail: string;
    userDisplayName: string;
    scopes: string[];
  };
}

function validateOAuthAuthorizeParams(raw: Record<string, unknown>): {
  ok: true;
  clientId: string;
  clientName: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
  scopes: string[];
} | {
  ok: false;
  status: number;
  error: string;
  code: string;
} {
  const clientId = String(raw.client_id || '').trim();
  const redirectUri = String(raw.redirect_uri || '').trim();
  const responseType = String(raw.response_type || '').trim();
  const state = String(raw.state || '').trim();
  const codeChallenge = String(raw.code_challenge || '').trim();
  const codeChallengeMethod = String(raw.code_challenge_method || '').trim().toUpperCase();

  if (!clientId) {
    return { ok: false, status: 400, code: 'invalid_request', error: 'Paramètre client_id manquant.' };
  }

  const client = getBridgeClientById(clientId);
  if (!client || !client.active) {
    return { ok: false, status: 400, code: 'invalid_client', error: 'Application cliente OAuth inconnue ou désactivée.' };
  }

  if (!redirectUri || !client.redirectUris.includes(redirectUri)) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_redirect_uri',
      error: 'redirect_uri non autorisée pour ce client Geniis Bridge.',
    };
  }

  if (responseType !== 'code') {
    return {
      ok: false,
      status: 400,
      code: 'unsupported_response_type',
      error: 'response_type doit être égal à "code".',
    };
  }

  if (codeChallengeMethod !== 'S256' || !isValidPkceChallenge(codeChallenge)) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      error: 'PKCE S256 obligatoire : code_challenge_method=S256 et code_challenge valide requis.',
    };
  }

  if (!state || state.length < 8 || state.length > 256) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_request',
      error: 'Paramètre state anti-CSRF requis (8 à 256 caractères).',
    };
  }

  const scopes = parseRequestedScopes(raw.scope, client.scopes);
  if (scopes.length === 0) {
    return {
      ok: false,
      status: 400,
      code: 'invalid_scope',
      error: `Aucun scope valide demandé. Scopes autorisés : ${BRIDGE_SUPPORTED_SCOPES.join(', ')}.`,
    };
  }

  return {
    ok: true,
    clientId: client.clientId,
    clientName: client.name,
    redirectUri,
    state,
    codeChallenge,
    scopes,
  };
}

function authenticateBridgeBearer(requiredScope?: string) {
  return async (req: BridgeBearerRequest, res: Response, next: NextFunction): Promise<void> => {
    try {
      const authHeader = String(req.headers.authorization || '').trim();
      if (!authHeader.toLowerCase().startsWith('bearer ')) {
        res.status(401).json({ error: 'Jeton Bearer Geniis Bridge manquant.' });
        return;
      }
      const token = authHeader.slice(7).trim();
      const claims = verifyBridgeJwt(token);
      if (!claims) {
        res.status(401).json({ error: 'Jeton Bridge invalide ou expiré.' });
        return;
      }

      await ensureOperationalTablesFreshFromSupabase(
        `bridge_tok_${claims.jti}`,
        ['oauth_bridge_tokens', 'oauth_bridge_clients', 'users'],
        10_000
      );

      const db = getDb();
      const tokenRow = db
        .prepare(`
          SELECT t.id, t.client_id, t.user_id, t.scope, t.expires_at, t.revoked_at,
                 u.email, u.full_name, u.role, u.status as user_status
          FROM oauth_bridge_tokens t
          JOIN users u ON u.id = t.user_id
          WHERE t.id = ? AND t.client_id = ? AND t.user_id = ?
        `)
        .get(claims.jti, claims.aud, claims.sub) as
        | {
            id: string;
            client_id: string;
            user_id: string;
            scope: string;
            expires_at: string;
            revoked_at: string | null;
            email: string;
            full_name: string;
            role: string;
            user_status: string;
          }
        | undefined;

      if (
        !tokenRow ||
        tokenRow.revoked_at ||
        new Date(tokenRow.expires_at).getTime() <= Date.now() ||
        tokenRow.user_status !== 'active'
      ) {
        res.status(401).json({ error: 'Jeton Bridge révoqué ou expiré.' });
        return;
      }

      if (!isAdvertiserEligibleRole(tokenRow.role)) {
        res.status(403).json({ error: 'Accès refusé : rôle Annonceur ou Agence WhatsAds requis.' });
        return;
      }

      const grantedScopes = tokenRow.scope
        .split(/\s+/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (requiredScope && !grantedScopes.includes(requiredScope)) {
        res.status(403).json({
          error: `Scope OAuth insuffisant : "${requiredScope}" requis.`,
          requiredScope,
          grantedScopes,
        });
        return;
      }

      req.bridgeAuth = {
        tokenId: tokenRow.id,
        clientId: tokenRow.client_id,
        userId: tokenRow.user_id,
        userRole: tokenRow.role,
        userEmail: tokenRow.email,
        userDisplayName: tokenRow.full_name,
        scopes: grantedScopes,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

function resolveRequestedChannelAspect(channelType: string, requestedRatio?: string): StudioAspectRatio {
  if (
    requestedRatio === '9:16' ||
    requestedRatio === '1:1' ||
    requestedRatio === '4:5' ||
    requestedRatio === '16:9'
  ) {
    return requestedRatio;
  }
  const ch = String(channelType || '').toLowerCase();
  if (ch === 'youtube') return '16:9';
  if (ch === 'instagram' || ch === 'facebook') return '4:5';
  if (ch === 'telegram' || ch === 'whatsapp_channel') return '1:1';
  return '9:16';
}

function mapObjectiveToVertical(objective: string, prompt: string): string {
  const combined = `${objective} ${prompt}`.toLowerCase();
  if (/(restaurant|menu|repas|plat|food|pizza|burger)/i.test(combined)) return 'restaurant';
  if (/(mode|vêtement|vetement|fashion|chaussure|sac|boutique)/i.test(combined)) return 'fashion';
  if (/(beauté|beaute|cosmétique|cosmetique|parfum|salon|coiffure)/i.test(combined)) return 'beauty';
  if (/(immobilier|maison|appartement|terrain|villa|location)/i.test(combined)) return 'real_estate';
  if (/(formation|école|ecole|cours|coaching|académie|academie|scolaire)/i.test(combined)) return 'education';
  if (/(tech|logiciel|saas|ia|agent|automatisation|application)/i.test(combined)) return 'tech';
  return 'ecommerce';
}

function resolvePrimaryTargetingCountry(targetCountries: unknown, fallbackCountry: string): string {
  if (Array.isArray(targetCountries) && targetCountries.length > 0) {
    const first = String(targetCountries[0] || '').trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(first)) return first;
  }
  if (typeof targetCountries === 'string' && targetCountries.trim()) {
    const first = targetCountries.split(',')[0].trim().toUpperCase();
    if (/^[A-Z]{2}$/.test(first)) return first;
  }
  return fallbackCountry || 'BJ';
}

function buildBridgeTargetingGroup(params: {
  targetCountries: string[];
  city?: string;
  ageBracket?: string;
  gender?: string;
  interest?: string;
}): TargetingGroup {
  const conditions: TargetingGroup['conditions'] = [];
  if (params.targetCountries.length > 0) {
    conditions.push({
      id: 'geniis_country',
      field: 'country',
      operator: 'in',
      values: params.targetCountries,
    });
  }
  const city = String(params.city || '').trim();
  if (city && city.toUpperCase() !== 'ALL') {
    conditions.push({
      id: 'geniis_city',
      field: 'city',
      operator: 'in',
      values: [city],
    });
  }
  const ageBracket = String(params.ageBracket || '').trim();
  if (ageBracket && ageBracket.toUpperCase() !== 'ALL') {
    conditions.push({
      id: 'geniis_age',
      field: 'age_bracket',
      operator: 'equals',
      values: [ageBracket],
    });
  }
  const gender = String(params.gender || '').trim();
  if (gender && gender.toUpperCase() !== 'ALL') {
    conditions.push({
      id: 'geniis_gender',
      field: 'gender',
      operator: 'equals',
      values: [gender],
    });
  }
  const interest = String(params.interest || '').trim();
  if (interest && interest.toUpperCase() !== 'ALL') {
    conditions.push({
      id: 'geniis_interest',
      field: 'interest',
      operator: 'in',
      values: [interest],
    });
  }
  return {
    id: 'root',
    logic: 'AND',
    conditions,
  };
}

function resolveCampaignOriginForPostMessage(webhookCallbackUrl: string | null): string {
  const allowedOrigins = getGeniisAllowedOrigins();
  if (webhookCallbackUrl) {
    try {
      const origin = new URL(webhookCallbackUrl).origin;
      if (allowedOrigins.includes(origin)) {
        return origin;
      }
      return origin;
    } catch {}
  }
  const envOrigin = (process.env.FRONTEND_BRIDGE_ORIGIN || '').trim();
  if (envOrigin) {
    try {
      return new URL(envOrigin.split(/[\s,;]+/)[0]).origin;
    } catch {}
  }
  return allowedOrigins[0] || '*';
}

// ---------------------------------------------------------------------------
// 1) OAUTH 2.0 & ACCOUNT LINKING (AUTHORIZATION CODE + PKCE S256)
// ---------------------------------------------------------------------------

// GET /api/v1/bridge/authorize
bridgeRouter.get('/authorize', async (req, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase('bridge_clients', ['oauth_bridge_clients'], 15_000);

  const check = validateOAuthAuthorizeParams(req.query as Record<string, unknown>);
  if (!check.ok) {
    res.status(check.status).json({ error: check.error, code: check.code });
    return;
  }

  const qs = new URLSearchParams({
    client_id: check.clientId,
    redirect_uri: check.redirectUri,
    response_type: 'code',
    scope: check.scopes.join(' '),
    state: check.state,
    code_challenge: check.codeChallenge,
    code_challenge_method: 'S256',
  });
  const baseUrl = resolvePublicBaseUrl(req);
  const consentPath = `/bridge/authorize?${qs.toString()}`;

  if (req.query.format === 'json' || req.headers.accept?.includes('application/json') && !req.headers.accept?.includes('text/html')) {
    res.json({
      valid: true,
      clientId: check.clientId,
      clientName: check.clientName,
      redirectUri: check.redirectUri,
      scopes: check.scopes,
      state: check.state,
      consentUrl: `${baseUrl}${consentPath}`,
    });
    return;
  }

  res.redirect(302, consentPath);
});

// GET /api/v1/bridge/authorize/context (used by /bridge/authorize React consent UI)
bridgeRouter.get('/authorize/context', async (req, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase('bridge_clients', ['oauth_bridge_clients'], 15_000);

  const check = validateOAuthAuthorizeParams(req.query as Record<string, unknown>);
  if (!check.ok) {
    res.status(check.status).json({ error: check.error, code: check.code });
    return;
  }

  const extracted = extractSessionTokenFromRequest(req);
  let authenticatedUser: {
    id: string;
    email: string;
    displayName: string;
    role: string;
    advertiserEligible: boolean;
    wallet: { available_minor: number; reserved_minor: number; currency: string } | null;
  } | null = null;

  if (extracted.token) {
    const tokenHash = hashToken(extracted.token);
    const db = getDb();
    const sess = db
      .prepare(`
        SELECT s.expires_at, s.revoked_at, s.mfa_verified,
               u.id, u.email, u.full_name, u.role, u.status, u.mfa_enabled
        FROM sessions s
        JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?
      `)
      .get(tokenHash) as
      | {
          expires_at: string;
          revoked_at: string | null;
          mfa_verified: number;
          id: string;
          email: string;
          full_name: string;
          role: string;
          status: string;
          mfa_enabled: number;
        }
      | undefined;

    if (
      sess &&
      !sess.revoked_at &&
      new Date(sess.expires_at).getTime() > Date.now() &&
      sess.status === 'active' &&
      !(sess.mfa_enabled === 1 && sess.mfa_verified !== 1)
    ) {
      const eligible = isAdvertiserEligibleRole(sess.role);
      const accountInfo = eligible ? buildAdvertiserAndWalletPayload(sess.id) : null;
      authenticatedUser = {
        id: sess.id,
        email: sess.email,
        displayName: sess.full_name,
        role: sess.role,
        advertiserEligible: eligible,
        wallet: accountInfo?.wallet || null,
      };
    }
  }

  const displayModeRaw = String(req.query.display || '').trim().toLowerCase();
  const postMessageOrigin =
    displayModeRaw === 'modal' || displayModeRaw === 'popup'
      ? resolveValidatedPostMessageOrigin(check.redirectUri)
      : null;

  res.json({
    valid: true,
    client: {
      clientId: check.clientId,
      name: check.clientName,
    },
    redirectUri: check.redirectUri,
    postMessageOrigin,
    state: check.state,
    scopes: check.scopes.map((sc) => ({
      id: sc,
      title: SCOPE_LABELS[sc]?.title || sc,
      description: SCOPE_LABELS[sc]?.description || sc,
    })),
    user: authenticatedUser,
  });
});

// POST /api/v1/bridge/authorize/decision (Advertiser Consent Submit -> returns Geniis callback redirect URL)
bridgeRouter.post('/authorize/decision', authenticateSession, async (req: AuthRequest, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  const body = req.body ?? {};
  const check = validateOAuthAuthorizeParams(body);
  if (!check.ok) {
    res.status(check.status).json({ error: check.error, code: check.code });
    return;
  }

  const decision = String(body.decision || '').trim().toLowerCase();
  if (decision !== 'approve' && decision !== 'deny') {
    res.status(400).json({ error: 'Décision invalide (approve ou deny attendu).' });
    return;
  }

  const callbackUrl = new URL(check.redirectUri);
  const displayModeRaw = String(body.display || '').trim().toLowerCase();
  const isModalOrPopup = displayModeRaw === 'modal' || displayModeRaw === 'popup';
  const postMessageOrigin = isModalOrPopup
    ? resolveValidatedPostMessageOrigin(check.redirectUri)
    : null;

  if (decision === 'deny') {
    callbackUrl.searchParams.set('error', 'access_denied');
    callbackUrl.searchParams.set('state', check.state);
    res.json({
      approved: false,
      redirectTo: callbackUrl.toString(),
      ...(isModalOrPopup && postMessageOrigin
        ? {
            postMessageOrigin,
            state: check.state,
            error: 'access_denied',
          }
        : {}),
    });
    return;
  }

  if (!isAdvertiserEligibleRole(req.user!.role)) {
    res.status(403).json({
      error:
        'La liaison Geniis Native Bridge est réservée aux comptes Annonceurs et Agences WhatsAds. Veuillez vous connecter avec un compte Annonceur.',
    });
    return;
  }

  const authCode = `wac_${randomBytes(24).toString('hex')}`;
  const codeHash = hashToken(authCode);
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();

  const db = getDb();
  db.prepare(`
    INSERT INTO oauth_bridge_codes (
      id, client_id, user_id, redirect_uri, scope, state,
      code_challenge, code_challenge_method, code_hash, expires_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'S256', ?, ?, ?)
  `).run(
    randomUUID(),
    check.clientId,
    req.user!.id,
    check.redirectUri,
    check.scopes.join(' '),
    check.state,
    check.codeChallenge,
    codeHash,
    expiresAt,
    now
  );

  logAudit({
    actorUserId: req.user!.id,
    actorRole: req.user!.role,
    action: 'BRIDGE_OAUTH_CONSENT_GRANTED',
    targetType: 'oauth_bridge_client',
    targetId: check.clientId,
    details: { scopes: check.scopes, redirectUri: check.redirectUri, display: displayModeRaw || 'redirect' },
  });
  schedulePostgresTablesSync(['oauth_bridge_codes', 'audit_logs'], 250);

  callbackUrl.searchParams.set('code', authCode);
  callbackUrl.searchParams.set('state', check.state);
  res.json({
    approved: true,
    redirectTo: callbackUrl.toString(),
    ...(isModalOrPopup && postMessageOrigin
      ? {
          postMessageOrigin,
          state: check.state,
          code: authCode,
        }
      : {}),
  });
});

// POST /api/v1/bridge/token (authorization_code with PKCE S256 + refresh_token)
bridgeRouter.post('/token', async (req, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase(
    'bridge_token_exchange',
    ['oauth_bridge_clients', 'oauth_bridge_codes', 'oauth_bridge_tokens', 'users', 'wallets'],
    5_000
  );

  const body = (req.body || {}) as Record<string, unknown>;
  const grantType = String(body.grant_type || '').trim();
  const clientId = String(body.client_id || '').trim();
  const clientSecret = String(body.client_secret || '').trim();

  if (!clientId || !clientSecret) {
    res.status(401).json({ error: 'invalid_client', error_description: 'client_id et client_secret requis.' });
    return;
  }

  const client = getBridgeClientById(clientId);
  if (!client || !client.active) {
    res.status(401).json({ error: 'invalid_client', error_description: 'Client OAuth inconnu ou inactif.' });
    return;
  }

  if (!isBridgeClientSecretValid(clientSecret, client)) {
    res.status(401).json({ error: 'invalid_client', error_description: 'client_secret invalide.' });
    return;
  }

  const db = getDb();
  const now = new Date().toISOString();

  if (grantType === 'authorization_code') {
    const code = String(body.code || '').trim();
    const redirectUri = String(body.redirect_uri || '').trim();
    const codeVerifier = String(body.code_verifier || '').trim();

    if (!code || !redirectUri || !codeVerifier) {
      res.status(400).json({
        error: 'invalid_request',
        error_description: 'code, redirect_uri et code_verifier PKCE requis.',
      });
      return;
    }

    if (!client.redirectUris.includes(redirectUri)) {
      res.status(400).json({
        error: 'invalid_grant',
        error_description: 'redirect_uri non autorisée.',
      });
      return;
    }

    const codeHash = hashToken(code);
    const codeRow = db
      .prepare('SELECT * FROM oauth_bridge_codes WHERE code_hash = ? AND client_id = ?')
      .get(codeHash, client.clientId) as
      | {
          id: string;
          client_id: string;
          user_id: string;
          redirect_uri: string;
          scope: string;
          code_challenge: string;
          code_challenge_method: string;
          expires_at: string;
          consumed_at: string | null;
        }
      | undefined;

    if (!codeRow || codeRow.consumed_at) {
      res.status(400).json({
        error: 'invalid_grant',
        error_description: 'Code d’autorisation invalide ou déjà consommé.',
      });
      return;
    }

    if (new Date(codeRow.expires_at).getTime() <= Date.now()) {
      res.status(400).json({
        error: 'invalid_grant',
        error_description: 'Code d’autorisation expiré.',
      });
      return;
    }

    if (codeRow.redirect_uri !== redirectUri) {
      res.status(400).json({
        error: 'invalid_grant',
        error_description: 'redirect_uri différente de la requête authorize initiale.',
      });
      return;
    }

    if (!verifyPkceS256(codeVerifier, codeRow.code_challenge)) {
      res.status(400).json({
        error: 'invalid_grant',
        error_description: 'Vérification PKCE S256 (code_verifier) échouée.',
      });
      return;
    }

    // Consume authorization code atomically (single-use)
    const consumeRes = db
      .prepare('UPDATE oauth_bridge_codes SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL')
      .run(now, codeRow.id);
    if (consumeRes.changes !== 1) {
      res.status(400).json({
        error: 'invalid_grant',
        error_description: 'Code d’autorisation déjà consommé.',
      });
      return;
    }

    const userRow = db
      .prepare('SELECT id, role, status FROM users WHERE id = ?')
      .get(codeRow.user_id) as { id: string; role: string; status: string } | undefined;
    if (!userRow || userRow.status !== 'active' || !isAdvertiserEligibleRole(userRow.role)) {
      res.status(403).json({
        error: 'access_denied',
        error_description: 'Compte Annonceur inactif ou rôle non éligible.',
      });
      return;
    }

    const scopes = parseRequestedScopes(codeRow.scope, client.scopes);
    const issued = issueBridgeTokenPair({
      clientId: client.clientId,
      userId: codeRow.user_id,
      scopes,
    });
    schedulePostgresTablesSync(['oauth_bridge_codes', 'oauth_bridge_tokens', 'wallets'], 250);
    res.json(issued);
    return;
  }

  if (grantType === 'refresh_token') {
    const rawRefresh = String(body.refresh_token || '').trim();
    if (!rawRefresh) {
      res.status(400).json({ error: 'invalid_request', error_description: 'refresh_token requis.' });
      return;
    }

    const refreshHash = hashToken(rawRefresh);
    const existingTok = db
      .prepare('SELECT * FROM oauth_bridge_tokens WHERE refresh_token_hash = ? AND client_id = ?')
      .get(refreshHash, client.clientId) as
      | {
          id: string;
          client_id: string;
          user_id: string;
          scope: string;
          refresh_expires_at: string;
          revoked_at: string | null;
        }
      | undefined;

    if (
      !existingTok ||
      existingTok.revoked_at ||
      new Date(existingTok.refresh_expires_at).getTime() <= Date.now()
    ) {
      res.status(400).json({
        error: 'invalid_grant',
        error_description: 'refresh_token invalide, révoqué ou expiré.',
      });
      return;
    }

    const userRow = db
      .prepare('SELECT id, role, status FROM users WHERE id = ?')
      .get(existingTok.user_id) as { id: string; role: string; status: string } | undefined;
    if (!userRow || userRow.status !== 'active' || !isAdvertiserEligibleRole(userRow.role)) {
      res.status(403).json({
        error: 'access_denied',
        error_description: 'Compte Annonceur inactif ou rôle non éligible.',
      });
      return;
    }

    // Rotate refresh token atomically
    const revokeRes = db
      .prepare('UPDATE oauth_bridge_tokens SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL')
      .run(now, existingTok.id);
    if (revokeRes.changes !== 1) {
      res.status(400).json({
        error: 'invalid_grant',
        error_description: 'refresh_token déjà consommé.',
      });
      return;
    }

    const scopes = parseRequestedScopes(existingTok.scope, client.scopes);
    const issued = issueBridgeTokenPair({
      clientId: client.clientId,
      userId: existingTok.user_id,
      scopes,
    });
    schedulePostgresTablesSync(['oauth_bridge_tokens', 'wallets'], 250);
    res.json(issued);
    return;
  }

  res.status(400).json({
    error: 'unsupported_grant_type',
    error_description: 'Seuls authorization_code et refresh_token sont supportés.',
  });
});

// POST /api/v1/bridge/revoke
bridgeRouter.post('/revoke', async (req, res) => {
  const body = (req.body || {}) as Record<string, unknown>;
  const authHeader = String(req.headers.authorization || '').trim();
  const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const token = String(body.token || bearerToken || '').trim();

  if (!token) {
    res.status(400).json({ error: 'Paramètre token requis pour la révocation.' });
    return;
  }

  const tokenHash = hashToken(token);
  const now = new Date().toISOString();
  const db = getDb();
  const resUpdate = db
    .prepare(`
      UPDATE oauth_bridge_tokens
      SET revoked_at = COALESCE(revoked_at, ?)
      WHERE refresh_token_hash = ? OR access_token_hash = ?
    `)
    .run(now, tokenHash, tokenHash);

  if (resUpdate.changes > 0) {
    schedulePostgresTablesSync(['oauth_bridge_tokens'], 250);
  }
  res.json({ revoked: true });
});

// ---------------------------------------------------------------------------
// 2) STUDIO CRÉATIF IA WHATSADS BRIDGE (GENIIS)
// ---------------------------------------------------------------------------

// POST /api/v1/bridge/geniis/studio/generate
bridgeRouter.post(
  '/geniis/studio/generate',
  authenticateBridgeBearer('ai_studio:use'),
  async (req: BridgeBearerRequest, res: Response) => {
    try {
      await ensureDynamicConfigFreshFromSupabase();
      const bridgeUser = req.bridgeAuth!;
      const body = (req.body || {}) as Record<string, unknown>;

      const channelType = String(body.channelType || 'whatsapp_status').trim().slice(0, 40) || 'whatsapp_status';
      const rawFormat = String(body.format || 'image_poster').trim().toLowerCase();
      const format =
        rawFormat === 'product_animation' || rawFormat === 'video_ad' ? rawFormat : 'image_poster';
      const aspectRatio = resolveRequestedChannelAspect(
        channelType,
        typeof body.aspectRatio === 'string' ? body.aspectRatio : undefined
      );

      const productOrOffer = String(body.productOrOffer || body.title || '').trim().slice(0, 120);
      const targetAudience = String(body.targetAudience || '').trim().slice(0, 160);
      const rawPrompt = String(body.prompt || '').trim().slice(0, 600);
      const combinedPrompt = [
        rawPrompt,
        productOrOffer ? `Offre/Produit : ${productOrOffer}` : '',
        targetAudience ? `Audience cible : ${targetAudience}` : '',
      ]
        .filter(Boolean)
        .join('. ')
        .slice(0, 600);

      if (!combinedPrompt) {
        res.status(400).json({ error: 'prompt ou productOrOffer requis pour générer le créatif Studio.' });
        return;
      }

      const vertical = mapObjectiveToVertical(productOrOffer, combinedPrompt);
      const baseUrl = resolvePublicBaseUrl(req);
      const db = getDb();
      const now = new Date().toISOString();
      const draftId = randomUUID();
      const jobId = randomUUID();
      const assetId = randomUUID();
      const mediaAssetId = randomUUID();

      ensureAiStudioWallet(bridgeUser.userId);

      // Create an auto-draft bound to this Geniis studio generation
      const draftPayload = {
        draftId,
        source: 'geniis_bridge',
        title: productOrOffer || rawPrompt.slice(0, 64) || 'Créatif Geniis',
        channelType,
        aspectRatio,
        format,
        creative: {
          headline: typeof body.headline === 'string' ? body.headline.slice(0, 80) : productOrOffer.slice(0, 80),
          bodyText: typeof body.bodyText === 'string' ? body.bodyText.slice(0, 400) : combinedPrompt.slice(0, 240),
        },
      };

      db.prepare(`
        INSERT INTO campaign_drafts (id, user_id, mode, current_step, payload_json, updated_at)
        VALUES (?, ?, 'geniis_bridge', 1, ?, ?)
      `).run(draftId, bridgeUser.userId, JSON.stringify(draftPayload), now);

      const studioCommonInput = {
        userId: bridgeUser.userId,
        prompt: combinedPrompt,
        brandName: typeof body.brandName === 'string' ? body.brandName.slice(0, 60) : productOrOffer.slice(0, 40) || undefined,
        headline: typeof body.headline === 'string' ? body.headline.slice(0, 80) : undefined,
        subtitle: typeof body.bodyText === 'string' ? body.bodyText.slice(0, 140) : targetAudience.slice(0, 120) || undefined,
        priceTag: typeof body.priceTag === 'string' ? body.priceTag.slice(0, 36) : undefined,
        ctaLabel: typeof body.ctaLabel === 'string' ? body.ctaLabel.slice(0, 36) : 'Découvrir',
        vertical: vertical as never,
        aspectRatio,
        preserveProductPixels: true,
        removeBackground: true,
        productImageBase64: typeof body.productImageBase64 === 'string' ? body.productImageBase64 : undefined,
        channelScope: channelType,
      };

      let generated;
      if (body.productImageBase64) {
        generated = await generateStudioVisualAsset({
          ...studioCommonInput,
          mode: 'studio_shot_local',
        });
      } else {
        try {
          generated = await generateStudioVisualAsset({
            ...studioCommonInput,
            mode: 'prompt',
          });
        } catch (aiErr) {
          const msg = aiErr instanceof Error ? aiErr.message : '';
          if (msg.includes('FAL_KEY') || msg.includes('FLUX') || msg.includes('non configurée')) {
            generated = await generateStudioVisualAsset({
              ...studioCommonInput,
              mode: 'prompt_local',
              renderEngine: 'internal',
            });
          } else {
            throw aiErr;
          }
        }
      }

      const resolvedHeadline =
        (typeof body.headline === 'string' && body.headline.trim()) ||
        generated.artDirection.headline ||
        productOrOffer ||
        'Offre spéciale';
      const resolvedBodyText =
        (typeof body.bodyText === 'string' && body.bodyText.trim()) ||
        generated.artDirection.subtitle ||
        combinedPrompt.slice(0, 220);

      let finalBuffer = generated.cleanBuffer;
      let finalMime = 'image/png';
      let finalExt = 'png';
      let finalAssetKind: 'image' | 'video' = 'image';
      let finalDurationSec: number | null = null;
      let finalWidth = generated.width;
      let finalHeight = generated.height;
      let finalThumbnailB64 = generated.thumbnailBase64;
      let finalMode = 'prompt';

      if (format === 'product_animation' || format === 'video_ad') {
        const synth = await synthesizeStudioAudioBuffer({
          mood: 'afrobeats_upbeat',
          durationSec: 10,
          trackType: 'musique',
        });
        const composed = await compose25DCommercialVideo({
          imageBuffer: generated.cleanBuffer,
          audioBuffer: synth.buffer,
          aspectRatio,
          durationSec: 10,
          motionPreset: format === 'video_ad' ? 'promo_pulse' : 'parallax_float',
        });
        finalBuffer = composed.buffer;
        finalMime = 'video/mp4';
        finalExt = 'mp4';
        finalAssetKind = 'video';
        finalDurationSec = composed.durationSec;
        finalWidth = composed.width;
        finalHeight = composed.height;
        finalThumbnailB64 = composed.thumbnailBase64 || generated.thumbnailBase64;
        finalMode = 'video_compose';
      }

      const optimized = await optimizeMediaBufferBeforeCloudflare({
        buffer: finalBuffer,
        mimeType: finalMime,
        resourceType: finalAssetKind,
      });

      const objectKey = `whatsads/ads/${bridgeUser.userId}/${mediaAssetId}_geniis_bridge.${optimized.extension || finalExt}`;
      const r2Upload = await uploadBufferToCloudflareR2({
        key: objectKey,
        buffer: optimized.buffer,
        contentType: optimized.mimeType,
      });

      const fallbackPublicPath = `/api/v1/campaigns/media/asset/${mediaAssetId}`;
      const storedUrl = r2Upload.uploaded && r2Upload.publicUrl ? r2Upload.publicUrl : fallbackPublicPath;
      const absoluteMediaUrl = storedUrl.startsWith('http') ? storedUrl : `${baseUrl}${storedUrl}`;
      const sha256Hash = createHash('sha256').update(optimized.buffer).digest('hex');
      const expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();

      withTransaction((txDb) => {
        txDb.prepare(`
          INSERT INTO media_assets (
            id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
            data_base64, resource_type, mime_type, size_bytes, moderation_status,
            expires_at, storage_tier, sha256_hash, storage_purged, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, 'approved', ?, '30_days_campaign_retention', ?, 0, ?)
        `).run(
          mediaAssetId,
          bridgeUser.userId,
          r2Upload.provider,
          objectKey,
          storedUrl,
          finalAssetKind === 'image' ? storedUrl : null,
          optimized.resourceType,
          optimized.mimeType,
          optimized.compressedBytes,
          expiresAt,
          sha256Hash,
          now
        );

        txDb.prepare(`
          INSERT INTO ai_studio_jobs (
            id, user_id, campaign_id, draft_id, mode, business_vertical, aspect_ratio,
            prompt_text, preserve_product_pixels, status, provider_used, cost_credits, is_free_trial, created_at, completed_at
          ) VALUES (?, ?, NULL, ?, ?, ?, ?, ?, 1, 'completed', ?, 0, 0, ?, ?)
        `).run(
          jobId,
          bridgeUser.userId,
          draftId,
          finalMode,
          vertical,
          aspectRatio,
          combinedPrompt,
          `geniis_bridge:${generated.providerUsed}`,
          now,
          now
        );

        txDb.prepare(`
          INSERT INTO ai_studio_assets (
            id, job_id, user_id, campaign_id, draft_id, asset_kind, title, mode, aspect_ratio,
            mime_type, width, height, duration_sec, size_bytes, status, is_free_preview,
            thumbnail_preview_base64, unlocked_media_asset_id, unlocked_url,
            expires_at, storage_purged, metadata_json, created_at, unlocked_at
          ) VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unlocked', 0, ?, ?, ?, ?, 0, ?, ?, ?)
        `).run(
          assetId,
          jobId,
          bridgeUser.userId,
          draftId,
          finalAssetKind,
          resolvedHeadline.slice(0, 80),
          finalMode,
          aspectRatio,
          optimized.mimeType,
          finalWidth,
          finalHeight,
          finalDurationSec,
          optimized.compressedBytes,
          finalThumbnailB64 || null,
          mediaAssetId,
          storedUrl,
          expiresAt,
          JSON.stringify({
            source: 'geniis_bridge',
            channelType,
            format,
            headline: resolvedHeadline,
            bodyText: resolvedBodyText,
            artDirection: generated.artDirection,
          }),
          now,
          now
        );

        txDb.prepare(
          'UPDATE ai_studio_wallets SET total_generations = total_generations + 1, updated_at = ? WHERE user_id = ?'
        ).run(now, bridgeUser.userId);
      });

      schedulePostgresTablesSync(
        ['campaign_drafts', 'media_assets', 'ai_studio_jobs', 'ai_studio_assets', 'ai_studio_wallets'],
        250
      );

      res.status(201).json({
        assetId,
        mediaAssetId,
        draftId,
        mediaUrl: absoluteMediaUrl,
        mediaType: finalAssetKind,
        aspectRatio,
        width: finalWidth,
        height: finalHeight,
        durationSec: finalDurationSec,
        headline: resolvedHeadline,
        bodyText: resolvedBodyText,
        status: 'ready',
      });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erreur génération créative AI Studio Bridge.',
      });
    }
  }
);

// ---------------------------------------------------------------------------
// 3) PRE-FILL CAMPAIGN & CREATE WALLET CHECKOUT INTENT (GENIIS)
// ---------------------------------------------------------------------------

// POST /api/v1/bridge/geniis/prepare-campaign
bridgeRouter.post(
  '/geniis/prepare-campaign',
  authenticateBridgeBearer('campaigns:write'),
  async (req: BridgeBearerRequest, res: Response) => {
    try {
      await ensureDynamicConfigFreshFromSupabase();
      const bridgeUser = req.bridgeAuth!;

      const rawBody =
        (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {});
      const sigHeader =
        typeof req.headers['x-geniis-signature'] === 'string'
          ? req.headers['x-geniis-signature']
          : undefined;
      const requireHmac = process.env.GENIIS_REQUIRE_HMAC_ON_BEARER === 'true';
      if (
        !verifyInboundGeniisHmacSignature({
          rawBody,
          signatureHeader: sigHeader,
          clientId: bridgeUser.clientId,
          requireSignature: requireHmac,
          method: req.method,
          path: req.originalUrl,
          timestampHeader:
            typeof req.headers['x-geniis-timestamp'] === 'string'
              ? req.headers['x-geniis-timestamp']
              : undefined,
        })
      ) {
        res.status(401).json({
          error: requireHmac && !sigHeader
            ? 'Signature HMAC X-Geniis-Signature requise.'
            : 'Signature HMAC X-Geniis-Signature invalide.',
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const title = String(body.title || '').trim().slice(0, 120);
      if (title.length < 3) {
        res.status(400).json({ error: 'Titre de campagne requis (min. 3 caractères).' });
        return;
      }

      const objective = String(body.objective || 'sales').trim().slice(0, 40) || 'sales';
      const channelType =
        String(body.channelType || 'whatsapp_status').trim().toLowerCase().slice(0, 40) ||
        'whatsapp_status';
      const billingModelRaw = String(body.billingModel || 'CPV').trim().toUpperCase();
      const billingModel = ['CPV', 'CPC', 'CPM', 'CPA', 'CPL', 'CPD', 'FORFAIT'].includes(billingModelRaw)
        ? billingModelRaw
        : 'CPV';
      const durationDays = Math.max(1, Math.min(90, Math.round(Number(body.durationDays || 7))));

      const db = getDb();
      const userCountryRow = db
        .prepare('SELECT country_code FROM users WHERE id = ?')
        .get(bridgeUser.userId) as { country_code: string } | undefined;
      const fallbackCountry = (userCountryRow?.country_code || 'BJ').toUpperCase();

      const targetCountriesArray = Array.isArray(body.targetCountries)
        ? body.targetCountries
            .map((c) => String(c || '').trim().toUpperCase())
            .filter((c) => /^[A-Z]{2}$/.test(c))
        : typeof body.targetCountries === 'string' && body.targetCountries.trim()
        ? body.targetCountries
            .split(',')
            .map((c) => c.trim().toUpperCase())
            .filter((c) => /^[A-Z]{2}$/.test(c))
        : [fallbackCountry];
      if (targetCountriesArray.length === 0) targetCountriesArray.push(fallbackCountry);
      const primaryCountry = resolvePrimaryTargetingCountry(targetCountriesArray, fallbackCountry);

      const city = body.city ? String(body.city).trim().slice(0, 64) : undefined;
      const ageBracket = body.ageBracket ? String(body.ageBracket).trim().slice(0, 24) : undefined;
      const gender = body.gender ? String(body.gender).trim().slice(0, 24) : undefined;
      const interest = body.interest ? String(body.interest).trim().slice(0, 48) : undefined;

      const advertiserCurrency = getUserPrimaryCurrency(
        bridgeUser.userId,
        getDefaultCurrencyForCountryCode(primaryCountry)
      );

      const pricing = resolveCampaignPricing({
        countryCode: primaryCountry,
        targetCountries: targetCountriesArray,
        billingCurrency: advertiserCurrency,
        city: city || 'ALL',
        ageBracket: ageBracket || 'ALL',
        gender: gender || 'ALL',
        interest: interest || 'ALL',
        channelType,
        billingModel,
        userRole: bridgeUser.userRole,
      });

      const unitPriceMinor = Math.max(
        1,
        Math.round(Number(pricing.effectiveRecommendedMinor || pricing.minRateMinor || 10))
      );

      // Compute estimated campaign cost respecting minimum volume rules
      let defaultRecommendedBudget = unitPriceMinor * 100;
      if (billingModel === 'CPV') {
        defaultRecommendedBudget = Math.ceil(unitPriceMinor * MIN_VIEWS_FOR_CPV_CPM);
      } else if (billingModel === 'CPM') {
        defaultRecommendedBudget = Math.ceil(unitPriceMinor * Math.max(1, MIN_VIEWS_FOR_CPV_CPM / 1000));
      } else if (billingModel === 'CPC') {
        defaultRecommendedBudget = unitPriceMinor * 100;
      } else if (billingModel === 'CPA' || billingModel === 'CPL') {
        defaultRecommendedBudget = unitPriceMinor * 25;
      } else if (billingModel === 'CPD' || billingModel === 'FORFAIT') {
        defaultRecommendedBudget = unitPriceMinor * durationDays;
      }

      const requestedBudget =
        Number.isFinite(Number(body.budgetTotalMinor)) && Number(body.budgetTotalMinor) > 0
          ? Math.round(Number(body.budgetTotalMinor))
          : defaultRecommendedBudget;

      const minBudgetFloor =
        billingModel === 'CPV'
          ? Math.ceil(unitPriceMinor * MIN_VIEWS_FOR_CPV_CPM)
          : billingModel === 'CPM'
          ? Math.ceil(unitPriceMinor)
          : Math.max(100, unitPriceMinor * 5);

      const estimatedCostMinor = Math.max(requestedBudget, minBudgetFloor);

      // Validate creative & resolve Studio asset if provided
      const rawCreative =
        body.creative && typeof body.creative === 'object'
          ? (body.creative as Record<string, unknown>)
          : {};
      const aiStudioAssetId =
        typeof rawCreative.aiStudioAssetId === 'string' && rawCreative.aiStudioAssetId.trim()
          ? rawCreative.aiStudioAssetId.trim().slice(0, 64)
          : null;

      let resolvedMediaUrl =
        typeof rawCreative.mediaUrl === 'string' ? rawCreative.mediaUrl.trim().slice(0, 500) : '';
      let resolvedMediaType: 'image' | 'video' | 'text' = 'image';

      if (aiStudioAssetId) {
        const assetRow = db
          .prepare(
            'SELECT id, asset_kind, unlocked_url, unlocked_media_asset_id FROM ai_studio_assets WHERE id = ? AND user_id = ?'
          )
          .get(aiStudioAssetId, bridgeUser.userId) as
          | {
              id: string;
              asset_kind: string;
              unlocked_url: string | null;
              unlocked_media_asset_id: string | null;
            }
          | undefined;
        if (assetRow) {
          if (assetRow.asset_kind === 'video') resolvedMediaType = 'video';
          if (!resolvedMediaUrl && assetRow.unlocked_url) {
            resolvedMediaUrl = assetRow.unlocked_url;
          } else if (!resolvedMediaUrl && assetRow.unlocked_media_asset_id) {
            resolvedMediaUrl = `/api/v1/campaigns/media/asset/${assetRow.unlocked_media_asset_id}`;
          }
        }
      }

      if (!resolvedMediaUrl) {
        resolvedMediaType = 'text';
      } else if (/\.(mp4|mov|webm)(\?|$)/i.test(resolvedMediaUrl)) {
        resolvedMediaType = 'video';
      }

      const publicBaseForStore = resolvePublicBaseUrl(req);
      let explicitStoreDestUrl = '';
      if (typeof body.storefrontSlug === 'string' && body.storefrontSlug.trim()) {
        explicitStoreDestUrl = `${publicBaseForStore}/vitrine/${encodeURIComponent(body.storefrontSlug.trim())}`;
      } else if (typeof body.storefrontId === 'string' && body.storefrontId.trim()) {
        const ownBiz = listUserBusinesses(bridgeUser.userId).find((b) => b.id === String(body.storefrontId).trim());
        if (ownBiz) {
          explicitStoreDestUrl = `${publicBaseForStore}/vitrine/${encodeURIComponent(ownBiz.slug)}`;
        }
      }

      const creativePayload = {
        headline: String(rawCreative.headline || title).trim().slice(0, 140),
        bodyText: String(rawCreative.bodyText || '').trim().slice(0, 600),
        ctaText: String(rawCreative.ctaText || (explicitStoreDestUrl ? 'Commander sur WhatsApp' : 'Découvrir')).trim().slice(0, 60),
        destinationUrl:
          typeof rawCreative.destinationUrl === 'string' && rawCreative.destinationUrl.trim()
            ? rawCreative.destinationUrl.trim().slice(0, 500)
            : explicitStoreDestUrl || 'https://geniis.app',
        mediaType: resolvedMediaType,
        mediaUrl: resolvedMediaUrl,
        studioAssetIds: aiStudioAssetId ? [aiStudioAssetId] : [],
      };

      // Validate targeting & brand safety rules
      const targeting = buildBridgeTargetingGroup({
        targetCountries: targetCountriesArray,
        city,
        ageBracket,
        gender,
        interest,
      });
      const targetCheck = validateTargeting(primaryCountry, targeting);
      if (!targetCheck.valid) {
        res.status(400).json({ error: targetCheck.errors.join(' '), details: targetCheck });
        return;
      }

      const safetyRules = db
        .prepare('SELECT pattern, reason FROM brand_safety_rules WHERE active = 1')
        .all() as Array<{ pattern: string; reason: string }>;
      const combinedText =
        `${title} ${creativePayload.headline} ${creativePayload.bodyText} ${creativePayload.destinationUrl}`.toLowerCase();
      for (const rule of safetyRules) {
        if (combinedText.includes(rule.pattern.toLowerCase())) {
          res.status(400).json({ error: `Brand Safety Center : contenu bloqué (${rule.reason})` });
          return;
        }
      }

      const webhookCallbackUrl = validateWebhookCallbackUrl(body.webhookCallbackUrl);
      const geniisOrganizationId =
        typeof body.geniisOrganizationId === 'string' && body.geniisOrganizationId.trim()
          ? body.geniisOrganizationId.trim().slice(0, 128)
          : null;

      const draftId = randomUUID();
      const intentId = randomUUID();
      const now = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();

      const draftPayload = {
        draftId,
        intentId,
        source: 'geniis_bridge',
        geniisOrganizationId,
        title,
        objective,
        channelType,
        billingModel,
        countryCode: primaryCountry,
        targetCountries: targetCountriesArray,
        city: city || null,
        ageBracket: ageBracket || null,
        gender: gender || null,
        interest: interest || null,
        targeting,
        targetingSummary: targetCheck.naturalLanguageSummary,
        creative: creativePayload,
        unitPriceMinor,
        estimatedCostMinor,
        currency: pricing.currency,
        durationDays,
        pricingRuleId: pricing.rule?.id || null,
      };

      withTransaction((txDb) => {
        txDb.prepare(`
          INSERT INTO campaign_drafts (id, user_id, mode, current_step, payload_json, updated_at)
          VALUES (?, ?, 'geniis_bridge', 3, ?, ?)
        `).run(draftId, bridgeUser.userId, JSON.stringify(draftPayload), now);

        txDb.prepare(`
          INSERT INTO bridge_checkout_intents (
            id, client_id, user_id, draft_id, campaign_id, geniis_organization_id,
            webhook_callback_url, title, objective, channel_type, billing_model,
            country_code, currency, estimated_cost_minor, unit_price_minor,
            payload_json, status, expires_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_checkout', ?, ?, ?)
        `).run(
          intentId,
          bridgeUser.clientId,
          bridgeUser.userId,
          draftId,
          geniisOrganizationId,
          webhookCallbackUrl,
          title,
          objective,
          channelType,
          billingModel,
          primaryCountry,
          pricing.currency,
          estimatedCostMinor,
          unitPriceMinor,
          JSON.stringify(draftPayload),
          expiresAt,
          now,
          now
        );
      });

      logAudit({
        actorUserId: bridgeUser.userId,
        actorRole: bridgeUser.userRole,
        action: 'BRIDGE_CAMPAIGN_PREPARED',
        targetType: 'bridge_checkout_intent',
        targetId: intentId,
        details: { draftId, channelType, billingModel, estimatedCostMinor, currency: pricing.currency },
      });
      schedulePostgresTablesSync(
        ['campaign_drafts', 'bridge_checkout_intents', 'audit_logs'],
        250
      );

      const worthPrediction = predictCampaignWorthDeliverables({
        budgetTotalMinor: estimatedCostMinor,
        unitPriceMinor,
        currency: pricing.currency,
        countryCode: primaryCountry,
        channelType,
        billingModel,
        durationDays,
      });

      const baseUrl = resolvePublicBaseUrl(req);
      res.status(201).json({
        draftId,
        intentId,
        checkoutUrl: `${baseUrl}/bridge/checkout?intent=${encodeURIComponent(intentId)}`,
        estimatedCostMinor,
        unitPriceMinor,
        currency: pricing.currency,
        expiresAt,
        worthPrediction,
      });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erreur préparation campagne Geniis Bridge.',
      });
    }
  }
);

// ---------------------------------------------------------------------------
// 4) NATIVE WHATSADS CHECKOUT VIEW ENDPOINTS (/bridge/checkout?intent=...)
// ---------------------------------------------------------------------------

// GET /api/v1/bridge/checkout/intents/:intentId
bridgeRouter.get('/checkout/intents/:intentId', authenticateSession, async (req: AuthRequest, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase(
    `bridge_intent_${req.params.intentId}`,
    ['bridge_checkout_intents', 'campaign_drafts', 'wallets', 'campaigns', 'users'],
    5_000
  );

  const db = getDb();
  const intent = db
    .prepare('SELECT * FROM bridge_checkout_intents WHERE id = ?')
    .get(req.params.intentId) as
    | {
        id: string;
        client_id: string;
        user_id: string;
        draft_id: string;
        campaign_id: string | null;
        geniis_organization_id: string | null;
        webhook_callback_url: string | null;
        title: string;
        objective: string;
        channel_type: string;
        billing_model: string;
        country_code: string;
        currency: string;
        estimated_cost_minor: number;
        unit_price_minor: number;
        payload_json: string;
        status: string;
        expires_at: string;
        created_at: string;
        submitted_at: string | null;
      }
    | undefined;

  if (!intent) {
    res.status(404).json({ error: 'Intention de campagne Geniis introuvable.' });
    return;
  }

  const isAdmin = ADMIN_ROLES.includes(req.user!.role);
  if (intent.user_id !== req.user!.id && !isAdmin) {
    res.status(403).json({
      error:
        'Cette intention de paiement appartient à un autre compte Annonceur WhatsAds. Connectez-vous avec le compte lié sur Geniis.',
    });
    return;
  }

  let parsedPayload: Record<string, unknown> = {};
  try {
    parsedPayload = JSON.parse(intent.payload_json || '{}') as Record<string, unknown>;
  } catch {}

  const currency = normalizeCurrencyCode(intent.currency || 'XOF');
  ensureUserWallet('advertiser', intent.user_id, currency);
  const wallet = db
    .prepare("SELECT available_minor, reserved_minor, currency FROM wallets WHERE owner_type = 'advertiser' AND owner_id = ? AND currency = ?")
    .get(intent.user_id, currency) as
    | { available_minor: number; reserved_minor: number; currency: string }
    | undefined;

  const userRow = db
    .prepare('SELECT id, email, full_name, role, email_verified, mfa_enabled FROM users WHERE id = ?')
    .get(req.user!.id) as
    | {
        id: string;
        email: string;
        full_name: string;
        role: string;
        email_verified: number;
        mfa_enabled: number;
      }
    | undefined;

  const finStatus = getFinancialSecurityStatus(req.user!.id);

  const paymentMethods = db
    .prepare(`
      SELECT id, code, name, provider_type, gateway_provider, supported_currencies_json, instructions, min_amount_minor, max_amount_minor
      FROM advertiser_payment_methods
      WHERE active = 1
      ORDER BY sort_order ASC, name ASC
    `)
    .all();

  const availableMinor = Number(wallet?.available_minor || 0);
  const requiredMinor = Number(intent.estimated_cost_minor || 0);
  const isExpired =
    intent.status === 'pending_checkout' && new Date(intent.expires_at).getTime() <= Date.now();

  const durationDays = Number(parsedPayload?.durationDays || 7);
  const worthPrediction = predictCampaignWorthDeliverables({
    budgetTotalMinor: requiredMinor,
    unitPriceMinor: Number(intent.unit_price_minor || 0),
    currency,
    countryCode: intent.country_code,
    channelType: intent.channel_type,
    billingModel: intent.billing_model,
    durationDays: Number.isFinite(durationDays) ? durationDays : 7,
  });

  res.json({
    intent: {
      id: intent.id,
      draftId: intent.draft_id,
      campaignId: intent.campaign_id,
      geniisOrganizationId: intent.geniis_organization_id,
      title: intent.title,
      objective: intent.objective,
      channelType: intent.channel_type,
      billingModel: intent.billing_model,
      countryCode: intent.country_code,
      currency,
      estimatedCostMinor: requiredMinor,
      unitPriceMinor: Number(intent.unit_price_minor || 0),
      status: isExpired ? 'expired' : intent.status,
      expiresAt: intent.expires_at,
      submittedAt: intent.submitted_at,
      createdAt: intent.created_at,
      postMessageOrigin: resolveCampaignOriginForPostMessage(intent.webhook_callback_url),
      payload: parsedPayload,
    },
    worthPrediction,
    wallet: {
      availableMinor,
      reservedMinor: Number(wallet?.reserved_minor || 0),
      currency,
      sufficient: availableMinor >= requiredMinor,
      shortfallMinor: Math.max(0, requiredMinor - availableMinor),
    },
    advertiser: {
      id: userRow?.id || req.user!.id,
      email: userRow?.email || req.user!.email,
      displayName: userRow?.full_name || '',
      role: userRow?.role || req.user!.role,
      hasFinancePin: finStatus.hasPin,
      mfaEnabled: finStatus.mfaEnabled,
      emailVerified: finStatus.canUseEmailOtp || Boolean(userRow?.email_verified),
      hasPasskey: finStatus.passkeyCount > 0,
    },
    paymentMethods,
  });
});

// POST /api/v1/bridge/checkout/intents/:intentId/submit
bridgeRouter.post('/checkout/intents/:intentId/submit', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      `bridge_submit_${req.params.intentId}`,
      ['bridge_checkout_intents', 'wallets', 'users', 'system_settings', 'brand_safety_rules'],
      3_000
    );

    const db = getDb();
    const intent = db
      .prepare('SELECT * FROM bridge_checkout_intents WHERE id = ?')
      .get(req.params.intentId) as
      | {
          id: string;
          client_id: string;
          user_id: string;
          draft_id: string;
          campaign_id: string | null;
          geniis_organization_id: string | null;
          webhook_callback_url: string | null;
          title: string;
          objective: string;
          channel_type: string;
          billing_model: string;
          country_code: string;
          currency: string;
          estimated_cost_minor: number;
          unit_price_minor: number;
          payload_json: string;
          status: string;
          expires_at: string;
        }
      | undefined;

    if (!intent) {
      res.status(404).json({ error: 'Intention de campagne introuvable.' });
      return;
    }

    const isAdminActor = ADMIN_ROLES.includes(req.user!.role);
    if (intent.user_id !== req.user!.id && !isAdminActor) {
      res.status(403).json({ error: 'Accès refusé à cette intention de paiement.' });
      return;
    }
    if (!isAdvertiserEligibleRole(req.user!.role)) {
      res.status(403).json({ error: 'Seuls les comptes Annonceurs ou Agences peuvent valider un paiement campagne.' });
      return;
    }
    if (intent.status !== 'pending_checkout') {
      res.status(409).json({
        error: `Cette intention a déjà été traitée (statut : ${intent.status}).`,
        campaignId: intent.campaign_id,
        status: intent.status,
      });
      return;
    }
    if (new Date(intent.expires_at).getTime() <= Date.now()) {
      res.status(410).json({ error: 'Cette intention de paiement Geniis a expiré. Veuillez relancer depuis Geniis.' });
      return;
    }

    const body = (req.body || {}) as Record<string, unknown>;
    const currency = normalizeCurrencyCode(intent.currency || 'XOF');
    const requestedBudget =
      body.budgetTotalMinor !== undefined && Number(body.budgetTotalMinor) > 0
        ? Math.round(Number(body.budgetTotalMinor))
        : Number(intent.estimated_cost_minor || 0);
    const unitPriceMinor = Math.max(1, Math.round(Number(intent.unit_price_minor || 1)));
    const bmUpper = String(intent.billing_model || 'CPV').toUpperCase();

    if ((bmUpper === 'CPV' || bmUpper === 'CPM') && requestedBudget < Math.ceil(unitPriceMinor * (bmUpper === 'CPV' ? MIN_VIEWS_FOR_CPV_CPM : 1))) {
      const policy = getCurrencyPricingPolicy(currency);
      const minRequired =
        bmUpper === 'CPV'
          ? Math.ceil(Math.max(unitPriceMinor, policy.minCpvMinor) * MIN_VIEWS_FOR_CPV_CPM)
          : Math.ceil(Math.max(unitPriceMinor, policy.minCpmMinor));
      res.status(400).json({
        error: `Budget minimum requis pour ${bmUpper} : ${minRequired.toLocaleString('fr-FR')} ${currency}.`,
      });
      return;
    }

    // Enforce Admin killswitches
    const ksCamp = db
      .prepare("SELECT value FROM system_settings WHERE key = 'killswitch_campaigns_launch'")
      .get() as { value: string } | undefined;
    if (ksCamp?.value === 'true' && !isAdminActor) {
      res.status(503).json({ error: 'La soumission de nouvelles campagnes est temporairement suspendue par la modération.' });
      return;
    }
    const ksChan = db
      .prepare('SELECT value FROM system_settings WHERE key = ?')
      .get(`killswitch_${intent.channel_type}`) as { value: string } | undefined;
    if (ksChan?.value === 'true' && !isAdminActor) {
      res.status(503).json({ error: `Le canal "${intent.channel_type}" est temporairement en maintenance.` });
      return;
    }

    // Check Wallet Balance
    ensureUserWallet('advertiser', intent.user_id, currency);
    const advWallet = db
      .prepare("SELECT available_minor FROM wallets WHERE owner_type = 'advertiser' AND owner_id = ? AND currency = ?")
      .get(intent.user_id, currency) as { available_minor?: number } | undefined;
    const currentAvailable = Number(advWallet?.available_minor || 0);
    if (currentAvailable < requestedBudget) {
      res.status(402).json({
        error: `Solde insuffisant pour sécuriser ce budget (${currentAvailable} ${currency} disponible, ${requestedBudget} ${currency} requis).`,
        code: 'INSUFFICIENT_WALLET_BALANCE',
        requiredAmountMinor: requestedBudget,
        availableMinor: currentAvailable,
        shortfallMinor: requestedBudget - currentAvailable,
        currency,
      });
      return;
    }

    // Verify Financial Security Auth (PIN / Email OTP / MFA TOTP / Passkey)
    const finCheck = verifyFinancialWithdrawalAuth({
      userId: req.user!.id,
      payoutPin:
        typeof body.payoutPin === 'string'
          ? body.payoutPin
          : typeof body.pin === 'string'
          ? body.pin
          : undefined,
      emailOtpCode:
        typeof body.emailOtpCode === 'string'
          ? body.emailOtpCode
          : typeof body.emailOtp === 'string'
          ? body.emailOtp
          : undefined,
      totpCode:
        typeof body.totpCode === 'string'
          ? body.totpCode
          : typeof body.mfaCode === 'string'
          ? body.mfaCode
          : undefined,
      financePasskeyToken:
        typeof body.financePasskeyToken === 'string' ? body.financePasskeyToken : undefined,
    });
    if (!finCheck.verified) {
      res.status(403).json({
        error: finCheck.reason || 'Validation de sécurité financière requise (PIN / OTP / MFA / Passkey).',
        code: finCheck.missing ? 'FINANCE_SECURITY_SETUP_REQUIRED' : 'FINANCE_SECURITY_INVALID',
        requiresSetup: Boolean(finCheck.missing),
        methods: finCheck.methods,
      });
      return;
    }

    let parsedPayload: Record<string, unknown> = {};
    try {
      parsedPayload = JSON.parse(intent.payload_json || '{}') as Record<string, unknown>;
    } catch {}

    const creative =
      parsedPayload.creative && typeof parsedPayload.creative === 'object'
        ? (parsedPayload.creative as Record<string, unknown>)
        : {};
    const targeting =
      parsedPayload.targeting && typeof parsedPayload.targeting === 'object'
        ? (parsedPayload.targeting as TargetingGroup)
        : { id: 'root', logic: 'AND' as const, conditions: [] };
    const durationDays = Math.max(
      1,
      Math.min(90, Math.round(Number(parsedPayload.durationDays || 7)))
    );

    const targetCheck = validateTargeting(intent.country_code, targeting);
    if (!targetCheck.valid) {
      res.status(400).json({ error: targetCheck.errors.join(' ') });
      return;
    }

    const campaignId = randomUUID();
    const now = new Date().toISOString();
    const endDate = new Date(Date.now() + durationDays * 24 * 3600 * 1000).toISOString();
    const splitCfg = computeEffectiveCommissionBps(bmUpper);
    const escrowCertificateCode = `ESC-${campaignId.slice(0, 8).toUpperCase()}`;

    const proofMode =
      intent.channel_type === 'tiktok' && ['CPV', 'CPM'].includes(bmUpper)
        ? 'WHATSADS_TIKTOK_P3'
        : intent.channel_type === 'tiktok'
        ? 'WHATSADS_TIKTOK_ATTRIBUTION'
        : intent.channel_type === 'youtube'
        ? 'WHATSADS_YOUTUBE_P3'
        : intent.channel_type === 'whatsapp_status' && ['CPV', 'CPM'].includes(bmUpper)
        ? 'WHATSADS_P3_ESCROW'
        : intent.channel_type === 'whatsapp_status'
        ? 'WHATSADS_HYBRID'
        : 'STANDARD_P4';
    const reqLevel = ['WHATSADS_P3_ESCROW', 'WHATSADS_TIKTOK_P3', 'WHATSADS_YOUTUBE_P3'].includes(
      proofMode
    )
      ? 'P3'
      : 'P4';

    withTransaction((txDb) => {
      // Atomic single-submission guard inside transaction (before setting campaign_id FK)
      const claimIntent = txDb
        .prepare(`
          UPDATE bridge_checkout_intents
          SET status = 'processing_checkout',
              updated_at = ?
          WHERE id = ? AND status = 'pending_checkout'
        `)
        .run(now, intent.id);
      if (claimIntent.changes !== 1) {
        throw new Error('Intention déjà validée simultanément.');
      }

      txDb.prepare(`
        INSERT INTO campaigns (
          id, advertiser_user_id, organization_id, client_id, client_name, title, mode, objective,
          billing_model, channel_type, currency, budget_total_minor, unit_price_minor, commission_bps,
          escrow_certificate_code, country_code, targeting_json, targeting_summary, creative_json,
          variants_json, moderation_status, status, duration_days, start_date, end_date,
          created_at, updated_at
        ) VALUES (?, ?, NULL, NULL, ?, ?, 'geniis_bridge', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '[]', 'pending_review', 'submitted_for_approval', ?, ?, ?, ?, ?)
      `).run(
        campaignId,
        intent.user_id,
        intent.geniis_organization_id ? `Geniis Org ${intent.geniis_organization_id}` : 'Geniis Bridge',
        intent.title,
        intent.objective,
        bmUpper,
        intent.channel_type,
        currency,
        requestedBudget,
        unitPriceMinor,
        splitCfg.commissionBps,
        escrowCertificateCode,
        intent.country_code,
        JSON.stringify(targeting),
        targetCheck.naturalLanguageSummary,
        JSON.stringify(creative),
        durationDays,
        now,
        endDate,
        now,
        now
      );

      // Debit available wallet -> reserved escrow bucket (double-entry ledger)
      reserveCampaignBudget({
        advertiserUserId: intent.user_id,
        campaignId,
        currency,
        amountMinor: requestedBudget,
      });

      txDb.prepare(`
        UPDATE bridge_checkout_intents
        SET status = 'submitted_for_approval',
            campaign_id = ?,
            estimated_cost_minor = ?,
            submitted_at = ?,
            updated_at = ?
        WHERE id = ?
      `).run(campaignId, requestedBudget, now, now, intent.id);

      txDb.prepare(`
        INSERT OR IGNORE INTO worth_campaign_profiles (
          id, campaign_id, proof_mode, required_proof_level, schedule_preset,
          max_billable_views_cap, min_authenticity_score, policy_version, status, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'standard_6h_18h_24h', NULL, 75, 'v1.0.0', 'active', ?, ?)
      `).run(randomUUID(), campaignId, proofMode, reqLevel, now, now);

      // Link any attached AI Studio assets to this newly submitted campaign
      const studioIds = Array.isArray(creative.studioAssetIds)
        ? (creative.studioAssetIds as string[])
        : [];
      for (const sid of studioIds) {
        if (typeof sid === 'string' && sid.trim()) {
          txDb
            .prepare('UPDATE ai_studio_assets SET campaign_id = ? WHERE id = ? AND user_id = ?')
            .run(campaignId, sid.trim(), intent.user_id);
        }
      }
      txDb
        .prepare('UPDATE ai_studio_assets SET campaign_id = COALESCE(campaign_id, ?) WHERE draft_id = ? AND user_id = ?')
        .run(campaignId, intent.draft_id, intent.user_id);
      txDb
        .prepare('UPDATE ai_studio_jobs SET campaign_id = COALESCE(campaign_id, ?) WHERE draft_id = ? AND user_id = ?')
        .run(campaignId, intent.draft_id, intent.user_id);
    });

    // Generate default Tracking WhatsAds link
    const appBaseUrl = resolvePublicBaseUrl(req);
    let safeDestinationUrl = 'https://whatsads.app';
    if (typeof creative.destinationUrl === 'string') {
      try {
        const parsedDest = new URL(creative.destinationUrl);
        if (parsedDest.protocol === 'http:' || parsedDest.protocol === 'https:') {
          safeDestinationUrl = parsedDest.toString();
        }
      } catch {}
    }
    const trackingLink = await createTrackingLink({
      campaignId,
      destinationUrl: safeDestinationUrl,
      appBaseUrl,
    });

    // Notify Admins for Moderation Review + Advertiser confirmation
    const admins = db
      .prepare(
        "SELECT id FROM users WHERE role IN ('super_admin', 'ops_admin', 'moderator', 'superviseur') AND status = 'active'"
      )
      .all() as Array<{ id: string }>;
    if (admins.length > 0) {
      for (const admin of admins) {
        sendNotification({
          userId: admin.id,
          title: `Nouvelle campagne Geniis à modérer : ${intent.title}`,
          body: `Budget séquestré ${requestedBudget.toLocaleString('fr-FR')} ${currency} (${intent.channel_type}). Validation requise avant mise en ligne.`,
          channel: 'in_app',
          dedupKey: `geniis_mod_${campaignId}_${admin.id}`,
          linkView: 'admin',
        });
      }
      broadcastToAdminSockets('campaign:bridge_submitted', {
        campaignId,
        title: intent.title,
        budgetTotalMinor: requestedBudget,
        currency,
      });
    }

    sendNotification({
      userId: intent.user_id,
      title: `Campagne "${intent.title}" soumise avec succès`,
      body: `Budget ${requestedBudget.toLocaleString('fr-FR')} ${currency} bloqué sous séquestre (${escrowCertificateCode}). En attente d’approbation modération.`,
      channel: 'in_app',
      dedupKey: `geniis_sub_${campaignId}`,
      linkView: 'overview',
    });

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: 'BRIDGE_CAMPAIGN_SUBMITTED',
      targetType: 'campaign',
      targetId: campaignId,
      details: {
        intentId: intent.id,
        draftId: intent.draft_id,
        budgetTotalMinor: requestedBudget,
        currency,
        authMethod: finCheck.method || null,
      },
    });

    schedulePostgresTablesSync(
      [
        'bridge_checkout_intents',
        'campaigns',
        'worth_campaign_profiles',
        'tracking_links',
        'wallets',
        'ledger_transactions',
        'ledger_entries',
        'ai_studio_assets',
        'ai_studio_jobs',
        'notifications',
        'audit_logs',
      ],
      200
    );
    invalidatePublicTrustCache();

    // Emit real-time HMAC-SHA256 webhook "campaign.submitted" to Geniis
    triggerBridgeWebhookAsync({
      campaignId,
      event: 'campaign.submitted',
      force: true,
    });

    res.status(201).json({
      ok: true,
      campaignId,
      draftId: intent.draft_id,
      intentId: intent.id,
      status: 'submitted_for_approval',
      moderationStatus: 'pending_review',
      escrowCertificateCode,
      budgetTotalMinor: requestedBudget,
      currency,
      trackingLink,
      postMessageOrigin: resolveCampaignOriginForPostMessage(intent.webhook_callback_url),
    });
  } catch (err: unknown) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Erreur lors de la validation Checkout WhatsAds.',
    });
  }
});

// ---------------------------------------------------------------------------
// 4B) GENIIS ↔ WHATSADS LOCAL STOREFRONTS BRIDGE (/bridge/storefront/new?intent=...)
// ---------------------------------------------------------------------------

// GET /api/v1/bridge/geniis/storefronts (Bearer token with storefronts:read)
bridgeRouter.get(
  '/geniis/storefronts',
  authenticateBridgeBearer('storefronts:read'),
  async (req: BridgeBearerRequest, res: Response) => {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      `bridge_stores_${req.bridgeAuth!.userId}`,
      ['businesses', 'business_products', 'business_orders', 'daily_traffic_rollups'],
      8_000
    );

    const bridgeUser = req.bridgeAuth!;
    const baseUrl = resolvePublicBaseUrl(req).replace(/\/+$/, '');
    const externalBusinessIdFilter =
      typeof req.query.externalBusinessId === 'string' ? req.query.externalBusinessId.trim() : '';
    const geniisOrgFilter =
      typeof req.query.geniisOrganizationId === 'string'
        ? req.query.geniisOrganizationId.trim()
        : typeof req.query.organizationId === 'string'
        ? req.query.organizationId.trim()
        : '';

    const allOwned = listUserBusinesses(bridgeUser.userId);
    const filtered = allOwned.filter((b) => {
      const extBizId = String(b.socialLinks?.geniis_business_id || '');
      if (externalBusinessIdFilter && extBizId !== externalBusinessIdFilter) return false;
      if (geniisOrgFilter && String(b.organizationId || '') !== geniisOrgFilter) return false;
      return true;
    });

    const storefronts = filtered.map((b) => {
      const products = listBusinessProducts(b.id, false);
      const stats30 = getBusinessDashboardStats(b.id, 30);
      const roasSummary = getBusinessRoasSummary(b.id);
      const publicUrl = `${baseUrl}/vitrine/${encodeURIComponent(b.slug)}`;
      const explorerUrl = `${baseUrl}/explorer/${encodeURIComponent(b.countryCode.toLowerCase())}`;
      return {
        id: b.id,
        slug: b.slug,
        publicUrl,
        explorerUrl,
        externalBusinessId: b.socialLinks?.geniis_business_id || null,
        organizationId: b.organizationId,
        businessName: b.businessName,
        category: b.category,
        tagline: b.tagline,
        description: b.description,
        countryCode: b.countryCode,
        city: b.city,
        addressText: b.addressText,
        whatsappPhone: b.whatsappPhone,
        callPhone: b.callPhone,
        emailPublic: b.emailPublic,
        websiteUrl: b.websiteUrl,
        logoUrl: b.logoUrl,
        coverImageUrl: b.coverImageUrl,
        themeColor: b.themeColor,
        currency: b.currency,
        status: b.status,
        deliveryMode: b.deliveryMode,
        deliveryFeeMinor: b.deliveryFeeMinor,
        deliveryFreeThresholdMinor: b.deliveryFreeThresholdMinor,
        deliveryDelayLabel: b.deliveryDelayLabel,
        productCount: products.length,
        featuredProducts: products.slice(0, 6).map((p) => ({
          id: p.id,
          itemType: p.itemType,
          title: p.title,
          priceMinor: p.priceMinor,
          comparePriceMinor: p.comparePriceMinor,
          currency: p.currency,
          imageUrl: p.imageUrl,
          available: p.available,
        })),
        stats30d: {
          views: stats30.views,
          clicks: stats30.clicks,
          whatsappClicks: stats30.whatsappClicks,
          phoneClicks: stats30.phoneClicks,
          leads: stats30.leads,
          ordersCreated: stats30.ordersCreated,
          ordersConfirmed: stats30.ordersConfirmed,
          revenueMinor: stats30.revenueMinor,
        },
        roas: {
          totalConfirmedOrders: roasSummary.totalConfirmedOrders,
          totalConfirmedRevenueMinor: roasSummary.totalConfirmedRevenueMinor,
          totalAttributedSpendMinor: roasSummary.totalAttributedSpendMinor,
          overallRoas: roasSummary.overallRoas,
        },
        createdAt: b.createdAt,
        updatedAt: b.updatedAt,
      };
    });

    res.json({ storefronts });
  }
);

// POST /api/v1/bridge/geniis/storefronts/prepare (Bearer token with storefronts:write)
bridgeRouter.post(
  '/geniis/storefronts/prepare',
  authenticateBridgeBearer('storefronts:write'),
  async (req: BridgeBearerRequest, res: Response) => {
    try {
      await ensureDynamicConfigFreshFromSupabase();
      const bridgeUser = req.bridgeAuth!;

      const rawBody =
        (req as Request & { rawBody?: string }).rawBody ?? JSON.stringify(req.body ?? {});
      const sigHeader =
        typeof req.headers['x-geniis-signature'] === 'string'
          ? req.headers['x-geniis-signature']
          : undefined;
      const requireHmac = process.env.GENIIS_REQUIRE_HMAC_ON_BEARER === 'true';
      if (
        !verifyInboundGeniisHmacSignature({
          rawBody,
          signatureHeader: sigHeader,
          clientId: bridgeUser.clientId,
          requireSignature: requireHmac,
          method: req.method,
          path: req.originalUrl,
          timestampHeader:
            typeof req.headers['x-geniis-timestamp'] === 'string'
              ? req.headers['x-geniis-timestamp']
              : undefined,
        })
      ) {
        res.status(401).json({
          error: requireHmac && !sigHeader
            ? 'Signature HMAC X-Geniis-Signature requise.'
            : 'Signature HMAC X-Geniis-Signature invalide.',
        });
        return;
      }

      const body = (req.body || {}) as Record<string, unknown>;
      const businessName = String(body.businessName || body.name || '').trim().slice(0, 120);
      if (businessName.length < 2) {
        res.status(400).json({ error: 'Nom de l’entreprise requis (min. 2 caractères).' });
        return;
      }

      const externalBusinessId =
        typeof body.externalBusinessId === 'string' && body.externalBusinessId.trim()
          ? body.externalBusinessId.trim().slice(0, 128)
          : null;
      const geniisOrganizationId =
        typeof body.geniisOrganizationId === 'string' && body.geniisOrganizationId.trim()
          ? body.geniisOrganizationId.trim().slice(0, 128)
          : typeof body.organizationId === 'string' && body.organizationId.trim()
          ? body.organizationId.trim().slice(0, 128)
          : null;

      const webhookCallbackUrl = validateWebhookCallbackUrl(body.webhookCallbackUrl);
      const returnUrl = body.returnUrl ? validateWebhookCallbackUrl(body.returnUrl) : null;

      const db = getDb();
      const userRow = db
        .prepare('SELECT country_code FROM users WHERE id = ?')
        .get(bridgeUser.userId) as { country_code?: string } | undefined;
      const countryCode = String(body.countryCode || userRow?.country_code || 'BJ')
        .trim()
        .toUpperCase()
        .slice(0, 2);
      const currency = normalizeCurrencyCode(
        String(body.currency || getDefaultCurrencyForCountryCode(countryCode) || 'XOF')
      );

      // Check if an already linked storefront exists for this externalBusinessId or storefrontId
      const ownBusinesses = listUserBusinesses(bridgeUser.userId);
      const existingLinked =
        (typeof body.storefrontId === 'string' && body.storefrontId.trim()
          ? ownBusinesses.find((b) => b.id === String(body.storefrontId).trim())
          : undefined) ||
        (externalBusinessId
          ? ownBusinesses.find((b) => b.socialLinks?.geniis_business_id === externalBusinessId)
          : undefined);

      const initialProducts = Array.isArray(body.initialProducts)
        ? body.initialProducts.slice(0, 8).map((p: Record<string, unknown>) => ({
            itemType: p?.itemType === 'service' || p?.itemType === 'offer' ? p.itemType : 'product',
            title: String(p?.title || '').trim().slice(0, 120),
            description: String(p?.description || '').trim().slice(0, 600),
            priceMinor: Math.max(0, Math.round(Number(p?.priceMinor || 0))),
            comparePriceMinor:
              p?.comparePriceMinor != null && Number(p.comparePriceMinor) > 0
                ? Math.round(Number(p.comparePriceMinor))
                : null,
            imageUrl: typeof p?.imageUrl === 'string' ? p.imageUrl.trim().slice(0, 500) : '',
            isFeatured: p?.isFeatured !== false,
          }))
        : [];

      const draftId = randomUUID();
      const intentId = randomUUID();
      const now = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();

      const storefrontPrefill = {
        intentType: 'local_storefront',
        externalBusinessId,
        geniisOrganizationId,
        existingBusinessId: existingLinked?.id || null,
        businessName: existingLinked?.businessName || businessName,
        category: String(body.category || existingLinked?.category || 'Commerce général').trim().slice(0, 60),
        tagline: String(body.tagline || existingLinked?.tagline || '').trim().slice(0, 160),
        description: String(body.description || existingLinked?.description || '').trim().slice(0, 1200),
        countryCode: existingLinked?.countryCode || countryCode,
        city: String(body.city || existingLinked?.city || 'Cotonou').trim().slice(0, 60),
        addressText: String(body.addressText || existingLinked?.addressText || '').trim().slice(0, 220),
        whatsappPhone: String(body.whatsappPhone || existingLinked?.whatsappPhone || '').trim().slice(0, 32),
        callPhone: String(body.callPhone || existingLinked?.callPhone || '').trim().slice(0, 32),
        emailPublic: String(body.emailPublic || existingLinked?.emailPublic || '').trim().slice(0, 120),
        websiteUrl: String(body.websiteUrl || existingLinked?.websiteUrl || '').trim().slice(0, 500),
        logoUrl: String(body.logoUrl || existingLinked?.logoUrl || '').trim().slice(0, 500),
        coverImageUrl: String(body.coverImageUrl || existingLinked?.coverImageUrl || '').trim().slice(0, 500),
        themeColor: String(body.themeColor || existingLinked?.themeColor || '#059669').trim().slice(0, 16),
        currency: existingLinked?.currency || currency,
        deliveryMode: String(body.deliveryMode || existingLinked?.deliveryMode || 'both'),
        deliveryFeeMinor:
          body.deliveryFeeMinor != null
            ? Math.max(0, Math.round(Number(body.deliveryFeeMinor)))
            : existingLinked?.deliveryFeeMinor || 0,
        deliveryFreeThresholdMinor:
          body.deliveryFreeThresholdMinor != null
            ? Math.max(0, Math.round(Number(body.deliveryFreeThresholdMinor)))
            : existingLinked?.deliveryFreeThresholdMinor ?? null,
        deliveryDelayLabel: String(body.deliveryDelayLabel || existingLinked?.deliveryDelayLabel || '').trim().slice(0, 80),
        deliveryZonesText: String(body.deliveryZonesText || existingLinked?.deliveryZonesText || '').trim().slice(0, 220),
        pickupAddressNote: String(body.pickupAddressNote || existingLinked?.pickupAddressNote || '').trim().slice(0, 200),
        status: existingLinked?.status || 'published',
        initialProducts,
        returnUrl,
      };

      withTransaction((txDb) => {
        txDb.prepare(`
          INSERT INTO campaign_drafts (id, user_id, mode, current_step, payload_json, updated_at)
          VALUES (?, ?, 'geniis_storefront_bridge', 1, ?, ?)
        `).run(draftId, bridgeUser.userId, JSON.stringify(storefrontPrefill), now);

        txDb.prepare(`
          INSERT INTO bridge_checkout_intents (
            id, client_id, user_id, draft_id, campaign_id, geniis_organization_id,
            webhook_callback_url, title, objective, channel_type, billing_model,
            country_code, currency, estimated_cost_minor, unit_price_minor,
            payload_json, status, expires_at, created_at, updated_at
          ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 'local_storefront_create', 'local_commerce', 'STOREFRONT', ?, ?, 0, 0, ?, 'pending_storefront', ?, ?, ?)
        `).run(
          intentId,
          bridgeUser.clientId,
          bridgeUser.userId,
          draftId,
          geniisOrganizationId || externalBusinessId,
          webhookCallbackUrl,
          businessName,
          countryCode,
          currency,
          JSON.stringify(storefrontPrefill),
          expiresAt,
          now,
          now
        );
      });

      logAudit({
        actorUserId: bridgeUser.userId,
        actorRole: bridgeUser.userRole,
        action: 'BRIDGE_STOREFRONT_PREPARED',
        targetType: 'bridge_checkout_intent',
        targetId: intentId,
        details: { draftId, businessName, externalBusinessId, existingBusinessId: existingLinked?.id || null },
      });
      schedulePostgresTablesSync(['campaign_drafts', 'bridge_checkout_intents', 'audit_logs'], 250);

      const baseUrl = resolvePublicBaseUrl(req).replace(/\/+$/, '');
      res.status(201).json({
        intentId,
        draftId,
        existingBusinessId: existingLinked?.id || null,
        existingSlug: existingLinked?.slug || null,
        storefrontPopupUrl: `${baseUrl}/bridge/storefront/new?intent=${encodeURIComponent(intentId)}`,
        expiresAt,
      });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erreur préparation vitrine Geniis Bridge.',
      });
    }
  }
);

// GET /api/v1/bridge/storefront/intents/:intentId (Session auth for popup /bridge/storefront/new?intent=...)
bridgeRouter.get('/storefront/intents/:intentId', authenticateSession, async (req: AuthRequest, res) => {
  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase(
    `bridge_store_intent_${req.params.intentId}`,
    ['bridge_checkout_intents', 'businesses', 'business_products', 'users'],
    5_000
  );

  const db = getDb();
  const intent = db
    .prepare("SELECT * FROM bridge_checkout_intents WHERE id = ? AND objective = 'local_storefront_create'")
    .get(req.params.intentId) as
    | {
        id: string;
        client_id: string;
        user_id: string;
        draft_id: string;
        geniis_organization_id: string | null;
        webhook_callback_url: string | null;
        title: string;
        country_code: string;
        currency: string;
        payload_json: string;
        status: string;
        expires_at: string;
        created_at: string;
        submitted_at: string | null;
      }
    | undefined;

  if (!intent) {
    res.status(404).json({ error: 'Intention de création de vitrine introuvable.' });
    return;
  }

  const isAdmin = ADMIN_ROLES.includes(req.user!.role);
  if (intent.user_id !== req.user!.id && !isAdmin) {
    res.status(403).json({
      error: 'Cette vitrine est rattachée à un autre compte WhatsAds. Connectez-vous avec le compte lié sur Geniis.',
    });
    return;
  }

  let parsedPayload: Record<string, unknown> = {};
  try {
    parsedPayload = JSON.parse(intent.payload_json || '{}') as Record<string, unknown>;
  } catch {}

  const existingBusinessId =
    typeof parsedPayload.existingBusinessId === 'string' && parsedPayload.existingBusinessId
      ? parsedPayload.existingBusinessId
      : null;
  const ownBusinesses = listUserBusinesses(intent.user_id);
  const extBizId = typeof parsedPayload.externalBusinessId === 'string' ? parsedPayload.externalBusinessId : null;
  const existingBusiness =
    (existingBusinessId ? ownBusinesses.find((b) => b.id === existingBusinessId) : undefined) ||
    (extBizId ? ownBusinesses.find((b) => b.socialLinks?.geniis_business_id === extBizId) : undefined) ||
    null;

  const isExpired =
    intent.status === 'pending_storefront' && new Date(intent.expires_at).getTime() <= Date.now();

  res.json({
    intent: {
      id: intent.id,
      draftId: intent.draft_id,
      geniisOrganizationId: intent.geniis_organization_id,
      title: intent.title,
      countryCode: intent.country_code,
      currency: intent.currency,
      status: isExpired ? 'expired' : intent.status,
      expiresAt: intent.expires_at,
      submittedAt: intent.submitted_at,
      postMessageOrigin: resolveCampaignOriginForPostMessage(
        (typeof parsedPayload.returnUrl === 'string' && parsedPayload.returnUrl) || intent.webhook_callback_url
      ),
      returnUrl: typeof parsedPayload.returnUrl === 'string' ? parsedPayload.returnUrl : null,
      payload: parsedPayload,
    },
    existingBusiness,
    existingProducts: existingBusiness ? listBusinessProducts(existingBusiness.id, false) : [],
    studioAssets: listUserStudioAssetsForCommerce(intent.user_id),
  });
});

// POST /api/v1/bridge/storefront/intents/:intentId/submit (Session auth for popup submission)
bridgeRouter.post('/storefront/intents/:intentId/submit', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const db = getDb();
    const intent = db
      .prepare("SELECT * FROM bridge_checkout_intents WHERE id = ? AND objective = 'local_storefront_create'")
      .get(req.params.intentId) as
      | {
          id: string;
          client_id: string;
          user_id: string;
          draft_id: string;
          geniis_organization_id: string | null;
          webhook_callback_url: string | null;
          title: string;
          country_code: string;
          currency: string;
          payload_json: string;
          status: string;
          expires_at: string;
        }
      | undefined;

    if (!intent) {
      res.status(404).json({ error: 'Intention de création de vitrine introuvable.' });
      return;
    }

    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    if (intent.user_id !== req.user!.id && !isAdmin) {
      res.status(403).json({ error: 'Accès refusé à cette intention de vitrine.' });
      return;
    }

    if (intent.status === 'pending_storefront' && new Date(intent.expires_at).getTime() <= Date.now()) {
      res.status(400).json({ error: 'Ce lien de préparation de vitrine a expiré. Relancez depuis Geniis.' });
      return;
    }

    let intentPayload: Record<string, unknown> = {};
    try {
      intentPayload = JSON.parse(intent.payload_json || '{}') as Record<string, unknown>;
    } catch {}

    const b = (req.body || {}) as Record<string, unknown>;
    const extBizId =
      typeof b.externalBusinessId === 'string' && b.externalBusinessId.trim()
        ? b.externalBusinessId.trim().slice(0, 128)
        : typeof intentPayload.externalBusinessId === 'string'
        ? intentPayload.externalBusinessId
        : null;
    const extOrgId =
      typeof b.geniisOrganizationId === 'string' && b.geniisOrganizationId.trim()
        ? b.geniisOrganizationId.trim().slice(0, 128)
        : intent.geniis_organization_id;

    const existingList = listUserBusinesses(intent.user_id);
    const matchedExisting =
      (typeof b.id === 'string' && b.id.trim() ? existingList.find((x) => x.id === String(b.id).trim()) : undefined) ||
      (extBizId ? existingList.find((x) => x.socialLinks?.geniis_business_id === extBizId) : undefined);

    const mergedSocialLinks: Record<string, string> = {
      ...(matchedExisting?.socialLinks || {}),
      ...(extBizId ? { geniis_business_id: extBizId } : {}),
    };

    const baseUrl = resolvePublicBaseUrl(req).replace(/\/+$/, '');
    const saved = upsertBusiness({
      id: matchedExisting?.id,
      ownerUserId: intent.user_id,
      organizationId: extOrgId || null,
      businessName: String(b.businessName || intentPayload.businessName || intent.title),
      slug: typeof b.slug === 'string' ? b.slug : matchedExisting?.slug,
      category: typeof b.category === 'string' ? b.category : String(intentPayload.category || 'Commerce général'),
      tagline: typeof b.tagline === 'string' ? b.tagline : String(intentPayload.tagline || ''),
      description: typeof b.description === 'string' ? b.description : String(intentPayload.description || ''),
      countryCode: typeof b.countryCode === 'string' ? b.countryCode : String(intentPayload.countryCode || intent.country_code),
      city: typeof b.city === 'string' ? b.city : String(intentPayload.city || 'Cotonou'),
      addressText: typeof b.addressText === 'string' ? b.addressText : String(intentPayload.addressText || ''),
      whatsappPhone: typeof b.whatsappPhone === 'string' ? b.whatsappPhone : String(intentPayload.whatsappPhone || ''),
      callPhone: typeof b.callPhone === 'string' ? b.callPhone : String(intentPayload.callPhone || ''),
      emailPublic: typeof b.emailPublic === 'string' ? b.emailPublic : String(intentPayload.emailPublic || ''),
      websiteUrl: typeof b.websiteUrl === 'string' ? b.websiteUrl : String(intentPayload.websiteUrl || ''),
      logoUrl: typeof b.logoUrl === 'string' ? b.logoUrl : String(intentPayload.logoUrl || ''),
      coverImageUrl: typeof b.coverImageUrl === 'string' ? b.coverImageUrl : String(intentPayload.coverImageUrl || ''),
      themeColor: typeof b.themeColor === 'string' ? b.themeColor : String(intentPayload.themeColor || '#059669'),
      currency: typeof b.currency === 'string' ? b.currency : String(intentPayload.currency || intent.currency),
      socialLinks: mergedSocialLinks,
      status: b.status === 'draft' || b.status === 'paused' || b.status === 'published' ? b.status : 'published',
      deliveryMode: typeof b.deliveryMode === 'string' ? (b.deliveryMode as any) : (intentPayload.deliveryMode as any),
      deliveryFeeMinor:
        b.deliveryFeeMinor != null
          ? Number(b.deliveryFeeMinor)
          : intentPayload.deliveryFeeMinor != null
          ? Number(intentPayload.deliveryFeeMinor)
          : 0,
      deliveryFreeThresholdMinor:
        b.deliveryFreeThresholdMinor === null || b.deliveryFreeThresholdMinor === ''
          ? null
          : b.deliveryFreeThresholdMinor != null
          ? Number(b.deliveryFreeThresholdMinor)
          : intentPayload.deliveryFreeThresholdMinor != null
          ? Number(intentPayload.deliveryFreeThresholdMinor)
          : null,
      deliveryDelayLabel:
        typeof b.deliveryDelayLabel === 'string'
          ? b.deliveryDelayLabel
          : String(intentPayload.deliveryDelayLabel || ''),
      deliveryZonesText:
        typeof b.deliveryZonesText === 'string'
          ? b.deliveryZonesText
          : String(intentPayload.deliveryZonesText || ''),
      pickupAddressNote:
        typeof b.pickupAddressNote === 'string'
          ? b.pickupAddressNote
          : String(intentPayload.pickupAddressNote || ''),
      initialProducts: Array.isArray(b.initialProducts) ? b.initialProducts : undefined,
      publicBaseUrl: baseUrl,
    });

    const now = new Date().toISOString();
    const updatedPayload = {
      ...intentPayload,
      savedBusinessId: saved.id,
      savedSlug: saved.slug,
      externalBusinessId: extBizId,
    };
    db.prepare(`
      UPDATE bridge_checkout_intents
      SET status = 'submitted',
          payload_json = ?,
          submitted_at = COALESCE(submitted_at, ?),
          updated_at = ?
      WHERE id = ?
    `).run(JSON.stringify(updatedPayload), now, now, intent.id);

    const products = listBusinessProducts(saved.id, false);
    const publicUrl = `${baseUrl}/vitrine/${encodeURIComponent(saved.slug)}`;
    const eventType: 'storefront.created' | 'storefront.updated' = matchedExisting
      ? 'storefront.updated'
      : 'storefront.created';

    triggerStorefrontBridgeWebhookAsync({
      intentId: intent.id,
      event: eventType,
      businessId: saved.id,
      externalBusinessId: extBizId,
      slug: saved.slug,
      publicUrl,
      business: {
        id: saved.id,
        slug: saved.slug,
        publicUrl,
        businessName: saved.businessName,
        category: saved.category,
        city: saved.city,
        countryCode: saved.countryCode,
        currency: saved.currency,
        status: saved.status,
        deliveryMode: saved.deliveryMode,
        productCount: products.length,
      },
    });

    sendNotification({
      userId: intent.user_id,
      title: matchedExisting ? 'Vitrine locale mise à jour (Geniis)' : 'Vitrine locale créée depuis Geniis !',
      body: `« ${saved.businessName} » est accessible sur ${publicUrl}.`,
      channel: 'in_app',
      linkView: 'local_commerce',
    });

    logAudit({
      actorUserId: req.user!.id,
      actorRole: req.user!.role,
      action: matchedExisting ? 'BRIDGE_STOREFRONT_UPDATED' : 'BRIDGE_STOREFRONT_CREATED',
      targetType: 'business',
      targetId: saved.id,
      details: { intentId: intent.id, slug: saved.slug, externalBusinessId: extBizId },
    });
    schedulePostgresTablesSync(['bridge_checkout_intents', 'businesses', 'business_products', 'notifications', 'audit_logs'], 250);

    res.status(matchedExisting ? 200 : 201).json({
      business: saved,
      products,
      publicUrl,
      externalBusinessId: extBizId,
      intentStatus: 'submitted',
      postMessageOrigin: resolveCampaignOriginForPostMessage(
        (typeof intentPayload.returnUrl === 'string' && intentPayload.returnUrl) || intent.webhook_callback_url
      ),
      returnUrl: typeof intentPayload.returnUrl === 'string' ? intentPayload.returnUrl : null,
    });
  } catch (err: unknown) {
    res.status(400).json({
      error: err instanceof Error ? err.message : 'Impossible d’enregistrer la vitrine.',
    });
  }
});

// ---------------------------------------------------------------------------
// 5) ON-DEMAND WORTH & TRACKING STATS / CAMPAIGNS / WALLET (GENIIS)
// ---------------------------------------------------------------------------

// GET /api/v1/bridge/geniis/campaigns/:campaignId/stats
bridgeRouter.get(
  '/geniis/campaigns/:campaignId/stats',
  authenticateBridgeBearer('analytics:read'),
  async (req: BridgeBearerRequest, res: Response) => {
    await ensureOperationalTablesFreshFromSupabase(
      `bridge_stats_${req.params.campaignId}`,
      ['campaigns', 'tracking_events', 'worth_proofs'],
      10_000
    );
    const db = getDb();
    const camp = db
      .prepare('SELECT id, advertiser_user_id FROM campaigns WHERE id = ?')
      .get(req.params.campaignId) as { id: string; advertiser_user_id: string } | undefined;

    if (!camp) {
      res.status(404).json({ error: 'Campagne introuvable.' });
      return;
    }

    const isAdmin = ADMIN_ROLES.includes(req.bridgeAuth!.userRole as UserRole);
    if (camp.advertiser_user_id !== req.bridgeAuth!.userId && !isAdmin) {
      res.status(403).json({ error: 'Accès refusé aux statistiques de cette campagne.' });
      return;
    }

    const stats = getCampaignBridgeStats(camp.id);
    res.json(stats);
  }
);

// GET /api/v1/bridge/geniis/campaigns
bridgeRouter.get(
  '/geniis/campaigns',
  authenticateBridgeBearer('campaigns:read'),
  async (req: BridgeBearerRequest, res: Response) => {
    await ensureOperationalTablesFreshFromSupabase(
      `bridge_list_${req.bridgeAuth!.userId}`,
      ['campaigns', 'bridge_checkout_intents'],
      10_000
    );
    const db = getDb();
    const orgFilter =
      typeof req.query.geniisOrganizationId === 'string' && req.query.geniisOrganizationId.trim()
        ? req.query.geniisOrganizationId.trim()
        : null;

    const rows = orgFilter
      ? db
          .prepare(`
            SELECT c.id, c.title, c.objective, c.channel_type, c.billing_model,
                   c.status, c.moderation_status, c.budget_total_minor, c.budget_spent_minor,
                   c.currency, c.created_at, b.id as intent_id, b.draft_id,
                   b.geniis_organization_id
            FROM campaigns c
            JOIN bridge_checkout_intents b ON b.campaign_id = c.id
            WHERE c.advertiser_user_id = ? AND b.geniis_organization_id = ?
            ORDER BY c.created_at DESC
            LIMIT 40
          `)
          .all(req.bridgeAuth!.userId, orgFilter)
      : db
          .prepare(`
            SELECT c.id, c.title, c.objective, c.channel_type, c.billing_model,
                   c.status, c.moderation_status, c.budget_total_minor, c.budget_spent_minor,
                   c.currency, c.created_at, b.id as intent_id, b.draft_id,
                   b.geniis_organization_id
            FROM campaigns c
            LEFT JOIN bridge_checkout_intents b ON b.campaign_id = c.id
            WHERE c.advertiser_user_id = ?
            ORDER BY c.created_at DESC
            LIMIT 40
          `)
          .all(req.bridgeAuth!.userId);

    res.json({ campaigns: rows, geniisOrganizationId: orgFilter });
  }
);

// GET /api/v1/bridge/geniis/wallet
bridgeRouter.get(
  '/geniis/wallet',
  authenticateBridgeBearer('wallet:read'),
  async (req: BridgeBearerRequest, res: Response) => {
    await ensureOperationalTablesFreshFromSupabase(
      `bridge_wallet_${req.bridgeAuth!.userId}`,
      ['wallets'],
      10_000
    );
    const payload = buildAdvertiserAndWalletPayload(req.bridgeAuth!.userId);
    res.json(payload);
  }
);

// GET /api/v1/bridge/geniis/predict-worth (Pre-launch deliverable predictor)
bridgeRouter.get(
  '/geniis/predict-worth',
  authenticateBridgeBearer('campaigns:read'),
  async (req: BridgeBearerRequest, res: Response) => {
    await ensureDynamicConfigFreshFromSupabase();
    const countryCode = String(req.query.countryCode || 'BJ').trim().toUpperCase().slice(0, 4);
    const channelType = String(req.query.channelType || 'whatsapp_status').trim().toLowerCase();
    const billingModel = String(req.query.billingModel || 'CPV').trim().toUpperCase();
    const budgetTotalMinor = Number(req.query.budgetTotalMinor || 25000);
    const durationDays = Number(req.query.durationDays || 7);
    const currency = getUserPrimaryCurrency(
      req.bridgeAuth!.userId,
      getDefaultCurrencyForCountryCode(countryCode)
    );

    const prediction = predictCampaignWorthDeliverables({
      budgetTotalMinor,
      currency,
      countryCode,
      channelType,
      billingModel,
      durationDays,
    });
    res.json({ prediction });
  }
);

// GET /api/v1/bridge/geniis/organizations (Multi-Entreprises / Switcher Agence)
bridgeRouter.get(
  '/geniis/organizations',
  authenticateBridgeBearer('campaigns:read'),
  async (req: BridgeBearerRequest, res: Response) => {
    await ensureOperationalTablesFreshFromSupabase(
      `bridge_orgs_${req.bridgeAuth!.userId}`,
      ['bridge_checkout_intents', 'campaigns', 'bridge_autopilot_proposals'],
      10_000
    );
    const organizations = listBridgeOrganizationsSummary(req.bridgeAuth!.userId);
    res.json({ organizations });
  }
);

// ---------------------------------------------------------------------------
// 5B) GENIIS AUTOPILOT CAMPAGNE (DETECTION + ACCORD HUMAIN EN 1 CLIC)
// ---------------------------------------------------------------------------

// POST /api/v1/bridge/geniis/campaigns/:campaignId/autopilot-check
bridgeRouter.post(
  '/geniis/campaigns/:campaignId/autopilot-check',
  authenticateBridgeBearer('campaigns:write'),
  async (req: BridgeBearerRequest, res: Response) => {
    try {
      await ensureOperationalTablesFreshFromSupabase(
        `bridge_auto_${req.params.campaignId}`,
        ['campaigns', 'bridge_checkout_intents', 'tracking_events', 'worth_proofs', 'bridge_autopilot_proposals'],
        10_000
      );
      const body = (req.body || {}) as Record<string, unknown>;
      const result = await createAndDispatchAutopilotProposal({
        campaignId: String(req.params.campaignId || ''),
        userId: req.bridgeAuth!.userId,
        agentRole: typeof body.agentRole === 'string' ? body.agentRole : undefined,
        forceTrigger: typeof body.forceTrigger === 'string' ? body.forceTrigger : undefined,
        proposedCreativeOverride:
          body.proposedCreative && typeof body.proposedCreative === 'object'
            ? (body.proposedCreative as {
                headline?: string;
                bodyText?: string;
                ctaText?: string;
                mediaUrl?: string;
              })
            : undefined,
      });

      logAudit({
        actorUserId: req.bridgeAuth!.userId,
        actorRole: req.bridgeAuth!.userRole,
        action: 'BRIDGE_AUTOPILOT_PROPOSAL_CREATED',
        targetType: 'bridge_autopilot_proposal',
        targetId: result.proposal.id,
        details: {
          campaignId: result.proposal.campaignId,
          triggerReason: result.proposal.triggerReason,
          webhookDelivered: result.webhookResult.delivered ?? false,
        },
      });
      schedulePostgresTablesSync(['bridge_autopilot_proposals', 'audit_logs'], 250);

      res.status(201).json(result);
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Impossible de générer la proposition Autopilot.',
      });
    }
  }
);

// GET /api/v1/bridge/geniis/autopilot/proposals
bridgeRouter.get(
  '/geniis/autopilot/proposals',
  authenticateBridgeBearer('campaigns:read'),
  async (req: BridgeBearerRequest, res: Response) => {
    await ensureOperationalTablesFreshFromSupabase(
      `bridge_auto_list_${req.bridgeAuth!.userId}`,
      ['bridge_autopilot_proposals', 'campaigns'],
      10_000
    );
    const geniisOrganizationId =
      typeof req.query.geniisOrganizationId === 'string' && req.query.geniisOrganizationId.trim()
        ? req.query.geniisOrganizationId.trim()
        : null;
    const status =
      typeof req.query.status === 'string' && req.query.status.trim()
        ? req.query.status.trim()
        : null;

    const proposals = listBridgeAutopilotProposals({
      userId: req.bridgeAuth!.userId,
      geniisOrganizationId,
      status,
    });
    res.json({ proposals });
  }
);

// POST /api/v1/bridge/geniis/autopilot/proposals/:proposalId/decide
bridgeRouter.post(
  '/geniis/autopilot/proposals/:proposalId/decide',
  authenticateBridgeBearer('campaigns:write'),
  async (req: BridgeBearerRequest, res: Response) => {
    try {
      await ensureOperationalTablesFreshFromSupabase(
        `bridge_auto_dec_${req.params.proposalId}`,
        ['bridge_autopilot_proposals', 'campaigns'],
        5_000
      );
      const body = (req.body || {}) as Record<string, unknown>;
      const decisionRaw = String(body.decision || '').trim().toLowerCase();
      if (decisionRaw !== 'approve' && decisionRaw !== 'reject') {
        res.status(400).json({ error: 'Décision invalide : utilisez "approve" ou "reject".' });
        return;
      }

      const updated = decideAutopilotProposal({
        proposalId: String(req.params.proposalId || ''),
        userId: req.bridgeAuth!.userId,
        decision: decisionRaw,
        actorName: typeof body.actorName === 'string' ? body.actorName : undefined,
        note: typeof body.note === 'string' ? body.note : undefined,
      });

      logAudit({
        actorUserId: req.bridgeAuth!.userId,
        actorRole: req.bridgeAuth!.userRole,
        action: decisionRaw === 'approve' ? 'BRIDGE_AUTOPILOT_APPROVED' : 'BRIDGE_AUTOPILOT_REJECTED',
        targetType: 'bridge_autopilot_proposal',
        targetId: updated.id,
        details: { campaignId: updated.campaignId, status: updated.status },
      });
      schedulePostgresTablesSync(['campaigns', 'bridge_autopilot_proposals', 'audit_logs'], 200);

      res.json({ ok: true, proposal: updated });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erreur décision Autopilot.',
      });
    }
  }
);

// ---------------------------------------------------------------------------
// 5C) SMART RETARGETING GENUIS BOX GROUP (SEO / REACH / GENIIS -> WHATSADS)
// ---------------------------------------------------------------------------

// POST /api/v1/bridge/geniis/retarget-from-seo
bridgeRouter.post(
  '/geniis/retarget-from-seo',
  authenticateBridgeBearer('campaigns:write'),
  async (req: BridgeBearerRequest, res: Response) => {
    try {
      await ensureDynamicConfigFreshFromSupabase();
      const bridgeUser = req.bridgeAuth!;
      const body = (req.body || {}) as Record<string, unknown>;
      const keyword = String(body.keyword || body.topic || '').trim().slice(0, 120);
      if (keyword.length < 2) {
        res.status(400).json({ error: 'Mot-clé ou opportunité requis (min. 2 caractères).' });
        return;
      }

      const sourcePlatformRaw = String(body.sourcePlatform || 'genuis_seo').trim().toLowerCase();
      const sourcePlatform = ['genuis_seo', 'genuis_reach', 'geniis'].includes(sourcePlatformRaw)
        ? sourcePlatformRaw
        : 'genuis_seo';
      const channelType =
        String(body.channelType || 'whatsapp_status').trim().toLowerCase().slice(0, 40) || 'whatsapp_status';
      const billingModelRaw = String(body.billingModel || 'CPV').trim().toUpperCase();
      const billingModel = ['CPV', 'CPC', 'CPM', 'CPA', 'CPL', 'CPD', 'FORFAIT'].includes(billingModelRaw)
        ? billingModelRaw
        : 'CPV';
      const durationDays = Math.max(1, Math.min(90, Math.round(Number(body.durationDays || 7))));

      const db = getDb();
      const userCountryRow = db
        .prepare('SELECT country_code FROM users WHERE id = ?')
        .get(bridgeUser.userId) as { country_code: string } | undefined;
      const fallbackCountry = (userCountryRow?.country_code || 'BJ').toUpperCase();
      const countryCode =
        typeof body.countryCode === 'string' && /^[A-Za-z]{2}$/.test(body.countryCode.trim())
          ? body.countryCode.trim().toUpperCase()
          : fallbackCountry;

      const advertiserCurrency = getUserPrimaryCurrency(
        bridgeUser.userId,
        getDefaultCurrencyForCountryCode(countryCode)
      );

      const pricing = resolveCampaignPricing({
        countryCode,
        targetCountries: [countryCode],
        billingCurrency: advertiserCurrency,
        city: typeof body.city === 'string' && body.city.trim() ? body.city.trim() : 'ALL',
        ageBracket: 'ALL',
        gender: 'ALL',
        interest: 'ALL',
        channelType,
        billingModel,
        userRole: bridgeUser.userRole,
      });

      const unitPriceMinor = Math.max(
        1,
        Math.round(Number(pricing.effectiveRecommendedMinor || pricing.minRateMinor || 10))
      );
      const minBudgetFloor =
        billingModel === 'CPV'
          ? Math.ceil(unitPriceMinor * MIN_VIEWS_FOR_CPV_CPM)
          : Math.max(100, unitPriceMinor * 25);
      const requestedBudget =
        Number.isFinite(Number(body.budgetTotalMinor)) && Number(body.budgetTotalMinor) > 0
          ? Math.round(Number(body.budgetTotalMinor))
          : minBudgetFloor;
      const estimatedCostMinor = Math.max(requestedBudget, minBudgetFloor);

      const geniisOrganizationId =
        typeof body.geniisOrganizationId === 'string' && body.geniisOrganizationId.trim()
          ? body.geniisOrganizationId.trim().slice(0, 128)
          : null;
      const webhookCallbackUrl = validateWebhookCallbackUrl(body.webhookCallbackUrl);
      const destinationUrl =
        typeof body.destinationUrl === 'string' && body.destinationUrl.trim()
          ? body.destinationUrl.trim().slice(0, 500)
          : typeof body.domain === 'string' && body.domain.trim()
          ? `https://${body.domain.trim().replace(/^https?:\/\//i, '')}`
          : 'https://geniis.app';

      const insightReason =
        typeof body.insightSummary === 'string' && body.insightSummary.trim()
          ? body.insightSummary.trim().slice(0, 260)
          : `Opportunité détectée sur "${keyword}" (${sourcePlatform})`;

      const title = `Boost ${keyword}`.slice(0, 120);
      const headline = `${keyword} · Offre Directe Vérifiée`.slice(0, 140);
      const bodyText =
        `Vous recherchez "${keyword}" ? Passez à l’action dès aujourd’hui avec une réponse directe et rapide.\n` +
        `${insightReason}`;
      const ctaText = 'En profiter maintenant';

      const targeting = buildBridgeTargetingGroup({
        targetCountries: [countryCode],
        city: typeof body.city === 'string' ? body.city.trim().slice(0, 64) : undefined,
      });
      const targetCheck = validateTargeting(countryCode, targeting);
      if (!targetCheck.valid) {
        res.status(400).json({ error: targetCheck.errors.join(' ') });
        return;
      }

      const safetyRules = db
        .prepare('SELECT pattern, reason FROM brand_safety_rules WHERE active = 1')
        .all() as Array<{ pattern: string; reason: string }>;
      const combinedText = `${title} ${headline} ${bodyText} ${destinationUrl}`.toLowerCase();
      for (const rule of safetyRules) {
        if (combinedText.includes(rule.pattern.toLowerCase())) {
          res.status(400).json({ error: `Brand Safety Center : contenu bloqué (${rule.reason})` });
          return;
        }
      }

      const draftId = randomUUID();
      const intentId = randomUUID();
      const now = new Date().toISOString();
      const expiresAt = new Date(Date.now() + 48 * 3600 * 1000).toISOString();

      const draftPayload = {
        draftId,
        intentId,
        source: `retarget_${sourcePlatform}`,
        retargetKeyword: keyword,
        sourcePlatform,
        geniisOrganizationId,
        title,
        objective: 'leads',
        channelType,
        billingModel,
        countryCode,
        targetCountries: [countryCode],
        city: typeof body.city === 'string' && body.city.trim() ? body.city.trim() : null,
        targeting,
        targetingSummary: targetCheck.naturalLanguageSummary,
        creative: {
          headline,
          bodyText,
          ctaText,
          destinationUrl,
          mediaType: typeof body.mediaUrl === 'string' && body.mediaUrl.trim() ? 'image' : 'text',
          mediaUrl: typeof body.mediaUrl === 'string' ? body.mediaUrl.trim().slice(0, 500) : '',
          studioAssetIds: [],
        },
        unitPriceMinor,
        estimatedCostMinor,
        currency: pricing.currency,
        durationDays,
      };

      withTransaction((txDb) => {
        txDb
          .prepare(
            `INSERT INTO campaign_drafts (id, user_id, mode, current_step, payload_json, updated_at)
             VALUES (?, ?, 'geniis_retarget', 3, ?, ?)`
          )
          .run(draftId, bridgeUser.userId, JSON.stringify(draftPayload), now);

        txDb
          .prepare(
            `INSERT INTO bridge_checkout_intents (
              id, client_id, user_id, draft_id, campaign_id, geniis_organization_id,
              webhook_callback_url, title, objective, channel_type, billing_model,
              country_code, currency, estimated_cost_minor, unit_price_minor,
              payload_json, status, expires_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, 'leads', ?, ?, ?, ?, ?, ?, ?, 'pending_checkout', ?, ?, ?)`
          )
          .run(
            intentId,
            bridgeUser.clientId,
            bridgeUser.userId,
            draftId,
            geniisOrganizationId,
            webhookCallbackUrl,
            title,
            channelType,
            billingModel,
            countryCode,
            pricing.currency,
            estimatedCostMinor,
            unitPriceMinor,
            JSON.stringify(draftPayload),
            expiresAt,
            now,
            now
          );
      });

      logAudit({
        actorUserId: bridgeUser.userId,
        actorRole: bridgeUser.userRole,
        action: 'BRIDGE_SEO_RETARGET_PREPARED',
        targetType: 'bridge_checkout_intent',
        targetId: intentId,
        details: { keyword, sourcePlatform, channelType, estimatedCostMinor },
      });
      schedulePostgresTablesSync(['campaign_drafts', 'bridge_checkout_intents', 'audit_logs'], 250);

      const worthPrediction = predictCampaignWorthDeliverables({
        budgetTotalMinor: estimatedCostMinor,
        unitPriceMinor,
        currency: pricing.currency,
        countryCode,
        channelType,
        billingModel,
        durationDays,
      });

      const baseUrl = resolvePublicBaseUrl(req);
      res.status(201).json({
        draftId,
        intentId,
        keyword,
        sourcePlatform,
        checkoutUrl: `${baseUrl}/bridge/checkout?intent=${encodeURIComponent(intentId)}`,
        estimatedCostMinor,
        unitPriceMinor,
        currency: pricing.currency,
        expiresAt,
        creativePreview: draftPayload.creative,
        worthPrediction,
      });
    } catch (err: unknown) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Erreur génération campagne retargeting.',
      });
    }
  }
);

// ---------------------------------------------------------------------------
// 5B) SINGLE-USE SSO HANDOFF & EMBEDDABLE /bridge/workspace CONTEXT
// ---------------------------------------------------------------------------

const BRIDGE_SSO_COOKIE_MAX_AGE_SEC = 7 * 24 * 60 * 60;
const ssoConsumeHitsByIp = new Map<string, { count: number; resetAt: number }>();

function checkSsoConsumeRateLimit(ip: string): boolean {
  const now = Date.now();
  const entry = ssoConsumeHitsByIp.get(ip);
  if (!entry || entry.resetAt <= now) {
    ssoConsumeHitsByIp.set(ip, { count: 1, resetAt: now + 60_000 });
    if (ssoConsumeHitsByIp.size > 5000) {
      for (const [k, v] of ssoConsumeHitsByIp) {
        if (v.resetAt <= now) ssoConsumeHitsByIp.delete(k);
      }
    }
    return true;
  }
  if (entry.count >= 25) return false;
  entry.count += 1;
  return true;
}

function isHttpsBridgeReq(req: Request): boolean {
  if (req.secure) return true;
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '')
    .split(',')[0]
    .trim()
    .toLowerCase();
  if (forwardedProto === 'https') return true;
  const origin = String(req.headers.origin || '').toLowerCase();
  return origin.startsWith('https://');
}

function setBridgeSessionCookie(req: Request, res: Response, rawToken: string): void {
  const attrs = isHttpsBridgeReq(req)
    ? `Path=/; Max-Age=${BRIDGE_SSO_COOKIE_MAX_AGE_SEC}; HttpOnly; Secure; SameSite=None; Partitioned`
    : `Path=/; Max-Age=${BRIDGE_SSO_COOKIE_MAX_AGE_SEC}; HttpOnly; SameSite=Lax`;
  res.setHeader('Set-Cookie', `whatsads_session=${encodeURIComponent(rawToken)}; ${attrs}`);
}

// POST /api/v1/bridge/sso-ticket (server-to-server from Genuis SEO with Bearer token)
bridgeRouter.post(
  '/sso-ticket',
  authenticateBridgeBearer('campaigns:read'),
  async (req: BridgeBearerRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const targetPath = sanitizeBridgeSsoTargetPath(body.targetPath);
      const issued = issueBridgeSsoTicket({
        userId: req.bridgeAuth!.userId,
        clientId: req.bridgeAuth!.clientId,
        targetPath,
        ttlSeconds: Number(body.ttlSeconds || 60),
      });
      const baseUrl = resolvePublicBaseUrl(req);
      const ssoUrl = `${baseUrl}/api/v1/bridge/sso/consume?ticket=${encodeURIComponent(issued.ticket)}`;

      logAudit({
        actorUserId: req.bridgeAuth!.userId,
        actorRole: req.bridgeAuth!.userRole,
        action: 'BRIDGE_SSO_TICKET_ISSUED',
        targetType: 'bridge_sso_ticket',
        targetId: issued.ticketId,
        details: { clientId: req.bridgeAuth!.clientId, targetPath: issued.targetPath },
      });
      schedulePostgresTablesSync(['audit_logs'], 250);

      res.status(201).json({
        ssoUrl,
        targetPath: issued.targetPath,
        expiresAt: issued.expiresAt,
        ttlSeconds: issued.ttlSeconds,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Impossible de générer le ticket SSO.',
      });
    }
  }
);

// GET /api/v1/bridge/sso/consume?ticket=... (single-use atomic exchange -> cookie + redirect)
bridgeRouter.get('/sso/consume', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Referrer-Policy', 'no-referrer');

  const clientIp = String(req.ip || req.socket.remoteAddress || 'unknown');
  if (!checkSsoConsumeRateLimit(clientIp)) {
    res.redirect(302, '/?sso=rate_limited');
    return;
  }

  const rawTicket = String(req.query.ticket || '').trim();
  if (!rawTicket) {
    res.redirect(302, '/?sso=invalid');
    return;
  }

  const ticketThrottleKey = `bridge_sso_${hashToken(rawTicket).slice(0, 16)}`;
  const localTicketExists = Boolean(
    getDb()
      .prepare('SELECT 1 FROM bridge_sso_tickets WHERE ticket_hash = ? LIMIT 1')
      .get(hashToken(rawTicket))
  );
  if (!localTicketExists) {
    await ensureOperationalTablesFreshFromSupabase(
      ticketThrottleKey,
      ['bridge_sso_tickets', 'users'],
      1_000
    );
  }

  const result = consumeBridgeSsoTicket({
    rawTicket,
    deviceLabel: String(req.headers['user-agent'] || 'Genuis SEO SSO'),
    ipAddress: clientIp,
  });

  if (!result.ok) {
    res.redirect(302, `/?sso=${result.reason === 'expired' ? 'expired' : 'invalid'}`);
    return;
  }

  setBridgeSessionCookie(req, res, result.rawSessionToken);

  logAudit({
    actorUserId: result.userId,
    actorRole: result.userRole,
    action: 'BRIDGE_SSO_TICKET_CONSUMED',
    targetType: 'bridge_sso_ticket',
    targetId: result.ticketId,
    details: { clientId: result.clientId, targetPath: result.targetPath },
  });
  schedulePostgresTablesSync(['bridge_sso_tickets', 'sessions', 'audit_logs'], 200);

  res.redirect(302, result.targetPath);
});

// GET /api/v1/bridge/workspace/context (session-auth for /bridge/workspace embed modal)
bridgeRouter.get('/workspace/context', async (req: Request, res: Response) => {
  await ensureDynamicConfigFreshFromSupabase();
  await ensureOperationalTablesFreshFromSupabase('bridge_clients', ['oauth_bridge_clients'], 15_000);

  const orgFilter =
    typeof req.query.orgId === 'string' && req.query.orgId.trim()
      ? req.query.orgId.trim().slice(0, 120)
      : null;

  const allowedOrigins = getGeniisAllowedOrigins();
  const extracted = extractSessionTokenFromRequest(req);
  if (!extracted.token) {
    res.json({
      authenticated: false,
      user: null,
      wallet: null,
      allowedOrigins,
      orgId: orgFilter,
      campaigns: [],
      statsSummary: {
        totalCampaigns: 0,
        activeCampaigns: 0,
        impressions: 0,
        worthVerifiedViews: 0,
        clicks: 0,
        leadsCaptured: 0,
        spentMinor: 0,
        currency: 'XOF',
      },
      autopilotProposals: [],
    });
    return;
  }

  const db = getDb();
  const tokenHash = hashToken(extracted.token);
  await ensureUserSessionFreshFromSupabase(tokenHash);
  const sess = db
    .prepare(`
      SELECT s.expires_at, s.revoked_at, s.mfa_verified,
             u.id, u.email, u.full_name, u.role, u.status, u.mfa_enabled,
             u.email_verified, u.phone_verified, u.country_code, u.preferred_language
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `)
    .get(tokenHash) as
    | {
        expires_at: string;
        revoked_at: string | null;
        mfa_verified: number;
        id: string;
        email: string;
        full_name: string;
        role: string;
        status: string;
        mfa_enabled: number;
        email_verified: number;
        phone_verified: number;
        country_code: string;
        preferred_language: string;
      }
    | undefined;

  if (
    !sess ||
    sess.revoked_at ||
    new Date(sess.expires_at).getTime() <= Date.now() ||
    sess.status !== 'active' ||
    (sess.mfa_enabled === 1 && sess.mfa_verified !== 1)
  ) {
    res.json({
      authenticated: false,
      user: null,
      wallet: null,
      allowedOrigins,
      orgId: orgFilter,
      campaigns: [],
      statsSummary: {
        totalCampaigns: 0,
        activeCampaigns: 0,
        impressions: 0,
        worthVerifiedViews: 0,
        clicks: 0,
        leadsCaptured: 0,
        spentMinor: 0,
        currency: 'XOF',
      },
      autopilotProposals: [],
    });
    return;
  }

  const isAdminSession = ADMIN_ROLES.includes(sess.role as UserRole);
  const isAccountVerified = sess.email_verified === 1 || sess.phone_verified === 1 || isAdminSession;
  if (!isAccountVerified) {
    res.json({
      authenticated: true,
      verificationRequired: true,
      user: {
        id: sess.id,
        email: sess.email,
        fullName: sess.full_name,
        role: sess.role,
        countryCode: sess.country_code || 'BJ',
        preferredLanguage: sess.preferred_language || 'fr',
        advertiserEligible: false,
      },
      wallet: null,
      allowedOrigins,
      orgId: orgFilter,
      campaigns: [],
      statsSummary: {
        totalCampaigns: 0,
        activeCampaigns: 0,
        impressions: 0,
        worthVerifiedViews: 0,
        clicks: 0,
        leadsCaptured: 0,
        spentMinor: 0,
        currency: 'XOF',
      },
      autopilotProposals: [],
    });
    return;
  }

  const forceFresh = String(req.query.fresh || '').trim() === '1';
  const tablesToRefresh = forceFresh
    ? ['campaigns', 'bridge_checkout_intents', 'bridge_autopilot_proposals', 'tracking_events', 'worth_proofs', 'wallets']
    : ['campaigns', 'bridge_checkout_intents', 'bridge_autopilot_proposals', 'wallets'];
  await ensureOperationalTablesFreshFromSupabase(
    `bridge_ws_${sess.id}${forceFresh ? '_fresh' : ''}`,
    tablesToRefresh,
    forceFresh ? 5_000 : 20_000
  );

  const advertiserEligible = isAdvertiserEligibleRole(sess.role);
  const accountInfo = advertiserEligible ? buildAdvertiserAndWalletPayload(sess.id) : null;

  const rawCampaigns = advertiserEligible
    ? ((orgFilter
        ? db
            .prepare(`
              SELECT c.id, c.title, c.objective, c.channel_type, c.billing_model,
                     c.status, c.moderation_status, c.budget_total_minor, c.budget_spent_minor,
                     c.currency, c.created_at, b.id as intent_id, b.draft_id,
                     b.geniis_organization_id
              FROM campaigns c
              LEFT JOIN bridge_checkout_intents b ON b.campaign_id = c.id
              WHERE c.advertiser_user_id = ?
                AND (b.geniis_organization_id = ? OR b.id IS NULL)
              ORDER BY c.created_at DESC
              LIMIT 25
            `)
            .all(sess.id, orgFilter)
        : db
            .prepare(`
              SELECT c.id, c.title, c.objective, c.channel_type, c.billing_model,
                     c.status, c.moderation_status, c.budget_total_minor, c.budget_spent_minor,
                     c.currency, c.created_at, b.id as intent_id, b.draft_id,
                     b.geniis_organization_id
              FROM campaigns c
              LEFT JOIN bridge_checkout_intents b ON b.campaign_id = c.id
              WHERE c.advertiser_user_id = ?
              ORDER BY c.created_at DESC
              LIMIT 25
            `)
            .all(sess.id)) as Array<{
        id: string;
        title: string;
        objective: string;
        channel_type: string;
        billing_model: string;
        status: string;
        moderation_status: string;
        budget_total_minor: number;
        budget_spent_minor: number;
        currency: string;
        created_at: string;
        intent_id: string | null;
        draft_id: string | null;
        geniis_organization_id: string | null;
      }>)
    : [];

  let sumImpressions = 0;
  let sumWorthViews = 0;
  let sumClicks = 0;
  let sumLeads = 0;
  let sumSpentMinor = 0;
  let activeCampaigns = 0;

  const campaigns = rawCampaigns.map((c) => {
    const stats = getCampaignBridgeStats(c.id);
    if (c.status === 'active' || c.status === 'running') activeCampaigns += 1;
    const impressions = Number(stats?.impressions || 0);
    const worthVerifiedViews = Number(stats?.worthVerifiedViews || 0);
    const clicks = Number(stats?.clicks || 0);
    const leadsCaptured = Number(stats?.leadsCaptured || 0);
    const spentMinor = Number(stats?.spentMinor ?? c.budget_spent_minor ?? 0);
    sumImpressions += impressions;
    sumWorthViews += worthVerifiedViews;
    sumClicks += clicks;
    sumLeads += leadsCaptured;
    sumSpentMinor += spentMinor;
    return {
      id: c.id,
      title: c.title,
      objective: c.objective,
      channelType: c.channel_type,
      billingModel: c.billing_model,
      status: c.status,
      moderationStatus: c.moderation_status,
      budgetTotalMinor: Number(c.budget_total_minor || 0),
      budgetSpentMinor: spentMinor,
      currency: c.currency || accountInfo?.wallet?.currency || 'XOF',
      createdAt: c.created_at,
      intentId: c.intent_id,
      draftId: c.draft_id,
      geniisOrganizationId: c.geniis_organization_id,
      stats: {
        impressions,
        worthVerifiedViews,
        clicks,
        leadsCaptured,
      },
    };
  });

  const autopilotProposals = advertiserEligible
    ? listBridgeAutopilotProposals({
        userId: sess.id,
        geniisOrganizationId: orgFilter,
        status: 'pending_approval',
      }).slice(0, 15)
    : [];

  res.json({
    authenticated: true,
    user: {
      id: sess.id,
      email: sess.email,
      fullName: sess.full_name,
      role: sess.role,
      countryCode: sess.country_code || 'BJ',
      preferredLanguage: sess.preferred_language || 'fr',
      advertiserEligible,
    },
    wallet: accountInfo?.wallet || null,
    allowedOrigins,
    orgId: orgFilter,
    campaigns,
    statsSummary: {
      totalCampaigns: campaigns.length,
      activeCampaigns,
      impressions: sumImpressions,
      worthVerifiedViews: sumWorthViews,
      clicks: sumClicks,
      leadsCaptured: sumLeads,
      spentMinor: sumSpentMinor,
      currency: accountInfo?.wallet?.currency || campaigns[0]?.currency || 'XOF',
    },
    autopilotProposals,
  });
});

// POST /api/v1/bridge/workspace/sso-ticket (session-auth handoff from partitioned iframe cookie to top-level tab)
bridgeRouter.post(
  '/workspace/sso-ticket',
  authenticateSession,
  async (req: AuthRequest, res: Response) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const targetPath = sanitizeBridgeSsoTargetPath(body.targetPath);
      const issued = issueBridgeSsoTicket({
        userId: req.user!.id,
        clientId: GENIIS_BRIDGE_CLIENT_ID,
        targetPath,
        ttlSeconds: 60,
      });
      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'BRIDGE_SSO_TICKET_ISSUED',
        targetType: 'bridge_sso_ticket',
        targetId: issued.ticketId,
        details: { clientId: GENIIS_BRIDGE_CLIENT_ID, targetPath: issued.targetPath, source: 'workspace_modal' },
      });
      schedulePostgresTablesSync(['bridge_sso_tickets', 'audit_logs'], 200);
      const baseUrl = resolvePublicBaseUrl(req);
      res.status(201).json({
        ssoUrl: `${baseUrl}/api/v1/bridge/sso/consume?ticket=${encodeURIComponent(issued.ticket)}`,
        targetPath: issued.targetPath,
        expiresAt: issued.expiresAt,
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Impossible de préparer l’ouverture WhatsAds.',
      });
    }
  }
);

// POST /api/v1/bridge/workspace/autopilot/:proposalId/decide (session-auth approve/reject inside /bridge/workspace)
bridgeRouter.post(
  '/workspace/autopilot/:proposalId/decide',
  authenticateSession,
  async (req: AuthRequest, res: Response) => {
    try {
      if (!isAdvertiserEligibleRole(req.user!.role)) {
        res.status(403).json({ error: 'Accès réservé aux comptes Annonceurs et Agences.' });
        return;
      }
      const body = (req.body || {}) as Record<string, unknown>;
      const decision = String(body.decision || '').trim().toLowerCase();
      if (decision !== 'approve' && decision !== 'reject') {
        res.status(400).json({ error: 'Décision invalide (approve ou reject attendu).' });
        return;
      }
      const result = decideAutopilotProposal({
        proposalId: req.params.proposalId,
        userId: req.user!.id,
        decision: decision as 'approve' | 'reject',
        actorName: req.user!.email || req.user!.id,
        note: typeof body.note === 'string' ? body.note.slice(0, 300) : undefined,
      });
      schedulePostgresTablesSync(['campaigns', 'bridge_autopilot_proposals', 'audit_logs'], 200);
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Impossible de traiter cette recommandation.',
      });
    }
  }
);

// ---------------------------------------------------------------------------
// 6) SUPER ADMIN GENIIS BRIDGE CONFIGURATION & WEBHOOK AUDIT
// ---------------------------------------------------------------------------

bridgeRouter.get(
  '/admin/config',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase(
      'bridge_admin_cfg',
      ['oauth_bridge_clients', 'bridge_checkout_intents', 'bridge_webhook_deliveries', 'bridge_autopilot_proposals'],
      10_000
    );
    ensureGeniisBridgeClientSeeded();

    const client = getBridgeClientById(GENIIS_BRIDGE_CLIENT_ID);
    const db = getDb();
    const intents = db
      .prepare(`
        SELECT id, user_id, draft_id, campaign_id, geniis_organization_id, title,
               channel_type, billing_model, estimated_cost_minor, currency, status, created_at, submitted_at
        FROM bridge_checkout_intents
        ORDER BY created_at DESC
        LIMIT 25
      `)
      .all();

    const deliveries = db
      .prepare(`
        SELECT id, campaign_id, event_name, target_url, status, http_status, response_body, created_at, delivered_at
        FROM bridge_webhook_deliveries
        ORDER BY created_at DESC
        LIMIT 30
      `)
      .all();

    const autopilotCountRow = db
      .prepare(`
        SELECT
          COUNT(*) as total,
          SUM(CASE WHEN status = 'pending_approval' THEN 1 ELSE 0 END) as pending,
          SUM(CASE WHEN status = 'approved_applied' THEN 1 ELSE 0 END) as applied
        FROM bridge_autopilot_proposals
      `)
      .get() as { total: number; pending: number | null; applied: number | null };

    const baseUrl = resolvePublicBaseUrl(req);
    const allowedOrigins = getGeniisAllowedOrigins();
    const genuisSeoAppUrl = resolveGenuisSeoBaseUrl();
    const envOverrides = getBridgeEnvOverrides();
    res.json({
      baseUrl,
      allowedOrigins,
      genuisSeoAppUrl,
      envOverrides: {
        clientSecretRotated: Boolean(envOverrides.clientSecretRotated),
        webhookSecretRotated: Boolean(envOverrides.webhookSecretRotated),
        redirectUrisManaged: Boolean(envOverrides.redirectUrisManaged),
        envClientSecretSet: Boolean((process.env.GENIIS_OAUTH_CLIENT_SECRET || '').trim()),
        envWebhookSecretSet: Boolean(resolveEnvWebhookSecret()),
      },
      client: client
        ? {
            clientId: client.clientId,
            name: client.name,
            redirectUris: client.redirectUris,
            scopes: client.scopes,
            hasClientSecretConfigured: client.hasClientSecretConfigured,
            hasWebhookSecretConfigured: client.hasWebhookSecretConfigured,
            active: client.active,
            updatedAt: client.updatedAt,
          }
        : null,
      endpoints: {
        authorize: `${baseUrl}/api/v1/bridge/authorize`,
        token: `${baseUrl}/api/v1/bridge/token`,
        revoke: `${baseUrl}/api/v1/bridge/revoke`,
        studioGenerate: `${baseUrl}/api/v1/bridge/geniis/studio/generate`,
        prepareCampaign: `${baseUrl}/api/v1/bridge/geniis/prepare-campaign`,
        storefronts: `${baseUrl}/api/v1/bridge/geniis/storefronts`,
        storefrontsPrepare: `${baseUrl}/api/v1/bridge/geniis/storefronts/prepare`,
        campaignStats: `${baseUrl}/api/v1/bridge/geniis/campaigns/:campaignId/stats`,
        predictWorth: `${baseUrl}/api/v1/bridge/geniis/predict-worth`,
        organizations: `${baseUrl}/api/v1/bridge/geniis/organizations`,
        autopilotCheck: `${baseUrl}/api/v1/bridge/geniis/campaigns/:campaignId/autopilot-check`,
        autopilotProposals: `${baseUrl}/api/v1/bridge/geniis/autopilot/proposals`,
      },
      genuisSeoEndpoints: {
        workspaceEmbedUrl: `${baseUrl}/bridge/workspace`,
        authorizePopupUrl: `${baseUrl}/bridge/authorize?display=popup`,
        ssoTicket: `${baseUrl}/api/v1/bridge/sso-ticket`,
        ssoConsume: `${baseUrl}/api/v1/bridge/sso/consume`,
        workspaceContext: `${baseUrl}/api/v1/bridge/workspace/context`,
        workspaceSsoTicket: `${baseUrl}/api/v1/bridge/workspace/sso-ticket`,
        retargetFromSeo: `${baseUrl}/api/v1/bridge/geniis/retarget-from-seo`,
        seoHandshakeVerify: `${baseUrl}/api/v1/bridge/seo-handshake/verify`,
        canonicalAssetsList: `${baseUrl}/api/v1/bridge/assets`,
        canonicalAssetsEvents: `${baseUrl}/api/v1/bridge/assets/events`,
      },
      autopilotSummary: {
        total: Number(autopilotCountRow?.total || 0),
        pending: Number(autopilotCountRow?.pending || 0),
        applied: Number(autopilotCountRow?.applied || 0),
      },
      intents,
      deliveries,
    });
  }
);

bridgeRouter.post(
  '/admin/rotate-secrets',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const rotated = rotateGeniisBridgeCredentials({
        rotateClientSecret: body.rotateClientSecret !== false,
        rotateWebhookSecret: body.rotateWebhookSecret !== false,
      });

      try {
        logAudit({
          actorUserId: req.user?.id || 'admin',
          actorRole: req.user?.role || 'super_admin',
          action: 'BRIDGE_CREDENTIALS_ROTATED',
          targetType: 'oauth_bridge_client',
          targetId: GENIIS_BRIDGE_CLIENT_ID,
          details: {
            rotatedClientSecret: Boolean(rotated.clientSecret),
            rotatedWebhookSecret: Boolean(rotated.webhookSecret),
          },
        });
      } catch (auditErr) {
        console.warn('[bridge] Failed to log audit for credentials rotation:', auditErr);
      }

      try {
        schedulePostgresTablesSync(['oauth_bridge_clients', 'system_settings', 'audit_logs'], 200);
      } catch (syncErr) {
        console.warn('[bridge] schedulePostgresTablesSync failed:', syncErr);
      }

      res.json({
        ok: true,
        ...rotated,
      });
    } catch (err: unknown) {
      console.error('[bridge] Error rotating Geniis credentials:', err);
      res.status(500).json({
        error:
          'Erreur lors de la rotation des secrets du pont Geniis.',
      });
    }
  }
);

bridgeRouter.put(
  '/admin/redirect-uris',
  authenticateSession,
  requireRoles('super_admin', 'ops_admin'),
  async (req: AuthRequest, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const updatedUris = updateGeniisBridgeRedirectUris(body.redirectUris);

      logAudit({
        actorUserId: req.user!.id,
        actorRole: req.user!.role,
        action: 'BRIDGE_REDIRECT_URIS_UPDATED',
        targetType: 'oauth_bridge_client',
        targetId: GENIIS_BRIDGE_CLIENT_ID,
        details: { redirectUris: updatedUris },
      });
      schedulePostgresTablesSync(['oauth_bridge_clients', 'audit_logs'], 200);

      res.json({
        ok: true,
        redirectUris: updatedUris,
      });
    } catch (err: unknown) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Impossible de mettre à jour les Redirect URIs OAuth2.',
      });
    }
  }
);
