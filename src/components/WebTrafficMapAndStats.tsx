import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Activity,
  Ban,
  CheckCircle2,
  Fingerprint,
  Globe,
  Layers,
  MapPin,
  Monitor,
  MousePointerClick,
  ShieldAlert,
  Smartphone,
  Sparkles,
  Users,
  ZoomIn,
} from 'lucide-react';
import {
  GeoMatrixLeafletView,
  type GeoMatrixDistrictZone,
  type GeoMatrixLiveEvent,
} from './GeoMatrixLeafletView.tsx';
import {
  GEO_MATRIX_PROFILES,
  resolveCityAtlas,
  type GeoMatrixProfileMode,
  type StoreAnchorConfig,
} from '../lib/geoMatrixCatalog.ts';

export interface GeoCountryRow {
  countryCode: string;
  countryName: string;
  lat: number;
  lng: number;
  impressions?: number;
  clicks: number;
  conversions?: number;
  blocked?: number;
  revenueMinor?: number;
}

export interface WebCampaignBreakdownRow {
  webCampaignId: string;
  campaignTitle: string;
  billingModel: string;
  objective: string;
  impressions: number;
  viewableImpressions: number;
  clicks: number;
  realVisits: number;
  repeatVisits: number;
  conversions: number;
  botsBlocked: number;
  ctrPct: number;
  publisherEarningMinor: number;
  grossSpendMinor: number;
}

export interface WebSiteBreakdownRow {
  websiteId: string;
  domain: string;
  siteName: string;
  sanctionStatus?: string;
  botStrikeCount?: number;
  impressions: number;
  clicks: number;
  blocked: number;
  revenueMinor: number;
}

export interface WebBotAlertRow {
  id: string;
  alertType: string;
  severity: string;
  details: Record<string, unknown>;
  resolved: boolean;
  createdAt: string;
}

export interface WebAnalyticsEventRow {
  id: string;
  requestId?: string;
  webCampaignId?: string | null;
  campaignTitle?: string;
  eventType?: string;
  linkTitle?: string;
  shortCode?: string;
  isBillable?: boolean;
  qualityStatus?: string;
  qualityReason?: string | null;
  countryCode: string;
  city?: string | null;
  district?: string | null;
  deviceType: string;
  deviceOs?: string;
  osName?: string;
  browserName?: string;
  language?: string;
  sessionId?: string | null;
  isRepeatVisit?: boolean;
  visitObjective?: string;
  ageBracket?: string | null;
  gender?: string | null;
  ipAddress?: string | null;
  ispOrAsn?: string | null;
  latencyMs?: number | null;
  webrtcLeak?: boolean;
  vpnRiskScore?: number;
  isBotFlagged?: boolean;
  evidenceSha256?: string | null;
  referrerHost?: string;
  isBot?: boolean;
  siteDomain?: string;
  placementName?: string;
  placementFormat?: string;
  costMinor?: number;
  publisherEarningMinor?: number;
  createdAt: string;
}

export interface SimpleLabelCount {
  label: string;
  count: number;
}

export interface WebAnalyticsPayload {
  ipVisibleToViewer?: boolean;
  summary: {
    totalEvents: number;
    impressions: number;
    viewableImpressions: number;
    clicks: number;
    realVisits?: number;
    repeatVisits?: number;
    conversions: number;
    validCount: number;
    filteredCount: number;
    blockedCount: number;
    botBlockedCount?: number;
    ctrPct: number;
    viewabilityPct: number;
    ecpmMinor: number;
    publisherEarningMinor: number;
    grossSpendMinor: number;
  };
  byCampaign?: WebCampaignBreakdownRow[];
  byCountry: GeoCountryRow[];
  byCity?: Array<{ countryCode: string; city: string; events: number; blocked: number }>;
  byDistrict?: Array<{ countryCode: string; city: string; district: string; events: number }>;
  byDevice: Array<{ device: string; impressions: number; clicks: number }>;
  byOs?: Array<{ os?: string; label?: string; clicks?: number; count?: number }>;
  byBrowser?: SimpleLabelCount[];
  byLanguage?: SimpleLabelCount[];
  byObjective?: SimpleLabelCount[];
  byAgeBracket?: SimpleLabelCount[];
  byGender?: SimpleLabelCount[];
  byFormat?: Array<{ format: string; impressions: number; clicks: number; revenueMinor: number }>;
  bySite?: WebSiteBreakdownRow[];
  dailySeries: Array<{ day: string; impressions?: number; clicks: number; blocked?: number }>;
  botAlerts?: WebBotAlertRow[];
  recentEvents: WebAnalyticsEventRow[];
}

