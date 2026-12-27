import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Eye,
  Image as ImageIcon,
  Plus,
  ShoppingBag,
  Sparkles,
  Store,
  Trash2,
  Truck,
  Upload,
  Wand2,
  X,
} from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import { toFrenchErrorMessage } from '../lib/errorMessages.ts';
import { uploadMediaFile } from '../lib/mediaUpload.ts';
import type { AppLanguage } from '../lib/i18n.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { AuthPortal, type AuthSessionUser } from './AuthPortal.tsx';
import {
  type DeliveryMode,
  LocalStorefrontLivePreview,
  type ProductOptionGroup,
} from './LocalStorefrontLivePreview.tsx';

interface StudioAssetOption {
  id: string;
  title: string;
  mediaType: string;
  url: string;
  outputUrl: string;
}

interface ExistingProductSummary {
  id: string;
  itemType: 'product' | 'service' | 'offer';
  title: string;
  description: string;
  priceMinor: number;
  comparePriceMinor: number | null;
  currency: string;
  imageUrl: string;
  options?: ProductOptionGroup[];
  deliveryNote?: string;
  isFeatured?: boolean;
}

interface ExistingBusinessSummary {
  id: string;
  slug: string;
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
  affiliateEnabled?: boolean;
  affiliateDefaultBps?: number;
  affiliatePayoutMode?: 'manual' | 'auto_wallet';
  deliveryMode?: DeliveryMode;
  deliveryFeeMinor?: number;
  deliveryFreeThresholdMinor?: number | null;
  deliveryDelayLabel?: string;
  deliveryZonesText?: string;
  pickupAddressNote?: string;
}

interface StorefrontIntentResponse {
  intent: {
    id: string;
    draftId: string;
    geniisOrganizationId: string | null;
    title: string;
    countryCode: string;
    currency: string;
    status: string;
    expiresAt: string;
    submittedAt: string | null;
    postMessageOrigin: string;
    returnUrl: string | null;
    payload: {
      externalBusinessId?: string | null;
      geniisOrganizationId?: string | null;
      existingBusinessId?: string | null;
      businessName?: string;
      category?: string;
      tagline?: string;
      description?: string;
      countryCode?: string;
      city?: string;
      addressText?: string;
      whatsappPhone?: string;
      callPhone?: string;
      emailPublic?: string;
      websiteUrl?: string;
      logoUrl?: string;
      coverImageUrl?: string;
      themeColor?: string;
      currency?: string;
      status?: 'draft' | 'published' | 'paused';
      deliveryMode?: DeliveryMode;
      deliveryFeeMinor?: number;
      deliveryFreeThresholdMinor?: number | null;
      deliveryDelayLabel?: string;
      deliveryZonesText?: string;
      pickupAddressNote?: string;
      initialProducts?: Array<{
        itemType?: 'product' | 'service' | 'offer';
        title?: string;
        description?: string;
        priceMinor?: number;
        comparePriceMinor?: number | null;
        imageUrl?: string;
        isFeatured?: boolean;
      }>;
    };
  };
  existingBusiness: ExistingBusinessSummary | null;
  existingProducts: ExistingProductSummary[];
  studioAssets: StudioAssetOption[];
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

interface SubmittedStorefrontResult {
  business: ExistingBusinessSummary;
  products: ExistingProductSummary[];
  publicUrl: string;
  externalBusinessId: string | null;
  intentStatus: string;
  postMessageOrigin: string;
  returnUrl: string | null;
}

interface BridgeStorefrontViewProps {
  intentId: string;
  language: AppLanguage;
  onLanguageChange: (lang: AppLanguage, autoMode?: boolean) => void;
  onAuthenticated: (user: AuthSessionUser) => void;
  onOpenDashboard: () => void;
}

const CATEGORY_SUGGESTIONS = [
  'Commerce général',
  'Restaurant & Alimentation',
  'Mode & Beauté',
  'Santé & Pharmacie',
  'Électronique & High-Tech',
  'Services & Artisans',
  'Immobilier & BTP',
  'Éducation & Formation',
  'Automobile & Transport',
];

const COUNTRY_OPTIONS = [
  { code: 'BJ', label: 'Bénin (BJ)' },
  { code: 'CI', label: 'Côte d’Ivoire (CI)' },
  { code: 'SN', label: 'Sénégal (SN)' },
  { code: 'TG', label: 'Togo (TG)' },
  { code: 'CM', label: 'Cameroun (CM)' },
  { code: 'ML', label: 'Mali (ML)' },
  { code: 'BF', label: 'Burkina Faso (BF)' },
  { code: 'NE', label: 'Niger (NE)' },
  { code: 'GN', label: 'Guinée (GN)' },
  { code: 'CD', label: 'RD Congo (CD)' },
  { code: 'GA', label: 'Gabon (GA)' },
  { code: 'MA', label: 'Maroc (MA)' },
  { code: 'FR', label: 'France (FR)' },
  { code: 'CA', label: 'Canada (CA)' },
  { code: 'US', label: 'États-Unis (US)' },
];

const CURRENCY_OPTIONS = ['XOF', 'XAF', 'EUR', 'USD', 'NGN', 'GHS', 'MAD', 'CAD', 'GBP'];

export function BridgeStorefrontView({
  intentId,
  language,
  onLanguageChange,
  onAuthenticated,
  onOpenDashboard,
}: BridgeStorefrontViewProps) {
  const [loading, setLoading] = useState(Boolean(intentId));
  const [needsAuth, setNeedsAuth] = useState(false);
  const [error, setError] = useState<string | null>(
    intentId ? null : 'Paramètre ?intent= manquant dans l’URL d’ouverture depuis Geniis.'
  );
  const [data, setData] = useState<StorefrontIntentResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [mobilePane, setMobilePane] = useState<'form' | 'preview'>('form');
  const [submittedResult, setSubmittedResult] = useState<SubmittedStorefrontResult | null>(null);

  const [form, setForm] = useState({
    id: '',
    externalBusinessId: '',
    geniisOrganizationId: '',
    businessName: '',
    category: 'Commerce général',
    tagline: '',
    description: '',
    countryCode: 'BJ',
    city: 'Cotonou',
    addressText: '',
    whatsappPhone: '',
    callPhone: '',
    emailPublic: '',
    websiteUrl: '',
    logoUrl: '',
    coverImageUrl: '',
    themeColor: '#059669',
    currency: 'XOF',
    status: 'published' as 'draft' | 'published' | 'paused',
    deliveryMode: 'both' as DeliveryMode,
    deliveryFeeMinor: '0',
    deliveryFreeThresholdMinor: '',
    deliveryDelayLabel: '',
    deliveryZonesText: '',
    pickupAddressNote: '',
    affiliateEnabled: false,
    affiliatePercent: '10',
    affiliatePayoutMode: 'manual' as 'manual' | 'auto_wallet',
  });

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

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mediaTarget, setMediaTarget] = useState<'logo' | 'cover' | 'draftProduct' | null>(null);
  const [mediaUploading, setMediaUploading] = useState(false);

