import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Download,
  Eye,
  FileText,
  Globe,
  Layers,
  MapPin,
  MousePointerClick,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  TrendingUp,
  Users,
  Wifi,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime } from '../lib/formatters.ts';
import { escapeHtml, exportHtmlToPdf } from '../lib/pdfExport.ts';
import { ConfirmModal, type ConfirmModalState } from './ConfirmModal.tsx';
import { SmartFilterBar, matchesSmartQuery } from './SmartFilterBar.tsx';
import type { WorldTrafficEvent } from './WorldTrafficMap.tsx';

export interface AgencySpectatorClientBreakdown {
  id: string;
  name: string;
  companyName: string | null;
  countryCode: string;
  city: string | null;
  currency: string;
  campaignsCount: number;
  totalSpectators: number;
  totalEvents: number;
  impressions: number;
  clicks: number;
  leads: number;
  conversions: number;
  blockedEvents: number;
  reportedViews: number;
  verifiedViews: number;
  topCities: Array<{ label: string; count: number }>;
  topDistricts: Array<{ label: string; count: number }>;
  topDevices: Array<{ label: string; count: number }>;
  topSources: Array<{ label: string; count: number }>;
  lastSeenAt: string | null;
}

export interface AgencySpectatorProfile {
  spectatorId: string;
  subscriberRef: string;
  ipHash: string | null;
  contactChannel: 'WhatsApp' | 'Global';
  countryCode: string;
  countryName: string;
  prefix: string;
  region: string | null;
  city: string;
  district: string | null;
  lat: number;
  lng: number;
  deviceType: string;
  osName: string;
  browserName: string;
  connectionType: string;
  ispOrAsn: string | null;
  browserTimezone: string | null;
  browserLocale: string | null;
  latencyMs: number | null;
  webrtcLeak: boolean;
  trafficSource: string;
  totalActions: number;
  impressions: number;
  clicks: number;
  leads: number;
  conversions: number;
  blocked: number;
  firstActionAt: string;
  lastActionAt: string;
  clientsCount: number;
  campaignsCount: number;
  publishers: string[];
  clientsActions: Array<{
    clientId: string;
    clientName: string;
    campaignId: string;
    campaignTitle: string;
    billingModel: string;
    channelType: string;
    publisherName: string | null;
    impressions: number;
    clicks: number;
    leads: number;
    conversions: number;
    blocked: number;
    lastActionAt: string;
  }>;
}

export interface AgencySpectatorFeedEvent {
  id: string;
  subscriberRef: string;
  ipHash: string | null;
  clientId: string;
  clientName: string;
  campaignId: string;
  campaignTitle: string;
  publisherId: string | null;
  publisherName: string | null;
  eventType: string;
  status: string;
  rejectionReason: string | null;
  isBotFlagged: boolean;
  continent: string;
  countryCode: string;
  countryName: string;
  prefix: string;
  region: string | null;
  city: string;
  district: string | null;
  lat: number;
  lng: number;
  deviceType: string;
  osName: string;
  browserName: string;
  connectionType: string;
  ispOrAsn: string | null;
  latencyMs: number | null;
  webrtcLeak: boolean;
  browserTimezone: string | null;
  browserLocale: string | null;
  trafficSource: string;
  referrerHost: string | null;
  createdAt: string;
}

export interface AgencySpectatorsPayload {
  generatedAt: string;
  summary: {
    clientsCount: number;
    campaignsCount: number;
    totalSpectators: number;
    totalEvents: number;
    validatedImpressions: number;
    validatedClicks: number;
    validatedLeads: number;
    validatedConversions: number;
    blockedEvents: number;
    reportedViews: number;
    verifiedViews: number;
    uniqueCountries: number;
    uniqueCities: number;
  };
  clientsBreakdown: AgencySpectatorClientBreakdown[];
  campaignsBreakdown: Array<{
    campaignId: string;
    campaignTitle: string;
    clientId: string;
    clientName: string;
    billingModel: string;
    channelType: string;
    countryCode: string;
    status: string;
    impressions: number;
    clicks: number;
    leads: number;
    conversions: number;
    blockedEvents: number;
    reportedViews: number;
    verifiedViews: number;
    spectatorsCount: number;
    topCities: Array<{ label: string; count: number }>;
    topDistricts: Array<{ label: string; count: number }>;
    topDevices: Array<{ label: string; count: number }>;
    topSources: Array<{ label: string; count: number }>;
    peakHours: Array<{ label: string; count: number }>;
    spectatorInteractions: Array<{
      spectatorKey: string;
      subscriberRef: string;
      contactChannel: 'WhatsApp' | 'Global';
      countryCode: string;
      countryName: string;
      prefix: string;
      city: string;
      district: string | null;
      deviceType: string;
      osName: string;
      browserName: string;
      connectionType: string;
      ispOrAsn: string | null;
      trafficSource: string;
      publisherName: string | null;
      impressions: number;
      clicks: number;
      leads: number;
      conversions: number;
      blocked: number;
      lastActionAt: string;
    }>;
  }>;
  spectatorProfiles: AgencySpectatorProfile[];
  contactsByCountry: Array<{
    countryCode: string;
    countryName: string;
    continent: string;
    prefix: string;
    pct: number;
    uniqueSpectators: number;
    validatedImpressions: number;
    measuredClicks: number;
    validatedLeads: number;
    validatedConversions: number;
    blockedEvents: number;
  }>;
  contactsByContinent: Array<{
    continent: string;
    pct: number;
    uniqueSpectators: number;
    validatedActions: number;
  }>;
  peakHoursDistribution: Array<{ hour: string; count: number }>;
  liveSpectatorFeed: AgencySpectatorFeedEvent[];
  filterOptions: {
    clients: Array<{ id: string; name: string; companyName: string | null }>;
    campaigns: Array<{ id: string; title: string; clientId: string | null; clientName: string | null }>;
    publishers: Array<{ id: string; publicName: string; eventsCount: number }>;
    countries: Array<{ countryCode: string; countryName: string; prefix: string }>;
  };
}

const EVENT_TYPE_LABELS: Record<string, string> = {
  impression: 'VUE',
  click: 'CLIC',
  lead: 'CONTACT',
  conversion: 'VENTE',
};

