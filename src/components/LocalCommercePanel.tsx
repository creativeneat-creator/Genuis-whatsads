import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Megaphone,
  Package,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  Wand2,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { LocalStoreQrKitModal } from './LocalStoreQrKitModal.tsx';

interface Business {
  id: string;
  slug: string;
  canonicalAssetId: string | null;
  businessName: string;
  category: string;
  tagline: string;
  description: string;
  countryCode: string;
  city: string;
  addressText: string;
  whatsappPhone: string;
  callPhone: string;
  emailPublic: string;
  websiteUrl: string;
  logoUrl: string;
  coverImageUrl: string;
  themeColor: string;
  currency: string;
  status: 'draft' | 'published' | 'paused';
}

interface Product {
  id: string;
  itemType: 'product' | 'service' | 'offer';
  title: string;
  description: string;
  priceMinor: number;
  comparePriceMinor: number | null;
  currency: string;
  imageUrl: string;
  studioAssetId: string | null;
  available: boolean;
}

interface Order {
  id: string;
  productTitle: string | null;
  verificationCode: string;
  customerName: string;
  customerPhone: string;
  note: string;
  quantity: number;
  declaredAmountMinor: number;
  currency: string;
  status: 'whatsapp_initiated' | 'quote_requested' | 'confirmed_sale' | 'cancelled';
  createdAt: string;
}

interface StudioAsset {
  id: string;
  title: string;
  mediaType: string;
  url: string;
  outputUrl: string;
}

interface Stats {
  views: number;
  clicks: number;
  whatsappClicks: number;
  phoneClicks: number;
  leads: number;
  ordersCreated: number;
  ordersConfirmed: number;
  revenueMinor: number;
  rollupRows: number;
}

interface LocalCommercePanelProps {
  defaultCountryCode?: string;
  defaultCurrency?: string;
  onOpenStudio?: () => void;
  onPromoteStorefront?: (storefrontUrl: string, businessName: string) => void;
  onPromoteStorefrontWeb?: (storefrontUrl: string, businessName: string) => void;
}

