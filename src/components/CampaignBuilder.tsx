import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Sparkles, Rocket, Save, AlertCircle, CheckCircle2, ShieldCheck, Users, Upload, Clock, X, CreditCard, Zap, Layers, ShoppingBag, Repeat, Calculator, ChevronDown, ChevronUp, Landmark, Smartphone, Wallet, Video, Plus, Music2, Wand2, FolderOpen, Image as ImageIcon } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatMoney, formatSmartMoney, getCurrencyMinimumThresholds, getDefaultCurrencyForCountry } from '../lib/formatters.ts';
import { uploadMediaFile } from '../lib/mediaUpload.ts';
import { commitVaultUrlForCampaign, isVaultUrl, stageMediaInLocalVault } from '../lib/draftMediaVault.ts';
import { ConfirmModal, type ConfirmModalState } from './ConfirmModal.tsx';
import { GeoCountryMultiSelector, GeoMultiCountryBar } from './GeoCountryMultiSelector.tsx';
import { LanguageMultiSelector, LanguageChipsBar } from './LanguageMultiSelector.tsx';
import { GlobalPaymentModal } from './GlobalPaymentModal.tsx';
import { LiveAdPreview } from './LiveAdPreview.tsx';
import { TargetingBuilder } from './TargetingBuilder.tsx';
import { LandingPageIntelCard } from './LandingPageIntelCard.tsx';
import { ExpressProductEditor } from './ExpressProductEditor.tsx';
import {
  StudioProtectedAudio,
  StudioProtectedImage,
  StudioProtectedVideo,
} from './ai-studio/StudioProtectedMedia.tsx';
import type {
  AdFormat,
  AdvertiserPaymentMethod,
  AiStudioCampaignContext,
  AiStudioCampaignReturnPayload,
  BillingModel,
  CampaignMode,
  CampaignObjective,
  ChannelStatusSummary,
  ChannelType,
  CreativeData,
  ForecastResult,
  TargetingGroup,
  YouTubeAdminPricingConfig,
  YouTubePackId,
  YouTubeProtectionRulesConfig,
} from '../types/whatsads.ts';

interface CampaignBuilderProps {
  defaultCountry?: string;
  userRole?: string;
  highlightRemaining?: boolean;
  editingDraftCampaignId?: string | null;
  onClearEditingDraft?: () => void;
  onCampaignCreated: () => void;
  onOpenAiStudio?: (context: AiStudioCampaignContext) => void;
  onOpenWebCampaignStudio?: (prefill: { url?: string; name?: string }) => void;
  pendingStudioReturn?: AiStudioCampaignReturnPayload | null;
  onConsumedStudioReturn?: () => void;
  initialStorefrontPrefill?: { url?: string; name?: string; imageUrl?: string; clientId?: string; sourceLabel?: string; isLocalBusiness?: boolean; nonce?: number } | null;
  onConsumedStorefrontPrefill?: () => void;
}

const EXPRESS_STEPS = ['1. Objectif & Canal', '2. Annonce & Aperçu', '3. Zone & Budget', '4. Prévisions & Lancement'];
const ADVANCED_STEPS = [
  '1. Objectif',
  '2. Type & Mode',
  '3. Entreprise / Client',
  '4. Texte de l’annonce',
  '5. Images & Vidéos',
  '6. Format & Canal',
  '7. Choix du public',
  '8. Éditeurs adaptés',
  '9. Budget & Paiement',
  '10. Calendrier',
  '11. Aperçu en direct',
  '12. Prévisions de résultats',
  '13. Calcul de rentabilité',
  '14. Vérification finale',
  '15. Paiement & Lancement',
];

