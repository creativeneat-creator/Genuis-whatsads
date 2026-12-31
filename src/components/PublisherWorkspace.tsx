import { Suspense, lazy, useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Award,
  Bell,
  Bot,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Globe,
  Home,
  LogOut,
  Megaphone,
  MessageCircle,
  Plus,
  QrCode,
  Radio,
  Share2,
  ShieldCheck,
  Sparkles,
  User,
  Wallet,
  X,
  Lightbulb,
  Upload,
  RefreshCw,
  Users,
  MoreHorizontal,
  CreditCard,
  Edit3,
  Crown,
  AlertCircle,
  BookOpen,
  Eye,
  Trophy,
  Zap,
  Store,
  Calendar,
  Lock,
  Printer,
} from 'lucide-react';
import { ApiError, apiRequest } from '../lib/api.ts';
import { formatDateTime, formatMoney } from '../lib/formatters.ts';
import { uploadMediaFile } from '../lib/mediaUpload.ts';
import { escapeHtml, exportHtmlToPdf } from '../lib/pdfExport.ts';
import { downloadTikTokStickerPng } from '../lib/tiktokStickerGenerator.ts';
import { PublisherLocalAffiliatePanel } from './PublisherLocalAffiliatePanel.tsx';
import type { AppLanguage } from '../lib/i18n.ts';
import type {
  ChannelStatusSummary,
  ChannelType,
  CreativeData,
  InfluencerEvidence,
  InfluencerStatus,
  PayoutMethodType,
  PayoutPreference,
  PublisherEligibilityResult,
  PublisherTierConfig,
  PublisherTierKey,
  VerificationBadgeProgress,
  YouTubeProtectionRulesConfig,
} from '../types/whatsads.ts';
import type { AuthSessionUser } from './AuthPortal.tsx';
import { PublisherTierBadge } from './PublisherMarketplaceCard.tsx';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import { BrandLogo } from './BrandLogo.tsx';
import { ConfirmModal, type ConfirmModalState } from './ConfirmModal.tsx';
import { TipInPushBanner, TipsPanel } from './TipsPanel.tsx';
import { AppDownloadLinksBar } from './AppDownloadLinksBar.tsx';
import { PublisherOnboardingModal, type PublisherCriteriaDraft } from './PublisherOnboardingModal.tsx';
import { LocalContactPrefixAnalyzer, WhatsAppCalibrationCard } from './AudienceCalibrationWidgets.tsx';
import { WorldTrafficMap, type WorldTrafficEvent } from './WorldTrafficMap.tsx';
import { PublisherContactsPanel } from './PublisherContactsPanel.tsx';
import { BillingModelsGuidePage } from './BillingModelsGuidePage.tsx';
import { RoleGuidePanel } from './RoleGuidePanel.tsx';
import { WorthPublisherPanel } from './WorthPublisherPanel.tsx';
import { TikTokConnectPanel } from './TikTokConnectPanel.tsx';
import { InstagramConnectPanel } from './InstagramConnectPanel.tsx';
import { YouTubeConnectPanel } from './YouTubeConnectPanel.tsx';
import { CommunityWorkspacePanel } from './CommunityWorkspacePanel.tsx';
import { LocalStoreQrKitModal } from './LocalStoreQrKitModal.tsx';
import { CampaignAcceptanceModal, type CollectiveGoalModalInfo } from './CampaignAcceptanceModal.tsx';
import { PublisherFinancialView } from './PublisherFinancialView.tsx';
import { PhoneCertificationModal } from './PhoneCertificationModal.tsx';
import {
  FinancialSecurityModal,
  type FinancialAuthPayload,
  type FinancialSecurityMethods,
} from './FinancialSecurityModal.tsx';
import { SmartFilterBar, matchesSmartQuery } from './SmartFilterBar.tsx';
import { NotificationCenter, type AppNotificationItem } from './NotificationCenter.tsx';
import { OfflineIndicator } from './OfflineIndicator.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import {
  AD_FORMAT_CATALOG,
  AGE_BRACKET_CATALOG,
  AVAILABILITY_HOURS_CATALOG,
  CONTENT_CATEGORY_CATALOG,
  OTHER_COUNTRIES,
  PRIORITY_COUNTRIES,
  EDUCATION_LEVEL_CATALOG,
  INTEREST_CATALOG,
  LANGUAGE_CATALOG,
  PROFESSION_CATALOG,
  REFUSED_CATEGORY_CATALOG,
  getDefaultPrefixForCountry,
} from '../lib/targetingCatalog.ts';

type PublisherAppTab = 'home' | 'traffic_map' | 'campaigns' | 'guide' | 'contacts' | 'channels' | 'web_monetization' | 'wallet' | 'community' | 'tips' | 'billing_guide' | 'profile';

const LazyWebAdsPublisherPanel = lazy(() =>
  import('./WebAdsPublisherPanel.tsx').then((m) => ({ default: m.WebAdsPublisherPanel }))
);
type CampaignFilter = 'all' | 'proposed' | 'active' | 'done';

interface PublisherWorkspaceProps {
  user: AuthSessionUser;
  language: AppLanguage;
  isAutoLanguage: boolean;
  onLanguageChange: (lang: AppLanguage, autoMode?: boolean) => void;
  notifications: AppNotificationItem[];
  onMarkNotificationRead: (id: string) => void;
  onMarkAllNotificationsRead?: () => void;
  onRefreshNotifications?: () => void;
  onLogout: () => void;
  onReturnToHome?: () => void;
  onUserUpdated: (updater: (prev: AuthSessionUser | null) => AuthSessionUser | null) => void;
  liveTrackingEvent?: WorldTrafficEvent | null;
  onOpenAdvisor?: () => void;
  advisorUnread?: boolean;
  requestedTab?: PublisherAppTab;
  requestedTabNonce?: number;
}

interface PublisherMeResponse {
  profile: {
    id: string;
    public_name: string;
    avatar_url?: string | null;
    bio: string | null;
    country_code: string;
    region?: string | null;
    city: string | null;
    district: string | null;
    contactCountryPrefixes: string[];
    audienceCountryWeights?: Record<string, number>;
    effectiveCountryWeights?: Record<string, number>;
    realityMode?: string;
    measuredGeo?: Record<string, { count: number; pct: number }>;
    measuredHours?: Record<string, number>;
    calibrationUrl?: string;
    calibrationQrDataUrl?: string;
    calibrationClicks?: number;
    calibratedAt?: string | null;
    languages: string[];
    categories: string[];
    interests: string[];
    ageBrackets: string[];
    educationLevels: string[];
    professions: string[];
    acceptedFormats: string[];
    refusedCategories: string[];
    availability_slots_per_day: number;
    availability_hours?: string;
    declared_audience_size: number;
    audience_source: string;
    base_rate_cpc_minor: number;
    currency: string;
    verification_status?: string;
    is_premium: number;
    onboardingCompleted?: boolean;
    publisherTier?: PublisherTierKey;
    influencerStatus?: InfluencerStatus;
    influencerRequestedTier?: string | null;
    influencerEvidence?: InfluencerEvidence | null;
    influencerRequestedAt?: string | null;
    influencerReviewedAt?: string | null;
    influencerReviewNote?: string | null;
    publicSlug?: string;
    publicShowcaseEnabled?: boolean;
    showcaseViews?: number;
    badgeEmbedCount?: number;
  };
  verificationBadgeProgress?: VerificationBadgeProgress;
  tierConfig?: PublisherTierConfig;
  allTierConfigs?: PublisherTierConfig[];
  tierEligibility?: Record<string, PublisherEligibilityResult>;
  effectiveRateCpcMinor?: number;
  adminPricing?: {
    minRateMinor: number;
    recommendedRateMinor: number;
    maxRateMinor: number;
    currency: string;
  } | null;
  verifiedMetrics?: {
    validatedClicks: number;
    validatedLeads: number;
    validatedConversions: number;
    activeReservationsCount: number;
    completedReservationsCount: number;
    totalReportedViews?: number;
    totalVerifiedViews?: number;
    estimatedReachViews?: number;
  };
  reputationHistory?: Array<{
    id: string;
    score: number;
    factors: Array<{ label: string; delta: number; detail: string }>;
    contested: boolean;
    computedAt: string;
  }>;
  channels: Array<{
    id: string;
    channel_type: string;
    handle_or_name: string;
    declared_reach: number;
    reach_source: string;
    metadata_json?: string | null;
  }>;
  channelOpportunities?: {
    configuredChannelsCount: number;
    configuredChannelTypes: string[];
    totalAvailableAdsCount: number;
    missingChannelsWithAdsCount: number;
    currency: string;
    channels: Array<{
      channelType: string;
      label: string;
      availableCount: number;
      totalRemainingBudgetMinor: number;
      isConfiguredByPublisher: boolean;
    }>;
  };
  trustScore: {
    score: number;
    tier: string;
    factors: Array<{ label: string; delta: number; detail: string }>;
  };
  payoutPreference?: PayoutPreference | null;
  autoPayoutConfig?: {
    enabled: boolean;
    day: string;
    minMinor: number;
    lastAutoPayoutAt: string | null;
  };
  withdrawalPolicy?: {
    effectiveMinMinor: number;
    promoMinMinor: number;
    standardMinMinor: number;
    promoLimitCount: number;
    pioneerSlotsUsed: number;
    pioneerSlotsRemaining: number;
    pioneerEligible: boolean;
    hasPriorPayout: boolean;
    payoutFeeBps: number;
    fastTrackEnabled: boolean;
    fastTrackEligible: boolean;
    fastTrackMaxMinor: number;
    fastTrackMinTrustScore: number;
    trustScore: number;
    slaHours: number;
    nextBatchWaveLabel: string;
    currency: string;
  };
  reservations: Array<{
    id: string;
    campaign_id: string;
    campaign_title: string;
    channel_type?: string;
    billing_model: string;
    unit_price_minor: number;
    allocated_budget_minor: number;
    currency: string;
    status: string;
    published_declared_at: string | null;
    estimatedEscrowReleaseAt?: string | null;
    escrowReceipt?: {
      certificateCode: string;
      campaignTotalEscrowMinor: number;
      campaignRemainingEscrowMinor: number;
      publisherAllocatedMinor: number;
      currency: string;
      securedBeforePublish: boolean;
      isAdminSponsored?: boolean;
      guaranteedStatus: string;
    };
    collectiveGoal?: {
      isViewGoal: boolean;
      targetViews: number;
      totalVerifiedViews: number;
      remainingViews: number | null;
      progressPercent: number;
      budgetTotalMinor: number;
      budgetSpentMinor: number;
      remainingBudgetMinor: number;
      currency: string;
      activePublishersCount: number;
      engagedPublishersCount: number;
      solidarityHoldActive: boolean;
      solidarityRatio: number;
      graceHoursRemaining: number;
      clauseText: string;
    } | null;
    duration_days?: number;
    end_date?: string | null;
    auto_renew?: number | boolean;
    is_flash_brief?: number | boolean;
    last_renewed_at?: string | null;
    reported_views?: number;
    verified_views?: number;
    tracked_impressions?: number;
    views_proof_url?: string | null;
    views_reported_at?: string | null;
    views_verification_status?: string | null;
    validated_clicks?: number;
    youtube_pack?: string | null;
    youtube_target_views?: number;
    youtube_target_subscribers?: number;
    youtube_target_likes?: number;
    youtube_target_comments?: number;
    youtubeOrder?: {
      packId: string;
      packLabel: string;
      actionType: string;
      youtubeVideoUrl: string | null;
      targetViews: number;
      targetSubscribers: number;
      targetLikes: number;
      targetComments: number;
      instructions: string[];
      breakdown?: Record<string, unknown> | null;
    } | null;
    ugc_draft_status?: string | null;
    ugc_draft_video_url?: string | null;
    ugc_draft_note?: string | null;
    ugc_draft_submitted_at?: string | null;
    ugc_draft_reviewed_at?: string | null;
    ugc_draft_auto_approve_at?: string | null;
    tiktok_comment_code?: string | null;
    tiktok_comment_leads?: number | null;
    tiktokUgcKit?: {
      tiktokBriefMode: 'ready_video' | 'creator_ugc';
      tiktokUgcFormat: string;
      tiktokUgcFormatLabel: string;
      tiktokUgcDurationSec: number;
      tiktokUgcLanguage: string;
      tiktokUgcConditions: string;
      tiktokUgcRequirePreApproval: boolean;
      tiktokUgcSourceAssets: Array<{ url: string; label?: string }>;
      tiktokCommentCode: string | null;
      tiktokCommentPinText: string | null;
      tiktokWhatsappBridge: boolean;
      tiktokStoryboard: Array<{ time: string; label: string; instruction: string }>;
    } | null;
    creative: CreativeData & {
      headline?: string;
      bodyText?: string;
      ctaText?: string;
      mediaUrl?: string;
      mediaType?: string;
      brandName?: string;
      destinationUrl?: string;
      youtubeVideoUrl?: string;
      youtubeActionType?: string;
      youtubePack?: string;
      youtubePackLabel?: string;
      youtubeTargetViews?: number;
      youtubeTargetSubscribers?: number;
      youtubeTargetLikes?: number;
      youtubeTargetComments?: number;
    };
    assistedSharePayload?: {
      shareText: string;
      isTikTok?: boolean;
      isYouTube?: boolean;
      tiktokUgcKit?: {
        tiktokBriefMode: 'ready_video' | 'creator_ugc';
        tiktokUgcFormat: string;
        tiktokUgcFormatLabel: string;
        tiktokUgcDurationSec: number;
        tiktokUgcLanguage: string;
        tiktokUgcConditions: string;
        tiktokUgcRequirePreApproval: boolean;
        tiktokUgcSourceAssets: Array<{ url: string; label?: string }>;
        tiktokCommentCode: string | null;
        tiktokCommentPinText: string | null;
        tiktokWhatsappBridge: boolean;
        tiktokStoryboard: Array<{ time: string; label: string; instruction: string }>;
      } | null;
      tiktokChecklist?: string[];
      youtubeChecklist?: string[];
      whatsappNativeShareUrl: string;
      trackingShortUrl: string;
      impressionPixelUrl?: string;
      impressionPixelHtml?: string;
      qrDataUrl?: string;
      mediaUrl?: string | null;
      complianceNotice: string;
      renewalCount?: number;
      lastRenewedAt?: string;
    } | null;
  }>;
}

interface WalletResponse {
  wallet: {
    id: string;
    currency: string;
    available_minor: number;
    reserved_minor: number;
    spent_minor: number;
    disputed_minor: number;
    pending_minor: number;
    locked_dispute_minor: number;
    paid_minor: number;
  } | null;
  entries: Array<{
    id: string;
    tx_type: string;
    description: string;
    bucket: string;
    direction: 'DEBIT' | 'CREDIT';
    amount_minor: number;
    created_at: string;
  }>;
  payouts: Array<{
    id: string;
    provider: string;
    payout_method_type?: string | null;
    payout_account_name?: string | null;
    destination_masked: string;
    net_minor: number;
    currency: string;
    status: string;
    fast_track?: number | boolean;
    sla_late_waiver_applied?: number | boolean;
    batch_wave_label?: string | null;
    created_at: string;
  }>;
  payoutPreference?: PayoutPreference | null;
  withdrawalPolicy?: PublisherMeResponse['withdrawalPolicy'] | null;
}

const CHANNEL_META: Record<string, { label: string; bg: string; fg: string }> = {
  whatsapp_status: { label: 'Statut WhatsApp', bg: 'bg-emerald-100 dark:bg-emerald-950/70', fg: 'text-emerald-700 dark:text-emerald-300' },
  whatsapp_channel: { label: 'Chaîne WhatsApp', bg: 'bg-emerald-100 dark:bg-emerald-950/70', fg: 'text-emerald-700 dark:text-emerald-300' },
  tiktok: { label: 'TikTok', bg: 'bg-slate-900 dark:bg-slate-800', fg: 'text-cyan-300 dark:text-cyan-300' },
  youtube: { label: 'YouTube', bg: 'bg-red-100 dark:bg-red-950/70', fg: 'text-red-700 dark:text-red-300' },
  telegram: { label: 'Canal Telegram', bg: 'bg-sky-100 dark:bg-sky-950/70', fg: 'text-sky-700 dark:text-sky-300' },
  facebook: { label: 'Page / Groupe Facebook', bg: 'bg-blue-100 dark:bg-blue-950/70', fg: 'text-blue-700 dark:text-blue-300' },
  instagram: { label: 'Instagram', bg: 'bg-pink-100 dark:bg-pink-950/70', fg: 'text-pink-700 dark:text-pink-300' },
  web_partner: { label: 'Site Web / Blog', bg: 'bg-slate-200 dark:bg-slate-800', fg: 'text-slate-700 dark:text-slate-200' },
};

