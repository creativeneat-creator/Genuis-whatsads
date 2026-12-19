import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Activity, Check, Copy, Plus, RefreshCw, ShieldCheck, Smartphone } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface SdkApp {
  id: string;
  appName: string;
  platform: 'web' | 'wordpress' | 'android' | 'ios' | 'flutter' | 'react_native';
  bundleId: string;
  appKey: string;
  consentMode: 'opt_in' | 'opt_out' | 'essential_only';
  allowedFormats: string[];
  status: 'active' | 'paused' | 'suspended';
  eventsCount: number;
  lastEventAt: string | null;
}

interface AppAnalytics {
  app: SdkApp;
  byEvent: Array<{ eventName: string; count: number; consentedCount: number }>;
  recentEvents: Array<{
    id: string;
    eventName: string;
    format: string;
    consentGranted: boolean;
    countryCode: string;
    deviceOs: string;
    qualityStatus: string;
    createdAt: string;
  }>;
}

const FORMAT_OPTIONS = [
  { id: 'banner', label: 'Bannière' },
  { id: 'interstitial', label: 'Interstitiel' },
  { id: 'app_open', label: 'App Open' },
  { id: 'rewarded', label: 'Rewarded (récompensé)' },
  { id: 'native', label: 'Natif' },
];

export function AppGrowthSdkPanel({ onSelectAppKey }: { onSelectAppKey?: (key: string) => void }) {
  const [apps, setApps] = useState<SdkApp[]>([]);
  const [selected, setSelected] = useState<AppAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [form, setForm] = useState({
    appName: '',
    platform: 'android' as SdkApp['platform'],
    bundleId: '',
    consentMode: 'opt_in' as SdkApp['consentMode'],
    allowedFormats: ['banner', 'native', 'rewarded'],
  });

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ apps: SdkApp[] }>('/api/v1/sdk/apps');
      setApps(res.apps || []);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur chargement SDK Apps.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const toggleFormat = (fmt: string) => {
    setForm((p) => ({
      ...p,
      allowedFormats: p.allowedFormats.includes(fmt)
        ? p.allowedFormats.filter((x) => x !== fmt)
        : [...p.allowedFormats, fmt],
    }));
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ app: SdkApp }>('/api/v1/sdk/apps', {
        method: 'POST',
        body: JSON.stringify(form),
      });
      setForm({ appName: '', platform: 'android', bundleId: '', consentMode: 'opt_in', allowedFormats: ['banner', 'native', 'rewarded'] });
      setMsg(`Application "${res.app.appName}" enregistrée ! Clé SDK prête.`);
      onSelectAppKey?.(res.app.appKey);
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Impossible de créer l’application.');
    }
  };

  const handleViewAnalytics = async (appId: string) => {
    setErr(null);
    try {
      const data = await apiRequest<AppAnalytics>(`/api/v1/sdk/apps/${appId}/analytics`);
      setSelected(data);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Analytics indisponibles.');
    }
  };

  const handleToggleConsent = async (app: SdkApp, nextMode: SdkApp['consentMode']) => {
    try {
      await apiRequest(`/api/v1/sdk/apps/${app.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ consentMode: nextMode }),
      });
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Erreur mise à jour consentement.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-emerald-400" />
              App Growth & SDK (Web, Android, iOS, Flutter, React Native)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Enregistrez vos applications, choisissez vos formats applicatifs et pilotez la couche de consentement.
            </p>
          </div>
          <button
            type="button"
            onClick={load}
            className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200"
            title="Actualiser"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {msg && <div className="text-xs px-3 py-2 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">{msg}</div>}
        {err && <div className="text-xs px-3 py-2 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/30">{err}</div>}

        <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
          <input
            required
            placeholder="Nom de l’application"
            value={form.appName}
            onChange={(e) => setForm((p) => ({ ...p, appName: e.target.value }))}
            className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
          />
          <select
            value={form.platform}
            onChange={(e) => setForm((p) => ({ ...p, platform: e.target.value as SdkApp['platform'] }))}
            className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
          >
            <option value="android">Android (Kotlin)</option>
            <option value="ios">iOS (Swift)</option>
            <option value="flutter">Flutter (Dart)</option>
            <option value="react_native">React Native</option>
            <option value="web">Web App / PWA</option>
            <option value="wordpress">WordPress</option>
          </select>
          <input
            placeholder="Bundle ID / package (ex. com.app.shop)"
            value={form.bundleId}
            onChange={(e) => setForm((p) => ({ ...p, bundleId: e.target.value }))}
            className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
          />
          <select
            value={form.consentMode}
            onChange={(e) => setForm((p) => ({ ...p, consentMode: e.target.value as SdkApp['consentMode'] }))}
            className="px-3 py-2 rounded-lg bg-slate-950 border border-slate-700 text-xs text-white"
          >
            <option value="opt_in">Consentement strict (opt-in)</option>
            <option value="essential_only">Essentiel uniquement</option>
            <option value="opt_out">Opt-out</option>
          </select>
          <div className="md:col-span-2 lg:col-span-3 flex flex-wrap items-center gap-2">
            {FORMAT_OPTIONS.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => toggleFormat(f.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] font-bold border transition ${
                  form.allowedFormats.includes(f.id)
                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                    : 'bg-slate-950 text-slate-400 border-slate-800'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs"
          >
            <Plus className="w-4 h-4" /> Créer l’app SDK
          </button>
        </form>
      </div>

      {/* Registered Apps */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {apps.map((app) => (
          <div key={app.id} className="rounded-xl border border-slate-800 bg-slate-900 p-4 space-y-2.5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-white">{app.appName}</div>
                <div className="text-[11px] text-slate-400">
                  {app.platform.toUpperCase()} {app.bundleId ? `• ${app.bundleId}` : ''} • {app.eventsCount} événements
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                {app.status}
              </span>
            </div>
            <div className="flex items-center gap-2 bg-slate-950 border border-slate-800 rounded-lg px-2.5 py-1.5">
              <code className="text-[11px] text-emerald-300 flex-1 truncate">{app.appKey}</code>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(app.appKey).catch(() => {});
                  setCopiedKey(app.appKey);
                  onSelectAppKey?.(app.appKey);
                  setTimeout(() => setCopiedKey(null), 1500);
                }}
                className="text-xs text-slate-300 hover:text-white inline-flex items-center gap-1"
              >
                {copiedKey === app.appKey ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedKey === app.appKey ? 'Copié' : 'Copier'}
              </button>
            </div>
            <div className="flex flex-wrap gap-1">
              {app.allowedFormats.map((f) => (
                <span key={f} className="px-2 py-0.5 rounded bg-slate-800 text-[10px] text-slate-300 font-semibold">
                  {f}
                </span>
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-800/80">
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <select
                  value={app.consentMode}
                  onChange={(e) => handleToggleConsent(app, e.target.value as SdkApp['consentMode'])}
                  className="bg-slate-950 border border-slate-700 rounded px-1.5 py-0.5 text-[11px] text-slate-200"
                >
                  <option value="opt_in">opt_in</option>
                  <option value="essential_only">essential_only</option>
                  <option value="opt_out">opt_out</option>
                </select>
              </div>
              <button
                type="button"
                onClick={() => handleViewAnalytics(app.id)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-400 hover:text-sky-300"
              >
                <Activity className="w-3.5 h-3.5" /> Voir événements
              </button>
            </div>
          </div>
        ))}
        {!loading && apps.length === 0 && (
          <div className="md:col-span-2 rounded-xl border border-dashed border-slate-700 p-6 text-center text-xs text-slate-400">
            Aucune application enregistrée. Créez votre première app pour générer une clé SDK et suivre les installations, achats et vidéos récompensées.
          </div>
        )}
      </div>

      {selected && (
        <div className="rounded-xl border border-sky-500/30 bg-slate-900/80 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-black text-white">
              Événements SDK — {selected.app.appName}
            </h4>
            <button type="button" onClick={() => setSelected(null)} className="text-xs text-slate-400 hover:text-white">
              Fermer
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            {selected.byEvent.map((ev) => (
              <div key={ev.eventName} className="px-3 py-1.5 rounded-lg bg-slate-950 border border-slate-800 text-xs">
                <span className="font-bold text-emerald-400">{ev.eventName}</span>
                <span className="text-slate-300 ml-2">{ev.count} ({ev.consentedCount} consentis)</span>
              </div>
            ))}
            {selected.byEvent.length === 0 && <p className="text-xs text-slate-500">Aucun événement reçu pour cette application.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
