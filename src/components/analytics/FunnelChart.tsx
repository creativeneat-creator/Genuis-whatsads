import React, { useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  Clock,
  Filter,
  Flame,
  Layers,
  MousePointer,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Target,
  TrendingUp,
  UserCheck,
  Users,
} from 'lucide-react';
import type { TimeSeriesDay } from './TimeSeriesChart.tsx';

export interface FunnelMetrics {
  reach: number;
  directoryReach?: number;
  activeCampaignReach?: number;
  reportedViews?: number;
  verifiedViews?: number;
  clicks: number;
  validClicks: number;
  leads: number;
  conversions: number;
  fraudBlocked: number;
}

export interface ModelGroupFunnel {
  campaignsCount: number;
  reservationsCount: number;
  publishedCount: number;
  reach: number;
  reportedViews: number;
  verifiedViews: number;
  clicks: number;
  validClicks: number;
  leads: number;
  conversions: number;
  fraudBlocked: number;
  revenueMinor: number;
  settledMinor: number;
}

export interface BillingModelStat extends ModelGroupFunnel {
  model: string;
}

export interface AcquisitionFunnelMetrics {
  visitors: number;
  authViews: number;
  registeredUsers: number;
  verifiedPublishers: number;
  fundedAdvertisers: number;
  activeCampaigns: number;
}

export interface LeakAndSavingsMetrics {
  botFlagged: number;
  vpnOrProxyBlocked: number;
  burstBlocked: number;
  duplicateReplays: number;
  worthRejectedProofs: number;
  savedBudgetMinor: number;
}

export interface VelocityMetrics {
  avgPublishDelayHours: number | null;
  avgTimeToFirstClickHours: number | null;
  avgPayoutProcessingHours: number | null;
  pendingPayoutsCount: number;
}

export interface GoldenHourBucket {
  hour: number;
  label: string;
  clicks: number;
  leads: number;
  conversions: number;
  totalInteractions: number;
}

export interface FunnelAnomaly {
  id: string;
  severity: 'high' | 'medium' | 'info';
  title: string;
  detail: string;
  metricValue: string;
}

export interface AdminAnalyticsTimeSeriesResponse {
  funnel: FunnelMetrics;
  awarenessFunnel?: ModelGroupFunnel;
  performanceFunnel?: ModelGroupFunnel;
  acquisitionFunnel?: AcquisitionFunnelMetrics;
  leakAndSavings?: LeakAndSavingsMetrics;
  billingModelBreakdown?: BillingModelStat[];
  velocityMetrics?: VelocityMetrics;
  goldenHoursHeatmap?: GoldenHourBucket[];
  anomalies?: FunnelAnomaly[];
  days: TimeSeriesDay[];
}

interface FunnelChartProps {
  metrics: FunnelMetrics;
  analytics?: AdminAnalyticsTimeSeriesResponse | null;
  currency?: string;
  title?: string;
  subtitle?: string;
}

type FunnelMode = 'global' | 'awareness' | 'performance' | 'acquisition';

interface FunnelStepItem {
  id: string;
  label: string;
  sub: string;
  count: number;
  icon: React.ComponentType<{ className?: string }>;
  badgeColor: string;
  barColor: string;
}

