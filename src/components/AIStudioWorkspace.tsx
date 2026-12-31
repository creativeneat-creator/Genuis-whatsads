import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  Crop,
  Download,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  Lock,
  Mic,
  Move,
  Music2,
  Palette,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Scissors,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Square,
  Trash2,
  Unlock,
  Upload,
  UserCheck,
  Video,
  Volume2,
  Wand2,
  X,
} from 'lucide-react';
import { ApiError, apiRequest, getAuthToken } from '../lib/api.ts';
import { runBrowserNeuralCutout } from '../lib/clientCutout.ts';
import { getVaultMediaRecord, stageMediaInLocalVault } from '../lib/draftMediaVault.ts';
import {
  SUPPORTED_CURRENCIES,
  formatStudioPriceLabel,
  normalizeSupportedCurrency,
  type CurrencyCode,
} from '../lib/formatters.ts';
import {
  DEFAULT_PRO_MOTION_CONFIG,
  DEFAULT_STUDIO_LAYER_POSITIONS,
  DEFAULT_STUDIO_TEXT_STYLE,
  DEFAULT_VIDEO_EDITOR_TRANSFORM,
  HOLLYWOOD_MOTION_RECIPES,
  MOTION_ATMOSPHERE_EFFECTS,
  MOTION_IN_EFFECTS,
  MOTION_LOOP_EFFECTS,
  MOTION_OUT_EFFECTS,
  MOTION_TEXT_EFFECTS,
  buildTextContourShadow,
  clampStudioLayerPositions,
  clampVideoEditorTransform,
  getTextFontCss,
  type MotionAtmosphereEffectId,
  type MotionInEffectId,
  type MotionLoopEffectId,
  type MotionOutEffectId,
  type MotionTextEffectId,
  type StudioLayerPositions,
  type StudioProMotionConfig,
  type StudioTextStyleConfig,
  type VideoEditorTransform,
  type VideoFitMode,
} from '../lib/studioMotionCatalog.ts';
import type { AiStudioCampaignContext, AiStudioCampaignReturnPayload } from '../types/whatsads.ts';
import {
  DEFAULT_STUDIO_SCENE_COLOR_SETTINGS,
  type StudioDecomposedSceneMeta,
  type StudioEditableLayer,
  type StudioSceneColorSettings,
} from '../types/studioLayers.ts';
import { AnimatedTemplatePreview } from './AnimatedTemplatePreview.tsx';
import { GlobalPaymentModal } from './GlobalPaymentModal.tsx';
import {
  DEFAULT_STUDIO_PRODUCT_TRANSFORM,
  LiveStudioStagePreview,
  type CatalogLayoutStyle,
  type StudioProductTransform,
} from './LiveStudioStagePreview.tsx';
import { StudioColorCustomizer, type StudioColorPalette } from './StudioColorCustomizer.tsx';
import { StudioPhotoEditorModal } from './StudioPhotoEditorModal.tsx';
import {
  StudioPurchaseModal,
  computeGatewayMinimumMinor,
} from './ai-studio/StudioPurchaseModal.tsx';
import { StudioTextAndMotionControls } from './ai-studio/StudioTextAndMotionControls.tsx';
import { StudioBlueprintDirector } from './ai-studio/StudioBlueprintDirector.tsx';
import { StudioMultiClipStoryboardPanel } from './ai-studio/StudioMultiClipStoryboardPanel.tsx';
import {
  backdropLuxuryMarble,
  backdropGourmetDining,
  backdropTechCyber,
  backdropModernInterior,
  backdropBotanicalFresh,
  backdropExecutiveCorporate,
  mannequinArchImg,
  mannequinCounterImg,
  backdropCycloramaImg,
  backdropClinicalImg,
  backdropShowroomImg,
  backdropEventStageImg,
  catalogTravertineImg,
  catalogObsidianImg,
  catalogCulinaryImg,
  catalogTechGlassImg,
  catalogBotanicalLinenImg,
  catalogExecutiveImg,
} from '../lib/studioAssetImages.ts';

type StudioTabMode = 'prompt' | 'product' | 'mannequin' | 'video' | 'video_editor' | 'catalog' | 'templates' | 'audio' | 'library';
type ProductSubMode = 'enhance' | 'bg_replace' | 'studio_shot';
type StudioAspectRatio = '9:16' | '1:1' | '16:9';
type StudioOfferType = 'product' | 'service' | 'both';
type StudioAudioTrackType = 'instru' | 'musique' | 'voiceover';
type StudioVertical =
  | 'general'
  | 'promo'
  | 'mode'
  | 'beaute'
  | 'bijoux_luxe'
  | 'restaurant'
  | 'boissons_cafe'
  | 'agroalimentaire'
  | 'tech'
  | 'electromenager'
  | 'ecommerce'
  | 'automobile'
  | 'artisanat'
  | 'enfants_jouets'
  | 'animalerie'
  | 'agriculture'
  | 'services'
  | 'immobilier'
  | 'sante'
  | 'bien_etre_spa'
  | 'fitness_sport'
  | 'education'
  | 'finance_fintech'
  | 'voyages_hotel'
  | 'logistique'
  | 'saas_digital'
  | 'evenementiel'
  | 'energie_solaire';
type StudioBackdropStyle =
  | 'studio_light'
  | 'marble_luxury'
  | 'sunset_warm'
  | 'emerald_brand'
  | 'neon_tech'
  | 'craft_table'
  | 'kitchen_food'
  | 'nature_fresh'
  | 'modern_interior'
  | 'executive_office'
  | 'clinical_clean'
  | 'showroom_auto'
  | 'cafe_bistro'
  | 'event_stage'
  | 'sport_arena'
  | 'academy_campus'
  | 'catalog_travertine'
  | 'catalog_obsidian'
  | 'catalog_culinary'
  | 'catalog_tech_glass'
  | 'catalog_botanical_linen'
  | 'catalog_executive'
  | 'mannequin_editorial_arch'
  | 'mannequin_boutique_counter'
  | (string & {});
type StudioAudioMood =
  | 'afrobeats_upbeat'
  | 'promo_flash'
  | 'luxury_minimal'
  | 'street_energetic'
  | 'soft_corporate'
  | 'electro_shop'
  | 'acoustic_warm'
  | 'trap_urban';
type StudioMotionPreset =
  | 'ken_burns_zoom'
  | 'parallax_float'
  | 'promo_pulse'
  | 'luxury_drift'
  | 'slide_reveal'
  | 'before_after_split';
type StudioTransitionStyle = 'smooth_fade' | 'zoom_burst' | 'wipe_slide' | 'flash_cut';

interface StudioDownloadStatus {
  canDownloadOnce: boolean;
  downloadCount: number;
  downloadConsumed: boolean;
  lastDownloadedAt?: string | null;
  linkedCampaignId?: string | null;
  linkedCampaignStatus?: string | null;
  linkedCampaignModerationStatus?: string | null;
  publishedPostsCount: number;
  isAudioStandaloneBlocked?: boolean;
  lockReason: string | null;
}

interface StudioDraftBinding {
  id: string;
  title: string;
  channelType: string;
  updatedAt: string;
}

interface StudioCampaignBinding {
  id: string;
  title: string;
  status: string;
  moderationStatus: string;
  channelType: string;
  publishedPostsCount: number;
}

interface StudioAssetItem {
  id: string;
  jobId?: string | null;
  campaignId?: string | null;
  draftId?: string | null;
  assetKind: 'image' | 'audio' | 'video';
  title: string;
  mode: string;
  aspectRatio: StudioAspectRatio;
  mimeType: string;
  width?: number | null;
  height?: number | null;
  durationSec?: number | null;
  sizeBytes: number;
  status: 'preview_locked' | 'unlocked';
  unlockCostCredits: number;
  previewUrl: string;
  thumbnailPreviewDataUrl?: string | null;
  unlockedMediaAssetId?: string | null;
  unlockedUrl?: string | null;
  linkedAudioAssetId?: string | null;
  templateId?: string | null;
  motionPreset?: string | null;
  expiresAt?: string | null;
  purgedAt?: string | null;
  storagePurged?: boolean;
  communityTemplateId?: string | null;
  hideTextOverlay?: boolean;
  downloadStatus?: StudioDownloadStatus | null;
  artDirection?: {
    headline?: string;
    subtitle?: string;
    ctaLabel?: string;
    brandName?: string;
  };
  providerUsed?: string;
  metadata_json?: string | null;
  createdAt: string;
}

interface StudioTemplateItem {
  id: string;
  title: string;
  category: string;
  categoryLabel: string;
  offerType?: StudioOfferType;
  backdropStyle?: StudioBackdropStyle;
  eventType: string;
  eventLabel: string;
  channelScope: string;
  aspectRatio: StudioAspectRatio;
  motionPreset: StudioMotionPreset;
  transitionStyle: StudioTransitionStyle;
  primaryColor: string;
  accentColor: string;
  badgeText: string;
  ctaLabel: string;
  promptSkeleton: string;
  recommendedMood: StudioAudioMood;
  isCommunityRemix: boolean;
  isAdminCurated?: boolean;
  motionConfig?: StudioProMotionConfig | null;
  remixCount: number;
}

interface StudioAudioTrack {
  id: string;
  title: string;
  trackType?: StudioAudioTrackType;
  mood?: string;
  genre?: string;
  sectorTags?: string[];
  bpm?: number;
  durationSec: number;
  mimeType?: string;
  audioUrl: string;
  downloadable?: boolean;
  isOfficial?: boolean;
  sourceEngine?: string;
}

interface StudioWalletPayload {
  enabled: boolean;
  wallet: {
    freeTrialUsed: number;
    freeTrialRemaining: number;
    freeTrialEligible: boolean;
    freeTrialReason: string | null;
    creditsBalance: number;
    planCode: 'free' | string;
    monthlyQuota: number;
    monthlyUsed: number;
    monthlyRemaining: number;
    totalAvailableUnlocks: number;
    monthlyGenerationsUsed: number;
    monthlyGenerationsCap: number;
    autoRenew?: boolean;
    subscriptionRenewsAt: string | null;
  };
  advertiserCashWallet: {
    currency: string;
    availableMinor: number;
    formattedAvailable: string;
  };
  policies: {
    freeCatalogAndAudioEnabled: boolean;
    freeVideoComposeForSubscribers: boolean;
    allowGeminiCopyEnrichment?: boolean;
    allowAiVideoBlueprint?: boolean;
    aiVideoBlueprintCredits?: number;
    aiVideoBlueprintModel?: string;
    aiVideoBlueprintModelPrices?: Record<string, number>;
    aiVideoBlueprintDefaultMode?: 'local' | 'ai';
    allowHdVideoExport?: boolean;
    hdVideoExportExtraCredits?: number;
    providerRoutingMode?: string;
    campaignCashbackThresholdXofMinor: number;
    campaignCashbackCredits: number;
    pureAiVideoEnabled?: boolean;
    pureAiVideoCredits?: number;
    pureAiVideoPricingMatrix?: Record<'360p' | '480p' | '720p' | '1080p', Record<number, number>>;
  };
  usagePricing?: Record<
    string,
    {
      mode: string;
      featureGroup?: string;
      label: string;
      description: string;
      isFree: boolean;
      creditsCost: number;
      effectiveCreditsCost: number;
      enabled: boolean;
      monthlyLimit?: number;
      monthlyUsed?: number;
      monthlyRemaining?: number | null;
    }
  >;
  usageGroups?: Record<
    string,
    {
      id: string;
      label: string;
      description: string;
      enabled: boolean;
      monthlyLimit: number;
      monthlyUsed: number;
      monthlyRemaining: number | null;
    }
  >;
  pricing: {
    currency: string;
    currencySymbol: string;
    packs: Array<{
      id: string;
      label: string;
      credits: number;
      priceMinor: number;
      formattedPrice: string;
      formattedUnitPrice: string;
      badge?: string;
    }>;
    plans: Array<{
      id: string;
      label: string;
      monthlyCredits: number;
      monthlyPriceMinor: number;
      formattedMonthlyPrice: string;
      includesUnlimitedAudio: boolean;
      includesUnlimitedVideoCompose: boolean;
      badge?: string;
    }>;
  };
}

interface AIStudioWorkspaceProps {
  userRole: string;
  preferredCurrency: string;
  campaignContext: AiStudioCampaignContext | null;
  onClearCampaignContext: () => void;
  onReturnToCampaign: (payload: AiStudioCampaignReturnPayload) => void;
  onNavigateToWallet?: () => void;
  onOpenLocalCommerce?: () => void;
}

const VERTICAL_OPTIONS: Array<{
  id: StudioVertical;
  label: string;
  offerType: StudioOfferType;
  defaultBackdrop: StudioBackdropStyle;
  defaultMood: StudioAudioMood;
  serviceCtaHint: string;
}> = [
  { id: 'general', label: 'Polyvalent (Tout secteur)', offerType: 'both', defaultBackdrop: 'emerald_brand', defaultMood: 'afrobeats_upbeat', serviceCtaHint: 'Découvrir l’offre' },
  { id: 'promo', label: 'Promo Flash & Destockage', offerType: 'both', defaultBackdrop: 'sunset_warm', defaultMood: 'promo_flash', serviceCtaHint: 'Profiter de l’offre' },
  { id: 'mode', label: 'Mode & Prêt-à-Porter', offerType: 'product', defaultBackdrop: 'modern_interior', defaultMood: 'afrobeats_upbeat', serviceCtaHint: 'Voir la collection' },
  { id: 'beaute', label: 'Beauté & Cosmétiques', offerType: 'product', defaultBackdrop: 'marble_luxury', defaultMood: 'luxury_minimal', serviceCtaHint: 'Commander le soin' },
  { id: 'bijoux_luxe', label: 'Bijouterie, Montres & Luxe', offerType: 'product', defaultBackdrop: 'marble_luxury', defaultMood: 'luxury_minimal', serviceCtaHint: 'Découvrir la pièce' },
  { id: 'restaurant', label: 'Restauration & Traiteur', offerType: 'both', defaultBackdrop: 'kitchen_food', defaultMood: 'street_energetic', serviceCtaHint: 'Commander le menu' },
  { id: 'boissons_cafe', label: 'Café, Pâtisserie & Boissons', offerType: 'product', defaultBackdrop: 'cafe_bistro', defaultMood: 'acoustic_warm', serviceCtaHint: 'Déguster aujourd’hui' },
  { id: 'agroalimentaire', label: 'Agroalimentaire & Épicerie Bio', offerType: 'product', defaultBackdrop: 'nature_fresh', defaultMood: 'acoustic_warm', serviceCtaHint: 'Commander frais' },
  { id: 'tech', label: 'Tech, Smartphones & Gadgets', offerType: 'product', defaultBackdrop: 'neon_tech', defaultMood: 'electro_shop', serviceCtaHint: 'Voir les specs' },
  { id: 'electromenager', label: 'Électroménager & Maison', offerType: 'product', defaultBackdrop: 'studio_light', defaultMood: 'soft_corporate', serviceCtaHint: 'Équiper ma maison' },
  { id: 'ecommerce', label: 'E-Commerce & Boutique Multi-Produits', offerType: 'product', defaultBackdrop: 'emerald_brand', defaultMood: 'promo_flash', serviceCtaHint: 'Acheter maintenant' },
  { id: 'automobile', label: 'Automobile, Moto & Accessoires', offerType: 'both', defaultBackdrop: 'showroom_auto', defaultMood: 'trap_urban', serviceCtaHint: 'Réserver un essai' },
  { id: 'artisanat', label: 'Artisanat, Déco & Cadeaux', offerType: 'product', defaultBackdrop: 'craft_table', defaultMood: 'acoustic_warm', serviceCtaHint: 'Soutenir l’artisan' },
  { id: 'enfants_jouets', label: 'Enfants, Bébé & Jouets', offerType: 'product', defaultBackdrop: 'studio_light', defaultMood: 'afrobeats_upbeat', serviceCtaHint: 'Offrir ce coffret' },
  { id: 'animalerie', label: 'Animalerie & Soins Animaux', offerType: 'both', defaultBackdrop: 'nature_fresh', defaultMood: 'acoustic_warm', serviceCtaHint: 'Prendre soin de lui' },
  { id: 'agriculture', label: 'Agriculture, Terroir & Intrants', offerType: 'both', defaultBackdrop: 'nature_fresh', defaultMood: 'acoustic_warm', serviceCtaHint: 'Demander un devis' },
  { id: 'services', label: 'Services Pro, Agences & Conseil', offerType: 'service', defaultBackdrop: 'executive_office', defaultMood: 'soft_corporate', serviceCtaHint: 'Prendre rendez-vous' },
  { id: 'immobilier', label: 'Immobilier, Architecture & BTP', offerType: 'both', defaultBackdrop: 'modern_interior', defaultMood: 'luxury_minimal', serviceCtaHint: 'Planifier une visite' },
  { id: 'sante', label: 'Santé, Pharmacie & Cliniques', offerType: 'both', defaultBackdrop: 'clinical_clean', defaultMood: 'soft_corporate', serviceCtaHint: 'Prendre consultation' },
  { id: 'bien_etre_spa', label: 'Bien-être, Spa & Coiffure', offerType: 'service', defaultBackdrop: 'nature_fresh', defaultMood: 'luxury_minimal', serviceCtaHint: 'Réserver ma séance' },
  { id: 'fitness_sport', label: 'Fitness, Coaching & Sport', offerType: 'both', defaultBackdrop: 'sport_arena', defaultMood: 'trap_urban', serviceCtaHint: 'Démarrer le programme' },
  { id: 'education', label: 'Formation, Écoles & Coaching', offerType: 'service', defaultBackdrop: 'academy_campus', defaultMood: 'soft_corporate', serviceCtaHint: 'S’inscrire maintenant' },
  { id: 'finance_fintech', label: 'Finance, Assurance & Fintech', offerType: 'service', defaultBackdrop: 'executive_office', defaultMood: 'soft_corporate', serviceCtaHint: 'Ouvrir mon compte' },
  { id: 'voyages_hotel', label: 'Voyages, Hôtellerie & Tourisme', offerType: 'service', defaultBackdrop: 'sunset_warm', defaultMood: 'afrobeats_upbeat', serviceCtaHint: 'Réserver mon séjour' },
  { id: 'logistique', label: 'Transport, Livraison & Logistique', offerType: 'service', defaultBackdrop: 'showroom_auto', defaultMood: 'promo_flash', serviceCtaHint: 'Expédier un colis' },
  { id: 'saas_digital', label: 'SaaS, Logiciels & Services IT', offerType: 'service', defaultBackdrop: 'neon_tech', defaultMood: 'electro_shop', serviceCtaHint: 'Tester gratuitement' },
  { id: 'evenementiel', label: 'Événementiel, Spectacles & Loisirs', offerType: 'service', defaultBackdrop: 'event_stage', defaultMood: 'trap_urban', serviceCtaHint: 'Prendre ma place' },
  { id: 'energie_solaire', label: 'Énergie, Solaire & Industrie', offerType: 'both', defaultBackdrop: 'emerald_brand', defaultMood: 'soft_corporate', serviceCtaHint: 'Demander une étude' },
];

const BACKDROP_OPTIONS: Array<{
  id: StudioBackdropStyle;
  label: string;
  swatch: string;
  primaryColor: string;
  secondaryColor: string;
  cardColor: string;
  accentColor: string;
  textColor: string;
  ctaBgColor: string;
  ctaTextColor: string;
  previewImg?: string;
  isCatalogHighlight?: boolean;
}> = [
  { id: 'catalog_travertine', label: 'Galerie Travertin & Or', swatch: 'bg-stone-200 border border-amber-500', primaryColor: '#f5f0e8', secondaryColor: '#d6c8b4', cardColor: '#ffffff', accentColor: '#9a7137', textColor: '#1c1917', ctaBgColor: '#1c1917', ctaTextColor: '#f5f0e8', previewImg: catalogTravertineImg, isCatalogHighlight: true },
  { id: 'catalog_obsidian', label: 'Showroom Obsidienne & Or', swatch: 'bg-stone-950 border border-amber-400', primaryColor: '#0b0a09', secondaryColor: '#050404', cardColor: '#171411', accentColor: '#e2be52', textColor: '#fafaf9', ctaBgColor: '#e2be52', ctaTextColor: '#14110e', previewImg: catalogObsidianImg, isCatalogHighlight: true },
  { id: 'catalog_culinary', label: 'Table Ardoise & Chêne', swatch: 'bg-amber-950 border border-amber-500', primaryColor: '#160d08', secondaryColor: '#0d0704', cardColor: '#21130c', accentColor: '#f59e0b', textColor: '#fffbeb', ctaBgColor: '#f59e0b', ctaTextColor: '#1a0c06', previewImg: catalogCulinaryImg, isCatalogHighlight: true },
  { id: 'catalog_tech_glass', label: 'Verre Fumé & Cyan', swatch: 'bg-slate-950 border border-sky-400', primaryColor: '#090f17', secondaryColor: '#05080d', cardColor: '#101926', accentColor: '#38bdf8', textColor: '#f8fafc', ctaBgColor: '#38bdf8', ctaTextColor: '#08121f', previewImg: catalogTechGlassImg, isCatalogHighlight: true },
  { id: 'catalog_botanical_linen', label: 'Lin & Botanique Bio', swatch: 'bg-emerald-50 border border-emerald-500', primaryColor: '#f3efe8', secondaryColor: '#d0c9ba', cardColor: '#ffffff', accentColor: '#15803d', textColor: '#14261c', ctaBgColor: '#15803d', ctaTextColor: '#ffffff', previewImg: catalogBotanicalLinenImg, isCatalogHighlight: true },
  { id: 'catalog_executive', label: 'Architecture Béton & Noyer', swatch: 'bg-zinc-900 border border-emerald-500', primaryColor: '#18181b', secondaryColor: '#0f0e0d', cardColor: '#201e1c', accentColor: '#10b981', textColor: '#fafafa', ctaBgColor: '#10b981', ctaTextColor: '#022c22', previewImg: catalogExecutiveImg, isCatalogHighlight: true },
  { id: 'emerald_brand', label: 'Émeraude Signature', swatch: 'bg-emerald-700', primaryColor: '#041f18', secondaryColor: '#02120e', cardColor: '#072b21', accentColor: '#10b981', textColor: '#f8fafc', ctaBgColor: '#10b981', ctaTextColor: '#022c22', previewImg: backdropExecutiveCorporate },
  { id: 'marble_luxury', label: 'Marbre Noir & Or', swatch: 'bg-stone-800 border border-amber-400', primaryColor: '#110f0d', secondaryColor: '#090807', cardColor: '#1c1814', accentColor: '#eab308', textColor: '#fafaf9', ctaBgColor: '#eab308', ctaTextColor: '#1c1917', previewImg: backdropLuxuryMarble },
  { id: 'kitchen_food', label: 'Cuisine & Gourmet', swatch: 'bg-amber-900 border border-orange-500', primaryColor: '#1a0c06', secondaryColor: '#120804', cardColor: '#2b150b', accentColor: '#f59e0b', textColor: '#fffbeb', ctaBgColor: '#f59e0b', ctaTextColor: '#1a0c06', previewImg: backdropGourmetDining },
  { id: 'neon_tech', label: 'Cyber Néon Tech', swatch: 'bg-indigo-900 border border-cyan-400', primaryColor: '#050b18', secondaryColor: '#03060f', cardColor: '#0b162e', accentColor: '#06b6d4', textColor: '#f8fafc', ctaBgColor: '#06b6d4', ctaTextColor: '#04121c', previewImg: backdropTechCyber },
  { id: 'modern_interior', label: 'Villa & Architecture', swatch: 'bg-stone-700 border border-amber-500', primaryColor: '#241d17', secondaryColor: '#16110d', cardColor: '#2e251d', accentColor: '#d97706', textColor: '#fafaf9', ctaBgColor: '#d97706', ctaTextColor: '#ffffff', previewImg: backdropModernInterior },
  { id: 'nature_fresh', label: 'Botanique, Bio & Spa', swatch: 'bg-emerald-950 border border-emerald-400', primaryColor: '#062013', secondaryColor: '#03120a', cardColor: '#0b2e1c', accentColor: '#22c55e', textColor: '#f0fdf4', ctaBgColor: '#22c55e', ctaTextColor: '#052e16', previewImg: backdropBotanicalFresh },
  { id: 'executive_office', label: 'Cabinet & Finance', swatch: 'bg-slate-900 border border-sky-400', primaryColor: '#071426', secondaryColor: '#040a14', cardColor: '#0c1e38', accentColor: '#fbbf24', textColor: '#f8fafc', ctaBgColor: '#fbbf24', ctaTextColor: '#0f172a', previewImg: backdropExecutiveCorporate },
  { id: 'cafe_bistro', label: 'Café & Pâtisserie', swatch: 'bg-amber-950 border border-amber-400', primaryColor: '#23140d', secondaryColor: '#120905', cardColor: '#2f1a10', accentColor: '#fbbf24', textColor: '#fffbeb', ctaBgColor: '#fbbf24', ctaTextColor: '#23140d', previewImg: backdropGourmetDining },
  { id: 'mannequin_editorial_arch', label: 'Mannequin Arche Éditoriale', swatch: 'bg-stone-300 border border-amber-600', primaryColor: '#eee6db', secondaryColor: '#d6c6b3', cardColor: '#ffffff', accentColor: '#c59b27', textColor: '#1c1917', ctaBgColor: '#1c1917', ctaTextColor: '#ffffff', previewImg: mannequinArchImg },
  { id: 'mannequin_boutique_counter', label: 'Mannequin Boutique & Présentoir', swatch: 'bg-amber-100 border border-amber-700', primaryColor: '#f7f1e7', secondaryColor: '#e0d1bc', cardColor: '#ffffff', accentColor: '#b45309', textColor: '#1c1917', ctaBgColor: '#b45309', ctaTextColor: '#ffffff', previewImg: mannequinCounterImg },
  { id: 'studio_light', label: 'Studio Blanc Pur', swatch: 'bg-slate-100 border border-slate-300', primaryColor: '#f8fafc', secondaryColor: '#dbe3ec', cardColor: '#ffffff', accentColor: '#0f172a', textColor: '#0f172a', ctaBgColor: '#0f172a', ctaTextColor: '#ffffff', previewImg: backdropCycloramaImg },
  { id: 'sunset_warm', label: 'Horizon Sunset', swatch: 'bg-amber-600', primaryColor: '#331209', secondaryColor: '#1c0905', cardColor: '#471a0d', accentColor: '#f97316', textColor: '#fff7ed', ctaBgColor: '#f97316', ctaTextColor: '#ffffff', previewImg: backdropModernInterior },
  { id: 'craft_table', label: 'Atelier Chêne & Lin', swatch: 'bg-amber-900', primaryColor: '#241811', secondaryColor: '#140d09', cardColor: '#302017', accentColor: '#d97706', textColor: '#fef3c7', ctaBgColor: '#d97706', ctaTextColor: '#1c1917' },
  { id: 'clinical_clean', label: 'Clinique & Santé', swatch: 'bg-cyan-950 border border-teal-400', primaryColor: '#082f49', secondaryColor: '#041b2b', cardColor: '#0b3b57', accentColor: '#2dd4bf', textColor: '#f0fdfa', ctaBgColor: '#2dd4bf', ctaTextColor: '#042f2e', previewImg: backdropClinicalImg },
  { id: 'showroom_auto', label: 'Showroom Auto/Fret', swatch: 'bg-slate-950 border border-rose-500', primaryColor: '#090d16', secondaryColor: '#030508', cardColor: '#111622', accentColor: '#ef4444', textColor: '#f8fafc', ctaBgColor: '#ef4444', ctaTextColor: '#ffffff', previewImg: backdropShowroomImg },
  { id: 'event_stage', label: 'Scène VIP & Concert', swatch: 'bg-purple-950 border border-fuchsia-400', primaryColor: '#1d0b3b', secondaryColor: '#0d041c', cardColor: '#280f52', accentColor: '#e879f9', textColor: '#faf5ff', ctaBgColor: '#e879f9', ctaTextColor: '#1d0b3b', previewImg: backdropEventStageImg },
  { id: 'sport_arena', label: 'Arène Fitness & Sport', swatch: 'bg-slate-900 border border-lime-400', primaryColor: '#0a0f12', secondaryColor: '#040608', cardColor: '#121d24', accentColor: '#a3e635', textColor: '#f7fee7', ctaBgColor: '#a3e635', ctaTextColor: '#0a0f12' },
  { id: 'academy_campus', label: 'Académie & Formation', swatch: 'bg-indigo-950 border border-indigo-400', primaryColor: '#16143d', secondaryColor: '#0c0b24', cardColor: '#1e1b54', accentColor: '#818cf8', textColor: '#eef2ff', ctaBgColor: '#fbbf24', ctaTextColor: '#1e1b4b' },
];

const CATALOG_LAYOUT_OPTIONS: Array<{ id: CatalogLayoutStyle; label: string; hint: string }> = [
  { id: 'editorial_magazine', label: 'Magazine Éditorial', hint: '1 offre phare + grille' },
  { id: 'grid_glass', label: 'Grille Verre HD', hint: 'Cartes vitrées équilibrées' },
  { id: 'luxe_showcase', label: 'Galerie Luxe', hint: 'Cadres prestige & dorure' },
  { id: 'bento_modern', label: 'Bento Moderne', hint: 'Format asymétrique tendance' },
  { id: 'service_menu', label: 'Menu Services', hint: 'Liste élégante & tarifs' },
  { id: 'promo_mosaic', label: 'Mosaïque Promo', hint: 'Focus remises & badges' },
];

const CATALOG_SECTOR_PRESETS: Array<{
  id: string;
  label: string;
  offerKind: 'products' | 'services';
  vertical: StudioVertical;
  backdrop: StudioBackdropStyle;
  layout: CatalogLayoutStyle;
  headline: string;
  ctaLabel: string;
  items: Array<{ title: string; priceLabel: string; tagLabel: string }>;
}> = [
  {
    id: 'cat_mode',
    label: 'Boutique Mode',
    offerKind: 'products',
    vertical: 'mode',
    backdrop: 'catalog_travertine',
    layout: 'editorial_magazine',
    headline: 'Nouvelle Collection Capsule',
    ctaLabel: 'Commander la collection',
    items: [
      { title: 'Ensemble Lin Signature', priceLabel: '35 000 F', tagLabel: 'VEDETTE' },
      { title: 'Sac Cuir Structuré', priceLabel: '28 000 F', tagLabel: 'NOUVEAU' },
      { title: 'Lunettes Solaires Or', priceLabel: '14 500 F', tagLabel: '-15%' },
    ],
  },
  {
    id: 'cat_luxe',
    label: 'Bijoux & Luxe',
    offerKind: 'products',
    vertical: 'bijoux_luxe',
    backdrop: 'catalog_obsidian',
    layout: 'luxe_showcase',
    headline: 'Sélection Haute Joaillerie',
    ctaLabel: 'Réserver en boutique',
    items: [
      { title: 'Montre Chronographe Or', priceLabel: '95 000 F', tagLabel: 'ÉDITION LIMITÉE' },
      { title: 'Collier Maille Prestige', priceLabel: '42 000 F', tagLabel: 'OR 18K' },
      { title: 'Bracelet Jonc Sculpté', priceLabel: '29 000 F', tagLabel: 'COFFRET OFFERT' },
    ],
  },
  {
    id: 'cat_food',
    label: 'Resto & Traiteur',
    offerKind: 'products',
    vertical: 'restaurant',
    backdrop: 'catalog_culinary',
    layout: 'promo_mosaic',
    headline: 'Menu Dégustation du Jour',
    ctaLabel: 'Commander le menu',
    items: [
      { title: 'Assiette Grillades Chef', priceLabel: '8 500 F', tagLabel: 'BEST-SELLER' },
      { title: 'Burger Artisanal Fumé', priceLabel: '5 500 F', tagLabel: 'MENU COMPLET' },
      { title: 'Jus Gingembre & Passion', priceLabel: '2 000 F', tagLabel: 'FRAIS' },
    ],
  },
  {
    id: 'cat_tech',
    label: 'Tech & Gadgets',
    offerKind: 'products',
    vertical: 'tech',
    backdrop: 'catalog_tech_glass',
    layout: 'bento_modern',
    headline: 'Sélection High-Tech Pro',
    ctaLabel: 'Voir les offres',
    items: [
      { title: 'Smartphone 5G Pro 256Go', priceLabel: '245 000 F', tagLabel: 'GARANTIE 1 AN' },
      { title: 'Écouteurs ANC Studio', priceLabel: '24 000 F', tagLabel: '-20%' },
      { title: 'Montre Connectée AMOLED', priceLabel: '32 000 F', tagLabel: 'STOCK LIMITÉ' },
    ],
  },
  {
    id: 'cat_bio',
    label: 'Beauté & Bio',
    offerKind: 'products',
    vertical: 'beaute',
    backdrop: 'catalog_botanical_linen',
    layout: 'grid_glass',
    headline: 'Rituels Soins Naturels',
    ctaLabel: 'Commander mon rituel',
    items: [
      { title: 'Sérum Éclat Vitamine C', priceLabel: '18 000 F', tagLabel: '100% BIO' },
      { title: 'Huile Précieuse Karité', priceLabel: '12 000 F', tagLabel: 'PUR' },
      { title: 'Crème Hydratante Jour', priceLabel: '15 000 F', tagLabel: 'NOUVEAU' },
    ],
  },
  {
    id: 'cat_services',
    label: 'Agence & Services',
    offerKind: 'services',
    vertical: 'services',
    backdrop: 'catalog_executive',
    layout: 'service_menu',
    headline: 'Nos Prestations & Tarifs',
    ctaLabel: 'Prendre rendez-vous',
    items: [
      { title: 'Audit Stratégique & Conseil', priceLabel: 'Sur devis', tagLabel: '48H' },
      { title: 'Création Identité & Site Web', priceLabel: '150 000 F', tagLabel: 'CLÉ EN MAIN' },
      { title: 'Gestion Campagnes Social Ads', priceLabel: '65 000 F/mois', tagLabel: 'POPULAIRE' },
    ],
  },
  {
    id: 'cat_spa',
    label: 'Spa & Coiffure',
    offerKind: 'services',
    vertical: 'bien_etre_spa',
    backdrop: 'catalog_botanical_linen',
    layout: 'service_menu',
    headline: 'Carte des Soins & Bien-être',
    ctaLabel: 'Réserver ma séance',
    items: [
      { title: 'Massage Relaxant Pierres Chaudes', priceLabel: '25 000 F', tagLabel: '60 MIN' },
      { title: 'Soin Visage Éclat Profond', priceLabel: '20 000 F', tagLabel: '45 MIN' },
      { title: 'Forfait Détente Duo VIP', priceLabel: '45 000 F', tagLabel: '-15%' },
    ],
  },
  {
    id: 'cat_immo',
    label: 'Immobilier',
    offerKind: 'services',
    vertical: 'immobilier',
    backdrop: 'catalog_executive',
    layout: 'luxe_showcase',
    headline: 'Biens Disponibles à la Visite',
    ctaLabel: 'Planifier une visite',
    items: [
      { title: 'Villa Duplex Résidence Calme', priceLabel: '85M FCFA', tagLabel: 'TITRE FONCIER' },
      { title: 'Appartement Standing 4 Pièces', priceLabel: '450 000 F/m', tagLabel: 'MEUBLÉ' },
      { title: 'Terrain Viabilisé 500m²', priceLabel: '22M FCFA', tagLabel: 'OPPORTUNITÉ' },
    ],
  },
];

const AUDIO_MOOD_OPTIONS: Array<{ id: StudioAudioMood; label: string; bpm: number }> = [
  { id: 'afrobeats_upbeat', label: 'Afrobeats Dynamique', bpm: 112 },
  { id: 'promo_flash', label: 'Promo Flash Énergie', bpm: 128 },
  { id: 'luxury_minimal', label: 'Luxe Minimaliste', bpm: 92 },
  { id: 'street_energetic', label: 'Urbain Street', bpm: 120 },
  { id: 'soft_corporate', label: 'Corporate Doux', bpm: 100 },
  { id: 'electro_shop', label: 'Électro Boutique', bpm: 124 },
  { id: 'acoustic_warm', label: 'Acoustique Doux', bpm: 96 },
  { id: 'trap_urban', label: 'Trap & Impact', bpm: 136 },
];

const MOTION_PRESET_OPTIONS: Array<{ id: StudioMotionPreset; label: string; hint: string }> = [
  { id: 'ken_burns_zoom', label: 'Zoom Cinéma (Ken Burns)', hint: 'Approche progressive fluide sur le produit' },
  { id: 'parallax_float', label: 'Parallaxe Produit 2.5D', hint: 'Produit flottant détaché sur décor en mouvement' },
  { id: 'promo_pulse', label: 'Pulse Promo Flash', hint: 'Rythme vif idéal pour offres à durée limitée' },
  { id: 'luxury_drift', label: 'Glissement Luxe Doux', hint: 'Trajectoire soyeuse mode, beauté & prestige' },
  { id: 'slide_reveal', label: 'Révélation Panoramique', hint: 'Balayage latéral dynamique multi-angles' },
  { id: 'before_after_split', label: 'Focus Avant / Après', hint: 'Mise en avant transformation & preuve' },
];

const TRANSITION_STYLE_OPTIONS: Array<{ id: StudioTransitionStyle; label: string }> = [
  { id: 'smooth_fade', label: 'Fondu Cinématique' },
  { id: 'zoom_burst', label: 'Zoom Éclair' },
  { id: 'wipe_slide', label: 'Volet Glissé' },
  { id: 'flash_cut', label: 'Flash Promo' },
];

const QUICK_VIDEO_PRESETS: Array<{
  id: string;
  label: string;
  badgeText: string;
  motionPreset: StudioMotionPreset;
  transitionStyle: StudioTransitionStyle;
  mood: StudioAudioMood;
  accentColor: string;
}> = [
  {
    id: 'promo_flash',
    label: 'Promo Flash',
    badgeText: 'PROMO FLASH -30%',
    motionPreset: 'promo_pulse',
    transitionStyle: 'flash_cut',
    mood: 'promo_flash',
    accentColor: '#f59e0b',
  },
  {
    id: 'nouveau_produit',
    label: 'Nouveau Produit',
    badgeText: 'NOUVEL ARRIVAGE',
    motionPreset: 'parallax_float',
    transitionStyle: 'zoom_burst',
    mood: 'afrobeats_upbeat',
    accentColor: '#10b981',
  },
  {
    id: 'avant_apres',
    label: 'Avant / Après',
    badgeText: 'RÉSULTAT RÉEL',
    motionPreset: 'before_after_split',
    transitionStyle: 'wipe_slide',
    mood: 'electro_shop',
    accentColor: '#06b6d4',
  },
  {
    id: 'catalogue',
    label: 'Catalogue Rapide',
    badgeText: 'LIVRAISON EXPRESS',
    motionPreset: 'slide_reveal',
    transitionStyle: 'smooth_fade',
    mood: 'luxury_minimal',
    accentColor: '#ec4899',
  },
];

function formatRetentionCountdown(expiresAt?: string | null, storagePurged?: boolean): string | null {
  if (storagePurged) return 'Fichier serveur expiré (>30j) · Vignette conservée';
  if (!expiresAt) return null;
  const diffDays = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / (24 * 60 * 60 * 1000));
  if (diffDays <= 0) return 'Purge serveur imminente';
  return `Sauvegardé ${diffDays}j sur serveur`;
}

export interface StudioChannelMeta {
  id: string;
  label: string;
  aspectRatio: StudioAspectRatio;
  defaultCta: string;
  urlPlaceholder: string;
  badge: string;
  description: string;
}

export const STUDIO_CHANNELS: StudioChannelMeta[] = [
  {
    id: 'whatsapp_status',
    label: 'WhatsApp Statut',
    aspectRatio: '9:16',
    defaultCta: 'Commander sur WhatsApp',
    urlPlaceholder: 'https://wa.me/2250700000000',
    badge: '9:16 Vertical',
    description: 'Format plein écran 9:16 pour Statuts WhatsApp et stories',
  },
  {
    id: 'whatsapp_channel',
    label: 'WhatsApp Chaîne',
    aspectRatio: '1:1',
    defaultCta: 'Suivre la chaîne',
    urlPlaceholder: 'https://whatsapp.com/channel/...',
    badge: '1:1 Carré',
    description: 'Format carré 1:1 pour publications de Chaînes WhatsApp',
  },
  {
    id: 'tiktok',
    label: 'TikTok',
    aspectRatio: '9:16',
    defaultCta: 'Découvrir sur TikTok',
    urlPlaceholder: 'https://tiktok.com/@votre_compte',
    badge: '9:16 Vidéo',
    description: 'Format immersif 9:16 pour annonces et vidéos TikTok',
  },
  {
    id: 'instagram',
    label: 'Instagram',
    aspectRatio: '1:1',
    defaultCta: 'Acheter en ligne',
    urlPlaceholder: 'https://instagram.com/votre_boutique',
    badge: '1:1 Feed / 9:16',
    description: 'Format carré 1:1 ou 9:16 pour feed et stories Instagram',
  },
  {
    id: 'facebook',
    label: 'Facebook',
    aspectRatio: '1:1',
    defaultCta: 'En savoir plus',
    urlPlaceholder: 'https://facebook.com/votre_page',
    badge: '1:1 Post',
    description: 'Format universel 1:1 pour publications sponsorisées Facebook',
  },
  {
    id: 'youtube',
    label: 'YouTube (Shorts/Vidéo)',
    aspectRatio: '16:9',
    defaultCta: 'Regarder la vidéo',
    urlPlaceholder: 'https://youtube.com/@votre_chaine',
    badge: '16:9 / Shorts 9:16',
    description: 'Format paysage 16:9 ou vertical 9:16 pour Shorts et vidéo',
  },
  {
    id: 'telegram',
    label: 'Telegram',
    aspectRatio: '1:1',
    defaultCta: 'Rejoindre le canal',
    urlPlaceholder: 'https://t.me/votre_canal',
    badge: '1:1 Post',
    description: 'Format carré 1:1 pour canaux et groupes Telegram',
  },
  {
    id: 'web_partner',
    label: 'Sites Partenaires & Web',
    aspectRatio: '16:9',
    defaultCta: 'Visiter le site',
    urlPlaceholder: 'https://votre-site.com/offre',
    badge: '16:9 Display',
    description: 'Bannières web horizontales 16:9 et affichages display partenaires',
  },
];

export function buildInitialPromptFromContext(ctx: AiStudioCampaignContext | null): string {
  if (!ctx) return '';
  const parts: string[] = [];
  if (ctx.headline) {
    parts.push(`Accroche : « ${ctx.headline} »`);
  }
  if (ctx.bodyText) {
    parts.push(`Message : ${ctx.bodyText}`);
  }
  if (ctx.description && ctx.description !== ctx.bodyText) {
    parts.push(`Détails : ${ctx.description}`);
  }
  if (ctx.brandName) {
    parts.push(`Marque : ${ctx.brandName}`);
  }
  return parts.join(' — ');
}

export function generateOptimizedStudioPrompt({
  context,
  channelId,
  vertical,
  backdropStyle,
  headline,
  brandName,
  priceTag,
  productSubMode,
}: {
  context: AiStudioCampaignContext | null;
  channelId: string;
  vertical: StudioVertical;
  backdropStyle: StudioBackdropStyle;
  headline?: string;
  brandName?: string;
  priceTag?: string;
  productSubMode?: ProductSubMode;
}): string {
  const channelMeta = STUDIO_CHANNELS.find((c) => c.id === channelId) || STUDIO_CHANNELS[0];
  const brand = brandName || context?.brandName || 'Marque partenaire';
  const head = headline || context?.headline || 'Offre promotionnelle exclusive';
  const price = priceTag ? ` avec badge prix visible (${priceTag})` : '';

  const verticalStyles: Record<StudioVertical, string> = {
    general: 'composition publicitaire épurée et équilibrée, éclairage studio commercial impeccable',
    promo: 'dynamisme promotionnel fort, lisibilité instantanée et fort pouvoir d’attraction visuel',
    mode: 'rendu haute couture contemporain, textures textiles parfaitement nettes et éclairage feutré',
    beaute: 'pureté cosmétique raffinée, lumière douce sans ombre agressive, fraîcheur éclatante',
    bijoux_luxe: 'éclat joaillerie haute précision, reflets d’or et pierre sombre satinée sans éblouissement',
    restaurant: 'rendu gastronomique appétissant, lumière chaude dorée mettant en valeur la fraîcheur',
    boissons_cafe: 'ambiance café & pâtisserie chaleureuse, mousse dorée et arômes mis en scène',
    agroalimentaire: 'authenticité du terroir et fraîcheur biologique sous lumière matinale naturelle',
    tech: 'ambiance moderne et innovante, reflets métalliques soignés et éclairage high-tech contrasté',
    electromenager: 'équipement maison moderne, géométrie nette et studio lumineux rassurant',
    ecommerce: 'mise en scène boutique multi-produits orientée conversion immédiate',
    automobile: 'showroom automobile dramatique avec reflets carrosserie et puissance visuelle',
    artisanat: 'savoir-faire authentique posé sur bois brut avec ombres douces d’atelier',
    enfants_jouets: 'ambiance douce, ludique et sécurisante avec palette colorée harmonieuse',
    animalerie: 'complicité et soin naturel dans un cadre verdoyant lumineux',
    agriculture: 'productivité agricole durable, récolte saine et lumière naturelle plein champ',
    services: 'crédibilité exécutive B2B, clarté du service et confiance institutionnelle',
    immobilier: 'architecture intérieure contemporaine, volumes ouverts et lumière solaire dorée',
    sante: 'hygiène irréprochable, sérénité médicale et rigueur clinique apaisante',
    bien_etre_spa: 'relaxation sensorielle, pierres zen, botanique et harmonie spa',
    fitness_sport: 'énergie athlétique intense, contrastes sportifs et dynamisme',
    education: 'excellence académique et progression professionnelle lisible',
    finance_fintech: 'confiance financière, innovation digitale et prestige exécutif',
    voyages_hotel: 'évasion méditerranéenne et hospitalité premium sous lumière dorée',
    logistique: 'fiabilité et rapidité d’expédition avec identité logistique forte',
    saas_digital: 'interface moderne intuitive, productivité digitale et élégance cloud',
    evenementiel: 'atmosphère VIP sous projecteurs de scène et prestige événementiel',
    energie_solaire: 'autonomie énergétique verte, ingénierie solaire propre et durable',
  };

  const backdropLabels: Record<string, string> = {
    mannequin_editorial_arch: 'mannequin éditorial posant dans une alcôve architecturale avec arche et lumière studio rasante',
    mannequin_boutique_counter: 'mannequin boutique chic présentant l’article sur un comptoir bois précieux et vitrine',
    catalog_travertine: 'galerie boutique en marbre travertin crème, piédestal architectural et laiton brossé',
    catalog_obsidian: 'showroom luxe en obsidienne noire et reflets dorés chauds pour collection prestige',
    catalog_culinary: 'table en ardoise sombre et bois de chêne chaleureux façon chef gastronomique',
    catalog_tech_glass: 'plateau futuriste en verre fumé et aluminium brossé aux reflets cyan',
    catalog_botanical_linen: 'linge de lin biologique, pierre claire et feuillage botanique frais',
    catalog_executive: 'salon exécutif en noyer et béton architectural minimaliste pour services et immobilier',
    kitchen_food: 'ambiance cuisine de chef et table gastronomique aux tons chauds et reflets cuivrés',
    emerald_brand: 'fond dégradé vert émeraude signature WhatsAds et accents laiton',
    studio_light: 'cyclorama blanc pur studio avec ombrage naturel doux',
    marble_luxury: 'piédestal en marbre noir veiné d’or et reflets discrets',
    sunset_warm: 'teintes chaudes crépusculaires ambrées et dorées',
    neon_tech: 'arrière-plan cyber sombre avec accents subtils néon cyan et violet',
    craft_table: 'surface authentique en bois de chêne texturé et lin naturel',
    nature_fresh: 'décor frais botanique avec pierre zen et feuillage lumineux',
    modern_interior: 'architecture intérieure contemporaine avec arches travertin et soleil doux',
    executive_office: 'salon exécutif conseil & finance verre architectural et lumière tamisée',
    clinical_clean: 'cabinet clinique pur, propre et apaisant aux tons turquoise doux',
    showroom_auto: 'showroom asphalte et studio sombre à éclairage architectural ras',
    cafe_bistro: 'comptoir café espresso artisanal avec chaleur dorée et bois noir',
    event_stage: 'scène concert et gala VIP avec faisceaux lumineux violets',
    sport_arena: 'arène sportive dynamique sombre à éclats néon vert lime',
    academy_campus: 'campus académique prestigieux bleu nuit et or inspirant',
  };

  const modeContext =
    productSubMode === 'bg_replace'
      ? 'Détourage propre et intégration fluide du produit réel sans altération de son emballage.'
      : productSubMode === 'enhance'
      ? 'Sublimation et retouche HD des contours et couleurs du produit réel.'
      : 'Visuel publicitaire professionnel de haute précision (produit ou vitrine de service).';

  const decorDesc = backdropLabels[backdropStyle] || 'décor studio professionnel de qualité éditoriale';

  return (
    `Publicité professionnelle multi-canale pour ${channelMeta.label} (${channelMeta.aspectRatio}). ` +
    `${modeContext} ` +
    `Identité de « ${brand} » respectée avec fidélité absolue. ` +
    `Mise en scène : ${verticalStyles[vertical]}. ` +
    `Décor : ${decorDesc}. ` +
    `Accroche commerciale claire : « ${head} »${price}. ` +
    `Haute résolution 4K, contraste publicitaire premium et fort taux d’engagement.`
  );
}

function fileToNormalizedBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Lecture du fichier image impossible.'));
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxSide = 1280;
        const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
        const targetW = Math.max(1, Math.round((img.width || 1) * scale));
        const targetH = Math.max(1, Math.round((img.height || 1) * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(dataUrl);
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const keepPng =
          file.type === 'image/png' ||
          file.type === 'image/webp' ||
          /\.(?:png|webp)$/i.test(file.name);
        resolve(canvas.toDataURL(keepPng ? 'image/png' : 'image/jpeg', 0.9));
      };
      img.onerror = () => reject(new Error('Image illisible ou corrompue.'));
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  });
}

function ProtectedStudioCanvas({
  asset,
  refreshKey,
}: {
  asset: StudioAssetItem;
  refreshKey: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loadingCanvas, setLoadingCanvas] = useState(true);
  const [canvasError, setCanvasError] = useState<string | null>(null);
  const [mediaBlobUrl, setMediaBlobUrl] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let createdObjectUrl: string | null = null;

    async function loadProtectedPreview() {
      setLoadingCanvas(true);
      setCanvasError(null);
      setMediaBlobUrl(null);

      if (asset.storagePurged) {
        if (asset.assetKind === 'image' && asset.thumbnailPreviewDataUrl && canvasRef.current) {
          const fallbackImg = new Image();
          fallbackImg.onload = () => {
            if (cancelled) return;
            const c = canvasRef.current;
            if (c) {
              c.width = fallbackImg.width || 320;
              c.height = fallbackImg.height || 480;
              c.getContext('2d')?.drawImage(fallbackImg, 0, 0, c.width, c.height);
            }
            setLoadingCanvas(false);
          };
          fallbackImg.onerror = () => {
            if (!cancelled) {
              setCanvasError('Aperçu expiré.');
              setLoadingCanvas(false);
            }
          };
          fallbackImg.src = asset.thumbnailPreviewDataUrl;
          return;
        }
        setLoadingCanvas(false);
        return;
      }

      try {
        const token = getAuthToken();
        const url = `${asset.previewUrl}${asset.previewUrl.includes('?') ? '&' : '?'}v=${refreshKey}`;
        const headers: Record<string, string> = {};
        if (token && url.startsWith('/api/')) {
          headers['Authorization'] = `Bearer ${token}`;
        }
        const res = await fetch(url, {
          credentials: 'include',
          cache: 'no-store',
          headers,
        });
        if (!res.ok) {
          throw new Error('Aperçu protégé indisponible.');
        }
        const blob = await res.blob();
        if (cancelled) return;

        createdObjectUrl = URL.createObjectURL(blob);

        if (asset.assetKind === 'image') {
          const img = new Image();
          img.onload = () => {
            if (cancelled) return;
            const canvas = canvasRef.current;
            if (canvas) {
              canvas.width = img.naturalWidth || img.width || 720;
              canvas.height = img.naturalHeight || img.height || 1280;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.clearRect(0, 0, canvas.width, canvas.height);
                ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              }
            }
            if (createdObjectUrl) {
              URL.revokeObjectURL(createdObjectUrl);
              createdObjectUrl = null;
            }
            setLoadingCanvas(false);
          };
          img.onerror = () => {
            if (!cancelled) {
              setCanvasError('Impossible d’afficher l’aperçu.');
              setLoadingCanvas(false);
            }
          };
          img.src = createdObjectUrl;
        } else {
          setMediaBlobUrl(createdObjectUrl);
          setLoadingCanvas(false);
        }
      } catch (err) {
        if (!cancelled) {
          if (asset.assetKind === 'image' && asset.thumbnailPreviewDataUrl && canvasRef.current) {
            const fallbackImg = new Image();
            fallbackImg.onload = () => {
              if (cancelled) return;
              const c = canvasRef.current;
              if (c) {
                c.width = fallbackImg.width || 320;
                c.height = fallbackImg.height || 480;
                c.getContext('2d')?.drawImage(fallbackImg, 0, 0, c.width, c.height);
              }
              setLoadingCanvas(false);
            };
            fallbackImg.src = asset.thumbnailPreviewDataUrl;
            return;
          }
          setCanvasError(err instanceof Error ? err.message : 'Erreur aperçu.');
          setLoadingCanvas(false);
        }
      }
    }

    void loadProtectedPreview();
    return () => {
      cancelled = true;
      if (createdObjectUrl) URL.revokeObjectURL(createdObjectUrl);
    };
  }, [asset.id, asset.previewUrl, asset.assetKind, asset.storagePurged, asset.thumbnailPreviewDataUrl, refreshKey]);

  return (
    <div
      className="relative w-full h-full flex items-center justify-center select-none overflow-hidden rounded-2xl bg-slate-950"
      onContextMenu={(e) => e.preventDefault()}
      onDragStart={(e) => e.preventDefault()}
      style={{ WebkitTouchCallout: 'none', userSelect: 'none' }}
    >
      {asset.assetKind === 'image' ? (
        <>
          <canvas
            ref={canvasRef}
            onContextMenu={(e) => e.preventDefault()}
            className="max-w-full max-h-[500px] w-auto h-auto object-contain pointer-events-none select-none rounded-xl"
          />
          <div
            className="pointer-events-none absolute inset-0 z-10 cursor-not-allowed"
            onContextMenu={(e) => e.preventDefault()}
            onDragStart={(e) => e.preventDefault()}
          />
          {loadingCanvas && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/70 text-xs font-semibold text-white">
              Rendu protégé...
            </div>
          )}
          {canvasError && (
            <div className="absolute inset-0 z-20 flex items-center justify-center p-4 text-center text-xs text-rose-300 bg-slate-950/90">
              {canvasError}
            </div>
          )}
        </>
      ) : asset.assetKind === 'video' ? (
        mediaBlobUrl ? (
          <div className="relative w-full flex items-center justify-center">
            <video
              src={mediaBlobUrl}
              poster={asset.thumbnailPreviewDataUrl || undefined}
              controls
              playsInline
              controlsList="nodownload noplaybackrate"
              disablePictureInPicture
              onContextMenu={(e) => e.preventDefault()}
              className="max-h-[480px] w-full rounded-xl bg-black"
            />
            <span className="pointer-events-none absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-slate-950/80 border border-white/20 text-[10px] font-bold text-white">
              Aperçu filigrané · Téléch. 1x après publication
            </span>
          </div>
        ) : loadingCanvas ? (
          <div className="p-6 text-xs font-semibold text-white">Chargement de l’aperçu vidéo protégé...</div>
        ) : (
          <div className="relative flex flex-col items-center justify-center p-4 text-center space-y-2.5 max-w-sm">
            {asset.thumbnailPreviewDataUrl ? (
              <img
                src={asset.thumbnailPreviewDataUrl}
                alt={asset.title}
                draggable={false}
                onContextMenu={(e) => e.preventDefault()}
                className="max-h-[340px] rounded-xl border border-slate-700 object-contain opacity-90 select-none"
              />
            ) : (
              <Film className="w-12 h-12 text-slate-400" />
            )}
            <div className="text-xs font-bold text-white">{asset.title}</div>
            <p className="text-[11px] text-amber-200 bg-amber-950/70 border border-amber-700/50 px-3 py-2 rounded-xl">
              {canvasError || 'Le fichier serveur a expiré après 30 jours. La vignette d’aperçu reste disponible.'}
            </p>
          </div>
        )
      ) : (
        <div
          className="p-6 text-center space-y-3 text-white select-none"
          onContextMenu={(e) => e.preventDefault()}
        >
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-600/20 border border-emerald-500/40 flex items-center justify-center">
            <Music2 className="w-7 h-7 text-emerald-400" />
          </div>
          <div className="text-sm font-bold">{asset.title}</div>
          {mediaBlobUrl ? (
            <audio
              src={mediaBlobUrl}
              controls
              controlsList="nodownload"
              onContextMenu={(e) => e.preventDefault()}
              className="w-full max-w-xs mx-auto"
            />
          ) : (
            <div className="text-xs text-slate-400">
              {loadingCanvas ? 'Chargement du lecteur sécurisé...' : canvasError || 'Lecteur audio indisponible'}
            </div>
          )}
          <p className="text-[11px] text-amber-200/90 max-w-xs mx-auto">
            Écoute seule · Le son n’est jamais téléchargeable seul (mixé dans la vidéo de campagne).
          </p>
        </div>
      )}
    </div>
  );
}

export function AIStudioWorkspace({
  userRole,
  preferredCurrency,
  campaignContext,
  onClearCampaignContext,
  onReturnToCampaign,
  onNavigateToWallet,
  onOpenLocalCommerce,
}: AIStudioWorkspaceProps) {
  const isAdminUser = Boolean(
    userRole && (userRole.includes('admin') || ['moderator', 'superviseur', 'support'].includes(userRole))
  );

  const [walletStatus, setWalletStatus] = useState<StudioWalletPayload | null>(null);
  const [assets, setAssets] = useState<StudioAssetItem[]>([]);
  const [officialTracks, setOfficialTracks] = useState<StudioAudioTrack[]>([]);
  const [userTracks, setUserTracks] = useState<StudioAudioTrack[]>([]);

  const [activeTab, setActiveTab] = useState<StudioTabMode>('prompt');
  const [productSubMode, setProductSubMode] = useState<ProductSubMode>('studio_shot');
  const [targetChannel, setTargetChannel] = useState<string>(
    () => campaignContext?.channelType || 'whatsapp_status'
  );

  const currentChannelMeta =
    STUDIO_CHANNELS.find((c) => c.id === targetChannel) || STUDIO_CHANNELS[0];

  const [vertical, setVertical] = useState<StudioVertical>('general');
  const [aspectRatio, setAspectRatio] = useState<StudioAspectRatio>(() => {
    if (campaignContext?.channelType) {
      const found = STUDIO_CHANNELS.find((c) => c.id === campaignContext.channelType);
      if (found) return found.aspectRatio;
    }
    return '9:16';
  });
  const [backdropStyle, setBackdropStyle] = useState<StudioBackdropStyle>('emerald_brand');

  const [prompt, setPrompt] = useState(() => buildInitialPromptFromContext(campaignContext));
  const [brandName, setBrandName] = useState(() => campaignContext?.brandName || '');
  const [headline, setHeadline] = useState(() => campaignContext?.headline || '');
  const [subtitle, setSubtitle] = useState(() => campaignContext?.description || '');
  const [priceTag, setPriceTag] = useState('');
  const [creativePriceCurrency, setCreativePriceCurrency] = useState<CurrencyCode>(() =>
    normalizeSupportedCurrency(preferredCurrency)
  );
  const [priceCurrencyCustomPicked, setPriceCurrencyCustomPicked] = useState(false);

  useEffect(() => {
    if (!priceCurrencyCustomPicked) {
      setCreativePriceCurrency(normalizeSupportedCurrency(preferredCurrency));
    }
  }, [preferredCurrency, priceCurrencyCustomPicked]);

  const formattedCreativePrice = formatStudioPriceLabel(priceTag, creativePriceCurrency);
  const [badgeText, setBadgeText] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#041f18');
  const [secondaryColor, setSecondaryColor] = useState('#02120e');
  const [cardColor, setCardColor] = useState('#072b21');
  const [accentColor, setAccentColor] = useState('#10b981');
  const [textColor, setTextColor] = useState('#f8fafc');
  const [ctaBgColor, setCtaBgColor] = useState('#10b981');
  const [ctaTextColor, setCtaTextColor] = useState('#022c22');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const [activeTemplateMeta, setActiveTemplateMeta] = useState<StudioTemplateItem | null>(null);
  const [hideTextOverlay, setHideTextOverlay] = useState(false);
  const [ctaLabel, setCtaLabel] = useState(() => {
    if (campaignContext?.ctaText) return campaignContext.ctaText;
    const ch = STUDIO_CHANNELS.find((c) => c.id === (campaignContext?.channelType || 'whatsapp_status'));
    return ch?.defaultCta || 'Commander sur WhatsApp';
  });
  const [destinationUrl, setDestinationUrl] = useState(() => campaignContext?.destinationUrl || '');
  const [productImageBase64, setProductImageBase64] = useState<string>('');
  const [productTransform, setProductTransform] = useState<StudioProductTransform>(
    DEFAULT_STUDIO_PRODUCT_TRANSFORM
  );
  const [removeBackground, setRemoveBackground] = useState(true);
  const [promptRenderEngine, setPromptRenderEngine] = useState<'internal' | 'ai'>('internal');
  const [productRenderEngine, setProductRenderEngine] = useState<'internal' | 'ai'>('internal');
  const [mannequinEngine, setMannequinEngine] = useState<'internal' | 'ai'>('internal');
  const [catalogEngine, setCatalogEngine] = useState<'internal' | 'ai'>('internal');
  const [rewritingPrompt, setRewritingPrompt] = useState<'internal' | 'ai' | null>(null);
  const [pendingAiRewriteConfirm, setPendingAiRewriteConfirm] = useState(false);
  const [previewingTemplate, setPreviewingTemplate] = useState<StudioTemplateItem | null>(null);
  const [lastImageAsset, setLastImageAsset] = useState<StudioAssetItem | null>(null);
  const [hasPendingVisualChanges, setHasPendingVisualChanges] = useState(false);
  const [stageViewMode, setStageViewMode] = useState<'server' | 'live'>('live');
  const [catalogLayout, setCatalogLayout] = useState<CatalogLayoutStyle>('editorial_magazine');
  const [catalogOfferKind, setCatalogOfferKind] = useState<'products' | 'services'>('products');
  const [photoEditorTarget, setPhotoEditorTarget] = useState<
    { kind: 'product' } | { kind: 'catalog'; index: number } | null
  >(null);

  // Video Studio Controls (2.5D, Low-Cost Storyboard, Async Wan 2.1)
  const [videoSourceMode, setVideoSourceMode] = useState<'image_or_asset' | 'prompt_two_step'>('image_or_asset');
  const [videoImageAssetChoice, setVideoImageAssetChoice] = useState<'upload' | 'asset'>('upload');
  const [videoMode, setVideoMode] = useState<'25d' | 'storyboard' | 'pure_ai'>('25d');
  const [wanResolution, setWanResolution] = useState<'360p' | '480p' | '720p' | '1080p'>('720p');
  const [videoMotionPreset, setVideoMotionPreset] = useState<StudioMotionPreset>('parallax_float');
  const [videoTransitionStyle, setVideoTransitionStyle] = useState<StudioTransitionStyle>('smooth_fade');
  const [motionConfig, setMotionConfig] = useState<StudioProMotionConfig>(DEFAULT_PRO_MOTION_CONFIG);
  const [videoDurationSec, setVideoDurationSec] = useState<number>(12);
  const [videoPureAiMode, setVideoPureAiMode] = useState<boolean>(false);
  const [selectedVoiceoverId, setSelectedVoiceoverId] = useState<string>('');
  const [activeVideoJobId, setActiveVideoJobId] = useState<string | null>(null);
  const [videoJobProgress, setVideoJobProgress] = useState<number>(0);
  const [videoJobStage, setVideoJobStage] = useState<string>('');
  const [generationElapsedSec, setGenerationElapsedSec] = useState<number>(0);
  const [showAnimate25dModal, setShowAnimate25dModal] = useState<boolean>(false);
  const [animateModalMode, setAnimateModalMode] = useState<'25d' | 'storyboard'>('25d');
  const [animateModalAspectRatio, setAnimateModalAspectRatio] = useState<StudioAspectRatio>('9:16');
  const [remixingVideo, setRemixingVideo] = useState<boolean>(false);
  const [unlockingAudioAssetId, setUnlockingAudioAssetId] = useState<string | null>(null);
  const videoPollTimerRef = useRef<number | null>(null);
  const pollTransientErrorsRef = useRef<number>(0);

  // Montage Vidéo Pro (Editor légère côté client + FFmpeg sécurisé serveur)
  const videoEditorInputRef = useRef<HTMLInputElement | null>(null);
  const editorVideoRef = useRef<HTMLVideoElement | null>(null);
  const editorBgVideoRef = useRef<HTMLVideoElement | null>(null);
  const editorStageBoxRef = useRef<HTMLDivElement | null>(null);
  const [editorStageDims, setEditorStageDims] = useState<{ width: number; height: number }>({
    width: 320,
    height: 320,
  });
  const [editorSourceId, setEditorSourceId] = useState<string | null>(null);
  const [editorVaultId, setEditorVaultId] = useState<string | null>(null);
  const [editorSourceAssetId, setEditorSourceAssetId] = useState<string | null>(null);
  const [editorObjectUrl, setEditorObjectUrl] = useState<string | null>(null);
  const [editorSourceName, setEditorSourceName] = useState<string>('');
  const [editorMeta, setEditorMeta] = useState<{
    durationSec: number;
    width: number;
    height: number;
    hasAudio: boolean;
  } | null>(null);
  const [editorUploading, setEditorUploading] = useState<boolean>(false);
  const [editorDetectingCuts, setEditorDetectingCuts] = useState<boolean>(false);
  const [editorRendering, setEditorRendering] = useState<boolean>(false);
  const [editorSegments, setEditorSegments] = useState<Array<{ startSec: number; endSec: number }>>([]);
  const [editorPlayheadSec, setEditorPlayheadSec] = useState<number>(0);
  const [editorIsPlaying, setEditorIsPlaying] = useState<boolean>(false);
  const [editorRatio, setEditorRatio] = useState<StudioAspectRatio>('9:16');
  const [editorVideoTransform, setEditorVideoTransform] = useState<VideoEditorTransform>(
    DEFAULT_VIDEO_EDITOR_TRANSFORM
  );
  const [editorMotionConfig, setEditorMotionConfig] = useState<StudioProMotionConfig>({
    ...DEFAULT_PRO_MOTION_CONFIG,
    motionIn: 'none',
    motionLoop: 'none',
    atmosphere: 'none',
    motionText: 'stagger_pro',
    motionOut: 'hold_cta',
  });
  const [textStyle, setTextStyle] = useState<StudioTextStyleConfig>(DEFAULT_STUDIO_TEXT_STYLE);
  const [layerPositions, setLayerPositions] = useState<StudioLayerPositions>(DEFAULT_STUDIO_LAYER_POSITIONS);
  const [editorActiveDragLayer, setEditorActiveDragLayer] = useState<
    'video' | 'header' | 'title' | 'price' | 'cta' | null
  >(null);
  const editorVideoTransformRef = useRef<VideoEditorTransform>(editorVideoTransform);
  editorVideoTransformRef.current = editorVideoTransform;
  const layerPositionsRef = useRef<StudioLayerPositions>(layerPositions);
  layerPositionsRef.current = layerPositions;
  const editorStageDragRef = useRef<{
    layer: 'video' | 'header' | 'title' | 'price' | 'cta' | null;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({
    layer: null,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });
  const [editorSpeed, setEditorSpeed] = useState<number>(1);
  const [editorFilter, setEditorFilter] = useState<
    'none' | 'cinema_warm' | 'vivid_punch' | 'bw_noir' | 'luxury_gold' | 'fresh_teal'
  >('none');
  const [editorOrigVol, setEditorOrigVol] = useState<number>(1);
  const [editorMusVol, setEditorMusVol] = useState<number>(0.45);
  const [editorVoVol, setEditorVoVol] = useState<number>(1.15);
  const [editorAutoDuck, setEditorAutoDuck] = useState<boolean>(true);

  useEffect(() => {
    const el = editorStageBoxRef.current;
    if (!el) return;
    const syncDims = () => {
      const r = el.getBoundingClientRect();
      if (r.width > 40 && r.height > 40) {
        setEditorStageDims({ width: r.width, height: r.height });
      }
    };
    syncDims();
    if (typeof ResizeObserver !== 'undefined') {
      const obs = new ResizeObserver(syncDims);
      obs.observe(el);
      return () => obs.disconnect();
    }
    return undefined;
  }, [activeTab, editorRatio, editorObjectUrl, stageViewMode]);

  useEffect(() => {
    if (editorVideoRef.current) editorVideoRef.current.playbackRate = editorSpeed;
    if (editorBgVideoRef.current) editorBgVideoRef.current.playbackRate = editorSpeed;
  }, [editorSpeed, editorObjectUrl]);

  useEffect(() => {
    return () => {
      if (editorObjectUrl) {
        URL.revokeObjectURL(editorObjectUrl);
      }
    };
  }, [editorObjectUrl]);

  // Voix Off Studio (Micro gratuit 0 cr. + Gemini TTS)
  const [voiceoverSource, setVoiceoverSource] = useState<'mic' | 'tts'>('mic');
  const [isRecordingVoice, setIsRecordingVoice] = useState<boolean>(false);
  const [recordingSeconds, setRecordingSeconds] = useState<number>(0);
  const [recordedAudioBlob, setRecordedAudioBlob] = useState<Blob | null>(null);
  const [recordedAudioUrl, setRecordedAudioUrl] = useState<string | null>(null);
  const [voiceoverTtsText, setVoiceoverTtsText] = useState<string>('');
  const [voiceoverTtsVoice, setVoiceoverTtsVoice] = useState<'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr'>('Kore');
  const [voiceoverTitleInput, setVoiceoverTitleInput] = useState<string>('');
  const [savingVoiceover, setSavingVoiceover] = useState<boolean>(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordingChunksRef = useRef<BlobPart[]>([]);
  const recordingTimerRef = useRef<number | null>(null);

  // Auto-renew & Deposit Resume
  const [pendingAutoPurchase, setPendingAutoPurchase] = useState<{
    purchaseType: 'pack' | 'plan';
    code: string;
  } | null>(null);
  const [togglingAutoRenew, setTogglingAutoRenew] = useState<boolean>(false);

  // 1040+ Templates & Auto-Mutating Community Remixes
  const [templatesList, setTemplatesList] = useState<StudioTemplateItem[]>([]);
  const [templatesTotal, setTemplatesTotal] = useState<number>(1040);
  const [templatesCommunityTotal, setTemplatesCommunityTotal] = useState<number>(0);
  const [templatesCategories, setTemplatesCategories] = useState<
    Array<{ id: string; label: string; offerType?: StudioOfferType; defaultBackdrop?: string }>
  >([]);
  const [templatesEvents, setTemplatesEvents] = useState<Array<{ id: string; label: string }>>([]);
  const [tplOfferFilter, setTplOfferFilter] = useState<'all' | 'product' | 'service'>('all');
  const [tplCategoryFilter, setTplCategoryFilter] = useState<string>('all');
  const [tplEventFilter, setTplEventFilter] = useState<string>('all');
  const [tplSearch, setTplSearch] = useState<string>('');
  const [tplOnlyCommunity, setTplOnlyCommunity] = useState<boolean>(false);
  const [tplPage, setTplPage] = useState<number>(1);
  const [tplTotalPages, setTplTotalPages] = useState<number>(1);
  const [loadingTemplates, setLoadingTemplates] = useState<boolean>(false);

  // 640+ Royalty-Free Audio Catalog Filters (Musique vs Instru)
  const [audioSearch, setAudioSearch] = useState<string>('');
  const [audioTrackTypeFilter, setAudioTrackTypeFilter] = useState<'all' | 'musique' | 'instru'>('all');
  const [audioCategoryFilter, setAudioCategoryFilter] = useState<string>('all');
  const [audioPage, setAudioPage] = useState<number>(1);
  const [audioTotalPages, setAudioTotalPages] = useState<number>(1);
  const [audioCatalogTotal, setAudioCatalogTotal] = useState<number>(646);
  const [audioCounts, setAudioCounts] = useState<{ all: number; musique: number; instru: number }>({
    all: 646,
    musique: 420,
    instru: 226,
  });
  const [customAudioTrackType, setCustomAudioTrackType] = useState<StudioAudioTrackType>('musique');
  const [rightAudioTypeFilter, setRightAudioTypeFilter] = useState<'all' | 'musique' | 'instru'>('all');

  // Campaign / Draft Binding & Strict One-Time Post-Publication Download State
  const [bindings, setBindings] = useState<{
    drafts: StudioDraftBinding[];
    campaigns: StudioCampaignBinding[];
  }>({ drafts: [], campaigns: [] });
  const [selectedCampaignId, setSelectedCampaignId] = useState<string>('');
  const [selectedDraftId, setSelectedDraftId] = useState<string>(() => campaignContext?.draftId || '');
  const [creatingQuickDraft, setCreatingQuickDraft] = useState(false);
  const [downloadingAssetId, setDownloadingAssetId] = useState<string | null>(null);
  const [pendingOneTimeDownloadAsset, setPendingOneTimeDownloadAsset] = useState<StudioAssetItem | null>(null);
  const initialBindingAppliedRef = useRef(false);

  const activeCampaignId = selectedCampaignId || null;
  const activeDraftId = campaignContext?.draftId || selectedDraftId || null;
  const hasCampaignBinding = Boolean(activeCampaignId || activeDraftId);

  useEffect(() => {
    if (campaignContext?.draftId) {
      setSelectedDraftId(campaignContext.draftId);
      setSelectedCampaignId('');
    }
  }, [campaignContext?.draftId]);

  // Synchronisation dynamique si le contexte campagne est mis à jour
  useEffect(() => {
    if (campaignContext) {
      if (!prompt.trim()) {
        const auto = buildInitialPromptFromContext(campaignContext);
        if (auto) setPrompt(auto);
      }
      if (campaignContext.brandName && !brandName) setBrandName(campaignContext.brandName);
      if (campaignContext.headline && !headline) setHeadline(campaignContext.headline);
      if (campaignContext.description && !subtitle) setSubtitle(campaignContext.description);
      if (campaignContext.channelType && campaignContext.channelType !== targetChannel) {
        setTargetChannel(campaignContext.channelType);
        const meta = STUDIO_CHANNELS.find((c) => c.id === campaignContext.channelType);
        if (meta) {
          setAspectRatio(meta.aspectRatio);
          if (!ctaLabel || STUDIO_CHANNELS.some((s) => s.defaultCta === ctaLabel)) {
            setCtaLabel(campaignContext.ctaText || meta.defaultCta);
          }
        }
      }
    }
  }, [campaignContext]);

  const handleSelectChannel = (channelId: string) => {
    setTargetChannel(channelId);
    const meta = STUDIO_CHANNELS.find((c) => c.id === channelId);
    if (!meta) return;
    setAspectRatio(meta.aspectRatio);
    const isStdCta =
      STUDIO_CHANNELS.some((s) => s.defaultCta === ctaLabel) ||
      VERTICAL_OPTIONS.some((v) => v.serviceCtaHint === ctaLabel);
    if (!ctaLabel.trim() || isStdCta) {
      setCtaLabel(meta.defaultCta);
    }
    setHasPendingVisualChanges(true);
    setStageViewMode('live');
  };

  const [customBackdrops, setCustomBackdrops] = useState<
    Array<{
      id: string;
      label: string;
      category: string;
      catalogLayout?: CatalogLayoutStyle | null;
      isLight: boolean;
      primaryColor: string;
      secondaryColor: string;
      cardColor: string;
      accentColor: string;
      textColor: string;
      ctaBgColor: string;
      ctaTextColor: string;
      anchorX: number;
      anchorY: number;
      defaultScale: number;
      sourceEngine: string;
      previewUrl: string;
      sceneMeta?: StudioDecomposedSceneMeta | null;
    }>
  >([]);
  const [customEditableLayers, setCustomEditableLayers] = useState<StudioEditableLayer[]>([]);
  const [advertiserLogoBase64, setAdvertiserLogoBase64] = useState<string>('');
  const [sceneColorSettings, setSceneColorSettings] = useState<StudioSceneColorSettings>(
    DEFAULT_STUDIO_SCENE_COLOR_SETTINGS
  );
  const [activeCleanPlateOverride, setActiveCleanPlateOverride] = useState<string | null>(null);
  const [activeCleanPlateAlphaOverride, setActiveCleanPlateAlphaOverride] = useState<boolean | null>(null);

  interface SceneSnapshot {
    layers: StudioEditableLayer[];
    logo: string;
    colorSettings: StudioSceneColorSettings;
    productTransform: StudioProductTransform;
  }

  const initialBackdropLayersRef = useRef<StudioEditableLayer[]>([]);
  const undoStackRef = useRef<SceneSnapshot[]>([]);
  const redoStackRef = useRef<SceneSnapshot[]>([]);
  const lastUndoPushAtRef = useRef<number>(0);
  const [historyCounts, setHistoryCounts] = useState<{ undo: number; redo: number }>({
    undo: 0,
    redo: 0,
  });

  const cloneLayers = (list: StudioEditableLayer[]): StudioEditableLayer[] =>
    list.map((l) => ({
      ...l,
      ...(l.perspectiveQuad
        ? {
            perspectiveQuad: [
              { ...l.perspectiveQuad[0] },
              { ...l.perspectiveQuad[1] },
              { ...l.perspectiveQuad[2] },
              { ...l.perspectiveQuad[3] },
            ],
          }
        : {}),
    }));

  const captureSnapshot = (): SceneSnapshot => ({
    layers: cloneLayers(customEditableLayers),
    logo: advertiserLogoBase64,
    colorSettings: { ...sceneColorSettings },
    productTransform: { ...productTransform },
  });

  const pushUndoCheckpoint = (force = false) => {
    const now = Date.now();
    if (force || now - lastUndoPushAtRef.current > 650) {
      undoStackRef.current.push(captureSnapshot());
      if (undoStackRef.current.length > 40) {
        undoStackRef.current.shift();
      }
      redoStackRef.current = [];
      setHistoryCounts({
        undo: undoStackRef.current.length,
        redo: 0,
      });
    }
    lastUndoPushAtRef.current = now;
  };

  const applySnapshot = (snap: SceneSnapshot) => {
    setCustomEditableLayers(cloneLayers(snap.layers));
    setAdvertiserLogoBase64(snap.logo);
    setSceneColorSettings({ ...snap.colorSettings });
    setProductTransform({ ...snap.productTransform });
    setHasPendingVisualChanges(true);
    setStageViewMode('live');
  };

  const handleUndoScene = () => {
    const prev = undoStackRef.current.pop();
    if (!prev) return;
    redoStackRef.current.push(captureSnapshot());
    applySnapshot(prev);
    lastUndoPushAtRef.current = 0;
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
  };

  const handleRedoScene = () => {
    const next = redoStackRef.current.pop();
    if (!next) return;
    undoStackRef.current.push(captureSnapshot());
    applySnapshot(next);
    lastUndoPushAtRef.current = 0;
    setHistoryCounts({
      undo: undoStackRef.current.length,
      redo: redoStackRef.current.length,
    });
  };

  const allBackdropOptions = useMemo(() => {
    const customList = customBackdrops.map((cb) => ({
      id: cb.id as StudioBackdropStyle,
      label: cb.label,
      swatch: cb.isLight ? 'bg-slate-100 border border-slate-300' : 'bg-slate-900 border border-emerald-500',
      primaryColor: cb.primaryColor,
      secondaryColor: cb.secondaryColor,
      cardColor: cb.cardColor,
      accentColor: cb.accentColor,
      textColor: cb.textColor,
      ctaBgColor: cb.ctaBgColor,
      ctaTextColor: cb.ctaTextColor,
      previewImg: cb.previewUrl,
      isCustom: true,
    }));
    return [...BACKDROP_OPTIONS, ...customList];
  }, [customBackdrops]);

  const currentColorPalette: StudioColorPalette = {
    primaryColor,
    secondaryColor,
    cardColor,
    accentColor,
    textColor,
    ctaBgColor,
    ctaTextColor,
  };

  const applyColorPalettePatch = (patch: Partial<StudioColorPalette>) => {
    const nextPrimary = patch.primaryColor !== undefined ? patch.primaryColor : primaryColor;
    const nextSecondary = patch.secondaryColor !== undefined ? patch.secondaryColor : secondaryColor;
    if (patch.primaryColor !== undefined) setPrimaryColor(patch.primaryColor);
    if (patch.secondaryColor !== undefined) setSecondaryColor(patch.secondaryColor);
    if (patch.cardColor !== undefined) setCardColor(patch.cardColor);
    if (patch.accentColor !== undefined) setAccentColor(patch.accentColor);
    if (patch.textColor !== undefined) setTextColor(patch.textColor);
    if (patch.ctaBgColor !== undefined) setCtaBgColor(patch.ctaBgColor);
    if (patch.ctaTextColor !== undefined) setCtaTextColor(patch.ctaTextColor);

    if (patch.primaryColor !== undefined || patch.secondaryColor !== undefined) {
      setSceneColorSettings((prev) => ({
        ...prev,
        backdropTintColor: nextPrimary,
        backdropTintSecondaryColor: nextSecondary,
      }));
    }

    setHasPendingVisualChanges(true);
    setStageViewMode('live');
  };

  const applyBackdropColorsOnly = (styleId: StudioBackdropStyle) => {
    const preset = allBackdropOptions.find((b) => b.id === styleId);
    if (!preset) return;
    setPrimaryColor(preset.primaryColor);
    setSecondaryColor(preset.secondaryColor);
    setCardColor(preset.cardColor);
    setAccentColor(preset.accentColor);
    setTextColor(preset.textColor);
    setCtaBgColor(preset.ctaBgColor);
    setCtaTextColor(preset.ctaTextColor);
  };

  const hasManualProductTransformRef = useRef(false);

  const handleSelectBackdrop = (styleId: StudioBackdropStyle, opts?: { keepTemplate?: boolean }) => {
    setBackdropStyle(styleId);
    setActiveCleanPlateOverride(null);
    setActiveCleanPlateAlphaOverride(null);
    applyBackdropColorsOnly(styleId);
    const customMatch = customBackdrops.find((cb) => cb.id === styleId);
    if (customMatch?.category === 'catalog' && customMatch.catalogLayout) {
      setCatalogLayout(customMatch.catalogLayout);
    }
    if (customMatch?.sceneMeta?.layers?.length) {
      const cloned = cloneLayers(customMatch.sceneMeta.layers);
      initialBackdropLayersRef.current = cloneLayers(cloned);
      setCustomEditableLayers(cloned);
      if (customMatch.sceneMeta.aspectRatio) {
        setAspectRatio(customMatch.sceneMeta.aspectRatio);
      }
    } else {
      initialBackdropLayersRef.current = [];
      setCustomEditableLayers([]);
    }
    setSceneColorSettings({ ...DEFAULT_STUDIO_SCENE_COLOR_SETTINGS });
    undoStackRef.current = [];
    redoStackRef.current = [];
    lastUndoPushAtRef.current = 0;
    setHistoryCounts({ undo: 0, redo: 0 });
    if (!hasManualProductTransformRef.current) {
      if (customMatch) {
        setProductTransform((prev) => ({
          ...prev,
          scale: Math.max(0.4, Math.min(2.0, customMatch.defaultScale || 1)),
          offsetX: Math.max(-45, Math.min(45, Math.round(customMatch.anchorX || 0))),
          offsetY: Math.max(-45, Math.min(45, Math.round(customMatch.anchorY || 0))),
          rotationDeg: 0,
        }));
      } else {
        setProductTransform(DEFAULT_STUDIO_PRODUCT_TRANSFORM);
      }
    }
    if (!opts?.keepTemplate) {
      setSelectedTemplateId(null);
      setActiveTemplateMeta(null);
    }
    setHasPendingVisualChanges(true);
    setStageViewMode('live');
  };

  const handleChangeDecomposedLayers = (next: StudioEditableLayer[]) => {
    pushUndoCheckpoint();
    setCustomEditableLayers(next);
    setHasPendingVisualChanges(true);
    setStageViewMode('live');
  };

  const handleChangeSceneColorSettings = (next: StudioSceneColorSettings) => {
    pushUndoCheckpoint();
    setSceneColorSettings(next);
    if (next.backdropTintColor && /^#[0-9a-fA-F]{6}$/.test(next.backdropTintColor)) {
      setPrimaryColor(next.backdropTintColor);
    }
    if (
      next.backdropTintSecondaryColor &&
      /^#[0-9a-fA-F]{6}$/.test(next.backdropTintSecondaryColor)
    ) {
      setSecondaryColor(next.backdropTintSecondaryColor);
    }
    setHasPendingVisualChanges(true);
    setStageViewMode('live');
  };

  const handleResetSceneEdits = () => {
    pushUndoCheckpoint(true);
    setActiveCleanPlateOverride(null);
    setActiveCleanPlateAlphaOverride(null);
    applyBackdropColorsOnly(backdropStyle);
    const activeCustom = customBackdrops.find((cb) => cb.id === backdropStyle);
    if (initialBackdropLayersRef.current.length > 0) {
      setCustomEditableLayers(cloneLayers(initialBackdropLayersRef.current));
    } else if (activeCustom?.sceneMeta?.layers?.length) {
      setCustomEditableLayers(cloneLayers(activeCustom.sceneMeta.layers));
    }
    setSceneColorSettings({ ...DEFAULT_STUDIO_SCENE_COLOR_SETTINGS });
    if (activeCustom) {
      setProductTransform({
        ...DEFAULT_STUDIO_PRODUCT_TRANSFORM,
        scale: Math.max(0.4, Math.min(2.0, activeCustom.defaultScale || 1)),
        offsetX: Math.max(-45, Math.min(45, Math.round(activeCustom.anchorX || 0))),
        offsetY: Math.max(-45, Math.min(45, Math.round(activeCustom.anchorY || 0))),
        rotationDeg: 0,
      });
    } else {
      setProductTransform(DEFAULT_STUDIO_PRODUCT_TRANSFORM);
    }
    setHasPendingVisualChanges(true);
    setStageViewMode('live');
  };

  const handleSyncCampaignFieldsToLayers = () => {
    if (customEditableLayers.length === 0) return;
    pushUndoCheckpoint();
    setCustomEditableLayers((prev) =>
      prev.map((layer) => {
        if (layer.locked) return layer;
        if (layer.role === 'title' && headline.trim()) {
          return { ...layer, text: headline.trim() };
        }
        if (layer.role === 'subtitle' && subtitle.trim()) {
          return { ...layer, text: subtitle.trim() };
        }
        if (layer.role === 'price_badge' && (formattedCreativePrice || badgeText.trim())) {
          return { ...layer, text: formattedCreativePrice || badgeText.trim() };
        }
        if (layer.role === 'cta_button' && ctaLabel.trim()) {
          return { ...layer, text: ctaLabel.trim() };
        }
        return layer;
      })
    );
    setHasPendingVisualChanges(true);
    setStageViewMode('live');
    setSuccessMsg('Vos textes de campagne ont été injectés dans les zones cliquables du décor.');
  };

  const handleSelectVertical = (newVert: StudioVertical) => {
    setVertical(newVert);
    const meta = VERTICAL_OPTIONS.find((v) => v.id === newVert);
    if (meta) {
      handleSelectBackdrop(meta.defaultBackdrop);
      setAudioMood(meta.defaultMood);
      if (meta.offerType === 'service') {
        setCatalogOfferKind('services');
        setCatalogLayout('service_menu');
      } else {
        setCatalogOfferKind('products');
      }
      if (
        meta.offerType === 'service' &&
        (!ctaLabel.trim() ||
          STUDIO_CHANNELS.some((s) => s.defaultCta === ctaLabel) ||
          VERTICAL_OPTIONS.some((v) => v.serviceCtaHint === ctaLabel))
      ) {
        setCtaLabel(meta.serviceCtaHint);
      }
    }
    setHasPendingVisualChanges(true);
    setStageViewMode('live');
  };

  const handleApplyCatalogPreset = (presetId: string) => {
    const preset = CATALOG_SECTOR_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setVertical(preset.vertical);
    setCatalogOfferKind(preset.offerKind);
    setBackdropStyle(preset.backdrop);
    setActiveCleanPlateOverride(null);
    setActiveCleanPlateAlphaOverride(null);
    applyBackdropColorsOnly(preset.backdrop);
    const customMatch = customBackdrops.find((cb) => cb.id === preset.backdrop);
    if (customMatch?.sceneMeta?.layers?.length) {
      const cloned = cloneLayers(customMatch.sceneMeta.layers);
      initialBackdropLayersRef.current = cloneLayers(cloned);
      setCustomEditableLayers(cloned);
    } else {
      initialBackdropLayersRef.current = [];
      setCustomEditableLayers([]);
    }
    setSceneColorSettings({ ...DEFAULT_STUDIO_SCENE_COLOR_SETTINGS });
    setCatalogLayout(preset.layout);
    setHeadline(preset.headline);
    setCtaLabel(preset.ctaLabel);
    setCatalogItems((prev) =>
      preset.items.map((item, idx) => ({
        id: prev[idx]?.id || `c_${Date.now()}_${idx}`,
        title: item.title,
        priceLabel: item.priceLabel,
        tagLabel: item.tagLabel,
        imageBase64: prev[idx]?.imageBase64 || '',
      }))
    );
    setHasPendingVisualChanges(true);
    setStageViewMode('live');
    setSuccessMsg(`Décor & mise en page catalogue « ${preset.label} » appliqués ! Personnalisez les couleurs ou articles.`);
  };

  const studioRoutingMode = walletStatus?.policies?.providerRoutingMode || 'hybrid_flux_local';
  const isLocalZeroCostRouting = studioRoutingMode === 'local_zero_cost';
  const aiRewriteRule = walletStatus?.usagePricing?.prompt_rewrite_ai;
  const aiRewriteGrp = aiRewriteRule?.featureGroup
    ? walletStatus?.usageGroups?.[aiRewriteRule.featureGroup]
    : undefined;
  const aiRewriteEnabled =
    walletStatus?.policies?.allowGeminiCopyEnrichment !== false &&
    !isLocalZeroCostRouting &&
    aiRewriteRule?.enabled !== false &&
    aiRewriteGrp?.enabled !== false;
  const aiRewriteCost = aiRewriteRule?.effectiveCreditsCost ?? 1;

  const createSilentQuickDraft = useCallback(async (): Promise<string | null> => {
    try {
      const res = await apiRequest<{ draft: StudioDraftBinding }>('/api/v1/ai-studio/quick-draft', {
        method: 'POST',
        body: {
          title: headline.trim() || brandName.trim() || 'Brouillon campagne Studio Créa',
          channelType: targetChannel,
        },
      });
      setSelectedDraftId(res.draft.id);
      setSelectedCampaignId('');
      setBindings((prev) => ({
        ...prev,
        drafts: [res.draft, ...prev.drafts.filter((d) => d.id !== res.draft.id)],
      }));
      return res.draft.id;
    } catch {
      return null;
    }
  }, [headline, brandName, targetChannel]);

  const handleCreateQuickDraft = async () => {
    setCreatingQuickDraft(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiRequest<{ draft: StudioDraftBinding }>('/api/v1/ai-studio/quick-draft', {
        method: 'POST',
        body: {
          title: headline.trim() || brandName.trim() || 'Brouillon campagne Studio Créa',
          channelType: targetChannel,
        },
      });
      setSelectedDraftId(res.draft.id);
      setSelectedCampaignId('');
      setBindings((prev) => ({
        ...prev,
        drafts: [res.draft, ...prev.drafts.filter((d) => d.id !== res.draft.id)],
      }));
      setSuccessMsg(`Brouillon « ${res.draft.title} » créé et lié à Studio Créa !`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de créer le brouillon de campagne.');
    } finally {
      setCreatingQuickDraft(false);
    }
  };

  const executePromptRewrite = async (engine: 'internal' | 'ai') => {
    if (!hasCampaignBinding && !isAdminUser) {
      setErrorMsg('Liez d’abord un brouillon de campagne ou une campagne WhatsAds pour utiliser l’optimiseur Studio Créa.');
      return;
    }
    setRewritingPrompt(engine);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const rawText =
        prompt.trim() ||
        buildInitialPromptFromContext(campaignContext) ||
        `${brandName || 'Produit'} ${headline || 'Offre spéciale'}`.trim();
      const res = await apiRequest<{
        optimizedPrompt: string;
        headline?: string;
        ctaLabel?: string;
        badgeText?: string;
        recommendedMood?: StudioAudioMood;
        recommendedMotion?: StudioMotionPreset;
        recommendedTransition?: StudioTransitionStyle;
        providerUsed?: string;
        engineUsed?: 'internal' | 'ai';
        creditsSpent?: number;
        cached?: boolean;
      }>('/api/v1/ai-studio/rewrite-prompt', {
        method: 'POST',
        body: {
          campaignId: activeCampaignId || undefined,
          draftId: activeDraftId || undefined,
          prompt: rawText,
          brandName: brandName.trim() || undefined,
          vertical,
          channelScope: targetChannel,
          priceTag: priceTag.trim() || undefined,
          mode: activeTab,
          language: campaignContext?.language || 'fr',
          engine,
        },
      });
      setPrompt(res.optimizedPrompt);
      setHasPendingVisualChanges(true);
      if (!headline.trim() && res.headline) setHeadline(res.headline);
      if (!badgeText.trim() && res.badgeText) setBadgeText(res.badgeText);
      if (res.recommendedMotion) setVideoMotionPreset(res.recommendedMotion);
      if (res.recommendedTransition) setVideoTransitionStyle(res.recommendedTransition);
      if (res.recommendedMood) setAudioMood(res.recommendedMood);
      if (engine === 'ai') {
        if (res.cached) {
          setSuccessMsg('Prompt déjà optimisé en cache (0 crédit débité) !');
        } else {
          setSuccessMsg(
            res.creditsSpent && res.creditsSpent > 0
              ? `Prompt réécrit par l'IA avancée (${res.creditsSpent} crédit${res.creditsSpent > 1 ? 's' : ''} prélevé${res.creditsSpent > 1 ? 's' : ''}) !`
              : `Prompt réécrit et optimisé par l'IA avancée (${currentChannelMeta.label}) !`
          );
          await loadStudioState();
        }
      } else {
        setSuccessMsg(`Prompt optimisé par le moteur interne WhatsAds (${currentChannelMeta.label}) !`);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur réécriture prompt.');
    } finally {
      setRewritingPrompt(null);
    }
  };

  const handleRequestRewrite = (engine: 'internal' | 'ai') => {
    if (!hasCampaignBinding && !isAdminUser) {
      setErrorMsg('Démarrez ou sélectionnez un brouillon de campagne ci-dessus avant de modifier votre création.');
      return;
    }
    if (engine === 'internal') {
      void executePromptRewrite('internal');
      return;
    }
    if (!aiRewriteEnabled) {
      setErrorMsg('La réécriture par IA avancée est désactivée par l’administrateur. Utilisez l’Optimiseur Interne.');
      return;
    }
    if (aiRewriteCost > 0 && !isAdminUser) {
      setPendingAiRewriteConfirm(true);
      return;
    }
    void executePromptRewrite('ai');
  };

  // Catalog items (2-6 products or services)
  const [catalogItems, setCatalogItems] = useState<
    Array<{ id: string; title: string; priceLabel: string; tagLabel: string; imageBase64: string }>
  >([
    { id: 'c1', title: 'Article 1', priceLabel: '12 000 FCFA', tagLabel: 'VEDETTE', imageBase64: '' },
    { id: 'c2', title: 'Article 2', priceLabel: '18 500 FCFA', tagLabel: 'NOUVEAU', imageBase64: '' },
  ]);

  // Audio synthesis fields
  const [audioMood, setAudioMood] = useState<StudioAudioMood>('afrobeats_upbeat');
  const [audioDuration, setAudioDuration] = useState(15);
  const [audioTitleInput, setAudioTitleInput] = useState('');

  // Selected / Active Asset & Audio Pairing
  const [activeAsset, setActiveAsset] = useState<StudioAssetItem | null>(null);
  const [previewRefreshKey, setPreviewRefreshKey] = useState(1);
  const [selectedAudioTrackId, setSelectedAudioTrackId] = useState<string>('');
  const [cachedSelectedTrack, setCachedSelectedTrack] = useState<StudioAudioTrack | null>(null);
  const [composeVideoOnValidate, setComposeVideoOnValidate] = useState(false);

  // Playback helper for audio preview bar
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const audioPlayerRef = useRef<HTMLAudioElement | null>(null);

  // UI states
  const [generating, setGenerating] = useState(false);
  const [generatingStageLabel, setGeneratingStageLabel] = useState<string | null>(null);
  const [validating, setValidating] = useState(false);
  const [composingVideo, setComposingVideo] = useState(false);
  const [buyingCode, setBuyingCode] = useState<string | null>(null);
  const [showPurchaseModal, setShowPurchaseModal] = useState(false);
  const [inlineDepositOpen, setInlineDepositOpen] = useState(false);
  const [inlineDepositAmountMinor, setInlineDepositAmountMinor] = useState<number>(500);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const productFileInputRef = useRef<HTMLInputElement | null>(null);

  const loadAudioLibraryPage = useCallback(
    async (opts?: { mood?: string; trackType?: 'all' | 'musique' | 'instru'; q?: string; page?: number }) => {
      try {
        const m = opts?.mood ?? audioCategoryFilter;
        const tt = opts?.trackType ?? audioTrackTypeFilter;
        const q = opts?.q ?? audioSearch;
        const p = opts?.page ?? audioPage;
        const res = await apiRequest<{
          officialTracks: StudioAudioTrack[];
          userTracks: StudioAudioTrack[];
          totalOfficial?: number;
          catalogCount?: number;
          counts?: { all: number; musique: number; instru: number };
          page?: number;
          totalPages?: number;
        }>(
          `/api/v1/ai-studio/audio-library?trackType=${encodeURIComponent(tt)}&mood=${encodeURIComponent(
            m
          )}&q=${encodeURIComponent(q)}&page=${p}&limit=24`
        );
        const fetchedOfficial = res.officialTracks || [];
        const fetchedUser = res.userTracks || [];
        setOfficialTracks(fetchedOfficial);
        setUserTracks(fetchedUser);
        if (res.catalogCount) setAudioCatalogTotal(res.catalogCount);
        if (res.counts) setAudioCounts(res.counts);
        if (res.totalPages) setAudioTotalPages(res.totalPages);
        if (res.page) setAudioPage(res.page);
        if (!selectedAudioTrackId && fetchedOfficial.length) {
          setSelectedAudioTrackId(fetchedOfficial[0].id);
          setCachedSelectedTrack(fetchedOfficial[0]);
        } else if (selectedAudioTrackId) {
          const matchInPage = [...fetchedUser, ...fetchedOfficial].find((t) => t.id === selectedAudioTrackId);
          if (matchInPage) setCachedSelectedTrack(matchInPage);
        }
      } catch {
        // silent
      }
    },
    [audioCategoryFilter, audioTrackTypeFilter, audioSearch, audioPage, selectedAudioTrackId]
  );

  const loadTemplatesPage = useCallback(
    async (opts?: {
      offerType?: 'all' | 'product' | 'service';
      category?: string;
      eventType?: string;
      q?: string;
      onlyCommunity?: boolean;
      page?: number;
    }) => {
      setLoadingTemplates(true);
      try {
        const ot = opts?.offerType ?? tplOfferFilter;
        const cat = opts?.category ?? tplCategoryFilter;
        const evt = opts?.eventType ?? tplEventFilter;
        const q = opts?.q ?? tplSearch;
        const com = opts?.onlyCommunity ?? tplOnlyCommunity;
        const p = opts?.page ?? tplPage;
        const res = await apiRequest<{
          templates: StudioTemplateItem[];
          total: number;
          officialTotal: number;
          communityTotal: number;
          page: number;
          totalPages: number;
          categories: Array<{ id: string; label: string; offerType?: StudioOfferType; defaultBackdrop?: string }>;
          events: Array<{ id: string; label: string }>;
        }>(
          `/api/v1/ai-studio/templates?offerType=${encodeURIComponent(ot)}&category=${encodeURIComponent(
            cat
          )}&eventType=${encodeURIComponent(evt)}&q=${encodeURIComponent(q)}&onlyCommunity=${
            com ? '1' : '0'
          }&page=${p}&limit=12`
        );
        setTemplatesList(res.templates || []);
        setTemplatesTotal(res.total || 1040);
        setTemplatesCommunityTotal(res.communityTotal || 0);
        setTplTotalPages(res.totalPages || 1);
        setTplPage(res.page || 1);
        if (res.categories?.length) setTemplatesCategories(res.categories);
        if (res.events?.length) setTemplatesEvents(res.events);
      } catch {
        // silent
      } finally {
        setLoadingTemplates(false);
      }
    },
    [tplOfferFilter, tplCategoryFilter, tplEventFilter, tplSearch, tplOnlyCommunity, tplPage]
  );

  const loadStudioState = useCallback(async () => {
    try {
      const [wRes, libRes, bindRes, backdropsRes] = await Promise.all([
        apiRequest<StudioWalletPayload>(`/api/v1/ai-studio/wallet?currency=${encodeURIComponent(preferredCurrency)}`),
        apiRequest<{ assets: StudioAssetItem[] }>('/api/v1/ai-studio/assets'),
        apiRequest<{ drafts: StudioDraftBinding[]; campaigns: StudioCampaignBinding[] }>('/api/v1/ai-studio/campaign-bindings').catch(() => ({
          drafts: [],
          campaigns: [],
        })),
        apiRequest<{
          backdrops: Array<{
            id: string;
            label: string;
            category: string;
            catalogLayout?: CatalogLayoutStyle | null;
            isLight: boolean;
            primaryColor: string;
            secondaryColor: string;
            cardColor: string;
            accentColor: string;
            textColor: string;
            ctaBgColor: string;
            ctaTextColor: string;
            anchorX: number;
            anchorY: number;
            defaultScale: number;
            sourceEngine: string;
            previewUrl: string;
            sceneMeta?: StudioDecomposedSceneMeta | null;
          }>;
        }>('/api/v1/ai-studio/backdrops').catch(() => ({ backdrops: [] })),
      ]);
      setWalletStatus(wRes);
      const loadedAssets = libRes.assets || [];
      setAssets(loadedAssets);
      setBindings({ drafts: bindRes.drafts || [], campaigns: bindRes.campaigns || [] });
      if (backdropsRes?.backdrops) {
        setCustomBackdrops(backdropsRes.backdrops);
      }
      if (!campaignContext?.draftId && !initialBindingAppliedRef.current) {
        if (bindRes.drafts?.[0]?.id) {
          setSelectedDraftId(bindRes.drafts[0].id);
          setSelectedCampaignId('');
          initialBindingAppliedRef.current = true;
        } else if (bindRes.campaigns?.[0]?.id) {
          setSelectedCampaignId(bindRes.campaigns[0].id);
          setSelectedDraftId('');
          initialBindingAppliedRef.current = true;
        }
      }
      await Promise.all([loadAudioLibraryPage(), loadTemplatesPage()]);
      setActiveAsset((prev) => {
        if (prev) {
          const refreshed = loadedAssets.find((a) => a.id === prev.id);
          return refreshed || prev;
        }
        return loadedAssets[0] || null;
      });
      const latestImg = loadedAssets.find((a) => a.assetKind === 'image' && !a.storagePurged) || null;
      if (latestImg) {
        setLastImageAsset((prev) => prev || latestImg);
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur chargement Studio Créa.');
    }
  }, [preferredCurrency, loadAudioLibraryPage, loadTemplatesPage, campaignContext?.draftId]);

  useEffect(() => {
    loadStudioState();
  }, [loadStudioState]);

  useEffect(() => {
    if (!generating && !composingVideo) {
      setGenerationElapsedSec(0);
      return;
    }
    setGenerationElapsedSec(0);
    const id = window.setInterval(() => {
      setGenerationElapsedSec((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [generating, composingVideo]);

  const audioObjectUrlRef = useRef<string | null>(null);

  useEffect(() => {
    return () => {
      if (audioPlayerRef.current) {
        audioPlayerRef.current.pause();
        audioPlayerRef.current = null;
      }
      if (audioObjectUrlRef.current) {
        URL.revokeObjectURL(audioObjectUrlRef.current);
        audioObjectUrlRef.current = null;
      }
      if (videoPollTimerRef.current) {
        window.clearTimeout(videoPollTimerRef.current);
        videoPollTimerRef.current = null;
      }
      if (recordingTimerRef.current) {
        window.clearInterval(recordingTimerRef.current);
        recordingTimerRef.current = null;
      }
    };
  }, []);

  const togglePlayTrack = async (track: StudioAudioTrack) => {
    if (playingTrackId === track.id && audioPlayerRef.current) {
      audioPlayerRef.current.pause();
      setPlayingTrackId(null);
      return;
    }
    if (audioPlayerRef.current) {
      audioPlayerRef.current.pause();
    }
    if (audioObjectUrlRef.current) {
      URL.revokeObjectURL(audioObjectUrlRef.current);
      audioObjectUrlRef.current = null;
    }
    try {
      let playUrl = track.audioUrl;
      if (playUrl.startsWith('/api/')) {
        const token = getAuthToken();
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = `Bearer ${token}`;
        const res = await fetch(playUrl, { credentials: 'include', cache: 'no-store', headers });
        if (!res.ok) throw new Error('Lecture audio indisponible');
        const blob = await res.blob();
        playUrl = URL.createObjectURL(blob);
        audioObjectUrlRef.current = playUrl;
      }
      const el = new Audio(playUrl);
      el.onended = () => setPlayingTrackId(null);
      el.onerror = () => setPlayingTrackId(null);
      await el.play();
      audioPlayerRef.current = el;
      setPlayingTrackId(track.id);
    } catch {
      setPlayingTrackId(null);
    }
  };

  const handleProductFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const b64 = await fileToNormalizedBase64(file);
      setProductImageBase64(b64);
      setProductTransform(DEFAULT_STUDIO_PRODUCT_TRANSFORM);
      setHasPendingVisualChanges(true);
      setStageViewMode('live');
      setErrorMsg(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de lire cette photo.');
    }
  };

  const handleCatalogFileSelect = async (index: number, e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const b64 = await fileToNormalizedBase64(file);
      setCatalogItems((prev) => prev.map((it, idx) => (idx === index ? { ...it, imageBase64: b64 } : it)));
      setHasPendingVisualChanges(true);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lecture photo article.');
    }
  };

  const handleOpenPhotoEditor = (target: { kind: 'product' } | { kind: 'catalog'; index: number }) => {
    setErrorMsg(null);
    setPhotoEditorTarget(target);
    if (!hasCampaignBinding && !isAdminUser) {
      void createSilentQuickDraft();
    }
  };

  const handleUnlockLockedAudioAsset = async (asset: StudioAssetItem) => {
    if (!hasCampaignBinding && !isAdminUser) {
      setErrorMsg('Démarrez ou sélectionnez un brouillon de campagne avant de débloquer cet audio.');
      return;
    }
    setUnlockingAudioAssetId(asset.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiRequest<{
        unlocked: boolean;
        secureUrl: string;
        creditsSpent?: number;
      }>(`/api/v1/ai-studio/assets/${asset.id}/unlock`, {
        method: 'POST',
        body: {
          campaignId: activeCampaignId || undefined,
          draftId: activeDraftId || undefined,
        },
      });
      if (asset.id === selectedAudioTrackId) {
        setCachedSelectedTrack((prev) =>
          prev && prev.id === asset.id
            ? { ...prev, audioUrl: res.secureUrl || prev.audioUrl }
            : prev
        );
      }
      setSuccessMsg(`Piste « ${asset.title} » débloquée et prête pour vos montages vidéo !`);
      await loadStudioState();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Déblocage audio impossible.';
      setErrorMsg(msg);
      if (
        (err instanceof ApiError && err.status === 402) ||
        msg.toLowerCase().includes('crédit') ||
        msg.toLowerCase().includes('essai')
      ) {
        setShowPurchaseModal(true);
      }
    } finally {
      setUnlockingAudioAssetId(null);
    }
  };

  const handleGenerate = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!hasCampaignBinding && !isAdminUser) {
      setErrorMsg('Démarrez un brouillon de campagne (1 clic) ou liez une campagne existante avant de générer dans Studio Créa.');
      return;
    }

    if (activeTab === 'audio') {
      setGenerating(true);
      try {
        const res = await apiRequest<{ asset: StudioAssetItem }>('/api/v1/ai-studio/generate', {
          method: 'POST',
          body: {
            mode: 'audio',
            trackType: customAudioTrackType,
            mood: audioMood,
            durationSec: audioDuration,
            title: audioTitleInput.trim() || undefined,
            campaignId: activeCampaignId || undefined,
            draftId: activeDraftId || undefined,
            vertical,
          },
        });
        setActiveAsset(res.asset);
        setSelectedAudioTrackId(res.asset.id);
        setCachedSelectedTrack({
          id: res.asset.id,
          title: res.asset.title,
          mood: audioMood,
          trackType: customAudioTrackType,
          durationSec: res.asset.durationSec || audioDuration,
          isOfficial: false,
          audioUrl: res.asset.unlockedUrl || res.asset.previewUrl,
        });
        setSuccessMsg(
          res.asset.status === 'unlocked'
            ? `${customAudioTrackType === 'musique' ? 'Musique' : 'Instru'} « ${res.asset.title} » débloquée et ajoutée à votre campagne (écoutable et mixable dans vos vidéos).`
            : `${customAudioTrackType === 'musique' ? 'Musique' : 'Instru'} « ${res.asset.title} » générée en aperçu (débloquez-la ci-dessous pour la mixer dans vos vidéos).`
        );
        await loadStudioState();
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erreur génération musicale.';
        setErrorMsg(msg);
        if (
          (err instanceof ApiError && err.status === 402) ||
          msg.toLowerCase().includes('crédit') ||
          msg.toLowerCase().includes('solde') ||
          msg.toLowerCase().includes('essai')
        ) {
          setShowPurchaseModal(true);
        }
      } finally {
        setGenerating(false);
      }
      return;
    }

    const modeToSend =
      activeTab === 'prompt'
        ? 'prompt'
        : activeTab === 'product'
        ? productSubMode
        : activeTab === 'mannequin'
        ? 'mannequin'
        : 'catalog';

    if (modeToSend === 'prompt' && !prompt.trim() && !productImageBase64) {
      setErrorMsg('Décrivez votre visuel publicitaire ou importez la photo de votre produit.');
      return;
    }

    if (['enhance', 'bg_replace', 'studio_shot', 'mannequin'].includes(modeToSend) && !productImageBase64) {
      setErrorMsg('Importez d’abord la photo réelle de votre produit pour préserver sa fidélité.');
      return;
    }

    if (modeToSend === 'catalog') {
      const namedItems = catalogItems.filter((c) => c.title.trim());
      if (namedItems.length < 2) {
        setErrorMsg('Ajoutez au moins 2 articles ou services avec un titre pour générer votre catalogue.');
        return;
      }
    }

    const effectiveRemoveBackground = modeToSend === 'enhance' ? false : removeBackground;
    const selectedRenderEngine =
      modeToSend === 'mannequin'
        ? mannequinEngine
        : modeToSend === 'catalog'
        ? catalogEngine
        : modeToSend === 'prompt'
        ? promptRenderEngine
        : activeTab === 'product'
        ? productRenderEngine
        : undefined;

    setGenerating(true);
    setGeneratingStageLabel(null);
    try {
      let preparedProductImageBase64 = productImageBase64 || undefined;
      if (effectiveRemoveBackground && selectedRenderEngine !== 'ai' && preparedProductImageBase64) {
        setGeneratingStageLabel('Détourage intelligent local...');
        const browserCut = await runBrowserNeuralCutout(preparedProductImageBase64, {
          maxSide: 940,
          onStage: (lbl) => setGeneratingStageLabel(lbl),
        });
        if (browserCut?.cutoutDataUrl) {
          preparedProductImageBase64 = browserCut.cutoutDataUrl;
        }
      }

      let preparedCatalogItems =
        modeToSend === 'catalog'
          ? catalogItems
              .filter((c) => c.title.trim() || c.imageBase64)
              .map((c) => ({
                imageBase64: c.imageBase64 || undefined,
                title: c.title.trim() || 'Offre',
                priceLabel: c.priceLabel.trim()
                  ? formatStudioPriceLabel(c.priceLabel, creativePriceCurrency)
                  : undefined,
                tagLabel: c.tagLabel.trim() || undefined,
              }))
          : undefined;

      if (modeToSend === 'catalog' && effectiveRemoveBackground && selectedRenderEngine !== 'ai' && preparedCatalogItems) {
        for (let idx = 0; idx < preparedCatalogItems.length; idx++) {
          const itemImg = preparedCatalogItems[idx].imageBase64;
          if (!itemImg) continue;
          setGeneratingStageLabel(`Détourage article ${idx + 1}/${preparedCatalogItems.length}...`);
          const cutItem = await runBrowserNeuralCutout(itemImg, { maxSide: 680 });
          if (cutItem?.cutoutDataUrl) {
            preparedCatalogItems[idx] = { ...preparedCatalogItems[idx], imageBase64: cutItem.cutoutDataUrl };
          }
        }
      }

      setGeneratingStageLabel('Composition studio HD en cours...');
      const res = await apiRequest<{ asset: StudioAssetItem }>('/api/v1/ai-studio/generate', {
        method: 'POST',
        body: {
          mode: modeToSend,
          prompt: prompt.trim() || headline.trim() || 'Mise en valeur produit',
          brandName: hideTextOverlay ? undefined : (brandName.trim() || undefined),
          headline: hideTextOverlay ? undefined : (headline.trim() || undefined),
          subtitle: hideTextOverlay ? undefined : (subtitle.trim() || undefined),
          priceTag: hideTextOverlay ? undefined : (formattedCreativePrice || undefined),
          priceCurrency: creativePriceCurrency,
          ctaLabel: hideTextOverlay ? undefined : (ctaLabel.trim() || undefined),
          badgeText: hideTextOverlay ? undefined : (badgeText.trim() || undefined),
          destinationUrl: destinationUrl.trim() || undefined,
          vertical,
          aspectRatio,
          backdropStyle,
          primaryColor,
          accentColor,
          colorOverrides: currentColorPalette,
          textStyle: hideTextOverlay ? undefined : textStyle,
          overlayPositions: hideTextOverlay ? undefined : layerPositions,
          customLayerOverrides:
            customEditableLayers.length > 0 ||
            Boolean(activeCleanPlateOverride) ||
            Boolean(sceneColorSettings.backdropTintColor) ||
            (sceneColorSettings.preset && sceneColorSettings.preset !== 'original') ||
            (sceneColorSettings.brightnessPct ?? 100) !== 100 ||
            (sceneColorSettings.contrastPct ?? 100) !== 100 ||
            (sceneColorSettings.saturatePct ?? 100) !== 100 ||
            (sceneColorSettings.warmthPct ?? 0) !== 0
              ? {
                  layers: !hideTextOverlay
                    ? customEditableLayers
                    : customEditableLayers.filter(
                        (l) =>
                          l.role !== 'title' &&
                          l.role !== 'subtitle' &&
                          l.role !== 'price_badge' &&
                          l.role !== 'cta_button'
                      ),
                  logoImageBase64: advertiserLogoBase64 || null,
                  sceneColorSettings,
                  cleanPlateOverrideDataUrl: activeCleanPlateOverride || null,
                }
              : undefined,
          catalogLayout: modeToSend === 'catalog' ? catalogLayout : undefined,
          templateId: selectedTemplateId || undefined,
          channelScope: targetChannel,
          removeBackground: effectiveRemoveBackground,
          preserveProductPixels: true,
          hideTextOverlay,
          renderEngine: selectedRenderEngine,
          productImageBase64: preparedProductImageBase64,
          productTransform: preparedProductImageBase64 ? productTransform : undefined,
          catalogItems: preparedCatalogItems,
          campaignId: activeCampaignId || undefined,
          draftId: activeDraftId || undefined,
          language: campaignContext?.language || 'fr',
        },
      });
      setActiveAsset(res.asset);
      if (res.asset.assetKind === 'image') {
        setLastImageAsset(res.asset);
      }
      setHasPendingVisualChanges(false);
      setPreviewingTemplate(null);
      setStageViewMode('server');
      setPreviewRefreshKey((k) => k + 1);
      setSuccessMsg(
        'Aperçu filigrané généré dans votre brouillon ! Validez pour la campagne ; le téléchargement 1x se débloquera après publication par nos éditeurs.'
      );
      await loadStudioState();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors de la génération.';
      setErrorMsg(msg);
      if (
        (err instanceof ApiError && err.status === 402) ||
        msg.toLowerCase().includes('crédit') ||
        msg.toLowerCase().includes('solde') ||
        msg.toLowerCase().includes('essai') ||
        msg.toLowerCase().includes('aperçus')
      ) {
        setShowPurchaseModal(true);
      }
    } finally {
      setGenerating(false);
      setGeneratingStageLabel(null);
    }
  };

  const audioChoicesMap = new Map<string, StudioAudioTrack>();
  if (cachedSelectedTrack && cachedSelectedTrack.id === selectedAudioTrackId) {
    audioChoicesMap.set(cachedSelectedTrack.id, cachedSelectedTrack);
  }
  for (const tr of [...userTracks, ...officialTracks]) {
    audioChoicesMap.set(tr.id, tr);
  }
  const allAudioChoicesRaw = Array.from(audioChoicesMap.values());
  const voiceoverTracks = allAudioChoicesRaw.filter((t) => t.trackType === 'voiceover');
  const allAudioChoices = allAudioChoicesRaw.filter((t) => t.trackType !== 'voiceover');
  const selectedTrack = allAudioChoices.find((t) => t.id === selectedAudioTrackId) || null;
  const selectedVoiceoverTrack = voiceoverTracks.find((t) => t.id === selectedVoiceoverId) || null;
  const reusableImageAsset =
    activeAsset?.assetKind === 'image' && !activeAsset.storagePurged
      ? activeAsset
      : lastImageAsset && !lastImageAsset.storagePurged
      ? lastImageAsset
      : null;

  const selectTrackForMood = useCallback(
    async (targetMood: StudioAudioMood) => {
      const localMatch = allAudioChoices.find((tr) => tr.mood === targetMood);
      if (localMatch) {
        setSelectedAudioTrackId(localMatch.id);
        setCachedSelectedTrack(localMatch);
        return;
      }
      try {
        const res = await apiRequest<{ officialTracks?: StudioAudioTrack[]; userTracks?: StudioAudioTrack[] }>(
          `/api/v1/ai-studio/audio-library?mood=${encodeURIComponent(targetMood)}&limit=1`
        );
        const found = res.officialTracks?.[0] || res.userTracks?.[0];
        if (found) {
          setSelectedAudioTrackId(found.id);
          setCachedSelectedTrack(found);
        }
      } catch {
        // silent fallback
      }
    },
    [allAudioChoices]
  );

  const handleApplyTemplate = (tpl: StudioTemplateItem) => {
    setSelectedTemplateId(tpl.id);
    setActiveTemplateMeta(tpl);
    setPreviewingTemplate(null);
    setPrompt(
      `${tpl.promptSkeleton}${brandName ? ` Marque : ${brandName}.` : ''}${priceTag ? ` Offre : ${priceTag}.` : ''}`
    );
    if (VERTICAL_OPTIONS.some((v) => v.id === tpl.category)) {
      setVertical(tpl.category as StudioVertical);
    }
    const targetBackdrop =
      tpl.backdropStyle && allBackdropOptions.some((b) => b.id === tpl.backdropStyle)
        ? tpl.backdropStyle
        : backdropStyle;
    if (tpl.backdropStyle && allBackdropOptions.some((b) => b.id === tpl.backdropStyle)) {
      setBackdropStyle(tpl.backdropStyle);
      setActiveCleanPlateOverride(null);
      setActiveCleanPlateAlphaOverride(null);
      const customMatch = customBackdrops.find((cb) => cb.id === tpl.backdropStyle);
      if (customMatch?.sceneMeta?.layers?.length) {
        const cloned = cloneLayers(customMatch.sceneMeta.layers);
        initialBackdropLayersRef.current = cloneLayers(cloned);
        setCustomEditableLayers(cloned);
      } else {
        initialBackdropLayersRef.current = [];
        setCustomEditableLayers([]);
      }
      if (customMatch && !hasManualProductTransformRef.current) {
        setProductTransform((prev) => ({
          ...prev,
          scale: Math.max(0.4, Math.min(2.0, customMatch.defaultScale || 1)),
          offsetX: Math.max(-45, Math.min(45, Math.round(customMatch.anchorX || 0))),
          offsetY: Math.max(-45, Math.min(45, Math.round(customMatch.anchorY || 0))),
        }));
      }
    }
    setSceneColorSettings({ ...DEFAULT_STUDIO_SCENE_COLOR_SETTINGS });
    const baseTheme = allBackdropOptions.find((b) => b.id === targetBackdrop);
    setPrimaryColor(tpl.primaryColor);
    setSecondaryColor(baseTheme?.secondaryColor || '#050811');
    setCardColor(baseTheme?.cardColor || tpl.primaryColor);
    setAccentColor(tpl.accentColor);
    setTextColor(baseTheme?.textColor || '#ffffff');
    setCtaBgColor(tpl.accentColor);
    setCtaTextColor(baseTheme?.ctaTextColor || '#0f172a');
    setAspectRatio(tpl.aspectRatio);
    setVideoMotionPreset(tpl.motionPreset);
    setVideoTransitionStyle(tpl.transitionStyle);
    setMotionConfig(tpl.motionConfig || DEFAULT_PRO_MOTION_CONFIG);
    setBadgeText(tpl.badgeText);
    setCtaLabel(tpl.ctaLabel);
    setAudioMood(tpl.recommendedMood);
    void selectTrackForMood(tpl.recommendedMood);
    setHasPendingVisualChanges(true);
    setStageViewMode('live');
    if (!['product', 'mannequin', 'video', 'catalog'].includes(activeTab)) {
      setActiveTab('prompt');
    }
    setSuccessMsg(
      `Template ${tpl.offerType === 'service' ? 'Service' : 'Produit'} « ${tpl.title} » appliqué ! Modifiez toutes les couleurs, recadrez/détourez votre photo puis générez.`
    );
  };

  const selectVideoMode = (nextMode: '25d' | 'storyboard' | 'pure_ai') => {
    setVideoMode(nextMode);
    setVideoPureAiMode(nextMode === 'pure_ai');
    if (nextMode === 'pure_ai') {
      setVideoDurationSec((prev) => (prev > 15 ? 5 : prev < 3 ? 5 : prev));
    } else if (nextMode === 'storyboard') {
      setVideoDurationSec((prev) => (prev < 8 ? 12 : prev > 20 ? 15 : prev));
    } else {
      setVideoDurationSec((prev) => (prev < 8 ? 12 : prev));
    }
    setHasPendingVisualChanges(true);
  };

  const applyComposedVideoResult = useCallback(
    async (
      video: {
        id: string;
        mediaAssetId: string;
        secureUrl: string;
        previewUrl?: string;
        title: string;
        mode?: string;
        providerUsed?: string;
        creditsSpent?: number;
        aspectRatio: StudioAspectRatio;
        width: number;
        height: number;
        durationSec: number;
        sizeBytes: number;
        audioTitle: string;
        motionPreset?: string;
        transitionStyle?: string;
        expiresAt?: string;
        thumbnailPreviewDataUrl?: string | null;
        communityTemplateId?: string | null;
      },
      fallbackMode: '25d' | 'storyboard' | 'pure_ai'
    ) => {
      const resolvedMode =
        video.mode ||
        (fallbackMode === 'pure_ai'
          ? 'video_pure_ai'
          : fallbackMode === 'storyboard'
          ? 'video_storyboard'
          : 'video_compose');
      const composeEffectiveCost =
        video.creditsSpent ??
        walletStatus?.usagePricing?.[resolvedMode]?.effectiveCreditsCost ??
        0;

      const createdVideoAsset: StudioAssetItem = {
        id: video.id,
        campaignId: activeCampaignId,
        draftId: activeDraftId,
        assetKind: 'video',
        title: video.title,
        mode: resolvedMode,
        aspectRatio: video.aspectRatio,
        mimeType: 'video/mp4',
        width: video.width,
        height: video.height,
        durationSec: video.durationSec,
        sizeBytes: video.sizeBytes,
        status: 'unlocked',
        unlockCostCredits: composeEffectiveCost,
        previewUrl: video.previewUrl || `/api/v1/ai-studio/preview/${video.id}`,
        thumbnailPreviewDataUrl: video.thumbnailPreviewDataUrl || null,
        expiresAt: video.expiresAt || null,
        storagePurged: false,
        motionPreset: video.motionPreset,
        providerUsed: video.providerUsed,
        communityTemplateId: video.communityTemplateId || null,
        unlockedMediaAssetId: video.mediaAssetId,
        unlockedUrl: video.secureUrl,
        createdAt: new Date().toISOString(),
      };

      setActiveAsset(createdVideoAsset);
      setHasPendingVisualChanges(false);
      setPreviewingTemplate(null);
      setStageViewMode('server');
      setPreviewRefreshKey((k) => k + 1);
      setSuccessMsg(
        resolvedMode === 'video_pure_ai'
          ? `Vidéo IA (+ « ${video.audioTitle} » mixé) prête avec aperçu filigrané !`
          : resolvedMode === 'video_storyboard'
          ? `Vidéo Storyboard Multi-Scènes (+ « ${video.audioTitle} ») générée !`
          : `Vidéo 2.5D (+ « ${video.audioTitle} » mixé) générée avec aperçu filigrané !`
      );
      await loadStudioState();
    },
    [activeCampaignId, activeDraftId, loadStudioState, walletStatus?.usagePricing]
  );

  const handleComposeVideo25D = async (opts?: {
    fromActiveImage?: boolean;
    videoModeOverride?: '25d' | 'storyboard';
    aspectRatioOverride?: StudioAspectRatio;
  }) => {
    setErrorMsg(null);
    setSuccessMsg(null);

    let resolvedDraftIdForCall = activeDraftId;
    if (!hasCampaignBinding && !isAdminUser) {
      const createdId = await createSilentQuickDraft();
      if (createdId) {
        resolvedDraftIdForCall = createdId;
      } else {
        setErrorMsg('Démarrez ou sélectionnez un brouillon de campagne avant de composer une vidéo.');
        return;
      }
    }

    const effectiveVideoMode = opts?.videoModeOverride
      ? opts.videoModeOverride
      : opts?.fromActiveImage
      ? '25d'
      : videoMode;
    const useActive = Boolean(opts?.fromActiveImage && reusableImageAsset);
    const isPromptFlow = !useActive && videoSourceMode === 'prompt_two_step';

    if (!useActive && !isPromptFlow && !productImageBase64 && !reusableImageAsset) {
      setErrorMsg('Importez une photo de votre produit ou sélectionnez un visuel généré pour lancer la vidéo.');
      return;
    }
    if (isPromptFlow && !prompt.trim()) {
      setErrorMsg('Saisissez une description texte pour générer votre vidéo commerciale.');
      return;
    }

    if (videoPollTimerRef.current) {
      window.clearTimeout(videoPollTimerRef.current);
      videoPollTimerRef.current = null;
    }

    setComposingVideo(true);
    setActiveVideoJobId(null);
    setVideoJobProgress(8);
    setVideoJobStage(
      effectiveVideoMode === 'pure_ai'
        ? 'Préparation et envoi vers le générateur vidéo IA...'
        : effectiveVideoMode === 'storyboard'
        ? 'Préparation des 3 scènes Storyboard...'
        : 'Préparation de l’animation caméra 2.5D HD...'
    );
    pollTransientErrorsRef.current = 0;

    try {
      const preferReusableAsset =
        !useActive &&
        !isPromptFlow &&
        Boolean(reusableImageAsset) &&
        (!productImageBase64 || videoImageAssetChoice === 'asset');

      const payload: Record<string, unknown> = {
        audioTrackId: selectedAudioTrackId || undefined,
        voiceoverAssetId: selectedVoiceoverId || undefined,
        aspectRatio:
          opts?.aspectRatioOverride
            ? opts.aspectRatioOverride
            : useActive && reusableImageAsset?.aspectRatio
            ? reusableImageAsset.aspectRatio
            : preferReusableAsset && reusableImageAsset?.aspectRatio
            ? reusableImageAsset.aspectRatio
            : aspectRatio,
        durationSec: videoDurationSec,
        campaignId: activeCampaignId || undefined,
        draftId: resolvedDraftIdForCall || undefined,
        motionPreset: videoMotionPreset,
        transitionStyle: videoTransitionStyle,
        motionConfig: effectiveVideoMode !== 'pure_ai' ? motionConfig : undefined,
        templateId: selectedTemplateId || undefined,
        badgeText: hideTextOverlay ? '' : (badgeText.trim() || undefined),
        priceTag: hideTextOverlay ? '' : (formattedCreativePrice || undefined),
        priceCurrency: creativePriceCurrency,
        ctaLabel: hideTextOverlay ? '' : (ctaLabel.trim() || undefined),
        brandName: hideTextOverlay ? undefined : (brandName.trim() || undefined),
        headline: hideTextOverlay ? undefined : (headline.trim() || undefined),
        subtitle: hideTextOverlay ? undefined : (subtitle.trim() || undefined),
        destinationUrl: hideTextOverlay ? undefined : (destinationUrl.trim() || undefined),
        hideTextOverlay,
        vertical,
        backdropStyle,
        primaryColor,
        accentColor,
        colorOverrides: currentColorPalette,
        textStyle: hideTextOverlay ? undefined : textStyle,
        overlayPositions: hideTextOverlay ? undefined : layerPositions,
        channelScope: targetChannel,
        videoMode: effectiveVideoMode,
        pureAiVideo: effectiveVideoMode === 'pure_ai',
        wanResolution: effectiveVideoMode === 'pure_ai' ? wanResolution : undefined,
        renderEngine: isPromptFlow ? promptRenderEngine : undefined,
      };

      if (useActive && reusableImageAsset) {
        payload.imageAssetId = reusableImageAsset.id;
      } else if (preferReusableAsset && reusableImageAsset) {
        payload.imageAssetId = reusableImageAsset.id;
      } else if (!isPromptFlow && productImageBase64) {
        let preparedVideoProduct = productImageBase64;
        if (removeBackground) {
          setVideoJobStage('Détourage local du sujet...');
          const browserCut = await runBrowserNeuralCutout(productImageBase64, {
            maxSide: 900,
            onStage: (lbl) => setVideoJobStage(lbl),
          });
          if (browserCut?.cutoutDataUrl) {
            preparedVideoProduct = browserCut.cutoutDataUrl;
          }
        }
        payload.productImageBase64 = preparedVideoProduct;
        payload.prompt = prompt.trim() || undefined;
      } else if (!isPromptFlow && reusableImageAsset) {
        payload.imageAssetId = reusableImageAsset.id;
      } else {
        payload.prompt = prompt.trim();
      }

      const res = await apiRequest<{
        async?: boolean;
        jobId?: string;
        status?: string;
        progressPct?: number;
        stageLabel?: string;
        video?: {
          id: string;
          mediaAssetId: string;
          secureUrl: string;
          previewUrl?: string;
          title: string;
          mode?: string;
          providerUsed?: string;
          creditsSpent?: number;
          aspectRatio: StudioAspectRatio;
          width: number;
          height: number;
          durationSec: number;
          sizeBytes: number;
          audioTitle: string;
          motionPreset?: string;
          transitionStyle?: string;
          expiresAt?: string;
          thumbnailPreviewDataUrl?: string | null;
          communityTemplateId?: string | null;
        };
      }>('/api/v1/ai-studio/compose-video', {
        method: 'POST',
        body: payload,
      });

      if (res.async && res.jobId) {
        const jobId = res.jobId;
        setActiveVideoJobId(jobId);
        setVideoJobProgress(Number(res.progressPct ?? 5));
        setVideoJobStage(
          res.stageLabel ||
            (effectiveVideoMode === 'pure_ai'
              ? 'Initialisation du moteur vidéo IA...'
              : effectiveVideoMode === 'storyboard'
              ? 'Préparation du Storyboard 3 scènes...'
              : 'Rendu Vidéo 2.5D HD en cours...')
        );

        const pollJob = async () => {
          try {
            const job = await apiRequest<{
              id: string;
              status: string;
              progressPct: number;
              stageLabel?: string | null;
              errorMessage?: string | null;
              video?: Parameters<typeof applyComposedVideoResult>[0];
            }>(`/api/v1/ai-studio/jobs/${jobId}`);

            pollTransientErrorsRef.current = 0;
            setVideoJobProgress(Number(job.progressPct || 0));
            if (job.stageLabel) setVideoJobStage(job.stageLabel);

            if (job.status === 'completed' && job.video) {
              setActiveVideoJobId(null);
              setComposingVideo(false);
              await applyComposedVideoResult(job.video, effectiveVideoMode);
              return;
            }
            if (job.status === 'failed') {
              setActiveVideoJobId(null);
              setComposingVideo(false);
              setErrorMsg(job.errorMessage || 'Échec du rendu vidéo (aucun crédit débité).');
              return;
            }
            videoPollTimerRef.current = window.setTimeout(pollJob, 2200);
          } catch (pollErr) {
            const isFatalClientErr =
              pollErr instanceof ApiError && pollErr.status >= 400 && pollErr.status < 500;
            if (!isFatalClientErr && pollTransientErrorsRef.current < 3) {
              pollTransientErrorsRef.current += 1;
              videoPollTimerRef.current = window.setTimeout(pollJob, 2800);
              return;
            }
            setActiveVideoJobId(null);
            setComposingVideo(false);
            setErrorMsg(pollErr instanceof Error ? pollErr.message : 'Erreur suivi génération vidéo.');
          }
        };

        videoPollTimerRef.current = window.setTimeout(pollJob, 1800);
        return;
      }

      if (res.video) {
        await applyComposedVideoResult(res.video, effectiveVideoMode);
      }
      setComposingVideo(false);
    } catch (err) {
      setComposingVideo(false);
      const msg = err instanceof Error ? err.message : 'Impossible de composer la vidéo.';
      setErrorMsg(msg);
      if (
        (err instanceof ApiError && err.status === 402) ||
        msg.toLowerCase().includes('crédit') ||
        msg.toLowerCase().includes('essai')
      ) {
        setShowPurchaseModal(true);
      }
    }
  };

  const handleRemixActiveVideo = async () => {
    if (!activeAsset || activeAsset.assetKind !== 'video') return;
    setRemixingVideo(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await apiRequest<{
        remixed: boolean;
        creditsSpent: number;
        textOverlayApplied?: boolean;
        textOverlayLockedBecauseBaked?: boolean;
        video: Parameters<typeof applyComposedVideoResult>[0];
      }>(`/api/v1/ai-studio/videos/${activeAsset.id}/remix`, {
        method: 'POST',
        body: {
          audioTrackId: selectedAudioTrackId || '',
          voiceoverAssetId: selectedVoiceoverId || '',
          brandName: hideTextOverlay ? '' : brandName.trim(),
          headline: hideTextOverlay ? '' : headline.trim(),
          subtitle: hideTextOverlay ? '' : subtitle.trim(),
          destinationUrl: hideTextOverlay ? '' : destinationUrl.trim(),
          badgeText: hideTextOverlay ? '' : badgeText.trim(),
          priceTag: hideTextOverlay ? '' : formattedCreativePrice,
          priceCurrency: creativePriceCurrency,
          ctaLabel: hideTextOverlay ? '' : ctaLabel.trim(),
          accentColor,
          colorOverrides: currentColorPalette,
          textStyle: hideTextOverlay ? undefined : textStyle,
          overlayPositions: hideTextOverlay ? undefined : layerPositions,
          hideTextOverlay,
        },
      });
      await applyComposedVideoResult(
        res.video,
        activeAsset.mode === 'video_pure_ai'
          ? 'pure_ai'
          : activeAsset.mode === 'video_storyboard'
          ? 'storyboard'
          : '25d'
      );
      setSuccessMsg(
        res.textOverlayLockedBecauseBaked
          ? `Audio & voix off remixés gratuitement (0 cr.) avec « ${res.video.audioTitle} ». Les textes déjà incrustés sur cette vidéo source restent verrouillés.`
          : `Vidéo remixée gratuitement (0 crédit) avec « ${res.video.audioTitle} » !`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Remix vidéo impossible.');
    } finally {
      setRemixingVideo(false);
    }
  };

  // === Montage Vidéo Pro Handlers (Zero-Server-Storage on Import) ===
  const handleVideoEditorFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 90 * 1024 * 1024) {
      setErrorMsg('Vidéo trop lourde (max 90 Mo pour le Montage Pro léger).');
      return;
    }

    setErrorMsg(null);
    setSuccessMsg(null);
    setEditorUploading(true);
    try {
      const staged = await stageMediaInLocalVault(file, { maxVideoBytes: 90 * 1024 * 1024 });
      const localUrl = URL.createObjectURL(file);

      if (editorObjectUrl) URL.revokeObjectURL(editorObjectUrl);
      setEditorObjectUrl(localUrl);
      setEditorVaultId(staged.id);
      setEditorSourceId(null);
      setEditorSourceAssetId(null);
      setEditorSourceName(file.name);
      const dur = Number(staged.durationSec || 12);
      setEditorMeta({
        durationSec: dur,
        width: Number(staged.width || 720),
        height: Number(staged.height || 1280),
        hasAudio: staged.hasAudio !== false,
      });
      setEditorSegments([{ startSec: 0, endSec: Math.min(60, Math.max(0.5, Number(dur.toFixed(2)))) }]);
      setEditorVideoTransform(DEFAULT_VIDEO_EDITOR_TRANSFORM);
      setEditorPlayheadSec(0);
      setEditorIsPlaying(false);
      setStageViewMode('live');
      setSuccessMsg(
        `Vidéo « ${file.name} » (${dur.toFixed(1)}s) chargée localement dans votre navigateur — 0 Mo stocké sur le serveur avant le lancement de la campagne.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur import vidéo locale.');
    } finally {
      setEditorUploading(false);
    }
  };

  const ensureServerEditorSourceId = async (): Promise<string | undefined> => {
    if (editorSourceId) return editorSourceId;
    if (!editorVaultId) return undefined;

    const record = await getVaultMediaRecord(editorVaultId);
    if (!record) {
      throw new Error('La vidéo locale n’est plus dans ce navigateur. Veuillez la ré-importer.');
    }
    const token = getAuthToken();
    const headers: Record<string, string> = {
      'Content-Type': record.mimeType || 'video/mp4',
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;

    const res = await fetch('/api/v1/ai-studio/video-editor/source', {
      method: 'POST',
      credentials: 'include',
      headers,
      body: record.blob,
    });
    const json = await res.json().catch(() => null);
    if (!res.ok || !json?.sourceId) {
      throw new Error(json?.error || 'Impossible de préparer la vidéo pour le traitement.');
    }
    setEditorSourceId(json.sourceId);
    return String(json.sourceId);
  };

  const handleLoadStudioVideoIntoEditor = async (item: StudioAssetItem) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setEditorUploading(true);
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (token && item.previewUrl.startsWith('/api/')) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const res = await fetch(`${item.previewUrl}${item.previewUrl.includes('?') ? '&' : '?'}v=${Date.now()}`, {
        credentials: 'include',
        cache: 'no-store',
        headers,
      });
      if (!res.ok) throw new Error('Aperçu vidéo inaccessible pour remontage.');
      const blob = await res.blob();
      const localUrl = URL.createObjectURL(blob);
      if (editorObjectUrl) URL.revokeObjectURL(editorObjectUrl);
      setEditorObjectUrl(localUrl);
      setEditorSourceAssetId(item.id);
      setEditorVaultId(null);
      setEditorSourceId(null);
      setEditorSourceName(item.title);
      const dur = Number(item.durationSec || 12);
      setEditorMeta({
        durationSec: dur,
        width: Number(item.width || 720),
        height: Number(item.height || 1280),
        hasAudio: true,
      });
      setEditorSegments([{ startSec: 0, endSec: Math.min(60, Math.max(0.5, Number(dur.toFixed(2)))) }]);
      setEditorVideoTransform(DEFAULT_VIDEO_EDITOR_TRANSFORM);
      setEditorPlayheadSec(0);
      setEditorIsPlaying(false);
      setStageViewMode('live');
      setSuccessMsg(`Vidéo Studio « ${item.title} » chargée pour découpe et habillage Pro !`);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Impossible de charger cette vidéo.');
    } finally {
      setEditorUploading(false);
    }
  };

  const handleSplitAtPlayhead = () => {
    if (!editorMeta) return;
    const t = Number(editorPlayheadSec.toFixed(2));
    const idx = editorSegments.findIndex((seg) => t > seg.startSec + 0.6 && t < seg.endSec - 0.6);
    if (idx === -1) {
      setErrorMsg('Placez la tête de lecture à au moins 0,6s des bords d’un segment pour le scinder.');
      return;
    }
    const target = editorSegments[idx];
    const next = [
      ...editorSegments.slice(0, idx),
      { startSec: target.startSec, endSec: t },
      { startSec: t, endSec: target.endSec },
      ...editorSegments.slice(idx + 1),
    ];
    setEditorSegments(next);
    setSuccessMsg(`Segment scindé à ${t.toFixed(1)}s. Supprimez les passages inutiles puis lancez le montage !`);
  };

  const handleAutoDetectSilenceCuts = async () => {
    if (!editorSourceId && !editorSourceAssetId && !editorVaultId) {
      setErrorMsg('Importez d’abord une vidéo dans Montage Vidéo Pro.');
      return;
    }
    setErrorMsg(null);
    setEditorDetectingCuts(true);
    try {
      const resolvedSourceId = editorSourceAssetId ? undefined : await ensureServerEditorSourceId();
      const res = await apiRequest<{
        segments: Array<{ startSec: number; endSec: number }>;
        silencesRemovedCount: number;
        totalKeptSec: number;
        sourceId?: string;
      }>('/api/v1/ai-studio/video-editor/detect-cuts', {
        method: 'POST',
        body: {
          sourceId: resolvedSourceId || undefined,
          sourceAssetId: editorSourceAssetId || undefined,
        },
      });
      if (res.sourceId) {
        setEditorSourceId(res.sourceId);
      }
      if (Array.isArray(res.segments) && res.segments.length > 0) {
        setEditorSegments(res.segments);
        setSuccessMsg(
          res.silencesRemovedCount > 0
            ? `${res.silencesRemovedCount} temps mort(s) supprimé(s) · ${res.segments.length} séquence(s) dynamique(s) (${res.totalKeptSec.toFixed(1)}s).`
            : `Audio déjà rythmé (${res.segments.length} séquence(s) sur ${res.totalKeptSec.toFixed(1)}s).`
        );
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Erreur lors de la détection des silences.');
    } finally {
      setEditorDetectingCuts(false);
    }
  };

  const handleRenderVideoEditor = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!editorSourceId && !editorSourceAssetId && !editorVaultId) {
      setErrorMsg('Importez une vidéo MP4/MOV/WebM ou sélectionnez une création Studio existante.');
      return;
    }
    if (editorSegments.length === 0) {
      setErrorMsg('Conservez au moins 1 segment vidéo pour le montage.');
      return;
    }

    let resolvedDraftIdForCall = activeDraftId;
    if (!hasCampaignBinding && !isAdminUser) {
      const createdId = await createSilentQuickDraft();
      if (createdId) {
        resolvedDraftIdForCall = createdId;
      } else {
        setErrorMsg('Démarrez ou sélectionnez un brouillon de campagne avant de lancer le montage vidéo.');
        return;
      }
    }

    setEditorRendering(true);
    try {
      const resolvedSourceId = editorSourceAssetId ? undefined : await ensureServerEditorSourceId();
      const res = await apiRequest<{
        video: {
          id: string;
          mediaAssetId: string;
          campaignId: string | null;
          draftId: string | null;
          previewUrl: string;
          secureUrl: string;
          title: string;
          mode: string;
          aspectRatio: StudioAspectRatio;
          width: number;
          height: number;
          durationSec: number;
          sizeBytes: number;
          creditsSpent: number;
          expiresAt?: string;
          thumbnailPreviewDataUrl?: string | null;
        };
      }>('/api/v1/ai-studio/video-editor/render', {
        method: 'POST',
        body: {
          sourceId: resolvedSourceId || undefined,
          sourceAssetId: editorSourceAssetId || undefined,
          campaignId: activeCampaignId || undefined,
          draftId: resolvedDraftIdForCall || undefined,
          deferPermanentStorage: !Boolean(activeCampaignId),
          segments: editorSegments,
          aspectRatio: editorRatio,
          cropFocusX: editorVideoTransform.offsetX,
          cropFocusY: editorVideoTransform.offsetY,
          videoTransform: editorVideoTransform,
          motionConfig: editorMotionConfig,
          textStyle: hideTextOverlay ? undefined : textStyle,
          overlayPositions: hideTextOverlay ? undefined : layerPositions,
          speed: editorSpeed,
          colorFilter: editorFilter,
          originalVolume: editorOrigVol,
          audioTrackId: selectedAudioTrackId || undefined,
          musicVolume: editorMusVol,
          voiceoverAssetId: selectedVoiceoverId || undefined,
          voiceoverVolume: editorVoVol,
          autoDucking: editorAutoDuck,
          brandName: hideTextOverlay ? undefined : (brandName.trim() || undefined),
          headline: hideTextOverlay ? undefined : (headline.trim() || undefined),
          subtitle: hideTextOverlay ? undefined : (subtitle.trim() || undefined),
          badgeText: hideTextOverlay ? undefined : (badgeText.trim() || undefined),
          priceTag: hideTextOverlay ? undefined : (formattedCreativePrice || undefined),
          ctaLabel: hideTextOverlay ? undefined : (ctaLabel.trim() || undefined),
          destinationUrl: hideTextOverlay ? undefined : (destinationUrl.trim() || undefined),
          accentColor,
          hideTextOverlay,
        },
      });

      const createdVideoAsset: StudioAssetItem = {
        id: res.video.id,
        campaignId: res.video.campaignId,
        draftId: res.video.draftId,
        assetKind: 'video',
        title: res.video.title,
        mode: 'video_editor',
        aspectRatio: res.video.aspectRatio,
        mimeType: 'video/mp4',
        width: res.video.width,
        height: res.video.height,
        durationSec: res.video.durationSec,
        sizeBytes: res.video.sizeBytes,
        status: 'unlocked',
        unlockCostCredits: res.video.creditsSpent ?? 0,
        previewUrl: res.video.previewUrl,
        thumbnailPreviewDataUrl: res.video.thumbnailPreviewDataUrl || null,
        expiresAt: res.video.expiresAt || null,
        storagePurged: false,
        unlockedMediaAssetId: res.video.mediaAssetId,
        unlockedUrl: res.video.secureUrl,
        createdAt: new Date().toISOString(),
      };
      setActiveAsset(createdVideoAsset);
      setStageViewMode('server');
      setHasPendingVisualChanges(false);
      setPreviewRefreshKey((k) => k + 1);
      setSuccessMsg(
        `Montage Pro (${res.video.durationSec}s · ${res.video.aspectRatio}) sécurisé ! Cliquez sur « Valider dans mon brouillon & Payer / Lancer » pour publier.`
      );
      await loadStudioState();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur lors du rendu Montage Vidéo Pro.';
      setErrorMsg(msg);
      if (err instanceof ApiError && err.status === 402) {
        setShowPurchaseModal(true);
      }
    } finally {
      setEditorRendering(false);
    }
  };

  const startMicRecording = async () => {
    setErrorMsg(null);
    if (typeof MediaRecorder === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setErrorMsg('Enregistrement micro non supporté par ce navigateur. Utilisez la voix off IA.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mimeCandidate = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
        ? 'audio/webm'
        : '';
      const recorder = mimeCandidate ? new MediaRecorder(stream, { mimeType: mimeCandidate }) : new MediaRecorder(stream);
      recordingChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordingChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(recordingChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setRecordedAudioBlob(blob);
        if (recordedAudioUrl) URL.revokeObjectURL(recordedAudioUrl);
        setRecordedAudioUrl(URL.createObjectURL(blob));
        setIsRecordingVoice(false);
        if (recordingTimerRef.current) {
          window.clearInterval(recordingTimerRef.current);
          recordingTimerRef.current = null;
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecordingVoice(true);
      setRecordingSeconds(0);
      if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds((s) => {
          if (s >= 29) {
            recorder.stop();
            return 30;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setErrorMsg('Autorisation microphone refusée.');
    }
  };

  const stopMicRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
  };

  const handleSaveVoiceover = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);
    if (!hasCampaignBinding && !isAdminUser) {
      setErrorMsg('Démarrez ou sélectionnez un brouillon de campagne avant de créer une voix off.');
      return;
    }
    if (voiceoverSource === 'mic' && !recordedAudioBlob) {
      setErrorMsg('Enregistrez d’abord votre voix au micro.');
      return;
    }
    if (voiceoverSource === 'tts' && !voiceoverTtsText.trim()) {
      setErrorMsg('Saisissez le texte publicitaire à lire par la voix IA.');
      return;
    }

    setSavingVoiceover(true);
    try {
      let audioBase64: string | undefined;
      if (voiceoverSource === 'mic' && recordedAudioBlob) {
        audioBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onerror = () => reject(new Error('Lecture audio micro impossible.'));
          reader.onload = () => resolve(String(reader.result || ''));
          reader.readAsDataURL(recordedAudioBlob);
        });
      }

      const res = await apiRequest<{
        voiceover: { id: string; title: string; durationSec: number; creditsSpent: number; audioUrl: string };
      }>('/api/v1/ai-studio/voiceover', {
        method: 'POST',
        body: {
          source: voiceoverSource === 'tts' ? 'gemini_tts' : 'mic_upload',
          title: voiceoverTitleInput.trim() || undefined,
          audioBase64,
          mimeType: recordedAudioBlob?.type || 'audio/webm',
          scriptText: voiceoverSource === 'tts' ? voiceoverTtsText.trim() : undefined,
          voice: voiceoverSource === 'tts' ? voiceoverTtsVoice : undefined,
          language: campaignContext?.language || 'fr',
          campaignId: activeCampaignId || undefined,
          draftId: activeDraftId || undefined,
        },
      });

      setSelectedVoiceoverId(res.voiceover.id);
      setRecordedAudioBlob(null);
      if (recordedAudioUrl) {
        URL.revokeObjectURL(recordedAudioUrl);
        setRecordedAudioUrl(null);
      }
      setVoiceoverTitleInput('');
      setSuccessMsg(
        `Voix off « ${res.voiceover.title} » prête (${res.voiceover.creditsSpent === 0 ? 'Gratuit' : `${res.voiceover.creditsSpent} cr.`}) et sélectionnée pour vos vidéos !`
      );
      await loadStudioState();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Erreur enregistrement voix off.';
      setErrorMsg(msg);
      if (err instanceof ApiError && err.status === 402) {
        setShowPurchaseModal(true);
      }
    } finally {
      setSavingVoiceover(false);
    }
  };

  const handleRequestOneTimeDownload = (asset: StudioAssetItem) => {
    if (asset.assetKind === 'audio') {
      setErrorMsg('L’audio seul n’est jamais téléchargeable. Mixez-le dans une vidéo de campagne.');
      return;
    }
    if (!asset.downloadStatus?.canDownloadOnce) {
      setErrorMsg(
        asset.downloadStatus?.lockReason ||
          'Téléchargement bloqué tant que la campagne liée n’est pas validée et publiée par nos éditeurs.'
      );
      return;
    }
    setPendingOneTimeDownloadAsset(asset);
  };

  const executeOneTimeDownload = async (asset: StudioAssetItem) => {
    setDownloadingAssetId(asset.id);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const token = getAuthToken();
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = `Bearer ${token}`;

      const res = await fetch(`/api/v1/ai-studio/assets/${asset.id}/download`, {
        credentials: 'include',
        cache: 'no-store',
        headers,
      });
      if (!res.ok) {
        const errPayload = await res.json().catch(() => null);
        throw new Error(errPayload?.error || 'Téléchargement refusé.');
      }
      const blob = await res.blob();
      const ext = asset.assetKind === 'video' ? 'mp4' : 'png';
      const safeName = `${asset.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 48) || 'whatsads_media'}.${ext}`;
      const blobUrl = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = safeName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 2500);

      setPendingOneTimeDownloadAsset(null);
      setSuccessMsg(
        `Téléchargement unique HD effectué (${Math.round(blob.size / 1024)} Ko). Ce fichier ne peut plus être re-téléchargé.`
      );
      await loadStudioState();
    } catch (err) {
      setPendingOneTimeDownloadAsset(null);
      setErrorMsg(err instanceof Error ? err.message : 'Téléchargement impossible.');
    } finally {
      setDownloadingAssetId(null);
    }
  };

  const handleValidateAndUseInCampaign = async () => {
    if (!activeAsset) return;
    if (!hasCampaignBinding && !isAdminUser) {
      setErrorMsg('Démarrez ou sélectionnez un brouillon de campagne avant de valider votre création.');
      return;
    }
    if (activeAsset.assetKind === 'audio') {
      const willAutoCompose = Boolean(composeVideoOnValidate && reusableImageAsset);
      if (!willAutoCompose) {
        setErrorMsg(
          'Une piste audio seule ne peut pas être diffusée comme média principal de campagne. Mixez-la avec un visuel en vidéo 2.5D ci-dessous avant de valider.'
        );
        return;
      }
    }
    setErrorMsg(null);
    setSuccessMsg(null);
    setValidating(true);

    try {
      let finalUrl = activeAsset.unlockedUrl || '';
      let finalKind: 'image' | 'video' | 'audio' = activeAsset.assetKind;
      let finalWidth = activeAsset.width ?? null;
      let finalHeight = activeAsset.height ?? null;
      let finalSize = activeAsset.sizeBytes;
      let finalDuration = activeAsset.durationSec ?? null;
      let compiledVideoUrl: string | undefined;
      const usedAssetIds = [activeAsset.id];
      const willAutoComposeVideo = Boolean(
        composeVideoOnValidate && activeAsset.assetKind === 'image' && selectedAudioTrackId
      );

      // 1. Unlock directly when keeping the standalone image/audio/video asset.
      // When converting image -> video on validate, /compose-video unlocks atomically AFTER synthesis succeeds.
      if (activeAsset.status !== 'unlocked' && !willAutoComposeVideo) {
        const unlockRes = await apiRequest<{
          unlocked: boolean;
          secureUrl: string;
          assetKind: 'image' | 'video' | 'audio';
          width?: number | null;
          height?: number | null;
          durationSec?: number | null;
          sizeBytes?: number;
        }>(`/api/v1/ai-studio/assets/${activeAsset.id}/unlock`, {
          method: 'POST',
          body: {
            campaignId: activeCampaignId || undefined,
            draftId: activeDraftId || undefined,
            linkedAudioAssetId: selectedAudioTrackId || undefined,
          },
        });
        finalUrl = unlockRes.secureUrl;
        finalKind = unlockRes.assetKind;
        finalWidth = unlockRes.width ?? finalWidth;
        finalHeight = unlockRes.height ?? finalHeight;
        finalSize = unlockRes.sizeBytes ?? finalSize;
        finalDuration = unlockRes.durationSec ?? finalDuration;
      }

      // 2. Optionally compose MP4 video with selected audio track (atomic image unlock + video synthesis)
      if (willAutoComposeVideo) {
        const vidRes = await apiRequest<{
          video: {
            id: string;
            secureUrl: string;
            width: number;
            height: number;
            durationSec: number;
            sizeBytes: number;
            aspectRatio: StudioAspectRatio;
          };
        }>('/api/v1/ai-studio/compose-video', {
          method: 'POST',
          body: {
            imageAssetId: activeAsset.id,
            audioTrackId: selectedAudioTrackId,
            voiceoverAssetId: selectedVoiceoverId || undefined,
            aspectRatio: activeAsset.aspectRatio || aspectRatio,
            motionPreset: videoMotionPreset,
            transitionStyle: videoTransitionStyle,
            motionConfig,
            badgeText: hideTextOverlay ? '' : (badgeText.trim() || undefined),
            priceTag: hideTextOverlay ? '' : (formattedCreativePrice || undefined),
            priceCurrency: creativePriceCurrency,
            ctaLabel: hideTextOverlay ? '' : (ctaLabel.trim() || undefined),
            brandName: hideTextOverlay ? undefined : (brandName.trim() || undefined),
            headline: hideTextOverlay ? undefined : (headline.trim() || undefined),
            subtitle: hideTextOverlay ? undefined : (subtitle.trim() || undefined),
            destinationUrl: hideTextOverlay ? undefined : (destinationUrl.trim() || undefined),
            hideTextOverlay,
            vertical,
            backdropStyle,
            primaryColor,
            accentColor,
            colorOverrides: currentColorPalette,
            textStyle: hideTextOverlay ? undefined : textStyle,
            overlayPositions: hideTextOverlay ? undefined : layerPositions,
            templateId: selectedTemplateId || undefined,
            channelScope: targetChannel,
            durationSec: Math.max(
              6,
              Math.min(
                20,
                videoDurationSec >= 6
                  ? videoDurationSec
                  : selectedTrack?.durationSec
                  ? Math.min(18, Math.max(6, selectedTrack.durationSec))
                  : 12
              )
            ),
            campaignId: activeCampaignId || undefined,
            draftId: activeDraftId || undefined,
          },
        });
        compiledVideoUrl = vidRes.video.secureUrl;
        finalUrl = vidRes.video.secureUrl;
        finalKind = 'video';
        finalWidth = vidRes.video.width;
        finalHeight = vidRes.video.height;
        finalSize = vidRes.video.sizeBytes;
        finalDuration = vidRes.video.durationSec;
        usedAssetIds.push(vidRes.video.id);
      }

      if (selectedTrack) {
        usedAssetIds.push(selectedTrack.id);
      }

      await loadStudioState();

      onReturnToCampaign({
        nonce: Date.now(),
        mediaUrl: finalUrl,
        mediaType: finalKind,
        aspectRatio: activeAsset.aspectRatio || aspectRatio,
        width: finalWidth,
        height: finalHeight,
        sizeBytes: finalSize,
        durationSec: finalDuration,
        audioUrl: selectedTrack?.audioUrl,
        audioTitle: selectedTrack?.title,
        audioAssetId: selectedTrack?.id,
        compiledVideoUrl,
        studioAssetIds: usedAssetIds,
        studioTextBaked: finalKind !== 'audio' ? !hideTextOverlay : undefined,
        suggestedHeadline: !hideTextOverlay
          ? activeAsset.artDirection?.headline || headline.trim() || undefined
          : undefined,
        suggestedCtaText: !hideTextOverlay
          ? activeAsset.artDirection?.ctaLabel || ctaLabel.trim() || undefined
          : undefined,
        suggestedBrandName: !hideTextOverlay
          ? activeAsset.artDirection?.brandName || brandName.trim() || undefined
          : undefined,
        suggestedDestinationUrl: destinationUrl.trim() || undefined,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Validation impossible.';
      setErrorMsg(msg);
      if (
        (err instanceof ApiError && err.status === 402) ||
        msg.toLowerCase().includes('crédit') ||
        msg.toLowerCase().includes('essai') ||
        msg.toLowerCase().includes('vérifi')
      ) {
        setShowPurchaseModal(true);
      }
    } finally {
      setValidating(false);
    }
  };

  const handlePurchase = async (purchaseType: 'pack' | 'plan', code: string) => {
    setBuyingCode(code);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{
        ok: boolean;
        creditsAdded: number;
        status: StudioWalletPayload;
      }>('/api/v1/ai-studio/purchase', {
        method: 'POST',
        body: { purchaseType, code, currency: preferredCurrency },
      });
      setWalletStatus(res.status);
      setPendingAutoPurchase(null);
      setShowPurchaseModal(false);
      setSuccessMsg(`Achat validé ! +${res.creditsAdded} crédit(s) Studio Créa disponibles.`);
    } catch (err) {
      if (err instanceof ApiError && err.status === 402 && err.data?.code === 'INSUFFICIENT_WALLET_BALANCE') {
        const suggested = Number(
          err.data.suggestedDepositMinor || computeGatewayMinimumMinor(preferredCurrency)
        );
        setPendingAutoPurchase({ purchaseType, code });
        setErrorMsg(err.message);
        setInlineDepositAmountMinor(suggested);
        setInlineDepositOpen(true);
      } else {
        setErrorMsg(err instanceof Error ? err.message : 'Achat impossible.');
      }
    } finally {
      setBuyingCode(null);
    }
  };

  const handleToggleAutoRenew = async (next: boolean) => {
    setTogglingAutoRenew(true);
    setErrorMsg(null);
    try {
      const res = await apiRequest<{ ok: boolean; autoRenew: boolean; status: StudioWalletPayload }>(
        '/api/v1/ai-studio/subscription/auto-renew',
        {
          method: 'POST',
          body: { autoRenew: next },
        }
      );
      setWalletStatus(res.status);
      setSuccessMsg(
        res.autoRenew
          ? 'Renouvellement automatique activé sur votre abonnement Studio Créa.'
          : 'Renouvellement automatique désactivé (50% de vos crédits mensuels non utilisés seront conservés).'
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Modification du renouvellement auto impossible.');
    } finally {
      setTogglingAutoRenew(false);
    }
  };

  const handleDeleteAsset = async (id: string) => {
    try {
      await apiRequest(`/api/v1/ai-studio/assets/${id}`, { method: 'DELETE' });
      if (activeAsset?.id === id) setActiveAsset(null);
      setLastImageAsset((prev) => (prev?.id === id ? null : prev));
      await loadStudioState();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Suppression impossible.');
    }
  };

  const w = walletStatus?.wallet;
  const freeBadgeLabel = isAdminUser
    ? 'Mode Admin Illimité'
    : w?.freeTrialRemaining
    ? `${w.freeTrialRemaining} essai gratuit${(w.creditsBalance ?? 0) > 0 ? ` (+${w.creditsBalance} cr.)` : ''}`
    : w?.planCode && w.planCode !== 'free'
    ? `Plan ${w.planCode.toUpperCase()} (${w.monthlyRemaining} mens.${(w.creditsBalance ?? 0) > 0 ? ` + ${w.creditsBalance} cr.` : ''})`
    : `${w?.creditsBalance ?? 0} crédit(s)`;

  const isModeDisabled = useCallback(
    (modeKey: string) => {
      const rule = walletStatus?.usagePricing?.[modeKey];
      const grp = rule?.featureGroup ? walletStatus?.usageGroups?.[rule.featureGroup] : undefined;
      return rule?.enabled === false || grp?.enabled === false;
    },
    [walletStatus?.usageGroups, walletStatus?.usagePricing]
  );

  const productLocalModeKey =
    productSubMode === 'enhance'
      ? 'enhance'
      : productSubMode === 'bg_replace'
      ? 'bg_replace_local'
      : 'studio_shot_local';
  const productAiModeKey =
    productSubMode === 'enhance'
      ? 'enhance_ai'
      : productSubMode === 'bg_replace'
      ? 'bg_replace'
      : 'studio_shot';
  const productLocalRule = walletStatus?.usagePricing?.[productLocalModeKey];
  const productAiRule = walletStatus?.usagePricing?.[productAiModeKey];
  const productLocalDisabled = isModeDisabled(productLocalModeKey);
  const productAiBlockedByAdmin =
    isLocalZeroCostRouting ||
    productAiRule?.enabled === false ||
    Boolean(productAiRule?.featureGroup && walletStatus?.usageGroups?.[productAiRule.featureGroup]?.enabled === false);

  const mannequinLocalRule = walletStatus?.usagePricing?.mannequin_local;
  const mannequinAiRule = walletStatus?.usagePricing?.mannequin;
  const catalogLocalRule = walletStatus?.usagePricing?.catalog;
  const catalogAiRule = walletStatus?.usagePricing?.catalog_ai;
  const cutoutRule = walletStatus?.usagePricing?.cutout_zero_loss;
  const cutoutGrp = cutoutRule?.featureGroup ? walletStatus?.usageGroups?.[cutoutRule.featureGroup] : undefined;
  const cutoutEnabled = cutoutRule?.enabled !== false && cutoutGrp?.enabled !== false;
  const cutoutCreditsCost = cutoutRule?.effectiveCreditsCost ?? 0;
  const mannequinAiBlockedByAdmin =
    isLocalZeroCostRouting ||
    mannequinAiRule?.enabled === false ||
    Boolean(mannequinAiRule?.featureGroup && walletStatus?.usageGroups?.[mannequinAiRule.featureGroup]?.enabled === false);
  const catalogAiBlockedByAdmin =
    isLocalZeroCostRouting ||
    catalogAiRule?.enabled === false ||
    Boolean(catalogAiRule?.featureGroup && walletStatus?.usageGroups?.[catalogAiRule.featureGroup]?.enabled === false);

  const promptLocalRule = walletStatus?.usagePricing?.prompt_local;
  const promptLocalDisabled = isModeDisabled('prompt_local');
  const promptAiRule = walletStatus?.usagePricing?.prompt;
  const promptAiBlockedByAdmin =
    isLocalZeroCostRouting ||
    promptAiRule?.enabled === false ||
    Boolean(promptAiRule?.featureGroup && walletStatus?.usageGroups?.[promptAiRule.featureGroup]?.enabled === false);

  useEffect(() => {
    if (promptAiBlockedByAdmin && promptRenderEngine === 'ai') {
      setPromptRenderEngine('internal');
    } else if (promptLocalDisabled && !promptAiBlockedByAdmin && promptRenderEngine === 'internal') {
      setPromptRenderEngine('ai');
    }
    if (mannequinAiBlockedByAdmin && mannequinEngine === 'ai') {
      setMannequinEngine('internal');
    }
    if (catalogAiBlockedByAdmin && catalogEngine === 'ai') {
      setCatalogEngine('internal');
    }
    if (productAiBlockedByAdmin && productRenderEngine === 'ai') {
      setProductRenderEngine('internal');
    } else if (productLocalDisabled && !productAiBlockedByAdmin && productRenderEngine === 'internal') {
      setProductRenderEngine('ai');
    }
  }, [
    promptAiBlockedByAdmin,
    promptLocalDisabled,
    promptRenderEngine,
    mannequinAiBlockedByAdmin,
    mannequinEngine,
    catalogAiBlockedByAdmin,
    catalogEngine,
    productAiBlockedByAdmin,
    productLocalDisabled,
    productRenderEngine,
  ]);

  const activeModeKey =
    activeTab === 'product'
      ? productRenderEngine === 'ai'
        ? productAiModeKey
        : productLocalModeKey
      : activeTab === 'mannequin'
      ? mannequinEngine === 'internal'
        ? 'mannequin_local'
        : 'mannequin'
      : activeTab === 'catalog'
      ? catalogEngine === 'ai'
        ? 'catalog_ai'
        : 'catalog'
      : activeTab === 'video'
      ? videoMode === 'pure_ai'
        ? 'video_pure_ai'
        : videoMode === 'storyboard'
        ? 'video_storyboard'
        : 'video_compose'
      : activeTab === 'video_editor'
      ? 'video_editor'
      : activeTab === 'prompt'
      ? promptRenderEngine === 'internal'
        ? 'prompt_local'
        : 'prompt'
      : activeTab === 'audio'
      ? 'audio'
      : 'prompt_local';
  const activeUsageRule = walletStatus?.usagePricing?.[activeModeKey];
  const videoComposeRule = walletStatus?.usagePricing?.video_compose;
  const storyboardVideoRule = walletStatus?.usagePricing?.video_storyboard;
  const pureAiVideoRule = walletStatus?.usagePricing?.video_pure_ai;
  const videoComposeDisabled = isModeDisabled('video_compose');
  const videoStoryboardDisabled = isModeDisabled('video_storyboard');
  const videoPureAiDisabled = isModeDisabled('video_pure_ai');
  const videoEditorDisabled = isModeDisabled('video_editor');
  const mannequinLocalDisabled = isModeDisabled('mannequin_local');
  const catalogLocalDisabled = isModeDisabled('catalog');
  const audioCreateDisabled = isModeDisabled('audio');
  const activeFeatureDisabled =
    isModeDisabled(activeModeKey) ||
    (activeTab === 'prompt' && promptRenderEngine === 'ai' && promptAiBlockedByAdmin) ||
    (activeTab === 'prompt' && promptRenderEngine === 'internal' && promptLocalDisabled) ||
    (activeTab === 'product' && productRenderEngine === 'ai' && productAiBlockedByAdmin) ||
    (activeTab === 'product' && productRenderEngine === 'internal' && productLocalDisabled) ||
    (activeTab === 'mannequin' && mannequinEngine === 'ai' && mannequinAiBlockedByAdmin) ||
    (activeTab === 'catalog' && catalogEngine === 'ai' && catalogAiBlockedByAdmin) ||
    (activeTab === 'video_editor' && videoEditorDisabled);

  useEffect(() => {
    if (videoMode === 'storyboard' && videoStoryboardDisabled && !videoComposeDisabled) {
      setVideoMode('25d');
      setVideoPureAiMode(false);
      setVideoDurationSec((d) => (d < 8 ? 12 : d));
    } else if (videoMode === 'pure_ai' && videoPureAiDisabled && !videoComposeDisabled) {
      setVideoMode('25d');
      setVideoPureAiMode(false);
      setVideoDurationSec((d) => (d < 8 ? 12 : d));
    }
  }, [videoMode, videoStoryboardDisabled, videoPureAiDisabled, videoComposeDisabled]);

  const voiceoverTtsRule = walletStatus?.usagePricing?.voiceover_tts;
  const voiceoverTtsGrp = voiceoverTtsRule?.featureGroup
    ? walletStatus?.usageGroups?.[voiceoverTtsRule.featureGroup]
    : undefined;
  const voiceoverTtsEnabled = voiceoverTtsRule?.enabled !== false && voiceoverTtsGrp?.enabled !== false;
  const voiceoverTtsCost = voiceoverTtsRule?.effectiveCreditsCost ?? 1;
  const clampedWanDuration = Math.min(15, Math.max(3, videoDurationSec));
  const closestWanKey = ([3, 5, 8, 10, 12, 15].find((d) => d === clampedWanDuration) ?? 5);
  const dynamicPureAiCost =
    (walletStatus?.policies?.pureAiVideoPricingMatrix as Record<string, Record<number, number>>)?.[wanResolution]?.[closestWanKey] ??
    pureAiVideoRule?.effectiveCreditsCost ??
    2;
  const activeVideoCost =
    videoMode === 'pure_ai'
      ? dynamicPureAiCost
      : videoMode === 'storyboard'
      ? storyboardVideoRule?.effectiveCreditsCost ?? 2
      : videoComposeRule?.effectiveCreditsCost ?? 1;
  const selectedVideoSourceIsExistingAsset =
    videoSourceMode === 'image_or_asset' &&
    Boolean(reusableImageAsset) &&
    (!productImageBase64 || videoImageAssetChoice === 'asset');
  const hasFreshUploadForVideo =
    videoSourceMode === 'image_or_asset' &&
    Boolean(productImageBase64) &&
    (!reusableImageAsset || videoImageAssetChoice === 'upload');
  const visualUnlockCostForVideo =
    selectedVideoSourceIsExistingAsset && reusableImageAsset
      ? reusableImageAsset.status === 'unlocked'
        ? 0
        : walletStatus?.usagePricing?.[reusableImageAsset.mode]?.effectiveCreditsCost ??
          reusableImageAsset.unlockCostCredits ??
          0
      : videoMode !== 'pure_ai'
      ? walletStatus?.usagePricing?.[
          hasFreshUploadForVideo
            ? isLocalZeroCostRouting
              ? 'studio_shot_local'
              : 'studio_shot'
            : isLocalZeroCostRouting || promptRenderEngine === 'internal'
            ? 'prompt_local'
            : 'prompt'
        ]?.effectiveCreditsCost ?? 0
      : 0;
  const totalVideoCreditsRequired = isAdminUser ? 0 : visualUnlockCostForVideo + activeVideoCost;
  const combinedTotalCredits =
    w?.totalAvailableUnlocks ?? ((w?.monthlyRemaining ?? 0) + (w?.creditsBalance ?? 0));
  const selectedUserAudioLockedAsset = assets.find(
    (a) =>
      a.assetKind === 'audio' &&
      a.status === 'preview_locked' &&
      (a.id === selectedAudioTrackId || a.id === selectedVoiceoverId)
  );

  const formatCostPill = (cost?: number, enabled = true, modeKey?: string) => {
    const rule = modeKey ? walletStatus?.usagePricing?.[modeKey] : undefined;
    const grp = rule?.featureGroup ? walletStatus?.usageGroups?.[rule.featureGroup] : undefined;
    if (!enabled || (grp && grp.enabled === false)) return 'Désactivé';
    if (isAdminUser) return 'Admin';
    const baseCost = !cost || cost === 0 ? 'Inclus' : `${cost} crédit${cost > 1 ? 's' : ''}`;
    if (rule?.monthlyLimit && rule.monthlyLimit > 0) {
      return `${baseCost} · ${rule.monthlyUsed ?? 0}/${rule.monthlyLimit}/mois`;
    }
    if (grp?.monthlyLimit && grp.monthlyLimit > 0) {
      return `${baseCost} · Grp ${grp.monthlyUsed}/${grp.monthlyLimit}`;
    }
    return baseCost;
  };

  return (
    <div className="space-y-4 pb-24 lg:pb-6 overflow-x-hidden">
      {/* Campaign Return Banner */}
      {campaignContext && (
        <div className="bg-emerald-950 text-white rounded-2xl p-3.5 sm:p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-emerald-600 flex items-center justify-center shrink-0">
              <Wand2 className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">
                Campagne en cours : {campaignContext.headline || campaignContext.brandName || campaignContext.channelType}
              </div>
              <div className="text-[11px] text-emerald-200/90">
                Brouillon sauvegardé · Validez votre création pour l’injecter automatiquement dans la campagne
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClearCampaignContext}
            className="px-3 py-2 min-h-[40px] rounded-xl bg-white/10 hover:bg-white/20 text-xs font-semibold flex items-center gap-1.5 shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Retour au formulaire
          </button>
        </div>
      )}

      {/* Compact Studio Header & Credits Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Wand2 className="w-5 h-5 text-emerald-600" />
            WhatsAds Studio Créa
          </h2>
          {onOpenLocalCommerce && (
            <button
              type="button"
              onClick={onOpenLocalCommerce}
              className="mt-1.5 inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold text-emerald-800 dark:text-emerald-200 cursor-pointer"
            >
              Créer une vitrine locale / pub commerce local
            </button>
          )}
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Outils intégrés &amp; décor IA créatif au choix · Visuels HD multi-canaux (WhatsApp, TikTok, Instagram, Facebook, YouTube, Telegram, Web), catalogues QR, audio &amp; vidéos
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="text-right pr-2 border-r border-slate-200 dark:border-slate-700">
            <div className="text-[10px] uppercase tracking-wider text-slate-400 font-semibold">Solde Studio</div>
            <div className="text-xs font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
              {freeBadgeLabel}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowPurchaseModal(true)}
            className="px-3.5 py-2.5 min-h-[44px] rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5"
          >
            <CreditCard className="w-3.5 h-3.5" />
            Packs &amp; Crédits
          </button>
        </div>
      </div>

      {/* Mandatory Campaign / Draft Binding Bar */}
      <div
        className={`rounded-2xl border p-3.5 sm:p-4 space-y-2.5 ${
          hasCampaignBinding
            ? 'bg-emerald-50/70 dark:bg-emerald-950/25 border-emerald-200 dark:border-emerald-800'
            : 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                hasCampaignBinding ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-slate-950'
              }`}
            >
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                {hasCampaignBinding
                  ? 'Création rattachée à votre campagne (filigrane actif jusqu’à publication)'
                  : 'Rattachement obligatoire à une campagne ou un brouillon'}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 leading-snug">
                Toute action Studio Créa (gratuite ou payante, en Local ou IA) doit être liée à un brouillon ou une campagne. Téléchargement unique (1x) débloqué uniquement après validation &amp; publication par nos éditeurs (l’audio reste mixé dans la vidéo).
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={creatingQuickDraft}
            onClick={() => void handleCreateQuickDraft()}
            className="px-3.5 py-2 min-h-[40px] rounded-xl bg-slate-900 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            {creatingQuickDraft ? 'Création...' : 'Nouveau brouillon (1 clic)'}
          </button>
        </div>

        {(bindings.drafts.length > 0 || bindings.campaigns.length > 0 || campaignContext?.draftId) && (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <label className="text-[11px] font-bold text-slate-700 dark:text-slate-200 shrink-0">
              Lier à :
            </label>
            <select
              value={
                activeCampaignId
                  ? `camp:${activeCampaignId}`
                  : activeDraftId
                  ? `draft:${activeDraftId}`
                  : ''
              }
              disabled={Boolean(campaignContext?.draftId)}
              onChange={(e) => {
                const v = e.target.value;
                if (v.startsWith('camp:')) {
                  setSelectedCampaignId(v.slice(5));
                  setSelectedDraftId('');
                } else if (v.startsWith('draft:')) {
                  setSelectedDraftId(v.slice(6));
                  setSelectedCampaignId('');
                } else {
                  setSelectedCampaignId('');
                  setSelectedDraftId('');
                }
              }}
              className="flex-1 min-w-[220px] h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-semibold"
            >
              {!hasCampaignBinding && <option value="">-- Sélectionnez un brouillon ou une campagne --</option>}
              {campaignContext?.draftId && !bindings.drafts.some((d) => d.id === campaignContext.draftId) && (
                <option value={`draft:${campaignContext.draftId}`}>
                  Brouillon actif ({campaignContext.headline || campaignContext.brandName || 'Campagne en cours'})
                </option>
              )}
              {bindings.drafts.length > 0 && (
                <optgroup label="Mes brouillons de campagne">
                  {bindings.drafts.map((d) => (
                    <option key={d.id} value={`draft:${d.id}`}>
                      Brouillon · {d.title} ({d.channelType})
                    </option>
                  ))}
                </optgroup>
              )}
              {bindings.campaigns.length > 0 && (
                <optgroup label="Mes campagnes existantes">
                  {bindings.campaigns.map((c) => (
                    <option key={c.id} value={`camp:${c.id}`}>
                      Campagne · {c.title} ({c.publishedPostsCount > 0 ? `${c.publishedPostsCount} pub.` : c.status})
                    </option>
                  ))}
                </optgroup>
              )}
            </select>
          </div>
        )}
      </div>

      {/* Multi-Channel Target Selector */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-3.5 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Canal publicitaire ciblé :
            </span>
            <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 px-2.5 py-0.5 rounded-lg flex items-center gap-1.5">
              <span>{currentChannelMeta.label}</span>
              <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">({currentChannelMeta.badge})</span>
            </span>
          </div>
          <span className="text-[11px] text-slate-400 dark:text-slate-500 hidden sm:inline">
            {currentChannelMeta.description}
          </span>
        </div>
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
          {STUDIO_CHANNELS.map((ch) => {
            const isSelected = targetChannel === ch.id;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => handleSelectChannel(ch.id)}
                className={`px-3 py-1.5 min-h-[38px] rounded-xl text-xs font-bold whitespace-nowrap transition-all border ${
                  isSelected
                    ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 border-slate-900 dark:border-white shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                }`}
              >
                {ch.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Notifications */}
      {errorMsg && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            {errorMsg}
          </span>
          <button type="button" onClick={() => setErrorMsg(null)} className="p-1">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
      {successMsg && (
        <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl px-4 py-3 text-xs flex items-center justify-between gap-2">
          <span className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            {successMsg}
          </span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="p-1">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Mode Switcher (Mobile-First Horizontal Scroll + Desktop Grid) */}
      <div className="flex gap-2 overflow-x-auto pb-1 no-scrollbar">
        {[
          { id: 'prompt', label: 'Créer (Prompt)', icon: Sparkles },
          { id: 'product', label: 'Retouche & Décor', icon: ImageIcon },
          { id: 'mannequin', label: 'Mannequin / Scène', icon: UserCheck },
          { id: 'video', label: 'Vidéo & Anim 2.5D', icon: Video },
          { id: 'video_editor', label: 'Montage Vidéo Pro', icon: Scissors },
          { id: 'catalog', label: 'Catalogue 2–6', icon: Layers },
          { id: 'templates', label: `Templates (${templatesTotal}+)`, icon: LayoutTemplate },
          { id: 'audio', label: `Musique & Instru (${audioCounts.all}+)`, icon: Music2 },
          { id: 'library', label: `Bibliothèque (${assets.length})`, icon: FolderOpen },
        ].map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id as StudioTabMode)}
              className={`px-3.5 py-2.5 min-h-[44px] rounded-xl text-xs font-bold flex items-center gap-2 whitespace-nowrap shrink-0 border transition-colors ${
                active
                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800 hover:bg-slate-50'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Main 60-30-10 Responsive Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT PANEL — Creation Controls */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
          {activeTab === 'library' ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">Mes créations Studio Créa</h3>
                <span className="text-[11px] text-slate-500">
                  {assets.filter((a) => a.status === 'unlocked').length} débloqué(s)
                </span>
              </div>
              <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-2.5 text-[11px] text-slate-600 dark:text-slate-300 flex items-start gap-2">
                <Clock className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  Tous vos aperçus restent filigranés jusqu’à publication de votre campagne par nos éditeurs. Une fois publiée, chaque image ou vidéo est téléchargeable <strong>1 seule fois</strong> (l’audio reste mixé dans la vidéo).
                </span>
              </div>
              {assets.length === 0 ? (
                <div className="text-xs text-slate-500 py-8 text-center border border-dashed border-slate-200 rounded-xl">
                  Aucune création enregistrée pour le moment.
                </div>
              ) : (
                <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
                  {assets.map((item) => {
                    const selected = activeAsset?.id === item.id;
                    const ds = item.downloadStatus;
                    return (
                      <div
                        key={item.id}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                          selected
                            ? 'border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30'
                            : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => {
                            setActiveAsset(item);
                            if (item.assetKind === 'image' && !item.storagePurged) {
                              setLastImageAsset(item);
                            } else if (item.assetKind === 'audio') {
                              let isVo = false;
                              try {
                                const parsed = JSON.parse(item.metadata_json || '{}');
                                if (parsed.trackType === 'voiceover' || item.mode?.includes('voiceover')) isVo = true;
                              } catch {}
                              if (isVo) {
                                setSelectedVoiceoverId(item.id);
                              } else {
                                setSelectedAudioTrackId(item.id);
                                setCachedSelectedTrack({
                                  id: item.id,
                                  title: item.title,
                                  durationSec: item.durationSec || 15,
                                  audioUrl: item.unlockedUrl || item.previewUrl,
                                  isOfficial: false,
                                });
                              }
                            }
                            setHasPendingVisualChanges(false);
                            setPreviewingTemplate(null);
                            setPreviewRefreshKey((k) => k + 1);
                          }}
                          className="flex-1 text-left min-w-0 flex items-center gap-2.5"
                        >
                          {item.thumbnailPreviewDataUrl && (
                            <img
                              src={item.thumbnailPreviewDataUrl}
                              alt={item.title}
                              draggable={false}
                              onContextMenu={(e) => e.preventDefault()}
                              className="w-10 h-10 rounded-lg object-cover border border-slate-200 shrink-0 select-none"
                            />
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                              {item.title}
                            </div>
                            <div className="text-[10px] text-slate-500 flex flex-wrap items-center gap-1.5 mt-0.5">
                              <span>{item.mode}</span>
                              <span>·</span>
                              <span>{item.aspectRatio}</span>
                              <span>·</span>
                              <span
                                className={
                                  item.storagePurged
                                    ? 'text-slate-500 font-semibold'
                                    : item.assetKind === 'audio'
                                    ? 'text-indigo-700 font-semibold'
                                    : ds?.canDownloadOnce
                                    ? 'text-emerald-700 font-semibold'
                                    : ds?.downloadConsumed
                                    ? 'text-slate-600 font-semibold'
                                    : 'text-amber-600 font-semibold'
                                }
                              >
                                {item.storagePurged
                                  ? 'Purgé >30j (Aperçu seul)'
                                  : item.assetKind === 'audio'
                                  ? 'Audio non téléch. seul'
                                  : ds?.canDownloadOnce
                                  ? 'Téléch. 1x prêt'
                                  : ds?.downloadConsumed
                                  ? 'Téléchargé (1/1)'
                                  : 'Filigrane · En attente pub.'}
                              </span>
                            </div>
                          </div>
                        </button>
                        {item.assetKind === 'audio' && item.status === 'preview_locked' && (
                          <button
                            type="button"
                            disabled={unlockingAudioAssetId === item.id}
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleUnlockLockedAudioAsset(item);
                            }}
                            className="px-2 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-[10px] font-bold shrink-0"
                          >
                            {unlockingAudioAssetId === item.id ? '...' : 'Débloquer'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDeleteAsset(item.id)}
                          className="p-2 min-w-[36px] min-h-[36px] rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50"
                          title="Supprimer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : activeTab === 'templates' ? (
            <div className="space-y-3.5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <LayoutTemplate className="w-4 h-4 text-emerald-600" />
                    Modèles Produits &amp; Services ({templatesTotal}+)
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {templatesTotal}+ modèles immersifs sur 26 secteurs mondiaux (Produits &amp; Services) + {templatesCommunityTotal} remix IA mutés anonymement.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                {[
                  { id: 'all', label: 'Tous secteurs' },
                  { id: 'product', label: 'Produits' },
                  { id: 'service', label: 'Services' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      const val = opt.id as 'all' | 'product' | 'service';
                      setTplOfferFilter(val);
                      loadTemplatesPage({ offerType: val, page: 1 });
                    }}
                    className={`py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors ${
                      tplOfferFilter === opt.id
                        ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={tplSearch}
                    onChange={(e) => {
                      const val = e.target.value;
                      setTplSearch(val);
                      loadTemplatesPage({ q: val, page: 1 });
                    }}
                    placeholder="Rechercher (Fintech, Bijoux, Tabaski, Spa...)"
                    className="w-full h-9 pl-8 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                </div>
                <label className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700 dark:text-slate-200 cursor-pointer shrink-0 px-2.5 h-9 rounded-xl border border-slate-200 dark:border-slate-700">
                  <input
                    type="checkbox"
                    checked={tplOnlyCommunity}
                    onChange={(e) => {
                      const val = e.target.checked;
                      setTplOnlyCommunity(val);
                      loadTemplatesPage({ onlyCommunity: val, page: 1 });
                    }}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  Remix IA
                </label>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <select
                  value={tplCategoryFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTplCategoryFilter(val);
                    loadTemplatesPage({ category: val, page: 1 });
                  }}
                  className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold"
                >
                  <option value="all">Tous secteurs ({templatesCategories.length || 26})</option>
                  {templatesCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}
                    </option>
                  ))}
                </select>
                <select
                  value={tplEventFilter}
                  onChange={(e) => {
                    const val = e.target.value;
                    setTplEventFilter(val);
                    loadTemplatesPage({ eventType: val, page: 1 });
                  }}
                  className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold"
                >
                  <option value="all">Tous événements ({templatesEvents.length || 10})</option>
                  {templatesEvents.map((ev) => (
                    <option key={ev.id} value={ev.id}>
                      {ev.label}
                    </option>
                  ))}
                </select>
              </div>

              {loadingTemplates ? (
                <div className="text-xs text-slate-400 py-8 text-center">Chargement des templates visuels animés...</div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 max-h-[470px] overflow-y-auto pr-1">
                  {templatesList.map((tpl) => (
                    <AnimatedTemplatePreview
                      key={tpl.id}
                      template={tpl}
                      size="card"
                      isSelected={selectedTemplateId === tpl.id}
                      isPreviewing={previewingTemplate?.id === tpl.id}
                      onPreview={(item) => setPreviewingTemplate(item)}
                      onCustomize={(item) => handleApplyTemplate(item)}
                    />
                  ))}
                </div>
              )}

              <div className="flex items-center justify-between text-[11px] text-slate-500 pt-1">
                <span>
                  Page {tplPage} / {tplTotalPages}
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={tplPage <= 1}
                    onClick={() => loadTemplatesPage({ page: tplPage - 1 })}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 disabled:opacity-40 font-semibold"
                  >
                    Préc.
                  </button>
                  <button
                    type="button"
                    disabled={tplPage >= tplTotalPages}
                    onClick={() => loadTemplatesPage({ page: tplPage + 1 })}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 disabled:opacity-40 font-semibold"
                  >
                    Suiv.
                  </button>
                </div>
              </div>
            </div>
          ) : activeTab === 'video' ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Video className="w-4 h-4 text-emerald-600" />
                  Studio Vidéo Commerciale
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Choisissez le mode adapté à votre budget : Animation 2.5D, Storyboard 3 angles ou Vidéo IA générative.
                </p>
              </div>

              {/* 3-Mode Selector */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5">
                <button
                  type="button"
                  disabled={videoComposeDisabled}
                  onClick={() => selectVideoMode('25d')}
                  className={`p-2.5 rounded-xl border text-left transition-colors disabled:opacity-45 ${
                    videoMode === '25d'
                      ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100'
                      : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1 text-[11px] font-extrabold">
                    <span>Animation 2.5D</span>
                    <span className="font-mono text-[10px] text-emerald-700">
                      {formatCostPill(videoComposeRule?.effectiveCreditsCost ?? 1, !videoComposeDisabled, 'video_compose')}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-500 mt-0.5">Zoom/parallaxe HD sur votre produit</div>
                </button>

                {!videoStoryboardDisabled && (
                  <button
                    type="button"
                    onClick={() => selectVideoMode('storyboard')}
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      videoMode === 'storyboard'
                        ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px] font-extrabold">
                      <span>Storyboard 3×</span>
                      <span className="font-mono text-[10px] text-emerald-700">
                        {formatCostPill(storyboardVideoRule?.effectiveCreditsCost ?? 2, !videoStoryboardDisabled, 'video_storyboard')}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">3 plans xfade dynamiques (éco IA)</div>
                  </button>
                )}

                {!videoPureAiDisabled && (
                  <button
                    type="button"
                    onClick={() => selectVideoMode('pure_ai')}
                    className={`p-2.5 rounded-xl border text-left transition-colors ${
                      videoMode === 'pure_ai'
                        ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-100'
                        : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 text-[11px] font-extrabold">
                      <span>Vidéo IA générative</span>
                      <span className="font-mono text-[10px] text-amber-700">
                        {isAdminUser ? 'Admin' : `${dynamicPureAiCost} cr.`}
                      </span>
                    </div>
                    <div className="text-[10px] text-slate-500 mt-0.5">Séquence 100 % générée par IA</div>
                  </button>
                )}
              </div>

              {/* Wan 2.1 Economic & Resolution Options */}
              {videoMode === 'pure_ai' && (
                <div className="rounded-xl border border-amber-200 bg-amber-50/70 dark:bg-amber-950/20 p-3 space-y-2 text-[11px]">
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-amber-950 dark:text-amber-200">
                        Résolution &amp; Tarif Vidéo IA
                      </span>
                      <span className="text-[10px] font-mono text-amber-800 font-bold">{wanResolution.toUpperCase()}</span>
                    </div>
                    <div className="grid grid-cols-4 gap-1 bg-white/80 dark:bg-slate-900 p-1 rounded-lg border border-amber-200 font-bold text-[10px]">
                      {(['360p', '480p', '720p', '1080p'] as const).map((res) => (
                        <button
                          key={res}
                          type="button"
                          onClick={() => setWanResolution(res)}
                          className={`py-1.5 px-1 rounded text-center transition-colors ${
                            wanResolution === res ? 'bg-amber-600 text-white shadow-sm' : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                          }`}
                        >
                          {res}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[10px] text-amber-900/90 dark:text-amber-300">
                    Conseil : choisissez la résolution et la durée ci-dessous. Le coût en crédits s'ajuste instantanément.
                  </p>
                </div>
              )}

              {/* 1-Click Presets */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Préréglages Commerciaux 1-Clic
                </label>
                <div className="grid grid-cols-2 gap-1.5">
                  {QUICK_VIDEO_PRESETS.map((pr) => (
                    <button
                      key={pr.id}
                      type="button"
                      onClick={() => {
                        setBadgeText(pr.badgeText);
                        setVideoMotionPreset(pr.motionPreset);
                        setVideoTransitionStyle(pr.transitionStyle);
                        setAudioMood(pr.mood);
                        setAccentColor(pr.accentColor);
                        void selectTrackForMood(pr.mood);
                        setHasPendingVisualChanges(true);
                        setStageViewMode('live');
                      }}
                      className={`p-2 rounded-xl border text-left text-[11px] font-bold transition-colors ${
                        videoMotionPreset === pr.motionPreset
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {pr.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Option 1 vs Option 2 */}
              <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                <button
                  type="button"
                  onClick={() => setVideoSourceMode('image_or_asset')}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-colors ${
                    videoSourceMode === 'image_or_asset'
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  1. Depuis Image Produit
                </button>
                <button
                  type="button"
                  onClick={() => setVideoSourceMode('prompt_two_step')}
                  className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-colors ${
                    videoSourceMode === 'prompt_two_step'
                      ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  2. Prompt → Image → Vidéo
                </button>
              </div>

              {videoSourceMode === 'image_or_asset' ? (
                <div className="space-y-2">
                  <input
                    ref={productFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleProductFileSelect}
                    className="hidden"
                  />
                  {productImageBase64 && reusableImageAsset && (
                    <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                      <button
                        type="button"
                        onClick={() => {
                          setVideoImageAssetChoice('upload');
                          setHasPendingVisualChanges(true);
                          setStageViewMode('live');
                        }}
                        className={`py-1.5 px-2 rounded-lg text-[10px] font-bold transition-colors ${
                          videoImageAssetChoice === 'upload'
                            ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Photo produit importée
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setVideoImageAssetChoice('asset');
                          setHasPendingVisualChanges(true);
                          setStageViewMode('live');
                        }}
                        className={`py-1.5 px-2 rounded-lg text-[10px] font-bold transition-colors ${
                          videoImageAssetChoice === 'asset'
                            ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        Visuel Studio mémorisé
                      </button>
                    </div>
                  )}
                  {productImageBase64 && (!reusableImageAsset || videoImageAssetChoice === 'upload') ? (
                    <div className="flex flex-wrap items-center gap-2.5 p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/60">
                      <img
                        src={productImageBase64}
                        alt="Produit"
                        className="w-14 h-14 object-contain rounded-lg bg-white border border-slate-200 shrink-0"
                      />
                      <div className="flex-1 min-w-[120px] text-[11px]">
                        <div className="font-bold text-emerald-950">Photo produit prête pour la scène vidéo</div>
                        <div className="text-emerald-700">Produit verrouillé sans déformation</div>
                      </div>
                      <div className="flex items-center gap-1.5 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={() => handleOpenPhotoEditor({ kind: 'product' })}
                          className="flex-1 sm:flex-initial px-2.5 py-2 min-h-[40px] rounded-lg bg-slate-900 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center justify-center gap-1"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          Retoucher
                        </button>
                        <button
                          type="button"
                          onClick={() => productFileInputRef.current?.click()}
                          className="px-2.5 py-2 min-h-[40px] rounded-lg bg-white border border-slate-200 text-[11px] font-bold"
                        >
                          Changer
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setProductImageBase64('');
                            setProductTransform(DEFAULT_STUDIO_PRODUCT_TRANSFORM);
                            setHasPendingVisualChanges(true);
                            setStageViewMode('live');
                          }}
                          className="px-2.5 py-2 min-h-[40px] rounded-lg bg-white border border-rose-200 text-rose-600 text-[11px] font-bold"
                        >
                          Retirer
                        </button>
                      </div>
                    </div>
                  ) : reusableImageAsset ? (
                    <div className="space-y-2">
                      <div className="p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/60 flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate">
                          Visuel Studio mémorisé : <strong>{reusableImageAsset.title}</strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => productFileInputRef.current?.click()}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 font-bold shrink-0"
                        >
                          Ou importer photo
                        </button>
                      </div>
                      {reusableImageAsset.hideTextOverlay !== true && (
                        <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3 py-2 text-[10px] text-amber-950 leading-relaxed">
                          Ce visuel mémorisé intègre déjà son décor et ses textes : la vidéo conservera ces éléments tels quels et animera la caméra + audio. Pour choisir un autre décor ou badge ici, importez une photo produit brute ou cochez « Sans texte incrusté ».
                        </div>
                      )}
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => productFileInputRef.current?.click()}
                      className="w-full py-3.5 px-3 rounded-xl border-2 border-dashed border-slate-300 hover:border-emerald-500 text-xs font-semibold text-slate-600 flex flex-col items-center gap-1"
                    >
                      <Upload className="w-4 h-4 text-emerald-600" />
                      <span>Importer la photo du produit à animer</span>
                    </button>
                  )}
                </div>
              ) : null}

              {(videoSourceMode === 'prompt_two_step' || videoMode === 'pure_ai') && (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      {videoSourceMode === 'image_or_asset' && videoMode === 'pure_ai'
                        ? 'Description de l’animation (Image → Vidéo)'
                        : 'Prompt Vidéo Commerciale'}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={rewritingPrompt !== null}
                        onClick={() => handleRequestRewrite('internal')}
                        className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-slate-700 dark:text-slate-200 text-[10px] font-bold flex items-center gap-1"
                        title="Optimisation instantanée par notre moteur interne sans consommer de crédit"
                      >
                        <Wand2 className="w-3 h-3 text-emerald-600" />
                        {rewritingPrompt === 'internal' ? 'Moteur...' : 'Optimiser (Gratuit)'}
                      </button>
                      {aiRewriteEnabled && (
                        <button
                          type="button"
                          disabled={rewritingPrompt !== null}
                          onClick={() => handleRequestRewrite('ai')}
                          className="px-2 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 text-emerald-700 dark:text-emerald-300 text-[10px] font-bold flex items-center gap-1"
                          title="Réécriture avancée via Gemini 3.5 Flash Lite (crédit configuré par l'admin)"
                        >
                          <Sparkles className="w-3 h-3" />
                          {rewritingPrompt === 'ai'
                            ? 'IA...'
                            : `Réécrire IA (${aiRewriteCost === 0 || isAdminUser ? 'Gratuit' : `${aiRewriteCost} cr.`})`}
                        </button>
                      )}
                    </div>
                  </div>
                  <textarea
                    rows={3}
                    value={prompt}
                    onChange={(e) => {
                      setPrompt(e.target.value);
                      setHasPendingVisualChanges(true);
                    }}
                    placeholder={
                      videoSourceMode === 'image_or_asset' && videoMode === 'pure_ai'
                        ? 'Ex: travelling lent autour du produit, reflets lumière studio, ambiance dynamique...'
                        : "Décrivez votre produit, le décor souhaité et l'ambiance commerciale..."
                    }
                    className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
                  />
                </div>
              )}

              {/* Décor Studio compact dans l'onglet Vidéo (masqué si visuel mémorisé déjà rendu avec décor/textes fixes) */}
              {!(
                selectedVideoSourceIsExistingAsset &&
                reusableImageAsset &&
                reusableImageAsset.hideTextOverlay !== true
              ) && (
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Décor de la scène vidéo ({allBackdropOptions.length})
                    </label>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 max-h-44 overflow-y-auto pr-1">
                    {allBackdropOptions.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => handleSelectBackdrop(b.id)}
                        className={`p-1.5 min-h-[36px] rounded-lg border text-[10px] font-semibold flex items-center gap-1.5 text-left ${
                          backdropStyle === b.id
                            ? 'border-emerald-600 bg-emerald-50 text-emerald-950'
                            : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {b.previewImg ? (
                          <img
                            src={b.previewImg}
                            alt={b.label}
                            className="w-5 h-5 rounded object-cover shrink-0 border border-white/40"
                            style={{
                              background: `linear-gradient(155deg, ${b.primaryColor} 0%, ${b.secondaryColor} 100%)`,
                            }}
                          />
                        ) : (
                          <span className={`w-3.5 h-3.5 rounded-full shrink-0 ${b.swatch}`} />
                        )}
                        <span className="truncate">{b.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Motion, Transition, Duration */}
              {videoMode === 'pure_ai' ? (
                <div className="grid grid-cols-3 gap-2.5 items-end">
                  <div className="col-span-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                    Mouvement caméra piloté par votre description. <span className="text-slate-500">360p = éco mobile · 8s–15s = boucle fluide depuis la séquence de base.</span>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                      Durée Vidéo IA
                    </label>
                    <select
                      value={clampedWanDuration}
                      onChange={(e) => {
                        setVideoDurationSec(Number(e.target.value));
                        setHasPendingVisualChanges(true);
                      }}
                      className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs font-mono font-bold"
                    >
                      <option value={3}>3s</option>
                      <option value={5}>5s</option>
                      <option value={8}>8s</option>
                      <option value={10}>10s</option>
                      <option value={12}>12s</option>
                      <option value={15}>15s</option>
                    </select>
                  </div>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Mouvement Caméra 2.5D
                      </label>
                      <select
                        value={videoMotionPreset}
                        onChange={(e) => {
                          setVideoMotionPreset(e.target.value as StudioMotionPreset);
                          setHasPendingVisualChanges(true);
                        }}
                        className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold"
                      >
                        {MOTION_PRESET_OPTIONS.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                        Transition &amp; Durée
                      </label>
                      <div className="flex gap-1.5">
                        <select
                          value={videoTransitionStyle}
                          onChange={(e) => {
                            setVideoTransitionStyle(e.target.value as StudioTransitionStyle);
                            setHasPendingVisualChanges(true);
                          }}
                          className="flex-1 h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs font-semibold"
                        >
                          {TRANSITION_STYLE_OPTIONS.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                        <select
                          value={videoDurationSec < 8 ? 12 : videoDurationSec}
                          onChange={(e) => {
                            setVideoDurationSec(Number(e.target.value));
                            setHasPendingVisualChanges(true);
                          }}
                          className="w-16 h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-1.5 text-xs font-mono font-bold"
                        >
                          <option value={8}>8s</option>
                          <option value={12}>12s</option>
                          <option value={15}>15s</option>
                          <option value={20}>20s</option>
                        </select>
                      </div>
                    </div>
                  </div>

                  {/* Motion Studio Pro — Hollywood 0 FCFA Multi-Layer Effects */}
                  <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-extrabold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                        Effets Cinéma &amp; Publicité TV (0 FCFA)
                      </span>
                      <span className="text-[9px] font-bold px-2 py-0.5 rounded bg-emerald-600 text-white">
                        10 recettes · 55 effets
                      </span>
                    </div>

                    {/* 1-Click Hollywood Recipes */}
                    <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                      {HOLLYWOOD_MOTION_RECIPES.map((rec) => {
                        const selected = motionConfig.recipeId === rec.id;
                        return (
                          <button
                            key={rec.id}
                            type="button"
                            onClick={() => {
                              setMotionConfig({ ...rec.config });
                              setVideoMotionPreset(rec.motionPreset as StudioMotionPreset);
                              setVideoTransitionStyle(rec.transitionStyle as StudioTransitionStyle);
                              setHasPendingVisualChanges(true);
                            }}
                            title={rec.desc}
                            className={`px-2.5 py-1.5 rounded-lg border text-left shrink-0 transition-all ${
                              selected
                                ? 'border-emerald-600 bg-white dark:bg-slate-900 shadow-2xs ring-1 ring-emerald-500/40'
                                : 'border-emerald-200/80 dark:border-emerald-800/60 bg-white/70 dark:bg-slate-900/60 hover:bg-white'
                            }`}
                          >
                            <div className="text-[8px] font-black tracking-wider uppercase text-emerald-700 dark:text-emerald-400">
                              {rec.badge}
                            </div>
                            <div className="text-[10px] font-bold text-slate-900 dark:text-white whitespace-nowrap">
                              {rec.label}
                            </div>
                          </button>
                        );
                      })}
                    </div>

                    {/* 5-Axis Mix & Match */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Entrée Produit (IN)
                        </label>
                        <select
                          value={motionConfig.motionIn}
                          onChange={(e) => {
                            setMotionConfig((prev) => ({ ...prev, recipeId: undefined, motionIn: e.target.value as MotionInEffectId }));
                            setHasPendingVisualChanges(true);
                          }}
                          className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold"
                        >
                          {MOTION_IN_EFFECTS.map((m) => (
                            <option key={m.id} value={m.id}>
                              [{m.tag}] {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Atmosphère &amp; Matière
                        </label>
                        <select
                          value={motionConfig.atmosphere}
                          onChange={(e) => {
                            setMotionConfig((prev) => ({
                              ...prev,
                              recipeId: undefined,
                              atmosphere: e.target.value as MotionAtmosphereEffectId,
                            }));
                            setHasPendingVisualChanges(true);
                          }}
                          className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold"
                        >
                          {MOTION_ATMOSPHERE_EFFECTS.map((m) => (
                            <option key={m.id} value={m.id}>
                              [{m.tag}] {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Mouvement Continu (Loop)
                        </label>
                        <select
                          value={motionConfig.motionLoop}
                          onChange={(e) => {
                            setMotionConfig((prev) => ({
                              ...prev,
                              recipeId: undefined,
                              motionLoop: e.target.value as MotionLoopEffectId,
                            }));
                            setHasPendingVisualChanges(true);
                          }}
                          className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold"
                        >
                          {MOTION_LOOP_EFFECTS.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Animation Textes, Prix &amp; CTA
                        </label>
                        <select
                          value={motionConfig.motionText}
                          onChange={(e) => {
                            setMotionConfig((prev) => ({
                              ...prev,
                              recipeId: undefined,
                              motionText: e.target.value as MotionTextEffectId,
                            }));
                            setHasPendingVisualChanges(true);
                          }}
                          className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold"
                        >
                          {MOTION_TEXT_EFFECTS.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Clôture / Sortie (OUT)
                        </label>
                        <select
                          value={motionConfig.motionOut}
                          onChange={(e) => {
                            setMotionConfig((prev) => ({
                              ...prev,
                              recipeId: undefined,
                              motionOut: e.target.value as MotionOutEffectId,
                            }));
                            setHasPendingVisualChanges(true);
                          }}
                          className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold"
                        >
                          {MOTION_OUT_EFFECTS.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="grid grid-cols-2 gap-2 items-center">
                        <div>
                          <label className="flex justify-between text-[10px] font-bold text-slate-600 dark:text-slate-300">
                            <span>Rythme</span>
                            <span className="font-mono">{(motionConfig.cameraSpeed ?? 1).toFixed(1)}x</span>
                          </label>
                          <input
                            type="range"
                            min={0.6}
                            max={1.8}
                            step={0.1}
                            value={motionConfig.cameraSpeed ?? 1}
                            onChange={(e) =>
                              setMotionConfig((prev) => ({ ...prev, cameraSpeed: Number(e.target.value) }))
                            }
                            className="w-full accent-emerald-600"
                          />
                        </div>
                        <div>
                          <label className="flex justify-between text-[10px] font-bold text-slate-600 dark:text-slate-300">
                            <span>Turbulence</span>
                            <span className="font-mono">{motionConfig.turbulenceIntensity ?? 25}%</span>
                          </label>
                          <input
                            type="range"
                            min={0}
                            max={100}
                            step={5}
                            value={motionConfig.turbulenceIntensity ?? 25}
                            onChange={(e) =>
                              setMotionConfig((prev) => ({ ...prev, turbulenceIntensity: Number(e.target.value) }))
                            }
                            className="w-full accent-emerald-600"
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Voice-over Pairing Selector inside Video tab */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    Voix Off (avec atténuation musicale auto)
                  </label>
                  <button
                    type="button"
                    onClick={() => setActiveTab('audio')}
                    className="text-[10px] font-bold text-emerald-600 hover:underline flex items-center gap-1"
                  >
                    <Mic className="w-3 h-3" />
                    Enregistrer / IA Voix Off
                  </button>
                </div>
                <select
                  value={selectedVoiceoverId}
                  onChange={(e) => setSelectedVoiceoverId(e.target.value)}
                  className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold"
                >
                  <option value="">Aucune voix off (musique seule)</option>
                  {voiceoverTracks.map((vo) => (
                    <option key={vo.id} value={vo.id}>
                      [Voix Off] {vo.title} · {vo.durationSec}s
                    </option>
                  ))}
                </select>
              </div>

              {/* Pure visual option + Custom Overlay Badge, Price, Colors */}
              {!(
                selectedVideoSourceIsExistingAsset &&
                reusableImageAsset &&
                reusableImageAsset.hideTextOverlay !== true
              ) && (
                <>
                  <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hideTextOverlay}
                      onChange={(e) => {
                        setHideTextOverlay(e.target.checked);
                        setHasPendingVisualChanges(true);
                      }}
                      className="rounded border-slate-300 text-emerald-600"
                    />
                    <span>Vidéo pure sans texte incrusté (scène &amp; produit uniquement)</span>
                  </label>

                  {!hideTextOverlay && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={brandName}
                        onChange={(e) => {
                          setBrandName(e.target.value);
                          setHasPendingVisualChanges(true);
                          setStageViewMode('live');
                        }}
                        placeholder="Nom marque / boutique"
                        className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                      />
                      <input
                        type="text"
                        value={priceTag}
                        onChange={(e) => {
                          setPriceTag(e.target.value);
                          setHasPendingVisualChanges(true);
                          setStageViewMode('live');
                        }}
                        placeholder="Prix du produit sur la vidéo (ex: 15 000 F)"
                        className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-mono"
                      />
                      <input
                        type="text"
                        value={badgeText}
                        onChange={(e) => {
                          setBadgeText(e.target.value);
                          setHasPendingVisualChanges(true);
                          setStageViewMode('live');
                        }}
                        placeholder="Badge (ex: LIVRAISON 24H)"
                        className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                      />
                      <input
                        type="text"
                        value={ctaLabel}
                        onChange={(e) => {
                          setCtaLabel(e.target.value);
                          setHasPendingVisualChanges(true);
                          setStageViewMode('live');
                        }}
                        placeholder={`Bouton CTA (ex: ${currentChannelMeta.defaultCta})`}
                        className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                      />
                      <input
                        type="text"
                        value={headline}
                        onChange={(e) => {
                          setHeadline(e.target.value);
                          setHasPendingVisualChanges(true);
                          setStageViewMode('live');
                        }}
                        placeholder="Accroche principale sur la vidéo"
                        className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:col-span-2"
                      />
                      <input
                        type="text"
                        value={subtitle}
                        onChange={(e) => {
                          setSubtitle(e.target.value);
                          setHasPendingVisualChanges(true);
                          setStageViewMode('live');
                        }}
                        placeholder="Sous-titre / accroche secondaire (optionnel)"
                        className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:col-span-2"
                      />
                      <input
                        type="url"
                        value={destinationUrl}
                        onChange={(e) => {
                          setDestinationUrl(e.target.value);
                          setHasPendingVisualChanges(true);
                          setStageViewMode('live');
                        }}
                        placeholder={`Lien / QR (${currentChannelMeta.urlPlaceholder})`}
                        className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:col-span-2"
                      />
                    </div>
                  )}
                </>
              )}

              <StudioColorCustomizer
                colors={currentColorPalette}
                onChange={applyColorPalettePatch}
                onResetToBackdrop={() => {
                  applyBackdropColorsOnly(backdropStyle);
                  setSceneColorSettings((prev) => ({
                    ...prev,
                    backdropTintColor: null,
                    backdropTintSecondaryColor: null,
                  }));
                  setHasPendingVisualChanges(true);
                  setStageViewMode('live');
                }}
                defaultOpen={Boolean(selectedTemplateId)}
                contextLabel="Couleurs de la vidéo & incrustations"
              />

              {!hideTextOverlay && (
                <StudioTextAndMotionControls
                  textStyle={textStyle}
                  onChangeTextStyle={(next) => {
                    setTextStyle(next);
                    setHasPendingVisualChanges(true);
                    setStageViewMode('live');
                  }}
                  layerPositions={layerPositions}
                  onChangeLayerPositions={(next) => {
                    setLayerPositions(next);
                    setHasPendingVisualChanges(true);
                    setStageViewMode('live');
                  }}
                  motionText={motionConfig.motionText}
                  onChangeMotionText={(next) => {
                    setMotionConfig((prev) => ({ ...prev, recipeId: undefined, motionText: next }));
                    setHasPendingVisualChanges(true);
                    setStageViewMode('live');
                  }}
                  showAnimationPicker={videoMode !== 'pure_ai'}
                  contextLabel="Polices, contours, couleurs & position des textes"
                />
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Format Vidéo
                </label>
                <select
                  value={aspectRatio}
                  onChange={(e) => {
                    setAspectRatio(e.target.value as StudioAspectRatio);
                    setHasPendingVisualChanges(true);
                    setStageViewMode('live');
                  }}
                  className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold"
                >
                  <option value="9:16">9:16 Statut/Reels</option>
                  <option value="1:1">1:1 Carré</option>
                  <option value="16:9">16:9 Paysage</option>
                </select>
              </div>

              {/* Async Job Live Progress */}
              {composingVideo && (
                <div className="rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/90 dark:bg-emerald-950/50 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-950 dark:text-emerald-100">
                    <span className="truncate">{videoJobStage || 'Rendu vidéo en cours...'}</span>
                    <span className="font-mono tabular-nums shrink-0 flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-900/10 dark:bg-white/10">
                        <Clock className="w-3 h-3" />
                        {String(Math.floor(generationElapsedSec / 60)).padStart(2, '0')}:
                        {String(generationElapsedSec % 60).padStart(2, '0')}
                      </span>
                      <span>{Math.max(8, videoJobProgress)}%</span>
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-emerald-200 dark:bg-emerald-900 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-500"
                      style={{ width: `${Math.max(8, Math.min(100, videoJobProgress))}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex flex-col gap-2">
                <button
                  type="button"
                  disabled={composingVideo || activeFeatureDisabled}
                  onClick={() => handleComposeVideo25D()}
                  className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm"
                >
                  <Film className="w-4 h-4" />
                  {composingVideo
                    ? activeVideoJobId
                      ? `Vidéo IA en cours (${videoJobProgress}%)...`
                      : videoMode === 'storyboard'
                      ? 'Montage Storyboard 3 scènes...'
                      : 'Rendu Vidéo 2.5D HD en cours...'
                    : activeFeatureDisabled
                    ? 'Mode désactivé par l’administrateur'
                    : videoMode === 'pure_ai'
                    ? `Générer Vidéo IA (${wanResolution}, ${clampedWanDuration}s) · ${isAdminUser ? 'Admin' : `${totalVideoCreditsRequired} cr.`}`
                    : videoMode === 'storyboard'
                    ? `Générer Storyboard 3 angles · ${isAdminUser ? 'Admin' : totalVideoCreditsRequired === 0 ? 'Inclus' : `${totalVideoCreditsRequired} cr.${visualUnlockCostForVideo > 0 ? ` (${visualUnlockCostForVideo}+${activeVideoCost})` : ''}`}`
                    : `Générer Vidéo 2.5D HD · ${isAdminUser ? 'Admin' : totalVideoCreditsRequired === 0 ? 'Inclus' : `${totalVideoCreditsRequired} cr.${visualUnlockCostForVideo > 0 ? ` (${visualUnlockCostForVideo}+${activeVideoCost})` : ''}`}`}
                </button>
                {!isAdminUser && (w?.freeTrialRemaining ?? 0) > 0 && (
                  <p className="text-[10px] text-slate-600 dark:text-slate-400 px-1 leading-snug">
                    {videoMode === 'pure_ai'
                      ? `L’essai gratuit ne couvre pas la Vidéo IA générative (requiert ${totalVideoCreditsRequired} crédit(s)).`
                      : totalVideoCreditsRequired <= 1
                      ? 'Éligible à votre essai gratuit disponible (1 crédit max).'
                      : `Coût total ${totalVideoCreditsRequired} cr. (${visualUnlockCostForVideo} cr. visuel + ${activeVideoCost} cr. montage) : l’essai gratuit couvre au maximum 1 crédit.`}
                  </p>
                )}

                {activeAsset?.assetKind === 'video' && !activeAsset.storagePurged && (
                  <button
                    type="button"
                    disabled={remixingVideo || composingVideo}
                    onClick={handleRemixActiveVideo}
                    className="w-full min-h-[40px] rounded-xl border border-emerald-600 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-50 text-[11px] font-bold flex items-center justify-center gap-1.5"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${remixingVideo ? 'animate-spin' : ''}`} />
                    {remixingVideo
                      ? 'Remix audio & textes en cours...'
                      : 'Mettre à jour musique / voix off / textes sur cette vidéo (0 cr.)'}
                  </button>
                )}
              </div>
            </div>
          ) : activeTab === 'video_editor' ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Scissors className="w-4 h-4 text-emerald-600" />
                  Montage Vidéo Pro (Campagne WhatsAds)
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Découpez vos rushs longs, retirez les temps morts, recadrez en 9:16/1:1/16:9, ajoutez titres, prix, QR Code et musique — export direct et sécurisé vers votre campagne.
                </p>
              </div>

              {/* Anti-leak security pledge */}
              <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-2.5 text-[11px] text-amber-950 dark:text-amber-200 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" />
                <span>
                  <strong>Sécurité Anti-Fuite active :</strong> tout montage reste filigrané jusqu’à la publication de votre campagne WhatsAds (téléchargement unique débloqué après diffusion).
                </span>
              </div>

              {/* Source Video Loader */}
              <div className="space-y-2">
                <input
                  ref={videoEditorInputRef}
                  type="file"
                  accept="video/mp4,video/webm,video/quicktime,video/*"
                  onChange={handleVideoEditorFileUpload}
                  className="hidden"
                />
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={editorUploading}
                    onClick={() => videoEditorInputRef.current?.click()}
                    className="flex-1 min-h-[44px] px-3 py-2 rounded-xl border-2 border-dashed border-emerald-400 dark:border-emerald-700 bg-emerald-50/50 dark:bg-emerald-950/20 hover:bg-emerald-50 text-xs font-extrabold text-emerald-800 dark:text-emerald-200 flex items-center justify-center gap-2"
                  >
                    <Upload className="w-4 h-4" />
                    {editorUploading
                      ? 'Analyse locale navigateur...'
                      : editorMeta
                      ? `Changer de vidéo (${editorSourceName || 'chargée'})`
                      : 'Importer une vidéo (MP4 / MOV / WebM · max 90 Mo)'}
                  </button>
                </div>
                {editorVaultId && !editorSourceId && (
                  <div className="rounded-lg bg-emerald-50/90 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 px-2.5 py-1.5 text-[10px] font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      Zéro stockage serveur : votre vidéo reste uniquement dans ce navigateur tant que la campagne n’est pas lancée (conservation 30j après lancement).
                    </span>
                  </div>
                )}

                {assets.some((a) => a.assetKind === 'video' && !a.storagePurged) && (
                  <div className="space-y-1">
                    <label className="block text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                      Ou remonter une vidéo de votre Bibliothèque Studio
                    </label>
                    <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                      {assets
                        .filter((a) => a.assetKind === 'video' && !a.storagePurged)
                        .slice(0, 8)
                        .map((vid) => (
                          <button
                            key={vid.id}
                            type="button"
                            disabled={editorUploading}
                            onClick={() => handleLoadStudioVideoIntoEditor(vid)}
                            className={`px-2.5 py-1.5 rounded-lg border text-[10px] font-bold whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                              editorSourceAssetId === vid.id
                                ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                                : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50'
                            }`}
                          >
                            <Film className="w-3 h-3 text-emerald-600" />
                            <span className="max-w-[140px] truncate">{vid.title}</span>
                          </button>
                        ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Réalisateur IA (Blueprint JSON — choix Gratuit local ou IA FLUX / fal.ai) */}
              <StudioBlueprintDirector
                sourceDurationSec={editorMeta?.durationSec}
                aspectRatio={editorRatio}
                brandName={brandName}
                headline={headline}
                subtitle={subtitle}
                badgeText={badgeText}
                priceTag={priceTag}
                ctaLabel={ctaLabel}
                aiConfigOverride={
                  walletStatus?.policies
                    ? {
                        enabled: walletStatus.policies.allowAiVideoBlueprint !== false,
                        creditsCost: walletStatus.policies.aiVideoBlueprintCredits ?? 1,
                        model: walletStatus.policies.aiVideoBlueprintModel || 'openai/gpt-4o-mini',
                        modelPrices: walletStatus.policies.aiVideoBlueprintModelPrices,
                        defaultMode: walletStatus.policies.aiVideoBlueprintDefaultMode || 'local',
                      }
                    : undefined
                }
                onApplyBlueprint={(bp, recommendedAudioTrackId) => {
                  setEditorRatio(bp.format.aspectRatio);
                  setEditorFilter(bp.visual.colorFilter);
                  setEditorSpeed(bp.timeline.speed);
                  setEditorMotionConfig(bp.visual.motion);
                  setEditorOrigVol(bp.audio.originalVolume);
                  setEditorMusVol(bp.audio.musicVolume);
                  setEditorAutoDuck(bp.audio.autoDucking);
                  if (bp.copy.badgeText) setBadgeText(bp.copy.badgeText);
                  if (bp.copy.headline) setHeadline(bp.copy.headline);
                  if (bp.copy.subtitle) setSubtitle(bp.copy.subtitle);
                  if (bp.copy.ctaLabel) setCtaLabel(bp.copy.ctaLabel);
                  if (recommendedAudioTrackId) setSelectedAudioTrackId(recommendedAudioTrackId);
                  if (editorMeta && bp.timeline.segments.length > 0) {
                    const maxDur = Math.max(0.5, editorMeta.durationSec);
                    const safeSegs = bp.timeline.segments
                      .map((s) => ({
                        startSec: Math.max(0, Math.min(maxDur - 0.3, s.startSec)),
                        endSec: Math.max(0.3, Math.min(maxDur, s.endSec)),
                      }))
                      .filter((s) => s.endSec - s.startSec >= 0.3);
                    if (safeSegs.length > 0) setEditorSegments(safeSegs);
                  }
                }}
              />

              {/* Storyboard Multi-Clips & Sous-titres Karaoké ASS (FFmpeg HD + transitions xfade + mixage audio) */}
              <StudioMultiClipStoryboardPanel
                aspectRatio={editorRatio}
                colorFilter={editorFilter}
                accentColor={accentColor}
                selectedAudioTrackId={selectedAudioTrackId}
                musicVolume={editorMusVol}
                originalVolume={editorOrigVol}
                autoDucking={editorAutoDuck}
                speed={editorSpeed}
                allowHdExport={walletStatus?.policies?.allowHdVideoExport !== false}
                hdExtraCredits={walletStatus?.policies?.hdVideoExportExtraCredits ?? 1}
                brandName={brandName}
                headline={headline}
                subtitle={subtitle}
                badgeText={badgeText}
                priceTag={formattedCreativePrice || priceTag}
                ctaLabel={ctaLabel}
                activeCampaignId={activeCampaignId}
                activeDraftId={activeDraftId}
                ensureDraftId={async () => {
                  if (hasCampaignBinding || isAdminUser) return activeDraftId || null;
                  return await createSilentQuickDraft();
                }}
                onRenderedVideo={async (video, meta) => {
                  const createdVideoAsset: StudioAssetItem = {
                    id: video.id,
                    campaignId: video.campaignId,
                    draftId: video.draftId,
                    assetKind: 'video',
                    title: video.title,
                    mode: 'video_editor',
                    aspectRatio: video.aspectRatio,
                    mimeType: 'video/mp4',
                    width: video.width,
                    height: video.height,
                    durationSec: video.durationSec,
                    sizeBytes: video.sizeBytes,
                    status: 'preview_locked',
                    unlockCostCredits: video.creditsSpent ?? 0,
                    previewUrl: video.previewUrl,
                    thumbnailPreviewDataUrl: video.thumbnailPreviewDataUrl || null,
                    expiresAt: video.expiresAt || null,
                    storagePurged: false,
                    unlockedMediaAssetId: video.mediaAssetId,
                    unlockedUrl: video.secureUrl,
                    createdAt: new Date().toISOString(),
                  };
                  setActiveAsset(createdVideoAsset);
                  setStageViewMode('server');
                  setHasPendingVisualChanges(false);
                  setPreviewRefreshKey((k) => k + 1);
                  setSuccessMsg(
                    `Storyboard (${meta.clipCount} clip${meta.clipCount > 1 ? 's' : ''} · ${video.durationSec}s${
                      meta.captionCount > 0 ? ` · ${meta.captionCount} sous-titres` : ''
                    }) sécurisé ! Cliquez sur « Valider dans mon brouillon & Payer / Lancer » pour publier.`
                  );
                  await loadStudioState();
                }}
              />

              {/* Timeline Segments & Cuts */}
              {editorMeta && (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200">
                      Découpe Timeline ({editorSegments.length} plan{editorSegments.length > 1 ? 's' : ''} ·{' '}
                      <span className="font-mono text-emerald-700 dark:text-emerald-400">
                        {(
                          editorSegments.reduce((s, seg) => s + Math.max(0.2, seg.endSec - seg.startSec), 0) /
                          Math.max(0.5, editorSpeed)
                        ).toFixed(1)}
                        s finales
                      </span>
                      )
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={handleSplitAtPlayhead}
                        className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[10px] font-bold flex items-center gap-1"
                        title="Scinder le segment à la position actuelle du lecteur"
                      >
                        <Scissors className="w-3 h-3" />
                        Scinder à {editorPlayheadSec.toFixed(1)}s
                      </button>
                      <button
                        type="button"
                        disabled={editorDetectingCuts}
                        onClick={handleAutoDetectSilenceCuts}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[10px] font-bold flex items-center gap-1"
                        title="Détecter et retirer automatiquement les silences et pauses"
                      >
                        <Wand2 className="w-3 h-3" />
                        {editorDetectingCuts ? 'Analyse...' : 'Coupe Auto Silences'}
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {editorSegments.map((seg, idx) => (
                      <div
                        key={`seg-${idx}`}
                        className="flex flex-wrap items-center gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px]"
                      >
                        <span className="font-mono font-bold text-slate-500 w-7">#{idx + 1}</span>
                        <label className="flex items-center gap-1 text-[10px]">
                          Début
                          <input
                            type="number"
                            min={0}
                            max={Math.max(0, seg.endSec - 0.5)}
                            step={0.1}
                            value={seg.startSec}
                            onChange={(e) => {
                              const v = Math.max(0, Math.min(seg.endSec - 0.5, Number(e.target.value) || 0));
                              setEditorSegments((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, startSec: Number(v.toFixed(2)) } : it))
                              );
                            }}
                            className="w-16 h-7 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 font-mono text-[11px]"
                          />
                        </label>
                        <label className="flex items-center gap-1 text-[10px]">
                          Fin
                          <input
                            type="number"
                            min={seg.startSec + 0.5}
                            max={editorMeta.durationSec}
                            step={0.1}
                            value={seg.endSec}
                            onChange={(e) => {
                              const v = Math.max(
                                seg.startSec + 0.5,
                                Math.min(editorMeta.durationSec, Number(e.target.value) || editorMeta.durationSec)
                              );
                              setEditorSegments((prev) =>
                                prev.map((it, i) => (i === idx ? { ...it, endSec: Number(v.toFixed(2)) } : it))
                              );
                            }}
                            className="w-16 h-7 rounded border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-1.5 font-mono text-[11px]"
                          />
                        </label>
                        <span className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400">
                          ({(seg.endSec - seg.startSec).toFixed(1)}s)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            if (editorVideoRef.current) {
                              editorVideoRef.current.currentTime = seg.startSec;
                              setEditorPlayheadSec(seg.startSec);
                            }
                          }}
                          className="ml-auto px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-semibold"
                        >
                          Aller
                        </button>
                        {editorSegments.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setEditorSegments((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1 text-rose-500 hover:bg-rose-50 rounded"
                            title="Retirer ce passage"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>

                  {editorSegments.length < 10 && (
                    <button
                      type="button"
                      onClick={() => {
                        const lastEnd = editorSegments[editorSegments.length - 1]?.endSec ?? 0;
                        const s = Math.min(Math.max(0, editorMeta.durationSec - 1), lastEnd);
                        const end = Math.min(editorMeta.durationSec, s + 4);
                        setEditorSegments((prev) => [
                          ...prev,
                          { startSec: Number(s.toFixed(2)), endSec: Number(Math.max(s + 0.5, end).toFixed(2)) },
                        ]);
                      }}
                      className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1 hover:underline"
                    >
                      <Plus className="w-3 h-3" /> Ajouter un segment manuel
                    </button>
                  )}
                </div>
              )}

              {/* Format, Crop Focus, Speed, Color Grading */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Format Cible
                  </label>
                  <select
                    value={editorRatio}
                    onChange={(e) => setEditorRatio(e.target.value as StudioAspectRatio)}
                    className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs font-semibold"
                  >
                    <option value="9:16">9:16 Reels/Statut</option>
                    <option value="1:1">1:1 Carré</option>
                    <option value="16:9">16:9 Paysage</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Vitesse ({editorSpeed}x)
                  </label>
                  <select
                    value={editorSpeed}
                    onChange={(e) => setEditorSpeed(Number(e.target.value))}
                    className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs font-mono font-bold"
                  >
                    <option value={0.5}>0.5x Ralenti</option>
                    <option value={0.75}>0.75x Doux</option>
                    <option value={1}>1.0x Normal</option>
                    <option value={1.25}>1.25x Rythmé</option>
                    <option value={1.5}>1.5x Dynamique</option>
                    <option value={2}>2.0x Turbo</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Étalonnage Cinéma
                  </label>
                  <select
                    value={editorFilter}
                    onChange={(e) =>
                      setEditorFilter(
                        e.target.value as
                          | 'none'
                          | 'cinema_warm'
                          | 'vivid_punch'
                          | 'bw_noir'
                          | 'luxury_gold'
                          | 'fresh_teal'
                      )
                    }
                    className="w-full h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs font-semibold"
                  >
                    <option value="none">Couleur Originale</option>
                    <option value="cinema_warm">Cinéma Chaud</option>
                    <option value="vivid_punch">Impact Pub Vif</option>
                    <option value="luxury_gold">Luxe Or Ambré</option>
                    <option value="fresh_teal">Fraîcheur Teal</option>
                    <option value="bw_noir">Noir &amp; Blanc Film</option>
                  </select>
                </div>
              </div>

              {/* Adaptation Automatique, Rogner Réel, Échelle & Effets Cinéma */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Crop className="w-3.5 h-3.5 text-emerald-600" />
                    Adaptation Format, Rognage Réel &amp; Position
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditorVideoTransform(DEFAULT_VIDEO_EDITOR_TRANSFORM)}
                    className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline flex items-center gap-1"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Réinitialiser cadrage
                  </button>
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Adaptation automatique au format cible ({editorRatio})
                  </label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'auto_blur', label: 'Auto Fond Flou' },
                        { id: 'contain', label: 'Entier Studio' },
                        { id: 'cover', label: 'Plein Écran' },
                      ] as Array<{ id: VideoFitMode; label: string }>
                    ).map((mode) => (
                      <button
                        key={mode.id}
                        type="button"
                        onClick={() =>
                          setEditorVideoTransform((prev) => clampVideoEditorTransform({ ...prev, fitMode: mode.id }))
                        }
                        className={`px-2 py-1.5 rounded-lg border text-[10px] font-bold transition-colors ${
                          editorVideoTransform.fitMode === mode.id
                            ? 'border-emerald-600 bg-emerald-600 text-white'
                            : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {mode.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="flex justify-between text-[10px] font-bold text-slate-600 dark:text-slate-300">
                      <span>Zoom Vidéo</span>
                      <span className="font-mono text-emerald-700 dark:text-emerald-400">
                        {Math.round(editorVideoTransform.scale * 100)}%
                      </span>
                    </label>
                    <input
                      type="range"
                      min={40}
                      max={250}
                      step={5}
                      value={Math.round(editorVideoTransform.scale * 100)}
                      onChange={(e) =>
                        setEditorVideoTransform((prev) =>
                          clampVideoEditorTransform({ ...prev, scale: Number(e.target.value) / 100 })
                        )
                      }
                      className="w-full accent-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[10px] font-bold text-slate-600 dark:text-slate-300">
                      <span>Position X</span>
                      <span className="font-mono">{editorVideoTransform.offsetX}%</span>
                    </label>
                    <input
                      type="range"
                      min={-60}
                      max={60}
                      step={2}
                      value={editorVideoTransform.offsetX}
                      onChange={(e) =>
                        setEditorVideoTransform((prev) =>
                          clampVideoEditorTransform({ ...prev, offsetX: Number(e.target.value) })
                        )
                      }
                      className="w-full accent-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[10px] font-bold text-slate-600 dark:text-slate-300">
                      <span>Position Y</span>
                      <span className="font-mono">{editorVideoTransform.offsetY}%</span>
                    </label>
                    <input
                      type="range"
                      min={-60}
                      max={60}
                      step={2}
                      value={editorVideoTransform.offsetY}
                      onChange={(e) =>
                        setEditorVideoTransform((prev) =>
                          clampVideoEditorTransform({ ...prev, offsetY: Number(e.target.value) })
                        )
                      }
                      className="w-full accent-emerald-600"
                    />
                  </div>
                </div>

                {/* Real Edge Cropping */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1 border-t border-slate-200/80 dark:border-slate-700/70">
                  {(
                    [
                      { key: 'cropTopPct', label: 'Rogner Haut' },
                      { key: 'cropBottomPct', label: 'Rogner Bas' },
                      { key: 'cropLeftPct', label: 'Rogner Gauche' },
                      { key: 'cropRightPct', label: 'Rogner Droite' },
                    ] as const
                  ).map((c) => (
                    <div key={c.key}>
                      <label className="flex justify-between text-[9px] font-bold text-slate-600 dark:text-slate-300">
                        <span>{c.label}</span>
                        <span className="font-mono">{editorVideoTransform[c.key]}%</span>
                      </label>
                      <input
                        type="range"
                        min={0}
                        max={40}
                        step={1}
                        value={editorVideoTransform[c.key]}
                        onChange={(e) =>
                          setEditorVideoTransform((prev) =>
                            clampVideoEditorTransform({ ...prev, [c.key]: Number(e.target.value) })
                          )
                        }
                        className="w-full accent-emerald-600"
                      />
                    </div>
                  ))}
                </div>

                {editorVideoTransform.fitMode === 'contain' && (
                  <label className="flex items-center justify-between gap-2 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                    <span>Couleur de fond autour de la vidéo</span>
                    <input
                      type="color"
                      value={editorVideoTransform.backdropColor || '#090d16'}
                      onChange={(e) =>
                        setEditorVideoTransform((prev) =>
                          clampVideoEditorTransform({ ...prev, backdropColor: e.target.value })
                        )
                      }
                      className="w-6 h-6 rounded border-0 bg-transparent p-0 cursor-pointer"
                    />
                  </label>
                )}

                {/* Motion & Atmospheric FX for Pro Editor */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 border-t border-slate-200/80 dark:border-slate-700/70">
                  <div>
                    <label className="block text-[9px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                      Entrée / Transition IN
                    </label>
                    <select
                      value={editorMotionConfig.motionIn}
                      onChange={(e) =>
                        setEditorMotionConfig((prev) => ({ ...prev, motionIn: e.target.value as MotionInEffectId }))
                      }
                      className="w-full h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[10px] font-semibold"
                    >
                      <option value="none">Direct (sans fondu)</option>
                      <option value="fade_glow">Apparition Soyeuse</option>
                      <option value="zoom_rise">Ouverture Révélation</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[9px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                      Effet Atmosphère / Matière
                    </label>
                    <select
                      value={editorMotionConfig.atmosphere}
                      onChange={(e) =>
                        setEditorMotionConfig((prev) => ({
                          ...prev,
                          atmosphere: e.target.value as MotionAtmosphereEffectId,
                        }))
                      }
                      className="w-full h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[10px] font-semibold"
                    >
                      {MOTION_ATMOSPHERE_EFFECTS.map((m) => (
                        <option key={m.id} value={m.id}>
                          [{m.tag}] {m.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[9px] font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                      Clôture / Sortie OUT
                    </label>
                    <select
                      value={editorMotionConfig.motionOut}
                      onChange={(e) =>
                        setEditorMotionConfig((prev) => ({ ...prev, motionOut: e.target.value as MotionOutEffectId }))
                      }
                      className="w-full h-8 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[10px] font-semibold"
                    >
                      <option value="hold_cta">Maintien CTA Final</option>
                      <option value="fade_black">Fondu au Noir</option>
                      <option value="fade_white_flash">Flash Blanc Prestige</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Mixage Audio Multi-Pistes */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 text-emerald-600" />
                    Console Audio (Original + Musique + Voix Off)
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTab('audio')}
                    className="text-[10px] font-bold text-emerald-600 hover:underline"
                  >
                    Choisir pistes
                  </button>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="flex justify-between text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                      <span>Son Vidéo</span>
                      <span className="font-mono">{Math.round(editorOrigVol * 100)}%</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={editorOrigVol}
                      onChange={(e) => setEditorOrigVol(Number(e.target.value))}
                      className="w-full accent-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                      <span>Musique</span>
                      <span className="font-mono">{Math.round(editorMusVol * 100)}%</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={editorMusVol}
                      onChange={(e) => setEditorMusVol(Number(e.target.value))}
                      className="w-full accent-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="flex justify-between text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                      <span>Voix Off</span>
                      <span className="font-mono">{Math.round(editorVoVol * 100)}%</span>
                    </label>
                    <input
                      type="range"
                      min={0}
                      max={1.5}
                      step={0.05}
                      value={editorVoVol}
                      onChange={(e) => setEditorVoVol(Number(e.target.value))}
                      className="w-full accent-emerald-600"
                    />
                  </div>
                </div>
                <label className="flex items-center gap-2 text-[10px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={editorAutoDuck}
                    onChange={(e) => setEditorAutoDuck(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  Atténuation automatique de la musique pendant la voix off (Auto-Ducking)
                </label>
              </div>

              {/* Titres, Prix & CTA Commercial */}
              <div className="space-y-2">
                <label className="flex items-center gap-2 text-[11px] font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hideTextOverlay}
                    onChange={(e) => setHideTextOverlay(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <span>Montage pur sans textes incrustés</span>
                </label>
                {!hideTextOverlay && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={brandName}
                      onChange={(e) => setBrandName(e.target.value)}
                      placeholder="Nom marque / boutique"
                      className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                    />
                    <input
                      type="text"
                      value={priceTag}
                      onChange={(e) => setPriceTag(e.target.value)}
                      placeholder="Prix produit (ex: 15 000 F)"
                      className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs font-mono"
                    />
                    <input
                      type="text"
                      value={badgeText}
                      onChange={(e) => setBadgeText(e.target.value)}
                      placeholder="Badge (ex: NOUVEAU)"
                      className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                    />
                    <input
                      type="text"
                      value={ctaLabel}
                      onChange={(e) => setCtaLabel(e.target.value)}
                      placeholder={`Bouton CTA (ex: ${currentChannelMeta.defaultCta})`}
                      className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                    />
                    <input
                      type="text"
                      value={headline}
                      onChange={(e) => setHeadline(e.target.value)}
                      placeholder="Titre accrocheur sur la vidéo"
                      className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:col-span-2"
                    />
                    <input
                      type="text"
                      value={subtitle}
                      onChange={(e) => setSubtitle(e.target.value)}
                      placeholder="Sous-titre / accroche secondaire (optionnel)"
                      className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:col-span-2"
                    />
                    <input
                      type="url"
                      value={destinationUrl}
                      onChange={(e) => setDestinationUrl(e.target.value)}
                      placeholder={`Lien / QR Code (${currentChannelMeta.urlPlaceholder})`}
                      className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:col-span-2"
                    />
                  </div>
                )}
                {!hideTextOverlay && (
                  <StudioTextAndMotionControls
                    textStyle={textStyle}
                    onChangeTextStyle={setTextStyle}
                    layerPositions={layerPositions}
                    onChangeLayerPositions={setLayerPositions}
                    motionText={editorMotionConfig.motionText}
                    onChangeMotionText={(next) =>
                      setEditorMotionConfig((prev) => ({ ...prev, motionText: next }))
                    }
                    defaultOpen
                    showAnimationPicker
                    contextLabel="Style des titres, contours, couleurs & animations"
                  />
                )}
              </div>

              <button
                type="button"
                disabled={editorRendering || videoEditorDisabled || (!editorSourceId && !editorSourceAssetId && !editorVaultId)}
                onClick={handleRenderVideoEditor}
                className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm"
              >
                <Scissors className="w-4 h-4" />
                {editorRendering
                  ? 'Traitement vidéo & Filigrane Sécurisé en cours...'
                  : videoEditorDisabled
                  ? 'Mode désactivé par l’administrateur'
                  : `Lancer le Montage & Sécuriser pour la Campagne · ${formatCostPill(
                      activeUsageRule?.effectiveCreditsCost,
                      !videoEditorDisabled,
                      'video_editor'
                    )}`}
              </button>
            </div>
          ) : activeTab === 'audio' ? (
            <div className="space-y-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Musique ({audioCounts.musique}) &amp; Instru ({audioCounts.instru}) Libres de Droits
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  0 FCFA de droits d’auteur · Choisissez entre vraies <strong>Musiques mélodiques</strong> (piano, kora, guitare, cuivres) ou <strong>Instru</strong> épurées pour vos voix off.
                </p>
              </div>

              {/* Musique vs Instru Segmented Toggle */}
              <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                {[
                  { id: 'all', label: `Tout (${audioCounts.all})` },
                  { id: 'musique', label: `Musique (${audioCounts.musique})` },
                  { id: 'instru', label: `Instru (${audioCounts.instru})` },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      const tt = opt.id as 'all' | 'musique' | 'instru';
                      setAudioTrackTypeFilter(tt);
                      setRightAudioTypeFilter(tt);
                      loadAudioLibraryPage({ trackType: tt, page: 1 });
                    }}
                    className={`py-2 px-2 rounded-lg text-[11px] font-bold transition-colors ${
                      audioTrackTypeFilter === opt.id
                        ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              {/* Search + Mood filter over 640+ tracks */}
              <div className="space-y-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={audioSearch}
                    onChange={(e) => {
                      const val = e.target.value;
                      setAudioSearch(val);
                      loadAudioLibraryPage({ q: val, page: 1 });
                    }}
                    placeholder={`Chercher dans les ${audioCatalogTotal}+ titres (Kora, Piano, Afrobeats, Promo...)`}
                    className="w-full h-9 pl-8 pr-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                  />
                </div>
                <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  <button
                    type="button"
                    onClick={() => {
                      setAudioCategoryFilter('all');
                      loadAudioLibraryPage({ mood: 'all', page: 1 });
                    }}
                    className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap border ${
                      audioCategoryFilter === 'all'
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 text-slate-700 border-slate-200'
                    }`}
                  >
                    Tous styles
                  </button>
                  {AUDIO_MOOD_OPTIONS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setAudioCategoryFilter(m.id);
                        setAudioMood(m.id);
                        loadAudioLibraryPage({ mood: m.id, page: 1 });
                      }}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold whitespace-nowrap border ${
                        audioCategoryFilter === m.id
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-slate-50 text-slate-700 border-slate-200'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Official Track Picker */}
              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {allAudioChoices.map((tr) => {
                  const isSelected = selectedAudioTrackId === tr.id;
                  const isPlaying = playingTrackId === tr.id;
                  const isMusic = (tr.trackType || 'musique') === 'musique';
                  return (
                    <div
                      key={tr.id}
                      className={`p-2.5 rounded-xl border flex items-center justify-between gap-2 ${
                        isSelected ? 'border-emerald-500 bg-emerald-50/70' : 'border-slate-200 dark:border-slate-700'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => togglePlayTrack(tr)}
                        className="w-9 h-9 rounded-lg bg-slate-900 text-white flex items-center justify-center shrink-0"
                      >
                        {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                      </button>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5">
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{tr.title}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold shrink-0 ${
                              isMusic ? 'bg-indigo-100 text-indigo-800' : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {isMusic ? 'Musique' : 'Instru'}
                          </span>
                          {tr.sourceEngine === 'lyria_ai' && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[9px] font-extrabold shrink-0">
                              Lyria AI
                            </span>
                          )}
                          {tr.sourceEngine === 'admin_upload' && (
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 text-slate-800 text-[9px] font-extrabold shrink-0">
                              MP3 Studio
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-slate-500 font-mono truncate">
                          {tr.genre ? `${tr.genre} · ` : ''}
                          {tr.durationSec}s · {tr.bpm || 116} BPM
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedAudioTrackId(tr.id);
                          setCachedSelectedTrack(tr);
                          setSuccessMsg(`${isMusic ? 'Musique' : 'Instru'} sélectionnée : ${tr.title}`);
                        }}
                        className={`px-3 py-1.5 min-h-[36px] rounded-lg text-[11px] font-bold ${
                          isSelected
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                        }`}
                      >
                        {isSelected ? 'Sélectionnée' : 'Choisir'}
                      </button>
                    </div>
                  );
                })}
              </div>

              <div className="flex items-center justify-between text-[11px] text-slate-500">
                <span>
                  Page {audioPage} / {audioTotalPages}
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={audioPage <= 1}
                    onClick={() => loadAudioLibraryPage({ page: audioPage - 1 })}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 disabled:opacity-40 font-semibold"
                  >
                    Préc.
                  </button>
                  <button
                    type="button"
                    disabled={audioPage >= audioTotalPages}
                    onClick={() => loadAudioLibraryPage({ page: audioPage + 1 })}
                    className="px-2.5 py-1 rounded-lg border border-slate-200 disabled:opacity-40 font-semibold"
                  >
                    Suiv.
                  </button>
                </div>
              </div>

              {/* Optional Custom Jingle / Music Synthesizer */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    Composer un titre sur mesure
                  </span>
                  <div className="flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setCustomAudioTrackType('musique')}
                      className={`px-2 py-1 rounded-md ${
                        customAudioTrackType === 'musique'
                          ? 'bg-white dark:bg-slate-900 text-indigo-700 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Musique (Mélodie)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCustomAudioTrackType('instru')}
                      className={`px-2 py-1 rounded-md ${
                        customAudioTrackType === 'instru'
                          ? 'bg-white dark:bg-slate-900 text-amber-700 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Instru (Voix Off)
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={audioMood}
                    onChange={(e) => setAudioMood(e.target.value as StudioAudioMood)}
                    className="col-span-2 h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold"
                  >
                    {AUDIO_MOOD_OPTIONS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} ({m.bpm} BPM)
                      </option>
                    ))}
                  </select>
                  <select
                    value={audioDuration}
                    onChange={(e) => setAudioDuration(Number(e.target.value))}
                    className="h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2 text-xs font-mono font-bold"
                  >
                    <option value={15}>15s</option>
                    <option value={20}>20s</option>
                    <option value={30}>30s</option>
                  </select>
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={audioTitleInput}
                    onChange={(e) => setAudioTitleInput(e.target.value)}
                    placeholder={
                      customAudioTrackType === 'musique'
                        ? 'Nom musique (ex: Mélodie Prestige)'
                        : 'Nom instru (ex: Beat Voix Off Promo)'
                    }
                    className="flex-1 h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                  />
                  <button
                    type="button"
                    disabled={generating || audioCreateDisabled}
                    onClick={handleGenerate}
                    className="px-3.5 h-10 rounded-xl bg-slate-900 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <Music2 className="w-3.5 h-3.5" />
                    {generating
                      ? '...'
                      : audioCreateDisabled
                      ? 'Désactivé'
                      : walletStatus?.usagePricing?.audio?.effectiveCreditsCost
                      ? `Créer (${walletStatus.usagePricing.audio.effectiveCreditsCost} cr.)`
                      : 'Créer'}
                  </button>
                </div>
              </div>

              {/* Voix Off Studio: Micro Gratuit (0 cr.) ou Voix IA Gemini TTS */}
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Mic className="w-3.5 h-3.5 text-emerald-600" />
                    Studio Voix Off (Mixée avec atténuation musicale)
                  </span>
                  <div className="flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[10px] font-bold">
                    <button
                      type="button"
                      onClick={() => setVoiceoverSource('mic')}
                      className={`px-2 py-1 rounded-md ${
                        voiceoverSource === 'mic'
                          ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Micro (Gratuit 0 cr.)
                    </button>
                    <button
                      type="button"
                      disabled={!voiceoverTtsEnabled && !isAdminUser}
                      onClick={() => setVoiceoverSource('tts')}
                      className={`px-2 py-1 rounded-md disabled:opacity-45 ${
                        voiceoverSource === 'tts'
                          ? 'bg-white dark:bg-slate-900 text-indigo-700 shadow-2xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {voiceoverTtsEnabled || isAdminUser
                        ? `Voix IA (${isAdminUser ? 'Admin' : voiceoverTtsCost === 0 ? 'Gratuit' : `${voiceoverTtsCost} cr.`})`
                        : 'Voix IA (Désactivée)'}
                    </button>
                  </div>
                </div>

                {voiceoverSource === 'mic' ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2 bg-slate-50/70 dark:bg-slate-800/40">
                    <div className="flex flex-wrap items-center gap-2">
                      {!isRecordingVoice ? (
                        <button
                          type="button"
                          onClick={startMicRecording}
                          className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold flex items-center gap-1.5"
                        >
                          <Mic className="w-3.5 h-3.5" />
                          Enregistrer au micro (max 30s)
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={stopMicRecording}
                          className="px-3 py-2 rounded-lg bg-slate-900 text-white text-[11px] font-bold flex items-center gap-1.5 animate-pulse"
                        >
                          <Square className="w-3.5 h-3.5" />
                          Arrêter ({recordingSeconds}s / 30s)
                        </button>
                      )}
                      {recordedAudioUrl && !isRecordingVoice && (
                        <audio src={recordedAudioUrl} controls className="h-8 flex-1 min-w-[140px]" />
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    <div className="flex items-center gap-2">
                      <select
                        value={voiceoverTtsVoice}
                        onChange={(e) =>
                          setVoiceoverTtsVoice(e.target.value as 'Kore' | 'Puck' | 'Charon' | 'Fenrir' | 'Zephyr')
                        }
                        className="h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold"
                      >
                        <option value="Kore">Voix Kore (Claire &amp; Dynamique)</option>
                        <option value="Puck">Voix Puck (Jeune &amp; Rythmée)</option>
                        <option value="Charon">Voix Charon (Posée &amp; Corporate)</option>
                        <option value="Fenrir">Voix Fenrir (Impact Promo)</option>
                        <option value="Zephyr">Voix Zephyr (Chaleureuse)</option>
                      </select>
                      <button
                        type="button"
                        onClick={() =>
                          setVoiceoverTtsText(
                            `${headline || 'Offre exclusive'}${priceTag ? ` à seulement ${priceTag}` : ''}. Commandez dès maintenant sur WhatsApp !`
                          )
                        }
                        className="px-2.5 h-9 rounded-xl border border-slate-200 dark:border-slate-700 text-[10px] font-bold hover:bg-slate-100"
                      >
                        Texte auto
                      </button>
                    </div>
                    <textarea
                      rows={2}
                      value={voiceoverTtsText}
                      onChange={(e) => setVoiceoverTtsText(e.target.value)}
                      placeholder="Ex: Découvrez notre nouvelle collection livrée en 24h partout..."
                      className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs"
                    />
                  </div>
                )}

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={voiceoverTitleInput}
                    onChange={(e) => setVoiceoverTitleInput(e.target.value)}
                    placeholder="Titre voix off (ex: Voix Off Promo Tabaski)"
                    className="flex-1 h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                  />
                  <button
                    type="button"
                    disabled={savingVoiceover || isRecordingVoice || (voiceoverSource === 'tts' && !voiceoverTtsEnabled && !isAdminUser)}
                    onClick={handleSaveVoiceover}
                    className="px-3.5 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <Mic className="w-3.5 h-3.5" />
                    {savingVoiceover
                      ? 'Traitement...'
                      : voiceoverSource === 'tts'
                      ? `Créer Voix IA (${isAdminUser ? 'Admin' : voiceoverTtsCost === 0 ? '0 cr.' : `${voiceoverTtsCost} cr.`})`
                      : 'Sauver Voix (0 cr.)'}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Active Template Customization Banner */}
              {activeTab !== 'catalog' && selectedTemplateId && (
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Palette className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-[11px] font-extrabold text-emerald-950 dark:text-emerald-100 truncate">
                        Personnalisation du template : {activeTemplateMeta?.title || 'Modèle sélectionné'}
                      </div>
                      <div className="text-[10px] text-emerald-800 dark:text-emerald-300">
                        Modifiez toutes les couleurs, recadrez ou détourez votre photo et ajustez les textes ci-dessous.
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setActiveTab('templates')}
                      className="px-2.5 py-1.5 min-h-[36px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200"
                    >
                      Changer
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedTemplateId(null);
                        setActiveTemplateMeta(null);
                      }}
                      className="px-2 py-1.5 min-h-[36px] rounded-lg text-[10px] font-semibold text-slate-500 hover:text-rose-600"
                    >
                      Détacher
                    </button>
                  </div>
                </div>
              )}

              {/* Submode picker & Engine Choice (Local vs FLUX AI) for Product Photo */}
              {activeTab === 'product' && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-3 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                    {[
                      { id: 'studio_shot', label: 'Shoot Studio' },
                      { id: 'bg_replace', label: 'Détourage' },
                      { id: 'enhance', label: 'Retouche HD' },
                    ].map((s) => (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => {
                          setProductSubMode(s.id as ProductSubMode);
                          setHasPendingVisualChanges(true);
                        }}
                        className={`py-2 min-h-[42px] rounded-lg text-[11px] font-bold transition-colors ${
                          productSubMode === s.id
                            ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Moteur de retouche &amp; décor
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                      <button
                        type="button"
                        disabled={productLocalDisabled}
                        onClick={() => {
                          setProductRenderEngine('internal');
                          setHasPendingVisualChanges(true);
                        }}
                        className={`py-2 min-h-[42px] px-2 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-45 flex flex-col items-center justify-center gap-0.5 ${
                          productRenderEngine === 'internal'
                            ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <span>Notre système interne (Local)</span>
                        <span className="text-[9px] font-mono opacity-80">
                          {formatCostPill(
                            productLocalRule?.effectiveCreditsCost ?? 0,
                            !productLocalDisabled,
                            productLocalModeKey
                          )}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={productAiBlockedByAdmin}
                        onClick={() => {
                          setProductRenderEngine('ai');
                          setHasPendingVisualChanges(true);
                        }}
                        className={`py-2 min-h-[42px] px-2 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-45 flex flex-col items-center justify-center gap-0.5 ${
                          productRenderEngine === 'ai'
                            ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <span>Utiliser le décor IA créatif</span>
                        <span className="text-[9px] font-mono opacity-80">
                          {isLocalZeroCostRouting
                            ? 'Mode 100% Local'
                            : formatCostPill(
                                productAiRule?.effectiveCreditsCost ?? 1,
                                !productAiBlockedByAdmin,
                                productAiModeKey
                              )}
                        </span>
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      {productRenderEngine === 'internal'
                        ? productSubMode === 'enhance'
                          ? 'Retouche HD interne (netteté, contraste, éclairage) sans altérer votre produit.'
                          : productSubMode === 'bg_replace'
                          ? 'Détourage automatique haute précision et incrustation sur nos décors studio HD embarqués.'
                          : 'Shoot publicitaire studio interne avec détourage, ombrage porté et décor HD embarqué.'
                        : productSubMode === 'enhance'
                        ? 'Sublimation créative, rééclairage studio et intégration artistique par IA tout en préservant le produit.'
                        : productSubMode === 'bg_replace'
                        ? 'Suppression de l’arrière-plan et ré-intégration photoréaliste dans un décor sur-mesure généré par IA.'
                        : 'Shoot publicitaire photoréaliste généré par IA avec ombres, reflets et décor sur-mesure autour du produit.'}
                    </p>
                    {productAiBlockedByAdmin && !isLocalZeroCostRouting && (
                      <div className="text-[10px] text-amber-800 dark:text-amber-300 bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 rounded-lg px-2.5 py-1.5">
                        L’option Décor IA créatif pour ce mode de retouche est actuellement désactivée par l’administrateur. Le moteur interne reste disponible.
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* Engine Choice for Mannequinat: Internal vs FLUX AI */}
              {activeTab === 'mannequin' && (
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    Moteur de génération Mannequinat
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                    <button
                      type="button"
                      disabled={mannequinLocalDisabled}
                      onClick={() => {
                        setMannequinEngine('internal');
                        setHasPendingVisualChanges(true);
                      }}
                      className={`py-2 min-h-[42px] px-2 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-45 flex flex-col items-center justify-center gap-0.5 ${
                        mannequinEngine === 'internal'
                          ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <span>Notre système interne (Local)</span>
                      <span className="text-[9px] font-mono opacity-80">
                        {formatCostPill(mannequinLocalRule?.effectiveCreditsCost ?? 0, !mannequinLocalDisabled, 'mannequin_local')}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={mannequinAiBlockedByAdmin}
                      onClick={() => {
                        setMannequinEngine('ai');
                        setHasPendingVisualChanges(true);
                      }}
                      className={`py-2 min-h-[42px] px-2 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-45 flex flex-col items-center justify-center gap-0.5 ${
                        mannequinEngine === 'ai'
                          ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <span>Utiliser l&apos;IA créative</span>
                      <span className="text-[9px] font-mono opacity-80">
                        {isLocalZeroCostRouting
                          ? 'Mode 100% Local'
                          : formatCostPill(mannequinAiRule?.effectiveCreditsCost ?? 1, !mannequinAiBlockedByAdmin, 'mannequin')}
                      </span>
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {mannequinEngine === 'internal'
                      ? 'Détourage 100% fidèle + mise en scène studio instantanée (tarif local défini par l’admin).'
                      : 'Génération photoréaliste avec mannequin sur-mesure par IA tout en conservant le produit.'}
                  </p>
                </div>
              )}

              {/* Real product upload & Integrated Studio Photo Editor */}
              {activeTab !== 'catalog' && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      {activeTab === 'prompt'
                        ? 'Photo produit réelle (optionnelle — recommandée)'
                        : 'Photo réelle du produit (obligatoire)'}
                    </label>
                    {productImageBase64 && (
                      <button
                        type="button"
                        onClick={() => {
                          setProductImageBase64('');
                          setProductTransform(DEFAULT_STUDIO_PRODUCT_TRANSFORM);
                          setHasPendingVisualChanges(true);
                          setStageViewMode('live');
                        }}
                        className="text-[11px] text-rose-600 font-semibold py-1 px-1.5"
                      >
                        Retirer
                      </button>
                    )}
                  </div>
                  <input
                    ref={productFileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleProductFileSelect}
                    className="hidden"
                  />
                  {productImageBase64 ? (
                    <div className="flex flex-wrap items-center gap-2.5 p-2.5 rounded-xl border border-emerald-200 bg-emerald-50/50 dark:bg-emerald-950/20">
                      <img
                        src={productImageBase64}
                        alt="Produit réel"
                        className="w-16 h-16 object-contain rounded-lg bg-white border border-slate-200 shrink-0"
                      />
                      <div className="flex-1 min-w-[130px]">
                        <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200 flex items-center gap-1">
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                          Pixels produit verrouillés
                        </div>
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-300 mt-0.5">
                          Recadrez, détourez ou améliorez la netteté et les couleurs ici.
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 w-full sm:w-auto">
                        <button
                          type="button"
                          onClick={() => handleOpenPhotoEditor({ kind: 'product' })}
                          className="flex-1 sm:flex-initial px-3 py-2 min-h-[42px] rounded-xl bg-slate-900 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center justify-center gap-1.5"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          Recadrer / Détourer / Retoucher
                        </button>
                        <button
                          type="button"
                          onClick={() => productFileInputRef.current?.click()}
                          className="px-3 py-2 min-h-[42px] rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-semibold"
                        >
                          Changer
                        </button>
                      </div>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => productFileInputRef.current?.click()}
                      className="w-full py-4 px-3 min-h-[88px] rounded-xl border-2 border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 text-xs font-semibold text-slate-600 dark:text-slate-300 flex flex-col items-center justify-center gap-1.5"
                    >
                      <Upload className="w-5 h-5 text-emerald-600" />
                      <span>Importer la photo de votre produit</span>
                      <span className="text-[10px] text-slate-400">
                        PNG / JPG / WebP · Recadrage, détourage et retouche HD intégrés
                      </span>
                    </button>
                  )}

                  {productImageBase64 && (
                    activeTab === 'product' && productSubMode === 'enhance' ? (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-300 bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg px-2.5 py-1.5">
                        {productRenderEngine === 'ai'
                          ? 'Retouche créative IA active : rééclairage, sublimation et décor générés par IA tout en préservant l’identité du produit.'
                          : 'Retouche HD locale active : la photo originale complète est conservée et sublimée sans détourage.'}
                      </div>
                    ) : (
                      <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={removeBackground}
                          onChange={(e) => {
                            setRemoveBackground(e.target.checked);
                            setHasPendingVisualChanges(true);
                          }}
                          className="rounded border-slate-300 text-emerald-600 w-4 h-4"
                        />
                        Détourer automatiquement l’arrière-plan clair lors de la génération (inclus · retouche manuelle gratuite)
                      </label>
                    )
                  )}
                </div>
              )}

              {/* Cutting-Edge Multi-Sector Catalog Builder (Products & Services) */}
              {activeTab === 'catalog' && (
                <div className="space-y-3.5">
                  {/* Engine Choice for Catalogue: Internal vs FLUX AI */}
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Moteur de rendu Catalogue
                    </span>
                    <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                      <button
                        type="button"
                        disabled={catalogLocalDisabled}
                        onClick={() => {
                          setCatalogEngine('internal');
                          setHasPendingVisualChanges(true);
                          setStageViewMode('live');
                        }}
                        className={`py-2 min-h-[42px] px-2 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-45 flex flex-col items-center justify-center gap-0.5 ${
                          catalogEngine === 'internal'
                            ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <span>Système interne (Local)</span>
                        <span className="text-[9px] font-mono opacity-80">
                          {formatCostPill(catalogLocalRule?.effectiveCreditsCost ?? 0, !catalogLocalDisabled, 'catalog')}
                        </span>
                      </button>
                      <button
                        type="button"
                        disabled={catalogAiBlockedByAdmin}
                        onClick={() => {
                          setCatalogEngine('ai');
                          setHasPendingVisualChanges(true);
                          setStageViewMode('live');
                        }}
                        className={`py-2 min-h-[42px] px-2 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-45 flex flex-col items-center justify-center gap-0.5 ${
                          catalogEngine === 'ai'
                            ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <span>Décor IA sur-mesure (FLUX)</span>
                        <span className="text-[9px] font-mono opacity-80">
                          {isLocalZeroCostRouting
                            ? 'Mode 100% Local'
                            : formatCostPill(catalogAiRule?.effectiveCreditsCost ?? 1, !catalogAiBlockedByAdmin, 'catalog_ai')}
                        </span>
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      {catalogEngine === 'internal'
                        ? 'Mise en page HD vectorielle + QR Code + détourage local (tarif local défini par l’admin).'
                        : 'Fond boutique personnalisé généré par FLUX avec vos cartes articles, prix et QR Code.'}
                    </p>
                  </div>

                  {/* Offer Type Toggle: Produits vs Services */}
                  <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                    <button
                      type="button"
                      onClick={() => {
                        setCatalogOfferKind('products');
                        if (catalogLayout === 'service_menu') setCatalogLayout('editorial_magazine');
                        setHasPendingVisualChanges(true);
                        setStageViewMode('live');
                      }}
                      className={`py-2 min-h-[42px] px-2 rounded-lg text-[11px] font-bold transition-colors ${
                        catalogOfferKind === 'products'
                          ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Catalogue Produits (Photos)
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setCatalogOfferKind('services');
                        setCatalogLayout('service_menu');
                        setHasPendingVisualChanges(true);
                        setStageViewMode('live');
                      }}
                      className={`py-2 min-h-[42px] px-2 rounded-lg text-[11px] font-bold transition-colors ${
                        catalogOfferKind === 'services'
                          ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Catalogue Services (Tarifs)
                    </button>
                  </div>

                  {/* Quick 1-Tap Sector Presets */}
                  <div className="space-y-1.5">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-500">
                      Modèles rapides par secteur (1-clic)
                    </span>
                    <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                      {CATALOG_SECTOR_PRESETS.map((preset) => (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => handleApplyCatalogPreset(preset.id)}
                          className="px-3 py-1.5 min-h-[38px] rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:border-emerald-500 text-[11px] font-bold text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 transition-colors"
                        >
                          {preset.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 6 Modern Editorial Catalog Layouts */}
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      Architecture &amp; Mise en page Catalogue
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                      {CATALOG_LAYOUT_OPTIONS.map((lay) => (
                        <button
                          key={lay.id}
                          type="button"
                          onClick={() => {
                            setCatalogLayout(lay.id);
                            setHasPendingVisualChanges(true);
                            setStageViewMode('live');
                          }}
                          className={`p-2 min-h-[46px] rounded-xl border text-left transition-all ${
                            catalogLayout === lay.id
                              ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100 shadow-2xs'
                              : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                          }`}
                        >
                          <div className="text-[11px] font-bold leading-tight truncate">{lay.label}</div>
                          <div className="text-[9px] text-slate-500 dark:text-slate-400 truncate mt-0.5">{lay.hint}</div>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Items Header + Catalog Currency + Add Button */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      {catalogOfferKind === 'services' ? 'Prestations / Offres' : 'Articles du catalogue'} ({catalogItems.length}/6)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <select
                        aria-label="Devise des prix du catalogue"
                        value={creativePriceCurrency}
                        onChange={(e) => {
                          setCreativePriceCurrency(normalizeSupportedCurrency(e.target.value));
                          setPriceCurrencyCustomPicked(true);
                          setHasPendingVisualChanges(true);
                          setStageViewMode('live');
                        }}
                        className="h-9 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                      >
                        {SUPPORTED_CURRENCIES.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code === 'XOF' || c.code === 'XAF' ? `${c.code} (FCFA)` : `${c.code} (${c.symbol})`}
                          </option>
                        ))}
                      </select>
                      {catalogItems.length < 6 && (
                        <button
                          type="button"
                          onClick={() => {
                            setCatalogItems((prev) => [
                              ...prev,
                              {
                                id: `c${Date.now()}`,
                                title:
                                  catalogOfferKind === 'services'
                                    ? `Service ${prev.length + 1}`
                                    : `Article ${prev.length + 1}`,
                                priceLabel: '',
                                tagLabel: '',
                                imageBase64: '',
                              },
                            ]);
                            setHasPendingVisualChanges(true);
                            setStageViewMode('live');
                          }}
                          className="px-3 py-1.5 min-h-[36px] rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" /> Ajouter
                        </button>
                      )}
                    </div>
                  </div>

                  {catalogOfferKind === 'services' && (
                    <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-[11px] text-emerald-900 dark:text-emerald-200">
                      Astuce Services : les photos sont optionnelles. Sans photo, chaque prestation s’affiche dans une carte numérotée élégante avec prix et badge.
                    </div>
                  )}

                  {catalogItems.some((c) => Boolean(c.imageBase64)) && (
                    <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={removeBackground}
                        onChange={(e) => {
                          setRemoveBackground(e.target.checked);
                          setHasPendingVisualChanges(true);
                        }}
                        className="rounded border-slate-300 text-emerald-600 w-4 h-4"
                      />
                      Détourer automatiquement l’arrière-plan clair des photos articles lors de la génération (inclus)
                    </label>
                  )}

                  {/* Per-item Responsive Rows with Direct Photo Editor */}
                  <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                    {catalogItems.map((item, idx) => (
                      <div
                        key={item.id}
                        className="p-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/40 dark:bg-slate-800/30 space-y-2"
                      >
                        <div className="flex items-start gap-2.5">
                          <div className="flex flex-col items-center gap-1 shrink-0">
                            <label
                              className="w-14 h-14 rounded-xl border border-dashed border-slate-300 dark:border-slate-600 flex items-center justify-center cursor-pointer overflow-hidden bg-white dark:bg-slate-900"
                              title="Importer ou changer la photo"
                            >
                              {item.imageBase64 ? (
                                <img src={item.imageBase64} alt={item.title} className="w-full h-full object-contain" />
                              ) : catalogOfferKind === 'services' ? (
                                <span className="text-[11px] font-mono font-black text-emerald-700">
                                  #{String(idx + 1).padStart(2, '0')}
                                </span>
                              ) : (
                                <Upload className="w-4 h-4 text-slate-400" />
                              )}
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                className="hidden"
                                onChange={(e) => handleCatalogFileSelect(idx, e)}
                              />
                            </label>
                            {item.imageBase64 && (
                              <button
                                type="button"
                                onClick={() => handleOpenPhotoEditor({ kind: 'catalog', index: idx })}
                                className="w-14 py-1 rounded-md bg-slate-900 text-white text-[9px] font-bold flex items-center justify-center gap-0.5"
                                title="Recadrer, détourer ou retoucher cette photo"
                              >
                                <SlidersHorizontal className="w-2.5 h-2.5" />
                                Éditer
                              </button>
                            )}
                          </div>

                          <div className="flex-1 min-w-0 grid grid-cols-1 sm:grid-cols-12 gap-1.5">
                            <input
                              type="text"
                              value={item.title}
                              onChange={(e) => {
                                setCatalogItems((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, title: e.target.value } : it))
                                );
                                setHasPendingVisualChanges(true);
                                setStageViewMode('live');
                              }}
                              placeholder={catalogOfferKind === 'services' ? 'Nom du service' : 'Nom article'}
                              className="sm:col-span-6 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs"
                            />
                            <input
                              type="text"
                              value={item.priceLabel}
                              onChange={(e) => {
                                setCatalogItems((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, priceLabel: e.target.value } : it))
                                );
                                setHasPendingVisualChanges(true);
                                setStageViewMode('live');
                              }}
                              placeholder="Prix (ex: 15 000 F)"
                              className="sm:col-span-3 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs font-mono"
                            />
                            <input
                              type="text"
                              value={item.tagLabel}
                              onChange={(e) => {
                                setCatalogItems((prev) =>
                                  prev.map((it, i) => (i === idx ? { ...it, tagLabel: e.target.value } : it))
                                );
                                setHasPendingVisualChanges(true);
                                setStageViewMode('live');
                              }}
                              placeholder="Tag (-20%, 45m)"
                              className="sm:col-span-3 h-10 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-xs"
                            />
                          </div>

                          {catalogItems.length > 2 && (
                            <button
                              type="button"
                              onClick={() => {
                                setCatalogItems((prev) => prev.filter((_, i) => i !== idx));
                                setHasPendingVisualChanges(true);
                                setStageViewMode('live');
                              }}
                              className="p-2 min-w-[36px] min-h-[36px] text-slate-400 hover:text-rose-600 shrink-0"
                              aria-label="Supprimer cette offre"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Engine Choice for Prompt Mode: Internal vs FLUX AI */}
              {activeTab === 'prompt' && (
                <div className="space-y-1.5">
                  <span className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    Moteur de rendu Visuel
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 bg-slate-100 dark:bg-slate-800 p-1 rounded-xl">
                    <button
                      type="button"
                      disabled={promptLocalDisabled}
                      onClick={() => {
                        setPromptRenderEngine('internal');
                        setHasPendingVisualChanges(true);
                      }}
                      className={`py-2 min-h-[42px] px-2 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-45 flex flex-col items-center justify-center gap-0.5 ${
                        promptRenderEngine === 'internal'
                          ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <span>Moteur interne (Local)</span>
                      <span className="text-[9px] font-mono opacity-80">
                        {formatCostPill(promptLocalRule?.effectiveCreditsCost ?? 0, !promptLocalDisabled, 'prompt_local')}
                      </span>
                    </button>
                    <button
                      type="button"
                      disabled={promptAiBlockedByAdmin}
                      onClick={() => {
                        setPromptRenderEngine('ai');
                        setHasPendingVisualChanges(true);
                      }}
                      className={`py-2 min-h-[42px] px-2 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-45 flex flex-col items-center justify-center gap-0.5 ${
                        promptRenderEngine === 'ai'
                          ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-xs'
                          : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <span>Générer par IA (FLUX)</span>
                      <span className="text-[9px] font-mono opacity-80">
                        {isLocalZeroCostRouting
                          ? 'Mode 100% Local'
                          : formatCostPill(promptAiRule?.effectiveCreditsCost ?? 1, !promptAiBlockedByAdmin, 'prompt')}
                      </span>
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {promptRenderEngine === 'internal'
                      ? 'Composition studio sur nos décors HD sans consommation d’API externe.'
                      : 'Génération photoréaliste sur-mesure via FLUX (clé FAL_KEY côté serveur).'}
                  </p>
                </div>
              )}

              {/* Prompt / Brief */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    {activeTab === 'mannequin'
                      ? 'Description de la mise en scène / mannequin'
                      : 'Prompt / Ambiance publicitaire'}
                  </label>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={rewritingPrompt !== null}
                      onClick={() => handleRequestRewrite('internal')}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-bold flex items-center gap-1.5 transition-colors"
                      title="Optimisation intelligente via le moteur interne WhatsAds"
                    >
                      <Wand2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      <span>{rewritingPrompt === 'internal' ? 'Optimisation...' : 'Optimiser (Interne)'}</span>
                    </button>
                    {aiRewriteEnabled && (
                      <button
                        type="button"
                        disabled={rewritingPrompt !== null}
                        onClick={() => handleRequestRewrite('ai')}
                        className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold flex items-center gap-1.5 transition-colors shadow-2xs"
                        title="Réécriture publicitaire avancée via Gemini 3.5 Flash Lite"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>
                          {rewritingPrompt === 'ai'
                            ? 'Réécriture IA...'
                            : `Réécrire IA (${aiRewriteCost === 0 || isAdminUser ? 'Gratuit' : `${aiRewriteCost} cr.`})`}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
                <textarea
                  rows={3}
                  value={prompt}
                  onChange={(e) => {
                    setPrompt(e.target.value);
                    setHasPendingVisualChanges(true);
                  }}
                  placeholder={
                    activeTab === 'mannequin'
                      ? `Ex : Mannequin élégant mettant en valeur le produit dans un décor urbain chic pour ${currentChannelMeta.label}...`
                      : `Ex : Scène studio élégante pour ${currentChannelMeta.label}, éclairage professionnel, respect strict du produit...`
                  }
                  className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500 transition-all"
                />
                <div className="flex items-center justify-between text-[10px] text-slate-400 mt-1">
                  <span>
                    {isLocalZeroCostRouting
                      ? 'Mode 100% Local actif : composition vectorielle & retouche photo locale (0 FCFA d’API externe).'
                      : 'Décrit la scène IA uniquement (jamais imprimé sur votre affiche finale).'}
                  </span>
                  {campaignContext && (
                    <span className="text-emerald-600 dark:text-emerald-400 font-semibold">
                      Synchronisé avec votre campagne
                    </span>
                  )}
                </div>
              </div>

              {/* Vertical, Format & Backdrop */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Secteur (Produits &amp; Services)
                  </label>
                  <select
                    value={vertical}
                    onChange={(e) => handleSelectVertical(e.target.value as StudioVertical)}
                    className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold"
                  >
                    <optgroup label="Général &amp; Campagnes">
                      {VERTICAL_OPTIONS.filter((v) => v.id === 'general' || v.id === 'promo').map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Produits, Commerce &amp; Artisanat">
                      {VERTICAL_OPTIONS.filter(
                        (v) => v.id !== 'general' && v.id !== 'promo' && v.offerType === 'product'
                      ).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Produits &amp; Services (Mixtes)">
                      {VERTICAL_OPTIONS.filter(
                        (v) => v.id !== 'general' && v.id !== 'promo' && v.offerType === 'both'
                      ).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </optgroup>
                    <optgroup label="Services, Agences &amp; Expertise">
                      {VERTICAL_OPTIONS.filter((v) => v.offerType === 'service').map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </optgroup>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Format
                  </label>
                  <select
                    value={aspectRatio}
                    onChange={(e) => {
                      setAspectRatio(e.target.value as StudioAspectRatio);
                      setHasPendingVisualChanges(true);
                      setStageViewMode('live');
                    }}
                    className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold"
                  >
                    <option value="9:16">9:16 (Statut / TikTok / Shorts)</option>
                    <option value="1:1">1:1 (Carré / Feed / Catalogue)</option>
                    <option value="16:9">16:9 (Paysage / YouTube / Web)</option>
                  </select>
                </div>
              </div>

              {VERTICAL_OPTIONS.find((v) => v.id === vertical)?.offerType === 'service' && !productImageBase64 && activeTab !== 'catalog' && (
                <div className="rounded-xl bg-emerald-50/80 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-3 py-2 text-[11px] text-emerald-900 dark:text-emerald-200">
                  <strong>Mode Vitrine Service actif :</strong> même sans photo importée, le studio compose une carte de service élégante sur votre décor immersif.
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    Décor Studio &amp; Vitrine Catalogue
                  </label>
                  <span className="text-[10px] text-slate-400">{allBackdropOptions.length} décors HD</span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-52 overflow-y-auto pr-1">
                  {allBackdropOptions.map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      onClick={() => handleSelectBackdrop(b.id, { keepTemplate: Boolean(selectedTemplateId) })}
                      className={`p-1.5 min-h-[44px] rounded-xl border text-[10px] font-semibold flex items-center gap-1.5 text-left transition-all ${
                        backdropStyle === b.id
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-950 dark:text-emerald-100 shadow-2xs'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      {b.previewImg ? (
                        <img
                          src={b.previewImg}
                          alt={b.label}
                          className="w-7 h-7 rounded-md object-cover shrink-0 border border-white/40"
                          style={{
                            background: `linear-gradient(155deg, ${b.primaryColor} 0%, ${b.secondaryColor} 100%)`,
                          }}
                        />
                      ) : (
                        <span className={`w-5 h-5 rounded-full shrink-0 ${b.swatch}`} />
                      )}
                      <span className="truncate">{b.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Full 7-Color Palette Editor */}
              <StudioColorCustomizer
                colors={currentColorPalette}
                onChange={applyColorPalettePatch}
                onResetToBackdrop={() => {
                  applyBackdropColorsOnly(backdropStyle);
                  setSceneColorSettings((prev) => ({
                    ...prev,
                    backdropTintColor: null,
                    backdropTintSecondaryColor: null,
                  }));
                  setHasPendingVisualChanges(true);
                  setStageViewMode('live');
                }}
                defaultOpen={Boolean(selectedTemplateId) || activeTab === 'catalog'}
                contextLabel={
                  activeTab === 'catalog'
                    ? 'Toutes les couleurs du Catalogue (fond, cartes, texte, CTA)'
                    : 'Toutes les couleurs du Modèle & Décor'
                }
              />

              {/* Pure visual mode toggle + Copy Inputs */}
              <div className="space-y-2.5 pt-1 border-t border-slate-100 dark:border-slate-800">
                <label className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer min-h-[36px]">
                  <span>Visuel pur sans texte (photo &amp; décor uniquement)</span>
                  <input
                    type="checkbox"
                    checked={hideTextOverlay}
                    onChange={(e) => {
                      setHideTextOverlay(e.target.checked);
                      setHasPendingVisualChanges(true);
                      setStageViewMode('live');
                    }}
                    className="rounded border-slate-300 text-emerald-600 w-4 h-4"
                  />
                </label>

                {!hideTextOverlay && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={brandName}
                      onChange={(e) => {
                        setBrandName(e.target.value);
                        setHasPendingVisualChanges(true);
                        setStageViewMode('live');
                      }}
                      placeholder="Nom de marque (optionnel)"
                      className="h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                    />
                    <div className="space-y-1">
                      <div className="flex h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 overflow-hidden focus-within:ring-2 focus-within:ring-emerald-500">
                        <input
                          type="text"
                          value={priceTag}
                          onChange={(e) => {
                            setPriceTag(e.target.value);
                            setHasPendingVisualChanges(true);
                            setStageViewMode('live');
                          }}
                          placeholder="Prix du produit sur le visuel (ex: 25000)"
                          className="flex-1 min-w-0 bg-transparent px-3 text-xs font-mono focus:outline-none"
                        />
                        <select
                          aria-label="Devise affichée sur le créa"
                          value={creativePriceCurrency}
                          onChange={(e) => {
                            setCreativePriceCurrency(normalizeSupportedCurrency(e.target.value));
                            setPriceCurrencyCustomPicked(true);
                            setHasPendingVisualChanges(true);
                            setStageViewMode('live');
                          }}
                          className="h-full border-l border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2 text-[11px] font-bold text-slate-700 dark:text-slate-200 shrink-0 focus:outline-none"
                        >
                          {SUPPORTED_CURRENCIES.map((c) => (
                            <option key={c.code} value={c.code}>
                              {c.code === 'XOF' || c.code === 'XAF' ? `${c.code} (FCFA)` : `${c.code} (${c.symbol})`}
                            </option>
                          ))}
                        </select>
                      </div>
                      {priceTag.trim() && (
                        <div className="text-[10px] text-emerald-700 dark:text-emerald-400 font-medium px-1">
                          Prix produit affiché sur l’affiche : <span className="font-mono font-bold">{formattedCreativePrice}</span> (distinct du budget de campagne)
                        </div>
                      )}
                    </div>
                    <input
                      type="text"
                      value={badgeText}
                      onChange={(e) => {
                        setBadgeText(e.target.value);
                        setHasPendingVisualChanges(true);
                        setStageViewMode('live');
                      }}
                      placeholder="Badge court (ex: PROMO / LIVRAISON 24H)"
                      className="h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                    />
                    <input
                      type="text"
                      value={ctaLabel}
                      onChange={(e) => {
                        setCtaLabel(e.target.value);
                        setHasPendingVisualChanges(true);
                        setStageViewMode('live');
                      }}
                      placeholder={`Bouton (ex: ${currentChannelMeta.defaultCta})`}
                      className="h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs"
                    />
                    <input
                      type="text"
                      value={headline}
                      onChange={(e) => {
                        setHeadline(e.target.value);
                        setHasPendingVisualChanges(true);
                        setStageViewMode('live');
                      }}
                      placeholder="Accroche principale sur le visuel"
                      className="h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:col-span-2"
                    />
                    <input
                      type="text"
                      value={subtitle}
                      onChange={(e) => {
                        setSubtitle(e.target.value);
                        setHasPendingVisualChanges(true);
                        setStageViewMode('live');
                      }}
                      placeholder="Sous-titre / accroche secondaire (optionnel)"
                      className="h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:col-span-2"
                    />
                    <input
                      type="url"
                      value={destinationUrl}
                      onChange={(e) => {
                        setDestinationUrl(e.target.value);
                        setHasPendingVisualChanges(true);
                        setStageViewMode('live');
                      }}
                      placeholder={`Lien / QR (${currentChannelMeta.urlPlaceholder})`}
                      className="h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 text-xs sm:col-span-2"
                    />
                  </div>
                )}

                {!hideTextOverlay && (
                  <StudioTextAndMotionControls
                    textStyle={textStyle}
                    onChangeTextStyle={(next) => {
                      setTextStyle(next);
                      setHasPendingVisualChanges(true);
                      setStageViewMode('live');
                    }}
                    layerPositions={layerPositions}
                    onChangeLayerPositions={(next) => {
                      setLayerPositions(next);
                      setHasPendingVisualChanges(true);
                      setStageViewMode('live');
                    }}
                    motionText={motionConfig.motionText}
                    onChangeMotionText={(next) => {
                      setMotionConfig((prev) => ({ ...prev, recipeId: undefined, motionText: next }));
                      setHasPendingVisualChanges(true);
                      setStageViewMode('live');
                    }}
                    showAnimationPicker
                    contextLabel="Style des titres, contours, couleurs & animations (Affiche & Vidéo)"
                  />
                )}
              </div>

              <button
                type="button"
                disabled={generating || activeFeatureDisabled}
                onClick={handleGenerate}
                className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-sm"
              >
                <Sparkles className="w-4 h-4" />
                {generating
                  ? generatingStageLabel || 'Création Studio en cours...'
                  : activeFeatureDisabled
                  ? 'Mode désactivé par l’administrateur'
                  : hasPendingVisualChanges && activeAsset
                  ? `Mettre à jour l’aperçu · ${formatCostPill(activeUsageRule?.effectiveCreditsCost, true, activeModeKey)}`
                  : `Générer l’aperçu · ${formatCostPill(activeUsageRule?.effectiveCreditsCost, true, activeModeKey)}`}
              </button>
            </div>
          )}
        </div>

        {/* RIGHT STAGE — Protected Canvas + Audio Pairing + Validate CTA */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {previewingTemplate ? (
                  <LayoutTemplate className="w-4 h-4 text-emerald-600" />
                ) : activeAsset?.status === 'unlocked' ? (
                  <Unlock className="w-4 h-4 text-emerald-600" />
                ) : (
                  <Lock className="w-4 h-4 text-amber-600" />
                )}
                <span className="text-xs font-bold text-slate-900 dark:text-white">
                  {previewingTemplate
                    ? `Aperçu Template Animé · ${previewingTemplate.title}`
                    : activeAsset && stageViewMode === 'server'
                    ? activeAsset.title
                    : !activeAsset
                    ? 'Maquette Live (avant génération HD)'
                    : `${activeAsset.title} · Maquette Live`}
                </span>
                {!activeAsset && !previewingTemplate && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                    Non généré
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {previewingTemplate ? (
                  <button
                    type="button"
                    onClick={() => setPreviewingTemplate(null)}
                    className="text-[11px] font-bold px-2.5 py-1.5 min-h-[36px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100"
                  >
                    Fermer aperçu
                  </button>
                ) : (
                  <>
                    {activeAsset && ['prompt', 'product', 'mannequin', 'catalog', 'video', 'video_editor'].includes(activeTab) && (
                      <div className="flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => setStageViewMode('live')}
                          className={`px-2.5 py-1 rounded-md transition-colors ${
                            stageViewMode === 'live'
                              ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-2xs'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {activeTab === 'video_editor' ? 'Moniteur Banc' : 'Maquette Live'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setStageViewMode('server')}
                          className={`px-2.5 py-1 rounded-md transition-colors ${
                            stageViewMode === 'server'
                              ? 'bg-white dark:bg-slate-900 text-emerald-700 shadow-2xs'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          Rendu HD
                        </button>
                      </div>
                    )}
                    {activeAsset &&
                      stageViewMode === 'server' &&
                      Boolean(productImageBase64) &&
                      ['prompt', 'product', 'mannequin'].includes(activeTab) && (
                        <button
                          type="button"
                          onClick={() => setStageViewMode('live')}
                          className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-[10px] font-bold text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100"
                        >
                          Ajuster position / taille
                        </button>
                      )}
                    {activeAsset && formatRetentionCountdown(activeAsset.expiresAt, activeAsset.storagePurged) && (
                      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {formatRetentionCountdown(activeAsset.expiresAt, activeAsset.storagePurged)}
                      </span>
                    )}
                    {activeAsset && (
                      <span className="text-[11px] text-slate-500 font-mono">
                        {activeAsset.status === 'unlocked'
                          ? 'Prêt campagne (filigrané)'
                          : activeAsset.unlockCostCredits === 0
                          ? 'Aperçu inclus'
                          : (w?.freeTrialRemaining ?? 0) > 0 && activeAsset.unlockCostCredits <= 1
                          ? `${activeAsset.unlockCostCredits} cr. ou essai`
                          : `${activeAsset.unlockCostCredits} cr.`}
                      </span>
                    )}
                  </>
                )}
              </div>
            </div>

            {hasPendingVisualChanges &&
              activeAsset &&
              stageViewMode === 'server' &&
              !previewingTemplate &&
              !['library', 'templates', 'audio', 'video_editor'].includes(activeTab) && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-amber-900 dark:text-amber-200 font-semibold">
                    Paramètres modifiés — passez sur « Maquette Live » ou régénérez l’aperçu HD.
                  </span>
                  <button
                    type="button"
                    disabled={generating || composingVideo}
                    onClick={() => (activeTab === 'video' ? handleComposeVideo25D() : handleGenerate())}
                    className="px-3 py-1.5 min-h-[36px] rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-[11px] font-extrabold shrink-0"
                  >
                    {generating || composingVideo ? 'Mise à jour...' : 'Mettre à jour HD'}
                  </button>
                </div>
              )}

            <div className="relative min-h-[340px] sm:min-h-[430px] rounded-2xl bg-slate-950 flex items-center justify-center p-3 overflow-hidden">
              {previewingTemplate ? (
                <AnimatedTemplatePreview
                  template={previewingTemplate}
                  size="stage"
                  onCustomize={(tpl) => handleApplyTemplate(tpl)}
                />
              ) : activeTab === 'video_editor' && (stageViewMode === 'live' || !activeAsset || activeAsset.mode !== 'video_editor') ? (
                editorObjectUrl && editorMeta ? (
                  (() => {
                    const srcW = Math.max(16, editorMeta.width || 720);
                    const srcH = Math.max(16, editorMeta.height || 1280);
                    const stageW = Math.max(120, editorStageDims.width);
                    const stageH = Math.max(120, editorStageDims.height);
                    const fitScale =
                      editorVideoTransform.fitMode === 'cover'
                        ? Math.max(stageW / srcW, stageH / srcH)
                        : Math.min(stageW / srcW, stageH / srcH);
                    const dispW = srcW * fitScale * editorVideoTransform.scale;
                    const dispH = srcH * fitScale * editorVideoTransform.scale;
                    const vidOffX = (editorVideoTransform.offsetX / 100) * stageW;
                    const vidOffY = (editorVideoTransform.offsetY / 100) * stageH;
                    const filterCss =
                      editorFilter === 'cinema_warm'
                        ? 'contrast(1.1) saturate(1.15) sepia(0.18)'
                        : editorFilter === 'vivid_punch'
                        ? 'contrast(1.18) saturate(1.38)'
                        : editorFilter === 'bw_noir'
                        ? 'grayscale(1) contrast(1.22)'
                        : editorFilter === 'luxury_gold'
                        ? 'contrast(1.12) sepia(0.28) brightness(0.98)'
                        : editorFilter === 'fresh_teal'
                        ? 'contrast(1.08) saturate(1.2) hue-rotate(-10deg)'
                        : 'none';

                    const startDragEditorLayer =
                      (layer: 'video' | 'header' | 'title' | 'price' | 'cta') =>
                      (e: React.PointerEvent<HTMLElement>) => {
                        e.preventDefault();
                        e.stopPropagation();
                        try {
                          e.currentTarget.setPointerCapture(e.pointerId);
                        } catch {}
                        const curV = editorVideoTransformRef.current;
                        const curL = layerPositionsRef.current;
                        const origX =
                          layer === 'video'
                            ? curV.offsetX
                            : layer === 'header'
                            ? curL.headerOffsetX
                            : layer === 'title'
                            ? curL.titleOffsetX
                            : layer === 'price'
                            ? curL.priceOffsetX
                            : curL.ctaOffsetX;
                        const origY =
                          layer === 'video'
                            ? curV.offsetY
                            : layer === 'header'
                            ? curL.headerOffsetY
                            : layer === 'title'
                            ? curL.titleOffsetY
                            : layer === 'price'
                            ? curL.priceOffsetY
                            : curL.ctaOffsetY;
                        editorStageDragRef.current = {
                          layer,
                          startX: e.clientX,
                          startY: e.clientY,
                          origX,
                          origY,
                        };
                        setEditorActiveDragLayer(layer);
                      };

                    const moveDragEditorLayer = (e: React.PointerEvent<HTMLElement>) => {
                      const st = editorStageDragRef.current;
                      if (!st.layer) return;
                      const rect = editorStageBoxRef.current?.getBoundingClientRect();
                      const w = Math.max(120, rect?.width || 320);
                      const h = Math.max(120, rect?.height || 320);
                      const dxPct = ((e.clientX - st.startX) / w) * 100;
                      const dyPct = ((e.clientY - st.startY) / h) * 100;
                      const nextX = st.origX + dxPct;
                      const nextY = st.origY + dyPct;
                      if (st.layer === 'video') {
                        setEditorVideoTransform((prev) =>
                          clampVideoEditorTransform({ ...prev, offsetX: nextX, offsetY: nextY })
                        );
                      } else {
                        const curL = layerPositionsRef.current;
                        const patch: StudioLayerPositions =
                          st.layer === 'header'
                            ? { ...curL, headerOffsetX: nextX, headerOffsetY: nextY }
                            : st.layer === 'title'
                            ? { ...curL, titleOffsetX: nextX, titleOffsetY: nextY }
                            : st.layer === 'price'
                            ? { ...curL, priceOffsetX: nextX, priceOffsetY: nextY }
                            : { ...curL, ctaOffsetX: nextX, ctaOffsetY: nextY };
                        setLayerPositions(clampStudioLayerPositions(patch));
                      }
                    };

                    const endDragEditorLayer = (e: React.PointerEvent<HTMLElement>) => {
                      if (!editorStageDragRef.current.layer) return;
                      editorStageDragRef.current.layer = null;
                      setEditorActiveDragLayer(null);
                      try {
                        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                          e.currentTarget.releasePointerCapture(e.pointerId);
                        }
                      } catch {}
                    };

                    const editorLayerTransform = (role: 'header' | 'title' | 'price' | 'cta'): React.CSSProperties => {
                      const xPct =
                        role === 'header'
                          ? layerPositions.headerOffsetX
                          : role === 'title'
                          ? layerPositions.titleOffsetX
                          : role === 'price'
                          ? layerPositions.priceOffsetX
                          : layerPositions.ctaOffsetX;
                      const yPct =
                        role === 'header'
                          ? layerPositions.headerOffsetY
                          : role === 'title'
                          ? layerPositions.titleOffsetY
                          : role === 'price'
                          ? layerPositions.priceOffsetY
                          : layerPositions.ctaOffsetY;
                      const scl =
                        role === 'header'
                          ? layerPositions.headerScale
                          : role === 'title'
                          ? layerPositions.titleScale
                          : role === 'price'
                          ? layerPositions.priceScale
                          : layerPositions.ctaScale;
                      return {
                        transform: `translate3d(${((xPct / 100) * stageW).toFixed(1)}px, ${((yPct / 100) * stageH).toFixed(1)}px, 0) scale(${scl})`,
                        transformOrigin: 'center center',
                      };
                    };

                    const edFontCss = getTextFontCss(textStyle.fontFamily);
                    const edShadowCss = buildTextContourShadow(
                      textStyle.strokeColor,
                      textStyle.strokeWidth,
                      textStyle.shadowEnabled,
                      textStyle.shadowColor
                    );
                    const edAnimClass =
                      editorMotionConfig.motionText === 'pop_elastic' ||
                      editorMotionConfig.motionText === 'price_punch' ||
                      editorMotionConfig.motionText === 'flash_promo'
                        ? 'wa-txt-punch'
                        : editorMotionConfig.motionText === 'cta_beacon'
                        ? 'wa-txt-beacon'
                        : editorMotionConfig.motionText === 'slide_mask' ||
                          editorMotionConfig.motionText === 'bottom_rise'
                        ? 'wa-txt-slide'
                        : 'wa-txt-stagger';
                    const titleBgHex = /^#[0-9a-fA-F]{6}$/.test(textStyle.titleBgColor)
                      ? textStyle.titleBgColor
                      : '#020617';
                    const titleBgRgba =
                      textStyle.titleBgOpacity > 0
                        ? `rgba(${parseInt(titleBgHex.slice(1, 3), 16)}, ${parseInt(titleBgHex.slice(3, 5), 16)}, ${parseInt(titleBgHex.slice(5, 7), 16)}, ${(textStyle.titleBgOpacity / 100).toFixed(2)})`
                        : undefined;

                    return (
                      <div className="w-full flex flex-col items-center gap-3">
                        <div className="flex flex-wrap items-center justify-center gap-1.5 text-[10px] font-bold text-slate-300">
                          <Move className="w-3 h-3 text-emerald-400" />
                          <span>Glissez la vidéo ou chaque texte directement sur l’écran pour positionner</span>
                        </div>

                        <div
                          ref={editorStageBoxRef}
                          className={`relative overflow-hidden rounded-2xl border border-white/15 select-none ${
                            editorRatio === '1:1'
                              ? 'aspect-square w-full max-w-[360px]'
                              : editorRatio === '16:9'
                              ? 'aspect-video w-full max-w-[500px]'
                              : 'aspect-[9/16] h-[390px] w-auto'
                          }`}
                          style={{
                            backgroundColor:
                              editorVideoTransform.fitMode === 'contain'
                                ? editorVideoTransform.backdropColor || '#090d16'
                                : '#050811',
                          }}
                          onContextMenu={(e) => e.preventDefault()}
                          onDragStart={(e) => e.preventDefault()}
                        >
                          {/* Auto-Blur Ambient Video Background when fitMode === 'auto_blur' */}
                          {editorVideoTransform.fitMode === 'auto_blur' && (
                            <video
                              ref={editorBgVideoRef}
                              src={editorObjectUrl}
                              muted
                              playsInline
                              controlsList="nodownload noplaybackrate"
                              disablePictureInPicture
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 w-full h-full object-cover blur-xl scale-115 brightness-50"
                              style={{ filter: `blur(20px) brightness(0.5) ${filterCss === 'none' ? '' : filterCss}` }}
                            />
                          )}

                          {/* Draggable, Scalable & Real Edge-Cropped Foreground Video */}
                          <div
                            role="presentation"
                            onPointerDown={startDragEditorLayer('video')}
                            onPointerMove={moveDragEditorLayer}
                            onPointerUp={endDragEditorLayer}
                            onPointerCancel={endDragEditorLayer}
                            style={{
                              width: `${Math.round(dispW)}px`,
                              height: `${Math.round(dispH)}px`,
                              left: '50%',
                              top: '50%',
                              transform: `translate3d(calc(-50% + ${vidOffX.toFixed(1)}px), calc(-50% + ${vidOffY.toFixed(1)}px), 0)`,
                              clipPath: `inset(${editorVideoTransform.cropTopPct}% ${editorVideoTransform.cropRightPct}% ${editorVideoTransform.cropBottomPct}% ${editorVideoTransform.cropLeftPct}%)`,
                            }}
                            className={`absolute touch-none ${
                              editorActiveDragLayer === 'video'
                                ? 'cursor-grabbing ring-2 ring-emerald-400'
                                : 'cursor-grab hover:ring-1 hover:ring-emerald-400/60'
                            }`}
                          >
                            <video
                              ref={editorVideoRef}
                              src={editorObjectUrl}
                              playsInline
                              controlsList="nodownload noplaybackrate"
                              disablePictureInPicture
                              onContextMenu={(e) => e.preventDefault()}
                              onTimeUpdate={(e) => {
                                const t = e.currentTarget.currentTime || 0;
                                setEditorPlayheadSec(t);
                                if (editorBgVideoRef.current && Math.abs(editorBgVideoRef.current.currentTime - t) > 0.25) {
                                  editorBgVideoRef.current.currentTime = t;
                                }
                              }}
                              onPlay={() => {
                                setEditorIsPlaying(true);
                                if (editorBgVideoRef.current) {
                                  editorBgVideoRef.current.playbackRate = editorSpeed;
                                  void editorBgVideoRef.current.play().catch(() => {});
                                }
                              }}
                              onPause={() => {
                                setEditorIsPlaying(false);
                                editorBgVideoRef.current?.pause();
                              }}
                              onSeeked={(e) => {
                                if (editorBgVideoRef.current) {
                                  editorBgVideoRef.current.currentTime = e.currentTarget.currentTime;
                                }
                              }}
                              onLoadedMetadata={(e) => {
                                e.currentTarget.playbackRate = editorSpeed;
                                if (editorBgVideoRef.current) {
                                  editorBgVideoRef.current.playbackRate = editorSpeed;
                                }
                              }}
                              style={{ filter: filterCss }}
                              className="w-full h-full object-fill pointer-events-none"
                            />
                          </div>

                          {/* Subtle Atmosphere Tint Indicator */}
                          {editorMotionConfig.atmosphere !== 'none' && (
                            <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-emerald-500/10 via-transparent to-cyan-400/10 mix-blend-screen" />
                          )}

                          {/* Draggable & Styled Commercial Overlay Preview */}
                          {!hideTextOverlay && (
                            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between p-3 bg-gradient-to-t from-black/60 via-transparent to-black/35">
                              {/* Header (Brand + Badge) */}
                              <div
                                role="presentation"
                                onPointerDown={startDragEditorLayer('header')}
                                onPointerMove={moveDragEditorLayer}
                                onPointerUp={endDragEditorLayer}
                                onPointerCancel={endDragEditorLayer}
                                style={editorLayerTransform('header')}
                                className={`pointer-events-auto touch-none flex items-start justify-between gap-2 rounded-lg ${
                                  editorActiveDragLayer === 'header'
                                    ? 'cursor-grabbing ring-1 ring-emerald-400'
                                    : 'cursor-grab hover:ring-1 hover:ring-dashed hover:ring-emerald-400/60'
                                }`}
                              >
                                {brandName ? (
                                  <span
                                    className="px-2 py-0.5 rounded bg-black/60 text-[10px] font-bold"
                                    style={{
                                      color: textStyle.brandColor || '#ffffff',
                                      fontFamily: edFontCss,
                                    }}
                                  >
                                    {brandName}
                                  </span>
                                ) : (
                                  <span />
                                )}
                                {badgeText && (
                                  <span
                                    className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${edAnimClass}`}
                                    style={{
                                      backgroundColor: textStyle.badgeBgColor || accentColor,
                                      color: textStyle.badgeTextColor || '#0f172a',
                                      fontFamily: edFontCss,
                                    }}
                                  >
                                    {badgeText}
                                  </span>
                                )}
                              </div>

                              <div className="space-y-1.5">
                                {/* Draggable Title + Subtitle */}
                                {(headline || subtitle) && (
                                  <div
                                    role="presentation"
                                    onPointerDown={startDragEditorLayer('title')}
                                    onPointerMove={moveDragEditorLayer}
                                    onPointerUp={endDragEditorLayer}
                                    onPointerCancel={endDragEditorLayer}
                                    style={{
                                      ...editorLayerTransform('title'),
                                      textAlign: textStyle.textAlign,
                                      backgroundColor: titleBgRgba,
                                    }}
                                    className={`pointer-events-auto touch-none rounded-lg px-2 py-1 ${edAnimClass} ${
                                      editorActiveDragLayer === 'title'
                                        ? 'cursor-grabbing ring-1 ring-emerald-400'
                                        : 'cursor-grab hover:ring-1 hover:ring-dashed hover:ring-emerald-400/60'
                                    }`}
                                  >
                                    {headline && (
                                      <div
                                        className="font-extrabold leading-tight"
                                        style={{
                                          fontFamily: edFontCss,
                                          fontSize: `${Math.round(13 * textStyle.titleSizeScale)}px`,
                                          textTransform: textStyle.uppercaseHeadline ? 'uppercase' : 'none',
                                          color: textStyle.headlineColor || '#ffffff',
                                          textShadow: edShadowCss,
                                        }}
                                      >
                                        {headline}
                                      </div>
                                    )}
                                    {subtitle && (
                                      <div
                                        className="text-[10px] font-medium mt-0.5 leading-snug"
                                        style={{
                                          fontFamily: edFontCss,
                                          color: textStyle.subtitleColor || '#e2e8f0',
                                          textShadow: edShadowCss,
                                        }}
                                      >
                                        {subtitle}
                                      </div>
                                    )}
                                  </div>
                                )}

                                {/* Bottom Row: Draggable Price & Draggable CTA (+QR) */}
                                <div className="flex items-center justify-between gap-2">
                                  {formattedCreativePrice ? (
                                    <span
                                      role="presentation"
                                      onPointerDown={startDragEditorLayer('price')}
                                      onPointerMove={moveDragEditorLayer}
                                      onPointerUp={endDragEditorLayer}
                                      onPointerCancel={endDragEditorLayer}
                                      style={{
                                        ...editorLayerTransform('price'),
                                        backgroundColor: textStyle.priceBgColor || accentColor,
                                        color: textStyle.priceTextColor || '#0f172a',
                                        fontFamily: edFontCss,
                                      }}
                                      className={`pointer-events-auto touch-none px-2 py-0.5 rounded text-[11px] font-black ${edAnimClass} ${
                                        editorActiveDragLayer === 'price'
                                          ? 'cursor-grabbing ring-1 ring-emerald-400'
                                          : 'cursor-grab hover:ring-1 hover:ring-dashed hover:ring-emerald-400/60'
                                      }`}
                                    >
                                      {formattedCreativePrice}
                                    </span>
                                  ) : (
                                    <span />
                                  )}
                                  {(ctaLabel || destinationUrl.trim()) && (
                                    <div
                                      role="presentation"
                                      onPointerDown={startDragEditorLayer('cta')}
                                      onPointerMove={moveDragEditorLayer}
                                      onPointerUp={endDragEditorLayer}
                                      onPointerCancel={endDragEditorLayer}
                                      style={editorLayerTransform('cta')}
                                      className={`pointer-events-auto touch-none flex items-center gap-1 rounded-lg ${edAnimClass} ${
                                        editorActiveDragLayer === 'cta'
                                          ? 'cursor-grabbing ring-1 ring-emerald-400'
                                          : 'cursor-grab hover:ring-1 hover:ring-dashed hover:ring-emerald-400/60'
                                      }`}
                                    >
                                      {ctaLabel && (
                                        <span
                                          className="px-2.5 py-1 rounded-lg text-[10px] font-extrabold shadow"
                                          style={{
                                            backgroundColor: textStyle.ctaBgColor || '#ffffff',
                                            color: textStyle.ctaTextColor || '#0f172a',
                                            fontFamily: edFontCss,
                                          }}
                                        >
                                          {ctaLabel}
                                        </span>
                                      )}
                                      {destinationUrl.trim() && (
                                        <span className="px-1.5 py-1 rounded bg-white text-slate-900 text-[8px] font-black">
                                          QR
                                        </span>
                                      )}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>
                          )}

                          {/* Permanent Anti-Leak Watermark Overlay */}
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center overflow-hidden">
                            <div className="-rotate-25 text-center opacity-35 select-none">
                              <div className="text-[11px] font-black tracking-[0.22em] text-white whitespace-nowrap">
                                WHATSADS STUDIO · APERÇU PROTÉGÉ
                              </div>
                              <div className="text-[9px] font-bold tracking-[0.18em] text-white/80 whitespace-nowrap mt-3">
                                EXPORT CAMPAGNE UNIQUEMENT
                              </div>
                            </div>
                          </div>
                        </div>

                        {/* Quick Zoom & Recentrer Bar right under monitor */}
                        <div className="flex flex-wrap items-center justify-center gap-2 text-[10px] text-slate-300">
                          <span className="font-mono text-emerald-400 font-bold">
                            {editorMeta.width}×{editorMeta.height} → {editorRatio} ({editorVideoTransform.fitMode === 'auto_blur' ? 'Auto Fond Flou' : editorVideoTransform.fitMode === 'contain' ? 'Entier' : 'Plein écran'})
                          </span>
                          {(editorVideoTransform.offsetX !== 0 ||
                            editorVideoTransform.offsetY !== 0 ||
                            editorVideoTransform.scale !== 1 ||
                            editorVideoTransform.cropTopPct > 0 ||
                            editorVideoTransform.cropBottomPct > 0 ||
                            editorVideoTransform.cropLeftPct > 0 ||
                            editorVideoTransform.cropRightPct > 0) && (
                            <button
                              type="button"
                              onClick={() => setEditorVideoTransform(DEFAULT_VIDEO_EDITOR_TRANSFORM)}
                              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold"
                            >
                              Reset vidéo
                            </button>
                          )}
                          {(layerPositions.headerOffsetX !== 0 ||
                            layerPositions.headerOffsetY !== 0 ||
                            layerPositions.titleOffsetX !== 0 ||
                            layerPositions.titleOffsetY !== 0 ||
                            layerPositions.priceOffsetX !== 0 ||
                            layerPositions.priceOffsetY !== 0 ||
                            layerPositions.ctaOffsetX !== 0 ||
                            layerPositions.ctaOffsetY !== 0) && (
                            <button
                              type="button"
                              onClick={() => setLayerPositions(DEFAULT_STUDIO_LAYER_POSITIONS)}
                              className="px-2 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold"
                            >
                              Recentrer textes
                            </button>
                          )}
                        </div>

                        {/* Transport & Scrubber */}
                        <div className="w-full max-w-md space-y-1.5 text-white">
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                const v = editorVideoRef.current;
                                if (!v) return;
                                v.playbackRate = editorSpeed;
                                if (v.paused) void v.play();
                                else v.pause();
                              }}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-xs font-bold flex items-center gap-1"
                            >
                              {editorIsPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                              {editorIsPlaying ? 'Pause' : 'Lire'}
                            </button>
                            <input
                              type="range"
                              min={0}
                              max={editorMeta.durationSec || 1}
                              step={0.05}
                              value={editorPlayheadSec}
                              onChange={(e) => {
                                const nextT = Number(e.target.value);
                                setEditorPlayheadSec(nextT);
                                if (editorVideoRef.current) editorVideoRef.current.currentTime = nextT;
                                if (editorBgVideoRef.current) editorBgVideoRef.current.currentTime = nextT;
                              }}
                              className="flex-1 accent-emerald-500"
                            />
                            <span className="text-[11px] font-mono text-slate-300 tabular-nums shrink-0">
                              {editorPlayheadSec.toFixed(1)}s / {editorMeta.durationSec.toFixed(1)}s
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })()
                ) : (
                  <div className="text-center max-w-xs space-y-2.5 text-slate-300 p-6">
                    <Scissors className="w-9 h-9 mx-auto text-emerald-400" />
                    <div className="text-xs font-extrabold text-white">Banc de Montage Vidéo Pro</div>
                    <p className="text-[11px] text-slate-400">
                      Importez votre vidéo à gauche (MP4, MOV, WebM jusqu’à 90 Mo) ou sélectionnez une vidéo de votre bibliothèque pour découper, ajuster les couleurs et mixer le son.
                    </p>
                  </div>
                )
              ) : (stageViewMode === 'live' || !activeAsset) &&
                ['prompt', 'product', 'mannequin', 'catalog', 'video'].includes(activeTab) ? (
                <LiveStudioStagePreview
                  mode={activeTab === 'catalog' ? 'catalog' : 'single'}
                  aspectRatio={aspectRatio}
                  backdropImage={activeCleanPlateOverride || allBackdropOptions.find((b) => b.id === backdropStyle)?.previewImg}
                  backdropLabel={allBackdropOptions.find((b) => b.id === backdropStyle)?.label}
                  shadowLayerDataUrl={customBackdrops.find((cb) => cb.id === backdropStyle)?.sceneMeta?.shadowLayerDataUrl}
                  hasAlphaBackdrop={
                    activeCleanPlateAlphaOverride ??
                    customBackdrops.find((cb) => cb.id === backdropStyle)?.sceneMeta?.hasAlphaBackdrop
                  }
                  onUpdateCleanPlate={(plate, opts) => {
                    setActiveCleanPlateOverride(plate);
                    if (opts?.hasAlphaBackdrop) {
                      setActiveCleanPlateAlphaOverride(true);
                    }
                    setHasPendingVisualChanges(true);
                  }}
                  colors={currentColorPalette}
                  brandName={brandName}
                  headline={headline}
                  subtitle={subtitle}
                  priceTag={formattedCreativePrice}
                  badgeText={badgeText}
                  ctaLabel={ctaLabel}
                  hideTextOverlay={hideTextOverlay}
                  textStyle={textStyle}
                  layerPositions={layerPositions}
                  onLayerPositionsChange={(next) => {
                    setLayerPositions(next);
                    setHasPendingVisualChanges(true);
                  }}
                  motionText={motionConfig.motionText}
                  decomposedLayers={customEditableLayers.length > 0 ? customEditableLayers : undefined}
                  onChangeDecomposedLayers={handleChangeDecomposedLayers}
                  advertiserLogoBase64={advertiserLogoBase64 || undefined}
                  onUploadAdvertiserLogo={(dataUrl) => {
                    pushUndoCheckpoint();
                    setAdvertiserLogoBase64(dataUrl);
                    setHasPendingVisualChanges(true);
                  }}
                  onExtractLogoDominantColor={(hex) => {
                    pushUndoCheckpoint();
                    applyColorPalettePatch({ accentColor: hex, ctaBgColor: hex });
                    setCustomEditableLayers((prev) =>
                      prev.map((l) =>
                        l.role === 'cta_button' ? { ...l, bgColor: hex } : l
                      )
                    );
                  }}
                  onTriggerProductUpload={() => productFileInputRef.current?.click()}
                  onSyncCampaignFieldsToLayers={handleSyncCampaignFieldsToLayers}
                  sceneColorSettings={sceneColorSettings}
                  onChangeSceneColorSettings={handleChangeSceneColorSettings}
                  canUndo={historyCounts.undo > 0}
                  canRedo={historyCounts.redo > 0}
                  onUndo={handleUndoScene}
                  onRedo={handleRedoScene}
                  onResetSceneEdits={handleResetSceneEdits}
                  productImageBase64={
                    activeTab === 'video' && selectedVideoSourceIsExistingAsset && reusableImageAsset
                      ? reusableImageAsset.thumbnailPreviewDataUrl || reusableImageAsset.previewUrl || undefined
                      : productImageBase64
                  }
                  productTransform={productTransform}
                  onProductTransformChange={(nextTransform) => {
                    pushUndoCheckpoint();
                    hasManualProductTransformRef.current = true;
                    setProductTransform(nextTransform);
                    setHasPendingVisualChanges(true);
                  }}
                  onResetProductTransform={() => {
                    pushUndoCheckpoint();
                    hasManualProductTransformRef.current = false;
                    const activeCustom = customBackdrops.find((cb) => cb.id === backdropStyle);
                    if (activeCustom) {
                      setProductTransform({
                        ...DEFAULT_STUDIO_PRODUCT_TRANSFORM,
                        scale: Math.max(0.4, Math.min(2.0, activeCustom.defaultScale || 1)),
                        offsetX: Math.max(-45, Math.min(45, Math.round(activeCustom.anchorX || 0))),
                        offsetY: Math.max(-45, Math.min(45, Math.round(activeCustom.anchorY || 0))),
                        rotationDeg: 0,
                      });
                    } else {
                      setProductTransform(DEFAULT_STUDIO_PRODUCT_TRANSFORM);
                    }
                    setHasPendingVisualChanges(true);
                  }}
                  catalogLayout={catalogLayout}
                  catalogItems={catalogItems.map((it) => ({
                    ...it,
                    priceLabel: formatStudioPriceLabel(it.priceLabel, creativePriceCurrency),
                  }))}
                  destinationUrl={destinationUrl}
                  isVideoTab={activeTab === 'video'}
                  videoMode={videoMode}
                  videoMotionPreset={videoMotionPreset}
                  videoDurationSec={videoMode === 'pure_ai' ? clampedWanDuration : videoDurationSec}
                  hasActiveAsset={Boolean(activeAsset)}
                  generateHdLabel={
                    activeTab === 'video'
                      ? `Générer la vidéo HD · ${formatCostPill(
                          totalVideoCreditsRequired,
                          !activeFeatureDisabled,
                          videoMode === 'pure_ai'
                            ? 'video_pure_ai'
                            : videoMode === 'storyboard'
                            ? 'video_storyboard'
                            : 'video_compose'
                        )}`
                      : `Générer l’aperçu HD · ${formatCostPill(
                          activeUsageRule?.effectiveCreditsCost,
                          !activeFeatureDisabled,
                          activeModeKey
                        )}`
                  }
                  generating={generating || composingVideo}
                  generatingLabel={generatingStageLabel || videoJobStage || null}
                  onGenerateHd={() => (activeTab === 'video' ? handleComposeVideo25D() : handleGenerate())}
                />
              ) : activeAsset ? (
                <ProtectedStudioCanvas
                  asset={activeAsset}
                  refreshKey={previewRefreshKey}
                />
              ) : (
                <div className="text-center max-w-xs space-y-2 text-slate-400 p-6">
                  <Wand2 className="w-8 h-8 mx-auto text-emerald-500" />
                  <div className="text-xs font-bold text-white">Prêt à créer votre visuel ou vidéo publicitaire</div>
                  <p className="text-[11px]">
                    Choisissez un mode à gauche (ou piochez dans les {templatesTotal}+ Templates Produits &amp; Services), puis cliquez sur « Générer ».
                  </p>
                </div>
              )}

              {(composingVideo || generating || editorRendering) && (
                <div className="absolute inset-0 z-40 bg-slate-950/75 backdrop-blur-xs flex items-center justify-center p-4">
                  <div className="w-full max-w-xs rounded-2xl bg-slate-900/95 border border-emerald-500/40 p-4 shadow-2xl space-y-3 text-white">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <RefreshCw className="w-4 h-4 text-emerald-400 animate-spin shrink-0" />
                        <span className="text-xs font-extrabold truncate">
                          {editorRendering
                            ? 'Montage Vidéo Pro en cours'
                            : composingVideo
                            ? 'Rendu vidéo en cours'
                            : 'Génération HD en cours'}
                        </span>
                      </div>
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/20 border border-emerald-400/30 text-[11px] font-mono font-bold text-emerald-300 tabular-nums shrink-0">
                        <Clock className="w-3 h-3" />
                        {String(Math.floor(generationElapsedSec / 60)).padStart(2, '0')}:
                        {String(generationElapsedSec % 60).padStart(2, '0')}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-300 leading-snug">
                      {editorRendering
                        ? 'Découpe multi-plans, étalonnage, mixage audio et protection filigrane...'
                        : composingVideo
                        ? videoJobStage || 'Encodage vidéo 2.5D & mixage audio...'
                        : generatingStageLabel || 'Composition studio haute définition...'}
                    </p>

                    <div className="space-y-1">
                      <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 transition-all duration-500"
                          style={{
                            width: composingVideo
                              ? `${Math.max(8, Math.min(100, videoJobProgress))}%`
                              : `${Math.min(92, 18 + generationElapsedSec * 9)}%`,
                          }}
                        />
                      </div>
                      <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 tabular-nums">
                        <span>Traitement serveur sécurisé</span>
                        <span>
                          {composingVideo
                            ? `${Math.max(8, Math.min(100, videoJobProgress))}%`
                            : `${Math.min(92, 18 + generationElapsedSec * 9)}%`}
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {activeAsset && activeAsset.assetKind === 'audio' && (
              <div className="rounded-xl bg-indigo-50 border border-indigo-200 px-3.5 py-2.5 text-[11px] text-indigo-950 flex items-center gap-2">
                <Music2 className="w-4 h-4 text-indigo-700 shrink-0" />
                <span>
                  <strong>Son non téléchargeable seul :</strong> cette piste peut être écoutée ici et mixée dans une vidéo publicitaire (vidéo + son), jamais téléchargée séparément.
                </span>
              </div>
            )}

            {activeAsset && activeAsset.assetKind !== 'audio' && activeAsset.downloadStatus?.canDownloadOnce && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-emerald-50/80 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 px-3.5 py-2.5">
                <span className="text-[11px] text-emerald-900 dark:text-emerald-200">
                  Campagne validée &amp; publiée ({activeAsset.downloadStatus.publishedPostsCount} diffusion(s)) : téléchargement HD sans filigrane autorisé <strong>1 seule fois</strong>.
                </span>
                <button
                  type="button"
                  disabled={downloadingAssetId === activeAsset.id}
                  onClick={() => handleRequestOneTimeDownload(activeAsset)}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold flex items-center gap-1.5 shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  {downloadingAssetId === activeAsset.id ? 'Téléchargement...' : 'Télécharger HD (1 seule fois)'}
                </button>
              </div>
            )}

            {activeAsset && activeAsset.assetKind !== 'audio' && activeAsset.downloadStatus?.downloadConsumed && (
              <div className="rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-3.5 py-2.5 text-[11px] text-slate-700 dark:text-slate-300 flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Téléchargement unique déjà effectué (1/1). Ce média reste associé à votre campagne publiée.
                </span>
              </div>
            )}

            {activeAsset &&
              activeAsset.assetKind !== 'audio' &&
              !activeAsset.downloadStatus?.canDownloadOnce &&
              !activeAsset.downloadStatus?.downloadConsumed && (
                <div className="rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-[11px] text-amber-900 flex items-center gap-2">
                  <Lock className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>
                    {activeAsset.downloadStatus?.lockReason ||
                      'Filigrane actif : payez et lancez votre campagne, puis attendez la validation et publication par au moins un éditeur pour débloquer le téléchargement unique (1x).'}
                  </span>
                </div>
              )}

            {/* Audio Pairing & 9:16 MP4 Status Video Composer */}
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-3.5 space-y-3 bg-slate-50/70 dark:bg-slate-800/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <Volume2 className="w-4 h-4 text-emerald-600" />
                  Fond musical ({currentChannelMeta.badge})
                </div>
                <div className="flex items-center gap-1.5">
                  <div className="flex rounded-lg bg-slate-200/80 dark:bg-slate-900 p-0.5 text-[10px] font-bold">
                    {[
                      { id: 'all', label: 'Tout' },
                      { id: 'musique', label: 'Musique' },
                      { id: 'instru', label: 'Instru' },
                    ].map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          const tt = opt.id as 'all' | 'musique' | 'instru';
                          setRightAudioTypeFilter(tt);
                          setAudioTrackTypeFilter(tt);
                          loadAudioLibraryPage({ trackType: tt, page: 1 });
                        }}
                        className={`px-2 py-0.5 rounded-md transition-colors ${
                          rightAudioTypeFilter === opt.id
                            ? 'bg-white dark:bg-slate-800 text-emerald-700 shadow-2xs'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  {selectedTrack && (
                    <button
                      type="button"
                      onClick={() => togglePlayTrack(selectedTrack)}
                      className="px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[11px] font-semibold flex items-center gap-1"
                    >
                      {playingTrackId === selectedTrack.id ? (
                        <>
                          <Pause className="w-3 h-3" /> Pause
                        </>
                      ) : (
                        <>
                          <Play className="w-3 h-3" /> Écouter ({selectedTrack.durationSec}s)
                        </>
                      )}
                    </button>
                  )}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                  Piste audio pour la vidéo
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('audio')}
                  className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
                >
                  <Music2 className="w-3 h-3" />
                  Catalogue complet ({audioCatalogTotal || '646'}+ pistes)
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-center">
                <select
                  value={selectedAudioTrackId}
                  onChange={(e) => {
                    const nextId = e.target.value;
                    setSelectedAudioTrackId(nextId);
                    const found = allAudioChoices.find((t) => t.id === nextId) || null;
                    setCachedSelectedTrack(found);
                    setHasPendingVisualChanges(true);
                  }}
                  className="h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs font-semibold"
                >
                  <option value="">Aucune musique (visuel seul)</option>
                  {allAudioChoices
                    .filter(
                      (tr) =>
                        tr.id === selectedAudioTrackId ||
                        rightAudioTypeFilter === 'all' ||
                        (tr.trackType || 'musique') === rightAudioTypeFilter
                    )
                    .map((tr) => (
                      <option key={tr.id} value={tr.id}>
                        [{(tr.trackType || 'musique') === 'musique' ? 'Musique' : 'Instru'}] {tr.title} · {tr.durationSec}s
                      </option>
                    ))}
                </select>

                {reusableImageAsset && selectedAudioTrackId && (
                  <button
                    type="button"
                    disabled={composingVideo}
                    onClick={() => {
                      if (activeTab === 'video') {
                        void handleComposeVideo25D({ fromActiveImage: true });
                      } else {
                        setAnimateModalMode(videoMode === 'storyboard' ? 'storyboard' : '25d');
                        setAnimateModalAspectRatio(reusableImageAsset.aspectRatio || aspectRatio);
                        setShowAnimate25dModal(true);
                      }
                    }}
                    className="h-11 px-3 rounded-xl border border-emerald-600 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 text-xs font-bold flex items-center justify-center gap-1.5"
                  >
                    <Film className="w-4 h-4" />
                    {composingVideo
                      ? `Montage ${Math.max(8, videoJobProgress)}% · ${String(Math.floor(generationElapsedSec / 60)).padStart(2, '0')}:${String(generationElapsedSec % 60).padStart(2, '0')}`
                      : activeAsset?.assetKind === 'video'
                      ? 'Ré-animer en Vidéo 2.5D HD'
                      : 'Animer en Vidéo 2.5D HD'}
                  </button>
                )}
              </div>

              {composingVideo && (
                <div className="rounded-xl border border-emerald-300 dark:border-emerald-700 bg-emerald-50/90 dark:bg-emerald-950/50 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-emerald-950 dark:text-emerald-100">
                    <span className="truncate">{videoJobStage || 'Rendu vidéo en cours...'}</span>
                    <span className="font-mono tabular-nums shrink-0 flex items-center gap-2">
                      <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-900/10 dark:bg-white/10">
                        <Clock className="w-3 h-3" />
                        {String(Math.floor(generationElapsedSec / 60)).padStart(2, '0')}:
                        {String(generationElapsedSec % 60).padStart(2, '0')}
                      </span>
                      <span>{Math.max(8, videoJobProgress)}%</span>
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-emerald-200 dark:bg-emerald-900 overflow-hidden">
                    <div
                      className="h-full bg-emerald-600 transition-all duration-500"
                      style={{ width: `${Math.max(8, Math.min(100, videoJobProgress))}%` }}
                    />
                  </div>
                </div>
              )}

              {voiceoverTracks.length > 0 && (
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Mic className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                  <select
                    value={selectedVoiceoverId}
                    onChange={(e) => setSelectedVoiceoverId(e.target.value)}
                    className="flex-1 min-w-[160px] h-9 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-semibold"
                  >
                    <option value="">Sans voix off</option>
                    {voiceoverTracks.map((vo) => (
                      <option key={vo.id} value={vo.id}>
                        [Voix Off] {vo.title} · {vo.durationSec}s
                      </option>
                    ))}
                  </select>
                  {selectedVoiceoverTrack && (
                    <button
                      type="button"
                      onClick={() => togglePlayTrack(selectedVoiceoverTrack)}
                      className="px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-[10px] font-bold flex items-center gap-1"
                    >
                      {playingTrackId === selectedVoiceoverTrack.id ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                      Écouter voix
                    </button>
                  )}
                </div>
              )}

              {activeAsset?.assetKind === 'video' && !activeAsset.storagePurged && (
                <button
                  type="button"
                  disabled={remixingVideo || composingVideo}
                  onClick={handleRemixActiveVideo}
                  className="w-full py-2 px-3 rounded-xl bg-white dark:bg-slate-900 border border-emerald-500/60 hover:bg-emerald-50 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${remixingVideo ? 'animate-spin' : ''}`} />
                  {remixingVideo
                    ? 'Remix en cours...'
                    : 'Appliquer ce son / cette voix off à la vidéo active (0 cr.)'}
                </button>
              )}

              {activeAsset?.assetKind === 'image' && selectedAudioTrackId && (
                <label className="flex items-center gap-2 text-[11px] text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={composeVideoOnValidate}
                    onChange={(e) => setComposeVideoOnValidate(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600"
                  />
                  <Video className="w-3.5 h-3.5 text-emerald-600" />
                  Convertir automatiquement en vidéo ({currentChannelMeta.badge}) avec cette musique lors de la validation
                </label>
              )}
              {selectedUserAudioLockedAsset && (
                <div className="rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 px-3 py-2 text-[11px] text-amber-900 dark:text-amber-200 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    La piste « <strong>{selectedUserAudioLockedAsset.title}</strong> » doit être débloquée avant d’être mixée dans une vidéo.
                  </span>
                  <button
                    type="button"
                    disabled={unlockingAudioAssetId === selectedUserAudioLockedAsset.id}
                    onClick={() => void handleUnlockLockedAudioAsset(selectedUserAudioLockedAsset)}
                    className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-[10px] font-bold shrink-0"
                  >
                    {unlockingAudioAssetId === selectedUserAudioLockedAsset.id
                      ? 'Déblocage...'
                      : `Débloquer l'audio (${isAdminUser ? 'Admin' : `${selectedUserAudioLockedAsset.unlockCostCredits} cr.`})`}
                  </button>
                </div>
              )}
            </div>

            {/* Contextual Error / Success Feedback right beside Generate & Validate */}
            {errorMsg && (
              <div className="bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200 rounded-xl px-3.5 py-2.5 text-xs flex items-center justify-between gap-2">
                <span className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 dark:text-rose-400" />
                  <span>{errorMsg}</span>
                </span>
                <button type="button" onClick={() => setErrorMsg(null)} className="p-1 shrink-0" aria-label="Fermer">
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            {/* Desktop Validation Bar */}
            <div className="hidden lg:flex items-center justify-between gap-3 pt-1">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                {activeAsset
                  ? 'Aperçu HD généré · Validez pour l’injecter dans votre brouillon et lancer la campagne.'
                  : 'Étape 1 requise : cliquez sur « Générer l’aperçu » (ou « Générer l’aperçu HD ») pour créer le visuel avant de valider.'}
              </div>
              <button
                type="button"
                disabled={!activeAsset || validating}
                onClick={handleValidateAndUseInCampaign}
                title={
                  !activeAsset
                    ? 'Cliquez d’abord sur « Générer l’aperçu » pour créer votre création HD'
                    : undefined
                }
                className="px-5 py-3 min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-2 shrink-0"
              >
                <CheckCircle2 className="w-4 h-4" />
                {validating
                  ? 'Validation...'
                  : 'Valider dans mon brouillon & Payer / Lancer'}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile Sticky Primary CTA Bar */}
      <div className="lg:hidden fixed bottom-16 left-0 right-0 z-30 px-3 py-2.5 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setShowPurchaseModal(true)}
          className="px-3 min-h-[46px] rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0"
        >
          {isAdminUser ? 'Admin' : `${combinedTotalCredits} cr.`}
        </button>
        {activeTab === 'video_editor' && activeAsset?.mode !== 'video_editor' ? (
          <button
            type="button"
            disabled={editorRendering || videoEditorDisabled || (!editorSourceId && !editorSourceAssetId && !editorVaultId)}
            onClick={handleRenderVideoEditor}
            className="flex-1 min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
          >
            <Scissors className="w-4 h-4" />
            {editorRendering ? 'Montage...' : '1. Monter & Sécuriser Vidéo'}
          </button>
        ) : !activeAsset && ['prompt', 'product', 'mannequin', 'catalog', 'video'].includes(activeTab) ? (
          <button
            type="button"
            disabled={generating || composingVideo || activeFeatureDisabled}
            onClick={() => (activeTab === 'video' ? handleComposeVideo25D() : handleGenerate())}
            className="flex-1 min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
          >
            <Sparkles className="w-4 h-4" />
            {generating || composingVideo
              ? 'Génération HD...'
              : activeTab === 'video'
              ? `1. Générer la vidéo · ${formatCostPill(
                  totalVideoCreditsRequired,
                  !activeFeatureDisabled,
                  videoMode === 'pure_ai'
                    ? 'video_pure_ai'
                    : videoMode === 'storyboard'
                    ? 'video_storyboard'
                    : 'video_compose'
                )}`
              : `1. Générer l’aperçu · ${formatCostPill(activeUsageRule?.effectiveCreditsCost, !activeFeatureDisabled, activeModeKey)}`}
          </button>
        ) : (
          <button
            type="button"
            disabled={!activeAsset || validating}
            onClick={handleValidateAndUseInCampaign}
            className="flex-1 min-h-[46px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            {validating ? 'Validation...' : 'Valider brouillon & Lancer'}
          </button>
        )}
      </div>

      {/* Credit Packs & Monthly Plans Modal + Direct Inline Gateway Top-Up */}
      <StudioPurchaseModal
        isOpen={showPurchaseModal}
        onClose={() => setShowPurchaseModal(false)}
        walletStatus={walletStatus}
        preferredCurrency={preferredCurrency}
        buyingCode={buyingCode}
        onPurchase={handlePurchase}
        onToggleAutoRenew={handleToggleAutoRenew}
        togglingAutoRenew={togglingAutoRenew}
        onOpenInlineDeposit={(suggestedMinor, pendingItem) => {
          setPendingAutoPurchase(pendingItem || null);
          setInlineDepositAmountMinor(suggestedMinor);
          setInlineDepositOpen(true);
        }}
        onNavigateToWallet={onNavigateToWallet}
      />

      <GlobalPaymentModal
        isOpen={inlineDepositOpen}
        onClose={() => {
          setInlineDepositOpen(false);
          setPendingAutoPurchase(null);
        }}
        initialAmountMinor={inlineDepositAmountMinor}
        currency={preferredCurrency}
        countryCode={
          preferredCurrency === 'EUR'
            ? 'FR'
            : preferredCurrency === 'USD'
            ? 'US'
            : preferredCurrency === 'CAD'
            ? 'CA'
            : preferredCurrency === 'GNF'
            ? 'GN'
            : preferredCurrency === 'NGN'
            ? 'NG'
            : preferredCurrency === 'XAF'
            ? 'CM'
            : 'BJ'
        }
        walletAvailableMinor={walletStatus?.advertiserCashWallet?.availableMinor || 0}
        onSuccess={() => {
          setInlineDepositOpen(false);
          const nextAuto = pendingAutoPurchase;
          setPendingAutoPurchase(null);
          if (nextAuto) {
            setSuccessMsg('Portefeuille crédité ! Finalisation automatique de votre achat Studio Créa...');
            void handlePurchase(nextAuto.purchaseType, nextAuto.code);
          } else {
            setSuccessMsg('Portefeuille crédité ! Vous pouvez maintenant acheter vos crédits ou activer votre formule Studio Créa.');
            void loadStudioState();
          }
        }}
      />

      {/* Paid AI Prompt Rewrite Confirmation Modal */}
      {pendingAiRewriteConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Réécrire ce prompt avec l’IA avancée ?
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Tarif défini par l’administrateur : <strong>{aiRewriteCost} crédit{aiRewriteCost > 1 ? 's' : ''}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingAiRewriteConfirm(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 p-3 text-xs text-slate-700 dark:text-slate-200 space-y-1.5">
              <p>
                L’option <strong>Coach Prompt IA (Gemini)</strong> prélèvera{' '}
                <strong>{aiRewriteCost} crédit{aiRewriteCost > 1 ? 's' : ''}</strong> de votre compte (solde actuel :{' '}
                <strong className="font-mono">{combinedTotalCredits} cr.</strong>) uniquement si la génération réussit (0 cr. en cas d’échec ou si déjà en cache).
              </p>
              <p className="text-[11px] text-slate-500">
                Vous pouvez aussi utiliser notre <strong>Optimiseur Interne WhatsAds</strong>.
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setPendingAiRewriteConfirm(false);
                  void executePromptRewrite('internal');
                }}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 flex items-center gap-1.5"
              >
                <Wand2 className="w-3.5 h-3.5 text-emerald-600" />
                Utiliser l’optimiseur interne
              </button>
              <button
                type="button"
                onClick={() => {
                  setPendingAiRewriteConfirm(false);
                  void executePromptRewrite('ai');
                }}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Confirmer IA ({aiRewriteCost} cr.)
              </button>
            </div>
          </div>
        </div>
      )}
      {/* One-Time Post-Publication Download Confirmation Modal */}
      {pendingOneTimeDownloadAsset && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Download className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Téléchargement unique (1 seule fois)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {pendingOneTimeDownloadAsset.assetKind === 'video'
                      ? 'Vidéo HD mixée avec son'
                      : 'Image HD sans filigrane'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingOneTimeDownloadAsset(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3 text-xs text-amber-950 space-y-1.5">
              <p>
                Vous êtes sur le point de télécharger le fichier original haute définition de «{' '}
                <strong>{pendingOneTimeDownloadAsset.title}</strong> ».
              </p>
              <p className="font-bold">
                Attention : ce média ne peut être téléchargé qu’une seule fois par campagne publiée. Assurez-vous d’avoir assez d’espace sur votre appareil avant de confirmer.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={downloadingAssetId === pendingOneTimeDownloadAsset.id}
                onClick={() => setPendingOneTimeDownloadAsset(null)}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={downloadingAssetId === pendingOneTimeDownloadAsset.id}
                onClick={() => void executeOneTimeDownload(pendingOneTimeDownloadAsset)}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                {downloadingAssetId === pendingOneTimeDownloadAsset.id
                  ? 'Téléchargement...'
                  : 'Confirmer le téléchargement (1/1)'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de configuration Animation 2.5D / Storyboard (depuis n’importe quel onglet) */}
      {showAnimate25dModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowAnimate25dModal(false);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Film className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h4 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                    Configurer l’animation Vidéo 2.5D HD
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    Choisissez le mouvement caméra, la fluidité et le rythme avant génération
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowAnimate25dModal(false)}
                className="w-9 h-9 rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center shrink-0"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 overflow-y-auto">
              {/* Type d'animation */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Style d’animation
                </label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: '25d' as const, title: 'Animation 2.5D HD', desc: 'Effet profondeur + caméra fluide' },
                    { id: 'storyboard' as const, title: 'Storyboard 3 angles', desc: '3 plans dynamiques enchaînés' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setAnimateModalMode(opt.id)}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        animateModalMode === opt.id
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">{opt.title}</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">{opt.desc}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Mouvement Caméra */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Mouvement de caméra &amp; cadrage
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {MOTION_PRESET_OPTIONS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setVideoMotionPreset(m.id);
                        setHasPendingVisualChanges(true);
                      }}
                      className={`p-2.5 rounded-xl border text-left transition-colors ${
                        videoMotionPreset === m.id
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40'
                          : 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800'
                      }`}
                    >
                      <div className="text-[11px] font-extrabold text-slate-900 dark:text-white">{m.label}</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">{m.hint}</div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Motion Studio Pro — Hollywood 0 FCFA Recipes & 5-Axis Mix */}
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                    Recettes Cinéma &amp; Effets Spéciaux (0 FCFA)
                  </span>
                </div>
                <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                  {HOLLYWOOD_MOTION_RECIPES.map((rec) => (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() => {
                        setMotionConfig({ ...rec.config });
                        setVideoMotionPreset(rec.motionPreset as StudioMotionPreset);
                        setVideoTransitionStyle(rec.transitionStyle as StudioTransitionStyle);
                        setHasPendingVisualChanges(true);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg border text-left shrink-0 ${
                        motionConfig.recipeId === rec.id
                          ? 'border-emerald-600 bg-white dark:bg-slate-900 shadow-2xs'
                          : 'border-emerald-200/80 dark:border-emerald-800 bg-white/70 dark:bg-slate-900/60'
                      }`}
                    >
                      <div className="text-[8px] font-black uppercase text-emerald-700 dark:text-emerald-400">{rec.badge}</div>
                      <div className="text-[10px] font-bold text-slate-900 dark:text-white whitespace-nowrap">{rec.label}</div>
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <select
                    aria-label="Entrée Produit IN"
                    value={motionConfig.motionIn}
                    onChange={(e) => setMotionConfig((prev) => ({ ...prev, recipeId: undefined, motionIn: e.target.value as MotionInEffectId }))}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold"
                  >
                    {MOTION_IN_EFFECTS.map((m) => (
                      <option key={m.id} value={m.id}>IN · {m.label}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Atmosphère et matière"
                    value={motionConfig.atmosphere}
                    onChange={(e) => setMotionConfig((prev) => ({ ...prev, recipeId: undefined, atmosphere: e.target.value as MotionAtmosphereEffectId }))}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold"
                  >
                    {MOTION_ATMOSPHERE_EFFECTS.map((m) => (
                      <option key={m.id} value={m.id}>Matière · {m.label}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Boucle Continue"
                    value={motionConfig.motionLoop}
                    onChange={(e) => setMotionConfig((prev) => ({ ...prev, recipeId: undefined, motionLoop: e.target.value as MotionLoopEffectId }))}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold"
                  >
                    {MOTION_LOOP_EFFECTS.map((m) => (
                      <option key={m.id} value={m.id}>Loop · {m.label}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Animation Textes et Prix"
                    value={motionConfig.motionText}
                    onChange={(e) => setMotionConfig((prev) => ({ ...prev, recipeId: undefined, motionText: e.target.value as MotionTextEffectId }))}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold"
                  >
                    {MOTION_TEXT_EFFECTS.map((m) => (
                      <option key={m.id} value={m.id}>Texte · {m.label}</option>
                    ))}
                  </select>
                  <select
                    aria-label="Sortie OUT"
                    value={motionConfig.motionOut}
                    onChange={(e) => setMotionConfig((prev) => ({ ...prev, recipeId: undefined, motionOut: e.target.value as MotionOutEffectId }))}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 text-[11px] font-semibold sm:col-span-2"
                  >
                    {MOTION_OUT_EFFECTS.map((m) => (
                      <option key={m.id} value={m.id}>OUT · {m.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Fluidité / Transition, Durée & Format */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Fluidité / Transition
                  </label>
                  <select
                    value={videoTransitionStyle}
                    onChange={(e) => {
                      setVideoTransitionStyle(e.target.value as StudioTransitionStyle);
                      setHasPendingVisualChanges(true);
                    }}
                    className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold"
                  >
                    {TRANSITION_STYLE_OPTIONS.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Durée
                  </label>
                  <select
                    value={videoDurationSec < 8 ? 12 : videoDurationSec}
                    onChange={(e) => {
                      setVideoDurationSec(Number(e.target.value));
                      setHasPendingVisualChanges(true);
                    }}
                    className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-mono font-bold"
                  >
                    <option value={8}>8 secondes</option>
                    <option value={12}>12 secondes</option>
                    <option value={15}>15 secondes</option>
                    <option value={20}>20 secondes</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-300 mb-1">
                    Format vidéo
                  </label>
                  <select
                    value={animateModalAspectRatio}
                    onChange={(e) => setAnimateModalAspectRatio(e.target.value as StudioAspectRatio)}
                    className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 text-xs font-semibold"
                  >
                    <option value="9:16">9:16 Statut / Reels</option>
                    <option value="1:1">1:1 Carré</option>
                    <option value="16:9">16:9 Paysage</option>
                  </select>
                </div>
              </div>

              {/* Voix Off + Musique */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                    <Music2 className="w-3.5 h-3.5 text-emerald-600" />
                    Musique sélectionnée
                  </span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-300 truncate max-w-[220px]">
                    {selectedTrack?.title || 'Aucune piste'}
                  </span>
                </div>
                <div>
                  <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                    Voix Off (optionnel)
                  </label>
                  <select
                    value={selectedVoiceoverId}
                    onChange={(e) => setSelectedVoiceoverId(e.target.value)}
                    className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 text-xs font-semibold"
                  >
                    <option value="">Aucune voix off (musique seule)</option>
                    {voiceoverTracks.map((vo) => (
                      <option key={vo.id} value={vo.id}>
                        [Voix Off] {vo.title} · {vo.durationSec}s
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2 bg-slate-50/60 dark:bg-slate-900">
              <button
                type="button"
                onClick={() => setShowAnimate25dModal(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={composingVideo}
                onClick={() => {
                  setVideoMode(animateModalMode);
                  setShowAnimate25dModal(false);
                  void handleComposeVideo25D({
                    fromActiveImage: true,
                    videoModeOverride: animateModalMode,
                    aspectRatioOverride: animateModalAspectRatio,
                  });
                }}
                className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm"
              >
                <Film className="w-3.5 h-3.5" />
                Lancer l’animation Vidéo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Integrated Mobile-First Photo Editor (Crop, Cutout, Sharpen, Blur, Color & Styles) */}
      <StudioPhotoEditorModal
        isOpen={Boolean(photoEditorTarget)}
        initialImageBase64={
          photoEditorTarget?.kind === 'catalog'
            ? catalogItems[photoEditorTarget.index]?.imageBase64 || ''
            : productImageBase64
        }
        title={
          photoEditorTarget?.kind === 'catalog'
            ? `Retoucher : ${catalogItems[photoEditorTarget.index]?.title || 'Article'}`
            : 'Retoucher & Détourer la photo produit'
        }
        stagePreviewBgUrl={allBackdropOptions.find((b) => b.id === backdropStyle)?.previewImg}
        stagePreviewColor={currentColorPalette.primaryColor}
        campaignId={activeCampaignId}
        draftId={activeDraftId}
        cutoutCreditsCost={isAdminUser ? 0 : cutoutCreditsCost}
        cutoutEnabled={isAdminUser || cutoutEnabled}
        onCreditsChanged={() => {
          void loadStudioState();
        }}
        onInsufficientCredits={() => setShowPurchaseModal(true)}
        onClose={() => setPhotoEditorTarget(null)}
        onApply={(editedBase64) => {
          if (photoEditorTarget?.kind === 'catalog') {
            const idx = photoEditorTarget.index;
            setCatalogItems((prev) =>
              prev.map((it, i) => (i === idx ? { ...it, imageBase64: editedBase64 } : it))
            );
          } else {
            setProductImageBase64(editedBase64);
          }
          setHasPendingVisualChanges(true);
          setStageViewMode('live');
          setPhotoEditorTarget(null);
          setSuccessMsg('Retouches photo appliquées avec succès !');
        }}
      />
    </div>
  );
}