export function LocalCommercePanel({
  defaultCountryCode = 'BJ',
  defaultCurrency = 'XOF',
  onOpenStudio,
  onPromoteStorefront,
  onPromoteStorefrontWeb,
}: LocalCommercePanelProps) {
  const [loading, setLoading] = useState(true);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [studioAssets, setStudioAssets] = useState<StudioAsset[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [qrKit, setQrKit] = useState<{
    title: string;
    headline?: string;
    bodyText?: string;
    qrDataUrl: string;
    shortUrl: string;
  } | null>(null);

  const [bizForm, setBizForm] = useState({
    id: '',
    businessName: '',
    category: 'Restaurant & Alimentation',
    tagline: '',
    description: '',
    countryCode: defaultCountryCode,
    city: 'Cotonou',
    addressText: '',
    whatsappPhone: '',
    callPhone: '',
    logoUrl: '',
    coverImageUrl: '',
    themeColor: '#059669',
    currency: defaultCurrency,
    status: 'published' as 'draft' | 'published' | 'paused',
  });

  const [prodForm, setProdForm] = useState({
    itemType: 'product' as 'product' | 'service' | 'offer',
    title: '',
    description: '',
    priceMinor: '',
    imageUrl: '',
    studioAssetId: '',
  });

  const [showNewBizForm, setShowNewBizForm] = useState(false);

  const loadList = useCallback(async (keepId?: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ businesses: Business[]; studioAssets: StudioAsset[] }>(
        '/api/v1/local-commerce/my-businesses'
      );
      const list = res.businesses || [];
      setBusinesses(list);
      setStudioAssets(res.studioAssets || []);
      const target =
        (keepId && list.find((b) => b.id === keepId)?.id) ||
        list[0]?.id ||
        null;
      setSelectedId(target);
      if (list.length === 0) setShowNewBizForm(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement Local Commerce.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDetails = useCallback(async (bizId: string) => {
    try {
      const res = await apiRequest<{
        business: Business;
        products: Product[];
        orders: Order[];
        stats: Stats;
      }>(`/api/v1/local-commerce/businesses/${bizId}/details`);
      setProducts(res.products || []);
      setOrders(res.orders || []);
      setStats(res.stats || null);
      const b = res.business;
      setBizForm({
        id: b.id,
        businessName: b.businessName,
        category: b.category,
        tagline: b.tagline,
        description: b.description,
        countryCode: b.countryCode,
        city: b.city,
        addressText: b.addressText,
        whatsappPhone: b.whatsappPhone,
        callPhone: b.callPhone,
        logoUrl: b.logoUrl,
        coverImageUrl: b.coverImageUrl,
        themeColor: b.themeColor,
        currency: b.currency,
        status: b.status,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les détails.');
    }
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    if (selectedId) {
      loadDetails(selectedId);
    }
  }, [selectedId, loadDetails]);

  const selectedBiz = businesses.find((b) => b.id === selectedId) || null;
  const storefrontPath = selectedBiz ? `/vitrine/${selectedBiz.slug}` : '';
  const storefrontFullUrl = selectedBiz
    ? `${window.location.origin}/vitrine/${selectedBiz.slug}`
    : '';

  const handleSaveBusiness = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const payload = { ...bizForm, id: showNewBizForm && !bizForm.id ? undefined : bizForm.id || undefined };
      const res = await apiRequest<{ business: Business }>('/api/v1/local-commerce/businesses', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setFeedback('Vitrine enregistrée et indexée dans le registre d’actifs canoniques (SEO prêt).');
      setShowNewBizForm(false);
      await loadList(res.business.id);
      await loadDetails(res.business.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de l’enregistrement.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedBiz) return;
    setSaving(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/local-commerce/businesses/${selectedBiz.id}/products`, {
        method: 'POST',
        body: JSON.stringify({
          itemType: prodForm.itemType,
          title: prodForm.title,
          description: prodForm.description,
          priceMinor: Number(prodForm.priceMinor || 0),
          imageUrl: prodForm.imageUrl,
          studioAssetId: prodForm.studioAssetId || null,
        }),
      });
      setProdForm({ itemType: 'product', title: '', description: '', priceMinor: '', imageUrl: '', studioAssetId: '' });
      setFeedback('Produit / service ajouté au catalogue public.');
      await loadDetails(selectedBiz.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’ajouter l’élément.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteProduct = async (productId: string) => {
    if (!selectedBiz) return;
    try {
      await apiRequest(`/api/v1/local-commerce/products/${productId}`, { method: 'DELETE' });
      await loadDetails(selectedBiz.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur suppression.');
    }
  };

  const handleVerifyOrder = async (orderId: string, status: 'confirmed_sale' | 'cancelled', amount?: number) => {
    if (!selectedBiz) return;
    try {
      await apiRequest(`/api/v1/local-commerce/orders/${orderId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, confirmedAmountMinor: amount }),
      });
      setFeedback(
        status === 'confirmed_sale'
          ? 'Vente confirmée ! Comptabilisée dans vos conversions vérifiées.'
          : 'Demande marquée comme annulée.'
      );
      await loadDetails(selectedBiz.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur validation commande.');
    }
  };

  const handleOpenQr = async () => {
    if (!selectedBiz) return;
    try {
      const kit = await apiRequest<{
        title: string;
        headline?: string;
        bodyText?: string;
        qrDataUrl: string;
        shortUrl: string;
      }>(`/api/v1/local-commerce/businesses/${selectedBiz.id}/qr`);
      setQrKit(kit);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur génération QR.');
    }
  };

  const handleOpenProductQr = async (prod: Product) => {
    if (!selectedBiz) return;
    try {
      const targetUrl = `${window.location.origin}/vitrine/${selectedBiz.slug}?product=${encodeURIComponent(prod.id)}`;
      const created = await apiRequest<{ link: { id: string } }>('/api/v1/smart-links', {
        method: 'POST',
        body: JSON.stringify({
          businessId: selectedBiz.id,
          productId: prod.id,
          title: `${selectedBiz.businessName} — ${prod.title}`.slice(0, 95),
          targetUrlDefault: targetUrl,
          utmSource: 'local_commerce_qr',
          utmMedium: 'product_qr',
          utmCampaign: selectedBiz.slug,
        }),
      });
      const qr = await apiRequest<{ shortUrl: string; qrDataUrl: string }>(
        `/api/v1/smart-links/${created.link.id}/qr`
      );
      setQrKit({
        title: prod.title,
        headline: prod.title,
        bodyText: prod.priceMinor > 0 ? `${prod.priceMinor.toLocaleString('fr-FR')} ${prod.currency}` : selectedBiz.businessName,
        qrDataUrl: qr.qrDataUrl,
        shortUrl: qr.shortUrl,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur génération QR produit.');
    }
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        Chargement du réseau Local Commerce…
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="bg-slate-900 text-white rounded-3xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300 mb-1">
            <Store className="w-4 h-4" />
            WhatsAds Local Commerce Network
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold">
            Votre vitrine sans site Web, ultra-rapide & connectée à WhatsApp
          </h2>
          <p className="text-sm text-slate-300 mt-1">
            Page publique SSR indexable Google, QR Code, catalogue relié au Studio Créa et ventes confirmées par code <span className="font-mono text-emerald-300">[WA-XXXX]</span>.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {onOpenStudio && (
            <button
              type="button"
              onClick={onOpenStudio}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white border border-slate-700 cursor-pointer"
            >
              <Wand2 className="w-4 h-4 text-emerald-300" />
              Créer un visuel Studio Créa
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setShowNewBizForm(true);
              setBizForm({
                id: '',
                businessName: '',
                category: 'Commerce général',
                tagline: '',
                description: '',
                countryCode: defaultCountryCode,
                city: 'Cotonou',
                addressText: '',
                whatsappPhone: '',
                callPhone: '',
                logoUrl: '',
                coverImageUrl: '',
                themeColor: '#059669',
                currency: defaultCurrency,
                status: 'published',
              });
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nouvelle vitrine
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 dark:bg-rose-950/40 dark:border-rose-900 px-4 py-3 text-sm text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}
      {feedback && (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 dark:border-emerald-900 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200">
          {feedback}
        </div>
      )}

      {businesses.length > 0 && !showNewBizForm && (
        <div className="flex flex-wrap items-center gap-2">
          {businesses.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setSelectedId(b.id)}
              className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer transition ${
                b.id === selectedId
                  ? 'bg-emerald-600 text-white border-emerald-600'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
              }`}
            >
              {b.businessName} · {b.status === 'published' ? 'Publiée' : b.status === 'paused' ? 'En pause' : 'Brouillon'}
            </button>
          ))}
        </div>
      )}

      {selectedBiz && !showNewBizForm && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { label: 'Vues vitrine (30j)', value: stats?.views ?? 0, tone: 'text-slate-900 dark:text-white' },
              { label: 'Clics WhatsApp', value: stats?.whatsappClicks ?? 0, tone: 'text-emerald-600' },
              { label: 'Appels / Devis', value: (stats?.phoneClicks ?? 0) + (stats?.leads ?? 0), tone: 'text-sky-600' },
              { label: 'Ventes confirmées', value: stats?.ordersConfirmed ?? 0, tone: 'text-emerald-700 dark:text-emerald-400' },
              {
                label: 'Revenu vérifié',
                value: `${(stats?.revenueMinor ?? 0).toLocaleString('fr-FR')} ${selectedBiz.currency}`,
                tone: 'text-slate-900 dark:text-white',
              },
            ].map((k) => (
              <div
                key={k.label}
                className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4"
              >
                <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">{k.label}</div>
                <div className={`text-xl font-extrabold mt-1 ${k.tone}`}>{k.value}</div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2">
            <a
              href={storefrontPath}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              Ouvrir la vitrine ({storefrontPath})
            </a>
            <button
              type="button"
              onClick={handleOpenQr}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5 text-emerald-600" />
              Kit QR Code imprimable
            </button>
            {onPromoteStorefront && (
              <button
                type="button"
                onClick={() => onPromoteStorefront(storefrontFullUrl, selectedBiz.businessName)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
              >
                <Megaphone className="w-3.5 h-3.5" />
                Promouvoir sur Social
              </button>
            )}
            {onPromoteStorefrontWeb && (
              <button
                type="button"
                onClick={() => onPromoteStorefrontWeb(storefrontFullUrl, selectedBiz.businessName)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 dark:bg-sky-600 hover:opacity-90 text-white text-xs font-bold cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Diffuser sur le Web
              </button>
            )}
            <button
              type="button"
              onClick={() => selectedId && loadDetails(selectedId)}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Actualiser
            </button>
          </div>
        </>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {/* Storefront Form */}
        <form
          onSubmit={handleSaveBusiness}
          className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Store className="w-4 h-4 text-emerald-600" />
              {bizForm.id ? 'Informations de la vitrine' : 'Créer ma première vitrine locale'}
            </h3>
            {showNewBizForm && businesses.length > 0 && (
              <button
                type="button"
                onClick={() => setShowNewBizForm(false)}
                className="text-xs text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                Annuler
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              required
              placeholder="Nom du commerce *"
              value={bizForm.businessName}
              onChange={(e) => setBizForm((p) => ({ ...p, businessName: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm"
            />
            <input
              placeholder="Catégorie (ex. Restaurant, Mode)"
              value={bizForm.category}
              onChange={(e) => setBizForm((p) => ({ ...p, category: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm"
            />
            <input
              placeholder="Ville (ex. Cotonou, Abidjan)"
              value={bizForm.city}
              onChange={(e) => setBizForm((p) => ({ ...p, city: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm"
            />
            <input
              placeholder="WhatsApp (ex. +2290197000000)"
              value={bizForm.whatsappPhone}
              onChange={(e) => setBizForm((p) => ({ ...p, whatsappPhone: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm"
            />
            <input
              placeholder="Téléphone d’appel"
              value={bizForm.callPhone}
              onChange={(e) => setBizForm((p) => ({ ...p, callPhone: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm"
            />
            <select
              value={bizForm.status}
              onChange={(e) =>
                setBizForm((p) => ({ ...p, status: e.target.value as 'draft' | 'published' | 'paused' }))
              }
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm"
            >
              <option value="published">Publiée (indexée SEO)</option>
              <option value="draft">Brouillon</option>
              <option value="paused">En pause</option>
            </select>
          </div>
          <input
            placeholder="Accroche courte (ex. Livraison express en 30 min à Cotonou)"
            value={bizForm.tagline}
            onChange={(e) => setBizForm((p) => ({ ...p, tagline: e.target.value }))}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm"
          />
          <textarea
            rows={2}
            placeholder="Description de l’entreprise"
            value={bizForm.description}
            onChange={(e) => setBizForm((p) => ({ ...p, description: e.target.value }))}
            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm"
          />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              placeholder="URL logo (optionnel)"
              value={bizForm.logoUrl}
              onChange={(e) => setBizForm((p) => ({ ...p, logoUrl: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm"
            />
            <input
              placeholder="URL bannière couverture (optionnel)"
              value={bizForm.coverImageUrl}
              onChange={(e) => setBizForm((p) => ({ ...p, coverImageUrl: e.target.value }))}
              className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm"
            />
          </div>
          <div className="flex items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              Couleur de marque
              <input
                type="color"
                value={bizForm.themeColor}
                onChange={(e) => setBizForm((p) => ({ ...p, themeColor: e.target.value }))}
                className="h-7 w-10 rounded cursor-pointer border-0"
              />
            </label>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
            >
              {saving ? 'Enregistrement…' : bizForm.id ? 'Mettre à jour la vitrine' : 'Publier ma vitrine'}
            </button>
          </div>
        </form>

        {/* Catalog & Studio Créa import */}
        {selectedBiz && (
          <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Package className="w-4 h-4 text-emerald-600" />
              Catalogue ({products.length}) — relié au Studio Créa
            </h3>

            <form onSubmit={handleAddProduct} className="space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={prodForm.itemType}
                  onChange={(e) =>
                    setProdForm((p) => ({ ...p, itemType: e.target.value as 'product' | 'service' | 'offer' }))
                  }
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                >
                  <option value="product">Produit</option>
                  <option value="service">Service</option>
                  <option value="offer">Offre promo</option>
                </select>
                <input
                  required
                  placeholder="Titre *"
                  value={prodForm.title}
                  onChange={(e) => setProdForm((p) => ({ ...p, title: e.target.value }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs sm:col-span-2"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="number"
                  min={0}
                  placeholder={`Prix (${selectedBiz.currency})`}
                  value={prodForm.priceMinor}
                  onChange={(e) => setProdForm((p) => ({ ...p, priceMinor: e.target.value }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                />
                <input
                  placeholder="URL image produit (ou importer Studio)"
                  value={prodForm.imageUrl}
                  onChange={(e) => setProdForm((p) => ({ ...p, imageUrl: e.target.value }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                />
              </div>

              {studioAssets.length > 0 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  <span className="text-[11px] font-semibold text-slate-500 flex items-center gap-1 shrink-0">
                    <Sparkles className="w-3 h-3 text-emerald-600" />
                    Studio Créa :
                  </span>
                  {studioAssets.slice(0, 6).map((a) => (
                    <button
                      key={a.id}
                      type="button"
                      onClick={() =>
                        setProdForm((p) => ({
                          ...p,
                          imageUrl: a.outputUrl || a.url,
                          studioAssetId: a.id,
                          title: p.title || a.title,
                        }))
                      }
                      className="shrink-0 px-2.5 py-1 rounded-lg border border-emerald-200 bg-emerald-50 dark:bg-emerald-950/40 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200 cursor-pointer"
                    >
                      {a.title.slice(0, 20)}
                    </button>
                  ))}
                </div>
              )}

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Ajouter au catalogue
                </button>
              </div>
            </form>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-60 overflow-y-auto">
              {products.map((p) => (
                <div key={p.id} className="py-2.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {p.imageUrl ? (
                      <img
                        src={p.imageUrl}
                        alt={p.title}
                        width={40}
                        height={40}
                        className="w-10 h-10 rounded-lg object-cover shrink-0 bg-slate-100"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                        <ShoppingBag className="w-4 h-4 text-slate-400" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{p.title}</div>
                      <div className="text-[11px] text-slate-500">
                        {p.priceMinor > 0 ? `${p.priceMinor.toLocaleString('fr-FR')} ${p.currency}` : 'Sur devis'}
                        {p.studioAssetId ? ' · Studio Créa' : ''}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleOpenProductQr(p)}
                      className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 cursor-pointer"
                      title="Créer Smart Link & QR Code produit"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteProduct(p.id)}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer"
                      title="Supprimer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
              {products.length === 0 && (
                <div className="py-4 text-center text-xs text-slate-500">
                  Aucun produit ajouté. Ajoutez votre premier article ci-dessus.
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Order Verified WhatsApp Table */}
      {selectedBiz && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Phone className="w-4 h-4 text-emerald-600" />
              Commandes WhatsApp & Devis à vérifier ({orders.length})
            </h3>
            <span className="text-[11px] text-slate-500">
              Un clic WhatsApp n’est compté en vente qu’après votre validation 1 clic.
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">Code</th>
                  <th className="py-2 pr-3">Produit / Demande</th>
                  <th className="py-2 pr-3">Client</th>
                  <th className="py-2 pr-3">Montant</th>
                  <th className="py-2 pr-3">Statut</th>
                  <th className="py-2 text-right">Validation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td className="py-2.5 pr-3 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      {o.verificationCode}
                    </td>
                    <td className="py-2.5 pr-3">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {o.productTitle || (o.status === 'quote_requested' ? 'Demande de devis' : 'Contact vitrine')}
                      </div>
                      {o.note && <div className="text-[11px] text-slate-500 truncate max-w-[220px]">{o.note}</div>}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300">
                      {o.customerName || 'Visiteur'} {o.customerPhone ? `· ${o.customerPhone}` : ''}
                    </td>
                    <td className="py-2.5 pr-3 font-bold">
                      {o.declaredAmountMinor > 0
                        ? `${o.declaredAmountMinor.toLocaleString('fr-FR')} ${o.currency}`
                        : '—'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-lg text-[10px] font-bold ${
                          o.status === 'confirmed_sale'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : o.status === 'cancelled'
                              ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                              : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                        }`}
                      >
                        {o.status === 'confirmed_sale'
                          ? 'Vente confirmée'
                          : o.status === 'cancelled'
                            ? 'Annulée'
                            : o.status === 'quote_requested'
                              ? 'Devis reçu'
                              : 'WhatsApp initié'}
                      </span>
                    </td>
                    <td className="py-2.5 text-right whitespace-nowrap">
                      {o.status !== 'confirmed_sale' && o.status !== 'cancelled' && (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleVerifyOrder(o.id, 'confirmed_sale', o.declaredAmountMinor)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            Confirmer
                          </button>
                          <button
                            type="button"
                            onClick={() => handleVerifyOrder(o.id, 'cancelled')}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[11px] cursor-pointer"
                          >
                            <XCircle className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-5 text-center text-slate-500">
                      Aucune demande reçue pour le moment. Partagez votre lien ou QR Code pour recevoir vos premières commandes vérifiées.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {qrKit && (
        <LocalStoreQrKitModal
          title={qrKit.title}
          headline={qrKit.headline}
          bodyText={qrKit.bodyText}
          qrDataUrl={qrKit.qrDataUrl}
          shortUrl={qrKit.shortUrl}
          onClose={() => setQrKit(null)}
        />
      )}
    </div>
  );
}
