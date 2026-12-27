import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  FileText,
  Globe,
  MapPin,
  MessageCircle,
  MousePointerClick,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sparkles,
  TrendingUp,
  Users,
  Wifi,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatMoney } from '../lib/formatters.ts';
import { escapeHtml, exportHtmlToPdf } from '../lib/pdfExport.ts';
import { ConfirmModal, type ConfirmModalState } from './ConfirmModal.tsx';
import { SmartFilterBar, matchesSmartQuery } from './SmartFilterBar.tsx';

interface ContactsAnalyticsPayload {
  profile: {
    publicName: string;
    countryCode: string;
    city: string | null;
    region: string | null;
    audienceSource: string;
    calibrationClicks: number;
    calibratedAt: string | null;
    contactPrefixes: string[];
  };
  summary: {
    totalContactsGlobal: number;
    whatsappContactsCount: number;
    activeWhatsappRatioPct: number;
    validatedClicks: number;
    validatedLeads: number;
    validatedConversions: number;
    totalReportedViews?: number;
    totalVerifiedViews?: number;
    estimatedReachViews?: number;
    rejectedEvents: number;
    approvedCampaignsCount: number;
    totalEarningsMinor: number;
    currency: string;
  };
  contactsByCountry: Array<{
    countryCode: string;
    countryName: string;
    continent: string;
    prefix: string;
    pct: number;
    estimatedContacts: number;
    measuredClicks: number;
    validatedLeads: number;
    validatedConversions: number;
    engagementRatePct: number;
  }>;
  contactsByContinent: Array<{
    continent: string;
    pct: number;
    estimatedContacts: number;
    validatedActions: number;
  }>;
  approvedCampaignActions: Array<{
    reservationId: string;
    campaignId: string;
    campaignTitle: string;
    objective: string;
    billingModel: string;
    channelType: string;
    unitPriceMinor: number;
    allocatedBudgetMinor: number;
    currency: string;
    status: string;
    publishedAt: string | null;
    durationDays: number;
    endDate: string | null;
    autoRenew: boolean;
    reportedViews?: number;
    verifiedViews?: number;
    viewsVerificationStatus?: string;
    viewsProofUrl?: string | null;
    clicks: number;
    leads: number;
    conversions: number;
    blockedBots: number;
    totalValidActions: number;
    ctrEstimatePct: number;
    conversionRatePct: number;
    earningsGeneratedMinor: number;
    topCountries: Array<{ label: string; count: number }>;
    topCities: Array<{ label: string; count: number }>;
    topDevices: Array<{ label: string; count: number }>;
    topSources: Array<{ label: string; count: number }>;
    peakHours: Array<{ label: string; count: number }>;
    contactInteractions?: Array<{
      contactKey: string;
      contactChannel: 'WhatsApp' | 'Global';
      countryCode: string;
      countryName: string;
      prefix: string;
      city: string;
      district: string | null;
      deviceType: string;
      osName: string;
      connectionType: string;
      trafficSource: string;
      clicks: number;
      leads: number;
      conversions: number;
      blocked: number;
      earningsMinor: number;
      lastActionAt: string;
    }>;
  }>;
  contactProfiles?: Array<{
    contactId: string;
    contactLabel: string;
    contactChannel: 'WhatsApp' | 'Global';
    countryCode: string;
    countryName: string;
    prefix: string;
    region: string;
    city: string;
    district: string | null;
    deviceType: string;
    osName: string;
    browserName: string;
    connectionType: string;
    trafficSource: string;
    totalActions: number;
    clicks: number;
    leads: number;
    conversions: number;
    blocked: number;
    earningsGeneratedMinor: number;
    currency: string;
    firstActionAt: string;
    lastActionAt: string;
    approvedAdsCount: number;
    approvedAdsActions: Array<{
      campaignId: string;
      campaignTitle: string;
      billingModel: string;
      channelType: string;
      clicks: number;
      leads: number;
      conversions: number;
      blocked: number;
      rewardMinor: number;
      lastActionAt: string;
    }>;
  }>;
  liveContactActions: Array<{
    id: string;
    campaignId: string;
    campaignTitle: string;
    eventType: string;
    status: string;
    rejectionReason: string | null;
    countryCode: string;
    countryName: string;
    region: string;
    city: string;
    district: string | null;
    deviceType: string;
    osName: string;
    browserName: string;
    connectionType: string;
    trafficSource: string;
    createdAt: string;
    rewardMinor: number;
    currency: string;
  }>;
  peakHoursDistribution: Array<{ hour: string; count: number }>;
  channels: Array<{
    id: string;
    channelType: string;
    handleOrName: string;
    declaredReach: number;
    verifiedReach: number | null;
    reachSource: string;
  }>;
}