const RESERVATION_STATUS_LABEL: Record<string, { label: string; cls: string }> = {
  proposed: { label: 'À valider', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 dark:border dark:border-amber-700/50' },
  accepted: { label: 'Prête à partager', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border dark:border-emerald-700/50' },
  published_declared: { label: 'Publiée · Active', cls: 'bg-slate-900 text-white dark:bg-slate-800 dark:border dark:border-slate-600' },
  completed: { label: 'Terminée', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200' },
  rejected: { label: 'Refusée', cls: 'bg-rose-100 text-rose-700 dark:bg-rose-950/70 dark:text-rose-300 dark:border dark:border-rose-700/50' },
};

export function PublisherWorkspace({
  user,
  language,
  isAutoLanguage,
  onLanguageChange,
  notifications,
  onMarkNotificationRead,
  onMarkAllNotificationsRead,
  onRefreshNotifications,
  onLogout,
  onReturnToHome,
  onUserUpdated,
  liveTrackingEvent,
  onOpenAdvisor,
  advisorUnread = false,
  requestedTab,
  requestedTabNonce,
}: PublisherWorkspaceProps) {
  const [activeTab, setActiveTab] = useState<PublisherAppTab>(() => {
    try {
      const saved = window.sessionStorage.getItem('whatsads_pub_tab') as PublisherAppTab | null;
      const valid: PublisherAppTab[] = [
        'home',
        'traffic_map',
        'campaigns',
        'guide',
        'contacts',
        'channels',
        'web_monetization',
        'wallet',
        'community',
        'tips',
        'billing_guide',
        'profile',
      ];
      if (saved && valid.includes(saved)) return saved;
    } catch {}
    return 'home';
  });

  useEffect(() => {
    if (requestedTab && requestedTabNonce && requestedTabNonce > 0) {
      setActiveTab(requestedTab);
    }
  }, [requestedTab, requestedTabNonce]);

  useEffect(() => {
    try {
      window.sessionStorage.setItem('whatsads_pub_tab', activeTab);
    } catch {}
  }, [activeTab]);
  const [campaignFilter, setCampaignFilter] = useState<CampaignFilter>('all');
  const [campSearch, setCampSearch] = useState('');
  const [channelSearch, setChannelSearch] = useState('');
  const [walletSearch, setWalletSearch] = useState('');
  const [walletDirFilter, setWalletDirFilter] = useState('ALL');

  const [data, setData] = useState<PublisherMeResponse | null>(null);
  const [webSummary, setWebSummary] = useState<{ sitesCount: number; views: number; clicks: number; revenueMinor: number } | null>(null);
  const [walletData, setWalletData] = useState<WalletResponse>({ wallet: null, entries: [], payouts: [] });
  const [slotsPlanner, setSlotsPlanner] = useState<{
    slotsPerDay: number;
    windows: Array<{ key: string; label: string; description: string }>;
    days: Array<{
      date: string;
      label: string;
      slots: Array<{
        windowKey: string;
        windowLabel: string;
        description: string;
        items: Array<{
          reservationId: string;
          campaignId: string;
          campaignTitle: string;
          channelType: string;
          billingModel: string;
          allocatedBudgetMinor: number;
          currency: string;
          status: string;
        }>;
      }>;
    }>;
  } | null>(null);
  const [selectedPlannerDayIdx, setSelectedPlannerDayIdx] = useState(0);

  // Bottom Sheets & Extra Nav Menu state
  const [showAddChannelSheet, setShowAddChannelSheet] = useState(false);
  const [showChannelOpportunityModal, setShowChannelOpportunityModal] = useState(false);
  const [editingChannelId, setEditingChannelId] = useState<string | null>(null);
  const [newChannelName, setNewChannelName] = useState('');
  const [newChannelType, setNewChannelType] = useState('whatsapp_status');
  const [newChannelReach, setNewChannelReach] = useState(500);
  const [channelMetaInput, setChannelMetaInput] = useState<{
    whatsappNumber?: string;
    inviteLink?: string;
    tiktokHandle?: string;
    youtubeUrl?: string;
    telegramLink?: string;
    pageUrl?: string;
    websiteUrl?: string;
  }>({});
  const [webOnboardingFlow, setWebOnboardingFlow] = useState<{
    active: boolean;
    prefillDomain?: string;
    prefillName?: string;
  }>({ active: false });
  const [publisherWebsites, setPublisherWebsites] = useState<
    Array<{
      id: string;
      domain: string;
      siteName: string;
      category: string;
      verificationStatus: 'pending' | 'verified' | 'rejected';
      status: 'active' | 'paused' | 'suspended';
      qualityScore: number;
      hasDirectDeal?: boolean;
    }>
  >([]);
  const [showWithdrawSheet, setShowWithdrawSheet] = useState(false);
  const [mapDomainScope, setMapDomainScope] = useState<'all' | 'social' | 'web_ads' | 'smart_links' | 'local_commerce'>('all');
  const [mapBusinessId, setMapBusinessId] = useState<string | undefined>(undefined);
  const [showTrustSheet, setShowTrustSheet] = useState(false);
  const [showNotifSheet, setShowNotifSheet] = useState(false);
  const [showMoreNavMenu, setShowMoreNavMenu] = useState(false);
  const [qrSheetData, setQrSheetData] = useState<{ title: string; qrDataUrl: string; shortUrl: string } | null>(null);
  const [kitQrModalData, setKitQrModalData] = useState<{ title: string; headline?: string; qrDataUrl: string; shortUrl: string } | null>(null);
  const [escrowReceiptModalData, setEscrowReceiptModalData] = useState<{
    campaignTitle: string;
    certificateCode: string;
    campaignTotalEscrowMinor: number;
    campaignRemainingEscrowMinor: number;
    publisherAllocatedMinor: number;
    currency: string;
    guaranteedStatus: string;
    isAdminSponsored?: boolean;
  } | null>(null);
  const [tgVerifying, setTgVerifying] = useState(false);
  const [tgVerifyNote, setTgVerifyNote] = useState<string | null>(null);
  const [ytChannelVerifying, setYtChannelVerifying] = useState(false);
  const [ytChannelVerifyNote, setYtChannelVerifyNote] = useState<string | null>(null);
  const [ytProtectionRules, setYtProtectionRules] = useState<YouTubeProtectionRulesConfig>({
    minWatchSeconds: 30,
    retentionDays: 30,
    unsubscribePenaltyPts: 15,
    autoVerifyApi: true,
  });
  const [channelStatus, setChannelStatus] = useState<ChannelStatusSummary | null>(null);
  const [viewsDrafts, setViewsDrafts] = useState<Record<string, string>>({});
  const [viewsProofDrafts, setViewsProofDrafts] = useState<Record<string, string>>({});
  const [uploadingViewsProofId, setUploadingViewsProofId] = useState<string | null>(null);
  const [pendingAcceptReservation, setPendingAcceptReservation] = useState<{
    id: string;
    campaignId: string;
    campaignTitle: string;
    billingModel: string;
    wantsAutoRenew?: boolean;
    collectiveGoal?: CollectiveGoalModalInfo | null;
  } | null>(null);

  // Profile form & targeting criteria state
  const [publicName, setPublicName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [countryCode, setCountryCode] = useState(user.countryCode || 'BJ');
  const [region, setRegion] = useState('');
  const [city, setCity] = useState('');
  const [district, setDistrict] = useState('');
  const [contactCountryPrefixes, setContactCountryPrefixes] = useState<string[]>([
    getDefaultPrefixForCountry(user.countryCode || 'BJ'),
  ]);
  const [audienceCountryWeights, setAudienceCountryWeights] = useState<Record<string, number>>({
    [(user.countryCode || 'BJ').toUpperCase()]: 100,
  });
  const [languages, setLanguages] = useState<string[]>(['fr']);
  const [categories, setCategories] = useState<string[]>([]);
  const [interests, setInterests] = useState<string[]>([]);
  const [ageBrackets, setAgeBrackets] = useState<string[]>([]);
  const [educationLevels, setEducationLevels] = useState<string[]>([]);
  const [professions, setProfessions] = useState<string[]>([]);
  const [acceptedFormats, setAcceptedFormats] = useState<string[]>(['image', 'text_image', 'story_status']);
  const [refusedCategories, setRefusedCategories] = useState<string[]>([]);
  const [availabilityHours, setAvailabilityHours] = useState('08:00-21:00');
  const [bio, setBio] = useState('');
  const [declaredAudience, setDeclaredAudience] = useState(1200);
  const [slotsPerDay, setSlotsPerDay] = useState(3);
  const [baseCpc, setBaseCpc] = useState(40);
  const [showOnboardingModal, setShowOnboardingModal] = useState(false);
  const [publicSlugInput, setPublicSlugInput] = useState('');
  const [publicShowcaseEnabled, setPublicShowcaseEnabled] = useState(true);
  const [savingShowcase, setSavingShowcase] = useState(false);

  // Profile Payout Preference state
  const [payoutMethodType, setPayoutMethodType] = useState<PayoutMethodType>('mobile_money');
  const [payoutProvider, setPayoutProvider] = useState('MTN Mobile Money');
  const [payoutAccount, setPayoutAccount] = useState('');
  const [payoutAccountName, setPayoutAccountName] = useState('');
  const [payoutUpdatedAt, setPayoutUpdatedAt] = useState<string | null>(null);


  // Withdraw form state (auto pre-selected from Profile & editable)
  const [withdrawAmount, setWithdrawAmount] = useState(5000);
  const [withdrawMethodType, setWithdrawMethodType] = useState<PayoutMethodType>('mobile_money');
  const [withdrawProvider, setWithdrawProvider] = useState('MTN Mobile Money');
  const [withdrawDest, setWithdrawDest] = useState('');
  const [withdrawAccountName, setWithdrawAccountName] = useState('');
  const [editingWithdrawMethod, setEditingWithdrawMethod] = useState(false);
  const [saveWithdrawAsDefault, setSaveWithdrawAsDefault] = useState(true);

  // Trust contest & security state
  const [contestReason, setContestReason] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; currentVerificationHint: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [showPhoneCertModal, setShowPhoneCertModal] = useState(false);
  const [phoneCertReason, setPhoneCertReason] = useState<string | null>(null);
  const [showFinancialSecurityModal, setShowFinancialSecurityModal] = useState(false);
  const [financialAuthReason, setFinancialAuthReason] = useState<string | null>(null);
  const [financialMethods, setFinancialMethods] = useState<FinancialSecurityMethods | null>(null);

  // Feedback, auto-renew, upload & confirm state
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [autoRenewChoices, setAutoRenewChoices] = useState<Record<string, boolean>>({});
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  // YouTube Power-Boost Proof-of-Watch >= 30s & 30-day Anti-Unsubscribe state
  const [ytProtections, setYtProtections] = useState<
    Record<
      string,
      Array<{
        id: string;
        action_type: string;
        watch_seconds: number;
        youtube_video_url: string | null;
        reward_minor: number;
        currency: string;
        status: string;
        lock_until: string;
        clawed_back_minor: number;
        penalty_trust_delta: number;
      }>
    >
  >({});
  const [ytSubmittingId, setYtSubmittingId] = useState<string | null>(null);
  const [activeTikTokTabs, setActiveTikTokTabs] = useState<Record<string, 'storyboard' | 'sticker' | 'comment' | 'draft'>>({});
  const [uploadingUgcDraftId, setUploadingUgcDraftId] = useState<string | null>(null);
  const [ugcDraftNotes, setUgcDraftNotes] = useState<Record<string, string>>({});
  const [downloadingStickerId, setDownloadingStickerId] = useState<string | null>(null);
  const [recentlyAcceptedId, setRecentlyAcceptedId] = useState<string | null>(null);
  const [guideExpandedMap, setGuideExpandedMap] = useState<Record<string, boolean>>({});
  const [guideStepDoneMap, setGuideStepDoneMap] = useState<Record<string, Record<string, boolean>>>(() => {
    try {
      const raw = window.localStorage.getItem('whatsads_pub_guide_v1');
      if (raw) return JSON.parse(raw) as Record<string, Record<string, boolean>>;
    } catch {}
    return {};
  });

  const markGuideStep = useCallback((reservationId: string, stepKey: string, done = true) => {
    setGuideStepDoneMap((prev) => {
      const curr = prev[reservationId] || {};
      if (curr[stepKey] === done) return prev;
      const next = {
        ...prev,
        [reservationId]: { ...curr, [stepKey]: done },
      };
      try {
        window.localStorage.setItem('whatsads_pub_guide_v1', JSON.stringify(next));
      } catch {}
      return next;
    });
  }, []);

  // "Je suis Influenceur / Créateur" Technical Application state
  const [showInfluencerModal, setShowInfluencerModal] = useState(false);
  const [reqTier, setReqTier] = useState<'creator' | 'influencer'>('influencer');
  const [infSocialLinks, setInfSocialLinks] = useState<
    Array<{ platform: string; url: string; handle: string; followers: number }>
  >([{ platform: 'Chaîne WhatsApp', url: '', handle: '', followers: 1000 }]);
  const [infProofUrl, setInfProofUrl] = useState('');
  const [infAudienceNote, setInfAudienceNote] = useState('');
  const [infAcceptedAudit, setInfAcceptedAudit] = useState(false);
  const [uploadingInfProof, setUploadingInfProof] = useState(false);
  const [submittingInf, setSubmittingInf] = useState(false);

  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });
  const askConfirm = (opts: Omit<ConfirmModalState, 'isOpen'>) => {
    setConfirmModal({ ...opts, isOpen: true });
  };

  const toggleCriteriaItem = (list: string[], val: string, setter: (next: string[]) => void) => {
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val]);
  };

  const loadAll = useCallback(() => {
    apiRequest<PublisherMeResponse>('/api/v1/publishers/me')
      .then((res) => {
        setData(res);
        setPublicName(res.profile.public_name);
        setAvatarUrl(res.profile.avatar_url || '');
        const cCode = res.profile.country_code || user.countryCode || 'BJ';
        setCountryCode(cCode);
        setRegion(res.profile.region || '');
        setCity(res.profile.city || '');
        setDistrict(res.profile.district || '');
        setContactCountryPrefixes(
          res.profile.contactCountryPrefixes && res.profile.contactCountryPrefixes.length > 0
            ? res.profile.contactCountryPrefixes
            : [getDefaultPrefixForCountry(cCode)]
        );
        setAudienceCountryWeights(
          res.profile.audienceCountryWeights && Object.keys(res.profile.audienceCountryWeights).length > 0
            ? res.profile.audienceCountryWeights
            : { [cCode.toUpperCase()]: 100 }
        );
        setLanguages(res.profile.languages && res.profile.languages.length > 0 ? res.profile.languages : ['fr']);
        setCategories(res.profile.categories || []);
        setInterests(res.profile.interests || []);
        setAgeBrackets(res.profile.ageBrackets || []);
        setEducationLevels(res.profile.educationLevels || []);
        setProfessions(res.profile.professions || []);
        setAcceptedFormats(
          res.profile.acceptedFormats && res.profile.acceptedFormats.length > 0
            ? res.profile.acceptedFormats
            : ['image', 'text_image', 'story_status']
        );
        setRefusedCategories(res.profile.refusedCategories || []);
        setAvailabilityHours(res.profile.availability_hours || '08:00-21:00');
        setBio(res.profile.bio || '');
        setDeclaredAudience(res.profile.declared_audience_size);
        setSlotsPerDay(res.profile.availability_slots_per_day);
        setBaseCpc(res.adminPricing?.recommendedRateMinor ?? res.profile.base_rate_cpc_minor);
        setPublicSlugInput(res.profile.publicSlug || '');
        setPublicShowcaseEnabled(res.profile.publicShowcaseEnabled !== false);
        if (res.payoutPreference) {
          const pref = res.payoutPreference;
          const mType = (pref.methodType as PayoutMethodType) || 'mobile_money';
          setPayoutMethodType(mType);
          setPayoutProvider(pref.provider || 'MTN Mobile Money');
          setPayoutAccount(pref.account || '');
          setPayoutAccountName(pref.accountName || '');
          setPayoutUpdatedAt(pref.updatedAt || null);
          setWithdrawMethodType(mType);
          setWithdrawProvider(pref.provider || 'MTN Mobile Money');
          setWithdrawDest(pref.account || '');
          setWithdrawAccountName(pref.accountName || '');
        }
        if (res.profile.onboardingCompleted === false) {
          setShowOnboardingModal(true);
        }
      })
      .catch(() => {});

    apiRequest<WalletResponse>('/api/v1/finance/wallet')
      .then((res) => {
        setWalletData({
          wallet: res.wallet,
          entries: res.entries || [],
          payouts: res.payouts || [],
          payoutPreference: res.payoutPreference || null,
          withdrawalPolicy: res.withdrawalPolicy || null,
        });
        if (res.payoutPreference) {
          const pref = res.payoutPreference;
          const mType = (pref.methodType as PayoutMethodType) || 'mobile_money';
          setPayoutMethodType(mType);
          setPayoutProvider(pref.provider || 'MTN Mobile Money');
          setPayoutAccount(pref.account || '');
          setPayoutAccountName(pref.accountName || '');
          setPayoutUpdatedAt(pref.updatedAt || null);
          setWithdrawMethodType(mType);
          setWithdrawProvider(pref.provider || 'MTN Mobile Money');
          setWithdrawDest(pref.account || '');
          setWithdrawAccountName(pref.accountName || '');
        }
      })
      .catch(() => {});

    apiRequest<{
      sites?: Array<unknown>;
      stats30d?: { views?: number; clicks?: number; revenueMinor?: number };
    }>('/api/v1/web-ads/my-sites')
      .then((res) => {
        setWebSummary({
          sitesCount: Array.isArray(res?.sites) ? res.sites.length : 0,
          views: Number(res?.stats30d?.views || 0),
          clicks: Number(res?.stats30d?.clicks || 0),
          revenueMinor: Number(res?.stats30d?.revenueMinor || 0),
        });
      })
      .catch(() => {});

    apiRequest<{
      slotsPerDay: number;
      windows: Array<{ key: string; label: string; description: string }>;
      days: Array<{
        date: string;
        label: string;
        slots: Array<{
          windowKey: string;
          windowLabel: string;
          description: string;
          items: Array<{
            reservationId: string;
            campaignId: string;
            campaignTitle: string;
            channelType: string;
            billingModel: string;
            allocatedBudgetMinor: number;
            currency: string;
            status: string;
          }>;
        }>;
      }>;
    }>('/api/v1/publishers/slots-planner')
      .then((sp) => setSlotsPlanner(sp))
      .catch(() => {});

    apiRequest<{ protectionRules?: YouTubeProtectionRulesConfig }>('/api/v1/reference/youtube-config')
      .then((res) => {
        if (res.protectionRules) {
          setYtProtectionRules(res.protectionRules);
        }
      })
      .catch(() => {});

    apiRequest<ChannelStatusSummary>('/api/v1/reference/channel-status')
      .then((res) => setChannelStatus(res))
      .catch(() => {});

    apiRequest<{
      sites: Array<{
        id: string;
        domain: string;
        siteName: string;
        category: string;
        verificationStatus: 'pending' | 'verified' | 'rejected';
        status: 'active' | 'paused' | 'suspended';
        qualityScore: number;
      }>;
      placements?: Array<{ websiteId: string; dealType: string; active: boolean }>;
    }>('/api/v1/web-ads/my-sites')
      .then((res) => {
        const directSiteIds = new Set(
          (res.placements || [])
            .filter((p) => p.active && (p.dealType === 'direct_deal' || p.dealType === 'sponsorship'))
            .map((p) => p.websiteId)
        );
        setPublisherWebsites(
          (res.sites || []).map((s) => ({
            id: s.id,
            domain: s.domain,
            siteName: s.siteName,
            category: s.category,
            verificationStatus: s.verificationStatus,
            status: s.status,
            qualityScore: s.qualityScore,
            hasDirectDeal: directSiteIds.has(s.id),
          }))
        );
      })
      .catch(() => {});
  }, [user.countryCode]);

  const openWithdrawSheet = () => {
    const pref = data?.payoutPreference || walletData.payoutPreference;
    const activeAccount = pref?.account || payoutAccount;
    const policy = walletData.withdrawalPolicy || data?.withdrawalPolicy;
    const effMin = policy?.effectiveMinMinor ?? 500;
    const avail = Number(walletData.wallet?.available_minor || 0);
    setWithdrawAmount(avail >= effMin ? Math.min(avail, effMin === 500 ? Math.max(effMin, Math.min(avail, 2500)) : Math.max(effMin, 5000)) : effMin);
    setWithdrawMethodType(((pref?.methodType || payoutMethodType) as PayoutMethodType) || 'mobile_money');
    setWithdrawProvider(pref?.provider || payoutProvider || 'MTN Mobile Money');
    setWithdrawDest(activeAccount || '');
    setWithdrawAccountName(pref?.accountName || payoutAccountName || user.fullName);
    setEditingWithdrawMethod(!activeAccount.trim());
    setSaveWithdrawAsDefault(true);
    setShowWithdrawSheet(true);
  };

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const showSuccess = (text: string) => {
    setErr(null);
    setMsg(text);
    setTimeout(() => setMsg((curr) => (curr === text ? null : curr)), 4500);
  };

  const handleUploadAvatar = async (file: File) => {
    setUploadingAvatar(true);
    setErr(null);
    try {
      const uploaded = await uploadMediaFile(file);
      setAvatarUrl(uploaded.secureUrl);
      showSuccess('Avatar importé. Enregistrez votre profil pour confirmer.');
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur import avatar.');
    } finally {
      setUploadingAvatar(false);
    }
  };

  const handleSaveShowcase = async () => {
    setSavingShowcase(true);
    setErr(null);
    try {
      const res = await apiRequest<{ publicSlug: string; publicShowcaseEnabled: boolean }>(
        '/api/v1/publishers/me/showcase',
        {
          method: 'PUT',
          body: {
            publicSlug: publicSlugInput.trim(),
            publicShowcaseEnabled,
          },
        }
      );
      setPublicSlugInput(res.publicSlug);
      setPublicShowcaseEnabled(res.publicShowcaseEnabled);
      showSuccess('Votre vitrine publique et votre badge certifié ont été mis à jour.');
      loadAll();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Impossible de mettre à jour la vitrine.');
    } finally {
      setSavingShowcase(false);
    }
  };

  const openInfluencerModal = (initialTier?: 'creator' | 'influencer') => {
    const existingEvidence = data?.profile.influencerEvidence;
    const target =
      initialTier ||
      (data?.profile.influencerRequestedTier === 'creator' ? 'creator' : 'influencer');
    setReqTier(target);
    if (existingEvidence?.socialLinks && existingEvidence.socialLinks.length > 0) {
      setInfSocialLinks(existingEvidence.socialLinks);
    } else {
      setInfSocialLinks([
        {
          platform: 'Chaîne WhatsApp',
          url: '',
          handle: publicName || user.fullName,
          followers: declaredAudience || 1000,
        },
      ]);
    }
    setInfProofUrl(existingEvidence?.proofUrl || '');
    setInfAudienceNote(existingEvidence?.audienceNote || '');
    setInfAcceptedAudit(Boolean(existingEvidence?.acceptedTechnicalAudit));
    setShowInfluencerModal(true);
  };

  const handleUploadInfProof = async (file: File) => {
    setUploadingInfProof(true);
    setErr(null);
    try {
      const uploaded = await uploadMediaFile(file);
      setInfProofUrl(uploaded.secureUrl);
      showSuccess('Justificatif / capture importé avec succès.');
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur import justificatif.');
    } finally {
      setUploadingInfProof(false);
    }
  };

  const handleSubmitInfluencerApplication = (e: FormEvent) => {
    e.preventDefault();
    const cleanedLinks = infSocialLinks.filter((l) => l.url.trim() || l.handle.trim());
    if (cleanedLinks.length === 0) {
      setErr('Veuillez indiquer au moins un réseau social ou une chaîne publique vérifiable.');
      return;
    }
    if (!infAcceptedAudit) {
      setErr('Veuillez accepter les conditions universelles et la vérification technique WhatsAds.');
      return;
    }

    askConfirm({
      title: 'Envoyer votre demande à l’équipe WhatsAds',
      message:
        'Votre compte reste au tarif Particulier Simple (100%) jusqu’à la validation officielle de notre équipe. Confirmer l’envoi de votre dossier ?',
      confirmLabel: 'Soumettre mon dossier',
      onConfirm: async () => {
        setSubmittingInf(true);
        setErr(null);
        try {
          const res = await apiRequest<{ message?: string }>('/api/v1/publishers/me/influencer-apply', {
            method: 'POST',
            body: {
              requestedTier: reqTier,
              socialLinks: cleanedLinks,
              proofUrl: infProofUrl.trim() || undefined,
              audienceNote: infAudienceNote.trim() || undefined,
              acceptedTechnicalAudit: true,
            },
          });
          setShowInfluencerModal(false);
          showSuccess(res.message || 'Demande transmise au service technique WhatsAds.');
          loadAll();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur soumission dossier Influenceur.');
        } finally {
          setSubmittingInf(false);
        }
      },
    });
  };

  const handleSaveOnboarding = (draft: PublisherCriteriaDraft) => {
    askConfirm({
      title: 'Valider votre questionnaire critères',
      message:
        'Enregistrer ces critères dans l’algorithme d’attribution WhatsAds ? Les annonces déjà actives en cours ne seront jamais modifiées.',
      confirmLabel: 'Valider mes critères',
      onConfirm: async () => {
        setErr(null);
        try {
          const res = await apiRequest<{ activeReservationsPreserved?: number }>('/api/v1/publishers/me', {
            method: 'PUT',
            body: {
              publicName: draft.publicName,
              avatarUrl,
              countryCode: draft.countryCode,
              region: draft.region,
              city: draft.city,
              district: draft.district,
              contactCountryPrefixes: draft.contactCountryPrefixes,
              audienceCountryWeights: draft.audienceCountryWeights,
              languages: draft.languages,
              categories: draft.categories,
              interests: draft.interests,
              ageBrackets: draft.ageBrackets,
              educationLevels: draft.educationLevels,
              professions: draft.professions,
              acceptedFormats: draft.acceptedFormats,
              refusedCategories: draft.refusedCategories,
              availabilityHours: draft.availabilityHours,
              availabilitySlotsPerDay: draft.availabilitySlotsPerDay,
              declaredAudienceSize: draft.declaredAudienceSize,
              bio: draft.bio,
              initialChannels: draft.initialChannels,
            },
          });
          setShowOnboardingModal(false);
          const preserved = res.activeReservationsPreserved || 0;
          showSuccess(
            preserved > 0
              ? `Critères enregistrés pour les futures attributions (${preserved} annonce(s) active(s) conservée(s) sans changement).`
              : 'Critères enregistrés et synchronisés avec les algorithmes de matching.'
          );
          loadAll();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur enregistrement du questionnaire.');
        }
      },
    });
  };

  const handleSaveProfile = (e: FormEvent) => {
    e.preventDefault();
    askConfirm({
      title: 'Enregistrer votre profil & critères',
      message:
        'Confirmer la mise à jour ? Ces critères piloteront les futures attributions algorithmiques sans jamais modifier les annonces actives en cours.',
      confirmLabel: 'Enregistrer',
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          const res = await apiRequest<{ activeReservationsPreserved?: number }>('/api/v1/publishers/me', {
            method: 'PUT',
            body: {
              publicName,
              avatarUrl,
              countryCode,
              region,
              city,
              district,
              contactCountryPrefixes,
              audienceCountryWeights,
              languages,
              categories,
              interests,
              ageBrackets,
              educationLevels,
              professions,
              acceptedFormats,
              refusedCategories,
              availabilityHours,
              availabilitySlotsPerDay: slotsPerDay,
              declaredAudienceSize: declaredAudience,
              bio,
              payoutPreference:
                payoutAccount.trim().length >= 3
                  ? {
                      methodType: payoutMethodType,
                      provider: payoutProvider.trim() || 'Mobile Money',
                      account: payoutAccount.trim(),
                      accountName: payoutAccountName.trim() || publicName || user.fullName,
                    }
                  : undefined,
            },
          });
          const preserved = res.activeReservationsPreserved || 0;
          showSuccess(
            preserved > 0
              ? `Profil & critères mis à jour pour les prochaines campagnes (${preserved} annonce(s) active(s) inchangée(s)).`
              : 'Profil éditeur, mode de paiement et Score de Confiance enregistrés.'
          );
          loadAll();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur mise à jour profil.');
        }
      },
    });
  };

  const handleSaveChannel = (e: FormEvent) => {
    e.preventDefault();
    if (!newChannelName.trim()) return;

    // Validate channel-specific required fields
    if (newChannelType === 'whatsapp_status' && (!channelMetaInput.whatsappNumber || channelMetaInput.whatsappNumber.length < 8)) {
      setErr('Le numéro WhatsApp exact (+229...) est obligatoire pour un Statut WhatsApp.');
      return;
    }
    if (newChannelType === 'whatsapp_channel' && (!channelMetaInput.inviteLink || !channelMetaInput.inviteLink.includes('whatsapp.com'))) {
      setErr('Le lien d’invitation valide (whatsapp.com/channel/...) est obligatoire pour une Chaîne WhatsApp.');
      return;
    }
    if (newChannelType === 'tiktok' && (!channelMetaInput.tiktokHandle || !channelMetaInput.tiktokHandle.includes('@'))) {
      setErr('Le handle TikTok (@...) est obligatoire.');
      return;
    }
    if (
      newChannelType === 'youtube' &&
      (!channelMetaInput.youtubeUrl ||
        (!channelMetaInput.youtubeUrl.includes('youtube.com') &&
          !channelMetaInput.youtubeUrl.includes('youtu.be') &&
          !channelMetaInput.youtubeUrl.startsWith('@')))
    ) {
      setErr('L’URL YouTube (youtube.com/..., youtu.be/...) ou le handle (@chaine) est obligatoire.');
      return;
    }
    if (newChannelType === 'telegram' && (!channelMetaInput.telegramLink || (!channelMetaInput.telegramLink.includes('t.me') && !channelMetaInput.telegramLink.startsWith('@')))) {
      setErr('Le lien ou handle Telegram (t.me/... ou @...) est obligatoire.');
      return;
    }
    if ((newChannelType === 'facebook' || newChannelType === 'instagram') && !channelMetaInput.pageUrl) {
      setErr('L’URL de la page ou le handle est obligatoire.');
      return;
    }
    if (newChannelType === 'web_partner' && (!channelMetaInput.websiteUrl || !channelMetaInput.websiteUrl.startsWith('http'))) {
      setErr('L’URL complète du site Web (https://...) est obligatoire.');
      return;
    }

    const endpoint = editingChannelId ? `/api/v1/publishers/me/channels/${editingChannelId}` : '/api/v1/publishers/me/channels';
    const method = editingChannelId ? 'PUT' : 'POST';

    askConfirm({
      title: editingChannelId ? 'Modifier le canal de diffusion' : 'Ajouter un canal de diffusion',
      message: `Enregistrer le canal « ${newChannelName.trim()} » (${newChannelReach} vues/abonnés) ?`,
      confirmLabel: editingChannelId ? 'Enregistrer les modifications' : 'Ajouter le canal',
      onConfirm: async () => {
        setErr(null);
        try {
          const saveRes = await apiRequest<{ unlockedProposalsCount?: number }>(endpoint, {
            method,
            body: {
              channelType: newChannelType,
              handleOrName: newChannelName.trim(),
              declaredReach: newChannelReach,
              metadata: channelMetaInput,
            },
          });
          setNewChannelName('');
          setEditingChannelId(null);
          setChannelMetaInput({});
          setShowAddChannelSheet(false);
          const unlocked = Number(saveRes?.unlockedProposalsCount || 0);
          showSuccess(
            editingChannelId
              ? 'Canal modifié avec succès.'
              : unlocked > 0
              ? `Canal ajouté ! ${unlocked} annonce(s) disponible(s) débloquée(s) dans votre onglet Campagnes.`
              : 'Canal de diffusion ajouté à votre profil.'
          );
          loadAll();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Impossible d’enregistrer le canal.');
        }
      },
    });
  };

  const handleDeleteChannel = (chId: string, chName: string) => {
    askConfirm({
      title: 'Supprimer ce canal',
      message: `Êtes-vous sûr de vouloir supprimer le canal « ${chName} » ? Cette action est impossible s'il est en cours d'utilisation sur une annonce active.`,
      confirmLabel: 'Supprimer',
      danger: true,
      onConfirm: async () => {
        setErr(null);
        try {
          await apiRequest(`/api/v1/publishers/me/channels/${chId}`, { method: 'DELETE' });
          showSuccess('Canal supprimé avec succès.');
          loadAll();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Impossible de supprimer ce canal (en cours d’utilisation sur une annonce active).');
        }
      },
    });
  };

  const respondReservation = (id: string, action: 'accept' | 'reject', durationDays?: number) => {
    const wantsAutoRenew = action === 'accept' && Number(durationDays || 1) > 1 && Boolean(autoRenewChoices[id]);
    
    // Pour toute acceptation de campagne, afficher d'abord les conditions, risques de sanctions et recueillir la mention 'APPROUVÉ'
    if (action === 'accept') {
      const resItem = data?.reservations.find((r) => r.id === id);
      if (resItem) {
        setPendingAcceptReservation({
          id,
          campaignId: resItem.campaign_id,
          campaignTitle: resItem.campaign_title,
          billingModel: resItem.billing_model,
          wantsAutoRenew,
          collectiveGoal: resItem.collectiveGoal || null,
        });
        return;
      }
    }

    askConfirm({
      title: 'Refuser cette campagne',
      message: 'Êtes-vous sûr de vouloir refuser cette proposition de campagne ?',
      confirmLabel: 'Refuser',
      danger: true,
      onConfirm: async () => {
        setErr(null);
        try {
          await apiRequest(`/api/v1/publishers/reservations/${id}/respond`, {
            method: 'POST',
            body: { action: 'reject' },
          });
          showSuccess('Offre refusée.');
          loadAll();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Action impossible pour cette campagne.');
        }
      },
    });
  };

  const handleCompleteAcceptance = async () => {
    if (!pendingAcceptReservation) return;
    const { id, wantsAutoRenew } = pendingAcceptReservation;
    setPendingAcceptReservation(null);
    setErr(null);
    try {
      await apiRequest(`/api/v1/publishers/reservations/${id}/respond`, {
        method: 'POST',
        body: { action: 'accept', autoRenew: wantsAutoRenew },
      });
      setRecentlyAcceptedId(id);
      setGuideExpandedMap((prev) => ({ ...prev, [id]: true }));
      showSuccess(
        wantsAutoRenew
          ? 'Offre acceptée ! Suivez le guide interactif étape par étape affiché sur la carte.'
          : 'Offre acceptée : votre guide interactif pas-à-pas est prêt ci-dessous.'
      );
      loadAll();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Action impossible pour cette campagne.');
    }
  };

  const toggleReservationAutoRenew = (id: string, currentlyEnabled: boolean, durationDays?: number) => {
    const nextState = !currentlyEnabled;
    askConfirm({
      title: nextState ? 'Activer le renouvellement auto 24h' : 'Désactiver le renouvellement auto 24h',
      message: nextState
        ? `Renouveler automatiquement ce statut toutes les 24h jusqu'à expiration (${durationDays || 3} jours) ?`
        : 'Désactiver le renouvellement automatique toutes les 24h pour cette annonce ?',
      confirmLabel: nextState ? 'Activer' : 'Désactiver',
      onConfirm: async () => {
        setErr(null);
        try {
          await apiRequest(`/api/v1/publishers/reservations/${id}/auto-renew`, {
            method: 'POST',
            body: { autoRenew: nextState },
          });
          showSuccess(
            nextState
              ? 'Renouvellement automatique 24h activé jusqu’à expiration.'
              : 'Renouvellement automatique 24h désactivé.'
          );
          loadAll();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Impossible de modifier le renouvellement.');
        }
      },
    });
  };

  const declarePublished = (id: string) => {
    askConfirm({
      title: 'Confirmer la diffusion publiée',
      message: 'Confirmez-vous avoir publié cette annonce et son lien sur votre statut/canal ?',
      confirmLabel: 'Confirmer la publication',
      onConfirm: async () => {
        setErr(null);
        try {
          const res = await apiRequest<{ hybridImpactNote: string }>(
            `/api/v1/publishers/reservations/${id}/declare-published`,
            {
              method: 'POST',
              body: { proofNote: 'Partage natif confirmé depuis l’application éditeur' },
            }
          );
          showSuccess(res.hybridImpactNote);
          loadAll();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur lors de la confirmation.');
        }
      },
    });
  };

  const handleViewsProofUpload = async (reservationId: string, file?: File | null) => {
    if (!file) return;
    setUploadingViewsProofId(reservationId);
    setErr(null);
    try {
      const uploaded = await uploadMediaFile(file, 'proofs');
      setViewsProofDrafts((prev) => ({ ...prev, [reservationId]: uploaded.secureUrl }));
      showSuccess('Capture de vues enregistrée. Cliquez sur « Enregistrer mes vues » pour valider.');
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur lors du chargement de la capture.');
    } finally {
      setUploadingViewsProofId(null);
    }
  };

  const handleTikTokDraftUpload = async (reservationId: string, file?: File | null) => {
    if (!file) return;
    setUploadingUgcDraftId(reservationId);
    setErr(null);
    try {
      const uploaded = await uploadMediaFile(file, 'ads');
      await apiRequest(`/api/v1/publishers/reservations/${reservationId}/tiktok-draft`, {
        method: 'POST',
        body: {
          videoUrl: uploaded.secureUrl,
          note: (ugcDraftNotes[reservationId] || '').trim() || undefined,
        },
      });
      showSuccess('Brouillon vidéo envoyé à l’annonceur pour validation (auto-validé sous 24h sans réponse).');
      loadAll();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Impossible d’envoyer le brouillon vidéo.');
    } finally {
      setUploadingUgcDraftId(null);
    }
  };

  const submitReservationViews = async (reservationId: string, currentViews?: number, currentProofUrl?: string | null) => {
    const rawVal = viewsDrafts[reservationId] ?? (currentViews ? String(currentViews) : '');
    const count = Math.round(Number(rawVal));
    if (!Number.isFinite(count) || count <= 0) {
      setErr('Veuillez saisir le nombre de vues obtenues (nombre supérieur à 0).');
      return;
    }
    const proofUrl = viewsProofDrafts[reservationId] ?? currentProofUrl ?? undefined;
    const videoUrl = viewsDrafts[`${reservationId}__video`] ? viewsDrafts[`${reservationId}__video`].trim() : undefined;
    setErr(null);
    try {
      await apiRequest(`/api/v1/publishers/reservations/${reservationId}/report-views`, {
        method: 'POST',
        body: {
          reportedViews: count,
          viewsProofUrl: proofUrl || undefined,
          publicVideoUrl: videoUrl || undefined,
        },
      });
      showSuccess(`${count.toLocaleString('fr-FR')} vues déclarées avec succès.`);
      loadAll();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Impossible d’enregistrer les vues.');
    }
  };

  const executeWithdraw = async (authPayload?: FinancialAuthPayload) => {
    const currency = walletData.wallet?.currency || data?.profile.currency || 'XOF';
    setErr(null);
    try {
      const res = await apiRequest<{ payoutId: string; netMinor: number; requiresDualApproval: boolean }>(
        '/api/v1/finance/withdraw',
        {
          method: 'POST',
          body: {
            amountMinor: withdrawAmount,
            currency,
            provider: withdrawProvider.trim() || 'Mobile Money',
            payoutMethodType: withdrawMethodType,
            destinationMasked: withdrawDest.trim(),
            accountName: withdrawAccountName.trim() || undefined,
            saveAsDefaultPayout: saveWithdrawAsDefault,
            ...(authPayload || {}),
          },
        }
      );
      setShowFinancialSecurityModal(false);
      setShowWithdrawSheet(false);
      showSuccess(
        `Retrait demandé via ${withdrawProvider} (${formatMoney(res.netMinor, currency)} net)${
          res.requiresDualApproval ? ' — Double validation requise.' : '.'
        }`
      );
      loadAll();
    } catch (e2: unknown) {
      const msg = e2 instanceof Error ? e2.message : 'Impossible de soumettre le retrait.';
      if (e2 instanceof ApiError && e2.data?.financialAuthRequired) {
        setShowWithdrawSheet(false);
        setFinancialAuthReason(msg);
        setFinancialMethods((e2.data.methods as FinancialSecurityMethods) || null);
        setShowFinancialSecurityModal(true);
        if (authPayload) throw e2;
        return;
      }
      setErr(msg);
      if (authPayload) throw e2;
    }
  };

  const handleWithdraw = (e: FormEvent) => {
    e.preventDefault();
    if (!withdrawDest.trim() || withdrawDest.trim().length < 3) {
      setErr('Veuillez renseigner votre numéro Mobile Money, IBAN ou compte de retrait.');
      return;
    }
    const policy = walletData.withdrawalPolicy || data?.withdrawalPolicy;
    const effMin = policy?.effectiveMinMinor ?? 500;
    const currency = walletData.wallet?.currency || data?.profile.currency || 'XOF';
    if (!Number.isFinite(withdrawAmount) || withdrawAmount < effMin) {
      setErr(`Le montant minimum de retrait pour votre compte est de ${formatMoney(effMin, currency)}.`);
      return;
    }
    setErr(null);
    setFinancialAuthReason(null);
    setShowWithdrawSheet(false);
    setShowFinancialSecurityModal(true);
  };

  const contestScore = (e: FormEvent) => {
    e.preventDefault();
    if (!contestReason.trim()) return;
    askConfirm({
      title: 'Envoyer la contestation du Score',
      message: 'Transmettre cette demande de révision de Score de Confiance à l’équipe conformité ?',
      confirmLabel: 'Envoyer la demande',
      onConfirm: async () => {
        setErr(null);
        try {
          await apiRequest('/api/v1/publishers/me/contest-score', {
            method: 'POST',
            body: { reason: contestReason.trim() },
          });
          setContestReason('');
          setShowTrustSheet(false);
          showSuccess('Contestation enregistrée pour revue conformité.');
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Impossible d’envoyer la contestation.');
        }
      },
    });
  };

  const copyShareUrl = async (id: string, url: string) => {
    const baseResId = id.replace(/-(ytscript|script|pin|post|px)$/, '');
    if (id.endsWith('-pin')) {
      markGuideStep(baseResId, 'pin_comment', true);
    } else if (id.endsWith('-script') || id === baseResId) {
      markGuideStep(baseResId, 'bio_sticker', true);
      markGuideStep(baseResId, 'copy_kit', true);
    } else if (id.endsWith('-post') || id.endsWith('-ytscript') || id.endsWith('-px')) {
      markGuideStep(baseResId, 'copy_kit', true);
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      showSuccess(id.endsWith('-pin') ? '1er commentaire copié ! Épinglez-le sous votre vidéo TikTok.' : 'Lien / texte de partage copié.');
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      showSuccess(`Lien : ${url}`);
    }
  };

  const handleVerifyOtp = () => {
    askConfirm({
      title: 'Valider votre adresse e-mail',
      message: 'Confirmer la vérification de votre adresse e-mail avec ce code ?',
      confirmLabel: 'Valider le code',
      onConfirm: async () => {
        setErr(null);
        try {
          const res = await apiRequest<{ emailVerified?: boolean; phoneVerified?: boolean }>('/api/v1/auth/verify-otp', {
            method: 'POST',
            body: { code: otpInput },
          });
          onUserUpdated((prev) =>
            prev
              ? {
                  ...prev,
                  emailVerified: Boolean(res?.emailVerified ?? prev.emailVerified),
                  phoneVerified: Boolean(res?.phoneVerified ?? prev.phoneVerified),
                }
              : prev
          );
          showSuccess('Code OTP vérifié avec succès.');
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Code invalide.');
        }
      },
    });
  };

  const handleSetupMfa = () => {
    askConfirm({
      title: 'Activer la double protection',
      message: 'Générer une clé secrète pour protéger votre compte éditeur ?',
      confirmLabel: 'Générer la clé',
      onConfirm: async () => {
        const res = await apiRequest<{ secret: string; currentVerificationHint: string }>('/api/v1/auth/mfa/setup', {
          method: 'POST',
        });
        setMfaSetup(res);
      },
    });
  };

  const handleEnableMfa = () => {
    askConfirm({
      title: 'Confirmer la double protection',
      message: 'Confirmer l’activation de la double protection sur votre compte ?',
      confirmLabel: 'Confirmer l’activation',
      onConfirm: async () => {
        try {
          await apiRequest('/api/v1/auth/mfa/enable', { method: 'POST', body: { code: mfaCode } });
          onUserUpdated((prev) => (prev ? { ...prev, mfaEnabled: true } : prev));
          setMfaSetup(null);
          showSuccess('Double protection activée.');
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Code invalide.');
        }
      },
    });
  };

  const handleExportData = () => {
    askConfirm({
      title: 'Télécharger mes données',
      message: 'Télécharger une copie complète de votre profil et historique éditeur ?',
      confirmLabel: 'Télécharger',
      onConfirm: async () => {
        const exported = await apiRequest('/api/v1/auth/export-data');
        const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `whatsads-editeur-${user.id}.json`;
        a.click();
        URL.revokeObjectURL(url);
      },
    });
  };

  const handleExportPdf = () => {
    askConfirm({
      title: 'Exporter votre rapport en PDF',
      message: 'Générer et imprimer votre rapport officiel Éditeur WhatsAds au format PDF ?',
      confirmLabel: 'Générer PDF',
      onConfirm: () => {
        exportHtmlToPdf(`
          <html>
            <head>
              <title>Rapport d'activité Éditeur WhatsAds</title>
              <style>
                body { font-family: sans-serif; padding: 24px; color: #1e293b; }
                h1 { color: #059669; font-size: 20px; }
                p { font-size: 13px; color: #475569; }
              </style>
            </head>
            <body>
              <h1>Rapport officiel Éditeur WhatsAds</h1>
              <p>Compte : ${escapeHtml(data?.profile.public_name || user.fullName)} (${escapeHtml(user.email)})</p>
              <p>Pays : ${escapeHtml(user.countryCode)}</p>
              <p>Score de confiance : ${escapeHtml(data?.trustScore.score)}/100 (${escapeHtml(data?.trustScore.tier)})</p>
              <p>Canaux enregistrés : ${Number(data?.channels.length || 0)}</p>
              <hr />
              <p>Généré le ${escapeHtml(new Date().toLocaleDateString('fr-FR'))} par WhatsAds</p>
            </body>
          </html>
        `);
      },
    });
  };

  const handleConfirmLogout = () => {
    askConfirm({
      title: 'Confirmer la déconnexion',
      message: 'Voulez-vous fermer votre session Éditeur WhatsAds sur cet appareil ?',
      confirmLabel: 'Se déconnecter',
      danger: true,
      onConfirm: onLogout,
    });
  };

  const unreadNotifCount = notifications.filter((n) => !n.read_at).length;
  const proposedCount = data?.reservations.filter((r) => r.status === 'proposed').length || 0;
  const currency = walletData.wallet?.currency || data?.profile.currency || 'XOF';
  const availableMinor = walletData.wallet?.available_minor ?? 0;
  const pendingMinor = walletData.wallet?.pending_minor ?? walletData.wallet?.reserved_minor ?? 0;
  const paidMinor = walletData.wallet?.paid_minor ?? 0;
  const disputedMinor = walletData.wallet?.locked_dispute_minor ?? 0;

  const initials =
    user.fullName
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() || '')
      .join('') || 'ED';

  const scoreVal = Math.max(0, Math.min(100, data?.trustScore.score ?? 0));
  const ringRadius = 26;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringDashOffset = ringCircumference * (1 - scoreVal / 100);

  const filteredReservations = (data?.reservations || []).filter((r) => {
    if (campaignFilter === 'proposed' && r.status !== 'proposed') return false;
    if (campaignFilter === 'active' && r.status !== 'accepted' && r.status !== 'published_declared') return false;
    if (campaignFilter === 'done' && r.status !== 'completed' && r.status !== 'rejected') return false;
    return matchesSmartQuery(
      campSearch,
      r.campaign_title,
      r.billing_model,
      r.status,
      r.currency,
      r.creative?.headline,
      r.creative?.bodyText
    );
  });

  const filteredChannels = (data?.channels || []).filter((ch) =>
    matchesSmartQuery(
      channelSearch,
      ch.handle_or_name,
      ch.channel_type,
      CHANNEL_META[ch.channel_type]?.label,
      ch.reach_source
    )
  );

  const filteredEntries = walletData.entries.filter((entry) => {
    if (walletDirFilter !== 'ALL' && entry.direction !== walletDirFilter) return false;
    return matchesSmartQuery(walletSearch, entry.description, entry.tx_type, entry.bucket, entry.direction);
  });

  const filteredPayouts = walletData.payouts.filter((po) =>
    matchesSmartQuery(walletSearch, po.destination_masked, po.provider, po.status, po.currency)
  );

  const navTabs: Array<{ id: PublisherAppTab; label: string; icon: typeof Home; badge?: number }> = [
    { id: 'home', label: 'Accueil', icon: Home },
    { id: 'traffic_map', label: 'Carte des Visites', icon: Globe },
    { id: 'campaigns', label: 'Campagnes', icon: Megaphone, badge: proposedCount || undefined },
    { id: 'guide', label: 'Guide Éditeur', icon: BookOpen },
    { id: 'contacts', label: 'Contacts', icon: Users },
    { id: 'channels', label: 'Canaux', icon: Radio },
    { id: 'web_monetization', label: 'Sites Web', icon: Globe },
    { id: 'wallet', label: 'Gains', icon: Wallet },
    { id: 'community', label: 'Community & XP', icon: Trophy },
    { id: 'tips', label: 'Astuces', icon: Lightbulb },
    { id: 'billing_guide', label: 'Modèles de facturation', icon: BookOpen },
    { id: 'profile', label: 'Profil', icon: User },
  ];

  // Mobile bottom bar: 5 primary items + 6th 3-dot "Plus" menu button containing the extra items
  const mobilePrimaryTabs = navTabs.filter((t) =>
    ['home', 'campaigns', 'contacts', 'wallet', 'profile'].includes(t.id)
  );
  const mobileExtraTabs = navTabs.filter((t) =>
    ['web_monetization', 'guide', 'channels', 'community', 'tips', 'billing_guide', 'traffic_map'].includes(t.id)
  );

  const activeTabTitle =
    activeTab === 'home'
      ? 'WhatsAds Éditeur'
      : activeTab === 'traffic_map'
      ? 'Carte des Visites'
      : activeTab === 'campaigns'
      ? 'Campagnes'
      : activeTab === 'guide'
      ? 'Guide Éditeur & Créateur'
      : activeTab === 'contacts'
      ? 'Mes Contacts & Actions'
      : activeTab === 'channels'
      ? 'Mes Canaux'
      : activeTab === 'web_monetization'
      ? 'Monétisation Sites Web'
      : activeTab === 'wallet'
      ? 'Mes Gains'
      : activeTab === 'community'
      ? 'WhatsAds Community & XP'
      : activeTab === 'tips'
      ? 'Astuces & Conseils'
      : activeTab === 'billing_guide'
      ? 'Modèles de facturation'
      : 'Mon Profil';

  const openAddChannelForType = (channelType: string) => {
    setEditingChannelId(null);
    setNewChannelType(channelType);
    setNewChannelName('');
    setChannelMetaInput({});
    setShowAddChannelSheet(true);
  };

  const renderChannelOpportunityCard = () => {
    const opp = data?.channelOpportunities;
    if (!opp) return null;
    const configuredCount = opp.configuredChannelsCount;
    const missingChannels = opp.channels.filter((c) => !c.isConfiguredByPublisher);

    const inlineLineText =
      configuredCount === 0
        ? opp.totalAvailableAdsCount > 0
          ? `0 canal actif · ${opp.totalAvailableAdsCount} annonce(s) attendent vos canaux`
          : '0 canal actif · Ajoutez un canal pour recevoir des annonces'
        : opp.missingChannelsWithAdsCount > 0
        ? `+${opp.missingChannelsWithAdsCount} annonce(s) dispo sur vos canaux manquants`
        : missingChannels.length > 0
        ? 'Ajoutez plus de canaux & invitez vos amis'
        : 'Tous vos canaux actifs · Développez votre audience';

    const inlineButtonLabel =
      configuredCount === 0
        ? 'Ajouter'
        : opp.missingChannelsWithAdsCount > 0
        ? `Voir (+${opp.missingChannelsWithAdsCount})`
        : 'Voir canaux';

    return (
      <div
        className={`rounded-2xl border px-3 py-2 flex flex-nowrap items-center justify-between gap-2 shadow-2xs ${
          configuredCount === 0
            ? 'bg-amber-50/90 dark:bg-amber-950/40 border-amber-300 dark:border-amber-800/70'
            : opp.missingChannelsWithAdsCount > 0
            ? 'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-200 dark:border-emerald-800/60'
            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Radio
            className={`w-3.5 h-3.5 shrink-0 ${
              configuredCount === 0
                ? 'text-amber-600 dark:text-amber-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          />
          <span className="text-[11px] sm:text-xs font-bold text-slate-900 dark:text-white truncate">
            {inlineLineText}
          </span>
        </div>
        <button
          type="button"
          onClick={() => setShowChannelOpportunityModal(true)}
          className={`h-8 px-3 rounded-xl text-[11px] font-extrabold whitespace-nowrap shrink-0 transition-colors ${
            configuredCount === 0
              ? 'bg-amber-600 hover:bg-amber-700 text-white'
              : opp.missingChannelsWithAdsCount > 0
              ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
              : 'bg-slate-900 hover:bg-slate-800 dark:bg-emerald-500 dark:text-slate-950 text-white'
          }`}
        >
          {inlineButtonLabel}
        </button>
      </div>
    );
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col md:flex-row">
      {/* Desktop Adaptive App Rail (>= md) */}
      <aside className="hidden md:flex w-[240px] bg-white border-r border-slate-200 flex-col justify-between p-4 shrink-0 sticky top-0 h-screen overflow-hidden">
        <div className="flex-1 min-h-0 overflow-y-auto space-y-5 pr-1">
          <div className="px-2 pb-3 border-b border-slate-100">
            <BrandLogo
              size="sm"
              label="WhatsAds Éditeur"
              subtitle="App Créateurs & Diffuseurs"
              labelClassName="text-sm"
            />
          </div>

          <nav className="space-y-1">
            {navTabs.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  data-guide-target={`tab-${t.id}`}
                  onClick={() => {
                    if (t.id === 'traffic_map') {
                      setMapDomainScope('all');
                      setMapBusinessId(undefined);
                    }
                    setActiveTab(t.id);
                  }}
                  className={`w-full flex items-center justify-between px-3 py-2 rounded-2xl text-xs font-semibold transition-colors ${
                    active ? 'bg-emerald-50 text-emerald-900' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Icon className={`w-4 h-4 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
                    {t.label}
                  </span>
                  {t.badge ? (
                    <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-mono">
                      {t.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="shrink-0 pt-3 mt-2 border-t border-slate-100 space-y-1.5 bg-white">
          <div className="flex items-center gap-2.5 px-2 py-1.5" data-no-translate="true">
            {data?.profile && (data.profile as Record<string, unknown>).avatar_url ? (
              <img
                src={String((data.profile as Record<string, unknown>).avatar_url)}
                alt="Avatar"
                className="w-9 h-9 rounded-2xl object-cover shrink-0 border border-slate-200"
              />
            ) : (
              <div className="w-9 h-9 rounded-2xl bg-slate-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
                {initials}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 truncate">{data?.profile.public_name || user.fullName}</div>
              <div className="text-[11px] text-slate-500 truncate">
                Score {scoreVal}/100 · {user.countryCode}
              </div>
            </div>
          </div>
          {onReturnToHome && (
            <button
              type="button"
              onClick={onReturnToHome}
              className="w-full h-9 flex items-center gap-2 px-3 text-xs font-semibold text-emerald-700 bg-emerald-50/70 hover:bg-emerald-100/80 border border-emerald-200/80 rounded-xl transition-colors"
            >
              <Home className="w-4 h-4 shrink-0" />
              Retour Accueil
            </button>
          )}
          <button
            type="button"
            onClick={handleConfirmLogout}
            className="w-full h-9 flex items-center gap-2 px-3 text-xs font-semibold text-slate-700 hover:text-rose-700 hover:bg-rose-50 border border-slate-200 hover:border-rose-200 rounded-xl transition-colors"
          >
            <LogOut className="w-4 h-4 shrink-0" />
            Déconnexion
          </button>
        </div>
      </aside>

      {/* Main Mobile-First App Canvas */}
      <div className="flex-1 flex flex-col min-w-0">
        <OfflineIndicator />
        {/* Sticky Compact Mobile / Tablet Top App Bar (56px height, overflow-safe) */}
        <header className="sticky top-0 z-30 h-14 max-w-full overflow-x-clip bg-white/95 backdrop-blur-md border-b border-slate-200/80 px-3 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden pr-1">
            <BrandLogo size="sm" iconOnly className="md:hidden shrink-0" />
            <div className="min-w-0 flex-1">
              <h1 className="font-display text-xs sm:text-base font-extrabold text-slate-900 truncate">
                {activeTabTitle}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton compact />
            </div>
            <button
              type="button"
              onClick={() => {
                setMapDomainScope('all');
                setMapBusinessId(undefined);
                setActiveTab('traffic_map');
              }}
              aria-label="Carte des Visites"
              title="Carte des Visites"
              className={`hidden sm:flex md:hidden w-10 h-10 rounded-xl items-center justify-center transition-colors shrink-0 ${
                activeTab === 'traffic_map'
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
              }`}
            >
              <Globe className="w-4 h-4" />
            </button>
            <ThemeSwitcher className="hidden md:inline-flex" />
            <LanguageSwitcher language={language} isAutoMode={isAutoLanguage} onChange={onLanguageChange} compact />
            {onOpenAdvisor && (
              <button
                type="button"
                onClick={onOpenAdvisor}
                aria-label="Conseiller WhatsAds"
                title="Ouvrir le Conseiller WhatsAds"
                className="md:hidden relative w-9 h-9 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              >
                <Bot className="w-4 h-4" />
                {advisorUnread && (
                  <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-500 border-2 border-white pointer-events-none" />
                )}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onRefreshNotifications?.();
                setShowNotifSheet((v) => !v);
              }}
              data-testid="publisher-notification-bell-btn"
              aria-label="Notifications"
              aria-expanded={showNotifSheet}
              className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <Bell className="w-4 h-4 sm:w-5 sm:h-5" />
              {unreadNotifCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-emerald-600 text-white text-[10px] font-mono font-bold tabular-nums flex items-center justify-center pointer-events-none">
                  {unreadNotifCount}
                </span>
              )}
            </button>
          </div>
        </header>

        {/* Scrollable Content Viewport (padded above fixed bottom tab bar on mobile) */}
        <main className="flex-1 w-full max-w-4xl mx-auto px-4 sm:px-6 pt-4 pb-24 md:pb-10 space-y-4">
          {msg && (
            <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium rounded-2xl p-3.5 flex items-center justify-between gap-2">
              <span>{msg}</span>
              <button type="button" onClick={() => setMsg(null)} className="text-emerald-700 p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}
          {err && (
            <div className="bg-rose-50 border border-rose-200 text-rose-900 text-xs font-medium rounded-2xl p-3.5 flex items-center justify-between gap-2">
              <span>{err}</span>
              <button type="button" onClick={() => setErr(null)} className="text-rose-700 p-1">
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          {!data ? (
            <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-sm text-slate-500">
              Chargement de votre application éditeur...
            </div>
          ) : (
            <>
              <TipInPushBanner onOpenTips={() => setActiveTab('tips')} />

              {/* TAB 1: HOME */}
              {activeTab === 'home' && (
                <div className="space-y-4">
                  <AppDownloadLinksBar compact />
                  {/* Fintech Balance Card */}
                  <div className="bg-gradient-to-br from-slate-950 via-slate-900 to-emerald-950 text-white rounded-3xl p-5 sm:p-6 space-y-5 shadow-sm">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-xs font-medium text-emerald-300">Solde disponible à retirer</p>
                        <div className="text-3xl sm:text-4xl font-extrabold font-mono tabular-nums tracking-tight mt-1">
                          {formatMoney(availableMinor, currency)}
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-xl bg-white/10 text-emerald-200 text-[11px] font-semibold">
                        {data.profile.public_name}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-3 border-t border-white/10 text-xs">
                      <div>
                        <div className="text-slate-400">En traitement</div>
                        <div className="font-mono font-bold tabular-nums text-white mt-0.5">
                          {formatMoney(pendingMinor, currency)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">Déjà payé</div>
                        <div className="font-mono font-bold tabular-nums text-emerald-300 mt-0.5">
                          {formatMoney(paidMinor, currency)}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
                      <button
                        type="button"
                        onClick={openWithdrawSheet}
                        className="h-11 sm:h-12 w-full min-w-0 rounded-xl sm:rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-[11px] sm:text-sm px-2 sm:px-4 flex items-center justify-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap"
                      >
                        <Wallet className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                        <span className="truncate">Retirer mes gains</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('campaigns')}
                        className="h-11 sm:h-12 w-full min-w-0 rounded-xl sm:rounded-2xl bg-white/10 hover:bg-white/15 text-white font-semibold text-[11px] sm:text-sm px-2 sm:px-4 flex items-center justify-center gap-1.5 sm:gap-2 transition-colors whitespace-nowrap"
                      >
                        <Megaphone className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-300 shrink-0" />
                        <span className="truncate">Voir les campagnes ({data.reservations.length})</span>
                      </button>
                    </div>
                  </div>

                  {/* 2-Column Interactive Bento Tiles */}
                  <div className="grid grid-cols-2 gap-3">
                    {/* Trust Score Ring Tile */}
                    <button
                      type="button"
                      onClick={() => setShowTrustSheet(true)}
                      className="bg-white border border-slate-200 rounded-3xl p-4 text-left hover:border-emerald-300 transition-colors flex flex-col justify-between gap-3"
                    >
                      <div className="flex items-center justify-between w-full">
                        <svg width="64" height="64" viewBox="0 0 64 64" className="-rotate-90">
                          <circle cx="32" cy="32" r={ringRadius} stroke="currentColor" className="text-slate-200 dark:text-slate-700" strokeWidth="6" fill="none" />
                          <circle
                            cx="32"
                            cy="32"
                            r={ringRadius}
                            stroke="#059669"
                            strokeWidth="6"
                            strokeLinecap="round"
                            strokeDasharray={ringCircumference}
                            strokeDashoffset={ringDashOffset}
                            fill="none"
                          />
                        </svg>
                        <div className="text-right">
                          <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900">
                            {scoreVal}
                            <span className="text-xs text-slate-400">/100</span>
                          </div>
                          <div className="text-[11px] font-semibold text-emerald-700">{data.trustScore.tier}</div>
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-xs font-bold text-slate-800 w-full">
                        <span>Score Confiance</span>
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      </div>
                    </button>

                    {/* Rate & Slots Tile */}
                    <button
                      type="button"
                      onClick={() => setActiveTab('profile')}
                      className="bg-white border border-slate-200 rounded-3xl p-4 text-left hover:border-emerald-300 transition-colors flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center mb-2">
                          <Sparkles className="w-5 h-5" />
                        </div>
                        <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900">
                          {formatMoney(
                            data.effectiveRateCpcMinor ??
                              data.adminPricing?.recommendedRateMinor ??
                              data.profile.base_rate_cpc_minor,
                            currency
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {data.tierConfig?.label || 'Particulier Simple'} ({data.tierConfig?.pricePercent ?? 100}%) ·{' '}
                          {data.profile.availability_slots_per_day} créneaux/j
                        </div>
                      </div>
                      <div className="flex items-center justify-between text-xs font-bold text-slate-800 w-full">
                        <span>Statut &amp; tarifs</span>
                        <ChevronRight className="w-4 h-4 text-slate-400" />
                      </div>
                    </button>
                  </div>

                  {/* Tier Qualification Shortcut Card */}
                  <div className="bg-white border border-slate-200 rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-2xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                        <Crown className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-xs font-extrabold text-slate-900">Statut Éditeur :</span>
                          <PublisherTierBadge
                            tier={data.tierConfig?.tierKey || 'standard'}
                            label={data.tierConfig?.label}
                            pricePercent={data.tierConfig?.pricePercent}
                          />
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5 truncate">
                          {data.profile.influencerStatus === 'pending_review'
                            ? 'Vérification en cours par l’équipe WhatsAds.'
                            : data.tierConfig?.tierKey === 'influencer'
                            ? 'Votre statut Influenceur Certifié augmente vos gains sur les campagnes.'
                            : 'Vous avez une forte audience ? Postulez au statut Micro-Créateur ou Influenceur Certifié.'}
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openInfluencerModal()}
                      className="px-3.5 py-2 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shrink-0"
                    >
                      {data.profile.influencerStatus === 'pending_review'
                        ? 'Voir mon dossier'
                        : 'Je suis Influenceur'}
                    </button>
                  </div>

                  {/* Per-Channel Opportunities & Missing Channels Prompt */}
                  {renderChannelOpportunityCard()}

                  {/* Synchronized Web Ads & Smart Links Summary Card */}
                  {webSummary && (
                    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0">
                          <Globe className="w-5 h-5" />
                        </div>
                        <div className="min-w-0">
                          <div className="text-xs font-extrabold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
                            <span>Sites Web &amp; SDK (/whatsads.js)</span>
                            <span className="px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 text-[10px] font-bold">
                              {webSummary.sitesCount} site(s)
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 tabular-nums">
                            {webSummary.views.toLocaleString('fr-FR')} vues · {webSummary.clicks.toLocaleString('fr-FR')} clics ·{' '}
                            <strong className="text-emerald-700 dark:text-emerald-300">
                              {formatMoney(webSummary.revenueMinor, currency)}
                            </strong>{' '}
                            (30j, consolidés dans Gains)
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setActiveTab('wallet')}
                          className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:border-emerald-400 cursor-pointer"
                        >
                          Voir Gains
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveTab('web_monetization')}
                          className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                        >
                          Gérer Sites Web
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Native 2x2 Action Tiles Grid (2 rows instead of 4 vertical rows on mobile) */}
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setCampaignFilter(proposedCount > 0 ? 'proposed' : 'all');
                        setActiveTab('campaigns');
                      }}
                      className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-col justify-between gap-2.5 text-left hover:bg-slate-50 active:scale-[0.99] transition-all min-w-0 shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                          <Megaphone className="w-4 h-4" />
                        </div>
                        {proposedCount > 0 ? (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[11px] font-mono font-bold shrink-0">
                            {proposedCount}
                          </span>
                        ) : (
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                          Propositions de campagnes
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {proposedCount > 0
                            ? `${proposedCount} offre(s) en attente`
                            : `${data.reservations.length} campagne(s) suivies`}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowAddChannelSheet(true)}
                      className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-col justify-between gap-2.5 text-left hover:bg-slate-50 active:scale-[0.99] transition-all min-w-0 shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
                          <Radio className="w-4 h-4" />
                        </div>
                        <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-lg shrink-0">
                          <Plus className="w-3 h-3" />
                          Ajouter
                        </span>
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                          Mes canaux connectés
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          {data.channels.length} canal(aux) · {data.profile.declared_audience_size.toLocaleString('fr-FR')}
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setMapDomainScope('all');
                        setMapBusinessId(undefined);
                        setActiveTab('traffic_map');
                      }}
                      className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-col justify-between gap-2.5 text-left hover:bg-slate-50 active:scale-[0.99] transition-all min-w-0 shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <div className="w-9 h-9 rounded-xl bg-slate-900 text-emerald-400 flex items-center justify-center shrink-0">
                          <Globe className="w-4 h-4" />
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                          Carte des visites en direct
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          Pays, villes &amp; vues en direct
                        </div>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveTab('contacts')}
                      className="bg-white border border-slate-200 rounded-2xl p-3 flex flex-col justify-between gap-2.5 text-left hover:bg-slate-50 active:scale-[0.99] transition-all min-w-0 shadow-2xs"
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                          <Users className="w-4 h-4" />
                        </div>
                        <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 leading-snug line-clamp-2">
                          Contacts &amp; Actions Annonces
                        </div>
                        <div className="text-[11px] text-slate-500 truncate mt-0.5">
                          Réseau WhatsApp &amp; réactivité
                        </div>
                      </div>
                    </button>

                    {!user.emailVerified && (
                      <button
                        type="button"
                        onClick={() => setActiveTab('profile')}
                        className="col-span-2 bg-amber-50/70 border border-amber-200 rounded-2xl min-h-[56px] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-amber-50"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                            <ShieldCheck className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-bold text-slate-900 truncate">Vérifier mon e-mail</div>
                            <div className="text-[11px] text-amber-800 truncate">
                              Débloquez les retraits prioritaires &amp; +10 pts Confiance
                            </div>
                          </div>
                        </div>
                        <ChevronRight className="w-4 h-4 text-amber-700 shrink-0" />
                      </button>
                    )}
                  </div>

                  {/* WhatsApp Calibration Link & Real Measured Audience Card */}
                  <WhatsAppCalibrationCard
                    publicName={data.profile.public_name}
                    countryCode={data.profile.country_code}
                    city={data.profile.city}
                    calibrationUrl={data.profile.calibrationUrl}
                    calibrationQrDataUrl={data.profile.calibrationQrDataUrl}
                    calibrationClicks={data.profile.calibrationClicks ?? 0}
                    calibratedAt={data.profile.calibratedAt}
                    measuredGeo={data.profile.measuredGeo || {}}
                    measuredHours={data.profile.measuredHours || {}}
                    audienceCountryWeights={data.profile.audienceCountryWeights || audienceCountryWeights}
                    effectiveCountryWeights={data.profile.effectiveCountryWeights}
                    realityMode={data.profile.realityMode}
                    onOpenQr={(title, qrDataUrl, shortUrl) => setQrSheetData({ title, qrDataUrl, shortUrl })}
                    onCopied={showSuccess}
                  />

                  {/* Interactive Weekly Slots Planner (08h-12h / 12h-18h / 18h-22h) */}
                  {slotsPlanner && slotsPlanner.days.length > 0 && (
                    <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-4 shadow-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                            <Calendar className="w-4 h-4 text-emerald-600" />
                            Planning des Créneaux de Diffusion
                          </h3>
                          <p className="text-[11px] text-slate-500">
                            Capacité déclarée : {slotsPlanner.slotsPerDay} créneau(x)/jour · Fenêtres optimales WhatsApp &amp; TikTok
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setActiveTab('campaigns')}
                          className="text-xs font-bold text-emerald-700 hover:underline"
                        >
                          Gérer mes campagnes
                        </button>
                      </div>

                      <div className="flex gap-1.5 overflow-x-auto pb-1">
                        {slotsPlanner.days.map((day, idx) => {
                          const totalItems = day.slots.reduce((s, sl) => s + sl.items.length, 0);
                          return (
                            <button
                              key={day.date}
                              type="button"
                              onClick={() => setSelectedPlannerDayIdx(idx)}
                              className={`px-3 py-2 rounded-xl border text-left shrink-0 transition-all ${
                                selectedPlannerDayIdx === idx
                                  ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                                  : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              <div className="text-[11px] font-bold capitalize">{day.label}</div>
                              <div className={`text-[10px] font-mono ${selectedPlannerDayIdx === idx ? 'text-emerald-100' : 'text-slate-500'}`}>
                                {totalItems > 0 ? `${totalItems} publication(s)` : 'Disponible'}
                              </div>
                            </button>
                          );
                        })}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {(slotsPlanner.days[selectedPlannerDayIdx]?.slots || []).map((slot) => (
                          <div key={slot.windowKey} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-extrabold text-slate-900">{slot.windowLabel}</span>
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600">
                                {slot.items.length} / {slotsPlanner.slotsPerDay}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500">{slot.description}</div>
                            {slot.items.length === 0 ? (
                              <div className="rounded-xl border border-dashed border-slate-300 bg-white/80 p-2.5 text-[11px] text-slate-400 text-center">
                                Créneau libre — prêt pour une nouvelle annonce
                              </div>
                            ) : (
                              <div className="space-y-1.5">
                                {slot.items.map((item) => (
                                  <div
                                    key={item.reservationId}
                                    className="rounded-xl bg-white border border-emerald-200 p-2.5 text-xs space-y-1"
                                  >
                                    <div className="font-bold text-slate-900 truncate">{item.campaignTitle}</div>
                                    <div className="flex items-center justify-between text-[10px] text-slate-500">
                                      <span className="uppercase font-mono">{item.channelType} · {item.billingModel}</span>
                                      <span className="font-mono font-bold text-emerald-700">
                                        {formatMoney(item.allocatedBudgetMinor, item.currency)}
                                      </span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: CAMPAIGNS */}
              {activeTab === 'campaigns' && (
                <div className="space-y-4">
                  {/* Native Segmented Filter */}
                  <div className="bg-slate-200/70 dark:bg-slate-800/90 dark:border dark:border-slate-700/80 p-1 rounded-2xl grid grid-cols-4 gap-1">
                    {(
                      [
                        { id: 'all', label: 'Toutes' },
                        { id: 'proposed', label: 'À valider' },
                        { id: 'active', label: 'Actives' },
                        { id: 'done', label: 'Finies' },
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setCampaignFilter(f.id)}
                        className={`min-h-[40px] rounded-xl text-xs font-bold transition-all ${
                          campaignFilter === f.id
                            ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-600 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <SmartFilterBar
                    query={campSearch}
                    onQueryChange={setCampSearch}
                    placeholder="Rechercher une campagne par titre, paiement (clic/contact/vente), texte..."
                    totalCount={data.reservations.length}
                    filteredCount={filteredReservations.length}
                    unitLabel="campagne(s)"
                    onReset={() => {
                      setCampSearch('');
                      setCampaignFilter('all');
                    }}
                  />

                  {renderChannelOpportunityCard()}

                  {filteredReservations.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center mx-auto">
                        <Megaphone className="w-6 h-6" />
                      </div>
                      <h3 className="text-sm font-bold text-slate-900">Aucune campagne dans cette vue</h3>
                      <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
                        {data.channels.length === 0
                          ? 'Vous n’avez encore ajouté aucun canal : sans canal actif, vous ne recevez les annonces d’aucune plateforme. Ajoutez vos canaux ci-dessus pour débloquer les annonces disponibles.'
                          : (data.channelOpportunities?.missingChannelsWithAdsCount || 0) > 0
                          ? `Vous recevez uniquement les campagnes liées à vos canaux actifs. ${data.channelOpportunities?.missingChannelsWithAdsCount} annonce(s) sont disponibles sur d’autres canaux à ajouter ci-dessus !`
                          : 'Ajoutez vos canaux et invitez vos amis à vous suivre pour recevoir de nouvelles propositions d’annonceurs.'}
                      </p>
                      <button
                        type="button"
                        onClick={() => openAddChannelForType(data.channelOpportunities?.channels.find((c) => !c.isConfiguredByPublisher && c.availableCount > 0)?.channelType || 'whatsapp_status')}
                        className="h-11 px-5 rounded-2xl bg-slate-900 text-white text-xs font-bold"
                      >
                        Ajouter un canal
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {filteredReservations.map((r) => {
                        const statusBadge = RESERVATION_STATUS_LABEL[r.status] || {
                          label: r.status,
                          cls: 'bg-slate-100 text-slate-700',
                        };
                        return (
                          <div key={r.id} className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4 shadow-xs">
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <h3 className="text-base font-extrabold text-slate-900 leading-snug">{r.campaign_title}</h3>
                                  {Number(r.is_flash_brief) === 1 && (
                                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 text-[10px] font-extrabold border border-amber-200">
                                      <Zap className="w-3 h-3 text-amber-600" />
                                      Flash Brief
                                    </span>
                                  )}
                                </div>
                                <p className="text-xs text-slate-500 mt-0.5">
                                  {r.billing_model} ·{' '}
                                  <span className="font-mono font-bold text-emerald-700">
                                    {formatMoney(r.unit_price_minor, r.currency)}
                                  </span>{' '}
                                  / action · Budget{' '}
                                  <span className="font-mono">{formatMoney(r.allocated_budget_minor, r.currency)}</span>
                                  {r.duration_days ? ` · Valable ${r.duration_days} j` : ''}
                                  {r.end_date ? ` (expire le ${formatDateTime(r.end_date)})` : ''}
                                </p>
                              </div>
                              <span className={`px-2.5 py-1 rounded-xl text-[11px] font-bold shrink-0 ${statusBadge.cls}`}>
                                {statusBadge.label}
                              </span>
                            </div>

                            {r.escrowReceipt && (
                              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 px-3.5 py-2 text-xs">
                                <div className="flex items-center gap-2 min-w-0">
                                  <Lock className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                                  <span className="font-bold text-emerald-950 truncate">
                                    Budget garanti &amp; bloqué sous séquestre ({formatMoney(r.escrowReceipt.campaignRemainingEscrowMinor, r.escrowReceipt.currency || r.currency)} restants)
                                  </span>
                                </div>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setEscrowReceiptModalData({
                                      campaignTitle: r.campaign_title,
                                      certificateCode: r.escrowReceipt!.certificateCode,
                                      campaignTotalEscrowMinor: r.escrowReceipt!.campaignTotalEscrowMinor,
                                      campaignRemainingEscrowMinor: r.escrowReceipt!.campaignRemainingEscrowMinor,
                                      publisherAllocatedMinor: r.escrowReceipt!.publisherAllocatedMinor,
                                      currency: r.escrowReceipt!.currency || r.currency,
                                      guaranteedStatus: r.escrowReceipt!.guaranteedStatus,
                                      isAdminSponsored: r.escrowReceipt!.isAdminSponsored,
                                    })
                                  }
                                  className="px-2.5 py-1 rounded-xl bg-white hover:bg-emerald-100 border border-emerald-300 text-emerald-800 font-bold text-[11px] shrink-0 transition-colors"
                                >
                                  Reçu de Séquestre ({r.escrowReceipt.certificateCode})
                                </button>
                              </div>
                            )}

                            {r.collectiveGoal && (
                              <div className="rounded-2xl bg-slate-50 border border-slate-200 px-3.5 py-2.5 space-y-1.5 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-bold text-slate-900">
                                    Objectif collectif{r.collectiveGoal.activePublishersCount > 1 ? ` · ${r.collectiveGoal.activePublishersCount} éditeurs en course` : ''}
                                  </span>
                                  <span className="font-mono font-bold text-emerald-700 tabular-nums">
                                    {r.collectiveGoal.targetViews > 0
                                      ? `${r.collectiveGoal.totalVerifiedViews.toLocaleString('fr-FR')} / ${r.collectiveGoal.targetViews.toLocaleString('fr-FR')} vues (${r.collectiveGoal.progressPercent}%)`
                                      : `${formatMoney(r.collectiveGoal.budgetSpentMinor, r.collectiveGoal.currency)} / ${formatMoney(r.collectiveGoal.budgetTotalMinor, r.collectiveGoal.currency)} (${r.collectiveGoal.progressPercent}%)`}
                                  </span>
                                </div>
                                <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                                  <div
                                    className="h-full bg-emerald-600 rounded-full transition-all"
                                    style={{ width: `${Math.min(100, Math.max(0, r.collectiveGoal.progressPercent))}%` }}
                                  />
                                </div>
                                <p className="text-[11px] text-slate-600 leading-snug">
                                  Clôture automatique dès atteinte de l’objectif : vous recevez exactement les gains de vos {r.collectiveGoal.targetViews > 0 ? 'vues' : 'actions'} validées jusqu’à la clôture.
                                  {r.collectiveGoal.solidarityHoldActive
                                    ? ` Partage équitable multi-éditeurs actif (${Math.round(r.collectiveGoal.solidarityRatio * 100)}% temporaire pendant encore ${r.collectiveGoal.graceHoursRemaining}h).`
                                    : ''}
                                </p>
                              </div>
                            )}

                            {/* Automatic Non-Modal Interactive Step-by-Step Mission Guide */}
                            {['accepted', 'published_declared'].includes(r.status) && (() => {
                              const kit = r.tiktokUgcKit || r.assistedSharePayload?.tiktokUgcKit || null;
                              const commentCode = r.tiktok_comment_code || kit?.tiktokCommentCode || null;
                              const isTikTokMission = r.channel_type === 'tiktok' || Boolean(r.assistedSharePayload?.isTikTok);
                              const isYouTubeMission = r.channel_type === 'youtube' || Boolean(r.assistedSharePayload?.isYouTube);
                              const isWhatsAppMission = !r.channel_type || r.channel_type === 'whatsapp_status' || r.channel_type === 'whatsapp_channel';
                              const isUgcBrief = isTikTokMission && kit?.tiktokBriefMode === 'creator_ugc';
                              const requiresDraft =
                                isTikTokMission &&
                                Boolean(kit?.tiktokUgcRequirePreApproval || r.creative?.tiktokUgcRequirePreApproval);
                              const draftStatus = r.ugc_draft_status || 'none';
                              const isPublished = r.status === 'published_declared';
                              const hasViewsProof =
                                Number(r.reported_views || 0) > 0 ||
                                Number(r.verified_views || 0) > 0 ||
                                Boolean(r.views_proof_url);
                              const manualDone = guideStepDoneMap[r.id] || {};

                              interface InteractiveMissionStep {
                                key: string;
                                title: string;
                                detail: string;
                                done: boolean;
                                blockedReason?: string;
                                actionLabel?: string;
                                onAction?: () => void;
                              }

                              const steps: InteractiveMissionStep[] = isTikTokMission
                                ? [
                                    {
                                      key: 'media_brief',
                                      title: isUgcBrief
                                        ? 'Lire le storyboard (3 scènes) & préparer la vidéo 9:16'
                                        : 'Télécharger la vidéo ou le visuel fourni',
                                      detail: isUgcBrief
                                        ? `Respectez le format (${kit?.tiktokUgcFormatLabel || 'UGC'}), durée ~${kit?.tiktokUgcDurationSec || 20}s et les consignes. Téléchargez les photos d’appui si fournies.`
                                        : 'Récupérez le média officiel ci-dessous pour le poster fidèlement sur votre compte TikTok.',
                                      done:
                                        Boolean(manualDone.media_brief) ||
                                        (requiresDraft && draftStatus !== 'none') ||
                                        isPublished,
                                      actionLabel: 'Voir le storyboard / brief',
                                      onAction: () => {
                                        markGuideStep(r.id, 'media_brief', true);
                                        setActiveTikTokTabs((prev) => ({ ...prev, [r.id]: 'storyboard' }));
                                      },
                                    },
                                    ...(requiresDraft
                                      ? [
                                          {
                                            key: 'draft_24h',
                                            title: 'Envoyer le brouillon privé (validation max 24h)',
                                            detail:
                                              draftStatus === 'approved'
                                                ? 'Brouillon approuvé par l’annonceur : vous êtes autorisé à publier sur TikTok.'
                                                : draftStatus === 'revision_requested'
                                                ? `Retouche demandée : ${r.ugc_draft_note || 'corrigez et renvoyez votre brouillon vidéo.'}`
                                                : draftStatus === 'submitted'
                                                ? 'Brouillon envoyé ! L’annonceur a 24h pour valider (auto-approbation passé ce délai). Attendez avant de poster sur TikTok.'
                                                : 'Obligatoire avant de publier sur TikTok : importez votre vidéo montée ici pour vérification.',
                                            done: draftStatus === 'approved' || isPublished,
                                            actionLabel: draftStatus === 'approved' ? 'Brouillon validé ✓' : 'Ouvrir Brouillon 24h',
                                            onAction: () => setActiveTikTokTabs((prev) => ({ ...prev, [r.id]: 'draft' })),
                                          },
                                        ]
                                      : []),
                                    {
                                      key: 'bio_sticker',
                                      title: 'Mettre le lien /t/... en bio & poser le Sticker QR',
                                      detail:
                                        'TikTok ne rend pas les liens cliquables en légende : collez votre lien /t/... dans votre bio TikTok et posez le Sticker PNG transparent sur la vidéo.',
                                      done: Boolean(manualDone.bio_sticker) || isPublished,
                                      actionLabel: 'Ouvrir Bio & Sticker QR',
                                      onAction: () => setActiveTikTokTabs((prev) => ({ ...prev, [r.id]: 'sticker' })),
                                    },
                                    ...(commentCode
                                      ? [
                                          {
                                            key: 'pin_comment',
                                            title: `Poster & épingler le 1er commentaire (${commentCode})`,
                                            detail:
                                              'Dès la mise en ligne sur TikTok, postez ce commentaire et épinglez-le manuellement tout en haut (TikTok bloque l’épinglage par API).',
                                            done: Boolean(manualDone.pin_comment) || isPublished,
                                            actionLabel:
                                              copiedId === `${r.id}-pin` ? 'Commentaire copié ✓' : 'Copier le 1er commentaire',
                                            onAction: () => {
                                              setActiveTikTokTabs((prev) => ({ ...prev, [r.id]: 'comment' }));
                                              if (r.assistedSharePayload) {
                                                void copyShareUrl(
                                                  `${r.id}-pin`,
                                                  kit?.tiktokCommentPinText ||
                                                    `📌 Offre officielle : lien dans ma bio 👆 ou code ${commentCode} sur WhatsApp !`
                                                );
                                              }
                                            },
                                          },
                                        ]
                                      : []),
                                    {
                                      key: 'publish_and_views',
                                      title: 'Confirmer la diffusion & associer la vidéo / vues',
                                      detail:
                                        requiresDraft && draftStatus !== 'approved'
                                          ? 'En attente de validation du brouillon 24h avant de confirmer la publication.'
                                          : 'Une fois en ligne sur TikTok, cliquez « Confirmer la diffusion effectuée », collez le lien public de la vidéo (ou OAuth) et déclarez vos vues + capture Analytics.',
                                      done: isPublished && hasViewsProof,
                                      blockedReason:
                                        requiresDraft && draftStatus !== 'approved'
                                          ? 'En attente de validation du brouillon 24h'
                                          : undefined,
                                      actionLabel: !isPublished
                                        ? requiresDraft && draftStatus !== 'approved'
                                          ? 'Brouillon requis'
                                          : 'Confirmer la diffusion'
                                        : 'Déclarer vues / OAuth',
                                      onAction: () => {
                                        if (!isPublished && !(requiresDraft && draftStatus !== 'approved')) {
                                          declarePublished(r.id);
                                        }
                                      },
                                    },
                                  ]
                                : isYouTubeMission
                                ? [
                                    {
                                      key: 'copy_kit',
                                      title: 'Ouvrir la vidéo YouTube & suivre le pack',
                                      detail: `Regardez la vidéo YouTube au moins ${ytProtectionRules.minWatchSeconds}s et réalisez les actions du pack (le CPV YouTube mesure la vidéo YouTube, jamais WhatsApp).`,
                                      done: Boolean(manualDone.copy_kit) || isPublished,
                                      actionLabel: 'Marquer comme fait',
                                      onAction: () => markGuideStep(r.id, 'copy_kit', !manualDone.copy_kit),
                                    },
                                    {
                                      key: 'retention_30d',
                                      title: `Conserver l’abonnement ${ytProtectionRules.retentionDays} jours`,
                                      detail: `Ne vous désabonnez pas avant ${ytProtectionRules.retentionDays} jours, sinon les gains sont récupérés automatiquement (-${ytProtectionRules.unsubscribePenaltyPts} pts de confiance).`,
                                      done: Boolean(manualDone.retention_30d) || isPublished,
                                      actionLabel: 'Compris ✓',
                                      onAction: () => markGuideStep(r.id, 'retention_30d', true),
                                    },
                                    {
                                      key: 'publish_and_views',
                                      title: 'Confirmer l’action & soumettre la preuve YouTube',
                                      detail:
                                        'Cliquez « Confirmer la diffusion effectuée », puis remplissez le bloc Vérification Action YouTube ci-dessous avec votre capture nette.',
                                      done: isPublished && hasViewsProof,
                                      actionLabel: !isPublished ? 'Confirmer la diffusion' : undefined,
                                      onAction: !isPublished ? () => declarePublished(r.id) : undefined,
                                    },
                                  ]
                                : isWhatsAppMission
                                ? [
                                    {
                                      key: 'copy_kit',
                                      title: 'Télécharger le visuel & copier le lien dédié',
                                      detail: 'Utilisez le média officiel ci-dessous sans modifier ni masquer le message ou votre lien /t/...',
                                      done: Boolean(manualDone.copy_kit) || isPublished,
                                      actionLabel: 'Marquer prêt',
                                      onAction: () => markGuideStep(r.id, 'copy_kit', !manualDone.copy_kit),
                                    },
                                    {
                                      key: 'share_confirm',
                                      title: 'Publier sur WhatsApp (20h–24h) & confirmer',
                                      detail:
                                        'Appuyez sur « Partager sur WhatsApp », gardez le statut visible 20h à 24h, puis cliquez immédiatement « Confirmer la diffusion effectuée ».',
                                      done: isPublished,
                                      actionLabel: !isPublished ? 'Confirmer la diffusion' : 'Diffusion confirmée ✓',
                                      onAction: !isPublished ? () => declarePublished(r.id) : undefined,
                                    },
                                    {
                                      key: 'views_proof',
                                      title: 'Envoyer la capture des vues après 20h–24h',
                                      detail:
                                        'Prenez une capture originale non retouchée montrant le compteur de vues exact, saisissez le chiffre et cliquez « Enregistrer vues ».',
                                      done: hasViewsProof,
                                    },
                                  ]
                                : [
                                    {
                                      key: 'copy_kit',
                                      title: 'Télécharger le visuel & copier le texte + lien /t/...',
                                      detail: `Préparez votre publication pour ${CHANNEL_META[r.channel_type || '']?.label || r.channel_type} avec le lien traçable fourni.`,
                                      done: Boolean(manualDone.copy_kit) || isPublished,
                                      actionLabel: 'Copier texte + lien',
                                      onAction: () => {
                                        if (r.assistedSharePayload) {
                                          void copyShareUrl(`${r.id}-post`, r.assistedSharePayload.shareText);
                                        }
                                      },
                                    },
                                    {
                                      key: 'share_confirm',
                                      title: 'Publier sur votre canal & confirmer la diffusion',
                                      detail:
                                        'Une fois le post publié (ou la balise installée pour un site web), cliquez sur « Confirmer la diffusion effectuée ».',
                                      done: isPublished,
                                      actionLabel: !isPublished ? 'Confirmer la diffusion' : 'Confirmée ✓',
                                      onAction: !isPublished ? () => declarePublished(r.id) : undefined,
                                    },
                                    {
                                      key: 'views_proof',
                                      title: 'Déclarer les vues & joindre une capture nette',
                                      detail: 'Indiquez vos vues obtenues et joignez la capture originale pour déclencher le suivi.',
                                      done: hasViewsProof,
                                    },
                                  ];

                              const completedCount = steps.filter((s) => s.done).length;
                              const nextStep = steps.find((s) => !s.done) || null;
                              const isExpanded =
                                guideExpandedMap[r.id] !== undefined
                                  ? guideExpandedMap[r.id]
                                  : r.status === 'accepted' || recentlyAcceptedId === r.id;

                              return (
                                <div
                                  className={`rounded-2xl border p-3.5 space-y-3 text-xs transition-all ${
                                    recentlyAcceptedId === r.id
                                      ? 'border-emerald-400 bg-emerald-50/90 ring-2 ring-emerald-200'
                                      : 'border-slate-200 bg-slate-50/90'
                                  }`}
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <BookOpen className="w-4 h-4 text-emerald-700 shrink-0" />
                                      <div className="min-w-0">
                                        <div className="font-extrabold text-slate-900 truncate">
                                          {recentlyAcceptedId === r.id
                                            ? 'Mission acceptée — Guide interactif pas-à-pas'
                                            : 'Guide interactif de la mission (étape par étape)'}
                                        </div>
                                        <div className="text-[11px] text-slate-600 truncate">
                                          {nextStep
                                            ? `Prochaine action : ${nextStep.title}`
                                            : 'Toutes les étapes sont complètes ✓'}
                                        </div>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0">
                                      <span className="font-mono text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-lg">
                                        {completedCount}/{steps.length}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setGuideExpandedMap((prev) => ({ ...prev, [r.id]: !isExpanded }))
                                        }
                                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-[11px] font-semibold text-slate-700"
                                      >
                                        {isExpanded ? 'Masquer' : 'Afficher le guide'}
                                      </button>
                                    </div>
                                  </div>

                                  <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                                    <div
                                      className="h-full bg-emerald-600 transition-all duration-300"
                                      style={{
                                        width: `${Math.round((completedCount / Math.max(1, steps.length)) * 100)}%`,
                                      }}
                                    />
                                  </div>

                                  {isExpanded && (
                                    <div className="space-y-2 pt-0.5">
                                      {steps.map((st, idx) => {
                                        const isNext = nextStep?.key === st.key;
                                        return (
                                          <div
                                            key={st.key}
                                            className={`rounded-xl border p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                                              st.done
                                                ? 'bg-white/70 border-emerald-200 text-slate-500'
                                                : isNext
                                                ? 'bg-white border-emerald-400 shadow-xs'
                                                : 'bg-white/80 border-slate-200'
                                            }`}
                                          >
                                            <button
                                              type="button"
                                              onClick={() => markGuideStep(r.id, st.key, !st.done)}
                                              className="flex items-start gap-2.5 text-left min-w-0 flex-1"
                                              title="Cliquer pour cocher / décocher manuellement cette étape"
                                            >
                                              <span
                                                className={`mt-0.5 w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-extrabold shrink-0 ${
                                                  st.done
                                                    ? 'bg-emerald-600 text-white'
                                                    : isNext
                                                    ? 'bg-slate-900 text-white'
                                                    : 'bg-slate-200 text-slate-700'
                                                }`}
                                              >
                                                {st.done ? <Check className="w-3 h-3" /> : idx + 1}
                                              </span>
                                              <div className="min-w-0">
                                                <div
                                                  className={`font-bold text-xs ${
                                                    st.done ? 'line-through text-slate-500' : 'text-slate-900'
                                                  }`}
                                                >
                                                  {st.title}
                                                </div>
                                                <p className="text-[11px] text-slate-600 leading-relaxed mt-0.5">
                                                  {st.detail}
                                                </p>
                                              </div>
                                            </button>
                                            {st.actionLabel && st.onAction && (
                                              <button
                                                type="button"
                                                disabled={Boolean(st.blockedReason)}
                                                onClick={st.onAction}
                                                className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold whitespace-nowrap shrink-0 self-start sm:self-center ${
                                                  st.blockedReason
                                                    ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                                                    : isNext
                                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                                    : 'bg-slate-100 hover:bg-slate-200 text-slate-800'
                                                }`}
                                              >
                                                {st.actionLabel}
                                              </button>
                                            )}
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}

                            {r.status !== 'proposed' && Number(r.duration_days || 1) > 1 && (
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-semibold ${
                                  Boolean(r.auto_renew)
                                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                    : 'bg-slate-50 border-slate-200 text-slate-600'
                                }`}>
                                  <RefreshCw className="w-3 h-3" />
                                  {Boolean(r.auto_renew)
                                    ? `Renouvellement auto 24h actif (${r.duration_days} j${r.assistedSharePayload?.renewalCount ? ` · Cycle #${r.assistedSharePayload.renewalCount}` : ''})`
                                    : `Renouvellement auto 24h désactivé (${r.duration_days} j)`}
                                </div>
                                {(r.status === 'accepted' || r.status === 'published_declared') && (
                                  <button
                                    type="button"
                                    onClick={() => toggleReservationAutoRenew(r.id, Boolean(r.auto_renew), r.duration_days)}
                                    className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 underline"
                                  >
                                    {Boolean(r.auto_renew) ? 'Désactiver' : 'Activer'}
                                  </button>
                                )}
                              </div>
                            )}

                            {(r.creative?.headline || r.creative?.mediaUrl || r.assistedSharePayload?.mediaUrl) && (() => {
                              const mediaUrl = r.creative?.mediaUrl || r.assistedSharePayload?.mediaUrl || '';
                              const isVideoMedia =
                                Boolean(mediaUrl) &&
                                (r.creative?.mediaType === 'video' || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(mediaUrl));
                              return (
                                <div className="bg-emerald-50/70 border border-emerald-200/70 rounded-2xl p-3.5 space-y-2.5">
                                  {r.creative?.headline && (
                                    <div className="text-xs font-bold text-slate-900">{r.creative.headline}</div>
                                  )}
                                  {r.creative?.bodyText && (
                                    <p className="text-xs text-slate-600 leading-relaxed">{r.creative.bodyText}</p>
                                  )}
                                  {mediaUrl && (
                                    <div className="rounded-xl border border-slate-200 bg-white p-2.5 space-y-2">
                                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                                        <span className="font-bold text-slate-800">
                                          {isVideoMedia ? 'Vidéo fournie par l’annonceur' : 'Visuel fourni par l’annonceur'}
                                        </span>
                                        <a
                                          href={mediaUrl}
                                          download
                                          target="_blank"
                                          rel="noreferrer"
                                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-bold"
                                        >
                                          <Download className="w-3 h-3" />
                                          {isVideoMedia ? 'Télécharger la vidéo' : 'Télécharger le visuel'}
                                        </a>
                                      </div>
                                      {isVideoMedia ? (
                                        <video
                                          src={mediaUrl}
                                          controls
                                          playsInline
                                          className="w-full max-h-64 rounded-lg bg-slate-950 object-contain"
                                        />
                                      ) : (
                                        <img
                                          src={mediaUrl}
                                          alt={r.creative?.headline || r.campaign_title}
                                          referrerPolicy="no-referrer"
                                          className="w-full max-h-56 rounded-lg object-contain bg-slate-100"
                                        />
                                      )}
                                    </div>
                                  )}
                                  {r.channel_type === 'tiktok' && (r.creative?.tiktokBriefMode === 'creator_ugc' || (r.creative?.tiktokUgcSourceAssets || []).length > 0) && (
                                    <div className="pt-2 border-t border-emerald-200/70 space-y-2 text-[11px] text-slate-700">
                                      <div className="font-bold text-slate-900">
                                        {r.creative?.tiktokBriefMode === 'creator_ugc' ? 'Brief Créateur (UGC)' : 'Ressources TikTok'}
                                        {' · '}
                                        {r.creative?.tiktokUgcDurationSec || 20}s
                                        {' · '}
                                        {r.creative?.tiktokUgcLanguage || 'Français'}
                                        {r.creative?.tiktokUgcRequirePreApproval ? ' · Validation brouillon 24h' : ''}
                                      </div>
                                      {r.creative?.tiktokUgcConditions && (
                                        <p className="text-slate-600 leading-relaxed">
                                          <strong>Consignes :</strong> {r.creative.tiktokUgcConditions}
                                        </p>
                                      )}
                                      {(r.creative?.tiktokUgcSourceAssets || []).length > 0 && (
                                        <div className="flex flex-wrap items-center gap-2">
                                          {(r.creative?.tiktokUgcSourceAssets || []).map((asset, idx) => (
                                            <a
                                              key={idx}
                                              href={asset.url}
                                              download
                                              target="_blank"
                                              rel="noreferrer"
                                              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 font-semibold"
                                            >
                                              <img src={asset.url} alt={asset.label || 'Photo'} className="w-5 h-5 rounded object-cover" />
                                              <span>Photo {idx + 1}</span>
                                              <Download className="w-3 h-3 text-slate-500" />
                                            </a>
                                          ))}
                                        </div>
                                      )}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}

                            {r.channel_type === 'youtube' && (() => {
                              const ytOrder = r.youtubeOrder;
                              const packLabel =
                                ytOrder?.packLabel ||
                                r.creative?.youtubePackLabel ||
                                'Pack YouTube Power-Boost';
                              const targetViews = Number(ytOrder?.targetViews ?? r.youtube_target_views ?? r.creative?.youtubeTargetViews ?? 0);
                              const targetSubs = Number(ytOrder?.targetSubscribers ?? r.youtube_target_subscribers ?? r.creative?.youtubeTargetSubscribers ?? 0);
                              const targetLikes = Number(ytOrder?.targetLikes ?? r.youtube_target_likes ?? r.creative?.youtubeTargetLikes ?? 0);
                              const targetComments = Number(ytOrder?.targetComments ?? r.youtube_target_comments ?? r.creative?.youtubeTargetComments ?? 0);
                              const instructionsList =
                                ytOrder?.instructions && ytOrder.instructions.length > 0
                                  ? ytOrder.instructions
                                  : [
                                      targetViews > 0
                                        ? `Regardez et faites regarder la vidéo YouTube au moins ${ytProtectionRules.minWatchSeconds} secondes (objectif campagne : ${targetViews.toLocaleString('fr-FR')} vues YT — CPV vidéo YouTube ≠ Statut WhatsApp).`
                                        : `Regardez la vidéo YouTube au moins ${ytProtectionRules.minWatchSeconds} secondes avant toute action.`,
                                      ...(targetSubs > 0
                                        ? [`Abonnement obligatoire à maintenir pendant minimum ${ytProtectionRules.retentionDays} jours (objectif : ${targetSubs.toLocaleString('fr-FR')} abonnés). Tout désabonnement < ${ytProtectionRules.retentionDays} jours entraîne récupération des gains + -${ytProtectionRules.unsubscribePenaltyPts} pts de Score de Confiance.`]
                                        : []),
                                      ...(targetLikes > 0
                                        ? [`Ajoutez un Like authentique sur la vidéo YouTube (objectif : ${targetLikes.toLocaleString('fr-FR')} likes).`]
                                        : []),
                                      ...(targetComments > 0
                                        ? [`Rédigez un commentaire pertinent et naturel en lien avec la vidéo (objectif : ${targetComments.toLocaleString('fr-FR')} commentaires).`]
                                        : []),
                                    ];

                              return (
                                <div className="rounded-2xl border border-rose-300 bg-rose-50/70 dark:bg-rose-950/30 dark:border-rose-800/70 p-3.5 space-y-3 text-xs">
                                  <div className="flex flex-wrap items-center justify-between gap-2">
                                    <div>
                                      <div className="font-extrabold text-rose-950 dark:text-rose-200">
                                        Mission YouTube Power-Boost — Ce que l’annonceur attend de vous
                                      </div>
                                      <div className="text-[11px] font-semibold text-rose-700 dark:text-rose-300 mt-0.5">
                                        {packLabel}
                                      </div>
                                    </div>
                                    <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded bg-rose-900 text-white">
                                      CPV Vidéo YouTube ≠ Statut WhatsApp
                                    </span>
                                  </div>

                                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                                    <div className={`rounded-xl border px-2.5 py-2 ${targetViews > 0 ? 'bg-white border-rose-200 text-slate-900' : 'bg-slate-50/70 border-slate-200 text-slate-400'}`}>
                                      <div className="text-[10px] font-medium">Vues vidéo ≥ {ytProtectionRules.minWatchSeconds}s</div>
                                      <div className="font-mono tabular-nums font-extrabold text-sm">
                                        {targetViews > 0 ? targetViews.toLocaleString('fr-FR') : 'Non requis'}
                                      </div>
                                    </div>
                                    <div className={`rounded-xl border px-2.5 py-2 ${targetSubs > 0 ? 'bg-white border-rose-200 text-slate-900' : 'bg-slate-50/70 border-slate-200 text-slate-400'}`}>
                                      <div className="text-[10px] font-medium">Abonnés ({ytProtectionRules.retentionDays}j)</div>
                                      <div className="font-mono tabular-nums font-extrabold text-sm">
                                        {targetSubs > 0 ? targetSubs.toLocaleString('fr-FR') : 'Non requis'}
                                      </div>
                                    </div>
                                    <div className={`rounded-xl border px-2.5 py-2 ${targetLikes > 0 ? 'bg-white border-rose-200 text-slate-900' : 'bg-slate-50/70 border-slate-200 text-slate-400'}`}>
                                      <div className="text-[10px] font-medium">Likes vidéo</div>
                                      <div className="font-mono tabular-nums font-extrabold text-sm">
                                        {targetLikes > 0 ? targetLikes.toLocaleString('fr-FR') : 'Non requis'}
                                      </div>
                                    </div>
                                    <div className={`rounded-xl border px-2.5 py-2 ${targetComments > 0 ? 'bg-white border-rose-200 text-slate-900' : 'bg-slate-50/70 border-slate-200 text-slate-400'}`}>
                                      <div className="text-[10px] font-medium">Commentaires</div>
                                      <div className="font-mono tabular-nums font-extrabold text-sm">
                                        {targetComments > 0 ? targetComments.toLocaleString('fr-FR') : 'Non requis'}
                                      </div>
                                    </div>
                                  </div>

                                  <div className="rounded-xl bg-white/90 border border-rose-200/80 p-2.5 space-y-1.5">
                                    <div className="text-[11px] font-bold text-slate-900">
                                      Actions exactes à réaliser pour valider votre rémunération :
                                    </div>
                                    <ol className="space-y-1 text-[11px] text-slate-700 list-decimal pl-4 leading-relaxed">
                                      {instructionsList.map((step, idx) => (
                                        <li key={idx}>{step}</li>
                                      ))}
                                    </ol>
                                  </div>

                                  <div className="rounded-xl border border-amber-300 bg-amber-50/90 px-2.5 py-2 text-[11px] text-amber-950 leading-relaxed">
                                    <strong>Règle Anti-Triche &amp; Désabonnement ({ytProtectionRules.retentionDays} jours) :</strong> le CPV s’applique uniquement aux vues sur la <strong>vidéo YouTube</strong> (≥ {ytProtectionRules.minWatchSeconds}s) et jamais sur votre Statut WhatsApp. En cas de désabonnement avant {ytProtectionRules.retentionDays} jours, les gains sont récupérés automatiquement et votre Score de Confiance perd <strong>{ytProtectionRules.unsubscribePenaltyPts} points</strong>.
                                  </div>
                                </div>
                              );
                            })()}

                            {r.status === 'proposed' && (
                              <div className="space-y-3">
                                {Number(r.duration_days || 1) > 1 && (
                                  <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-xs cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={Boolean(autoRenewChoices[r.id])}
                                      onChange={(e) =>
                                        setAutoRenewChoices((prev) => ({
                                          ...prev,
                                          [r.id]: e.target.checked,
                                        }))
                                      }
                                      className="mt-0.5 rounded text-emerald-600 focus:ring-emerald-500 shrink-0"
                                    />
                                    <span className="text-emerald-950 font-medium leading-snug">
                                      <strong>Renouvellement automatique ? (toutes les 24h)</strong> — L'annonce dure{' '}
                                      {r.duration_days} jours (&gt; 24h). Cochez pour renouveler automatiquement votre statut
                                      après chaque 24h jusqu'à expiration.
                                    </span>
                                  </label>
                                )}

                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  <button
                                    type="button"
                                    onClick={() => respondReservation(r.id, 'accept', r.duration_days)}
                                    className="h-12 w-full rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2"
                                  >
                                    <CheckCircle2 className="w-4 h-4" />
                                    Accepter l'offre
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => respondReservation(r.id, 'reject', r.duration_days)}
                                    className="h-12 w-full rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold"
                                  >
                                    Refuser
                                  </button>
                                </div>
                              </div>
                            )}

                            {r.assistedSharePayload && (
                              <div className="space-y-2.5 pt-2 border-t border-slate-100">
                                {r.channel_type === 'youtube' || r.assistedSharePayload.isYouTube ? (
                                  <div className="rounded-2xl border border-rose-500/40 bg-gradient-to-br from-slate-950 via-rose-950/40 to-slate-900 text-white p-3.5 space-y-2.5 text-xs">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-extrabold text-rose-300">
                                        YouTube Power-Boost · Vues Vidéo ≥ {ytProtectionRules.minWatchSeconds}s &amp; Actions {ytProtectionRules.retentionDays}j
                                      </span>
                                      <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-rose-500/20 border border-rose-400/30 text-rose-200">
                                        CPV Vidéo YouTube ≠ Statut WhatsApp
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-200 leading-relaxed">
                                      {r.assistedSharePayload.complianceNotice}
                                    </p>
                                    <div className="rounded-xl border border-rose-400/30 bg-rose-950/60 p-2.5 text-[11px] text-rose-100 leading-relaxed">
                                      <strong>Anti-Triche &amp; Pénalité de désabonnement ({ytProtectionRules.retentionDays} jours) :</strong> Si un utilisateur s’abonne pour toucher une rémunération puis se désabonne dans les <strong>{ytProtectionRules.retentionDays} jours</strong>, son Score de Confiance WhatsAds est rétrogradé (<strong>-{ytProtectionRules.unsubscribePenaltyPts} pts</strong>) et ses gains sont <strong>récupérés automatiquement</strong>.
                                    </div>
                                    {r.assistedSharePayload.youtubeChecklist && (
                                      <ul className="space-y-1 text-[11px] text-slate-200 list-disc pl-4">
                                        {r.assistedSharePayload.youtubeChecklist.map((step, sIdx) => (
                                          <li key={sIdx}>{step}</li>
                                        ))}
                                      </ul>
                                    )}
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      <button
                                        type="button"
                                        onClick={() => copyShareUrl(`${r.id}-ytscript`, r.assistedSharePayload!.shareText)}
                                        className="h-10 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
                                      >
                                        {copiedId === `${r.id}-ytscript` ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                        {copiedId === `${r.id}-ytscript` ? 'Lien & description copiés ✓' : 'Copier texte + lien YouTube'}
                                      </button>
                                      {(r.creative?.youtubeVideoUrl || r.creative?.destinationUrl) && (
                                        <a
                                          href={r.creative?.youtubeVideoUrl || r.creative?.destinationUrl}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="h-10 rounded-xl bg-white/10 hover:bg-white/20 border border-white/15 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                                        >
                                          <ExternalLink className="w-3.5 h-3.5" />
                                          Ouvrir la vidéo YouTube
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                ) : r.channel_type === 'tiktok' || r.assistedSharePayload.isTikTok ? (() => {
                                  const kit = r.tiktokUgcKit || r.assistedSharePayload?.tiktokUgcKit || null;
                                  const commentCode = r.tiktok_comment_code || kit?.tiktokCommentCode || null;
                                  const requiresPreApproval = Boolean(kit?.tiktokUgcRequirePreApproval || r.creative?.tiktokUgcRequirePreApproval);
                                  const defaultTab: 'storyboard' | 'sticker' | 'comment' | 'draft' =
                                    requiresPreApproval && r.ugc_draft_status !== 'approved'
                                      ? 'draft'
                                      : kit?.tiktokBriefMode === 'creator_ugc'
                                      ? 'storyboard'
                                      : 'sticker';
                                  const currentTab = activeTikTokTabs[r.id] || defaultTab;
                                  const draftStatus = r.ugc_draft_status || 'none';

                                  return (
                                    <div className="rounded-2xl border border-slate-800 bg-slate-950 text-white p-3.5 space-y-3 text-xs">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <div className="font-extrabold text-cyan-300">
                                          Kit Créateur TikTok
                                          <span className="font-normal text-slate-400">
                                            {' · '}
                                            {kit?.tiktokBriefMode === 'creator_ugc' ? 'Brief UGC' : 'Relais vidéo'}
                                          </span>
                                        </div>
                                        {commentCode && (
                                          <span className="font-mono text-[11px] text-emerald-300">
                                            Code : {commentCode}
                                          </span>
                                        )}
                                      </div>

                                      <div className="flex items-center gap-1 p-1 bg-slate-900 rounded-xl overflow-x-auto">
                                        <button
                                          type="button"
                                          onClick={() => setActiveTikTokTabs((prev) => ({ ...prev, [r.id]: 'storyboard' }))}
                                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                                            currentTab === 'storyboard' ? 'bg-white text-slate-950' : 'text-slate-300 hover:text-white'
                                          }`}
                                        >
                                          Storyboard (3 scènes)
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setActiveTikTokTabs((prev) => ({ ...prev, [r.id]: 'sticker' }))}
                                          className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                                            currentTab === 'sticker' ? 'bg-white text-slate-950' : 'text-slate-300 hover:text-white'
                                          }`}
                                        >
                                          Bio &amp; Sticker QR
                                        </button>
                                        {commentCode && (
                                          <button
                                            type="button"
                                            onClick={() => setActiveTikTokTabs((prev) => ({ ...prev, [r.id]: 'comment' }))}
                                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                                              currentTab === 'comment' ? 'bg-white text-slate-950' : 'text-slate-300 hover:text-white'
                                            }`}
                                          >
                                            1er Commentaire
                                          </button>
                                        )}
                                        {requiresPreApproval && (
                                          <button
                                            type="button"
                                            onClick={() => setActiveTikTokTabs((prev) => ({ ...prev, [r.id]: 'draft' }))}
                                            className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors ${
                                              currentTab === 'draft' ? 'bg-white text-slate-950' : 'text-slate-300 hover:text-white'
                                            }`}
                                          >
                                            Brouillon 24h
                                          </button>
                                        )}
                                      </div>

                                      {currentTab === 'storyboard' && (
                                        <div className="space-y-2">
                                          {(kit?.tiktokStoryboard || []).map((scene, sIdx) => (
                                            <div key={sIdx} className="rounded-xl bg-slate-900 border border-slate-800 p-2.5 space-y-1">
                                              <div className="flex items-center justify-between text-[11px] font-bold text-cyan-300">
                                                <span>{scene.label}</span>
                                                <span className="font-mono text-slate-400">{scene.time}</span>
                                              </div>
                                              <p className="text-[11px] text-slate-200 leading-relaxed">{scene.instruction}</p>
                                            </div>
                                          ))}
                                          {kit?.tiktokUgcConditions && (
                                            <p className="text-[11px] text-amber-300 leading-relaxed">
                                              Conditions : {kit.tiktokUgcConditions}
                                            </p>
                                          )}
                                        </div>
                                      )}

                                      {currentTab === 'sticker' && (
                                        <div className="space-y-2.5">
                                          <p className="text-[11px] text-slate-300 leading-relaxed">
                                            {r.assistedSharePayload.complianceNotice}
                                          </p>
                                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                            {r.assistedSharePayload.qrDataUrl && (
                                              <button
                                                type="button"
                                                disabled={downloadingStickerId === r.id}
                                                onClick={async () => {
                                                  setDownloadingStickerId(r.id);
                                                  try {
                                                    await downloadTikTokStickerPng({
                                                      qrDataUrl: r.assistedSharePayload!.qrDataUrl!,
                                                      commentCode,
                                                      brandName: r.creative?.brandName || r.campaign_title,
                                                    });
                                                    markGuideStep(r.id, 'bio_sticker', true);
                                                    showSuccess('Sticker PNG transparent téléchargé pour CapCut / TikTok.');
                                                  } catch {
                                                    setErr('Impossible de générer le Sticker PNG.');
                                                  } finally {
                                                    setDownloadingStickerId(null);
                                                  }
                                                }}
                                                className="h-10 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5"
                                              >
                                                <Download className="w-3.5 h-3.5" />
                                                {downloadingStickerId === r.id ? 'Préparation...' : 'Télécharger Sticker PNG'}
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              onClick={() => copyShareUrl(`${r.id}-script`, r.assistedSharePayload!.shareText)}
                                              className="h-10 px-3 rounded-xl bg-gradient-to-r from-cyan-400 via-white to-rose-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5"
                                            >
                                              {copiedId === `${r.id}-script` ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                                              {copiedId === `${r.id}-script` ? 'Légende copiée ✓' : 'Copier légende + bio'}
                                            </button>
                                          </div>
                                        </div>
                                      )}

                                      {currentTab === 'comment' && commentCode && (
                                        <div className="space-y-2.5">
                                          <div className="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-1.5">
                                            <div className="flex items-center justify-between text-[11px]">
                                              <span className="text-slate-400">Code à citer &amp; épingler :</span>
                                              <span className="font-mono font-extrabold text-emerald-300 text-sm">{commentCode}</span>
                                            </div>
                                            <p className="text-[11px] text-slate-200 leading-relaxed">
                                              {kit?.tiktokCommentPinText || `📌 Offre officielle : lien dans ma bio 👆 ou code ${commentCode} en DM/WhatsApp !`}
                                            </p>
                                          </div>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              copyShareUrl(
                                                `${r.id}-pin`,
                                                kit?.tiktokCommentPinText ||
                                                  `📌 Offre officielle : lien dans ma bio 👆 ou code ${commentCode} sur WhatsApp !`
                                              )
                                            }
                                            className="h-10 w-full rounded-xl bg-white hover:bg-slate-100 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5"
                                          >
                                            {copiedId === `${r.id}-pin` ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                                            {copiedId === `${r.id}-pin` ? 'Commentaire copié ✓' : 'Copier le 1er commentaire à épingler'}
                                          </button>
                                        </div>
                                      )}

                                      {currentTab === 'draft' && requiresPreApproval && (
                                        <div className="space-y-2.5">
                                          <div className="rounded-xl bg-slate-900 border border-slate-800 p-3 space-y-1.5 text-[11px]">
                                            <div className="font-bold text-white">
                                              Statut du brouillon :{' '}
                                              <span
                                                className={
                                                  draftStatus === 'approved'
                                                    ? 'text-emerald-400'
                                                    : draftStatus === 'revision_requested'
                                                    ? 'text-amber-300'
                                                    : draftStatus === 'submitted'
                                                    ? 'text-sky-300'
                                                    : 'text-slate-400'
                                                }
                                              >
                                                {draftStatus === 'approved'
                                                  ? 'Approuvé — vous pouvez publier sur TikTok ✓'
                                                  : draftStatus === 'revision_requested'
                                                  ? 'Retouche demandée par l’annonceur'
                                                  : draftStatus === 'submitted'
                                                  ? `En attente annonceur (auto-validé le ${formatDateTime(r.ugc_draft_auto_approve_at || '')})`
                                                  : 'En attente de votre vidéo brouillon'}
                                              </span>
                                            </div>
                                            {r.ugc_draft_note && (
                                              <p className="text-slate-300">Note : {r.ugc_draft_note}</p>
                                            )}
                                            {r.ugc_draft_video_url && (
                                              <video
                                                src={r.ugc_draft_video_url}
                                                controls
                                                playsInline
                                                className="w-full max-h-48 rounded-lg bg-black mt-2"
                                              />
                                            )}
                                          </div>
                                          {draftStatus !== 'approved' && (
                                            <div className="space-y-2">
                                              <input
                                                type="text"
                                                value={ugcDraftNotes[r.id] || ''}
                                                onChange={(e) =>
                                                  setUgcDraftNotes((prev) => ({ ...prev, [r.id]: e.target.value }))
                                                }
                                                placeholder="Note courte pour l’annonceur (optionnel)..."
                                                className="w-full h-9 px-3 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white placeholder:text-slate-500"
                                              />
                                              <label className="h-10 w-full rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5 cursor-pointer">
                                                <Upload className="w-4 h-4" />
                                                <span>
                                                  {uploadingUgcDraftId === r.id
                                                    ? 'Envoi vers Cloudflare R2...'
                                                    : draftStatus === 'none'
                                                    ? 'Envoyer mon brouillon vidéo (validation 24h)'
                                                    : 'Envoyer une nouvelle version vidéo'}
                                                </span>
                                                <input
                                                  type="file"
                                                  accept="video/*"
                                                  className="hidden"
                                                  disabled={uploadingUgcDraftId === r.id}
                                                  onChange={(e) => handleTikTokDraftUpload(r.id, e.target.files?.[0])}
                                                />
                                              </label>
                                            </div>
                                          )}
                                        </div>
                                      )}
                                    </div>
                                  );
                                })() : !r.channel_type || r.channel_type === 'whatsapp_status' || r.channel_type === 'whatsapp_channel' ? (
                                  <a
                                    href={r.assistedSharePayload.whatsappNativeShareUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="h-12 w-full rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold flex items-center justify-center gap-2"
                                  >
                                    <Share2 className="w-4 h-4" />
                                    Partager sur WhatsApp
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                ) : (
                                  <div className="rounded-2xl border border-blue-200 bg-blue-50/70 p-3.5 space-y-2.5 text-xs">
                                    <div className="flex items-center justify-between gap-2">
                                      <span className="font-extrabold text-blue-950">
                                        {r.channel_type === 'facebook'
                                          ? 'Kit Publication Facebook (Page / Groupe / Reels)'
                                          : `Kit Publication (${CHANNEL_META[r.channel_type]?.label || r.channel_type})`}
                                      </span>
                                      <span className="font-mono text-[10px] text-blue-700 font-bold uppercase">
                                        {r.channel_type}
                                      </span>
                                    </div>
                                    <p className="text-[11px] text-slate-700 leading-relaxed">
                                      {r.channel_type === 'facebook'
                                        ? 'Téléchargez le média ci-dessus (image ou vidéo), copiez le texte avec votre lien tracké (/t/...), puis publiez manuellement sur votre Page ou Groupe Facebook avant de confirmer la diffusion.'
                                        : r.assistedSharePayload.complianceNotice}
                                    </p>
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                      <button
                                        type="button"
                                        onClick={() => copyShareUrl(`${r.id}-post`, r.assistedSharePayload!.shareText)}
                                        className="h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                                      >
                                        {copiedId === `${r.id}-post` ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                                        {copiedId === `${r.id}-post` ? 'Texte + lien copiés ✓' : 'Copier texte + lien'}
                                      </button>
                                      {r.channel_type === 'facebook' && (
                                        <a
                                          href={`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(r.assistedSharePayload.trackingShortUrl)}&quote=${encodeURIComponent(r.assistedSharePayload.shareText)}`}
                                          target="_blank"
                                          rel="noreferrer"
                                          className="h-10 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                                        >
                                          <Share2 className="w-4 h-4" />
                                          Partager sur Facebook
                                          <ExternalLink className="w-3.5 h-3.5" />
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                )}

                                <div className="grid grid-cols-2 gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      copyShareUrl(r.id, r.assistedSharePayload!.trackingShortUrl)
                                    }
                                    className="h-11 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5"
                                  >
                                    {copiedId === r.id ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                                    {r.channel_type === 'tiktok' ? 'Copier lien bio' : 'Copier le lien'}
                                  </button>

                                  {r.assistedSharePayload.qrDataUrl ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setQrSheetData({
                                          title: r.campaign_title,
                                          qrDataUrl: r.assistedSharePayload!.qrDataUrl!,
                                          shortUrl: r.assistedSharePayload!.trackingShortUrl,
                                        })
                                      }
                                      className="h-11 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center justify-center gap-1.5"
                                    >
                                      <QrCode className="w-4 h-4" />
                                      {r.channel_type === 'tiktok' ? 'QR Vidéo' : 'Afficher QR Code'}
                                    </button>
                                  ) : (
                                    <div />
                                  )}
                                </div>

                                {r.assistedSharePayload.qrDataUrl && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setKitQrModalData({
                                        title: r.campaign_title,
                                        headline: r.creative?.headline,
                                        qrDataUrl: r.assistedSharePayload!.qrDataUrl!,
                                        shortUrl: r.assistedSharePayload!.trackingShortUrl,
                                      })
                                    }
                                    className="h-10 w-full rounded-2xl border border-emerald-200 bg-emerald-50/80 hover:bg-emerald-100 text-emerald-900 text-xs font-bold flex items-center justify-center gap-1.5"
                                  >
                                    <Store className="w-4 h-4 text-emerald-600" />
                                    Kit QR Boutique (Affiche comptoir O2O)
                                  </button>
                                )}

                                {r.status === 'accepted' && (() => {
                                  const draftPreApprovalPending =
                                    r.channel_type === 'tiktok' &&
                                    Boolean(r.tiktokUgcKit?.tiktokUgcRequirePreApproval || r.creative?.tiktokUgcRequirePreApproval) &&
                                    r.ugc_draft_status !== 'approved';
                                  return (
                                    <button
                                      type="button"
                                      disabled={draftPreApprovalPending}
                                      onClick={() => declarePublished(r.id)}
                                      className={`h-12 w-full rounded-2xl text-sm font-bold flex items-center justify-center gap-2 ${
                                        draftPreApprovalPending
                                          ? 'bg-slate-200 text-slate-500 cursor-not-allowed'
                                          : 'bg-slate-900 hover:bg-slate-800 text-white'
                                      }`}
                                    >
                                      <CheckCircle2 className="w-4 h-4" />
                                      {draftPreApprovalPending
                                        ? 'Validation brouillon 24h requise avant diffusion'
                                        : 'Confirmer la diffusion effectuée'}
                                    </button>
                                  );
                                })()}

                                <p className="text-[11px] text-slate-500 leading-relaxed">
                                  Lien dédié : <span className="font-mono text-slate-700">{r.assistedSharePayload.trackingShortUrl}</span>
                                </p>
                                {r.channel_type && r.channel_type !== 'whatsapp_status' && r.channel_type !== 'tiktok' && r.assistedSharePayload.impressionPixelUrl && (
                                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-[11px] space-y-1">
                                    <div className="font-semibold text-slate-700">
                                      Mesure automatique des vues (site web / canal externe) :
                                    </div>
                                    <div className="flex items-center justify-between gap-2">
                                      <code className="font-mono text-[10px] text-slate-600 break-all">
                                        {r.assistedSharePayload.impressionPixelHtml || r.assistedSharePayload.impressionPixelUrl}
                                      </code>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          copyShareUrl(
                                            `${r.id}-px`,
                                            r.assistedSharePayload!.impressionPixelHtml || r.assistedSharePayload!.impressionPixelUrl!
                                          )
                                        }
                                        className="shrink-0 px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 font-semibold hover:bg-slate-100"
                                      >
                                        {copiedId === `${r.id}-px` ? 'Copié ✓' : 'Copier balise'}
                                      </button>
                                    </div>
                                  </div>
                                )}
                              </div>
                            )}

                            {/* Views vs Clicks Performance & View Count Proof Submission */}
                            {['accepted', 'published_declared', 'completed'].includes(r.status) && (
                              <div className="pt-3 border-t border-slate-100 space-y-2.5 text-xs">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <div className="font-bold text-slate-800 flex items-center gap-1.5">
                                    <Eye className="w-3.5 h-3.5 text-emerald-600" />
                                    <span>Suivi Vues vs Clics</span>
                                  </div>
                                  <div className="font-mono tabular-nums text-[11px] text-slate-600">
                                    <strong>
                                      {(Math.max(r.verified_views || 0, r.tracked_impressions || 0) || r.reported_views || 0).toLocaleString('fr-FR')}
                                    </strong>{' '}
                                    vues{' '}
                                    {r.views_verification_status === 'verified' || (r.tracked_impressions || 0) > 0
                                      ? '(vérifiées)'
                                      : r.reported_views
                                      ? '(déclarées)'
                                      : ''}{' '}
                                    · <strong className="text-emerald-700">{r.validated_clicks || 0}</strong> clics validés
                                  </div>
                                </div>

                                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                                  <input
                                    type="number"
                                    min={1}
                                    value={viewsDrafts[r.id] ?? (r.reported_views ? String(r.reported_views) : '')}
                                    onChange={(e) => setViewsDrafts((prev) => ({ ...prev, [r.id]: e.target.value }))}
                                    placeholder="Nombre de vues obtenues (ex: 450)"
                                    className="sm:col-span-5 h-10 px-3 rounded-xl border border-slate-300 text-xs font-mono bg-white"
                                  />
                                  <label className="sm:col-span-4 h-10 px-3 rounded-xl border border-slate-300 bg-slate-50 hover:bg-slate-100 text-slate-700 text-[11px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer truncate">
                                    <Upload className="w-3.5 h-3.5 shrink-0" />
                                    <span className="truncate">
                                      {uploadingViewsProofId === r.id
                                        ? 'Envoi...'
                                        : viewsProofDrafts[r.id] || r.views_proof_url
                                        ? 'Capture prête ✓'
                                        : 'Capture vues'}
                                    </span>
                                    <input
                                      type="file"
                                      accept="image/*"
                                      className="hidden"
                                      onChange={(e) => handleViewsProofUpload(r.id, e.target.files?.[0])}
                                    />
                                  </label>
                                  <button
                                    type="button"
                                    onClick={() => submitReservationViews(r.id, r.reported_views, r.views_proof_url)}
                                    className="sm:col-span-3 h-10 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold whitespace-nowrap"
                                  >
                                    Enregistrer vues
                                  </button>
                                </div>
                                {r.channel_type === 'tiktok' && (
                                  <div className="space-y-3 pt-1">
                                    <input
                                      type="url"
                                      value={viewsDrafts[`${r.id}__video`] ?? ''}
                                      onChange={(e) =>
                                        setViewsDrafts((prev) => ({ ...prev, [`${r.id}__video`]: e.target.value }))
                                      }
                                      placeholder="Lien public de la vidéo TikTok (ex: https://www.tiktok.com/@compte/video/...)"
                                      className="w-full h-10 px-3 rounded-xl border border-slate-300 text-xs bg-white"
                                    />
                                    {r.campaign_id && (
                                      <TikTokConnectPanel
                                        mode="publisher"
                                        reservationId={r.id}
                                        campaignId={r.campaign_id}
                                        billingModel={r.billing_model}
                                        currency={r.currency}
                                        compact
                                        onUpdated={loadAll}
                                      />
                                    )}
                                  </div>
                                )}
                                {r.channel_type === 'youtube' && (
                                  <div className="rounded-2xl border border-rose-200 bg-rose-50/60 p-3.5 space-y-2.5 text-xs">
                                    <div className="flex flex-wrap items-center justify-between gap-2">
                                      <span className="font-extrabold text-rose-950">
                                        Vérification Action YouTube (Proof-of-Watch ≥ {ytProtectionRules.minWatchSeconds}s &amp; Verrou {ytProtectionRules.retentionDays}j)
                                      </span>
                                      <button
                                        type="button"
                                        onClick={async () => {
                                          try {
                                            const st = await apiRequest<{
                                              protections: Array<{
                                                id: string;
                                                action_type: string;
                                                watch_seconds: number;
                                                youtube_video_url: string | null;
                                                reward_minor: number;
                                                currency: string;
                                                status: string;
                                                lock_until: string;
                                                clawed_back_minor: number;
                                                penalty_trust_delta: number;
                                              }>;
                                            }>(`/api/v1/youtube/reservations/${r.id}/status`);
                                            setYtProtections((prev) => ({ ...prev, [r.id]: st.protections || [] }));
                                          } catch {}
                                        }}
                                        className="text-[11px] font-bold text-rose-800 hover:underline"
                                      >
                                        Voir verrous {ytProtectionRules.retentionDays}j
                                      </button>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                                      <select
                                        value={viewsDrafts[`${r.id}__yt_action`] || r.creative?.youtubeActionType || 'watch_and_sub'}
                                        onChange={(e) =>
                                          setViewsDrafts((prev) => ({ ...prev, [`${r.id}__yt_action`]: e.target.value }))
                                        }
                                        className="sm:col-span-4 h-10 px-2.5 rounded-xl border border-rose-200 bg-white text-xs font-semibold text-slate-900"
                                      >
                                        <option value="views_30s">Vue Vidéo ≥ {ytProtectionRules.minWatchSeconds}s</option>
                                        <option value="subscribe">Abonnement {ytProtectionRules.retentionDays}j</option>
                                        <option value="watch_and_sub">Vue ≥ {ytProtectionRules.minWatchSeconds}s + Abonnement</option>
                                        <option value="like">Like vidéo</option>
                                        <option value="comment">Commentaire qualifié</option>
                                      </select>
                                      <input
                                        type="number"
                                        min={ytProtectionRules.minWatchSeconds}
                                        value={viewsDrafts[`${r.id}__yt_secs`] ?? String(Math.max(35, ytProtectionRules.minWatchSeconds))}
                                        onChange={(e) =>
                                          setViewsDrafts((prev) => ({ ...prev, [`${r.id}__yt_secs`]: e.target.value }))
                                        }
                                        placeholder={`Durée vue (sec ≥ ${ytProtectionRules.minWatchSeconds})`}
                                        className="sm:col-span-3 h-10 px-2.5 rounded-xl border border-rose-200 bg-white text-xs font-mono"
                                      />
                                      <input
                                        type="url"
                                        value={viewsDrafts[`${r.id}__yt_url`] ?? (r.creative?.youtubeVideoUrl || '')}
                                        onChange={(e) =>
                                          setViewsDrafts((prev) => ({ ...prev, [`${r.id}__yt_url`]: e.target.value }))
                                        }
                                        placeholder="https://youtube.com/watch?v=..."
                                        className="sm:col-span-5 h-10 px-2.5 rounded-xl border border-rose-200 bg-white text-xs"
                                      />
                                    </div>
                                    <button
                                      type="button"
                                      disabled={ytSubmittingId === r.id}
                                      onClick={async () => {
                                        setErr(null);
                                        setYtSubmittingId(r.id);
                                        try {
                                          const actionType =
                                            viewsDrafts[`${r.id}__yt_action`] ||
                                            r.creative?.youtubeActionType ||
                                            'watch_and_sub';
                                          const watchSeconds = Number(
                                            viewsDrafts[`${r.id}__yt_secs`] ?? Math.max(35, ytProtectionRules.minWatchSeconds)
                                          );
                                          const youtubeVideoUrl =
                                            (viewsDrafts[`${r.id}__yt_url`] ?? r.creative?.youtubeVideoUrl ?? '').trim() ||
                                            undefined;
                                          const resYt = await apiRequest<{
                                            protectionId: string;
                                            lockUntil: string;
                                            antiCheatNotice: string;
                                            apiVerification?: { checked?: boolean; title?: string; viewCount?: number } | null;
                                          }>(`/api/v1/youtube/reservations/${r.id}/verify-action`, {
                                            method: 'POST',
                                            body: { actionType, watchSeconds, youtubeVideoUrl },
                                          });
                                          const apiTag = resYt.apiVerification?.checked && resYt.apiVerification?.title
                                            ? ` · Vidéo API v3 vérifiée (« ${resYt.apiVerification.title} »)`
                                            : '';
                                          showSuccess(
                                            `Action YouTube enregistrée (verrou ${ytProtectionRules.retentionDays}j jusqu’au ${formatDateTime(resYt.lockUntil)})${apiTag}.`
                                          );
                                          const st = await apiRequest<{
                                            protections: Array<{
                                              id: string;
                                              action_type: string;
                                              watch_seconds: number;
                                              youtube_video_url: string | null;
                                              reward_minor: number;
                                              currency: string;
                                              status: string;
                                              lock_until: string;
                                              clawed_back_minor: number;
                                              penalty_trust_delta: number;
                                            }>;
                                          }>(`/api/v1/youtube/reservations/${r.id}/status`);
                                          setYtProtections((prev) => ({ ...prev, [r.id]: st.protections || [] }));
                                        } catch (ytErr: unknown) {
                                          setErr(ytErr instanceof Error ? ytErr.message : 'Erreur vérification action YouTube.');
                                        } finally {
                                          setYtSubmittingId(null);
                                        }
                                      }}
                                      className="h-10 w-full rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-extrabold"
                                    >
                                      {ytSubmittingId === r.id
                                        ? 'Validation en cours...'
                                        : `Valider Proof-of-Watch (≥ ${ytProtectionRules.minWatchSeconds}s) & Activer Verrou ${ytProtectionRules.retentionDays}j`}
                                    </button>
                                    {ytProtections[r.id] && ytProtections[r.id].length > 0 && (
                                      <div className="space-y-1.5 pt-1">
                                        {ytProtections[r.id].map((p) => (
                                          <div
                                            key={p.id}
                                            className={`flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg border text-[11px] ${
                                              p.status === 'clawed_back' || p.status === 'unsubscribed_penalized'
                                                ? 'bg-rose-100 border-rose-300 text-rose-900'
                                                : 'bg-white border-rose-200 text-slate-800'
                                            }`}
                                          >
                                            <span className="font-mono font-bold">
                                              {p.action_type} · {p.watch_seconds}s
                                            </span>
                                            <span>
                                              {p.status === 'clawed_back' || p.status === 'unsubscribed_penalized'
                                                ? `Pénalisé (${p.penalty_trust_delta} pts · -${formatMoney(p.clawed_back_minor, p.currency)})`
                                                : `Verrou ${ytProtectionRules.retentionDays}j jusqu’au ${formatDateTime(p.lock_until)}`}
                                            </span>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                  </div>
                                )}
                                {(!r.channel_type || r.channel_type === 'whatsapp_status' || r.channel_type === 'youtube') &&
                                  r.campaign_id && (
                                  <WorthPublisherPanel
                                    reservationId={r.id}
                                    campaignId={r.campaign_id}
                                    campaignTitle={r.campaign_title}
                                    billingModel={r.billing_model}
                                    channelType={r.channel_type}
                                    currency={r.currency}
                                    creativeMediaUrl={r.creative?.mediaUrl}
                                    creative={r.creative}
                                    trackingShortUrl={r.assistedSharePayload?.trackingShortUrl}
                                    onSettled={loadAll}
                                  />
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* TAB: CONTACTS & APPROVED ADS ACTION ANALYTICS */}
              {activeTab === 'contacts' && (
                <PublisherContactsPanel onOpenSyncModal={() => setShowAddChannelSheet(true)} />
              )}

              {/* TAB 3: CHANNELS */}
              {activeTab === 'channels' && (
                <div className="space-y-4">
                  {renderChannelOpportunityCard()}

                  <TikTokConnectPanel mode="publisher" onUpdated={loadAll} />
                  <InstagramConnectPanel mode="publisher" onUpdated={loadAll} />
                  <YouTubeConnectPanel mode="publisher" onUpdated={loadAll} />

                  <button
                    type="button"
                    onClick={() => setShowAddChannelSheet(true)}
                    className="h-12 w-full rounded-2xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold flex items-center justify-center gap-2"
                  >
                    <Plus className="w-4 h-4" />
                    Ajouter un canal de diffusion
                  </button>

                  <SmartFilterBar
                    query={channelSearch}
                    onQueryChange={setChannelSearch}
                    placeholder="Rechercher un canal (WhatsApp, Telegram, Facebook, nom...)"
                    totalCount={data.channels.length}
                    filteredCount={filteredChannels.length}
                    unitLabel="canal(aux)"
                    onReset={() => setChannelSearch('')}
                  />

                  {filteredChannels.length === 0 ? (
                    <div className="bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
                      Aucun canal enregistré ou correspondant à votre recherche.
                    </div>
                  ) : (
                    <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden divide-y divide-slate-100">
                      {filteredChannels.map((ch) => {
                        const isWhatsappStatus = ch.channel_type === 'whatsapp_status';
                        const isWhatsappChannel = ch.channel_type === 'whatsapp_channel';
                        const isTiktok = ch.channel_type === 'tiktok';
                        const isYoutube = ch.channel_type === 'youtube';
                        const isTelegram = ch.channel_type === 'telegram';
                        const isFb = ch.channel_type === 'facebook';
                        const isIg = ch.channel_type === 'instagram';
                        const isChannelPaused = Boolean(channelStatus?.pausedChannels?.[ch.channel_type as ChannelType]);
                        const meta = CHANNEL_META[ch.channel_type] || {
                          label: ch.channel_type,
                          bg: 'bg-slate-100',
                          fg: 'text-slate-700',
                        };
                        return (
                          <div key={ch.id} className="min-h-[68px] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              {/* Official Brand Logo + Sub-Channel Badge */}
                              <div className="relative shrink-0">
                                <div className={`w-11 h-11 rounded-2xl ${meta.bg} ${meta.fg} flex items-center justify-center font-bold text-xs shadow-xs`}>
                                  {isWhatsappStatus || isWhatsappChannel ? 'WA' : isTiktok ? 'TT' : isYoutube ? 'YT' : isTelegram ? 'TG' : isFb ? 'FB' : isIg ? 'IG' : 'WEB'}
                                </div>
                                <span className="absolute -bottom-1 -right-1 px-1.5 py-0.5 rounded-md text-[9px] font-extrabold uppercase bg-slate-900 text-white shadow-xs">
                                  {isWhatsappStatus ? 'Statut' : isWhatsappChannel ? 'Chaîne' : isTiktok ? '9:16' : isYoutube ? 'Vidéo' : isTelegram ? 'Canal' : isFb ? 'Page' : isIg ? 'Profil' : 'Site'}
                                </span>
                              </div>
                              <div className="min-w-0">
                                <div className="text-sm font-bold text-slate-900 truncate">{ch.handle_or_name}</div>
                                <div className="text-xs text-slate-500 truncate flex items-center gap-1.5">
                                  <span>{meta.label}</span>
                                  <span aria-hidden="true">·</span>
                                  {isChannelPaused ? (
                                    <span className="text-amber-700 font-semibold">Canal mis en pause par l’admin</span>
                                  ) : (
                                    <span className="text-emerald-700 font-semibold">Vérifié actif</span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center gap-4 shrink-0">
                              <div className="text-right">
                                <div className="text-sm font-extrabold font-mono tabular-nums text-slate-900">
                                  {ch.declared_reach.toLocaleString('fr-FR')}
                                </div>
                                <div className="text-[11px] text-slate-400">portée déclarée</div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingChannelId(ch.id);
                                    setNewChannelType(ch.channel_type);
                                    setNewChannelName(ch.handle_or_name);
                                    setNewChannelReach(ch.declared_reach);
                                    try {
                                      const parsedMeta = ch.metadata_json ? JSON.parse(String(ch.metadata_json)) : {};
                                      setChannelMetaInput(parsedMeta);
                                    } catch {
                                      setChannelMetaInput({});
                                    }
                                    setShowAddChannelSheet(true);
                                  }}
                                  className="px-2.5 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700"
                                >
                                  Modifier
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteChannel(ch.id, ch.handle_or_name)}
                                  className="px-2.5 py-1.5 rounded-xl border border-rose-200 hover:bg-rose-50 text-xs font-semibold text-rose-700"
                                >
                                  Supprimer
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                  {/* Synchronized Websites from Publisher Web Center */}
                  <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden">
                    <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70">
                      <div className="flex items-center gap-2">
                        <Globe className="w-4 h-4 text-emerald-600" />
                        <span className="text-xs font-extrabold text-slate-900">
                          Sites Web synchronisés ({publisherWebsites.length})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setWebOnboardingFlow({ active: true });
                          setActiveTab('web_monetization');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                      >
                        + Ajouter un site Web
                      </button>
                    </div>
                    {publisherWebsites.length === 0 ? (
                      <div className="px-4 py-5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
                        <span>Aucun site Web configuré pour la monétisation /whatsads.js.</span>
                        <button
                          type="button"
                          onClick={() => {
                            setWebOnboardingFlow({ active: true });
                            setActiveTab('web_monetization');
                          }}
                          className="text-emerald-700 font-bold hover:underline cursor-pointer"
                        >
                          Configurer mon premier Site Web →
                        </button>
                      </div>
                    ) : (
                      <div className="divide-y divide-slate-100">
                        {publisherWebsites.map((site) => {
                          const isSuspended = site.status === 'suspended';
                          const isVerified = site.verificationStatus === 'verified' && site.status === 'active';
                          return (
                            <div key={site.id} className="min-h-[68px] px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="relative shrink-0">
                                  <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center font-bold text-xs shadow-xs">
                                    WEB
                                  </div>
                                  <span className="absolute -bottom-1 -right-1 px-1.5 py-0.5 rounded-md text-[9px] font-extrabold uppercase bg-slate-900 text-white shadow-xs">
                                    Site
                                  </span>
                                </div>
                                <div className="min-w-0">
                                  <div className="text-sm font-bold text-slate-900 truncate flex items-center gap-2">
                                    <span className="truncate">{site.siteName || site.domain}</span>
                                    {site.hasDirectDeal && (
                                      <span className="px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 text-[10px] font-bold shrink-0">
                                        Direct Deal
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-xs text-slate-500 truncate flex items-center gap-1.5">
                                    <span className="font-mono">{site.domain}</span>
                                    <span aria-hidden="true">·</span>
                                    {isSuspended ? (
                                      <span className="text-rose-700 font-semibold">Suspendu</span>
                                    ) : isVerified ? (
                                      <span className="text-emerald-700 font-semibold">Vérifié actif</span>
                                    ) : (
                                      <span className="text-amber-700 font-semibold">En attente</span>
                                    )}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-3 shrink-0">
                                <div className="text-right">
                                  <div className="text-sm font-extrabold font-mono tabular-nums text-slate-900">
                                    {site.qualityScore}/100
                                  </div>
                                  <div className="text-[11px] text-slate-400">score qualité</div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setActiveTab('web_monetization')}
                                  className="px-3 py-1.5 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-xs font-bold text-emerald-800 cursor-pointer"
                                >
                                  Gérer dans Sites Web
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Local Commerce Affiliate Hub for Publishers (ONLY place where commission % is displayed) */}
                  <PublisherLocalAffiliatePanel
                    onOpenTrafficMap={(bizId) => {
                      setMapDomainScope('local_commerce');
                      setMapBusinessId(bizId || 'ALL');
                      setActiveTab('traffic_map');
                    }}
                  />
                </div>
              )}

              {/* TAB 4: WALLET & BILAN FINANCIER ÉDITEUR */}
              {activeTab === 'wallet' && (
                <PublisherFinancialView
                  onOpenWithdrawSheet={openWithdrawSheet}
                  onMessage={showSuccess}
                  onError={(err) => setErr(err)}
                />
              )}

              {/* TAB: MONÉTISATION SITES WEB (V2) */}
              {activeTab === 'web_monetization' && (
                <Suspense fallback={<div className="py-12 text-center text-xs text-slate-500">Chargement Publisher Web Center…</div>}>
                  <LazyWebAdsPublisherPanel
                    currency={currency}
                    onboardingFlow={
                      webOnboardingFlow.active
                        ? {
                            active: true,
                            prefillDomain: webOnboardingFlow.prefillDomain,
                            prefillName: webOnboardingFlow.prefillName,
                            onFinishAndReturn: () => {
                              setWebOnboardingFlow({ active: false });
                              loadAll();
                              setActiveTab('channels');
                            },
                          }
                        : undefined
                    }
                  />
                </Suspense>
              )}

              {/* TAB: COMMUNITY & XP */}
              {activeTab === 'community' && (
                <CommunityWorkspacePanel mode="publisher" currency={currency} onWalletUpdated={loadAll} />
              )}

              {/* TAB 5: ASTUCES & IN-PUSH */}
              {activeTab === 'tips' && <TipsPanel />}

              {/* TAB: GUIDE ÉDITEUR & CRÉATEUR */}
              {activeTab === 'guide' && (
                <RoleGuidePanel
                  role="publisher"
                  onOpenBillingGuide={() => setActiveTab('billing_guide')}
                  onOpenAdvisor={onOpenAdvisor}
                  onNavigateTab={(t) => setActiveTab(t as PublisherAppTab)}
                />
              )}

              {/* TAB: EXPLICATION DES MODÈLES DE FACTURATION */}
              {activeTab === 'billing_guide' && <BillingModelsGuidePage userRole="publisher" />}

              {/* TAB 6: PROFILE & SETTINGS */}
              {activeTab === 'profile' && (
                <div className="space-y-4">
                  {/* Publisher Tier & "Je suis Influenceur" Card */}
                  {data && (
                    <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-sm font-extrabold text-slate-900">
                              Statut Éditeur &amp; Qualification Influenceur
                            </h3>
                            <PublisherTierBadge
                              tier={data.tierConfig?.tierKey || 'standard'}
                              label={data.tierConfig?.label}
                              pricePercent={data.tierConfig?.pricePercent}
                            />
                          </div>
                          <p className="text-xs text-slate-500">
                            Par défaut, chaque éditeur démarre au tarif{' '}
                            <strong className="text-slate-800">Particulier Simple (100%)</strong>. Si vous répondez aux
                            conditions WhatsAds, notre équipe peut certifier votre rang.
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => openInfluencerModal()}
                          className="px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 shrink-0 shadow-xs"
                        >
                          <Crown className="w-4 h-4" />
                          {data.profile.influencerStatus === 'pending_review'
                            ? 'Mettre à jour mon dossier'
                            : 'Je suis Influenceur / Créateur'}
                        </button>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                          <div className="text-[11px] text-slate-500">Multiplicateur tarifaire actuel</div>
                          <div className="text-base font-extrabold font-mono text-slate-900 mt-0.5">
                            {data.tierConfig?.pricePercent ?? 100}% du barème
                          </div>
                          <div className="text-[11px] text-emerald-700 font-semibold mt-0.5">
                            Gain par clic :{' '}
                            {formatMoney(
                              data.effectiveRateCpcMinor ??
                                data.adminPricing?.recommendedRateMinor ??
                                data.profile.base_rate_cpc_minor,
                              currency
                            )}
                          </div>
                        </div>

                        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                          <div className="text-[11px] text-slate-500">Commission plateforme</div>
                          <div className="text-base font-extrabold font-mono text-slate-900 mt-0.5">
                            {((data.tierConfig?.commissionBps ?? 1500) / 100).toFixed(1)}%
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Réduite pour les créateurs &amp; influenceurs certifiés
                          </div>
                        </div>

                        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                          <div className="text-[11px] text-slate-500">État de vérification</div>
                          <div className="text-sm font-extrabold text-slate-900 mt-0.5">
                            {data.profile.influencerStatus === 'pending_review'
                              ? 'En cours de vérification'
                              : data.profile.influencerStatus === 'approved'
                              ? 'Validé par WhatsAds'
                              : data.profile.influencerStatus === 'rejected'
                              ? 'Compléments requis'
                              : 'Statut standard actif'}
                          </div>
                          {data.profile.influencerReviewNote && (
                            <div className="text-[11px] text-slate-600 mt-0.5 line-clamp-2">
                              {data.profile.influencerReviewNote}
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Visual Verified Badge Progression Tracker */}
                      {data.verificationBadgeProgress && (
                        <div className="pt-3 border-t border-slate-100 space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <ShieldCheck className="w-4 h-4 text-emerald-600" />
                              <span className="text-xs font-extrabold text-slate-900">
                                Progression Badge Vérifié WhatsAds ({data.verificationBadgeProgress.passedCriteria}/{data.verificationBadgeProgress.totalCriteria})
                              </span>
                            </div>
                            <span className="text-[11px] font-mono font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                              {data.verificationBadgeProgress.currentStatus === 'verified'
                                ? 'Badge Vérifié Actif'
                                : `${data.verificationBadgeProgress.progressPercent}%`}
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-slate-100 overflow-hidden">
                            <div
                              className="h-full bg-emerald-600 rounded-full transition-all"
                              style={{ width: `${Math.min(100, data.verificationBadgeProgress.progressPercent)}%` }}
                            />
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                            {data.verificationBadgeProgress.criteria.map((c) => (
                              <div
                                key={c.key}
                                className={`p-2.5 rounded-2xl border flex items-start gap-2 ${
                                  c.passed
                                    ? 'bg-emerald-50/50 border-emerald-200 text-emerald-950'
                                    : 'bg-slate-50 border-slate-200 text-slate-700'
                                }`}
                              >
                                <CheckCircle2
                                  className={`w-4 h-4 shrink-0 mt-0.5 ${
                                    c.passed ? 'text-emerald-600' : 'text-slate-300'
                                  }`}
                                />
                                <div className="min-w-0">
                                  <div className="font-bold text-[11px]">{c.label}</div>
                                  <div className="text-[10px] text-slate-500">
                                    Actuel : <strong className="font-mono">{String(c.actual)}</strong> · Requis :{' '}
                                    <span className="font-mono">{String(c.required)}</span>
                                  </div>
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* VIP Tiers Comparison & Eligibility */}
                      {data.allTierConfigs && data.allTierConfigs.length > 0 && (
                        <div className="pt-3 border-t border-slate-100 space-y-2.5">
                          <div className="text-xs font-extrabold text-slate-900 flex items-center gap-1.5">
                            <Trophy className="w-4 h-4 text-amber-600" />
                            Paliers VIP Éditeurs &amp; Barèmes
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
                            {data.allTierConfigs.map((tier) => {
                              const isCurrent = data.tierConfig?.tierKey === tier.tierKey;
                              const elig = data.tierEligibility?.[tier.tierKey];
                              return (
                                <div
                                  key={tier.tierKey}
                                  className={`p-3 rounded-2xl border space-y-1.5 ${
                                    isCurrent
                                      ? 'border-emerald-500 bg-emerald-50/40 shadow-xs'
                                      : 'border-slate-200 bg-slate-50/60'
                                  }`}
                                >
                                  <div className="flex items-center justify-between gap-1">
                                    <span className="font-extrabold text-slate-900">{tier.label}</span>
                                    <span className="font-mono text-[11px] font-bold text-emerald-700">
                                      {tier.pricePercent}%
                                    </span>
                                  </div>
                                  <div className="text-[10px] text-slate-500">
                                    Audience min. {tier.minAudienceSize.toLocaleString('fr-FR')} · Score {tier.minTrustScore}+ · Commission {(tier.commissionBps / 100).toFixed(1)}%
                                  </div>
                                  <div className="text-[10px] font-bold">
                                    {isCurrent ? (
                                      <span className="text-emerald-700">Palier actuel</span>
                                    ) : elig?.eligibleForReview ? (
                                      <span className="text-blue-700">Éligible à l’audit VIP</span>
                                    ) : (
                                      <span className="text-slate-500">En progression</span>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Profile Settings Card */}
                  <form onSubmit={handleSaveProfile} className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-extrabold text-slate-900">Profil, Préférences &amp; Tarifs Éditeur</h3>
                        <p className="text-[11px] text-slate-500">
                          Ces informations servent à vous proposer des annonces adaptées à votre public, sans modifier vos campagnes en cours.
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setShowOnboardingModal(true)}
                          className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold"
                        >
                          Configurer mon public
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowTrustSheet(true)}
                          className="text-xs font-bold text-emerald-700 flex items-center gap-1 shrink-0"
                        >
                          <Award className="w-4 h-4" />
                          Score {scoreVal}/100
                        </button>
                      </div>
                    </div>

                    {/* Mobile-safe Avatar Preview & Upload Row */}
                    <div className="flex items-center justify-between gap-3 p-3 rounded-2xl bg-slate-50 border border-slate-200">
                      <div className="flex items-center gap-3 min-w-0">
                        {avatarUrl ? (
                          <img
                            src={avatarUrl}
                            alt={publicName || user.fullName}
                            className="w-12 h-12 rounded-2xl object-cover border border-slate-200 shrink-0"
                          />
                        ) : (
                          <div className="w-12 h-12 rounded-2xl bg-slate-900 text-white text-sm font-bold flex items-center justify-center shrink-0">
                            {initials}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-slate-900 truncate">Photo de profil / Avatar</div>
                          <div className="text-[11px] text-slate-500 truncate">PNG, JPG jusqu’à 15 Mo</div>
                        </div>
                      </div>
                      <label className="inline-flex items-center justify-center gap-1.5 h-10 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold cursor-pointer shrink-0 whitespace-nowrap">
                        <Upload className="w-3.5 h-3.5" />
                        <span>{uploadingAvatar ? '...' : 'Choisir photo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleUploadAvatar(f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:gap-3">
                      <div className="min-w-0">
                        <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-semibold text-slate-700 mb-1 leading-tight">
                          Nom public
                        </label>
                        <input
                          type="text"
                          value={publicName}
                          onChange={(e) => setPublicName(e.target.value)}
                          className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3.5"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-semibold text-slate-700 mb-1 leading-tight">
                          Pays principal
                        </label>
                        <select
                          value={countryCode}
                          onChange={(e) => {
                            const nextCode = e.target.value;
                            setCountryCode(nextCode);
                            const defPrefix = getDefaultPrefixForCountry(nextCode);
                            if (!contactCountryPrefixes.includes(defPrefix)) {
                              setContactCountryPrefixes([defPrefix, ...contactCountryPrefixes]);
                            }
                          }}
                          className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3.5 bg-white"
                        >
                          <optgroup label="Marchés principaux">
                            {PRIORITY_COUNTRIES.map((c) => (
                              <option key={c.countryCode} value={c.countryCode}>
                                {c.countryName} ({c.prefix})
                              </option>
                            ))}
                          </optgroup>
                          <optgroup label="Tous les autres pays (A–Z)">
                            {OTHER_COUNTRIES.map((c) => (
                              <option key={c.countryCode} value={c.countryCode}>
                                {c.countryName} ({c.prefix})
                              </option>
                            ))}
                          </optgroup>
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-semibold text-slate-700 mb-1 leading-tight">
                          Région / Dép.
                        </label>
                        <input
                          type="text"
                          value={region}
                          onChange={(e) => setRegion(e.target.value)}
                          placeholder="Ex: Littoral"
                          className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3.5"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-semibold text-slate-700 mb-1 leading-tight">
                          Ville
                        </label>
                        <input
                          type="text"
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="Ex: Cotonou"
                          className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3.5"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-semibold text-slate-700 mb-1 leading-tight">
                          Quartier
                        </label>
                        <input
                          type="text"
                          value={district}
                          onChange={(e) => setDistrict(e.target.value)}
                          placeholder="Ex: Akpakpa"
                          className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3.5"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-semibold text-slate-700 mb-1 leading-tight">
                          Lien de la photo (optionnel)
                        </label>
                        <input
                          type="text"
                          value={avatarUrl}
                          onChange={(e) => setAvatarUrl(e.target.value)}
                          placeholder="https://..."
                          className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3.5"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-semibold text-slate-700 mb-1 leading-tight">
                          Disponibilité
                        </label>
                        <select
                          value={availabilityHours}
                          onChange={(e) => setAvailabilityHours(e.target.value)}
                          className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3.5 bg-white"
                        >
                          {AVAILABILITY_HOURS_CATALOG.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="min-w-0">
                        <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-semibold text-slate-700 mb-1 leading-tight">
                          Créneaux / jour
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={20}
                          value={slotsPerDay}
                          onChange={(e) => setSlotsPerDay(Number(e.target.value))}
                          className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm font-mono border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3.5"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-semibold text-slate-700 mb-1 leading-tight">
                          Audience déclarée
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={declaredAudience}
                          onChange={(e) => setDeclaredAudience(Number(e.target.value))}
                          className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm font-mono border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3.5"
                        />
                      </div>
                      <div className="min-w-0">
                        <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-semibold text-slate-700 mb-1 leading-tight">
                          Gain par clic ({currency})
                        </label>
                        <input
                          type="number"
                          value={baseCpc}
                          readOnly
                          disabled
                          className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm font-mono border border-slate-200 bg-slate-100 text-slate-600 rounded-xl sm:rounded-2xl px-2.5 sm:px-3.5 cursor-not-allowed"
                        />
                      </div>
                      <div className="col-span-2 min-w-0">
                        <p className="text-[11px] text-slate-500 -mt-1 mb-2">
                          {data?.adminPricing
                            ? `Barème Admin (${data.adminPricing.minRateMinor} – ${data.adminPricing.maxRateMinor} ${data.adminPricing.currency} · Recommandé : ${data.adminPricing.recommendedRateMinor}).`
                            : 'Tarif configuré exclusivement par l’administrateur.'}
                        </p>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Présentation publique</label>
                        <input
                          type="text"
                          value={bio}
                          onChange={(e) => setBio(e.target.value)}
                          placeholder="Décrivez votre communauté et vos thématiques"
                          className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm border border-slate-300 rounded-xl sm:rounded-2xl px-3 sm:px-3.5"
                        />
                      </div>
                    </div>

                    {/* Multi-select Criteria Mirroring Onboarding Modal */}
                    <div className="space-y-4 border-t border-slate-100 pt-4">
                      <LocalContactPrefixAnalyzer
                        primaryCountryCode={countryCode}
                        contactCountryPrefixes={contactCountryPrefixes}
                        audienceCountryWeights={audienceCountryWeights}
                        onChange={(nextPrefixes, nextWeights) => {
                          setContactCountryPrefixes(nextPrefixes);
                          setAudienceCountryWeights(nextWeights);
                        }}
                      />

                      <div>
                        <div className="text-xs font-bold text-slate-800 mb-1.5">Langues parlées</div>
                        <div className="max-h-48 overflow-y-auto flex flex-wrap gap-1.5 p-1.5 bg-slate-50 border border-slate-200 rounded-xl">
                          {LANGUAGE_CATALOG.map((opt) => {
                            const active = languages.includes(opt.value);
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => toggleCriteriaItem(languages, opt.value, setLanguages)}
                                className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold border transition-colors ${
                                  active ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-200 text-slate-700 hover:border-emerald-300'
                                }`}
                              >
                                {opt.label} <span className="opacity-70 text-[9.5px]">({opt.nativeName})</span>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <div className="text-xs font-bold text-slate-800 mb-1.5">Catégories de contenu</div>
                        <div className="flex flex-wrap gap-1.5">
                          {CONTENT_CATEGORY_CATALOG.map((opt) => {
                            const active = categories.includes(opt.value);
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => toggleCriteriaItem(categories, opt.value, setCategories)}
                                className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold border ${
                                  active ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div>
                        <div className="text-xs font-bold text-slate-800 mb-1.5">Centres d’intérêt de l’audience</div>
                        <div className="flex flex-wrap gap-1.5">
                          {INTEREST_CATALOG.map((opt) => {
                            const active = interests.includes(opt.value);
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                onClick={() => toggleCriteriaItem(interests, opt.value, setInterests)}
                                className={`px-2.5 py-1 rounded-xl text-[11px] font-semibold border ${
                                  active ? 'bg-slate-900 border-slate-900 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <div>
                          <div className="text-xs font-bold text-slate-800 mb-1.5">Tranches d’âge</div>
                          <div className="flex flex-wrap gap-1.5">
                            {AGE_BRACKET_CATALOG.map((opt) => {
                              const active = ageBrackets.includes(opt.value);
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => toggleCriteriaItem(ageBrackets, opt.value, setAgeBrackets)}
                                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold border ${
                                    active ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <div className="text-xs font-bold text-slate-800 mb-1.5">Niveaux d’études</div>
                          <div className="flex flex-wrap gap-1.5">
                            {EDUCATION_LEVEL_CATALOG.map((opt) => {
                              const active = educationLevels.includes(opt.value);
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => toggleCriteriaItem(educationLevels, opt.value, setEducationLevels)}
                                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold border ${
                                    active ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <div className="text-xs font-bold text-slate-800 mb-1.5">Professions</div>
                          <div className="flex flex-wrap gap-1.5">
                            {PROFESSION_CATALOG.map((opt) => {
                              const active = professions.includes(opt.value);
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => toggleCriteriaItem(professions, opt.value, setProfessions)}
                                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold border ${
                                    active ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <div className="text-xs font-bold text-slate-800 mb-1.5">Formats publicitaires acceptés</div>
                          <div className="flex flex-wrap gap-1.5">
                            {AD_FORMAT_CATALOG.map((opt) => {
                              const active = acceptedFormats.includes(opt.value);
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => toggleCriteriaItem(acceptedFormats, opt.value, setAcceptedFormats)}
                                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold border ${
                                    active ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div>
                          <div className="text-xs font-bold text-slate-800 mb-1.5">Secteurs / Publicités refusées</div>
                          <div className="flex flex-wrap gap-1.5">
                            {REFUSED_CATEGORY_CATALOG.map((opt) => {
                              const active = refusedCategories.includes(opt.value);
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  onClick={() => toggleCriteriaItem(refusedCategories, opt.value, setRefusedCategories)}
                                  className={`px-2 py-1 rounded-lg text-[11px] font-semibold border ${
                                    active ? 'bg-rose-600 border-rose-600 text-white' : 'bg-slate-50 border-slate-200 text-slate-700'
                                  }`}
                                >
                                  {opt.label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                        <strong className="text-slate-800">Vie privée &amp; fonctionnement :</strong> les critères sensibles
                        (ethnie, religion) sont exclus par conformité. Vos préférences s’appliquent uniquement aux prochaines
                        campagnes sans toucher aux annonces déjà en cours.
                      </div>
                    </div>

                    {/* Profile Payout Method Configuration */}
                    <div className="border-t border-slate-100 pt-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                            <CreditCard className="w-4 h-4" />
                          </div>
                          <div>
                            <h4 className="text-xs font-extrabold text-slate-900">
                              Mode de paiement pour mes retraits
                            </h4>
                            <p className="text-[11px] text-slate-500">
                              Pré-sélectionné automatiquement lors de chaque demande de retrait (modifiable à tout moment).
                            </p>
                          </div>
                        </div>
                        {payoutAccount.trim() && (
                          <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 text-[10px] font-bold">
                            Configuré : {payoutProvider}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-3 sm:p-3.5 text-xs">
                        <div className="min-w-0">
                          <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-bold text-slate-700 mb-1 leading-tight">
                            Type de compte
                          </label>
                          <select
                            value={payoutMethodType}
                            onChange={(e) => {
                              const nextType = e.target.value as PayoutMethodType;
                              setPayoutMethodType(nextType);
                              if (nextType === 'bank_transfer') setPayoutProvider('Virement Bancaire (UEMOA / SEPA)');
                              else if (nextType === 'crypto_wallet') setPayoutProvider('USDC / USDT (Polygon / TRC20)');
                              else if (nextType === 'card') setPayoutProvider('Carte Visa / Mastercard');
                              else if (nextType === 'cash_pickup') setPayoutProvider('Western Union / MoneyGram');
                              else setPayoutProvider('MTN Mobile Money');
                            }}
                            className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3 bg-white font-semibold"
                          >
                            <option value="mobile_money">Mobile Money</option>
                            <option value="bank_transfer">Virement Bancaire (RIB / IBAN)</option>
                            <option value="crypto_wallet">Portefeuille numérique</option>
                            <option value="card">Carte Bancaire</option>
                            <option value="cash_pickup">Transfert Espèces / Guichet</option>
                          </select>
                        </div>

                        <div className="min-w-0">
                          <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-bold text-slate-700 mb-1 leading-tight">
                            Opérateur / Banque
                          </label>
                          {payoutMethodType === 'mobile_money' ? (
                            <select
                              value={payoutProvider}
                              onChange={(e) => setPayoutProvider(e.target.value)}
                              className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3 bg-white font-semibold"
                            >
                              <option value="MTN Mobile Money">MTN Mobile Money</option>
                              <option value="Moov Money / Flooz">Moov Money / Flooz</option>
                              <option value="Wave Mobile Money">Wave Mobile Money</option>
                              <option value="Orange Money">Orange Money</option>
                              <option value="Mixx by Yas / T-Money">Mixx by Yas / T-Money</option>
                              <option value="Celtiis Cash">Celtiis Cash</option>
                              <option value="Airtel Money">Airtel Money</option>
                            </select>
                          ) : (
                            <input
                              type="text"
                              value={payoutProvider}
                              onChange={(e) => setPayoutProvider(e.target.value)}
                              placeholder="Banque ou réseau"
                              className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3 bg-white font-semibold"
                            />
                          )}
                        </div>

                        <div className="min-w-0">
                          <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-bold text-slate-700 mb-1 leading-tight">
                            {payoutMethodType === 'bank_transfer'
                              ? 'IBAN / RIB'
                              : payoutMethodType === 'crypto_wallet'
                              ? 'Adresse de réception'
                              : 'Numéro / Compte'}
                          </label>
                          <input
                            type="text"
                            value={payoutAccount}
                            onChange={(e) => setPayoutAccount(e.target.value)}
                            placeholder={
                              payoutMethodType === 'bank_transfer'
                                ? 'BJ06 1001...'
                                : payoutMethodType === 'crypto_wallet'
                                ? '0x...'
                                : '+229 97 00 00 00'
                            }
                            className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3 bg-white font-mono"
                          />
                        </div>

                        <div className="min-w-0">
                          <label className="flex items-end min-h-[1.75rem] text-[11px] sm:text-xs font-bold text-slate-700 mb-1 leading-tight">
                            Titulaire du compte
                          </label>
                          <input
                            type="text"
                            value={payoutAccountName}
                            onChange={(e) => setPayoutAccountName(e.target.value)}
                            placeholder={publicName || user.fullName}
                            className="w-full min-w-0 h-10 sm:h-11 text-xs sm:text-sm border border-slate-300 rounded-xl sm:rounded-2xl px-2.5 sm:px-3 bg-white"
                          />
                        </div>
                      </div>
                      {payoutUpdatedAt && (
                        <p className="text-[11px] text-slate-400 font-mono">
                          Dernière mise à jour du mode de retrait : {formatDateTime(payoutUpdatedAt)}
                        </p>
                      )}
                    </div>

                    <button
                      type="submit"
                      className="h-12 w-full rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold"
                    >
                      Enregistrer mon profil et mes critères
                    </button>
                  </form>

                  {data && (
                    <WhatsAppCalibrationCard
                      publicName={data.profile.public_name}
                      countryCode={data.profile.country_code}
                      city={data.profile.city}
                      calibrationUrl={data.profile.calibrationUrl}
                      calibrationQrDataUrl={data.profile.calibrationQrDataUrl}
                      calibrationClicks={data.profile.calibrationClicks ?? 0}
                      calibratedAt={data.profile.calibratedAt}
                      measuredGeo={data.profile.measuredGeo || {}}
                      measuredHours={data.profile.measuredHours || {}}
                      audienceCountryWeights={data.profile.audienceCountryWeights || audienceCountryWeights}
                      effectiveCountryWeights={data.profile.effectiveCountryWeights}
                      realityMode={data.profile.realityMode}
                      onOpenQr={(title, qrDataUrl, shortUrl) => setQrSheetData({ title, qrDataUrl, shortUrl })}
                      onCopied={showSuccess}
                    />
                  )}

                  {/* Ma Vitrine Publique & Badge Certifié (Creator Benefits + 3-Step Guide) */}
                  {data && (
                    <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-4">
                      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-3">
                        <div>
                          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                            <Sparkles className="w-4 h-4 text-emerald-600" />
                            Ma Vitrine Publique &amp; Badge Certifié
                          </h3>
                          <p className="text-[11px] text-slate-500 mt-0.5">
                            Présentez votre profil professionnel aux annonceurs tout en protégeant vos coordonnées privées.
                          </p>
                        </div>
                        <div className="font-mono tabular-nums text-[11px] text-slate-600">
                          <span className="font-bold text-emerald-700">{data.profile.showcaseViews ?? 0}</span> vues vitrine ·{' '}
                          <span className="font-bold text-slate-900">{data.profile.badgeEmbedCount ?? 0}</span> affichages badge
                        </div>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                        <div className="p-3.5 rounded-2xl bg-emerald-50/50 border border-emerald-200 space-y-1.5">
                          <div className="font-extrabold text-emerald-950">Vos avantages directs</div>
                          <ul className="space-y-1 text-emerald-900 leading-relaxed">
                            <li>· Recevez davantage de demandes de sponsoring directes de marques locales et internationales.</li>
                            <li>· Prouvez votre fiabilité et votre audience réelle dès le premier regard, sans jamais exposer votre numéro ni vos contacts WhatsApp.</li>
                            <li>· Valorisez vos tarifs créateur grâce à un badge d’authenticité vérifiable en temps réel.</li>
                          </ul>
                        </div>

                        <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1.5">
                          <div className="font-extrabold text-slate-900">Comment faire (3 étapes simples)</div>
                          <ol className="space-y-1 text-slate-700 leading-relaxed">
                            <li>1. Personnalisez l’identifiant de votre vitrine ci-dessous et activez son affichage public.</li>
                            <li>2. Copiez le lien de votre vitrine et ajoutez-le dans votre bio WhatsApp, TikTok, Instagram ou YouTube.</li>
                            <li>3. Collez le code de votre badge certifié sur votre blog ou page web pour convertir vos visiteurs en commandes directes.</li>
                          </ol>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end text-xs">
                        <div className="sm:col-span-5">
                          <label className="block font-bold text-slate-700 mb-1">Lien personnalisé (/createur/...)</label>
                          <input
                            type="text"
                            value={publicSlugInput}
                            onChange={(e) => setPublicSlugInput(e.target.value)}
                            placeholder="mon-nom-createur"
                            className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono text-[11px]"
                          />
                        </div>
                        <div className="sm:col-span-4 flex items-center h-10">
                          <label className="inline-flex items-center gap-2 font-semibold text-slate-800 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={publicShowcaseEnabled}
                              onChange={(e) => setPublicShowcaseEnabled(e.target.checked)}
                              className="rounded text-emerald-600"
                            />
                            <span>Rendre ma vitrine publique</span>
                          </label>
                        </div>
                        <div className="sm:col-span-3">
                          <button
                            type="button"
                            disabled={savingShowcase}
                            onClick={() => void handleSaveShowcase()}
                            className="w-full h-10 px-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold"
                          >
                            {savingShowcase ? 'Enregistrement...' : 'Enregistrer vitrine'}
                          </button>
                        </div>
                      </div>

                      {publicSlugInput && (
                        <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
                          <button
                            type="button"
                            onClick={() => {
                              const url = `${window.location.origin}/createur/${encodeURIComponent(publicSlugInput)}`;
                              navigator.clipboard?.writeText(url).catch(() => {});
                              showSuccess('Lien de votre vitrine publique copié !');
                            }}
                            className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold inline-flex items-center gap-1.5"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            Copier lien Vitrine
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const origin = window.location.origin;
                              const snippet = `<a href="${origin}/createur/${encodeURIComponent(publicSlugInput)}" target="_blank" rel="noopener"><img src="${origin}/badge/${encodeURIComponent(publicSlugInput)}.svg" alt="Créateur Vérifié" /></a>`;
                              navigator.clipboard?.writeText(snippet).catch(() => {});
                              showSuccess('Code HTML de votre Badge Certifié copié !');
                            }}
                            className="h-9 px-3 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-800 font-bold inline-flex items-center gap-1.5"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            Copier code Badge vérifié
                          </button>
                          <a
                            href={`/createur/${encodeURIComponent(publicSlugInput)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="h-9 px-3 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 font-semibold inline-flex items-center gap-1"
                          >
                            Aperçu <ExternalLink className="w-3.5 h-3.5" />
                          </a>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Verified Performance, Active Channels Summary & Reputation History */}
                  {data && (
                    <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-5 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-extrabold text-slate-900">Performances vérifiées &amp; Historique</h3>
                        <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                          Statut : {data.profile.verification_status === 'verified' ? 'Vérifié' : 'En attente'}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                          <div className="text-[11px] text-slate-500">Clics validés</div>
                          <div className="text-base font-extrabold font-mono text-slate-900">
                            {data.verifiedMetrics?.validatedClicks ?? 0}
                          </div>
                        </div>
                        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                          <div className="text-[11px] text-slate-500">Contacts / Ventes</div>
                          <div className="text-base font-extrabold font-mono text-slate-900">
                            {data.verifiedMetrics?.validatedLeads ?? 0} / {data.verifiedMetrics?.validatedConversions ?? 0}
                          </div>
                        </div>
                        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                          <div className="text-[11px] text-slate-500">En cours (protégées)</div>
                          <div className="text-base font-extrabold font-mono text-emerald-700">
                            {data.verifiedMetrics?.activeReservationsCount ?? 0}
                          </div>
                        </div>
                        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                          <div className="text-[11px] text-slate-500">Canaux / Terminées</div>
                          <div className="text-base font-extrabold font-mono text-slate-900">
                            {data.channels.length} / {data.verifiedMetrics?.completedReservationsCount ?? 0}
                          </div>
                        </div>
                      </div>

                      {data.verificationBadgeProgress && (
                        <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900">
                              <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                              <span>Progression Badge « Vérifié » (Évaluation continue)</span>
                            </div>
                            <span className="font-mono text-[11px] font-bold text-emerald-700">
                              {data.verificationBadgeProgress.passedCriteria}/{data.verificationBadgeProgress.totalCriteria} critères ({data.verificationBadgeProgress.progressPercent}%)
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
                            <div
                              className="h-full bg-emerald-600 transition-all"
                              style={{ width: `${data.verificationBadgeProgress.progressPercent}%` }}
                            />
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                            {data.verificationBadgeProgress.criteria.map((cr) => (
                              <div
                                key={cr.key}
                                className={`rounded-xl border p-2.5 flex items-start justify-between gap-2 ${
                                  cr.passed
                                    ? 'bg-emerald-50/60 border-emerald-200 text-emerald-950'
                                    : 'bg-white border-slate-200 text-slate-700'
                                }`}
                              >
                                <div className="min-w-0">
                                  <div className="font-bold truncate">{cr.label}</div>
                                  <div className="text-[10px] text-slate-500 mt-0.5">{cr.detail}</div>
                                </div>
                                <span
                                  className={`font-mono font-bold shrink-0 ${
                                    cr.passed ? 'text-emerald-700' : 'text-amber-700'
                                  }`}
                                >
                                  {cr.actual}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {data.reputationHistory && data.reputationHistory.length > 0 && (
                        <div className="space-y-1.5 pt-1">
                          <div className="text-xs font-bold text-slate-800">Historique Score de Confiance</div>
                          <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl">
                            {data.reputationHistory.slice(0, 4).map((h) => (
                              <div key={h.id} className="px-3 py-2 flex items-center justify-between text-xs">
                                <span className="text-slate-600">{formatDateTime(h.computedAt)}</span>
                                <span className="font-mono font-bold text-emerald-700">{h.score}/100</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Language & Preferences */}
                  <div className="bg-white border border-slate-200 rounded-3xl p-5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center">
                        <Globe className="w-5 h-5" />
                      </div>
                      <div>
                        <div className="text-sm font-bold text-slate-900">Langue de l’application</div>
                        <div className="text-xs text-slate-500">Traduction automatique sans délai</div>
                      </div>
                    </div>
                    <LanguageSwitcher language={language} isAutoMode={isAutoLanguage} onChange={onLanguageChange} />
                  </div>

                  <div className="bg-white border border-slate-200 rounded-3xl p-5 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-2xl bg-slate-100 text-slate-700 flex items-center justify-center">
                        <Sparkles className="w-5 h-5 text-emerald-600" />
                      </div>
                      <div>
                        <div className="text-sm font-bold text-slate-900">Thème d’affichage</div>
                        <div className="text-xs text-slate-500">Clair, Sombre ou Auto (selon téléphone)</div>
                      </div>
                    </div>
                    <ThemeSwitcher />
                  </div>

                  {/* Security & Compliance */}
                  <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
                    <h3 className="text-sm font-extrabold text-slate-900">Sécurité & Vérification</h3>

                    <div className="space-y-2 pb-3 border-b border-slate-100 text-xs">
                      <div className="font-semibold text-slate-800">
                        Vérification de votre e-mail :{' '}
                        {user.email.endsWith('@mobile.whatsads.com')
                          ? 'Compte inscrit par téléphone'
                          : user.emailVerified
                          ? `Vérifié (${user.email})`
                          : 'En attente'}
                      </div>
                      {!user.emailVerified && !user.email.endsWith('@mobile.whatsads.com') && (
                        <div className="flex flex-col sm:flex-row gap-2">
                          <input
                            type="text"
                            value={otpInput}
                            onChange={(e) => setOtpInput(e.target.value)}
                            placeholder="Code à 6 chiffres"
                            className="flex-1 h-11 font-mono border border-slate-300 rounded-2xl px-3.5"
                          />
                          <button
                            type="button"
                            onClick={handleVerifyOtp}
                            className="h-11 px-4 rounded-2xl bg-emerald-600 text-white font-bold"
                          >
                            Valider le code
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="space-y-2 pb-3 border-b border-slate-100 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-slate-800">
                            Téléphone mobile réel (Badge SIM optionnel) :{' '}
                            {user.phoneVerified ? (
                              <span className="text-emerald-700 font-bold">Certifié ({user.phone || 'Mobile SIM'})</span>
                            ) : (
                              <span className="text-slate-600 font-semibold">Optionnel</span>
                            )}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            La vérification de votre numéro mobile vous permet d’obtenir le badge de profil certifié.
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setPhoneCertReason(
                              user.phoneVerified
                                ? 'Mettez à jour votre numéro mobile SIM (vérification unique par SMS).'
                                : 'Certifiez votre numéro mobile réel par SMS OTP unique (5 min) pour obtenir le badge SIM vérifiée.'
                            );
                            setShowPhoneCertModal(true);
                          }}
                          className="h-10 px-3.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold"
                        >
                          {user.phoneVerified ? 'Mettre à jour' : 'Certifier mon mobile'}
                        </button>
                      </div>
                    </div>

                    <div className="space-y-2 pb-3 border-b border-slate-100 text-xs">
                      <div className="font-semibold text-slate-800">
                        Double protection du compte : {user.mfaEnabled ? 'Activée' : 'Désactivée'}
                      </div>
                      {!user.mfaEnabled && !mfaSetup && (
                        <button
                          type="button"
                          onClick={handleSetupMfa}
                          className="h-11 px-4 rounded-2xl bg-slate-900 text-white font-bold"
                        >
                          Activer la double protection
                        </button>
                      )}
                      {mfaSetup && (
                        <div className="space-y-2 bg-slate-50 border border-slate-200 rounded-2xl p-3">
                          <div>Clé de sécurité : <span className="font-mono font-bold">{mfaSetup.secret}</span></div>
                          <div className="text-slate-500">Code actuel : <span className="font-mono">{mfaSetup.currentVerificationHint}</span></div>
                          <div className="flex gap-2">
                            <input
                              type="text"
                              value={mfaCode}
                              onChange={(e) => setMfaCode(e.target.value)}
                              placeholder="Code 6 chiffres"
                              className="flex-1 h-11 font-mono border border-slate-300 rounded-2xl px-3"
                            />
                            <button
                              type="button"
                              onClick={handleEnableMfa}
                              className="h-11 px-4 rounded-2xl bg-emerald-600 text-white font-bold"
                            >
                              Activer
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={handleExportData}
                        className="h-11 w-full rounded-2xl border border-slate-200 hover:bg-slate-50 text-xs font-bold text-slate-800 flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5 shrink-0" />
                        <span>Télécharger mes données</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleExportPdf}
                        className="h-11 w-full rounded-2xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center justify-center gap-1.5 whitespace-nowrap"
                      >
                        <Download className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                        <span>Télécharger en PDF</span>
                      </button>
                    </div>
                  </div>

                  {/* Mobile / App Logout CTA */}
                  <button
                    type="button"
                    onClick={handleConfirmLogout}
                    className="h-12 w-full rounded-2xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-700 text-sm font-bold flex items-center justify-center gap-2"
                  >
                    <LogOut className="w-4 h-4" />
                    Déconnexion
                  </button>
                </div>
              )}

              {/* TAB 7: CARTE TRAFIC MONDE */}
              {activeTab === 'traffic_map' && (
                <WorldTrafficMap
                  liveIncomingEvent={liveTrackingEvent}
                  compactMobile
                  initialDomainScope={mapDomainScope}
                  initialCampaignId={mapBusinessId}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* FIXED MOBILE BOTTOM TAB BAR (5 primary tabs + 6th 3-dot Plus dropdown) */}
      <nav
        aria-label="Navigation principale éditeur"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-slate-200/90 px-1 flex items-center justify-around"
      >
        {mobilePrimaryTabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                if (t.id === 'traffic_map') {
                  setMapDomainScope('all');
                  setMapBusinessId(undefined);
                }
                setActiveTab(t.id);
                setShowMoreNavMenu(false);
              }}
              className={`relative flex-1 h-12 flex flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors ${
                active ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              <div className="relative">
                <Icon className={`w-5 h-5 ${active ? 'stroke-[2.5]' : ''}`} />
                {t.badge ? (
                  <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-4 px-1 rounded-full bg-emerald-600 text-white text-[9px] font-mono font-bold flex items-center justify-center">
                    {t.badge}
                  </span>
                ) : null}
              </div>
              <span className={`text-[10px] leading-none truncate max-w-full ${active ? 'font-extrabold' : 'font-medium'}`}>
                {t.label}
              </span>
            </button>
          );
        })}

        {/* 6th slot: 3-dot Plus button opening dropdown with the 3 supplementary menus (Canaux, Astuces, Map Tracking Trafic) */}
        <button
          type="button"
          onClick={() => setShowMoreNavMenu((prev) => !prev)}
          aria-expanded={showMoreNavMenu}
          aria-label="Plus de menus"
          className={`relative flex-1 h-12 flex flex-col items-center justify-center gap-0.5 rounded-2xl transition-colors ${
            showMoreNavMenu || mobileExtraTabs.some((t) => t.id === activeTab)
              ? 'text-emerald-700'
              : 'text-slate-500'
          }`}
        >
          <MoreHorizontal className="w-5 h-5" />
          <span
            className={`text-[10px] leading-none ${
              showMoreNavMenu || mobileExtraTabs.some((t) => t.id === activeTab) ? 'font-extrabold' : 'font-medium'
            }`}
          >
            Plus
          </span>
        </button>
      </nav>

      {/* DROPDOWN MENU FROM 3-DOT "PLUS" BUTTON (3 supplementary tabs including Map Tracking Trafic) */}
      {showMoreNavMenu && (
        <>
          <div
            className="md:hidden fixed inset-0 z-40 bg-slate-950/25 backdrop-blur-[1px]"
            onClick={() => setShowMoreNavMenu(false)}
          />
          <div
            role="menu"
            aria-label="Menus supplémentaires"
            className="md:hidden fixed bottom-[72px] right-3 z-50 w-72 max-w-[calc(100vw-24px)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden animate-in fade-in"
          >
            <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-slate-800/80 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between">
              <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200 uppercase tracking-wider">
                Menus supplémentaires
              </span>
              <button
                type="button"
                onClick={() => setShowMoreNavMenu(false)}
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg"
                aria-label="Fermer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 p-1.5">
              {mobileExtraTabs.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      if (t.id === 'traffic_map') {
                        setMapDomainScope('all');
                        setMapBusinessId(undefined);
                      }
                      setActiveTab(t.id);
                      setShowMoreNavMenu(false);
                    }}
                    className={`w-full min-h-[46px] px-3 rounded-xl flex items-center justify-between text-xs font-bold transition-colors ${
                      active ? 'bg-emerald-50 text-emerald-800' : 'text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className={`w-4 h-4 ${active ? 'text-emerald-600' : 'text-slate-500'}`} />
                      <span>{t.label}</span>
                    </span>
                    {active && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px]">
                        Actif
                      </span>
                    )}
                  </button>
                );
              })}
              {onOpenAdvisor && (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setShowMoreNavMenu(false);
                    onOpenAdvisor();
                  }}
                  className="w-full min-h-[46px] px-3 rounded-xl flex items-center justify-between text-xs font-bold text-emerald-800 bg-emerald-50/70 hover:bg-emerald-100 transition-colors"
                >
                  <span className="flex items-center gap-2.5">
                    <Bot className="w-4 h-4 text-emerald-600" />
                    <span>Conseiller WhatsAds (24/7)</span>
                  </span>
                  {advisorUnread && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px]">
                      Nouveau
                    </span>
                  )}
                </button>
              )}
            </div>
            <div className="p-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40 flex flex-wrap items-center justify-between gap-2">
              <ThemeSwitcher variant="drawer" />
              <PWAInstallButton compact />
            </div>
          </div>
        </>
      )}

      {/* TRANSPARENT FROSTED MODAL: CHANNEL OPPORTUNITIES & MISSING CHANNELS */}
      {showChannelOpportunityModal && data?.channelOpportunities && (() => {
        const opp = data.channelOpportunities;
        const configuredCount = opp.configuredChannelsCount;
        const missingChannels = opp.channels.filter((c) => !c.isConfiguredByPublisher);
        const activeLabels = opp.channels.filter((c) => c.isConfiguredByPublisher).map((c) => c.label);

        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-md flex items-end sm:items-center justify-center p-3 sm:p-4"
            onClick={(e) => {
              if (e.target === e.currentTarget) setShowChannelOpportunityModal(false);
            }}
          >
            <div className="w-full sm:max-w-2xl bg-white/95 dark:bg-slate-900/92 backdrop-blur-xl border border-white/50 dark:border-slate-700/80 rounded-t-3xl sm:rounded-3xl p-5 pb-7 max-h-[88vh] overflow-y-auto shadow-2xl space-y-4">
              <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />

              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1.5 min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg text-[11px] font-extrabold ${
                        configuredCount === 0
                          ? 'bg-amber-200/90 text-amber-950 dark:bg-amber-900/70 dark:text-amber-200'
                          : 'bg-emerald-600 text-white'
                      }`}
                    >
                      <Radio className="w-3 h-3" />
                      {configuredCount === 0
                        ? '0 canal configuré · Aucune annonce reçue'
                        : `${configuredCount} canal(aux) actif(s)`}
                    </span>
                    {opp.missingChannelsWithAdsCount > 0 && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-slate-900 text-emerald-300 text-[11px] font-extrabold">
                        <Sparkles className="w-3 h-3" />
                        +{opp.missingChannelsWithAdsCount} annonce(s) à débloquer
                      </span>
                    )}
                  </div>

                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                    {configuredCount === 0
                      ? 'Ajoutez vos canaux pour commencer à recevoir des annonces'
                      : missingChannels.length > 0
                      ? opp.missingChannelsWithAdsCount > 0
                        ? `Ajoutez les canaux manquants pour recevoir +${opp.missingChannelsWithAdsCount} annonce(s) disponible(s)`
                        : 'Ajoutez d’autres canaux et invitez vos amis pour recevoir plus d’annonces'
                      : 'Tous les types de canaux sont actifs · Développez votre audience'}
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={() => setShowChannelOpportunityModal(false)}
                  className="w-8 h-8 rounded-full bg-slate-100/90 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
                  aria-label="Fermer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                {configuredCount === 0
                  ? 'Tant qu’aucun canal n’est ajouté, vous ne recevez les annonces d’aucune plateforme. Ajoutez un canal ci-dessous et invitez vos amis à vous suivre pour multiplier vos revenus.'
                  : activeLabels.length > 0
                  ? `Canaux actifs : ${activeLabels.join(', ')}. Vous recevez uniquement les campagnes des canaux que vous avez ajoutés. Ajoutez vos autres canaux et invitez vos amis à vous suivre pour augmenter vos gains.`
                  : ''}
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {opp.channels.map((ch) => {
                  const meta = CHANNEL_META[ch.channelType] || {
                    label: ch.label,
                    bg: 'bg-slate-100',
                    fg: 'text-slate-700',
                  };
                  const hasAds = ch.availableCount > 0;
                  return (
                    <div
                      key={ch.channelType}
                      className={`rounded-2xl border p-2.5 flex flex-col justify-between gap-2 text-xs transition-colors ${
                        ch.isConfiguredByPublisher
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60'
                          : hasAds
                          ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300 dark:border-amber-700/70'
                          : 'bg-white/80 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-1.5">
                        <span className="font-bold text-slate-900 dark:text-white leading-tight truncate">
                          {meta.label}
                        </span>
                        {ch.isConfiguredByPublisher ? (
                          <span className="px-1.5 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/80 text-emerald-800 dark:text-emerald-300 text-[10px] font-extrabold shrink-0">
                            Actif
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-bold shrink-0">
                            Manquant
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-1.5 pt-1">
                        <span
                          className={`font-mono text-[11px] font-extrabold ${
                            hasAds
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {ch.availableCount} {ch.availableCount > 1 ? 'annonces dispos' : 'annonce dispo'}
                        </span>
                        {!ch.isConfiguredByPublisher && (
                          <button
                            type="button"
                            onClick={() => {
                              setShowChannelOpportunityModal(false);
                              openAddChannelForType(ch.channelType);
                            }}
                            className={`px-2 py-1 rounded-lg text-[10px] font-extrabold transition-colors shrink-0 ${
                              hasAds
                                ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                : 'bg-slate-200/80 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            + Ajouter
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowChannelOpportunityModal(false)}
                  className="h-10 px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  Fermer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowChannelOpportunityModal(false);
                    openAddChannelForType(missingChannels[0]?.channelType || 'whatsapp_status');
                  }}
                  className="h-10 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-500 dark:hover:bg-emerald-400 dark:text-slate-950 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{configuredCount === 0 ? 'Ajouter mon 1er canal' : 'Ajouter un canal'}</span>
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* SLIDE-UP BOTTOM SHEET 1: ADD / EDIT CHANNEL */}
      {showAddChannelSheet && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end md:items-center justify-center p-4">
          <div className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-3xl p-5 pb-7 max-h-[88vh] overflow-y-auto shadow-2xl space-y-4 text-xs">
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto md:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900">
                {editingChannelId ? 'Modifier le canal de diffusion' : 'Ajouter un canal de diffusion'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setShowAddChannelSheet(false);
                  setEditingChannelId(null);
                  setNewChannelName('');
                  setChannelMetaInput({});
                }}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveChannel} className="space-y-4">
              <div>
                <label className="block font-bold text-slate-700 mb-2">Plateforme *</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'whatsapp_status', label: 'Statut WhatsApp' },
                    { id: 'whatsapp_channel', label: 'Chaîne WhatsApp' },
                    { id: 'tiktok', label: 'TikTok' },
                    { id: 'youtube', label: 'YouTube' },
                    { id: 'telegram', label: 'Telegram' },
                    { id: 'facebook', label: 'Facebook' },
                    { id: 'instagram', label: 'Instagram' },
                    { id: 'web_partner', label: 'Site Web / Blog' },
                  ].map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setNewChannelType(opt.id)}
                      className={`h-10 rounded-xl text-xs font-bold border px-3 text-left transition-colors ${
                        newChannelType === opt.id
                          ? 'border-emerald-600 bg-emerald-50 text-emerald-900'
                          : 'border-slate-200 bg-white text-slate-700'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {!(newChannelType === 'web_partner' && !editingChannelId) && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Nom public du canal *
                  </label>
                  <input
                    type="text"
                    required
                    value={newChannelName}
                    onChange={(e) => setNewChannelName(e.target.value)}
                    placeholder="Ex: Statut Cotonou VIP / Chaîne Mode"
                    className="w-full h-11 border border-slate-300 rounded-xl px-3 font-medium"
                  />
                </div>
              )}

              {/* Channel-Specific Mandatory Specification Fields */}
              {newChannelType === 'whatsapp_status' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Numéro WhatsApp exact (ex: +229...) *</label>
                  <input
                    type="text"
                    required
                    value={channelMetaInput.whatsappNumber || ''}
                    onChange={(e) => setChannelMetaInput((prev) => ({ ...prev, whatsappNumber: e.target.value }))}
                    placeholder="+229 97 00 00 00"
                    className="w-full h-11 border border-slate-300 rounded-xl px-3 font-mono"
                  />
                </div>
              )}

              {newChannelType === 'whatsapp_channel' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Lien d'invitation Chaîne WhatsApp (whatsapp.com/channel/...) *</label>
                  <input
                    type="url"
                    required
                    value={channelMetaInput.inviteLink || ''}
                    onChange={(e) => setChannelMetaInput((prev) => ({ ...prev, inviteLink: e.target.value }))}
                    placeholder="https://whatsapp.com/channel/..."
                    className="w-full h-11 border border-slate-300 rounded-xl px-3 font-mono text-[11px]"
                  />
                </div>
              )}

              {newChannelType === 'tiktok' && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Compte TikTok / Handle (@...) *</label>
                  <input
                    type="text"
                    required
                    value={channelMetaInput.tiktokHandle || ''}
                    onChange={(e) => setChannelMetaInput((prev) => ({ ...prev, tiktokHandle: e.target.value }))}
                    placeholder="@moncompte_tiktok"
                    className="w-full h-11 border border-slate-300 rounded-xl px-3 font-mono"
                  />
                </div>
              )}

              {newChannelType === 'youtube' && (
                <div className="space-y-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    Lien Chaîne YouTube ou Handle (youtube.com/@... ou @chaine) *
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      required
                      value={channelMetaInput.youtubeUrl || ''}
                      onChange={(e) => {
                        setChannelMetaInput((prev) => ({ ...prev, youtubeUrl: e.target.value }));
                        setYtChannelVerifyNote(null);
                      }}
                      placeholder="https://www.youtube.com/@machaîne"
                      className="flex-1 h-11 border border-slate-300 rounded-xl px-3 font-mono"
                    />
                    <button
                      type="button"
                      disabled={ytChannelVerifying || !(channelMetaInput.youtubeUrl || '').trim()}
                      onClick={async () => {
                        setYtChannelVerifying(true);
                        setYtChannelVerifyNote(null);
                        try {
                          const res = await apiRequest<{
                            verified: boolean;
                            channelId?: string;
                            title?: string;
                            handle?: string;
                            subscriberCount?: number;
                            viewCount?: number;
                            error?: string;
                          }>('/api/v1/youtube/verify-channel', {
                            method: 'POST',
                            body: { channel: channelMetaInput.youtubeUrl },
                          });
                          if (res.verified) {
                            if (res.title || res.handle) {
                              setNewChannelName(res.title || res.handle || '');
                            }
                            if (typeof res.subscriberCount === 'number' && res.subscriberCount > 0) {
                              setNewChannelReach(res.subscriberCount);
                            }
                            setYtChannelVerifyNote(
                              `Chaîne vérifiée via YouTube API v3 (${(res.subscriberCount || 0).toLocaleString('fr-FR')} abonnés).`
                            );
                          } else {
                            setYtChannelVerifyNote(
                              res.error ||
                                'Vérification API v3 indisponible : vous pouvez tout de même enregistrer votre portée manuellement.'
                            );
                          }
                        } catch (verifyErr: unknown) {
                          setYtChannelVerifyNote(
                            verifyErr instanceof Error
                              ? verifyErr.message
                              : 'Vérification YouTube API v3 indisponible : portée manuelle conservée.'
                          );
                        } finally {
                          setYtChannelVerifying(false);
                        }
                      }}
                      className="h-11 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold whitespace-nowrap"
                    >
                      {ytChannelVerifying ? 'Vérif...' : 'Vérifier via API v3'}
                    </button>
                  </div>
                  {ytChannelVerifyNote && (
                    <p className="text-[11px] font-medium text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
                      {ytChannelVerifyNote}
                    </p>
                  )}
                  <p className="text-[11px] text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-1.5">
                    Rappel Anti-Triche {ytProtectionRules.retentionDays}j : tout abonnement YouTube rémunéré doit être maintenu {ytProtectionRules.retentionDays} jours minimum sous peine de rétrogradation du Score de Confiance (-{ytProtectionRules.unsubscribePenaltyPts} pts) et récupération des gains.
                  </p>
                </div>
              )}

              {newChannelType === 'telegram' && (
                <div className="space-y-2">
                  <label className="block font-bold text-slate-700 mb-1">Lien ou Handle Telegram (t.me/... ou @...) *</label>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      required
                      value={channelMetaInput.telegramLink || ''}
                      onChange={(e) => {
                        setChannelMetaInput((prev) => ({ ...prev, telegramLink: e.target.value }));
                        setTgVerifyNote(null);
                      }}
                      placeholder="https://t.me/moncanal ou @moncanal"
                      className="flex-1 h-11 border border-slate-300 rounded-xl px-3 font-mono"
                    />
                    <button
                      type="button"
                      disabled={tgVerifying || !(channelMetaInput.telegramLink || '').trim()}
                      onClick={async () => {
                        setTgVerifying(true);
                        setTgVerifyNote(null);
                        try {
                          const res = await apiRequest<{
                            verified: boolean;
                            botConfigured?: boolean;
                            username?: string;
                            title?: string;
                            memberCount?: number;
                            message?: string;
                          }>('/api/v1/social/telegram/verify-channel', {
                            method: 'POST',
                            body: { channel: channelMetaInput.telegramLink },
                          });
                          if (res.verified) {
                            if (res.title || res.username) {
                              setNewChannelName(res.title || `@${res.username}`);
                            }
                            if (typeof res.memberCount === 'number' && res.memberCount > 0) {
                              setNewChannelReach(res.memberCount);
                            }
                            setTgVerifyNote(
                              `Canal vérifié via Bot Telegram (${(res.memberCount || 0).toLocaleString('fr-FR')} membres).`
                            );
                          } else {
                            setTgVerifyNote(
                              res.message ||
                                'Vérification Bot indisponible : vous pouvez tout de même enregistrer votre portée manuellement.'
                            );
                          }
                        } catch (verifyErr: unknown) {
                          setTgVerifyNote(
                            verifyErr instanceof Error ? verifyErr.message : 'Vérification Telegram impossible.'
                          );
                        } finally {
                          setTgVerifying(false);
                        }
                      }}
                      className="h-11 px-3.5 rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white font-bold whitespace-nowrap"
                    >
                      {tgVerifying ? 'Vérif...' : 'Vérifier via Bot'}
                    </button>
                  </div>
                  {tgVerifyNote && (
                    <p className="text-[11px] font-medium text-sky-800 bg-sky-50 border border-sky-200 rounded-xl px-3 py-2">
                      {tgVerifyNote}
                    </p>
                  )}
                </div>
              )}

              {(newChannelType === 'facebook' || newChannelType === 'instagram') && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">URL de la Page ou Handle ({newChannelType === 'facebook' ? 'Facebook' : 'Instagram'}) *</label>
                  <input
                    type="text"
                    required
                    value={channelMetaInput.pageUrl || ''}
                    onChange={(e) => setChannelMetaInput((prev) => ({ ...prev, pageUrl: e.target.value }))}
                    placeholder={newChannelType === 'facebook' ? 'https://facebook.com/mapage' : '@monprofil_insta'}
                    className="w-full h-11 border border-slate-300 rounded-xl px-3 font-mono"
                  />
                </div>
              )}

              {newChannelType === 'web_partner' && !editingChannelId ? (
                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/80 p-4 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <Globe className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                      <div className="text-xs font-extrabold text-emerald-950">
                        Configuration complète dans « Sites Web »
                      </div>
                      <p className="text-[11px] text-emerald-900/80 leading-relaxed">
                        Un site Web nécessite la vérification de propriété, vos filtres Brand Safety, vos emplacements pub et le script <span className="font-mono font-bold">/whatsads.js</span>. Une fois configuré, vous pourrez revenir directement ici.
                      </p>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <input
                      type="text"
                      value={channelMetaInput.websiteUrl || ''}
                      onChange={(e) => setChannelMetaInput((prev) => ({ ...prev, websiteUrl: e.target.value }))}
                      placeholder="Domaine rapide (optionnel, ex: monblog.com)"
                      className="w-full h-10 bg-white border border-emerald-300 rounded-xl px-3 font-mono text-xs"
                    />
                    <input
                      type="text"
                      value={newChannelName}
                      onChange={(e) => setNewChannelName(e.target.value)}
                      placeholder="Nom du média (optionnel)"
                      className="w-full h-10 bg-white border border-emerald-300 rounded-xl px-3 text-xs font-medium"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const prefillDomain = (channelMetaInput.websiteUrl || '').trim();
                      const prefillName = newChannelName.trim();
                      setShowAddChannelSheet(false);
                      setEditingChannelId(null);
                      setWebOnboardingFlow({
                        active: true,
                        prefillDomain: prefillDomain || undefined,
                        prefillName: prefillName || undefined,
                      });
                      setActiveTab('web_monetization');
                    }}
                    className="h-11 w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    Configurer mon Site Web →
                  </button>
                </div>
              ) : (
                <>
                  {newChannelType === 'web_partner' && (
                    <div>
                      <label className="block font-bold text-slate-700 mb-1">URL complète du Site Web (https://...) *</label>
                      <input
                        type="url"
                        required
                        value={channelMetaInput.websiteUrl || ''}
                        onChange={(e) => setChannelMetaInput((prev) => ({ ...prev, websiteUrl: e.target.value }))}
                        placeholder="https://monsite.com"
                        className="w-full h-11 border border-slate-300 rounded-xl px-3 font-mono"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Portée / Vues ou abonnés estimés *</label>
                    <input
                      type="number"
                      min={50}
                      required
                      value={newChannelReach}
                      onChange={(e) => setNewChannelReach(Number(e.target.value))}
                      className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3"
                    />
                  </div>

                  <button
                    type="submit"
                    className="h-11 w-full rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                  >
                    {editingChannelId ? 'Enregistrer les modifications' : 'Enregistrer ce canal'}
                  </button>
                </>
              )}
            </form>
          </div>
        </div>
      )}

      {/* SLIDE-UP BOTTOM SHEET 2: WITHDRAW (PRE-SELECTED FROM PROFILE & EDITABLE) */}
      {showWithdrawSheet && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end md:items-center justify-center">
          <div className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-3xl p-5 pb-7 max-h-[88vh] overflow-y-auto shadow-2xl space-y-4">
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto md:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">Retirer mes gains</h3>
              <button
                type="button"
                onClick={() => setShowWithdrawSheet(false)}
                className="w-10 h-10 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3.5 flex items-center justify-between text-xs">
              <span className="text-emerald-900 font-medium">Solde disponible</span>
              <span className="font-mono font-extrabold text-emerald-800">{formatMoney(availableMinor, currency)}</span>
            </div>

            {(() => {
              const policy = walletData.withdrawalPolicy || data?.withdrawalPolicy;
              if (!policy) return null;
              return (
                <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 space-y-1.5 text-[11px] text-slate-700">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      {policy.pioneerEligible
                        ? `Offre Pioneer 100 : 1er retrait dès ${formatMoney(policy.promoMinMinor, currency)} (${policy.pioneerSlotsRemaining} place(s) restantes)`
                        : `Seuil minimum : ${formatMoney(policy.effectiveMinMinor, currency)}`}
                    </span>
                    {policy.fastTrackEligible && (
                      <span className="px-2 py-0.5 rounded-full bg-sky-100 text-sky-800 font-bold text-[10px]">
                        Fast-Track ≤ {formatMoney(policy.fastTrackMaxMinor, currency)}
                      </span>
                    )}
                  </div>
                  <div className="text-slate-500 leading-snug">
                    Prochaine vague : <strong className="text-slate-800">{policy.nextBatchWaveLabel}</strong> · SLA {policy.slaHours}h ouvrées max (0 % frais si le retard est la faute de WhatsAds).
                  </div>
                  <div className="text-[10.5px] text-amber-900 bg-amber-50/90 border border-amber-200/80 rounded-xl px-3 py-1.5 leading-snug">
                    <strong>Règles de paiement :</strong> Les paiements se feront <strong>uniquement pour les campagnes terminées et validées</strong>. Les demandes sont traitées sous 24h max, mais peuvent aller au-delà si des suspicions de fraude ou des constats d'activité illégale ont été détectés.
                  </div>
                </div>
              );
            })()}

            <form onSubmit={handleWithdraw} className="space-y-4">
              {(() => {
                const policy = walletData.withdrawalPolicy || data?.withdrawalPolicy;
                const effMin = policy?.effectiveMinMinor ?? 500;
                const presets = Array.from(new Set([effMin, 2500, 5000, 15000])).slice(0, 4);
                return (
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1.5">
                      Montant brut à retirer ({currency} · min. {effMin.toLocaleString('fr-FR')})
                    </label>
                    <input
                      type="number"
                      min={effMin}
                      value={withdrawAmount}
                      onChange={(e) => setWithdrawAmount(Number(e.target.value))}
                      className="w-full h-12 text-base font-mono font-bold border border-slate-300 rounded-2xl px-3.5"
                    />
                    <div className="flex gap-2 mt-2">
                      {presets.map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setWithdrawAmount(preset)}
                          className="flex-1 h-9 rounded-xl bg-slate-100 hover:bg-slate-200 text-[11px] font-mono font-bold text-slate-800"
                        >
                          {preset.toLocaleString('fr-FR')}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Selected Payout Method Summary Card (Pre-selected from Profile) */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 space-y-2.5 text-xs">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <CreditCard className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-bold text-slate-900 truncate">
                        {withdrawProvider || 'Mode de paiement'}
                      </div>
                      <div className="font-mono text-slate-700 truncate">
                        {withdrawDest ? withdrawDest : 'Aucun compte défini'}
                      </div>
                      {withdrawAccountName && (
                        <div className="text-[11px] text-slate-500 truncate">
                          Titulaire : {withdrawAccountName}
                        </div>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingWithdrawMethod((prev) => !prev)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-[11px] font-bold text-slate-800 shrink-0"
                  >
                    <Edit3 className="w-3 h-3" />
                    {editingWithdrawMethod ? 'Masquer' : 'Modifier'}
                  </button>
                </div>

                {(editingWithdrawMethod || !withdrawDest.trim()) && (
                  <div className="space-y-2.5 pt-2.5 border-t border-slate-200">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Type de paiement</label>
                      <select
                        value={withdrawMethodType}
                        onChange={(e) => {
                          const nextType = e.target.value as PayoutMethodType;
                          setWithdrawMethodType(nextType);
                          if (nextType === 'bank_transfer') setWithdrawProvider('Virement Bancaire (UEMOA / SEPA)');
                          else if (nextType === 'crypto_wallet') setWithdrawProvider('USDC / USDT');
                          else if (nextType === 'card') setWithdrawProvider('Carte Bancaire');
                          else setWithdrawProvider('MTN Mobile Money');
                        }}
                        className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                      >
                        <option value="mobile_money">Mobile Money</option>
                        <option value="bank_transfer">Virement Bancaire (RIB / IBAN)</option>
                        <option value="crypto_wallet">Portefeuille Crypto</option>
                        <option value="card">Carte Bancaire</option>
                        <option value="cash_pickup">Transfert Espèces</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Opérateur / Banque</label>
                      {withdrawMethodType === 'mobile_money' ? (
                        <select
                          value={withdrawProvider}
                          onChange={(e) => setWithdrawProvider(e.target.value)}
                          className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                        >
                          <option value="MTN Mobile Money">MTN Mobile Money</option>
                          <option value="Moov Money / Flooz">Moov Money / Flooz</option>
                          <option value="Wave Mobile Money">Wave Mobile Money</option>
                          <option value="Orange Money">Orange Money</option>
                          <option value="Mixx by Yas / T-Money">Mixx by Yas / T-Money</option>
                          <option value="Celtiis Cash">Celtiis Cash</option>
                          <option value="Airtel Money">Airtel Money</option>
                        </select>
                      ) : (
                        <input
                          type="text"
                          value={withdrawProvider}
                          onChange={(e) => setWithdrawProvider(e.target.value)}
                          className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                        />
                      )}
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Numéro / IBAN / Adresse compte *</label>
                      <input
                        type="text"
                        required
                        value={withdrawDest}
                        onChange={(e) => setWithdrawDest(e.target.value)}
                        placeholder="+229 97 00 00 00"
                        className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Nom du bénéficiaire</label>
                      <input
                        type="text"
                        value={withdrawAccountName}
                        onChange={(e) => setWithdrawAccountName(e.target.value)}
                        placeholder={user.fullName}
                        className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white"
                      />
                    </div>

                    <label className="flex items-center gap-2 text-[11px] text-slate-700 font-semibold cursor-pointer pt-1">
                      <input
                        type="checkbox"
                        checked={saveWithdrawAsDefault}
                        onChange={(e) => setSaveWithdrawAsDefault(e.target.checked)}
                        className="rounded text-emerald-600"
                      />
                      <span>Enregistrer ce mode comme choix par défaut sur mon profil</span>
                    </label>
                  </div>
                )}
              </div>

              <p className="text-[11px] text-slate-500">
                Frais réseau {((walletData.withdrawalPolicy?.payoutFeeBps ?? data?.withdrawalPolicy?.payoutFeeBps ?? 150) / 100).toFixed(1)}% · Suivi temps réel 4 étapes · SLA {walletData.withdrawalPolicy?.slaHours ?? data?.withdrawalPolicy?.slaHours ?? 24}h garanti.
              </p>

              <button
                type="submit"
                className="h-12 w-full rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold"
              >
                Confirmer le retrait
              </button>
            </form>
          </div>
        </div>
      )}

      {/* SLIDE-UP BOTTOM SHEET 3: TRUST SCORE BREAKDOWN & CONTEST */}
      {showTrustSheet && data && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end md:items-center justify-center">
          <div className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-3xl p-5 pb-7 max-h-[88vh] overflow-y-auto shadow-2xl space-y-4">
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto md:hidden" />
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Score de Confiance</h3>
                <p className="text-xs text-emerald-700 font-semibold">
                  {data.trustScore.score}/100 · {data.trustScore.tier}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowTrustSheet(false)}
                className="w-10 h-10 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="bg-slate-50 border border-slate-200 rounded-2xl divide-y divide-slate-200/70">
              {data.trustScore.factors.map((f, i) => (
                <div key={i} className="p-3.5 flex items-start justify-between gap-3 text-xs">
                  <div>
                    <div className="font-bold text-slate-900">{f.label}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{f.detail}</div>
                  </div>
                  <span className={`font-mono font-bold shrink-0 ${f.delta >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                    {f.delta >= 0 ? `+${f.delta}` : f.delta}
                  </span>
                </div>
              ))}
            </div>

            <form onSubmit={contestScore} className="space-y-2.5 pt-2">
              <label className="block text-xs font-bold text-slate-700">Contester un facteur du score</label>
              <input
                type="text"
                value={contestReason}
                onChange={(e) => setContestReason(e.target.value)}
                placeholder="Expliquez l'élément à vérifier..."
                className="w-full h-12 text-xs border border-slate-300 rounded-2xl px-3.5"
              />
              <button
                type="submit"
                className="h-11 w-full rounded-2xl bg-slate-900 text-white text-xs font-bold"
              >
                Envoyer la demande de vérification
              </button>
            </form>
          </div>
        </div>
      )}

      {/* UNIFIED NOTIFICATION CENTER */}
      <NotificationCenter
        isOpen={showNotifSheet}
        onClose={() => setShowNotifSheet(false)}
        notifications={notifications}
        onMarkRead={onMarkNotificationRead}
        onMarkAllRead={() => {
          if (onMarkAllNotificationsRead) {
            onMarkAllNotificationsRead();
          } else {
            apiRequest('/api/v1/notifications/read-all', { method: 'POST' })
              .then(() => onRefreshNotifications?.())
              .catch(() => {});
          }
        }}
        onRefresh={() => {
          onRefreshNotifications?.();
        }}
        onNavigate={(item) => {
          const hint = `${item.link_view || ''} ${item.title} ${item.body}`.toLowerCase();
          if (hint.includes('wallet') || hint.includes('retrait') || hint.includes('paiement') || hint.includes('solde') || hint.includes('gain')) {
            setActiveTab('wallet');
          } else if (hint.includes('channel') || hint.includes('canal') || hint.includes('tiktok') || hint.includes('instagram')) {
            setActiveTab('channels');
          } else if (hint.includes('influenceur') || hint.includes('créateur') || hint.includes('profil') || hint.includes('badge')) {
            setActiveTab('profile');
          } else if (hint.includes('community') || hint.includes('certification')) {
            setActiveTab('community');
          } else if (hint.includes('tip') || hint.includes('astuce')) {
            setActiveTab('tips');
          } else if (hint.includes('web_monetization') || hint.includes('direct deal') || hint.includes('site vérifié') || hint.includes('sponsoring web') || hint.includes('whatsads.js')) {
            setActiveTab('web_monetization');
          } else if (hint.includes('traffic_map') || hint.includes('visite')) {
            setActiveTab('traffic_map');
          } else {
            setActiveTab('campaigns');
          }
        }}
        userRole={user.role}
      />

      {/* SLIDE-UP BOTTOM SHEET 5: QR CODE */}
      {qrSheetData && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end md:items-center justify-center">
          <div className="bg-white w-full md:max-w-sm rounded-t-3xl md:rounded-3xl p-5 pb-7 space-y-4 text-center shadow-2xl">
            <div className="w-10 h-1.5 bg-slate-300 rounded-full mx-auto md:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-slate-900 truncate">{qrSheetData.title}</h3>
              <button
                type="button"
                onClick={() => setQrSheetData(null)}
                className="w-10 h-10 rounded-full bg-slate-100 text-slate-600 flex items-center justify-center"
                aria-label="Fermer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <img
              src={qrSheetData.qrDataUrl}
              alt="QR Code WhatsAds"
              className="w-52 h-52 mx-auto border border-slate-200 rounded-2xl p-2 bg-white"
            />
            <p className="text-xs font-mono text-slate-600 break-all">{qrSheetData.shortUrl}</p>
            <a
              href={qrSheetData.qrDataUrl}
              download="whatsads-qr-editeur.png"
              className="h-12 w-full rounded-2xl bg-emerald-600 text-white text-sm font-bold flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              Télécharger le QR Code
            </a>
          </div>
        </div>
      )}

      {kitQrModalData && (
        <LocalStoreQrKitModal
          title={kitQrModalData.title}
          headline={kitQrModalData.headline}
          qrDataUrl={kitQrModalData.qrDataUrl}
          shortUrl={kitQrModalData.shortUrl}
          onClose={() => setKitQrModalData(null)}
        />
      )}

      {escrowReceiptModalData && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={() => setEscrowReceiptModalData(null)}
        >
          <div
            className="bg-white w-full md:max-w-md rounded-t-3xl md:rounded-3xl p-6 space-y-5 shadow-2xl border border-slate-200"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="border-b border-emerald-500/30 pb-4 text-center space-y-1.5">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-mono font-bold uppercase">
                <Lock className="w-3 h-3" /> Reçu de Séquestre Transparent
              </div>
              <h3 className="text-base font-extrabold text-slate-900 pt-1">
                {escrowReceiptModalData.campaignTitle}
              </h3>
              <p className="text-xs font-mono text-emerald-700 font-bold">
                Certificat {escrowReceiptModalData.certificateCode}
              </p>
            </div>

            <div className="space-y-3 text-xs bg-slate-50 p-4 rounded-2xl border border-slate-200">
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Statut garantie :</span>
                <span className="font-bold text-emerald-700 text-right">
                  {escrowReceiptModalData.guaranteedStatus}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Enveloppe totale campagne :</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatMoney(escrowReceiptModalData.campaignTotalEscrowMinor, escrowReceiptModalData.currency)}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Séquestre restant bloqué :</span>
                <span className="font-mono font-bold text-emerald-700">
                  {formatMoney(escrowReceiptModalData.campaignRemainingEscrowMinor, escrowReceiptModalData.currency)}
                </span>
              </div>
              <div className="flex justify-between gap-2 pt-2 border-t border-slate-200 text-sm font-extrabold">
                <span className="text-slate-900">Votre allocation réservée :</span>
                <span className="font-mono text-emerald-700">
                  {formatMoney(escrowReceiptModalData.publisherAllocatedMinor, escrowReceiptModalData.currency)}
                </span>
              </div>
            </div>

            <p className="text-[11px] text-slate-600 leading-relaxed bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3">
              Les fonds de l’annonceur ont déjà été cantonnés sur le Grand Livre WhatsAds avant même votre publication. Votre rémunération reste garantie dès la validation de vos preuves et clics conformes.
            </p>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 h-11 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center justify-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" /> Imprimer
              </button>
              <button
                type="button"
                onClick={() => setEscrowReceiptModalData(null)}
                className="flex-1 h-11 rounded-2xl border border-slate-300 hover:bg-slate-50 font-bold text-xs text-slate-700"
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {showOnboardingModal && data && (
        <PublisherOnboardingModal
          isOpen={showOnboardingModal}
          canDismiss={Boolean(data.profile.onboardingCompleted)}
          existingChannelsCount={data.channels.length}
          initialValues={{
            publicName: publicName || user.fullName,
            countryCode,
            region,
            city,
            district,
            contactCountryPrefixes,
            audienceCountryWeights,
            languages,
            categories,
            interests,
            ageBrackets,
            educationLevels,
            professions,
            acceptedFormats,
            refusedCategories,
            availabilityHours,
            availabilitySlotsPerDay: slotsPerDay,
            declaredAudienceSize: declaredAudience,
            bio,
            initialChannels: [],
          }}
          onClose={() => setShowOnboardingModal(false)}
          onSave={handleSaveOnboarding}
        />
      )}

      {showInfluencerModal && data && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={() => setShowInfluencerModal(false)}
        >
          <div
            className="bg-white w-full md:max-w-2xl rounded-t-3xl md:rounded-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="p-5 border-b border-slate-100 flex items-center justify-between gap-3 bg-slate-50">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Crown className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-extrabold text-slate-900">
                    Certification Influenceur &amp; Micro-Créateur WhatsAds
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Vérification manuelle par l’équipe WhatsAds selon vos résultats et votre public.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowInfluencerModal(false)}
                className="w-9 h-9 rounded-full bg-white border border-slate-200 text-slate-600 flex items-center justify-center shrink-0"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitInfluencerApplication} className="p-5 overflow-y-auto space-y-5 text-xs">
              {/* Step 1: Requested Tier Selector */}
              <div className="space-y-2">
                <label className="block font-extrabold text-slate-900 uppercase tracking-wider text-[11px]">
                  1. Catégorie demandée
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {(['creator', 'influencer'] as const).map((tierKey) => {
                    const cfg = data.allTierConfigs?.find((t) => t.tierKey === tierKey);
                    const selected = reqTier === tierKey;
                    return (
                      <button
                        key={tierKey}
                        type="button"
                        onClick={() => setReqTier(tierKey)}
                        className={`p-3.5 rounded-2xl border text-left transition-all space-y-1 ${
                          selected
                            ? 'border-emerald-600 bg-emerald-50/70 ring-2 ring-emerald-500/20'
                            : 'border-slate-200 bg-white hover:border-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-slate-900">
                            {cfg?.label || (tierKey === 'influencer' ? 'Influenceur Certifié WhatsAds' : 'Micro-Créateur')}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-emerald-600 text-white font-mono font-bold text-[11px]">
                            {cfg?.pricePercent ?? (tierKey === 'influencer' ? 200 : 135)}%
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 leading-relaxed">
                          {cfg?.description ||
                            'Gains majorés après vérification de votre audience réelle et de vos résultats.'}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Step 2: Live Eligibility Checklist vs Admin Thresholds */}
              {(() => {
                const selectedCfg = data.allTierConfigs?.find((t) => t.tierKey === reqTier);
                const elig = data.tierEligibility?.[reqTier];
                return (
                  <div className="space-y-3">
                    {elig && (
                      <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-extrabold text-slate-900 text-[11px] uppercase tracking-wider">
                            2. Vérification de vos résultats actuels
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              elig.eligibleForReview
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {elig.eligibleForReview ? 'Critères atteints' : 'Vérification manuelle requise'}
                          </span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          {elig.checks.map((chk) => (
                            <div
                              key={chk.key}
                              className="p-2.5 rounded-xl bg-white border border-slate-200 flex items-center justify-between gap-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                {chk.passed ? (
                                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                                ) : (
                                  <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                                )}
                                <span className="font-semibold text-slate-800 truncate">{chk.label}</span>
                              </div>
                              <span className="font-mono text-[11px] shrink-0 text-slate-700">
                                <strong>{String(chk.actual)}</strong> / {String(chk.required)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* Step 3: Universal & Specific Rules Configured by Admin */}
                    {selectedCfg && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="p-3.5 rounded-2xl border border-slate-200 bg-white space-y-1.5">
                          <div className="font-extrabold text-slate-900 text-[11px] uppercase tracking-wider">
                            Conditions Universelles WhatsAds
                          </div>
                          <ul className="space-y-1 text-[11px] text-slate-600">
                            {selectedCfg.universalRules.map((rule, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                <span>{rule}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                        <div className="p-3.5 rounded-2xl border border-emerald-200 bg-emerald-50/40 space-y-1.5">
                          <div className="font-extrabold text-emerald-950 text-[11px] uppercase tracking-wider">
                            Critères Spécifiques · {selectedCfg.label}
                          </div>
                          <ul className="space-y-1 text-[11px] text-slate-700">
                            {selectedCfg.specificRules.map((rule, idx) => (
                              <li key={idx} className="flex items-start gap-1.5">
                                <Sparkles className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                                <span>{rule}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Step 4: Social Links & Proof */}
              <div className="space-y-3 border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between">
                  <label className="font-extrabold text-slate-900 uppercase tracking-wider text-[11px]">
                    3. Chaînes &amp; Réseaux Publics à Vérifier *
                  </label>
                  <button
                    type="button"
                    onClick={() =>
                      setInfSocialLinks((prev) => [
                        ...prev,
                        { platform: 'Instagram', url: '', handle: '', followers: 1000 },
                      ])
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 font-bold text-slate-800"
                  >
                    <Plus className="w-3.5 h-3.5" /> Ajouter un réseau
                  </button>
                </div>

                <div className="space-y-2.5">
                  {infSocialLinks.map((lnk, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-2xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-12 gap-2 items-center"
                    >
                      <div className="sm:col-span-3">
                        <select
                          value={lnk.platform}
                          onChange={(e) =>
                            setInfSocialLinks((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, platform: e.target.value } : row))
                            )
                          }
                          className="w-full h-9 border border-slate-300 rounded-xl px-2 bg-white font-semibold"
                        >
                          <option value="Chaîne WhatsApp">Chaîne WhatsApp</option>
                          <option value="Statut WhatsApp">Statut WhatsApp</option>
                          <option value="Instagram">Instagram</option>
                          <option value="TikTok">TikTok</option>
                          <option value="Facebook">Facebook</option>
                          <option value="YouTube">YouTube</option>
                          <option value="Telegram">Telegram</option>
                          <option value="X / Twitter">X / Twitter</option>
                        </select>
                      </div>
                      <div className="sm:col-span-3">
                        <input
                          type="text"
                          value={lnk.handle}
                          onChange={(e) =>
                            setInfSocialLinks((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, handle: e.target.value } : row))
                            )
                          }
                          placeholder="@identifiant"
                          className="w-full h-9 border border-slate-300 rounded-xl px-2.5 bg-white"
                        />
                      </div>
                      <div className="sm:col-span-4">
                        <input
                          type="url"
                          value={lnk.url}
                          onChange={(e) =>
                            setInfSocialLinks((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, url: e.target.value } : row))
                            )
                          }
                          placeholder="https://..."
                          className="w-full h-9 border border-slate-300 rounded-xl px-2.5 bg-white"
                        />
                      </div>
                      <div className="sm:col-span-2 flex items-center gap-1">
                        <input
                          type="number"
                          min={0}
                          value={lnk.followers}
                          onChange={(e) =>
                            setInfSocialLinks((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, followers: Number(e.target.value) } : row))
                            )
                          }
                          placeholder="Abonnés"
                          className="w-full h-9 border border-slate-300 rounded-xl px-2 bg-white font-mono"
                        />
                        {infSocialLinks.length > 1 && (
                          <button
                            type="button"
                            onClick={() => setInfSocialLinks((prev) => prev.filter((_, i) => i !== idx))}
                            className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                            aria-label="Retirer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Proof Upload or URL */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
                  <div className="sm:col-span-8">
                    <label className="block font-bold text-slate-700 mb-1">
                      Capture de vos vues ou statistiques (lien ou fichier)
                    </label>
                    <input
                      type="text"
                      value={infProofUrl}
                      onChange={(e) => setInfProofUrl(e.target.value)}
                      placeholder="https://... (capture de vues WhatsApp / statistiques)"
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <label className="w-full h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>{uploadingInfProof ? 'Envoi...' : 'Importer capture'}</span>
                      <input
                        type="file"
                        accept="image/*,application/pdf"
                        className="hidden"
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          if (f) void handleUploadInfProof(f);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Précisions pour l’équipe WhatsAds
                  </label>
                  <textarea
                    rows={2}
                    value={infAudienceNote}
                    onChange={(e) => setInfAudienceNote(e.target.value)}
                    placeholder="Décrivez votre thématique, votre fréquence de publication et vos résultats habituels..."
                    className="w-full border border-slate-300 rounded-xl p-2.5"
                  />
                </div>

                <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={infAcceptedAudit}
                    onChange={(e) => setInfAcceptedAudit(e.target.checked)}
                    className="mt-0.5 rounded text-emerald-600"
                  />
                  <span className="text-[11px] text-emerald-950 font-medium leading-relaxed">
                    J’accepte les conditions WhatsAds et autorise notre équipe à vérifier l’authenticité de mon
                    audience. Mon tarif reste au niveau Particulier Simple (100%) jusqu’à validation officielle.
                  </span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowInfluencerModal(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 font-bold text-slate-700"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={submittingInf}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white font-bold"
                >
                  {submittingInf ? 'Envoi...' : 'Envoyer pour vérification'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {pendingAcceptReservation && (
        <CampaignAcceptanceModal
          campaignId={pendingAcceptReservation.campaignId}
          campaignTitle={pendingAcceptReservation.campaignTitle}
          billingModel={pendingAcceptReservation.billingModel}
          collectiveGoal={pendingAcceptReservation.collectiveGoal}
          onClose={() => setPendingAcceptReservation(null)}
          onApproved={handleCompleteAcceptance}
        />
      )}

      <PhoneCertificationModal
        isOpen={showPhoneCertModal}
        defaultCountryCode={user.countryCode}
        defaultPhone={user.phone || withdrawDest || ''}
        reasonMessage={phoneCertReason}
        onClose={() => setShowPhoneCertModal(false)}
        onCertified={(phone) => {
          setShowPhoneCertModal(false);
          onUserUpdated((prev) => (prev ? { ...prev, phone, phoneVerified: true } : prev));
          showSuccess(`Numéro mobile certifié (${phone}).`);
        }}
      />

      <FinancialSecurityModal
        isOpen={showFinancialSecurityModal}
        amountLabel={formatMoney(withdrawAmount, walletData.wallet?.currency || data?.profile.currency || 'XOF')}
        providerLabel={withdrawProvider.trim() || 'Mobile Money'}
        destinationLabel={withdrawDest.trim()}
        reasonMessage={financialAuthReason}
        initialMethods={financialMethods}
        onClose={() => setShowFinancialSecurityModal(false)}
        onConfirmWithAuth={(authPayload) => executeWithdraw(authPayload)}
      />

      <ConfirmModal
        {...confirmModal}
        onClose={() => setConfirmModal((c) => ({ ...c, isOpen: false }))}
      />
    </div>
  );
}