  const hydrateFromIntent = useCallback((res: StorefrontIntentResponse) => {
    const biz = res.existingBusiness;
    const p = res.intent.payload || {};
    setForm({
      id: biz?.id || '',
      externalBusinessId: p.externalBusinessId || '',
      geniisOrganizationId: p.geniisOrganizationId || res.intent.geniisOrganizationId || '',
      businessName: biz?.businessName || p.businessName || res.intent.title || '',
      category: biz?.category || p.category || 'Commerce général',
      tagline: biz?.tagline || p.tagline || '',
      description: biz?.description || p.description || '',
      countryCode: (biz?.countryCode || p.countryCode || res.intent.countryCode || 'BJ').toUpperCase(),
      city: biz?.city || p.city || 'Cotonou',
      addressText: biz?.addressText || p.addressText || '',
      whatsappPhone: biz?.whatsappPhone || p.whatsappPhone || '',
      callPhone: biz?.callPhone || p.callPhone || '',
      emailPublic: biz?.emailPublic || p.emailPublic || '',
      websiteUrl: biz?.websiteUrl || p.websiteUrl || '',
      logoUrl: biz?.logoUrl || p.logoUrl || '',
      coverImageUrl: biz?.coverImageUrl || p.coverImageUrl || '',
      themeColor: biz?.themeColor || p.themeColor || '#059669',
      currency: (biz?.currency || p.currency || res.intent.currency || 'XOF').toUpperCase(),
      status: biz?.status || p.status || 'published',
      deliveryMode: (biz?.deliveryMode || p.deliveryMode || 'both') as DeliveryMode,
      deliveryFeeMinor: String(biz?.deliveryFeeMinor ?? p.deliveryFeeMinor ?? 0),
      deliveryFreeThresholdMinor:
        biz?.deliveryFreeThresholdMinor != null
          ? String(biz.deliveryFreeThresholdMinor)
          : p.deliveryFreeThresholdMinor != null
          ? String(p.deliveryFreeThresholdMinor)
          : '',
      deliveryDelayLabel: biz?.deliveryDelayLabel || p.deliveryDelayLabel || '',
      deliveryZonesText: biz?.deliveryZonesText || p.deliveryZonesText || '',
      pickupAddressNote: biz?.pickupAddressNote || p.pickupAddressNote || '',
      affiliateEnabled: Boolean(biz?.affiliateEnabled),
      affiliatePercent: String(Math.round((biz?.affiliateDefaultBps ?? 1000) / 100)),
      affiliatePayoutMode: biz?.affiliatePayoutMode === 'auto_wallet' ? 'auto_wallet' : 'manual',
    });

    if (!biz && Array.isArray(p.initialProducts) && p.initialProducts.length > 0) {
      setDraftQuickProducts(
        p.initialProducts
          .filter((item) => item?.title && String(item.title).trim())
          .map((item, idx) => ({
            tempId: `prefill_${idx}_${Date.now()}`,
            itemType:
              item.itemType === 'service' || item.itemType === 'offer' ? item.itemType : 'product',
            title: String(item.title || '').trim(),
            description: String(item.description || '').trim(),
            priceMinor: item.priceMinor != null ? String(item.priceMinor) : '',
            comparePriceMinor: item.comparePriceMinor != null ? String(item.comparePriceMinor) : '',
            imageUrl: String(item.imageUrl || '').trim(),
            studioAssetId: '',
            options: [],
            deliveryNote: '',
            isFeatured: item.isFeatured !== false,
          }))
      );
    }
  }, []);