interface Props {
  mode: 'web_ads' | 'smart_links';
  title?: string;
  viewerRole?: 'publisher' | 'advertiser' | 'agency' | 'admin';
  ipVisibleToViewer?: boolean;
  byCountry: GeoCountryRow[];
  byCity?: Array<{ countryCode: string; city: string; events: number; blocked: number }>;
  byDistrict?: Array<{ countryCode: string; city: string; district: string; events: number }>;
  byCampaign?: WebCampaignBreakdownRow[];
  bySite?: WebSiteBreakdownRow[];
  byOs?: Array<{ os?: string; label?: string; clicks?: number; count?: number }>;
  byBrowser?: SimpleLabelCount[];
  byLanguage?: SimpleLabelCount[];
  byObjective?: SimpleLabelCount[];
  byAgeBracket?: SimpleLabelCount[];
  byGender?: SimpleLabelCount[];
  botAlerts?: WebBotAlertRow[];
  dailySeries: Array<{ day: string; impressions?: number; clicks: number; blocked?: number }>;
  byDevice: Array<{ device: string; impressions: number; clicks: number }>;
  byFormat?: Array<{ format: string; impressions: number; clicks: number; revenueMinor: number }>;
  summary?: WebAnalyticsPayload['summary'];
  recentEvents: WebAnalyticsEventRow[];
  currency?: string;
  onSanctionSite?: (websiteId: string, action: 'warning' | 'freeze_payout' | 'suspend' | 'ban' | 'rehabilitate') => void;
}

function StatusBadge({ status, isBot }: { status?: string; isBot?: boolean }) {
  if (isBot || status === 'blocked') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30 whitespace-nowrap">
        <Ban className="w-3 h-3" /> Bot / Bloqué (0)
      </span>
    );
  }
  if (status === 'orange' || status === 'yellow') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 whitespace-nowrap">
        <ShieldAlert className="w-3 h-3" /> {status === 'orange' ? 'Suspect' : 'Doublon'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 whitespace-nowrap">
      <CheckCircle2 className="w-3 h-3" /> Validé
    </span>
  );
}

function SanctionPill({ status, strikes }: { status?: string; strikes?: number }) {
  const s = status || 'none';
  if (s === 'suspended' || s === 'banned') {
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 dark:bg-rose-500/20 text-rose-800 dark:text-rose-300 border border-rose-300 dark:border-rose-500/40 whitespace-nowrap">
        {s === 'banned' ? 'Banni' : 'Suspendu'} · {strikes || 0} strike(s)
      </span>
    );
  }
  if (s === 'payout_frozen') {
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-orange-100 dark:bg-orange-500/20 text-orange-800 dark:text-orange-300 border border-orange-300 dark:border-orange-500/40 whitespace-nowrap">
        Gains gelés (0) · {strikes || 0}
      </span>
    );
  }
  if (s === 'warned' || (strikes || 0) > 0) {
    return (
      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40 whitespace-nowrap">
        Averti · {strikes || 0} strike(s)
      </span>
    );
  }
  return (
    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/30 whitespace-nowrap">
      Sain
    </span>
  );
}

function normalizeLabelRows(rows?: Array<{ os?: string; label?: string; clicks?: number; count?: number }>): SimpleLabelCount[] {
  if (!rows) return [];
  return rows
    .map((r) => ({
      label: String(r.label || r.os || 'Autre'),
      count: Number(r.count ?? r.clicks ?? 0),
    }))
    .filter((r) => r.count > 0);
}

