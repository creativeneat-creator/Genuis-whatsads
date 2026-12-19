import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Link2,
  Plus,
  QrCode,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { WebTrafficMapAndStats, type GeoCountryRow, type WebAnalyticsPayload } from './WebTrafficMapAndStats.tsx';

interface SmartLink {
  id: string;
  businessId?: string | null;
  productId?: string | null;
  shortCode: string;
  title: string;
  targetUrlDefault: string;
  targetUrlAndroid: string | null;
  targetUrlIos: string | null;
  targetUrlWhatsapp: string | null;
  countryRoutes: Record<string, string>;
  utmSource: string;
  utmMedium: string;
  utmCampaign: string;
  clicksCount: number;
  active: boolean;
  createdAt: string;
}

interface SmartLinksAnalytics {
  byCountry: GeoCountryRow[];
  byOs: Array<{ os: string; clicks: number }>;
  byDevice: Array<{ device: string; clicks: number }>;
  dailySeries: Array<{ day: string; clicks: number }>;
  recentEvents: WebAnalyticsPayload['recentEvents'];
}

export function SmartLinksPanel({ isAdminView = false }: { isAdminView?: boolean }) {
  const [links, setLinks] = useState<SmartLink[]>([]);
  const [analytics, setAnalytics] = useState<SmartLinksAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [qrModal, setQrModal] = useState<{ title: string; shortUrl: string; qrDataUrl: string } | null>(null);

  const [form, setForm] = useState({
    title: '',
    targetUrlDefault: '',
    targetUrlAndroid: '',
    targetUrlIos: '',
    targetUrlWhatsapp: '',
    countryRoutesText: '',
    customCode: '',
    utmSource: 'whatsads',
    utmCampaign: '',
  });

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const scope = isAdminView ? '?scope=all' : '';
      const [linksRes, statsRes] = await Promise.all([
        apiRequest<{ links: SmartLink[] }>(`/api/v1/smart-links${scope}`),
        apiRequest<SmartLinksAnalytics>(`/api/v1/smart-links/analytics${scope}`),
      ]);
      setLinks(linksRes.links || []);
      setAnalytics(statsRes);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur chargement Smart Links.');
    } finally {
      setLoading(false);
    }
  }, [isAdminView]);

  useEffect(() => {
    load();
  }, [load]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    let countryRoutes: Record<string, string> = {};
    if (form.countryRoutesText.trim()) {
      try {
        countryRoutes = JSON.parse(form.countryRoutesText.trim());
      } catch {
        setErr('Format JSON pays invalide. Exemple : {"CI":"https://exemple.ci","SN":"https://exemple.sn"}');
        return;
      }
    }
    try {
      const res = await apiRequest<{ link: SmartLink; shortUrl: string }>('/api/v1/smart-links', {
        method: 'POST',
        body: {
          title: form.title,
          targetUrlDefault: form.targetUrlDefault,
          targetUrlAndroid: form.targetUrlAndroid || undefined,
          targetUrlIos: form.targetUrlIos || undefined,
          targetUrlWhatsapp: form.targetUrlWhatsapp || undefined,
          countryRoutes,
          customCode: form.customCode || undefined,
          utmSource: form.utmSource || 'whatsads',
          utmCampaign: form.utmCampaign || undefined,
        },
      });
      setForm({
        title: '',
        targetUrlDefault: '',
        targetUrlAndroid: '',
        targetUrlIos: '',
        targetUrlWhatsapp: '',
        countryRoutesText: '',
        customCode: '',
        utmSource: 'whatsads',
        utmCampaign: '',
      });
      setMsg(`Smart Link créé : ${res.shortUrl}`);
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Impossible de créer le Smart Link.');
    }
  };

  const handleOpenQr = async (link: SmartLink) => {
    try {
      const res = await apiRequest<{ shortUrl: string; qrDataUrl: string }>(`/api/v1/smart-links/${link.id}/qr`);
      setQrModal({ title: link.title, shortUrl: res.shortUrl, qrDataUrl: res.qrDataUrl });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur génération QR.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await apiRequest(`/api/v1/smart-links/${id}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur suppression.');
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';

  return (
    <div className="space-y-5">
      {!isAdminView && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <Link2 className="w-4 h-4 text-emerald-400" />
                Smart Links & QR Dynamiques (Lot 7)
              </h3>
              <p className="text-xs text-slate-400 mt-0.5">
                Liens courts intelligents avec routage par pays, Android, iOS, WhatsApp, UTM automatiques et carte mondiale des clics.
              </p>
            </div>
            <button
              type="button"
              onClick={load}
              className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {msg && <div className="text-xs px-3 py-2 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">{msg}</div>}
          {err && <div className="text-xs px-3 py-2 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/30">{err}</div>}

          <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            <input
              required
              placeholder="Titre (ex. Promo Pack Cotonou)"
              value={form.title}
              onChange={(e) => setForm((p) => ({ ...p, title: e.target.value }))}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
            />
            <input
              required
              type="url"
              placeholder="URL par défaut (https://...)"
              value={form.targetUrlDefault}
              onChange={(e) => setForm((p) => ({ ...p, targetUrlDefault: e.target.value }))}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
            />
            <input
              placeholder="Alias court optionnel (ex. promo-bj)"
              value={form.customCode}
              onChange={(e) => setForm((p) => ({ ...p, customCode: e.target.value }))}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
            />
            <input
              type="url"
              placeholder="URL Android optionnelle (Play Store / Deep link)"
              value={form.targetUrlAndroid}
              onChange={(e) => setForm((p) => ({ ...p, targetUrlAndroid: e.target.value }))}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
            />
            <input
              type="url"
              placeholder="URL iOS optionnelle (App Store)"
              value={form.targetUrlIos}
              onChange={(e) => setForm((p) => ({ ...p, targetUrlIos: e.target.value }))}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
            />
            <input
              type="url"
              placeholder="URL WhatsApp mobile optionnelle (https://wa.me/...)"
              value={form.targetUrlWhatsapp}
              onChange={(e) => setForm((p) => ({ ...p, targetUrlWhatsapp: e.target.value }))}
              className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
            />
            <input
              placeholder='Routage pays JSON (ex. {"CI":"https://...","SN":"https://..."})'
              value={form.countryRoutesText}
              onChange={(e) => setForm((p) => ({ ...p, countryRoutesText: e.target.value }))}
              className="md:col-span-2 px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white font-mono"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs"
            >
              <Plus className="w-4 h-4" /> Créer le Smart Link
            </button>
          </form>
        </div>
      )}

      {/* List of Smart Links */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 flex items-center justify-between">
          <span className="text-xs font-bold text-slate-200">
            Liens actifs ({links.length})
          </span>
          {isAdminView && (
            <button type="button" onClick={load} className="text-xs text-slate-400 hover:text-white inline-flex items-center gap-1">
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Actualiser
            </button>
          )}
        </div>
        <div className="divide-y divide-slate-800/80">
          {links.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">Aucun Smart Link créé pour le moment.</div>
          ) : (
            links.map((link) => {
              const shortUrl = `${origin}/s/${link.shortCode}`;
              return (
                <div key={link.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-800/30">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white flex items-center gap-2">
                      {link.title}
                      {link.productId && (
                        <span className="px-1.5 py-0.5 rounded bg-sky-500/15 text-sky-300 text-[10px]">Produit Local</span>
                      )}
                    </div>
                    <div className="text-[11px] text-emerald-400 font-mono truncate">{shortUrl}</div>
                    <div className="text-[10px] text-slate-400 truncate">→ {link.targetUrlDefault}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="text-right mr-2">
                      <div className="text-sm font-black text-white">{link.clicksCount}</div>
                      <div className="text-[10px] text-slate-400">clics</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(shortUrl).catch(() => {});
                        setCopiedId(link.id);
                        setTimeout(() => setCopiedId(null), 1500);
                      }}
                      className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                      title="Copier le lien"
                    >
                      {copiedId === link.id ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleOpenQr(link)}
                      className="p-2 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30"
                      title="Voir QR Code PNG"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                    </button>
                    <a
                      href={shortUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
                      title="Tester la redirection"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <button
                      type="button"
                      onClick={() => handleDelete(link.id)}
                      className="p-2 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-300"
                      title="Supprimer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Unified Geo-Matrix Pro Analytics + Map */}
      {analytics && (
        <WebTrafficMapAndStats
          mode="smart_links"
          viewerRole={(analytics as { ipVisibleToViewer?: boolean }).ipVisibleToViewer ? 'advertiser' : 'publisher'}
          ipVisibleToViewer={Boolean((analytics as { ipVisibleToViewer?: boolean }).ipVisibleToViewer)}
          title="Carte Geo-Matrix Pro & Forensics des Smart Links"
          byCountry={analytics.byCountry}
          byCity={(analytics as WebAnalyticsPayload).byCity}
          byDistrict={(analytics as WebAnalyticsPayload).byDistrict}
          byOs={(analytics as WebAnalyticsPayload).byOs}
          dailySeries={analytics.dailySeries}
          byDevice={(analytics.byDevice || []).map((d) => ({ device: d.device, impressions: (d as { impressions?: number }).impressions ?? 0, clicks: d.clicks }))}
          recentEvents={analytics.recentEvents}
        />
      )}

      {/* QR Modal */}
      {qrModal && (
        <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4">
          <div className="w-full max-w-sm rounded-2xl border border-slate-700 bg-slate-900 p-5 text-center space-y-4">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-black text-white truncate">{qrModal.title}</h4>
              <button type="button" onClick={() => setQrModal(null)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="bg-white p-3 rounded-xl inline-block">
              <img src={qrModal.qrDataUrl} alt={`QR Code ${qrModal.title}`} className="w-56 h-56" />
            </div>
            <div className="text-[11px] text-emerald-400 font-mono break-all">{qrModal.shortUrl}</div>
            <a
              href={qrModal.qrDataUrl}
              download={`whatsads-qr-${qrModal.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs"
            >
              <Download className="w-4 h-4" /> Télécharger le QR PNG
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