export function AgencySpectatorsPanel({
  selectedClientId = 'ALL',
  onSelectClientId,
  onInspectMap,
  liveIncomingEvent,
}: {
  selectedClientId?: string;
  onSelectClientId?: (clientId: string) => void;
  onInspectMap?: (opts: { clientId?: string; campaignId?: string }) => void;
  liveIncomingEvent?: WorldTrafficEvent | null;
}) {
  const [data, setData] = useState<AgencySpectatorsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [subView, setSubView] = useState<'clients' | 'spectators' | 'campaigns' | 'geography' | 'timeline'>('clients');
  const [clientFilter, setClientFilter] = useState<string>(selectedClientId || 'ALL');
  const [campaignFilter, setCampaignFilter] = useState<string>('ALL');
  const [publisherFilter, setPublisherFilter] = useState<string>('ALL');
  const [countryFilter, setCountryFilter] = useState<string>('ALL');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [windowMinutes, setWindowMinutes] = useState<number>(0);
  const [searchQuery, setSearchQuery] = useState('');
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [expandedCampIds, setExpandedCampIds] = useState<Record<string, boolean>>({});
  const [selectedSpectatorId, setSelectedSpectatorId] = useState<string | null>(null);
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  useEffect(() => {
    setClientFilter(selectedClientId || 'ALL');
  }, [selectedClientId]);

  const loadAnalytics = useCallback(() => {
    setLoading(true);
    const qs = new URLSearchParams();
    if (clientFilter && clientFilter !== 'ALL') qs.set('clientId', clientFilter);
    if (campaignFilter && campaignFilter !== 'ALL') qs.set('campaignId', campaignFilter);
    if (publisherFilter && publisherFilter !== 'ALL') qs.set('publisherId', publisherFilter);
    if (countryFilter && countryFilter !== 'ALL') qs.set('countryCode', countryFilter);
    if (statusFilter === 'validated' || statusFilter === 'rejected') qs.set('status', statusFilter);
    if (windowMinutes > 0) qs.set('windowMinutes', String(windowMinutes));

    apiRequest<AgencySpectatorsPayload>(`/api/v1/agency/spectators-analytics?${qs.toString()}`)
      .then(setData)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [clientFilter, campaignFilter, publisherFilter, countryFilter, statusFilter, windowMinutes]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  useEffect(() => {
    if (!autoRefresh) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        loadAnalytics();
      }
    };
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      loadAnalytics();
    }, 30000);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [autoRefresh, loadAnalytics]);

  // Instant merge when WebSocket pushes a live tracking event matching filters
  useEffect(() => {
    if (!liveIncomingEvent) return;
    if (clientFilter !== 'ALL' && liveIncomingEvent.clientId !== clientFilter) return;
    if (campaignFilter !== 'ALL' && liveIncomingEvent.campaignId !== campaignFilter) return;
    if (publisherFilter !== 'ALL' && liveIncomingEvent.publisherId !== publisherFilter) return;
    if (countryFilter !== 'ALL' && (liveIncomingEvent.countryCode || '').toUpperCase() !== countryFilter.toUpperCase()) return;

    setData((prev) => {
      if (!prev) return prev;
      if (prev.liveSpectatorFeed.some((e) => e.id === liveIncomingEvent.id)) return prev;
      const isValid = liveIncomingEvent.status === 'validated';
      const et = liveIncomingEvent.eventType;
      const newFeedEvent: AgencySpectatorFeedEvent = {
        id: liveIncomingEvent.id,
        subscriberRef: liveIncomingEvent.subscriberRef || 'SUB-LIVE',
        ipHash: liveIncomingEvent.ipHash || null,
        clientId: liveIncomingEvent.clientId || 'DIRECT',
        clientName: liveIncomingEvent.clientName || 'Client Agence',
        campaignId: liveIncomingEvent.campaignId,
        campaignTitle: liveIncomingEvent.campaignTitle,
        publisherId: liveIncomingEvent.publisherId || null,
        publisherName: liveIncomingEvent.publisherName || null,
        eventType: et,
        status: liveIncomingEvent.status,
        rejectionReason: liveIncomingEvent.rejectionReason,
        isBotFlagged: Boolean(liveIncomingEvent.isBotFlagged),
        continent: liveIncomingEvent.continent,
        countryCode: liveIncomingEvent.countryCode,
        countryName: liveIncomingEvent.countryName,
        prefix: '',
        region: liveIncomingEvent.region,
        city: liveIncomingEvent.city || '-',
        district: liveIncomingEvent.district,
        lat: liveIncomingEvent.lat,
        lng: liveIncomingEvent.lng,
        deviceType: liveIncomingEvent.deviceType,
        osName: liveIncomingEvent.osName,
        browserName: liveIncomingEvent.browserName,
        connectionType: liveIncomingEvent.connectionType,
        ispOrAsn: liveIncomingEvent.ispOrAsn || null,
        latencyMs: liveIncomingEvent.latencyMs ?? null,
        webrtcLeak: Boolean(liveIncomingEvent.webrtcLeak),
        browserTimezone: liveIncomingEvent.browserTimezone || null,
        browserLocale: liveIncomingEvent.browserLocale || null,
        trafficSource: liveIncomingEvent.trafficSource,
        referrerHost: liveIncomingEvent.referrerHost,
        createdAt: liveIncomingEvent.createdAt,
      };
      return {
        ...prev,
        summary: {
          ...prev.summary,
          totalEvents: prev.summary.totalEvents + 1,
          validatedImpressions: prev.summary.validatedImpressions + (isValid && et === 'impression' ? 1 : 0),
          validatedClicks: prev.summary.validatedClicks + (isValid && et === 'click' ? 1 : 0),
          validatedLeads: prev.summary.validatedLeads + (isValid && et === 'lead' ? 1 : 0),
          validatedConversions: prev.summary.validatedConversions + (isValid && et === 'conversion' ? 1 : 0),
          blockedEvents: prev.summary.blockedEvents + (!isValid ? 1 : 0),
        },
        liveSpectatorFeed: [newFeedEvent, ...prev.liveSpectatorFeed].slice(0, 300),
      };
    });
  }, [liveIncomingEvent, clientFilter, campaignFilter, publisherFilter, countryFilter]);

  const handleClientChange = (nextClient: string) => {
    setClientFilter(nextClient);
    setCampaignFilter('ALL');
    onSelectClientId?.(nextClient);
  };

  const filteredClients = useMemo(() => {
    if (!data) return [];
    return data.clientsBreakdown.filter((cl) =>
      matchesSmartQuery(
        searchQuery,
        cl.name,
        cl.companyName,
        cl.countryCode,
        cl.city,
        ...cl.topCities.map((t) => t.label),
        ...cl.topDistricts.map((t) => t.label),
        ...cl.topDevices.map((t) => t.label)
      )
    );
  }, [data, searchQuery]);

  const filteredSpectators = useMemo(() => {
    if (!data) return [];
    return data.spectatorProfiles.filter((sp) => {
      if (statusFilter === 'WhatsApp' && sp.contactChannel !== 'WhatsApp') return false;
      if (statusFilter === 'Global' && sp.contactChannel !== 'Global') return false;
      if (statusFilter === 'validated' && sp.totalActions === 0) return false;
      if (statusFilter === 'rejected' && sp.blocked === 0) return false;
      return matchesSmartQuery(
        searchQuery,
        sp.spectatorId,
        sp.subscriberRef,
        sp.ipHash,
        sp.countryName,
        sp.countryCode,
        sp.prefix,
        sp.city,
        sp.district,
        sp.deviceType,
        sp.osName,
        sp.browserName,
        sp.connectionType,
        sp.ispOrAsn,
        sp.trafficSource,
        ...sp.publishers,
        ...sp.clientsActions.map((a) => `${a.clientName} ${a.campaignTitle} ${a.publisherName || ''}`)
      );
    });
  }, [data, searchQuery, statusFilter]);

  const filteredCampaigns = useMemo(() => {
    if (!data) return [];
    return data.campaignsBreakdown.filter((camp) =>
      matchesSmartQuery(
        searchQuery,
        camp.campaignTitle,
        camp.clientName,
        camp.billingModel,
        camp.channelType,
        camp.countryCode,
        camp.status,
        ...camp.topCities.map((t) => t.label),
        ...camp.topDistricts.map((t) => t.label)
      )
    );
  }, [data, searchQuery]);

  const filteredCountries = useMemo(() => {
    if (!data) return [];
    return data.contactsByCountry.filter((c) =>
      matchesSmartQuery(searchQuery, c.countryName, c.countryCode, c.continent, c.prefix)
    );
  }, [data, searchQuery]);

  const filteredTimeline = useMemo(() => {
    if (!data) return [];
    return data.liveSpectatorFeed.filter((ev) => {
      if (statusFilter === 'click' || statusFilter === 'lead' || statusFilter === 'conversion' || statusFilter === 'impression') {
        if (ev.eventType !== statusFilter) return false;
      }
      return matchesSmartQuery(
        searchQuery,
        ev.subscriberRef,
        ev.ipHash,
        ev.clientName,
        ev.campaignTitle,
        ev.publisherName,
        ev.countryName,
        ev.countryCode,
        ev.city,
        ev.district,
        ev.deviceType,
        ev.osName,
        ev.browserName,
        ev.connectionType,
        ev.ispOrAsn,
        ev.trafficSource,
        ev.rejectionReason
      );
    });
  }, [data, searchQuery, statusFilter]);

  const activeClientLabel =
    clientFilter === 'ALL'
      ? 'Tous les clients'
      : data?.filterOptions.clients.find((c) => c.id === clientFilter)?.name || 'Client sélectionné';

  const handleExportJson = () => {
    if (!data) return;
    setConfirmModal({
      isOpen: true,
      title: 'Télécharger télémétrie spectateurs Agence (JSON)',
      message: `Exporter les données détaillées par client et par spectateur (${activeClientLabel}) ?`,
      confirmLabel: 'Télécharger JSON',
      onConfirm: () => {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `whatsads-agence-spectateurs-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
      },
    });
  };

  const handleExportPdf = () => {
    if (!data) return;
    setConfirmModal({
      isOpen: true,
      title: 'Exporter rapport Spectateurs Agence (PDF)',
      message: `Générer le bilan détaillé des clients, spectateurs uniques et contrôles anti-fraude (${activeClientLabel}) ?`,
      confirmLabel: 'Générer PDF',
      onConfirm: () => {
        const clientRowsHtml = data.clientsBreakdown
          .map(
            (cl) => `
            <tr>
              <td><strong>${escapeHtml(cl.name)}</strong>${cl.companyName ? ` (${escapeHtml(cl.companyName)})` : ''}<br/><span style="color:#64748b;font-size:11px">${escapeHtml(cl.countryCode)}${cl.city ? ` · ${escapeHtml(cl.city)}` : ''}</span></td>
              <td>${Number(cl.campaignsCount)}</td>
              <td><strong>${Number(cl.totalSpectators)}</strong></td>
              <td>${(cl.verifiedViews || cl.reportedViews || cl.impressions).toLocaleString('fr-FR')}</td>
              <td>${Number(cl.clicks)}</td>
              <td>${Number(cl.leads)}</td>
              <td>${Number(cl.conversions)}</td>
              <td style="color:#be123c">${Number(cl.blockedEvents)}</td>
            </tr>`
          )
          .join('');
        exportHtmlToPdf(
          `Tracking Spectateurs Agence — ${activeClientLabel}`,
          `
          <p><strong>Périmètre :</strong> ${escapeHtml(activeClientLabel)} · <strong>Spectateurs uniques :</strong> ${Number(data.summary.totalSpectators)} · <strong>Événements tracés :</strong> ${Number(data.summary.totalEvents)}</p>
          <p><strong>Validés :</strong> ${Number(data.summary.validatedImpressions)} vues · ${Number(data.summary.validatedClicks)} clics · ${Number(data.summary.validatedLeads)} contacts · ${Number(data.summary.validatedConversions)} ventes · <strong style="color:#be123c">Bloqués (0 F) :</strong> ${Number(data.summary.blockedEvents)}</p>
          <h2>Répartition par Client</h2>
          <table>
            <thead><tr><th>Client</th><th>Campagnes</th><th>Spectateurs</th><th>Vues</th><th>Clics</th><th>Contacts</th><th>Ventes</th><th>Bloqués</th></tr></thead>
            <tbody>${clientRowsHtml || '<tr><td colspan="8">Aucun client pour ce filtre.</td></tr>'}</tbody>
          </table>
          `
        );
      },
    });
  };

  if (loading && !data) {
    return (
      <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
        Chargement de la télémétrie spectateurs par client en temps réel...
      </div>
    );
  }

  if (!data) {
    return (
      <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
        Impossible de charger les statistiques spectateurs pour le moment.
      </div>
    );
  }

  const maxHourCount = Math.max(1, ...data.peakHoursDistribution.map((h) => h.count));
  const selectedSpectator =
    data.spectatorProfiles.find((s) => s.spectatorId === selectedSpectatorId) || null;
  const selectedEvent =
    data.liveSpectatorFeed.find((e) => e.id === selectedEventId) || null;

  return (
    <div className="space-y-4">
      {/* Executive Agency Telemetry Hero */}
      <div className="bg-gradient-to-br from-slate-900 via-emerald-950 to-slate-900 text-white rounded-3xl p-5 sm:p-6 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-[11px] font-bold text-emerald-300">
              <Sparkles className="w-3.5 h-3.5" />
              Suivi Spectateurs &amp; Télémétrie Temps Réel · Par Client
            </div>
            <h2 className="font-display text-lg sm:text-xl font-extrabold tracking-tight">
              Chaque spectateur de chaque client, tracé seconde par seconde
            </h2>
            <p className="text-xs text-slate-300 max-w-3xl">
              Inspectez exactement qui regarde, clique ou tente une fraude sur les campagnes de chaque client (pays, ville, quartier, appareil, FAI/ASN, latence, créateur source et motif de blocage à 0 F).
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onInspectMap && (
              <button
                type="button"
                onClick={() =>
                  onInspectMap({
                    clientId: clientFilter !== 'ALL' ? clientFilter : undefined,
                    campaignId: campaignFilter !== 'ALL' ? campaignFilter : undefined,
                  })
                }
                className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Globe className="w-3.5 h-3.5" /> Ouvrir Carte HD
              </button>
            )}
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`h-9 px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border ${
                autoRefresh
                  ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                  : 'bg-white/10 border-white/15 text-slate-300'
              }`}
            >
              <Radio className={`w-3.5 h-3.5 ${autoRefresh ? 'animate-pulse text-emerald-300' : ''}`} />
              {autoRefresh ? 'Direct 15s' : 'Pause'}
            </button>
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
              <Briefcase className="w-3.5 h-3.5 text-sky-300" /> Clients &amp; Campagnes
            </div>
            <div className="font-mono text-xl font-extrabold mt-1">
              {data.summary.clientsCount} <span className="text-xs font-normal text-slate-300">clients</span>
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">{data.summary.campaignsCount} campagne(s) suivie(s)</div>
          </div>

          <div className="bg-emerald-500/15 border border-emerald-400/25 rounded-2xl p-3.5">
            <div className="text-[11px] text-emerald-200 flex items-center gap-1.5">
              <Users className="w-3.5 h-3.5 text-emerald-300" /> Spectateurs Uniques
            </div>
            <div className="font-mono text-xl font-extrabold text-emerald-300 mt-1">
              {data.summary.totalSpectators.toLocaleString('fr-FR')}
            </div>
            <div className="text-[10px] text-emerald-200/80 mt-0.5">
              {data.summary.totalEvents.toLocaleString('fr-FR')} événement(s) tracé(s)
            </div>
          </div>

          <div className="bg-white/10 border border-white/10 rounded-2xl p-3.5">
            <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-sky-300" /> Vues &amp; Clics Validés
            </div>
            <div className="font-mono text-xl font-extrabold mt-1">
              {(data.summary.verifiedViews || data.summary.reportedViews || data.summary.validatedImpressions).toLocaleString('fr-FR')}
              <span className="text-xs font-semibold text-amber-300 ml-1.5">
                · {data.summary.validatedClicks} clics
              </span>
            </div>
            <div className="text-[10px] text-slate-300 mt-0.5">
              {data.summary.validatedLeads} contacts · {data.summary.validatedConversions} ventes
            </div>
          </div>

          <div className="bg-white/10 border border-white/10 rounded-2xl p-3.5">
            <div className="text-[11px] text-slate-300 flex items-center gap-1.5">
              <MapPin className="w-3.5 h-3.5 text-amber-300" /> Couverture Géo
            </div>
            <div className="font-mono text-xl font-extrabold mt-1">
              {data.summary.uniqueCountries} <span className="text-xs font-normal text-slate-300">pays</span>
            </div>
            <div className="text-[10px] text-slate-300 mt-0.5">{data.summary.uniqueCities} ville(s) détectée(s)</div>
          </div>

          <div className="col-span-2 lg:col-span-1 bg-rose-500/15 border border-rose-400/25 rounded-2xl p-3.5">
            <div className="text-[11px] text-rose-200 flex items-center gap-1.5">
              <ShieldAlert className="w-3.5 h-3.5 text-rose-300" /> Fraudes Bloquées
            </div>
            <div className="font-mono text-xl font-extrabold text-rose-300 mt-1">
              {data.summary.blockedEvents.toLocaleString('fr-FR')}
            </div>
            <div className="text-[10px] text-rose-200/80 mt-0.5">Facturées 0 F aux clients</div>
          </div>
        </div>
      </div>

      {/* Multi-Facet Agency Selectors */}
      <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-3">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
          <select
            value={clientFilter}
            onChange={(e) => handleClientChange(e.target.value)}
            aria-label="Filtrer par client agence"
            className="h-10 rounded-xl border border-emerald-300 bg-emerald-50/70 px-3 font-bold text-emerald-950"
          >
            <option value="ALL">Tous mes clients ({data.filterOptions.clients.length})</option>
            <option value="DIRECT">Compte propre Agence</option>
            {data.filterOptions.clients.map((cl) => (
              <option key={cl.id} value={cl.id}>
                {cl.name} {cl.companyName ? `(${cl.companyName})` : ''}
              </option>
            ))}
          </select>

          <select
            value={campaignFilter}
            onChange={(e) => setCampaignFilter(e.target.value)}
            aria-label="Filtrer par campagne client"
            className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 font-semibold text-slate-800"
          >
            <option value="ALL">Toutes les campagnes ({data.filterOptions.campaigns.length})</option>
            {data.filterOptions.campaigns
              .filter((c) => clientFilter === 'ALL' || c.clientId === clientFilter)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
          </select>

          <select
            value={publisherFilter}
            onChange={(e) => setPublisherFilter(e.target.value)}
            aria-label="Filtrer par éditeur"
            className="h-10 rounded-xl border border-sky-200 bg-sky-50/60 px-3 font-semibold text-sky-950"
          >
            <option value="ALL">Tous les créateurs ({data.filterOptions.publishers.length})</option>
            {data.filterOptions.publishers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.publicName} ({p.eventsCount} év.)
              </option>
            ))}
          </select>

          <select
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            aria-label="Filtrer par pays"
            className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 font-semibold text-slate-800"
          >
            <option value="ALL">Tous pays ({data.filterOptions.countries.length})</option>
            {data.filterOptions.countries.map((c) => (
              <option key={c.countryCode} value={c.countryCode}>
                {c.countryName} ({c.prefix})
              </option>
            ))}
          </select>

          <select
            value={windowMinutes}
            onChange={(e) => setWindowMinutes(Number(e.target.value))}
            aria-label="Période d'analyse"
            className="h-10 rounded-xl border border-slate-200 bg-slate-50 px-3 font-semibold text-slate-800 col-span-2 lg:col-span-1"
          >
            <option value={0}>Historique complet</option>
            <option value={15}>15 dernières minutes</option>
            <option value={60}>Dernière heure</option>
            <option value={1440}>Dernières 24 heures</option>
            <option value={10080}>7 derniers jours</option>
            <option value={43200}>30 derniers jours</option>
          </select>
        </div>

        {/* 24h Peak Hours Bar + Exports */}
        <div className="pt-2 border-t border-slate-100 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-emerald-600" />
              Courbe horaire de réactivité des spectateurs (24h · {activeClientLabel})
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleExportJson}
                className="h-8 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" /> JSON
              </button>
              <button
                type="button"
                onClick={handleExportPdf}
                className="h-8 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1"
              >
                <FileText className="w-3.5 h-3.5" /> PDF
              </button>
            </div>
          </div>

          <div className="grid grid-cols-12 sm:grid-cols-24 gap-1 items-end h-14 pt-1">
            {data.peakHoursDistribution.map((item) => {
              const heightPct = item.count > 0 ? Math.max(18, Math.round((item.count / maxHourCount) * 100)) : 8;
              return (
                <div key={item.hour} className="flex flex-col items-center gap-0.5 group" title={`${item.hour} : ${item.count} interaction(s)`}>
                  <div className="w-full bg-slate-100 rounded-t-md h-9 flex items-end overflow-hidden">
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
      </div>

      {/* Subview Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1 bg-slate-200/70 p-1 rounded-2xl w-full sm:w-auto">
          {[
            { id: 'clients', label: `Par Client (${data.clientsBreakdown.length})` },
            { id: 'spectators', label: `Fiches Spectateurs (${data.spectatorProfiles.length})` },
            { id: 'campaigns', label: `Campagnes (${data.campaignsBreakdown.length})` },
            { id: 'geography', label: `Pays & Indicatifs (${data.contactsByCountry.length})` },
            { id: 'timeline', label: `Flux Direct (${data.liveSpectatorFeed.length})` },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setSubView(t.id as typeof subView);
                setStatusFilter('ALL');
              }}
              className={`px-3 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap ${
                subView === t.id ? 'bg-white text-slate-900 shadow-xs' : 'text-slate-600 hover:text-slate-900'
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
        placeholder="Rechercher spectateur SUB-..., client, quartier, ville, FAI/ASN, éditeur, campagne, appareil..."
        facets={[
          {
            id: 'status',
            label: subView === 'spectators' ? 'Canal / État' : 'Statut',
            value: statusFilter,
            onChange: setStatusFilter,
            options:
              subView === 'spectators'
                ? [
                    { value: 'ALL', label: 'Tous spectateurs' },
                    { value: 'WhatsApp', label: 'Audience WhatsApp' },
                    { value: 'Global', label: 'Audience Réseau Global' },
                    { value: 'validated', label: 'Avec actions validées' },
                    { value: 'rejected', label: 'Avec tentatives bloquées' },
                  ]
                : [
                    { value: 'ALL', label: 'Tous événements' },
                    { value: 'validated', label: 'Validés uniquement' },
                    { value: 'rejected', label: 'Bloqués / Anti-fraude' },
                    { value: 'impression', label: 'Vues' },
                    { value: 'click', label: 'Clics' },
                    { value: 'lead', label: 'Contacts' },
                    { value: 'conversion', label: 'Ventes' },
                  ],
          },
        ]}
        totalCount={
          subView === 'clients'
            ? data.clientsBreakdown.length
            : subView === 'spectators'
            ? data.spectatorProfiles.length
            : subView === 'campaigns'
            ? data.campaignsBreakdown.length
            : subView === 'geography'
            ? data.contactsByCountry.length
            : data.liveSpectatorFeed.length
        }
        filteredCount={
          subView === 'clients'
            ? filteredClients.length
            : subView === 'spectators'
            ? filteredSpectators.length
            : subView === 'campaigns'
            ? filteredCampaigns.length
            : subView === 'geography'
            ? filteredCountries.length
            : filteredTimeline.length
        }
        onReset={() => {
          setSearchQuery('');
          setStatusFilter('ALL');
          setCountryFilter('ALL');
          setPublisherFilter('ALL');
          setCampaignFilter('ALL');
          handleClientChange('ALL');
        }}
      />

      {/* SUBVIEW 1: CLIENTS BREAKDOWN */}
      {subView === 'clients' && (
        <div className="space-y-3">
          {filteredClients.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
              Aucun client ne correspond à ces filtres.
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {filteredClients.map((cl) => (
                <div
                  key={cl.id}
                  className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-3.5 shadow-2xs hover:border-emerald-300 transition-colors"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="text-sm sm:text-base font-extrabold text-slate-900 truncate">{cl.name}</h4>
                        {cl.companyName && (
                          <span className="text-xs text-slate-500 truncate">({cl.companyName})</span>
                        )}
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800">
                          {cl.countryCode}
                          {cl.city ? ` · ${cl.city}` : ''}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {cl.campaignsCount} campagne(s) · {cl.totalEvents} événement(s) mesuré(s)
                        {cl.lastSeenAt ? ` · Dernière activité ${formatDateTime(cl.lastSeenAt)}` : ''}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          handleClientChange(cl.id);
                          setSubView('spectators');
                        }}
                        className="h-8 px-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Users className="w-3 h-3" /> Spectateurs ({cl.totalSpectators})
                      </button>
                      {onInspectMap && (
                        <button
                          type="button"
                          onClick={() => onInspectMap({ clientId: cl.id })}
                          className="h-8 px-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-[11px] font-bold inline-flex items-center gap-1"
                        >
                          <Globe className="w-3 h-3" /> Carte
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 text-center text-xs">
                    <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-2">
                      <div className="text-[10px] text-emerald-700">Spectateurs</div>
                      <div className="font-mono font-extrabold text-emerald-900">{cl.totalSpectators}</div>
                    </div>
                    <div className="bg-slate-50 border border-slate-100 rounded-2xl p-2">
                      <div className="text-[10px] text-slate-500">Vues</div>
                      <div className="font-mono font-extrabold text-slate-900">
                        {(cl.verifiedViews || cl.reportedViews || cl.impressions).toLocaleString('fr-FR')}
                      </div>
                    </div>
                    <div className="bg-slate-50 border border-slate-100 rounded-2xl p-2">
                      <div className="text-[10px] text-slate-500">Clics</div>
                      <div className="font-mono font-extrabold text-slate-900">{cl.clicks}</div>
                    </div>
                    <div className="bg-sky-50 border border-sky-100 rounded-2xl p-2">
                      <div className="text-[10px] text-sky-700">Contacts</div>
                      <div className="font-mono font-extrabold text-sky-800">{cl.leads}</div>
                    </div>
                    <div className="bg-emerald-50 border border-emerald-100 rounded-2xl p-2">
                      <div className="text-[10px] text-emerald-700">Ventes</div>
                      <div className="font-mono font-extrabold text-emerald-800">{cl.conversions}</div>
                    </div>
                    <div className="bg-rose-50 border border-rose-100 rounded-2xl p-2">
                      <div className="text-[10px] text-rose-700">Bloqués</div>
                      <div className="font-mono font-extrabold text-rose-700">{cl.blockedEvents}</div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                    <div className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100">
                      <div className="font-bold text-slate-700 mb-1 flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-emerald-600" /> Villes &amp; Quartiers actifs
                      </div>
                      {cl.topCities.length === 0 && cl.topDistricts.length === 0 ? (
                        <div className="text-slate-400">En attente de trafic...</div>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {cl.topCities.map((c) => (
                            <span key={c.label} className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold">
                              {c.label} ({c.count})
                            </span>
                          ))}
                          {cl.topDistricts.map((d) => (
                            <span key={d.label} className="px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold">
                              {d.label} ({d.count})
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100">
                      <div className="font-bold text-slate-700 mb-1 flex items-center gap-1">
                        <Smartphone className="w-3 h-3 text-sky-600" /> Appareils &amp; Sources
                      </div>
                      {cl.topDevices.length === 0 && cl.topSources.length === 0 ? (
                        <div className="text-slate-400">Aucune donnée appareil</div>
                      ) : (
                        <div className="flex flex-wrap gap-1">
                          {cl.topDevices.map((d) => (
                            <span key={d.label} className="px-2 py-0.5 rounded-lg bg-white border border-slate-200 text-slate-700 font-semibold">
                              {d.label}: {d.count}
                            </span>
                          ))}
                          {cl.topSources.map((s) => (
                            <span key={s.label} className="px-2 py-0.5 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 font-semibold">
                              {s.label}: {s.count}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUBVIEW 2: INDIVIDUAL SPECTATOR PROFILES */}
      {subView === 'spectators' && (
        <div className="space-y-3">
          {selectedSpectator && (
            <div className="bg-slate-900 text-white rounded-3xl p-4 sm:p-5 space-y-3 border border-emerald-500/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-lg bg-emerald-600 font-mono text-xs font-bold">
                    {selectedSpectator.spectatorId} · {selectedSpectator.subscriberRef}
                  </span>
                  <span className="text-sm font-extrabold">
                    {selectedSpectator.countryName} ({selectedSpectator.prefix}) · {selectedSpectator.city}
                    {selectedSpectator.district ? ` · ${selectedSpectator.district}` : ''}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedSpectatorId(null)}
                  className="text-xs px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20"
                >
                  Fermer fiche
                </button>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px]">
                <div className="bg-white/10 rounded-xl p-2.5">
                  <div className="text-slate-300">Empreinte Réseau / FAI</div>
                  <div className="font-mono font-bold mt-0.5">{selectedSpectator.ispOrAsn || selectedSpectator.connectionType}</div>
                  <div className="text-slate-400 font-mono truncate">IP hash: {selectedSpectator.ipHash || '-'}</div>
                </div>
                <div className="bg-white/10 rounded-xl p-2.5">
                  <div className="text-slate-300">Coordonnées GPS &amp; Fuseau</div>
                  <div className="font-mono font-bold mt-0.5">
                    {selectedSpectator.lat.toFixed(4)}, {selectedSpectator.lng.toFixed(4)}
                  </div>
                  <div className="text-slate-400">
                    {selectedSpectator.browserTimezone || '-'} · {selectedSpectator.browserLocale || '-'}
                  </div>
                </div>
                <div className="bg-white/10 rounded-xl p-2.5">
                  <div className="text-slate-300">Terminal &amp; Latence</div>
                  <div className="font-bold mt-0.5">
                    {selectedSpectator.deviceType} · {selectedSpectator.osName} ({selectedSpectator.browserName})
                  </div>
                  <div className="text-slate-400 font-mono">
                    {selectedSpectator.latencyMs !== null ? `${selectedSpectator.latencyMs} ms` : 'Latence n/a'}
                    {selectedSpectator.webrtcLeak ? ' · Alerte WebRTC' : ' · WebRTC sain'}
                  </div>
                </div>
                <div className="bg-white/10 rounded-xl p-2.5">
                  <div className="text-slate-300">Éditeur(s) / Créateur(s)</div>
                  <div className="font-bold mt-0.5 truncate">
                    {selectedSpectator.publishers.length > 0 ? selectedSpectator.publishers.join(', ') : 'Lien direct'}
                  </div>
                  <div className="text-slate-400">
                    Vu du {formatDateTime(selectedSpectator.firstActionAt)} au {formatDateTime(selectedSpectator.lastActionAt)}
                  </div>
                </div>
              </div>
            </div>
          )}

          {filteredSpectators.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
              Aucun spectateur enregistré pour ce filtre. Dès qu’un abonné ou visiteur interagit sur une campagne client, sa fiche complète apparaît ici.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {filteredSpectators.map((sp) => (
                <div
                  key={sp.spectatorId}
                  onClick={() => setSelectedSpectatorId(sp.spectatorId)}
                  className={`cursor-pointer bg-white border rounded-3xl p-4 sm:p-5 space-y-3 shadow-2xs transition-colors ${
                    selectedSpectatorId === sp.spectatorId
                      ? 'border-emerald-500 ring-1 ring-emerald-400'
                      : 'border-slate-200 hover:border-emerald-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-900 text-white font-mono text-[10px] font-bold">
                          {sp.spectatorId}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                          {sp.subscriberRef}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            sp.contactChannel === 'WhatsApp'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-sky-100 text-sky-800'
                          }`}
                        >
                          {sp.contactChannel}
                        </span>
                        {sp.webrtcLeak && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 inline-flex items-center gap-1">
                            <AlertTriangle className="w-2.5 h-2.5" /> WebRTC
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-600 mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
                        <span className="inline-flex items-center gap-1 font-semibold text-slate-800">
                          <MapPin className="w-3 h-3 text-emerald-600" />
                          {sp.countryName} ({sp.prefix}) · {sp.city}
                          {sp.district ? ` · ${sp.district}` : ''}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Smartphone className="w-3 h-3 text-sky-600" />
                          {sp.deviceType} · {sp.osName} · {sp.browserName}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Wifi className="w-3 h-3 text-slate-400" />
                          {sp.connectionType}
                          {sp.ispOrAsn ? ` (${sp.ispOrAsn})` : ''}
                        </span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-[10px] uppercase font-bold text-slate-400">Clients touchés</div>
                      <div className="font-mono text-sm font-extrabold text-emerald-700">{sp.clientsCount}</div>
                      <div className="text-[10px] font-mono text-slate-400">
                        {sp.latencyMs !== null ? `${sp.latencyMs}ms` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-5 gap-1.5 text-center text-[11px]">
                    <div className="bg-slate-50 rounded-xl p-1.5 border border-slate-100">
                      <div className="text-[10px] text-slate-400">Vues</div>
                      <div className="font-mono font-extrabold text-slate-900">{sp.impressions}</div>
                    </div>
                    <div className="bg-slate-50 rounded-xl p-1.5 border border-slate-100">
                      <div className="text-[10px] text-slate-400">Clics</div>
                      <div className="font-mono font-extrabold text-slate-900">{sp.clicks}</div>
                    </div>
                    <div className="bg-sky-50 rounded-xl p-1.5 border border-sky-100">
                      <div className="text-[10px] text-sky-700">Contacts</div>
                      <div className="font-mono font-extrabold text-sky-800">{sp.leads}</div>
                    </div>
                    <div className="bg-emerald-50 rounded-xl p-1.5 border border-emerald-100">
                      <div className="text-[10px] text-emerald-700">Ventes</div>
                      <div className="font-mono font-extrabold text-emerald-800">{sp.conversions}</div>
                    </div>
                    <div className="bg-rose-50 rounded-xl p-1.5 border border-rose-100">
                      <div className="text-[10px] text-rose-700">Bloqués</div>
                      <div className="font-mono font-extrabold text-rose-700">{sp.blocked}</div>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-2 border-t border-slate-100">
                    <div className="text-[11px] font-bold text-slate-700">
                      Détail par client &amp; campagne ({sp.campaignsCount}) :
                    </div>
                    <div className="space-y-1.5 max-h-36 overflow-y-auto">
                      {sp.clientsActions.map((act) => (
                        <div
                          key={`${sp.spectatorId}_${act.clientId}_${act.campaignId}`}
                          className="flex items-center justify-between gap-2 text-[11px] bg-slate-50 border border-slate-100 rounded-xl px-2.5 py-1.5"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">
                              <span className="text-indigo-700">{act.clientName}</span> · {act.campaignTitle}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {act.billingModel}
                              {act.publisherName ? ` · via ${act.publisherName}` : ''} · {act.impressions} vue · {act.clicks} clic · {act.leads} contact · {act.conversions} vente
                              {act.blocked > 0 ? ` · ${act.blocked} bloqué` : ''}
                            </div>
                          </div>
                          <span className="text-[10px] font-mono text-slate-400 shrink-0">
                            {formatDateTime(act.lastActionAt)}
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

      {/* SUBVIEW 3: CAMPAIGNS BREAKDOWN */}
      {subView === 'campaigns' && (
        <div className="space-y-3">
          {filteredCampaigns.length === 0 ? (
            <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
              Aucune campagne ne correspond à vos critères.
            </div>
          ) : (
            filteredCampaigns.map((camp) => (
              <div key={camp.campaignId} className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-4 shadow-2xs">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800">
                        {camp.clientName}
                      </span>
                      <h4 className="text-sm sm:text-base font-extrabold text-slate-900">{camp.campaignTitle}</h4>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 uppercase">
                        {camp.billingModel}
                      </span>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                        {camp.channelType} · {camp.countryCode}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="px-2.5 py-1 rounded-xl bg-emerald-50 text-emerald-800 font-mono text-xs font-bold">
                      {camp.spectatorsCount} spectateur(s)
                    </span>
                    {onInspectMap && (
                      <button
                        type="button"
                        onClick={() => onInspectMap({ campaignId: camp.campaignId, clientId: camp.clientId !== 'DIRECT' ? camp.clientId : undefined })}
                        className="h-8 px-2.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Globe className="w-3 h-3" /> Carte
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 text-xs">
                  <div className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100">
                    <div className="text-[10px] text-slate-500">Vues (statut / HD)</div>
                    <div className="font-mono text-base font-extrabold text-slate-900">
                      {(camp.verifiedViews || camp.reportedViews || camp.impressions).toLocaleString('fr-FR')}
                    </div>
                  </div>
                  <div className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100">
                    <div className="text-[10px] text-slate-500">Clics validés</div>
                    <div className="font-mono text-base font-extrabold text-slate-900">{camp.clicks}</div>
                  </div>
                  <div className="bg-sky-50 rounded-2xl p-2.5 border border-sky-100">
                    <div className="text-[10px] text-sky-700">Contacts</div>
                    <div className="font-mono text-base font-extrabold text-sky-800">{camp.leads}</div>
                  </div>
                  <div className="bg-emerald-50 rounded-2xl p-2.5 border border-emerald-100">
                    <div className="text-[10px] text-emerald-700">Ventes</div>
                    <div className="font-mono text-base font-extrabold text-emerald-800">{camp.conversions}</div>
                  </div>
                  <div className="bg-slate-50 rounded-2xl p-2.5 border border-slate-100">
                    <div className="text-[10px] text-slate-500">Spectateurs</div>
                    <div className="font-mono text-base font-extrabold text-slate-900">{camp.spectatorsCount}</div>
                  </div>
                  <div className="bg-rose-50 rounded-2xl p-2.5 border border-rose-100">
                    <div className="text-[10px] text-rose-700">Bloqués (0 F)</div>
                    <div className="font-mono text-base font-extrabold text-rose-700">{camp.blockedEvents}</div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-[11px]">
                  <div className="bg-emerald-50/50 border border-emerald-100 rounded-2xl p-3">
                    <div className="font-bold text-emerald-950 flex items-center gap-1 mb-1">
                      <Globe className="w-3.5 h-3.5 text-emerald-600" /> Villes &amp; Quartiers
                    </div>
                    {camp.topCities.length === 0 && camp.topDistricts.length === 0 ? (
                      <div className="text-slate-400">En attente de trafic...</div>
                    ) : (
                      <div className="flex flex-wrap gap-1">
                        {camp.topCities.map((c) => (
                          <span key={c.label} className="px-2 py-0.5 rounded-lg bg-white border border-emerald-200 text-slate-700 font-semibold">
                            {c.label} ({c.count})
                          </span>
                        ))}
                        {camp.topDistricts.map((d) => (
                          <span key={d.label} className="px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-900 font-semibold">
                            {d.label} ({d.count})
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="bg-slate-50 border border-slate-200/70 rounded-2xl p-3">
                    <div className="font-bold text-slate-900 flex items-center gap-1 mb-1">
                      <Smartphone className="w-3.5 h-3.5 text-sky-600" /> Appareils &amp; Sources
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
                      <TrendingUp className="w-3.5 h-3.5 text-amber-600" /> Heures de pic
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

                <div className="pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedCampIds((prev) => ({ ...prev, [camp.campaignId]: !prev[camp.campaignId] }))
                    }
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-700 hover:text-emerald-800"
                  >
                    <Users className="w-3.5 h-3.5" />
                    {expandedCampIds[camp.campaignId]
                      ? 'Masquer les spectateurs de cette campagne'
                      : `Inspecter chaque spectateur sur cette campagne (${camp.spectatorInteractions.length})`}
                    {expandedCampIds[camp.campaignId] ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>

                  {expandedCampIds[camp.campaignId] && (
                    <div className="mt-3">
                      {camp.spectatorInteractions.length === 0 ? (
                        <p className="text-[11px] text-slate-400 py-2">
                          Aucun spectateur enregistré sur cette campagne pour cette période.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {camp.spectatorInteractions.map((si, idx) => (
                            <div
                              key={`${si.spectatorKey}_${idx}`}
                              className="border border-slate-200 rounded-2xl p-3 bg-slate-50/70 text-[11px] space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-bold text-slate-900">
                                  <span className="font-mono text-emerald-700">{si.subscriberRef}</span> · {si.city}
                                  {si.district ? ` (${si.district})` : ''}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                    si.contactChannel === 'WhatsApp'
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : 'bg-sky-100 text-sky-800'
                                  }`}
                                >
                                  {si.contactChannel}
                                </span>
                              </div>
                              <div className="text-slate-500">
                                {si.countryName} ({si.prefix}) · {si.deviceType} ({si.osName} / {si.browserName}) · {si.connectionType}
                                {si.ispOrAsn ? ` · ${si.ispOrAsn}` : ''}
                              </div>
                              <div className="flex items-center justify-between pt-1 font-mono">
                                <span className="text-slate-700 font-semibold">
                                  {si.impressions} vue · {si.clicks} clic · {si.leads} contact · {si.conversions} vente
                                  {si.blocked > 0 ? ` · ${si.blocked} bloqué` : ''}
                                </span>
                                <span className="text-[10px] text-slate-500">
                                  {si.publisherName ? `via ${si.publisherName}` : ''}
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

      {/* SUBVIEW 4: GEOGRAPHY BY CONTINENT & COUNTRY */}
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
                    <span>{cont.uniqueSpectators.toLocaleString('fr-FR')} spectateur(s)</span>
                    <span className="font-mono font-semibold text-slate-700">{cont.validatedActions} actions validées</span>
                  </div>
                </div>
              ))}
              {data.contactsByContinent.length === 0 && (
                <p className="text-xs text-slate-400 py-4 text-center">Aucune donnée continentale disponible.</p>
              )}
            </div>
          </div>

          <div className="lg:col-span-8 bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-3">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <MapPin className="w-4 h-4 text-emerald-600" /> Spectateurs &amp; Interactions par Pays / Indicatif
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead className="bg-slate-50 text-slate-500 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-3 text-left font-bold">Pays &amp; Indicatif</th>
                    <th className="py-2.5 px-3 text-right font-bold">Part</th>
                    <th className="py-2.5 px-3 text-right font-bold">Spectateurs</th>
                    <th className="py-2.5 px-3 text-right font-bold">Vues / Clics / Contacts / Ventes</th>
                    <th className="py-2.5 px-3 text-right font-bold">Bloqués</th>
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
                        {c.uniqueSpectators.toLocaleString('fr-FR')}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-slate-700">
                        {c.validatedImpressions} / {c.measuredClicks} / {c.validatedLeads} / {c.validatedConversions}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono font-bold text-rose-600">{c.blockedEvents}</td>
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

      {/* SUBVIEW 5: REALTIME SECOND-BY-SECOND FEED WITH FORENSIC INSPECTOR */}
      {subView === 'timeline' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 flex items-center gap-1.5">
              <Activity className="w-4 h-4 text-emerald-600" /> Journal temps réel de chaque spectateur ({filteredTimeline.length})
            </h3>
            <span className="text-[11px] text-slate-500">
              Cliquez sur une ligne pour inspecter le détail technique &amp; anti-fraude complet.
            </span>
          </div>

          {selectedEvent && (
            <div className="rounded-2xl bg-slate-900 text-white p-4 space-y-2.5 text-xs border border-emerald-500/40">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2 py-0.5 rounded-md bg-emerald-600 font-mono text-[11px] font-bold">
                    {selectedEvent.subscriberRef}
                  </span>
                  <span className="font-bold">
                    {EVENT_TYPE_LABELS[selectedEvent.eventType] || selectedEvent.eventType.toUpperCase()} · {selectedEvent.clientName} · {selectedEvent.campaignTitle}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedEventId(null)}
                  className="px-2 py-0.5 rounded-lg bg-white/10 hover:bg-white/20 text-[11px]"
                >
                  Fermer
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                <div className="bg-white/10 rounded-xl p-2.5 space-y-0.5">
                  <div className="text-slate-300">Localisation exacte</div>
                  <div className="font-semibold">
                    {selectedEvent.countryName} ({selectedEvent.countryCode}) · {selectedEvent.region || '-'} · {selectedEvent.city}
                    {selectedEvent.district ? ` · ${selectedEvent.district}` : ''}
                  </div>
                  <div className="font-mono text-slate-300">
                    GPS: {selectedEvent.lat.toFixed(4)}, {selectedEvent.lng.toFixed(4)}
                  </div>
                </div>
                <div className="bg-white/10 rounded-xl p-2.5 space-y-0.5">
                  <div className="text-slate-300">Appareil &amp; Réseau</div>
                  <div className="font-semibold">
                    {selectedEvent.deviceType} · {selectedEvent.osName} · {selectedEvent.browserName}
                  </div>
                  <div className="font-mono text-slate-300">
                    {selectedEvent.connectionType} · {selectedEvent.ispOrAsn || 'FAI non renseigné'} ·{' '}
                    {selectedEvent.latencyMs !== null ? `${selectedEvent.latencyMs}ms` : 'latence n/a'}
                  </div>
                  <div className="text-slate-300">
                    Fuseau: {selectedEvent.browserTimezone || '-'} ({selectedEvent.browserLocale || '-'})
                    {selectedEvent.webrtcLeak ? ' · Fuite WebRTC détectée' : ''}
                  </div>
                </div>
                <div className="bg-white/10 rounded-xl p-2.5 space-y-0.5">
                  <div className="text-slate-300">Attribution &amp; Anti-Fraude</div>
                  <div className="font-semibold">
                    Source: {selectedEvent.trafficSource}
                    {selectedEvent.publisherName ? ` · Créateur: ${selectedEvent.publisherName}` : ''}
                  </div>
                  <div className="font-mono text-slate-300">IP hash: {selectedEvent.ipHash || '-'}</div>
                  <div className={selectedEvent.status === 'validated' ? 'text-emerald-300 font-bold' : 'text-rose-300 font-bold'}>
                    {selectedEvent.status === 'validated'
                      ? 'Validé & certifié'
                      : `Bloqué (0 F) : ${selectedEvent.rejectionReason || 'Règle anti-fraude'}`}
                  </div>
                </div>
              </div>
            </div>
          )}

          {filteredTimeline.length === 0 ? (
            <div className="py-8 text-center text-xs text-slate-400">
              Aucune interaction spectateur enregistrée pour ce filtre.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {filteredTimeline.map((ev) => {
                const isValid = ev.status === 'validated';
                return (
                  <div
                    key={ev.id}
                    onClick={() => setSelectedEventId(ev.id)}
                    className={`py-3 px-2 rounded-xl cursor-pointer flex flex-wrap items-center justify-between gap-2 text-xs transition-colors ${
                      selectedEventId === ev.id ? 'bg-emerald-50/70' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      <span
                        className={`mt-0.5 w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                          isValid ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {isValid ? <CheckCircle2 className="w-4 h-4" /> : <ShieldAlert className="w-4 h-4" />}
                      </span>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                          <span className="font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 text-[10px]">
                            {ev.subscriberRef}
                          </span>
                          <span>{EVENT_TYPE_LABELS[ev.eventType] || ev.eventType.toUpperCase()}</span>
                          <span className="text-indigo-700">· {ev.clientName}</span>
                          <span className="truncate">· {ev.campaignTitle}</span>
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {ev.countryName} ({ev.countryCode}) · {ev.city}
                          {ev.district ? ` · ${ev.district}` : ''} · {ev.deviceType} ({ev.osName} / {ev.browserName}) · {ev.connectionType}
                          {ev.ispOrAsn ? ` · ${ev.ispOrAsn}` : ''}
                          {ev.publisherName ? ` · via ${ev.publisherName}` : ''}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0">
                      {isValid ? (
                        <div className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                          <ShieldCheck className="w-3.5 h-3.5" /> Validé ({ev.trafficSource})
                        </div>
                      ) : (
                        <div className="text-[10px] font-bold text-rose-600">
                          Bloqué 0 F ({ev.rejectionReason || 'sécurité'})
                        </div>
                      )}
                      <div className="text-[10px] font-mono text-slate-400">{formatDateTime(ev.createdAt)}</div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <ConfirmModal {...confirmModal} onClose={() => setConfirmModal((c) => ({ ...c, isOpen: false }))} />
    </div>
  );
}