function MiniBarList({ title, rows, accent = 'bg-emerald-500' }: { title: string; rows: SimpleLabelCount[]; accent?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900 p-3.5 space-y-2">
      <div className="text-[11px] font-bold text-slate-200">{title}</div>
      {rows.length === 0 ? (
        <div className="text-[11px] text-slate-500">En attente de données</div>
      ) : (
        <div className="space-y-1.5">
          {rows.slice(0, 6).map((row) => (
            <div key={row.label} className="space-y-0.5">
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-slate-300 truncate pr-2">{row.label}</span>
                <span className="text-slate-400 font-mono tabular-nums">{row.count.toLocaleString('fr-FR')}</span>
              </div>
              <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                <div className={`h-full rounded-full ${accent}`} style={{ width: `${Math.max(5, Math.round((row.count / max) * 100))}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function WebTrafficMapAndStats({
  mode,
  title,
  viewerRole = 'publisher',
  ipVisibleToViewer,
  byCountry,
  byCity = [],
  byDistrict = [],
  byCampaign = [],
  bySite = [],
  byOs,
  byBrowser = [],
  byLanguage = [],
  byObjective = [],
  byAgeBracket = [],
  byGender = [],
  botAlerts = [],
  dailySeries,
  byDevice,
  byFormat,
  summary,
  recentEvents,
  currency = 'XOF',
  onSanctionSite,
}: Props) {
  // Strict RBAC: raw IP is NEVER shown to Publishers regardless of payload
  const showRawIp = viewerRole !== 'publisher' && Boolean(ipVisibleToViewer);

  const [mapView, setMapView] = useState<'geo_matrix_hd' | 'world'>('geo_matrix_hd');
  const [profileMode, setProfileMode] = useState<GeoMatrixProfileMode>('retail_store');
  const [selectedHubId, setSelectedHubId] = useState<string | null>(null);
  const [selectedDistrictFilter, setSelectedDistrictFilter] = useState<string | null>(null);
  const [storeAnchor, setStoreAnchor] = useState<StoreAnchorConfig | null>(null);

  const primaryCountry = useMemo(
    () => byCity[0]?.countryCode || byCountry[0]?.countryCode || 'BJ',
    [byCity, byCountry]
  );
  const primaryCity = useMemo(
    () => byCity[0]?.city || byDistrict[0]?.city || (primaryCountry === 'CI' ? 'Abidjan' : primaryCountry === 'SN' ? 'Dakar' : primaryCountry === 'CM' ? 'Douala' : 'Cotonou'),
    [byCity, byDistrict, primaryCountry]
  );

  const [hdCity, setHdCity] = useState(primaryCity);
  useEffect(() => {
    if (byCity.length > 0 && !byCity.some((c) => c.city === hdCity)) {
      setHdCity(byCity[0].city);
    }
  }, [byCity, hdCity]);

  const layers = useMemo(() => GEO_MATRIX_PROFILES[profileMode].defaultLayers, [profileMode]);

  const cityAtlas = useMemo(() => resolveCityAtlas(hdCity, primaryCountry), [hdCity, primaryCountry]);
  const fallbackCountryGeo = useMemo(
    () => byCountry.find((c) => c.countryCode === primaryCountry) || byCountry[0],
    [byCountry, primaryCountry]
  );
  const fallbackCenter: [number, number] = cityAtlas?.center ?? [fallbackCountryGeo?.lat ?? 6.37, fallbackCountryGeo?.lng ?? 2.39];

  const districtZones: GeoMatrixDistrictZone[] = useMemo(() => {
    const sourceDistricts = byDistrict.length > 0
      ? byDistrict
      : byCity.map((c) => ({
          countryCode: c.countryCode,
          city: c.city,
          district: 'Centre Urbain',
          events: c.events,
        }));

    return sourceDistricts.map((d, idx) => {
      const atlas = resolveCityAtlas(d.city || hdCity, d.countryCode || primaryCountry);
      const center = atlas?.center ?? fallbackCenter;
      const hubs = atlas?.hubs ?? [];
      const hub = hubs.find((h) => h.name.toLowerCase().includes(d.district.toLowerCase())) || (hubs.length > 0 ? hubs[idx % hubs.length] : undefined);
      const lat = hub ? hub.lat : center[0] + (idx % 3 - 1) * 0.012;
      const lng = hub ? hub.lng : center[1] + (Math.floor(idx / 3) % 3 - 1) * 0.012;
      const matchingBlocked = recentEvents.filter(
        (ev) => (ev.district || 'Centre Urbain').toLowerCase() === d.district.toLowerCase() && (ev.isBotFlagged || ev.isBot || ev.qualityStatus === 'blocked')
      ).length;
      return {
        key: `${d.countryCode}|${d.city}|${d.district}`,
        countryCode: d.countryCode,
        city: d.city || atlas?.cityName || hdCity,
        district: d.district,
        totalCount: d.events,
        validatedCount: Math.max(0, d.events - matchingBlocked),
        blockedCount: matchingBlocked,
        recentCount: d.events,
        lat,
        lng,
        channels: { web_partner: d.events },
      };
    });
  }, [byDistrict, byCity, hdCity, primaryCountry, recentEvents, fallbackCenter]);

  const geoLiveEvents: GeoMatrixLiveEvent[] = useMemo(() => {
    return recentEvents.slice(0, 80).map((ev, idx) => {
      const countryGeo = byCountry.find((c) => c.countryCode === ev.countryCode);
      const atlas = resolveCityAtlas(ev.city || hdCity, ev.countryCode || primaryCountry);
      const center = atlas?.center ?? [countryGeo?.lat ?? fallbackCenter[0], countryGeo?.lng ?? fallbackCenter[1]];
      const hubs = atlas?.hubs ?? [];
      const matchedHub = ev.district
        ? hubs.find((h) => h.name.toLowerCase().includes(ev.district!.toLowerCase()))
        : undefined;
      const jitterLat = ((idx % 7) - 3) * 0.0025;
      const jitterLng = ((Math.floor(idx / 7) % 7) - 3) * 0.0025;
      return {
        id: ev.id,
        subscriberRef: ev.sessionId ? `S-${ev.sessionId.slice(-6)}` : null,
        campaignId: ev.webCampaignId || ev.shortCode || 'direct',
        campaignTitle: ev.campaignTitle || ev.linkTitle || ev.siteDomain || 'Trafic Web',
        publisherName: ev.siteDomain || null,
        eventType: ev.eventType || 'click',
        status: ev.isBotFlagged || ev.isBot || ev.qualityStatus === 'blocked' ? 'blocked' : ev.qualityStatus === 'green' || !ev.qualityStatus ? 'validated' : 'suspicious',
        countryCode: ev.countryCode,
        countryName: countryGeo?.countryName || ev.countryCode,
        city: ev.city || atlas?.cityName || hdCity,
        district: ev.district || matchedHub?.name || 'Centre Urbain',
        lat: (matchedHub ? matchedHub.lat : center[0]) + jitterLat,
        lng: (matchedHub ? matchedHub.lng : center[1]) + jitterLng,
        trafficSource: 'web_partner',
        deviceType: ev.deviceType || 'mobile',
        createdAt: ev.createdAt,
      };
    });
  }, [recentEvents, byCountry, hdCity, primaryCountry, fallbackCenter]);

  const mapRef = useRef<HTMLDivElement | null>(null);
  const leafletInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (mapView !== 'world') {
      if (leafletInstanceRef.current) {
        leafletInstanceRef.current.remove();
        leafletInstanceRef.current = null;
        layerGroupRef.current = null;
      }
      return;
    }
    if (!mapRef.current || leafletInstanceRef.current) return;
    const map = L.map(mapRef.current, {
      center: [10, 4],
      zoom: 3,
      minZoom: 2,
      maxZoom: 14,
      scrollWheelZoom: false,
      attributionControl: true,
    });
    L.tileLayer('/api/v1/public/map-tiles/dark_all/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO',
      maxZoom: 19,
    }).addTo(map);
    layerGroupRef.current = L.layerGroup().addTo(map);
    leafletInstanceRef.current = map;

    const timer = window.setTimeout(() => {
      try { map.invalidateSize(); } catch {}
    }, 150);

    return () => {
      window.clearTimeout(timer);
      map.remove();
      leafletInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, [mapView]);

  useEffect(() => {
    const map = leafletInstanceRef.current;
    const group = layerGroupRef.current;
    if (!map || !group || mapView !== 'world') return;
    group.clearLayers();

    const bounds: Array<[number, number]> = [];
    for (const row of byCountry) {
      if (!Number.isFinite(row.lat) || !Number.isFinite(row.lng)) continue;
      const metric = mode === 'web_ads' ? (row.impressions || 0) + row.clicks : row.clicks;
      const radius = Math.min(28, Math.max(7, Math.sqrt(Math.max(1, metric)) * 3.5));
      const color = (row.blocked || 0) > metric && metric === 0 ? '#f43f5e' : '#10b981';

      const circle = L.circleMarker([row.lat, row.lng], {
        radius,
        color,
        fillColor: color,
        fillOpacity: 0.45,
        weight: 2,
      });

      const popupEl = document.createElement('div');
      popupEl.style.cssText = 'font-family:system-ui,sans-serif;font-size:12px;min-width:150px;color:#0f172a';
      const titleEl = document.createElement('div');
      titleEl.style.cssText = 'font-weight:800;margin-bottom:4px';
      titleEl.textContent = `${row.countryName} (${row.countryCode})`;
      popupEl.appendChild(titleEl);
      const l1 = document.createElement('div');
      l1.textContent = mode === 'web_ads'
        ? `Impressions : ${(row.impressions || 0).toLocaleString('fr-FR')}`
        : `Clics totaux : ${row.clicks.toLocaleString('fr-FR')}`;
      const l2 = document.createElement('div');
      l2.textContent = mode === 'web_ads'
        ? `Clics valides : ${row.clicks.toLocaleString('fr-FR')}`
        : `Bots bloqués : ${(row.blocked || 0).toLocaleString('fr-FR')}`;
      popupEl.appendChild(l1);
      popupEl.appendChild(l2);
      if (mode === 'web_ads') {
        const l3 = document.createElement('div');
        l3.textContent = `Conversions : ${(row.conversions || 0).toLocaleString('fr-FR')}`;
        const l4 = document.createElement('div');
        l4.textContent = `Bots / bloqués : ${(row.blocked || 0).toLocaleString('fr-FR')}`;
        popupEl.appendChild(l3);
        popupEl.appendChild(l4);
      }
      circle.bindPopup(popupEl);
      circle.addTo(group);
      bounds.push([row.lat, row.lng]);
    }

    if (bounds.length === 1) {
      map.setView(bounds[0], 5);
    } else if (bounds.length > 1) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 6 });
    }
  }, [byCountry, mode, mapView]);

  const filteredEvents = useMemo(() => {
    if (!selectedDistrictFilter) return recentEvents;
    return recentEvents.filter((ev) => (ev.district || '').toLowerCase() === selectedDistrictFilter.toLowerCase());
  }, [recentEvents, selectedDistrictFilter]);

  const normalizedOs = useMemo(() => normalizeLabelRows(byOs), [byOs]);
  const maxDaily = Math.max(
    1,
    ...dailySeries.map((d) => (mode === 'web_ads' ? (d.impressions || 0) + d.clicks : d.clicks))
  );

  return (
    <div className="space-y-4">
      {title && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
            <Globe className="w-4 h-4 text-emerald-500" />
            {title}
          </div>
          <div className="flex items-center gap-1.5 text-[10.5px] font-bold">
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-500/30">
              <Fingerprint className="w-3 h-3" /> Scellé SHA-256
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-500/15 text-sky-800 dark:text-sky-300 border border-sky-300 dark:border-sky-500/30">
              {showRawIp ? 'IP visible (Annonceur / Agence / Admin)' : 'IP masquée (confidentialité Éditeur)'}
            </span>
          </div>
        </div>
      )}

      {summary && mode === 'web_ads' && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 tabular-nums">
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
            <div className="text-[11px] text-slate-400">Impressions valides</div>
            <div className="text-xl font-black text-white mt-0.5">{summary.impressions.toLocaleString('fr-FR')}</div>
            <div className="text-[11px] text-emerald-400">Visibilité : {summary.viewabilityPct}%</div>
          </div>
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
            <div className="text-[11px] text-slate-400">Visites réelles / Revisites</div>
            <div className="text-xl font-black text-white mt-0.5">
              {(summary.realVisits ?? summary.clicks).toLocaleString('fr-FR')}
            </div>
            <div className="text-[11px] text-sky-400">
              Revisites : {(summary.repeatVisits ?? 0).toLocaleString('fr-FR')}
            </div>
          </div>
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
            <div className="text-[11px] text-slate-400">Clics valides</div>
            <div className="text-xl font-black text-white mt-0.5">{summary.clicks.toLocaleString('fr-FR')}</div>
            <div className="text-[11px] text-sky-400">CTR : {summary.ctrPct}%</div>
          </div>
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
            <div className="text-[11px] text-slate-400">Conversions</div>
            <div className="text-xl font-black text-white mt-0.5">{summary.conversions.toLocaleString('fr-FR')}</div>
            <div className="text-[11px] text-emerald-400">eCPM : {summary.ecpmMinor.toLocaleString('fr-FR')} {currency}</div>
          </div>
          <div className="rounded-xl bg-slate-900 border border-rose-500/30 p-3">
            <div className="text-[11px] text-rose-300">Bots & VPN bloqués</div>
            <div className="text-xl font-black text-rose-400 mt-0.5">
              {(summary.botBlockedCount ?? summary.blockedCount).toLocaleString('fr-FR')}
            </div>
            <div className="text-[11px] text-rose-300/80">
              {summary.filteredCount.toLocaleString('fr-FR')} filtrés · payés 0 {currency}
            </div>
          </div>
        </div>
      )}

      {/* Unified Geo-Matrix Pro Map Container */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-bold text-slate-200 flex items-center gap-2">
            <ZoomIn className="w-4 h-4 text-emerald-400" />
            WhatsAds Geo-Matrix Pro — {byCountry.length} pays · {byCity.length || districtZones.length} zones locales
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setMapView('geo_matrix_hd')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 ${
                mapView === 'geo_matrix_hd' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <MapPin className="w-3 h-3" /> Loupe HD Quartiers
            </button>
            <button
              type="button"
              onClick={() => setMapView('world')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer inline-flex items-center gap-1 ${
                mapView === 'world' ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              <Globe className="w-3 h-3" /> Vue Monde
            </button>
            {mapView === 'geo_matrix_hd' && (
              <select
                value={profileMode}
                onChange={(e) => setProfileMode(e.target.value as GeoMatrixProfileMode)}
                className="px-2 py-1 rounded-lg bg-slate-900 border border-slate-700 text-[11px] font-semibold text-slate-200"
              >
                <option value="retail_store">Boutique / Isochrones 5–30 min</option>
                <option value="restaurant_delivery">Restaurant / Local</option>
                <option value="local_creator">Quartiers & Polygones</option>
                <option value="ecommerce_brand">E-Commerce & Pays</option>
              </select>
            )}
          </div>
        </div>

        {mapView === 'geo_matrix_hd' ? (
          <div className="p-2 bg-slate-950 space-y-2">
            {byCity.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5 px-2 pt-1">
                <span className="text-[10.5px] font-semibold text-slate-400">Villes détectées :</span>
                {byCity.slice(0, 8).map((c) => (
                  <button
                    key={`${c.countryCode}-${c.city}`}
                    type="button"
                    onClick={() => {
                      setHdCity(c.city);
                      setSelectedDistrictFilter(null);
                    }}
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-bold cursor-pointer ${
                      hdCity === c.city
                        ? 'bg-emerald-500/20 border border-emerald-400 text-emerald-300'
                        : 'bg-slate-900 border border-slate-800 text-slate-300'
                    }`}
                  >
                    {c.city} ({c.events})
                  </button>
                ))}
              </div>
            )}
            <GeoMatrixLeafletView
              city={cityAtlas?.cityName || hdCity}
              countryCode={primaryCountry}
              profileMode={profileMode}
              layers={layers}
              storeAnchor={storeAnchor}
              districtZones={districtZones}
              liveEvents={geoLiveEvents}
              selectedHubId={selectedHubId}
              onSelectHubId={setSelectedHubId}
              onUpdateStoreAnchor={setStoreAnchor}
              selectedDistrictFilter={selectedDistrictFilter}
              onSelectDistrict={setSelectedDistrictFilter}
            />
          </div>
        ) : (
          <div ref={mapRef} className="w-full h-[340px] bg-slate-900 z-0" />
        )}
      </div>

      {/* Campaign-level breakdown (Advertiser / Agency / Publisher / Admin) */}
      {byCampaign.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-800 text-xs font-bold text-slate-200 flex items-center gap-2">
            <Layers className="w-4 h-4 text-emerald-400" />
            Performance détaillée par campagne ({byCampaign.length})
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-[11px] text-left">
              <thead className="bg-slate-950/80 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-3 py-2">Campagne</th>
                  <th className="px-3 py-2">Modèle</th>
                  <th className="px-3 py-2 text-right">Imp. / Vues</th>
                  <th className="px-3 py-2 text-right">Réelles / Revisites</th>
                  <th className="px-3 py-2 text-right">Clics (CTR)</th>
                  <th className="px-3 py-2 text-right">Conv.</th>
                  <th className="px-3 py-2 text-right">Bots bloqués</th>
                  <th className="px-3 py-2 text-right">
                    {viewerRole === 'publisher' ? 'Gain net' : 'Dépense brute'}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 tabular-nums">
                {byCampaign.map((c) => (
                  <tr key={c.webCampaignId} className="hover:bg-slate-800/40">
                    <td className="px-3 py-2 font-bold text-slate-100">{c.campaignTitle}</td>
                    <td className="px-3 py-2 text-slate-400">{c.billingModel} · {c.objective}</td>
                    <td className="px-3 py-2 text-right text-slate-300">
                      {c.impressions.toLocaleString('fr-FR')} / {c.viewableImpressions.toLocaleString('fr-FR')}
                    </td>
                    <td className="px-3 py-2 text-right text-sky-300">
                      {c.realVisits.toLocaleString('fr-FR')} / {c.repeatVisits.toLocaleString('fr-FR')}
                    </td>
                    <td className="px-3 py-2 text-right text-emerald-400 font-semibold">
                      {c.clicks.toLocaleString('fr-FR')} ({c.ctrPct}%)
                    </td>
                    <td className="px-3 py-2 text-right text-slate-300">{c.conversions.toLocaleString('fr-FR')}</td>
                    <td className="px-3 py-2 text-right text-rose-400 font-bold">{c.botsBlocked.toLocaleString('fr-FR')}</td>
                    <td className="px-3 py-2 text-right text-white font-bold">
                      {(viewerRole === 'publisher' ? c.publisherEarningMinor : c.grossSpendMinor).toLocaleString('fr-FR')} {currency}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Bot Alerts & Site Sanction Status */}
      {(botAlerts.length > 0 || bySite.some((s) => (s.botStrikeCount || 0) > 0 || (s.sanctionStatus && s.sanctionStatus !== 'none'))) && (
        <div className="rounded-xl border border-rose-300 dark:border-rose-500/35 bg-rose-50 dark:bg-rose-950/30 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-extrabold text-rose-800 dark:text-rose-300 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4" />
              Bouclier Anti-Bot & Sanctions Web ({botAlerts.length} alerte(s) récente(s))
            </div>
            <span className="text-[10.5px] font-bold text-rose-700 dark:text-rose-200/90">
              Tout trafic bot / boost / VPN est payé 0 {currency} et entraîne avertissement ou suspension
            </span>
          </div>

          {bySite.filter((s) => (s.botStrikeCount || 0) > 0 || (s.sanctionStatus && s.sanctionStatus !== 'none')).length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-rose-500/20 bg-slate-950/60">
              <table className="w-full text-[11px] text-left">
                <thead className="bg-slate-900/90 text-slate-400 uppercase text-[10px]">
                  <tr>
                    <th className="px-3 py-2">Site</th>
                    <th className="px-3 py-2">Statut / Sanctions</th>
                    <th className="px-3 py-2 text-right">Bots bloqués</th>
                    {onSanctionSite && <th className="px-3 py-2 text-right">Actions Admin</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {bySite
                    .filter((s) => (s.botStrikeCount || 0) > 0 || (s.sanctionStatus && s.sanctionStatus !== 'none'))
                    .map((s) => (
                      <tr key={s.websiteId}>
                        <td className="px-3 py-2 font-bold text-white">{s.domain}</td>
                        <td className="px-3 py-2">
                          <SanctionPill status={s.sanctionStatus} strikes={s.botStrikeCount} />
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-rose-400 font-bold">{s.blocked}</td>
                        {onSanctionSite && (
                          <td className="px-3 py-2 text-right space-x-1 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => onSanctionSite(s.websiteId, 'warning')}
                              className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px] font-bold cursor-pointer"
                            >
                              Avertir
                            </button>
                            <button
                              type="button"
                              onClick={() => onSanctionSite(s.websiteId, 'freeze_payout')}
                              className="px-2 py-0.5 rounded bg-orange-500/20 text-orange-300 text-[10px] font-bold cursor-pointer"
                            >
                              Geler 0 {currency}
                            </button>
                            <button
                              type="button"
                              onClick={() => onSanctionSite(s.websiteId, 'suspend')}
                              className="px-2 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[10px] font-bold cursor-pointer"
                            >
                              Suspendre
                            </button>
                            <button
                              type="button"
                              onClick={() => onSanctionSite(s.websiteId, 'rehabilitate')}
                              className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-bold cursor-pointer"
                            >
                              Réhabiliter
                            </button>
                          </td>
                        )}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}

          {botAlerts.length > 0 && (
            <div className="space-y-1.5 max-h-40 overflow-y-auto">
              {botAlerts.slice(0, 8).map((a) => (
                <div key={a.id} className="rounded-lg bg-white dark:bg-slate-950/70 border border-rose-200 dark:border-rose-500/20 px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div>
                    <span className="font-bold text-rose-700 dark:text-rose-300">{a.alertType}</span>
                    <span className="text-slate-600 dark:text-slate-400 ml-2">
                      {String(a.details?.reason || a.details?.domain || a.details?.message || `Trafic frauduleux bloqué à 0 ${currency}`)}
                    </span>
                  </div>
                  <span className="font-mono text-[10px] text-slate-500">
                    {new Date(a.createdAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Daily Trend + Device/Format */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4">
          <div className="text-xs font-bold text-slate-200 flex items-center gap-2 mb-3">
            <Activity className="w-4 h-4 text-emerald-400" />
            Évolution journalière (14 derniers jours)
          </div>
          {dailySeries.length === 0 ? (
            <p className="text-xs text-slate-500">Aucune donnée quotidienne disponible.</p>
          ) : (
            <div className="space-y-1.5">
              {dailySeries.map((d) => {
                const value = mode === 'web_ads' ? (d.impressions || 0) + d.clicks : d.clicks;
                const pct = Math.max(4, Math.round((value / maxDaily) * 100));
                return (
                  <div key={d.day} className="flex items-center gap-2 text-[11px]">
                    <span className="w-20 text-slate-400 font-mono shrink-0">{d.day.slice(5)}</span>
                    <div className="flex-1 h-4 bg-slate-800 rounded-md overflow-hidden">
                      <div className="h-full bg-emerald-500/80 rounded-md" style={{ width: `${pct}%` }} />
                    </div>
                    <span className="w-28 text-right text-slate-200 font-semibold shrink-0 tabular-nums">
                      {mode === 'web_ads'
                        ? `${d.impressions || 0} imp / ${d.clicks} cl.`
                        : `${d.clicks} clics`}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-4">
          <div>
            <div className="text-xs font-bold text-slate-200 mb-2">Appareils</div>
            <div className="grid grid-cols-2 gap-2">
              {byDevice.length === 0 ? (
                <p className="text-xs text-slate-500 col-span-2">Aucune donnée appareil.</p>
              ) : (
                byDevice.map((dev) => (
                  <div key={dev.device} className="rounded-lg bg-slate-950 border border-slate-800 p-2.5 flex items-center gap-2.5">
                    {dev.device === 'mobile' ? (
                      <Smartphone className="w-4 h-4 text-emerald-400" />
                    ) : (
                      <Monitor className="w-4 h-4 text-sky-400" />
                    )}
                    <div>
                      <div className="text-xs font-bold text-white capitalize">{dev.device}</div>
                      <div className="text-[10px] text-slate-400">
                        {mode === 'web_ads'
                          ? `${dev.impressions || 0} imp • ${dev.clicks} clics`
                          : `${dev.clicks} clics`}
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>

          {byFormat && byFormat.length > 0 && (
            <div>
              <div className="text-xs font-bold text-slate-200 mb-2">Performance par format</div>
              <div className="space-y-1.5">
                {byFormat.map((f) => (
                  <div key={f.format} className="flex items-center justify-between text-xs bg-slate-950/70 rounded-lg px-3 py-1.5 border border-slate-800/80">
                    <span className="font-semibold text-slate-200 capitalize">{f.format}</span>
                    <span className="text-slate-400">
                      {f.impressions} imp • {f.clicks} clics • <span className="text-emerald-400 font-bold">{f.revenueMinor} {currency}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Audience, Tech & Demographic Breakdowns */}
      {(normalizedOs.length > 0 || byBrowser.length > 0 || byLanguage.length > 0 || byObjective.length > 0 || byAgeBracket.length > 0 || byGender.length > 0) && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
          <MiniBarList title="Systèmes d’exploitation (OS)" rows={normalizedOs} accent="bg-sky-500" />
          <MiniBarList title="Navigateurs" rows={byBrowser} accent="bg-indigo-500" />
          <MiniBarList title="Langues" rows={byLanguage} accent="bg-emerald-500" />
          <MiniBarList title="Objectifs de visite" rows={byObjective} accent="bg-amber-500" />
          <MiniBarList title="Tranches d’âge (agrégées)" rows={byAgeBracket} accent="bg-violet-500" />
          <MiniBarList title="Genre (agrégé)" rows={byGender} accent="bg-pink-500" />
        </div>
      )}

      {/* Detailed Country Table */}
      {byCountry.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-800 text-xs font-bold text-slate-200 flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-400" />
            Répartition détaillée par pays
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950/80 text-slate-400 uppercase text-[10px]">
                <tr>
                  <th className="px-3 py-2">Pays</th>
                  {mode === 'web_ads' && <th className="px-3 py-2 text-right">Impressions</th>}
                  <th className="px-3 py-2 text-right">Clics</th>
                  {mode === 'web_ads' && <th className="px-3 py-2 text-right">Conversions</th>}
                  <th className="px-3 py-2 text-right">Bots / Bloqués</th>
                  {mode === 'web_ads' && <th className="px-3 py-2 text-right">Revenu</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80 tabular-nums">
                {byCountry.map((c) => (
                  <tr key={c.countryCode} className="hover:bg-slate-800/40">
                    <td className="px-3 py-2 font-semibold text-slate-200">{c.countryName} ({c.countryCode})</td>
                    {mode === 'web_ads' && <td className="px-3 py-2 text-right text-slate-300">{(c.impressions || 0).toLocaleString('fr-FR')}</td>}
                    <td className="px-3 py-2 text-right text-emerald-400 font-semibold">{c.clicks.toLocaleString('fr-FR')}</td>
                    {mode === 'web_ads' && <td className="px-3 py-2 text-right text-slate-300">{(c.conversions || 0).toLocaleString('fr-FR')}</td>}
                    <td className="px-3 py-2 text-right text-rose-400">{(c.blocked || 0).toLocaleString('fr-FR')}</td>
                    {mode === 'web_ads' && <td className="px-3 py-2 text-right text-white font-bold">{(c.revenueMinor || 0).toLocaleString('fr-FR')} {currency}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Forensic Event Log */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-800 text-xs font-bold text-slate-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <MousePointerClick className="w-4 h-4 text-emerald-400" />
            Journal forensique en direct ({filteredEvents.length})
            {selectedDistrictFilter && (
              <button
                type="button"
                onClick={() => setSelectedDistrictFilter(null)}
                className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] cursor-pointer"
              >
                Quartier : {selectedDistrictFilter} ×
              </button>
            )}
          </div>
          <span className="text-[10px] text-slate-400 inline-flex items-center gap-1">
            <Sparkles className="w-3 h-3 text-emerald-400" /> Preuve SHA-256 · Anti-VPN/WebRTC
          </span>
        </div>
        <div className="overflow-x-auto max-h-80 overflow-y-auto">
          <table className="w-full text-[11px] text-left">
            <thead className="bg-slate-950/80 text-slate-400 uppercase text-[10px] sticky top-0">
              <tr>
                <th className="px-3 py-2">Heure</th>
                <th className="px-3 py-2">{mode === 'web_ads' ? 'Site / Campagne' : 'Lien / OS'}</th>
                <th className="px-3 py-2">Localisation</th>
                <th className="px-3 py-2">Appareil & Langue</th>
                <th className="px-3 py-2">Visite / Objectif</th>
                {showRawIp && <th className="px-3 py-2">IP (Restreint)</th>}
                <th className="px-3 py-2">Statut / VPN</th>
                <th className="px-3 py-2">SHA-256</th>
                <th className="px-3 py-2">{mode === 'web_ads' ? 'Motif / Gain' : 'Référent'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredEvents.length === 0 ? (
                <tr>
                  <td colSpan={showRawIp ? 9 : 8} className="px-3 py-5 text-center text-slate-500">
                    Aucun événement enregistré pour le moment.
                  </td>
                </tr>
              ) : (
                filteredEvents.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-800/30">
                    <td className="px-3 py-1.5 text-slate-400 font-mono whitespace-nowrap">
                      {new Date(ev.createdAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="px-3 py-1.5 text-slate-200">
                      {mode === 'web_ads' ? (
                        <div>
                          <div className="font-semibold">{ev.siteDomain || '—'}</div>
                          <div className="text-[10px] text-slate-400">{ev.campaignTitle || ev.eventType}</div>
                        </div>
                      ) : (
                        <div>
                          <div className="font-semibold">{ev.linkTitle || ev.shortCode}</div>
                          <div className="text-[10px] text-slate-400">{ev.deviceOs || ev.osName}</div>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-slate-300 whitespace-nowrap">
                      <span className="font-mono font-bold">{ev.countryCode}</span>
                      {(ev.city || ev.district) && (
                        <div className="text-[10px] text-slate-400">
                          {[ev.city, ev.district].filter(Boolean).join(' · ')}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-slate-300 whitespace-nowrap">
                      <div>{ev.osName || ev.deviceOs || ev.deviceType} · {ev.browserName || 'Web'}</div>
                      <div className="text-[10px] text-slate-400">
                        {ev.language || 'fr'}{ev.latencyMs != null ? ` · ${ev.latencyMs}ms` : ''}
                      </div>
                    </td>
                    <td className="px-3 py-1.5 text-slate-300 whitespace-nowrap">
                      <span className={`text-[10px] font-bold ${ev.isRepeatVisit ? 'text-sky-400' : 'text-emerald-400'}`}>
                        {ev.isRepeatVisit ? 'Revisite' : 'Visite réelle'}
                      </span>
                      <div className="text-[10px] text-slate-400">{ev.visitObjective || 'discovery'}</div>
                    </td>
                    {showRawIp && (
                      <td className="px-3 py-1.5 font-mono text-[10.5px] text-sky-300 whitespace-nowrap">
                        {ev.ipAddress || '—'}
                      </td>
                    )}
                    <td className="px-3 py-1.5 space-y-0.5">
                      <StatusBadge status={ev.qualityStatus} isBot={ev.isBotFlagged || ev.isBot} />
                      {(ev.webrtcLeak || (ev.vpnRiskScore || 0) >= 40) && (
                        <div className="text-[9.5px] text-rose-300 font-bold">
                          {ev.webrtcLeak ? 'Fuite WebRTC' : `Risque VPN ${ev.vpnRiskScore}%`}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-1.5 font-mono text-[10px] text-slate-400 whitespace-nowrap" title={ev.evidenceSha256 || ''}>
                      {ev.evidenceSha256 ? `${ev.evidenceSha256.slice(0, 10)}…` : '—'}
                    </td>
                    <td className="px-3 py-1.5 text-slate-300">
                      {mode === 'web_ads'
                        ? ev.qualityReason || (ev.publisherEarningMinor ? `+${ev.publisherEarningMinor} ${currency}` : ev.isBillable ? 'Facturable' : 'Non facturable')
                        : ev.referrerHost || 'direct'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
