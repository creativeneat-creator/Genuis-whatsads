import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Clock,
  Globe,
  Laptop,
  MapPin,
  Radio,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Tablet,
  Wifi,
  Zap,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { latLngToSvgXY, MAP_REGION_VIEWBOXES, WORLD_LANDMASS_PATHS, type MapRegionFocus } from '../lib/worldMapPaths.ts';
import { OTHER_COUNTRIES, PRIORITY_COUNTRIES } from '../lib/targetingCatalog.ts';
import { SmartFilterBar, matchesSmartQuery } from './SmartFilterBar.tsx';

export interface WorldTrafficPoint {
  key: string;
  continent: string;
  countryCode: string;
  countryName: string;
  region: string;
  city: string;
  district: string | null;
  lat: number;
  lng: number;
  totalCount: number;
  recentCount: number;
  validatedCount: number;
  blockedCount: number;
  lastSeenAt: string;
  sources: Record<string, number>;
  devices: Record<string, number>;
}

export interface WorldTrafficEvent {
  id: string;
  campaignId: string;
  campaignTitle: string;
  clientId?: string | null;
  clientName?: string | null;
  publisherName: string | null;
  eventType: string;
  status: string;
  rejectionReason: string | null;
  continent: string;
  countryCode: string;
  countryName: string;
  region: string | null;
  city: string | null;
  district: string | null;
  lat: number;
  lng: number;
  deviceType: string;
  osName: string;
  browserName: string;
  connectionType: string;
  trafficSource: string;
  referrerHost: string | null;
  createdAt: string;
}

interface BreakdownRow {
  label: string;
  count: number;
}

interface WorldTrafficPayload {
  scope: string;
  generatedAt: string;
  summary: {
    totalEvents: number;
    activeLast5Min: number;
    activeLast60Sec: number;
    validatedClicks: number;
    validatedLeads: number;
    validatedConversions: number;
    blockedEvents: number;
    uniqueCountries: number;
    uniqueCities: number;
  };
  points: WorldTrafficPoint[];
  liveEvents: WorldTrafficEvent[];
  campaigns: Array<{ id: string; title: string; client_id?: string; client_name?: string }>;
  clients?: Array<{ id: string; name: string; company_name?: string | null }>;
  breakdowns: {
    byContinent: BreakdownRow[];
    byCountry: BreakdownRow[];
    byCity: BreakdownRow[];
    byDistrict: BreakdownRow[];
    byDevice: BreakdownRow[];
    byOs: BreakdownRow[];
    byBrowser: BreakdownRow[];
    byConnection: BreakdownRow[];
    bySource: BreakdownRow[];
    byMinute: Array<{ minute: string; count: number }>;
  };
}

const SOURCE_LABELS: Record<string, string> = {
  whatsapp_status: 'Statut WhatsApp',
  whatsapp_channel: 'Chaîne WhatsApp',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  telegram: 'Telegram',
  facebook: 'Facebook',
  instagram: 'Instagram',
  web_partner: 'Site Web Partenaire',
};

const DEVICE_LABELS: Record<string, string> = {
  mobile: 'Mobile / Smartphone',
  desktop: 'Ordinateur PC/Mac',
  tablet: 'Tablette',
  serveur: 'Serveur automatique',
};

