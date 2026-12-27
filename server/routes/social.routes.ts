import { Router } from 'express';
import { safeInlineJson } from '../utils/safeHtml.ts';
import { getDb } from '../db/client.ts';
import { deleteRemotePostgresRow, schedulePostgresTablesSync } from '../db/sync.service.ts';
import { ensureDynamicConfigFreshFromSupabase, ensureOperationalTablesFreshFromSupabase } from '../db/supabaseCache.service.ts';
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
socialRouter.get('/instagram/status', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    await ensureOperationalTablesFreshFromSupabase('social_oauth', ['oauth_accounts'], 15_000);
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
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur statut Instagram.' });
  }
});

socialRouter.get('/instagram/oauth/url', authenticateSession, async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const result = buildInstagramAuthorizeUrl({
      userId: req.user!.id,
      role: req.user!.role,
    });
    if (!result.configured) {
      res.status(400).json(result);
      return;
    }
    res.json(result);
  } catch (err: unknown) {
    res.status(500).json({ error: 'Erreur URL OAuth Instagram.' });
  }
});

socialRouter.get(['/instagram/oauth/callback', '/instagram/oauth/callback/'], async (req, res) => {
  const sendPopupError = (message: string) => {
    const safeMsg = escapeHtml(message);
    res.status(400).send(`<!doctype html><html><body style="font-family:sans-serif;padding:24px;color:#0f172a;">
      <p style="color:#be123c;font-weight:600;">${safeMsg}</p>
      <script>
        if (window.opener) {
          window.opener.postMessage({ type: 'WHATSADS_INSTAGRAM_OAUTH_ERROR', error: ${safeInlineJson(message)} }, window.location.origin);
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
    await ensureDynamicConfigFreshFromSupabase();
    const exchanged = await exchangeInstagramAuthCode(code);
    const saved = saveConnectedInstagramAccount({
      userId: state.userId,
      igAccountId: exchanged.igAccountId,
      igUsername: exchanged.igUsername,
    });
    schedulePostgresTablesSync(['oauth_accounts'], 200);

    res.status(200).send(`<!doctype html><html><body style="font-family:sans-serif;padding:24px;text-align:center;color:#0f172a;">
      <p style="color:#059669;font-weight:600;">Compte Instagram connecté à WhatsAds avec succès.</p>
      <script>
        if (window.opener) {
          window.opener.postMessage({ type: 'WHATSADS_INSTAGRAM_OAUTH_SUCCESS', account: ${safeInlineJson({
            id: saved.id,
            igAccountId: saved.igAccountId,
            igUsername: saved.igUsername,
            followersCount: exchanged.followersCount,
          })} }, window.location.origin);
          setTimeout(() => window.close(), 400);
        }
      </script>
    </body></html>`);
  } catch (err: unknown) {
    sendPopupError(err instanceof Error ? err.message : 'Erreur lors de la connexion Instagram.');
  }
});

socialRouter.delete('/instagram/accounts/:id', authenticateSession, async (req: AuthRequest, res) => {
  try {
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
    await deleteRemotePostgresRow('oauth_accounts', existing.id);
    res.json({ disconnected: true, id: existing.id });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur déconnexion Instagram.' });
  }
});

// ---------------------------------------------------------------------------
// Telegram Bot API Routes
// ---------------------------------------------------------------------------
socialRouter.get('/telegram/status', authenticateSession, async (_req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
    const creds = getTelegramBotCredentials();
    res.json({
      configured: creds.configured,
      botUsername: creds.botUsername || null,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur statut Telegram.' });
  }
});

socialRouter.post('/telegram/test-bot', authenticateSession, requireRoles(...ADMIN_ROLES), async (req: AuthRequest, res) => {
  try {
    await ensureDynamicConfigFreshFromSupabase();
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
      await ensureDynamicConfigFreshFromSupabase();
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