export const FunnelChart: React.FC<FunnelChartProps> = ({
  metrics,
  analytics,
  currency = 'XOF',
  title = 'Plan de Suivi & Entonnoir AdTech Multi-Modèles',
  subtitle = 'Double funnel Notoriété P3 / Performance P4, acquisition plateforme, protection anti-fraude et simulateur ROI',
}) => {
  const [mode, setMode] = useState<FunnelMode>('global');
  const [selectedHour, setSelectedHour] = useState<GoldenHourBucket | null>(null);

  // Interactive "What-If" ROI Simulator sliders
  const [simCvrMultiplier, setSimCvrMultiplier] = useState<number>(1.25);
  const [simFraudReductionPct, setSimFraudReductionPct] = useState<number>(85);
  const [simBudgetBoostPct, setSimBudgetBoostPct] = useState<number>(20);

  const steps: FunnelStepItem[] = useMemo(() => {
    if (mode === 'awareness' && analytics?.awarenessFunnel) {
      const a = analytics.awarenessFunnel;
      return [
        {
          id: 'aw_reach',
          label: '1. Portée Active P3 (CPV · CPM · CPD · Forfait)',
          sub: `${a.campaignsCount} campagne(s) · ${a.reservationsCount} réservation(s) (${a.publishedCount} publiée(s))`,
          count: Math.max(a.reach, a.reportedViews),
          icon: Users,
          badgeColor: 'bg-slate-800 text-white',
          barColor: 'from-slate-700 to-slate-900',
        },
        {
          id: 'aw_reported',
          label: '2. Vues Déclarées Éditeurs',
          sub: 'Compteurs statuts / chaînes déclarés',
          count: a.reportedViews,
          icon: Layers,
          badgeColor: 'bg-cyan-600 text-white',
          barColor: 'from-cyan-500 to-cyan-700',
        },
        {
          id: 'aw_verified',
          label: '3. Vues Certifiées WORTH & Impressions',
          sub: 'Preuves validées (Décisions A/B/C) + pixels',
          count: a.verifiedViews,
          icon: ShieldCheck,
          badgeColor: 'bg-emerald-600 text-white',
          barColor: 'from-emerald-500 to-emerald-700',
        },
        {
          id: 'aw_clicks',
          label: '4. Sonde GPS · Clics Humains Secondaires',
          sub: `${a.clicks} bruts · ${a.fraudBlocked} bloqués`,
          count: a.validClicks,
          icon: MousePointer,
          badgeColor: 'bg-blue-600 text-white',
          barColor: 'from-blue-500 to-blue-700',
        },
      ];
    }

    if (mode === 'performance' && analytics?.performanceFunnel) {
      const p = analytics.performanceFunnel;
      return [
        {
          id: 'pf_reach',
          label: '1. Portée Active P4 (CPC · CPL · CPA · Hybride)',
          sub: `${p.campaignsCount} campagne(s) · ${p.reservationsCount} réservation(s)`,
          count: Math.max(p.reach, p.reportedViews),
          icon: Users,
          badgeColor: 'bg-slate-800 text-white',
          barColor: 'from-slate-700 to-slate-900',
        },
        {
          id: 'pf_clicks',
          label: '2. Clics Bruts Captés (/t/:code)',
          sub: 'Avant filtrage CGNAT, bot et VPN',
          count: p.clicks,
          icon: MousePointer,
          badgeColor: 'bg-blue-600 text-white',
          barColor: 'from-blue-500 to-blue-700',
        },
        {
          id: 'pf_valid',
          label: '3. Clics Humains Facturables',
          sub: `${p.fraudBlocked} tentatives frauduleuses filtrées`,
          count: p.validClicks,
          icon: ShieldCheck,
          badgeColor: 'bg-emerald-600 text-white',
          barColor: 'from-emerald-500 to-emerald-700',
        },
        {
          id: 'pf_leads',
          label: '4. Leads Qualifiés (CPL / Hybride)',
          sub: 'Formulaires et dialogues WhatsApp qualifiés',
          count: p.leads,
          icon: Target,
          badgeColor: 'bg-amber-600 text-white',
          barColor: 'from-amber-500 to-amber-700',
        },
        {
          id: 'pf_conv',
          label: '5. Conversions Attribuées (CPA)',
          sub: `CA attribué : ${p.revenueMinor.toLocaleString('fr-FR')} ${currency}`,
          count: p.conversions,
          icon: CheckCircle2,
          badgeColor: 'bg-purple-600 text-white',
          barColor: 'from-purple-500 to-purple-700',
        },
      ];
    }

    if (mode === 'acquisition' && analytics?.acquisitionFunnel) {
      const ac = analytics.acquisitionFunnel;
      return [
        {
          id: 'ac_visitors',
          label: '1. Visiteurs Uniques Site (Télémétrie)',
          sub: 'Sessions mesurées sur la vitrine WhatsAds',
          count: ac.visitors,
          icon: Users,
          badgeColor: 'bg-slate-800 text-white',
          barColor: 'from-slate-700 to-slate-900',
        },
        {
          id: 'ac_auth',
          label: '2. Intentions Connexion / CTA',
          sub: 'Ouvertures parcours inscription & CTA',
          count: ac.authViews,
          icon: MousePointer,
          badgeColor: 'bg-blue-600 text-white',
          barColor: 'from-blue-500 to-blue-700',
        },
        {
          id: 'ac_users',
          label: '3. Comptes Actifs (Annonceurs · Éditeurs · Agences)',
          sub: 'Utilisateurs actifs inscrits hors admin',
          count: ac.registeredUsers,
          icon: UserCheck,
          badgeColor: 'bg-emerald-600 text-white',
          barColor: 'from-emerald-500 to-emerald-700',
        },
        {
          id: 'ac_pub',
          label: '4. Éditeurs Certifiés & KYC Validé',
          sub: `${ac.fundedAdvertisers} portefeuille(s) annonceur approvisionné(s)`,
          count: ac.verifiedPublishers,
          icon: ShieldCheck,
          badgeColor: 'bg-amber-600 text-white',
          barColor: 'from-amber-500 to-amber-700',
        },
        {
          id: 'ac_camp',
          label: '5. Campagnes Actives ou Terminées',
          sub: 'Campagnes entrées en exécution réelle',
          count: ac.activeCampaigns,
          icon: CheckCircle2,
          badgeColor: 'bg-purple-600 text-white',
          barColor: 'from-purple-500 to-purple-700',
        },
      ];
    }

    const effectiveViews =
      (metrics.reportedViews && metrics.reportedViews > 0) || (metrics.verifiedViews && metrics.verifiedViews > 0)
        ? `${(metrics.reportedViews || 0).toLocaleString('fr-FR')} vues déclarées · ${(metrics.verifiedViews || 0).toLocaleString('fr-FR')} certifiées WORTH`
        : 'Audience mobilisée sur les réservations actives';

    return [
      {
        id: 'reach',
        label: '1. Portée Campagnes & Vues',
        sub: effectiveViews,
        count: Math.max(metrics.reach || 0, metrics.reportedViews || 0),
        icon: Users,
        badgeColor: 'bg-slate-800 text-white',
        barColor: 'from-slate-700 to-slate-900',
      },
      {
        id: 'clicks',
        label: '2. Clics Bruts Enregistrés',
        sub: 'Trafic entrant capté via micro-gate CGNAT /t/:code',
        count: metrics.clicks || 0,
        icon: MousePointer,
        badgeColor: 'bg-blue-600 text-white',
        barColor: 'from-blue-500 to-blue-700',
      },
      {
        id: 'validClicks',
        label: '3. Clics Validés (Humains)',
        sub: 'Trafic certifié sans bot, proxy ni replay frauduleux',
        count: metrics.validClicks || 0,
        icon: ShieldCheck,
        badgeColor: 'bg-emerald-600 text-white',
        barColor: 'from-emerald-500 to-emerald-700',
      },
      {
        id: 'leads',
        label: '4. Prospects / Leads Engagés',
        sub: 'Ouvertures de dialogue WhatsApp et actions cibles',
        count: metrics.leads || 0,
        icon: Target,
        badgeColor: 'bg-amber-600 text-white',
        barColor: 'from-amber-500 to-amber-700',
      },
      {
        id: 'conversions',
        label: '5. Ventes & Conversions Finales',
        sub: 'Conversions confirmées avec attribution financière',
        count: metrics.conversions || 0,
        icon: CheckCircle2,
        badgeColor: 'bg-purple-600 text-white',
        barColor: 'from-purple-500 to-purple-700',
      },
    ];
  }, [mode, analytics, metrics, currency]);

  const maxStepCount = Math.max(...steps.map((s) => s.count), 1);
  const campaignReach = Math.max(metrics.reach || 0, metrics.reportedViews || 0);
  const ctrPercent = campaignReach > 0 ? ((metrics.clicks / campaignReach) * 100).toFixed(2) : '0.00';
  const humanPercent = metrics.clicks > 0 ? ((metrics.validClicks / metrics.clicks) * 100).toFixed(1) : '100.0';
  const cvrPercent = metrics.validClicks > 0 ? ((metrics.conversions / metrics.validClicks) * 100).toFixed(2) : '0.00';
  const worthYieldPercent =
    (metrics.reportedViews || 0) > 0
      ? Math.min(100, ((metrics.verifiedViews || 0) / (metrics.reportedViews || 1)) * 100).toFixed(1)
      : '—';

  const goldenHours = analytics?.goldenHoursHeatmap || [];
  const maxHourInteractions = Math.max(...goldenHours.map((h) => h.totalInteractions), 1);
  const top3Hours = [...goldenHours]
    .sort((a, b) => b.totalInteractions - a.totalInteractions)
    .filter((h) => h.totalInteractions > 0)
    .slice(0, 3);
  const topHourSet = new Set(top3Hours.map((h) => h.hour));

  // What-If Simulator Calculations grounded in real data
  const baseValidClicks = Math.max(metrics.validClicks || 0, 100);
  const baseConvRate = metrics.validClicks > 0 ? metrics.conversions / metrics.validClicks : 0.035;
  const baseFraudCount = metrics.fraudBlocked || 0;
  const projectedClicks = Math.round(baseValidClicks * (1 + simBudgetBoostPct / 100));
  const projectedConversions = Math.round(projectedClicks * Math.min(0.45, baseConvRate * simCvrMultiplier));
  const projectedSavedFraudEvents = Math.round(baseFraudCount * (simFraudReductionPct / 100));
  const baseSavedMinor = analytics?.leakAndSavings?.savedBudgetMinor || 0;
  const projectedSavingsMinor = Math.round(baseSavedMinor * (1 + simBudgetBoostPct / 100) * (simFraudReductionPct / 100));

  return (
    <div className="space-y-6">
      {/* Main Funnel Card */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/90 dark:border-slate-800 shadow-sm p-5 md:p-6 space-y-5">
        {/* Header + Mode Switcher */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-2 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-400">
                <Filter className="w-5 h-5" />
              </span>
              <h3 className="text-base md:text-lg font-bold text-slate-900 dark:text-white tracking-tight">{title}</h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">{subtitle}</p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-2xl border border-slate-200/70 dark:border-slate-700">
            {[
              { id: 'global' as const, label: 'Vue Globale' },
              { id: 'awareness' as const, label: 'Notoriété P3' },
              { id: 'performance' as const, label: 'Performance P4' },
              { id: 'acquisition' as const, label: 'Acquisition' },
            ].map((tabItem) => (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => setMode(tabItem.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                  mode === tabItem.id
                    ? 'bg-white dark:bg-slate-950 text-emerald-700 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {tabItem.label}
              </button>
            ))}
          </div>
        </div>

        {/* Top KPI Badges */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 text-center">
            <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">CTR Campagnes Actives</span>
            <span className="text-base md:text-lg font-extrabold text-blue-600 dark:text-blue-400 mt-0.5 block">{ctrPercent}%</span>
            <span className="text-[10px] text-slate-400">
              Base {campaignReach.toLocaleString('fr-FR')}
              {metrics.directoryReach && metrics.directoryReach > campaignReach
                ? ` (Réseau : ${metrics.directoryReach.toLocaleString('fr-FR')})`
                : ''}
            </span>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 text-center">
            <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">Rendement WORTH</span>
            <span className="text-base md:text-lg font-extrabold text-cyan-600 dark:text-cyan-400 mt-0.5 block">
              {worthYieldPercent === '—' ? '—' : `${worthYieldPercent}%`}
            </span>
            <span className="text-[10px] text-slate-400">Vues certifiées / déclarées</span>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 text-center">
            <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">Pureté Trafic</span>
            <span className="text-base md:text-lg font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5 block">{humanPercent}%</span>
            <span className="text-[10px] text-slate-400">Humains validés CGNAT-safe</span>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700 text-center">
            <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-slate-400 block">Taux Conversion</span>
            <span className="text-base md:text-lg font-extrabold text-purple-600 dark:text-purple-400 mt-0.5 block">{cvrPercent}%</span>
            <span className="text-[10px] text-slate-400">Ventes / Clics valides</span>
          </div>
        </div>

        {/* Funnel Bars + Step-by-Step Retention / Drop-off */}
        <div className="space-y-2.5 pt-1">
          {steps.map((step, idx) => {
            const Icon = step.icon;
            const relativePct = maxStepCount > 0 ? Math.max(10, Math.min(100, (step.count / maxStepCount) * 100)) : 10;
            const prevCount = idx > 0 ? steps[idx - 1].count : null;
            const stepRetention =
              prevCount !== null && prevCount > 0 ? Math.min(999, (step.count / prevCount) * 100).toFixed(1) : null;

            return (
              <div key={step.id} className="space-y-1">
                {idx > 0 && stepRetention !== null && (
                  <div className="flex items-center justify-center gap-2 text-[10px] font-semibold text-slate-500 dark:text-slate-400 py-0.5">
                    <span className="h-3 w-0.5 bg-slate-200 dark:bg-slate-700" />
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                      Passage étape : <strong className="text-slate-800 dark:text-slate-200">{stepRetention}%</strong>
                    </span>
                    <span className="h-3 w-0.5 bg-slate-200 dark:bg-slate-700" />
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs gap-1">
                  <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-slate-100">
                    <span className={`p-1 rounded-lg ${step.badgeColor}`}>
                      <Icon className="w-3.5 h-3.5" />
                    </span>
                    <span>{step.label}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 text-[11px] hidden md:inline">{step.sub}</span>
                    <span className="font-mono font-bold text-slate-900 dark:text-white text-sm">
                      {step.count.toLocaleString('fr-FR')}
                    </span>
                  </div>
                </div>

                <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-2xl h-7 overflow-hidden p-0.5">
                  <div
                    className={`h-full rounded-xl bg-gradient-to-r ${step.barColor} transition-all duration-700 flex items-center justify-end px-3 shadow-xs`}
                    style={{ width: `${relativePct}%` }}
                  >
                    <span className="text-[10px] font-bold text-white tracking-wider">
                      {step.count.toLocaleString('fr-FR')}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Anti-Fraud Leak Breakdown & Budget Protected */}
        <div className="rounded-2xl bg-amber-50/90 dark:bg-amber-950/30 border border-amber-200/80 dark:border-amber-800/60 p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Bouclier Anti-Fraude : {metrics.fraudBlocked.toLocaleString('fr-FR')} requêtes bloquées
              </span>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-emerald-600 text-white font-mono text-[11px] font-bold">
              Séquestre protégé ≈ {(analytics?.leakAndSavings?.savedBudgetMinor || 0).toLocaleString('fr-FR')} {currency}
            </span>
          </div>
          {analytics?.leakAndSavings && (
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-[11px]">
              <div className="rounded-xl bg-white/80 dark:bg-slate-900/70 px-2.5 py-1.5 border border-amber-200/60 dark:border-amber-900/40">
                <div className="text-slate-500">Bots / Scrapers</div>
                <div className="font-mono font-bold text-slate-900 dark:text-white">{analytics.leakAndSavings.botFlagged}</div>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-slate-900/70 px-2.5 py-1.5 border border-amber-200/60 dark:border-amber-900/40">
                <div className="text-slate-500">VPN / Proxy / Géo</div>
                <div className="font-mono font-bold text-slate-900 dark:text-white">{analytics.leakAndSavings.vpnOrProxyBlocked}</div>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-slate-900/70 px-2.5 py-1.5 border border-amber-200/60 dark:border-amber-900/40">
                <div className="text-slate-500">Bursts / Flood</div>
                <div className="font-mono font-bold text-slate-900 dark:text-white">{analytics.leakAndSavings.burstBlocked}</div>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-slate-900/70 px-2.5 py-1.5 border border-amber-200/60 dark:border-amber-900/40">
                <div className="text-slate-500">Replays ignorés</div>
                <div className="font-mono font-bold text-slate-900 dark:text-white">{analytics.leakAndSavings.duplicateReplays}</div>
              </div>
              <div className="rounded-xl bg-white/80 dark:bg-slate-900/70 px-2.5 py-1.5 border border-amber-200/60 dark:border-amber-900/40">
                <div className="text-slate-500">WORTH Rejetées</div>
                <div className="font-mono font-bold text-slate-900 dark:text-white">{analytics.leakAndSavings.worthRejectedProofs}</div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Velocity KPIs + Anomaly Radar */}
      {analytics && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Operational Velocity */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400">
                  <Clock className="w-4 h-4" />
                </span>
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">Vélocité Opérationnelle (SLA)</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Délais réels d’exécution et de règlement éditeurs</p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3">
                <div className="text-[10px] font-bold text-slate-500 uppercase">Publication Statut</div>
                <div className="text-lg font-extrabold font-mono text-slate-900 dark:text-white mt-1">
                  {analytics.velocityMetrics?.avgPublishDelayHours != null
                    ? `${analytics.velocityMetrics.avgPublishDelayHours}h`
                    : '—'}
                </div>
                <div className="text-[10px] text-slate-400">Réservation → Publié</div>
              </div>
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3">
                <div className="text-[10px] font-bold text-slate-500 uppercase">1er Clic Validé</div>
                <div className="text-lg font-extrabold font-mono text-blue-600 dark:text-blue-400 mt-1">
                  {analytics.velocityMetrics?.avgTimeToFirstClickHours != null
                    ? `${analytics.velocityMetrics.avgTimeToFirstClickHours}h`
                    : '—'}
                </div>
                <div className="text-[10px] text-slate-400">Publié → 1er clic</div>
              </div>
              <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3">
                <div className="text-[10px] font-bold text-slate-500 uppercase">Règlement Retrait</div>
                <div className="text-lg font-extrabold font-mono text-emerald-600 dark:text-emerald-400 mt-1">
                  {analytics.velocityMetrics?.avgPayoutProcessingHours != null
                    ? `${analytics.velocityMetrics.avgPayoutProcessingHours}h`
                    : '—'}
                </div>
                <div className="text-[10px] text-slate-400">
                  {analytics.velocityMetrics?.pendingPayoutsCount || 0} en file (SLA 24h)
                </div>
              </div>
            </div>
          </div>

          {/* Anomaly Radar */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="p-2 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-400">
                  <ShieldAlert className="w-4 h-4" />
                </span>
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">Radar d’Anomalies en Direct</h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Détection auto des CTR atypiques, ruptures de suivi et SLA</p>
                </div>
              </div>
              <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                {analytics.anomalies?.length || 0} alerte(s)
              </span>
            </div>

            {!analytics.anomalies || analytics.anomalies.length === 0 ? (
              <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/50 p-3.5 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Aucune anomalie critique détectée sur les campagnes, preuves WORTH et délais de paiement.</span>
              </div>
            ) : (
              <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                {analytics.anomalies.map((al) => (
                  <div
                    key={al.id}
                    className={`rounded-2xl border px-3 py-2 text-xs flex items-start justify-between gap-2 ${
                      al.severity === 'high'
                        ? 'bg-rose-50/80 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60 text-rose-900 dark:text-rose-200'
                        : 'bg-amber-50/80 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60 text-amber-900 dark:text-amber-200'
                    }`}
                  >
                    <div>
                      <div className="font-bold">{al.title}</div>
                      <div className="text-[11px] opacity-85">{al.detail}</div>
                    </div>
                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/80 dark:bg-slate-900/80 shrink-0">
                      {al.metricValue}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Golden Hours 24h Heatmap */}
      {goldenHours.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400">
                <Flame className="w-4 h-4" />
              </span>
              <div>
                <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">Heatmap Golden Hours (24h UTC)</h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Créneaux horaires de plus forte conversion WhatsApp pour recommander le moment d’envoi optimal
                </p>
              </div>
            </div>
            {top3Hours.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="text-slate-500 font-semibold">Pics :</span>
                {top3Hours.map((h) => (
                  <span key={h.hour} className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 font-mono font-bold">
                    {h.label} ({h.totalInteractions})
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="flex items-end gap-1 h-28 pt-2">
            {goldenHours.map((bucket) => {
              const pct = bucket.totalInteractions > 0 ? Math.max(12, Math.round((bucket.totalInteractions / maxHourInteractions) * 100)) : 6;
              const isPeak = topHourSet.has(bucket.hour);
              return (
                <button
                  key={bucket.hour}
                  type="button"
                  onClick={() => setSelectedHour(bucket)}
                  title={`${bucket.label} : ${bucket.clicks} clics, ${bucket.leads} leads, ${bucket.conversions} conv.`}
                  className="flex-1 min-w-0 flex flex-col items-center justify-end h-full group focus:outline-none"
                >
                  <div className="w-full flex items-end justify-center flex-1">
                    <div
                      className={`w-full rounded-t-md transition-all ${
                        isPeak
                          ? 'bg-gradient-to-t from-amber-500 to-rose-500'
                          : bucket.totalInteractions > 0
                          ? 'bg-emerald-500/80 group-hover:bg-emerald-400'
                          : 'bg-slate-200 dark:bg-slate-800'
                      }`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span className="text-[9px] font-mono text-slate-400 mt-1">{bucket.hour % 3 === 0 ? bucket.label : ''}</span>
                </button>
              );
            })}
          </div>

          {selectedHour && (
            <div className="text-xs rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 px-3 py-2 flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold text-slate-800 dark:text-slate-100">Créneau {selectedHour.label}</span>
              <span className="font-mono text-slate-600 dark:text-slate-300">
                {selectedHour.clicks} clics · {selectedHour.leads} leads · {selectedHour.conversions} conversions
              </span>
            </div>
          )}
        </div>
      )}

      {/* 8-Model Billing Breakdown */}
      {analytics?.billingModelBreakdown && analytics.billingModelBreakdown.length > 0 && (
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 space-y-4">
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-purple-50 dark:bg-purple-950/60 text-purple-700 dark:text-purple-400">
              <BarChart3 className="w-4 h-4" />
            </span>
            <div>
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">Performance Détaillée par Modèle (8 Modèles)</h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Réconciliation complète des règlements (Tracking, WORTH CPV/CPM, Forfait et Journalier CPD)
              </p>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[10px] uppercase text-slate-500">
                  <th className="py-2 pr-3 font-bold">Modèle</th>
                  <th className="py-2 px-2 font-bold">Campagnes</th>
                  <th className="py-2 px-2 font-bold">Vues Décl. / Cert.</th>
                  <th className="py-2 px-2 font-bold">Clics Valides</th>
                  <th className="py-2 px-2 font-bold">Leads / Conv.</th>
                  <th className="py-2 pl-2 text-right font-bold">Montant Réglé</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {analytics.billingModelBreakdown.map((row) => (
                  <tr key={row.model} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-2.5 pr-3 font-mono font-extrabold text-slate-900 dark:text-white">{row.model}</td>
                    <td className="py-2.5 px-2 font-mono text-slate-600 dark:text-slate-300">
                      {row.campaignsCount} <span className="text-[10px] text-slate-400">({row.reservationsCount} rés.)</span>
                    </td>
                    <td className="py-2.5 px-2 font-mono text-slate-700 dark:text-slate-200">
                      {row.reportedViews.toLocaleString('fr-FR')} / <span className="text-emerald-600 font-bold">{row.verifiedViews.toLocaleString('fr-FR')}</span>
                    </td>
                    <td className="py-2.5 px-2 font-mono text-blue-600 dark:text-blue-400 font-bold">
                      {row.validClicks.toLocaleString('fr-FR')}
                      {row.clicks > row.validClicks && (
                        <span className="text-[10px] text-slate-400 font-normal ml-1">/ {row.clicks}</span>
                      )}
                    </td>
                    <td className="py-2.5 px-2 font-mono text-purple-600 dark:text-purple-400">
                      {row.leads} / {row.conversions}
                    </td>
                    <td className="py-2.5 pl-2 text-right font-mono font-bold text-slate-900 dark:text-white">
                      {row.settledMinor.toLocaleString('fr-FR')} {currency}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Interactive "What-If" ROI Simulator */}
      <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-emerald-950 text-white rounded-3xl border border-emerald-500/30 p-5 md:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-emerald-500/20 text-emerald-300">
              <SlidersHorizontal className="w-4 h-4" />
            </span>
            <div>
              <h4 className="text-sm font-extrabold flex items-center gap-1.5">
                Simulateur Prédictif « What-If » ROI &amp; Croissance
                <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
              </h4>
              <p className="text-[11px] text-slate-300">
                Projette l’impact d’une hausse de budget, du taux de conversion ou du durcissement anti-fraude sur la base actuelle
              </p>
            </div>
          </div>
          <Activity className="w-4 h-4 text-emerald-400 hidden sm:block" />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
          <label className="space-y-1.5 block">
            <div className="flex justify-between">
              <span className="text-slate-300 font-semibold">Croissance budget annonceurs</span>
              <span className="font-mono font-bold text-emerald-300">+{simBudgetBoostPct}%</span>
            </div>
            <input
              type="range"
              min={0}
              max={200}
              step={5}
              value={simBudgetBoostPct}
              onChange={(e) => setSimBudgetBoostPct(Number(e.target.value))}
              className="w-full accent-emerald-400"
            />
          </label>
          <label className="space-y-1.5 block">
            <div className="flex justify-between">
              <span className="text-slate-300 font-semibold">Multiplicateur Conversion (Landing)</span>
              <span className="font-mono font-bold text-cyan-300">×{simCvrMultiplier.toFixed(2)}</span>
            </div>
            <input
              type="range"
              min={0.5}
              max={3}
              step={0.05}
              value={simCvrMultiplier}
              onChange={(e) => setSimCvrMultiplier(Number(e.target.value))}
              className="w-full accent-cyan-400"
            />
          </label>
          <label className="space-y-1.5 block">
            <div className="flex justify-between">
              <span className="text-slate-300 font-semibold">Efficacité Filtrage Anti-Fraude</span>
              <span className="font-mono font-bold text-amber-300">{simFraudReductionPct}%</span>
            </div>
            <input
              type="range"
              min={20}
              max={100}
              step={5}
              value={simFraudReductionPct}
              onChange={(e) => setSimFraudReductionPct(Number(e.target.value))}
              className="w-full accent-amber-400"
            />
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5">
            <div className="text-[10px] uppercase text-slate-400 font-bold">Clics Humains Projetés</div>
            <div className="text-lg font-extrabold font-mono text-white mt-0.5 flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-emerald-400" />
              {projectedClicks.toLocaleString('fr-FR')}
            </div>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5">
            <div className="text-[10px] uppercase text-slate-400 font-bold">Conversions Cibles Projetées</div>
            <div className="text-lg font-extrabold font-mono text-cyan-300 mt-0.5">
              {projectedConversions.toLocaleString('fr-FR')}
            </div>
          </div>
          <div className="rounded-2xl bg-white/5 border border-white/10 p-3.5">
            <div className="text-[10px] uppercase text-slate-400 font-bold">Économies Séquestre Projetées</div>
            <div className="text-lg font-extrabold font-mono text-amber-300 mt-0.5">
              {projectedSavingsMinor.toLocaleString('fr-FR')} {currency}
              <span className="text-[10px] text-slate-300 font-normal ml-1">({projectedSavedFraudEvents} bloqués)</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
