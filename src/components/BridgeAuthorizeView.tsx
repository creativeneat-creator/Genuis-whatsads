import { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Link2,
  Lock,
  LogOut,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import { toFrenchErrorMessage } from '../lib/errorMessages.ts';
import { formatSmartMoney } from '../lib/formatters.ts';
import type { AppLanguage } from '../lib/i18n.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { AuthPortal, type AuthSessionUser } from './AuthPortal.tsx';

interface BridgeAuthorizeContextResponse {
  valid: boolean;
  client: {
    clientId: string;
    name: string;
  };
  redirectUri: string;
  postMessageOrigin?: string | null;
  state: string;
  scopes: Array<{
    id: string;
    title: string;
    description: string;
  }>;
  user: {
    id: string;
    email: string;
    displayName: string;
    role: string;
    advertiserEligible: boolean;
    wallet: {
      available_minor: number;
      reserved_minor: number;
      currency: string;
    } | null;
  } | null;
}

interface BridgeAuthorizeViewProps {
  language: AppLanguage;
  onLanguageChange: (lang: AppLanguage, autoMode?: boolean) => void;
  onAuthenticated: (user: AuthSessionUser) => void;
  onExitToHome: () => void;
}

export function BridgeAuthorizeView({
  language,
  onLanguageChange,
  onAuthenticated,
  onExitToHome,
}: BridgeAuthorizeViewProps) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState<'approve' | 'deny' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [contextData, setContextData] = useState<BridgeAuthorizeContextResponse | null>(null);
  const [showAuthPortal, setShowAuthPortal] = useState(false);

  const readOAuthParams = () => {
    const sp = new URLSearchParams(window.location.search);
    return {
      client_id: sp.get('client_id') || '',
      redirect_uri: sp.get('redirect_uri') || '',
      response_type: sp.get('response_type') || 'code',
      scope: sp.get('scope') || '',
      state: sp.get('state') || '',
      code_challenge: sp.get('code_challenge') || '',
      code_challenge_method: sp.get('code_challenge_method') || 'S256',
      display: (sp.get('display') || '').trim().toLowerCase(),
    };
  };

  const loadContext = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = window.location.search || '';
      const res = await apiRequest<BridgeAuthorizeContextResponse>(
        `/api/v1/bridge/authorize/context${qs}`
      );
      setContextData(res);
      setShowAuthPortal(!res.user);
    } catch (err) {
      setError(toFrenchErrorMessage(err));
      setContextData(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const [modalFinished, setModalFinished] = useState<'approved' | 'denied' | null>(null);

  const handleDecision = async (decision: 'approve' | 'deny') => {
    setSubmitting(decision);
    setError(null);
    try {
      const params = readOAuthParams();
      const isModalOrPopup = params.display === 'modal' || params.display === 'popup';
      const res = await apiRequest<{
        approved: boolean;
        redirectTo: string;
        postMessageOrigin?: string;
        state?: string;
        code?: string;
        error?: string;
      }>('/api/v1/bridge/authorize/decision', {
        method: 'POST',
        body: { ...params, decision },
      });
      const parsed = new URL(res.redirectTo, window.location.origin);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new Error('URL de redirection invalide.');
      }

      if (isModalOrPopup && res.postMessageOrigin) {
        const msg = {
          type: 'WHATSADS_OAUTH_RESULT',
          approved: res.approved,
          state: res.state || params.state,
          redirectTo: parsed.toString(),
          ...(res.code ? { code: res.code } : {}),
          ...(res.error ? { error: res.error } : {}),
        };
        let delivered = false;
        try {
          if (window.opener && !window.opener.closed) {
            window.opener.postMessage(msg, res.postMessageOrigin);
            delivered = true;
          }
        } catch {}
        try {
          if (window.parent && window.parent !== window) {
            window.parent.postMessage(msg, res.postMessageOrigin);
            delivered = true;
          }
        } catch {}

        if (delivered) {
          setModalFinished(res.approved ? 'approved' : 'denied');
          setSubmitting(null);
          if (window.opener && !window.opener.closed) {
            window.setTimeout(() => {
              try {
                window.close();
              } catch {}
            }, 180);
          }
          return;
        }
      }

      window.location.assign(parsed.toString());
    } catch (err) {
      setError(toFrenchErrorMessage(err));
      setSubmitting(null);
    }
  };

  const handleSwitchAccount = async () => {
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
    } finally {
      setAuthToken(null);
      setShowAuthPortal(true);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6">
        <BrandLogo size="md" animated subtitle="Geniis Native Bridge" />
        <p className="mt-4 text-sm font-medium text-slate-600">
          Vérification de la demande OAuth 2.0 PKCE...
        </p>
      </div>
    );
  }

  if (modalFinished) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-slate-200 rounded-2xl p-6 text-center space-y-3">
          <CheckCircle2
            className={`w-10 h-10 mx-auto ${
              modalFinished === 'approved' ? 'text-emerald-600' : 'text-slate-400'
            }`}
          />
          <h1 className="text-lg font-extrabold text-slate-900">
            {modalFinished === 'approved'
              ? 'Liaison WhatsAds confirmée'
              : 'Autorisation refusée'}
          </h1>
          <p className="text-xs text-slate-600">
            {modalFinished === 'approved'
              ? 'Retour automatique vers votre espace Genuis SEO en cours. Vous pouvez fermer cette fenêtre.'
              : 'Aucun accès n’a été accordé. Vous pouvez fermer cette fenêtre.'}
          </p>
        </div>
      </div>
    );
  }

  if (error && !contextData) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <BrandLogo size="sm" subtitle="Connexion OAuth 2.0" />
            <span className="text-xs font-semibold text-rose-700 bg-rose-50 px-2.5 py-1 rounded-lg">
              Requête refusée
            </span>
          </div>
          <div className="flex items-start gap-3 p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-sm">
            <AlertTriangle className="w-5 h-5 shrink-0 text-rose-600 mt-0.5" />
            <div>
              <p className="font-bold">Impossible d’ouvrir l’écran d’autorisation</p>
              <p className="text-xs mt-1 text-rose-800">{error}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onExitToHome}
            className="w-full h-11 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition-colors"
          >
            Retour à l’accueil WhatsAds
          </button>
        </div>
      </div>
    );
  }

  if (showAuthPortal && contextData) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <div className="bg-slate-900 text-white px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-2 font-medium">
            <Link2 className="w-4 h-4 text-emerald-400" />
            Connectez votre compte <strong className="text-emerald-300">Annonceur / Agence WhatsAds</strong> pour lier{' '}
            <strong>{contextData.client.name}</strong>.
          </span>
          <span className="text-slate-300 font-mono text-[11px]">PKCE S256 vérifié</span>
        </div>
        <div className="flex-1">
          <AuthPortal
            language={language}
            onLanguageChange={onLanguageChange}
            initialMode="login"
            initialRole="advertiser"
            onAuthenticated={(signedUser) => {
              onAuthenticated(signedUser);
              setShowAuthPortal(false);
              void loadContext();
            }}
            onBackPublic={() => {
              const params = readOAuthParams();
              const isModalOrPopup = params.display === 'modal' || params.display === 'popup';
              if (isModalOrPopup && contextData.postMessageOrigin) {
                const cancelMsg = {
                  type: 'WHATSADS_OAUTH_RESULT',
                  approved: false,
                  state: params.state,
                  error: 'access_denied',
                };
                try {
                  if (window.opener && !window.opener.closed) {
                    window.opener.postMessage(cancelMsg, contextData.postMessageOrigin);
                    window.close();
                    return;
                  }
                } catch {}
                try {
                  if (window.parent && window.parent !== window) {
                    window.parent.postMessage(cancelMsg, contextData.postMessageOrigin);
                    setModalFinished('denied');
                    return;
                  }
                } catch {}
              }
              onExitToHome();
            }}
          />
        </div>
      </div>
    );
  }

  if (!contextData) return null;

  const user = contextData.user;
  let callbackHost = contextData.redirectUri;
  try {
    callbackHost = new URL(contextData.redirectUri).host;
  } catch {}

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-xl bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="bg-slate-900 text-white px-6 py-5 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <Link2 className="w-5 h-5 text-emerald-400" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] uppercase tracking-wider font-bold text-emerald-300">
                WhatsAds × Geniis Native Bridge
              </p>
              <h1 className="text-base sm:text-lg font-extrabold truncate">
                Autoriser l’accès à votre compte Annonceur
              </h1>
            </div>
          </div>
          <BrandLogo size="sm" />
        </div>

        <div className="p-6 space-y-5">
          {user && (
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-slate-50 border border-slate-200">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-slate-500">Compte connecté</p>
                <p className="text-sm font-extrabold text-slate-900 truncate">{user.displayName}</p>
                <p className="text-xs text-slate-600 truncate">
                  {user.email} · Rôle : <span className="font-semibold uppercase">{user.role}</span>
                </p>
              </div>
              <div className="flex items-center gap-3">
                {user.wallet && (
                  <div className="text-right">
                    <p className="text-[11px] text-slate-500 flex items-center justify-end gap-1">
                      <Wallet className="w-3.5 h-3.5 text-emerald-600" /> Wallet
                    </p>
                    <p className="text-sm font-extrabold font-mono tabular-nums text-emerald-700">
                      {formatSmartMoney(user.wallet.available_minor, user.wallet.currency)}
                    </p>
                  </div>
                )}
                <button
                  type="button"
                  onClick={handleSwitchAccount}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-100 text-xs font-semibold text-slate-700"
                >
                  <LogOut className="w-3.5 h-3.5" /> Changer
                </button>
              </div>
            </div>
          )}

          {user && !user.advertiserEligible && (
            <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs space-y-2">
              <div className="flex items-center gap-2 font-bold text-sm">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                Compte Annonceur ou Agence requis
              </div>
              <p>
                Vous êtes actuellement connecté avec un compte <strong>{user.role}</strong>. Pour lancer des campagnes depuis Geniis vers WhatsAds, veuillez vous connecter avec un compte Annonceur ou Agence.
              </p>
              <button
                type="button"
                onClick={handleSwitchAccount}
                className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold"
              >
                Se connecter avec un compte Annonceur
              </button>
            </div>
          )}

          {error && (
            <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
              {error}
            </div>
          )}

          <div className="space-y-2.5">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Permissions demandées par {contextData.client.name}
            </p>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
              {contextData.scopes.map((sc) => (
                <div key={sc.id} className="p-3.5 flex items-start gap-3 bg-white">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-bold text-slate-900">{sc.title}</span>
                      <code className="text-[11px] font-mono bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded">
                        {sc.id}
                      </code>
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5">{sc.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-start gap-2.5 text-xs text-emerald-950">
            <Lock className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            <div>
              <strong>Protection Séquestre WhatsAds :</strong> Geniis peut préparer des campagnes et générer des visuels Studio IA, mais <strong>aucun franc ne peut être débité</strong> sans votre confirmation explicite (PIN / OTP / MFA / Passkey) sur le Checkout WhatsAds.
            </div>
          </div>

          <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2 pt-1">
            <span>Redirection vérifiée : <strong className="text-slate-700">{callbackHost}</strong></span>
            <span className="inline-flex items-center gap-1 text-emerald-700 font-semibold">
              <ShieldCheck className="w-3.5 h-3.5" /> PKCE S256
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
            <button
              type="button"
              disabled={submitting !== null}
              onClick={() => handleDecision('deny')}
              className="h-11 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 text-sm font-bold transition-colors disabled:opacity-50"
            >
              {submitting === 'deny' ? 'Refus en cours...' : 'Refuser l’accès'}
            </button>
            <button
              type="button"
              disabled={submitting !== null || !user?.advertiserEligible}
              onClick={() => handleDecision('approve')}
              className="h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors"
            >
              {submitting === 'approve' ? 'Connexion à Geniis...' : 'Autoriser & lier à Geniis'}
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
