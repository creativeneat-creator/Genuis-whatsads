import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Globe,
  Image as ImageIcon,
  MapPin,
  Megaphone,
  Package,
  Pencil,
  Phone,
  Plus,
  QrCode,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  Star,
  Store,
  Trash2,
  TrendingUp,
  Truck,
  Upload,
  Users,
  Wallet,
  Wand2,
  X,
  XCircle,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { uploadMediaFile } from '../lib/mediaUpload.ts';
import { LocalStoreQrKitModal } from './LocalStoreQrKitModal.tsx';
import {
  type DeliveryMode,
  LocalStorefrontLivePreview,
  LocalStorefrontProductCardPreview,
  type ProductOptionGroup,
} from './LocalStorefrontLivePreview.tsx';
import {
  GenuisSeoActionWidget,
  type CanonicalAssetSeoSnapshot,
} from './GenuisSeoActionWidget.tsx';

interface AgencyClientOption {
  id: string;
  name: string;
}

interface Business {
  id: string;
  clientId?: string | null;
  slug: string;
  canonicalAssetId: string | null;
  canonicalSiteId?: string | null;
  seoSyncStatus?: string | null;
  lastSyncedAt?: string | null;
  seoSnapshot?: CanonicalAssetSeoSnapshot | null;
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
  affiliateEnabled: boolean;
  affiliateDefaultBps: number;
  affiliatePayoutMode?: 'manual' | 'auto_wallet';
  affiliateAttributionDays?: number;
  affiliateNote?: string;
  fallbackImpressionsCount: number;
  deliveryMode?: DeliveryMode;
  deliveryFeeMinor?: number;
  deliveryFreeThresholdMinor?: number | null;
  deliveryDelayLabel?: string;
  deliveryZonesText?: string;
  pickupAddressNote?: string;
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
  affiliateCommissionBps: number | null;
  options?: ProductOptionGroup[];
  deliveryNote?: string;
  isFeatured?: boolean;
  available: boolean;
  trackStock?: boolean;
  stockQty?: number | null;
  autoDisableStockOnZero?: boolean;
  restockWaitlistCount?: number;
  restockWaitlist?: Array<{ contact: string; channel: string; variantLabel: string; createdAt: string }>;
}

interface DraftQuickProduct {
  tempId: string;
  itemType: 'product' | 'service' | 'offer';
  title: string;
  description: string;
  priceMinor: string;
  comparePriceMinor: string;
  imageUrl: string;
  studioAssetId: string;
  options: ProductOptionGroup[];
  deliveryNote: string;
  isFeatured: boolean;
}