function formatHms(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '--:--:--';
  return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

interface WorldTrafficMapProps {
  liveIncomingEvent?: WorldTrafficEvent | null;
  compactMobile?: boolean;
  initialClientId?: string;
  initialCampaignId?: string;
}

export function WorldTrafficMap({
  liveIncomingEvent,
  compactMobile = false,
  initialClientId,
  initialCampaignId,
}: WorldTrafficMapProps) {
  const [data, setData] = useState<WorldTrafficPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [regionFocus, setRegionFocus] = useState<MapRegionFocus>('world');
  const [windowMinutes, setWindowMinutes] = useState<number>(1440);
  const [eventType, setEventType] = useState<string>('all');
  const [countryCode, setCountryCode] = useState<string>('ALL');
  const [clientId, setClientId] = useState<string>(initialClientId || 'ALL');
  const [campaignId, setCampaignId] = useState<string>(initialCampaignId || 'ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [selectedPointKey, setSelectedPointKey] = useState<string | null>(null);
  const [mapViewMode, setMapViewMode] = useState<'points' | 'heatmap'>('points');
  const [breakdownTab, setBreakdownTab] = useState<'geo' | 'tech' | 'sources'>('geo');
  const [nowClock, setNowClock] = useState<string>(() =>
    new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );

  useEffect(() => {
    if (initialClientId) setClientId(initialClientId);
    if (initialCampaignId) setCampaignId(initialCampaignId);
  }, [initialClientId, initialCampaignId]);

  // Ticking real-time HH:MM:SS clock
  useEffect(() => {
    const t = window.setInterval(() => {
      setNowClock(new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    }, 1000);
    return () => window.clearInterval(t);
  }, []);

  const loadTraffic = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (windowMinutes > 0) qs.set('windowMinutes', String(windowMinutes));
      if (eventType !== 'all') qs.set('eventType', eventType);
      if (countryCode !== 'ALL') qs.set('countryCode', countryCode);
      if (clientId !== 'ALL') qs.set('clientId', clientId);
      if (campaignId !== 'ALL') qs.set('campaignId', campaignId);
      const res = await apiRequest<WorldTrafficPayload>(`/api/v1/tracking/world-traffic?${qs.toString()}`);
      setData(res);
    } catch {
      // keep previous view if transient failure
    } finally {
      setLoading(false);
    }
  }, [windowMinutes, eventType, countryCode, clientId, campaignId]);

  useEffect(() => {
    loadTraffic();
  }, [loadTraffic]);

  useEffect(() => {
    if (!autoRefresh) return;
    const t = window.setInterval(() => {
      loadTraffic();
    }, 10000);
    return () => window.clearInterval(t);
  }, [autoRefresh, loadTraffic]);

  // Instant merge when WebSocket pushes a brand-new live tracking event (matching active filters)
  useEffect(() => {
    if (!liveIncomingEvent) return;
    if (campaignId !== 'ALL' && liveIncomingEvent.campaignId !== campaignId) return;
    if (clientId !== 'ALL' && liveIncomingEvent.clientId !== clientId) return;
    if (countryCode !== 'ALL' && (liveIncomingEvent.countryCode || '').toUpperCase() !== countryCode.toUpperCase()) return;
    if (eventType !== 'all' && liveIncomingEvent.eventType !== eventType) return;

    setData((prev) => {
      if (!prev) return prev;
      if (prev.liveEvents.some((e) => e.id === liveIncomingEvent.id)) return prev;
      const cc = (liveIncomingEvent.countryCode || 'BJ').toUpperCase();
      const city = liveIncomingEvent.city || 'Cotonou';
      const pointKey = `${cc}|${city.toLowerCase()}`;
      const existingIdx = prev.points.findIndex((p) => p.key === pointKey);
      const nextPoints = [...prev.points];
      const isValid = liveIncomingEvent.status === 'validated';
      if (existingIdx >= 0) {
        const cur = nextPoints[existingIdx];
        nextPoints[existingIdx] = {
          ...cur,
          totalCount: cur.totalCount + 1,
          recentCount: cur.recentCount + 1,
          validatedCount: cur.validatedCount + (isValid ? 1 : 0),
          blockedCount: cur.blockedCount + (isValid ? 0 : 1),
          lastSeenAt: liveIncomingEvent.createdAt,
          sources: {
            ...cur.sources,
            [liveIncomingEvent.trafficSource]: (cur.sources[liveIncomingEvent.trafficSource] || 0) + 1,
          },
          devices: {
            ...cur.devices,
            [liveIncomingEvent.deviceType]: (cur.devices[liveIncomingEvent.deviceType] || 0) + 1,
          },
        };
      } else {
        nextPoints.unshift({
          key: pointKey,
          continent: liveIncomingEvent.continent,
          countryCode: cc,
          countryName: liveIncomingEvent.countryName,
          region: liveIncomingEvent.region || '-',
          city,
          district: liveIncomingEvent.district,
          lat: liveIncomingEvent.lat,
          lng: liveIncomingEvent.lng,
          totalCount: 1,
          recentCount: 1,
          validatedCount: isValid ? 1 : 0,
          blockedCount: isValid ? 0 : 1,
          lastSeenAt: liveIncomingEvent.createdAt,
          sources: { [liveIncomingEvent.trafficSource]: 1 },
          devices: { [liveIncomingEvent.deviceType]: 1 },
        });
      }

      return {
        ...prev,
        summary: {
          ...prev.summary,
          totalEvents: prev.summary.totalEvents + 1,
          activeLast5Min: prev.summary.activeLast5Min + 1,
          activeLast60Sec: prev.summary.activeLast60Sec + 1,
          validatedClicks:
            prev.summary.validatedClicks + (isValid && liveIncomingEvent.eventType === 'click' ? 1 : 0),
          validatedLeads:
            prev.summary.validatedLeads + (isValid && liveIncomingEvent.eventType === 'lead' ? 1 : 0),
          validatedConversions:
            prev.summary.validatedConversions + (isValid && liveIncomingEvent.eventType === 'conversion' ? 1 : 0),
          blockedEvents: prev.summary.blockedEvents + (!isValid ? 1 : 0),
        },
        points: nextPoints,
        liveEvents: [liveIncomingEvent, ...prev.liveEvents].slice(0, 80),
      };
    });
  }, [campaignId, clientId, countryCode, eventType, liveIncomingEvent]);

  const points = useMemo(() => {
    const raw = data?.points || [];
    if (!searchQuery.trim()) return raw;
    return raw.filter((pt) =>
      matchesSmartQuery(searchQuery, pt.countryName, pt.countryCode, pt.continent, pt.region, pt.city, pt.district)
    );
  }, [data?.points, searchQuery]);

  const filteredLiveEvents = useMemo(() => {
    const raw = data?.liveEvents || [];
    if (!searchQuery.trim()) return raw;
    return raw.filter((ev) =>
      matchesSmartQuery(
        searchQuery,
        ev.campaignTitle,
        ev.clientName,
        ev.publisherName,
        ev.countryName,
        ev.countryCode,
        ev.city,
        ev.district,
        ev.deviceType,
        ev.osName,
        ev.browserName,
        ev.connectionType,
        ev.trafficSource,
        ev.eventType,
        ev.status
      )
    );
  }, [data?.liveEvents, searchQuery]);

  const selectedPoint = useMemo(() => {
    if (selectedPointKey) {
      return points.find((p) => p.key === selectedPointKey) || points[0] || null;
    }
    return points[0] || null;
  }, [points, selectedPointKey]);

  // Hub reference for animated arc trajectories (main point or Cotonou hub)
  const hubXY = useMemo(() => {
    if (points.length > 0) {
      return latLngToSvgXY(points[0].lat, points[0].lng);
    }
    return latLngToSvgXY(6.3703, 2.3912);
  }, [points]);

  const activeTotal = data?.summary.totalEvents || 0;

  return (
    <div className="space-y-4">
      {/* Top Bar: Title, Live Clock & Scoped Filters */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <Globe className="w-5 h-5 text-emerald-600 shrink-0" />
              <h2 className="font-display text-sm sm:text-base font-extrabold text-slate-900">
                Carte des Visites en Direct
              </h2>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md tabular-nums">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Direct · {nowClock}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Suivez en temps réel d’où viennent les clics (pays, ville, quartier, appareil, réseau).
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setAutoRefresh((v) => !v)}
              className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold border flex items-center gap-1.5 whitespace-nowrap transition-colors ${
                autoRefresh
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-white border-slate-200 text-slate-600'
              }`}
            >
              <Radio className="w-3.5 h-3.5" />
              {autoRefresh ? 'Flux Auto ON' : 'Flux Pause'}
            </button>
            <button
              type="button"
              onClick={loadTraffic}
              className="min-h-[40px] min-w-[40px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Actualiser</span>
            </button>
          </div>
        </div>

        {/* Filters Grid */}
        <div className={`grid gap-2.5 text-xs ${data?.clients && data.clients.length > 0 ? 'grid-cols-2 lg:grid-cols-5' : 'grid-cols-2 lg:grid-cols-4'}`}>
          <select
            value={windowMinutes}
            onChange={(e) => setWindowMinutes(Number(e.target.value))}
            aria-label="Période d'analyse"
            className="min-h-[42px] border border-slate-200 rounded-xl px-3 bg-slate-50 font-medium text-slate-800"
          >
            <option value={15}>15 dernières minutes</option>
            <option value={60}>Dernière heure</option>
            <option value={1440}>Dernières 24h</option>
            <option value={10080}>7 derniers jours</option>
            <option value={43200}>30 derniers jours</option>
            <option value={0}>Historique complet</option>
          </select>

          <select
            value={eventType}
            onChange={(e) => setEventType(e.target.value)}
            aria-label="Type d'événement"
            className="min-h-[42px] border border-slate-200 rounded-xl px-3 bg-slate-50 font-medium text-slate-800"
          >
            <option value="all">Tous événements</option>
            <option value="click">Clics enregistrés</option>
            <option value="lead">Contacts reçus</option>
            <option value="conversion">Ventes réalisées</option>
          </select>

          <select
            value={countryCode}
            onChange={(e) => setCountryCode(e.target.value)}
            aria-label="Filtre Pays"
            className="min-h-[42px] border border-slate-200 rounded-xl px-3 bg-slate-50 font-medium text-slate-800"
          >
            <option value="ALL">Tous les pays (Monde)</option>
            <optgroup label="Marchés principaux">
              {PRIORITY_COUNTRIES.map((c) => (
                <option key={c.countryCode} value={c.countryCode}>
                  {c.countryName} ({c.countryCode})
                </option>
              ))}
            </optgroup>
            <optgroup label="Tous les pays (A–Z)">
              {OTHER_COUNTRIES.map((c) => (
                <option key={c.countryCode} value={c.countryCode}>
                  {c.countryName} ({c.countryCode})
                </option>
              ))}
            </optgroup>
          </select>

          {data?.clients && data.clients.length > 0 && (
            <select
              value={clientId}
              onChange={(e) => {
                const nextClient = e.target.value;
                setClientId(nextClient);
                setCampaignId('ALL');
              }}
              aria-label="Filtrer par Client"
              className="min-h-[42px] border border-emerald-300 bg-emerald-50/50 rounded-xl px-3 font-semibold text-emerald-950"
            >
              <option value="ALL">Tous les clients</option>
              {data.clients.map((cl) => (
                <option key={cl.id} value={cl.id}>
                  {cl.name} {cl.company_name ? `(${cl.company_name})` : ''}
                </option>
              ))}
            </select>
          )}

          <select
            value={campaignId}
            onChange={(e) => setCampaignId(e.target.value)}
            aria-label="Filtre Campagne"
            className="min-h-[42px] border border-slate-200 rounded-xl px-3 bg-slate-50 font-medium text-slate-800"
          >
            <option value="ALL">Toutes les campagnes</option>
            {(data?.campaigns || [])
              .filter((c) => {
                if (clientId === 'ALL') return true;
                return c.client_id === clientId || String(c.client_name || '').toLowerCase() === clientId.toLowerCase();
              })
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
          </select>
        </div>

        <SmartFilterBar
          query={searchQuery}
          onQueryChange={setSearchQuery}
          placeholder="Recherche intelligente sur la carte & journal (ville, pays, client, campagne, appareil, source)..."
          totalCount={(data?.liveEvents || []).length}
          filteredCount={filteredLiveEvents.length}
          unitLabel="événement(s)"
          onReset={() => {
            setSearchQuery('');
            setClientId('ALL');
            setCampaignId('ALL');
            setCountryCode('ALL');
            setEventType('all');
          }}
        />
      </div>

      {/* KPI Strip (4 tiles desktop, 2x2 mobile) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Actifs (60s / 5min)</span>
            <Zap className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-slate-900">
            {data?.summary.activeLast60Sec ?? 0}
            <span className="text-xs font-semibold text-slate-400 ml-1">
              / {data?.summary.activeLast5Min ?? 0}
            </span>
          </div>
          <div className="text-[11px] text-emerald-700 mt-0.5">Lecteurs temps réel</div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Clics &amp; Contacts validés</span>
            <Activity className="w-4 h-4 text-sky-600" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-slate-900">
            {data?.summary.validatedClicks ?? 0}
            <span className="text-xs font-semibold text-sky-600 ml-1.5">
              · {data?.summary.validatedLeads ?? 0} contacts
            </span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {data?.summary.validatedConversions ?? 0} ventes confirmées
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Couverture Monde</span>
            <MapPin className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-slate-900">
            {data?.summary.uniqueCountries ?? 0}
            <span className="text-xs font-semibold text-slate-500 ml-1">pays</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {data?.summary.uniqueCities ?? 0} villes détectées
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Protection anti-triche</span>
            <ShieldAlert className="w-4 h-4 text-rose-600" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-rose-700">
            {data?.summary.blockedEvents ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Visites automatiques bloquées
          </div>
        </div>
      </div>

      {/* Interactive Animated World Map + Inspector */}
      <div className="bg-[#0B1324] border border-slate-800 rounded-2xl p-3 sm:p-5 text-white space-y-3 overflow-hidden">
        {/* Continent Quick-Zoom Tabs (thumb-friendly on mobile) */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            {(Object.keys(MAP_REGION_VIEWBOXES) as MapRegionFocus[]).map((rk) => (
              <button
                key={rk}
                type="button"
                onClick={() => setRegionFocus(rk)}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  regionFocus === rk
                    ? 'bg-emerald-500 text-slate-950'
                    : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {MAP_REGION_VIEWBOXES[rk].label}
              </button>
            ))}
          </div>

          {/* Map View Mode Toggle + Color Legend */}
          <div className="flex items-center gap-3 flex-wrap text-[11px] text-slate-300">
            <div className="inline-flex items-center bg-slate-800/90 border border-slate-700 rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setMapViewMode('points')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                  mapViewMode === 'points'
                    ? 'bg-emerald-500 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Points
              </button>
              <button
                type="button"
                onClick={() => setMapViewMode('heatmap')}
                className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                  mapViewMode === 'heatmap'
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                Densité Thermique
              </button>
            </div>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" /> Validé / En direct
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-sky-400" /> Trafic actif
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-400" /> Bot bloqué
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* Vector World SVG Map */}
          <div className={`lg:col-span-8 relative rounded-xl bg-[#070D1A] border border-slate-800/90 overflow-hidden ${compactMobile ? 'h-[250px] sm:h-[360px]' : 'h-[280px] sm:h-[390px]'}`}>
            <svg
              viewBox={MAP_REGION_VIEWBOXES[regionFocus].viewBox}
              className="w-full h-full select-none transition-all duration-500 ease-out"
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label="Carte mondiale du trafic publicitaire WhatsAds"
            >
              <defs>
                <radialGradient id="waDotGlow" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#34D399" stopOpacity="0.9" />
                  <stop offset="100%" stopColor="#10B981" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="waHeatHot" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#F43F5E" stopOpacity="0.88" />
                  <stop offset="32%" stopColor="#F59E0B" stopOpacity="0.62" />
                  <stop offset="68%" stopColor="#10B981" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#059669" stopOpacity="0" />
                </radialGradient>
                <radialGradient id="waHeatWarm" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#FBBF24" stopOpacity="0.82" />
                  <stop offset="45%" stopColor="#34D399" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#0EA5E9" stopOpacity="0" />
                </radialGradient>
                <style>{`
                  @keyframes waPulseRing {
                    0% { r: 4; opacity: 0.9; }
                    100% { r: 22; opacity: 0; }
                  }
                  @keyframes waArcDash {
                    to { stroke-dashoffset: -28; }
                  }
                  .wa-pulse-ring { animation: waPulseRing 2.1s cubic-bezier(0.2, 0.7, 0.3, 1) infinite; }
                  .wa-arc-flow { stroke-dasharray: 5 5; animation: waArcDash 1.4s linear infinite; }
                `}</style>
              </defs>

              {/* Latitude / Longitude Graticule Lines */}
              {[100, 175, 250, 325, 400].map((y) => (
                <line key={`lat-${y}`} x1="0" y1={y} x2="1000" y2={y} stroke="#17233B" strokeWidth="0.7" />
              ))}
              {[150, 300, 450, 500, 650, 800].map((x) => (
                <line key={`lng-${x}`} x1={x} y1="0" x2={x} y2="500" stroke="#17233B" strokeWidth="0.7" />
              ))}

              {/* World Landmasses */}
              {WORLD_LANDMASS_PATHS.map((land) => (
                <path
                  key={land.id}
                  d={land.d}
                  fill="#182742"
                  stroke="#2B4066"
                  strokeWidth="0.9"
                />
              ))}

              {/* Animated Curved Arcs between active cities and primary hub */}
              {points.slice(1, 14).map((pt) => {
                const { x, y } = latLngToSvgXY(pt.lat, pt.lng);
                const mx = (x + hubXY.x) / 2;
                const my = Math.min(y, hubXY.y) - Math.max(18, Math.abs(x - hubXY.x) * 0.16);
                const isBlocked = pt.blockedCount > pt.validatedCount;
                return (
                  <path
                    key={`arc-${pt.key}`}
                    d={`M${x},${y} Q${mx},${my} ${hubXY.x},${hubXY.y}`}
                    fill="none"
                    stroke={isBlocked ? '#FB7185' : '#34D399'}
                    strokeOpacity="0.45"
                    strokeWidth="1.2"
                    className="wa-arc-flow"
                  />
                );
              })}

              {/* Thermal Heatmap Density Layer */}
              {mapViewMode === 'heatmap' &&
                points.map((pt) => {
                  const { x, y } = latLngToSvgXY(pt.lat, pt.lng);
                  const maxCount = Math.max(1, ...points.map((p) => p.totalCount));
                  const ratio = pt.totalCount / maxCount;
                  const heatRadius = Math.min(62, Math.max(18, 16 + Math.log2(pt.totalCount + 1) * 9));
                  return (
                    <circle
                      key={`heat-${pt.key}`}
                      cx={x}
                      cy={y}
                      r={heatRadius}
                      fill={ratio >= 0.55 ? 'url(#waHeatHot)' : 'url(#waHeatWarm)'}
                      style={{ mixBlendMode: 'screen' }}
                      className="cursor-pointer"
                      onClick={() => setSelectedPointKey(pt.key)}
                    />
                  );
                })}

              {/* City / Country Hotspots */}
              {points.map((pt) => {
                const { x, y } = latLngToSvgXY(pt.lat, pt.lng);
                const selected = selectedPoint?.key === pt.key;
                const isBlocked = pt.blockedCount > 0 && pt.validatedCount === 0;
                const isRecent = pt.recentCount > 0;
                const color = isBlocked ? '#FB7185' : isRecent ? '#34D399' : '#38BDF8';
                const radius = Math.min(11, Math.max(4.5, 4 + Math.log2(pt.totalCount + 1) * 1.6));

                return (
                  <g
                    key={pt.key}
                    className="cursor-pointer"
                    onClick={() => setSelectedPointKey(pt.key)}
                  >
                    {mapViewMode === 'points' && (isRecent || selected) && (
                      <circle
                        cx={x}
                        cy={y}
                        r={radius + 6}
                        fill="none"
                        stroke={color}
                        strokeWidth="1.6"
                        className="wa-pulse-ring"
                      />
                    )}
                    {mapViewMode === 'points' && (
                      <circle
                        cx={x}
                        cy={y}
                        r={radius + 3}
                        fill={color}
                        fillOpacity={selected ? 0.35 : 0.18}
                      />
                    )}
                    <circle
                      cx={x}
                      cy={y}
                      r={mapViewMode === 'heatmap' ? Math.max(3, radius * 0.55) : radius}
                      fill={color}
                      stroke={selected ? '#FFFFFF' : '#070D1A'}
                      strokeWidth={selected ? 2 : 1.2}
                    />
                    {(selected || pt.totalCount >= 2 || regionFocus !== 'world') && (
                      <text
                        x={x}
                        y={y - radius - 4}
                        textAnchor="middle"
                        fill="#E2E8F0"
                        fontSize={regionFocus === 'world' ? '9' : '6.5'}
                        fontWeight="600"
                      >
                        {pt.city} ({pt.totalCount})
                      </text>
                    )}
                  </g>
                );
              })}
            </svg>

            {points.length === 0 && !loading && (
              <div className="absolute inset-0 flex items-center justify-center bg-slate-950/60 p-4 text-center">
                <div className="max-w-xs space-y-1">
                  <p className="text-xs font-bold text-slate-200">Aucun trafic enregistré sur cette plage</p>
                  <p className="text-[11px] text-slate-400">
                    Les clics, contacts et ventes sur vos liens WhatsAds apparaîtront instantanément ici.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Hotspot Inspector Side Panel */}
          <div className="lg:col-span-4 bg-slate-900/90 border border-slate-800 rounded-xl p-4 flex flex-col justify-between gap-3">
            {selectedPoint ? (
              <>
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2 border-b border-slate-800 pb-3">
                    <div className="min-w-0">
                      <div className="text-[11px] font-semibold text-emerald-400">
                        {selectedPoint.continent}
                      </div>
                      <h3 className="text-sm sm:text-base font-extrabold text-white truncate">
                        {selectedPoint.city}, {selectedPoint.countryName} ({selectedPoint.countryCode})
                      </h3>
                      <div className="text-xs text-slate-400 mt-0.5">
                        Région : {selectedPoint.region}
                        {selectedPoint.district ? ` · Quartier : ${selectedPoint.district}` : ''}
                      </div>
                    </div>
                    <span className="px-2 py-1 rounded-lg bg-emerald-500/20 text-emerald-300 font-mono text-xs font-bold tabular-nums shrink-0">
                      {selectedPoint.totalCount} vues
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="bg-slate-800/70 rounded-lg p-2">
                      <div className="text-[10px] text-slate-400">Validés</div>
                      <div className="text-sm font-mono font-bold tabular-nums text-emerald-400">
                        {selectedPoint.validatedCount}
                      </div>
                    </div>
                    <div className="bg-slate-800/70 rounded-lg p-2">
                      <div className="text-[10px] text-slate-400">Récents 5m</div>
                      <div className="text-sm font-mono font-bold tabular-nums text-sky-400">
                        {selectedPoint.recentCount}
                      </div>
                    </div>
                    <div className="bg-slate-800/70 rounded-lg p-2">
                      <div className="text-[10px] text-slate-400">Bloqués</div>
                      <div className="text-sm font-mono font-bold tabular-nums text-rose-400">
                        {selectedPoint.blockedCount}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="text-[11px] font-semibold text-slate-400">Sources sur cette zone</div>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(selectedPoint.sources).map(([src, cnt]) => (
                        <span key={src} className="px-2 py-1 rounded-md bg-slate-800 text-slate-200 text-[11px] tabular-nums">
                          {SOURCE_LABELS[src] || src} : <strong>{cnt}</strong>
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5 text-xs">
                    <div className="text-[11px] font-semibold text-slate-400">Appareils détectés</div>
                    <div className="flex flex-wrap gap-1.5">
                      {Object.entries(selectedPoint.devices).map(([dev, cnt]) => (
                        <span key={dev} className="px-2 py-1 rounded-md bg-slate-800 text-slate-200 text-[11px] tabular-nums">
                          {DEVICE_LABELS[dev] || dev} : <strong>{cnt}</strong>
                        </span>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-800 flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-emerald-400" />
                    Dernière activité
                  </span>
                  <span className="font-mono text-slate-200">{formatHms(selectedPoint.lastSeenAt)}</span>
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-400 py-8 text-center">
                Sélectionnez un point sur la carte pour voir les détails.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Multi-Dimensional Detailed Breakdown Section */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 flex-wrap border-b border-slate-100 pb-3">
          <h3 className="text-sm font-bold text-slate-900">Analyse détaillée des visites</h3>
          <div className="flex gap-1.5 overflow-x-auto">
            {[
              { id: 'geo', label: 'Pays · Ville · Quartier' },
              { id: 'tech', label: 'Appareils & Connexion' },
              { id: 'sources', label: 'Sources & Rythme' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setBreakdownTab(t.id as 'geo' | 'tech' | 'sources')}
                className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                  breakdownTab === t.id
                    ? 'bg-slate-900 dark:bg-emerald-600 text-white'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {breakdownTab === 'geo' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <BreakdownCard title="Continents" rows={data?.breakdowns.byContinent || []} total={activeTotal} />
            <BreakdownCard title="Pays" rows={data?.breakdowns.byCountry || []} total={activeTotal} />
            <BreakdownCard title="Villes" rows={data?.breakdowns.byCity || []} total={activeTotal} />
            <BreakdownCard
              title="Quartiers détectés"
              rows={data?.breakdowns.byDistrict || []}
              total={activeTotal}
              emptyText="Quartier précisé lors du ciblage local"
            />
          </div>
        )}

        {breakdownTab === 'tech' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <BreakdownCard
              title="Appareils"
              rows={(data?.breakdowns.byDevice || []).map((r) => ({ ...r, label: DEVICE_LABELS[r.label] || r.label }))}
              total={activeTotal}
            />
            <BreakdownCard title="Systèmes (téléphone / PC)" rows={data?.breakdowns.byOs || []} total={activeTotal} />
            <BreakdownCard title="Navigateurs" rows={data?.breakdowns.byBrowser || []} total={activeTotal} />
            <BreakdownCard title="Type de connexion" rows={data?.breakdowns.byConnection || []} total={activeTotal} />
          </div>
        )}

        {breakdownTab === 'sources' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <BreakdownCard
              title="Sources des visites"
              rows={(data?.breakdowns.bySource || []).map((r) => ({ ...r, label: SOURCE_LABELS[r.label] || r.label }))}
              total={activeTotal}
            />
            <div className="border border-slate-100 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5 bg-slate-50/60 dark:bg-slate-900/90">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">Activité minute par minute (Heure:Minute)</div>
              {(data?.breakdowns.byMinute || []).length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">En attente d'événements...</p>
              ) : (
                <div className="flex items-end gap-1.5 h-32 pt-2 overflow-x-auto">
                  {(data?.breakdowns.byMinute || []).map((m) => {
                    const max = Math.max(1, ...(data?.breakdowns.byMinute || []).map((x) => x.count));
                    const heightPct = Math.max(12, Math.round((m.count / max) * 100));
                    return (
                      <div key={m.minute} className="flex flex-col items-center gap-1 min-w-[34px] flex-1">
                        <span className="text-[10px] font-mono text-slate-600 tabular-nums">{m.count}</span>
                        <div className="w-full bg-emerald-100 rounded-t-md flex items-end h-20 overflow-hidden">
                          <div className="w-full bg-emerald-600 rounded-t-md" style={{ height: `${heightPct}%` }} />
                        </div>
                        <span className="text-[10px] font-mono text-slate-500 tabular-nums">{m.minute}</span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Live Seconde-par-Seconde Stream Table / Feed */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-900">Journal temps réel (Heure · Minute · Seconde)</h3>
          <span className="text-[11px] font-mono text-slate-500 tabular-nums">
            {filteredLiveEvents.length} événements récents
          </span>
        </div>

        {filteredLiveEvents.length === 0 ? (
          <p className="text-xs text-slate-500 py-6 text-center">
            Aucun visiteur ou clic enregistré sur cette sélection.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {filteredLiveEvents.slice(0, 30).map((ev) => {
              const DeviceIcon =
                ev.deviceType === 'mobile' ? Smartphone : ev.deviceType === 'tablet' ? Tablet : Laptop;
              const isValid = ev.status === 'validated';
              return (
                <div key={ev.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                  <div className="flex items-start sm:items-center gap-2.5 min-w-0">
                    <span className="font-mono text-[11px] font-bold text-slate-700 bg-slate-100 px-2 py-1 rounded-md tabular-nums shrink-0">
                      {formatHms(ev.createdAt)}
                    </span>
                    <span
                      className={`w-2 h-2 rounded-full shrink-0 mt-1.5 sm:mt-0 ${
                        isValid ? 'bg-emerald-500' : 'bg-rose-500'
                      }`}
                    />
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">
                        {ev.countryName} ({ev.countryCode}) · {ev.city || ev.region || '-'}
                        {ev.district ? ` · ${ev.district}` : ''}
                      </div>
                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5">
                        <span className="inline-flex items-center gap-1">
                          <DeviceIcon className="w-3 h-3" /> {DEVICE_LABELS[ev.deviceType] || ev.deviceType} · {ev.osName} · {ev.browserName}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Wifi className="w-3 h-3" /> {ev.connectionType}
                        </span>
                        <span>Source : {SOURCE_LABELS[ev.trafficSource] || ev.trafficSource}</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0 pl-16 sm:pl-0 flex-wrap">
                    {ev.clientName && (
                      <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px] font-bold max-w-[130px] truncate">
                        {ev.clientName}
                      </span>
                    )}
                    <span className="text-[11px] text-slate-500 max-w-[160px] truncate">{ev.campaignTitle}</span>
                    <span
                      className={`px-2 py-0.5 rounded-md text-[11px] font-semibold uppercase ${
                        isValid
                          ? 'bg-emerald-50 text-emerald-700'
                          : 'bg-rose-50 text-rose-700'
                      }`}
                    >
                      {(ev.eventType === 'click'
                        ? 'CLIC'
                        : ev.eventType === 'lead'
                        ? 'CONTACT'
                        : ev.eventType === 'conversion'
                        ? 'VENTE'
                        : ev.eventType)}{' '}
                      · {isValid ? 'OK' : 'Bloqué'}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function BreakdownCard({
  title,
  rows,
  total,
  emptyText = 'Aucune donnée disponible',
}: {
  title: string;
  rows: BreakdownRow[];
  total: number;
  emptyText?: string;
}) {
  return (
    <div className="border border-slate-100 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5 bg-slate-50/50 dark:bg-slate-900/90">
      <div className="text-xs font-bold text-slate-800 dark:text-slate-100">{title}</div>
      {rows.length === 0 ? (
        <p className="text-[11px] text-slate-400 dark:text-slate-400 py-3">{emptyText}</p>
      ) : (
        <div className="space-y-2">
          {rows.slice(0, 6).map((r) => {
            const pct = total > 0 ? Math.round((r.count / total) * 100) : 0;
            return (
              <div key={r.label} className="space-y-1 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-slate-700 dark:text-slate-200 truncate">{r.label}</span>
                  <span className="font-mono font-bold tabular-nums text-slate-900 dark:text-white shrink-0">
                    {r.count} <span className="text-[10px] font-normal text-slate-400">({pct}%)</span>
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.max(4, pct)}%` }} />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
