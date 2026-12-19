import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Globe2, Plus, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface DigitalAsset {
  id: string;
  canonicalSiteId: string;
  assetKind: string;
  label: string;
  url: string;
  domain: string;
  verificationStatus: string;
  seoSyncStatus: string;
}

const KIND_LABELS: Record<string, string> = {
  website: 'Site Web',
  domain: 'Domaine',
  social_profile: 'Profil social',
  local_store: 'Vitrine locale',
  landing_page: 'Landing page',
  platform: 'Plateforme',
};

export function MyDigitalAssetsCard() {
  const [assets, setAssets] = useState<DigitalAsset[]>([]);
  const [loading, setLoading] = useState(true);
  const [label, setLabel] = useState('');
  const [url, setUrl] = useState('');
  const [assetKind, setAssetKind] = useState<'website' | 'domain' | 'social_profile' | 'landing_page' | 'local_store'>('website');
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ assets: DigitalAsset[] }>('/api/v1/v2/my-assets');
      setAssets(res.assets || []);
    } catch {
      // Keep quiet if unavailable
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleAdd = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      await apiRequest('/api/v1/v2/my-assets', {
        method: 'POST',
        body: JSON.stringify({ label, url, assetKind }),
      });
      setLabel('');
      setUrl('');
      setMsg('Actif déclaré dans votre registre canonique et mis en file pour GENIUS/GENIIS SEO.');
      await load();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Impossible d’enregistrer cet actif.');
    }
  };

  return (
    <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-emerald-600" />
            Mes Actifs Numériques (Registre canonique GENIUS/GENIIS SEO)
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Vos sites, profils sociaux et vitrines sont référencés une seule fois sans doublon et synchronisés sans données financières privées.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer"
          aria-label="Actualiser les actifs"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {err && <div className="rounded-xl bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-[11px] text-rose-700 dark:text-rose-200">{err}</div>}
      {msg && <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 px-3 py-2 text-[11px] text-emerald-800 dark:text-emerald-200">{msg}</div>}

      <form onSubmit={handleAdd} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
        <select
          value={assetKind}
          onChange={(e) => setAssetKind(e.target.value as 'website' | 'domain' | 'social_profile' | 'landing_page' | 'local_store')}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
        >
          <option value="website">Site Web</option>
          <option value="domain">Domaine</option>
          <option value="social_profile">Profil social</option>
          <option value="landing_page">Landing page</option>
          <option value="local_store">Vitrine locale</option>
        </select>
        <input
          required
          placeholder="Libellé (ex. Page Instagram)"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
        />
        <input
          required
          placeholder="https://..."
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          Déclarer
        </button>
      </form>

      {assets.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                <th className="py-1.5 pr-2">Type</th>
                <th className="py-1.5 pr-2">Libellé</th>
                <th className="py-1.5 pr-2">URL</th>
                <th className="py-1.5 pr-2">ID canonique</th>
                <th className="py-1.5">Sync SEO</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {assets.map((a) => (
                <tr key={a.id}>
                  <td className="py-2 pr-2 font-semibold">{KIND_LABELS[a.assetKind] || a.assetKind}</td>
                  <td className="py-2 pr-2">{a.label}</td>
                  <td className="py-2 pr-2 text-emerald-700 dark:text-emerald-400 truncate max-w-[200px]">
                    <a href={a.url} target="_blank" rel="noreferrer" className="hover:underline">
                      {a.url}
                    </a>
                  </td>
                  <td className="py-2 pr-2 font-mono text-[10px] text-slate-500">{a.canonicalSiteId}</td>
                  <td className="py-2">
                    <span
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                        a.seoSyncStatus === 'synced'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}
                    >
                      {a.seoSyncStatus}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : !loading ? (
        <div className="text-[11px] text-slate-500 py-2">
          Aucun actif déclaré pour l’instant. Vos sites vérifiés et vitrines locales apparaissent automatiquement ici.
        </div>
      ) : null}
    </div>
  );
}
