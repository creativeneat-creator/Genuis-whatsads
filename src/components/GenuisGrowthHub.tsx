import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Activity,
  BarChart3,
  Bot,
  CheckCircle2,
  ChevronRight,
  Compass,
  ExternalLink,
  Flag,
  Layers,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface GrowthHubPillar {
  label: string;
  score: number;
  source: string;
}

interface GrowthHubOpportunity {
  id: string;
  pillar: 'seo' | 'ads' | 'traffic' | 'conversion';
  priority: 'high' | 'medium' | 'low';
  impactScore: number;
  effort: 'rapide' | 'moyen' | 'avancé';
  title: string;
  detail: string;
  source: string;
  estimatedGainLabel: string;
  actionType: 'open_seo' | 'pause_campaign' | 'review_placement' | 'optimize_landing' | 'boost_campaign';
  targetId?: string | null;
  status: 'open' | 'done' | 'dismissed';
}

interface TrafficChannelItem {
  key: string;
  label: string;
  count: number;
  sharePct: number;
  topProviders: Array<{ name: string; count: number }>;
}

interface AdvertiserMatrixPayload {
  periodDays: number;
  publishers: Array<{
    websiteId: string;
    domain: string;
    siteName: string;
    category: string;
    qualityScore: number;
    impressions: number;
    viewabilityPct: number;
    clicks: number;
    ctrPct: number;
    conversions: number;
    spendMinor: number;
    cpaMinor: number | null;
    invalidTrafficPct: number;
  }>;
  placements: Array<{
    placementId: string;
    name: string;
    format: string;
    domain: string;
    impressions: number;
    clicks: number;
    ctrPct: number;
    conversions: number;
    spendMinor: number;
    cpaMinor: number | null;
  }>;
  underperformingCampaigns: Array<{
    campaignId: string;
    title: string;
    billingModel: string;
    impressions: number;
    clicks: number;
    conversions: number;
    spendMinor: number;
    ctrPct: number;
    issues: string[];
  }>;
}

interface GrowthHubPayload {
  overallGrowthScore: number;
  pillars: {
    seo: GrowthHubPillar;
    ads: GrowthHubPillar;
    traffic: GrowthHubPillar;
    conversion: GrowthHubPillar;
  };
  impactSummary: {
    confirmedRevenueMinor: number;
    pendingRevenueMinor: number;
    estimatedPipelineMinor: number;
    protectedBudgetMinor: number;
    aiEngineVisits30d: number;
    openOpportunities: number;
    completedActions: number;
  };
  opportunities: GrowthHubOpportunity[];
  trafficSummary: {
    periodDays: number;
    totalEvents: number;
    qualityScorePct: number;
    qualityBreakdown: { green: number; yellow: number; orange: number; blocked: number };
    channels: TrafficChannelItem[];
    aiEngineVisits: number;
    suspiciousReasons: Array<{ reason: string; count: number }>;
    prudentRuleNote: string;
  };
  revenueSummary: {
    periodDays: number;
    currency: string;
    roleScope: string;
    states: {
      confirmedMinor: number;
      pendingMinor: number;
      estimatedMinor: number;
      invalidatedMinor: number;
    };
    adSpend?: {
      confirmedMinor: number;
      pendingMinor: number;
      protectedInvalidatedMinor: number;
    } | null;
    salesRevenue?: {
      confirmedMinor: number;
      pendingMinor: number;
      invalidatedMinor: number;
    };
    counts: {
      impressions: number;
      validClicks: number;
      webConversions: number;
      confirmedOrders: number;
      pendingOrders: number;
    };
    ratios: {
      ctrPct: number;
      conversionRatePct: number;
      cpaMinor: number | null;
      ecpmMinor: number;
      revenuePerVisitMinor: number;
    };
    separationNote: string;
  };
  aiDiagnostics: {
    answers: Array<{ id: string; question: string; answer: string }>;
  };
  recentCompletedActions: Array<{ taskId: string; status: string; updatedAt: string; note?: string }>;
}

