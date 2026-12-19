import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  Activity,
  Ban,
  CheckCircle2,
  Globe,
  Monitor,
  MousePointerClick,
  ShieldAlert,
  Smartphone,
} from 'lucide-react';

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

export interface WebAnalyticsPayload {
  summary: {
    totalEvents: number;
    impressions: number;
    viewableImpressions: number;
    clicks: number;
    conversions: number;
    validCount: number;
    filteredCount: number;
    blockedCount: number;
    ctrPct: number;
    viewabilityPct: number;
    ecpmMinor: number;
    publisherEarningMinor: number;
    grossSpendMinor: number;
  };
  byCountry: GeoCountryRow[];
  byDevice: Array<{ device: string; impressions: number; clicks: number }>;
  byFormat?: Array<{ format: string; impressions: number; clicks: number; revenueMinor: number }>;
  bySite?: Array<{ websiteId: string; domain: string; siteName: string; impressions: number; clicks: number; blocked: number; revenueMinor: number }>;
  dailySeries: Array<{ day: string; impressions?: number; clicks: number; blocked?: number }>;
  recentEvents: Array<{
    id: string;
    eventType?: string;
    linkTitle?: string;
    shortCode?: string;
    isBillable?: boolean;
    qualityStatus?: string;
    qualityReason?: string | null;
    countryCode: string;
    deviceType: string;
    deviceOs?: string;
    referrerHost?: string;
    isBot?: boolean;
    siteDomain?: string;
    placementName?: string;
    publisherEarningMinor?: number;
    createdAt: string;
  }>;
}

interface Props {
  mode: 'web_ads' | 'smart_links';
  title?: string;
  byCountry: GeoCountryRow[];
  dailySeries: Array<{ day: string; impressions?: number; clicks: number; blocked?: number }>;
  byDevice: Array<{ device: string; impressions?: number; clicks: number }>;
  byFormat?: Array<{ format: string; impressions: number; clicks: number; revenueMinor: number }>;
  summary?: WebAnalyticsPayload['summary'];
  recentEvents: WebAnalyticsPayload['recentEvents'];
  currency?: string;
}

function StatusBadge({ status, isBot }: { status?: string; isBot?: boolean }) {
  if (isBot || status === 'blocked') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30">
        <Ban className="w-3 h-3" /> Bloqué
      </span>
    );
  }
  if (status === 'orange' || status === 'yellow') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30">
        <ShieldAlert className="w-3 h-3" /> {status === 'orange' ? 'Suspect' : 'Doublon'}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
      <CheckCircle2 className="w-3 h-3" /> Validé
    </span>
  );
}

