import React from 'react';
import { Filter, ShieldCheck, CheckCircle2, Users, MousePointer, Target, Zap, AlertTriangle } from 'lucide-react';

export interface FunnelMetrics {
  reach: number;
  reportedViews?: number;
  verifiedViews?: number;
  clicks: number;
  validClicks: number;
  leads: number;
  conversions: number;
  fraudBlocked: number;
}

interface FunnelChartProps {
  metrics: FunnelMetrics;
  title?: string;
  subtitle?: string;
}

export const FunnelChart: React.FC<FunnelChartProps> = ({
  metrics,
  title = 'Entonnoir de Conversion AdTech',
  subtitle = 'Vues audience, filtrage anti-fraude, clics sur boutons et conversions en temps réel',
}) => {
  const effectiveViews =
    (metrics.reportedViews && metrics.reportedViews > 0) || (metrics.verifiedViews && metrics.verifiedViews > 0)
      ? `${(metrics.reportedViews || 0).toLocaleString('fr-FR')} vues déclarées · ${(metrics.verifiedViews || 0).toLocaleString('fr-FR')} vérifiées`
      : 'Audience estimée des statuts et canaux éditeurs';
  const steps = [
    {
      id: 'reach',
      label: '1. Portée & Vues campagne',
      sub: effectiveViews,
      count: Math.max(metrics.reach || 0, metrics.reportedViews || 0),
      icon: Users,
      color: 'bg-slate-800 text-white',
      barColor: 'from-slate-700 to-slate-900',
    },
    {
      id: 'clicks',
      label: '2. Clics bruts enregistrés',
      sub: 'Trafic entrant capté via liens WhatsAds',
      count: metrics.clicks || 0,
      icon: MousePointer,
      color: 'bg-blue-600 text-white',
      barColor: 'from-blue-500 to-blue-700',
    },
    {
      id: 'validClicks',
      label: '3. Clics validés (Humains)',
      sub: 'Trafic certifié sans bot, avec détection anti-fraude',
      count: metrics.validClicks || 0,
      icon: ShieldCheck,
      color: 'bg-emerald-600 text-white',
      barColor: 'from-emerald-500 to-emerald-700',
    },
    {
      id: 'leads',
      label: '4. Prospects / Leads engagés',
      sub: 'Ouvertures de dialogue WhatsApp et actions cibles',
      count: metrics.leads || 0,
      icon: Target,
      color: 'bg-amber-600 text-white',
      barColor: 'from-amber-500 to-amber-700',
    },
    {
      id: 'conversions',
      label: '5. Ventes & Conversions finales',
      sub: 'Conversions confirmées avec attribution financière',
      count: metrics.conversions || 0,
      icon: CheckCircle2,
      color: 'bg-purple-600 text-white',
      barColor: 'from-purple-500 to-purple-700',
    },
  ];

  // Percentages
  const maxCount = Math.max(metrics.reach, metrics.clicks, 1);
  const ctrPercent = metrics.reach > 0 ? ((metrics.clicks / metrics.reach) * 100).toFixed(2) : '0.00';
  const humanPercent = metrics.clicks > 0 ? ((metrics.validClicks / metrics.clicks) * 100).toFixed(1) : '100';
  const cvrPercent = metrics.validClicks > 0 ? ((metrics.conversions / metrics.validClicks) * 100).toFixed(2) : '0.00';

  return (
    <div className="bg-white rounded-3xl border border-slate-200/90 shadow-sm p-5 md:p-6 space-y-6">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-2 rounded-xl bg-blue-50 text-blue-700">
              <Filter className="w-5 h-5" />
            </span>
            <h3 className="text-base md:text-lg font-bold text-slate-900 tracking-tight">{title}</h3>
          </div>
          <p className="text-xs text-slate-500 mt-1">{subtitle}</p>
        </div>

        {/* Anti-fraud alert badge */}
        <div className="flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-amber-50 border border-amber-200/70 text-amber-900 text-xs font-semibold self-start md:self-auto">
          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
          <span>{metrics.fraudBlocked.toLocaleString('fr-FR')} requêtes suspectes / bots bloqués</span>
        </div>
      </div>

      {/* Conversion Rate Badges */}
      <div className="grid grid-cols-3 gap-3">
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200/60 dark:border-slate-700 text-center">
          <span className="text-[10px] uppercase font-bold text-slate-500 block">CTR Global</span>
          <span className="text-base md:text-lg font-extrabold text-blue-600 dark:text-blue-400 mt-0.5 block">{ctrPercent}%</span>
          <span className="text-[10px] text-slate-400">Clics / Portée</span>
        </div>
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200/60 dark:border-slate-700 text-center">
          <span className="text-[10px] uppercase font-bold text-slate-500 block">Pureté Trafic</span>
          <span className="text-base md:text-lg font-extrabold text-emerald-600 dark:text-emerald-400 mt-0.5 block">{humanPercent}%</span>
          <span className="text-[10px] text-slate-400">Humains certifiés</span>
        </div>
        <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/90 border border-slate-200/60 dark:border-slate-700 text-center">
          <span className="text-[10px] uppercase font-bold text-slate-500 block">Taux Conversion</span>
          <span className="text-base md:text-lg font-extrabold text-purple-600 dark:text-purple-400 mt-0.5 block">{cvrPercent}%</span>
          <span className="text-[10px] text-slate-400">Ventes / Clics valides</span>
        </div>
      </div>

      {/* Funnel Steps */}
      <div className="space-y-3 pt-2">
        {steps.map((step, idx) => {
          const Icon = step.icon;
          // Relative bar width visually, with minimum 12% so labels fit
          const relativePct = maxCount > 0 ? Math.max(12, Math.min(100, (step.count / maxCount) * 100)) : 12;

          return (
            <div key={step.id} className="group relative">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between text-xs mb-1 gap-1">
                <div className="flex items-center gap-2 font-semibold text-slate-800">
                  <span className={`p-1 rounded-lg ${step.color}`}>
                    <Icon className="w-3.5 h-3.5" />
                  </span>
                  <span>{step.label}</span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-slate-400 text-[11px] hidden md:inline">{step.sub}</span>
                  <span className="font-mono font-bold text-slate-900 text-sm">
                    {step.count.toLocaleString('fr-FR')}
                  </span>
                </div>
              </div>

              {/* Funnel Bar */}
              <div className="w-full bg-slate-100 dark:bg-slate-800 rounded-2xl h-7 overflow-hidden p-0.5 relative">
                <div
                  className={`h-full rounded-xl bg-gradient-to-r ${step.barColor} transition-all duration-700 flex items-center justify-end px-3 shadow-sm`}
                  style={{ width: `${relativePct}%` }}
                >
                  <span className="text-[10px] font-bold text-white tracking-wider">
                    {step.count > 0 ? `${step.count.toLocaleString('fr-FR')}` : '0'}
                  </span>
                </div>
              </div>

              {/* Conversion arrow indicator between steps */}
              {idx < steps.length - 1 && (
                <div className="flex items-center justify-center my-0.5 text-slate-300 dark:text-slate-600">
                  <div className="w-0.5 h-2 bg-slate-200 dark:bg-slate-700"></div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