type HubTab = 'opportunities' | 'traffic' | 'revenue' | 'matrix' | 'ai';

export function GenuisGrowthHub({ title = 'Genuis Growth Hub' }: { title?: string }) {
  const [data, setData] = useState<GrowthHubPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<HubTab>('opportunities');
  const [busyTask, setBusyTask] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selectedQaId, setSelectedQaId] = useState<string | null>(null);
  const [sessionTasks, setSessionTasks] = useState<Record<string, 'done' | 'dismissed'>>({});
  const [seoLaunchLink, setSeoLaunchLink] = useState<string | null>(null);

  // Advertiser matrix state (loaded lazily when tab is opened)
  const [matrix, setMatrix] = useState<AdvertiserMatrixPayload | null>(null);
  const [matrixLoading, setMatrixLoading] = useState(false);

  // Suspicious traffic report form
  const [showReportForm, setShowReportForm] = useState(false);
  const [reportDesc, setReportDesc] = useState('');
  const [reportUrl, setReportUrl] = useState('');
  const [reportBusy, setReportBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<GrowthHubPayload>('/api/v1/web-intel/growth-hub');
      setData(res);
      if (res.aiDiagnostics?.answers?.length) {
        setSelectedQaId((prev) => prev || res.aiDiagnostics.answers[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger Genuis Growth Hub.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const loadMatrix = useCallback(async () => {
    setMatrixLoading(true);
    try {
      const res = await apiRequest<AdvertiserMatrixPayload>('/api/v1/web-intel/advertiser-matrix?days=30');
      setMatrix(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger le comparatif éditeurs & campagnes.');
    } finally {
      setMatrixLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'matrix' && !matrix && !matrixLoading) {
      void loadMatrix();
    }
  }, [tab, matrix, matrixLoading, loadMatrix]);

  const markTask = async (taskId: string, status: 'done' | 'dismissed') => {
    setBusyTask(taskId);
    setNotice(null);
    setError(null);
    try {
      const res = await apiRequest<{ ok: boolean; persisted?: boolean }>(
        `/api/v1/web-intel/growth-hub/tasks/${encodeURIComponent(taskId)}`,
        {
          method: 'POST',
          body: { status },
        }
      );
      if (res.persisted === false) {
        setSessionTasks((prev) => ({ ...prev, [taskId]: status }));
        setNotice(
          'Action marquée pour cette session uniquement. Ajoutez un site ou une vitrine pour conserver l’historique entre deux connexions.'
        );
      } else {
        setNotice(status === 'done' ? 'Action enregistrée dans votre suivi d’impact.' : 'Opportunité masquée.');
        await load();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur mise à jour tâche.');
    } finally {
      setBusyTask(null);
    }
  };

  const pauseAlert = async (alertId: string) => {
    setBusyTask(`guard_${alertId}`);
    setNotice(null);
    setError(null);
    try {
      await apiRequest(`/api/v1/web-intel/budget-guard/alerts/${encodeURIComponent(alertId)}/pause`, {
        method: 'POST',
      });
      setNotice('Campagne mise en pause pour protéger votre budget.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de mettre en pause cette campagne.');
    } finally {
      setBusyTask(null);
    }
  };

  const handleOpenSeoAction = async (opp: GrowthHubOpportunity) => {
    if (!opp.targetId) {
      setTab('ai');
      return;
    }
    setBusyTask(opp.id);
    setError(null);
    setNotice(null);
    setSeoLaunchLink(null);
    try {
      const res = await apiRequest<{
        launchUrl?: string | null;
        message?: string;
        configured?: boolean;
      }>(`/api/v1/v2/assets/${encodeURIComponent(opp.targetId)}/genuis-seo-launch`, {
        method: 'POST',
        body: { source: 'growth_hub' },
      });
      if (res.launchUrl && /^https?:\/\//i.test(res.launchUrl)) {
        setSeoLaunchLink(res.launchUrl);
        setNotice('Lien sécurisé vers Genuis SEO prêt ci-dessous.');
      } else {
        setNotice(
          res.message ||
            'Cet actif est bien synchronisé. Renseignez GENUIS_SEO_APP_URL côté serveur pour activer l’ouverture directe vers Genuis SEO.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de préparer le lancement Genuis SEO.');
    } finally {
      setBusyTask(null);
    }
  };

  const submitReport = async (e: FormEvent) => {
    e.preventDefault();
    setReportBusy(true);
    setError(null);
    try {
      await apiRequest('/api/v1/web-intel/traffic-intelligence/report', {
        method: 'POST',
        body: {
          description: reportDesc,
          observedUrl: reportUrl || undefined,
        },
      });
      setReportDesc('');
      setReportUrl('');
      setShowReportForm(false);
      setNotice('Signalement transmis au dossier d’investigation anti-fraude.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’envoyer le signalement.');
    } finally {
      setReportBusy(false);
    }
  };

  const scoreTone = (score: number) =>
    score >= 75
      ? 'text-emerald-600 dark:text-emerald-400'
      : score >= 55
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-rose-600 dark:text-rose-400';

  const fmt = (n: number) => Math.round(n || 0).toLocaleString('fr-FR');
  const currency = data?.revenueSummary.currency || 'XOF';
  const effectiveStatus = (opp: GrowthHubOpportunity): 'open' | 'done' | 'dismissed' =>
    sessionTasks[opp.id] || opp.status;
  const openCount = data
    ? data.opportunities.filter((opp) => effectiveStatus(opp) === 'open').length
    : 0;
  const completedCount = data
    ? data.impactSummary.completedActions +
      Object.values(sessionTasks).filter((s) => s === 'done').length
    : 0;

  return (
    <div className="rounded-3xl border border-indigo-200/80 dark:border-indigo-800/60 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-extrabold flex items-center gap-2 text-slate-900 dark:text-white">
            <Compass className="w-4 h-4 text-indigo-600" />
            {title}
            <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[10px] font-bold text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">
              SEO · Pub · Trafic · IA
            </span>
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Un seul poste de pilotage pour détecter les opportunités, protéger votre budget et mesurer vos résultats réels.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {data && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 py-1.5 text-right">
              <div className="text-[9px] font-bold uppercase text-slate-500">Santé croissance</div>
              <div className={`text-lg font-extrabold leading-none tabular-nums ${scoreTone(data.overallGrowthScore)}`}>
                {data.overallGrowthScore}/100
              </div>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              void load();
              if (tab === 'matrix') void loadMatrix();
            }}
            disabled={loading}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Actualiser Growth Hub"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-200 flex items-center justify-between gap-2">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="cursor-pointer" aria-label="Fermer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {notice && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-[11px] text-emerald-800 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span>{notice}</span>
            {seoLaunchLink && (
              <a
                href={seoLaunchLink}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-[10px] font-bold text-white hover:bg-indigo-700"
              >
                Ouvrir Genuis SEO <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
          <button
            type="button"
            onClick={() => {
              setNotice(null);
              setSeoLaunchLink(null);
            }}
            className="cursor-pointer"
            aria-label="Fermer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {loading && !data ? (
        <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
          <Loader2 className="w-4 h-4 animate-spin" />
          Chargement de votre analyse de croissance…
        </div>
      ) : data ? (
        <>
          {/* 4 Pillars strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
            {Object.values(data.pillars).map((p) => (
              <div
                key={p.label}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-[10px] font-bold text-slate-600 dark:text-slate-300">{p.label}</span>
                  <span className={`text-sm font-extrabold tabular-nums ${scoreTone(p.score)}`}>{p.score}</span>
                </div>
                <div className="mt-1.5 h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      p.score >= 75 ? 'bg-emerald-500' : p.score >= 55 ? 'bg-amber-500' : 'bg-rose-500'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(4, p.score))}%` }}
                  />
                </div>
                <div className="mt-1 text-[9px] text-slate-400">Source : {p.source}</div>
              </div>
            ))}
          </div>

          {/* Sub-tabs */}
          <div className="flex flex-wrap gap-1.5 border-b border-slate-100 dark:border-slate-800 pb-2.5">
            {[
              { id: 'opportunities' as HubTab, label: `Opportunités (${openCount})`, icon: Sparkles },
              { id: 'traffic' as HubTab, label: 'Trafic & Moteurs IA', icon: Activity },
              { id: 'revenue' as HubTab, label: 'Revenus (4 états)', icon: Wallet },
              { id: 'matrix' as HubTab, label: 'Comparatif & Campagnes', icon: BarChart3 },
              { id: 'ai' as HubTab, label: 'WhatsAds AI (8 diagnostics)', icon: Bot },
            ].map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                    tab === t.id
                      ? 'bg-indigo-600 text-white shadow-sm'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>

          {/* Tab 1: Opportunities Feed */}
          {tab === 'opportunities' && (
            <div className="space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[10px]">
                <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 px-3 py-2">
                  <div className="text-emerald-700 dark:text-emerald-300 font-semibold">Revenus confirmés (30j)</div>
                  <div className="text-sm font-extrabold tabular-nums text-emerald-900 dark:text-emerald-100">
                    {fmt(data.impactSummary.confirmedRevenueMinor)} {currency}
                  </div>
                </div>
                <div className="rounded-xl bg-sky-50/70 dark:bg-sky-950/30 px-3 py-2">
                  <div className="text-sky-700 dark:text-sky-300 font-semibold">Budget protégé / filtré</div>
                  <div className="text-sm font-extrabold tabular-nums text-sky-900 dark:text-sky-100">
                    {fmt(data.impactSummary.protectedBudgetMinor)} {currency}
                  </div>
                </div>
                <div className="rounded-xl bg-violet-50/70 dark:bg-violet-950/30 px-3 py-2">
                  <div className="text-violet-700 dark:text-violet-300 font-semibold">Visites Moteurs IA (30j)</div>
                  <div className="text-sm font-extrabold tabular-nums text-violet-900 dark:text-violet-100">
                    {fmt(data.impactSummary.aiEngineVisits30d)}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-100/80 dark:bg-slate-800 px-3 py-2">
                  <div className="text-slate-600 dark:text-slate-300 font-semibold">Actions validées</div>
                  <div className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {completedCount}
                  </div>
                </div>
              </div>

              {data.opportunities.length === 0 ? (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 text-xs text-slate-500">
                  Aucune opportunité urgente pour l’instant. Vos actifs SEO, emplacements et campagnes sont alignés.
                </div>
              ) : (
                <div className="space-y-2">
                  {data.opportunities.slice(0, 8).map((opp) => {
                    const st = effectiveStatus(opp);
                    return (
                      <div
                        key={opp.id}
                        className={`rounded-2xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                          st !== 'open'
                            ? 'border-slate-200 bg-slate-50/60 opacity-65 dark:border-slate-800 dark:bg-slate-800/30'
                            : opp.priority === 'high'
                              ? 'border-rose-200 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20'
                              : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                        }`}
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[10px]">
                            <span className="font-extrabold uppercase tracking-wide text-indigo-600 dark:text-indigo-400">
                              {opp.source}
                            </span>
                            <span className="text-slate-400">·</span>
                            <span className="font-semibold text-slate-600 dark:text-slate-300">
                              Impact {opp.impactScore}/100 · Effort {opp.effort}
                            </span>
                            <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                              · {opp.estimatedGainLabel}
                            </span>
                          </div>
                          <div className="text-xs font-extrabold text-slate-900 dark:text-white">{opp.title}</div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">{opp.detail}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {st === 'open' ? (
                            <>
                              {opp.actionType === 'pause_campaign' && opp.targetId && (
                                <button
                                  type="button"
                                  disabled={busyTask === opp.id}
                                  onClick={() => pauseAlert(opp.targetId!)}
                                  className="rounded-lg bg-rose-600 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-rose-700 cursor-pointer disabled:opacity-50"
                                >
                                  Mettre en pause
                                </button>
                              )}
                              {opp.actionType === 'open_seo' && (
                                <button
                                  type="button"
                                  disabled={busyTask === opp.id}
                                  onClick={() => void handleOpenSeoAction(opp)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-indigo-700 cursor-pointer disabled:opacity-50"
                                >
                                  <ExternalLink className="w-3 h-3" /> Ouvrir SEO
                                </button>
                              )}
                              {opp.actionType === 'review_placement' && (
                                <button
                                  type="button"
                                  onClick={() => setTab('matrix')}
                                  className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-indigo-700 cursor-pointer"
                                >
                                  Voir emplacements
                                </button>
                              )}
                              {(opp.actionType === 'optimize_landing' || opp.actionType === 'boost_campaign') && (
                                <button
                                  type="button"
                                  onClick={() => setTab(opp.targetId ? 'matrix' : 'ai')}
                                  className="rounded-lg bg-indigo-600 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-indigo-700 cursor-pointer"
                                >
                                  {opp.actionType === 'boost_campaign' ? 'Voir campagnes' : 'Voir diagnostic'}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busyTask === opp.id}
                                onClick={() => markTask(opp.id, 'done')}
                                className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1.5 text-[10px] font-bold text-white hover:bg-emerald-700 cursor-pointer disabled:opacity-50"
                              >
                                <CheckCircle2 className="w-3 h-3" /> Fait
                              </button>
                              <button
                                type="button"
                                disabled={busyTask === opp.id}
                                onClick={() => markTask(opp.id, 'dismissed')}
                                className="rounded-lg border border-slate-300 dark:border-slate-700 px-2 py-1.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
                              >
                                Ignorer
                              </button>
                            </>
                          ) : (
                            <span className="rounded-lg bg-slate-200 dark:bg-slate-700 px-2 py-1 text-[10px] font-bold text-slate-700 dark:text-slate-200">
                              {st === 'done' ? 'Terminée' : 'Masquée'}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* Tab 2: Traffic Intelligence (9 channels + AI Radar + prudent rule) */}
          {tab === 'traffic' && (
            <div className="space-y-3">
              <div className="rounded-xl border border-emerald-200/80 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30 px-3.5 py-2.5 flex items-start gap-2.5 text-[11px] text-emerald-900 dark:text-emerald-200">
                <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600" />
                <span>{data.trafficSummary.prudentRuleNote}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                {data.trafficSummary.channels.map((ch) => (
                  <div
                    key={ch.key}
                    className={`rounded-xl border p-3 space-y-1 ${
                      ch.key === 'ai_engine'
                        ? 'border-violet-200 bg-violet-50/50 dark:border-violet-800 dark:bg-violet-950/30'
                        : ch.key === 'suspicious'
                          ? 'border-rose-200 bg-rose-50/40 dark:border-rose-900 dark:bg-rose-950/20'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-800/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100">{ch.label}</span>
                      <span className="text-xs font-extrabold tabular-nums text-slate-900 dark:text-white">
                        {ch.sharePct}%
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 tabular-nums">{fmt(ch.count)} événement(s)</div>
                    {ch.topProviders.length > 0 && (
                      <div className="text-[9px] text-slate-500 truncate">
                        Top : {ch.topProviders.map((p) => `${p.name} (${p.count})`).join(', ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="text-[10px] text-slate-500">
                  Qualité globale : <strong>{data.trafficSummary.qualityScorePct}%</strong> · Verts{' '}
                  {data.trafficSummary.qualityBreakdown.green} · Observation{' '}
                  {data.trafficSummary.qualityBreakdown.yellow} · Bloqués{' '}
                  {data.trafficSummary.qualityBreakdown.blocked}
                </div>
                <button
                  type="button"
                  onClick={() => setShowReportForm((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-200 bg-rose-50 px-2.5 py-1 text-[10px] font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200 cursor-pointer"
                >
                  <Flag className="w-3 h-3" />
                  Signaler un trafic suspect
                </button>
              </div>

              {showReportForm && (
                <form onSubmit={submitReport} className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3.5 space-y-2 bg-slate-50 dark:bg-slate-800/40">
                  <div className="text-xs font-bold">Ouvrir une investigation trafic</div>
                  <input
                    required
                    minLength={10}
                    value={reportDesc}
                    onChange={(e) => setReportDesc(e.target.value)}
                    placeholder="Décrivez le pic suspect observé (heure, pays, comportement…)"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <input
                    value={reportUrl}
                    onChange={(e) => setReportUrl(e.target.value)}
                    placeholder="URL concernée (optionnel)"
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setShowReportForm(false)}
                      className="rounded-lg border border-slate-300 px-3 py-1.5 text-[11px] font-semibold cursor-pointer"
                    >
                      Annuler
                    </button>
                    <button
                      type="submit"
                      disabled={reportBusy}
                      className="rounded-lg bg-rose-600 px-3 py-1.5 text-[11px] font-bold text-white cursor-pointer disabled:opacity-60"
                    >
                      {reportBusy ? 'Envoi…' : 'Transmettre'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* Tab 3: 4-State Revenue & Conversion Intelligence */}
          {tab === 'revenue' && (
            <div className="space-y-3">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 dark:border-emerald-900 dark:bg-emerald-950/30 p-3.5">
                  <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">Confirmés</div>
                  <div className="text-lg font-extrabold tabular-nums text-emerald-900 dark:text-emerald-100 mt-1">
                    {fmt(data.revenueSummary.states.confirmedMinor)} {currency}
                  </div>
                  <div className="text-[9px] text-emerald-700/80 mt-0.5">Validés & facturables</div>
                </div>
                <div className="rounded-2xl border border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30 p-3.5">
                  <div className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">En attente</div>
                  <div className="text-lg font-extrabold tabular-nums text-amber-900 dark:text-amber-100 mt-1">
                    {fmt(data.revenueSummary.states.pendingMinor)} {currency}
                  </div>
                  <div className="text-[9px] text-amber-700/80 mt-0.5">Vérification en cours</div>
                </div>
                <div className="rounded-2xl border border-sky-200 bg-sky-50/70 dark:border-sky-900 dark:bg-sky-950/30 p-3.5">
                  <div className="text-[10px] font-bold uppercase text-sky-700 dark:text-sky-300">Estimés (indicatif)</div>
                  <div className="text-lg font-extrabold tabular-nums text-sky-900 dark:text-sky-100 mt-1">
                    {fmt(data.revenueSummary.states.estimatedMinor)} {currency}
                  </div>
                  <div className="text-[9px] text-sky-700/80 mt-0.5">Hors solde comptable</div>
                </div>
                <div className="rounded-2xl border border-rose-200 bg-rose-50/70 dark:border-rose-900 dark:bg-rose-950/30 p-3.5">
                  <div className="text-[10px] font-bold uppercase text-rose-700 dark:text-rose-300">Invalidés</div>
                  <div className="text-lg font-extrabold tabular-nums text-rose-900 dark:text-rose-100 mt-1">
                    {fmt(data.revenueSummary.states.invalidatedMinor)} {currency}
                  </div>
                  <div className="text-[9px] text-rose-700/80 mt-0.5">Bloqués ou annulés</div>
                </div>
              </div>

              {data.revenueSummary.adSpend && (
                <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 p-3 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[10px]">
                  <div>
                    <div className="font-bold text-slate-600 dark:text-slate-300">Dépense pub confirmée (séparée)</div>
                    <div className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-white">
                      {fmt(data.revenueSummary.adSpend.confirmedMinor)} {currency}
                    </div>
                  </div>
                  <div>
                    <div className="font-bold text-slate-600 dark:text-slate-300">Dépense en vérification</div>
                    <div className="text-sm font-extrabold tabular-nums text-amber-700 dark:text-amber-300">
                      {fmt(data.revenueSummary.adSpend.pendingMinor)} {currency}
                    </div>
                  </div>
                  <div>
                    <div className="font-bold text-slate-600 dark:text-slate-300">Trafic invalide protégé (non facturé)</div>
                    <div className="text-sm font-extrabold tabular-nums text-emerald-700 dark:text-emerald-300">
                      {fmt(data.revenueSummary.adSpend.protectedInvalidatedMinor)} {currency}
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[10px]">
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                  <div className="text-slate-500">CTR</div>
                  <div className="font-extrabold text-sm tabular-nums">{data.revenueSummary.ratios.ctrPct}%</div>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                  <div className="text-slate-500">Taux conversion</div>
                  <div className="font-extrabold text-sm tabular-nums">{data.revenueSummary.ratios.conversionRatePct}%</div>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                  <div className="text-slate-500">eCPM</div>
                  <div className="font-extrabold text-sm tabular-nums">
                    {fmt(data.revenueSummary.ratios.ecpmMinor)} {currency}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                  <div className="text-slate-500">CPA moyen</div>
                  <div className="font-extrabold text-sm tabular-nums">
                    {data.revenueSummary.ratios.cpaMinor !== null
                      ? `${fmt(data.revenueSummary.ratios.cpaMinor)} ${currency}`
                      : '—'}
                  </div>
                </div>
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                  <div className="text-slate-500">Valeur / visiteur</div>
                  <div className="font-extrabold text-sm tabular-nums">
                    {fmt(data.revenueSummary.ratios.revenuePerVisitMinor)} {currency}
                  </div>
                </div>
              </div>
              <p className="text-[10px] text-slate-500 flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 shrink-0" />
                {data.revenueSummary.separationNote}
              </p>
            </div>
          )}

          {/* Tab 4: Advertiser Comparison Matrix (Publishers, Placements, Underperforming Campaigns) */}
          {tab === 'matrix' && (
            <div className="space-y-3">
              {matrixLoading && !matrix ? (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Chargement du comparatif éditeurs, emplacements & campagnes…
                </div>
              ) : matrix ? (
                <>
                  {matrix.underperformingCampaigns.length > 0 && (
                    <div className="rounded-2xl border border-rose-200 bg-rose-50/40 dark:border-rose-900/70 dark:bg-rose-950/20 p-3.5 space-y-2">
                      <div className="text-[11px] font-extrabold text-rose-800 dark:text-rose-200">
                        Campagnes actives à optimiser ({matrix.underperformingCampaigns.length})
                      </div>
                      <div className="space-y-1.5">
                        {matrix.underperformingCampaigns.map((c) => (
                          <div key={c.campaignId} className="rounded-xl bg-white dark:bg-slate-900 border border-rose-100 dark:border-rose-900/40 px-3 py-2 text-[11px]">
                            <div className="font-bold text-slate-900 dark:text-white">
                              {c.title}{' '}
                              <span className="font-normal text-slate-500">
                                ({c.billingModel} · CTR {c.ctrPct}% · {c.conversions} conv.)
                              </span>
                            </div>
                            <div className="text-[10px] text-rose-700 dark:text-rose-300 mt-0.5">
                              {c.issues.join(' · ')}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                      <div className="text-[11px] font-extrabold text-slate-900 dark:text-white">
                        Comparatif éditeurs (30j)
                      </div>
                      {matrix.publishers.length === 0 ? (
                        <p className="text-[11px] text-slate-500">Aucune donnée éditeur disponible sur la période.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[10px]">
                            <thead>
                              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                                <th className="py-1.5 pr-2">Site</th>
                                <th className="py-1.5 pr-2">Qualité</th>
                                <th className="py-1.5 pr-2">CTR</th>
                                <th className="py-1.5 pr-2">Conv.</th>
                                <th className="py-1.5">CPA</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {matrix.publishers.slice(0, 8).map((p) => (
                                <tr key={p.websiteId}>
                                  <td className="py-1.5 pr-2 font-bold truncate max-w-[140px]">{p.domain}</td>
                                  <td className="py-1.5 pr-2 tabular-nums">{p.qualityScore}/100</td>
                                  <td className="py-1.5 pr-2 tabular-nums">{p.ctrPct}%</td>
                                  <td className="py-1.5 pr-2 tabular-nums">{p.conversions}</td>
                                  <td className="py-1.5 tabular-nums">
                                    {p.cpaMinor !== null ? `${fmt(p.cpaMinor)} ${currency}` : '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>

                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                      <div className="text-[11px] font-extrabold text-slate-900 dark:text-white">
                        Comparatif emplacements (30j)
                      </div>
                      {matrix.placements.length === 0 ? (
                        <p className="text-[11px] text-slate-500">Aucune donnée d’emplacement disponible sur la période.</p>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-[10px]">
                            <thead>
                              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                                <th className="py-1.5 pr-2">Emplacement</th>
                                <th className="py-1.5 pr-2">Format</th>
                                <th className="py-1.5 pr-2">Clics</th>
                                <th className="py-1.5 pr-2">CTR</th>
                                <th className="py-1.5">Conv.</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {matrix.placements.slice(0, 8).map((pl) => (
                                <tr key={pl.placementId}>
                                  <td className="py-1.5 pr-2 font-bold truncate max-w-[140px]">
                                    {pl.name}
                                    <div className="text-[9px] font-normal text-slate-400">{pl.domain}</div>
                                  </td>
                                  <td className="py-1.5 pr-2 font-mono">{pl.format}</td>
                                  <td className="py-1.5 pr-2 tabular-nums">{pl.clicks}</td>
                                  <td className="py-1.5 pr-2 tabular-nums">{pl.ctrPct}%</td>
                                  <td className="py-1.5 tabular-nums">{pl.conversions}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              ) : (
                <div className="text-xs text-slate-500">Aucune donnée comparative disponible.</div>
              )}
            </div>
          )}

          {/* Tab 5: WhatsAds AI Intelligence (8 real-data diagnostics) */}
          {tab === 'ai' && (
            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              <div className="md:col-span-2 space-y-1.5">
                {data.aiDiagnostics.answers.map((qa) => (
                  <button
                    key={qa.id}
                    type="button"
                    onClick={() => setSelectedQaId(qa.id)}
                    className={`w-full text-left rounded-xl border px-3 py-2 text-[11px] font-bold flex items-center justify-between gap-2 transition cursor-pointer ${
                      selectedQaId === qa.id
                        ? 'border-indigo-500 bg-indigo-50 text-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-100'
                        : 'border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                    }`}
                  >
                    <span className="line-clamp-2">{qa.question}</span>
                    <ChevronRight className="w-3.5 h-3.5 shrink-0 opacity-60" />
                  </button>
                ))}
              </div>
              <div className="md:col-span-3 rounded-2xl border border-indigo-200/80 dark:border-indigo-800/70 bg-gradient-to-br from-indigo-50/70 to-violet-50/50 dark:from-indigo-950/30 dark:to-violet-950/20 p-4 flex flex-col justify-between gap-3">
                {(() => {
                  const active =
                    data.aiDiagnostics.answers.find((a) => a.id === selectedQaId) ||
                    data.aiDiagnostics.answers[0];
                  return active ? (
                    <>
                      <div className="space-y-2">
                        <div className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
                          <TrendingUp className="w-3.5 h-3.5" />
                          Diagnostic certifié sur vos données réelles (30j)
                        </div>
                        <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">{active.question}</h4>
                        <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">{active.answer}</p>
                      </div>
                      <div className="text-[10px] text-indigo-900/70 dark:text-indigo-200/70">
                        Calculé directement sur vos campagnes, emplacements et événements vérifiés — aucun chiffre inventé.
                      </div>
                    </>
                  ) : null;
                })()}
              </div>
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}
