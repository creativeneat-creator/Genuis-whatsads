import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Award,
  Building2,
  Check,
  ChevronRight,
  Clock,
  Copy,
  Download,
  Flame,
  Globe,
  Laptop,
  Layers,
  MapPin,
  Navigation,
  Radio,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  Tablet,
  UserCheck,
  Users,
  Utensils,
  Wifi,
  X,
  Zap,
  ZoomIn,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { latLngToSvgXY, MAP_REGION_VIEWBOXES, WORLD_LANDMASS_PATHS, type MapRegionFocus } from '../lib/worldMapPaths.ts';
import { OTHER_COUNTRIES, PRIORITY_COUNTRIES } from '../lib/targetingCatalog.ts';
import {
  GEO_MATRIX_PROFILES,
  resolveCityAtlas,
  type GeoMatrixLayerConfig,
  type GeoMatrixProfileMode,
  type GeoMatrixUserPrefs,
  type StoreAnchorConfig,
} from '../lib/geoMatrixCatalog.ts';
import { GeoMatrixLeafletView, type GeoMatrixDistrictZone } from './GeoMatrixLeafletView.tsx';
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
  subscriberRef?: string | null;
  ipHash?: string | null;
  campaignId: string;
  campaignTitle: string;
  clientId?: string | null;
  clientName?: string | null;
  publisherId?: string | null;
  publisherName: string | null;
  eventType: string;
  status: string;
  rejectionReason: string | null;
  isBotFlagged?: boolean;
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
  eventDomain?: string;
  referrerHost: string | null;
  ispOrAsn?: string | null;
  latencyMs?: number | null;
  webrtcLeak?: boolean;
  browserTimezone?: string | null;
  browserLocale?: string | null;
  vpnRiskScore?: number | null;
  createdAt: string;
}

interface BreakdownRow {
  label: string;
  count: number;
}

interface AudiencePassportData {
  totalVerifiedInteractions: number;
  totalBlockedSpoofs: number;
  localAnchorScorePct: number;
  dominantZoneLabel: string | null;
  calibrationUrl: string | null;
  certifiedBadges: Array<{
    badgeLabel: string;
    district: string;
    city: string;
    countryCode: string;
    sharePct: number;
    interactionsCount: number;
    certifiedAt: string;
  }>;
  districtBreakdown: Array<{
    key: string;
    countryCode: string;
    city: string;
    district: string;
    count: number;
    pct: number;
    channels: Record<string, number>;
  }>;
  channelSummary: Array<{
    channel: string;
    validatedCount: number;
    blockedCount: number;
    countriesCount: number;
    topZoneLabel: string;
    topZoneSharePct: number;
    footprintType: string;
  }>;
  localCertifiedCreators: Array<{
    publisherId: string;
    publicName: string;
    avatarUrl: string | null;
    countryCode: string;
    city: string | null;
    district: string | null;
    trustScore: number;
    publisherTier: string;
    declaredAudienceSize: number;
    calibrationClicks: number;
    badges: Array<{
      badgeLabel: string;
      district: string;
      city: string;
      countryCode: string;
      sharePct: number;
      interactionsCount: number;
      certifiedAt: string;
    }>;
  }>;
}

interface WorldTrafficClientSummary {
  clientId: string;
  clientName: string;
  totalEvents: number;
  uniqueSpectators: number;
  validatedImpressions: number;
  validatedClicks: number;
  validatedLeads: number;
  validatedConversions: number;
  blockedEvents: number;
  topCity: string;
  lastSeenAt: string;
}

interface WorldTrafficSpectatorProfile {
  spectatorId: string;
  subscriberRef: string;
  ipHash: string | null;
  countryCode: string;
  countryName: string;
  region: string;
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
  totalEvents: number;
  validatedImpressions: number;
  validatedClicks: number;
  validatedLeads: number;
  validatedConversions: number;
  blockedEvents: number;
  firstSeenAt: string;
  lastSeenAt: string;
  clients: Array<{ clientId: string | null; clientName: string; count: number }>;
  campaigns: Array<{ campaignId: string; campaignTitle: string; count: number }>;
  publishers: Array<{ publisherId: string; publisherName: string; count: number }>;
  recentActions: Array<{
    id: string;
    eventType: string;
    status: string;
    rejectionReason: string | null;
    campaignTitle: string;
    clientName: string | null;
    publisherName: string | null;
    city: string;
    district: string | null;
    createdAt: string;
  }>;
}

