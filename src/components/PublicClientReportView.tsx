import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  CheckCircle2,
  Eye,
  Globe,
  Layers,
  MousePointerClick,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  TrendingUp,
  Download,
  Printer,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatMoney } from '../lib/formatters.ts';
import { exportHtmlToPdf } from '../lib/pdfExport.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { SmartFilterBar, matchesSmartQuery } from './SmartFilterBar.tsx';

interface PublicClientReportPayload {
  client: {
    name: string;
    companyName: string | null;
    agencyName: string;
    agencyLogoUrl?: string | null;
    countryCode: string;
    city: string | null;
    sector: string | null;
    currency: string;
    budgetCapMinor: number;
    billingMode: string;
  };
  summary: {
    campaignsCount: number;
    totalBudgetMinor: number;
    totalSpentMinor: number;
    validClicks: number;
    validLeads: number;
    validConversions: number;
    reportedViews?: number;
    verifiedViews?: number;
    estimatedViews?: number;
    blockedEvents?: number;
  };
  expressCommerce?: {
    confirmedOrders: number;
    pendingOrders: number;
    confirmedRevenueMinor: number;
    outOfStockCount: number;
    waitlistCount: number;
    currency: string;
    recentOrders: Array<{
      verificationCode: string;
      productTitle: string;
      quantity: number;
      amountMinor: number;
      currency: string;
      status: string;
      receiptUrl: string;
      createdAt: string;
    }>;
  };
  campaigns: Array<{
    id: string;
    title: string;
    objective: string;
    billing_model: string;
    channel_type: string;
    country_code: string;
    currency: string;
    budget_total_minor: number;
    budget_spent_minor: number;
    status: string;
    duration_days: number;
    end_date: string | null;
    valid_clicks: number;
    valid_leads: number;
    valid_conversions: number;
    reported_views?: number;
    verified_views?: number;
    estimated_views?: number;
  }>;
  geoAndTech: {
    byCountry: Array<{ label: string; count: number }>;
    byCity: Array<{ label: string; count: number }>;
    byDistrict?: Array<{ label: string; count: number }>;
    byDevice: Array<{ label: string; count: number }>;
    bySource: Array<{ label: string; count: number }>;
    recentEvents: Array<{
      id: string;
      subscriber_ref?: string | null;
      campaign_title: string;
      event_type: string;
      country_code: string;
      city: string;
      district?: string | null;
      device_type: string;
      os_name: string;
      browser_name?: string | null;
      connection_type: string;
      traffic_source: string;
      created_at: string;
    }>;
  };
  generatedAt: string;
}

