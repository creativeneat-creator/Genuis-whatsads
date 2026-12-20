import { useCallback, useEffect, useState } from 'react';
import { ExternalLink, RefreshCw, Store, Users, Wallet } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface AdminBusinessRow {
  id: string;
  slug: string;
  businessName: string;
  category: string;
  city: string;
  countryCode: string;
  currency: string;
  status: string;
  ownerName: string;
  ownerEmail: string;
  ownerRole: string;
  clientId: string | null;
  affiliateEnabled: boolean;
  affiliateDefaultBps: number;
  affiliatePayoutMode: 'manual' | 'auto_wallet';
  affiliateAttributionDays: number;
  fallbackImpressionsCount: number;
  confirmedSales: number;
  confirmedRevenueMinor: number;
  pendingCommissionMinor: number;
  paidCommissionMinor: number;
}

export function AdminLocalCommercePanel() {
  const [rows, setRows] = useState<AdminBusinessRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ businesses: AdminBusinessRow[] }>(
        '/api/v1/local-commerce/admin/businesses'
      );
      setRows(res.businesses || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement vitrines.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const patchAffiliate = async (
    id: string,
    payload: {
      affiliateEnabled?: boolean;
      affiliateDefaultBps?: number;
      affiliatePayoutMode?: 'manual' | 'auto_wallet';
      affiliateAttributionDays?: number;
    }
  ) => {
    setSavingId(id);
    setFeedback(null);
    setError(null);
    try {
      await apiRequest(`/api/v1/local-commerce/admin/businesses/${id}/affiliate`, {
        method: 'PATCH',
        body: payload,
      });
      setFeedback('Configuration d’affiliation mise à jour par l’administration.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de mettre à jour.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Store className="w-4 h-4 text-emerald-600" />
            Vitrines Locales &amp; Affiliation — Supervision Admin ({rows.length})
          </h3>
          <p className="text-[11px] text-slate-500">
            Choisissez le mode de paiement des commissions (manuel ou portefeuille auto) et supervisez les ventes confirmées [WA-XXXX].
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Actualiser
        </button>
      </div>

      {feedback && (
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3 py-2 text-xs font-semibold text-emerald-800">
          {feedback}
        </div>
      )}
      {error && (
        <div className="rounded-xl bg-rose-50 border border-rose-200 px-3 py-2 text-xs font-semibold text-rose-700">
          {error}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
              <th className="py-2 pr-3">Vitrine</th>
              <th className="py-2 pr-3">Propriétaire</th>
              <th className="py-2 pr-3">Ventes / CA</th>
              <th className="py-2 pr-3">Fallback Web</th>
              <th className="py-2 pr-3">Affiliation &amp; Taux</th>
              <th className="py-2 pr-3">Mode paiement</th>
              <th className="py-2 text-right">Commissions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((b) => (
              <tr key={b.id}>
                <td className="py-2.5 pr-3">
                  <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    {b.businessName}
                    <a
                      href={`/vitrine/${b.slug}`}
                      target="_blank"
                      rel="noreferrer"
                      className="text-slate-400 hover:text-emerald-600"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {b.city} ({b.countryCode}) · {b.status}
                  </div>
                </td>
                <td className="py-2.5 pr-3">
                  <div className="font-semibold text-slate-800 dark:text-slate-200">{b.ownerName}</div>
                  <div className="text-[10px] text-slate-500">
                    {b.ownerRole} {b.clientId ? `· client ${b.clientId.slice(0, 8)}` : ''}
                  </div>
                </td>
                <td className="py-2.5 pr-3">
                  <div className="font-bold">{b.confirmedSales} vente(s)</div>
                  <div className="text-[11px] font-mono text-emerald-700">
                    {b.confirmedRevenueMinor.toLocaleString('fr-FR')} {b.currency}
                  </div>
                </td>
                <td className="py-2.5 pr-3 font-mono text-slate-700 dark:text-slate-300">
                  {b.fallbackImpressionsCount.toLocaleString('fr-FR')}
                </td>
                <td className="py-2.5 pr-3">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savingId === b.id}
                      onClick={() => patchAffiliate(b.id, { affiliateEnabled: !b.affiliateEnabled })}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${
                        b.affiliateEnabled
                          ? 'bg-indigo-100 text-indigo-800'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      <Users className="w-3 h-3" />
                      {b.affiliateEnabled ? 'Active' : 'Inactive'}
                    </button>
                    <select
                      disabled={savingId === b.id}
                      value={Math.round(b.affiliateDefaultBps / 100)}
                      onChange={(e) =>
                        patchAffiliate(b.id, { affiliateDefaultBps: Number(e.target.value) * 100 })
                      }
                      className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-1 text-[11px] font-mono font-bold"
                    >
                      {[5, 8, 10, 12, 15, 20, 25, 30].map((pct) => (
                        <option key={pct} value={pct}>
                          {pct}%
                        </option>
                      ))}
                    </select>
                  </div>
                </td>
                <td className="py-2.5 pr-3">
                  <select
                    disabled={savingId === b.id}
                    value={b.affiliatePayoutMode}
                    onChange={(e) =>
                      patchAffiliate(b.id, {
                        affiliatePayoutMode: e.target.value === 'auto_wallet' ? 'auto_wallet' : 'manual',
                      })
                    }
                    className="rounded-lg border border-indigo-200 dark:border-indigo-700 bg-indigo-50/60 dark:bg-slate-800 px-2 py-1 text-[11px] font-bold text-indigo-900 dark:text-indigo-200"
                  >
                    <option value="manual">Manuel validé</option>
                    <option value="auto_wallet">Auto portefeuille</option>
                  </select>
                </td>
                <td className="py-2.5 text-right font-mono">
                  <div className="text-[11px] text-amber-700 font-bold">
                    {b.pendingCommissionMinor.toLocaleString('fr-FR')} {b.currency} dues
                  </div>
                  <div className="text-[10px] text-emerald-700 inline-flex items-center gap-1">
                    <Wallet className="w-3 h-3" />
                    {b.paidCommissionMinor.toLocaleString('fr-FR')} payées
                  </div>
                </td>
              </tr>
            ))}
            {rows.length === 0 && !loading && (
              <tr>
                <td colSpan={7} className="py-5 text-center text-slate-500">
                  Aucune vitrine locale créée pour le moment.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
