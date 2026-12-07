import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Compass,
  Crosshair,
  Flame,
  Layers,
  MapPin,
  Navigation,
  ShieldAlert,
  Store,
  Sun,
  Moon,
  ZoomIn,
} from 'lucide-react';
import {
  estimateTravelMinutes,
  haversineDistanceKm,
  resolveCityAtlas,
  type CityGeoAtlasEntry,
  type GeoMatrixLayerConfig,
  type GeoMatrixProfileMode,
  type StoreAnchorConfig,
} from '../lib/geoMatrixCatalog.ts';

export interface GeoMatrixDistrictZone {
  key: string;
  countryCode: string;
  city: string;
  district: string;
  totalCount: number;
  validatedCount: number;
  blockedCount: number;
  recentCount: number;
  lat: number;
  lng: number;
  channels: Record<string, number>;
}

export interface GeoMatrixLiveEvent {
  id: string;
  subscriberRef?: string | null;
  campaignId: string;
  campaignTitle: string;
  publisherName: string | null;
  eventType: string;
  status: string;
  countryCode: string;
  countryName: string;
  city: string | null;
  district: string | null;
  lat: number;
  lng: number;
  trafficSource: string;
  deviceType: string;
  createdAt: string;
}

interface GeoMatrixLeafletViewProps {
  city: string;
  countryCode: string;
  profileMode: GeoMatrixProfileMode;
  layers: GeoMatrixLayerConfig;
  storeAnchor: StoreAnchorConfig | null;
  districtZones: GeoMatrixDistrictZone[];
  liveEvents: GeoMatrixLiveEvent[];
  selectedHubId: string | null;
  onSelectHubId: (hubId: string | null) => void;
  onUpdateStoreAnchor: (anchor: StoreAnchorConfig) => void;
  onSelectDistrict?: (districtName: string | null) => void;
  selectedDistrictFilter?: string | null;
  compactMobile?: boolean;
}