export function PublicClientReportView({
  shareToken,
  onExitToHome,
}: {
  shareToken: string;
  onExitToHome: () => void;
}) {
  const [data, setData] = useState<PublicClientReportPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [campQuery, setCampQuery] = useState('');
  const [campStatusFilter, setCampStatusFilter] = useState('ALL');
  const [eventQuery, setEventQuery] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);

  const loadReport = useCallback(() => {
    setLoading(true);
    setError(null);
    apiRequest<PublicClientReportPayload>(`/api/v1/public/client-report/${encodeURIComponent(shareToken)}`)
      .then(setData)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : 'Lien de suivi client invalide ou désactivé.'))
      .finally(() => setLoading(false));
  }, [shareToken]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  useEffect(() => {
    if (!autoRefresh) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        loadReport();
      }
    };
    const id = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      loadReport();
    }, 20000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [autoRefresh, loadReport]);

  if (loading && !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-3xl p-8 max-w-md w-full text-center space-y-3">
          <RefreshCw className="w-6 h-6 text-emerald-600 animate-spin mx-auto" />
          <div className="text-sm font-bold text-slate-900">Chargement du portail client temps réel...</div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="bg-white border border-slate-200 rounded-3xl p-8 max-w-md w-full text-center space-y-4">
          <div className="text-base font-extrabold text-slate-900">Accès indisponible</div>
          <p className="text-xs text-slate-600">{error || 'Rapport client introuvable.'}</p>
          <button
            type="button"
            onClick={onExitToHome}
            className="h-11 px-5 rounded-2xl bg-slate-900 text-white text-xs font-bold"
          >
            Retour à WhatsAds
          </button>
        </div>
      </div>
    );
  }

  const budgetUsagePct =
    data.summary.totalBudgetMinor > 0
      ? Math.min(100, Math.round((data.summary.totalSpentMinor / data.summary.totalBudgetMinor) * 100))
      : 0;

  const handleExportPdf = () => {
    const safeEsc = (v: string) =>
      String(v || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
    const rawLogo = String(data.client.agencyLogoUrl || '').trim();
    const safeLogoUrl = /^https?:\/\//i.test(rawLogo) || (rawLogo.startsWith('/') && !rawLogo.startsWith('//')) ? rawLogo : '';
    const logoBlock = safeLogoUrl
      ? `<img src="${safeEsc(safeLogoUrl)}" alt="${safeEsc(data.client.agencyName)}" style="width:48px;height:48px;border-radius:10px;object-fit:cover;border:1px solid #cbd5e1;" />`
      : '';
    const viewsTotal = data.summary.verifiedViews || data.summary.reportedViews || data.summary.estimatedViews || 0;
    const rowsHtml = data.campaigns
      .map((c) => {
        const cViews = c.verified_views || c.reported_views || c.estimated_views || 0;
        return `<tr>
          <td><strong>${safeEsc(c.title)}</strong><div class="muted">${safeEsc(c.country_code)} · ${c.duration_days || 3} j</div></td>
          <td>${safeEsc(c.billing_model)} · ${safeEsc(c.channel_type)}</td>
          <td>${safeEsc(formatMoney(c.budget_spent_minor, c.currency))} / ${safeEsc(formatMoney(c.budget_total_minor, c.currency))}</td>
          <td>${cViews.toLocaleString('fr-FR')}</td>
          <td>${c.valid_clicks.toLocaleString('fr-FR')}</td>
          <td>${c.valid_leads.toLocaleString('fr-FR')}</td>
          <td>${c.valid_conversions.toLocaleString('fr-FR')}</td>
          <td>${safeEsc(c.status)}</td>
        </tr>`;
      })
      .join('');

    const citiesHtml = data.geoAndTech.byCity
      .map((c) => `<span style="display:inline-block;padding:4px 8px;border-radius:6px;background:#ecfdf5;color:#065f46;margin:2px;font-size:11px;">${safeEsc(c.label)} (${c.count})</span>`)
      .join('');

    exportHtmlToPdf(
      `Rapport Client — ${data.client.companyName || data.client.name}`,
      `
        <div class="header" style="display:flex;align-items:center;justify-content:space-between;gap:16px;">
          <div style="display:flex;align-items:center;gap:12px;">
            ${logoBlock}
            <div>
              <div style="font-size:11px;font-weight:700;color:#059669;text-transform:uppercase;">${safeEsc(data.client.agencyName)} · Marque Blanche Certifiée</div>
              <h1 style="margin-top:2px;">Bilan de Performance : ${safeEsc(data.client.companyName || data.client.name)}</h1>
              <div class="muted">Généré le ${safeEsc(formatDateTime(data.generatedAt))} · Tracking WhatsAds anti-fraude</div>
            </div>
          </div>
        </div>
        <div class="kpi-grid">
          <div class="kpi"><div class="kpi-label">Campagnes</div><div class="kpi-val">${data.summary.campaignsCount}</div></div>
          <div class="kpi"><div class="kpi-label">Consommé / Budget</div><div class="kpi-val">${safeEsc(formatMoney(data.summary.totalSpentMinor, data.client.currency))} (${budgetUsagePct}%)</div></div>
          <div class="kpi"><div class="kpi-label">Vues / Clics</div><div class="kpi-val">${viewsTotal.toLocaleString('fr-FR')} / ${data.summary.validClicks.toLocaleString('fr-FR')}</div></div>
          <div class="kpi"><div class="kpi-label">Contacts & Ventes</div><div class="kpi-val">${data.summary.validLeads.toLocaleString('fr-FR')} / ${data.summary.validConversions.toLocaleString('fr-FR')}</div></div>
        </div>
        <h2>Détail des campagnes</h2>
        <table>
          <thead>
            <tr><th>Campagne</th><th>Modèle / Canal</th><th>Consommation</th><th>Vues</th><th>Clics</th><th>Contacts</th><th>Ventes</th><th>Statut</th></tr>
          </thead>
          <tbody>${rowsHtml || '<tr><td colspan="8">Aucune campagne</td></tr>'}</tbody>
        </table>
        <h2>Zones géographiques principales</h2>
        <div>${citiesHtml || '<span class="muted">En attente de trafic validé.</span>'}</div>
      `
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-20 bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {data.client.agencyLogoUrl ? (
            <img
              src={data.client.agencyLogoUrl}
              alt={data.client.agencyName}
              referrerPolicy="no-referrer"
              className="w-10 h-10 rounded-xl object-cover border border-slate-200 bg-white shrink-0 shadow-xs"
            />
          ) : (
            <BrandLogo size="sm" iconOnly />
          )}
          <div className="min-w-0">
            <div className="text-sm font-extrabold text-slate-900 truncate">
              Suivi Client : {data.client.companyName || data.client.name}
            </div>
            <div className="text-[11px] text-slate-500 truncate">
              Piloté par {data.client.agencyName} · Portail Certifié Lecture Seule
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportPdf}
            className="h-9 px-3 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-emerald-800 inline-flex items-center gap-1.5"
            title="Exporter le bilan client en PDF"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Exporter PDF</span>
            <Printer className="w-3.5 h-3.5 sm:hidden" />
          </button>
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`h-9 px-3 rounded-xl border text-xs font-bold inline-flex items-center gap-1.5 ${
              autoRefresh
                ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            <span className={`w-2 h-2 rounded-full ${autoRefresh ? 'bg-emerald-500 animate-pulse' : 'bg-slate-400'}`} />
            <span className="hidden sm:inline">{autoRefresh ? 'Direct 15s' : 'Direct Pause'}</span>
          </button>
          <button
            type="button"
            onClick={loadReport}
            className="h-9 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-700 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Actualiser</span>
          </button>
          <button
            type="button"
            onClick={onExitToHome}
            className="h-9 px-3.5 rounded-xl bg-slate-900 text-white text-xs font-bold"
          >
            WhatsAds
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto p-4 sm:p-6 space-y-6">
        <div className="bg-gradient-to-br from-slate-900 to-emerald-950 text-white rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 text-[11px] font-bold">
              <ShieldCheck className="w-3.5 h-3.5" /> Tracking WhatsAds vérifié · Zéro fraude
            </div>
            <div className="text-[11px] font-mono text-slate-300">
              Mis à jour : {formatDateTime(data.generatedAt)}
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <div className="bg-white/10 border border-white/10 rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-300 flex items-center gap-1">
                <Layers className="w-3.5 h-3.5 text-sky-300" /> Campagnes
              </div>
              <div className="font-mono text-xl font-extrabold mt-1">{data.summary.campaignsCount}</div>
            </div>
            <div className="bg-white/10 border border-white/10 rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-300 flex items-center gap-1">
                <BarChart3 className="w-3.5 h-3.5 text-emerald-300" /> Dépensé / Budget
              </div>
              <div className="font-mono text-sm sm:text-base font-extrabold mt-1 text-emerald-300">
                {formatMoney(data.summary.totalSpentMinor, data.client.currency)}
              </div>
              <div className="text-[10px] text-slate-300">
                sur {formatMoney(data.summary.totalBudgetMinor, data.client.currency)} ({budgetUsagePct}%)
              </div>
            </div>
            <div className="bg-white/10 border border-white/10 rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-300 flex items-center gap-1">
                <Eye className="w-3.5 h-3.5 text-sky-300" /> Vues
              </div>
              <div className="font-mono text-xl font-extrabold mt-1">
                {(data.summary.verifiedViews || data.summary.reportedViews || data.summary.estimatedViews || 0).toLocaleString('fr-FR')}
              </div>
              <div className="text-[10px] text-slate-300">
                {(data.summary.verifiedViews || 0) > 0
                  ? `${data.summary.verifiedViews?.toLocaleString('fr-FR')} vérifiées`
                  : (data.summary.reportedViews || 0) > 0
                  ? 'Déclarées (statuts)'
                  : 'Audience estimée'}
              </div>
            </div>
            <div className="bg-white/10 border border-white/10 rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-300 flex items-center gap-1">
                <MousePointerClick className="w-3.5 h-3.5 text-amber-300" /> Clics validés
              </div>
              <div className="font-mono text-xl font-extrabold mt-1">
                {data.summary.validClicks.toLocaleString('fr-FR')}
              </div>
            </div>
            <div className="bg-white/10 border border-white/10 rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-300 flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5 text-sky-300" /> Contacts générés
              </div>
              <div className="font-mono text-xl font-extrabold mt-1">
                {data.summary.validLeads.toLocaleString('fr-FR')}
              </div>
            </div>
            <div className="bg-white/10 border border-white/10 rounded-2xl p-3.5">
              <div className="text-[11px] text-slate-300 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" /> Ventes
              </div>
              <div className="font-mono text-xl font-extrabold text-emerald-300 mt-1">
                {data.summary.validConversions.toLocaleString('fr-FR')}
              </div>
            </div>
          </div>

          {/* Anti-Fraud Transparency Guarantee Badge */}
          <div className="bg-emerald-950/40 border border-emerald-500/30 rounded-2xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs text-emerald-100">
            <div className="flex items-start sm:items-center gap-2.5">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                <strong>Garantie Transparence WhatsAds :</strong> {data.summary.blockedEvents || 0} tentative(s) de clics frauduleux (robots, doublons, fermes de clics) ont été détectées, neutralisées et <strong>strictement facturées à 0 F CFA</strong>.
              </span>
            </div>
            <span className="font-mono text-[11px] font-bold text-emerald-300 bg-emerald-900/60 px-2.5 py-1 rounded-lg shrink-0">
              100% Trafic Humain Facturé
            </span>
          </div>

          {/* Channel Split: Social / Sites Web / Smart Links */}
          {(() => {
            const webList = data.campaigns.filter((c) => c.channel_type === 'web_ads');
            const socialList = data.campaigns.filter((c) => c.channel_type !== 'web_ads');
            const webClicks = webList.reduce((s, c) => s + Number(c.valid_clicks || 0), 0);
            const webViews = webList.reduce((s, c) => s + Number(c.verified_views || 0), 0);
            const socialClicks = socialList.reduce((s, c) => s + Number(c.valid_clicks || 0), 0);
            const socialViews = socialList.reduce(
              (s, c) => s + Number(c.verified_views || c.reported_views || c.estimated_views || 0),
              0
            );
            const smartLinkEvents = (data.geoAndTech.bySource || [])
              .filter((s) => /smart|qr/i.test(s.label))
              .reduce((sum, s) => sum + Number(s.count || 0), 0);
            return (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                <div className="rounded-2xl bg-white/10 border border-white/10 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">Réseaux Sociaux</div>
                    <div className="font-mono text-sm font-extrabold text-white">{socialList.length} camp.</div>
                  </div>
                  <div className="text-right font-mono text-[11px] text-slate-200">
                    <div>{socialViews.toLocaleString('fr-FR')} vues</div>
                    <div>{socialClicks.toLocaleString('fr-FR')} clics</div>
                  </div>
                </div>
                <div className="rounded-2xl bg-sky-500/15 border border-sky-400/25 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-sky-300">Campagnes Sites Web</div>
                    <div className="font-mono text-sm font-extrabold text-white">{webList.length} camp.</div>
                  </div>
                  <div className="text-right font-mono text-[11px] text-sky-100">
                    <div>{webViews.toLocaleString('fr-FR')} imps</div>
                    <div>{webClicks.toLocaleString('fr-FR')} clics</div>
                  </div>
                </div>
                <div className="rounded-2xl bg-amber-500/15 border border-amber-400/25 px-3.5 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[10px] font-bold uppercase tracking-wider text-amber-300">Smart Links &amp; QR</div>
                    <div className="font-mono text-sm font-extrabold text-white">{smartLinkEvents.toLocaleString('fr-FR')} scans</div>
                  </div>
                  <div className="text-right text-[10px] text-amber-100">Suivi unifié<br />anti-bot SHA-256</div>
                </div>
              </div>
            );
          })()}
        </div>

        {/* Express Storefront Sales Summary (client-scoped) */}
        {data.expressCommerce &&
          (data.expressCommerce.confirmedOrders > 0 ||
            data.expressCommerce.pendingOrders > 0 ||
            data.expressCommerce.outOfStockCount > 0 ||
            data.expressCommerce.waitlistCount > 0 ||
            data.expressCommerce.recentOrders.length > 0) && (
            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-extrabold text-slate-900">
                    Ventes directes &amp; commandes express
                  </h2>
                  <p className="text-xs text-slate-500">
                    Commandes enregistrées uniquement pour {data.client.name}.
                  </p>
                </div>
                {data.expressCommerce.outOfStockCount > 0 && (
                  <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                    {data.expressCommerce.outOfStockCount} produit(s) en rupture
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="rounded-2xl bg-emerald-50 border border-emerald-200 p-3.5">
                  <div className="text-[11px] font-semibold text-emerald-800">Ventes confirmées</div>
                  <div className="font-mono text-xl font-extrabold text-emerald-950 mt-0.5">
                    {data.expressCommerce.confirmedOrders}
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-50 border border-slate-200 p-3.5">
                  <div className="text-[11px] font-semibold text-slate-600">En attente</div>
                  <div className="font-mono text-xl font-extrabold text-slate-900 mt-0.5">
                    {data.expressCommerce.pendingOrders}
                  </div>
                </div>
                <div className="rounded-2xl bg-emerald-900 text-white p-3.5">
                  <div className="text-[11px] font-semibold text-emerald-200">Chiffre d’affaires confirmé</div>
                  <div className="font-mono text-sm sm:text-base font-extrabold mt-1">
                    {formatMoney(data.expressCommerce.confirmedRevenueMinor, data.expressCommerce.currency || data.client.currency)}
                  </div>
                </div>
                <div className="rounded-2xl bg-amber-50 border border-amber-200 p-3.5">
                  <div className="text-[11px] font-semibold text-amber-800">Demandes de réassort</div>
                  <div className="font-mono text-xl font-extrabold text-amber-950 mt-0.5">
                    {data.expressCommerce.waitlistCount}
                  </div>
                </div>
              </div>

              {data.expressCommerce.recentOrders.length > 0 && (
                <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Référence</th>
                        <th className="px-3 py-2 font-semibold">Produit</th>
                        <th className="px-3 py-2 font-semibold">Montant</th>
                        <th className="px-3 py-2 font-semibold">Statut</th>
                        <th className="px-3 py-2 font-semibold text-right">Reçu</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.expressCommerce.recentOrders.map((ord) => {
                        const isConfirmed = ord.status === 'confirmed';
                        return (
                          <tr key={ord.verificationCode} className="hover:bg-slate-50/70">
                            <td className="px-3 py-2 font-mono font-bold text-slate-900 whitespace-nowrap">
                              {ord.verificationCode}
                            </td>
                            <td className="px-3 py-2 text-slate-700 whitespace-nowrap">
                              {ord.productTitle}{ord.quantity > 1 ? ` × ${ord.quantity}` : ''}
                            </td>
                            <td className="px-3 py-2 font-mono font-semibold text-slate-900 whitespace-nowrap">
                              {formatMoney(ord.amountMinor, ord.currency || data.client.currency)}
                            </td>
                            <td className="px-3 py-2 whitespace-nowrap">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                  isConfirmed
                                    ? 'bg-emerald-100 text-emerald-800'
                                    : ord.status === 'cancelled'
                                    ? 'bg-rose-100 text-rose-800'
                                    : 'bg-amber-100 text-amber-800'
                                }`}
                              >
                                {isConfirmed ? 'Confirmée' : ord.status === 'cancelled' ? 'Annulée' : 'En attente'}
                              </span>
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              <a
                                href={ord.receiptUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 hover:text-emerald-800"
                              >
                                Voir le reçu ↗
                              </a>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

        {/* Campaigns List */}
        {(() => {
          const filteredCampaigns = data.campaigns.filter((c) => {
            if (campStatusFilter !== 'ALL' && c.status !== campStatusFilter) return false;
            return matchesSmartQuery(campQuery, c.title, c.billing_model, c.channel_type, c.country_code, c.status);
          });
          return (
            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
              <h2 className="text-sm font-extrabold text-slate-900">
                Campagnes suivies pour {data.client.name} ({filteredCampaigns.length})
              </h2>
              <SmartFilterBar
                query={campQuery}
                onQueryChange={setCampQuery}
                placeholder="Rechercher une campagne par titre, canal, modèle, pays..."
                facets={[
                  {
                    id: 'status',
                    label: 'Statut',
                    value: campStatusFilter,
                    onChange: setCampStatusFilter,
                    options: [
                      { value: 'ALL', label: 'Tous statuts' },
                      { value: 'active', label: 'Actives' },
                      { value: 'paused', label: 'En pause' },
                      { value: 'completed', label: 'Terminées' },
                    ],
                  },
                ]}
                totalCount={data.campaigns.length}
                filteredCount={filteredCampaigns.length}
                unitLabel="campagne(s)"
                onReset={() => {
                  setCampQuery('');
                  setCampStatusFilter('ALL');
                }}
              />
              {filteredCampaigns.length === 0 ? (
                <p className="text-xs text-slate-500">Aucune campagne correspondante pour ce client.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3 text-left font-bold">Campagne</th>
                        <th className="py-2.5 px-3 text-left font-bold">Modèle / Canal</th>
                        <th className="py-2.5 px-3 text-right font-bold">Consommation</th>
                        <th className="py-2.5 px-3 text-right font-bold">Vues</th>
                        <th className="py-2.5 px-3 text-right font-bold">Clics</th>
                        <th className="py-2.5 px-3 text-right font-bold">Contacts</th>
                        <th className="py-2.5 px-3 text-right font-bold">Ventes</th>
                        <th className="py-2.5 px-3 text-center font-bold">Statut</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredCampaigns.map((c) => {
                        const views = c.verified_views || c.reported_views || c.estimated_views || 0;
                        return (
                        <tr key={c.id} className="hover:bg-slate-50">
                          <td className="py-3 px-3">
                            <div className="font-bold text-slate-900">{c.title}</div>
                            <div className="text-[10px] text-slate-400">
                              {c.country_code} · Durée {c.duration_days || 3} j
                            </div>
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-600">
                            {c.billing_model} · {c.channel_type}
                          </td>
                          <td className="py-3 px-3 text-right font-mono">
                            <span className="font-bold text-slate-900">{formatMoney(c.budget_spent_minor, c.currency)}</span>
                            <span className="text-slate-400"> / {formatMoney(c.budget_total_minor, c.currency)}</span>
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-slate-700">
                            {views.toLocaleString('fr-FR')}
                          </td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-slate-900">{c.valid_clicks}</td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-sky-700">{c.valid_leads}</td>
                          <td className="py-3 px-3 text-right font-mono font-bold text-emerald-700">{c.valid_conversions}</td>
                          <td className="py-3 px-3 text-center">
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                              {c.status}
                            </span>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          );
        })()}

        {/* Geo & Tech Telemetry + Recent Feed */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-emerald-600" /> Géographie & Appareils mesurés
            </h3>
            <div className="space-y-3 text-xs">
              <div>
                <div className="font-bold text-slate-500 uppercase text-[10px] mb-1.5">Top Pays & Villes</div>
                <div className="flex flex-wrap gap-1.5">
                  {data.geoAndTech.byCity.map((c) => (
                    <span key={c.label} className="px-2.5 py-1 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold">
                      {c.label} ({c.count})
                    </span>
                  ))}
                  {data.geoAndTech.byCity.length === 0 && <span className="text-slate-400">En attente de trafic validé.</span>}
                </div>
              </div>
              {data.geoAndTech.byDistrict && data.geoAndTech.byDistrict.length > 0 && (
                <div>
                  <div className="font-bold text-slate-500 uppercase text-[10px] mb-1.5">Quartiers identifiés</div>
                  <div className="flex flex-wrap gap-1.5">
                    {data.geoAndTech.byDistrict.map((d) => (
                      <span key={d.label} className="px-2.5 py-1 rounded-xl bg-indigo-50 border border-indigo-200 text-indigo-900 font-semibold">
                        {d.label} ({d.count})
                      </span>
                    ))}
                  </div>
                </div>
              )}
              <div>
                <div className="font-bold text-slate-500 uppercase text-[10px] mb-1.5">Appareils & Canaux</div>
                <div className="flex flex-wrap gap-1.5">
                  {data.geoAndTech.byDevice.map((d) => (
                    <span key={d.label} className="px-2.5 py-1 rounded-xl bg-slate-100 text-slate-800 font-semibold inline-flex items-center gap-1">
                      <Smartphone className="w-3 h-3" /> {d.label}: {d.count}
                    </span>
                  ))}
                  {data.geoAndTech.bySource.map((s) => (
                    <span key={s.label} className="px-2.5 py-1 rounded-xl bg-sky-50 text-sky-800 font-semibold">
                      {s.label}: {s.count}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {(() => {
            const filteredEvents = data.geoAndTech.recentEvents.filter((ev) =>
              matchesSmartQuery(
                eventQuery,
                ev.event_type,
                ev.campaign_title,
                ev.subscriber_ref,
                ev.city,
                ev.district,
                ev.country_code,
                ev.device_type,
                ev.os_name,
                ev.browser_name,
                ev.traffic_source
              )
            );
            return (
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-5 space-y-3">
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
                  <Activity className="w-4 h-4 text-emerald-600" /> Dernières interactions validées (Temps réel)
                </h3>
                <SmartFilterBar
                  query={eventQuery}
                  onQueryChange={setEventQuery}
                  placeholder="Filtrer interactions (ville, quartier, réf spectateur, campagne)..."
                  totalCount={data.geoAndTech.recentEvents.length}
                  filteredCount={filteredEvents.length}
                  unitLabel="interaction(s)"
                  onReset={() => setEventQuery('')}
                />
                {filteredEvents.length === 0 ? (
                  <p className="text-xs text-slate-500 py-4">Aucune interaction enregistrée pour ces critères.</p>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-72 overflow-y-auto text-xs">
                    {filteredEvents.map((ev) => (
                      <div key={ev.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate flex items-center gap-1.5">
                            <span>{ev.event_type.toUpperCase()} · {ev.campaign_title}</span>
                            {ev.subscriber_ref && (
                              <span className="font-mono text-[10px] font-bold text-slate-700 bg-slate-100 px-1.5 py-0.5 rounded">
                                {ev.subscriber_ref}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {ev.city || ev.country_code}{ev.district ? ` (${ev.district})` : ''} ({ev.country_code}) · {ev.device_type} ({ev.browser_name || ev.os_name}) · {ev.connection_type}
                          </div>
                        </div>
                        <div className="text-[10px] font-mono text-slate-400 shrink-0">{formatDateTime(ev.created_at)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </main>
    </div>
  );
}