interface Order {
  id: string;
  productTitle: string | null;
  verificationCode: string;
  customerName: string;
  customerPhone: string;
  note: string;
  quantity: number;
  selectedOptions?: Record<string, unknown>;
  declaredAmountMinor: number;
  currency: string;
  sourceCampaignId: string | null;
  sourceChannel: string;
  affiliateRef: string | null;
  affiliateCommissionMinor: number;
  affiliatePayoutStatus?: 'none' | 'pending_manual' | 'paid_manual' | 'paid_wallet';
  affiliatePaidAt?: string | null;
  status: 'whatsapp_initiated' | 'quote_requested' | 'confirmed_sale' | 'cancelled';
  fulfillmentMode?: string | null;
  paymentMethod?: string | null;
  shippingCountry?: string | null;
  shippingCity?: string | null;
  shippingPostalCode?: string | null;
  shippingAddress?: string | null;
  receiptUrl?: string;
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

interface RoasSummary {
  totalConfirmedOrders: number;
  totalConfirmedRevenueMinor: number;
  totalAttributedSpendMinor: number;
  overallRoas: number | null;
  byCampaign: Array<{
    campaignId: string;
    campaignTitle: string;
    domain: 'social' | 'web_ads' | 'direct';
    ordersCount: number;
    revenueMinor: number;
    spendMinor: number;
    roas: number | null;
  }>;
}

interface AffiliateSummary {
  pendingOrders: number;
  confirmedOrders: number;
  totalCommissionMinor: number;
  topAffiliates: Array<{ ref: string; ordersCount: number; confirmedCount: number; commissionMinor: number }>;
}

interface LocalCommercePanelProps {
  defaultCountryCode?: string;
  defaultCurrency?: string;
  roleLabel?: 'advertiser' | 'agency';
  agencyClients?: AgencyClientOption[];
  selectedClientId?: string;
  onOpenStudio?: () => void;
  onOpenTrafficMap?: (businessId?: string) => void;
  onPromoteStorefront?: (
    storefrontUrl: string,
    businessName: string,
    extra?: { imageUrl?: string; clientId?: string }
  ) => void;
  onPromoteStorefrontWeb?: (
    storefrontUrl: string,
    businessName: string,
    extra?: { imageUrl?: string; clientId?: string }
  ) => void;
}

const GUIDE_STORAGE_KEY = 'whatsads_local_commerce_guide_seen_v2';

const GUIDE_STEPS = [
  {
    step: 1,
    title: 'Social & Web = Acquisition · Vitrines = Conversion',
    summary:
      'Local Commerce ne concurrence PAS vos campagnes Social ou Web : il sert de page d’atterrissage hybride (produits en direct + catalogue filtrable + mini-panier WhatsApp) visible en aperçu temps réel Mobile/PC.',
    tip: 'Dès la création, configurez Livraison / Retrait, ajoutez vos premiers produits avec options (Taille, Couleur...) et utilisez le bouton Média.',
  },
  {
    step: 2,
    title: 'Produits rapides, Options & Studio Créa',
    summary:
      'Ajoutez vos articles phares dès la création ou depuis le catalogue, avec variantes cliquables, prix barrés, badge délai et étoile « En avant ★ ». Cliquez sur « + Social » ou « + Web » pour booster un article précis.',
    tip: 'Les acheteurs combinent plusieurs articles dans le Mini-Panier WhatsApp avec choix Livraison ou Retrait sur place.',
  },
  {
    step: 3,
    title: 'Ventes confirmées & Carte des Visites',
    summary:
      'Chaque commande (unitaire ou multi-articles) reçoit une référence unique. Validez les ventes encaissées en 1 clic : WhatsAds calcule vos vrais résultats et affiche tout dans Carte des Visites → Vitrines.',
    tip: 'Un clic WhatsApp n’est compté en vente qu’après votre confirmation manuelle.',
  },
  {
    step: 4,
    title: 'Affiliation locale confidentielle (Manuel ou Wallet)',
    summary:
      'Activez l’affiliation avec taux global et par produit, puis choisissez le paiement manuel ou automatique par portefeuille. Le taux reste affiché uniquement chez l’éditeur.',
    tip: 'Ni l’aperçu en direct ni la page publique /vitrine/... ne montrent votre taux de commission aux acheteurs finaux.',
  },
];

export function LocalCommercePanel({
  defaultCountryCode = 'BJ',
  defaultCurrency = 'XOF',
  roleLabel = 'advertiser',
  agencyClients,
  selectedClientId,
  onOpenStudio,
  onOpenTrafficMap,
  onPromoteStorefront,
  onPromoteStorefrontWeb,
}: LocalCommercePanelProps) {
  const [loading, setLoading] = useState(true);
  const [businesses, setBusinesses] = useState<Business[]>([]);
  const [studioAssets, setStudioAssets] = useState<StudioAsset[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const prevSelectedIdRef = useRef<string | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [roas, setRoas] = useState<RoasSummary | null>(null);
  const [affiliateSummary, setAffiliateSummary] = useState<AffiliateSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [copiedAff, setCopiedAff] = useState(false);
  const [showGuide, setShowGuide] = useState<boolean>(() => {
    try {
      return localStorage.getItem(GUIDE_STORAGE_KEY) !== '1';
    } catch {
      return true;
    }
  });
  const [guideStepIdx, setGuideStepIdx] = useState(0);

  const [qrKit, setQrKit] = useState<{
    title: string;
    headline?: string;
    bodyText?: string;
    city?: string;
    category?: string;
    qrDataUrl: string;
    shortUrl: string;
  } | null>(null);

  const [bizForm, setBizForm] = useState({
    id: '',
    clientId: selectedClientId || '',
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
    affiliateEnabled: false,
    affiliatePercent: '10',
    affiliatePayoutMode: 'manual' as 'manual' | 'auto_wallet',
    affiliateAttributionDays: '30',
    affiliateNote: '',
    deliveryMode: 'both' as DeliveryMode,
    deliveryFeeMinor: '0',
    deliveryFreeThresholdMinor: '',
    deliveryDelayLabel: '',
    deliveryZonesText: '',
    pickupAddressNote: '',
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const catalogFormRef = useRef<HTMLDivElement | null>(null);
  const [mediaTarget, setMediaTarget] = useState<'logo' | 'cover' | 'product' | 'draftProduct' | null>(null);
  const [mediaUploading, setMediaUploading] = useState(false);

  const [prodForm, setProdForm] = useState({
    itemType: 'product' as 'product' | 'service' | 'offer',
    title: '',
    description: '',
    priceMinor: '',
    comparePriceMinor: '',
    imageUrl: '',
    studioAssetId: '',
    affiliatePercent: '',
    options: [] as ProductOptionGroup[],
    deliveryNote: '',
    isFeatured: true,
  });
  const [optDraftName, setOptDraftName] = useState('');
  const [optDraftChoices, setOptDraftChoices] = useState('');
  const [editingProductId, setEditingProductId] = useState<string | null>(null);
  const [confirmAmounts, setConfirmAmounts] = useState<Record<string, string>>({});
  const [restockingProductId, setRestockingProductId] = useState<string | null>(null);
  const [restockQtyInput, setRestockQtyInput] = useState<string>('');

  const [draftQuickProducts, setDraftQuickProducts] = useState<DraftQuickProduct[]>([]);
  const [quickProdForm, setQuickProdForm] = useState<Omit<DraftQuickProduct, 'tempId'>>({
    itemType: 'product',
    title: '',
    description: '',
    priceMinor: '',
    comparePriceMinor: '',
    imageUrl: '',
    studioAssetId: '',
    options: [],
    deliveryNote: '',
    isFeatured: true,
  });
  const [quickOptName, setQuickOptName] = useState('');
  const [quickOptChoices, setQuickOptChoices] = useState('');
  const [showQuickProductBuilder, setShowQuickProductBuilder] = useState(true);

  const [showNewBizForm, setShowNewBizForm] = useState(false);
  const [mobileEditorPane, setMobileEditorPane] = useState<'form' | 'preview'>('form');
  const [confirmDeleteBizId, setConfirmDeleteBizId] = useState<string | null>(null);
  const [deletingBiz, setDeletingBiz] = useState(false);

  const dismissGuide = () => {
    setShowGuide(false);
    try {
      localStorage.setItem(GUIDE_STORAGE_KEY, '1');
    } catch {}
  };

  const resetBlankBizForm = useCallback(
    (clientOverride?: string) => {
      setBizForm({
        id: '',
        clientId: clientOverride ?? selectedClientId ?? '',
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
        affiliateEnabled: false,
        affiliatePercent: '10',
        affiliatePayoutMode: 'manual',
        affiliateAttributionDays: '30',
        affiliateNote: '',
        deliveryMode: 'both',
        deliveryFeeMinor: '0',
        deliveryFreeThresholdMinor: '',
        deliveryDelayLabel: '',
        deliveryZonesText: '',
        pickupAddressNote: '',
      });
      setDraftQuickProducts([]);
      setQuickOptName('');
      setQuickOptChoices('');
      setEditingProductId(null);
    },
    [defaultCountryCode, defaultCurrency, selectedClientId]
  );

  const loadList = useCallback(async (keepId?: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const qs = selectedClientId ? `?clientId=${encodeURIComponent(selectedClientId)}` : '';
      const res = await apiRequest<{ businesses: Business[]; studioAssets: StudioAsset[] }>(
        `/api/v1/local-commerce/my-businesses${qs}`
      );
      const list = res.businesses || [];
      setBusinesses(list);
      setStudioAssets(res.studioAssets || []);
      const target =
        (keepId && list.find((b) => b.id === keepId)?.id) ||
        list[0]?.id ||
        null;
      setSelectedId(target);
      if (list.length === 0) {
        resetBlankBizForm(selectedClientId || '');
        setShowNewBizForm(true);
      } else {
        setShowNewBizForm(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur chargement Vitrines & Commerce Local.');
    } finally {
      setLoading(false);
    }
  }, [resetBlankBizForm, selectedClientId]);

  const loadDetails = useCallback(async (bizId: string) => {
    try {
      const res = await apiRequest<{
        business: Business;
        products: Product[];
        orders: Order[];
        stats: Stats;
        roas?: RoasSummary;
        affiliateSummary?: AffiliateSummary;
      }>(`/api/v1/local-commerce/businesses/${bizId}/details`);
      setProducts(res.products || []);
      setOrders(res.orders || []);
      setStats(res.stats || null);
      setRoas(res.roas || null);
      setAffiliateSummary(res.affiliateSummary || null);
      const b = res.business;
      setBizForm({
        id: b.id,
        clientId: b.clientId || '',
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
        affiliateEnabled: Boolean(b.affiliateEnabled),
        affiliatePercent: String(Math.round((b.affiliateDefaultBps ?? 1000) / 100)),
        affiliatePayoutMode: b.affiliatePayoutMode === 'auto_wallet' ? 'auto_wallet' : 'manual',
        affiliateAttributionDays: String(b.affiliateAttributionDays ?? 30),
        affiliateNote: b.affiliateNote || '',
        deliveryMode: b.deliveryMode || 'both',
        deliveryFeeMinor: String(b.deliveryFeeMinor ?? 0),
        deliveryFreeThresholdMinor:
          b.deliveryFreeThresholdMinor != null && b.deliveryFreeThresholdMinor > 0
            ? String(b.deliveryFreeThresholdMinor)
            : '',
        deliveryDelayLabel: b.deliveryDelayLabel || '',
        deliveryZonesText: b.deliveryZonesText || '',
        pickupAddressNote: b.pickupAddressNote || '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de charger les détails.');
    }
  }, []);

  useEffect(() => {
    loadList();
  }, [loadList]);

  useEffect(() => {
    setEditingProductId(null);
    setConfirmAmounts({});
    setDraftQuickProducts([]);
    setQuickOptName('');
    setQuickOptChoices('');
    setConfirmDeleteBizId(null);
    if (selectedId) {
      loadDetails(selectedId);
    } else {
      setProducts([]);
      setOrders([]);
      setStats(null);
      setRoas(null);
      setAffiliateSummary(null);
    }
  }, [selectedId, loadDetails]);

  const selectedBiz = businesses.find((b) => b.id === selectedId) || null;
  const storefrontPath = selectedBiz ? `/vitrine/${selectedBiz.slug}` : '';
  const storefrontFullUrl = selectedBiz
    ? `${window.location.origin}/vitrine/${selectedBiz.slug}`
    : '';

  const mergePendingOption = (
    existing: ProductOptionGroup[],
    nameRaw: string,
    choicesRaw: string
  ): ProductOptionGroup[] => {
    const cleanName = nameRaw.trim().slice(0, 40);
    const cleanChoices = Array.from(
      new Set(
        choicesRaw
          .split(',')
          .map((c) => c.trim().slice(0, 40))
          .filter(Boolean)
      )
    ).slice(0, 12);
    if (!cleanName || cleanChoices.length === 0) return existing;
    return [
      ...existing.filter((g) => g.name.toLowerCase() !== cleanName.toLowerCase()),
      { name: cleanName, choices: cleanChoices },
    ].slice(0, 4);
  };

  const addOptionGroup = (
    target: 'quick' | 'catalog',
    nameRaw: string,
    choicesRaw: string
  ) => {
    const cleanName = nameRaw.trim().slice(0, 40);
    const cleanChoices = Array.from(
      new Set(
        choicesRaw
          .split(',')
          .map((c) => c.trim().slice(0, 40))
          .filter(Boolean)
      )
    ).slice(0, 12);
    if (!cleanName || cleanChoices.length === 0) return;

    if (target === 'quick') {
      setQuickProdForm((p) => ({
        ...p,
        options: mergePendingOption(p.options, cleanName, choicesRaw),
      }));
      setQuickOptName('');
      setQuickOptChoices('');
    } else {
      setProdForm((p) => ({
        ...p,
        options: mergePendingOption(p.options, cleanName, choicesRaw),
      }));
      setOptDraftName('');
      setOptDraftChoices('');
    }
  };

  const handleQueueQuickProduct = () => {
    if (!quickProdForm.title.trim()) {
      setError('Indiquez au moins un nom pour l’article avant de l’ajouter à la vitrine.');
      return;
    }
    setError(null);
    const mergedOptions = mergePendingOption(quickProdForm.options, quickOptName, quickOptChoices);
    const newItem: DraftQuickProduct = {
      ...quickProdForm,
      options: mergedOptions,
      tempId: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      title: quickProdForm.title.trim(),
    };
    setDraftQuickProducts((prev) => [...prev, newItem].slice(0, 8));
    setQuickOptName('');
    setQuickOptChoices('');
    setQuickProdForm({
      itemType: 'product',
      title: '',
      description: '',
      priceMinor: '',
      comparePriceMinor: '',
      imageUrl: '',
      studioAssetId: '',
      options: [],
      deliveryNote: '',
      isFeatured: true,
    });
  };

  const handleSaveBusiness = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setFeedback(null);
    try {
      const pct = Math.max(0, Math.min(50, Number(bizForm.affiliatePercent) || 0));
      const attrDays = Math.max(1, Math.min(90, Number(bizForm.affiliateAttributionDays) || 30));
      const initialList: DraftQuickProduct[] = [...draftQuickProducts];
      if (quickProdForm.title.trim()) {
        initialList.push({
          ...quickProdForm,
          options: mergePendingOption(quickProdForm.options, quickOptName, quickOptChoices),
          tempId: 'pending',
          title: quickProdForm.title.trim(),
        });
      }
      const payload = {
        ...bizForm,
        id: showNewBizForm && !bizForm.id ? undefined : bizForm.id || undefined,
        clientId: bizForm.clientId || null,
        affiliateEnabled: bizForm.affiliateEnabled,
        affiliateDefaultBps: Math.round(pct * 100),
        affiliatePayoutMode: bizForm.affiliatePayoutMode,
        affiliateAttributionDays: attrDays,
        affiliateNote: bizForm.affiliateNote,
        deliveryMode: bizForm.deliveryMode,
        deliveryFeeMinor: Math.max(0, Math.round(Number(bizForm.deliveryFeeMinor || 0))),
        deliveryFreeThresholdMinor: bizForm.deliveryFreeThresholdMinor.trim()
          ? Math.max(0, Math.round(Number(bizForm.deliveryFreeThresholdMinor)))
          : null,
        deliveryDelayLabel: bizForm.deliveryDelayLabel,
        deliveryZonesText: bizForm.deliveryZonesText,
        pickupAddressNote: bizForm.pickupAddressNote,
        initialProducts: initialList.map((item) => ({
          itemType: item.itemType,
          title: item.title,
          description: item.description,
          priceMinor: Math.max(0, Math.round(Number(item.priceMinor || 0))),
          comparePriceMinor: item.comparePriceMinor.trim()
            ? Math.max(0, Math.round(Number(item.comparePriceMinor)))
            : null,
          imageUrl: item.imageUrl,
          studioAssetId: item.studioAssetId || null,
          options: item.options,
          deliveryNote: item.deliveryNote,
          isFeatured: item.isFeatured,
        })),
      };
      const res = await apiRequest<{ business: Business }>('/api/v1/local-commerce/businesses', {
        method: 'POST',
        body: payload,
      });
      setDraftQuickProducts([]);
      setQuickOptName('');
      setQuickOptChoices('');
      setQuickProdForm({
        itemType: 'product',
        title: '',
        description: '',
        priceMinor: '',
        comparePriceMinor: '',
        imageUrl: '',
        studioAssetId: '',
        options: [],
        deliveryNote: '',
        isFeatured: true,
      });
      setFeedback('Vitrine enregistrée, prête pour vos campagnes Social/Web et indexée SEO.');
      setShowNewBizForm(false);
      await loadList(res.business.id);
      await loadDetails(res.business.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec de l’enregistrement.');
    } finally {
      setSaving(false);
    }
  };

  const resetCatalogProdForm = () => {
    setEditingProductId(null);
    setOptDraftName('');
    setOptDraftChoices('');
    setProdForm({
      itemType: 'product',
      title: '',
      description: '',
      priceMinor: '',
      comparePriceMinor: '',
      imageUrl: '',
      studioAssetId: '',
      affiliatePercent: '',
      options: [],
      deliveryNote: '',
      isFeatured: true,
    });
  };

  const handleEditProduct = (prod: Product) => {
    setEditingProductId(prod.id);
    setOptDraftName('');
    setOptDraftChoices('');
    setProdForm({
      itemType: prod.itemType,
      title: prod.title,
      description: prod.description || '',
      priceMinor: prod.priceMinor > 0 ? String(prod.priceMinor) : '',
      comparePriceMinor: prod.comparePriceMinor != null && prod.comparePriceMinor > 0 ? String(prod.comparePriceMinor) : '',
      imageUrl: prod.imageUrl || '',
      studioAssetId: prod.studioAssetId || '',
      affiliatePercent:
        prod.affiliateCommissionBps != null ? String(Math.round(prod.affiliateCommissionBps / 100)) : '',
      options: Array.isArray(prod.options) ? prod.options : [],
      deliveryNote: prod.deliveryNote || '',
      isFeatured: Boolean(prod.isFeatured),
    });
    setFeedback(`Modification de « ${prod.title} » en cours dans le formulaire catalogue.`);
    setMobileEditorPane('form');
    setTimeout(() => {
      try {
        catalogFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } catch {}
    }, 60);
  };

  const handleAddProduct = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedBiz) return;
    setSaving(true);
    setError(null);
    try {
      const overridePct =
        prodForm.affiliatePercent.trim() !== ''
          ? Math.max(0, Math.min(50, Number(prodForm.affiliatePercent) || 0)) * 100
          : null;
      const mergedOptions = mergePendingOption(prodForm.options, optDraftName, optDraftChoices);
      const bodyPayload = {
        itemType: prodForm.itemType,
        title: prodForm.title,
        description: prodForm.description,
        priceMinor: Number(prodForm.priceMinor || 0),
        comparePriceMinor: prodForm.comparePriceMinor.trim() ? Number(prodForm.comparePriceMinor) : null,
        imageUrl: prodForm.imageUrl,
        studioAssetId: prodForm.studioAssetId || null,
        affiliateCommissionBps: overridePct,
        options: mergedOptions,
        deliveryNote: prodForm.deliveryNote,
        isFeatured: prodForm.isFeatured,
      };
      if (editingProductId) {
        await apiRequest(`/api/v1/local-commerce/products/${editingProductId}`, {
          method: 'PATCH',
          body: bodyPayload,
        });
        setFeedback('Produit / service mis à jour dans le catalogue public.');
      } else {
        await apiRequest(`/api/v1/local-commerce/businesses/${selectedBiz.id}/products`, {
          method: 'POST',
          body: bodyPayload,
        });
        setFeedback('Produit / service ajouté au catalogue public.');
      }
      resetCatalogProdForm();
      await loadDetails(selectedBiz.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible d’enregistrer l’élément.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleFeaturedProduct = async (prod: Product) => {
    if (!selectedBiz) return;
    try {
      await apiRequest(`/api/v1/local-commerce/products/${prod.id}`, {
        method: 'PATCH',
        body: { isFeatured: !prod.isFeatured },
      });
      await loadDetails(selectedBiz.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de modifier la mise en avant.');
    }
  };

  const handleQuickRestock = async (prod: Product) => {
    if (!selectedBiz) return;
    const nextQty = Math.max(0, Math.round(Number(restockQtyInput)));
    if (restockQtyInput.trim() === '' || !Number.isFinite(nextQty)) {
      setError('Veuillez saisir une quantité valide.');
      return;
    }
    try {
      await apiRequest(`/api/v1/local-commerce/products/${prod.id}`, {
        method: 'PATCH',
        body: { trackStock: true, stockQty: nextQty },
      });
      setRestockingProductId(null);
      setRestockQtyInput('');
      setFeedback(`Stock de « ${prod.title} » mis à jour à ${nextQty} unité(s).`);
      await loadDetails(selectedBiz.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de mettre à jour le stock.');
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

  const handleDeleteBusiness = async (businessId: string) => {
    setDeletingBiz(true);
    setError(null);
    try {
      await apiRequest(`/api/v1/local-commerce/businesses/${businessId}`, { method: 'DELETE' });
      setConfirmDeleteBizId(null);
      setFeedback('Vitrine supprimée définitivement.');
      await loadList();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de supprimer cette vitrine.');
    } finally {
      setDeletingBiz(false);
    }
  };

  const handleVerifyOrder = async (orderId: string, status: 'confirmed_sale' | 'cancelled', amount?: number) => {
    if (!selectedBiz) return;
    try {
      const res = await apiRequest<{ order: Order; payoutWarning?: string | null }>(`/api/v1/local-commerce/orders/${orderId}`, {
        method: 'PATCH',
        body: { status, confirmedAmountMinor: amount },
      });
      if (res.payoutWarning) {
        setFeedback(`Vente confirmée. ${res.payoutWarning}`);
      } else {
        setFeedback(
          status === 'confirmed_sale'
            ? res.order?.affiliatePayoutStatus === 'paid_wallet'
              ? 'Vente confirmée & commission versée automatiquement sur le portefeuille éditeur !'
              : 'Vente confirmée ! Vos résultats de ventes et conversions vérifiées sont mis à jour.'
            : 'Demande marquée comme annulée.'
        );
      }
      await loadDetails(selectedBiz.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur validation commande.');
    }
  };

  const handleSettleCommission = async (orderId: string, mode: 'manual' | 'wallet') => {
    if (!selectedBiz) return;
    try {
      await apiRequest(`/api/v1/local-commerce/orders/${orderId}/affiliate-payout`, {
        method: 'POST',
        body: { mode },
      });
      setFeedback(
        mode === 'wallet'
          ? 'Commission transférée vers le portefeuille de l’éditeur.'
          : 'Commission marquée comme payée manuellement.'
      );
      await loadDetails(selectedBiz.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Impossible de régler cette commission.');
    }
  };

  const handleMediaFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = mediaTarget;
    e.target.value = '';
    if (!file || !target) return;
    setMediaUploading(true);
    setError(null);
    try {
      const uploaded = await uploadMediaFile(file, 'storefronts', { commitMode: 'permanent' });
      if (target === 'logo') {
        setBizForm((p) => ({ ...p, logoUrl: uploaded.secureUrl }));
      } else if (target === 'cover') {
        setBizForm((p) => ({ ...p, coverImageUrl: uploaded.secureUrl }));
      } else if (target === 'draftProduct') {
        setQuickProdForm((p) => ({ ...p, imageUrl: uploaded.secureUrl, studioAssetId: '' }));
      } else {
        setProdForm((p) => ({ ...p, imageUrl: uploaded.secureUrl, studioAssetId: '' }));
      }
      setFeedback(
        `Média téléversé et compressé${uploaded.savedPercent ? ` (-${uploaded.savedPercent}%)` : ''} !`
      );
      setMediaTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Échec du téléversement du média.');
    } finally {
      setMediaUploading(false);
    }
  };

  const applyStudioAssetToTarget = (asset: StudioAsset) => {
    const url = asset.outputUrl || asset.url;
    if (mediaTarget === 'logo') {
      setBizForm((p) => ({ ...p, logoUrl: url }));
    } else if (mediaTarget === 'cover') {
      setBizForm((p) => ({ ...p, coverImageUrl: url }));
    } else if (mediaTarget === 'draftProduct') {
      setQuickProdForm((p) => ({ ...p, imageUrl: url, studioAssetId: asset.id, title: p.title || asset.title }));
    } else if (mediaTarget === 'product') {
      setProdForm((p) => ({ ...p, imageUrl: url, studioAssetId: asset.id, title: p.title || asset.title }));
    }
    if (asset.id) {
      apiRequest('/api/v1/local-commerce/creative-links', {
        method: 'POST',
        body: {
          studioAssetId: asset.id,
          assetUrl: url,
          format: 'image',
          title: asset.title || 'Studio Asset',
          sourceType: 'ai_studio',
        },
      }).catch(() => {});
    }
    setMediaTarget(null);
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
      setQrKit({
        ...kit,
        city: selectedBiz.city,
        category: selectedBiz.category,
      });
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
        body: {
          businessId: selectedBiz.id,
          productId: prod.id,
          title: `${selectedBiz.businessName} — ${prod.title}`.slice(0, 95),
          targetUrlDefault: targetUrl,
          utmSource: 'local_commerce_qr',
          utmMedium: 'product_qr',
          utmCampaign: selectedBiz.slug,
        },
      });
      const qr = await apiRequest<{ shortUrl: string; qrDataUrl: string }>(
        `/api/v1/smart-links/${created.link.id}/qr`
      );
      setQrKit({
        title: prod.title,
        headline: selectedBiz.businessName,
        bodyText: prod.priceMinor > 0 ? `${prod.priceMinor.toLocaleString('fr-FR')} ${prod.currency}` : prod.description,
        city: selectedBiz.city,
        category: selectedBiz.category,
        qrDataUrl: qr.qrDataUrl,
        shortUrl: qr.shortUrl,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur génération QR produit.');
    }
  };

  const handleBoostProduct = (prod: Product, channel: 'social' | 'web') => {
    if (!selectedBiz) return;
    const productUrl = `${window.location.origin}/vitrine/${selectedBiz.slug}?product=${encodeURIComponent(prod.id)}`;
    const label = `${prod.title}${prod.priceMinor > 0 ? ` (${prod.priceMinor.toLocaleString('fr-FR')} ${prod.currency})` : ''} — ${selectedBiz.businessName}`;
    const extra = {
      imageUrl: prod.imageUrl || selectedBiz.coverImageUrl || selectedBiz.logoUrl || undefined,
      clientId: selectedBiz.clientId || undefined,
    };
    if (channel === 'social') {
      onPromoteStorefront?.(productUrl, label, extra);
    } else {
      onPromoteStorefrontWeb?.(productUrl, label, extra);
    }
  };

  const copyAffiliateExample = () => {
    if (!selectedBiz) return;
    const example = `${window.location.origin}/vitrine/${selectedBiz.slug}?ref=PARTENAIRE01`;
    navigator.clipboard?.writeText(example).catch(() => {});
    setCopiedAff(true);
    setTimeout(() => setCopiedAff(false), 2000);
  };

  if (loading) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">
        Chargement de Vitrines &amp; Commerce Local…
      </div>
    );
  }

  const activeStep = GUIDE_STEPS[guideStepIdx] || GUIDE_STEPS[0];

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-slate-900 text-white rounded-3xl p-5 sm:p-6 flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-emerald-300">
            <Store className="w-4 h-4" />
            Hub de Conversion · Vitrines &amp; Commerce Local
          </div>
          <h2 className="text-xl sm:text-2xl font-extrabold">
            {roleLabel === 'agency'
              ? 'Vitrines locales de vos clients — liées à Social & Web'
              : 'Transformez vos clics Social & Web en ventes WhatsApp vérifiées'}
          </h2>
          <p className="text-xs sm:text-sm text-slate-300">
            Non concurrent des campagnes : c’est votre page de vente rapide qui transforme vos visiteurs en commandes confirmées, suit vos résultats par code de commande et propose des affiches QR comptoir.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              setShowGuide((v) => !v);
              setGuideStepIdx(0);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-emerald-950 hover:bg-emerald-900 text-xs font-bold text-emerald-200 border border-emerald-700/60 cursor-pointer"
          >
            <BookOpen className="w-4 h-4" />
            Guide interactif
          </button>
          {onOpenTrafficMap && (
            <button
              type="button"
              onClick={() => onOpenTrafficMap(selectedBiz?.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-sky-950 hover:bg-sky-900 text-xs font-bold text-sky-200 border border-sky-700/60 cursor-pointer"
            >
              <MapPin className="w-4 h-4" />
              Carte Vitrines
            </button>
          )}
          {onOpenStudio && (
            <button
              type="button"
              onClick={onOpenStudio}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-white border border-slate-700 cursor-pointer"
            >
              <Wand2 className="w-4 h-4 text-emerald-300" />
              Studio Créa
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              prevSelectedIdRef.current = selectedId;
              setSelectedId(null);
              setShowNewBizForm(true);
              resetBlankBizForm(selectedClientId || '');
              setMobileEditorPane('form');
            }}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-bold text-white cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Nouvelle vitrine
          </button>
        </div>
      </div>

      {/* Interactive 4-Step Guide */}
      {showGuide && (
        <div className="rounded-3xl border border-emerald-300 dark:border-emerald-700/70 bg-emerald-50/90 dark:bg-emerald-950/30 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-800 dark:text-emerald-300">
              <Sparkles className="w-4 h-4" />
              Guide interactif — Comprendre l’impact en 4 étapes
            </div>
            <button
              type="button"
              onClick={dismissGuide}
              className="text-xs font-bold text-emerald-800 dark:text-emerald-300 hover:underline cursor-pointer"
            >
              Masquer (j’ai compris)
            </button>
          </div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
            {GUIDE_STEPS.map((st, idx) => (
              <button
                key={st.step}
                type="button"
                onClick={() => setGuideStepIdx(idx)}
                className={`text-left rounded-2xl border p-3 transition cursor-pointer ${
                  idx === guideStepIdx
                    ? 'border-emerald-600 bg-white dark:bg-slate-900 shadow-xs'
                    : 'border-emerald-200 dark:border-emerald-800/60 bg-white/60 dark:bg-slate-900/40 hover:bg-white'
                }`}
              >
                <div className="text-[10px] font-extrabold uppercase text-emerald-700 dark:text-emerald-400">
                  Étape {st.step}/4
                </div>
                <div className="text-xs font-bold text-slate-900 dark:text-white mt-0.5 line-clamp-2">
                  {st.title}
                </div>
              </button>
            ))}
          </div>
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="text-sm font-extrabold text-slate-900 dark:text-white">
                {activeStep.step}. {activeStep.title}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{activeStep.summary}</p>
              <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 pt-1">
                Astuce : {activeStep.tip}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {guideStepIdx < GUIDE_STEPS.length - 1 ? (
                <button
                  type="button"
                  onClick={() => setGuideStepIdx((i) => Math.min(GUIDE_STEPS.length - 1, i + 1))}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                >
                  Suivant <ArrowRight className="w-3.5 h-3.5" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={dismissGuide}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" /> Terminer
                </button>
              )}
            </div>
          </div>
        </div>
      )}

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
          {businesses.map((b) => {
            const clName = b.clientId && agencyClients?.find((c) => c.id === b.clientId)?.name;
            return (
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
                {b.businessName}
                {clName ? ` (${clName})` : ''} · {b.status === 'published' ? 'Publiée' : b.status === 'paused' ? 'En pause' : 'Brouillon'}
              </button>
            );
          })}
        </div>
      )}

      {selectedBiz && !showNewBizForm && (
        <>
          {/* KPI Strip */}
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
                <div className={`text-xl font-extrabold mt-1 tabular-nums ${k.tone}`}>{k.value}</div>
              </div>
            ))}
          </div>

          {/* Soft Monetization of Web Fallback Banner */}
          <div className="rounded-2xl border border-sky-200 dark:border-sky-800/60 bg-sky-50 dark:bg-sky-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <Globe className="w-5 h-5 text-sky-600 shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="text-xs font-extrabold text-sky-950 dark:text-sky-100">
                  Visibilité Bonus Fallback Web :{' '}
                  <span className="font-mono text-sky-700 dark:text-sky-300">
                    {selectedBiz.fallbackImpressionsCount.toLocaleString('fr-FR')} affichage(s) gratuit(s)
                  </span>
                </div>
                <p className="text-[11px] text-sky-900/80 dark:text-sky-200/80">
                  {selectedBiz.fallbackImpressionsCount > 0
                    ? 'Des lecteurs de votre zone ont déjà vu votre vitrine gratuitement sur des emplacements éditeurs disponibles. Passez en campagne Web prioritaire pour multiplier vos commandes.'
                    : 'Dès qu’un emplacement éditeur /whatsads.js de votre pays est libre, votre vitrine publiée peut y apparaître gratuitement.'}
                </p>
              </div>
            </div>
            {onPromoteStorefrontWeb && (
              <button
                type="button"
                onClick={() =>
                  onPromoteStorefrontWeb(storefrontFullUrl, selectedBiz.businessName, {
                    imageUrl: selectedBiz.coverImageUrl || selectedBiz.logoUrl || undefined,
                    clientId: selectedBiz.clientId || undefined,
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold shrink-0 cursor-pointer"
              >
                Passer en campagne Web prioritaire <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Genuis SEO & Search Console growth card */}
          <GenuisSeoActionWidget
            canonicalSiteId={selectedBiz.canonicalSiteId || `wa_store_${selectedBiz.id.slice(0, 12)}`}
            assetKind="local_store"
            label={selectedBiz.businessName}
            seoSyncStatus={selectedBiz.seoSyncStatus}
            seoSnapshot={selectedBiz.seoSnapshot}
          />

          {/* Closed-Loop ROAS Breakdown */}
          {roas && (
            <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-emerald-600" />
                    Rentabilité réelle (Publicités → Ventes confirmées)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Comparaison directe entre vos dépenses publicitaires attribuées et vos ventes confirmées.
                  </p>
                </div>
                <div className="flex items-center gap-4 text-right">
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-500">Rentabilité globale</div>
                    <div className="text-xl font-extrabold font-mono text-emerald-600 tabular-nums">
                      {roas.overallRoas !== null ? `×${roas.overallRoas.toFixed(2)}` : '—'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] font-bold uppercase text-slate-500">Dépense attribuée</div>
                    <div className="text-sm font-extrabold font-mono text-slate-900 dark:text-white tabular-nums">
                      {roas.totalAttributedSpendMinor.toLocaleString('fr-FR')} {selectedBiz.currency}
                    </div>
                  </div>
                </div>
              </div>

              {roas.byCampaign.length === 0 ? (
                <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 px-4 py-3 text-xs text-slate-500">
                  Confirmez vos premières commandes WhatsApp ci-dessous pour voir quelle campagne (Social, Web ou QR) génère le meilleur retour.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                        <th className="py-2 pr-3">Source / Campagne</th>
                        <th className="py-2 pr-3">Canal</th>
                        <th className="py-2 pr-3">Ventes</th>
                        <th className="py-2 pr-3">Dépense</th>
                        <th className="py-2 pr-3">CA confirmé</th>
                        <th className="py-2 text-right">Rentabilité</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {roas.byCampaign.map((row) => (
                        <tr key={row.campaignId}>
                          <td className="py-2 pr-3 font-bold text-slate-900 dark:text-white">{row.campaignTitle}</td>
                          <td className="py-2 pr-3">
                            <span
                              className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold ${
                                row.domain === 'web_ads'
                                  ? 'bg-sky-50 text-sky-700'
                                  : row.domain === 'social'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {row.domain === 'web_ads' ? 'Web' : row.domain === 'social' ? 'Social' : 'Direct / QR'}
                            </span>
                          </td>
                          <td className="py-2 pr-3 font-mono">{row.ordersCount}</td>
                          <td className="py-2 pr-3 font-mono">
                            {row.spendMinor > 0 ? `${row.spendMinor.toLocaleString('fr-FR')} ${selectedBiz.currency}` : '—'}
                          </td>
                          <td className="py-2 pr-3 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                            {row.revenueMinor.toLocaleString('fr-FR')} {selectedBiz.currency}
                          </td>
                          <td className="py-2 text-right font-mono font-extrabold text-slate-900 dark:text-white">
                            {row.roas !== null ? `×${row.roas.toFixed(2)}` : 'Organique'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {/* Action Bar */}
          <div className="flex flex-wrap gap-2">
            <a
              href={storefrontPath}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 max-w-full min-w-0 px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold"
            >
              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Ouvrir la vitrine ({storefrontPath})</span>
            </a>
            <button
              type="button"
              onClick={handleOpenQr}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
            >
              <QrCode className="w-3.5 h-3.5 text-emerald-600" />
              Pack Affiche QR Comptoir (A5/A4)
            </button>
            {onPromoteStorefront && (
              <button
                type="button"
                onClick={() =>
                  onPromoteStorefront(storefrontFullUrl, selectedBiz.businessName, {
                    imageUrl: selectedBiz.coverImageUrl || selectedBiz.logoUrl || undefined,
                    clientId: selectedBiz.clientId || undefined,
                  })
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
              >
                <Megaphone className="w-3.5 h-3.5" />
                Promouvoir sur Social
              </button>
            )}
            {onPromoteStorefrontWeb && (
              <button
                type="button"
                onClick={() =>
                  onPromoteStorefrontWeb(storefrontFullUrl, selectedBiz.businessName, {
                    imageUrl: selectedBiz.coverImageUrl || selectedBiz.logoUrl || undefined,
                    clientId: selectedBiz.clientId || undefined,
                  })
                }
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold cursor-pointer"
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
            {confirmDeleteBizId === selectedBiz.id ? (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200">
                <span className="text-[11px] font-bold text-rose-700">Supprimer ?</span>
                <button
                  type="button"
                  disabled={deletingBiz}
                  onClick={() => handleDeleteBusiness(selectedBiz.id)}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-bold cursor-pointer"
                >
                  {deletingBiz ? '…' : 'Oui'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDeleteBizId(null)}
                  className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-bold cursor-pointer"
                >
                  Non
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteBizId(selectedBiz.id)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 text-rose-600 hover:bg-rose-50 text-xs font-bold cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Supprimer
              </button>
            )}
          </div>
        </>
      )}

      {/* Mobile Form / Live Preview Switcher */}
      <div
        className="xl:hidden flex rounded-2xl bg-slate-200/80 dark:bg-slate-800 p-1 gap-1"
        role="tablist"
        aria-label="Basculer entre formulaire et aperçu vitrine"
      >
        <button
          type="button"
          role="tab"
          aria-selected={mobileEditorPane === 'form'}
          onClick={() => setMobileEditorPane('form')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-extrabold transition cursor-pointer ${
            mobileEditorPane === 'form'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <Store className="w-3.5 h-3.5 text-emerald-600" />
          {bizForm.id ? 'Modifier la fiche' : 'Créer la vitrine'}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mobileEditorPane === 'preview'}
          onClick={() => setMobileEditorPane('preview')}
          className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-extrabold transition cursor-pointer ${
            mobileEditorPane === 'preview'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
              : 'text-slate-600 dark:text-slate-300'
          }`}
        >
          <Eye className="w-3.5 h-3.5 text-emerald-600" />
          Aperçu en direct
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Storefront Form */}
        <form
          onSubmit={handleSaveBusiness}
          className={`xl:col-span-6 rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-3 min-w-0 ${
            mobileEditorPane === 'preview' ? 'hidden xl:block' : ''
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Store className="w-4 h-4 text-emerald-600 shrink-0" />
              {bizForm.id ? 'Informations & Affiliation de la vitrine' : 'Créer ma première vitrine locale'}
            </h3>
            {showNewBizForm && businesses.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setShowNewBizForm(false);
                  if (businesses.length > 0) {
                    const prevId = prevSelectedIdRef.current;
                    const fallbackId =
                      prevId && businesses.some((b) => b.id === prevId) ? prevId : businesses[0].id;
                    setSelectedId(fallbackId);
                    loadDetails(fallbackId);
                  }
                }}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Annuler
              </button>
            )}
          </div>

          {agencyClients && agencyClients.length > 0 && (
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                Client Agence rattaché
              </label>
              <select
                value={bizForm.clientId}
                onChange={(e) => setBizForm((p) => ({ ...p, clientId: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm"
              >
                <option value="">Vitrine générale agence (non rattachée)</option>
                {agencyClients.map((cl) => (
                  <option key={cl.id} value={cl.id}>
                    Client : {cl.name}
                  </option>
                ))}
              </select>
            </div>
          )}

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
            <div className="space-y-1.5">
              <div className="flex gap-1.5">
                <input
                  placeholder="Lien du logo (ou cliquez Média)"
                  value={bizForm.logoUrl}
                  onChange={(e) => setBizForm((p) => ({ ...p, logoUrl: e.target.value }))}
                  className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setMediaTarget('logo')}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Média
                </button>
              </div>
              {bizForm.logoUrl && (
                <div className="flex items-center gap-2">
                  <img
                    src={bizForm.logoUrl}
                    alt="Aperçu logo"
                    className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => setBizForm((p) => ({ ...p, logoUrl: '' }))}
                    className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                  >
                    Retirer
                  </button>
                </div>
              )}
            </div>
            <div className="space-y-1.5">
              <div className="flex gap-1.5">
                <input
                  placeholder="Lien de la bannière (ou cliquez Média)"
                  value={bizForm.coverImageUrl}
                  onChange={(e) => setBizForm((p) => ({ ...p, coverImageUrl: e.target.value }))}
                  className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2.5 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setMediaTarget('cover')}
                  className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-xs font-bold shrink-0 cursor-pointer"
                >
                  <ImageIcon className="w-3.5 h-3.5" />
                  Média
                </button>
              </div>
              {bizForm.coverImageUrl && (
                <div className="flex items-center gap-2">
                  <img
                    src={bizForm.coverImageUrl}
                    alt="Aperçu bannière"
                    className="w-20 h-10 rounded-lg object-cover border border-slate-200 dark:border-slate-700"
                  />
                  <button
                    type="button"
                    onClick={() => setBizForm((p) => ({ ...p, coverImageUrl: '' }))}
                    className="text-[11px] font-semibold text-rose-600 hover:underline cursor-pointer"
                  >
                    Retirer
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Delivery & Pickup Configuration */}
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/20 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-extrabold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                <Truck className="w-4 h-4 text-emerald-600" />
                Livraison &amp; Retrait sur place
              </span>
              <span className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80">
                Affiché en haut de la vitrine et calculé dans le panier WhatsApp
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <label className="space-y-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                <span>Mode proposé aux clients</span>
                <select
                  value={bizForm.deliveryMode}
                  onChange={(e) => setBizForm((p) => ({ ...p, deliveryMode: e.target.value as DeliveryMode }))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold"
                >
                  <option value="both">Livraison + Retrait en boutique</option>
                  <option value="local_delivery">Livraison locale uniquement</option>
                  <option value="pickup">Retrait sur place uniquement</option>
                  <option value="national_shipping">Livraison locale + Expédition</option>
                  <option value="digital_service">Service / Digital / Sur rendez-vous</option>
                </select>
              </label>
              <label className="space-y-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                <span>Délai estimé</span>
                <input
                  placeholder="ex. 30–60 min ou Sous 24h"
                  value={bizForm.deliveryDelayLabel}
                  onChange={(e) => setBizForm((p) => ({ ...p, deliveryDelayLabel: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
              </label>
              {bizForm.deliveryMode !== 'pickup' && bizForm.deliveryMode !== 'digital_service' && (
                <>
                  <label className="space-y-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    <span>Frais de livraison ({bizForm.currency}) · 0 = gratuite</span>
                    <input
                      type="number"
                      min={0}
                      placeholder="0"
                      value={bizForm.deliveryFeeMinor}
                      onChange={(e) => setBizForm((p) => ({ ...p, deliveryFeeMinor: e.target.value }))}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono"
                    />
                  </label>
                  <label className="space-y-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300">
                    <span>Livraison offerte dès ({bizForm.currency}, option)</span>
                    <input
                      type="number"
                      min={0}
                      placeholder="ex. 15000"
                      value={bizForm.deliveryFreeThresholdMinor}
                      onChange={(e) => setBizForm((p) => ({ ...p, deliveryFreeThresholdMinor: e.target.value }))}
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono"
                    />
                  </label>
                  <input
                    placeholder="Zones desservies (ex. Cotonou, Calavi · Expédition Parakou)"
                    value={bizForm.deliveryZonesText}
                    onChange={(e) => setBizForm((p) => ({ ...p, deliveryZonesText: e.target.value }))}
                    className="sm:col-span-2 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                </>
              )}
              {bizForm.deliveryMode !== 'local_delivery' && bizForm.deliveryMode !== 'digital_service' && (
                <input
                  placeholder="Note retrait boutique (ex. Retrait gratuit Haie Vive 9h–20h)"
                  value={bizForm.pickupAddressNote}
                  onChange={(e) => setBizForm((p) => ({ ...p, pickupAddressNote: e.target.value }))}
                  className="sm:col-span-2 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />
              )}
            </div>
          </div>

          {/* Quick Initial Products Builder inside Storefront Form (Creation only to avoid catalog duplicate) */}
          {!bizForm.id && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/80 dark:bg-slate-800/40 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => setShowQuickProductBuilder((v) => !v)}
                className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5 cursor-pointer"
              >
                <ShoppingBag className="w-4 h-4 text-emerald-600" />
                Produits phares dès la création (optionnel)
                {draftQuickProducts.length > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                    {draftQuickProducts.length}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowQuickProductBuilder((v) => !v)}
                className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 cursor-pointer"
              >
                {showQuickProductBuilder ? 'Réduire' : 'Déplier'}
              </button>
            </div>

            {showQuickProductBuilder && (
              <div className="space-y-2.5 pt-1">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={quickProdForm.itemType}
                    onChange={(e) =>
                      setQuickProdForm((p) => ({
                        ...p,
                        itemType: e.target.value as 'product' | 'service' | 'offer',
                      }))
                    }
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  >
                    <option value="product">Produit</option>
                    <option value="service">Service</option>
                    <option value="offer">Offre promo</option>
                  </select>
                  <input
                    placeholder="Nom du produit / service"
                    value={quickProdForm.title}
                    onChange={(e) => setQuickProdForm((p) => ({ ...p, title: e.target.value }))}
                    className="sm:col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                </div>

                <input
                  placeholder="Mini description (ex. Menu complet avec jus naturel offert)"
                  value={quickProdForm.description}
                  onChange={(e) => setQuickProdForm((p) => ({ ...p, description: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                />

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <input
                    type="number"
                    min={0}
                    placeholder={`Prix (${bizForm.currency})`}
                    value={quickProdForm.priceMinor}
                    onChange={(e) => setQuickProdForm((p) => ({ ...p, priceMinor: e.target.value }))}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <input
                    type="number"
                    min={0}
                    placeholder="Ancien prix barré (promo)"
                    value={quickProdForm.comparePriceMinor}
                    onChange={(e) => setQuickProdForm((p) => ({ ...p, comparePriceMinor: e.target.value }))}
                    className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <div className="flex gap-1.5">
                    <input
                      placeholder="Lien de l’image (ou Média)"
                      value={quickProdForm.imageUrl}
                      onChange={(e) => setQuickProdForm((p) => ({ ...p, imageUrl: e.target.value }))}
                      className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => setMediaTarget('draftProduct')}
                      className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                    >
                      <ImageIcon className="w-3 h-3" />
                      Média
                    </button>
                  </div>
                </div>

                {/* Product options builder */}
                <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                      Options / Variantes (Taille, Couleur, Portion…)
                    </span>
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        onClick={() => addOptionGroup('quick', 'Taille', 'S, M, L, XL')}
                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        + Tailles
                      </button>
                      <button
                        type="button"
                        onClick={() => addOptionGroup('quick', 'Couleur', 'Noir, Blanc, Vert')}
                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        + Couleurs
                      </button>
                      <button
                        type="button"
                        onClick={() => addOptionGroup('quick', 'Format', 'Solo, Duo, Famille')}
                        className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-[10px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                      >
                        + Portions
                      </button>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                    <input
                      placeholder="Nom (ex. Pointure)"
                      value={quickOptName}
                      onChange={(e) => setQuickOptName(e.target.value)}
                      className="sm:col-span-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-[11px]"
                    />
                    <input
                      placeholder="Choix séparés par virgule (ex. 40, 41, 42)"
                      value={quickOptChoices}
                      onChange={(e) => setQuickOptChoices(e.target.value)}
                      className="sm:col-span-6 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1.5 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => addOptionGroup('quick', quickOptName, quickOptChoices)}
                      className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                    >
                      Ajouter
                    </button>
                  </div>
                  {quickProdForm.options.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {quickProdForm.options.map((grp) => (
                        <span
                          key={grp.name}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200"
                        >
                          {grp.name}: {grp.choices.join(' · ')}
                          <button
                            type="button"
                            onClick={() =>
                              setQuickProdForm((p) => ({
                                ...p,
                                options: p.options.filter((g) => g.name !== grp.name),
                              }))
                            }
                            className="text-rose-600 font-bold cursor-pointer"
                            aria-label={`Retirer ${grp.name}`}
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                  <input
                    placeholder="Badge livraison produit (ex. Livraison gratuite Cotonou)"
                    value={quickProdForm.deliveryNote}
                    onChange={(e) => setQuickProdForm((p) => ({ ...p, deliveryNote: e.target.value }))}
                    className="sm:col-span-7 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                  />
                  <label className="sm:col-span-2 flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={quickProdForm.isFeatured}
                      onChange={(e) => setQuickProdForm((p) => ({ ...p, isFeatured: e.target.checked }))}
                    />
                    En avant ★
                  </label>
                  <button
                    type="button"
                    onClick={handleQueueQuickProduct}
                    className="sm:col-span-3 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Ajouter à la fiche
                  </button>
                </div>

                {draftQuickProducts.length > 0 && (
                  <div className="space-y-1.5 pt-1">
                    {draftQuickProducts.map((dp) => (
                      <div
                        key={dp.tempId}
                        className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-slate-900 px-3 py-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 dark:text-white truncate">
                            {dp.isFeatured ? '★ ' : ''}
                            {dp.title}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            {Number(dp.priceMinor || 0) > 0
                              ? `${Number(dp.priceMinor).toLocaleString('fr-FR')} ${bizForm.currency}`
                              : 'Sur devis'}
                            {dp.options.length > 0 ? ` · ${dp.options.map((o) => o.name).join(', ')}` : ''}
                            {dp.deliveryNote ? ` · ${dp.deliveryNote}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            setDraftQuickProducts((prev) => prev.filter((item) => item.tempId !== dp.tempId))
                          }
                          className="text-rose-600 hover:bg-rose-50 p-1 rounded-lg cursor-pointer shrink-0"
                          aria-label="Retirer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
          )}

          {/* Local Affiliation Configuration */}
          <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/60 dark:bg-indigo-950/30 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-xs font-extrabold text-indigo-950 dark:text-indigo-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={bizForm.affiliateEnabled}
                  onChange={(e) => setBizForm((p) => ({ ...p, affiliateEnabled: e.target.checked }))}
                  className="rounded border-indigo-400 text-indigo-600"
                />
                <Users className="w-4 h-4 text-indigo-600" />
                Activer l’Affiliation Locale (commission à la vente confirmée)
              </label>
              <div className={`flex items-center gap-1.5 text-xs ${bizForm.affiliateEnabled ? '' : 'opacity-60'}`}>
                <span className="text-indigo-800 dark:text-indigo-300 font-semibold">Taux par défaut :</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  disabled={!bizForm.affiliateEnabled}
                  value={bizForm.affiliatePercent}
                  onChange={(e) => setBizForm((p) => ({ ...p, affiliatePercent: e.target.value }))}
                  className="w-14 rounded-lg border border-indigo-300 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-mono font-bold text-center disabled:cursor-not-allowed"
                />
                <span className="font-bold text-indigo-800 dark:text-indigo-300">%</span>
              </div>
            </div>

            {bizForm.affiliateEnabled && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                <label className="space-y-1 text-[11px] font-semibold text-indigo-900 dark:text-indigo-200">
                  <span>Mode de paiement des commissions</span>
                  <select
                    value={bizForm.affiliatePayoutMode}
                    onChange={(e) =>
                      setBizForm((p) => ({
                        ...p,
                        affiliatePayoutMode: e.target.value === 'auto_wallet' ? 'auto_wallet' : 'manual',
                      }))
                    }
                    className="w-full rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-semibold"
                  >
                    <option value="manual">Suivi + validation manuelle du paiement</option>
                    <option value="auto_wallet">Paiement automatique via portefeuille</option>
                  </select>
                </label>
                <label className="space-y-1 text-[11px] font-semibold text-indigo-900 dark:text-indigo-200">
                  <span>Durée d’attribution du lien (jours)</span>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={bizForm.affiliateAttributionDays}
                    onChange={(e) => setBizForm((p) => ({ ...p, affiliateAttributionDays: e.target.value }))}
                    className="w-full rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-mono font-bold"
                  />
                </label>
                <input
                  placeholder="Consignes partenaires (affichées uniquement chez l’éditeur, ex: Livraison Cotonou uniquement)"
                  value={bizForm.affiliateNote}
                  onChange={(e) => setBizForm((p) => ({ ...p, affiliateNote: e.target.value }))}
                  className="sm:col-span-2 w-full rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs"
                />
              </div>
            )}

            <p className="text-[11px] text-indigo-900/80 dark:text-indigo-200/80">
              Confidentialité : le taux de commission est affiché <strong>uniquement dans la carte vitrine de l’éditeur</strong> (jamais sur votre page publique client).
              {bizForm.affiliatePayoutMode === 'auto_wallet'
                ? ' En mode portefeuille auto, la commission est transférée dès votre confirmation de la commande si votre solde disponible suffit.'
                : ' En mode manuel, vous marquez chaque commission comme payée après règlement.'}
            </p>
            {selectedBiz && bizForm.affiliateEnabled && (
              <button
                type="button"
                onClick={copyAffiliateExample}
                className="inline-flex items-center gap-1.5 text-[11px] font-bold text-indigo-700 dark:text-indigo-300 hover:underline cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                {copiedAff ? 'Lien modèle copié !' : 'Copier un exemple de lien partenaire (?ref=PARTENAIRE01)'}
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              Couleur de marque
              <input
                type="color"
                value={bizForm.themeColor}
                onChange={(e) => setBizForm((p) => ({ ...p, themeColor: e.target.value }))}
                className="h-7 w-10 rounded cursor-pointer border-0"
              />
            </label>
            <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto justify-end">
              <button
                type="button"
                onClick={() => setMobileEditorPane('preview')}
                className="xl:hidden inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer flex-1 sm:flex-none"
              >
                <Eye className="w-3.5 h-3.5 text-emerald-600" />
                Voir l’aperçu
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-60 text-white text-xs font-bold cursor-pointer flex-1 sm:flex-none"
              >
                {saving ? 'Enregistrement…' : bizForm.id ? 'Mettre à jour la vitrine' : 'Publier ma vitrine'}
              </button>
            </div>
          </div>
        </form>

        {/* Live Storefront Preview (faithful mirror of /vitrine/:slug) */}
        <div
          className={`xl:col-span-6 xl:sticky xl:top-4 min-w-0 ${
            mobileEditorPane === 'form' ? 'hidden xl:block' : ''
          }`}
        >
          <LocalStorefrontLivePreview
            key={selectedBiz?.id || (showNewBizForm ? 'new' : 'empty')}
            business={{
              ...bizForm,
              slug: selectedBiz && bizForm.id === selectedBiz.id ? selectedBiz.slug : undefined,
            }}
            products={[
              ...draftQuickProducts.map((dp) => ({
                id: dp.tempId,
                itemType: dp.itemType,
                title: dp.title,
                description: dp.description,
                priceMinor: Number(dp.priceMinor || 0) || 0,
                comparePriceMinor: dp.comparePriceMinor.trim()
                  ? Number(dp.comparePriceMinor || 0) || null
                  : null,
                currency: bizForm.currency,
                imageUrl: dp.imageUrl,
                options: dp.options,
                deliveryNote: dp.deliveryNote,
                isFeatured: dp.isFeatured,
                isDraft: true,
              })),
              ...(bizForm.id && selectedBiz && bizForm.id === selectedBiz.id
                ? products.filter((p) => p.id !== editingProductId)
                : []),
            ]}
            draftProduct={
              quickProdForm.title.trim() ||
              quickProdForm.priceMinor.trim() ||
              quickProdForm.imageUrl.trim() ||
              quickProdForm.options.length > 0
                ? quickProdForm
                : bizForm.id && selectedBiz && bizForm.id === selectedBiz.id
                  ? prodForm
                  : undefined
            }
          />
          <button
            type="button"
            onClick={() => setMobileEditorPane('form')}
            className="xl:hidden mt-3 w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold text-slate-800 dark:text-slate-100 cursor-pointer"
          >
            Revenir au formulaire
          </button>
        </div>
      </div>

      {/* Catalog & 1-Click Boost Product */}
      {!showNewBizForm && selectedBiz && (
        <div
          ref={catalogFormRef}
          className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4 min-w-0"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Package className="w-4 h-4 text-emerald-600 shrink-0" />
              {editingProductId
                ? 'Modifier l’article du catalogue'
                : `Catalogue (${products.length}) — Booster en 1 clic Social / Web`}
            </h3>
            {editingProductId && (
              <button
                type="button"
                onClick={resetCatalogProdForm}
                className="text-xs font-bold text-rose-600 hover:underline cursor-pointer"
              >
                Annuler la modification
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
            <form onSubmit={handleAddProduct} className="lg:col-span-8 space-y-2.5 min-w-0">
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

              <input
                placeholder="Mini description produit / service"
                value={prodForm.description}
                onChange={(e) => setProdForm((p) => ({ ...p, description: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
              />

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                <input
                  type="number"
                  min={0}
                  placeholder={`Prix (${selectedBiz.currency})`}
                  value={prodForm.priceMinor}
                  onChange={(e) => setProdForm((p) => ({ ...p, priceMinor: e.target.value }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                />
                <input
                  type="number"
                  min={0}
                  placeholder="Prix barré (promo)"
                  value={prodForm.comparePriceMinor}
                  onChange={(e) => setProdForm((p) => ({ ...p, comparePriceMinor: e.target.value }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                />
                <div className="flex gap-1.5">
                  <input
                    placeholder="Lien de l’image (ou Média)"
                    value={prodForm.imageUrl}
                    onChange={(e) => setProdForm((p) => ({ ...p, imageUrl: e.target.value }))}
                    className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setMediaTarget('product')}
                    className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                  >
                    <ImageIcon className="w-3 h-3" />
                    Média
                  </button>
                </div>
                <input
                  type="number"
                  min={0}
                  max={50}
                  placeholder="Commission % (option)"
                  value={prodForm.affiliatePercent}
                  onChange={(e) => setProdForm((p) => ({ ...p, affiliatePercent: e.target.value }))}
                  className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                />
              </div>

              {/* Catalog options builder */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-2.5 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                    Options produit (Taille, Couleur, Portion…)
                  </span>
                  <div className="flex flex-wrap gap-1">
                    <button
                      type="button"
                      onClick={() => addOptionGroup('catalog', 'Taille', 'S, M, L, XL')}
                      className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-bold cursor-pointer"
                    >
                      + Tailles
                    </button>
                    <button
                      type="button"
                      onClick={() => addOptionGroup('catalog', 'Couleur', 'Noir, Blanc, Vert')}
                      className="px-2 py-0.5 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-bold cursor-pointer"
                    >
                      + Couleurs
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                  <input
                    placeholder="Option (ex. Goût)"
                    value={optDraftName}
                    onChange={(e) => setOptDraftName(e.target.value)}
                    className="sm:col-span-4 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px]"
                  />
                  <input
                    placeholder="Choix (ex. Nature, Vanille, Chocolat)"
                    value={optDraftChoices}
                    onChange={(e) => setOptDraftChoices(e.target.value)}
                    className="sm:col-span-6 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={() => addOptionGroup('catalog', optDraftName, optDraftChoices)}
                    className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-slate-900 dark:bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                  >
                    Ajouter
                  </button>
                </div>
                {prodForm.options.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {prodForm.options.map((grp) => (
                      <span
                        key={grp.name}
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200"
                      >
                        {grp.name}: {grp.choices.join(' · ')}
                        <button
                          type="button"
                          onClick={() =>
                            setProdForm((p) => ({
                              ...p,
                              options: p.options.filter((g) => g.name !== grp.name),
                            }))
                          }
                          className="text-rose-600 font-bold cursor-pointer"
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                <input
                  placeholder="Note livraison article (ex. Livré en 30 min · Retrait gratuit)"
                  value={prodForm.deliveryNote}
                  onChange={(e) => setProdForm((p) => ({ ...p, deliveryNote: e.target.value }))}
                  className="sm:col-span-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs"
                />
                <label className="sm:col-span-4 flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prodForm.isFeatured}
                    onChange={(e) => setProdForm((p) => ({ ...p, isFeatured: e.target.checked }))}
                  />
                  Mettre en avant (Direct)
                </label>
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

              <div className="flex flex-wrap justify-end gap-2">
                {editingProductId && (
                  <button
                    type="button"
                    onClick={resetCatalogProdForm}
                    className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    Annuler
                  </button>
                )}
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center justify-center gap-1.5 w-full sm:w-auto px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-emerald-600 text-white text-xs font-bold cursor-pointer"
                >
                  {editingProductId ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  {editingProductId ? 'Enregistrer les modifications' : 'Ajouter au catalogue'}
                </button>
              </div>
            </form>

            {/* Live Product Card Preview */}
            <div className="lg:col-span-4 space-y-1.5 min-w-0">
              <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-emerald-600" />
                Aperçu carte article
              </div>
              <LocalStorefrontProductCardPreview
                brandColor={bizForm.themeColor || selectedBiz.themeColor}
                item={{
                  id: '__prod_preview__',
                  itemType: prodForm.itemType,
                  title: prodForm.title || 'Titre de votre article',
                  description: prodForm.description,
                  priceMinor: Number(prodForm.priceMinor || 0) || 0,
                  comparePriceMinor: prodForm.comparePriceMinor.trim()
                    ? Number(prodForm.comparePriceMinor || 0) || null
                    : null,
                  currency: selectedBiz.currency,
                  imageUrl: prodForm.imageUrl,
                  options: prodForm.options,
                  deliveryNote: prodForm.deliveryNote,
                  isFeatured: prodForm.isFeatured,
                  isDraft: true,
                }}
              />
            </div>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
            {products.map((p) => (
                <div key={p.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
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
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {p.isFeatured ? '★ ' : ''}
                        {p.title}
                      </div>
                      <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span>{p.priceMinor > 0 ? `${p.priceMinor.toLocaleString('fr-FR')} ${p.currency}` : 'Sur devis'}</span>
                        {p.options && p.options.length > 0 && <span>· {p.options.map((o) => o.name).join('/')}</span>}
                        {p.deliveryNote && <span>· {p.deliveryNote}</span>}
                        {p.studioAssetId && <span>· Studio</span>}
                        {p.affiliateCommissionBps != null && <span>· Aff. {Math.round(p.affiliateCommissionBps / 100)}%</span>}
                        {p.trackStock && p.stockQty != null && (
                          <span
                            className={`inline-flex items-center px-1.5 py-0.5 rounded font-bold text-[10px] ${
                              p.stockQty === 0
                                ? 'bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
                                : p.stockQty <= 5
                                  ? 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                  : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                            }`}
                          >
                            {p.stockQty === 0 ? 'Rupture' : `Stock: ${p.stockQty}`}
                          </span>
                        )}
                        {(p.restockWaitlistCount ?? 0) > 0 && (
                          <span
                            className="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-100 text-indigo-800 dark:bg-indigo-950/50 dark:text-indigo-300 font-bold text-[10px]"
                            title={(p.restockWaitlist || []).map((w) => w.contact).join(', ')}
                          >
                            {p.restockWaitlistCount} en attente réassort
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    {p.trackStock && (
                      restockingProductId === p.id ? (
                        <div className="inline-flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            aria-label={`Nouveau stock pour ${p.title}`}
                            value={restockQtyInput}
                            onChange={(e) => setRestockQtyInput(e.target.value)}
                            className="w-16 px-1.5 py-0.5 rounded border border-amber-400 bg-white dark:bg-slate-900 text-[11px] font-bold"
                          />
                          <button
                            type="button"
                            onClick={() => handleQuickRestock(p)}
                            className="px-2 py-0.5 rounded bg-emerald-600 text-white text-[10px] font-bold cursor-pointer"
                          >
                            OK
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setRestockingProductId(null);
                              setRestockQtyInput('');
                            }}
                            className="px-1.5 py-0.5 rounded text-slate-500 hover:text-slate-700 text-[10px] cursor-pointer"
                          >
                            ×
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setRestockingProductId(p.id);
                            setRestockQtyInput(String(p.stockQty != null ? p.stockQty + 10 : 10));
                          }}
                          className="px-2 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-900 dark:bg-amber-950/40 dark:text-amber-200 text-[10px] font-bold cursor-pointer"
                          title="Réapprovisionner rapidement le stock"
                        >
                          Stock +
                        </button>
                      )
                    )}
                    <button
                      type="button"
                      onClick={() => handleToggleFeaturedProduct(p)}
                      className={`p-1.5 rounded-lg cursor-pointer ${
                        p.isFeatured
                          ? 'text-amber-500 bg-amber-50 dark:bg-amber-950/40'
                          : 'text-slate-400 hover:text-amber-500 hover:bg-amber-50'
                      }`}
                      title={p.isFeatured ? 'Retirer de la sélection directe' : 'Mettre en avant directement'}
                    >
                      <Star className="w-3.5 h-3.5" />
                    </button>
                    {onPromoteStorefront && (
                      <button
                        type="button"
                        onClick={() => handleBoostProduct(p, 'social')}
                        className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[10px] font-bold cursor-pointer"
                        title="Booster ce produit sur Social"
                      >
                        + Social
                      </button>
                    )}
                    {onPromoteStorefrontWeb && (
                      <button
                        type="button"
                        onClick={() => handleBoostProduct(p, 'web')}
                        className="px-2 py-1 rounded-lg bg-sky-50 hover:bg-sky-100 text-sky-800 text-[10px] font-bold cursor-pointer"
                        title="Booster ce produit sur Sites Web"
                      >
                        + Web
                      </button>
                    )}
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
                      onClick={() => handleEditProduct(p)}
                      className={`p-1.5 rounded-lg cursor-pointer ${
                        editingProductId === p.id
                          ? 'text-indigo-600 bg-indigo-50 dark:bg-indigo-950/40'
                          : 'text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 dark:hover:bg-indigo-950/40'
                      }`}
                      title="Modifier cet article"
                    >
                      <Pencil className="w-3.5 h-3.5" />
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

      {/* Affiliate Partner Summary */}
      {!showNewBizForm && selectedBiz && selectedBiz.affiliateEnabled && affiliateSummary && (
        <div className="rounded-3xl border border-indigo-200 dark:border-indigo-800/60 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Users className="w-4 h-4 text-indigo-600" />
              Suivi des Apporteurs / Affiliation Locale
            </h3>
            <div className="flex items-center gap-3 text-xs font-bold">
              <span className="text-amber-700">{affiliateSummary.pendingOrders} en attente</span>
              <span className="text-emerald-700">{affiliateSummary.confirmedOrders} confirmée(s)</span>
              <span className="text-indigo-700 font-mono">
                {affiliateSummary.totalCommissionMinor.toLocaleString('fr-FR')} {selectedBiz.currency} dues
              </span>
            </div>
          </div>
          {affiliateSummary.topAffiliates.length === 0 ? (
            <p className="text-xs text-slate-500">
              Aucune vente partenaire encore enregistrée. Partagez votre vitrine avec vos éditeurs WhatsApp locaux via le paramètre <span className="font-mono">?ref=CODE</span>.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {affiliateSummary.topAffiliates.map((aff) => (
                <div key={aff.ref} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs">
                  <div className="font-mono font-extrabold text-indigo-700 dark:text-indigo-300">{aff.ref}</div>
                  <div className="text-slate-600 dark:text-slate-300 mt-1">
                    {aff.confirmedCount}/{aff.ordersCount} vente(s) confirmée(s)
                  </div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white mt-0.5">
                    {aff.commissionMinor.toLocaleString('fr-FR')} {selectedBiz.currency}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Order Verified WhatsApp Table */}
      {!showNewBizForm && selectedBiz && (
        <div className="rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Phone className="w-4 h-4 text-emerald-600" />
              Commandes WhatsApp &amp; Devis à vérifier ({orders.length})
            </h3>
            <span className="text-[11px] text-slate-500">
              Un clic WhatsApp n’est compté en vente vérifiée qu’après votre validation 1 clic.
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-100 dark:border-slate-800 text-slate-500">
                  <th className="py-2 pr-3">Code</th>
                  <th className="py-2 pr-3">Produit / Demande</th>
                  <th className="py-2 pr-3">Client / Source</th>
                  <th className="py-2 pr-3">Montant</th>
                  <th className="py-2 pr-3">Statut</th>
                  <th className="py-2 text-right">Validation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {orders.map((o) => {
                  const meta = (o.selectedOptions || {}) as Record<string, unknown>;
                  const fMode =
                    meta.fulfillmentMode === 'pickup'
                      ? 'Retrait boutique'
                      : meta.fulfillmentMode === 'delivery'
                        ? 'Livraison'
                        : null;
                  const delivAddr = typeof meta.deliveryAddress === 'string' ? meta.deliveryAddress.trim() : '';
                  const delivFee =
                    typeof meta.deliveryFeeAppliedMinor === 'number' && meta.deliveryFeeAppliedMinor > 0
                      ? meta.deliveryFeeAppliedMinor
                      : 0;
                  const cartLines = Array.isArray(meta.items)
                    ? (meta.items as Array<{
                        title?: string;
                        quantity?: number;
                        selectedOptions?: Record<string, string>;
                      }>)
                    : [];
                  const singleOpts = Object.entries(meta).filter(
                    ([k, v]) =>
                      !['fulfillmentMode', 'deliveryAddress', 'deliveryFeeAppliedMinor', 'items'].includes(k) &&
                      typeof v === 'string' &&
                      v.trim() !== ''
                  );
                  const pendingAmountStr = confirmAmounts[o.id] ?? String(o.declaredAmountMinor || 0);
                  const parsedConfirmedAmount = Math.max(0, Math.round(Number(pendingAmountStr || 0) || 0));
                  return (
                  <tr key={o.id}>
                    <td className="py-2.5 pr-3 font-mono font-bold text-emerald-700 dark:text-emerald-400 align-top">
                      <div>{o.verificationCode}</div>
                      {o.receiptUrl && (
                        <a
                          href={o.receiptUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 text-[10px] font-sans font-semibold text-sky-600 dark:text-sky-400 hover:underline mt-0.5"
                        >
                          Reçu certifié ↗
                        </a>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 align-top">
                      <div className="font-semibold text-slate-900 dark:text-white">
                        {o.productTitle || (o.status === 'quote_requested' ? 'Demande de devis' : 'Contact vitrine')}
                      </div>
                      {cartLines.length > 0 && (
                        <div className="mt-1 space-y-0.5 text-[10px] text-slate-600 dark:text-slate-300">
                          {cartLines.slice(0, 4).map((line, idx) => {
                            const lineOpts =
                              line.selectedOptions && typeof line.selectedOptions === 'object'
                                ? Object.entries(line.selectedOptions)
                                    .map(([ok, ov]) => `${ok}: ${ov}`)
                                    .join(', ')
                                : '';
                            return (
                              <div key={idx}>
                                • {line.quantity || 1}× {line.title || 'Article'}
                                {lineOpts ? ` (${lineOpts})` : ''}
                              </div>
                            );
                          })}
                          {cartLines.length > 4 && <div>+ {cartLines.length - 4} autre(s) article(s)</div>}
                        </div>
                      )}
                      {cartLines.length === 0 && singleOpts.length > 0 && (
                        <div className="text-[10px] text-slate-500 mt-0.5">
                          Options : {singleOpts.map(([ok, ov]) => `${ok}: ${String(ov)}`).join(' · ')}
                        </div>
                      )}
                      {(fMode || delivAddr || o.shippingAddress || o.shippingCity || o.paymentMethod) && (
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-300 mt-0.5 font-semibold space-y-0.5">
                          {(fMode || delivAddr) && (
                            <div>
                              {fMode || 'Livraison'}
                              {delivAddr ? ` — ${delivAddr}` : ''}
                              {delivFee > 0 ? ` (+${delivFee.toLocaleString('fr-FR')} ${o.currency})` : ''}
                            </div>
                          )}
                          {(o.shippingCity || o.shippingCountry || o.shippingAddress || o.paymentMethod) && (
                            <div className="text-slate-600 dark:text-slate-300 font-normal">
                              {[o.shippingAddress, o.shippingPostalCode, o.shippingCity, o.shippingCountry]
                                .filter(Boolean)
                                .join(', ')}
                              {o.paymentMethod ? ` · Paiement: ${o.paymentMethod}` : ''}
                            </div>
                          )}
                        </div>
                      )}
                      {o.note && <div className="text-[11px] text-slate-500 truncate max-w-[240px] mt-0.5">{o.note}</div>}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-slate-300 align-top">
                      <div>
                        {o.customerName || 'Visiteur'} {o.customerPhone ? `· ${o.customerPhone}` : ''}
                      </div>
                      {(o.affiliateRef || o.sourceCampaignId) && (
                        <div className="text-[10px] font-mono text-indigo-600">
                          {o.affiliateRef ? `Partenaire: ${o.affiliateRef}` : ''}
                          {o.affiliateRef && o.sourceCampaignId ? ' · ' : ''}
                          {o.sourceCampaignId ? `Camp: ${o.sourceCampaignId.slice(0, 8)}` : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 font-bold align-top">
                      {o.status !== 'confirmed_sale' && o.status !== 'cancelled' ? (
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            min={0}
                            aria-label={`Montant confirmé pour ${o.verificationCode}`}
                            value={pendingAmountStr}
                            onChange={(e) =>
                              setConfirmAmounts((prev) => ({ ...prev, [o.id]: e.target.value }))
                            }
                            className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 py-1 text-xs font-mono font-bold"
                          />
                          <span className="text-[10px] text-slate-500">{o.currency}</span>
                        </div>
                      ) : o.declaredAmountMinor > 0 ? (
                        `${o.declaredAmountMinor.toLocaleString('fr-FR')} ${o.currency}`
                      ) : (
                        '—'
                      )}
                      {o.affiliateCommissionMinor > 0 && o.status !== 'cancelled' && (
                        <div className="text-[10px] text-indigo-600 font-mono mt-0.5">
                          Comm: {o.affiliateCommissionMinor.toLocaleString('fr-FR')}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 align-top">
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
                    <td className="py-2.5 text-right whitespace-nowrap align-top">
                      {o.status !== 'confirmed_sale' && o.status !== 'cancelled' && (
                        <div className="inline-flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleVerifyOrder(o.id, 'confirmed_sale', parsedConfirmedAmount)}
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
                      {o.status === 'confirmed_sale' && o.affiliateCommissionMinor > 0 && o.affiliateRef && (
                        <div className="inline-flex flex-wrap justify-end gap-1">
                          {o.affiliatePayoutStatus === 'paid_wallet' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-100 text-emerald-800 text-[10px] font-bold">
                              <Wallet className="w-3 h-3" />
                              Payée wallet
                            </span>
                          ) : o.affiliatePayoutStatus === 'paid_manual' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-sky-100 text-sky-800 text-[10px] font-bold">
                              <CheckCircle2 className="w-3 h-3" />
                              Payée manuel
                            </span>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => handleSettleCommission(o.id, 'manual')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[10px] font-bold cursor-pointer"
                                title="Marquer la commission comme réglée hors plateforme"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                Marquer payée
                              </button>
                              <button
                                type="button"
                                onClick={() => handleSettleCommission(o.id, 'wallet')}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[10px] font-bold cursor-pointer"
                                title="Transférer depuis votre portefeuille vers l'éditeur"
                              >
                                <Wallet className="w-3 h-3" />
                                Payer wallet
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </td>
                  </tr>
                  );
                })}
                {orders.length === 0 && (
                  <tr>
                    <td colSpan={6} className="py-5 text-center text-slate-500">
                      Aucune demande reçue pour le moment. Partagez votre lien, boostez un produit ou imprimez votre affiche QR.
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
          city={qrKit.city}
          category={qrKit.category}
          qrDataUrl={qrKit.qrDataUrl}
          shortUrl={qrKit.shortUrl}
          onClose={() => setQrKit(null)}
        />
      )}

      {/* Hidden File Input for Média Picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleMediaFileSelected}
      />

      {/* Média Choice Modal (identical pattern to Social campaigns) */}
      {mediaTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !mediaUploading) setMediaTarget(null);
          }}
        >
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-700 max-w-lg w-full max-h-[90vh] overflow-y-auto p-4 sm:p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <ImageIcon className="w-4 h-4 text-emerald-600" />
                  Choisir un média —{' '}
                  {mediaTarget === 'logo'
                    ? 'Logo vitrine'
                    : mediaTarget === 'cover'
                      ? 'Bannière de couverture'
                      : 'Image produit'}
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Téléversez un fichier compressé automatiquement ou importez depuis Studio Créa.
                </p>
              </div>
              <button
                type="button"
                disabled={mediaUploading}
                onClick={() => setMediaTarget(null)}
                className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={mediaUploading}
                onClick={() => fileInputRef.current?.click()}
                className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-emerald-300 dark:border-emerald-700 bg-emerald-50/70 dark:bg-emerald-950/30 hover:bg-emerald-100/70 p-4 text-center cursor-pointer"
              >
                <Upload className="w-5 h-5 text-emerald-600" />
                <span className="text-xs font-extrabold text-emerald-950 dark:text-emerald-200">
                  {mediaUploading ? 'Compression & envoi…' : 'Téléverser depuis l’appareil'}
                </span>
                <span className="text-[10px] text-emerald-800/80 dark:text-emerald-300/80">
                  JPG, PNG, WebP (optimisé auto)
                </span>
              </button>

              {onOpenStudio ? (
                <button
                  type="button"
                  disabled={mediaUploading}
                  onClick={() => {
                    setMediaTarget(null);
                    onOpenStudio();
                  }}
                  className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-900 hover:bg-slate-800 text-white p-4 text-center cursor-pointer"
                >
                  <Wand2 className="w-5 h-5 text-emerald-300" />
                  <span className="text-xs font-extrabold">Créer avec Studio Créa</span>
                  <span className="text-[10px] text-slate-300">
                    Visuel pro IA &amp; retouche rapide
                  </span>
                </button>
              ) : null}
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                Bibliothèque Studio Créa ({studioAssets.length})
              </div>
              {studioAssets.length === 0 ? (
                <div className="text-[11px] text-slate-500 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-center">
                  Aucune création débloquée pour le moment. Téléversez une image ou ouvrez Studio Créa.
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 max-h-48 overflow-y-auto pr-1">
                  {studioAssets.map((asset) => {
                    const src = asset.outputUrl || asset.url;
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => applyStudioAssetToTarget(asset)}
                        className="group relative rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 hover:border-emerald-500 bg-slate-100 dark:bg-slate-800 text-left cursor-pointer"
                      >
                        <img src={src} alt={asset.title} className="w-full h-20 object-cover" />
                        <div className="p-1 text-[10px] font-semibold truncate text-slate-800 dark:text-slate-200">
                          {asset.title}
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