  const loadIntent = useCallback(async () => {
    if (!intentId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<StorefrontIntentResponse>(
        `/api/v1/bridge/storefront/intents/${encodeURIComponent(intentId)}`
      );
      setData(res);
      hydrateFromIntent(res);
      setNeedsAuth(false);
    } catch (err: unknown) {
      const status = (err as { status?: number })?.status;
      if (status === 401) {
        setNeedsAuth(true);
      } else {
        setError(toFrenchErrorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }, [hydrateFromIntent, intentId]);

  useEffect(() => {
    void loadIntent();
  }, [loadIntent]);

  const emitGeniisStorefrontPostMessage = (payload: {
    intentId: string;
    externalBusinessId: string | null;
    business: ExistingBusinessSummary;
    publicUrl: string;
    targetOrigin: string;
  }) => {
    const msg = {
      type: 'WHATSADS_STOREFRONT_COMPLETED',
      legacyType: 'whatsads_bridge_storefront_completed',
      intentId: payload.intentId,
      externalBusinessId: payload.externalBusinessId,
      publicUrl: payload.publicUrl,
      business: {
        id: payload.business.id,
        slug: payload.business.slug,
        businessName: payload.business.businessName,
        category: payload.business.category,
        city: payload.business.city,
        countryCode: payload.business.countryCode,
        currency: payload.business.currency,
        status: payload.business.status,
      },
    };
    let origin = '';
    try {
      const candidate = (payload.targetOrigin || '').trim();
      if (candidate) {
        const parsed = new URL(candidate);
        if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
          origin = parsed.origin;
        }
      }
    } catch {
      origin = '';
    }
    if (!origin) return;
    try {
      if (window.opener && !window.opener.closed) {
        window.opener.postMessage(msg, origin);
      }
    } catch {}
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(msg, origin);
      }
    } catch {}
  };

  const addOptionGroup = (rawName: string, rawChoices: string) => {
    const name = rawName.trim().slice(0, 40);
    const choices = rawChoices
      .split(',')
      .map((c) => c.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 12);
    if (!name || choices.length === 0) return;
    setQuickProdForm((p) => {
      const rest = p.options.filter((g) => g.name.toLowerCase() !== name.toLowerCase());
      return { ...p, options: [...rest, { name, choices }] };
    });
    setQuickOptName('');
    setQuickOptChoices('');
  };

