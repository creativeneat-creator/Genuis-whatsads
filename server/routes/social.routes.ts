import { Router } from 'express';
import { getDb } from '../db/client.ts';
import { schedulePostgresAutoSync } from '../db/sync.service.ts';
import { authenticateSession, requireRoles, ADMIN_ROLES, type AuthRequest } from '../modules/identity/auth.middleware.ts';
import {
  buildInstagramAuthorizeUrl,
  DEFAULT_INSTAGRAM_SCOPES,
  exchangeInstagramAuthCode,
  getInstagramAppCredentials,
  getTelegramBotCredentials,
  saveConnectedInstagramAccount,
  testTelegramBotConnection,
  verifyInstagramOAuthState,
  verifyTelegramChannelViaBot,
} from '../modules/social/social.service.ts';

export const socialRouter = Router();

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

// ---------------------------------------------------------------------------
// Instagram Graph API / Meta OAuth Routes
// ---------------------------------------------------------------------------
socialRouter.get('/instagram/status', authenticateSession, (req: AuthRequest, res) => {
  const creds = getInstagramAppCredentials();
  const db = getDb();
  const accounts = db
    .prepare(
      `SELECT id, provider_user_id as ig_account_id, email as username, created_at
       FROM oauth_accounts
       WHERE user_id = ? AND provider = 'instagram'
       ORDER BY created_at DESC`
    )
    .all(req.user!.id);

  res.json({
    configured: creds.configured,
    viaMetaFallback: creds.viaMetaFallback,
    callbackUrl: creds.callbackUrl,
    defaultScopes: DEFAULT_INSTAGRAM_SCOPES,
    accounts,
  });
});

socialRouter.get('/instagram/oauth/url', authenticateSession, (req: AuthRequest, res) => {
  const result = buildInstagramAuthorizeUrl({
    userId: req.user!.id,
    role: req.user!.role,
  });
  if (!result.configured) {
    res.status(400).json(result);
    return;
  }
  res.json(result);
});

socialRouter.get(['/instagram/oauth/callback', '/instagram/oauth/callback/'], async (req, res) => {
  const sendPopupError = (message: string) => {
    const safeMsg = escapeHtml(message);
    res.status(400).send(`<!doctype html><html><body style="font-family:sans-serif;padding:24px;color:#0f172a;">
      <p style="color:#be123c;font-weight:600;">${safeMsg}</p>
      <script>
        if (window.opener) {
          window.opener.postMessage({ type: 'WHATSADS_INSTAGRAM_OAUTH_ERROR', error: ${JSON.stringify(message)} }, '*');
          setTimeout(() => window.close(), 1500);
        }
      </script>
    </body></html>`);
  };

  const errorParam = typeof req.query.error === 'string' ? req.query.error : '';
  if (errorParam) {
    sendPopupError(
      typeof req.query.error_description === 'string' ? req.query.error_description : 'Autorisation Instagram annulée.'
    );
    return;
  }

  const code = typeof req.query.code === 'string' ? req.query.code : '';
  const stateRaw = typeof req.query.state === 'string' ? req.query.state : '';
  const state = verifyInstagramOAuthState(stateRaw);
  if (!code || !state) {
    sendPopupError('Session OAuth Instagram expirée ou invalide.');
    return;
  }

  try {
    const exchanged = await exchangeInstagramAuthCode(code);
    const saved = saveConnectedInstagramAccount({
      userId: state.userId,
      igAccountId: exchanged.igAccountId,
      igUsername: exchanged.igUsername,
    });
    schedulePostgresAutoSync(200);

    res.status(200).send(`<!doctype html><html><body style="font-family:sans-serif;padding:24px;text-align:center;color:#0f172a;">
      <p style="color:#059669;font-weight:600;">Compte Instagram connecté à WhatsAds avec succès.</p>
      <script>
        if (window.opener) {
          window.opener.postMessage({ type: 'WHATSADS_INSTAGRAM_OAUTH_SUCCESS', account: ${JSON.stringify({
            id: saved.id,
            igAccountId: saved.igAccountId,
            igUsername: saved.igUsername,
            followersCount: exchanged.followersCount,
          })} }, '*');
          setTimeout(() => window.close(), 400);
        }
      </script>
    </body></html>`);
  } catch (err: unknown) {
    sendPopupError(err instanceof Error ? err.message : 'Erreur lors de la connexion Instagram.');
  }
});

socialRouter.delete('/instagram/accounts/:id', authenticateSession, (req: AuthRequest, res) => {
  const db = getDb();
  const existing = db
    .prepare("SELECT id, user_id FROM oauth_accounts WHERE id = ? AND provider = 'instagram'")
    .get(req.params.id) as { id: string; user_id: string } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Compte Instagram introuvable.' });
    return;
  }
  const isAdmin = ADMIN_ROLES.includes(req.user!.role);
  if (existing.user_id !== req.user!.id && !isAdmin) {
    res.status(403).json({ error: 'Accès refusé.' });
    return;
  }

  db.prepare('DELETE FROM oauth_accounts WHERE id = ?').run(existing.id);
  schedulePostgresAutoSync(200);
  res.json({ disconnected: true, id: existing.id });
});

// ---------------------------------------------------------------------------
// Telegram Bot API Routes
// ---------------------------------------------------------------------------
socialRouter.get('/telegram/status', authenticateSession, (_req: AuthRequest, res) => {
  const creds = getTelegramBotCredentials();
  res.json({
    configured: creds.configured,
    botUsername: creds.botUsername || null,
  });
});

socialRouter.post('/telegram/test-bot', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    const botTokenInput = typeof req.body?.botToken === 'string' ? req.body.botToken.trim() : undefined;
    const result = await testTelegramBotConnection(botTokenInput || undefined);
    if (!result.ok) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err: unknown) {
    res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Impossible de contacter Telegram Bot API.' });
  }
});

socialRouter.post(
  '/telegram/verify-channel',
  authenticateSession,
  requireRoles('publisher', ...ADMIN_ROLES),
  async (req: AuthRequest, res) => {
    const channelInput = typeof req.body?.channel === 'string' ? req.body.channel : '';
    try {
      const result = await verifyTelegramChannelViaBot(channelInput);
      if (!result.verified) {
        res.status(400).json(result);
        return;
      }
      res.json(result);
    } catch (err: unknown) {
      res.status(400).json({ verified: false, error: err instanceof Error ? err.message : 'Erreur vérification Telegram.' });
    }
  }
);