export function CampaignBuilder({
  defaultCountry = 'BJ',
  userRole,
  highlightRemaining,
  editingDraftCampaignId,
  onClearEditingDraft,
  onCampaignCreated,
  onOpenAiStudio,
  onOpenWebCampaignStudio,
  pendingStudioReturn,
  onConsumedStudioReturn,
  initialStorefrontPrefill,
  onConsumedStorefrontPrefill,
}: CampaignBuilderProps) {
  const [channelScope, setChannelScope] = useState<'social' | 'multichannel'>('social');
  const isAdminUser = Boolean(
    userRole && (userRole.includes('admin') || ['moderator', 'compliance_officer'].includes(userRole))
  );
  const [mode, setMode] = useState<CampaignMode>('express');
  const [step, setStep] = useState(1);
  const [draftId] = useState('draft_active');
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);
  const [showPaymentModal, setShowPaymentModal] = useState(false);
  const [walletBalance, setWalletBalance] = useState<{ available_minor: number; currency: string } | null>(null);

  const [title, setTitle] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientId, setClientId] = useState('');
  const [agencyClients, setAgencyClients] = useState<
    Array<{
      id: string;
      name: string;
      company_name?: string | null;
      country_code?: string;
      currency?: string;
      billing_mode?: string;
      budget_cap_minor?: number;
      custom_fee_bps?: number | null;
      default_fee_bps?: number;
    }>
  >([]);
  const [resolvedPricing, setResolvedPricing] = useState<{
    matched: boolean;
    minRateMinor: number;
    recommendedRateMinor?: number;
    maxRateMinor: number;
    isAgencyRate: boolean;
    agencyPriceMinor: number | null;
    effectiveRecommendedMinor: number;
    taxRatePercent: number;
    currency: string;
    targetMarketCurrency?: string;
    fxConverted?: boolean;
    fxSummaryText?: string;
  } | null>(null);
  const [objective, setObjective] = useState<CampaignObjective>('traffic');
  const [channelType, setChannelType] = useState<ChannelType>('whatsapp_status');
  const [billingModel, setBillingModel] = useState<BillingModel>('CPC');
  const [countryCode, setCountryCode] = useState(defaultCountry);
  const [targetCountries, setTargetCountries] = useState<string[]>([defaultCountry]);
  const [countryExplorerOpen, setCountryExplorerOpen] = useState(false);
  const [creativeLanguageExplorerOpen, setCreativeLanguageExplorerOpen] = useState(false);
  const [currency, setCurrency] = useState(() => getDefaultCurrencyForCountry(defaultCountry));
  const [budgetTotalMinor, setBudgetTotalMinor] = useState(25000);
  const [unitPriceMinor, setUnitPriceMinor] = useState(50);
  const unitPriceManuallyEditedRef = useRef(false);
  const pendingModelRateSyncRef = useRef<string | null>(null);
  const [budgetAutoAdjustedHint, setBudgetAutoAdjustedHint] = useState<string | null>(null);
  const [durationDays, setDurationDays] = useState(3);
  const [skipPayment, setSkipPayment] = useState(false);
  const [isLocalBusiness, setIsLocalBusiness] = useState(false);
  const [isLiveCampaign, setIsLiveCampaign] = useState(false);
  const [isFlashBrief, setIsFlashBrief] = useState(false);
  const [liveQuotaLimit, setLiveQuotaLimit] = useState(50);
  const [worthSchedulePreset, setWorthSchedulePreset] = useState<'standard_6h_18h_24h' | 'express_2h_12h_24h' | 'high_assurance'>('standard_6h_18h_24h');
  const [maxBillableViewsCap, setMaxBillableViewsCap] = useState<string>('');

  // YouTube Power-Boost Admin Config + Advertiser/Admin Pack & Target Quantities
  const [ytConfig, setYtConfig] = useState<YouTubeAdminPricingConfig>({
    baseCurrency: 'XOF',
    pricePer1000ViewsMinor: 5000,
    subscriberPriceMinor: 150,
    likePriceMinor: 35,
    commentPriceMinor: 75,
    defaultViewQuantities: [1000, 1200, 1500, 2500, 5000, 10000],
    defaultSubQuantities: [25, 50, 100, 250, 500],
    defaultLikeQuantities: [50, 100, 250, 500, 1000],
    defaultCommentQuantities: [10, 25, 50, 100, 250],
    packs: [
      {
        id: 'views_only',
        label: 'Pack Visibilité Vues Vidéo (≥ 30s)',
        badge: 'Vues P3',
        description: 'Vues YouTube ≥ 30s calculées au prorata exact du tarif pour 1 000 vues.',
        defaultActionType: 'views_30s',
        defaultViews: 1000,
        defaultSubscribers: 0,
        defaultLikes: 0,
        defaultComments: 0,
      },
      {
        id: 'views_likes',
        label: 'Pack Boost Engagement (Vues + Likes)',
        badge: 'Vues + Likes',
        description: 'Vues YouTube certifiées ≥ 30s + Likes authentiques.',
        defaultActionType: 'like',
        defaultViews: 1200,
        defaultSubscribers: 0,
        defaultLikes: 100,
        defaultComments: 0,
      },
      {
        id: 'subscribers_30d',
        label: 'Pack Abonnés Certifiés (Verrou 30j)',
        badge: 'Abonnés 30j',
        description: 'Abonnés maintenus 30 jours avec anti-triche & récupération des gains.',
        defaultActionType: 'subscribe',
        defaultViews: 1000,
        defaultSubscribers: 50,
        defaultLikes: 50,
        defaultComments: 0,
      },
      {
        id: 'full_growth',
        label: 'Pack Croissance Complète Power-Boost',
        badge: 'Tout-en-un',
        description: 'Vues YouTube ≥ 30s + Abonnés 30j + Likes + Commentaires qualifiés.',
        defaultActionType: 'watch_and_sub',
        defaultViews: 1500,
        defaultSubscribers: 100,
        defaultLikes: 250,
        defaultComments: 25,
      },
      {
        id: 'custom',
        label: 'Pack Sur-Mesure (Quantités libres)',
        badge: 'Sur-mesure',
        description: 'Saisissez librement vos quantités exactes avec calcul au prorata.',
        defaultActionType: 'watch_and_sub',
        defaultViews: 1200,
        defaultSubscribers: 25,
        defaultLikes: 100,
        defaultComments: 10,
      },
    ],
  });
  const [ytPack, setYtPack] = useState<YouTubePackId>('full_growth');
  const [ytTargetViews, setYtTargetViews] = useState<number>(1500);
  const [ytTargetSubscribers, setYtTargetSubscribers] = useState<number>(100);
  const [ytTargetLikes, setYtTargetLikes] = useState<number>(250);
  const [ytTargetComments, setYtTargetComments] = useState<number>(25);
  const [ytAutoSyncBudget, setYtAutoSyncBudget] = useState<boolean>(true);
  const [ytProtectionRules, setYtProtectionRules] = useState<YouTubeProtectionRulesConfig>({
    minWatchSeconds: 30,
    retentionDays: 30,
    unsubscribePenaltyPts: 15,
    autoVerifyApi: true,
  });
  const [ytServerSynced, setYtServerSynced] = useState(false);
  const [ytDraftHasCustomGoals, setYtDraftHasCustomGoals] = useState(false);
  const [channelStatus, setChannelStatus] = useState<ChannelStatusSummary | null>(null);

  // A/B Testing (2-3 variants + 80% auto-allocation)
  const [abEnabled, setAbEnabled] = useState(false);
  const [abAutoAllocate, setAbAutoAllocate] = useState(true);
  const [abVariants, setAbVariants] = useState<
    Array<{ variantLabel: string; headline: string; bodyText: string; ctaText: string; mediaUrl: string }>
  >([
    { variantLabel: 'B', headline: '', bodyText: '', ctaText: 'Profiter de l’offre', mediaUrl: '' },
  ]);

  // Ethical Retargeting (no PII)
  const [retargetingAudiences, setRetargetingAudiences] = useState<
    Array<{ campaignId: string; campaignTitle: string; channelType: string; countryCode: string; engagedAudienceSize: number }>
  >([]);
  const [retargetSourceCampaignId, setRetargetSourceCampaignId] = useState('');

  // Optional eCommerce / WhatsApp Catalog Connector (CAPI)
  const [ecomPlatform, setEcomPlatform] = useState<'none' | 'whatsapp_catalog' | 'shopify' | 'woocommerce'>('none');
  const [ecomStoreUrl, setEcomStoreUrl] = useState('');
  const [ecomProductRef, setEcomProductRef] = useState('');

  const [creative, setCreative] = useState<CreativeData>({
    headline: '',
    bodyText: '',
    description: '',
    ctaText: 'Commander maintenant',
    destinationUrl: '',
    brandName: 'Ma Boutique',
    logoUrl: '',
    mediaUrl: '',
    mediaType: 'image',
    format: 'story_status',
    language: 'fr',
    tiktokBriefMode: 'ready_video',
    tiktokUgcFormat: 'face_cam',
    tiktokUgcDurationSec: 20,
    tiktokUgcLanguage: 'Français',
    tiktokUgcConditions: '',
    tiktokUgcRequirePreApproval: false,
    tiktokUgcSourceAssets: [],
    tiktokWhatsappBridge: true,
    tiktokEnableCommentCode: true,
  });

  const [targeting, setTargeting] = useState<TargetingGroup>({
    id: 'root',
    logic: 'AND',
    conditions: [],
  });

  const [cloudflareStatus, setCloudflareStatus] = useState<{ configured: boolean; bucketName: string | null } | null>(null);
  const [paymentMethods, setPaymentMethods] = useState<AdvertiserPaymentMethod[]>([]);
  const [selectedPaymentMethodId, setSelectedPaymentMethodId] = useState<string>('');
  const [paymentDropdownOpen, setPaymentDropdownOpen] = useState(false);
  const [aiResult, setAiResult] = useState<{
    cached: boolean;
    quotaRemaining: number;
    suggestions: {
      variants: Array<{ headline: string; bodyText: string; ctaText: string }>;
      ctaSuggestions: string[];
      complianceWarnings: string[];
      summaryNote: string;
    };
  } | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  const [forecast, setForecast] = useState<ForecastResult | null>(null);
  const [matchedPublishers, setMatchedPublishers] = useState<
    Array<{
      publisherId: string;
      publicName: string;
      city: string | null;
      trustScore: number;
      matchScore: number;
      matchReasons: string[];
      declaredAudienceSize: number;
    }>
  >([]);
  const [selectedPublisherIds, setSelectedPublisherIds] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [mediaUploading, setMediaUploading] = useState(false);
  const mediaFileInputRef = useRef<HTMLInputElement | null>(null);
  const expressMediaFileInputRef = useRef<HTMLInputElement | null>(null);
  const consumedStorefrontNonceRef = useRef<number | null>(null);
  const [mediaPickerTarget, setMediaPickerTarget] = useState<'ad' | 'express_main' | 'express_gallery'>('ad');
  const [openSections, setOpenSections] = useState({
    config: true,
    creative: true,
    budget: true,
    forecast: true,
    payment: true,
  });
  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };
  const [showMediaChoiceModal, setShowMediaChoiceModal] = useState(false);
  const [showStudioLibraryModal, setShowStudioLibraryModal] = useState(false);
  const [studioLibraryLoading, setStudioLibraryLoading] = useState(false);
  const [studioLibraryTargetVariantIdx, setStudioLibraryTargetVariantIdx] = useState<number | null>(null);
  const [studioLibraryAssets, setStudioLibraryAssets] = useState<
    Array<{
      id: string;
      assetKind: 'image' | 'video' | 'audio';
      title: string;
      mode: string;
      aspectRatio: string;
      width?: number | null;
      height?: number | null;
      durationSec?: number | null;
      sizeBytes?: number;
      previewUrl?: string;
      thumbnailPreviewDataUrl?: string | null;
      storagePurged?: boolean;
      hideTextOverlay?: boolean;
      unlockedUrl: string | null;
      createdAt: string;
    }>
  >([]);
  const [studioOfficialTracks, setStudioOfficialTracks] = useState<
    Array<{ id: string; title: string; mood: string; durationSec: number; audioUrl: string }>
  >([]);
  const consumedStudioNonceRef = useRef<number>(0);
  const [targetingAnalysis, setTargetingAnalysis] = useState<{
    valid: boolean;
    errors: string[];
    warnings: string[];
    naturalLanguageSummary: string;
    estimatedAudience: number;
    matchedPublishersCount: number;
  } | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmModalState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const loadWallet = () => {
    apiRequest<{ wallet?: { available_minor: number; currency: string } }>('/api/v1/finance/wallet')
      .then((res) => {
        if (res.wallet) {
          setWalletBalance({
            available_minor: Number(res.wallet.available_minor || 0),
            currency: res.wallet.currency || currency,
          });
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadWallet();
  }, [currency]);

  useEffect(() => {
    apiRequest<{ configured: boolean; bucketName: string | null }>('/api/v1/campaigns/media/cloudflare-status')
      .then(setCloudflareStatus)
      .catch(() => {});
    apiRequest<{
      audiences: Array<{
        campaignId: string;
        campaignTitle: string;
        channelType: string;
        countryCode: string;
        engagedAudienceSize: number;
      }>;
    }>('/api/v1/campaigns/retargeting-audiences')
      .then((res) => setRetargetingAudiences(res.audiences || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    apiRequest<{ paymentMethods?: AdvertiserPaymentMethod[]; methods?: AdvertiserPaymentMethod[] }>(
      `/api/v1/finance/payment-methods?countryCode=${encodeURIComponent(defaultCountry)}&currency=${encodeURIComponent(currency)}`
    )
      .then((res) => {
        const list = res.paymentMethods || res.methods || [];
        setPaymentMethods(list);
        if (list.length > 0) {
          setSelectedPaymentMethodId((prev) => (prev && list.some((m) => m.id === prev) ? prev : list[0].id));
        } else {
          setSelectedPaymentMethodId('');
        }
      })
      .catch(() => {});
  }, [defaultCountry, currency]);

  useEffect(() => {
    apiRequest<ChannelStatusSummary>('/api/v1/reference/channel-status')
      .then(setChannelStatus)
      .catch(() => {});
  }, []);

  useEffect(() => {
    apiRequest<{
      youtubeConfig: YouTubeAdminPricingConfig;
      protectionRules?: YouTubeProtectionRulesConfig;
    }>(`/api/v1/reference/youtube-config?currency=${encodeURIComponent(currency)}`)
      .then((res) => {
        if (res.youtubeConfig) {
          setYtConfig(res.youtubeConfig);
          if (!ytServerSynced && !ytDraftHasCustomGoals) {
            const packDef =
              res.youtubeConfig.packs.find((p) => p.id === ytPack) || res.youtubeConfig.packs[0];
            if (packDef) {
              setYtTargetViews(packDef.defaultViews);
              setYtTargetSubscribers(packDef.defaultSubscribers);
              setYtTargetLikes(packDef.defaultLikes);
              setYtTargetComments(packDef.defaultComments);
            }
            setYtServerSynced(true);
          }
        }
        if (res.protectionRules) {
          setYtProtectionRules(res.protectionRules);
        }
      })
      .catch(() => {});
  }, [currency, ytPack, ytServerSynced, ytDraftHasCustomGoals]);

  // Compute YouTube Prorata breakdown and auto-sync budget & creative metadata
  const ytViewsCostMinor = Math.round((Math.max(0, ytTargetViews) / 1000) * ytConfig.pricePer1000ViewsMinor);
  const ytSubsCostMinor = Math.round(Math.max(0, ytTargetSubscribers) * ytConfig.subscriberPriceMinor);
  const ytLikesCostMinor = Math.round(Math.max(0, ytTargetLikes) * ytConfig.likePriceMinor);
  const ytCommentsCostMinor = Math.round(Math.max(0, ytTargetComments) * ytConfig.commentPriceMinor);
  const ytComputedTotalMinor = ytViewsCostMinor + ytSubsCostMinor + ytLikesCostMinor + ytCommentsCostMinor;
  const activeYtPackMeta = ytConfig.packs.find((p) => p.id === ytPack) || ytConfig.packs[0];

  useEffect(() => {
    if (channelType !== 'youtube') return;
    setCreative((prev) => ({
      ...prev,
      youtubePack: ytPack,
      youtubePackLabel: activeYtPackMeta?.label || 'Pack YouTube Power-Boost',
      youtubeTargetViews: ytTargetViews,
      youtubeTargetSubscribers: ytTargetSubscribers,
      youtubeTargetLikes: ytTargetLikes,
      youtubeTargetComments: ytTargetComments,
    }));
    if (ytAutoSyncBudget && !(isAdminUser && skipPayment) && ytComputedTotalMinor > 0) {
      setBudgetTotalMinor(ytComputedTotalMinor);
      const bmUpper = billingModel.toUpperCase();
      if (bmUpper === 'CPM') {
        setUnitPriceMinor(ytConfig.pricePer1000ViewsMinor);
      } else if (bmUpper === 'CPV') {
        setUnitPriceMinor(Math.max(1, Math.round(ytConfig.pricePer1000ViewsMinor / 1000)));
      } else if (bmUpper === 'CPA') {
        setUnitPriceMinor(ytConfig.subscriberPriceMinor);
      } else if (bmUpper === 'CPL') {
        setUnitPriceMinor(ytConfig.commentPriceMinor);
      } else if (bmUpper === 'FORFAIT') {
        setUnitPriceMinor(ytComputedTotalMinor);
      }
    }
  }, [
    channelType,
    ytPack,
    activeYtPackMeta?.label,
    ytTargetViews,
    ytTargetSubscribers,
    ytTargetLikes,
    ytTargetComments,
    ytComputedTotalMinor,
    ytAutoSyncBudget,
    isAdminUser,
    skipPayment,
    billingModel,
    ytConfig.pricePer1000ViewsMinor,
    ytConfig.subscriberPriceMinor,
    ytConfig.commentPriceMinor,
  ]);

  useEffect(() => {
    if (userRole === 'agency') {
      apiRequest<{
        clients: Array<{
          id: string;
          name: string;
          company_name?: string | null;
          companyName?: string | null;
          country_code?: string;
          currency?: string;
          billing_mode?: string;
          budget_cap_minor?: number;
          custom_fee_bps?: number | null;
          default_fee_bps?: number;
        }>;
      }>('/api/v1/agency/clients')
        .then((res) =>
          setAgencyClients(
            (res.clients || []).map((c) => ({
              ...c,
              company_name: c.company_name ?? c.companyName ?? null,
            }))
          )
        )
        .catch(() => {});
    }
  }, [userRole]);

  // Live resolve Admin Multi-Criteria Pricing Matrix (including Special Agency Pricing)
  useEffect(() => {
    const getFirstValue = (fieldName: string) => {
      const cond = targeting.conditions.find((c) => c.field === fieldName && c.operator === 'in' && c.values.length > 0);
      return cond?.values[0] || 'ALL';
    };
    const timer = setTimeout(() => {
      const requestedBmUpper = billingModel.toUpperCase();
      apiRequest<NonNullable<typeof resolvedPricing>>('/api/v1/campaigns/pricing/resolve', {
        method: 'POST',
        body: {
          countryCode,
          targetCountries,
          billingCurrency: currency,
          city: getFirstValue('city'),
          ageBracket: getFirstValue('age_bracket'),
          gender: getFirstValue('gender'),
          interest: getFirstValue('interest'),
          channelType,
          billingModel,
          isAgency: userRole === 'agency',
        },
      })
        .then((res) => {
          setResolvedPricing(res);
          const shouldAutoSyncUnit =
            pendingModelRateSyncRef.current === requestedBmUpper ||
            (!unitPriceManuallyEditedRef.current && requestedBmUpper === 'CPV');
          if (shouldAutoSyncUnit && res.effectiveRecommendedMinor > 0 && channelType !== 'youtube') {
            pendingModelRateSyncRef.current = null;
            setUnitPriceMinor(res.effectiveRecommendedMinor);
            if (requestedBmUpper === 'CPV' || requestedBmUpper === 'CPM') {
              const minB =
                requestedBmUpper === 'CPV'
                  ? Math.ceil(res.effectiveRecommendedMinor * 1000)
                  : Math.ceil(res.effectiveRecommendedMinor);
              setBudgetTotalMinor((prevBudget) => {
                if (prevBudget < minB) {
                  setBudgetAutoAdjustedHint(
                    `Budget ajusté automatiquement au minimum officiel ${requestedBmUpper} (1 000 vues × tarif conseillé).`
                  );
                  return minB;
                }
                return prevBudget;
              });
            }
          }
        })
        .catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [countryCode, targetCountries, currency, channelType, billingModel, targeting, userRole]);

  // Restore persisted draft campaign (if editingDraftCampaignId) OR local scratchpad draft
  useEffect(() => {
    let active = true;
    setDraftLoaded(false);

    if (editingDraftCampaignId) {
      apiRequest<{
        campaign: {
          id: string;
          title?: string;
          mode?: CampaignMode;
          objective?: CampaignObjective;
          billing_model?: BillingModel;
          channel_type?: ChannelType;
          country_code?: string;
          target_countries_json?: string;
          currency?: string;
          budget_total_minor?: number;
          unit_price_minor?: number;
          duration_days?: number;
          client_id?: string | null;
          client_name?: string | null;
          is_local_business?: number | boolean;
          is_live_campaign?: number | boolean;
          is_flash_brief?: number | boolean;
          creative?: Partial<CreativeData>;
          targeting?: TargetingGroup;
          variants?: Array<{ variantLabel: string; headline: string; bodyText: string; ctaText: string; mediaUrl: string }>;
        };
      }>(`/api/v1/campaigns/${editingDraftCampaignId}`)
        .then((res) => {
          if (!active || !res.campaign) return;
          const c = res.campaign;
          setMode(c.mode === 'advanced' ? 'advanced' : 'express');
          setStep(1);
          if (c.title) setTitle(c.title);
          if (c.objective) setObjective(c.objective);
          if (c.channel_type) setChannelType(c.channel_type);
          if (c.billing_model) setBillingModel(c.billing_model);
          if (c.country_code) setCountryCode(c.country_code);
          try {
            const parsedCountries = c.target_countries_json ? JSON.parse(c.target_countries_json) : null;
            if (Array.isArray(parsedCountries) && parsedCountries.length > 0) {
              setTargetCountries(parsedCountries);
            } else if (c.country_code) {
              setTargetCountries([c.country_code]);
            }
          } catch {}
          if (c.currency && ['CAD', 'EUR', 'GNF', 'NGN', 'USD', 'XAF', 'XOF'].includes(c.currency)) {
            setCurrency(c.currency as 'CAD' | 'EUR' | 'GNF' | 'NGN' | 'USD' | 'XAF' | 'XOF');
          }
          if (typeof c.budget_total_minor === 'number') setBudgetTotalMinor(c.budget_total_minor);
          if (typeof c.unit_price_minor === 'number' && c.unit_price_minor > 0) {
            unitPriceManuallyEditedRef.current = true;
            setUnitPriceMinor(c.unit_price_minor);
          }
          if (c.duration_days) setDurationDays(c.duration_days);
          setClientId(c.client_id || '');
          setClientName(c.client_name || '');
          setIsLocalBusiness(Boolean(c.is_local_business));
          setIsLiveCampaign(Boolean(c.is_live_campaign));
          setIsFlashBrief(Boolean(c.is_flash_brief));
          if (c.creative) {
            setCreative((prev) => ({ ...prev, ...c.creative }));
            if (c.creative.youtubePack) {
              setYtPack(c.creative.youtubePack);
              setYtDraftHasCustomGoals(true);
            }
            if (typeof c.creative.youtubeTargetViews === 'number') {
              setYtTargetViews(c.creative.youtubeTargetViews);
              setYtDraftHasCustomGoals(true);
            }
            if (typeof c.creative.youtubeTargetSubscribers === 'number') {
              setYtTargetSubscribers(c.creative.youtubeTargetSubscribers);
              setYtDraftHasCustomGoals(true);
            }
            if (typeof c.creative.youtubeTargetLikes === 'number') {
              setYtTargetLikes(c.creative.youtubeTargetLikes);
              setYtDraftHasCustomGoals(true);
            }
            if (typeof c.creative.youtubeTargetComments === 'number') {
              setYtTargetComments(c.creative.youtubeTargetComments);
              setYtDraftHasCustomGoals(true);
            }
          }
          if (c.targeting?.conditions) setTargeting(c.targeting);
          if (Array.isArray(c.variants) && c.variants.length > 1) {
            setAbEnabled(true);
            setAbVariants(c.variants.slice(1));
          }
        })
        .catch((err: unknown) => {
          if (active) setError(err instanceof Error ? err.message : 'Impossible de charger ce brouillon.');
        })
        .finally(() => {
          if (active) setDraftLoaded(true);
        });
      return () => {
        active = false;
      };
    }

    apiRequest<{
      drafts?: Array<{
        id: string;
        mode?: CampaignMode;
        current_step?: number;
        updated_at?: string;
        payload?: {
          title?: string;
          objective?: CampaignObjective;
          channelType?: ChannelType;
          billingModel?: BillingModel;
          countryCode?: string;
          targetCountries?: string[];
          currency?: string;
          budgetTotalMinor?: number;
          unitPriceMinor?: number;
          durationDays?: number;
          clientId?: string;
          clientName?: string;
          selectedPublisherIds?: string[];
          isLocalBusiness?: boolean;
          isLiveCampaign?: boolean;
          isFlashBrief?: boolean;
          paymentMethodId?: string;
          abEnabled?: boolean;
          abAutoAllocate?: boolean;
          abVariants?: Array<{ variantLabel: string; headline: string; bodyText: string; ctaText: string; mediaUrl: string }>;
          creative?: Partial<CreativeData>;
          targeting?: TargetingGroup;
        };
      }>;
    }>('/api/v1/campaigns/drafts')
      .then((res) => {
        if (!active) return;
        const latest = res.drafts?.find((d) => d.id === draftId) || res.drafts?.[0];
        if (latest?.payload) {
          if (latest.mode) setMode(latest.mode);
          if (latest.current_step) setStep(latest.current_step);
          if (latest.payload.title) setTitle(latest.payload.title);
          if (latest.payload.objective) setObjective(latest.payload.objective);
          if (latest.payload.channelType) setChannelType(latest.payload.channelType);
          if (latest.payload.billingModel) setBillingModel(latest.payload.billingModel);
          if (latest.payload.countryCode) setCountryCode(latest.payload.countryCode);
          if (Array.isArray(latest.payload.targetCountries) && latest.payload.targetCountries.length > 0) {
            setTargetCountries(latest.payload.targetCountries);
          }
          if (
            latest.payload.currency &&
            ['CAD', 'EUR', 'GNF', 'NGN', 'USD', 'XAF', 'XOF'].includes(latest.payload.currency)
          ) {
            setCurrency(latest.payload.currency as 'CAD' | 'EUR' | 'GNF' | 'NGN' | 'USD' | 'XAF' | 'XOF');
          }
          if (latest.payload.budgetTotalMinor) setBudgetTotalMinor(latest.payload.budgetTotalMinor);
          if (typeof latest.payload.unitPriceMinor === 'number' && latest.payload.unitPriceMinor > 0) {
            setUnitPriceMinor(latest.payload.unitPriceMinor);
          }
          if (latest.payload.durationDays) setDurationDays(latest.payload.durationDays);
          if (typeof latest.payload.clientId === 'string') setClientId(latest.payload.clientId);
          if (typeof latest.payload.clientName === 'string') setClientName(latest.payload.clientName);
          if (Array.isArray(latest.payload.selectedPublisherIds)) {
            setSelectedPublisherIds(latest.payload.selectedPublisherIds);
          }
          if (typeof latest.payload.isLocalBusiness === 'boolean') setIsLocalBusiness(latest.payload.isLocalBusiness);
          if (typeof latest.payload.isLiveCampaign === 'boolean') setIsLiveCampaign(latest.payload.isLiveCampaign);
          if (typeof latest.payload.isFlashBrief === 'boolean') setIsFlashBrief(latest.payload.isFlashBrief);
          if (typeof latest.payload.paymentMethodId === 'string') {
            setSelectedPaymentMethodId(latest.payload.paymentMethodId);
          }
          if (typeof latest.payload.abEnabled === 'boolean') setAbEnabled(latest.payload.abEnabled);
          if (typeof latest.payload.abAutoAllocate === 'boolean') setAbAutoAllocate(latest.payload.abAutoAllocate);
          if (Array.isArray(latest.payload.abVariants) && latest.payload.abVariants.length > 0) {
            setAbVariants(latest.payload.abVariants);
          }
          if (latest.payload.creative) {
            const restoredCreative = { ...latest.payload.creative };
            if (restoredCreative.destinationUrl === 'https://exemple-boutique.com') {
              restoredCreative.destinationUrl = '';
            }
            setCreative((prev) => ({ ...prev, ...restoredCreative }));
            if (latest.payload.creative.youtubePack) {
              setYtPack(latest.payload.creative.youtubePack);
              setYtDraftHasCustomGoals(true);
            }
            if (typeof latest.payload.creative.youtubeTargetViews === 'number') {
              setYtTargetViews(latest.payload.creative.youtubeTargetViews);
              setYtDraftHasCustomGoals(true);
            }
            if (typeof latest.payload.creative.youtubeTargetSubscribers === 'number') {
              setYtTargetSubscribers(latest.payload.creative.youtubeTargetSubscribers);
              setYtDraftHasCustomGoals(true);
            }
            if (typeof latest.payload.creative.youtubeTargetLikes === 'number') {
              setYtTargetLikes(latest.payload.creative.youtubeTargetLikes);
              setYtDraftHasCustomGoals(true);
            }
            if (typeof latest.payload.creative.youtubeTargetComments === 'number') {
              setYtTargetComments(latest.payload.creative.youtubeTargetComments);
              setYtDraftHasCustomGoals(true);
            }
          }
          if (latest.payload.targeting?.conditions) {
            setTargeting(latest.payload.targeting);
          }
          if (latest.updated_at) setDraftSavedAt(latest.updated_at);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setDraftLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [draftId, editingDraftCampaignId]);

  // Auto-save draft when editing (includes Express Checkout progress even before headline/title)
  useEffect(() => {
    if (!draftLoaded || editingDraftCampaignId) return;
    const t = setTimeout(() => {
      const exp = creative.expressCheckout;
      const hasExpressProgress = Boolean(
        exp?.enabled ||
          exp?.externalLinkEnabled ||
          (exp?.title || '').trim() ||
          (exp?.description || '').trim() ||
          (exp?.imageUrl || '').trim() ||
          (exp?.whatsappNumber || '').trim() ||
          Number(exp?.priceMinor || 0) > 0
      );
      if (!title && !creative.headline && !creative.mediaUrl && !creative.destinationUrl && !hasExpressProgress) {
        return;
      }
      apiRequest<{ updatedAt: string }>(`/api/v1/campaigns/drafts/${draftId}`, {
        method: 'PUT',
        body: {
          mode,
          currentStep: step,
          payload: {
            title,
            objective,
            channelType,
            billingModel,
            countryCode,
            targetCountries,
            currency,
            budgetTotalMinor,
            unitPriceMinor,
            durationDays,
            clientId,
            clientName,
            selectedPublisherIds,
            isLocalBusiness,
            isLiveCampaign,
            isFlashBrief,
            paymentMethodId: selectedPaymentMethodId,
            abEnabled,
            abAutoAllocate,
            abVariants,
            creative,
            targeting,
          },
        },
      })
        .then((res) => setDraftSavedAt(res.updatedAt))
        .catch(() => {});
    }, 800);
    return () => clearTimeout(t);
  }, [
    draftLoaded,
    draftId,
    mode,
    step,
    title,
    objective,
    channelType,
    billingModel,
    countryCode,
    targetCountries,
    currency,
    budgetTotalMinor,
    unitPriceMinor,
    durationDays,
    clientId,
    clientName,
    selectedPublisherIds,
    isLocalBusiness,
    isLiveCampaign,
    isFlashBrief,
    selectedPaymentMethodId,
    abEnabled,
    abAutoAllocate,
    abVariants,
    creative,
    targeting,
  ]);

  // Apply AI Studio returned creative & audio automatically once draft is restored
  useEffect(() => {
    if (!draftLoaded || !pendingStudioReturn) return;
    if (consumedStudioNonceRef.current === pendingStudioReturn.nonce) return;
    consumedStudioNonceRef.current = pendingStudioReturn.nonce;

    setCreative((prev) => {
      const isPureAudioReturn =
        pendingStudioReturn.mediaType === 'audio' && !pendingStudioReturn.compiledVideoUrl;

      const nextFormat: AdFormat = pendingStudioReturn.compiledVideoUrl
        ? 'video'
        : isPureAudioReturn
        ? prev.mediaUrl
          ? prev.format
          : 'audio'
        : pendingStudioReturn.mediaType === 'video'
        ? 'video'
        : pendingStudioReturn.aspectRatio === '9:16'
        ? 'story_status'
        : 'image';

      const mergedAssetIds = Array.from(
        new Set([...(prev.studioAssetIds || []), ...(pendingStudioReturn.studioAssetIds || [])])
      );

      const nextMediaUrl = pendingStudioReturn.compiledVideoUrl
        ? pendingStudioReturn.compiledVideoUrl
        : isPureAudioReturn
        ? prev.mediaUrl || pendingStudioReturn.mediaUrl
        : pendingStudioReturn.mediaUrl || prev.mediaUrl;

      const nextMediaType = pendingStudioReturn.compiledVideoUrl
        ? 'video'
        : isPureAudioReturn
        ? prev.mediaUrl
          ? prev.mediaType
          : 'audio'
        : pendingStudioReturn.mediaType;

      return {
        ...prev,
        mediaUrl: nextMediaUrl,
        mediaType: nextMediaType,
        mediaWidth: isPureAudioReturn ? prev.mediaWidth : pendingStudioReturn.width ?? prev.mediaWidth,
        mediaHeight: isPureAudioReturn ? prev.mediaHeight : pendingStudioReturn.height ?? prev.mediaHeight,
        mediaSizeBytes: isPureAudioReturn ? prev.mediaSizeBytes : pendingStudioReturn.sizeBytes ?? prev.mediaSizeBytes,
        mediaDurationSec: pendingStudioReturn.durationSec ?? prev.mediaDurationSec,
        format: nextFormat,
        audioUrl: pendingStudioReturn.audioUrl ?? prev.audioUrl,
        audioTitle: pendingStudioReturn.audioTitle ?? prev.audioTitle,
        audioAssetId: pendingStudioReturn.audioAssetId ?? prev.audioAssetId,
        compiledVideoUrl: pendingStudioReturn.compiledVideoUrl ?? prev.compiledVideoUrl,
        studioAssetIds: mergedAssetIds,
        studioTextBaked: isPureAudioReturn ? prev.studioTextBaked : pendingStudioReturn.studioTextBaked ?? prev.studioTextBaked,
        headline: pendingStudioReturn.suggestedHeadline || prev.headline,
        ctaText: pendingStudioReturn.suggestedCtaText || prev.ctaText,
        brandName: pendingStudioReturn.suggestedBrandName || prev.brandName,
        destinationUrl: pendingStudioReturn.suggestedDestinationUrl || prev.destinationUrl,
      };
    });
    setSuccessMsg('Création Studio Créa débloquée et pré-sélectionnée dans votre campagne.');
    onConsumedStudioReturn?.();
  }, [draftLoaded, pendingStudioReturn, onConsumedStudioReturn]);

  // Apply Local Commerce storefront / product prefill (+ Social) once draft is loaded
  useEffect(() => {
    if (!draftLoaded || !initialStorefrontPrefill) return;
    const nonce = initialStorefrontPrefill.nonce ?? 0;
    if (consumedStorefrontNonceRef.current === nonce) return;
    consumedStorefrontNonceRef.current = nonce;

    const cleanName = (initialStorefrontPrefill.name || '').trim();
    const cleanUrl = (initialStorefrontPrefill.url || '').trim();
    const cleanImageUrl = (initialStorefrontPrefill.imageUrl || '').trim();
    const cleanClientId = (initialStorefrontPrefill.clientId || '').trim();
    if (cleanName) {
      setTitle(cleanName.slice(0, 95));
    }
    if (cleanClientId) {
      setClientId(cleanClientId);
    }
    setCreative((prev) => ({
      ...prev,
      ...(cleanUrl ? { destinationUrl: cleanUrl } : {}),
      ...(cleanName ? { headline: cleanName.slice(0, 90) } : {}),
      ...(cleanImageUrl
        ? {
            mediaUrl: cleanImageUrl,
            mediaType: 'image' as const,
            format: prev.format === 'story_status' ? 'story_status' : ('image' as const),
          }
        : {}),
      ...(cleanName && (!prev.brandName || prev.brandName === 'Ma Boutique')
        ? { brandName: cleanName.split('—').pop()?.trim().slice(0, 60) || cleanName.slice(0, 60) }
        : {}),
    }));
    if (initialStorefrontPrefill.isLocalBusiness !== false) {
      setIsLocalBusiness(true);
    }
    const sourceName = (initialStorefrontPrefill.sourceLabel || 'Vitrines & Commerce Local').trim();
    setSuccessMsg(
      cleanName
        ? `Contenu « ${cleanName.slice(0, 60)} » pré-rempli depuis ${sourceName}.`
        : `Lien pré-rempli dans votre campagne Social depuis ${sourceName}.`
    );
    onConsumedStorefrontPrefill?.();
  }, [draftLoaded, initialStorefrontPrefill, onConsumedStorefrontPrefill]);

  const handleOpenAiStudioWithContext = async () => {
    setShowMediaChoiceModal(false);
    try {
      await apiRequest(`/api/v1/campaigns/drafts/${draftId}`, {
        method: 'PUT',
        body: {
          mode,
          currentStep: step,
          payload: { title, objective, channelType, billingModel, countryCode, budgetTotalMinor, durationDays, creative, targeting },
        },
      });
    } catch {
      // ignore offline draft error
    }
    onOpenAiStudio?.({
      draftId,
      mode,
      step,
      objective,
      channelType,
      brandName: creative.brandName || clientName,
      headline: creative.headline,
      bodyText: creative.bodyText,
      description: creative.description,
      ctaText: creative.ctaText,
      destinationUrl: creative.destinationUrl,
      language: creative.language,
      currency,
      countryCode,
    });
  };

  const handleOpenStudioLibrary = async (variantIdx: number | null = null) => {
    setShowMediaChoiceModal(false);
    if (variantIdx !== null) {
      setMediaPickerTarget('ad');
    }
    setStudioLibraryTargetVariantIdx(variantIdx);
    setShowStudioLibraryModal(true);
    setStudioLibraryLoading(true);
    try {
      const [assetsRes, audioRes] = await Promise.all([
        apiRequest<{ assets: typeof studioLibraryAssets }>('/api/v1/ai-studio/assets?unlocked=1'),
        apiRequest<{ officialTracks: typeof studioOfficialTracks }>('/api/v1/ai-studio/audio-library'),
      ]);
      setStudioLibraryAssets(
        (assetsRes.assets || []).filter((a) => Boolean(a.unlockedUrl || a.previewUrl || a.thumbnailPreviewDataUrl))
      );
      setStudioOfficialTracks(audioRes.officialTracks || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de charger la bibliothèque Studio Créa.');
    } finally {
      setStudioLibraryLoading(false);
    }
  };

  const handleCountryChange = (code: string) => {
    const upper = code.toUpperCase();
    setCountryCode(upper);
    setTargetCountries((prev) => {
      const rest = prev.filter((c) => c !== upper);
      return [upper, ...rest];
    });
  };

  const handleMultiCountriesChange = (nextCountries: string[], nextPrimary: string) => {
    const cleaned = nextCountries.length > 0 ? nextCountries : [defaultCountry];
    const primary = cleaned.includes(nextPrimary) ? nextPrimary : cleaned[0];
    setTargetCountries(cleaned);
    setCountryCode(primary);
  };

  const handleRunStudioAi = async (taskType: 'variants' | 'reformulate' | 'cta' | 'compliance_check') => {
    setAiLoading(true);
    setAiError(null);
    try {
      const res = await apiRequest<NonNullable<typeof aiResult>>('/api/v1/campaigns/studio/assist', {
        method: 'POST',
        body: {
          taskType,
          headline: creative.headline,
          bodyText: creative.bodyText,
          brandName: creative.brandName,
          objective,
          language: creative.language,
          destinationUrl: creative.destinationUrl,
        },
      });
      setAiResult(res);
    } catch (err: unknown) {
      setAiError(err instanceof Error ? err.message : 'Impossible de générer des idées pour le moment.');
    } finally {
      setAiLoading(false);
    }
  };

  const handleRunForecastAndMatch = async () => {
    setError(null);
    try {
      const [fc, matches, targetRes] = await Promise.all([
        apiRequest<ForecastResult>('/api/v1/campaigns/forecast', {
          method: 'POST',
          body: {
            countryCode,
            targetCountries,
            channelType,
            billingModel,
            budgetMinor: budgetTotalMinor,
            unitPriceMinor,
            currency,
            targeting,
          },
        }),
        apiRequest<{ matches: typeof matchedPublishers }>('/api/v1/publishers/match', {
          method: 'POST',
          body: {
            countryCode,
            channelType,
            format: creative.format,
            unitPriceMinor,
            language: creative.language,
            targeting,
          },
        }),
        apiRequest<{
          valid: boolean;
          errors: string[];
          warnings: string[];
          naturalLanguageSummary: string;
          estimatedAudience: number;
          matchedPublishersCount: number;
        }>('/api/v1/campaigns/targeting/validate', {
          method: 'POST',
          body: { countryCode, targeting },
        }),
      ]);
      setForecast(fc);
      setMatchedPublishers(matches.matches || []);
      setTargetingAnalysis(targetRes);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible de calculer les prévisions.');
    }
  };

  const handleMediaFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setMediaUploading(true);
    try {
      const staged = await stageMediaInLocalVault(file);
      setCreative((prev) => ({
        ...prev,
        mediaUrl: staged.vaultUrl,
        mediaType: staged.resourceType,
        mediaWidth: staged.width,
        mediaHeight: staged.height,
        mediaSizeBytes: staged.sizeBytes,
        mediaDurationSec: staged.durationSec,
        compiledVideoUrl: undefined,
        studioAssetIds: undefined,
        studioTextBaked: undefined,
        format:
          staged.resourceType === 'video'
            ? 'video'
            : staged.resourceType === 'audio'
            ? 'audio'
            : prev.format,
      }));
      const sizeKb = Math.max(1, Math.round(staged.sizeBytes / 1024));
      const kindLabel =
        staged.resourceType === 'video'
          ? 'vidéo'
          : staged.resourceType === 'audio'
          ? 'audio / musique'
          : 'image';
      setSuccessMsg(
        `Média ${kindLabel} ajouté (${sizeKb} Ko) · Il sera conservé pendant 30 jours dès le lancement de votre campagne.`
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Erreur lors du traitement du média.');
    } finally {
      setMediaUploading(false);
      e.target.value = '';
    }
  };

  const handleExpressMediaFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setMediaUploading(true);
    try {
      const staged = await stageMediaInLocalVault(file);
      const uploadedUrl = staged.vaultUrl;
      const target = mediaPickerTarget;
      setCreative((prev) => {
        const exp = prev.expressCheckout;
        if (!exp) return prev;
        if (target === 'express_gallery') {
          const gallery = Array.from(new Set([...(exp.galleryUrls || []), uploadedUrl])).slice(0, 6);
          return { ...prev, expressCheckout: { ...exp, galleryUrls: gallery } };
        }
        return { ...prev, expressCheckout: { ...exp, imageUrl: uploadedUrl } };
      });
      setMediaPickerTarget('ad');
      setSuccessMsg(
        target === 'express_gallery'
          ? 'Photo ajoutée dans votre navigateur (envoyée vers Backblaze B2 à la validation de la campagne).'
          : 'Photo principale ajoutée dans votre navigateur (envoyée vers Backblaze B2 à la validation de la campagne).'
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible d’ajouter la photo produit.');
    } finally {
      setMediaUploading(false);
      e.target.value = '';
    }
  };

  const handleUgcAssetUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setMediaUploading(true);
    try {
      const staged = await stageMediaInLocalVault(file);
      setCreative((prev) => {
        const current = Array.isArray(prev.tiktokUgcSourceAssets) ? prev.tiktokUgcSourceAssets : [];
        return {
          ...prev,
          tiktokUgcSourceAssets: [
            ...current.slice(0, 3),
            { url: staged.vaultUrl, label: file.name.slice(0, 40) },
          ],
        };
      });
      setSuccessMsg('Photo produit ajoutée pour le brief créateur.');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Impossible d’importer cette ressource.');
    } finally {
      setMediaUploading(false);
      e.target.value = '';
    }
  };

  const handleSubmitCampaign = async (launchNow: boolean) => {
    setError(null);
    setSuccessMsg(null);
    setSubmitting(true);
    try {
      let finalCreative = { ...creative };
      const expCfg = finalCreative.expressCheckout;
      if (expCfg?.enabled && expCfg.mode !== 'external_link') {
        if (expCfg.sameNameAsCampaign && !finalCreative.headline.trim() && expCfg.title.trim()) {
          finalCreative.headline = expCfg.title.trim();
        }
        if (!finalCreative.bodyText.trim() && expCfg.description.trim()) {
          finalCreative.bodyText = expCfg.description.trim();
        }
        if (!finalCreative.mediaUrl.trim() && expCfg.imageUrl.trim()) {
          finalCreative.mediaUrl = expCfg.imageUrl.trim();
          finalCreative.mediaType = 'image';
        }
        if (!finalCreative.ctaText.trim()) {
          finalCreative.ctaText =
            expCfg.destinationChannel === 'external_url'
              ? 'Acheter maintenant'
              : 'Commander sur WhatsApp';
        }
      }
      let committedAbVariants = abEnabled ? [...abVariants] : [];

      if (launchNow) {
        if (isVaultUrl(finalCreative.mediaUrl)) {
          const committed = await commitVaultUrlForCampaign(finalCreative.mediaUrl, {
            folder: 'ads',
            retentionDays: 30,
          });
          finalCreative = {
            ...finalCreative,
            mediaUrl: committed.url,
            mediaWidth: committed.width ?? finalCreative.mediaWidth,
            mediaHeight: committed.height ?? finalCreative.mediaHeight,
            mediaDurationSec: committed.durationSec ?? finalCreative.mediaDurationSec,
          };
        }

        if (Array.isArray(finalCreative.tiktokUgcSourceAssets) && finalCreative.tiktokUgcSourceAssets.some((a) => isVaultUrl(a.url))) {
          const committedAssets = await Promise.all(
            finalCreative.tiktokUgcSourceAssets.map(async (asset) => {
              if (isVaultUrl(asset.url)) {
                const c = await commitVaultUrlForCampaign(asset.url, { folder: 'ads', retentionDays: 30 });
                return { ...asset, url: c.url };
              }
              return asset;
            })
          );
          finalCreative = { ...finalCreative, tiktokUgcSourceAssets: committedAssets };
        }

        if (committedAbVariants.length > 0 && committedAbVariants.some((v) => isVaultUrl(v.mediaUrl))) {
          committedAbVariants = await Promise.all(
            committedAbVariants.map(async (v) => {
              if (isVaultUrl(v.mediaUrl)) {
                const c = await commitVaultUrlForCampaign(v.mediaUrl, { folder: 'ads', retentionDays: 30 });
                return { ...v, mediaUrl: c.url };
              }
              return v;
            })
          );
        }

        if (finalCreative.expressCheckout) {
          let expNext = { ...finalCreative.expressCheckout };
          let expChanged = false;
          if (isVaultUrl(expNext.imageUrl)) {
            const c = await commitVaultUrlForCampaign(expNext.imageUrl, { folder: 'ads', retentionDays: 30 });
            expNext.imageUrl = c.url;
            expChanged = true;
          }
          if (Array.isArray(expNext.galleryUrls) && expNext.galleryUrls.some((u) => isVaultUrl(u))) {
            expNext.galleryUrls = await Promise.all(
              expNext.galleryUrls.map(async (u) => {
                if (isVaultUrl(u)) {
                  const c = await commitVaultUrlForCampaign(u, { folder: 'ads', retentionDays: 30 });
                  return c.url;
                }
                return u;
              })
            );
            expChanged = true;
          }
          if (expChanged) {
            finalCreative = { ...finalCreative, expressCheckout: expNext };
          }
        }

        setCreative(finalCreative);
        if (abEnabled) setAbVariants(committedAbVariants);
      }

      const targetUrl = editingDraftCampaignId
        ? `/api/v1/campaigns/${editingDraftCampaignId}`
        : '/api/v1/campaigns';
      const method = editingDraftCampaignId ? 'PUT' : 'POST';
      const res = await apiRequest<{ campaignId: string; status: string; trackingLink?: { shortUrl: string } }>(
        targetUrl,
        {
          method,
          body: {
            draftId,
            title: title || finalCreative.headline || 'Campagne WhatsAds',
            clientName: clientName || undefined,
            clientId: clientId || undefined,
            mode,
            objective,
            billingModel,
            channelType,
            countryCode,
            targetCountries,
            currency,
            budgetTotalMinor,
            unitPriceMinor,
            durationDays,
            creative: finalCreative,
            targeting,
            selectedPublisherIds,
            isLocalBusiness,
            isLiveCampaign,
            isFlashBrief,
            liveQuotaLimit: isLiveCampaign ? liveQuotaLimit : undefined,
            skipPayment: isAdminUser && skipPayment,
            paymentMethodId: !(isAdminUser && skipPayment) && selectedPaymentMethodId ? selectedPaymentMethodId : undefined,
            worthProofMode:
              ['whatsapp_status', 'tiktok', 'youtube'].includes(channelType) && ['CPV', 'CPM'].includes(billingModel)
                ? channelType === 'tiktok'
                  ? 'WHATSADS_TIKTOK_P3'
                  : channelType === 'youtube'
                  ? 'WHATSADS_YOUTUBE_P3'
                  : 'WHATSADS_P3_ESCROW'
                : undefined,
            worthSchedulePreset:
              ['whatsapp_status', 'tiktok', 'youtube'].includes(channelType) && ['CPV', 'CPM'].includes(billingModel)
                ? worthSchedulePreset
                : undefined,
            maxBillableViewsCap:
              ['whatsapp_status', 'tiktok', 'youtube'].includes(channelType) && ['CPV', 'CPM'].includes(billingModel) && maxBillableViewsCap
                ? Number(maxBillableViewsCap)
                : channelType === 'youtube' && ytTargetViews > 0
                ? ytTargetViews
                : undefined,
            youtubePack: channelType === 'youtube' ? ytPack : undefined,
            youtubeTargetViews: channelType === 'youtube' ? ytTargetViews : undefined,
            youtubeTargetSubscribers: channelType === 'youtube' ? ytTargetSubscribers : undefined,
            youtubeTargetLikes: channelType === 'youtube' ? ytTargetLikes : undefined,
            youtubeTargetComments: channelType === 'youtube' ? ytTargetComments : undefined,
            abVariants: abEnabled
              ? [
                  {
                    variantLabel: 'A',
                    headline: finalCreative.headline || title || 'Variante A',
                    bodyText: finalCreative.bodyText,
                    ctaText: finalCreative.ctaText,
                    mediaUrl: finalCreative.mediaUrl,
                  },
                  ...committedAbVariants.filter((v) => v.headline.trim().length > 0),
                ]
              : undefined,
            abAutoAllocate: abEnabled ? abAutoAllocate : undefined,
            retargetSourceCampaignId: retargetSourceCampaignId || undefined,
            ecommerceConfig:
              ecomPlatform !== 'none'
                ? {
                    platform: ecomPlatform,
                    catalogOrStoreUrl: ecomStoreUrl.trim() || finalCreative.destinationUrl,
                    productReference: ecomProductRef.trim() || undefined,
                  }
                : undefined,
            launchNow,
          },
        }
      );
      if (!editingDraftCampaignId) {
        apiRequest(`/api/v1/campaigns/drafts/${draftId}`, { method: 'DELETE' }).catch(() => {});
      }
      setSuccessMsg(
        `${launchNow ? 'Campagne lancée avec succès' : 'Brouillon campagne enregistré'}${
          res.trackingLink?.shortUrl ? ` · Lien de suivi WhatsAds : ${res.trackingLink.shortUrl}` : ''
        }`
      );
      onClearEditingDraft?.();
      onCampaignCreated();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Impossible de créer la campagne.';
      setError(msg);
      if (msg.includes('Solde insuffisant') || msg.includes('available_minor')) {
        setShowPaymentModal(true);
      }
    } finally {
      setSubmitting(false);
    }
  };

  const confirmAndSubmit = (launchNow: boolean) => {
    const isFreeAdmin = isAdminUser && skipPayment;
    const bmUpper = billingModel.toUpperCase();
    const isViewBillingModel = bmUpper === 'CPV' || bmUpper === 'CPM';

    // Validate creative & Express Checkout completeness before launching
    if (launchNow) {
      const exp = creative.expressCheckout;
      const isExpOn = Boolean(exp?.enabled && exp.mode !== 'external_link');
      const isExtOn = Boolean(exp?.externalLinkEnabled && !isExpOn);
      const effectiveTitle = (creative.headline || (isExpOn ? exp?.title : '') || title || '').trim();
      const effectiveBody = (creative.bodyText || (isExpOn ? exp?.description : '') || '').trim();

      if (!effectiveTitle) {
        setOpenSections((prev) => ({ ...prev, creative: true }));
        setError('Veuillez renseigner le titre de votre annonce avant de lancer la campagne.');
        return;
      }
      if (!effectiveBody) {
        setOpenSections((prev) => ({ ...prev, creative: true }));
        setError('Veuillez ajouter un texte publicitaire ou une description produit avant de lancer la campagne.');
        return;
      }
      if (isExpOn && Number(exp?.priceMinor || 0) <= 0) {
        setOpenSections((prev) => ({ ...prev, creative: true }));
        setError('Veuillez indiquer le prix du produit express avant de lancer la campagne.');
        return;
      }
      const urlToCheck = (isExpOn && exp?.destinationChannel === 'external_url'
        ? exp?.externalBuyUrl || creative.destinationUrl
        : isExtOn
        ? creative.destinationUrl
        : ''
      ).trim();
      if (isExtOn || (isExpOn && exp?.destinationChannel === 'external_url')) {
        let validHttp = false;
        try {
          const parsed = new URL(urlToCheck);
          const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
          validHttp = (parsed.protocol === 'https:' || parsed.protocol === 'http:') && host !== 'exemple-boutique.com' && host !== 'example.com';
        } catch {
          validHttp = false;
        }
        if (!validHttp) {
          setOpenSections((prev) => ({ ...prev, creative: true }));
          setError('Veuillez saisir un lien de destination valide (commençant par https:// ou http://).');
          return;
        }
      }
    }

    if (!isFreeAdmin) {
      if (channelType === 'youtube' && isViewBillingModel && ytTargetViews < 1000) {
        setOpenSections((prev) => ({ ...prev, budget: true }));
        setError('Volume minimum obligatoire : 1 000 vues pour toute campagne YouTube en CPV ou CPM.');
        return;
      }

      if (channelType !== 'youtube' && bmUpper !== 'FORFAIT' && resolvedPricing && unitPriceMinor < resolvedPricing.minRateMinor) {
        setOpenSections((prev) => ({ ...prev, budget: true }));
        setError(
          `Le tarif unitaire (${formatSmartMoney(unitPriceMinor, currency)}) est inférieur au plancher autorisé (${formatSmartMoney(resolvedPricing.minRateMinor, currency)}) pour ${channelType} / ${bmUpper}.`
        );
        return;
      }

      if (channelType !== 'youtube' && isViewBillingModel) {
        const minBudgetFor1000Views =
          bmUpper === 'CPV' ? Math.ceil(unitPriceMinor * 1000) : Math.ceil(unitPriceMinor);
        if (unitPriceMinor <= 0 || budgetTotalMinor < minBudgetFor1000Views) {
          setOpenSections((prev) => ({ ...prev, budget: true }));
          setError(
            `Volume minimum obligatoire : 1 000 vues pour toute campagne ${bmUpper} (budget minimum requis à ce tarif : ${formatMoney(minBudgetFor1000Views, currency)}).`
          );
          return;
        }
      }
    }

    if (launchNow && !isFreeAdmin) {
      const currentAvailable = walletBalance?.available_minor ?? 0;
      if (currentAvailable < budgetTotalMinor) {
        // Solde insuffisant : ouvrir immédiatement la modale générale de paiement
        setShowPaymentModal(true);
        return;
      }

      if (paymentMethods.length > 0 && !selectedPaymentMethodId) {
        setOpenSections((prev) => ({ ...prev, payment: true }));
        setError('Veuillez sélectionner un mode de paiement pour lancer la campagne.');
        return;
      }
    }

    const chosenMethod = paymentMethods.find((m) => m.id === selectedPaymentMethodId);
    setConfirmState({
      isOpen: true,
      title: launchNow
        ? isFreeAdmin
          ? 'Lancer la campagne Admin sans paiement'
          : 'Confirmer le lancement de la campagne'
        : 'Enregistrer en brouillon',
      message: launchNow
        ? isFreeAdmin
          ? `Lancer immédiatement la campagne Admin « ${title || creative.headline || 'Campagne WhatsAds'} » (${durationDays} jour(s)) SANS débit du portefeuille ?`
          : `Vous allez réserver ${formatMoney(budgetTotalMinor, currency)}${chosenMethod ? ` (mode : ${chosenMethod.name})` : ''} pour une durée de ${durationDays} jour(s) et lancer la campagne « ${title || creative.headline || 'Campagne WhatsAds'} ». Confirmer ?`
        : `Enregistrer la campagne « ${title || creative.headline || 'Campagne WhatsAds'} » (${durationDays} jour(s)) en tant que brouillon ?`,
      confirmLabel: launchNow ? (isFreeAdmin ? 'Lancer sans paiement' : 'Lancer la campagne') : 'Enregistrer',
      onConfirm: () => handleSubmitCampaign(launchNow),
    });
  };

  const stepsList = mode === 'express' ? EXPRESS_STEPS : ADVANCED_STEPS;
  const currencyThresholds = getCurrencyMinimumThresholds(currency);

  return (
    <div className="space-y-6">
      {editingDraftCampaignId && (
        <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-indigo-950 font-semibold">
            Reprise du brouillon enregistré : <span className="font-bold">« {title || 'Sans titre'} »</span> — modifiez vos réglages puis cliquez sur Enregistrer ou Lancer.
          </div>
          {onClearEditingDraft && (
            <button
              type="button"
              onClick={() => onClearEditingDraft()}
              className="px-3 py-1.5 rounded-lg bg-white border border-indigo-200 hover:bg-indigo-100 text-indigo-800 text-xs font-bold cursor-pointer"
            >
              Annuler l&apos;édition
            </button>
          )}
        </div>
      )}
      {/* Unified Channel Selector (PDF §8: Social / Web / Multicanal) */}
      {onOpenWebCampaignStudio && (
        <div className="bg-slate-900 text-white rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-300 mr-1">
              Canal :
            </span>
            <button
              type="button"
              onClick={() => setChannelScope('social')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                channelScope === 'social' ? 'bg-emerald-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              Réseaux sociaux
            </button>
            <button
              type="button"
              onClick={() =>
                onOpenWebCampaignStudio({
                  name: title || creative.headline || undefined,
                  url:
                    creative.destinationUrl && creative.destinationUrl !== 'https://exemple-boutique.com'
                      ? creative.destinationUrl
                      : undefined,
                })
              }
              className="px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer bg-slate-800 text-slate-200 hover:bg-violet-600 hover:text-white transition"
            >
              Publicité Web (ouvrir Studio)
            </button>
            <button
              type="button"
              onClick={() => setChannelScope('multichannel')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition ${
                channelScope === 'multichannel' ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
              }`}
            >
              Multicanal (Social + Web)
            </button>
          </div>
          {channelScope === 'multichannel' && (
            <button
              type="button"
              onClick={() =>
                onOpenWebCampaignStudio({
                  name: title || creative.headline || undefined,
                  url:
                    creative.destinationUrl && creative.destinationUrl !== 'https://exemple-boutique.com'
                      ? creative.destinationUrl
                      : undefined,
                })
              }
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer"
            >
              Compléter le volet Web →
            </button>
          )}
        </div>
      )}

      {/* Mode Switcher & Draft indicator */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 dark:border dark:border-slate-700 rounded-lg">
            <button
              type="button"
              onClick={() => { setMode('express'); setStep(1); }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                mode === 'express'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Mode Express 3 Minutes (4 étapes)
            </button>
            <button
              type="button"
              onClick={() => { setMode('advanced'); setStep(1); }}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                mode === 'advanced'
                  ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Mode Avancé (15 étapes)
            </button>
          </div>
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-500">
          {draftSavedAt && (
            <span className="inline-flex items-center gap-1 text-emerald-700">
              <Save className="w-3.5 h-3.5" /> Brouillon sauvegardé
            </span>
          )}
          <span className="font-semibold text-emerald-700">
            {cloudflareStatus?.configured ? 'Stockage Cloudflare R2 actif' : 'Images & vidéos sécurisées'}
          </span>
        </div>
      </div>

      {/* Stepper Ribbon */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
        {stepsList.map((label, idx) => {
          const sNum = idx + 1;
          return (
            <button
              key={label}
              type="button"
              onClick={() => setStep(sNum)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg border whitespace-nowrap shrink-0 transition-colors ${
                step === sNum
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl p-3.5 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl p-3.5 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Two-Column Synchronized Builder + Live Ad Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Config Column */}
        <div className="lg:col-span-7 space-y-5">
          {/* Core Identity & Objective */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <button
              type="button"
              onClick={() => toggleSection('config')}
              aria-expanded={openSections.config}
              className="w-full flex items-center justify-between gap-3 text-left cursor-pointer group"
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">Configuration de la campagne</h3>
                  {userRole === 'agency' && (
                    <span className="text-[11px] font-semibold text-indigo-700 dark:text-indigo-200 bg-indigo-50 dark:bg-indigo-950/75 px-2.5 py-0.5 rounded-full border border-indigo-200 dark:border-indigo-700/60">
                      Mode Agence Partenaire
                    </span>
                  )}
                </div>
                {!openSections.config && (
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {title || 'Sans titre'} · {channelType.replace(/_/g, ' ')} · {billingModel}
                    {clientId ? ` · ${agencyClients.find((c) => c.id === clientId)?.name || 'Client agence'}` : ''}
                  </p>
                )}
              </div>
              <span className="w-8 h-8 rounded-lg bg-slate-100 group-hover:bg-slate-200 flex items-center justify-center text-slate-600 shrink-0 transition-colors">
                {openSections.config ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>

            {openSections.config && (
            <>

            {userRole === 'agency' && (
              <div className="bg-gradient-to-r from-indigo-50/90 to-blue-50/70 dark:from-indigo-950/55 dark:to-slate-900 border border-indigo-200/80 dark:border-indigo-700/50 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-indigo-950 dark:text-indigo-100 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-300" />
                    Assigner un Client Agence à cette campagne
                  </label>
                  {agencyClients.length > 0 && (
                    <span className="text-[11px] text-indigo-700 dark:text-indigo-300 font-medium">
                      {agencyClients.length} client(s) configuré(s)
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Sélectionner un compte client :</label>
                    <select
                      value={clientId}
                      onChange={(e) => {
                        const selectedId = e.target.value;
                        setClientId(selectedId);
                        const found = agencyClients.find((c) => c.id === selectedId);
                        if (found) {
                          setClientName(found.name + (found.company_name ? ` (${found.company_name})` : ''));
                          if (found.country_code) {
                            handleCountryChange(found.country_code);
                          }
                        } else if (!selectedId) {
                          setClientName('');
                        }
                      }}
                      className="w-full text-xs font-medium border border-indigo-200 dark:border-indigo-700/60 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900 dark:text-white"
                    >
                      <option value="">-- Aucun (Campagne directe agence) --</option>
                      {agencyClients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} {c.company_name ? `(${c.company_name})` : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1">Libellé client personnalisé :</label>
                    <input
                      type="text"
                      value={clientName}
                      onChange={(e) => setClientName(e.target.value)}
                      placeholder="Nom affiché pour le client"
                      className="w-full text-xs border border-indigo-200 dark:border-indigo-700/60 rounded-lg px-2.5 py-2 bg-white dark:bg-slate-900 dark:text-white"
                    />
                  </div>
                </div>
                {(() => {
                  const selectedClient = agencyClients.find((c) => c.id === clientId);
                  if (!selectedClient) return null;
                  const feeBps = selectedClient.custom_fee_bps ?? selectedClient.default_fee_bps ?? 1000;
                  const cap = Number(selectedClient.budget_cap_minor || 0);
                  const overCap = cap > 0 && budgetTotalMinor > cap;
                  const estFee = Math.round((budgetTotalMinor * feeBps) / 10000);
                  const modeLabel =
                    selectedClient.billing_mode === 'client_direct'
                      ? 'Facturation directe client'
                      : selectedClient.billing_mode === 'retainer'
                      ? 'Forfait mensuel (Retainer)'
                      : 'Portefeuille Agence';
                  return (
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-indigo-900 dark:text-indigo-200 bg-white/80 dark:bg-slate-900/80 rounded-lg px-3 py-2 border border-indigo-100 dark:border-indigo-700/40">
                        <span>
                          <strong>Mode :</strong> {modeLabel} · <strong>Honoraires :</strong> {(feeBps / 100).toFixed(1)}% ({formatMoney(estFee, currency)})
                        </span>
                        <span className="font-mono font-bold">
                          Plafond client : {cap > 0 ? formatMoney(cap, selectedClient.currency || currency) : 'Illimité'}
                        </span>
                      </div>
                      {overCap && (
                        <div className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-700/50 rounded-lg px-2.5 py-1 font-semibold">
                          Attention : le budget de cette campagne ({formatMoney(budgetTotalMinor, currency)}) dépasse le plafond configuré pour ce client ({formatMoney(cap, selectedClient.currency || currency)}).
                        </div>
                      )}
                      <p className="text-[11px] text-indigo-800 dark:text-indigo-200 bg-white/70 dark:bg-slate-900/75 rounded-lg px-2.5 py-1 border border-indigo-100 dark:border-indigo-700/40">
                        Les statistiques de cette campagne seront automatiquement synchronisées sur le portail de suivi en direct du client.
                      </p>
                    </div>
                  );
                })()}
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 sm:gap-4">
              <div className="min-w-0">
                <label className="block text-[11px] sm:text-xs font-medium text-slate-700 mb-1 truncate">
                  Nom de la campagne
                </label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    setTitle(nextTitle);
                    setCreative((prev) => {
                      const exp = prev.expressCheckout;
                      if (exp?.sameNameAsCampaign && nextTitle.trim() !== (exp.title || '').trim()) {
                        return { ...prev, expressCheckout: { ...exp, sameNameAsCampaign: false } };
                      }
                      return prev;
                    });
                  }}
                  placeholder="Ex: Promo Rentrée"
                  className="w-full min-w-0 text-xs sm:text-sm border border-slate-300 rounded-lg px-2.5 sm:px-3 py-2 bg-white"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] sm:text-xs font-medium text-slate-700 mb-1 truncate">
                  Objectif principal
                </label>
                <select
                  value={objective}
                  onChange={(e) => setObjective(e.target.value as CampaignObjective)}
                  className="w-full min-w-0 text-xs sm:text-sm border border-slate-300 rounded-lg px-2 sm:px-3 py-2 bg-white truncate"
                >
                  <option value="traffic">Visites vers mon site ou WhatsApp</option>
                  <option value="leads">Recevoir des contacts intéressés</option>
                  <option value="sales">Ventes et commandes mesurées</option>
                  <option value="local_awareness">Faire connaître ma boutique locale</option>
                  <option value="visibility">Visibilité générale</option>
                  <option value="event_promo">Promotion d’un événement</option>
                  <option value="appointment">Prise de rendez-vous</option>
                </select>
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] sm:text-xs font-medium text-slate-700 mb-1 truncate">
                  Canal de diffusion
                </label>
                <select
                  value={channelType}
                  onChange={(e) => {
                    const ch = e.target.value as ChannelType;
                    setChannelType(ch);
                    if (ch === 'tiktok' || ch === 'youtube') {
                      if (creative.format === 'banner' || creative.format === 'image') {
                        setCreative((prev) => ({ ...prev, format: 'video' }));
                      }
                      if (ch === 'youtube') {
                        setBillingModel('CPV');
                        const packDef = ytConfig.packs.find((p) => p.id === ytPack) || ytConfig.packs[0];
                        if (packDef && !ytDraftHasCustomGoals) {
                          setYtTargetViews(packDef.defaultViews);
                          setYtTargetSubscribers(packDef.defaultSubscribers);
                          setYtTargetLikes(packDef.defaultLikes);
                          setYtTargetComments(packDef.defaultComments);
                        }
                        if (!creative.youtubeActionType) {
                          setCreative((prev) => ({
                            ...prev,
                            youtubeActionType: packDef?.defaultActionType || 'watch_and_sub',
                          }));
                        }
                      }
                    } else if (ch !== 'whatsapp_status' && billingModel === 'CPV') {
                      setBillingModel('CPC');
                    }
                  }}
                  className="w-full min-w-0 text-xs sm:text-sm border border-slate-300 rounded-lg px-2 sm:px-3 py-2 bg-white truncate"
                >
                  <option
                    value="whatsapp_status"
                    disabled={Boolean(!isAdminUser && channelStatus?.pausedChannels?.whatsapp_status)}
                  >
                    Statut WhatsApp (Publication assistée + WhatsAds P3){channelStatus?.pausedChannels?.whatsapp_status ? ' [En pause]' : ''}
                  </option>
                  <option
                    value="whatsapp_channel"
                    disabled={Boolean(!isAdminUser && channelStatus?.pausedChannels?.whatsapp_channel)}
                  >
                    Chaîne WhatsApp{channelStatus?.pausedChannels?.whatsapp_channel ? ' [En pause]' : ''}
                  </option>
                  <option
                    value="tiktok"
                    disabled={Boolean(!isAdminUser && channelStatus?.pausedChannels?.tiktok)}
                  >
                    TikTok (OAuth Proof P3, Vidéos 9:16 &amp; Lien en bio){channelStatus?.pausedChannels?.tiktok ? ' [En pause]' : ''}
                  </option>
                  <option
                    value="youtube"
                    disabled={Boolean(!isAdminUser && channelStatus?.pausedChannels?.youtube)}
                  >
                    YouTube Power-Boost (Vues ≥ {ytProtectionRules.minWatchSeconds}s, Abonnés &amp; Actions {ytProtectionRules.retentionDays}j){channelStatus?.pausedChannels?.youtube ? ' [En pause]' : ''}
                  </option>
                  <option
                    value="facebook"
                    disabled={Boolean(!isAdminUser && channelStatus?.pausedChannels?.facebook)}
                  >
                    Facebook{channelStatus?.pausedChannels?.facebook ? ' [En pause]' : ''}
                  </option>
                  <option
                    value="instagram"
                    disabled={Boolean(!isAdminUser && channelStatus?.pausedChannels?.instagram)}
                  >
                    Instagram{channelStatus?.pausedChannels?.instagram ? ' [En pause]' : ''}
                  </option>
                  <option
                    value="telegram"
                    disabled={Boolean(!isAdminUser && channelStatus?.pausedChannels?.telegram)}
                  >
                    Telegram{channelStatus?.pausedChannels?.telegram ? ' [En pause]' : ''}
                  </option>
                  <option
                    value="web_partner"
                    disabled={Boolean(!isAdminUser && channelStatus?.pausedChannels?.web_partner)}
                  >
                    Articles &amp; Sites partenaires (Réservation manuelle){channelStatus?.pausedChannels?.web_partner ? ' [En pause]' : ''}
                  </option>
                </select>
                {channelType === 'web_partner' && onOpenWebCampaignStudio && (
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] bg-violet-50 border border-violet-200 text-violet-900 rounded-lg px-2.5 py-1.5">
                    <span>
                      Pour des bannières/natives automatiques sur les sites équipés de <code className="font-mono">/whatsads.js</code>, utilisez le Web Campaign Studio.
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onOpenWebCampaignStudio({
                          name: title || creative.headline || undefined,
                          url:
                            creative.destinationUrl && creative.destinationUrl !== 'https://exemple-boutique.com'
                              ? creative.destinationUrl
                              : undefined,
                        })
                      }
                      className="px-2 py-1 rounded bg-violet-600 hover:bg-violet-500 text-white font-bold cursor-pointer shrink-0"
                    >
                      Ouvrir Web Studio →
                    </button>
                  </div>
                )}
                {!isAdminUser && (channelStatus?.campaignsLaunchPaused || channelStatus?.pausedChannels?.[channelType]) && (
                  <p className="mt-1.5 text-[11px] font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
                    {channelStatus?.campaignsLaunchPaused
                      ? 'La création de nouvelles campagnes est temporairement suspendue par la modération.'
                      : `Le canal « ${channelType} » est actuellement en maintenance par l’administration. Sélectionnez un autre canal actif.`}
                  </p>
                )}
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] sm:text-xs font-medium text-slate-700 mb-1 truncate">
                  Modèle de facturation
                </label>
                <select
                  value={billingModel}
                  onChange={(e) => {
                    const nextBm = e.target.value as BillingModel;
                    setBillingModel(nextBm);
                    const nextBmUpper = nextBm.toUpperCase();
                    unitPriceManuallyEditedRef.current = false;
                    pendingModelRateSyncRef.current = nextBmUpper;
                    setBudgetAutoAdjustedHint(null);
                    if (nextBmUpper === 'CPV' || nextBmUpper === 'CPM') {
                      if (channelType === 'youtube' && ytTargetViews < 1000) {
                        setYtTargetViews(1000);
                      }
                      const defaultScaleUnit =
                        nextBmUpper === 'CPV'
                          ? currency === 'EUR' || currency === 'USD'
                            ? 0.05
                            : currency === 'CAD'
                            ? 0.08
                            : 3.5
                          : currency === 'EUR' || currency === 'USD'
                          ? 1000
                          : currency === 'CAD'
                          ? 1200
                          : 2500;
                      setUnitPriceMinor(defaultScaleUnit);
                      const minB = nextBmUpper === 'CPV' ? Math.ceil(defaultScaleUnit * 1000) : Math.ceil(defaultScaleUnit);
                      if (budgetTotalMinor < minB) {
                        setBudgetTotalMinor(minB);
                        setBudgetAutoAdjustedHint(
                          `Budget ajusté automatiquement au minimum officiel ${nextBmUpper} (1 000 vues).`
                        );
                      }
                    }
                  }}
                  className="w-full min-w-0 text-xs sm:text-sm border border-slate-300 rounded-lg px-2 sm:px-3 py-2 bg-white truncate"
                >
                  <option value="CPC">
                    {channelType === 'tiktok'
                      ? 'Paiement par clic — Lien en bio / QR Vidéo (CPC)'
                      : channelType === 'youtube'
                      ? 'Paiement par clic — Lien en description YouTube / QR (CPC)'
                      : 'Paiement par clic (CPC)'}
                  </option>
                  {(channelType === 'whatsapp_status' || channelType === 'tiktok' || channelType === 'youtube') && (
                    <option value="CPV">
                      {channelType === 'tiktok'
                        ? 'Paiement par Vue Documentée WhatsAds TikTok P3 (CPV)'
                        : channelType === 'youtube'
                        ? `Paiement par Vue Vidéo YouTube ≥ ${ytProtectionRules.minWatchSeconds}s — P3 (CPV, hors Statut WA)`
                        : 'Paiement par Vue Documentée WhatsAds P3 (CPV)'}
                    </option>
                  )}
                  <option value="CPL">
                    {channelType === 'tiktok'
                      ? 'Paiement par contact reçu — Formulaire via bio TikTok (CPL)'
                      : channelType === 'youtube'
                      ? 'Paiement par action / contact — Like, Commentaire ou Lead YouTube (CPL)'
                      : 'Paiement par contact reçu (CPL)'}
                  </option>
                  <option value="CPA">
                    {channelType === 'tiktok'
                      ? 'Paiement par vente réalisée — Achat attribué TikTok (CPA)'
                      : channelType === 'youtube'
                      ? `Paiement par Abonné / Vente certifiée — Verrou Anti-Désabonnement ${ytProtectionRules.retentionDays}j (CPA)`
                      : 'Paiement par vente réalisée (CPA)'}
                  </option>
                  <option value="FORFAIT">
                    {channelType === 'tiktok'
                      ? 'Forfait Vidéo Sponsorisée encadrée (Prix fixe garanti)'
                      : channelType === 'youtube'
                      ? 'Forfait Vidéo / Placement YouTube encadré (Prix fixe garanti)'
                      : 'Forfait diffusion encadrée'}
                  </option>
                  <option value="HYBRIDE">
                    {channelType === 'tiktok'
                      ? 'Hybride TikTok (Base clic bio/QR + Bonus par vente)'
                      : channelType === 'youtube'
                      ? `Hybride YouTube (Vue/Clic + Bonus Abonné ${ytProtectionRules.retentionDays}j / Vente)`
                      : 'Hybride (Clic + Vente)'}
                  </option>
                  <option value="CPM">
                    {channelType === 'whatsapp_status' || channelType === 'tiktok' || channelType === 'youtube'
                      ? `Paiement pour 1 000 vues — Mode WhatsAds ${
                          channelType === 'tiktok' ? 'TikTok ' : channelType === 'youtube' ? 'YouTube ' : ''
                        }P3 Escrow (CPM)`
                      : 'Paiement pour 1 000 vues (CPM)'}
                  </option>
                  <option value="CPD">
                    Paiement par jour d’affichage actif — Preuve 24h (CPD · Coût par Jour)
                  </option>
                </select>
              </div>

              {(channelType === 'whatsapp_status' || channelType === 'tiktok' || channelType === 'youtube') &&
                ['CPV', 'CPM'].includes(billingModel) && (
                <div className="col-span-2 rounded-xl border border-emerald-500/40 bg-slate-950 text-white p-4 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold text-emerald-300">
                      {channelType === 'tiktok'
                        ? 'Protocole WhatsAds TikTok Proof P3 activé — Vues Documentées TikTok'
                        : channelType === 'youtube'
                        ? `Protocole WhatsAds YouTube Proof P3 activé — Vues Vidéo YouTube (≥ ${ytProtectionRules.minWatchSeconds}s)`
                        : 'Protocole WhatsAds P3 Escrow activé — Vues Documentées Statut WhatsApp'}
                    </span>
                    <span className="font-mono text-[11px] text-slate-300">
                      {channelType === 'tiktok'
                        ? 'Display API + Preuves complémentaires + Attribution séparée'
                        : channelType === 'youtube'
                        ? `Proof-of-Watch ≥ ${ytProtectionRules.minWatchSeconds}s · Forensics P3 · Verrou Anti-Désabonnement ${ytProtectionRules.retentionDays}j`
                        : 'Visuel officiel WhatsAds · Session éphémère · Delta Incrémental'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-relaxed">
                    {channelType === 'tiktok' ? (
                      <>
                        Les relevés vidéo TikTok (API Display autorisée + WhatsAds TikTok Mark + captures Analytics) sont évalués par notre moteur anti-fraude et classés en{' '}
                        <strong className="text-emerald-300">Vues TikTok rapportées &amp; documentées (Niveau P3)</strong> — jamais présentées comme des spectateurs humains certifiés, avec facturation strictement incrémentale et zéro crédit en cas de fraude.
                      </>
                    ) : channelType === 'youtube' ? (
                      <>
                        <strong className="text-rose-300">Important :</strong> Le CPV YouTube mesure uniquement les{' '}
                        <strong className="text-white">vues réelles sur la vidéo YouTube (≥ {ytProtectionRules.minWatchSeconds} secondes de lecture)</strong> et n’est{' '}
                        <strong className="text-rose-300">jamais lié aux vues sur le Statut WhatsApp</strong>. Chaque capture et relevé bénéficie du contrôle complet WhatsAds Proof P3 (SHA-256, dHash, anti-retouche et Control Room).
                      </>
                    ) : (
                      <>
                        Les éditeurs utilisent le visuel officiel généré par WhatsAds et soumettent des captures originales aux jalons programmés.
                        Les compteurs validés sont classés strictement en <strong className="text-emerald-300">Vues documentées (Niveau P3)</strong> — jamais facturés en cas de fraude ou d’anomalie.
                      </>
                    )}
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                        {channelType === 'tiktok'
                          ? 'Calendrier des relevés TikTok (snapshots)'
                          : channelType === 'youtube'
                          ? 'Calendrier des vérifications YouTube P3'
                          : 'Calendrier des captures justificatives'}
                      </label>
                      <select
                        value={worthSchedulePreset}
                        onChange={(e) =>
                          setWorthSchedulePreset(
                            e.target.value as 'standard_6h_18h_24h' | 'express_2h_12h_24h' | 'high_assurance'
                          )
                        }
                        className="w-full text-xs border border-slate-700 rounded-lg px-3 py-2 bg-slate-900 text-white"
                      >
                        <option value="standard_6h_18h_24h">Standard (T+6h · T+18h · T+24h)</option>
                        <option value="express_2h_12h_24h">Express (T+2h · T+12h · T+24h)</option>
                        <option value="high_assurance">Haute Assurance (T+4h · T+10h · T+18h · T+24h)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-300 mb-1">
                        Plafond max de vues facturables (optionnel)
                      </label>
                      <input
                        type="number"
                        min={10}
                        placeholder="Ex: 5000 (illimité dans le budget si vide)"
                        value={maxBillableViewsCap}
                        onChange={(e) => setMaxBillableViewsCap(e.target.value)}
                        className="w-full text-xs font-mono border border-slate-700 rounded-lg px-3 py-2 bg-slate-900 text-white placeholder:text-slate-500"
                      />
                    </div>
                  </div>
                </div>
              )}

              {channelType === 'youtube' && (
                <div className="col-span-2 rounded-xl border border-rose-500/40 bg-slate-950 text-white p-4 space-y-4 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-extrabold text-rose-300 block">
                        YouTube Power-Boost — Choix du Pack, Objectifs &amp; Calcul Prorata
                      </span>
                      <span className="text-[11px] text-slate-300">
                        Tarif Admin actif : <strong className="text-white font-mono">{formatMoney(ytConfig.pricePer1000ViewsMinor, currency)} / 1 000 vues</strong> (calcul au prorata exact ex : 1 200 ou 1 500 vues).
                      </span>
                    </div>
                    <span className="font-mono text-[10.5px] px-2 py-0.5 rounded bg-rose-500/20 border border-rose-400/30 text-rose-200">
                      Anti-Triche {ytProtectionRules.retentionDays}j + Forensics P3
                    </span>
                  </div>

                  {/* Step 1: Select Pack */}
                  <div className="space-y-2">
                    <label className="block text-[11px] font-bold text-slate-200">
                      1. Choisissez votre Pack YouTube *
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {ytConfig.packs.map((pack) => {
                        const isSelected = ytPack === pack.id;
                        return (
                          <button
                            key={pack.id}
                            type="button"
                            onClick={() => {
                              setYtPack(pack.id);
                              setYtTargetViews(pack.defaultViews);
                              setYtTargetSubscribers(pack.defaultSubscribers);
                              setYtTargetLikes(pack.defaultLikes);
                              setYtTargetComments(pack.defaultComments);
                              setCreative((prev) => ({
                                ...prev,
                                youtubeActionType: pack.defaultActionType,
                                youtubePack: pack.id,
                                youtubePackLabel: pack.label,
                              }));
                            }}
                            className={`text-left p-2.5 rounded-xl border transition-all ${
                              isSelected
                                ? 'border-rose-400 bg-rose-500/15 shadow-xs'
                                : 'border-slate-800 bg-slate-900/80 hover:border-slate-700'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-1.5">
                              <span className="font-bold text-white text-[11px] leading-snug">{pack.label}</span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-800 text-rose-300 font-mono text-[9.5px] shrink-0">
                                {pack.badge}
                              </span>
                            </div>
                            <p className="text-[10.5px] text-slate-400 mt-1 leading-snug">{pack.description}</p>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Step 2: URL & Primary Action */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                        Lien vidéo ou chaîne YouTube à promouvoir *
                      </label>
                      <input
                        type="url"
                        value={creative.youtubeVideoUrl || ''}
                        onChange={(e) =>
                          setCreative((prev) => ({
                            ...prev,
                            youtubeVideoUrl: e.target.value,
                            destinationUrl: !prev.destinationUrl || prev.destinationUrl === 'https://exemple-boutique.com' ? e.target.value : prev.destinationUrl,
                          }))
                        }
                        placeholder="https://www.youtube.com/watch?v=..."
                        className="w-full text-xs border border-slate-700 rounded-lg px-3 py-2 bg-slate-900 text-white placeholder:text-slate-500"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-200 mb-1">
                        Action prioritaire pour les éditeurs *
                      </label>
                      <select
                        value={creative.youtubeActionType || 'watch_and_sub'}
                        onChange={(e) =>
                          setCreative((prev) => ({
                            ...prev,
                            youtubeActionType: e.target.value as CreativeData['youtubeActionType'],
                          }))
                        }
                        className="w-full text-xs border border-slate-700 rounded-lg px-3 py-2 bg-slate-900 text-white"
                      >
                        <option value="views_30s">Vues Vidéo YouTube qualifiées (≥ {ytProtectionRules.minWatchSeconds}s Proof-of-Watch)</option>
                        <option value="subscribe">Abonnement chaîne certifié (Verrou {ytProtectionRules.retentionDays} jours)</option>
                        <option value="watch_and_sub">Pack Complet : Vue ≥ {ytProtectionRules.minWatchSeconds}s + Abonnement {ytProtectionRules.retentionDays}j + Likes + Commentaires</option>
                        <option value="like">Likes / Engagement vidéo authentique</option>
                        <option value="comment">Commentaire qualifié vérifié</option>
                      </select>
                    </div>
                  </div>

                  {/* Step 3: 4 Target Quantities with Admin Default Presets + Free Custom Input */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {/* Views */}
                    <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-bold text-white">Nombre de vues souhaitées (≥ {ytProtectionRules.minWatchSeconds}s)</label>
                        <span className="font-mono text-[10.5px] text-emerald-300 font-bold">
                          {formatMoney(ytViewsCostMinor, currency)}
                        </span>
                      </div>
                      <input
                        type="number"
                        min={['CPV', 'CPM'].includes(billingModel.toUpperCase()) ? 1000 : 0}
                        step={50}
                        value={ytTargetViews}
                        onChange={(e) => setYtTargetViews(Math.max(0, Math.round(Number(e.target.value))))}
                        onBlur={() => {
                          if (['CPV', 'CPM'].includes(billingModel.toUpperCase()) && ytTargetViews < 1000) {
                            setYtTargetViews(1000);
                          }
                        }}
                        className="w-full h-9 text-xs font-mono border border-slate-700 rounded-lg px-2.5 bg-slate-950 text-white"
                      />
                      <div className="flex flex-wrap gap-1">
                        {ytConfig.defaultViewQuantities.map((q) => (
                          <button
                            key={`v-${q}`}
                            type="button"
                            onClick={() => setYtTargetViews(q)}
                            className={`px-2 py-0.5 rounded text-[10.5px] font-mono font-bold border transition-colors ${
                              ytTargetViews === q
                                ? 'bg-rose-600 border-rose-500 text-white'
                                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {q.toLocaleString('fr-FR')}
                          </button>
                        ))}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Prorata : ({ytTargetViews.toLocaleString('fr-FR')} / 1 000) × {formatMoney(ytConfig.pricePer1000ViewsMinor, currency)}
                        {['CPV', 'CPM'].includes(billingModel.toUpperCase()) && ' · Min. officiel 1 000 vues'}
                      </div>
                    </div>

                    {/* Subscribers */}
                    <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-bold text-white">Nombre d’abonnés souhaités (Verrou {ytProtectionRules.retentionDays}j)</label>
                        <span className="font-mono text-[10.5px] text-emerald-300 font-bold">
                          {formatMoney(ytSubsCostMinor, currency)}
                        </span>
                      </div>
                      <input
                        type="number"
                        min={0}
                        step={5}
                        value={ytTargetSubscribers}
                        onChange={(e) => setYtTargetSubscribers(Math.max(0, Math.round(Number(e.target.value))))}
                        className="w-full h-9 text-xs font-mono border border-slate-700 rounded-lg px-2.5 bg-slate-950 text-white"
                      />
                      <div className="flex flex-wrap gap-1">
                        {ytConfig.defaultSubQuantities.map((q) => (
                          <button
                            key={`s-${q}`}
                            type="button"
                            onClick={() => setYtTargetSubscribers(q)}
                            className={`px-2 py-0.5 rounded text-[10.5px] font-mono font-bold border transition-colors ${
                              ytTargetSubscribers === q
                                ? 'bg-rose-600 border-rose-500 text-white'
                                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {q.toLocaleString('fr-FR')}
                          </button>
                        ))}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Tarif : {formatMoney(ytConfig.subscriberPriceMinor, currency)} / abonné maintenu {ytProtectionRules.retentionDays}j
                      </div>
                    </div>

                    {/* Likes */}
                    <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-bold text-white">Nombre de likes souhaités</label>
                        <span className="font-mono text-[10.5px] text-emerald-300 font-bold">
                          {formatMoney(ytLikesCostMinor, currency)}
                        </span>
                      </div>
                      <input
                        type="number"
                        min={0}
                        step={10}
                        value={ytTargetLikes}
                        onChange={(e) => setYtTargetLikes(Math.max(0, Math.round(Number(e.target.value))))}
                        className="w-full h-9 text-xs font-mono border border-slate-700 rounded-lg px-2.5 bg-slate-950 text-white"
                      />
                      <div className="flex flex-wrap gap-1">
                        {ytConfig.defaultLikeQuantities.map((q) => (
                          <button
                            key={`l-${q}`}
                            type="button"
                            onClick={() => setYtTargetLikes(q)}
                            className={`px-2 py-0.5 rounded text-[10.5px] font-mono font-bold border transition-colors ${
                              ytTargetLikes === q
                                ? 'bg-rose-600 border-rose-500 text-white'
                                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {q.toLocaleString('fr-FR')}
                          </button>
                        ))}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Tarif : {formatMoney(ytConfig.likePriceMinor, currency)} / like vérifié
                      </div>
                    </div>

                    {/* Comments */}
                    <div className="rounded-xl bg-slate-900/90 border border-slate-800 p-3 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-bold text-white">Nombre de commentaires souhaités</label>
                        <span className="font-mono text-[10.5px] text-emerald-300 font-bold">
                          {formatMoney(ytCommentsCostMinor, currency)}
                        </span>
                      </div>
                      <input
                        type="number"
                        min={0}
                        step={5}
                        value={ytTargetComments}
                        onChange={(e) => setYtTargetComments(Math.max(0, Math.round(Number(e.target.value))))}
                        className="w-full h-9 text-xs font-mono border border-slate-700 rounded-lg px-2.5 bg-slate-950 text-white"
                      />
                      <div className="flex flex-wrap gap-1">
                        {ytConfig.defaultCommentQuantities.map((q) => (
                          <button
                            key={`c-${q}`}
                            type="button"
                            onClick={() => setYtTargetComments(q)}
                            className={`px-2 py-0.5 rounded text-[10.5px] font-mono font-bold border transition-colors ${
                              ytTargetComments === q
                                ? 'bg-rose-600 border-rose-500 text-white'
                                : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                            }`}
                          >
                            {q.toLocaleString('fr-FR')}
                          </button>
                        ))}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Tarif : {formatMoney(ytConfig.commentPriceMinor, currency)} / commentaire qualifié
                      </div>
                    </div>
                  </div>

                  {/* Step 4: Prorata Summary Bar */}
                  <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/35 p-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="text-xs font-extrabold text-emerald-300">
                        Total calculé au prorata ({activeYtPackMeta?.label || ytPack}) :{' '}
                        <span className="font-mono text-white">{formatMoney(ytComputedTotalMinor, currency)}</span>
                      </div>
                      <div className="text-[10.5px] text-slate-300 font-mono">
                        {ytTargetViews.toLocaleString('fr-FR')} vues + {ytTargetSubscribers.toLocaleString('fr-FR')} abonnés +{' '}
                        {ytTargetLikes.toLocaleString('fr-FR')} likes + {ytTargetComments.toLocaleString('fr-FR')} commentaires
                      </div>
                    </div>
                    <label className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-200 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ytAutoSyncBudget}
                        onChange={(e) => setYtAutoSyncBudget(e.target.checked)}
                        className="rounded border-emerald-400 text-emerald-500"
                      />
                      Synchroniser automatiquement avec le budget
                    </label>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                    <div className="rounded-lg bg-slate-900/90 border border-slate-800 p-2.5 space-y-1">
                      <div className="font-bold text-amber-300">Distinction stricte CPV YouTube</div>
                      <p className="text-slate-300 leading-relaxed">
                        Le CPV de ce service mesure exclusivement les vues sur votre <strong>vidéo sur YouTube</strong> (≥ {ytProtectionRules.minWatchSeconds}s), et n’est <strong>pas lié aux vues sur le Statut WhatsApp</strong>.
                      </p>
                    </div>
                    <div className="rounded-lg bg-rose-950/50 border border-rose-500/30 p-2.5 space-y-1">
                      <div className="font-bold text-rose-300">Anti-Triche &amp; Pénalité de désabonnement {ytProtectionRules.retentionDays}j</div>
                      <p className="text-slate-200 leading-relaxed">
                        Si un utilisateur s’abonne pour toucher une rémunération puis se désabonne dans les <strong>{ytProtectionRules.retentionDays} jours</strong>, son Score de Confiance est rétrogradé (-{ytProtectionRules.unsubscribePenaltyPts} pts) et ses gains sont récupérés automatiquement.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {channelType === 'tiktok' && (
                <div className="col-span-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-900 text-white p-4 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold text-cyan-300">
                      Options de facturation &amp; suivi vérifié sur TikTok (7 objectifs)
                    </span>
                    <span className="font-mono text-[11px] text-rose-300">
                      API Display · Mark TikTok · Lien bio &amp; QR
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 text-[11px]">
                    <div className={`p-2.5 rounded-lg border ${billingModel === 'FORFAIT' ? 'border-cyan-400 bg-white/10' : 'border-slate-800 bg-slate-950/60'}`}>
                      <div className="font-bold text-white">Forfait Vidéo Sponsorisée</div>
                      <div className="text-slate-300 mt-0.5">Prix fixe garanti pour la vidéo 9:16 + lien bio + preuve vidéo publique vérifiable.</div>
                    </div>
                    <div className={`p-2.5 rounded-lg border ${billingModel === 'CPC' ? 'border-cyan-400 bg-white/10' : 'border-slate-800 bg-slate-950/60'}`}>
                      <div className="font-bold text-white">CPC (Lien en bio / QR)</div>
                      <div className="text-slate-300 mt-0.5">Vues vidéo 100 % gratuites ; vous payez uniquement chaque visiteur qui clique le lien bio ou scanne le QR.</div>
                    </div>
                    <div className={`p-2.5 rounded-lg border ${billingModel === 'HYBRIDE' ? 'border-cyan-400 bg-white/10' : 'border-slate-800 bg-slate-950/60'}`}>
                      <div className="font-bold text-white">Hybride (Clic + Vente)</div>
                      <div className="text-slate-300 mt-0.5">Motive vite les créateurs avec un gain au clic bio/QR + prime 5x à chaque commande validée.</div>
                    </div>
                    <div className={`p-2.5 rounded-lg border ${billingModel === 'CPL' ? 'border-cyan-400 bg-white/10' : 'border-slate-800 bg-slate-950/60'}`}>
                      <div className="font-bold text-white">CPL (Contact reçu)</div>
                      <div className="text-slate-300 mt-0.5">Facturé uniquement quand un spectateur TikTok soumet ses coordonnées après avoir ouvert le lien bio.</div>
                    </div>
                    <div className={`p-2.5 rounded-lg border ${billingModel === 'CPA' ? 'border-cyan-400 bg-white/10' : 'border-slate-800 bg-slate-950/60'}`}>
                      <div className="font-bold text-white">CPA (Vente réalisée)</div>
                      <div className="text-slate-300 mt-0.5">Risque zéro : vues et clics gratuits, rémunération déclenchée uniquement sur achat confirmé.</div>
                    </div>
                    <div className={`p-2.5 rounded-lg border ${['CPV', 'CPM'].includes(billingModel) ? 'border-emerald-400 bg-emerald-950/40' : 'border-slate-800 bg-slate-950/60'}`}>
                      <div className="font-bold text-emerald-300">CPV / CPM WhatsAds TikTok P3</div>
                      <div className="text-slate-300 mt-0.5">Relevés incrémentaux via API TikTok + TikTok Mark + antifraude local, plafonnés par votre budget séquestre.</div>
                    </div>
                  </div>
                </div>
              )}

              <div className="col-span-2 bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-emerald-600" />
                    Durée d'expiration de l'annonce (en jours) *
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {[1, 2, 3, 7, 14, 30].map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => setDurationDays(d)}
                        className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                          durationDays === d
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        {d === 1 ? '24h (1j)' : `${d}j`}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="number"
                    min={1}
                    max={365}
                    value={durationDays}
                    onChange={(e) => setDurationDays(Math.max(1, Math.min(365, Number(e.target.value) || 1)))}
                    className="w-28 text-sm font-mono font-bold border border-slate-300 rounded-lg px-3 py-1.5 bg-white"
                  />
                  <span className="text-[11px] font-mono text-slate-600 bg-white border border-slate-200 rounded-lg px-2.5 py-1">
                    Expire le : {new Date(Date.now() + durationDays * 24 * 3600 * 1000).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric' })}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">
                  {billingModel === 'CPD' || billingModel === 'FORFAIT' ? (
                    <>
                      Modèle <strong>{billingModel}</strong> sur {durationDays} jour(s) : le budget est structuré sur la durée choisie et chaque journée/forfait n’est libéré qu’après preuve de diffusion valide (0 preuve = 0 FCFA débloqué).
                    </>
                  ) : (
                    <>
                      <strong>Durée maximale ({durationDays}j) :</strong> si votre objectif ou budget est atteint à 100 % avant le {durationDays}e jour, la campagne se clôture automatiquement sans aucun dépassement ; sinon, tout reliquat non consommé à échéance reste protégé sur votre solde.{' '}
                      <span className="text-emerald-700 font-semibold">
                        Fenêtre solidaire anti-monopole :{' '}
                        {['CPV', 'CPM'].includes(billingModel)
                          ? channelType === 'whatsapp_status'
                            ? durationDays <= 3
                              ? '18h'
                              : '24h'
                            : durationDays <= 3
                            ? '12h'
                            : '18h'
                          : durationDays <= 2
                          ? '6h'
                          : '12h'}{' '}
                        (65 % / 60 % dès 2 éditeurs).
                      </span>
                    </>
                  )}
                </p>
                {durationDays > 1 && (
                  <p className="text-[11px] text-slate-500">
                    Les statuts WhatsApp durent 24h : les éditeurs disposent de l’option « Renouvellement automatique 24h » jusqu’à clôture ou expiration.
                  </p>
                )}
              </div>
              <div className="col-span-2 bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-xl p-3.5">
                <label className="flex items-start gap-2.5 text-xs text-slate-800 dark:text-slate-100 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isFlashBrief}
                    onChange={(e) => setIsFlashBrief(e.target.checked)}
                    className="mt-0.5 rounded border-amber-400 text-amber-600 focus:ring-amber-500"
                  />
                  <span className="space-y-0.5">
                    <span className="font-bold flex items-center gap-1.5 text-amber-900 dark:text-amber-300">
                      <Zap className="w-3.5 h-3.5 text-amber-600" />
                      Flash Brief Urgent (alerte temps réel)
                    </span>
                    <span className="block text-[11px] text-slate-600 dark:text-slate-300">
                      Envoie instantanément une notification et une alerte WebSocket aux éditeurs actifs de la zone sélectionnée dès le lancement.
                    </span>
                  </span>
                </label>
              </div>
            </div>

            {mode === 'advanced' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-2">
                  <input
                    type="checkbox"
                    checked={isLocalBusiness}
                    onChange={(e) => setIsLocalBusiness(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  Publicité locale avec QR Code en boutique
                </label>
                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer pt-4">
                  <input
                    type="checkbox"
                    checked={isLiveCampaign}
                    onChange={(e) => setIsLiveCampaign(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  Campagne en direct (places limitées : {liveQuotaLimit})
                </label>
              </div>
            )}
            </>
            )}
          </div>

          {/* Creative Editor + Smart Creative Studio */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => toggleSection('creative')}
                aria-expanded={openSections.creative}
                className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer group"
              >
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900">Votre annonce &amp; Assistant d’écriture</h3>
                  {!openSections.creative && (
                    <p className="text-xs text-slate-500 mt-0.5 truncate">
                      {creative.headline || creative.expressCheckout?.title || 'Aucun titre renseigné'}
                      {creative.expressCheckout?.enabled && creative.expressCheckout.mode !== 'external_link'
                        ? ' · Produit express actif'
                        : ''}
                    </p>
                  )}
                </div>
                <span className="w-8 h-8 rounded-lg bg-slate-100 group-hover:bg-slate-200 flex items-center justify-center text-slate-600 shrink-0 transition-colors">
                  {openSections.creative ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
              </button>
              {openSections.creative && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={aiLoading}
                    onClick={() => handleRunStudioAi('variants')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    {aiLoading ? 'Rédaction en cours...' : 'Proposer 3 idées de texte'}
                  </button>
                </div>
              )}
            </div>

            {openSections.creative && (
            <>

            {channelType === 'tiktok' && (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 border border-slate-200">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-slate-900 flex items-center gap-1.5">
                    <Video className="w-3.5 h-3.5 text-slate-700 shrink-0" />
                    <span>Mode de création TikTok</span>
                  </div>
                  <p className="text-[11px] text-slate-600 mt-0.5 leading-relaxed">
                    {creative.tiktokBriefMode === 'creator_ugc'
                      ? 'Brief Créateur (UGC) : vous envoyez vos photos produit, votre message et vos consignes ; le créateur tourne et monte la vidéo 9:16 avec un storyboard en 3 scènes.'
                      : 'Vidéo prête (Relais) : vous fournissez déjà votre vidéo verticale 9:16 ou visuel prêt ; le créateur la publie telle quelle avec votre lien en bio.'}
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg shrink-0">
                  <button
                    type="button"
                    onClick={() => setCreative((prev) => ({ ...prev, tiktokBriefMode: 'ready_video' }))}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      (creative.tiktokBriefMode || 'ready_video') === 'ready_video'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Vidéo prête
                  </button>
                  <button
                    type="button"
                    onClick={() => setCreative((prev) => ({ ...prev, tiktokBriefMode: 'creator_ugc' }))}
                    className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap ${
                      creative.tiktokBriefMode === 'creator_ugc'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Brief Créateur (UGC)
                  </button>
                </div>
              </div>
            )}

            {aiError && (
              <div className="bg-amber-50 border border-amber-200 text-amber-900 text-xs rounded-lg p-2.5">
                {aiError}
              </div>
            )}

            {aiResult && (
              <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between text-slate-500">
                  <span>{aiResult.suggestions.summaryNote}</span>
                  <span className="font-mono">Quota restant : {aiResult.quotaRemaining}/20</span>
                </div>
                <div className="grid grid-cols-1 gap-2">
                  {aiResult.suggestions.variants.map((v, i) => (
                    <div key={i} className="bg-white border border-slate-200 rounded-lg p-2.5 flex items-start justify-between gap-3">
                      <div>
                        <p className="font-semibold text-slate-900">{v.headline}</p>
                        <p className="text-slate-600 mt-0.5">{v.bodyText}</p>
                        <p className="text-emerald-700 font-medium mt-1">Bouton d’action : {v.ctaText}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setCreative((prev) => ({
                            ...prev,
                            headline: v.headline,
                            bodyText: v.bodyText,
                            ctaText: v.ctaText,
                          }))
                        }
                        className="px-2.5 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded text-xs font-medium shrink-0"
                      >
                        Appliquer
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Marque / Commerçant</label>
                <input
                  type="text"
                  value={creative.brandName}
                  onChange={(e) => setCreative({ ...creative, brandName: e.target.value })}
                  className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Format créatif</label>
                <select
                  value={creative.format}
                  onChange={(e) => setCreative({ ...creative, format: e.target.value as AdFormat })}
                  className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2 bg-white"
                >
                  <option value="story_status">Story / Statut (9:16)</option>
                  <option value="image">Image (4:3 / 1:1)</option>
                  <option value="text_image">Texte + Image</option>
                  <option value="video">Vidéo</option>
                  <option value="banner">Bannière Web</option>
                  <option value="social_post">Publication Sociale</option>
                  <option value="qr_code">QR Code Boutique</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Titre publicitaire</label>
              <input
                type="text"
                value={creative.headline}
                onChange={(e) => {
                  const nextHeadline = e.target.value;
                  setCreative((prev) => {
                    const exp = prev.expressCheckout;
                    if (exp?.sameNameAsCampaign && nextHeadline.trim() !== (exp.title || '').trim()) {
                      return {
                        ...prev,
                        headline: nextHeadline,
                        expressCheckout: { ...exp, sameNameAsCampaign: false },
                      };
                    }
                    return { ...prev, headline: nextHeadline };
                  });
                }}
                placeholder="Ex: -20% sur nos paniers artisanaux ce week-end"
                className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">Corps du message</label>
              <textarea
                rows={3}
                value={creative.bodyText}
                onChange={(e) => setCreative({ ...creative, bodyText: e.target.value })}
                placeholder="Décrivez clairement votre offre, le lieu ou l’avantage client..."
                className="w-full text-sm border border-slate-300 rounded-lg px-3 py-2"
              />
            </div>

            <div className="grid grid-cols-1 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Texte du bouton d’action</label>
                <input
                  type="text"
                  value={creative.ctaText}
                  onChange={(e) => setCreative({ ...creative, ctaText: e.target.value })}
                  className="w-full sm:max-w-sm text-sm border border-slate-300 rounded-lg px-3 py-2"
                />
              </div>
              <ExpressProductEditor
                value={creative.expressCheckout}
                currency={currency}
                destinationUrl={creative.destinationUrl}
                adMediaUrl={creative.mediaUrl}
                adHeadline={creative.headline}
                adBody={creative.bodyText}
                campaignTitle={title}
                clientId={clientId || undefined}
                clientName={agencyClients.find((c) => c.id === clientId)?.name}
                stageInBrowserVault
                onOpenMediaPicker={(target) => {
                  setMediaPickerTarget(target);
                  setShowMediaChoiceModal(true);
                }}
                onChange={(next) =>
                  setCreative((prev) => ({
                    ...prev,
                    expressCheckout: next,
                    ...(next.enabled && next.mode !== 'external_link' && next.sameNameAsCampaign && next.title.trim()
                      ? { headline: next.title }
                      : {}),
                    ...(next.enabled && next.mode === 'instant_product' && next.externalBuyUrl
                      ? { destinationUrl: next.externalBuyUrl }
                      : {}),
                  }))
                }
                onDestinationUrlChange={(url) =>
                  setCreative((prev) => ({ ...prev, destinationUrl: url }))
                }
              />
              {(() => {
                const exp = creative.expressCheckout;
                const isExpOn = Boolean(exp?.enabled && exp.mode !== 'external_link');
                const hasRealUrl = Boolean(
                  creative.destinationUrl &&
                    creative.destinationUrl.trim() &&
                    creative.destinationUrl.trim() !== 'https://exemple-boutique.com'
                );
                const isExtOn =
                  !isExpOn &&
                  (exp?.externalLinkEnabled === undefined ? hasRealUrl : Boolean(exp?.externalLinkEnabled));
                if (!isExtOn && !(isExpOn && exp?.mode === 'hybrid')) return null;
                if (!hasRealUrl) return null;
                return (
                  <LandingPageIntelCard
                    destinationUrl={creative.destinationUrl}
                    adHeadline={creative.headline}
                    adBody={creative.bodyText}
                    ctaText={creative.ctaText}
                  />
                );
              })()}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Média publicitaire (Image, Audio/Musique ou Vidéo)</label>
                <div className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={creative.mediaUrl}
                      onChange={(e) => {
                        const nextUrl = e.target.value;
                        setCreative((prev) => ({
                          ...prev,
                          mediaUrl: nextUrl,
                          compiledVideoUrl: undefined,
                          studioAssetIds: undefined,
                          studioTextBaked: undefined,
                          mediaWidth: undefined,
                          mediaHeight: undefined,
                          mediaDurationSec: undefined,
                        }));
                      }}
                      placeholder="https://... ou cliquez sur Média"
                      className="flex-1 min-w-0 text-sm border border-slate-300 rounded-lg px-3 py-2"
                    />
                    <input
                      ref={mediaFileInputRef}
                      type="file"
                      accept="image/*,video/*,audio/*"
                      onChange={handleMediaFileUpload}
                      disabled={mediaUploading}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={mediaUploading}
                      onClick={() => {
                        setMediaPickerTarget('ad');
                        setShowMediaChoiceModal(true);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold rounded-lg cursor-pointer shrink-0 whitespace-nowrap transition-colors"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                      {mediaUploading ? 'Envoi...' : 'Média'}
                    </button>
                  </div>
                  {creative.mediaUrl && (
                    <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-slate-50 border border-slate-200">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        {creative.mediaType === 'video' ? (
                          <StudioProtectedVideo
                            src={creative.mediaUrl}
                            preload="metadata"
                            playsInline
                            muted
                            controlsList="nodownload"
                            disablePictureInPicture
                            onContextMenu={(e) => e.preventDefault()}
                            onLoadedData={(e) => {
                              try {
                                if (e.currentTarget.currentTime === 0) e.currentTarget.currentTime = 0.25;
                              } catch {}
                            }}
                            className="w-10 h-10 rounded object-cover border border-slate-200 shrink-0"
                          />
                        ) : creative.mediaType === 'audio' ? (
                          <StudioProtectedAudio
                            src={creative.mediaUrl}
                            controls
                            controlsList="nodownload"
                            onContextMenu={(e) => e.preventDefault()}
                            className="h-8 max-w-[210px]"
                          />
                        ) : (
                          <StudioProtectedImage
                            src={creative.mediaUrl}
                            alt="Aperçu média"
                            draggable={false}
                            onContextMenu={(e) => e.preventDefault()}
                            className="w-10 h-10 rounded object-cover border border-slate-200 shrink-0 select-none"
                          />
                        )}
                        <span className="text-[11px] font-medium text-emerald-700 truncate">
                          {isVaultUrl(creative.mediaUrl)
                            ? 'Brouillon local (0 Mo serveur) · Stockage Cloud 30j dès lancement'
                            : creative.mediaType === 'video'
                            ? 'Vidéo prête pour diffusion'
                            : creative.mediaType === 'audio'
                            ? 'Audio / Musique (mixage vidéo)'
                            : 'Visuel prêt pour diffusion'}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setCreative((prev) => ({
                            ...prev,
                            mediaUrl: '',
                            compiledVideoUrl: undefined,
                            studioAssetIds: undefined,
                            studioTextBaked: undefined,
                            mediaWidth: undefined,
                            mediaHeight: undefined,
                            mediaDurationSec: undefined,
                            mediaSizeBytes: undefined,
                          }))
                        }
                        className="p-1 text-slate-400 hover:text-rose-600 rounded"
                        title="Retirer le média"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                  {creative.audioUrl && creative.mediaType !== 'audio' && (
                    <div className="flex items-center justify-between gap-2 p-2 rounded-lg bg-emerald-50 border border-emerald-200">
                      <div className="flex items-center gap-2 min-w-0 flex-1">
                        <Music2 className="w-4 h-4 text-emerald-700 shrink-0" />
                        <span className="text-[11px] font-semibold text-emerald-900 truncate">
                          {creative.audioTitle || 'Musique Studio Créa associée'}
                        </span>
                      </div>
                      <StudioProtectedAudio
                        src={creative.audioUrl}
                        controls
                        controlsList="nodownload"
                        onContextMenu={(e) => e.preventDefault()}
                        className="h-7 max-w-[155px] shrink-0"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setCreative((prev) => ({
                            ...prev,
                            audioUrl: undefined,
                            audioTitle: undefined,
                            audioAssetId: undefined,
                          }))
                        }
                        className="p-1 text-emerald-700 hover:text-rose-600 rounded"
                        title="Retirer la musique"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                  <p className="text-[11px] text-slate-500">
                    Créez votre visuel ou vidéo dans <strong>Studio Créa</strong> (filigrané en brouillon ; téléchargement unique 1x débloqué après publication, son mixé dans la vidéo uniquement).
                  </p>
                </div>
              </div>
              <div className="space-y-1.5">
                <LanguageMultiSelector
                  label="Langue(s) de l’annonce & créateurs"
                  selectedLanguages={creative.languages && creative.languages.length > 0 ? creative.languages : [creative.language || 'fr']}
                  primaryLanguage={creative.language || 'fr'}
                  onChangeLanguages={(nextLangs, nextPrimary) => {
                    const clean = nextLangs.filter((l) => l !== 'ALL');
                    const primary = nextPrimary !== 'ALL' ? nextPrimary : (clean[0] || 'fr');
                    setCreative((prev) => ({
                      ...prev,
                      language: primary,
                      languages: clean.length > 0 ? clean : [primary],
                    }));
                  }}
                  targetCountries={targetCountries}
                  open={creativeLanguageExplorerOpen}
                  onOpenChange={setCreativeLanguageExplorerOpen}
                />
                {creative.languages && creative.languages.length > 1 && (
                  <LanguageChipsBar
                    selectedLanguages={creative.languages}
                    onChangeLanguages={(nextLangs, nextPrimary) => {
                      const clean = nextLangs.filter((l) => l !== 'ALL');
                      const primary = nextPrimary !== 'ALL' ? nextPrimary : (clean[0] || 'fr');
                      setCreative((prev) => ({
                        ...prev,
                        language: primary,
                        languages: clean.length > 0 ? clean : [primary],
                      }));
                    }}
                    onOpenSelector={() => setCreativeLanguageExplorerOpen(true)}
                  />
                )}
              </div>
            </div>

            {channelType === 'tiktok' && (
              <div className="border border-slate-200 bg-slate-50/70 rounded-xl p-4 space-y-3 text-xs">
                {creative.tiktokBriefMode === 'creator_ugc' && (
                  <>
                    <div className="grid grid-cols-2 gap-3">
                      <div className="min-w-0">
                        <label className="block font-semibold text-slate-700 mb-1 truncate">Format vidéo souhaité</label>
                        <select
                          value={creative.tiktokUgcFormat || 'face_cam'}
                          onChange={(e) =>
                            setCreative((prev) => ({
                              ...prev,
                              tiktokUgcFormat: e.target.value as CreativeData['tiktokUgcFormat'],
                            }))
                          }
                          className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                        >
                          <option value="face_cam">Face caméra (témoignage)</option>
                          <option value="product_demo">Démo produit en main</option>
                          <option value="green_screen">Fond vert sur mes photos</option>
                          <option value="street_interview">Micro-trottoir / terrain</option>
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label className="block font-semibold text-slate-700 mb-1 truncate">Durée cible</label>
                        <select
                          value={creative.tiktokUgcDurationSec || 20}
                          onChange={(e) =>
                            setCreative((prev) => ({
                              ...prev,
                              tiktokUgcDurationSec: Number(e.target.value),
                            }))
                          }
                          className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                        >
                          <option value={15}>15 secondes (rapide)</option>
                          <option value={20}>20 secondes (recommandé)</option>
                          <option value={30}>30 secondes (détaillé)</option>
                          <option value={45}>45 secondes (storytelling)</option>
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Langue / ton souhaité</label>
                        <input
                          type="text"
                          value={creative.tiktokUgcLanguage ?? 'Français'}
                          onChange={(e) =>
                            setCreative((prev) => ({ ...prev, tiktokUgcLanguage: e.target.value }))
                          }
                          placeholder="Ex: Français naturel, Fon, Wolof..."
                          className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-slate-700 mb-1">Photos d’appui (max 4)</label>
                        <div className="flex flex-wrap items-center gap-2">
                          {(creative.tiktokUgcSourceAssets || []).map((asset, idx) => (
                            <div key={idx} className="relative w-10 h-10 rounded-lg overflow-hidden border border-slate-300 bg-white">
                              <img src={asset.url} alt={asset.label || 'Ressource'} className="w-full h-full object-cover" />
                              <button
                                type="button"
                                onClick={() =>
                                  setCreative((prev) => ({
                                    ...prev,
                                    tiktokUgcSourceAssets: (prev.tiktokUgcSourceAssets || []).filter((_, i) => i !== idx),
                                  }))
                                }
                                className="absolute top-0 right-0 bg-slate-900/80 text-white p-0.5 rounded-bl"
                                title="Retirer"
                              >
                                <X className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          ))}
                          {(creative.tiktokUgcSourceAssets || []).length < 4 && (
                            <label className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-dashed border-slate-300 bg-white hover:bg-slate-100 text-slate-700 font-semibold cursor-pointer">
                              <Plus className="w-3.5 h-3.5" />
                              <span>Photo produit</span>
                              <input
                                type="file"
                                accept="image/*"
                                onChange={handleUgcAssetUpload}
                                disabled={mediaUploading}
                                className="hidden"
                              />
                            </label>
                          )}
                        </div>
                      </div>
                    </div>

                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">
                        Conditions &amp; règles de tournage pour le créateur
                      </label>
                      <textarea
                        rows={2}
                        value={creative.tiktokUgcConditions || ''}
                        onChange={(e) =>
                          setCreative((prev) => ({ ...prev, tiktokUgcConditions: e.target.value }))
                        }
                        placeholder="Ex: Montrer le produit dès les 3 premières secondes, citer le prix, ne pas promettre de remboursement..."
                        className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                      />
                    </div>
                  </>
                )}

                <div className="space-y-2.5 pt-1">
                  {creative.tiktokBriefMode === 'creator_ugc' && (
                    <label className="flex items-start gap-2 text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={Boolean(creative.tiktokUgcRequirePreApproval)}
                        onChange={(e) =>
                          setCreative((prev) => ({ ...prev, tiktokUgcRequirePreApproval: e.target.checked }))
                        }
                        className="mt-0.5 rounded border-slate-300 text-emerald-600 shrink-0"
                      />
                      <span className="leading-relaxed">
                        <strong>Pré-validation brouillon (24h)</strong> — Le créateur dépose son montage privé dans WhatsAds avant de poster sur TikTok. Vous avez 24h pour approuver ou demander une retouche (validation automatique passé 24h sans réponse).
                      </span>
                    </label>
                  )}
                  <label className="flex items-start gap-2 text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={creative.tiktokEnableCommentCode !== false}
                      onChange={(e) =>
                        setCreative((prev) => ({ ...prev, tiktokEnableCommentCode: e.target.checked }))
                      }
                      className="mt-0.5 rounded border-slate-300 text-emerald-600 shrink-0"
                    />
                    <span className="leading-relaxed">
                      <strong>Code épinglé en 1er commentaire</strong> — WhatsAds génère un code unique par créateur (ex. <code className="font-mono text-[10px] bg-white px-1 py-0.5 rounded border border-slate-200">AMIN-4F9A</code>). Le créateur l’épingle manuellement en 1er commentaire sur TikTok (car TikTok ne permet pas l’épinglage par API) ; vous cliquez « +1 client » dès qu’un prospect le cite.
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={creative.tiktokWhatsappBridge !== false}
                      onChange={(e) =>
                        setCreative((prev) => ({ ...prev, tiktokWhatsappBridge: e.target.checked }))
                      }
                      className="mt-0.5 rounded border-slate-300 text-emerald-600 shrink-0"
                    />
                    <span className="leading-relaxed">
                      <strong>Pont WhatsApp pré-rempli</strong> — Si votre lien de destination pointe vers WhatsApp, le message client s’ouvre pré-rempli avec le code du créateur pour attribuer automatiquement le prospect ou la vente.
                    </span>
                  </label>
                </div>

                <details className="rounded-lg bg-white border border-slate-200 px-3 py-2 text-[11px] text-slate-600">
                  <summary className="font-bold text-slate-800 cursor-pointer select-none">
                    Comment se déroule la diffusion côté créateur et le suivi WhatsAds ?
                  </summary>
                  <ol className="mt-2 space-y-1 list-decimal pl-4 leading-relaxed">
                    <li>
                      <strong>Bio + Sticker QR PNG :</strong> Comme TikTok ne rend pas les liens cliquables en légende, chaque créateur place son lien court <code className="font-mono">/t/...</code> en bio et peut incruster le Sticker QR transparent fourni par WhatsAds sur sa vidéo.
                    </li>
                    <li>
                      <strong>1er commentaire épinglé :</strong> L’éditeur copie le commentaire prêt à l’emploi contenant son code unique et l’épingle manuellement tout en haut des commentaires de sa vidéo.
                    </li>
                    <li>
                      <strong>Suivi 3 couches :</strong> WhatsAds sépare strictement les vues TikTok rapportées (Display API v2 + captures R2) des clics et leads attribués (/t/..., Pont WhatsApp et bouton +1 client). Sur YouTube, ce mécanisme n’est pas nécessaire car les liens sont cliquables nativement et la campagne booste directement votre vidéo YouTube (≥ 30s).
                    </li>
                  </ol>
                </details>
              </div>
            )}

            {/* A/B Creative Testing Builder (2-3 variants + 80% Auto-Allocation) */}
            <div className="border-t border-slate-100 pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-900 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={abEnabled}
                    onChange={(e) => setAbEnabled(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <Layers className="w-4 h-4 text-emerald-600" />
                  <span>Tests A/B automatisés de créations (Variantes A / B / C)</span>
                </label>
                {abEnabled && (
                  <label className="flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg cursor-pointer">
                    <input
                      type="checkbox"
                      checked={abAutoAllocate}
                      onChange={(e) => setAbAutoAllocate(e.target.checked)}
                      className="rounded border-emerald-400 text-emerald-600"
                    />
                    <span>Allouer 80 % du budget à la variante gagnante</span>
                  </label>
                )}
              </div>

              {abEnabled && (
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-3 text-xs">
                  <div className="text-[11px] text-slate-600">
                    La variante <strong>A (Contrôle)</strong> utilise le visuel et texte principal ci-dessus. Ajoutez 1 ou 2 variantes B/C pour mesurer le taux de clic et de conversion réel :
                  </div>
                  {abVariants.map((v, idx) => (
                    <div key={idx} className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded">
                          Variante {v.variantLabel}
                        </span>
                        {abVariants.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setAbVariants((prev) => prev.filter((_, i) => i !== idx))}
                            className="text-[11px] text-rose-600 hover:underline"
                          >
                            Retirer
                          </button>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <input
                          type="text"
                          value={v.headline}
                          onChange={(e) =>
                            setAbVariants((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, headline: e.target.value } : item))
                            )
                          }
                          placeholder="Titre accroche variante (ex: Livraison offerte 24h)"
                          className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                        />
                        <input
                          type="text"
                          value={v.ctaText}
                          onChange={(e) =>
                            setAbVariants((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, ctaText: e.target.value } : item))
                            )
                          }
                          placeholder="Bouton d’action (CTA)"
                          className="text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                        />
                      </div>
                      <input
                        type="text"
                        value={v.bodyText}
                        onChange={(e) =>
                          setAbVariants((prev) =>
                            prev.map((item, i) => (i === idx ? { ...item, bodyText: e.target.value } : item))
                          )
                        }
                        placeholder="Texte alternatif ou angle marketing..."
                        className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5"
                      />
                      <div className="flex items-center gap-2">
                        <input
                          type="text"
                          value={v.mediaUrl}
                          onChange={(e) =>
                            setAbVariants((prev) =>
                              prev.map((item, i) => (i === idx ? { ...item, mediaUrl: e.target.value } : item))
                            )
                          }
                          placeholder="URL image/vidéo alternative (optionnel)"
                          className="flex-1 text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 font-mono"
                        />
                        <button
                          type="button"
                          onClick={() => void handleOpenStudioLibrary(idx)}
                          className="px-2.5 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-[11px] font-semibold shrink-0"
                        >
                          Studio Créa
                        </button>
                      </div>
                    </div>
                  ))}
                  {abVariants.length < 2 && (
                    <button
                      type="button"
                      onClick={() =>
                        setAbVariants((prev) => [
                          ...prev,
                          { variantLabel: 'C', headline: '', bodyText: '', ctaText: 'Découvrir', mediaUrl: '' },
                        ])
                      }
                      className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-xs font-semibold text-slate-700"
                    >
                      + Ajouter Variante C
                    </button>
                  )}
                </div>
              )}
            </div>

            {/* Ethical Retargeting & eCommerce / WhatsApp Catalog CAPI Connector */}
            <div className="border-t border-slate-100 pt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <Repeat className="w-3.5 h-3.5 text-emerald-600" />
                  Retargeting Éthique (Audience déjà engagée)
                </div>
                <select
                  value={retargetSourceCampaignId}
                  onChange={(e) => setRetargetSourceCampaignId(e.target.value)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                >
                  <option value="">-- Nouvelle audience (pas de retargeting) --</option>
                  {retargetingAudiences.map((aud) => (
                    <option key={aud.campaignId} value={aud.campaignId}>
                      {aud.campaignTitle} ({aud.engagedAudienceSize} clics/contacts · {aud.countryCode})
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-slate-500">
                  Recible sans données nominatives les segments géographiques &amp; éditeurs ayant généré vos précédents clics validés.
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                <div className="font-bold text-slate-800 flex items-center gap-1.5">
                  <ShoppingBag className="w-3.5 h-3.5 text-emerald-600" />
                  Connecteur eCommerce &amp; WhatsApp Catalog (CAPI)
                </div>
                <select
                  value={ecomPlatform}
                  onChange={(e) => setEcomPlatform(e.target.value as typeof ecomPlatform)}
                  className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-2 bg-white"
                >
                  <option value="none">Lien web standard (sans connecteur eCommerce)</option>
                  <option value="whatsapp_catalog">WhatsApp Business Catalog</option>
                  <option value="shopify">Shopify (Webhook CAPI Server-to-Server)</option>
                  <option value="woocommerce">WooCommerce (Hook PHP CAPI)</option>
                </select>
                {ecomPlatform !== 'none' && (
                  <div className="grid grid-cols-1 gap-1.5">
                    <input
                      type="url"
                      value={ecomStoreUrl}
                      onChange={(e) => setEcomStoreUrl(e.target.value)}
                      placeholder={
                        ecomPlatform === 'whatsapp_catalog'
                          ? 'https://wa.me/c/229...'
                          : 'https://maboutique.com'
                      }
                      className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white"
                    />
                    <input
                      type="text"
                      value={ecomProductRef}
                      onChange={(e) => setEcomProductRef(e.target.value)}
                      placeholder="Réf produit / Collection (optionnel)"
                      className="w-full text-xs border border-slate-300 rounded-lg px-2.5 py-1.5 bg-white font-mono"
                    />
                  </div>
                )}
              </div>
            </div>
            </>
            )}
          </div>

          {/* Zone, Budget & Targeting */}
          <div className={`bg-white border border-slate-200 rounded-xl p-5 space-y-4 ${highlightRemaining ? 'ring-4 ring-emerald-500 bg-emerald-50/20 shadow-xl animate-pulse' : ''}`}>
            <button
              type="button"
              onClick={() => toggleSection('budget')}
              aria-expanded={openSections.budget}
              className="w-full flex items-center justify-between gap-3 text-left cursor-pointer group"
            >
              <div className="min-w-0">
                <h3 className="text-sm font-bold text-slate-900">Pays, Budget &amp; Tarification</h3>
                {!openSections.budget && (
                  <p className="text-xs text-slate-500 mt-0.5 truncate">
                    {countryCode} · {formatMoney(budgetTotalMinor, currency)} · {durationDays} jour(s) · {billingModel}
                  </p>
                )}
              </div>
              <span className="w-8 h-8 rounded-lg bg-slate-100 group-hover:bg-slate-200 flex items-center justify-center text-slate-600 shrink-0 transition-colors">
                {openSections.budget ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
              </span>
            </button>

            {openSections.budget && (
            <>

            {isAdminUser && (
              <div className="bg-slate-900 text-white rounded-xl p-3.5 space-y-2">
                <div className="text-xs font-bold text-emerald-300">Option Administrateur : Mode de paiement</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setSkipPayment(false)}
                    className={`px-3 py-2 rounded-lg font-semibold border text-left transition-colors ${
                      !skipPayment
                        ? 'bg-emerald-600 border-emerald-500 text-white'
                        : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    Payer depuis le portefeuille (Standard)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSkipPayment(true)}
                    className={`px-3 py-2 rounded-lg font-semibold border text-left transition-colors ${
                      skipPayment
                        ? 'bg-emerald-600 border-emerald-500 text-white'
                        : 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                    }`}
                  >
                    Sans payer (Campagne Admin gratuite / sponsorisée)
                  </button>
                </div>
                {skipPayment && (
                  <p className="text-[11px] text-slate-300">
                    Aucun solde ne sera débité de votre portefeuille Admin. Mettez budget = 0 et prix unitaire = 0 pour une annonce 100% gratuite, ou définissez un budget sponsorisé par la plateforme.
                  </p>
                )}
              </div>
            )}

            <div className="grid grid-cols-3 gap-2 sm:gap-3 items-end">
              <GeoCountryMultiSelector
                label="Pays cible(s) (Diffusion)"
                selectedCountries={targetCountries}
                primaryCountry={countryCode}
                onChangeCountries={handleMultiCountriesChange}
                billingCurrency={currency}
                billingCountryCode={defaultCountry}
                channelType={channelType}
                fxSummaryText={resolvedPricing?.fxSummaryText}
                open={countryExplorerOpen}
                onOpenChange={setCountryExplorerOpen}
              />
              <div className="min-w-0">
                <label className="block text-[11px] sm:text-xs font-medium text-slate-700 mb-1 leading-tight truncate">
                  Budget ({currency} · Votre devise)
                </label>
                <input
                  type="number"
                  min={
                    isAdminUser && skipPayment
                      ? 0
                      : billingModel.toUpperCase() === 'CPV'
                      ? Math.ceil(Math.max(resolvedPricing?.minRateMinor ?? 1, unitPriceMinor || 1) * 1000)
                      : billingModel.toUpperCase() === 'CPM'
                      ? Math.ceil(Math.max(resolvedPricing?.minRateMinor ?? 1000, unitPriceMinor || 1000))
                      : currencyThresholds.minCampaignBudgetMinor
                  }
                  value={budgetTotalMinor}
                  onChange={(e) => {
                    setBudgetAutoAdjustedHint(null);
                    setBudgetTotalMinor(Math.max(0, Number(e.target.value)));
                  }}
                  className="w-full min-w-0 text-xs sm:text-sm font-mono border border-slate-300 rounded-lg px-2 sm:px-3 py-2"
                />
              </div>
              <div className="min-w-0">
                <label className="block text-[11px] sm:text-xs font-medium text-slate-700 mb-1 leading-tight truncate">
                  {billingModel === 'CPV'
                    ? `Prix / vue (${currency})`
                    : billingModel === 'CPM'
                    ? `Prix / 1 000 vues (${currency})`
                    : billingModel === 'CPD'
                    ? `Tarif / jour (${currency})`
                    : billingModel === 'FORFAIT'
                    ? `Montant forfait (${currency})`
                    : `Prix / clic (${currency})`}
                </label>
                <input
                  type="number"
                  step={billingModel === 'CPV' ? '0.01' : '1'}
                  min={isAdminUser && skipPayment ? 0 : billingModel === 'CPV' ? 0.01 : 1}
                  value={unitPriceMinor}
                  onChange={(e) => {
                    unitPriceManuallyEditedRef.current = true;
                    pendingModelRateSyncRef.current = null;
                    setUnitPriceMinor(Math.max(0, Number(e.target.value)));
                  }}
                  className="w-full min-w-0 text-xs sm:text-sm font-mono border border-slate-300 rounded-lg px-2 sm:px-3 py-2"
                />
              </div>
            </div>

            <div className="text-[11px] text-slate-500 -mt-1 space-y-1">
              <p>
                <strong>Budget publicitaire de diffusion</strong> : c’est le montant total investi pour vos vues/clics (indépendant du prix du produit affiché sur votre visuel).
              </p>
              {budgetAutoAdjustedHint && (
                <p className="text-emerald-700 font-medium">{budgetAutoAdjustedHint}</p>
              )}
            </div>

            {/* Multi-Country Target Chips + Payez chez vous banner */}
            <GeoMultiCountryBar
              selectedCountries={targetCountries}
              primaryCountry={countryCode}
              onChangeCountries={handleMultiCountriesChange}
              onOpenExplorer={() => setCountryExplorerOpen(true)}
              billingCurrency={currency}
              billingCountryCode={defaultCountry}
              variant="card"
            />

            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-[11px] text-emerald-950 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <strong>Mix d’Audience Certifié &amp; Bouclier Anti-VPN :</strong> chaque pays ciblé n’est facturé qu’à hauteur des contacts et clics réellement vérifiés dans ce pays. Tout trafic hors cible reste un <strong>bonus organique à 0 F</strong>, et les tentatives VPN/Proxy/WebRTC sont neutralisées silencieusement sans débit sur votre budget.
              </div>
            </div>

            {(() => {
              const bmUpper = billingModel.toUpperCase();
              const isViewModel = bmUpper === 'CPV' || bmUpper === 'CPM';
              if (!isViewModel || (isAdminUser && skipPayment)) return null;
              const effectiveFloorUnit = resolvedPricing?.minRateMinor ?? (bmUpper === 'CPV' ? 2.5 : 2500);
              const safeUnit = Math.max(effectiveFloorUnit, unitPriceMinor || 0);
              const requiredMinBudget = bmUpper === 'CPV' ? Math.ceil(safeUnit * 1000) : Math.ceil(safeUnit);
              const belowBudget = channelType !== 'youtube' && budgetTotalMinor < requiredMinBudget;
              const belowRate = channelType !== 'youtube' && resolvedPricing && unitPriceMinor < resolvedPricing.minRateMinor;
              return (
                <div
                  className={`rounded-xl border px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2 ${
                    belowBudget || belowRate
                      ? 'bg-rose-50 border-rose-200 text-rose-800 font-semibold'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <span>
                    Volume minimum officiel {bmUpper} : <strong>1 000 vues</strong> · Budget minimum requis à ce tarif :{' '}
                    <strong className="font-mono">{formatMoney(requiredMinBudget, currency)}</strong>
                  </span>
                  {(belowBudget || belowRate) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (belowRate && resolvedPricing) setUnitPriceMinor(resolvedPricing.minRateMinor);
                        setBudgetTotalMinor(requiredMinBudget);
                      }}
                      className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold text-[10.5px] shrink-0"
                    >
                      Ajuster au minimum (1 000 vues)
                    </button>
                  )}
                </div>
              );
            })()}
            {billingModel === 'CPM' && (
              <p className="text-[10px] text-slate-500 -mt-2">
                Équivaut à {formatSmartMoney(unitPriceMinor / 1000, currency)} / vue (ex:{' '}
                {formatSmartMoney(
                  resolvedPricing?.minRateMinor ?? (currency === 'EUR' || currency === 'USD' ? 1000 : currency === 'CAD' ? 1200 : 2500),
                  currency
                )}{' '}
                ={' '}
                {formatSmartMoney(
                  (resolvedPricing?.minRateMinor ?? (currency === 'EUR' || currency === 'USD' ? 1000 : currency === 'CAD' ? 1200 : 2500)) / 1000,
                  currency
                )}
                /vue)
              </p>
            )}
            {billingModel === 'CPD' && (
              <p className="text-[10px] text-slate-500 -mt-2">
                Débloqué par tranche de 24h après preuve vérifiée
              </p>
            )}

            {resolvedPricing && (
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2 flex-wrap font-bold text-slate-900">
                    <span>
                      Tarif conseillé ({resolvedPricing.matched ? 'Adapté à votre cible' : 'Barème standard'})
                    </span>
                    {resolvedPricing.isAgencyRate && userRole === 'agency' && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                        Tarif Spécial Agence appliqué
                      </span>
                    )}
                    {resolvedPricing.fxConverted && resolvedPricing.targetMarketCurrency && (
                      <span className="px-2 py-0.5 rounded-lg text-[10px] font-semibold bg-amber-100 text-amber-900 border border-amber-200">
                        Marché {resolvedPricing.targetMarketCurrency} converti en {currency} ({resolvedPricing.fxSummaryText})
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    Fourchette : {resolvedPricing.minRateMinor} – {resolvedPricing.maxRateMinor} {resolvedPricing.currency} · TVA {resolvedPricing.taxRatePercent}% · Barème encadré WhatsAds · Frais réseau inclus
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const nextUnit = resolvedPricing.effectiveRecommendedMinor;
                    unitPriceManuallyEditedRef.current = true;
                    pendingModelRateSyncRef.current = null;
                    setUnitPriceMinor(nextUnit);
                    const bmUpper = billingModel.toUpperCase();
                    if (bmUpper === 'CPV' || bmUpper === 'CPM') {
                      const minB = bmUpper === 'CPV' ? Math.ceil(nextUnit * 1000) : Math.ceil(nextUnit);
                      if (budgetTotalMinor < minB) {
                        setBudgetTotalMinor(minB);
                        setBudgetAutoAdjustedHint(
                          `Budget ajusté au minimum officiel ${bmUpper} (1 000 vues × ${nextUnit} ${resolvedPricing.currency}).`
                        );
                      }
                    }
                  }}
                  className="px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-800 font-bold shrink-0"
                >
                  Appliquer ce tarif ({resolvedPricing.effectiveRecommendedMinor} {resolvedPricing.currency})
                </button>
              </div>
            )}

            {/* Calculateur ROI Prédictif en direct */}
            {(() => {
              const safeUnit = Math.max(0.5, unitPriceMinor || 25);
              const bm = billingModel.toUpperCase();
              const estUnits =
                bm === 'CPM'
                  ? Math.round((budgetTotalMinor / safeUnit) * 1000)
                  : Math.round(budgetTotalMinor / safeUnit);
              const estClicks =
                bm === 'CPC'
                  ? estUnits
                  : bm === 'CPV' || bm === 'CPM'
                  ? Math.max(1, Math.round(estUnits * 0.032))
                  : bm === 'CPD'
                  ? Math.max(5, Math.round(estUnits * 28))
                  : bm === 'FORFAIT'
                  ? Math.max(10, Math.round(budgetTotalMinor / 45))
                  : estUnits;
              const minWaContacts = Math.max(1, Math.round(estClicks * 0.03));
              const maxWaContacts = Math.max(minWaContacts + 1, Math.round(estClicks * 0.06));
              const estSalesMin = Math.max(0, Math.round(minWaContacts * 0.2));
              const estSalesMax = Math.max(estSalesMin + 1, Math.round(maxWaContacts * 0.25));
              return (
                <div className="rounded-xl border border-emerald-200 bg-gradient-to-r from-emerald-50/90 to-teal-50/70 p-3.5 space-y-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-extrabold text-emerald-950 flex items-center gap-1.5">
                      <Calculator className="w-4 h-4 text-emerald-600" />
                      Calculateur ROI Prédictif en direct ({channelType})
                    </span>
                    <span className="font-mono text-[11px] font-bold text-emerald-800 bg-white/80 px-2 py-0.5 rounded-md border border-emerald-200">
                      {bm} · {formatSmartMoney(safeUnit, currency)}
                    </span>
                  </div>
                  <p className="text-slate-700 leading-relaxed">
                    Avec <strong>{formatMoney(budgetTotalMinor, currency)}</strong> au tarif{' '}
                    <strong>{bm}</strong> de <strong>{formatSmartMoney(safeUnit, currency)}</strong>, vous obtiendrez environ{' '}
                    <strong className="text-emerald-800 font-mono">{estClicks.toLocaleString('fr-FR')}</strong> visiteurs qualifiés
                    {bm === 'CPV' || bm === 'CPM'
                      ? ` (${estUnits.toLocaleString('fr-FR')} vues P3)`
                      : bm === 'CPD'
                      ? ` (${estUnits.toLocaleString('fr-FR')} jour(s)-éditeur prouvés 24h)`
                      : ''}{' '}
                    et une estimation de{' '}
                    <strong className="text-emerald-800 font-mono">
                      {minWaContacts.toLocaleString('fr-FR')} à {maxWaContacts.toLocaleString('fr-FR')}
                    </strong>{' '}
                    prises de contact WhatsApp ({estSalesMin}–{estSalesMax} ventes potentielles).
                  </p>
                </div>
              );
            })()}
            </>
            )}
          </div>

          <TargetingBuilder countryCode={countryCode} value={targeting} onChange={setTargeting} />

          {/* Forecast & Smart Matching Preview */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => toggleSection('forecast')}
                aria-expanded={openSections.forecast}
                className="flex-1 min-w-0 flex items-center justify-between gap-2 text-left cursor-pointer group"
              >
                <div className="min-w-0">
                  <h3 className="text-sm font-bold text-slate-900">Estimation des résultats &amp; Éditeurs adaptés</h3>
                  <p className="text-xs text-slate-500 truncate">
                    {openSections.forecast
                      ? 'Estime vos clics et ventes selon 3 scénarios et vous propose les éditeurs les mieux adaptés avant tout paiement.'
                      : matchedPublishers.length > 0
                      ? `${matchedPublishers.length} éditeur(s) compatibles · ${selectedPublisherIds.length} sélectionné(s)`
                      : 'Cliquez pour afficher les prévisions et éditeurs recommandés'}
                  </p>
                </div>
                <span className="w-8 h-8 rounded-lg bg-slate-100 group-hover:bg-slate-200 flex items-center justify-center text-slate-600 shrink-0 transition-colors">
                  {openSections.forecast ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
              </button>
              {openSections.forecast && (
                <button
                  type="button"
                  onClick={handleRunForecastAndMatch}
                  className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg"
                >
                  Calculer les résultats estimés
                </button>
              )}
            </div>

            {openSections.forecast && (
            <>

            {targetingAnalysis && (
              <div className={`border rounded-lg p-3 text-xs space-y-1 ${targetingAnalysis.valid ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900' : 'bg-rose-50 border-rose-200 text-rose-900'}`}>
                <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                  <span>Analyse du ciblage : {targetingAnalysis.naturalLanguageSummary}</span>
                  <span className="font-mono">
                    {targetingAnalysis.matchedPublishersCount} éditeur(s) · {targetingAnalysis.estimatedAudience.toLocaleString('fr-FR')} pers. estimées
                  </span>
                </div>
                {targetingAnalysis.errors.map((errMsg, idx) => (
                  <div key={`terr_${idx}`} className="text-rose-700 font-medium">{errMsg}</div>
                ))}
                {targetingAnalysis.warnings.map((warnMsg, idx) => (
                  <div key={`twarn_${idx}`} className="text-amber-800">{warnMsg}</div>
                ))}
              </div>
            )}

            {forecast && (
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-mono text-slate-500">
                    Modèle {forecast.modelVersion} · Campagnes comparables : {forecast.comparableCampaignsCount} · Confiance : {forecast.confidenceLevel}
                  </span>
                  {forecast.insufficientData && (
                    <span className="text-amber-800 bg-amber-50 border border-amber-200 px-2.5 py-1 rounded">
                      Historique insuffisant — Budget test conseillé : {formatMoney(forecast.recommendedTestBudgetMinor || 0, forecast.currency)}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {forecast.scenarios.map((s) => (
                    <div key={s.label} className="bg-slate-50 border border-slate-200 rounded-lg p-3 space-y-1.5 text-xs">
                      <div className="font-bold text-slate-900">{s.label}</div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Clics valides</span>
                        <span className="font-mono tabular-nums font-semibold">{s.estimatedClicks}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Contacts / Ventes</span>
                        <span className="font-mono tabular-nums font-semibold">{s.estimatedLeads} / {s.estimatedConversions}</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-slate-500">Rentabilité estimée</span>
                        <span className="font-mono tabular-nums font-semibold text-emerald-700">{s.estimatedRoas}x</span>
                      </div>
                    </div>
                  ))}
                </div>

                <ul className="text-[11px] text-slate-500 space-y-0.5 list-disc pl-4">
                  {forecast.assumptions.map((a, i) => <li key={i}>{a}</li>)}
                  {forecast.limits.map((l, i) => <li key={`lim_${i}`}>{l}</li>)}
                </ul>
              </div>
            )}

            {matchedPublishers.length > 0 && (
              <div className="space-y-2 border-t border-slate-100 pt-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800">
                  <Users className="w-4 h-4 text-emerald-600" />
                  Éditeurs compatibles recommandés ({matchedPublishers.length})
                </div>
                <div className="space-y-2 max-h-48 overflow-y-auto">
                  {matchedPublishers.map((m) => {
                    const checked = selectedPublisherIds.includes(m.publisherId);
                    return (
                      <label
                        key={m.publisherId}
                        className="flex items-start justify-between gap-3 p-2.5 border border-slate-200 rounded-lg text-xs cursor-pointer hover:bg-slate-50"
                      >
                        <div className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={(e) => {
                              if (e.target.checked) {
                                setSelectedPublisherIds((prev) => [...prev, m.publisherId]);
                              } else {
                                setSelectedPublisherIds((prev) => prev.filter((id) => id !== m.publisherId));
                              }
                            }}
                            className="mt-0.5 rounded border-slate-300 text-emerald-600"
                          />
                          <div>
                            <div className="font-semibold text-slate-900">
                              {m.publicName} {m.city ? `· ${m.city}` : ''}
                            </div>
                            <div className="text-slate-500">{m.matchReasons.join(' · ')}</div>
                          </div>
                        </div>
                        <span className="font-mono text-emerald-700 font-semibold shrink-0">
                          Compatibilité {m.matchScore}%
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
            </>
            )}
          </div>

          {/* Admin-Configured Advertiser Payment Method Selector */}
          {!(isAdminUser && skipPayment) && (
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <button
                type="button"
                onClick={() => toggleSection('payment')}
                aria-expanded={openSections.payment}
                className="w-full flex flex-wrap items-center justify-between gap-2 text-left cursor-pointer group"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <CreditCard className="w-4 h-4 text-emerald-600 shrink-0" />
                  <div className="min-w-0">
                    <h3 className="text-sm font-bold text-slate-900">Mode de paiement de l’annonce *</h3>
                    <p className="text-[11px] text-slate-500 truncate">
                      {openSections.payment
                        ? 'Sélectionnez le mode utilisé pour régler votre campagne.'
                        : paymentMethods.find((m) => m.id === selectedPaymentMethodId)?.name || 'Portefeuille WhatsAds'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 text-[11px] font-mono font-bold">
                    {countryCode} · {currency}
                  </span>
                  <span className="w-8 h-8 rounded-lg bg-slate-100 group-hover:bg-slate-200 flex items-center justify-center text-slate-600 transition-colors">
                    {openSections.payment ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  </span>
                </div>
              </button>

              {openSections.payment && (
              <>

              {paymentMethods.length === 0 ? (
                <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-800">
                  Paiement standard depuis votre portefeuille WhatsAds ({currency}).
                </div>
              ) : (
                <>
                  {/* Mobile (< sm): Modern compact dropdown selector field */}
                  {(() => {
                    const selectedMethod =
                      paymentMethods.find((m) => m.id === selectedPaymentMethodId) || paymentMethods[0];
                    const renderMethodIcon = (providerType: string) => {
                      const pt = (providerType || '').toLowerCase();
                      if (pt.includes('mobile')) return <Smartphone className="w-4 h-4" />;
                      if (pt.includes('bank') || pt.includes('virement')) return <Landmark className="w-4 h-4" />;
                      if (pt.includes('wallet')) return <Wallet className="w-4 h-4" />;
                      return <CreditCard className="w-4 h-4" />;
                    };

                    return (
                      <div className="sm:hidden relative space-y-2">
                        <button
                          type="button"
                          onClick={() => setPaymentDropdownOpen((v) => !v)}
                          aria-expanded={paymentDropdownOpen}
                          aria-haspopup="listbox"
                          className={`w-full flex items-center justify-between gap-2.5 p-3 rounded-xl border text-left transition-all ${
                            paymentDropdownOpen
                              ? 'border-emerald-600 bg-emerald-50/50 ring-2 ring-emerald-500/20'
                              : 'border-slate-300 bg-white hover:border-emerald-500 shadow-2xs'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <div className="w-9 h-9 rounded-lg bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                              {renderMethodIcon(selectedMethod.provider_type)}
                            </div>
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 truncate">
                                {selectedMethod.name}
                              </div>
                              <div className="text-[11px] text-slate-500 flex items-center gap-1.5 truncate">
                                <span>{selectedMethod.provider_type}</span>
                                <span>·</span>
                                <span className="font-semibold text-emerald-700">
                                  {selectedMethod.fee_percent > 0 ? `Frais ${selectedMethod.fee_percent}%` : 'Sans frais'}
                                </span>
                              </div>
                            </div>
                          </div>
                          <ChevronDown
                            className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-200 ${
                              paymentDropdownOpen ? 'rotate-180 text-emerald-600' : ''
                            }`}
                          />
                        </button>

                        {paymentDropdownOpen && (
                          <div
                            role="listbox"
                            className="rounded-xl border border-slate-200 bg-white shadow-lg divide-y divide-slate-100 overflow-hidden animate-in fade-in"
                          >
                            {paymentMethods.map((m) => {
                              const isSelected = selectedMethod.id === m.id;
                              return (
                                <button
                                  key={m.id}
                                  type="button"
                                  role="option"
                                  aria-selected={isSelected}
                                  onClick={() => {
                                    setSelectedPaymentMethodId(m.id);
                                    setPaymentDropdownOpen(false);
                                  }}
                                  className={`w-full flex items-center justify-between gap-2.5 p-3 text-left transition-colors ${
                                    isSelected ? 'bg-emerald-50/80' : 'bg-white hover:bg-slate-50'
                                  }`}
                                >
                                  <div className="flex items-center gap-2.5 min-w-0">
                                    <div
                                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${
                                        isSelected
                                          ? 'bg-emerald-600 text-white'
                                          : 'bg-slate-100 text-slate-600'
                                      }`}
                                    >
                                      {renderMethodIcon(m.provider_type)}
                                    </div>
                                    <div className="min-w-0">
                                      <div className="text-xs font-bold text-slate-900 truncate">{m.name}</div>
                                      <div className="text-[10px] text-slate-500 truncate">
                                        {m.provider_type} · {m.fee_percent > 0 ? `Frais ${m.fee_percent}%` : 'Sans frais'}
                                      </div>
                                    </div>
                                  </div>
                                  {isSelected && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                                </button>
                              );
                            })}
                          </div>
                        )}

                        {!paymentDropdownOpen && (selectedMethod.account_details || selectedMethod.instructions) && (
                          <div className="text-[11px] text-emerald-800 bg-emerald-50/70 border border-emerald-200/70 rounded-lg px-3 py-2 font-medium leading-snug">
                            {selectedMethod.account_details || selectedMethod.instructions}
                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Desktop (>= sm): 2-column selection cards */}
                  <div className="hidden sm:grid sm:grid-cols-2 gap-2.5">
                    {paymentMethods.map((m) => {
                      const isSelected = selectedPaymentMethodId === m.id;
                      return (
                        <label
                          key={m.id}
                          className={`flex items-start justify-between gap-2.5 p-3 rounded-xl border cursor-pointer transition-all text-xs ${
                            isSelected
                              ? 'border-emerald-600 bg-emerald-50/70 shadow-2xs'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-start gap-2.5 min-w-0">
                            <input
                              type="radio"
                              name="campaignPaymentMethod"
                              checked={isSelected}
                              onChange={() => setSelectedPaymentMethodId(m.id)}
                              className="mt-0.5 text-emerald-600"
                            />
                            <div className="min-w-0">
                              <div className="font-bold text-slate-900 truncate">{m.name}</div>
                              <div className="text-[11px] text-slate-500 mt-0.5">
                                {m.provider_type} · {m.fee_percent > 0 ? `Frais ${m.fee_percent}%` : 'Sans frais'}
                              </div>
                              {isSelected && (m.account_details || m.instructions) && (
                                <div className="text-[10px] text-emerald-800 mt-1 font-medium">
                                  {m.account_details || m.instructions}
                                </div>
                              )}
                            </div>
                          </div>
                          {isSelected && <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />}
                        </label>
                      );
                    })}
                  </div>
                </>
              )}
              </>
              )}
            </div>
          )}

          {/* Launch / Save Actions */}
          <div className="flex flex-wrap items-center justify-end gap-3">
            <button
              type="button"
              disabled={submitting}
              onClick={() => confirmAndSubmit(false)}
              className="px-4 py-2.5 bg-white border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-semibold rounded-lg"
            >
              Enregistrer en brouillon
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => confirmAndSubmit(true)}
              className="inline-flex items-center gap-2 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-semibold rounded-lg"
            >
              <Rocket className="w-4 h-4" />
              {submitting
                ? 'Lancement...'
                : isAdminUser && skipPayment
                ? 'Lancer sans paiement (Admin)'
                : `Réserver ${formatMoney(budgetTotalMinor, currency)} et lancer`}
            </button>
          </div>
        </div>

        {/* Right Sticky Live Ad Preview Column */}
        <div className="lg:col-span-5 lg:sticky lg:top-20">
          <LiveAdPreview creative={creative} channelType={channelType} currency={currency} campaignTitle={title} />
        </div>
      </div>

      <input
        ref={expressMediaFileInputRef}
        type="file"
        accept="image/*"
        onChange={handleExpressMediaFileUpload}
        disabled={mediaUploading}
        className="hidden"
      />

      <ConfirmModal
        {...confirmState}
        onClose={() => setConfirmState((prev) => ({ ...prev, isOpen: false }))}
      />

      {showMediaChoiceModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowMediaChoiceModal(false);
          }}
        >
          <div className="bg-white w-full sm:max-w-md rounded-t-3xl sm:rounded-2xl p-5 space-y-3 shadow-2xl border border-slate-200">
            <div className="flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  {mediaPickerTarget === 'express_main'
                    ? 'Ajouter la photo du produit'
                    : mediaPickerTarget === 'express_gallery'
                    ? 'Ajouter une photo à la galerie'
                    : 'Ajouter un média publicitaire'}
                </h4>
                <p className="text-xs text-slate-500">Choisissez comment préparer votre visuel</p>
              </div>
              <button
                type="button"
                onClick={() => setShowMediaChoiceModal(false)}
                className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2.5 pt-1">
              {onOpenAiStudio && (
                <button
                  type="button"
                  onClick={() => void handleOpenAiStudioWithContext()}
                  className="w-full min-h-[60px] p-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-left flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
                      <Wand2 className="w-5 h-5 text-white" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold">Créer avec Studio Créa</div>
                      <div className="text-[11px] text-emerald-100 truncate">
                        Retouche photo, visuels prêts, catalogue et vidéo
                      </div>
                    </div>
                  </div>
                  <span className="text-[11px] font-bold bg-white/20 px-2 py-1 rounded shrink-0">Image · Vidéo · Audio</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  setShowMediaChoiceModal(false);
                  if (mediaPickerTarget === 'express_main' || mediaPickerTarget === 'express_gallery') {
                    expressMediaFileInputRef.current?.click();
                  } else {
                    mediaFileInputRef.current?.click();
                  }
                }}
                className="w-full min-h-[56px] p-3.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200 text-slate-900 text-left flex items-center gap-3 transition-colors"
              >
                <div className="w-10 h-10 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0">
                  <Upload className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold">Importer depuis mon appareil</div>
                  <div className="text-[11px] text-slate-500 truncate">
                    {mediaPickerTarget === 'ad'
                      ? 'Photo, vidéo ou musique (ajustement automatique de la taille)'
                      : 'Photo produit depuis votre téléphone ou ordinateur'}
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => void handleOpenStudioLibrary(null)}
                className="w-full min-h-[56px] p-3.5 rounded-xl bg-white hover:bg-slate-50 border border-slate-200 text-slate-900 text-left flex items-center gap-3 transition-colors"
              >
                <div className="w-10 h-10 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-700 flex items-center justify-center shrink-0">
                  <FolderOpen className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-bold">Bibliothèque Studio Créa</div>
                  <div className="text-[11px] text-slate-500 truncate">
                    Réutiliser vos visuels débloqués, catalogues &amp; musiques enregistrées
                  </div>
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {showStudioLibraryModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowStudioLibraryModal(false);
          }}
        >
          <div className="bg-white w-full sm:max-w-2xl max-h-[85vh] flex flex-col rounded-t-3xl sm:rounded-2xl shadow-2xl border border-slate-200 overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h4 className="text-sm font-bold text-slate-900">
                  {studioLibraryTargetVariantIdx !== null
                    ? `Choisir un visuel Studio Créa (Variante ${abVariants[studioLibraryTargetVariantIdx]?.variantLabel || 'B'})`
                    : 'Bibliothèque Studio Créa'}
                </h4>
                <p className="text-xs text-slate-500">Créations débloquées et pistes musicales prêtes pour vos campagnes</p>
              </div>
              <button
                type="button"
                onClick={() => setShowStudioLibraryModal(false)}
                className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 flex items-center justify-center text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5 flex-1">
              {studioLibraryLoading ? (
                <div className="text-center py-10 text-xs text-slate-500">Chargement de vos créations Studio Créa...</div>
              ) : (
                <>
                  <div className="space-y-2.5">
                    <div className="text-xs font-bold text-slate-800 flex items-center justify-between">
                      <span>Visuels &amp; Vidéos débloqués ({studioLibraryAssets.filter((a) => a.assetKind !== 'audio').length})</span>
                      {onOpenAiStudio && (
                        <button
                          type="button"
                          onClick={() => {
                            setShowStudioLibraryModal(false);
                            void handleOpenAiStudioWithContext();
                          }}
                          className="text-[11px] font-semibold text-emerald-700 hover:underline"
                        >
                          + Créer dans Studio Créa
                        </button>
                      )}
                    </div>
                    {studioLibraryAssets.filter((a) => a.assetKind !== 'audio').length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-300 p-5 text-center text-xs text-slate-500">
                        Aucune création visuelle débloquée pour le moment.
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                        {studioLibraryAssets
                          .filter((a) => a.assetKind !== 'audio')
                          .map((item) => {
                            const isPurgedOrUnavailable = Boolean(item.storagePurged || !item.unlockedUrl);
                            return (
                            <button
                              key={item.id}
                              type="button"
                              disabled={isPurgedOrUnavailable}
                              onClick={() => {
                                if (isPurgedOrUnavailable || !item.unlockedUrl) return;
                                if (studioLibraryTargetVariantIdx !== null) {
                                  setAbVariants((prev) =>
                                    prev.map((v, i) =>
                                      i === studioLibraryTargetVariantIdx ? { ...v, mediaUrl: item.unlockedUrl! } : v
                                    )
                                  );
                                  setCreative((prev) => ({
                                    ...prev,
                                    studioAssetIds: Array.from(new Set([...(prev.studioAssetIds || []), item.id])),
                                  }));
                                  setSuccessMsg(`Variante "${item.title}" rattachée à votre campagne.`);
                                } else if (
                                  mediaPickerTarget === 'express_main' ||
                                  mediaPickerTarget === 'express_gallery'
                                ) {
                                  const target = mediaPickerTarget;
                                  setCreative((prev) => {
                                    const exp = prev.expressCheckout;
                                    if (!exp) return prev;
                                    if (target === 'express_gallery') {
                                      const gallery = Array.from(
                                        new Set([...(exp.galleryUrls || []), item.unlockedUrl!])
                                      ).slice(0, 6);
                                      return { ...prev, expressCheckout: { ...exp, galleryUrls: gallery } };
                                    }
                                    return {
                                      ...prev,
                                      expressCheckout: {
                                        ...exp,
                                        imageUrl: item.unlockedUrl!,
                                        studioAssetId: item.id,
                                      },
                                    };
                                  });
                                  setMediaPickerTarget('ad');
                                  setSuccessMsg(
                                    target === 'express_gallery'
                                      ? `"${item.title}" ajoutée à la galerie produit.`
                                      : `"${item.title}" sélectionnée comme photo du produit.`
                                  );
                                } else {
                                  setCreative((prev) => ({
                                    ...prev,
                                    mediaUrl: item.unlockedUrl!,
                                    mediaType: item.assetKind === 'video' ? 'video' : 'image',
                                    mediaWidth: item.width ?? prev.mediaWidth,
                                    mediaHeight: item.height ?? prev.mediaHeight,
                                    mediaDurationSec: item.durationSec ?? prev.mediaDurationSec,
                                    studioTextBaked: !item.hideTextOverlay,
                                    format:
                                      item.assetKind === 'video'
                                        ? 'video'
                                        : item.aspectRatio === '9:16'
                                        ? 'story_status'
                                        : 'image',
                                    studioAssetIds: Array.from(new Set([...(prev.studioAssetIds || []), item.id])),
                                  }));
                                  setSuccessMsg(`Création "${item.title}" attachée à la campagne.`);
                                }
                                setShowStudioLibraryModal(false);
                              }}
                              className="group rounded-xl border border-slate-200 hover:border-emerald-500 disabled:opacity-60 disabled:cursor-not-allowed disabled:hover:border-slate-200 overflow-hidden bg-slate-50 text-left transition-all"
                            >
                              <div className="aspect-[4/3] bg-slate-900 relative overflow-hidden select-none">
                                {item.assetKind === 'video' && item.unlockedUrl && !item.storagePurged ? (
                                  <StudioProtectedVideo
                                    src={item.unlockedUrl}
                                    preload="metadata"
                                    playsInline
                                    muted
                                    controlsList="nodownload"
                                    disablePictureInPicture
                                    onContextMenu={(e) => e.preventDefault()}
                                    onLoadedData={(e) => {
                                      try {
                                        if (e.currentTarget.currentTime === 0) e.currentTarget.currentTime = 0.25;
                                      } catch {}
                                    }}
                                    className="w-full h-full object-cover"
                                  />
                                ) : item.unlockedUrl && !item.storagePurged ? (
                                  <StudioProtectedImage
                                    src={item.unlockedUrl}
                                    alt={item.title}
                                    draggable={false}
                                    onContextMenu={(e) => e.preventDefault()}
                                    className="w-full h-full object-cover select-none"
                                  />
                                ) : item.thumbnailPreviewDataUrl ? (
                                  <img
                                    src={item.thumbnailPreviewDataUrl}
                                    alt={item.title}
                                    draggable={false}
                                    onContextMenu={(e) => e.preventDefault()}
                                    className="w-full h-full object-cover select-none opacity-80"
                                  />
                                ) : (
                                  <div className="w-full h-full flex items-center justify-center text-slate-400">
                                    <ImageIcon className="w-6 h-6" />
                                  </div>
                                )}
                                {item.storagePurged && (
                                  <span className="absolute top-1.5 left-1.5 bg-amber-950/90 text-amber-200 text-[9px] font-bold px-1.5 py-0.5 rounded">
                                    Expiré &gt;30j — Aperçu seul
                                  </span>
                                )}
                                <span className="absolute bottom-1.5 right-1.5 bg-slate-950/80 text-white text-[10px] font-mono px-1.5 py-0.5 rounded">
                                  {item.aspectRatio}
                                </span>
                              </div>
                              <div className="p-2">
                                <div className="text-[11px] font-semibold text-slate-900 truncate">{item.title}</div>
                                <div className="text-[10px] text-slate-500">
                                  {item.storagePurged
                                    ? 'Purgé >30j (non réattachable)'
                                    : item.assetKind === 'video'
                                    ? 'Vidéo MP4 (filigranée)'
                                    : 'Image HD (filigranée)'}
                                </div>
                              </div>
                            </button>
                            );
                          })}
                      </div>
                    )}
                  </div>

                  {studioLibraryTargetVariantIdx === null && (
                    <div className="space-y-2.5 border-t border-slate-100 pt-4">
                      <div className="text-xs font-bold text-slate-800">
                        Musiques &amp; Jingles Studio Créa (écoute / mixage vidéo uniquement — jamais téléchargeable seul)
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {[
                          ...studioLibraryAssets
                            .filter((a) => a.assetKind === 'audio' && (a.previewUrl || a.unlockedUrl))
                            .map((a) => ({
                              id: a.id,
                              title: a.title,
                              durationSec: a.durationSec || 15,
                              audioUrl: (a.previewUrl || a.unlockedUrl)!,
                            })),
                          ...studioOfficialTracks,
                        ].map((track) => (
                          <div
                            key={track.id}
                            className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-xs font-semibold text-slate-900 truncate">{track.title}</div>
                              <div className="text-[10px] font-mono text-slate-500">{track.durationSec}s · Mixage vidéo seul</div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setCreative((prev) => ({
                                  ...prev,
                                  audioUrl: track.audioUrl,
                                  audioTitle: track.title,
                                  audioAssetId: track.id,
                                }));
                                setSuccessMsg(`Fond musical "${track.title}" associé pour vos visuels et montages vidéo.`);
                                setShowStudioLibraryModal(false);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shrink-0"
                            >
                              Associer
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <GlobalPaymentModal
        isOpen={showPaymentModal}
        onClose={() => setShowPaymentModal(false)}
        initialAmountMinor={Math.max(currencyThresholds.minDepositModalMinor, budgetTotalMinor - (walletBalance?.available_minor || 0))}
        currency={currency}
        countryCode={countryCode || defaultCountry}
        campaignTitle={title || creative.headline || 'Campagne WhatsAds'}
        walletAvailableMinor={walletBalance?.available_minor || 0}
        initialPaymentMethodId={selectedPaymentMethodId || undefined}
        onSuccess={() => {
          setShowPaymentModal(false);
          loadWallet();
          handleSubmitCampaign(true);
        }}
      />
    </div>
  );
}
