import { Fragment, useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  RefreshCw,
  Store,
  Trash2,
  Users,
  Wallet,
  XCircle,
} from 'lucide-react';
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

interface AdminOrderRow {
  id: string;
  productTitle: string | null;
  verificationCode: string;
  customerName: string;
  customerPhone: string;
  declaredAmountMinor: number;
  currency: string;
  affiliateRef: string | null;
  affiliateCommissionMinor: number;
  affiliatePayoutStatus: 'none' | 'pending_manual' | 'paid_manual' | 'paid_wallet';
  status: 'whatsapp_initiated' | 'quote_requested' | 'confirmed_sale' | 'cancelled';
  createdAt: string;
}

export function AdminLocalCommercePanel() {
  const [rows, setRows] = useState<AdminBusinessRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [rateDrafts, setRateDrafts] = useState<Record<string, string>>({});
  const [daysDrafts, setDaysDrafts] = useState<Record<string, string>>({});
  const [expandedBizId, setExpandedBizId] = useState<string | null>(null);
  const [ordersByBiz, setOrdersByBiz] = useState<Record<string, AdminOrderRow[]>>({});
  const [loadingOrdersId, setLoadingOrdersId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ businesses: AdminBusinessRow[] }>(
        '/api/v1/local-commerce/admin/businesses'
      );
      const list = res.businesses || [];
      setRows(list);
      const nextRates: Record<string, string> = {};
      const nextDays: Record<string, string> = {};
      for (const b of list) {
        nextRates[b.id] = String(Math.round((b.affiliateDefaultBps || 0) / 100));
        nextDays[b.id] = String(b.affiliateAttributionDays || 30);
      }
      setRateDrafts(nextRates);
      setDaysDrafts(nextDays);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement vitrines.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const loadBizOrders = useCallback(async (bizId: string) => {
    setLoadingOrdersId(bizId);
    try {
      const res = await apiRequest<{ orders: AdminOrderRow[] }>(
        `/api/v1/local-commerce/businesses/${bizId}/details`
      );
      setOrdersByBiz((prev) => ({ ...prev, [bizId]: res.orders || [] }));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les commandes.');
    } finally {
      setLoadingOrdersId(null);
    }
  }, []);

  const toggleExpand = async (bizId: string) => {
    if (expandedBizId === bizId) {
      setExpandedBizId(null);
      return;
    }
    setExpandedBizId(bizId);
    await loadBizOrders(bizId);
  };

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

  const handleOrderAction = async (
    bizId: string,
    orderId: string,
    status: 'confirmed_sale' | 'cancelled'
  ) => {
    setSavingId(bizId);
    setError(null);
    try {
      const res = await apiRequest<{ payoutWarning?: string | null }>(
        `/api/v1/local-commerce/orders/${orderId}`,
        {
          method: 'PATCH',
          body: { status },
        }
      );
      setFeedback(
        res.payoutWarning
          ? `Commande mise à jour. ${res.payoutWarning}`
          : status === 'confirmed_sale'
            ? 'Vente confirmée par l’administration.'
            : 'Commande annulée.'
      );
      await Promise.all([load(), loadBizOrders(bizId)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de mettre à jour la commande.');
    } finally {
      setSavingId(null);
    }
  };

  const handleSettlePayout = async (bizId: string, orderId: string, mode: 'manual' | 'wallet') => {
    setSavingId(bizId);
    setError(null);
    try {
      await apiRequest(`/api/v1/local-commerce/orders/${orderId}/affiliate-payout`, {
        method: 'POST',
        body: { mode },
      });
      setFeedback(
        mode === 'wallet'
          ? 'Commission créditée automatiquement sur le portefeuille éditeur.'
          : 'Paiement manuel validé par l’administration.'
      );
      await Promise.all([load(), loadBizOrders(bizId)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de régler la commission.');
    } finally {
      setSavingId(null);
    }
  };

  const handleDeleteBusiness = async (bizId: string) => {
    setSavingId(bizId);
    setError(null);
    try {
      await apiRequest(`/api/v1/local-commerce/businesses/${bizId}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      if (expandedBizId === bizId) setExpandedBizId(null);
      setFeedback('Vitrine supprimée par l’administration.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Suppression impossible.');
    } finally {
      setSavingId(null);
    }
  };

  return (
    <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Store className="w-4 h-4 text-emerald-600" />
            Vitrines Locales &amp; Affiliation — Supervision Admin ({rows.length})
          </h3>
          <p className="text-[11px] text-slate-500">
            Configurez taux libres (0–50%), fenêtre d’attribution, mode de paiement (manuel ou portefeuille) et validez les commandes [WA-XXXX].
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
              <th className="py-2 pr-3">Affiliation &amp; Taux (%)</th>
              <th className="py-2 pr-3">Attrib. (j)</th>
              <th className="py-2 pr-3">Mode paiement</th>
              <th className="py-2 pr-3 text-right">Commissions</th>
              <th className="py-2 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {rows.map((b) => {
              const rateVal = rateDrafts[b.id] ?? String(Math.round(b.affiliateDefaultBps / 100));
              const daysVal = daysDrafts[b.id] ?? String(b.affiliateAttributionDays || 30);
              const isExpanded = expandedBizId === b.id;
              const bizOrders = ordersByBiz[b.id] || [];
              return (
                <Fragment key={b.id}>
                  <tr>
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
                      <div className="flex items-center gap-1.5">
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
                        <input
                          type="number"
                          min={0}
                          max={50}
                          disabled={savingId === b.id}
                          value={rateVal}
                          onChange={(e) => setRateDrafts((p) => ({ ...p, [b.id]: e.target.value }))}
                          onBlur={() => {
                            const pct = Math.max(0, Math.min(50, Math.round(Number(rateVal) || 0)));
                            if (pct * 100 !== b.affiliateDefaultBps) {
                              void patchAffiliate(b.id, { affiliateDefaultBps: pct * 100 });
                            }
                          }}
                          className="w-12 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-1 text-[11px] font-mono font-bold text-center"
                          title="Taux % libre (0 à 50%)"
                        />
                        <span className="text-[11px] font-bold text-slate-500">%</span>
                      </div>
                    </td>
                    <td className="py-2.5 pr-3">
                      <input
                        type="number"
                        min={1}
                        max={90}
                        disabled={savingId === b.id}
                        value={daysVal}
                        onChange={(e) => setDaysDrafts((p) => ({ ...p, [b.id]: e.target.value }))}
                        onBlur={() => {
                          const d = Math.max(1, Math.min(90, Math.round(Number(daysVal) || 30)));
                          if (d !== b.affiliateAttributionDays) {
                            void patchAffiliate(b.id, { affiliateAttributionDays: d });
                          }
                        }}
                        className="w-12 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 py-1 text-[11px] font-mono font-bold text-center"
                        title="Durée d’attribution partenaire (1 à 90 jours)"
                      />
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
                    <td className="py-2.5 pr-3 text-right font-mono">
                      <div className="text-[11px] text-amber-700 font-bold">
                        {b.pendingCommissionMinor.toLocaleString('fr-FR')} {b.currency} dues
                      </div>
                      <div className="text-[10px] text-emerald-700 inline-flex items-center gap-1">
                        <Wallet className="w-3 h-3" />
                        {b.paidCommissionMinor.toLocaleString('fr-FR')} payées
                      </div>
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => toggleExpand(b.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-[11px] font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
                        >
                          Commandes
                          {isExpanded ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                        </button>
                        {confirmDeleteId === b.id ? (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={savingId === b.id}
                              onClick={() => handleDeleteBusiness(b.id)}
                              className="px-2 py-1 rounded-lg bg-rose-600 text-white text-[10px] font-bold cursor-pointer"
                            >
                              Oui
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 rounded-lg bg-slate-100 text-slate-700 text-[10px] font-bold cursor-pointer"
                            >
                              Non
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(b.id)}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                            title="Supprimer la vitrine"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {isExpanded && (
                    <tr key={`${b.id}_orders`}>
                      <td colSpan={9} className="bg-slate-50/80 dark:bg-slate-800/40 p-3">
                        <div className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200 mb-2">
                          Commandes &amp; Commissions [WA-XXXX] — {b.businessName}
                        </div>
                        {loadingOrdersId === b.id ? (
                          <div className="text-[11px] text-slate-500 py-2">Chargement…</div>
                        ) : bizOrders.length === 0 ? (
                          <div className="text-[11px] text-slate-500 py-2">
                            Aucune commande enregistrée sur cette vitrine.
                          </div>
                        ) : (
                          <div className="divide-y divide-slate-200 dark:divide-slate-700 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                            {bizOrders.map((o) => (
                              <div
                                key={o.id}
                                className="p-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                              >
                                <div className="min-w-0 space-y-0.5">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono font-extrabold text-emerald-700">
                                      [{o.verificationCode}]
                                    </span>
                                    <span className="font-bold text-slate-900 dark:text-white">
                                      {o.productTitle || 'Demande vitrine'}
                                    </span>
                                    <span className="text-slate-500">
                                      · {o.declaredAmountMinor.toLocaleString('fr-FR')} {o.currency}
                                    </span>
                                    {o.affiliateRef && (
                                      <span className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-800 font-mono text-[10px] font-bold">
                                        {o.affiliateRef} ({o.affiliateCommissionMinor.toLocaleString('fr-FR')} {o.currency})
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    Statut : {o.status} · Paiement comm. : {o.affiliatePayoutStatus}
                                  </div>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                  {(o.status === 'whatsapp_initiated' || o.status === 'quote_requested') && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={savingId === b.id}
                                        onClick={() => handleOrderAction(b.id, o.id, 'confirmed_sale')}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-600 text-white font-bold cursor-pointer"
                                      >
                                        <CheckCircle2 className="w-3 h-3" />
                                        Confirmer vente
                                      </button>
                                      <button
                                        type="button"
                                        disabled={savingId === b.id}
                                        onClick={() => handleOrderAction(b.id, o.id, 'cancelled')}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-rose-200 text-rose-700 font-bold cursor-pointer"
                                      >
                                        <XCircle className="w-3 h-3" />
                                        Annuler
                                      </button>
                                    </>
                                  )}
                                  {o.status === 'confirmed_sale' && o.affiliatePayoutStatus === 'pending_manual' && (
                                    <>
                                      <button
                                        type="button"
                                        disabled={savingId === b.id}
                                        onClick={() => handleSettlePayout(b.id, o.id, 'manual')}
                                        className="px-2 py-1 rounded-lg bg-amber-600 text-white font-bold cursor-pointer"
                                      >
                                        Marquer payé
                                      </button>
                                      <button
                                        type="button"
                                        disabled={savingId === b.id}
                                        onClick={() => handleSettlePayout(b.id, o.id, 'wallet')}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600 text-white font-bold cursor-pointer"
                                      >
                                        <Wallet className="w-3 h-3" />
                                        Auto portefeuille
                                      </button>
                                    </>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        )}
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {rows.length === 0 && !loading && (
              <tr>
                <td colSpan={9} className="py-5 text-center text-slate-500">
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