export function WebTrafficMapAndStats({
  mode,
  title,
  byCountry,
  dailySeries,
  byDevice,
  byFormat,
  summary,
  recentEvents,
  currency = 'XOF',
}: Props) {
  const mapRef = useRef<HTMLDivElement | null>(null);
  const leafletInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  useEffect(() => {
    if (!mapRef.current || leafletInstanceRef.current) return;
    const map = L.map(mapRef.current, {
      center: [10, 4],
      zoom: 3,
      minZoom: 2,
      maxZoom: 12,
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
    }, 180);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && mapRef.current) {
      ro = new ResizeObserver(() => {
        try { map.invalidateSize(); } catch {}
      });
      ro.observe(mapRef.current);
    }

    return () => {
      window.clearTimeout(timer);
      ro?.disconnect();
      map.remove();
      leafletInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = leafletInstanceRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;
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
        fillOpacity: 0.4,
        weight: 2,
      });

      // Safe DOM popup (no untrusted innerHTML injection)
      const popupEl = document.createElement('div');
      popupEl.style.cssText = 'font-family:system-ui,sans-serif;font-size:12px;min-width:150px;color:#0f172a';
      const titleEl = document.createElement('div');
      titleEl.style.cssText = 'font-weight:800;margin-bottom:4px';
      titleEl.textContent = `${row.countryName} (${row.countryCode})`;
      popupEl.appendChild(titleEl);
      if (mode === 'web_ads') {
        const l1 = document.createElement('div');
        l1.textContent = `Impressions : ${(row.impressions || 0).toLocaleString('fr-FR')}`;
        const l2 = document.createElement('div');
        l2.textContent = `Clics valides : ${row.clicks.toLocaleString('fr-FR')}`;
        const l3 = document.createElement('div');
        l3.textContent = `Conversions : ${(row.conversions || 0).toLocaleString('fr-FR')}`;
        const l4 = document.createElement('div');
        l4.textContent = `Bloqués / suspects : ${(row.blocked || 0).toLocaleString('fr-FR')}`;
        popupEl.appendChild(l1);
        popupEl.appendChild(l2);
        popupEl.appendChild(l3);
        popupEl.appendChild(l4);
      } else {
        const l1 = document.createElement('div');
        l1.textContent = `Clics totaux : ${row.clicks.toLocaleString('fr-FR')}`;
        const l2 = document.createElement('div');
        l2.textContent = `Bots filtrés : ${(row.blocked || 0).toLocaleString('fr-FR')}`;
        popupEl.appendChild(l1);
        popupEl.appendChild(l2);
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
  }, [byCountry, mode]);

  const maxDaily = Math.max(
    1,
    ...dailySeries.map((d) => (mode === 'web_ads' ? (d.impressions || 0) + d.clicks : d.clicks))
  );

  return (
    <div className="space-y-4">
      {title && (
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-slate-100">
          <Globe className="w-4 h-4 text-emerald-500" />
          {title}
        </div>
      )}

      {summary && mode === 'web_ads' && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
            <div className="text-[11px] text-slate-400">Impressions valides</div>
            <div className="text-xl font-black text-white mt-0.5">{summary.impressions.toLocaleString('fr-FR')}</div>
            <div className="text-[11px] text-emerald-400">Visibilité : {summary.viewabilityPct}%</div>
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
          <div className="rounded-xl bg-slate-900 border border-slate-800 p-3">
            <div className="text-[11px] text-slate-400">Filtrage anti-fraude</div>
            <div className="text-xl font-black text-white mt-0.5">{summary.validCount.toLocaleString('fr-FR')} OK</div>
            <div className="text-[11px] text-rose-400">{summary.filteredCount.toLocaleString('fr-FR')} filtrés / bloqués</div>
          </div>
        </div>
      )}

      {/* Interactive Leaflet Map */}
      <div className="rounded-2xl border border-slate-800 bg-slate-950 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="font-bold text-slate-200 flex items-center gap-2">
            <Globe className="w-4 h-4 text-emerald-400" />
            Carte mondiale du trafic réel ({byCountry.length} pays détectés)
          </div>
          <div className="flex items-center gap-3 text-[11px] text-slate-400">
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" /> Trafic valide</span>
            <span className="inline-flex items-center gap-1"><span className="w-2.5 h-2.5 rounded-full bg-rose-500 inline-block" /> Bots bloqués</span>
          </div>
        </div>
        <div ref={mapRef} className="w-full h-[300px] bg-slate-900 z-0" />
        {byCountry.length === 0 && (
          <div className="px-4 py-2 text-[11px] text-slate-400 bg-slate-900/80 border-t border-slate-800">
            Aucun événement géolocalisé enregistré pour le moment. Les points apparaîtront automatiquement dès les premières impressions ou clics réels.
          </div>
        )}
      </div>

      {/* Daily Trend + Device/Format breakdown */}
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
                    <span className="w-24 text-right text-slate-200 font-semibold shrink-0">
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

      {/* Detailed Country Table */}
      {byCountry.length > 0 && (
        <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
          <div className="px-4 py-2.5 border-b border-slate-800 text-xs font-bold text-slate-200">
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
                  <th className="px-3 py-2 text-right">Bloqués</th>
                  {mode === 'web_ads' && <th className="px-3 py-2 text-right">Revenu</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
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

      {/* Validation & Rejection Log */}
      <div className="rounded-xl border border-slate-800 bg-slate-900 overflow-hidden">
        <div className="px-4 py-2.5 border-b border-slate-800 text-xs font-bold text-slate-200 flex items-center gap-2">
          <MousePointerClick className="w-4 h-4 text-emerald-400" />
          Journal en direct des validations & rejets ({recentEvents.length})
        </div>
        <div className="overflow-x-auto max-h-72 overflow-y-auto">
          <table className="w-full text-[11px] text-left">
            <thead className="bg-slate-950/80 text-slate-400 uppercase text-[10px] sticky top-0">
              <tr>
                <th className="px-3 py-2">Heure</th>
                <th className="px-3 py-2">{mode === 'web_ads' ? 'Site / Événement' : 'Lien / OS'}</th>
                <th className="px-3 py-2">Pays</th>
                <th className="px-3 py-2">Statut</th>
                <th className="px-3 py-2">{mode === 'web_ads' ? 'Motif / Gain' : 'Référent'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {recentEvents.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-5 text-center text-slate-500">
                    Aucun événement enregistré pour le moment.
                  </td>
                </tr>
              ) : (
                recentEvents.map((ev) => (
                  <tr key={ev.id} className="hover:bg-slate-800/30">
                    <td className="px-3 py-1.5 text-slate-400 font-mono whitespace-nowrap">
                      {new Date(ev.createdAt).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </td>
                    <td className="px-3 py-1.5 text-slate-200">
                      {mode === 'web_ads' ? (
                        <div>
                          <div className="font-semibold">{ev.siteDomain || '—'}</div>
                          <div className="text-[10px] text-slate-400">{ev.eventType} • {ev.deviceType}</div>
                        </div>
                      ) : (
                        <div>
                          <div className="font-semibold">{ev.linkTitle || ev.shortCode}</div>
                          <div className="text-[10px] text-slate-400">{ev.deviceOs} • {ev.deviceType}</div>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-slate-300 font-mono">{ev.countryCode}</td>
                    <td className="px-3 py-1.5">
                      <StatusBadge status={ev.qualityStatus} isBot={ev.isBot} />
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
