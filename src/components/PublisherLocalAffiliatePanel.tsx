import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  MapPin,
  RefreshCw,
  Sparkles,
  Store,
  Wallet,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

interface ProductRate {
  id: string;
  title: string;
  priceMinor: number;
  currency: string;
  commissionPercent: number;
}

interface PublisherAffiliateOffer {
  id: string;
  slug: string;
  businessName: string;
  category: string;
  city: string;
  countryCode: string;
  tagline: string;
  currency: string;
  commissionPercent: number;
  payoutMode: 'manual' | 'auto_wallet';
  attributionDays: number;
  affiliateNote: string;
  coverImageUrl: string;
  logoUrl: string;
  productRates: ProductRate[];
  myViews: number;
  myWhatsappClicks: number;
  myOrdersCount: number;
  myPendingOrders: number;
  myConfirmedSales: number;
  myPendingCommissionMinor: number;
  myPaidCommissionMinor: number;
}

interface PublisherAffiliateOrder {
  id: string;
  businessId: string;
  businessName: string;
  businessSlug: string;
  productTitle: string | null;
  verificationCode: string;
  quantity: number;
  amountMinor: number;
  currency: string;
  commissionMinor: number;
  payoutStatus: 'none' | 'pending_manual' | 'paid_manual' | 'paid_wallet';
  paidAt: string | null;
  status: string;
  createdAt: string;
}

interface DashboardResponse {
  refCode: string;
  totals: {
    views: number;
    whatsappClicks: number;
    ordersCount: number;
    confirmedSales: number;
    pendingCommissionMinor: number;
    paidCommissionMinor: number;
    byCurrency?: Record<string, { pendingMinor: number; paidMinor: number }>;
  };
  offers: PublisherAffiliateOffer[];
  orders: PublisherAffiliateOrder[];
}

interface PublisherLocalAffiliatePanelProps {
  onOpenTrafficMap?: (businessId?: string) => void;
}

