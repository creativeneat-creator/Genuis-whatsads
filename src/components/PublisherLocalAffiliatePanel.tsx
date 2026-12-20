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
      <div className="rounded-3xl border border-rose-200 bg-rose-50 p-4 text-xs font-semibold text-rose-700">
        {error}
      </div>
    );
  }

  if (!data) return null;

  const refCode = data.refCode;
  const visibleOrders =
    selectedStoreId === 'ALL' ? data.orders : data.orders.filter((o) => o.businessId === selectedStoreId);
  const mainCurrency = data.offers[0]?.currency || data.orders[0]?.currency || 'XOF';

  return (
    <div className="space-y-4">
      {/* Header + Totals */}
      <div className="rounded-3xl border border-indigo-200 bg-white overflow-hidden">
        <div className="px-4 py-3.5 border-b border-indigo-100 bg-indigo-50/70 flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-950">
              <Sparkles className="w-4 h-4 text-indigo-600" />
              Affiliation Locale — Mes Vitrines &amp; Commissions
            </div>
            <p className="text-[11px] text-indigo-800/80">
              Votre code partenaire unique : <span className="font-mono font-extrabold">{refCode}</span> — les taux ci-dessous sont visibles <strong>uniquement dans votre espace Éditeur</strong>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onOpenTrafficMap && (
              <button
                type="button"
                onClick={() => onOpenTrafficMap(selectedStoreId === 'ALL' ? undefined : selectedStoreId)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-bold cursor-pointer"
              >
                <MapPin className="w-3.5 h-3.5" />
                Carte de mon trafic
              </button>
            )}
            <button
              type="button"
              onClick={load}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-indigo-200 bg-white text-indigo-700 text-[11px] font-bold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Actualiser
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 p-4">
          <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3">
            <div className="text-[10px] font-bold uppercase text-slate-400">Vues ramenées</div>
            <div className="text-lg font-extrabold text-slate-900">{data.totals.views.toLocaleString('fr-FR')}</div>
          </div>
          <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3">
            <div className="text-[10px] font-bold uppercase text-slate-400">Clics WhatsApp</div>
            <div className="text-lg font-extrabold text-emerald-700">{data.totals.whatsappClicks.toLocaleString('fr-FR')}</div>
          </div>
          <div className="rounded-2xl bg-slate-50 border border-slate-100 p-3">
            <div className="text-[10px] font-bold uppercase text-slate-400">Commandes</div>
            <div className="text-lg font-extrabold text-slate-900">{data.totals.ordersCount}</div>
          </div>
          <div className="rounded-2xl bg-emerald-50 border border-emerald-100 p-3">
            <div className="text-[10px] font-bold uppercase text-emerald-700">Ventes confirmées</div>
            <div className="text-lg font-extrabold text-emerald-800">{data.totals.confirmedSales}</div>
          </div>
          <div className="rounded-2xl bg-amber-50 border border-amber-100 p-3">
            <div className="text-[10px] font-bold uppercase text-amber-700">À recevoir</div>
            <div className="text-sm font-extrabold font-mono text-amber-900 mt-1">
              {data.totals.pendingCommissionMinor.toLocaleString('fr-FR')} {mainCurrency}
            </div>
          </div>
          <div className="rounded-2xl bg-indigo-50 border border-indigo-100 p-3">
            <div className="text-[10px] font-bold uppercase text-indigo-700">Déjà payé</div>
            <div className="text-sm font-extrabold font-mono text-indigo-900 mt-1">
              {data.totals.paidCommissionMinor.toLocaleString('fr-FR')} {mainCurrency}
            </div>
          </div>
        </div>
      </div>

      {/* Storefront Cards (ONLY place where publishers see commission rates) */}
      {data.offers.length === 0 ? (
        <div className="rounded-3xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
          Aucune vitrine locale n’est encore ouverte à l’affiliation dans votre zone. Revenez bientôt !
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {data.offers.map((offer) => {
            const shareUrl = `${window.location.origin}/vitrine/${offer.slug}?ref=${refCode}`;
            return (
              <div
                key={offer.id}
                className="rounded-3xl border border-slate-200 bg-white overflow-hidden flex flex-col shadow-sm"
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
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-sky-100 text-sky-800'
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
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700">
                      Attribution {offer.attributionDays}j
                    </span>
                  </div>

                  {offer.tagline && <p className="text-xs text-slate-600">{offer.tagline}</p>}

                  {offer.affiliateNote && (
                    <div className="rounded-xl bg-amber-50 border border-amber-200 px-2.5 py-1.5 text-[11px] text-amber-900">
                      <strong>Consignes marchand :</strong> {offer.affiliateNote}
                    </div>
                  )}

                  {offer.productRates.length > 0 && (
                    <div className="space-y-1">
                      <div className="text-[10px] font-bold uppercase text-slate-400">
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
                              className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50/70 hover:bg-indigo-100 px-2 py-1 text-[10px] font-bold text-indigo-900 cursor-pointer"
                              title="Copier le lien affilié vers ce produit"
                            >
                              {pr.title.slice(0, 18)} · <span className="text-indigo-700">{pr.commissionPercent}%</span>
                              <Copy className="w-2.5 h-2.5" />
                              {copiedId === `p_${pr.id}` && <span className="text-emerald-700">OK</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-4 gap-1.5 text-center rounded-xl bg-slate-50 border border-slate-100 p-2 text-[10px]">
                    <div>
                      <div className="font-extrabold text-slate-900">{offer.myViews}</div>
                      <div className="text-slate-400">Vues</div>
                    </div>
                    <div>
                      <div className="font-extrabold text-emerald-700">{offer.myWhatsappClicks}</div>
                      <div className="text-slate-400">WA</div>
                    </div>
                    <div>
                      <div className="font-extrabold text-indigo-700">{offer.myConfirmedSales}</div>
                      <div className="text-slate-400">Ventes</div>
                    </div>
                    <div>
                      <div className="font-extrabold font-mono text-slate-900">
                        {(offer.myPendingCommissionMinor + offer.myPaidCommissionMinor).toLocaleString('fr-FR')}
                      </div>
                      <div className="text-slate-400">{offer.currency}</div>
                    </div>
                  </div>

                  <div className="mt-auto flex flex-wrap gap-1.5 pt-1">
                    <button
                      type="button"
                      onClick={() => copyLink(offer.id, shareUrl)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-bold cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedId === offer.id ? 'Lien copié !' : 'Copier mon lien ?ref='}
                    </button>
                    <a
                      href={shareUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center justify-center px-2.5 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600"
                      title="Ouvrir la vitrine"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    {onOpenTrafficMap && (
                      <button
                        type="button"
                        onClick={() => onOpenTrafficMap(offer.id)}
                        className="inline-flex items-center justify-center px-2.5 py-2 rounded-xl border border-sky-200 bg-sky-50 hover:bg-sky-100 text-sky-700 cursor-pointer"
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
      <div className="rounded-3xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-xs font-extrabold text-slate-900">
            Suivi de mes commandes &amp; commissions ({visibleOrders.length})
          </h4>
          {data.offers.length > 1 && (
            <select
              value={selectedStoreId}
              onChange={(e) => setSelectedStoreId(e.target.value)}
              className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold"
            >
              <option value="ALL">Toutes les vitrines</option>
              {data.offers.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.businessName}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-100 text-slate-500">
                <th className="py-2 pr-3">Code</th>
                <th className="py-2 pr-3">Vitrine / Produit</th>
                <th className="py-2 pr-3">Vente</th>
                <th className="py-2 pr-3">Ma commission</th>
                <th className="py-2 pr-3">Statut commande</th>
                <th className="py-2 text-right">Paiement</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {visibleOrders.map((o) => (
                <tr key={o.id}>
                  <td className="py-2 pr-3 font-mono font-bold text-indigo-700">{o.verificationCode}</td>
                  <td className="py-2 pr-3">
                    <div className="font-bold text-slate-900">{o.businessName}</div>
                    <div className="text-[11px] text-slate-500">{o.productTitle || 'Demande générale'}</div>
                  </td>
                  <td className="py-2 pr-3 font-semibold">
                    {o.amountMinor > 0 ? `${o.amountMinor.toLocaleString('fr-FR')} ${o.currency}` : '—'}
                  </td>
                  <td className="py-2 pr-3 font-mono font-extrabold text-indigo-700">
                    {o.commissionMinor > 0 ? `${o.commissionMinor.toLocaleString('fr-FR')} ${o.currency}` : '—'}
                  </td>
                  <td className="py-2 pr-3">
                    <span
                      className={`inline-flex px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                        o.status === 'confirmed_sale'
                          ? 'bg-emerald-100 text-emerald-800'
                          : o.status === 'cancelled'
                            ? 'bg-rose-100 text-rose-700'
                            : 'bg-amber-100 text-amber-800'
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
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                        <Wallet className="w-3 h-3" /> Versée wallet
                      </span>
                    ) : o.payoutStatus === 'paid_manual' ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-100 text-sky-800 text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" /> Payée manuel
                      </span>
                    ) : o.status === 'confirmed_sale' && o.commissionMinor > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-amber-100 text-amber-800 text-[10px] font-bold">
                        <Clock className="w-3 h-3" /> En attente
                      </span>
                    ) : (
                      <span className="text-[11px] text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {visibleOrders.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-4 text-center text-slate-500">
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
