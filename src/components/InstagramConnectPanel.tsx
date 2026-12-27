import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Instagram,
  Link2,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime } from '../lib/formatters.ts';

interface InstagramAccountItem {
  id: string;
  ig_account_id: string;
  username: string | null;
  created_at: string;
}

interface InstagramConnectPanelProps {
  mode?: 'publisher' | 'advertiser' | 'agency';
  compact?: boolean;
  onUpdated?: () => void;
}

export function InstagramConnectPanel({
  mode = 'publisher',
  compact = false,
  onUpdated,
}: InstagramConnectPanelProps) {
  const [configured, setConfigured] = useState(false);
  const [viaMetaFallback, setViaMetaFallback] = useState(false);
  const [callbackUrl, setCallbackUrl] = useState('');
  const [defaultScopes, setDefaultScopes] = useState<string[]>([]);
  const [accounts, setAccounts] = useState<InstagramAccountItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [copiedCallback, setCopiedCallback] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        configured: boolean;
        viaMetaFallback?: boolean;
        callbackUrl: string;
        defaultScopes?: string[];
        accounts: InstagramAccountItem[];
      }>('/api/v1/social/instagram/status');
      setConfigured(Boolean(res.configured));
      setViaMetaFallback(Boolean(res.viaMetaFallback));
      setCallbackUrl(res.callbackUrl || '');
      setDefaultScopes(res.defaultScopes || []);
      setAccounts(res.accounts || []);
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Erreur chargement statut Instagram.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const [oauthFallbackUrl, setOauthFallbackUrl] = useState<string | null>(null);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      const trusted = Boolean(origin) && origin === window.location.origin;
      if (!trusted) return;

      if (event.data?.type === 'WHATSADS_INSTAGRAM_OAUTH_SUCCESS') {
        const acc = event.data?.account as { igUsername?: string } | undefined;
        setErrorMsg(null);
        setOauthFallbackUrl(null);
        setStatusMsg(
          `Compte Instagram ${acc?.igUsername ? `@${acc.igUsername}` : ''} connecté avec succès à WhatsAds.`
        );
        void loadStatus();
        onUpdated?.();
      } else if (event.data?.type === 'WHATSADS_INSTAGRAM_OAUTH_ERROR') {
        setOauthFallbackUrl(null);
        setErrorMsg(String(event.data?.error || 'Autorisation Instagram annulée ou refusée.'));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [loadStatus, onUpdated]);

  const handleConnect = async () => {
    setConnecting(true);
    setErrorMsg(null);
    setOauthFallbackUrl(null);
    setStatusMsg(null);
    try {
      const res = await apiRequest<{ configured: boolean; url?: string; error?: string }>(
        '/api/v1/social/instagram/oauth/url'
      );
      if (!res.configured || !res.url) {
        setErrorMsg(res.error || 'Instagram Graph API non configurée sur la plateforme.');
        return;
      }
      const popup = window.open(res.url, 'whatsads_instagram_oauth', 'width=620,height=740');
      if (!popup) {
        setOauthFallbackUrl(res.url);
        setErrorMsg('Fenêtre bloquée par votre navigateur. Cliquez ci-dessous pour autoriser Instagram dans un nouvel onglet.');
      }
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Impossible d’ouvrir la connexion Instagram.');
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async (accountId: string) => {
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      await apiRequest(`/api/v1/social/instagram/accounts/${accountId}`, { method: 'DELETE' });
      setStatusMsg('Compte Instagram révoqué et déconnecté.');
      await loadStatus();
      onUpdated?.();
    } catch (e: unknown) {
      setErrorMsg(e instanceof Error ? e.message : 'Erreur lors de la déconnexion Instagram.');
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0 space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-pink-700 dark:text-pink-400">
            <ShieldCheck className="w-4 h-4 shrink-0" />
            <span>
              Instagram Graph API · Meta OAuth{viaMetaFallback ? ' (via Meta App)' : ''}
            </span>
          </div>
          <h4 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white truncate">
            {mode === 'publisher'
              ? 'Compte Instagram Professionnel & Créateur'
              : 'Compte Instagram Entreprise'}
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Connectez votre compte Instagram Business/Creator lié à une Page Facebook pour vérifier automatiquement vos abonnés et insights officiels.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={connecting}
            onClick={() => void handleConnect()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gradient-to-r from-pink-600 to-rose-600 hover:from-pink-700 hover:to-rose-700 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors"
          >
            <Link2 className="w-3.5 h-3.5 shrink-0" />
            <span>{connecting ? 'Ouverture...' : 'Connecter Instagram'}</span>
          </button>
          <button
            type="button"
            onClick={() => void loadStatus()}
            aria-label="Actualiser statut Instagram"
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {statusMsg && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
          <span>{statusMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 px-3.5 py-2.5 text-xs text-rose-900 dark:text-rose-200 space-y-2">
          <div>{errorMsg}</div>
          {oauthFallbackUrl && (
            <a
              href={oauthFallbackUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold"
            >
              Ouvrir dans un nouvel onglet
            </a>
          )}
        </div>
      )}

      {!configured && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-3.5 space-y-2 text-xs text-amber-900 dark:text-amber-200">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="font-semibold">
              OAuth Instagram en attente des clés Meta / Instagram App (Admin → Configuration Globale)
            </span>
            {callbackUrl && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(callbackUrl);
                  setCopiedCallback(true);
                  setTimeout(() => setCopiedCallback(false), 1800);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-[11px] font-semibold whitespace-nowrap shrink-0"
              >
                {copiedCallback ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                <span>{copiedCallback ? 'Callback copié' : 'Copier Callback URL'}</span>
              </button>
            )}
          </div>
          {callbackUrl && (
            <div className="font-mono text-[11px] break-all text-slate-700 dark:text-slate-300">
              {callbackUrl}
            </div>
          )}
          {defaultScopes.length > 0 && (
            <div className="text-[11px] text-amber-800 dark:text-amber-300/90">
              Scopes requis : <span className="font-mono">{defaultScopes.join(', ')}</span>
            </div>
          )}
        </div>
      )}

      {accounts.length === 0 ? (
        !compact && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 p-4 text-xs text-slate-600 dark:text-slate-400 space-y-1">
            <div className="font-semibold text-slate-800 dark:text-slate-200">
              Aucun compte Instagram connecté via OAuth
            </div>
            <p>
              Vous pouvez déclarer manuellement un canal Instagram ci-dessous pour le suivi par lien/pixel, ou connecter votre compte officiel via Meta Graph API pour certifier votre portée.
            </p>
          </div>
        )
      ) : (
        <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          {accounts.map((acc) => (
            <div
              key={acc.id}
              className="p-3.5 flex flex-wrap items-center justify-between gap-3 bg-white dark:bg-slate-900"
            >
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-pink-100 dark:bg-pink-950/60 text-pink-700 dark:text-pink-300 flex items-center justify-center shrink-0">
                  <Instagram className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                    {acc.username ? `@${acc.username.replace(/^@/, '')}` : `Compte IG #${acc.ig_account_id}`}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                    ID Graph : {acc.ig_account_id} · Connecté le {formatDateTime(acc.created_at)}
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void handleDisconnect(acc.id)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-rose-200 dark:border-rose-800/70 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-semibold whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Révoquer</span>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