const SOURCE_BADGE_COLORS: Record<string, { short: string; color: string; label: string }> = {
  whatsapp_status: { short: 'WA', color: '#10B981', label: 'Statut WhatsApp' },
  whatsapp_channel: { short: 'CH', color: '#059669', label: 'Chaîne WhatsApp' },
  tiktok: { short: 'TT', color: '#F43F5E', label: 'TikTok' },
  youtube: { short: 'YT', color: '#EF4444', label: 'YouTube' },
  instagram: { short: 'IG', color: '#EC4899', label: 'Instagram' },
  facebook: { short: 'FB', color: '#3B82F6', label: 'Facebook' },
  telegram: { short: 'TG', color: '#0EA5E9', label: 'Telegram' },
  web_partner: { short: 'WB', color: '#8B5CF6', label: 'Web Partenaire' },
};

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function GeoMatrixLeafletView({
  city,
  countryCode,
  profileMode,
  layers,
  storeAnchor,
  districtZones,
  liveEvents,
  selectedHubId,
  onSelectHubId,
  onUpdateStoreAnchor,
  onSelectDistrict,
  selectedDistrictFilter,
  compactMobile = false,
}: GeoMatrixLeafletViewProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const tileLayerRef = useRef<L.TileLayer | null>(null);
  const overlayGroupRef = useRef<L.LayerGroup | null>(null);

  const [tileStyle, setTileStyle] = useState<'streets' | 'dark'>('streets');
  const [placingStoreMode, setPlacingStoreMode] = useState(false);
  const [serverCartoProxyEnabled, setServerCartoProxyEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/v1/public/map-tiles/status')
      .then((r) => (r.ok ? r.json() : { cartoProxyEnabled: false }))
      .then((data: { cartoProxyEnabled?: boolean }) => {
        if (!cancelled) setServerCartoProxyEnabled(Boolean(data?.cartoProxyEnabled));
      })
      .catch(() => {
        if (!cancelled) setServerCartoProxyEnabled(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const atlas: CityGeoAtlasEntry | null = useMemo(
    () => resolveCityAtlas(city, countryCode),
    [city, countryCode]
  );

  const mapCenter: [number, number] = useMemo(() => {
    if (storeAnchor && (profileMode === 'retail_store' || profileMode === 'restaurant_delivery')) {
      return [storeAnchor.lat, storeAnchor.lng];
    }
    if (atlas) return atlas.center;
    if (liveEvents.length > 0 && liveEvents[0].lat && liveEvents[0].lng) {
      return [liveEvents[0].lat, liveEvents[0].lng];
    }
    return [6.3654, 2.4085];
  }, [atlas, liveEvents, profileMode, storeAnchor]);

  // Compute proximity metrics around storeAnchor
  const storeProximityStats = useMemo(() => {
    if (!storeAnchor) return { within5Min: 0, within15Min: 0, within30Min: 0, totalNear: 0 };
    let within5Min = 0;
    let within15Min = 0;
    let within30Min = 0;
    for (const ev of liveEvents) {
      if (ev.status !== 'validated') continue;
      const distKm = haversineDistanceKm(storeAnchor.lat, storeAnchor.lng, ev.lat, ev.lng);
      const { motoMin, walkMin } = estimateTravelMinutes(distKm);
      const effectiveMin = Math.min(motoMin, walkMin);
      if (effectiveMin <= 5) within5Min += 1;
      if (effectiveMin <= 15) within15Min += 1;
      if (effectiveMin <= 30) within30Min += 1;
    }
    return {
      within5Min,
      within15Min,
      within30Min,
      totalNear: within30Min,
    };
  }, [liveEvents, storeAnchor]);

  // Initialize Leaflet Map once
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: mapCenter,
      zoom: atlas?.defaultZoom ?? 13,
      zoomControl: true,
      scrollWheelZoom: true,
      attributionControl: true,
    });

    const overlayGroup = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    overlayGroupRef.current = overlayGroup;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      tileLayerRef.current = null;
      overlayGroupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update Tile Layer (CARTO Voyager / OSM Streets vs CARTO Dark)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;

    const viteCartoKey = String(import.meta.env.VITE_CARTO_API_KEY || '').trim();
    if (!viteCartoKey && serverCartoProxyEnabled === null) {
      return;
    }

    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }

    let url: string;
    let attribution: string;

    if (serverCartoProxyEnabled) {
      url =
        tileStyle === 'streets'
          ? '/api/v1/public/map-tiles/voyager/{z}/{x}/{y}.png'
          : '/api/v1/public/map-tiles/dark_all/{z}/{x}/{y}.png';
      attribution = '&copy; OpenStreetMap &copy; CARTO';
    } else if (viteCartoKey) {
      const keyParam = `?key=${encodeURIComponent(viteCartoKey)}`;
      url =
        tileStyle === 'streets'
          ? `https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png${keyParam}`
          : `https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png${keyParam}`;
      attribution = '&copy; OpenStreetMap &copy; CARTO';
    } else {
      url =
        tileStyle === 'streets'
          ? 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png'
          : 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}{r}.png';
      attribution =
        tileStyle === 'streets'
          ? '&copy; OpenStreetMap contributors'
          : '&copy; OpenStreetMap &copy; CARTO';
    }

    const layer = L.tileLayer(url, {
      maxZoom: 19,
      attribution,
    }).addTo(map);
    tileLayerRef.current = layer;
  }, [tileStyle, serverCartoProxyEnabled]);

  // Re-center map smoothly when target city changes
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    map.setView(mapCenter, atlas?.defaultZoom ?? 13, { animate: true });
  }, [mapCenter, atlas?.defaultZoom]);

  // Handle interactive store placement click
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map) return;
    const onClick = (e: L.LeafletMouseEvent) => {
      if (!placingStoreMode) return;
      const baseName = storeAnchor?.name || 'Ma Boutique';
      onUpdateStoreAnchor({
        name: baseName,
        address: `Position épinglée (${e.latlng.lat.toFixed(4)}, ${e.latlng.lng.toFixed(4)})`,
        city: atlas?.cityName || city || 'Cotonou',
        countryCode: atlas?.countryCode || countryCode || 'BJ',
        lat: Number(e.latlng.lat.toFixed(5)),
        lng: Number(e.latlng.lng.toFixed(5)),
        radiusMinutes: storeAnchor?.radiusMinutes || 15,
      });
      setPlacingStoreMode(false);
    };
    map.on('click', onClick);
    return () => {
      map.off('click', onClick);
    };
  }, [atlas, city, countryCode, onUpdateStoreAnchor, placingStoreMode, storeAnchor]);

  // Render all Geo-Matrix layers (Polygons, Isochrones, Influence Hubs, Live Multi-Channel Events)
  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = overlayGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    // 1. District Polygons & Heatmap Layer
    if (layers.districtPolygons && atlas) {
      const countsByDistrict = new Map<string, GeoMatrixDistrictZone>();
      for (const dz of districtZones) {
        countsByDistrict.set(dz.district.toLowerCase(), dz);
      }
      // Also count from liveEvents if districtZones wasn't pre-populated
      const liveDistrictCounts = new Map<string, { total: number; valid: number; blocked: number; channels: Record<string, number> }>();
      for (const ev of liveEvents) {
        if (!ev.district) continue;
        const k = ev.district.toLowerCase();
        const cur = liveDistrictCounts.get(k) || { total: 0, valid: 0, blocked: 0, channels: {} };
        cur.total += 1;
        if (ev.status === 'validated') cur.valid += 1;
        else cur.blocked += 1;
        cur.channels[ev.trafficSource] = (cur.channels[ev.trafficSource] || 0) + 1;
        liveDistrictCounts.set(k, cur);
      }

      const maxHeat = Math.max(
        1,
        ...atlas.districts.map((d) => {
          const z = countsByDistrict.get(d.name.toLowerCase());
          const l = liveDistrictCounts.get(d.name.toLowerCase());
          return Math.max(z?.totalCount || 0, l?.total || 0);
        })
      );

      for (const d of atlas.districts) {
        const z = countsByDistrict.get(d.name.toLowerCase());
        const l = liveDistrictCounts.get(d.name.toLowerCase());
        const total = Math.max(z?.totalCount || 0, l?.total || 0);
        const valid = Math.max(z?.validatedCount || 0, l?.valid || 0);
        const ratio = total / maxHeat;

        const isSelected =
          selectedDistrictFilter &&
          selectedDistrictFilter.toLowerCase() === d.name.toLowerCase();

        const fillColor =
          total === 0
            ? '#334155'
            : ratio >= 0.7
            ? '#F43F5E'
            : ratio >= 0.35
            ? '#F59E0B'
            : '#10B981';

        const poly = L.polygon(d.polygon, {
          color: isSelected ? '#FFFFFF' : fillColor,
          weight: isSelected ? 3 : 1.6,
          fillColor,
          fillOpacity: total === 0 ? 0.12 : 0.25 + ratio * 0.35,
          dashArray: total === 0 ? '4 4' : undefined,
        }).addTo(group);

        const deliveryLine =
          profileMode === 'restaurant_delivery'
            ? `<div style="margin-top:4px;font-weight:700;color:#d97706;">Zone Livraison ${d.deliveryZone} · ${d.deliveryFeeXof.toLocaleString('fr-FR')} FCFA</div>`
            : '';

        const channelsObj = z?.channels || l?.channels || {};
        const chSummary = Object.entries(channelsObj)
          .map(([ch, cnt]) => `${SOURCE_BADGE_COLORS[ch]?.label || ch}: <b>${cnt}</b>`)
          .join(' · ');

        poly.bindPopup(
          `<div style="min-width:190px;font-family:system-ui,sans-serif;font-size:12px;">
            <div style="font-weight:800;font-size:13px;color:#0f172a;">${escapeHtml(d.name)}</div>
            <div style="color:#64748b;font-size:11px;margin-bottom:6px;">${escapeHtml(d.landmarkHint)}</div>
            <div style="display:flex;gap:8px;font-weight:700;">
              <span style="color:#059669;">${valid} validés</span>
              <span style="color:#475569;">· ${total} total</span>
            </div>
            ${deliveryLine}
            ${chSummary ? `<div style="margin-top:5px;font-size:11px;color:#334155;">${chSummary}</div>` : ''}
          </div>`
        );

        poly.on('click', () => {
          if (onSelectDistrict) {
            onSelectDistrict(isSelected ? null : d.name);
          }
        });

        // Subtle label tooltip in center of district
        L.tooltip({
          permanent: true,
          direction: 'center',
          className: 'whatsads-district-label',
        })
          .setContent(
            `<span style="background:rgba(15,23,42,0.82);color:#f8fafc;padding:2px 6px;border-radius:6px;font-size:10px;font-weight:700;border:1px solid rgba(255,255,255,0.18);white-space:nowrap;">${escapeHtml(
              d.name
            )}${total > 0 ? ` (${total})` : ''}</span>`
          )
          .setLatLng(d.center)
          .addTo(group);
      }
    }

    // 2. Drive-to-Store / Delivery Isochrone Rings (5 min / 15 min / 30 min)
    if (layers.isochrones && storeAnchor) {
      const rings = [
        { minutes: 30, radiusMeters: 5500, color: '#0EA5E9', label: 'Zone 30 min (Moto / Livraison)' },
        { minutes: 15, radiusMeters: 2500, color: '#F59E0B', label: 'Zone 15 min (Proximité active)' },
        { minutes: 5, radiusMeters: 800, color: '#10B981', label: 'Zone 5 min (Cœur boutique)' },
      ];

      for (const r of rings) {
        L.circle([storeAnchor.lat, storeAnchor.lng], {
          radius: r.radiusMeters,
          color: r.color,
          weight: 1.8,
          dashArray: '6 4',
          fillColor: r.color,
          fillOpacity: 0.08,
        })
          .bindTooltip(r.label, { sticky: true })
          .addTo(group);
      }

      const storeIcon = L.divIcon({
        className: 'whatsads-store-pin',
        html: `<div style="display:flex;align-items:center;gap:4px;background:#059669;color:#fff;padding:4px 9px;border-radius:999px;font-size:11px;font-weight:800;border:2px solid #fff;box-shadow:0 6px 16px rgba(0,0,0,0.35);white-space:nowrap;">🏪 ${escapeHtml(
          storeAnchor.name
        )}</div>`,
        iconSize: [140, 28],
        iconAnchor: [70, 14],
      });

      L.marker([storeAnchor.lat, storeAnchor.lng], { icon: storeIcon })
        .bindPopup(
          `<div style="font-family:system-ui,sans-serif;font-size:12px;">
            <div style="font-weight:800;color:#059669;">🏪 ${escapeHtml(storeAnchor.name)}</div>
            <div style="color:#475569;margin-top:2px;">${escapeHtml(storeAnchor.address)}</div>
            <div style="margin-top:6px;font-weight:700;color:#0f172a;">
              ${storeProximityStats.within15Min} prospect(s) à moins de 15 min
            </div>
          </div>`
        )
        .addTo(group);
    }

    // 3. Influence Crossroads / Hubs Layer
    if (layers.influenceHubs && atlas) {
      for (const hub of atlas.hubs) {
        const nearbyEvents = liveEvents.filter(
          (ev) =>
            ev.status === 'validated' &&
            haversineDistanceKm(hub.lat, hub.lng, ev.lat, ev.lng) * 1000 <= Math.max(hub.radiusMeters, 1500)
        );
        const isHubSelected = selectedHubId === hub.id;

        const hubCircle = L.circle([hub.lat, hub.lng], {
          radius: hub.radiusMeters,
          color: isHubSelected ? '#FACC15' : '#A855F7',
          weight: isHubSelected ? 3 : 1.6,
          fillColor: '#A855F7',
          fillOpacity: isHubSelected ? 0.24 : 0.12,
        }).addTo(group);

        hubCircle.bindPopup(
          `<div style="font-family:system-ui,sans-serif;font-size:12px;">
            <div style="font-weight:800;color:#7E22CE;">📍 ${escapeHtml(hub.name)}</div>
            <div style="color:#64748b;font-size:11px;">Rayon d'influence : ${(hub.radiusMeters / 1000).toFixed(1)} km</div>
            <div style="margin-top:5px;font-weight:700;color:#0f172a;">${nearbyEvents.length} interaction(s) certifiée(s) autour de ce carrefour</div>
          </div>`
        );

        hubCircle.on('click', () => {
          onSelectHubId(isHubSelected ? null : hub.id);
        });

        const hubIcon = L.divIcon({
          className: 'whatsads-hub-pin',
          html: `<div style="background:${isHubSelected ? '#FACC15' : '#6D28D9'};color:${
            isHubSelected ? '#0f172a' : '#fff'
          };padding:2px 7px;border-radius:8px;font-size:10px;font-weight:800;border:1.5px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.3);white-space:nowrap;">⚡ ${escapeHtml(
            hub.name
          )} (${nearbyEvents.length})</div>`,
          iconSize: [140, 22],
          iconAnchor: [70, 11],
        });
        L.marker([hub.lat, hub.lng], { icon: hubIcon })
          .on('click', () => onSelectHubId(isHubSelected ? null : hub.id))
          .addTo(group);
      }
    }

    // 4. Live Multi-Channel Visitor / Subscriber Markers (K-Anonymized)
    const activeHub = atlas?.hubs.find((h) => h.id === selectedHubId) || null;
    for (const ev of liveEvents.slice(0, 160)) {
      if (
        selectedDistrictFilter &&
        ev.district &&
        ev.district.toLowerCase() !== selectedDistrictFilter.toLowerCase()
      ) {
        continue;
      }
      if (
        activeHub &&
        haversineDistanceKm(activeHub.lat, activeHub.lng, ev.lat, ev.lng) * 1000 > Math.max(activeHub.radiusMeters, 1500)
      ) {
        continue;
      }

      const isBlocked = ev.status !== 'validated';
      const srcMeta = SOURCE_BADGE_COLORS[ev.trafficSource] || {
        short: 'WA',
        color: '#10B981',
        label: ev.trafficSource,
      };
      const badgeColor = isBlocked ? '#F43F5E' : srcMeta.color;

      const markerIcon = L.divIcon({
        className: 'whatsads-event-pin',
        html: `<div style="width:24px;height:24px;border-radius:999px;background:${badgeColor};color:#fff;font-size:9px;font-weight:900;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 3px 10px rgba(0,0,0,0.4);">${
          isBlocked ? '!' : srcMeta.short
        }</div>`,
        iconSize: [24, 24],
        iconAnchor: [12, 12],
      });

      const timeStr = new Date(ev.createdAt).toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      });

      L.marker([ev.lat, ev.lng], { icon: markerIcon })
        .bindPopup(
          `<div style="font-family:system-ui,sans-serif;font-size:12px;min-width:190px;">
            <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px;">
              <span style="font-weight:800;color:${badgeColor};">${escapeHtml(srcMeta.label)}</span>
              <span style="font-family:monospace;font-size:11px;color:#64748b;">${timeStr}</span>
            </div>
            <div style="font-weight:700;color:#0f172a;">${escapeHtml(ev.district || ev.city || ev.countryName)} · ${escapeHtml(
            ev.city || ''
          )}</div>
            <div style="font-size:11px;color:#475569;margin-top:2px;">Campagne : ${escapeHtml(ev.campaignTitle)}</div>
            ${
              ev.publisherName
                ? `<div style="font-size:11px;color:#475569;">Créateur : ${escapeHtml(ev.publisherName)}</div>`
                : ''
            }
            ${
              ev.subscriberRef
                ? `<div style="font-size:10px;font-family:monospace;color:#334155;">Spectateur : ${escapeHtml(ev.subscriberRef)}</div>`
                : ''
            }
            <div style="margin-top:5px;font-weight:800;font-size:11px;color:${isBlocked ? '#E11D48' : '#059669'};">
              ${isBlocked ? '🛡 Bloqué anti-VPN/bot (0 F)' : '✓ Interaction certifiée (K-anonymat)'}
            </div>
          </div>`
        )
        .addTo(group);
    }
  }, [
    atlas,
    districtZones,
    layers.districtPolygons,
    layers.influenceHubs,
    layers.isochrones,
    liveEvents,
    onSelectDistrict,
    onSelectHubId,
    profileMode,
    selectedDistrictFilter,
    selectedHubId,
    storeAnchor,
    storeProximityStats.within15Min,
  ]);

  const handleUseMyGpsAsStore = () => {
    if (!navigator?.geolocation) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onUpdateStoreAnchor({
          name: storeAnchor?.name || 'Ma Boutique',
          address: 'Position GPS actuelle de votre commerce',
          city: atlas?.cityName || city || 'Cotonou',
          countryCode: atlas?.countryCode || countryCode || 'BJ',
          lat: Number(pos.coords.latitude.toFixed(5)),
          lng: Number(pos.coords.longitude.toFixed(5)),
          radiusMinutes: storeAnchor?.radiusMinutes || 15,
        });
      },
      () => {
        setPlacingStoreMode(true);
      },
      { enableHighAccuracy: true, timeout: 6000 }
    );
  };

  return (
    <div className="space-y-2.5">
      {/* HD Street Map Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2 text-xs">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 font-bold text-emerald-400">
            <ZoomIn className="w-3.5 h-3.5" />
            Loupe HD · {atlas?.cityName || city} ({atlas?.countryCode || countryCode})
          </span>

          {atlas && (
            <div className="flex items-center gap-1 overflow-x-auto max-w-full">
              {atlas.districts.slice(0, 6).map((d) => {
                const active = selectedDistrictFilter?.toLowerCase() === d.name.toLowerCase();
                return (
                  <button
                    key={d.slug}
                    type="button"
                    onClick={() => {
                      mapInstanceRef.current?.setView(d.center, 15, { animate: true });
                      onSelectDistrict?.(active ? null : d.name);
                    }}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors ${
                      active
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    {d.name}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {(profileMode === 'retail_store' || profileMode === 'restaurant_delivery' || layers.isochrones) && (
            <>
              <button
                type="button"
                onClick={() => setPlacingStoreMode((v) => !v)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-colors ${
                  placingStoreMode
                    ? 'bg-amber-400 text-slate-950'
                    : 'bg-slate-800 text-emerald-300 hover:bg-slate-700'
                }`}
              >
                <Store className="w-3 h-3" />
                {placingStoreMode ? 'Cliquez sur la carte...' : 'Placer ma boutique'}
              </button>
              <button
                type="button"
                onClick={handleUseMyGpsAsStore}
                className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 text-sky-300 hover:bg-slate-700 inline-flex items-center gap-1"
                title="Centrer l'anneau boutique sur ma position GPS actuelle"
              >
                <Crosshair className="w-3 h-3" />
                GPS Boutique
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setTileStyle((s) => (s === 'streets' ? 'dark' : 'streets'))}
            className="px-2.5 py-1 rounded-lg text-[11px] font-bold bg-slate-800 text-slate-200 hover:bg-slate-700 inline-flex items-center gap-1"
          >
            {tileStyle === 'streets' ? <Moon className="w-3 h-3" /> : <Sun className="w-3 h-3" />}
            {tileStyle === 'streets' ? 'Fond Radar' : 'Rues OSM'}
          </button>
        </div>
      </div>

      {/* Interactive Drive-to-Store / Delivery Banner when Store Anchor is active */}
      {layers.isochrones && storeAnchor && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 bg-emerald-950/50 border border-emerald-800/70 rounded-xl px-3 py-2 text-xs">
          <div className="flex items-center gap-2">
            <Navigation className="w-4 h-4 text-emerald-400 shrink-0" />
            <div>
              <div className="font-bold text-white truncate">{storeAnchor.name}</div>
              <div className="text-[11px] text-emerald-300/80 truncate">{storeAnchor.address}</div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Compass className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <div className="font-mono font-extrabold text-amber-300">
                {storeProximityStats.within15Min} prospects &lt; 15 min
              </div>
              <div className="text-[11px] text-slate-300">
                {storeProximityStats.within5Min} à 5 min · {storeProximityStats.within30Min} à 30 min
              </div>
            </div>
          </div>
          <div className="flex items-center justify-start sm:justify-end gap-1.5 text-[11px] text-slate-300">
            <ShieldAlert className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span>K-anonymat actif · Précision quartier</span>
          </div>
        </div>
      )}

      {/* Map Canvas */}
      <div
        className={`relative rounded-xl overflow-hidden border border-slate-800 bg-[#070D1A] ${
          compactMobile ? 'h-[320px] sm:h-[420px]' : 'h-[360px] sm:h-[450px]'
        }`}
      >
        <div ref={mapContainerRef} className="w-full h-full z-10" />

        {selectedHubId && (
          <div className="absolute bottom-3 left-3 z-[400] bg-slate-950/90 border border-amber-400/60 text-amber-200 px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-2">
            <Flame className="w-3.5 h-3.5 text-amber-400" />
            <span>Filtre Carrefour actif</span>
            <button
              type="button"
              onClick={() => onSelectHubId(null)}
              className="underline text-white font-bold"
            >
              Tout voir
            </button>
          </div>
        )}

        {!atlas && (
          <div className="absolute top-3 right-3 z-[400] bg-slate-950/85 border border-slate-700 text-slate-200 px-3 py-1.5 rounded-lg text-[11px] flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-sky-400" />
            <span>Rues HD actives · Polygones quartiers en apprentissage pour {city}</span>
          </div>
        )}
      </div>

      {/* Quick Delivery Zones / Crossroads Legend */}
      {atlas && (
        <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
          <span className="inline-flex items-center gap-1 text-slate-400 font-semibold">
            <MapPin className="w-3.5 h-3.5 text-emerald-400" />
            Carrefours d&apos;influence :
          </span>
          {atlas.hubs.map((hub) => {
            const active = selectedHubId === hub.id;
            return (
              <button
                key={hub.id}
                type="button"
                onClick={() => {
                  onSelectHubId(active ? null : hub.id);
                  mapInstanceRef.current?.setView([hub.lat, hub.lng], 15, { animate: true });
                }}
                className={`px-2 py-1 rounded-lg border text-[11px] font-semibold transition-colors ${
                  active
                    ? 'bg-amber-400 border-amber-300 text-slate-950'
                    : 'bg-slate-800/80 border-slate-700 text-slate-200 hover:bg-slate-700'
                }`}
              >
                ⚡ {hub.name}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