export function PublisherLocalAffiliatePanel({ onOpenTrafficMap }: PublisherLocalAffiliatePanelProps) {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [selectedStoreId, setSelectedStoreId] = useState<string>('ALL');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<DashboardResponse>('/api/v1/local-commerce/publisher/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger vos offres d’affiliation locale.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const copyLink = (key: string, url: string) => {
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedId(key);
    setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 2200);
  };

  if (loading && !data) {
    return (
      <div className="rounded-3xl border border-indigo-200 bg-white p-6 text-center text-xs text-slate-500">
        Chargement de votre espace Affiliation &amp; Vitrines…
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-3xl border border-rose-200 dark:border-rose-800/70 bg-rose-50 dark:bg-rose-950/40 p-4 text-xs font-semibold text-rose-700 dark:text-rose-300">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const refCode = data.refCode;
  const visibleOrders =
    selectedStoreId === 'ALL' ? data.orders : data.orders.filter((o) => o.businessId === selectedStoreId);
  const mainCurrency = data.offers[0]?.currency || data.orders[0]?.currency || 'XOF';

  const currencyBreakdown = data.totals.byCurrency ? Object.entries(data.totals.byCurrency) : [];
  const hasMultipleCurrencies = currencyBreakdown.length > 1;

  const storeFilterOptions = Array.from(
    new Map<string, string>([
      ...data.offers.map((o) => [o.id, o.businessName] as [string, string]),
      ...data.orders.map((o) => [o.businessId, o.businessName] as [string, string]),
    ]).entries()
  ).map(([id, name]) => ({ id, name }));

  const renderCommissionTotal = (type: 'pending' | 'paid') => {
    if (selectedStoreId !== 'ALL') {
      const storeCur =
        data.offers.find((o) => o.id === selectedStoreId)?.currency ||
        visibleOrders[0]?.currency ||
        mainCurrency;
      const storeMinor = visibleOrders
        .filter((o) =>
          type === 'pending'
            ? o.payoutStatus === 'pending_manual'
            : o.payoutStatus === 'paid_manual' || o.payoutStatus === 'paid_wallet'
        )
        .reduce((s, o) => s + o.commissionMinor, 0);
      return `${storeMinor.toLocaleString('fr-FR')} ${storeCur}`;
    }
    if (hasMultipleCurrencies) {
      const parts = currencyBreakdown
        .filter(([, v]) => (type === 'pending' ? v.pendingMinor > 0 : v.paidMinor > 0))
        .map(([cur, v]) => `${(type === 'pending' ? v.pendingMinor : v.paidMinor).toLocaleString('fr-FR')} ${cur}`);
      if (parts.length > 0) return parts.join(' · ');
    }
    const val = type === 'pending' ? data.totals.pendingCommissionMinor : data.totals.paidCommissionMinor;
    return `${val.toLocaleString('fr-FR')} ${mainCurrency}`;
  };

  return (
    <div className="space-y-4">
      {/* Header + Totals */}
      <div className="rounded-3xl border border-indigo-200 dark:border-indigo-900/60 bg-white dark:bg-slate-900 overflow-hidden shadow-xs">
        <div className="px-4 py-3.5 border-b border-indigo-100 dark:border-indigo-900/50 bg-indigo-50/70 dark:bg-indigo-950/40 flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-950 dark:text-indigo-200">
              <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              Affiliation Locale — Mes Vitrines &amp; Commissions
            </div>
            <p className="text-[11px] text-indigo-800/80 dark:text-indigo-300/80">
              Votre code partenaire unique : <span className="font-mono font-extrabold">{refCode}</span> — les taux ci-dessous sont visibles <strong>uniquement dans votre espace Éditeur</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenTrafficMap && (
              <button
                type="button"
                onClick={() => onOpenTrafficMap(selectedStoreId === 'ALL' ? undefined : selectedStoreId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold cursor-pointer transition-colors"
              >
                <MapPin className="w-3.5 h-3.5" />
                Carte de mon trafic
              </button>
            )}
            <button
              type="button"
              onClick={load}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-indigo-200 dark:border-indigo-800 bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold cursor-pointer transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualiser
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 p-4">
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-3">
            <div className="text-[10px] font-bold uppercase text-slate-400 dark:text-slate-400">Vues ramenées</div>
            <div className="text-lg font-extrabold text-slate-900 dark:text-white">{data.totals.views.toLocaleString('fr-FR')}</div>
          </div>
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-3">
            <div className="text-[10px] font-bold uppercase text-slate-400 dark:text-slate-400">Clics WhatsApp</div>
            <div className="text-lg font-extrabold text-emerald-700 dark:text-emerald-400">{data.totals.whatsappClicks.toLocaleString('fr-FR')}</div>
          </div>
          <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-3">
            <div className="text-[10px] font-bold uppercase text-slate-400 dark:text-slate-400">Commandes</div>
            <div className="text-lg font-extrabold text-slate-900 dark:text-white">{data.totals.ordersCount}</div>
          </div>
          <div className="rounded-2xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-100 dark:border-emerald-800/50 p-3">
            <div className="text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-300">Ventes confirmées</div>
            <div className="text-lg font-extrabold text-emerald-800 dark:text-emerald-300">{data.totals.confirmedSales}</div>
          </div>
          <div className="rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-100 dark:border-amber-800/50 p-3">
            <div className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">À recevoir</div>
            <div className="text-sm font-extrabold font-mono text-amber-900 dark:text-amber-200 mt-1 truncate" title={renderCommissionTotal('pending')}>
              {renderCommissionTotal('pending')}
            </div>
          </div>
          <div className="rounded-2xl bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-800/50 p-3">
            <div className="text-[10px] font-bold uppercase text-indigo-700 dark:text-indigo-300">Déjà payé</div>
            <div className="text-sm font-extrabold font-mono text-indigo-900 dark:text-indigo-200 mt-1 truncate" title={renderCommissionTotal('paid')}>
              {renderCommissionTotal('paid')}
            </div>
          </div>
        </div>
      </div>

      {/* Storefront Cards (ONLY place where publishers see commission rates) */}
      {data.offers.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 text-center text-xs text-slate-500 dark:text-slate-400">
          Aucune vitrine locale n’est encore ouverte à l’affiliation dans votre zone. Revenez bientôt !
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {data.offers.map((offer) => {
            const shareUrl = `${window.location.origin}/vitrine/${offer.slug}?ref=${refCode}`;
            return (
              <div
                key={offer.id}
                className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden flex flex-col shadow-sm"
              >
                <div className="relative h-28 bg-slate-900 flex items-end p-3">
                  {offer.coverImageUrl ? (
                    <img
                      src={offer.coverImageUrl}
                      alt={offer.businessName}
                      className="absolute inset-0 w-full h-full object-cover opacity-80"
                    />
                  ) : null}
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/35 to-transparent" />
                  <div className="relative flex items-center gap-2.5 min-w-0 flex-1">
                    {offer.logoUrl ? (
                      <img
                        src={offer.logoUrl}
                        alt=""
                        className="w-10 h-10 rounded-xl object-cover border border-white/40 bg-white shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                        <Store className="w-5 h-5" />
                      </div>
                    )}
                    <div className="min-w-0 text-white">
                      <div className="text-sm font-extrabold truncate">{offer.businessName}</div>
                      <div className="text-[11px] text-slate-200 truncate">
                        {offer.category} · {offer.city} ({offer.countryCode})
                      </div>
                    </div>
                  </div>
                  <div className="relative shrink-0 rounded-xl bg-indigo-600 text-white px-2.5 py-1 text-center shadow">
                    <div className="text-sm font-extrabold leading-tight">{offer.commissionPercent}%</div>
                    <div className="text-[9px] font-bold uppercase tracking-wide text-indigo-100">Commission</div>
                  </div>
                </div>

                <div className="p-3.5 space-y-2.5 flex-1 flex flex-col">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-bold">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-lg ${
                        offer.payoutMode === 'auto_wallet'
                          ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                          : 'bg-sky-100 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300'
                      }`}
                    >
                      {offer.payoutMode === 'auto_wallet' ? (
                        <>
                          <Wallet className="w-3 h-3" /> Paiement auto portefeuille
                        </>
                      ) : (
                        <>
                          <Clock className="w-3 h-3" /> Paiement manuel validé
                        </>
                      )}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                      Attribution {offer.attributionDays}j
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300">
                      Achat Express suivi
                    </span>
                  </div>

                  {offer.tagline && <p className="text-xs text-slate-600 dark:text-slate-400">{offer.tagline}</p>}

                  {offer.affiliateNote && (
                    <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-2.5 py-1.5 text-[11px] text-amber-900 dark:text-amber-200">
                      <strong>Consignes marchand :</strong> {offer.affiliateNote}
                    </div>
                  )}

                  {offer.productRates.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-bold uppercase text-slate-400 dark:text-slate-500">
                        Taux spéciaux par produit :
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {offer.productRates.map((pr) => {
                          const pUrl = `${shareUrl}&product=${encodeURIComponent(pr.id)}`;
                          return (
                            <button
                              key={pr.id}
                              type="button"
                              onClick={() => copyLink(`p_${pr.id}`, pUrl)}
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 dark:border-indigo-800 bg-indigo-50/70 dark:bg-indigo-950/40 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 px-2 py-1 text-[10px] font-bold text-indigo-900 dark:text-indigo-200 cursor-pointer"
                              title="Copier le lien affilié vers ce produit"
                            >
                              {pr.title.slice(0, 18)} · <span className="text-indigo-700 dark:text-indigo-400">{pr.commissionPercent}%</span>
                              <Copy className="w-2.5 h-2.5" />
                              {copiedId === `p_${pr.id}` && <span className="text-emerald-700 dark:text-emerald-400">OK</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-4 gap-1.5 text-center rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-100 dark:border-slate-800 p-2 text-[10px]">
                    <div>
                      <div className="font-extrabold text-slate-900 dark:text-white">{offer.myViews}</div>
                      <div className="text-slate-400 dark:text-slate-500">Vues</div>
                    </div>
                    <div>
                      <div className="font-extrabold text-emerald-700 dark:text-emerald-400">{offer.myWhatsappClicks}</div>
                      <div className="text-slate-400 dark:text-slate-500">WA</div>
                    </div>
                    <div>
                      <div className="font-extrabold text-indigo-700 dark:text-indigo-400">{offer.myConfirmedSales}</div>
                      <div className="text-slate-400 dark:text-slate-500">Ventes</div>
                    </div>
                    <div>
                      <div className="font-extrabold font-mono text-slate-900 dark:text-white">
                        {(offer.myPendingCommissionMinor + offer.myPaidCommissionMinor).toLocaleString('fr-FR')}
                      </div>
                      <div className="text-slate-400 dark:text-slate-500">{offer.currency}</div>
                    </div>
                  </div>

                  <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => copyLink(offer.id, shareUrl)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer transition-colors shadow-sm"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedId === offer.id ? 'Lien copié !' : 'Copier mon lien ?ref='}
                    </button>
                    <a
                      href={shareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-50 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors"
                      title="Ouvrir la vitrine"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    {onOpenTrafficMap && (
                      <button
                        type="button"
                        onClick={() => onOpenTrafficMap(offer.id)}
                        className="inline-flex items-center justify-center px-2.5 py-2 rounded-xl border border-sky-200 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 text-sky-700 dark:text-sky-300 cursor-pointer transition-colors"
                        title="Voir mes visites sur la carte"
                      >
                        <MapPin className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Publisher Affiliate Orders & Commissions History */}
      <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold text-slate-900 dark:text-white">
            Suivi de mes commandes &amp; commissions ({visibleOrders.length})
          </h4>
          {storeFilterOptions.length > 1 && (
            <select
              value={selectedStoreId}
              onChange={(e) => setSelectedStoreId(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 px-2.5 py-1 text-[11px] font-semibold"
            >
              <option value="ALL">Toutes les vitrines</option>
              {storeFilterOptions.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2 pr-3">Code</th>
                <th className="py-2 pr-3">Vitrine / Produit</th>
                <th className="py-2 pr-3">Vente</th>
                <th className="py-2 pr-3">Ma commission</th>
                <th className="py-2 pr-3">Statut commande</th>
                <th className="py-2 text-right">Paiement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleOrders.map((o) => (
                <tr key={o.id}>
                  <td className="py-2 pr-3 font-mono font-bold text-indigo-700 dark:text-indigo-400">{o.verificationCode}</td>
                  <td className="py-2 pr-3">
                    <div className="font-bold text-slate-900 dark:text-white">{o.businessName}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">{o.productTitle || 'Demande générale'}</div>
                  </td>
                  <td className="py-2 pr-3 font-semibold text-slate-900 dark:text-slate-200">
                    {o.amountMinor > 0 ? `${o.amountMinor.toLocaleString('fr-FR')} ${o.currency}` : '—'}
                  </td>
                  <td className="py-2 pr-3 font-mono font-extrabold text-indigo-700 dark:text-indigo-400">
                    {o.commissionMinor > 0 ? `${o.commissionMinor.toLocaleString('fr-FR')} ${o.currency}` : '—'}
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                        o.status === 'confirmed_sale'
                          ? 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300'
                          : o.status === 'cancelled'
                            ? 'bg-rose-100 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300'
                      }`}
                    >
                      {o.status === 'confirmed_sale'
                        ? 'Confirmée'
                        : o.status === 'cancelled'
                          ? 'Annulée'
                          : 'En attente'}
                    </span>
                  </td>
                  <td className="py-2 text-right">
                    {o.payoutStatus === 'paid_wallet' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                        <Wallet className="w-3 h-3" /> Versée wallet
                      </span>
                    ) : o.payoutStatus === 'paid_manual' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-100 dark:bg-sky-950/50 text-sky-800 dark:text-sky-300 text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" /> Payée manuel
                      </span>
                    ) : o.status === 'confirmed_sale' && o.commissionMinor > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 text-[10px] font-bold">
                        <Clock className="w-3 h-3" /> En attente
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400 dark:text-slate-500">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {visibleOrders.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-slate-500 dark:text-slate-400">
                    Aucune commande attribuée à votre lien pour le moment. Partagez une vitrine sur WhatsApp !
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