export function PublisherContactsPanel({ onOpenSyncModal }: { onOpenSyncModal?: () => void }) {
  const [data, setData] = useState<ContactsAnalyticsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [subView, setSubView] = useState<'campaigns' | 'profiles' | 'geography' | 'timeline'>('campaigns');
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [expandedCampIds, setExpandedCampIds] = useState<Record<string, boolean>>({});
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const loadAnalytics = useCallback(() => {
    setLoading(true);
    apiRequest<ContactsAnalyticsPayload>('/api/v1/publishers/me/contacts-analytics')
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  const countryOptions = useMemo(() => {
    const list = data?.contactsByCountry || [];
    return [
      { value: 'ALL', label: 'Tous pays' },
      ...list.map((c) => ({ value: c.countryCode, label: `${c.countryName} (${c.prefix})` })),
    ];
  }, [data?.contactsByCountry]);

  const filteredCampaigns = useMemo(() => {
    if (!data) return [];
    return data.approvedCampaignActions.filter((camp) => {
      if (statusFilter !== 'ALL' && camp.status !== statusFilter) return false;
      if (
        countryFilter !== 'ALL' &&
        !camp.topCountries.some((tc) => tc.label.toUpperCase() === countryFilter.toUpperCase())
      ) {
        return false;
      }
      return matchesSmartQuery(
        searchQuery,
        camp.campaignTitle,
        camp.billingModel,
        camp.channelType,
        camp.objective,
        camp.status,
        ...camp.topCountries.map((t) => t.label),
        ...camp.topCities.map((t) => t.label),
        ...camp.topDevices.map((t) => t.label)
      );
    });
  }, [data, searchQuery, statusFilter, countryFilter]);

  const filteredCountries = useMemo(() => {
    if (!data) return [];
    return data.contactsByCountry.filter((c) => {
      if (countryFilter !== 'ALL' && c.countryCode !== countryFilter) return false;
      return matchesSmartQuery(searchQuery, c.countryName, c.countryCode, c.continent, c.prefix);
    });
  }, [data, searchQuery, countryFilter]);

  const filteredTimeline = useMemo(() => {
    if (!data) return [];
    return data.liveContactActions.filter((ev) => {
      if (statusFilter !== 'ALL' && ev.status !== statusFilter && ev.eventType !== statusFilter) return false;
      if (countryFilter !== 'ALL' && ev.countryCode !== countryFilter) return false;
      return matchesSmartQuery(
        searchQuery,
        ev.campaignTitle,
        ev.countryName,
        ev.countryCode,
        ev.city,
        ev.district,
        ev.deviceType,
        ev.osName,
        ev.connectionType,
        ev.trafficSource,
        ev.eventType,
        ev.status
      );
    });
  }, [data, searchQuery, statusFilter, countryFilter]);

  const filteredProfiles = useMemo(() => {
    if (!data?.contactProfiles) return [];
    return data.contactProfiles.filter((cp) => {
      if (countryFilter !== 'ALL' && cp.countryCode !== countryFilter) return false;
      if (statusFilter === 'WhatsApp' && cp.contactChannel !== 'WhatsApp') return false;
      if (statusFilter === 'Global' && cp.contactChannel !== 'Global') return false;
      return matchesSmartQuery(
        searchQuery,
        cp.contactId,
        cp.contactLabel,
        cp.contactChannel,
        cp.countryName,
        cp.prefix,
        cp.city,
        cp.district,
        cp.deviceType,
        cp.osName,
        cp.trafficSource,
        ...cp.approvedAdsActions.map((a) => `${a.campaignTitle} ${a.billingModel}`)
      );
    });
  }, [data?.contactProfiles, searchQuery, countryFilter, statusFilter]);

  const handleExportJson = () => {
    if (!data) return;
    setConfirmModal({
      isOpen: true,
      title: 'Télécharger mes contacts & actions',
      message: 'Télécharger le rapport complet de vos contacts WhatsApp et des actions mesurées sur vos annonces approuvées ?',
      confirmLabel: 'Télécharger',
      onConfirm: () => {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `whatsads-contacts-actions-${data.profile.publicName.toLowerCase().replace(/\s+/g, '-')}.json`;
        a.click();
        URL.revokeObjectURL(url);
      },
    });
  };

  const handleExportPdf = () => {
    if (!data) return;
    setConfirmModal({
      isOpen: true,
      title: 'Exporter le rapport Contacts (PDF)',
      message: 'Générer une fiche PDF récapitulative de vos contacts globaux, WhatsApp et performances par annonce approuvée ?',
      confirmLabel: 'Générer PDF',
      onConfirm: () => {
        const rowsHtml = data.approvedCampaignActions
          .map(
            (c) => `
            <tr>
              <td><strong>${escapeHtml(c.campaignTitle)}</strong><br/><span style="color:#64748b;font-size:11px">${escapeHtml(c.billingModel)} · ${escapeHtml(c.status)}</span></td>
              <td>${Number(c.clicks)}</td>
              <td>${Number(c.leads)}</td>
              <td>${Number(c.conversions)}</td>
              <td>${escapeHtml(c.ctrEstimatePct)}%</td>
              <td><strong>${escapeHtml(formatMoney(c.earningsGeneratedMinor, c.currency))}</strong></td>
            </tr>`
          )
          .join('');
        exportHtmlToPdf(
          `Rapport Contacts & Actions — ${data.profile.publicName}`,
          `
          <p><strong>Contacts Globaux :</strong> ${Number(data.summary.totalContactsGlobal)} · <strong>Contacts WhatsApp :</strong> ${Number(data.summary.whatsappContactsCount)} (${Number(data.summary.activeWhatsappRatioPct)}%)</p>
          <p><strong>Actions Validées :</strong> ${Number(data.summary.validatedClicks)} clics · ${Number(data.summary.validatedLeads)} contacts · ${Number(data.summary.validatedConversions)} ventes</p>
          <h2>Performance par annonce approuvée</h2>
          <table>
            <thead><tr><th>Annonce</th><th>Clics</th><th>Contacts</th><th>Ventes</th><th>Taux de clics</th><th>Gains générés</th></tr></thead>
            <tbody>${rowsHtml || '<tr><td colspan="6">Aucune annonce approuvée pour le moment.</td></tr>'}</tbody>
          </table>
          `
        );
      },
    });
  };

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
        Chargement de vos contacts & analytiques temps réel...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
        Impossible de charger les données contacts pour le moment.
      </div>
    );
  }

  const maxHourCount = Math.max(1, ...data.peakHoursDistribution.map((h) => h.count));

  return (
    <div className="space-y-4">
      {/* Creative Hero Summary */}
      <div className="bg-gradient-to-br from-slate-900 via-emerald-950 to-slate-900 text-white rounded-3xl p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-[11px] font-bold text-emerald-300">
              <Sparkles className="w-3.5 h-3.5" />
              Statistiques de vos contacts &amp; résultats
            </div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold tracking-tight">
              Vos contacts &amp; réactions sur vos annonces
            </h2>
            <p className="text-xs text-slate-300">
              Visualisez la répartition réelle de vos contacts, leur réactivité par annonce approuvée et l’engagement horaire.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onOpenSyncModal && (
              <button
                type="button"
                onClick={onOpenSyncModal}
                className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Zap className="w-3.5 h-3.5" /> Synchroniser contacts
              </button>
            )}
            <button
              type="button"
              onClick={loadAnalytics}
              className="h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualiser
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5">
          <div className="bg-white/10 border border-white/10 rounded-2xl p-3.5">
            <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-sky-300" /> Contacts Globaux
            </div>
            <div className="font-mono text-xl font-extrabold mt-1">
              {data.summary.totalContactsGlobal.toLocaleString('fr-FR')}
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">{data.channels.length} canal(aux) actif(s)</div>
          </div>

          <div className="bg-emerald-500/15 border border-emerald-400/25 rounded-2xl p-3.5">
            <div className="text-[11px] text-emerald-200 flex items-center gap-1.5">
              <MessageCircle className="w-3.5 h-3.5 text-emerald-300" /> Contacts WhatsApp
            </div>
            <div className="font-mono text-xl font-extrabold text-emerald-300 mt-1">
              {data.summary.whatsappContactsCount.toLocaleString('fr-FR')}
            </div>
            <div className="text-[10px] text-emerald-200/80 mt-0.5">
              {data.summary.activeWhatsappRatioPct}% du réseau global
            </div>
          </div>

          <div className="bg-white/10 border border-white/10 rounded-2xl p-3.5">
            <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
              <MousePointerClick className="w-3.5 h-3.5 text-amber-300" /> Vues &amp; Clics
            </div>
            <div className="font-mono text-xl font-extrabold mt-1">
              {(data.summary.validatedClicks + data.summary.validatedLeads + data.summary.validatedConversions).toLocaleString('fr-FR')}
            </div>
            <div className="text-[10px] text-slate-300 mt-0.5">
              {(data.summary.totalVerifiedViews || data.summary.totalReportedViews || 0).toLocaleString('fr-FR')} vues · {data.summary.validatedLeads} contacts · {data.summary.validatedConversions} ventes
            </div>
          </div>

          <div className="bg-white/10 border border-white/10 rounded-2xl p-3.5">
            <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" /> Annonces Approuvées
            </div>
            <div className="font-mono text-xl font-extrabold mt-1">{data.summary.approvedCampaignsCount}</div>
            <div className="text-[10px] text-rose-300 mt-0.5">{data.summary.rejectedEvents} clic(s) bloqué(s)</div>
          </div>

          <div className="col-span-2 lg:col-span-1 bg-white/10 border border-white/10 rounded-2xl p-3.5">
            <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
              <Award className="w-3.5 h-3.5 text-yellow-300" /> Gains Contacts
            </div>
            <div className="font-mono text-lg font-extrabold text-emerald-300 mt-1">
              {formatMoney(data.summary.totalEarningsMinor, data.summary.currency)}
            </div>
            <div className="text-[10px] text-slate-300 mt-0.5">
              {data.profile.calibratedAt ? `Public vérifié (${data.profile.calibrationClicks} clics)` : 'Public déclaré'}
            </div>
          </div>
        </div>
      </div>

      {/* Interactive 24h Contact Responsiveness Heatmap Bar */}
      <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-emerald-600" />
              Courbe horaire de réactivité de vos contacts (24h)
            </h3>
            <p className="text-[11px] text-slate-500">
              Identifiez les heures exactes où vos contacts ouvrent vos statuts et interagissent avec vos publicités.
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleExportJson}
              className="h-9 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
            >
              <Download className="w-3.5 h-3.5" /> Données
            </button>
            <button
              type="button"
              onClick={handleExportPdf}
              className="h-9 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
            >
              <FileText className="w-3.5 h-3.5" /> PDF
            </button>
          </div>
        </div>

        <div className="grid grid-cols-12 sm:grid-cols-24 gap-1 items-end h-16 pt-2">
          {data.peakHoursDistribution.map((item) => {
            const heightPct = item.count > 0 ? Math.max(18, Math.round((item.count / maxHourCount) * 100)) : 8;
            return (
              <div key={item.hour} className="flex flex-col items-center gap-1 group" title={`${item.hour} : ${item.count} action(s)`}>
                <div className="w-full bg-slate-100 rounded-t-md h-11 flex items-end overflow-hidden">
                  <div
                    className={`w-full rounded-t-md transition-all ${
                      item.count > 0 ? 'bg-emerald-500 group-hover:bg-emerald-600' : 'bg-slate-200'
                    }`}
                    style={{ height: `${heightPct}%` }}
                  />
                </div>
                <span className="text-[9px] font-mono text-slate-400">{item.hour.replace('h', '')}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Creative Visual Split: Global Network vs WhatsApp Contacts + Action Funnel */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <MessageCircle className="w-4 h-4 text-emerald-600" />
              Couverture Contacts WhatsApp vs Global
            </h3>
            <span className="text-xs font-mono font-extrabold text-emerald-700">
              {data.summary.activeWhatsappRatioPct}% WhatsApp
            </span>
          </div>
          <div className="h-3 rounded-full bg-slate-100 overflow-hidden flex">
            <div
              className="h-full bg-emerald-500 transition-all"
              style={{ width: `${Math.max(4, Math.min(100, data.summary.activeWhatsappRatioPct))}%` }}
            />
            <div
              className="h-full bg-sky-400 transition-all"
              style={{ width: `${Math.max(0, 100 - data.summary.activeWhatsappRatioPct)}%` }}
            />
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-800">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500" />
              WhatsApp : {data.summary.whatsappContactsCount.toLocaleString('fr-FR')}
            </span>
            <span className="inline-flex items-center gap-1.5 font-semibold text-sky-800">
              <span className="w-2.5 h-2.5 rounded-full bg-sky-400" />
              Global ({data.channels.length} canaux) : {data.summary.totalContactsGlobal.toLocaleString('fr-FR')}
            </span>
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <TrendingUp className="w-4 h-4 text-sky-600" />
              Actions contacts sur annonces approuvées
            </h3>
            <span className="text-[11px] font-mono font-bold text-slate-500">
              {(data.contactProfiles || []).length} profil(s) actifs
            </span>
          </div>
          <div className="grid grid-cols-4 gap-2 text-center text-xs">
            <div className="bg-slate-50 border border-slate-100 rounded-2xl p-2">
              <div className="text-[10px] text-slate-500">Clics</div>
              <div className="font-mono font-extrabold text-slate-900">{data.summary.validatedClicks}</div>
            </div>
            <div className="bg-sky-50 border border-sky-100 rounded-2xl p-2">
              <div className="text-[10px] text-sky-700">Contacts</div>
              <div className="font-mono font-extrabold text-sky-800">{data.summary.validatedLeads}</div>
            </div>
            <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-2">
              <div className="text-[10px] text-emerald-700">Ventes</div>
              <div className="font-mono font-extrabold text-emerald-800">{data.summary.validatedConversions}</div>
            </div>
            <div className="bg-rose-50 border border-rose-100 rounded-2xl p-2">
              <div className="text-[10px] text-rose-700">Bloqués</div>
              <div className="font-mono font-extrabold text-rose-700">{data.summary.rejectedEvents}</div>
            </div>
          </div>
        </div>
      </div>

      {/* View Switcher + Smart Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 bg-slate-200/70 dark:bg-slate-800/90 dark:border dark:border-slate-700/80 p-1 rounded-2xl w-full sm:w-auto">
          {[
            { id: 'campaigns', label: `Annonces (${data.approvedCampaignActions.length})` },
            { id: 'profiles', label: `Contacts (${(data.contactProfiles || []).length})` },
            { id: 'geography', label: `Pays & WA (${data.contactsByCountry.length})` },
            { id: 'timeline', label: `Flux direct (${data.liveContactActions.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setSubView(t.id as typeof subView);
                setStatusFilter('ALL');
              }}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                subView === t.id
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <SmartFilterBar
        query={searchQuery}
        onQueryChange={setSearchQuery}
        placeholder="Filtrer par contact, annonce approuvée, pays, ville, appareil, indicatif +229, canal..."
        facets={[
          {
            id: 'country',
            label: 'Pays',
            value: countryFilter,
            onChange: setCountryFilter,
            options: countryOptions,
          },
          {
            id: 'status',
            label: subView === 'profiles' ? 'Canal Contact' : 'Statut',
            value: statusFilter,
            onChange: setStatusFilter,
            options:
              subView === 'profiles'
                ? [
                    { value: 'ALL', label: 'Tous contacts (WhatsApp & Global)' },
                    { value: 'WhatsApp', label: 'Contacts WhatsApp' },
                    { value: 'Global', label: 'Contacts Réseau Global' },
                  ]
                : subView === 'timeline'
                ? [
                    { value: 'ALL', label: 'Tous événements' },
                    { value: 'validated', label: 'Validés' },
                    { value: 'rejected', label: 'Clics bloqués' },
                    { value: 'click', label: 'Clics' },
                    { value: 'lead', label: 'Contacts' },
                    { value: 'conversion', label: 'Ventes' },
                  ]
                : [
                    { value: 'ALL', label: 'Tous statuts' },
                    { value: 'accepted', label: 'Acceptée' },
                    { value: 'published_declared', label: 'Publiée' },
                    { value: 'completed', label: 'Terminée' },
                  ],
          },
        ]}
        totalCount={
          subView === 'campaigns'
            ? data.approvedCampaignActions.length
            : subView === 'profiles'
            ? (data.contactProfiles || []).length
            : subView === 'geography'
            ? data.contactsByCountry.length
            : data.liveContactActions.length
        }
        filteredCount={
          subView === 'campaigns'
            ? filteredCampaigns.length
            : subView === 'profiles'
            ? filteredProfiles.length
            : subView === 'geography'
            ? filteredCountries.length
            : filteredTimeline.length
        }
        onReset={() => {
          setSearchQuery('');
          setStatusFilter('ALL');
          setCountryFilter('ALL');
        }}
      />

      {/* SUB-VIEW 1: APPROVED CAMPAIGNS CONTACT ACTIONS */}
      {subView === 'campaigns' && (
        <div className="space-y-3">
          {filteredCampaigns.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
              Aucune annonce approuvée ne correspond à vos critères actuels.
            </div>
          ) : (
            filteredCampaigns.map((camp) => (
              <div key={camp.reservationId} className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-4 shadow-2xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-sm sm:text-base font-extrabold text-slate-900">{camp.campaignTitle}</h4>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 uppercase">
                        {camp.billingModel}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                        {camp.status === 'accepted'
                          ? 'Acceptée'
                          : camp.status === 'published_declared'
                          ? 'Publiée'
                          : camp.status === 'completed'
                          ? 'Terminée'
                          : camp.status === 'proposed'
                          ? 'En attente'
                          : camp.status}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1">
                      Alloué : <span className="font-mono font-bold text-slate-800">{formatMoney(camp.allocatedBudgetMinor, camp.currency)}</span>
                      {' · '}Tarif unitaire : <span className="font-mono">{formatMoney(camp.unitPriceMinor, camp.currency)}</span>
                      {camp.publishedAt ? ` · Publié le ${formatDateTime(camp.publishedAt)}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-[10px] uppercase font-bold text-slate-400">Gains générés</div>
                    <div className="font-mono text-base font-extrabold text-emerald-700">
                      {formatMoney(camp.earningsGeneratedMinor, camp.currency)}
                    </div>
                  </div>
                </div>

                {/* Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                  <div className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100">
                    <div className="text-[10px] text-slate-500">Vues (statut)</div>
                    <div className="font-mono text-base font-extrabold text-slate-900">
                      {((camp.verifiedViews && camp.verifiedViews > 0 ? camp.verifiedViews : camp.reportedViews) || 0).toLocaleString('fr-FR')}
                    </div>
                  </div>
                  <div className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100">
                    <div className="text-[10px] text-slate-500">Clics boutons</div>
                    <div className="font-mono text-base font-extrabold text-slate-900">{camp.clicks}</div>
                  </div>
                  <div className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100">
                    <div className="text-[10px] text-slate-500">Contacts intéressés</div>
                    <div className="font-mono text-base font-extrabold text-sky-700">{camp.leads}</div>
                  </div>
                  <div className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100">
                    <div className="text-[10px] text-slate-500">Ventes</div>
                    <div className="font-mono text-base font-extrabold text-emerald-700">{camp.conversions}</div>
                  </div>
                  <div className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100">
                    <div className="text-[10px] text-slate-500">Taux de clics</div>
                    <div className="font-mono text-base font-extrabold text-slate-900">{camp.ctrEstimatePct}%</div>
                  </div>
                  <div className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100">
                    <div className="text-[10px] text-slate-500">Ventes / Bloqués</div>
                    <div className="font-mono text-sm font-extrabold text-slate-900">
                      {camp.conversionRatePct}% · <span className="text-rose-600">{camp.blockedBots} blq</span>
                    </div>
                  </div>
                </div>

                {/* Contact Segments interacting with this ad */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
                  <div className="bg-emerald-50/50 border border-emerald-100 rounded-2xl p-3">
                    <div className="font-bold text-emerald-950 flex items-center gap-1 mb-1">
                      <Globe className="w-3.5 h-3.5 text-emerald-600" /> Pays & Villes actifs
                    </div>
                    {camp.topCities.length === 0 ? (
                      <div className="text-slate-400">En attente de clics...</div>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {camp.topCities.map((c) => (
                          <span key={c.label} className="px-2 py-0.5 rounded-lg bg-white border border-emerald-200 text-slate-700 font-semibold">
                            {c.label} ({c.count})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-3">
                    <div className="font-bold text-slate-900 flex items-center gap-1 mb-1">
                      <Smartphone className="w-3.5 h-3.5 text-sky-600" /> Appareils & Sources
                    </div>
                    {camp.topDevices.length === 0 ? (
                      <div className="text-slate-400">Aucune donnée appareil</div>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {camp.topDevices.map((d) => (
                          <span key={d.label} className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold">
                            {d.label}: {d.count}
                          </span>
                        ))}
                        {camp.topSources.map((s) => (
                          <span key={s.label} className="px-2 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 font-semibold">
                            {s.label}: {s.count}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                    <div className="bg-amber-50/50 border border-amber-100 rounded-2xl p-3">
                    <div className="font-bold text-amber-950 flex items-center gap-1 mb-1">
                      <TrendingUp className="w-3.5 h-3.5 text-amber-600" /> Heures de pic contacts
                    </div>
                    {camp.peakHours.length === 0 ? (
                      <div className="text-slate-400">Aucune pointe enregistrée</div>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {camp.peakHours.map((h) => (
                          <span key={h.label} className="px-2 py-0.5 rounded-lg bg-white border border-amber-200 text-amber-900 font-mono font-bold">
                            {h.label} ({h.count})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                {/* Expandable per-contact actions on this approved campaign */}
                <div className="pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedCampIds((prev) => ({ ...prev, [camp.reservationId]: !prev[camp.reservationId] }))
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:text-emerald-800"
                  >
                    <Users className="w-3.5 h-3.5" />
                    {expandedCampIds[camp.reservationId]
                      ? 'Masquer le détail des contacts sur cette annonce'
                      : `Voir les contacts ayant agi sur cette annonce (${(camp.contactInteractions || []).length})`}
                    {expandedCampIds[camp.reservationId] ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {expandedCampIds[camp.reservationId] && (
                    <div className="mt-3 space-y-2">
                      {(camp.contactInteractions || []).length === 0 ? (
                        <p className="text-[11px] text-slate-400 py-2">
                          Aucun contact individuel mesuré sur cette annonce pour le moment.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {(camp.contactInteractions || []).map((ci, idx) => (
                            <div
                              key={`${ci.contactKey}_${idx}`}
                              className="border border-slate-200 rounded-2xl p-3 bg-slate-50/70 text-[11px] space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-900">
                                  Contact #{idx + 1} · {ci.city} ({ci.prefix})
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    ci.contactChannel === 'WhatsApp'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-sky-100 text-sky-800'
                                  }`}
                                >
                                  {ci.contactChannel}
                                </span>
                              </div>
                              <div className="text-slate-500">
                                {ci.countryName} · {ci.deviceType} ({ci.osName}) · {ci.connectionType}
                              </div>
                              <div className="flex items-center justify-between pt-1 font-mono">
                                <span className="text-slate-700 font-semibold">
                                  {ci.clicks} clic · {ci.leads} contact · {ci.conversions} vente
                                  {ci.blocked > 0 ? ` · ${ci.blocked} bloqué` : ''}
                                </span>
                                <span className="font-bold text-emerald-700">
                                  +{formatMoney(ci.earningsMinor, camp.currency)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>
            ))
          )}
        </div>
      )}

      {/* SUB-VIEW 1B: INDIVIDUAL CONTACT PROFILES & ACTIONS ON APPROVED ADS */}
      {subView === 'profiles' && (
        <div className="space-y-3">
          {filteredProfiles.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
              Aucun profil contact enregistré pour ce filtre. Dès que vos contacts cliquent sur vos annonces approuvées, leurs fiches détaillées s’affichent ici.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredProfiles.map((cp) => (
                <div
                  key={cp.contactId}
                  className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-3.5 shadow-2xs hover:border-emerald-300 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-mono text-[10px] font-bold">
                          {cp.contactId}
                        </span>
                        <h4 className="text-sm font-extrabold text-slate-900 truncate">{cp.contactLabel}</h4>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            cp.contactChannel === 'WhatsApp'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {cp.contactChannel}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1 flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-emerald-600" />
                          {cp.countryName} ({cp.countryCode}) · {cp.city}
                          {cp.district ? ` · ${cp.district}` : ''}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Smartphone className="w-3 h-3 text-sky-600" />
                          {cp.deviceType} · {cp.osName}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Wifi className="w-3 h-3 text-slate-400" />
                          {cp.connectionType}
                        </span>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="text-[10px] uppercase font-bold text-slate-400">Gains contact</div>
                      <div className="font-mono text-sm font-extrabold text-emerald-700">
                        +{formatMoney(cp.earningsGeneratedMinor, cp.currency)}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-2 text-center text-[11px]">
                    <div className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                      <div className="text-slate-400">Clics</div>
                      <div className="font-mono font-extrabold text-slate-900">{cp.clicks}</div>
                    </div>
                    <div className="bg-sky-50 rounded-xl p-2 border border-sky-100">
                      <div className="text-sky-700">Contacts</div>
                      <div className="font-mono font-extrabold text-sky-800">{cp.leads}</div>
                    </div>
                    <div className="bg-emerald-50 rounded-xl p-2 border border-emerald-100">
                      <div className="text-emerald-700">Ventes</div>
                      <div className="font-mono font-extrabold text-emerald-800">{cp.conversions}</div>
                    </div>
                    <div className="bg-slate-50 rounded-xl p-2 border border-slate-100">
                      <div className="text-slate-400">Annonces</div>
                      <div className="font-mono font-extrabold text-slate-900">{cp.approvedAdsCount}</div>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                    <div className="text-[11px] font-bold text-slate-700">
                      Actions sur vos annonces approuvées :
                    </div>
                    <div className="space-y-1.5 max-h-40 overflow-y-auto">
                      {cp.approvedAdsActions.map((ad) => (
                        <div
                          key={`${cp.contactId}_${ad.campaignId}`}
                          className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 border border-slate-100 rounded-xl px-2.5 py-2"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">{ad.campaignTitle}</div>
                            <div className="text-[10px] text-slate-500">
                              {ad.billingModel} · {ad.clicks} clic · {ad.leads} contact · {ad.conversions} vente ·{' '}
                              {formatDateTime(ad.lastActionAt)}
                            </div>
                          </div>
                          <span className="font-mono font-bold text-emerald-700 shrink-0">
                            +{formatMoney(ad.rewardMinor, cp.currency)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUB-VIEW 2: CONTACTS BY COUNTRY / PREFIX / CONTINENT */}
      {subView === 'geography' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-3">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Globe className="w-4 h-4 text-emerald-600" /> Répartition par Continent
            </h3>
            <div className="space-y-2.5">
              {data.contactsByContinent.map((cont) => (
                <div key={cont.continent} className="border border-slate-100 rounded-2xl p-3 space-y-1.5 bg-slate-50/60">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-900">
                    <span>{cont.continent}</span>
                    <span className="font-mono text-emerald-700">{cont.pct}%</span>
                  </div>
                  <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
                    <div className="h-full bg-emerald-600 rounded-full" style={{ width: `${Math.min(100, cont.pct)}%` }} />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>~{cont.estimatedContacts.toLocaleString('fr-FR')} contacts WhatsApp</span>
                    <span className="font-mono font-semibold text-slate-700">{cont.validatedActions} actions</span>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-3">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-emerald-600" /> Contacts WhatsApp & Engagement par Pays / Indicatif
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 text-left font-bold">Pays & Indicatif</th>
                    <th className="py-2.5 px-3 text-right font-bold">Part</th>
                    <th className="py-2.5 px-3 text-right font-bold">Contacts WA</th>
                    <th className="py-2.5 px-3 text-right font-bold">Clics / Contacts / Ventes</th>
                    <th className="py-2.5 px-3 text-right font-bold">Engagement</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredCountries.map((c) => (
                    <tr key={c.countryCode} className="hover:bg-slate-50">
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">
                          {c.countryName} <span className="font-mono text-emerald-700">{c.prefix}</span>
                        </div>
                        <div className="text-[10px] text-slate-400">{c.continent}</div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-slate-800">{c.pct}%</td>
                      <td className="py-2.5 px-3 text-right font-mono font-extrabold text-emerald-700">
                        {c.estimatedContacts.toLocaleString('fr-FR')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                        {c.measuredClicks} / {c.validatedLeads} / {c.validatedConversions}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-sky-700">{c.engagementRatePct}%</td>
                    </tr>
                  ))}
                  {filteredCountries.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-slate-400">
                        Aucun pays ne correspond à votre filtre.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* SUB-VIEW 3: LIVE CONTACT ACTIONS FEED */}
      {subView === 'timeline' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-3">
          <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
            <Activity className="w-4 h-4 text-emerald-600" /> Journal en temps réel des actions de vos contacts
          </h3>
          {filteredTimeline.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              Aucune action contact enregistrée pour ce filtre.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredTimeline.map((ev) => (
                <div key={ev.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span
                      className={`mt-0.5 w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                        ev.status === 'validated' ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                      }`}
                    >
                      {ev.status === 'validated' ? <CheckCircle2 className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
                    </span>
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">
                        {(ev.eventType === 'click'
                          ? 'CLIC'
                          : ev.eventType === 'lead'
                          ? 'CONTACT'
                          : ev.eventType === 'conversion'
                          ? 'VENTE'
                          : ev.eventType.toUpperCase())}{' '}
                        · {ev.campaignTitle}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {ev.countryName} ({ev.countryCode}) · {ev.city}
                        {ev.district ? ` · ${ev.district}` : ''} · {ev.deviceType} ({ev.osName} / {ev.connectionType}) ·{' '}
                        {ev.trafficSource}
                      </div>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {ev.status === 'validated' ? (
                      <div className="font-mono font-bold text-emerald-700">
                        +{formatMoney(ev.rewardMinor, ev.currency)}
                      </div>
                    ) : (
                      <div className="text-[10px] font-bold text-rose-600">
                        Bloqué ({ev.rejectionReason || 'sécurité'})
                      </div>
                    )}
                    <div className="text-[10px] font-mono text-slate-400">{formatDateTime(ev.createdAt)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <ConfirmModal {...confirmModal} onClose={() => setConfirmModal((c) => ({ ...c, isOpen: false }))} />
    </div>
  );
}
