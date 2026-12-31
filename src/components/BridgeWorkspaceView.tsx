import { useCallback, useEffect, useMemo, useRef, useState, Suspense, lazy } from 'react';
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Layers,
  LogOut,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import { toFrenchErrorMessage } from '../lib/errorMessages.ts';
import { formatSmartMoney } from '../lib/formatters.ts';
import type { AppLanguage } from '../lib/i18n.ts';
import type { AiStudioCampaignContext, AiStudioCampaignReturnPayload } from '../types/whatsads.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { AuthPortal, type AuthSessionUser } from './AuthPortal.tsx';

const CampaignBuilder = lazy(() =>
  import('./CampaignBuilder.tsx').then((m) => ({ default: m.CampaignBuilder }))
);
const AIStudioWorkspace = lazy(() =>
  import('./AIStudioWorkspace.tsx').then((m) => ({ default: m.AIStudioWorkspace }))
);

interface BridgeWorkspaceCampaign {
  id: string;
  title: string;
  objective: string;
  channelType: string;
  billingModel: string;
  status: string;
  moderationStatus: string;
  budgetTotalMinor: number;
  budgetSpentMinor: number;
  currency: string;
  createdAt: string;
  intentId: string | null;
  draftId: string | null;
  geniisOrganizationId: string | null;
  stats: {
    impressions: number;
    worthVerifiedViews: number;
    clicks: number;
    leadsCaptured: number;
  };
}

interface BridgeWorkspaceProposal {
  id: string;
  campaign_id?: string;
  campaignId?: string;
  campaign_title?: string;
  campaignTitle?: string;
  diagnosis_summary?: string;
  diagnosisSummary?: string;
  proposed_action?: string;
  proposedAction?: string;
  trigger_reason?: string;
  triggerReason?: string;
  status?: string;
}

interface BridgeWorkspaceContextResponse {
  authenticated: boolean;
  verificationRequired?: boolean;
  user: {
    id: string;
    email: string;
    fullName: string;
    role: string;
    countryCode: string;
    preferredLanguage: string;
    advertiserEligible: boolean;
  } | null;
  wallet: {
    available_minor: number;
    reserved_minor: number;
    currency: string;
  } | null;
  allowedOrigins: string[];
  orgId: string | null;
  campaigns: BridgeWorkspaceCampaign[];
  statsSummary: {
    totalCampaigns: number;
    activeCampaigns: number;
    impressions: number;
    worthVerifiedViews: number;
    clicks: number;
    leadsCaptured: number;
    spentMinor: number;
    currency: string;
  };
  autopilotProposals: BridgeWorkspaceProposal[];
}

interface BridgeWorkspaceViewProps {
  language: AppLanguage;
  onLanguageChange: (lang: AppLanguage, autoMode?: boolean) => void;
  onAuthenticated: (user: AuthSessionUser) => void;
  onExitToHome: () => void;
}

const CHANNEL_LABELS: Record<string, string> = {
  whatsapp_status: 'WhatsApp Statut',
  whatsapp_channel: 'Chaîne WhatsApp',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  facebook: 'Facebook',
  instagram: 'Instagram',
  telegram: 'Telegram',
  web: 'Web Display',
  sms: 'SMS',
};