interface WorldTrafficPayload {
  scope: string;
  domainScope?: 'all' | 'social' | 'web_ads' | 'smart_links' | 'local_commerce';
  generatedAt: string;
  geoMatrixPrefs?: GeoMatrixUserPrefs;
  domainSummary?: {
    all: number;
    social: number;
    web_ads: number;
    smart_links: number;
    local_commerce?: number;
    bySource: Record<string, number>;
  };
  summary: {
    totalEvents: number;
    uniqueSpectators?: number;
    activeLast5Min: number;
    activeLast60Sec: number;
    validatedImpressions?: number;
    validatedClicks: number;
    validatedLeads: number;
    validatedConversions: number;
    blockedEvents: number;
    uniqueCountries: number;
    uniqueCities: number;
  };
  points: WorldTrafficPoint[];
  districtZones?: GeoMatrixDistrictZone[];
  audiencePassport?: AudiencePassportData;
  liveEvents: WorldTrafficEvent[];
  byClient?: WorldTrafficClientSummary[];
  spectatorProfiles?: WorldTrafficSpectatorProfile[];
  campaigns: Array<{
    id: string;
    title: string;
    client_id?: string | null;
    client_name?: string | null;
    status?: string;
    channel_type?: string | null;
    campaign_domain?: 'social' | 'web_ads' | 'smart_links' | string | null;
  }>;
  websites?: Array<{
    id: string;
    domain: string;
    site_name?: string | null;
    country_code: string;
    status: string;
    events_count: number;
  }>;
  clients?: Array<{ id: string; name: string; company_name?: string | null }>;
  publishers?: Array<{
    id: string;
    publicName: string;
    countryCode: string;
    city: string | null;
    district: string | null;
    verificationStatus: string;
    declaredAudienceSize: number;
    calibrationClicks: number;
    eventsCount: number;
  }>;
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
  web_ads: 'Sites Web (/whatsads.js)',
  smart_links: 'Smart Links & QR',
  local_commerce: 'Vitrines Locales',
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

type MapDomainScope = 'all' | 'social' | 'web_ads' | 'smart_links' | 'local_commerce';

const SOCIAL_NETWORK_KEYS = [
  'whatsapp_status',
  'whatsapp_channel',
  'tiktok',
  'youtube',
  'telegram',
  'facebook',
  'instagram',
  'web_partner',
] as const;

interface WorldTrafficMapProps {
  liveIncomingEvent?: WorldTrafficEvent | null;
  compactMobile?: boolean;
  initialClientId?: string;
  initialCampaignId?: string;
  initialDomainScope?: MapDomainScope;
}

export function WorldTrafficMap({
  liveIncomingEvent,
  compactMobile = false,
  initialClientId,
  initialCampaignId,
  initialDomainScope,
}: WorldTrafficMapProps) {
  const [data, setData] = useState<WorldTrafficPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [regionFocus, setRegionFocus] = useState<MapRegionFocus>('world');
  const [windowMinutes, setWindowMinutes] = useState<number>(1440);
  const [eventType, setEventType] = useState<string>('all');
  const [countryCode, setCountryCode] = useState<string>('ALL');
  const [clientId, setClientId] = useState<string>(initialClientId || 'ALL');
  const [publisherId, setPublisherId] = useState<string>('ALL');
  const [campaignId, setCampaignId] = useState<string>(initialCampaignId || 'ALL');
  const [websiteId, setWebsiteId] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [autoRefresh, setAutoRefresh] = useState<boolean>(true);
  const [selectedPointKey, setSelectedPointKey] = useState<string | null>(null);
  const [mapViewMode, setMapViewMode] = useState<'points' | 'heatmap'>('points');
  const [mapEngine, setMapEngine] = useState<'macro_svg' | 'street_hd'>('macro_svg');
  const [domainScope, setDomainScope] = useState<MapDomainScope>(initialDomainScope || 'all');
  const [trafficSourceFilter, setTrafficSourceFilter] = useState<string>('ALL');
  const [profileMode, setProfileMode] = useState<GeoMatrixProfileMode>('ecommerce_brand');
  const [layers, setLayers] = useState<GeoMatrixLayerConfig>(GEO_MATRIX_PROFILES.ecommerce_brand.defaultLayers);
  const [storeAnchor, setStoreAnchor] = useState<StoreAnchorConfig | null>(null);
  const [prefsInitialized, setPrefsInitialized] = useState(false);
  const [selectedHubId, setSelectedHubId] = useState<string | null>(null);
  const [selectedDistrictFilter, setSelectedDistrictFilter] = useState<string | null>(null);
  const [hdCityOverride, setHdCityOverride] = useState<{ city: string; countryCode: string } | null>(null);
  const [showStoreEditor, setShowStoreEditor] = useState(false);
  const [storeNameInput, setStoreNameInput] = useState('');
  const [storeAddrInput, setStoreAddrInput] = useState('');
  const [storeCityInput, setStoreCityInput] = useState('Cotonou');
  const [copiedCalibration, setCopiedCalibration] = useState(false);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [breakdownTab, setBreakdownTab] = useState<'geo' | 'tech' | 'sources'>('geo');
  const [streamViewMode, setStreamViewMode] = useState<'feed' | 'spectators'>('feed');
  const [streamStatusFilter, setStreamStatusFilter] = useState<'ALL' | 'validated' | 'rejected'>('ALL');
  const [selectedStreamEventId, setSelectedStreamEventId] = useState<string | null>(null);
  const [selectedSpectatorId, setSelectedSpectatorId] = useState<string | null>(null);
  const [nowClock, setNowClock] = useState<string>(() =>
    new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  );

  useEffect(() => {
    if (initialClientId !== undefined) setClientId(initialClientId || 'ALL');
    if (initialCampaignId !== undefined) setCampaignId(initialCampaignId || 'ALL');
  }, [initialClientId, initialCampaignId]);

  useEffect(() => {
    if (initialDomainScope !== undefined) {
      setDomainScope(initialDomainScope);
      setTrafficSourceFilter('ALL');
      if (initialDomainScope !== 'web_ads') setWebsiteId('ALL');
    }
  }, [initialDomainScope]);

  // Ticking real-time HH:MM:SS clock (paused when backgrounded)
  useEffect(() => {
    const tick = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setNowClock(new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    };
    const t = window.setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);

  const loadTraffic = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (domainScope !== 'all') qs.set('domainScope', domainScope);
      if (windowMinutes > 0) qs.set('windowMinutes', String(windowMinutes));
      if (eventType !== 'all') qs.set('eventType', eventType);
      if (countryCode !== 'ALL') qs.set('countryCode', countryCode);
      if (clientId !== 'ALL') qs.set('clientId', clientId);
      if (publisherId !== 'ALL') qs.set('publisherId', publisherId);
      if (campaignId !== 'ALL') qs.set('campaignId', campaignId);
      if (websiteId !== 'ALL') qs.set('websiteId', websiteId);
      if (trafficSourceFilter !== 'ALL') qs.set('trafficSource', trafficSourceFilter);
      const res = await apiRequest<WorldTrafficPayload>(`/api/v1/tracking/world-traffic?${qs.toString()}`);
      if (res && typeof res === 'object' && res.summary && typeof res.summary.totalEvents === 'number') {
        setData(res);
        if (!prefsInitialized && res.geoMatrixPrefs) {
          setProfileMode(res.geoMatrixPrefs.preferredMode);
          setLayers(res.geoMatrixPrefs.layers);
          setStoreAnchor(res.geoMatrixPrefs.storeAnchor);
          if (res.geoMatrixPrefs.storeAnchor) {
            setStoreNameInput(res.geoMatrixPrefs.storeAnchor.name);
            setStoreAddrInput(res.geoMatrixPrefs.storeAnchor.address);
            setStoreCityInput(res.geoMatrixPrefs.storeAnchor.city);
          }
          // Auto-open HD local street map if user's pack is retail_store or restaurant_delivery
          if (
            res.geoMatrixPrefs.preferredMode === 'retail_store' ||
            res.geoMatrixPrefs.preferredMode === 'restaurant_delivery'
          ) {
            setMapEngine('street_hd');
          }
          setPrefsInitialized(true);
        }
      }
    } catch {
      // keep previous view if transient failure
    } finally {
      setLoading(false);
    }
  }, [domainScope, windowMinutes, eventType, countryCode, clientId, publisherId, campaignId, websiteId, trafficSourceFilter, prefsInitialized]);

  const persistGeoMatrixPrefs = useCallback(
    async (next: Partial<GeoMatrixUserPrefs>) => {
      setSavingPrefs(true);
      try {
        await apiRequest('/api/v1/tracking/geo-matrix-prefs', {
          method: 'PUT',
          body: next,
        });
      } catch {
        // non-blocking persistence
      } finally {
        setSavingPrefs(false);
      }
    },
    []
  );

  const handleSelectProfileMode = (mode: GeoMatrixProfileMode) => {
    const pack = GEO_MATRIX_PROFILES[mode];
    setProfileMode(mode);
    setLayers(pack.defaultLayers);
    setMapEngine(pack.defaultLayers.streetHdZoom ? 'street_hd' : 'macro_svg');
    void persistGeoMatrixPrefs({ preferredMode: mode, layers: pack.defaultLayers });
  };

  const handleToggleLayer = (key: keyof GeoMatrixLayerConfig) => {
    const next = { ...layers, [key]: !layers[key] };
    setLayers(next);
    if (key === 'streetHdZoom') {
      setMapEngine(next.streetHdZoom ? 'street_hd' : 'macro_svg');
    }
    void persistGeoMatrixPrefs({ layers: next });
  };

  const handleUpdateStoreAnchor = (anchor: StoreAnchorConfig) => {
    setStoreAnchor(anchor);
    setStoreNameInput(anchor.name);
    setStoreAddrInput(anchor.address);
    setStoreCityInput(anchor.city);
    void persistGeoMatrixPrefs({ storeAnchor: anchor });
  };

  useEffect(() => {
    loadTraffic();
  }, [loadTraffic]);

  useEffect(() => {
    if (!autoRefresh) return;
    const pollMs = 30_000;
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void loadTraffic();
      }
    };
    const t = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      void loadTraffic();
    }, pollMs);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(t);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [autoRefresh, loadTraffic]);

  // Instant merge when WebSocket pushes a brand-new live tracking event (matching active filters)
  useEffect(() => {
    if (!liveIncomingEvent) return;
    const incomingDomain =
      liveIncomingEvent.eventDomain ||
      (liveIncomingEvent.trafficSource === 'web_ads'
        ? 'web_ads'
        : liveIncomingEvent.trafficSource === 'smart_links'
          ? 'smart_links'
          : liveIncomingEvent.trafficSource === 'local_commerce'
            ? 'local_commerce'
            : 'social');
    if (domainScope !== 'all' && incomingDomain !== domainScope) return;
    if (campaignId !== 'ALL' && liveIncomingEvent.campaignId !== campaignId) return;
    if (clientId !== 'ALL' && liveIncomingEvent.clientId !== clientId) return;
    if (publisherId !== 'ALL' && liveIncomingEvent.publisherId !== publisherId) return;
    if (countryCode !== 'ALL' && (liveIncomingEvent.countryCode || '').toUpperCase() !== countryCode.toUpperCase()) return;
    if (eventType !== 'all' && liveIncomingEvent.eventType !== eventType) return;
    if (trafficSourceFilter !== 'ALL' && liveIncomingEvent.trafficSource !== trafficSourceFilter) return;

    setData((prev) => {
      if (!prev || !prev.summary) return prev;
      const prevLiveEvents = prev.liveEvents || [];
      if (prevLiveEvents.some((e) => e.id === liveIncomingEvent.id)) return prev;
      const cc = (liveIncomingEvent.countryCode || 'BJ').toUpperCase();
      const city = liveIncomingEvent.city || 'Cotonou';
      const pointKey = `${cc}|${city.toLowerCase()}`;
      const prevPoints = prev.points || [];
      const existingIdx = prevPoints.findIndex((p) => p.key === pointKey);
      const nextPoints = [...prevPoints];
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

      let nextDistrictZones = prev.districtZones || [];
      if (liveIncomingEvent.district) {
        const dzKey = `${cc}|${city.toLowerCase()}|${liveIncomingEvent.district.toLowerCase()}`;
        const dzIdx = nextDistrictZones.findIndex((z) => z.key === dzKey);
        if (dzIdx >= 0) {
          const curDz = nextDistrictZones[dzIdx];
          nextDistrictZones = [...nextDistrictZones];
          nextDistrictZones[dzIdx] = {
            ...curDz,
            totalCount: curDz.totalCount + 1,
            recentCount: curDz.recentCount + 1,
            validatedCount: curDz.validatedCount + (isValid ? 1 : 0),
            blockedCount: curDz.blockedCount + (isValid ? 0 : 1),
            channels: {
              ...curDz.channels,
              [liveIncomingEvent.trafficSource]: (curDz.channels[liveIncomingEvent.trafficSource] || 0) + 1,
            },
          };
        } else {
          nextDistrictZones = [
            {
              key: dzKey,
              countryCode: cc,
              city,
              district: liveIncomingEvent.district,
              totalCount: 1,
              validatedCount: isValid ? 1 : 0,
              blockedCount: isValid ? 0 : 1,
              recentCount: 1,
              lat: liveIncomingEvent.lat,
              lng: liveIncomingEvent.lng,
              channels: { [liveIncomingEvent.trafficSource]: 1 },
            },
            ...nextDistrictZones,
          ];
        }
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
        districtZones: nextDistrictZones,
        liveEvents: [liveIncomingEvent, ...prev.liveEvents].slice(0, 120),
      };
    });
  }, [domainScope, campaignId, clientId, publisherId, countryCode, eventType, trafficSourceFilter, liveIncomingEvent]);

  const points = useMemo(() => {
    const raw = data?.points || [];
    if (!searchQuery.trim()) return raw;
    return raw.filter((pt) =>
      matchesSmartQuery(searchQuery, pt.countryName, pt.countryCode, pt.continent, pt.region, pt.city, pt.district)
    );
  }, [data?.points, searchQuery]);

  const filteredLiveEvents = useMemo(() => {
    const raw = data?.liveEvents || [];
    let list = raw;
    if (streamStatusFilter !== 'ALL') {
      list = list.filter((ev) => ev.status === streamStatusFilter);
    }
    if (!searchQuery.trim()) return list;
    return list.filter((ev) =>
      matchesSmartQuery(
        searchQuery,
        ev.subscriberRef,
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
        ev.status,
        ev.ipHash,
        ev.ispOrAsn,
        ev.rejectionReason
      )
    );
  }, [data?.liveEvents, searchQuery, streamStatusFilter]);

  const filteredSpectatorProfiles = useMemo(() => {
    const raw = data?.spectatorProfiles || [];
    if (!searchQuery.trim()) return raw;
    return raw.filter((sp) =>
      matchesSmartQuery(
        searchQuery,
        sp.subscriberRef,
        sp.countryName,
        sp.countryCode,
        sp.city,
        sp.district,
        sp.deviceType,
        sp.osName,
        sp.browserName,
        sp.ispOrAsn,
        sp.ipHash,
        ...(sp.clients || []).map((c) => c.clientName),
        ...(sp.campaigns || []).map((c) => c.campaignTitle),
        ...(sp.publishers || []).map((p) => p.publisherName)
      )
    );
  }, [data?.spectatorProfiles, searchQuery]);

  const selectedStreamEvent = useMemo(() => {
    if (!selectedStreamEventId) return null;
    return (data?.liveEvents || []).find((ev) => ev.id === selectedStreamEventId) || null;
  }, [data?.liveEvents, selectedStreamEventId]);

  const selectedSpectator = useMemo(() => {
    if (!selectedSpectatorId) return null;
    return (data?.spectatorProfiles || []).find((sp) => sp.spectatorId === selectedSpectatorId) || null;
  }, [data?.spectatorProfiles, selectedSpectatorId]);

  const selectedClientObj = useMemo(() => {
    if (!data?.clients || clientId === 'ALL') return null;
    return data.clients.find((cl) => cl.id === clientId) || null;
  }, [data?.clients, clientId]);

  const selectedCampaignObj = useMemo(() => {
    if (!data?.campaigns || campaignId === 'ALL') return null;
    return data.campaigns.find((c) => c.id === campaignId) || null;
  }, [data?.campaigns, campaignId]);

  const handleSelectDomainScope = useCallback((nextScope: MapDomainScope) => {
    setDomainScope(nextScope);
    setCampaignId('ALL');
    setSelectedPointKey(null);
    if (nextScope !== 'web_ads') {
      setWebsiteId('ALL');
    }
    if (nextScope === 'web_ads') {
      setTrafficSourceFilter('ALL');
    } else if (nextScope === 'smart_links' || nextScope === 'local_commerce') {
      setTrafficSourceFilter('ALL');
    } else if (nextScope === 'social') {
      setTrafficSourceFilter((prev) =>
        prev === 'web_ads' || prev === 'smart_links' || prev === 'local_commerce' ? 'ALL' : prev
      );
    } else {
      setTrafficSourceFilter('ALL');
    }
  }, []);

  const handleSelectNetwork = useCallback((srcKey: string) => {
    setCampaignId('ALL');
    setSelectedPointKey(null);
    if (srcKey === 'ALL') {
      setTrafficSourceFilter('ALL');
      return;
    }
    if (srcKey === 'web_ads') {
      setDomainScope('web_ads');
      setTrafficSourceFilter('ALL');
      return;
    }
    if (srcKey === 'smart_links') {
      setDomainScope('smart_links');
      setWebsiteId('ALL');
      setTrafficSourceFilter('ALL');
      return;
    }
    if (srcKey === 'local_commerce') {
      setDomainScope('local_commerce');
      setWebsiteId('ALL');
      setTrafficSourceFilter('ALL');
      return;
    }
    setDomainScope('social');
    setWebsiteId('ALL');
    setTrafficSourceFilter(srcKey);
  }, []);

  const availableCampaigns = useMemo(() => {
    let list = data?.campaigns || [];
    if (domainScope !== 'all') {
      list = list.filter((c) => {
        const dom =
          c.campaign_domain ||
          (c.channel_type === 'web_ads'
            ? 'web_ads'
            : c.channel_type === 'smart_links'
              ? 'smart_links'
              : c.channel_type === 'local_commerce'
                ? 'local_commerce'
                : 'social');
        return dom === domainScope;
      });
    }
    if (trafficSourceFilter !== 'ALL') {
      list = list.filter((c) => String(c.channel_type || '').toLowerCase() === trafficSourceFilter.toLowerCase());
    }
    if (clientId === 'ALL') return list;
    return list.filter((c) => {
      if (c.client_id === clientId) return true;
      if (selectedClientObj && c.client_name && c.client_name.toLowerCase() === selectedClientObj.name.toLowerCase()) return true;
      return false;
    });
  }, [data?.campaigns, domainScope, trafficSourceFilter, clientId, selectedClientObj]);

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

  const activeTotal = data?.summary?.totalEvents ?? 0;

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

        {/* Admin Real-Time Publisher & Legal Supervision Callout */}
        {data?.scope === 'global_admin' && (
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/30 px-3.5 py-2.5 text-xs text-emerald-950 dark:text-emerald-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start sm:items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                <strong>Supervision Admin Temps Réel :</strong> Sélectionnez n’importe quel <strong>éditeur</strong> ou{' '}
                <strong>campagne</strong> (couverture intégrale sans plafond) pour localiser chaque abonné/spectateur en direct. Tous les événements validés et bloqués sont archivés avec preuve SHA-256 pour le <strong>Service Juridique</strong>.
              </span>
            </div>
            <span className="font-mono text-[11px] font-bold text-emerald-800 dark:text-emerald-300 shrink-0">
              {data?.publishers?.length ?? 0} éditeurs · {(data?.campaigns || []).length} campagnes
            </span>
          </div>
        )}

        {/* Agency Multi-Client Supervision Callout */}
        {data?.scope === 'agency' && (
          <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/30 px-3.5 py-2.5 text-xs text-indigo-950 dark:text-indigo-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-start sm:items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-indigo-600 shrink-0 mt-0.5 sm:mt-0" />
              <span>
                <strong>Supervision Agence Multi-Clients :</strong> Suivez en direct la localisation précise de chaque abonné/spectateur pour chacun de vos clients et campagnes. Isolation stricte garantie et transparence totale sur le trafic valide vs fraudes bloquées (0 F facturé).
              </span>
            </div>
            <span className="font-mono text-[11px] font-bold text-indigo-800 dark:text-indigo-300 shrink-0">
              {data?.clients?.length ?? 0} clients · {(data?.campaigns || []).length} campagnes
            </span>
          </div>
        )}

        {/* Agency Interactive Client & Campaign Quick-Selector Bar */}
        {(data?.clients && data.clients.length > 0) && (
          <div className="rounded-2xl border-2 border-indigo-200/90 dark:border-indigo-800/80 bg-gradient-to-r from-indigo-50/90 via-white to-indigo-50/50 dark:from-indigo-950/40 dark:via-slate-900 dark:to-indigo-950/30 p-4 space-y-3 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 flex-wrap">
                <Building2 className="w-4 h-4 text-indigo-600 shrink-0" />
                <span className="text-xs font-extrabold text-indigo-950 dark:text-indigo-200 uppercase tracking-wider">
                  Pilotage Carte Agence · Par Client &amp; Par Campagne
                </span>
                <span className="text-[11px] font-semibold text-indigo-800 dark:text-indigo-300 bg-indigo-100/90 dark:bg-indigo-900/60 px-2.5 py-0.5 rounded-md">
                  {clientId === 'ALL'
                    ? `Tous les clients (${data.clients.length})`
                    : selectedClientObj?.name || 'Client sélectionné'}
                  {campaignId !== 'ALL' && selectedCampaignObj
                    ? ` · Campagne : ${selectedCampaignObj.title}`
                    : ''}
                </span>
              </div>

              {(clientId !== 'ALL' || campaignId !== 'ALL') && (
                <button
                  type="button"
                  onClick={() => {
                    setClientId('ALL');
                    setCampaignId('ALL');
                  }}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-indigo-700 dark:text-indigo-300 bg-white dark:bg-slate-800 border border-indigo-200 dark:border-indigo-700 hover:bg-indigo-100 transition-colors inline-flex items-center gap-1 self-start sm:self-auto shrink-0 shadow-2xs"
                >
                  <X className="w-3 h-3" /> Réinitialiser vue globale
                </button>
              )}
            </div>

            {/* Quick-Pills for Clients */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                <span>1. Choisir le Client annonceur :</span>
                <span className="text-[10px] text-slate-500 font-normal">
                  {data.clients.length} client(s) dans votre portefeuille
                </span>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
                <button
                  type="button"
                  onClick={() => {
                    setClientId('ALL');
                    setCampaignId('ALL');
                  }}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                    clientId === 'ALL'
                      ? 'bg-indigo-700 text-white shadow-xs'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-slate-700'
                  }`}
                >
                  Tous les clients ({data.clients.length})
                </button>
                {data.clients.map((cl) => {
                  const isSel = clientId === cl.id;
                  const clientCamps = (data?.campaigns || []).filter(
                    (c) => c.client_id === cl.id || String(c.client_name || '').toLowerCase() === cl.name.toLowerCase()
                  );
                  return (
                    <button
                      key={cl.id}
                      type="button"
                      onClick={() => {
                        setClientId(cl.id);
                        setCampaignId('ALL');
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                        isSel
                          ? 'bg-indigo-700 text-white shadow-xs'
                          : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-indigo-50 dark:hover:bg-slate-700'
                      }`}
                    >
                      <span>{cl.name}</span>
                      <span
                        className={`text-[10px] px-1.5 py-0.2 rounded-full ${
                          isSel ? 'bg-indigo-900/60 text-white' : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300'
                        }`}
                      >
                        {clientCamps.length} camp.
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quick-Pills for Campaigns */}
            <div className="space-y-1.5 pt-1 border-t border-indigo-100 dark:border-indigo-900/60">
              <div className="text-[11px] font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                <span>
                  2. Choisir la Campagne {selectedClientObj ? `pour ${selectedClientObj.name}` : ''} :
                </span>
                <span className="text-[10px] text-slate-500 font-normal">
                  {availableCampaigns.length} campagne(s) {clientId !== 'ALL' ? 'pour ce client' : 'au total'}
                </span>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
                <button
                  type="button"
                  onClick={() => setCampaignId('ALL')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all ${
                    campaignId === 'ALL'
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 shadow-xs'
                      : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  Toutes les campagnes ({availableCampaigns.length})
                </button>
                {availableCampaigns.map((c) => {
                  const isCampSel = campaignId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => setCampaignId(c.id)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all flex items-center gap-1.5 ${
                        isCampSel
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-slate-700'
                      }`}
                    >
                      <span className="max-w-[220px] truncate">{c.title}</span>
                      {c.status && (
                        <span
                          className={`text-[9px] px-1.5 py-0.2 rounded font-semibold uppercase ${
                            isCampSel ? 'bg-emerald-800 text-white' : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300'
                          }`}
                        >
                          {c.status}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* Type de Campagne + Réseaux Sociaux / Sites Web — Pilotage Universel (tous rôles) */}
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 p-3.5 space-y-3">
          {/* Niveau 1 : Type de campagne */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              1. Type de campagnes :
            </span>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
              {(
                [
                  { id: 'all', label: 'Toutes les campagnes', count: data?.domainSummary?.all ?? activeTotal },
                  { id: 'social', label: 'Réseaux Sociaux', count: data?.domainSummary?.social ?? 0 },
                  { id: 'web_ads', label: 'Campagnes Sites Web', count: data?.domainSummary?.web_ads ?? 0 },
                  { id: 'smart_links', label: 'Smart Links & QR', count: data?.domainSummary?.smart_links ?? 0 },
                  { id: 'local_commerce', label: 'Vitrines Locales', count: data?.domainSummary?.local_commerce ?? 0 },
                ] as const
              ).map((tab) => {
                const active = domainScope === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => handleSelectDomainScope(tab.id)}
                    className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-bold whitespace-nowrap transition-all inline-flex items-center gap-1.5 border ${
                      active
                        ? 'bg-slate-900 dark:bg-emerald-600 text-white border-slate-900 dark:border-emerald-500 shadow-xs'
                        : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                    }`}
                  >
                    <span>{tab.label}</span>
                    <span className={`font-mono text-[10px] tabular-nums ${active ? 'text-emerald-300 dark:text-emerald-100' : 'text-slate-400'}`}>
                      ({tab.count})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Niveau 2 : Choix du Réseau (Social / Site Web / Smart Links) OU du Site Web */}
          {domainScope !== 'smart_links' && domainScope !== 'local_commerce' && (
            <div className="pt-2.5 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
              {domainScope === 'web_ads' ? (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    2. Filtrer par Site Web :
                  </span>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    <button
                      type="button"
                      onClick={() => setWebsiteId('ALL')}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors ${
                        websiteId === 'ALL'
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      Tous les sites ({data?.websites?.length ?? 0})
                    </button>
                    {(data?.websites || []).map((w) => {
                      const activeSite = websiteId === w.id;
                      return (
                        <button
                          key={w.id}
                          type="button"
                          onClick={() => setWebsiteId(activeSite ? 'ALL' : w.id)}
                          className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors inline-flex items-center gap-1.5 ${
                            activeSite
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-slate-700'
                          }`}
                        >
                          <span>{w.domain}</span>
                          <span className={`font-mono text-[10px] ${activeSite ? 'text-emerald-100' : 'text-slate-400'}`}>
                            {w.country_code} · {w.events_count}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    2. Réseau ou Canal :
                  </span>
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                    <button
                      type="button"
                      onClick={() => handleSelectNetwork('ALL')}
                      className={`min-h-[34px] px-3 py-1 rounded-lg text-xs font-bold whitespace-nowrap border transition-colors ${
                        trafficSourceFilter === 'ALL' && (domainScope === 'all' || domainScope === 'social')
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                      }`}
                    >
                      Tous réseaux
                    </button>
                    {SOCIAL_NETWORK_KEYS.map((srcKey) => {
                      const activeNet = trafficSourceFilter === srcKey;
                      const cnt = data?.domainSummary?.bySource?.[srcKey] ?? 0;
                      return (
                        <button
                          key={srcKey}
                          type="button"
                          onClick={() => handleSelectNetwork(activeNet ? 'ALL' : srcKey)}
                          className={`min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap border transition-colors inline-flex items-center gap-1.5 ${
                            activeNet
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-emerald-50 dark:hover:bg-slate-700'
                          }`}
                        >
                          <span>{SOURCE_LABELS[srcKey] || srcKey}</span>
                          <span className={`font-mono text-[10px] tabular-nums ${activeNet ? 'text-emerald-100' : 'text-slate-400'}`}>
                            {cnt}
                          </span>
                        </button>
                      );
                    })}
                    {domainScope === 'all' && (
                      <button
                        type="button"
                        onClick={() => handleSelectDomainScope('web_ads')}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg text-xs font-semibold whitespace-nowrap border bg-white dark:bg-slate-800 text-sky-800 dark:text-sky-300 border-sky-200 dark:border-sky-800 hover:bg-sky-50 dark:hover:bg-slate-700 inline-flex items-center gap-1.5"
                      >
                        <span>Campagnes Sites Web</span>
                        <span className="font-mono text-[10px] tabular-nums text-sky-600 dark:text-sky-400">
                          {data?.domainSummary?.web_ads ?? 0}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Filters Grid */}
        <div
          className={`grid gap-2.5 text-xs grid-cols-2 ${
            (data?.clients?.length || 0) > 0 && (data?.publishers?.length || 0) > 0
              ? 'lg:grid-cols-6'
              : (data?.clients?.length || 0) > 0 || (data?.publishers?.length || 0) > 0
              ? 'lg:grid-cols-5'
              : 'lg:grid-cols-4'
          }`}
        >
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
            <option value="impression">Vues / Impressions</option>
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

          {data?.publishers && data.publishers.length > 0 && (
            <select
              value={publisherId}
              onChange={(e) => setPublisherId(e.target.value)}
              aria-label="Filtrer par Éditeur / Créateur"
              className="min-h-[42px] border border-sky-300 bg-sky-50/60 rounded-xl px-3 font-semibold text-sky-950"
            >
              <option value="ALL">Tous les éditeurs ({data.publishers.length})</option>
              {data.publishers.map((pub) => (
                <option key={pub.id} value={pub.id}>
                  {pub.publicName} · {pub.city || pub.countryCode} ({pub.eventsCount} év.)
                </option>
              ))}
            </select>
          )}

          {data?.clients && data.clients.length > 0 && (
            <select
              value={clientId}
              onChange={(e) => {
                const nextClient = e.target.value;
                setClientId(nextClient);
                setCampaignId('ALL');
              }}
              aria-label="Filtrer par Client"
              className="min-h-[42px] border border-indigo-300 bg-indigo-50/60 rounded-xl px-3 font-semibold text-indigo-950"
            >
              <option value="ALL">Tous les clients ({data.clients.length})</option>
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
            className="min-h-[42px] border border-emerald-300 bg-emerald-50/50 rounded-xl px-3 font-semibold text-emerald-950"
          >
            <option value="ALL">
              {domainScope === 'web_ads'
                ? `Toutes les campagnes Web (${availableCampaigns.length})`
                : domainScope === 'social'
                  ? `Toutes les campagnes Réseaux (${availableCampaigns.length})`
                  : domainScope === 'smart_links'
                    ? `Tous les Smart Links (${availableCampaigns.length})`
                    : domainScope === 'local_commerce'
                      ? `Toutes les vitrines (${availableCampaigns.length})`
                      : `Toutes les campagnes (${availableCampaigns.length})`}
            </option>
            {availableCampaigns.map((c) => (
              <option key={c.id} value={c.id}>
                {c.campaign_domain === 'web_ads'
                  ? '[Site Web] '
                  : c.campaign_domain === 'smart_links'
                    ? '[Smart Link] '
                    : c.campaign_domain === 'local_commerce'
                      ? '[Vitrine] '
                      : c.channel_type
                        ? `[${SOURCE_LABELS[c.channel_type] || c.channel_type}] `
                        : ''}
                {c.title} {c.status ? `(${c.status})` : ''}
              </option>
            ))}
          </select>
        </div>

        <SmartFilterBar
          query={searchQuery}
          onQueryChange={setSearchQuery}
          placeholder="Recherche intelligente sur la carte & journal (ville, quartier, éditeur, abonné SUB-..., campagne, appareil, source)..."
          totalCount={(data?.liveEvents || []).length}
          filteredCount={filteredLiveEvents.length}
          unitLabel="événement(s)"
          onReset={() => {
            setSearchQuery('');
            setClientId('ALL');
            setPublisherId('ALL');
            setCampaignId('ALL');
            setWebsiteId('ALL');
            setCountryCode('ALL');
            setEventType('all');
            setDomainScope('all');
            setTrafficSourceFilter('ALL');
            setSelectedDistrictFilter(null);
            setSelectedHubId(null);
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
            {data?.summary?.activeLast60Sec ?? 0}
            <span className="text-xs font-semibold text-slate-400 ml-1">
              / {data?.summary?.activeLast5Min ?? 0}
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
            {data?.summary?.validatedClicks ?? 0}
            <span className="text-xs font-semibold text-sky-600 ml-1.5">
              · {data?.summary?.validatedLeads ?? 0} contacts
            </span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {data?.summary?.validatedConversions ?? 0} ventes confirmées
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Couverture Monde</span>
            <MapPin className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-slate-900">
            {data?.summary?.uniqueCountries ?? 0}
            <span className="text-xs font-semibold text-slate-500 ml-1">pays</span>
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            {data?.summary?.uniqueCities ?? 0} villes détectées
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-2xl p-4">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Protection anti-triche</span>
            <ShieldAlert className="w-4 h-4 text-rose-600" />
          </div>
          <div className="mt-1.5 text-xl sm:text-2xl font-extrabold font-mono tabular-nums text-rose-700">
            {data?.summary?.blockedEvents ?? 0}
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
            Visites automatiques bloquées
          </div>
        </div>
      </div>

      {/* WhatsAds Geo-Matrix Pro: Business Mode Selector + Free Layers Toolbox + Social Network Filter */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <Sparkles className="w-4 h-4 text-emerald-600" />
              <h3 className="font-display text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                WhatsAds Geo-Matrix Pro — Mode Métier &amp; Calques Libres
              </h3>
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                {GEO_MATRIX_PROFILES[profileMode].packTitle}
              </span>
              {savingPrefs && <span className="text-[11px] text-slate-400">Sauvegarde...</span>}
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {GEO_MATRIX_PROFILES[profileMode].subtitle}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap">
            {(profileMode === 'retail_store' || profileMode === 'restaurant_delivery') && (
              <button
                type="button"
                onClick={() => setShowStoreEditor((v) => !v)}
                className="min-h-[36px] px-3 rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Store className="w-3.5 h-3.5" />
                {storeAnchor ? `Adresse : ${storeAnchor.name}` : 'Configurer mon commerce'}
              </button>
            )}
          </div>
        </div>

        {/* 4 Smart Business Modes */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {(
            [
              { id: 'retail_store', icon: Store },
              { id: 'restaurant_delivery', icon: Utensils },
              { id: 'local_creator', icon: Award },
              { id: 'ecommerce_brand', icon: Globe },
            ] as const
          ).map(({ id, icon: Icon }) => {
            const cfg = GEO_MATRIX_PROFILES[id];
            const active = profileMode === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSelectProfileMode(id)}
                className={`text-left p-2.5 rounded-xl border transition-all flex items-start gap-2.5 ${
                  active
                    ? 'bg-slate-900 dark:bg-emerald-600 border-slate-900 dark:border-emerald-500 text-white shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-800/70 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-emerald-400'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 mt-0.5 ${active ? 'text-emerald-300 dark:text-white' : 'text-emerald-600'}`} />
                <div className="min-w-0">
                  <div className="text-xs font-bold truncate">{cfg.shortLabel}</div>
                  <div className={`text-[10px] truncate ${active ? 'text-slate-300 dark:text-emerald-100' : 'text-slate-500 dark:text-slate-400'}`}>
                    {cfg.packTitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Optional Store/Restaurant Physical Anchor Editor */}
        {showStoreEditor && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 grid grid-cols-1 sm:grid-cols-4 gap-2 text-xs">
            <input
              type="text"
              value={storeNameInput}
              onChange={(e) => setStoreNameInput(e.target.value)}
              placeholder="Nom boutique / restaurant"
              className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
            />
            <input
              type="text"
              value={storeAddrInput}
              onChange={(e) => setStoreAddrInput(e.target.value)}
              placeholder="Rue / Carrefour / Repère"
              className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
            />
            <select
              value={storeCityInput}
              onChange={(e) => setStoreCityInput(e.target.value)}
              className="min-h-[38px] px-3 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 text-slate-900 dark:text-white"
            >
              {['Cotonou', 'Abomey-Calavi', 'Porto-Novo', 'Abidjan', 'Dakar', 'Douala', 'Lomé', 'Ouagadougou', 'Paris'].map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => {
                const atlas = resolveCityAtlas(storeCityInput, countryCode === 'ALL' ? null : countryCode);
                const nextAnchor: StoreAnchorConfig = {
                  name: storeNameInput.trim() || 'Ma Boutique',
                  address: storeAddrInput.trim() || storeCityInput,
                  city: atlas?.cityName || storeCityInput,
                  countryCode: atlas?.countryCode || (countryCode === 'ALL' ? 'BJ' : countryCode),
                  lat: atlas?.center[0] ?? 6.3654,
                  lng: atlas?.center[1] ?? 2.4085,
                  radiusMinutes: 15,
                };
                handleUpdateStoreAnchor(nextAnchor);
                setHdCityOverride({ city: nextAnchor.city, countryCode: nextAnchor.countryCode });
                setMapEngine('street_hd');
                setShowStoreEditor(false);
              }}
              className="min-h-[38px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
            >
              Ancrer sur la carte
            </button>
          </div>
        )}

        {/* Free Layers Toolbox + Social Network Filter */}
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 dark:text-slate-400 mr-1">
              <Layers className="w-3.5 h-3.5 text-emerald-600" /> Calques :
            </span>
            {(
              [
                { key: 'isochrones', label: 'Anneaux 5/15/30 min' },
                { key: 'districtPolygons', label: 'Contours Quartiers' },
                { key: 'influenceHubs', label: 'Carrefours d’Influence' },
                { key: 'streetHdZoom', label: 'Loupe HD Rues' },
              ] as const
            ).map((item) => {
              const checked = layers[item.key];
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleToggleLayer(item.key)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 transition-colors ${
                    checked
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <span
                    className={`w-3.5 h-3.5 rounded flex items-center justify-center text-[9px] font-black ${
                      checked ? 'bg-emerald-600 text-white' : 'bg-slate-200 dark:bg-slate-700 text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                  {item.label}
                </button>
              );
            })}
          </div>

          {/* 1-Click Channel & Type Filter synced with Top Bar */}
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => {
                handleSelectDomainScope('all');
              }}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap transition-colors ${
                domainScope === 'all' && trafficSourceFilter === 'ALL'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              Tous Réseaux
            </button>
            {Object.entries(SOURCE_LABELS).map(([srcKey, srcLabel]) => {
              const isSelected =
                srcKey === 'web_ads'
                  ? domainScope === 'web_ads'
                  : srcKey === 'smart_links'
                    ? domainScope === 'smart_links'
                    : trafficSourceFilter === srcKey;
              return (
                <button
                  key={srcKey}
                  type="button"
                  onClick={() => handleSelectNetwork(isSelected ? 'ALL' : srcKey)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold whitespace-nowrap transition-colors ${
                    isSelected
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                  }`}
                >
                  {srcLabel}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Interactive Dual-Engine Map (Macro World SVG <-> Hyper-Local HD Street Zoom) + Inspector */}
      <div className="bg-[#0B1324] border border-slate-800 rounded-2xl p-3 sm:p-5 text-white space-y-3 overflow-hidden">
        {/* Engine Switcher & Continent Quick-Zoom Tabs */}
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
            <div className="inline-flex items-center bg-slate-800 border border-slate-700 rounded-lg p-0.5 mr-1">
              <button
                type="button"
                onClick={() => setMapEngine('macro_svg')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                  mapEngine === 'macro_svg' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                <Globe className="w-3.5 h-3.5" />
                Planisphère Macro
              </button>
              <button
                type="button"
                onClick={() => setMapEngine('street_hd')}
                className={`px-2.5 py-1.5 rounded-md text-xs font-bold inline-flex items-center gap-1.5 transition-colors ${
                  mapEngine === 'street_hd' ? 'bg-amber-400 text-slate-950' : 'text-slate-300 hover:text-white'
                }`}
              >
                <ZoomIn className="w-3.5 h-3.5" />
                Loupe HD Quartiers &amp; Rues
              </button>
            </div>

            {mapEngine === 'macro_svg' &&
              (Object.keys(MAP_REGION_VIEWBOXES) as MapRegionFocus[]).map((rk) => (
                <button
                  key={rk}
                  type="button"
                  onClick={() => setRegionFocus(rk)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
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
            {mapEngine === 'macro_svg' && (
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
            )}
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400" /> Validé / En direct
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-sky-400" /> Trafic actif
            </span>
            <span className="flex items-center gap-1">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-400" /> Bot / VPN bloqué
            </span>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {mapEngine === 'street_hd' ? (
            <div className="lg:col-span-8">
              <GeoMatrixLeafletView
                city={
                  hdCityOverride?.city ||
                  selectedPoint?.city ||
                  storeAnchor?.city ||
                  'Cotonou'
                }
                countryCode={
                  hdCityOverride?.countryCode ||
                  selectedPoint?.countryCode ||
                  storeAnchor?.countryCode ||
                  (countryCode !== 'ALL' ? countryCode : 'BJ')
                }
                profileMode={profileMode}
                layers={layers}
                storeAnchor={storeAnchor}
                districtZones={data?.districtZones || []}
                liveEvents={filteredLiveEvents}
                selectedHubId={selectedHubId}
                onSelectHubId={setSelectedHubId}
                onUpdateStoreAnchor={handleUpdateStoreAnchor}
                selectedDistrictFilter={selectedDistrictFilter}
                onSelectDistrict={setSelectedDistrictFilter}
                compactMobile={compactMobile}
              />
            </div>
          ) : (
            <>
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
                    onDoubleClick={() => {
                      setSelectedPointKey(pt.key);
                      setHdCityOverride({ city: pt.city, countryCode: pt.countryCode });
                      setMapEngine('street_hd');
                    }}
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
            </>
          )}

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

                <div className="space-y-2 pt-2 border-t border-slate-800">
                  <button
                    type="button"
                    onClick={() => {
                      setHdCityOverride({ city: selectedPoint.city, countryCode: selectedPoint.countryCode });
                      setMapEngine('street_hd');
                    }}
                    className="w-full min-h-[40px] px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-2 transition-colors"
                  >
                    <ZoomIn className="w-4 h-4" />
                    Zoomer sur {selectedPoint.city} &amp; ses quartiers
                  </button>

                  <div className="flex items-center justify-between text-[11px] text-slate-400 tabular-nums">
                    <span className="flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5 text-emerald-400" />
                      Dernière activité
                    </span>
                    <span className="font-mono text-slate-200">{formatHms(selectedPoint.lastSeenAt)}</span>
                  </div>
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-400 py-8 text-center space-y-3">
                <p>Sélectionnez un point sur la carte ou passez en Loupe HD pour explorer les quartiers et carrefours.</p>
                <button
                  type="button"
                  onClick={() => setMapEngine('street_hd')}
                  className="px-3 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <ZoomIn className="w-3.5 h-3.5" />
                  Ouvrir la Loupe HD
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Passeport d'Audience Vivant Multi-Canaux & Badges de Quartier Certifiés */}
      {data?.audiencePassport && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <ShieldCheck className="w-5 h-5 text-emerald-600" />
                <h3 className="font-display text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  Passeport d&apos;Audience Vivant Multi-Canaux
                </h3>
                {data.audiencePassport.dominantZoneLabel && (
                  <span className="px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[11px] font-bold">
                    Ancrage : {data.audiencePassport.localAnchorScorePct}% {data.audiencePassport.dominantZoneLabel}
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Empreinte géographique en direct sur vos canaux (WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram, Web) · Anti-VPN actif ({data.audiencePassport.totalBlockedSpoofs} bloqués à 0 F).
              </p>
            </div>

            <div className="flex items-center gap-2 flex-wrap shrink-0">
              {data.audiencePassport.calibrationUrl && (
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}${data.audiencePassport!.calibrationUrl}`;
                    navigator.clipboard?.writeText(url);
                    setCopiedCalibration(true);
                    window.setTimeout(() => setCopiedCalibration(false), 2200);
                  }}
                  className="min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  {copiedCalibration ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedCalibration ? 'Lien Sonde GPS copié !' : 'Copier lien Sonde Quartier'}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const p = data.audiencePassport!;
                  const rowsHtml = p.districtBreakdown
                    .map(
                      (d) =>
                        `<li><b>${d.district} (${d.city}, ${d.countryCode})</b> — ${d.pct}% (${d.count} interactions certifiées)</li>`
                    )
                    .join('');
                  const html = `<!doctype html><html lang="fr"><head><meta charset="utf-8"/><title>Passeport Audience Certifié WhatsAds</title><style>body{font-family:system-ui,sans-serif;padding:32px;max-width:720px;margin:auto;color:#0f172a}h1{color:#059669}ul{line-height:1.8}.badge{display:inline-block;background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;padding:4px 10px;border-radius:8px;font-weight:700;margin:4px 4px 0 0;font-size:12px}</style></head><body><h1>Passeport d'Audience Certifié WhatsAds</h1><p>Généré le ${new Date().toLocaleString('fr-FR')} · Interactions vérifiées : <b>${p.totalVerifiedInteractions}</b> · Trafic suspect bloqué : <b>${p.totalBlockedSpoofs}</b></p><div>${p.certifiedBadges.map((b) => `<span class="badge">🏅 ${b.badgeLabel} (${b.sharePct}%)</span>`).join('')}</div><h3>Répartition par Quartier</h3><ul>${rowsHtml || '<li>Données en cours d’apprentissage terrain.</li>'}</ul></body></html>`;
                  const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `passeport-audience-whatsads-${new Date().toISOString().slice(0, 10)}.html`;
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Passeport Certifié
              </button>
            </div>
          </div>

          {/* Certified Neighborhood Badges */}
          {data.audiencePassport.certifiedBadges.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {data.audiencePassport.certifiedBadges.map((b) => (
                <span
                  key={b.badgeLabel}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs font-extrabold"
                >
                  <Award className="w-4 h-4 text-amber-600" />
                  {b.badgeLabel} · {b.sharePct}% ({b.interactionsCount} clics)
                </span>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Neighborhood Footprint */}
            <div className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-emerald-600" />
                  Ancrage par Quartiers &amp; Carrefours
                </span>
                <span className="font-mono text-[11px] text-slate-500">
                  {data.audiencePassport.totalVerifiedInteractions} vérifiés
                </span>
              </div>
              {data.audiencePassport.districtBreakdown.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">
                  Partagez vos liens /t/ ou votre Sonde Quartier /c/ pour certifier la répartition par quartier.
                </p>
              ) : (
                <div className="space-y-2">
                  {data.audiencePassport.districtBreakdown.slice(0, 6).map((d) => (
                    <div key={d.key} className="space-y-1 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setHdCityOverride({ city: d.city, countryCode: d.countryCode });
                            setSelectedDistrictFilter(d.district);
                            setMapEngine('street_hd');
                          }}
                          className="font-semibold text-slate-800 dark:text-slate-200 hover:text-emerald-600 text-left truncate"
                        >
                          {d.district} · <span className="text-slate-500">{d.city}</span>
                        </button>
                        <span className="font-mono font-bold text-slate-900 dark:text-white shrink-0">
                          {d.pct}% <span className="text-[10px] font-normal text-slate-400">({d.count})</span>
                        </span>
                      </div>
                      <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                        <div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.max(4, d.pct)}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Multi-Channel Local vs Diaspora Summary */}
            <div className="rounded-xl border border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
                <span className="inline-flex items-center gap-1.5">
                  <Flame className="w-3.5 h-3.5 text-amber-500" />
                  Empreinte par Réseau Social
                </span>
                <span className="text-[11px] text-slate-500">Local vs Diaspora</span>
              </div>
              {data.audiencePassport.channelSummary.length === 0 ? (
                <p className="text-xs text-slate-500 py-3">
                  Les interactions WhatsApp, TikTok, YouTube, Instagram, Facebook et Telegram apparaîtront ici.
                </p>
              ) : (
                <div className="space-y-2">
                  {data.audiencePassport.channelSummary.map((ch) => (
                    <div
                      key={ch.channel}
                      onClick={() => {
                        const isCurrentlySelected =
                          ch.channel === 'web_ads'
                            ? domainScope === 'web_ads'
                            : ch.channel === 'smart_links'
                              ? domainScope === 'smart_links'
                              : trafficSourceFilter === ch.channel;
                        handleSelectNetwork(isCurrentlySelected ? 'ALL' : ch.channel);
                      }}
                      className="cursor-pointer flex items-center justify-between gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-700 hover:border-emerald-400 transition-colors text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-900 dark:text-white truncate">
                          {SOURCE_LABELS[ch.channel] || ch.channel}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          Top : {ch.topZoneLabel} ({ch.topZoneSharePct}%) · {ch.countriesCount} pays
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span
                          className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold ${
                            ch.footprintType.includes('Hyper-Local')
                              ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                              : 'bg-sky-50 dark:bg-sky-950/60 text-sky-700 dark:text-sky-300'
                          }`}
                        >
                          {ch.footprintType}
                        </span>
                        <div className="font-mono font-bold text-slate-800 dark:text-slate-200 mt-0.5">
                          {ch.validatedCount} validés
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Local Certified Creators Recommendation for Advertisers / Agencies / Admins */}
          {data.scope !== 'publisher' && data.audiencePassport.localCertifiedCreators.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <div className="flex items-center justify-between text-xs font-bold text-slate-800 dark:text-slate-100">
                <span className="inline-flex items-center gap-1.5">
                  <Navigation className="w-3.5 h-3.5 text-emerald-600" />
                  Créateurs Locaux Géo-Certifiés recommandés dans cette zone
                </span>
                <span className="text-[11px] text-slate-500">Badges de Quartier vérifiés</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                {data.audiencePassport.localCertifiedCreators.slice(0, 4).map((cr) => (
                  <div
                    key={cr.publisherId}
                    className="p-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-800/50 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-extrabold text-slate-900 dark:text-white truncate">{cr.publicName}</span>
                      <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        {cr.trustScore}/100
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {cr.district ? `${cr.district}, ` : ''}
                      {cr.city || cr.countryCode} · {cr.declaredAudienceSize.toLocaleString('fr-FR')} contacts
                    </div>
                    {cr.badges[0] && (
                      <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold max-w-full truncate">
                        <Award className="w-3 h-3 shrink-0" />
                        <span className="truncate">{cr.badges[0].badgeLabel}</span>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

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
            <BreakdownCard title="Continents" rows={data?.breakdowns?.byContinent || []} total={activeTotal} />
            <BreakdownCard title="Pays" rows={data?.breakdowns?.byCountry || []} total={activeTotal} />
            <BreakdownCard title="Villes" rows={data?.breakdowns?.byCity || []} total={activeTotal} />
            <BreakdownCard
              title="Quartiers détectés"
              rows={data?.breakdowns?.byDistrict || []}
              total={activeTotal}
              emptyText="Quartier précisé lors du ciblage local"
            />
          </div>
        )}

        {breakdownTab === 'tech' && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            <BreakdownCard
              title="Appareils"
              rows={(data?.breakdowns?.byDevice || []).map((r) => ({ ...r, label: DEVICE_LABELS[r.label] || r.label }))}
              total={activeTotal}
            />
            <BreakdownCard title="Systèmes (téléphone / PC)" rows={data?.breakdowns?.byOs || []} total={activeTotal} />
            <BreakdownCard title="Navigateurs" rows={data?.breakdowns?.byBrowser || []} total={activeTotal} />
            <BreakdownCard title="Type de connexion" rows={data?.breakdowns?.byConnection || []} total={activeTotal} />
          </div>
        )}

        {breakdownTab === 'sources' && (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <BreakdownCard
              title="Sources des visites"
              rows={(data?.breakdowns?.bySource || []).map((r) => ({ ...r, label: SOURCE_LABELS[r.label] || r.label }))}
              total={activeTotal}
            />
            <div className="border border-slate-100 dark:border-slate-800 rounded-xl p-3.5 space-y-2.5 bg-slate-50/60 dark:bg-slate-900/90">
              <div className="text-xs font-bold text-slate-800 dark:text-slate-100">Activité minute par minute (Heure:Minute)</div>
              {(data?.breakdowns?.byMinute || []).length === 0 ? (
                <p className="text-xs text-slate-400 py-4 text-center">En attente d'événements...</p>
              ) : (
                <div className="flex items-end gap-1.5 h-32 pt-2 overflow-x-auto">
                  {(data?.breakdowns?.byMinute || []).map((m) => {
                    const max = Math.max(1, ...(data?.breakdowns?.byMinute || []).map((x) => x.count));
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

      {/* Agency Clients Summary Grid (Visible when multiple clients are managed by the viewer) */}
      {(data?.byClient || []).length > 0 && (
        <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Building2 className="w-4 h-4 text-indigo-600" />
              <h3 className="text-sm font-bold text-slate-900">
                Synthèse Temps Réel par Client de l'Agence ({(data?.byClient || []).length} clients)
              </h3>
            </div>
            <span className="text-xs text-slate-500">
              Isolation stricte · Chaque client dispose de sa propre télémétrie dédiée
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {(data?.byClient || []).map((cl) => {
              const isSelected = clientId === cl.clientId;
              return (
                <div
                  key={cl.clientId}
                  className={`border rounded-xl p-3.5 space-y-2.5 transition-all ${
                    isSelected
                      ? 'border-indigo-600 bg-indigo-50/40 ring-2 ring-indigo-500/20 shadow-sm'
                      : 'border-slate-200 bg-slate-50/50 hover:bg-slate-100/60'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-bold text-xs text-slate-900 truncate">{cl.clientName}</div>
                      <div className="text-[11px] text-slate-500 flex items-center gap-1">
                        <MapPin className="w-3 h-3 text-slate-400" />
                        <span>Top ville : {cl.topCity || 'En cours'}</span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setClientId(isSelected ? 'ALL' : cl.clientId)}
                      className={`px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                        isSelected
                          ? 'bg-indigo-600 text-white'
                          : 'bg-white border border-slate-200 text-slate-700 hover:bg-indigo-50 hover:text-indigo-700'
                      }`}
                    >
                      {isSelected ? 'Sélectionné' : 'Filtrer'}
                    </button>
                  </div>

                  <div className="grid grid-cols-4 gap-1.5 pt-1 text-center border-t border-slate-200/60">
                    <div className="p-1 rounded bg-white border border-slate-100">
                      <div className="text-[10px] text-slate-400 font-medium">Spectateurs</div>
                      <div className="font-mono text-xs font-bold text-slate-800">{cl.uniqueSpectators}</div>
                    </div>
                    <div className="p-1 rounded bg-white border border-slate-100">
                      <div className="text-[10px] text-slate-400 font-medium">Clics OK</div>
                      <div className="font-mono text-xs font-bold text-emerald-600">{cl.validatedClicks}</div>
                    </div>
                    <div className="p-1 rounded bg-white border border-slate-100">
                      <div className="text-[10px] text-slate-400 font-medium">Contacts</div>
                      <div className="font-mono text-xs font-bold text-sky-600">{cl.validatedLeads}</div>
                    </div>
                    <div className="p-1 rounded bg-white border border-slate-100">
                      <div className="text-[10px] text-slate-400 font-medium">Bloqués</div>
                      <div className="font-mono text-xs font-bold text-rose-600">{cl.blockedEvents}</div>
                    </div>
                  </div>

                  {/* 1-Click Campaigns list for this client */}
                  {(() => {
                    const clCamps = (data?.campaigns || []).filter(
                      (c) => c.client_id === cl.clientId || String(c.client_name || '').toLowerCase() === cl.clientName.toLowerCase()
                    );
                    if (clCamps.length === 0) return null;
                    return (
                      <div className="pt-2 border-t border-slate-200/60 space-y-1">
                        <div className="text-[10px] text-slate-500 font-bold flex items-center justify-between">
                          <span>Campagnes de ce client ({clCamps.length}) :</span>
                          <span className="text-[9px] text-slate-400">1-clic pour isoler</span>
                        </div>
                        <div className="flex flex-wrap gap-1 max-h-24 overflow-y-auto">
                          {clCamps.map((camp) => {
                            const isCampActive = campaignId === camp.id && clientId === cl.clientId;
                            return (
                              <button
                                key={camp.id}
                                type="button"
                                onClick={() => {
                                  setClientId(cl.clientId);
                                  setCampaignId(camp.id);
                                }}
                                className={`text-[10px] px-2 py-0.5 rounded-md font-semibold transition-colors truncate max-w-full text-left ${
                                  isCampActive
                                    ? 'bg-emerald-600 text-white shadow-xs'
                                    : 'bg-white border border-slate-200 text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 hover:border-emerald-200'
                                }`}
                                title={camp.title}
                              >
                                {camp.title}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Live Seconde-par-Seconde Stream & Spectator Cockpit */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setStreamViewMode('feed')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 ${
                streamViewMode === 'feed'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Activity className="w-3.5 h-3.5" />
              Journal temps réel ({filteredLiveEvents.length})
            </button>
            <button
              type="button"
              onClick={() => setStreamViewMode('spectators')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors flex items-center gap-1.5 ${
                streamViewMode === 'spectators'
                  ? 'bg-slate-900 text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              <Users className="w-3.5 h-3.5" />
              Fiches Spectateurs Uniques ({filteredSpectatorProfiles.length})
            </button>
          </div>

          {/* Status quick toggle */}
          <div className="flex items-center gap-1.5 text-xs">
            <span className="text-slate-400 text-[11px] mr-1 hidden sm:inline">Statut :</span>
            {(
              [
                { id: 'ALL', label: 'Tous' },
                { id: 'validated', label: 'Validés (OK)' },
                { id: 'rejected', label: 'Bloqués (0 F)' },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setStreamStatusFilter(s.id)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold transition-colors ${
                  streamStatusFilter === s.id
                    ? s.id === 'rejected'
                      ? 'bg-rose-100 text-rose-800 border border-rose-200'
                      : s.id === 'validated'
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : 'bg-slate-800 text-white'
                    : 'bg-slate-50 border border-slate-200 text-slate-600 hover:bg-slate-100'
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>

        {/* Selected Event Forensic Inspector Modal / Banner */}
        {selectedStreamEvent && (
          <div className="rounded-xl border border-indigo-200 bg-indigo-50/50 p-4 space-y-3 relative">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-indigo-700" />
                <h4 className="text-xs font-bold text-indigo-950">
                  Inspecteur Forensique d’Événement en Direct
                </h4>
                <span className="font-mono text-[11px] bg-indigo-100 text-indigo-800 px-2 py-0.5 rounded font-bold">
                  {selectedStreamEvent.subscriberRef || 'Visiteur Anonyme'}
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase ${
                    selectedStreamEvent.status === 'validated'
                      ? 'bg-emerald-100 text-emerald-800'
                      : 'bg-rose-100 text-rose-800'
                  }`}
                >
                  {selectedStreamEvent.status === 'validated' ? 'Vérifié OK' : 'Fraude Bloquée (0 F)'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSelectedStreamEventId(null)}
                className="text-slate-400 hover:text-slate-700 p-1"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
              <div className="p-2 rounded-lg bg-white border border-indigo-100">
                <span className="text-slate-400 block text-[10px]">Horodatage</span>
                <span className="font-mono font-bold text-slate-800">
                  {new Date(selectedStreamEvent.createdAt).toLocaleTimeString('fr-FR')}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-white border border-indigo-100">
                <span className="text-slate-400 block text-[10px]">Empreinte IP (SHA-256)</span>
                <span className="font-mono font-bold text-slate-800 truncate block">
                  {selectedStreamEvent.ipHash ? `${selectedStreamEvent.ipHash.slice(0, 10)}...` : 'Protégée'}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-white border border-indigo-100">
                <span className="text-slate-400 block text-[10px]">Opérateur / FAI / ASN</span>
                <span className="font-semibold text-slate-800 truncate block">
                  {selectedStreamEvent.ispOrAsn || 'Réseau Mobile Télécom'}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-white border border-indigo-100">
                <span className="text-slate-400 block text-[10px]">Latence & WebRTC</span>
                <span className="font-semibold text-slate-800">
                  {selectedStreamEvent.latencyMs ?? 84} ms · {selectedStreamEvent.webrtcLeak ? '⚠️ Fuite' : 'Sécurisé'}
                </span>
              </div>
              <div className="p-2 rounded-lg bg-white border border-indigo-100">
                <span className="text-slate-400 block text-[10px]">Fuseau & Langue</span>
                <span className="font-semibold text-slate-800 truncate block">
                  {selectedStreamEvent.browserTimezone || 'UTC+1'} ({selectedStreamEvent.browserLocale || 'fr-FR'})
                </span>
              </div>
              <div className="p-2 rounded-lg bg-white border border-indigo-100">
                <span className="text-slate-400 block text-[10px]">Attribution Client</span>
                <span className="font-bold text-indigo-700 truncate block">
                  {selectedStreamEvent.clientName || 'Direct'}
                </span>
              </div>
            </div>

            {selectedStreamEvent.rejectionReason && (
              <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] flex items-center gap-2">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-rose-600" />
                <span>
                  <strong>Motif du rejet anti-fraude :</strong> {selectedStreamEvent.rejectionReason} — <em>Aucun débit client.</em>
                </span>
              </div>
            )}
          </div>
        )}

        {/* FEED MODE */}
        {streamViewMode === 'feed' && (
          <div>
            {filteredLiveEvents.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Aucun événement enregistré sur cette sélection de filtres.
              </p>
            ) : (
              <div className="divide-y divide-slate-100">
                {filteredLiveEvents.slice(0, 40).map((ev) => {
                  const DeviceIcon =
                    ev.deviceType === 'mobile' ? Smartphone : ev.deviceType === 'tablet' ? Tablet : Laptop;
                  const isValid = ev.status === 'validated';
                  const isSelected = selectedStreamEventId === ev.id;
                  return (
                    <div
                      key={ev.id}
                      onClick={() => setSelectedStreamEventId(isSelected ? null : ev.id)}
                      className={`py-2.5 px-2 rounded-lg transition-colors cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
                        isSelected ? 'bg-indigo-50/80 ring-1 ring-indigo-300' : 'hover:bg-slate-50'
                      }`}
                    >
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
                          <div className="font-semibold text-slate-900 truncate flex items-center gap-1.5">
                            <span>
                              {ev.countryName} ({ev.countryCode}) · {ev.city || ev.region || '-'}
                              {ev.district ? ` · ${ev.district}` : ''}
                            </span>
                            {ev.ispOrAsn && (
                              <span className="text-[10px] text-slate-400 font-normal hidden md:inline">
                                ({ev.ispOrAsn})
                              </span>
                            )}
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
                        {ev.subscriberRef && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-mono text-[10px] font-bold">
                            {ev.subscriberRef}
                          </span>
                        )}
                        {ev.publisherName && (
                          <span className="px-2 py-0.5 rounded-md bg-sky-50 text-sky-800 text-[10px] font-bold max-w-[130px] truncate">
                            {ev.publisherName}
                          </span>
                        )}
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
                            : ev.eventType === 'impression'
                            ? 'VUE'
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
        )}

        {/* SPECTATORS MODE */}
        {streamViewMode === 'spectators' && (
          <div className="space-y-3">
            {filteredSpectatorProfiles.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                Aucun profil spectateur identifié sur cette période.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {filteredSpectatorProfiles.slice(0, 30).map((sp) => {
                  const isExpanded = selectedSpectatorId === sp.spectatorId;
                  const fraudPct = sp.totalEvents > 0 ? Math.round((sp.blockedEvents / sp.totalEvents) * 100) : 0;
                  return (
                    <div
                      key={sp.spectatorId}
                      className="border border-slate-200 rounded-xl p-3.5 space-y-2.5 bg-slate-50/50 hover:bg-slate-100/60 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-mono text-xs font-bold text-slate-900 bg-white border border-slate-200 px-2 py-0.5 rounded-md">
                              {sp.subscriberRef}
                            </span>
                            <span className="text-[11px] text-slate-600 font-semibold">
                              {sp.countryName} · {sp.city}{sp.district ? ` (${sp.district})` : ''}
                            </span>
                          </div>
                          <div className="text-[10px] text-slate-400 mt-0.5 flex items-center gap-1.5 flex-wrap">
                            <span>{sp.deviceType} · {sp.osName} · {sp.browserName}</span>
                            {sp.ispOrAsn && <span>· FAI : {sp.ispOrAsn}</span>}
                          </div>
                        </div>

                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded uppercase shrink-0 ${
                            sp.blockedEvents === 0
                              ? 'bg-emerald-100 text-emerald-800'
                              : fraudPct > 50
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}
                        >
                          {sp.blockedEvents === 0 ? 'Fiable (0% fraude)' : `${fraudPct}% Rejets`}
                        </span>
                      </div>

                      {/* Stats summary */}
                      <div className="grid grid-cols-4 gap-1.5 text-center text-[10px] border-t border-slate-200/60 pt-2">
                        <div className="p-1 rounded bg-white">
                          <span className="text-slate-400 block">Actions</span>
                          <span className="font-mono font-bold text-slate-800">{sp.totalEvents}</span>
                        </div>
                        <div className="p-1 rounded bg-white">
                          <span className="text-slate-400 block">Clics OK</span>
                          <span className="font-mono font-bold text-emerald-600">{sp.validatedClicks}</span>
                        </div>
                        <div className="p-1 rounded bg-white">
                          <span className="text-slate-400 block">Contacts</span>
                          <span className="font-mono font-bold text-sky-600">{sp.validatedLeads}</span>
                        </div>
                        <div className="p-1 rounded bg-white">
                          <span className="text-slate-400 block">Bloqués</span>
                          <span className="font-mono font-bold text-rose-600">{sp.blockedEvents}</span>
                        </div>
                      </div>

                      {/* Clients and Campaigns Touched */}
                      <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                        <span className="truncate">
                          Clients : {(sp.clients || []).map((c) => c.clientName).join(', ') || 'Direct'}
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedSpectatorId(isExpanded ? null : sp.spectatorId)}
                          className="text-indigo-600 font-semibold hover:underline shrink-0 text-[11px]"
                        >
                          {isExpanded ? 'Masquer historique' : `Historique (${sp.recentActions?.length || 0})`}
                        </button>
                      </div>

                      {/* Expanded recent actions */}
                      {isExpanded && sp.recentActions && sp.recentActions.length > 0 && (
                        <div className="border-t border-slate-200 pt-2 space-y-1.5">
                          <div className="text-[10px] font-bold text-slate-700 uppercase tracking-wider">
                            Dernières interactions horodatées :
                          </div>
                          <div className="divide-y divide-slate-100 max-h-40 overflow-y-auto">
                            {sp.recentActions.map((act) => (
                              <div key={act.id} className="py-1 text-[10px] flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="font-mono text-slate-400">
                                    {new Date(act.createdAt).toLocaleTimeString('fr-FR')}
                                  </span>
                                  <span className="font-semibold text-slate-800 truncate">
                                    {act.campaignTitle}
                                  </span>
                                </div>
                                <span
                                  className={`px-1.5 py-0.2 rounded font-semibold shrink-0 ${
                                    act.status === 'validated'
                                      ? 'bg-emerald-50 text-emerald-700'
                                      : 'bg-rose-50 text-rose-700'
                                  }`}
                                >
                                  {act.eventType} · {act.status === 'validated' ? 'OK' : 'Bloqué'}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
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