  const handleQueueQuickProduct = () => {
    const title = quickProdForm.title.trim();
    if (!title) {
      setSaveError('Renseignez le nom du produit ou service avant de l’ajouter.');
      return;
    }
    setSaveError(null);
    setDraftQuickProducts((prev) => [
      ...prev,
      {
        ...quickProdForm,
        tempId: `tmp_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title,
      },
    ]);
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
    setQuickOptName('');
    setQuickOptChoices('');
  };

  const handleMediaFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    const target = mediaTarget;
    e.target.value = '';
    if (!file || !target) return;
    setMediaUploading(true);
    setSaveError(null);
    try {
      const uploaded = await uploadMediaFile(file, 'storefronts', { commitMode: 'permanent' });
      if (target === 'logo') {
        setForm((p) => ({ ...p, logoUrl: uploaded.secureUrl }));
      } else if (target === 'cover') {
        setForm((p) => ({ ...p, coverImageUrl: uploaded.secureUrl }));
      } else {
        setQuickProdForm((p) => ({ ...p, imageUrl: uploaded.secureUrl, studioAssetId: '' }));
      }
      setMediaTarget(null);
    } catch (err) {
      setSaveError(toFrenchErrorMessage(err));
    } finally {
      setMediaUploading(false);
    }
  };

  const applyStudioAsset = (asset: StudioAssetOption) => {
    const url = asset.outputUrl || asset.url;
    if (mediaTarget === 'logo') {
      setForm((p) => ({ ...p, logoUrl: url }));
    } else if (mediaTarget === 'cover') {
      setForm((p) => ({ ...p, coverImageUrl: url }));
    } else if (mediaTarget === 'draftProduct') {
      setQuickProdForm((p) => ({
        ...p,
        imageUrl: url,
        studioAssetId: asset.id,
        title: p.title || asset.title,
      }));
    }
    setMediaTarget(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    if (form.businessName.trim().length < 2) {
      setSaveError('Le nom commercial doit contenir au moins 2 caractères.');
      return;
    }

    setSaving(true);
    setSaveError(null);
    try {
      const allPendingProducts = [
        ...draftQuickProducts,
        ...(quickProdForm.title.trim()
          ? [
              {
                ...quickProdForm,
                tempId: `inline_${Date.now()}`,
                title: quickProdForm.title.trim(),
              },
            ]
          : []),
      ];

      const res = await apiRequest<SubmittedStorefrontResult>(
        `/api/v1/bridge/storefront/intents/${encodeURIComponent(intentId)}/submit`,
        {
          method: 'POST',
          body: {
            id: form.id || undefined,
            externalBusinessId: form.externalBusinessId || undefined,
            geniisOrganizationId: form.geniisOrganizationId || undefined,
            businessName: form.businessName.trim(),
            category: form.category.trim() || 'Commerce général',
            tagline: form.tagline.trim(),
            description: form.description.trim(),
            countryCode: form.countryCode.trim().toUpperCase(),
            city: form.city.trim() || 'Cotonou',
            addressText: form.addressText.trim(),
            whatsappPhone: form.whatsappPhone.trim(),
            callPhone: form.callPhone.trim(),
            emailPublic: form.emailPublic.trim(),
            websiteUrl: form.websiteUrl.trim(),
            logoUrl: form.logoUrl.trim(),
            coverImageUrl: form.coverImageUrl.trim(),
            themeColor: form.themeColor,
            currency: form.currency.trim().toUpperCase() || 'XOF',
            status: form.status,
            deliveryMode: form.deliveryMode,
            deliveryFeeMinor: Math.max(0, Number(form.deliveryFeeMinor || 0) || 0),
            deliveryFreeThresholdMinor: form.deliveryFreeThresholdMinor.trim()
              ? Math.max(0, Number(form.deliveryFreeThresholdMinor || 0) || 0)
              : null,
            deliveryDelayLabel: form.deliveryDelayLabel.trim(),
            deliveryZonesText: form.deliveryZonesText.trim(),
            pickupAddressNote: form.pickupAddressNote.trim(),
            affiliateEnabled: form.affiliateEnabled,
            affiliateDefaultBps: Math.max(
              0,
              Math.min(5000, Math.round((Number(form.affiliatePercent) || 0) * 100))
            ),
            affiliatePayoutMode: form.affiliatePayoutMode,
            initialProducts:
              allPendingProducts.length > 0
                ? allPendingProducts.map((dp) => ({
                    itemType: dp.itemType,
                    title: dp.title,
                    description: dp.description,
                    priceMinor: Math.max(0, Number(dp.priceMinor || 0) || 0),
                    comparePriceMinor: dp.comparePriceMinor.trim()
                      ? Math.max(0, Number(dp.comparePriceMinor || 0) || 0)
                      : null,
                    imageUrl: dp.imageUrl,
                    studioAssetId: dp.studioAssetId || undefined,
                    options: dp.options,
                    deliveryNote: dp.deliveryNote,
                    isFeatured: dp.isFeatured,
                  }))
                : undefined,
          },
        }
      );

      setSubmittedResult(res);
      setDraftQuickProducts([]);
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
      emitGeniisStorefrontPostMessage({
        intentId,
        externalBusinessId: res.externalBusinessId,
        business: res.business,
        publicUrl: res.publicUrl,
        targetOrigin: res.postMessageOrigin,
      });
      void loadIntent();
    } catch (err) {
      setSaveError(toFrenchErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6">
        <BrandLogo size="md" animated subtitle="Vitrine Locale WhatsAds × Geniis" />
        <p className="mt-4 text-sm font-medium text-slate-600">
          Chargement du formulaire de création de vitrine…
        </p>
      </div>
    );
  }

  if (needsAuth) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col">
        <div className="bg-slate-900 text-white px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2">
          <span className="font-medium">
            Connectez-vous à votre compte WhatsAds pour créer et synchroniser votre vitrine avec Geniis.
          </span>
          <span className="text-emerald-300 font-semibold">Pont Vitrine Locale Geniis</span>
        </div>
        <div className="flex-1">
          <AuthPortal
            language={language}
            onLanguageChange={onLanguageChange}
            initialMode="login"
            initialRole="advertiser"
            onAuthenticated={(signedUser) => {
              onAuthenticated(signedUser);
              setNeedsAuth(false);
              void loadIntent();
            }}
            onBackPublic={onOpenDashboard}
          />
        </div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="w-full max-w-lg bg-white border border-slate-200 rounded-2xl p-6 space-y-4 shadow-sm">
          <BrandLogo size="sm" subtitle="Vitrine Locale Geniis × WhatsAds" />
          <div className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-sm flex items-start gap-3">
            <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Intention de vitrine inaccessible</p>
              <p className="text-xs mt-1">{error}</p>
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            {intentId && (
              <button
                type="button"
                onClick={() => {
                  setAuthToken(null);
                  setNeedsAuth(true);
                }}
                className="flex-1 h-10 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 cursor-pointer"
              >
                Changer de compte
              </button>
            )}
            <button
              type="button"
              onClick={onOpenDashboard}
              className="flex-1 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
            >
              Ouvrir WhatsAds
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!data) return null;

  const isExpired = data.intent.status === 'expired';
  const activeBusiness = submittedResult?.business || data.existingBusiness;
  const activePublicUrl =
    submittedResult?.publicUrl ||
    (activeBusiness ? `${window.location.origin}/vitrine/${encodeURIComponent(activeBusiness.slug)}` : null);
  const effectiveReturnUrl = submittedResult?.returnUrl || data.intent.returnUrl;

  const previewProducts = [
    ...draftQuickProducts.map((dp) => ({
      id: dp.tempId,
      itemType: dp.itemType,
      title: dp.title,
      description: dp.description,
      priceMinor: Number(dp.priceMinor || 0) || 0,
      comparePriceMinor: dp.comparePriceMinor.trim() ? Number(dp.comparePriceMinor || 0) || null : null,
      currency: form.currency,
      imageUrl: dp.imageUrl,
      options: dp.options,
      deliveryNote: dp.deliveryNote,
      isFeatured: dp.isFeatured,
      isDraft: true,
    })),
    ...(data.existingProducts || []).map((ep) => ({
      id: ep.id,
      itemType: ep.itemType,
      title: ep.title,
      description: ep.description,
      priceMinor: ep.priceMinor,
      comparePriceMinor: ep.comparePriceMinor,
      currency: ep.currency || form.currency,
      imageUrl: ep.imageUrl,
      options: ep.options || [],
      deliveryNote: ep.deliveryNote || '',
      isFeatured: ep.isFeatured,
      isDraft: false,
    })),
  ];

  const handleReturnToGeniis = () => {
    if (submittedResult) {
      emitGeniisStorefrontPostMessage({
        intentId,
        externalBusinessId: submittedResult.externalBusinessId,
        business: submittedResult.business,
        publicUrl: submittedResult.publicUrl,
        targetOrigin: submittedResult.postMessageOrigin,
      });
    }
    if (window.opener && !window.opener.closed) {
      window.close();
      return;
    }
    if (effectiveReturnUrl) {
      try {
        const parsed = new URL(effectiveReturnUrl, window.location.origin);
        if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
          window.location.href = parsed.toString();
          return;
        }
      } catch {
        // Fallback safely to dashboard below
      }
    }
    onOpenDashboard();
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 py-5 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <header className="bg-slate-900 text-white rounded-3xl px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <BrandLogo size="sm" />
            <div className="border-l border-slate-700 pl-3">
              <p className="text-[11px] uppercase tracking-wider font-bold text-emerald-300 flex items-center gap-1.5">
                <Store className="w-3.5 h-3.5" />
                Pont Geniis × Vitrine Locale WhatsAds
              </p>
              <h1 className="text-base sm:text-lg font-extrabold leading-tight">
                {form.id ? 'Mettre à jour votre vitrine commerciale' : 'Créer votre vitrine commerciale'}
              </h1>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <span className="px-3 py-1.5 rounded-xl bg-slate-800 border border-slate-700 font-semibold text-slate-200">
              {form.id ? 'Vitrine liée existante' : 'Nouvelle vitrine Geniis'}
            </span>
            {window.opener && !window.opener.closed && (
              <button
                type="button"
                onClick={() => window.close()}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold cursor-pointer inline-flex items-center gap-1.5"
              >
                <X className="w-3.5 h-3.5" /> Fermer
              </button>
            )}
          </div>
        </header>

        {isExpired && (
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Ce lien de préparation a expiré.</p>
              <p className="mt-0.5">
                Cliquez à nouveau sur « Créer votre vitrine commerciale » depuis votre espace Geniis pour générer une nouvelle session sécurisée.
              </p>
            </div>
          </div>
        )}

        {/* Confirmation Banner once created/updated */}
        {submittedResult && activePublicUrl && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-3xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start gap-3">
              <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <h2 className="text-lg font-extrabold text-emerald-950">
                  Vitrine enregistrée et synchronisée avec Geniis !
                </h2>
                <p className="text-sm text-emerald-900">
                  La vitrine <strong>{submittedResult.business.businessName}</strong> est prête sur WhatsAds et rattachée à votre compte Geniis. Vous pouvez maintenant la consulter ou la booster en un clic depuis votre onglet Vitrine sur Geniis.
                </p>
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <code className="text-xs font-mono font-bold bg-white border border-emerald-200 text-emerald-800 px-3 py-1.5 rounded-xl break-all">
                    {activePublicUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(activePublicUrl).catch(() => {});
                      setCopiedUrl(true);
                      setTimeout(() => setCopiedUrl(false), 2000);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-emerald-200 text-xs font-bold text-emerald-800 hover:bg-emerald-100 cursor-pointer"
                  >
                    {copiedUrl ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedUrl ? 'Copié' : 'Copier l’URL'}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={handleReturnToGeniis}
                className="px-4 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                Retourner sur Geniis
              </button>
              <a
                href={`/vitrine/${encodeURIComponent(submittedResult.business.slug)}`}
                target="_blank"
                rel="noreferrer"
                className="px-4 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold inline-flex items-center gap-2"
              >
                <ExternalLink className="w-4 h-4" />
                Voir la vitrine publique
              </a>
              <button
                type="button"
                onClick={onOpenDashboard}
                className="px-4 h-10 rounded-xl border border-emerald-300 bg-white hover:bg-emerald-100/60 text-emerald-900 text-xs font-bold cursor-pointer"
              >
                Ouvrir mon espace WhatsAds
              </button>
            </div>
          </div>
        )}

        {/* Mobile Form / Preview Toggle */}
        <div
          className="xl:hidden flex rounded-2xl bg-slate-200/80 p-1 gap-1"
          role="tablist"
          aria-label="Basculer entre formulaire et aperçu"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'form'}
            onClick={() => setMobilePane('form')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-extrabold cursor-pointer ${
              mobilePane === 'form' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Store className="w-3.5 h-3.5 text-emerald-600" />
            Formulaire vitrine
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mobilePane === 'preview'}
            onClick={() => setMobilePane('preview')}
            className={`flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 px-3 rounded-xl text-xs font-extrabold cursor-pointer ${
              mobilePane === 'preview' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            <Eye className="w-3.5 h-3.5 text-emerald-600" />
            Aperçu en direct
          </button>
        </div>

        {/* Main 2-Column Workspace */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
          {/* Left Form */}
          <form
            onSubmit={handleSubmit}
            className={`xl:col-span-6 bg-white border border-slate-200 rounded-3xl p-4 sm:p-6 space-y-4 ${
              mobilePane === 'preview' ? 'hidden xl:block' : ''
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-600" />
                  Informations commerciales &amp; Contact WhatsApp
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Champs préremplis depuis Geniis — complétez ou ajustez librement avant validation.
                </p>
              </div>
              {form.externalBusinessId && (
                <span className="text-[10px] font-mono font-bold bg-slate-100 text-slate-700 px-2.5 py-1 rounded-lg">
                  ID Geniis : {form.externalBusinessId}
                </span>
              )}
            </div>

            {saveError && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium">
                {saveError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-[11px] font-bold text-slate-700">
                <span>Nom du commerce / métier *</span>
                <input
                  required
                  placeholder="ex. Chez Kofi Traiteur"
                  value={form.businessName}
                  onChange={(e) => setForm((p) => ({ ...p, businessName: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal"
                />
              </label>

              <label className="space-y-1 text-[11px] font-bold text-slate-700">
                <span>Catégorie *</span>
                <input
                  list="bridge-store-categories"
                  placeholder="ex. Restaurant, Plombier, Mode..."
                  value={form.category}
                  onChange={(e) => setForm((p) => ({ ...p, category: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal"
                />
                <datalist id="bridge-store-categories">
                  {CATEGORY_SUGGESTIONS.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </label>

              <label className="space-y-1 text-[11px] font-bold text-slate-700">
                <span>Pays</span>
                <select
                  value={form.countryCode}
                  onChange={(e) => setForm((p) => ({ ...p, countryCode: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal"
                >
                  {COUNTRY_OPTIONS.map((c) => (
                    <option key={c.code} value={c.code}>
                      {c.label}
                    </option>
                  ))}
                  {!COUNTRY_OPTIONS.some((c) => c.code === form.countryCode) && (
                    <option value={form.countryCode}>{form.countryCode}</option>
                  )}
                </select>
              </label>

              <label className="space-y-1 text-[11px] font-bold text-slate-700">
                <span>Ville / Quartier principal</span>
                <input
                  placeholder="ex. Cotonou, Abidjan..."
                  value={form.city}
                  onChange={(e) => setForm((p) => ({ ...p, city: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal"
                />
              </label>

              <label className="space-y-1 text-[11px] font-bold text-slate-700">
                <span>Numéro WhatsApp * (commandes &amp; devis)</span>
                <input
                  placeholder="+2290197000000"
                  value={form.whatsappPhone}
                  onChange={(e) => setForm((p) => ({ ...p, whatsappPhone: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal"
                />
              </label>

              <label className="space-y-1 text-[11px] font-bold text-slate-700">
                <span>Téléphone d’appel</span>
                <input
                  placeholder="+2290197000000"
                  value={form.callPhone}
                  onChange={(e) => setForm((p) => ({ ...p, callPhone: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal"
                />
              </label>

              <label className="space-y-1 text-[11px] font-bold text-slate-700">
                <span>Devise catalogue</span>
                <select
                  value={form.currency}
                  onChange={(e) => setForm((p) => ({ ...p, currency: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal"
                >
                  {CURRENCY_OPTIONS.map((cur) => (
                    <option key={cur} value={cur}>
                      {cur}
                    </option>
                  ))}
                </select>
              </label>

              <label className="space-y-1 text-[11px] font-bold text-slate-700">
                <span>Statut de publication</span>
                <select
                  value={form.status}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, status: e.target.value as 'draft' | 'published' | 'paused' }))
                  }
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal"
                >
                  <option value="published">Publiée (visible + indexée SEO)</option>
                  <option value="draft">Brouillon</option>
                  <option value="paused">En pause</option>
                </select>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1 text-[11px] font-bold text-slate-700">
                <span>Adresse physique (optionnel)</span>
                <input
                  placeholder="ex. Haie Vive, Rue 12, Cotonou"
                  value={form.addressText}
                  onChange={(e) => setForm((p) => ({ ...p, addressText: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-normal"
                />
              </label>
              <label className="space-y-1 text-[11px] font-bold text-slate-700">
                <span>Site web ou page existante (optionnel)</span>
                <input
                  placeholder="https://..."
                  value={form.websiteUrl}
                  onChange={(e) => setForm((p) => ({ ...p, websiteUrl: e.target.value }))}
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-normal"
                />
              </label>
            </div>

            <label className="block space-y-1 text-[11px] font-bold text-slate-700">
              <span>Accroche commerciale courte</span>
              <input
                placeholder="ex. Livraison express 30 min · Devis gratuit sur WhatsApp"
                value={form.tagline}
                onChange={(e) => setForm((p) => ({ ...p, tagline: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal"
              />
            </label>

            <label className="block space-y-1 text-[11px] font-bold text-slate-700">
              <span>Description complète de l’activité</span>
              <textarea
                rows={3}
                placeholder="Présentez vos spécialités, horaires, garanties et zones d’intervention..."
                value={form.description}
                onChange={(e) => setForm((p) => ({ ...p, description: e.target.value }))}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-sm font-normal"
              />
            </label>

            {/* Logo & Cover Media */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-700">Logo boutique</label>
                <div className="flex gap-1.5">
                  <input
                    placeholder="URL logo ou cliquez Média"
                    value={form.logoUrl}
                    onChange={(e) => setForm((p) => ({ ...p, logoUrl: e.target.value }))}
                    className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setMediaTarget('logo')}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shrink-0 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" /> Média
                  </button>
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="block text-[11px] font-bold text-slate-700">Bannière vitrine</label>
                <div className="flex gap-1.5">
                  <input
                    placeholder="URL bannière ou cliquez Média"
                    value={form.coverImageUrl}
                    onChange={(e) => setForm((p) => ({ ...p, coverImageUrl: e.target.value }))}
                    className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => setMediaTarget('cover')}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shrink-0 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" /> Média
                  </button>
                </div>
              </div>
            </div>

            {/* Delivery & Pickup Section */}
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-emerald-950 flex items-center gap-1.5">
                  <Truck className="w-4 h-4 text-emerald-600" />
                  Livraison &amp; Retrait sur place
                </span>
                <span className="text-[10px] text-emerald-800">Calculé dans le mini-panier WhatsApp</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <label className="space-y-1 text-[11px] font-semibold text-slate-700">
                  <span>Mode proposé</span>
                  <select
                    value={form.deliveryMode}
                    onChange={(e) => setForm((p) => ({ ...p, deliveryMode: e.target.value as DeliveryMode }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold"
                  >
                    <option value="both">Livraison + Retrait en boutique</option>
                    <option value="local_delivery">Livraison locale uniquement</option>
                    <option value="pickup">Retrait sur place uniquement</option>
                    <option value="national_shipping">Livraison locale + Expédition</option>
                    <option value="digital_service">Service / Digital / Sur rendez-vous</option>
                  </select>
                </label>
                <label className="space-y-1 text-[11px] font-semibold text-slate-700">
                  <span>Délai estimé</span>
                  <input
                    placeholder="ex. 30–60 min ou Sous 24h"
                    value={form.deliveryDelayLabel}
                    onChange={(e) => setForm((p) => ({ ...p, deliveryDelayLabel: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  />
                </label>
                {form.deliveryMode !== 'pickup' && form.deliveryMode !== 'digital_service' && (
                  <>
                    <label className="space-y-1 text-[11px] font-semibold text-slate-700">
                      <span>Frais de livraison ({form.currency})</span>
                      <input
                        type="number"
                        min={0}
                        value={form.deliveryFeeMinor}
                        onChange={(e) => setForm((p) => ({ ...p, deliveryFeeMinor: e.target.value }))}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono"
                      />
                    </label>
                    <label className="space-y-1 text-[11px] font-semibold text-slate-700">
                      <span>Livraison offerte dès ({form.currency})</span>
                      <input
                        type="number"
                        min={0}
                        placeholder="ex. 15000"
                        value={form.deliveryFreeThresholdMinor}
                        onChange={(e) =>
                          setForm((p) => ({ ...p, deliveryFreeThresholdMinor: e.target.value }))
                        }
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono"
                      />
                    </label>
                    <input
                      placeholder="Zones desservies (ex. Cotonou, Calavi)"
                      value={form.deliveryZonesText}
                      onChange={(e) => setForm((p) => ({ ...p, deliveryZonesText: e.target.value }))}
                      className="sm:col-span-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                  </>
                )}
                {form.deliveryMode !== 'local_delivery' && form.deliveryMode !== 'digital_service' && (
                  <input
                    placeholder="Note retrait boutique (ex. Retrait gratuit Haie Vive 9h–20h)"
                    value={form.pickupAddressNote}
                    onChange={(e) => setForm((p) => ({ ...p, pickupAddressNote: e.target.value }))}
                    className="sm:col-span-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  />
                )}
              </div>
            </div>

            {/* Quick Products / Services Section */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowQuickProductBuilder((v) => !v)}
                  className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5 cursor-pointer"
                >
                  <ShoppingBag className="w-4 h-4 text-emerald-600" />
                  Ajouter des produits / services phares
                  {draftQuickProducts.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                      {draftQuickProducts.length}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setShowQuickProductBuilder((v) => !v)}
                  className="text-[11px] font-bold text-emerald-700 cursor-pointer"
                >
                  {showQuickProductBuilder ? 'Réduire' : 'Déplier'}
                </button>
              </div>

              {data.existingProducts.length > 0 && (
                <div className="rounded-xl bg-white border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
                  <strong>{data.existingProducts.length} article(s)</strong> déjà publiés sur cette vitrine
                  (ex. {data.existingProducts.slice(0, 2).map((ep) => ep.title).join(', ')}).
                </div>
              )}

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
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    >
                      <option value="product">Produit</option>
                      <option value="service">Service</option>
                      <option value="offer">Offre promo</option>
                    </select>
                    <input
                      placeholder="Nom du produit / service"
                      value={quickProdForm.title}
                      onChange={(e) => setQuickProdForm((p) => ({ ...p, title: e.target.value }))}
                      className="sm:col-span-2 rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                  </div>

                  <input
                    placeholder="Courte description de l’offre"
                    value={quickProdForm.description}
                    onChange={(e) => setQuickProdForm((p) => ({ ...p, description: e.target.value }))}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                  />

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <input
                      type="number"
                      min={0}
                      placeholder={`Prix (${form.currency})`}
                      value={quickProdForm.priceMinor}
                      onChange={(e) => setQuickProdForm((p) => ({ ...p, priceMinor: e.target.value }))}
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                    <input
                      type="number"
                      min={0}
                      placeholder="Ancien prix barré"
                      value={quickProdForm.comparePriceMinor}
                      onChange={(e) =>
                        setQuickProdForm((p) => ({ ...p, comparePriceMinor: e.target.value }))
                      }
                      className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs"
                    />
                    <div className="flex gap-1.5">
                      <input
                        placeholder="Image URL"
                        value={quickProdForm.imageUrl}
                        onChange={(e) => setQuickProdForm((p) => ({ ...p, imageUrl: e.target.value }))}
                        className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => setMediaTarget('draftProduct')}
                        className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl bg-slate-900 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                      >
                        <ImageIcon className="w-3 h-3" /> Média
                      </button>
                    </div>
                  </div>

                  {/* Quick options */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                    <input
                      placeholder="Variante (ex. Taille)"
                      value={quickOptName}
                      onChange={(e) => setQuickOptName(e.target.value)}
                      className="sm:col-span-4 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                    />
                    <input
                      placeholder="Choix (ex. S, M, L)"
                      value={quickOptChoices}
                      onChange={(e) => setQuickOptChoices(e.target.value)}
                      className="sm:col-span-6 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px]"
                    />
                    <button
                      type="button"
                      onClick={() => addOptionGroup(quickOptName, quickOptChoices)}
                      className="sm:col-span-2 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-[11px] font-bold cursor-pointer"
                    >
                      + Option
                    </button>
                  </div>

                  {quickProdForm.options.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {quickProdForm.options.map((grp) => (
                        <span
                          key={grp.name}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-[10px] font-semibold text-emerald-800"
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
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={quickProdForm.isFeatured}
                        onChange={(e) =>
                          setQuickProdForm((p) => ({ ...p, isFeatured: e.target.checked }))
                        }
                      />
                      En avant ★
                    </label>
                    <button
                      type="button"
                      onClick={handleQueueQuickProduct}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" /> Ajouter l’article à la liste
                    </button>
                  </div>

                  {draftQuickProducts.length > 0 && (
                    <div className="space-y-1.5 pt-1">
                      {draftQuickProducts.map((dp) => (
                        <div
                          key={dp.tempId}
                          className="flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-white px-3 py-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 truncate">
                              {dp.isFeatured ? '★ ' : ''}
                              {dp.title}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {Number(dp.priceMinor || 0) > 0
                                ? `${Number(dp.priceMinor).toLocaleString('fr-FR')} ${form.currency}`
                                : 'Sur devis'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setDraftQuickProducts((prev) =>
                                prev.filter((item) => item.tempId !== dp.tempId)
                              )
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

            {/* Theme Color + Submit */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700">
                Couleur de marque
                <input
                  type="color"
                  value={form.themeColor}
                  onChange={(e) => setForm((p) => ({ ...p, themeColor: e.target.value }))}
                  className="h-8 w-11 rounded cursor-pointer border-0"
                />
              </label>

              <button
                type="submit"
                disabled={saving || isExpired}
                className="inline-flex items-center justify-center gap-2 px-5 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-extrabold cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4" />
                {saving
                  ? 'Enregistrement & synchronisation…'
                  : form.id
                  ? 'Mettre à jour & synchroniser avec Geniis'
                  : 'Créer la vitrine & synchroniser avec Geniis'}
              </button>
            </div>
          </form>

          {/* Right Live Preview */}
          <div
            className={`xl:col-span-6 xl:sticky xl:top-4 min-w-0 ${
              mobilePane === 'form' ? 'hidden xl:block' : ''
            }`}
          >
            <LocalStorefrontLivePreview
              key={form.id || intentId}
              business={{
                slug: activeBusiness?.slug,
                businessName: form.businessName,
                category: form.category,
                tagline: form.tagline,
                description: form.description,
                countryCode: form.countryCode,
                city: form.city,
                addressText: form.addressText,
                whatsappPhone: form.whatsappPhone,
                callPhone: form.callPhone,
                logoUrl: form.logoUrl,
                coverImageUrl: form.coverImageUrl,
                themeColor: form.themeColor,
                currency: form.currency,
                status: form.status,
                deliveryMode: form.deliveryMode,
                deliveryFeeMinor: form.deliveryFeeMinor,
                deliveryFreeThresholdMinor: form.deliveryFreeThresholdMinor,
                deliveryDelayLabel: form.deliveryDelayLabel,
                deliveryZonesText: form.deliveryZonesText,
                pickupAddressNote: form.pickupAddressNote,
              }}
              products={previewProducts}
              draftProduct={
                quickProdForm.title.trim() || quickProdForm.priceMinor.trim() || quickProdForm.imageUrl.trim()
                  ? quickProdForm
                  : undefined
              }
            />
            <button
              type="button"
              onClick={() => setMobilePane('form')}
              className="xl:hidden mt-3 w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl border border-slate-300 bg-white text-xs font-bold text-slate-800 cursor-pointer"
            >
              Revenir au formulaire
            </button>
          </div>
        </div>
      </div>

      {/* Hidden File Uploader + Media Picker Modal */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={handleMediaFileSelected}
      />

      {mediaTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-3xl bg-white border border-slate-200 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900">
                Choisir un visuel ({mediaTarget === 'logo' ? 'Logo' : mediaTarget === 'cover' ? 'Bannière' : 'Produit'})
              </h3>
              <button
                type="button"
                onClick={() => setMediaTarget(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <button
              type="button"
              disabled={mediaUploading}
              onClick={() => fileInputRef.current?.click()}
              className="w-full h-12 rounded-2xl border-2 border-dashed border-emerald-400 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              {mediaUploading ? 'Compression & téléversement…' : 'Téléverser depuis mon appareil'}
            </button>

            {data.studioAssets.length > 0 && (
              <div className="space-y-2">
                <p className="text-[11px] font-bold text-slate-600 flex items-center gap-1.5">
                  <Wand2 className="w-3.5 h-3.5 text-emerald-600" />
                  Ou sélectionner un visuel Studio Créa
                </p>
                <div className="grid grid-cols-3 gap-2 max-h-60 overflow-y-auto">
                  {data.studioAssets.map((asset) => {
                    const src = asset.outputUrl || asset.url;
                    return (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => applyStudioAsset(asset)}
                        className="rounded-xl border border-slate-200 overflow-hidden hover:border-emerald-500 text-left cursor-pointer"
                      >
                        <img src={src} alt={asset.title} className="w-full h-20 object-cover" />
                        <div className="px-2 py-1 text-[10px] font-semibold text-slate-700 truncate">
                          {asset.title}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