const STATUS_STYLES: Record<string, { label: string; className: string }> = {
  active: { label: 'Active', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  running: { label: 'En cours', className: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  draft: { label: 'Brouillon', className: 'bg-slate-100 text-slate-700 border-slate-200' },
  pending_review: { label: 'Modération', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  pending_moderation: { label: 'Modération', className: 'bg-amber-50 text-amber-700 border-amber-200' },
  paused: { label: 'En pause', className: 'bg-orange-50 text-orange-700 border-orange-200' },
  rejected: { label: 'Refusée', className: 'bg-rose-50 text-rose-700 border-rose-200' },
  completed: { label: 'Terminée', className: 'bg-sky-50 text-sky-700 border-sky-200' },
};

function readSafeUrl(raw: string | null): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {}
  return undefined;
}

export function BridgeWorkspaceView({
  language,
  onLanguageChange,
  onAuthenticated,
  onExitToHome,
}: BridgeWorkspaceViewProps) {
  const initialQuery = useMemo(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      return {
        orgId: (sp.get('orgId') || '').trim() || undefined,
        campaignId: (sp.get('campaignId') || '').trim() || null,
        mode: (sp.get('mode') || '').trim().toLowerCase() === 'stats' ? 'stats' : 'create',
        sourceUrl: readSafeUrl(sp.get('sourceUrl')),
        title: (sp.get('title') || '').trim().slice(0, 140) || undefined,
        imageUrl: readSafeUrl(sp.get('imageUrl')),
        clientId: (sp.get('clientId') || '').trim().slice(0, 120) || undefined,
        postMessageOriginRaw: (sp.get('postMessageOrigin') || '').trim(),
      };
    } catch {
      return {
        orgId: undefined,
        campaignId: null,
        mode: 'create' as const,
        sourceUrl: undefined,
        title: undefined,
        imageUrl: undefined,
        clientId: undefined,
        postMessageOriginRaw: '',
      };
    }
  }, []);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [context, setContext] = useState<BridgeWorkspaceContextResponse | null>(null);
  const [activePanel, setActivePanel] = useState<'create' | 'studio'>('create');
  const [statsExpanded, setStatsExpanded] = useState<boolean>(true);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [studioContext, setStudioContext] = useState<AiStudioCampaignContext | null>(null);
  const [pendingStudioReturn, setPendingStudioReturn] = useState<AiStudioCampaignReturnPayload | null>(null);
  const [activeOrgId, setActiveOrgId] = useState<string | undefined>(initialQuery.orgId);
  const [focusedCampaignId, setFocusedCampaignId] = useState<string | null>(initialQuery.campaignId);
  const [dynamicParentOrigin, setDynamicParentOrigin] = useState<string | null>(null);
  const [pendingSsoLink, setPendingSsoLink] = useState<{ url: string; label: string } | null>(null);
  const [prefill, setPrefill] = useState<{
    url?: string;
    name?: string;
    imageUrl?: string;
    clientId?: string;
    sourceLabel?: string;
    isLocalBusiness?: boolean;
    nonce?: number;
  } | null>(() => {
    if (initialQuery.sourceUrl || initialQuery.title || initialQuery.imageUrl || initialQuery.clientId) {
      return {
        url: initialQuery.sourceUrl,
        name: initialQuery.title,
        imageUrl: initialQuery.imageUrl,
        clientId: initialQuery.clientId,
        sourceLabel: 'Genuis SEO / WordPress',
        isLocalBusiness: false,
        nonce: Date.now(),
      };
    }
    return null;
  });
  const [decidingProposalId, setDecidingProposalId] = useState<string | null>(null);
  const [openingSso, setOpeningSso] = useState(false);
  const statsSectionRef = useRef<HTMLDivElement | null>(null);
  const hasLoadedOnceRef = useRef(false);
  const focusedCampaignIdRef = useRef<string | null>(initialQuery.campaignId);
  focusedCampaignIdRef.current = focusedCampaignId;

  const validatedParentOrigin = useMemo(() => {
    if (dynamicParentOrigin && context?.allowedOrigins?.includes(dynamicParentOrigin)) {
      return dynamicParentOrigin;
    }
    if (!initialQuery.postMessageOriginRaw || !context?.allowedOrigins?.length) return null;
    try {
      const origin = new URL(initialQuery.postMessageOriginRaw).origin;
      return context.allowedOrigins.includes(origin) ? origin : null;
    } catch {
      return null;
    }
  }, [dynamicParentOrigin, initialQuery.postMessageOriginRaw, context?.allowedOrigins]);

  const emitBridgeEvent = useCallback(
    (payload: Record<string, unknown>) => {
      if (!validatedParentOrigin) return;
      try {
        if (window.parent && window.parent !== window) {
          window.parent.postMessage(payload, validatedParentOrigin);
        }
      } catch {}
      try {
        if (window.opener && !window.opener.closed) {
          window.opener.postMessage(payload, validatedParentOrigin);
        }
      } catch {}
    },
    [validatedParentOrigin]
  );

  const focusCampaignInList = useCallback((campaigns: BridgeWorkspaceCampaign[], targetId: string) => {
    const match = campaigns.find((c) => c.id === targetId);
    if (!match) return;
    if (match.status === 'draft') {
      setEditingDraftId(match.id);
      setActivePanel('create');
    } else {
      setStatsExpanded(true);
      window.setTimeout(() => {
        document.getElementById(`ws-camp-${match.id}`)?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      }, 180);
    }
  }, []);

  const loadContext = useCallback(
    async (silent = false, forceFresh = false) => {
      const effectiveSilent = silent || hasLoadedOnceRef.current;
      if (effectiveSilent) setRefreshing(true);
      else setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (activeOrgId) params.set('orgId', activeOrgId);
        if (forceFresh) params.set('fresh', '1');
        const qs = params.toString() ? `?${params.toString()}` : '';
        const res = await apiRequest<BridgeWorkspaceContextResponse>(
          `/api/v1/bridge/workspace/context${qs}`
        );
        const firstLoad = !hasLoadedOnceRef.current;
        hasLoadedOnceRef.current = true;
        setContext(res);
        if (firstLoad && focusedCampaignIdRef.current) {
          focusCampaignInList(res.campaigns, focusedCampaignIdRef.current);
        } else if (firstLoad && initialQuery.mode === 'stats') {
          setStatsExpanded(true);
          window.setTimeout(() => {
            statsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          }, 150);
        }
      } catch (err) {
        setError(toFrenchErrorMessage(err));
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [activeOrgId, focusCampaignInList, initialQuery.mode]
  );

  useEffect(() => {
    void loadContext(hasLoadedOnceRef.current, false);
  }, [loadContext]);

  useEffect(() => {
    if (!context) return;
    emitBridgeEvent({
      type: 'WHATSADS_WORKSPACE_READY',
      authenticated: context.authenticated,
      orgId: context.orgId || null,
      userId: context.user?.id || null,
    });
  }, [context, emitBridgeEvent]);

  // Listen for validated context updates from parent Genuis SEO modal without iframe reload
  useEffect(() => {
    const allowedOrigins = context?.allowedOrigins || [];
    if (allowedOrigins.length === 0) return;
    const onMessage = (event: MessageEvent) => {
      if (!allowedOrigins.includes(event.origin)) return;
      const data = event.data as Record<string, unknown> | null;
      if (!data || typeof data !== 'object') return;
      if (data.type !== 'WHATSADS_SET_CONTEXT') return;
      setDynamicParentOrigin(event.origin);
      if (typeof data.orgId === 'string') {
        const nextOrg = data.orgId.trim().slice(0, 120) || undefined;
        setActiveOrgId(nextOrg);
      }
      if (typeof data.campaignId === 'string') {
        const nextCampaignId = data.campaignId.trim().slice(0, 120) || null;
        setFocusedCampaignId(nextCampaignId);
        if (nextCampaignId && context?.campaigns?.length) {
          focusCampaignInList(context.campaigns, nextCampaignId);
        }
      }
      const nextUrl = readSafeUrl(typeof data.sourceUrl === 'string' ? data.sourceUrl : null);
      const nextTitle = typeof data.title === 'string' ? data.title.trim().slice(0, 140) : undefined;
      const nextImg = readSafeUrl(typeof data.imageUrl === 'string' ? data.imageUrl : null);
      const nextClient = typeof data.clientId === 'string' ? data.clientId.trim().slice(0, 120) : undefined;
      if (nextUrl || nextTitle || nextImg || nextClient) {
        setPrefill({
          url: nextUrl,
          name: nextTitle,
          imageUrl: nextImg,
          clientId: nextClient,
          sourceLabel: 'Genuis SEO / WordPress',
          isLocalBusiness: false,
          nonce: Date.now(),
        });
        setActivePanel('create');
      }
      if (data.mode === 'stats') {
        setStatsExpanded(true);
        window.setTimeout(() => {
          statsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 120);
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [context?.allowedOrigins, context?.campaigns, focusCampaignInList]);

  const handleOpenInWhatsAds = async (targetPath = '/', label = 'Ouvrir dans WhatsAds') => {
    setOpeningSso(true);
    setError(null);
    setPendingSsoLink(null);
    try {
      const res = await apiRequest<{ ssoUrl: string; targetPath: string }>(
        '/api/v1/bridge/workspace/sso-ticket',
        {
          method: 'POST',
          body: { targetPath },
        }
      );
      emitBridgeEvent({
        type: 'WHATSADS_SSO_OPENED',
        targetUrl: res.ssoUrl,
        targetPath: res.targetPath,
      });
      setPendingSsoLink({ url: res.ssoUrl, label });
      try {
        const anchor = document.createElement('a');
        anchor.href = res.ssoUrl;
        anchor.target = '_blank';
        anchor.rel = 'noopener noreferrer';
        anchor.style.display = 'none';
        document.body.appendChild(anchor);
        anchor.click();
        document.body.removeChild(anchor);
      } catch {}
      setNotice('Lien de connexion directe prêt (valide 60 secondes). Si l’onglet ne s’ouvre pas automatiquement, cliquez sur le bouton ci-contre.');
    } catch (err) {
      setError(toFrenchErrorMessage(err));
    } finally {
      setOpeningSso(false);
    }
  };

  const handleCloseOrExit = () => {
    if (window.parent !== window) {
      emitBridgeEvent({ type: 'WHATSADS_WORKSPACE_CLOSE' });
      return;
    }
    onExitToHome();
  };

  const handleSwitchAccount = async () => {
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' }).catch(() => {});
    } finally {
      setAuthToken(null);
      await loadContext(false);
    }
  };

  const handleDecideProposal = async (proposalId: string, decision: 'approve' | 'reject') => {
    setDecidingProposalId(proposalId);
    setError(null);
    try {
      await apiRequest(`/api/v1/bridge/workspace/autopilot/${encodeURIComponent(proposalId)}/decide`, {
        method: 'POST',
        body: { decision },
      });
      setNotice(
        decision === 'approve'
          ? 'Recommandation Autopilot appliquée avec succès.'
          : 'Recommandation Autopilot ignorée.'
      );
      await loadContext(true);
    } catch (err) {
      setError(toFrenchErrorMessage(err));
    } finally {
      setDecidingProposalId(null);
    }
  };

  const maxBarValue = useMemo(() => {
    const list = context?.campaigns || [];
    return Math.max(
      1,
      ...list.map((c) => Math.max(c.stats.impressions, c.stats.worthVerifiedViews, c.stats.clicks * 5))
    );
  }, [context?.campaigns]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center p-6">
        <BrandLogo size="md" animated subtitle="Cockpit Campagnes Genuis SEO" />
        <p className="mt-4 text-sm font-medium text-slate-600 dark:text-slate-300">
          Chargement de l’espace création &amp; Studio Créa…
        </p>
      </div>
    );
  }

  if (!context?.authenticated || !context.user) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
        <div className="border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" subtitle="Connexion directe Genuis SEO" />
            <span className="hidden sm:inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="w-3.5 h-3.5" /> Session sécurisée
            </span>
          </div>
          {window.parent === window && (
            <button
              type="button"
              onClick={onExitToHome}
              className="text-xs font-semibold text-slate-600 hover:text-slate-900 dark:text-slate-300"
            >
              Retour
            </button>
          )}
        </div>
        <div className="flex-1">
          <AuthPortal
            language={language}
            onLanguageChange={onLanguageChange}
            initialMode="login"
            initialRole="advertiser"
            onAuthenticated={(signedUser) => {
              onAuthenticated(signedUser);
              void loadContext(false);
            }}
            onBackPublic={handleCloseOrExit}
          />
        </div>
      </div>
    );
  }

  const user = context.user;
  const wallet = context.wallet;
  const summary = context.statsSummary;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Compact Sticky Cockpit Header */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 py-2.5">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo size="sm" subtitle="Pont Campagnes" />
            <div className="hidden md:flex items-center gap-2 pl-3 border-l border-slate-200 dark:border-slate-700 min-w-0">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-200 truncate max-w-[180px]">
                {user.fullName || user.email}
              </span>
              {activeOrgId && (
                <span className="text-[11px] font-medium text-slate-500 bg-slate-100 dark:bg-slate-800 px-2 py-0.5 rounded-md truncate max-w-[140px]">
                  Org: {activeOrgId}
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => setActivePanel('create')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                activePanel === 'create'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              <PlusCircle className="w-3.5 h-3.5" /> Campagne
            </button>
            <button
              type="button"
              onClick={() => setActivePanel('studio')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                activePanel === 'studio'
                  ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" /> Studio Créa
            </button>
            <button
              type="button"
              onClick={() => {
                setStatsExpanded(true);
                statsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 dark:text-slate-300 hover:text-slate-900 transition-colors"
            >
              <BarChart3 className="w-3.5 h-3.5" /> Stats ({summary.totalCampaigns})
            </button>
          </div>

          <div className="flex items-center gap-2">
            {wallet && (
              <div className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-bold">
                <Wallet className="w-3.5 h-3.5" />
                {formatSmartMoney(wallet.available_minor, wallet.currency)}
              </div>
            )}
            <button
              type="button"
              disabled={refreshing}
              onClick={() => void loadContext(true, true)}
              title="Actualiser les données"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              disabled={openingSso}
              onClick={() => void handleOpenInWhatsAds('/?tab=overview')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold transition-colors disabled:opacity-60"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">
                {openingSso ? 'Ouverture…' : 'Ouvrir dans WhatsAds'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => void handleSwitchAccount()}
              title="Changer de compte"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:text-rose-600"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
            {window.parent !== window && (
              <button
                type="button"
                onClick={handleCloseOrExit}
                title="Fermer la fenêtre"
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-5 space-y-5">
        {context.verificationRequired && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-sm">Vérification de votre compte requise</p>
                <p className="mt-0.5">
                  Validez votre adresse e-mail ou votre numéro de téléphone sur WhatsAds pour activer la création et le suivi de campagnes depuis Genuis SEO.
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={openingSso}
              onClick={() => void handleOpenInWhatsAds('/?tab=overview', 'Vérifier sur WhatsAds')}
              className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold"
            >
              Vérifier mon compte
            </button>
          </div>
        )}

        {!context.verificationRequired && !user.advertiserEligible && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-sm">Compte Annonceur ou Agence requis</p>
                <p className="mt-0.5">
                  Vous êtes connecté en tant que <strong>{user.role}</strong>. Connectez-vous avec un compte Annonceur ou Agence pour créer des campagnes depuis Genuis SEO.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleSwitchAccount()}
              className="px-3.5 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold"
            >
              Changer de compte
            </button>
          </div>
        )}

        {error && (
          <div className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-center justify-between gap-2">
            <span>{error}</span>
            <button type="button" onClick={() => setError(null)} className="text-rose-600 font-bold">
              Fermer
            </button>
          </div>
        )}

        {notice && (
          <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              {notice}
            </span>
            <div className="flex items-center gap-2">
              {pendingSsoLink && (
                <a
                  href={pendingSsoLink.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => setPendingSsoLink(null)}
                  className="inline-flex items-center gap-1 px-3 py-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold"
                >
                  {pendingSsoLink.label} <ExternalLink className="w-3 h-3" />
                </a>
              )}
              <button
                type="button"
                onClick={() => {
                  setNotice(null);
                  setPendingSsoLink(null);
                }}
                className="text-emerald-700 font-bold"
              >
                Fermer
              </button>
            </div>
          </div>
        )}

        {/* UPPER SECTION: Full Campaign Builder or Studio Créa */}
        {user.advertiserEligible && (
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <Suspense
              fallback={
                <div className="p-10 text-center text-xs text-slate-500">
                  Chargement du module…
                </div>
              }
            >
              {activePanel === 'create' ? (
                <div className="p-3 sm:p-5">
                  <CampaignBuilder
                    defaultCountry={user.countryCode || 'BJ'}
                    userRole={user.role}
                    editingDraftCampaignId={editingDraftId}
                    onClearEditingDraft={() => setEditingDraftId(null)}
                    initialStorefrontPrefill={prefill}
                    onConsumedStorefrontPrefill={() => setPrefill(null)}
                    onCampaignCreated={() => {
                      setEditingDraftId(null);
                      setStudioContext(null);
                      setPendingStudioReturn(null);
                      setNotice('Campagne enregistrée ! Consultez son évolution ci-dessous.');
                      emitBridgeEvent({
                        type: 'WHATSADS_CAMPAIGN_CREATED',
                        orgId: activeOrgId || null,
                      });
                      void loadContext(true, false);
                      setStatsExpanded(true);
                      window.setTimeout(() => {
                        statsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }, 150);
                    }}
                    onOpenAiStudio={(ctx) => {
                      setStudioContext(ctx);
                      setActivePanel('studio');
                    }}
                    onOpenWebCampaignStudio={(webPrefill) => {
                      const nextPath = webPrefill.url
                        ? `/?tab=overview&webUrl=${encodeURIComponent(webPrefill.url)}`
                        : '/?tab=overview';
                      void handleOpenInWhatsAds(nextPath);
                    }}
                    pendingStudioReturn={pendingStudioReturn}
                    onConsumedStudioReturn={() => setPendingStudioReturn(null)}
                  />
                </div>
              ) : (
                <div className="p-3 sm:p-5">
                  <div className="flex items-center justify-between gap-2 pb-3 mb-3 border-b border-slate-200 dark:border-slate-800">
                    <div>
                      <h2 className="text-sm font-extrabold">Studio Créa WhatsAds</h2>
                      <p className="text-xs text-slate-500">
                        Créez ou choisissez un média puis revenez automatiquement dans votre campagne.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setActivePanel('create')}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-bold hover:bg-slate-50 dark:hover:bg-slate-800"
                    >
                      Retour à la campagne
                    </button>
                  </div>
                  <AIStudioWorkspace
                    userRole={user.role}
                    preferredCurrency={studioContext?.currency || wallet?.currency || 'XOF'}
                    campaignContext={studioContext}
                    onClearCampaignContext={() => {
                      setStudioContext(null);
                      setActivePanel('create');
                    }}
                    onReturnToCampaign={(payload) => {
                      setPendingStudioReturn(payload);
                      emitBridgeEvent({
                        type: 'WHATSADS_STUDIO_ASSET_SELECTED',
                        assetIds: payload.studioAssetIds || [],
                        mediaType: payload.mediaType,
                        mediaUrl: payload.mediaUrl,
                      });
                      setActivePanel('create');
                    }}
                    onNavigateToWallet={() => void handleOpenInWhatsAds('/?tab=wallet')}
                    onOpenLocalCommerce={() => void handleOpenInWhatsAds('/?tab=local_commerce')}
                  />
                </div>
              )}
            </Suspense>
          </section>
        )}

        {/* LOWER SECTION: Campaigns Management & Evolution Stats */}
        <section
          ref={statsSectionRef}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
        >
          <button
            type="button"
            onClick={() => setStatsExpanded((v) => !v)}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors"
          >
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center text-emerald-700 dark:text-emerald-400">
                <BarChart3 className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold">
                  Mes campagnes &amp; statistiques d’évolution
                </h2>
                <p className="text-xs text-slate-500">
                  {summary.totalCampaigns} campagne(s) • {summary.activeCampaigns} active(s) • Suivi en direct WORTH
                </p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <span className="hidden sm:inline text-xs font-bold text-emerald-700 dark:text-emerald-400">
                {statsExpanded ? 'Réduire' : 'Déplier'}
              </span>
              {statsExpanded ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
            </div>
          </button>

          {statsExpanded && (
            <div className="px-5 pb-5 pt-2 border-t border-slate-100 dark:border-slate-800 space-y-5">
              {/* KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                <KpiTile label="Campagnes" value={String(summary.totalCampaigns)} />
                <KpiTile label="Actives" value={String(summary.activeCampaigns)} accent />
                <KpiTile label="Impressions" value={summary.impressions.toLocaleString('fr-FR')} />
                <KpiTile label="Vues WORTH" value={summary.worthVerifiedViews.toLocaleString('fr-FR')} accent />
                <KpiTile label="Clics" value={summary.clicks.toLocaleString('fr-FR')} />
                <KpiTile
                  label="Dépensé"
                  value={formatSmartMoney(summary.spentMinor, summary.currency)}
                />
              </div>

              {/* Autopilot Proposals */}
              {context.autopilotProposals.length > 0 && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-800/70 bg-amber-50/50 dark:bg-amber-950/20 p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900 dark:text-amber-300">
                    <Sparkles className="w-4 h-4 text-amber-600" />
                    Recommandations Autopilot en attente ({context.autopilotProposals.length})
                  </div>
                  <div className="space-y-2">
                    {context.autopilotProposals.map((p) => {
                      const summaryText = p.diagnosis_summary || p.diagnosisSummary || p.trigger_reason || p.triggerReason || 'Optimisation recommandée';
                      const actionText = p.proposed_action || p.proposedAction || 'action';
                      const title = p.campaign_title || p.campaignTitle || 'Campagne';
                      return (
                        <div
                          key={p.id}
                          className="bg-white dark:bg-slate-900 border border-amber-200/80 dark:border-amber-900 rounded-lg p-3 flex flex-wrap items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-xs font-bold text-slate-900 dark:text-slate-100">
                              {title} — <span className="text-amber-700 dark:text-amber-400">{actionText}</span>
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                              {summaryText}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              disabled={decidingProposalId === p.id}
                              onClick={() => void handleDecideProposal(p.id, 'reject')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50"
                            >
                              <XCircle className="w-3.5 h-3.5" /> Ignorer
                            </button>
                            <button
                              type="button"
                              disabled={decidingProposalId === p.id}
                              onClick={() => void handleDecideProposal(p.id, 'approve')}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-xs font-bold text-white"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" /> Appliquer
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Campaigns Evolution List */}
              {context.campaigns.length === 0 ? (
                <div className="py-10 text-center border border-dashed border-slate-200 dark:border-slate-700 rounded-xl space-y-2">
                  <Layers className="w-7 h-7 mx-auto text-slate-400" />
                  <p className="text-sm font-bold text-slate-700 dark:text-slate-200">
                    Aucune campagne liée pour le moment
                  </p>
                  <p className="text-xs text-slate-500">
                    Créez votre première campagne juste au-dessus pour suivre ses vues vérifiées WORTH et ses clics ici.
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {context.campaigns.map((camp) => {
                    const st = STATUS_STYLES[camp.status] || {
                      label: camp.status,
                      className: 'bg-slate-100 text-slate-700 border-slate-200',
                    };
                    const worthPct = Math.min(100, Math.round((camp.stats.worthVerifiedViews / maxBarValue) * 100));
                    const impPct = Math.min(100, Math.round((camp.stats.impressions / maxBarValue) * 100));
                    return (
                      <div
                        id={`ws-camp-${camp.id}`}
                        key={camp.id}
                        className={`p-3.5 rounded-xl border flex flex-col lg:flex-row lg:items-center gap-4 transition-colors ${
                          focusedCampaignId === camp.id
                            ? 'border-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/20'
                            : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40'
                        }`}
                      >
                        <div className="min-w-0 lg:w-[30%]">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-bold truncate max-w-[220px]">
                              {camp.title}
                            </span>
                            <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border ${st.className}`}>
                              {st.label}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {CHANNEL_LABELS[camp.channelType] || camp.channelType} • {camp.billingModel} • Budget {formatSmartMoney(camp.budgetTotalMinor, camp.currency)}
                          </div>
                        </div>

                        <div className="flex-1 space-y-1.5">
                          <div className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                            <span className="w-20 shrink-0">Impressions</span>
                            <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                              <div className="h-full rounded-full bg-slate-500" style={{ width: `${impPct}%` }} />
                            </div>
                            <span className="w-14 text-right font-bold tabular-nums">
                              {camp.stats.impressions.toLocaleString('fr-FR')}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-[11px] text-emerald-700 dark:text-emerald-400">
                            <span className="w-20 shrink-0 font-semibold">Vues WORTH</span>
                            <div className="flex-1 h-2 rounded-full bg-emerald-100 dark:bg-emerald-950 overflow-hidden">
                              <div className="h-full rounded-full bg-emerald-600" style={{ width: `${worthPct}%` }} />
                            </div>
                            <span className="w-14 text-right font-bold tabular-nums">
                              {camp.stats.worthVerifiedViews.toLocaleString('fr-FR')}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center justify-between lg:justify-end gap-4 lg:w-[24%]">
                          <div className="text-right">
                            <div className="text-xs font-extrabold tabular-nums">
                              {camp.stats.clicks} clics • {camp.stats.leadsCaptured} leads
                            </div>
                            <div className="text-[11px] text-slate-500 tabular-nums">
                              Dépensé : {formatSmartMoney(camp.budgetSpentMinor, camp.currency)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {camp.status === 'draft' && (
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingDraftId(camp.id);
                                  setActivePanel('create');
                                  window.scrollTo({ top: 0, behavior: 'smooth' });
                                }}
                                className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-bold hover:bg-slate-50"
                              >
                                Éditer
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                void handleOpenInWhatsAds(
                                  `/?tab=traffic_map&campaignId=${encodeURIComponent(camp.id)}`
                                )
                              }
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
                            >
                              Détails <ExternalLink className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs text-slate-500">
                  Besoin des courbes détaillées, preuves WORTH ou rapports PDF ?
                </span>
                <button
                  type="button"
                  disabled={openingSso}
                  onClick={() => void handleOpenInWhatsAds('/?tab=overview')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold transition-colors disabled:opacity-60"
                >
                  Analyse complète sur WhatsAds (sans reconnexion)
                  <ExternalLink className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}

function KpiTile({
  label,
  value,
  accent = false,
}: {
  label: string;
  value: string;
  accent?: boolean;
}) {
  return (
    <div
      className={`rounded-xl border p-3 ${
        accent
          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800'
          : 'bg-slate-50/70 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800'
      }`}
    >
      <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{label}</div>
      <div
        className={`text-base font-extrabold mt-0.5 tabular-nums ${
          accent ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-900 dark:text-white'
        }`}
      >
        {value}
      </div>
    </div>
  );
}
