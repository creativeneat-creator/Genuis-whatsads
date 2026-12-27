import { Suspense, lazy, useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle,
  ShieldCheck,
  XCircle,
  AlertTriangle,
  FileText,
  Users,
  Layers,
  Wallet,
  Scale,
  Database,
  RefreshCw,
  Download,
  Trash2,
  Settings,
  Activity,
  Sliders,
  DollarSign,
  UserX,
  Lock,
  Tag,
  Plus,
  Eye,
  TrendingUp,
  CheckSquare,
  Square,
  BadgeCheck,
  Smartphone,
  Lightbulb,
  Upload,
  Bell,
  Copy,
  Edit3,
  X,
  Building2,
  Sparkles,
  MapPin,
  CreditCard,
  Award,
  Crown,
  ExternalLink,
  AlertCircle,
  UserCheck,
  Key,
  Globe,
  Trophy,
  ShieldAlert,
  Landmark,
  Banknote,
  Youtube,
  Bot,
  BookOpen,
  Pin,
  Power,
  Wand2,
  HardDrive,
  ArrowRightLeft,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
const AdminSanctionsPanel = lazy(() =>
  import('./AdminSanctionsPanel.tsx').then((m) => ({ default: m.AdminSanctionsPanel }))
);
const AdminLegalForensicsPanel = lazy(() =>
  import('./AdminLegalForensicsPanel.tsx').then((m) => ({ default: m.AdminLegalForensicsPanel }))
);
const AdminFinancialManagementPanel = lazy(() =>
  import('./AdminFinancialManagementPanel.tsx').then((m) => ({ default: m.AdminFinancialManagementPanel }))
);
const AdminPayoutRequestsPanel = lazy(() =>
  import('./AdminPayoutRequestsPanel.tsx').then((m) => ({ default: m.AdminPayoutRequestsPanel }))
);
const AdminAiStudioPanel = lazy(() =>
  import('./AdminAiStudioPanel.tsx').then((m) => ({ default: m.AdminAiStudioPanel }))
);
import { AdminGeniisBridgeCard } from './AdminGeniisBridgeCard.tsx';
import { formatDateTime, formatMoney, formatCurrencyAmount, formatSmartMoney } from '../lib/formatters.ts';
import { refreshSiteConfig } from '../lib/siteConfig.ts';
import { uploadMediaFile } from '../lib/mediaUpload.ts';
import type {
  AdvertiserPaymentMethod,
  InfluencerEvidence,
  InfluencerStatus,
  LedgerIntegrityReport,
  PublisherEligibilityResult,
  PublisherTierConfig,
  PublisherTierKey,
  YouTubePackConfig,
} from '../types/whatsads.ts';
import { TimeSeriesChart } from './analytics/TimeSeriesChart.tsx';
import { FunnelChart, type AdminAnalyticsTimeSeriesResponse } from './analytics/FunnelChart.tsx';
import { UserInspectorModal } from './UserInspectorModal.tsx';
import { ConfirmModal, type ConfirmModalState } from './ConfirmModal.tsx';
import { SmartFilterBar, matchesSmartQuery } from './SmartFilterBar.tsx';
import { PublisherTierBadge, getInitials } from './PublisherMarketplaceCard.tsx';
const AdminSiteSettingsPanel = lazy(() =>
  import('./AdminSiteSettingsPanel.tsx').then((m) => ({ default: m.AdminSiteSettingsPanel }))
);
const AdminEcosystemV2Panel = lazy(() =>
  import('./AdminEcosystemV2Panel.tsx').then((m) => ({ default: m.AdminEcosystemV2Panel }))
);
const AdminWebCenterPanel = lazy(() =>
  import('./AdminWebCenterPanel.tsx').then((m) => ({ default: m.AdminWebCenterPanel }))
);
import type { TipItem } from './TipsPanel.tsx';
import {
  TIP_CATEGORIES,
  formatRemainingPriority,
  getTipCategoryMeta,
  isTipPriorityActive,
  type TipCategoryId,
} from '../lib/tipCategories.ts';
import { WorthControlRoomPanel } from './WorthControlRoomPanel.tsx';
import { AdminCommunityPanel } from './AdminCommunityPanel.tsx';
import { AdminAdvisorSupervisionPanel } from './AdminAdvisorSupervisionPanel.tsx';
import { RoleGuidePanel } from './RoleGuidePanel.tsx';

interface DatabaseInventoryPayload {
  engine: string;
  totalTables: number;
  expectedEnterpriseTables: number;
  totalRows: number;
  tables: Array<{ name: string; rowCount: number }>;
  recentSyncRuns: Array<{
    id: string;
    sync_type: string;
    target_engine: string;
    tables_synced: number;
    records_synced: number;
    status: string;
    started_at: string;
    finished_at: string;
  }>;
  integrations: {
    databaseUrlConfigured: boolean;
    databaseCircuitOpen?: boolean;
    databasePausedUntil?: string | null;
    databaseQuotaWarning?: boolean;
    databaseLastError?: string | null;
    supabaseUrlConfigured: boolean;
    supabaseServiceRoleConfigured: boolean;
    backblazeConfigured?: boolean;
    backblazeEnabled?: boolean;
    cloudflareConfigured: boolean;
    cloudflareEnabled?: boolean;
    activeStorageProvider?: 'backblaze_b2' | 'cloudflare_r2';
    googleOAuthConfigured: boolean;
    facebookOAuthConfigured: boolean;
    tiktokOAuthConfigured?: boolean;
    instagramOAuthConfigured?: boolean;
    telegramBotConfigured?: boolean;
    youtubeApiConfigured?: boolean;
    youtubeOAuthConfigured?: boolean;
  };
}

interface DualStorageOverviewPayload {
  settings: {
    activeProvider: 'backblaze_b2' | 'cloudflare_r2';
    b2Enabled: boolean;
    r2Enabled: boolean;
    autoFailoverEnabled: boolean;
    zeroBase64InSupabase: boolean;
    bucketPrivateMode: boolean;
    updatedAt: string | null;
  };
  backblaze: {
    configured: boolean;
    enabled: boolean;
    bucketName: string | null;
    endpointHost: string | null;
    region: string | null;
    publicUrl: string | null;
    bucketPrivateMode: boolean;
    provider: 'backblaze_b2';
  };
  cloudflare: {
    configured: boolean;
    enabled: boolean;
    bucketName: string | null;
    accountId: string | null;
    publicUrl: string | null;
    bucketPrivateMode: boolean;
    provider: 'cloudflare_r2';
  };
  effectiveUploadProvider: 'backblaze_b2' | 'cloudflare_r2' | 'local_ephemeral';
  stats: {
    mediaAssetsTotal: number;
    mediaAssetsBackblaze: number;
    mediaAssetsCloudflare: number;
    mediaAssetsLocalEphemeral: number;
    mediaAssetsPublicCount: number;
    mediaAssetsPrivateCount: number;
    mediaAssetsWithBase64: number;
    mediaAssetsBytesBackblaze: number;
    mediaAssetsBytesCloudflare: number;
    studioAssetsWithBlobs: number;
    studioAudioWithBlobs: number;
    trackingLinksWithQrBlob: number;
  };
}

interface SupabaseBloatPurgeReportPayload {
  backfilledMediaCount: number;
  sqliteScrubbedRows: number;
  pgScrubbedRows: number;
  pgConnected: boolean;
  pgBeforeBytes: number | null;
  pgAfterBytes: number | null;
  pgFreedBytes: number | null;
  vacuumedTables: string[];
}

export interface PricingRule {
  id: string;
  country_code: string;
  channel_type: string;
  billing_model: string;
  min_rate_minor: number;
  recommended_rate_minor: number;
  max_rate_minor: number;
  currency: string;
  tax_rate_percent: number;
  active: number | boolean;
  region?: string | null;
  city?: string | null;
  age_bracket?: string | null;
  gender?: string | null;
  interest?: string | null;
  is_agency_rate?: number | boolean;
  agency_price_minor?: number | null;
  updated_at: string;
}

export type AdminSection =
  | 'guide_admin'
  | 'finance'
  | 'payout_requests'
  | 'payment_methods'
  | 'monitoring'
  | 'bi'
  | 'users'
  | 'publisher_tiers'
  | 'pricing'
  | 'apps'
  | 'tips'
  | 'youtube_config'
  | 'settings'
  | 'site_settings'
  | 'seo_war_room'
  | 'ecosystem_v2'
  | 'web_center'
  | 'moderation'
  | 'worth_control_room'
  | 'community'
  | 'compliance'
  | 'legal_forensics'
  | 'database'
  | 'roles'
  | 'advisor_supervision'
  | 'ai_studio';

export interface AdminBackOfficeProps {
  activeSection?: AdminSection;
  onNavigateSection?: (section: AdminSection) => void;
}

export function AdminBackOffice({ activeSection = 'finance', onNavigateSection }: AdminBackOfficeProps = {}) {
  const [data, setData] = useState<{
    users: Array<{
      id: string;
      email: string;
      role: string;
      full_name: string;
      country_code: string;
      kyc_status: string;
      status: string;
      created_at: string;
      payout_method_type?: string | null;
      payout_provider?: string | null;
      payout_account?: string | null;
      payout_account_name?: string | null;
      payout_updated_at?: string | null;
    }>;
    campaigns: Array<{
      id: string;
      advertiser_user_id: string;
      title: string;
      mode: string;
      objective: string;
      billing_model: string;
      channel_type: string;
      currency: string;
      budget_total_minor: number;
      budget_spent_minor: number;
      country_code: string;
      duration_days?: number;
      end_date?: string | null;
      payment_method_id?: string | null;
      payment_method_name?: string | null;
      moderation_status: string;
      status: string;
      created_at: string;
      moderation_note?: string;
      moderation_reasons_json?: string;
      valid_clicks?: number;
      reported_views?: number;
      verified_views?: number;
      estimated_views?: number;
      youtube_pack?: string | null;
      youtube_target_views?: number | null;
      youtube_target_subscribers?: number | null;
      youtube_target_likes?: number | null;
      youtube_target_comments?: number | null;
      youtube_pricing_breakdown_json?: string | null;
      collectiveGoal?: {
        isViewGoal: boolean;
        targetViews: number;
        totalVerifiedViews: number;
        remainingViews: number | null;
        progressPercent: number;
        activePublishersCount: number;
        engagedPublishersCount: number;
        pendingSiblingsCount?: number;
        solidarityHoldActive: boolean;
        solidarityRatio?: number;
        graceHours?: number;
        graceHoursRemaining?: number;
        gracePolicyLabel?: string;
        durationDays?: number;
      } | null;
    }>;
    viewProofs?: Array<{
      reservation_id: string;
      campaign_id: string;
      publisher_id: string;
      status: string;
      reported_views: number;
      verified_views: number;
      views_proof_url: string | null;
      views_reported_at: string | null;
      views_verification_status: string | null;
      proof_note?: string | null;
      campaign_title: string;
      channel_type: string;
      billing_model: string;
      publisher_name: string;
      declared_audience_size: number;
      valid_clicks: number;
    }>;
    payouts: Array<{
      id: string;
      user_id?: string;
      user_full_name?: string | null;
      user_email?: string | null;
      provider?: string | null;
      resolved_payout_method_type?: string | null;
      resolved_payout_account_name?: string | null;
      destination_masked: string;
      net_minor: number;
      currency: string;
      requires_dual_approval: number;
      status: string;
    }>;
    disputes: Array<{ id: string; campaign_id: string; disputed_amount_minor: number; currency: string; reason: string; status: string }>;
    fraudAlerts: Array<{ id: string; severity: string; alert_type: string; details_json: string; created_at: string }>;
    auditLogs: Array<{ id: string; action: string; actor_role: string; target_type: string; created_at: string }>;
    brandSafetyRules: Array<{ id: string; rule_type: string; pattern: string; reason: string }>;
    settings: Record<string, string>;
    ledgerIntegrity: LedgerIntegrityReport;
    trustAndAntiMonopolyOverview?: {
      configuredBaseGraceHours: number;
      activeSolidarityCampaignsCount: number;
      multiPublisherActiveCount: number;
      autoClosedCollectiveCount: number;
      averagePublisherTrustScore: number;
      highTrustPublishersCount: number;
      totalPublishersCount: number;
      adaptiveMatrix: Array<{
        segment: string;
        graceHours: number;
        policyLabel: string;
        solidarityRatioLabel: string;
      }>;
    };
    bi: {
      byCountry: Array<{ country_code: string; campaigns_count: number; total_budget_minor: number; total_spent_minor: number }>;
      byChannel: Array<{ channel_type: string; campaigns_count: number; total_spent_minor: number }>;
    };
    fxRates?: Record<string, number>;
    geoTruthTelemetry?: {
      settings: {
        enabled: boolean;
        downgradePublicIp: boolean;
        blockTrackingPayouts: boolean;
        strictBillingLock: boolean;
      };
      blockedTrackingEventsCount: number;
      geoChallengeAlertsCount: number;
      recentVpnAlerts: Array<{
        id: string;
        alertType: string;
        severity: string;
        campaignId: string | null;
        details: Record<string, unknown>;
        createdAt: string;
      }>;
    };
  } | null>(null);

  const [tab, setTab] = useState<AdminSection>(activeSection);

  useEffect(() => {
    if (activeSection) {
      setTab(activeSection);
    }
  }, [activeSection]);

  const [userQuery, setUserQuery] = useState('');
  const [userRoleFilter, setUserRoleFilter] = useState('ALL');
  const [userStatusFilter, setUserStatusFilter] = useState('ALL');
  const [userKycFilter, setUserKycFilter] = useState('ALL');
  const [financeQuery, setFinanceQuery] = useState('');
  const [payoutStatusFilter, setPayoutStatusFilter] = useState('ALL');
  const [monitoringQuery, setMonitoringQuery] = useState('');
  const [alertSeverityFilter, setAlertSeverityFilter] = useState('ALL');
  const [biQuery, setBiQuery] = useState('');
  const [tipQuery, setTipQuery] = useState('');
  const [tipRoleFilter, setTipRoleFilter] = useState('ALL');
  const [tipTypeFilter, setTipTypeFilter] = useState('ALL');
  const [tipCategoryFilter, setTipCategoryFilter] = useState('ALL');
  const [tipStatusFilter, setTipStatusFilter] = useState('ALL');
  const [modQuery, setModQuery] = useState('');
  const [modStatusFilter, setModStatusFilter] = useState('ALL');
  const [modChannelFilter, setModChannelFilter] = useState('ALL');
  const [modModelFilter, setModModelFilter] = useState('ALL');
  const [dbQuery, setDbQuery] = useState('');
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [dbInventory, setDbInventory] = useState<DatabaseInventoryPayload | null>(null);
  const [syncingDb, setSyncingDb] = useState(false);
  const [storageOverview, setStorageOverview] = useState<DualStorageOverviewPayload | null>(null);
  const [savingStorageConfig, setSavingStorageConfig] = useState(false);
  const [migratingStorage, setMigratingStorage] = useState(false);
  const [purgingBloat, setPurgingBloat] = useState(false);
  const [migrateDeleteSource, setMigrateDeleteSource] = useState(false);
  const [migrateSwitchActive, setMigrateSwitchActive] = useState(true);
  const [trimColdLogsDays, setTrimColdLogsDays] = useState('0');
  const [lastBloatReport, setLastBloatReport] = useState<SupabaseBloatPurgeReportPayload | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Publisher Tiers & Influencer Technical Verification state
  interface AdminInfluencerApplication {
    publisherId: string;
    userId: string;
    publicName: string;
    fullName: string;
    email: string;
    avatarUrl: string | null;
    countryCode: string;
    city: string | null;
    bio: string | null;
    kycStatus: string;
    emailVerified: boolean;
    verificationStatus: string;
    declaredAudienceSize: number;
    calibrationClicks: number;
    trustScore: number;
    channelsCount: number;
    channels: Array<{ id: string; channel_type: string; handle_or_name: string; declared_reach: number }>;
    publisherTier: PublisherTierKey;
    publisherTierLabel: string;
    tierPricePercent: number;
    influencerStatus: InfluencerStatus;
    requestedTier: string | null;
    evidence: InfluencerEvidence | null;
    requestedAt: string | null;
    reviewedAt: string | null;
    reviewNote: string | null;
    eligibility: PublisherEligibilityResult;
  }
  interface TierDraftItem extends PublisherTierConfig {
    universalRulesText: string;
    specificRulesText: string;
  }
  const [tierDrafts, setTierDrafts] = useState<Record<string, TierDraftItem>>({});
  const [infApplications, setInfApplications] = useState<AdminInfluencerApplication[]>([]);
  const [infQuery, setInfQuery] = useState('');
  const [infStatusFilter, setInfStatusFilter] = useState('ALL');
  const [infNotes, setInfNotes] = useState<Record<string, string>>({});

  // Global ConfirmModal state
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });

  const askConfirm = (opts: Omit<ConfirmModalState, 'isOpen'>) => {
    setConfirmModal({ ...opts, isOpen: true });
  };

  // Pricing engine multi-criteria state & Action Modal
  interface CurrencyPolicyItem {
    currency: string;
    label: string;
    symbol: string;
    minorFactor: 1 | 100;
    minCpvMinor: number;
    minCpmMinor: number;
    minPublisherNetCpvMinor: number;
    minCpcMinor: number;
    minCpdMinor: number;
    promoMinPayoutMinor: number;
    standardMinPayoutMinor: number;
    fastTrackMaxMinor: number;
    sampleBudgetMinor: number;
  }
  const [currencyPolicies, setCurrencyPolicies] = useState<CurrencyPolicyItem[]>([]);
  const [selectedPolicyCurrency, setSelectedPolicyCurrency] = useState<string>('XOF');
  const [policyDraft, setPolicyDraft] = useState<{
    minCpvMajor: string;
    minPublisherNetCpvMajor: string;
    minCpmMajor: string;
    minCpcMajor: string;
    minCpdMajor: string;
    promoMinPayoutMajor: string;
    standardMinPayoutMajor: string;
    fastTrackMaxMajor: string;
    sampleBudgetMajor: string;
    syncMatchingPricingRules: boolean;
  }>({
    minCpvMajor: '2.5',
    minPublisherNetCpvMajor: '1',
    minCpmMajor: '2500',
    minCpcMajor: '25',
    minCpdMajor: '2500',
    promoMinPayoutMajor: '500',
    standardMinPayoutMajor: '2500',
    fastTrackMaxMajor: '50000',
    sampleBudgetMajor: '25000',
    syncMatchingPricingRules: true,
  });
  const [savingCurrencyPolicy, setSavingCurrencyPolicy] = useState(false);

  const [pricingRules, setPricingRules] = useState<PricingRule[]>([]);
  const [filteredPricingRules, setFilteredPricingRules] = useState<PricingRule[]>([]);
  const [showAddPricing, setShowAddPricing] = useState(false);
  const [selectedRuleForModal, setSelectedRuleForModal] = useState<PricingRule | null>(null);
  const [isEditingRuleInModal, setIsEditingRuleInModal] = useState(false);
  const [modalEditValues, setModalEditValues] = useState<{
    country_code: string;
    currency: string;
    channel_type: string;
    billing_model: string;
    min_rate_minor: number;
    recommended_rate_minor: number;
    max_rate_minor: number;
    tax_rate_percent: number;
    region: string;
    city: string;
    age_bracket: string;
    gender: string;
    interest: string;
    is_agency_rate: boolean;
    agency_price_minor: number;
  }>({
    country_code: 'BJ',
    currency: 'XOF',
    channel_type: 'whatsapp_status',
    billing_model: 'cpc',
    min_rate_minor: 15,
    recommended_rate_minor: 35,
    max_rate_minor: 150,
    tax_rate_percent: 18.0,
    region: '',
    city: '',
    age_bracket: 'ALL',
    gender: 'ALL',
    interest: 'ALL',
    is_agency_rate: false,
    agency_price_minor: 30,
  });

  // Live Pricing Simulator state
  const [simCriteria, setSimCriteria] = useState({
    countryCode: 'BJ',
    region: '',
    city: '',
    ageBracket: 'ALL',
    gender: 'ALL',
    interest: 'ALL',
    channelType: 'whatsapp_status',
    billingModel: 'CPC',
    isAgency: false,
  });
  const [simResult, setSimResult] = useState<{
    matched: boolean;
    minRateMinor: number;
    recommendedRateMinor?: number;
    maxRateMinor: number;
    isAgencyRate: boolean;
    agencyPriceMinor: number | null;
    effectiveRecommendedMinor: number;
    taxRatePercent: number;
    currency: string;
  } | null>(null);

  useEffect(() => {
    if (tab !== 'pricing') return;
    const t = setTimeout(() => {
      apiRequest<NonNullable<typeof simResult>>('/api/v1/campaigns/pricing/resolve', {
        method: 'POST',
        body: {
          ...simCriteria,
          region: simCriteria.region.trim() || 'ALL',
          city: simCriteria.city.trim() || 'ALL',
        },
      })
        .then(setSimResult)
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [tab, simCriteria, pricingRules]);

  const [newPricingRule, setNewPricingRule] = useState({
    country_code: 'BJ',
    channel_type: 'whatsapp_status',
    billing_model: 'cpc',
    min_rate_minor: 15,
    recommended_rate_minor: 35,
    max_rate_minor: 150,
    currency: 'XOF',
    tax_rate_percent: 18.0,
    region: '',
    city: '',
    age_bracket: 'ALL',
    gender: 'ALL',
    interest: 'ALL',
    is_agency_rate: false,
    agency_price_minor: 30,
  });

  // Time-Series & Conversion Funnel state
  const [timeSeriesData, setTimeSeriesData] = useState<AdminAnalyticsTimeSeriesResponse | null>(null);
  const [viewProofAdjustments, setViewProofAdjustments] = useState<Record<string, string>>({});
  const [verifyingViewId, setVerifyingViewId] = useState<string | null>(null);

  // In-line Moderation Feedback Loop state
  const [selectedCampForMod, setSelectedCampForMod] = useState<string | null>(null);
  const [modDecision, setModDecision] = useState<'approved' | 'needs_revision' | 'rejected'>('approved');
  const [modReasons, setModReasons] = useState<string[]>([]);
  const [modNote, setModNote] = useState<string>('');

  // Settings form state
  const [platformCommissionBps, setPlatformCommissionBps] = useState('1500');
  const [payoutFeeBps, setPayoutFeeBps] = useState('150');
  const [minWithdrawalMinor, setMinWithdrawalMinor] = useState('2500');
  const [defaultCurrency, setDefaultCurrency] = useState('XOF');
  const [dualApprovalThresholdMinor, setDualApprovalThresholdMinor] = useState('25000000');
  const [promoLowPayoutLimitCount, setPromoLowPayoutLimitCount] = useState('100');
  const [promoMinPayoutMinor, setPromoMinPayoutMinor] = useState('500');
  const [standardMinPayoutMinor, setStandardMinPayoutMinor] = useState('2500');
  const [fastTrackEnabled, setFastTrackEnabled] = useState('true');
  const [fastTrackPayoutMaxMinor, setFastTrackPayoutMaxMinor] = useState('50000');
  const [fastTrackMinTrustScore, setFastTrackMinTrustScore] = useState('75');
  const [payoutLateSlaHours, setPayoutLateSlaHours] = useState('24');
  const [gatewayChargeBps, setGatewayChargeBps] = useState('300');
  const [splitCpvCpmPlatformBps, setSplitCpvCpmPlatformBps] = useState('5000');
  const [splitCpcCplPlatformBps, setSplitCpcCplPlatformBps] = useState('3000');
  const [splitCpaForfaitCpdPlatformBps, setSplitCpaForfaitCpdPlatformBps] = useState('2500');
  const [antiMonopolyGraceHours, setAntiMonopolyGraceHours] = useState('12');
  const [fxRatesDraft, setFxRatesDraft] = useState<Record<string, string>>({
    XOF: '1',
    XAF: '1',
    EUR: '655.957',
    USD: '615',
    CAD: '450',
    GNF: '0.07',
    NGN: '0.4',
  });
  const [antiVpnDraft, setAntiVpnDraft] = useState({
    enabled: true,
    downgradePublicIp: true,
    blockTrackingPayouts: true,
    strictBillingLock: true,
  });

  // Admin YouTube Power-Boost Pricing (per 1000 views + prorata) & Default Quantity Presets
  const [ytPricePer1000ViewsMinor, setYtPricePer1000ViewsMinor] = useState('5000');
  const [ytSubscriberPriceMinor, setYtSubscriberPriceMinor] = useState('150');
  const [ytLikePriceMinor, setYtLikePriceMinor] = useState('35');
  const [ytCommentPriceMinor, setYtCommentPriceMinor] = useState('75');
  const [ytDefaultViewQuantities, setYtDefaultViewQuantities] = useState('500,1000,1200,1500,2500,5000,10000');
  const [ytDefaultSubQuantities, setYtDefaultSubQuantities] = useState('25,50,100,250,500');
  const [ytDefaultLikeQuantities, setYtDefaultLikeQuantities] = useState('50,100,250,500,1000');
  const [ytDefaultCommentQuantities, setYtDefaultCommentQuantities] = useState('10,25,50,100,250');
  const [ytMinWatchSeconds, setYtMinWatchSeconds] = useState('30');
  const [ytSubRetentionDays, setYtSubRetentionDays] = useState('30');
  const [ytUnsubscribePenaltyPts, setYtUnsubscribePenaltyPts] = useState('15');
  const [ytAutoVerifyApi, setYtAutoVerifyApi] = useState('false');
  const [ytPacks, setYtPacks] = useState<YouTubePackConfig[]>([
    {
      id: 'views_only',
      label: 'Pack Visibilité Vues Vidéo (≥ 30s)',
      badge: 'Vues P3',
      description: 'Booste les vues réelles sur votre vidéo YouTube (≥ 30s Proof-of-Watch), calculées au prorata exact du tarif pour 1 000 vues.',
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
      description: 'Combine vues YouTube certifiées ≥ 30s et likes authentiques pour accélérer l’algorithme de recommandation.',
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
      description: 'Développe votre base d’abonnés avec maintien obligatoire 30 jours et récupération automatique des gains en cas de désabonnement.',
      defaultActionType: 'subscribe',
      defaultViews: 500,
      defaultSubscribers: 50,
      defaultLikes: 50,
      defaultComments: 0,
    },
    {
      id: 'full_growth',
      label: 'Pack Croissance Complète Power-Boost',
      badge: 'Tout-en-un',
      description: 'Le pack ultime : Vues YouTube ≥ 30s + Abonnés maintenus 30j + Likes + Commentaires qualifiés pour un lancement viral complet.',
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
      description: 'Choisissez ou saisissez librement vos objectifs (ex : 1 200 vues, 1 500 vues, 35 abonnés, 80 likes, 15 commentaires) avec prorata exact.',
      defaultActionType: 'watch_and_sub',
      defaultViews: 1200,
      defaultSubscribers: 25,
      defaultLikes: 100,
      defaultComments: 10,
    },
  ]);

  // OAuth & Social Providers (Google, Facebook, TikTok, Instagram, Telegram & YouTube) dynamic credentials state
  const [googleClientId, setGoogleClientId] = useState('');
  const [googleClientSecret, setGoogleClientSecret] = useState('');
  const [facebookAppId, setFacebookAppId] = useState('');
  const [facebookAppSecret, setFacebookAppSecret] = useState('');
  const [tiktokClientKey, setTiktokClientKey] = useState('');
  const [tiktokClientSecret, setTiktokClientSecret] = useState('');
  const [instagramAppId, setInstagramAppId] = useState('');
  const [instagramAppSecret, setInstagramAppSecret] = useState('');
  const [telegramBotUsername, setTelegramBotUsername] = useState('');
  const [telegramBotToken, setTelegramBotToken] = useState('');
  const [youtubeApiKey, setYoutubeApiKey] = useState('');
  const [youtubeOAuthClientId, setYoutubeOAuthClientId] = useState('');
  const [youtubeOAuthClientSecret, setYoutubeOAuthClientSecret] = useState('');
  const [testingTelegramBot, setTestingTelegramBot] = useState(false);
  const [testingYouTubeApi, setTestingYouTubeApi] = useState(false);
  const [showOAuthSecrets, setShowOAuthSecrets] = useState(false);
  const [copiedCallback, setCopiedCallback] = useState<'google' | 'facebook' | 'tiktok' | 'instagram' | 'youtube' | null>(null);

  // Emergency Kill-Switches & Treasury Circuit Breaker state
  const [emergencyControls, setEmergencyControls] = useState<{
    killswitch_feexpay: boolean;
    killswitch_payouts: boolean;
    killswitch_campaigns_launch: boolean;
    killswitch_whatsapp_status: boolean;
    killswitch_whatsapp_channel: boolean;
    killswitch_tiktok: boolean;
    killswitch_youtube: boolean;
    killswitch_facebook: boolean;
    killswitch_instagram: boolean;
    killswitch_telegram: boolean;
    killswitch_web_partner: boolean;
    treasury_alert_threshold_fcfa: number;
  }>({
    killswitch_feexpay: false,
    killswitch_payouts: false,
    killswitch_campaigns_launch: false,
    killswitch_whatsapp_status: false,
    killswitch_whatsapp_channel: false,
    killswitch_tiktok: false,
    killswitch_youtube: false,
    killswitch_facebook: false,
    killswitch_instagram: false,
    killswitch_telegram: false,
    killswitch_web_partner: false,
    treasury_alert_threshold_fcfa: 1000000,
  });
  const [treasuryHealth, setTreasuryHealth] = useState<{
    ledgerBalanced: boolean;
    varianceScore: number;
    totalCreditsMinor: number;
    totalDebitsMinor: number;
    transactionCount: number;
    status: string;
  } | null>(null);
  const [savingEmergency, setSavingEmergency] = useState(false);

  // Role Capabilities state
  const [rolesCapabilities, setRolesCapabilities] = useState<
    Record<string, { label: string; description: string; capabilities: Record<string, boolean> }>
  >({});
  const [savingRole, setSavingRole] = useState<string | null>(null);
  const [selectedRoleForEdit, setSelectedRoleForEdit] = useState<string>('financier');

  const loadRolesCapabilities = useCallback(() => {
    apiRequest<{ roles: Record<string, { label: string; description: string; capabilities: Record<string, boolean> }> }>(
      '/api/v1/admin/roles-capabilities'
    )
      .then((res) => {
        if (res.roles) setRolesCapabilities(res.roles);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadRolesCapabilities();
  }, [loadRolesCapabilities]);

  const saveRoleCaps = async (roleKey: string) => {
    const roleData = rolesCapabilities[roleKey];
    if (!roleData) return;
    setSavingRole(roleKey);
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/admin/roles-capabilities/${roleKey}`, {
        method: 'PUT',
        body: { capabilities: roleData.capabilities },
      });
      setMsg(`Capacités du rôle « ${roleData.label} » enregistrées et appliquées avec succès.`);
      loadRolesCapabilities();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur sauvegarde capacités rôle.');
    } finally {
      setSavingRole(null);
    }
  };

  const toggleCapability = (roleKey: string, capKey: string) => {
    setRolesCapabilities((prev) => {
      const current = prev[roleKey];
      if (!current) return prev;
      return {
        ...prev,
        [roleKey]: {
          ...current,
          capabilities: {
            ...current.capabilities,
            [capKey]: !current.capabilities[capKey],
          },
        },
      };
    });
  };

  // Mobile Applications download links state
  const [apkUrl, setApkUrl] = useState('');
  const [playstoreUrl, setPlaystoreUrl] = useState('');
  const [appstoreUrl, setAppstoreUrl] = useState('');

  // Tips & In-Push CMS state
  const [tips, setTips] = useState<TipItem[]>([]);
  const [editingTipId, setEditingTipId] = useState<string | null>(null);
  const [tipTargetRole, setTipTargetRole] = useState<'all' | 'advertiser' | 'publisher' | 'agency'>('publisher');
  const [tipCategory, setTipCategory] = useState<TipCategoryId>('audience_growth');
  const [tipTitle, setTipTitle] = useState('');
  const [tipBadgeLabel, setTipBadgeLabel] = useState('');
  const [tipContentType, setTipContentType] = useState<'text' | 'image' | 'video'>('text');
  const [tipMediaUrl, setTipMediaUrl] = useState('');
  const [tipBodyText, setTipBodyText] = useState('');
  const [tipCopyTemplate, setTipCopyTemplate] = useState('');
  const [tipPinHours, setTipPinHours] = useState<number>(24);
  const [tipNotifyOnUpdate, setTipNotifyOnUpdate] = useState(false);
  const [uploadingTipMedia, setUploadingTipMedia] = useState(false);

  // Advertiser Payment Methods state
  const [paymentMethods, setPaymentMethods] = useState<AdvertiserPaymentMethod[]>([]);
  const [pmQuery, setPmQuery] = useState('');
  const [pmTypeFilter, setPmTypeFilter] = useState('ALL');
  const [pmStatusFilter, setPmStatusFilter] = useState('ALL');
  const [showPmForm, setShowPmForm] = useState(false);
  const [editingPmId, setEditingPmId] = useState<string | null>(null);
  const [pmForm, setPmForm] = useState({
    name: '',
    code: '',
    provider_type: 'mobile_money',
    gateway_provider: 'feexpay',
    supported_countries: 'ALL',
    supported_currencies: 'XOF, XAF, EUR, USD, CAD',
    account_details: '',
    instructions: '',
    fee_percent: 0,
    min_amount_minor: 500,
    max_amount_minor: 10000000,
    sort_order: 10,
    active: true,
  });

  const loadAdmin = useCallback(() => {
    apiRequest<NonNullable<typeof data>>('/api/v1/admin/overview')
      .then((res) => {
        setData(res);
        if (res.settings) {
          if (res.settings.platform_commission_bps) setPlatformCommissionBps(res.settings.platform_commission_bps);
          if (res.settings.payout_fee_bps) setPayoutFeeBps(res.settings.payout_fee_bps);
          if (res.settings.min_withdrawal_minor) setMinWithdrawalMinor(res.settings.min_withdrawal_minor);
          if (res.settings.default_currency) setDefaultCurrency(res.settings.default_currency);
          if (res.settings.dual_approval_threshold_minor) setDualApprovalThresholdMinor(res.settings.dual_approval_threshold_minor);
          if (res.settings.promo_low_payout_limit_count) setPromoLowPayoutLimitCount(res.settings.promo_low_payout_limit_count);
          if (res.settings.promo_min_payout_minor) setPromoMinPayoutMinor(res.settings.promo_min_payout_minor);
          if (res.settings.standard_min_payout_minor) setStandardMinPayoutMinor(res.settings.standard_min_payout_minor);
          if (res.settings.fast_track_enabled) setFastTrackEnabled(res.settings.fast_track_enabled);
          if (res.settings.fast_track_payout_max_minor) setFastTrackPayoutMaxMinor(res.settings.fast_track_payout_max_minor);
          if (res.settings.fast_track_min_trust_score) setFastTrackMinTrustScore(res.settings.fast_track_min_trust_score);
          if (res.settings.payout_late_sla_hours) setPayoutLateSlaHours(res.settings.payout_late_sla_hours);
          if (res.settings.gateway_charge_bps) setGatewayChargeBps(res.settings.gateway_charge_bps);
          if (res.settings.split_cpv_cpm_platform_bps) setSplitCpvCpmPlatformBps(res.settings.split_cpv_cpm_platform_bps);
          if (res.settings.split_cpc_cpl_platform_bps) setSplitCpcCplPlatformBps(res.settings.split_cpc_cpl_platform_bps);
          if (res.settings.split_cpa_forfait_cpd_platform_bps) setSplitCpaForfaitCpdPlatformBps(res.settings.split_cpa_forfait_cpd_platform_bps);
          if (res.settings.anti_monopoly_grace_hours) setAntiMonopolyGraceHours(res.settings.anti_monopoly_grace_hours);
          setYtPricePer1000ViewsMinor(res.settings.youtube_price_per_1000_views_minor ?? '5000');
          setYtSubscriberPriceMinor(res.settings.youtube_subscriber_price_minor ?? '150');
          setYtLikePriceMinor(res.settings.youtube_like_price_minor ?? '35');
          setYtCommentPriceMinor(res.settings.youtube_comment_price_minor ?? '75');
          setYtDefaultViewQuantities(res.settings.youtube_default_view_quantities ?? '500, 1000, 1200, 1500, 2500, 5000, 10000');
          setYtDefaultSubQuantities(res.settings.youtube_default_sub_quantities ?? '25, 50, 100, 250, 500');
          setYtDefaultLikeQuantities(res.settings.youtube_default_like_quantities ?? '50, 100, 250, 500, 1000');
          setYtDefaultCommentQuantities(res.settings.youtube_default_comment_quantities ?? '10, 25, 50, 100, 250');
          setYtMinWatchSeconds(res.settings.youtube_min_watch_seconds ?? '30');
          setYtSubRetentionDays(res.settings.youtube_sub_retention_days ?? '30');
          setYtUnsubscribePenaltyPts(res.settings.youtube_unsubscribe_penalty_pts ?? '15');
          setYtAutoVerifyApi(res.settings.youtube_auto_verify_api ?? 'true');
          if (res.settings.youtube_packs_json) {
            try {
              const parsedPacks = JSON.parse(res.settings.youtube_packs_json);
              if (Array.isArray(parsedPacks) && parsedPacks.length > 0) {
                setYtPacks(parsedPacks);
              }
            } catch {
              // keep defaults
            }
          }
          setGoogleClientId(res.settings.google_oauth_client_id ?? '');
          setGoogleClientSecret(res.settings.google_oauth_client_secret ?? '');
          setFacebookAppId(res.settings.facebook_app_id ?? '');
          setFacebookAppSecret(res.settings.facebook_app_secret ?? '');
          setTiktokClientKey(res.settings.tiktok_client_key ?? '');
          setTiktokClientSecret(res.settings.tiktok_client_secret ?? '');
          setInstagramAppId(res.settings.instagram_app_id ?? '');
          setInstagramAppSecret(res.settings.instagram_app_secret ?? '');
          setTelegramBotUsername(res.settings.telegram_bot_username ?? '');
          setTelegramBotToken(res.settings.telegram_bot_token ?? '');
          setYoutubeApiKey(res.settings.youtube_api_key ?? '');
          setYoutubeOAuthClientId(res.settings.youtube_oauth_client_id ?? '');
          setYoutubeOAuthClientSecret(res.settings.youtube_oauth_client_secret ?? '');
          setApkUrl(res.settings.app_download_apk_url && res.settings.app_download_apk_url !== '#' ? res.settings.app_download_apk_url : '');
          setPlaystoreUrl(
            res.settings.app_download_playstore_url && res.settings.app_download_playstore_url !== '#'
              ? res.settings.app_download_playstore_url
              : ''
          );
          setAppstoreUrl(
            res.settings.app_download_appstore_url && res.settings.app_download_appstore_url !== '#'
              ? res.settings.app_download_appstore_url
              : ''
          );
        }
        if (res.fxRates) {
          setFxRatesDraft(
            Object.fromEntries(Object.entries(res.fxRates).map(([k, v]) => [k, String(v)]))
          );
        }
        if (res.geoTruthTelemetry?.settings) {
          setAntiVpnDraft({
            enabled: Boolean(res.geoTruthTelemetry.settings.enabled),
            downgradePublicIp: Boolean(res.geoTruthTelemetry.settings.downgradePublicIp),
            blockTrackingPayouts: Boolean(res.geoTruthTelemetry.settings.blockTrackingPayouts),
            strictBillingLock: Boolean(res.geoTruthTelemetry.settings.strictBillingLock),
          });
        }
      })
      .catch(() => {});
    apiRequest<DatabaseInventoryPayload>('/api/v1/admin/database-inventory').then(setDbInventory).catch(() => {});
    apiRequest<DualStorageOverviewPayload>('/api/v1/admin/storage-overview').then(setStorageOverview).catch(() => {});
    apiRequest<{ rules: PricingRule[] }>('/api/v1/admin/pricing-rules')
      .then((res) => {
        const r = res.rules || [];
        setPricingRules(r);
        setFilteredPricingRules(r);
      })
      .catch(() => {});
    apiRequest<{ list: CurrencyPolicyItem[] }>('/api/v1/admin/currency-policies')
      .then((res) => {
        const list = res.list || [];
        setCurrencyPolicies(list);
        const current = list.find((p) => p.currency === selectedPolicyCurrency) || list[0];
        if (current) {
          const f = current.minorFactor || 1;
          setPolicyDraft((prev) => ({
            ...prev,
            minCpvMajor: String(current.minCpvMinor / f),
            minPublisherNetCpvMajor: String(current.minPublisherNetCpvMinor / f),
            minCpmMajor: String(current.minCpmMinor / f),
            minCpcMajor: String(current.minCpcMinor / f),
            minCpdMajor: String(current.minCpdMinor / f),
            promoMinPayoutMajor: String(current.promoMinPayoutMinor / f),
            standardMinPayoutMajor: String(current.standardMinPayoutMinor / f),
            fastTrackMaxMajor: String(current.fastTrackMaxMinor / f),
            sampleBudgetMajor: String(current.sampleBudgetMinor / f),
          }));
        }
      })
      .catch(() => {});
    apiRequest<AdminAnalyticsTimeSeriesResponse>('/api/v1/admin/analytics/time-series')
      .then(setTimeSeriesData)
      .catch(() => {});
    apiRequest<{ tips: TipItem[] }>('/api/v1/admin/tips')
      .then((res) => setTips(res.tips || []))
      .catch(() => {});
    apiRequest<{ paymentMethods: AdvertiserPaymentMethod[] }>('/api/v1/admin/payment-methods')
      .then((res) => setPaymentMethods(res.paymentMethods || []))
      .catch(() => {});
    apiRequest<{ tiers: PublisherTierConfig[]; applications: AdminInfluencerApplication[] }>('/api/v1/admin/publisher-tiers')
      .then((res) => {
        const draftMap: Record<string, TierDraftItem> = {};
        for (const t of res.tiers || []) {
          draftMap[t.tierKey] = {
            ...t,
            universalRulesText: (t.universalRules || []).join('\n'),
            specificRulesText: (t.specificRules || []).join('\n'),
          };
        }
        setTierDrafts(draftMap);
        setInfApplications(res.applications || []);
      })
      .catch(() => {});
    apiRequest<{
      controls: typeof emergencyControls;
      treasuryHealth: NonNullable<typeof treasuryHealth>;
    }>('/api/v1/admin/emergency-controls')
      .then((res) => {
        if (res.controls) setEmergencyControls(res.controls);
        if (res.treasuryHealth) setTreasuryHealth(res.treasuryHealth);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    loadAdmin();
  }, [loadAdmin]);

  const resetPmForm = () => {
    setEditingPmId(null);
    setPmForm({
      name: '',
      code: '',
      provider_type: 'mobile_money',
      gateway_provider: 'feexpay',
      supported_countries: 'ALL',
      supported_currencies: 'XOF, XAF, EUR, USD, CAD',
      account_details: '',
      instructions: '',
      fee_percent: 0,
      min_amount_minor: 500,
      max_amount_minor: 10000000,
      sort_order: 10,
      active: true,
    });
  };

  const openEditPm = (pm: AdvertiserPaymentMethod) => {
    setEditingPmId(pm.id);
    setPmForm({
      name: pm.name,
      code: pm.code,
      provider_type: pm.provider_type,
      gateway_provider: pm.gateway_provider,
      supported_countries: (pm.supported_countries || ['ALL']).join(', '),
      supported_currencies: (pm.supported_currencies || ['XOF']).join(', '),
      account_details: pm.account_details || '',
      instructions: pm.instructions || '',
      fee_percent: pm.fee_percent ?? 0,
      min_amount_minor: pm.min_amount_minor ?? 500,
      max_amount_minor: pm.max_amount_minor ?? 10000000,
      sort_order: pm.sort_order ?? 10,
      active: Boolean(pm.active),
    });
    setShowPmForm(true);
  };

  const savePaymentMethod = async (e: FormEvent) => {
    e.preventDefault();
    setErr(null);
    setMsg(null);
    try {
      const payload = {
        name: pmForm.name.trim(),
        code: pmForm.code.trim() || undefined,
        provider_type: pmForm.provider_type,
        gateway_provider: pmForm.gateway_provider,
        supported_countries: pmForm.supported_countries,
        supported_currencies: pmForm.supported_currencies,
        account_details: pmForm.account_details.trim() || null,
        instructions: pmForm.instructions.trim() || null,
        fee_percent: Number(pmForm.fee_percent || 0),
        min_amount_minor: Number(pmForm.min_amount_minor || 500),
        max_amount_minor: Number(pmForm.max_amount_minor || 10000000),
        sort_order: Number(pmForm.sort_order || 10),
        active: pmForm.active,
      };
      if (editingPmId) {
        await apiRequest(`/api/v1/admin/payment-methods/${editingPmId}`, {
          method: 'PUT',
          body: payload,
        });
        setMsg(`Mode de paiement « ${payload.name} » mis à jour et synchronisé avec les annonceurs.`);
      } else {
        await apiRequest('/api/v1/admin/payment-methods', {
          method: 'POST',
          body: payload,
        });
        setMsg(`Nouveau mode de paiement « ${payload.name} » ajouté et disponible pour les annonceurs.`);
      }
      resetPmForm();
      setShowPmForm(false);
      loadAdmin();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur enregistrement du mode de paiement.');
    }
  };

  const togglePmActive = async (pm: AdvertiserPaymentMethod) => {
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/admin/payment-methods/${pm.id}`, {
        method: 'PUT',
        body: { active: !pm.active },
      });
      setMsg(`Mode « ${pm.name} » ${!pm.active ? 'activé' : 'désactivé'} avec succès.`);
      loadAdmin();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Impossible de changer le statut du mode de paiement.');
    }
  };

  const deletePaymentMethod = (pm: AdvertiserPaymentMethod) => {
    askConfirm({
      title: 'Supprimer ce mode de paiement',
      message: `Supprimer définitivement « ${pm.name} » ? Les annonceurs ne pourront plus le sélectionner.`,
      confirmLabel: 'Supprimer',
      danger: true,
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          await apiRequest(`/api/v1/admin/payment-methods/${pm.id}`, { method: 'DELETE' });
          setMsg(`Mode de paiement « ${pm.name} » supprimé.`);
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur lors de la suppression.');
        }
      },
    });
  };

  const saveSettings = (e: FormEvent) => {
    e.preventDefault();
    askConfirm({
      title: 'Confirmer la configuration globale',
      message: 'Enregistrer ces nouveaux barèmes de commissions, frais et seuils sur toute la plateforme WhatsAds ?',
      confirmLabel: 'Enregistrer',
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          await apiRequest('/api/v1/admin/settings', {
            method: 'PUT',
            body: {
              platform_commission_bps: platformCommissionBps,
              payout_fee_bps: payoutFeeBps,
              min_withdrawal_minor: standardMinPayoutMinor || minWithdrawalMinor,
              default_currency: defaultCurrency,
              dual_approval_threshold_minor: dualApprovalThresholdMinor,
              promo_low_payout_limit_count: promoLowPayoutLimitCount,
              promo_min_payout_minor: promoMinPayoutMinor,
              standard_min_payout_minor: standardMinPayoutMinor,
              fast_track_enabled: fastTrackEnabled,
              fast_track_payout_max_minor: fastTrackPayoutMaxMinor,
              fast_track_min_trust_score: fastTrackMinTrustScore,
              payout_late_sla_hours: payoutLateSlaHours,
              gateway_charge_bps: gatewayChargeBps,
              split_cpv_cpm_platform_bps: splitCpvCpmPlatformBps,
              split_cpc_cpl_platform_bps: splitCpcCplPlatformBps,
              split_cpa_forfait_cpd_platform_bps: splitCpaForfaitCpdPlatformBps,
              anti_monopoly_grace_hours: antiMonopolyGraceHours,
              youtube_price_per_1000_views_minor: ytPricePer1000ViewsMinor,
              youtube_subscriber_price_minor: ytSubscriberPriceMinor,
              youtube_like_price_minor: ytLikePriceMinor,
              youtube_comment_price_minor: ytCommentPriceMinor,
              youtube_default_view_quantities: ytDefaultViewQuantities.trim(),
              youtube_default_sub_quantities: ytDefaultSubQuantities.trim(),
              youtube_default_like_quantities: ytDefaultLikeQuantities.trim(),
              youtube_default_comment_quantities: ytDefaultCommentQuantities.trim(),
              youtube_min_watch_seconds: ytMinWatchSeconds,
              youtube_sub_retention_days: ytSubRetentionDays,
              youtube_unsubscribe_penalty_pts: ytUnsubscribePenaltyPts,
              youtube_auto_verify_api: ytAutoVerifyApi,
              youtube_packs_json: JSON.stringify(ytPacks),
              google_oauth_client_id: googleClientId.trim(),
              google_oauth_client_secret: googleClientSecret.trim(),
              facebook_app_id: facebookAppId.trim(),
              facebook_app_secret: facebookAppSecret.trim(),
              tiktok_client_key: tiktokClientKey.trim(),
              tiktok_client_secret: tiktokClientSecret.trim(),
              instagram_app_id: instagramAppId.trim(),
              instagram_app_secret: instagramAppSecret.trim(),
              telegram_bot_username: telegramBotUsername.trim().replace(/^@+/, ''),
              telegram_bot_token: telegramBotToken.trim(),
              youtube_api_key: youtubeApiKey.trim(),
              youtube_oauth_client_id: youtubeOAuthClientId.trim(),
              youtube_oauth_client_secret: youtubeOAuthClientSecret.trim(),
              fxRates: Object.fromEntries(
                Object.entries(fxRatesDraft)
                  .map(([k, v]) => [k, Number(v)] as const)
                  .filter(([, n]) => Number.isFinite(n) && n > 0)
              ),
              antiVpn: antiVpnDraft,
            },
          });
          setMsg('Paramètres globaux et identifiants Google, Meta, TikTok, Instagram, Telegram & YouTube enregistrés avec succès.');
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur sauvegarde paramètres.');
        }
      },
    });
  };

  const saveEmergencyControls = async (nextControls = emergencyControls) => {
    setSavingEmergency(true);
    setErr(null);
    setMsg(null);
    try {
      await apiRequest('/api/v1/admin/emergency-controls', {
        method: 'PUT',
        body: { controls: nextControls },
      });
      setEmergencyControls(nextControls);
      setMsg('Contrôles d’urgence et coupe-circuits mis à jour en temps réel.');
      loadAdmin();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur mise à jour des coupe-circuits.');
    } finally {
      setSavingEmergency(false);
    }
  };

  const handleTestTelegramBot = async () => {
    setTestingTelegramBot(true);
    setErr(null);
    setMsg(null);
    try {
      const cleanBotToken = telegramBotToken.trim();
      const res = await apiRequest<{ ok: boolean; username?: string; firstName?: string; error?: string }>(
        '/api/v1/social/telegram/test-bot',
        {
          method: 'POST',
          body: {
            botToken: cleanBotToken && !/^[•*]+$/.test(cleanBotToken) ? cleanBotToken : undefined,
          },
        }
      );
      if (res.ok) {
        if (res.username && !telegramBotUsername.trim()) {
          setTelegramBotUsername(res.username);
        }
        setMsg(`Bot Telegram connecté : @${res.username || 'bot'} (${res.firstName || 'Actif'}).`);
      } else {
        setErr(res.error || 'Échec du test Bot Telegram.');
      }
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur lors du test Bot Telegram.');
    } finally {
      setTestingTelegramBot(false);
    }
  };

  const handleTestYouTubeApi = async () => {
    setTestingYouTubeApi(true);
    setErr(null);
    setMsg(null);
    try {
      const cleanYoutubeKey = youtubeApiKey.trim();
      const res = await apiRequest<{
        ok: boolean;
        sampleTitle?: string;
        sampleChannel?: string;
        viewCount?: number;
        error?: string;
      }>('/api/v1/youtube/admin/test-api', {
        method: 'POST',
        body: {
          apiKey: cleanYoutubeKey && !/^[•*]+$/.test(cleanYoutubeKey) ? cleanYoutubeKey : undefined,
        },
      });
      if (res.ok) {
        setMsg(
          `YouTube Data API v3 opérationnelle ! Vidéo test : « ${res.sampleTitle || 'OK'} » (${Number(res.viewCount || 0).toLocaleString('fr-FR')} vues).`
        );
      } else {
        setErr(res.error || 'Échec du test YouTube Data API v3.');
      }
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur lors du test YouTube Data API v3.');
    } finally {
      setTestingYouTubeApi(false);
    }
  };

  const handleResetYouTubePacks = () => {
    askConfirm({
      title: 'Réinitialiser les packs YouTube',
      message: 'Restaurer les 5 packs YouTube Power-Boost (labels, badges et quantités) aux valeurs d’usine WhatsAds ?',
      confirmLabel: 'Réinitialiser',
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          const res = await apiRequest<{ reset: boolean; packs: YouTubePackConfig[] }>(
            '/api/v1/youtube/admin/reset-packs',
            { method: 'POST' }
          );
          if (Array.isArray(res.packs)) {
            setYtPacks(res.packs);
          }
          setMsg('Packs YouTube Power-Boost réinitialisés aux valeurs par défaut.');
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur réinitialisation des packs YouTube.');
        }
      },
    });
  };

  const saveYouTubeConfig = (e: FormEvent) => {
    e.preventDefault();
    askConfirm({
      title: 'Enregistrer la configuration YouTube',
      message: 'Appliquer les tarifs Power-Boost, les 5 packs, les règles anti-triche 30 jours et les clés YouTube Data API v3 ?',
      confirmLabel: 'Enregistrer YouTube',
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          await apiRequest('/api/v1/admin/settings', {
            method: 'PUT',
            body: {
              youtube_api_key: youtubeApiKey.trim(),
              youtube_oauth_client_id: youtubeOAuthClientId.trim(),
              youtube_oauth_client_secret: youtubeOAuthClientSecret.trim(),
              youtube_price_per_1000_views_minor: ytPricePer1000ViewsMinor,
              youtube_subscriber_price_minor: ytSubscriberPriceMinor,
              youtube_like_price_minor: ytLikePriceMinor,
              youtube_comment_price_minor: ytCommentPriceMinor,
              youtube_default_view_quantities: ytDefaultViewQuantities.trim(),
              youtube_default_sub_quantities: ytDefaultSubQuantities.trim(),
              youtube_default_like_quantities: ytDefaultLikeQuantities.trim(),
              youtube_default_comment_quantities: ytDefaultCommentQuantities.trim(),
              youtube_min_watch_seconds: ytMinWatchSeconds,
              youtube_sub_retention_days: ytSubRetentionDays,
              youtube_unsubscribe_penalty_pts: ytUnsubscribePenaltyPts,
              youtube_auto_verify_api: ytAutoVerifyApi,
              youtube_packs_json: JSON.stringify(ytPacks),
            },
          });
          setMsg('Configuration YouTube complète (API v3, Tarifs Power-Boost, Packs & Anti-Triche 30j) enregistrée.');
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur sauvegarde configuration YouTube.');
        }
      },
    });
  };

  const saveAppLinks = (e: FormEvent) => {
    e.preventDefault();
    askConfirm({
      title: 'Mettre à jour les liens des applications',
      message:
        'Ces liens APK, Google Play et App Store seront immédiatement actifs sur la page d’accueil et dans les tableaux de bord.',
      confirmLabel: 'Publier les liens',
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          await apiRequest('/api/v1/admin/settings', {
            method: 'PUT',
            body: {
              app_download_apk_url: apkUrl.trim() || '#',
              app_download_playstore_url: playstoreUrl.trim() || '#',
              app_download_appstore_url: appstoreUrl.trim() || '#',
            },
          });
          setMsg('Liens de téléchargement APK, Play Store et App Store mis à jour et synchronisés.');
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur mise à jour des liens applications.');
        }
      },
    });
  };

  const handleTipFileUpload = async (file: File) => {
    setUploadingTipMedia(true);
    setErr(null);
    try {
      const uploaded = await uploadMediaFile(file);
      setTipMediaUrl(uploaded.secureUrl);
      setTipContentType(uploaded.resourceType === 'video' ? 'video' : 'image');
      const sizeKb = Math.max(1, Math.round(uploaded.sizeBytes / 1024));
      const note = uploaded.compressed && uploaded.savedPercent ? ` (-${uploaded.savedPercent}%, ${sizeKb} Ko)` : ` (${sizeKb} Ko)`;
      setMsg(`Média de l’astuce compressé et importé${note}.`);
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Impossible d’importer le fichier.');
    } finally {
      setUploadingTipMedia(false);
    }
  };

  const resetTipForm = () => {
    setEditingTipId(null);
    setTipTargetRole('publisher');
    setTipCategory('audience_growth');
    setTipTitle('');
    setTipBadgeLabel('');
    setTipContentType('text');
    setTipMediaUrl('');
    setTipBodyText('');
    setTipCopyTemplate('');
    setTipPinHours(24);
    setTipNotifyOnUpdate(false);
  };

  const startEditTip = (t: TipItem) => {
    setEditingTipId(t.id);
    setTipTargetRole((['all', 'publisher', 'advertiser', 'agency'].includes(t.target_role) ? t.target_role : 'all') as typeof tipTargetRole);
    setTipCategory((t.category || 'general') as TipCategoryId);
    setTipTitle(t.title);
    setTipBadgeLabel(t.badge_label || '');
    setTipContentType(t.content_type || 'text');
    setTipMediaUrl(t.media_url || '');
    setTipBodyText(t.body_text);
    setTipCopyTemplate(t.copy_template || '');
    setTipPinHours(isTipPriorityActive(t.pinned_priority_until) ? 24 : 0);
    setTipNotifyOnUpdate(false);
  };

  const handleCreateTip = (e: FormEvent) => {
    e.preventDefault();
    if (editingTipId) {
      askConfirm({
        title: 'Mettre à jour cette astuce',
        message: tipNotifyOnUpdate
          ? `Enregistrer les modifications de "${tipTitle}" et diffuser une notification + épinglage prioritaire ?`
          : `Enregistrer les modifications de l’astuce "${tipTitle}" dans la base de données ?`,
        confirmLabel: 'Enregistrer',
        onConfirm: async () => {
          setErr(null);
          setMsg(null);
          try {
            const res = await apiRequest<{ updated: boolean; notifiedCount: number }>(
              `/api/v1/admin/tips/${editingTipId}`,
              {
                method: 'PUT',
                body: {
                  targetRole: tipTargetRole,
                  category: tipCategory,
                  title: tipTitle.trim(),
                  badgeLabel: tipBadgeLabel.trim() || null,
                  contentType: tipContentType,
                  mediaUrl: tipContentType === 'text' ? null : tipMediaUrl.trim() || null,
                  bodyText: tipBodyText.trim(),
                  copyTemplate: tipCopyTemplate.trim() || null,
                  rePinHours: tipNotifyOnUpdate ? Math.max(1, tipPinHours || 24) : tipPinHours,
                  notifyUsers: tipNotifyOnUpdate,
                },
              }
            );
            resetTipForm();
            setMsg(
              res.notifiedCount > 0
                ? `Astuce mise à jour, épinglée en priorité et notifiée à ${res.notifiedCount} utilisateur(s).`
                : 'Astuce mise à jour en base de données.'
            );
            loadAdmin();
          } catch (e2: unknown) {
            setErr(e2 instanceof Error ? e2.message : 'Erreur modification astuce.');
          }
        },
      });
      return;
    }

    askConfirm({
      title: 'Publier l’astuce et notifier (In-Push)',
      message: `Diffuser "${tipTitle}" auprès de la cible (${tipTargetRole}) avec notification immédiate${
        tipPinHours > 0 ? ` et épinglage prioritaire pendant ${tipPinHours}h` : ' (rotation aléatoire directe)'
      } ?`,
      confirmLabel: 'Publier & Notifier',
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          const res = await apiRequest<{ tipId: string; notifiedCount: number }>('/api/v1/admin/tips', {
            method: 'POST',
            body: {
              targetRole: tipTargetRole,
              category: tipCategory,
              title: tipTitle.trim(),
              badgeLabel: tipBadgeLabel.trim() || null,
              contentType: tipContentType,
              mediaUrl: tipContentType === 'text' ? null : tipMediaUrl.trim() || null,
              bodyText: tipBodyText.trim(),
              copyTemplate: tipCopyTemplate.trim() || null,
              pinPriorityHours: tipPinHours,
            },
          });
          resetTipForm();
          setMsg(
            `Astuce publiée, notifiée à ${res.notifiedCount} utilisateur(s)${
              tipPinHours > 0 ? ` et épinglée en priorité pendant ${tipPinHours}h` : ''
            }.`
          );
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur création astuce.');
        }
      },
    });
  };

  const handleToggleTipActive = async (t: TipItem) => {
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{ active: boolean }>(`/api/v1/admin/tips/${t.id}/toggle`, { method: 'PATCH' });
      setMsg(res.active ? `Astuce « ${t.title} » réactivée.` : `Astuce « ${t.title} » désactivée.`);
      loadAdmin();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Impossible de changer le statut de l’astuce.');
    }
  };

  const handlePinTip24h = (t: TipItem) => {
    askConfirm({
      title: 'Épingler 24h & Notifier',
      message: `Mettre « ${t.title} » en priorité absolue dans l’épinglage pendant 24h et envoyer une notification aux utilisateurs ciblés (${t.target_role}) ?`,
      confirmLabel: 'Épingler 24h & Notifier',
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          const res = await apiRequest<{ notifiedCount: number }>(`/api/v1/admin/tips/${t.id}`, {
            method: 'PUT',
            body: {
              active: true,
              rePinHours: 24,
              notifyUsers: true,
            },
          });
          setMsg(`« ${t.title} » épinglée pour 24h et notifiée à ${res.notifiedCount} utilisateur(s).`);
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur lors de la mise en priorité 24h.');
        }
      },
    });
  };

  const handleDeleteTip = (tipId: string, title: string) => {
    askConfirm({
      title: 'Supprimer cette astuce',
      message: `Voulez-vous supprimer définitivement l’astuce « ${title} » ?`,
      confirmLabel: 'Supprimer',
      danger: true,
      onConfirm: async () => {
        setErr(null);
        try {
          await apiRequest(`/api/v1/admin/tips/${tipId}`, { method: 'DELETE' });
          if (editingTipId === tipId) resetTipForm();
          setMsg('Astuce supprimée.');
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur suppression astuce.');
        }
      },
    });
  };

  const decidePayout = (payoutId: string, action: 'approve' | 'reject', reason?: string) => {
    if (action === 'reject' && (!reason || reason.trim().length < 3)) {
      setErr('Un motif officiel de rejet (minimum 3 caractères) est obligatoire.');
      return;
    }
    askConfirm({
      title: action === 'approve' ? 'Approuver le retrait' : 'Rejeter le retrait',
      message:
        action === 'approve'
          ? 'Confirmez-vous la validation de ce décaissement éditeur ?'
          : `Confirmez-vous le rejet de cette demande de retrait ? Motif : « ${reason?.trim()} ». Les fonds seront restitués sur le compte de l’éditeur.`,
      confirmLabel: action === 'approve' ? 'Approuver' : 'Rejeter',
      danger: action === 'reject',
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          const res = await apiRequest<{ status: string; message?: string }>(
            `/api/v1/finance/admin/payouts/${payoutId}/decide`,
            {
              method: 'POST',
              body: action === 'reject' ? { action, reason: reason!.trim() } : { action },
            }
          );
          setMsg(res.message || `Retrait mis à jour : ${res.status}`);
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur retrait.');
        }
      },
    });
  };

  const resolveDispute = (disputeId: string, outcome: 'resolved_publisher' | 'resolved_advertiser') => {
    askConfirm({
      title: 'Clôturer le litige financier',
      message:
        outcome === 'resolved_publisher'
          ? 'Libérer les fonds bloqués en faveur de l’éditeur ?'
          : 'Rembourser les fonds bloqués à l’annonceur ?',
      confirmLabel: 'Confirmer la décision',
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          await apiRequest(`/api/v1/finance/admin/disputes/${disputeId}/resolve`, {
            method: 'POST',
            body: { outcome },
          });
          setMsg(`Litige clôturé (${outcome}).`);
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur résolution litige.');
        }
      },
    });
  };

  const moderateCampaign = (
    campId: string,
    moderationStatus: 'approved' | 'rejected' | 'needs_revision',
    note?: string,
    reasons?: string[]
  ) => {
    askConfirm({
      title: 'Confirmer la décision de modération',
      message:
        moderationStatus === 'approved'
          ? 'Approuver et activer cette campagne immédiatement pour la diffusion ?'
          : moderationStatus === 'needs_revision'
          ? 'Renvoyer cette campagne à l’annonceur avec ces instructions de modification ?'
          : 'Rejeter définitivement cette campagne pour non-conformité ?',
      confirmLabel: 'Appliquer & Notifier',
      danger: moderationStatus === 'rejected',
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          await apiRequest(`/api/v1/admin/campaigns/${campId}/moderate`, {
            method: 'POST',
            body: {
              moderationStatus,
              note:
                note ||
                (moderationStatus === 'needs_revision'
                  ? 'Veuillez réviser les éléments signalés.'
                  : 'Décision de modération WhatsAds'),
              reasons: reasons || [],
            },
          });
          setMsg(
            moderationStatus === 'approved'
              ? 'Campagne approuvée avec succès.'
              : moderationStatus === 'needs_revision'
              ? 'Demande de modifications transmise à l’annonceur.'
              : 'Campagne rejetée.'
          );
          setSelectedCampForMod(null);
          setModReasons([]);
          setModNote('');
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur modération.');
        }
      },
    });
  };

  const handleSelectPolicyCurrency = (code: string) => {
    setSelectedPolicyCurrency(code);
    const found = currencyPolicies.find((p) => p.currency === code);
    if (found) {
      const f = found.minorFactor || 1;
      setPolicyDraft((prev) => ({
        ...prev,
        minCpvMajor: String(found.minCpvMinor / f),
        minPublisherNetCpvMajor: String(found.minPublisherNetCpvMinor / f),
        minCpmMajor: String(found.minCpmMinor / f),
        minCpcMajor: String(found.minCpcMinor / f),
        minCpdMajor: String(found.minCpdMinor / f),
        promoMinPayoutMajor: String(found.promoMinPayoutMinor / f),
        standardMinPayoutMajor: String(found.standardMinPayoutMinor / f),
        fastTrackMaxMajor: String(found.fastTrackMaxMinor / f),
        sampleBudgetMajor: String(found.sampleBudgetMinor / f),
      }));
    }
  };

  const handleSaveCurrencyPolicy = async (e: FormEvent) => {
    e.preventDefault();
    const active = currencyPolicies.find((p) => p.currency === selectedPolicyCurrency);
    const factor = active?.minorFactor || (['EUR', 'USD', 'CAD'].includes(selectedPolicyCurrency) ? 100 : 1);
    setSavingCurrencyPolicy(true);
    setErr(null);
    setMsg(null);
    try {
      await apiRequest(`/api/v1/admin/currency-policies/${encodeURIComponent(selectedPolicyCurrency)}`, {
        method: 'PUT',
        body: {
          minCpvMinor: Number(policyDraft.minCpvMajor) * factor,
          minPublisherNetCpvMinor: Number(policyDraft.minPublisherNetCpvMajor) * factor,
          minCpmMinor: Math.round(Number(policyDraft.minCpmMajor) * factor),
          minCpcMinor: Math.round(Number(policyDraft.minCpcMajor) * factor),
          minCpdMinor: Math.round(Number(policyDraft.minCpdMajor) * factor),
          promoMinPayoutMinor: Math.round(Number(policyDraft.promoMinPayoutMajor) * factor),
          standardMinPayoutMinor: Math.round(Number(policyDraft.standardMinPayoutMajor) * factor),
          fastTrackMaxMinor: Math.round(Number(policyDraft.fastTrackMaxMajor) * factor),
          sampleBudgetMinor: Math.round(Number(policyDraft.sampleBudgetMajor) * factor),
          syncMatchingPricingRules: policyDraft.syncMatchingPricingRules,
        },
      });
      setMsg(
        `Planchers et seuils ${selectedPolicyCurrency} enregistrés : tout le site (accueil, simulateurs, FAQ, retraits) affiche désormais vos nouveaux montants.`
      );
      await refreshSiteConfig(true);
      loadAdmin();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur lors de la sauvegarde des planchers par devise.');
    } finally {
      setSavingCurrencyPolicy(false);
    }
  };

  const handleCreatePricingRule = (e: FormEvent) => {
    e.preventDefault();
    askConfirm({
      title: 'Créer ce barème tarifaire',
      message: `Ajouter la règle ${newPricingRule.country_code} ${newPricingRule.city ? `(${newPricingRule.city})` : ''} / ${newPricingRule.channel_type} (${newPricingRule.billing_model}) ?`,
      confirmLabel: 'Enregistrer le barème',
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          await apiRequest('/api/v1/admin/pricing-rules', {
            method: 'POST',
            body: {
              countryCode: newPricingRule.country_code,
              channelType: newPricingRule.channel_type,
              billingModel: newPricingRule.billing_model,
              minRateMinor: newPricingRule.min_rate_minor,
              recommendedRateMinor: newPricingRule.recommended_rate_minor,
              maxRateMinor: newPricingRule.max_rate_minor,
              currency: newPricingRule.currency,
              taxRatePercent: newPricingRule.tax_rate_percent,
              region: newPricingRule.region.trim() || null,
              city: newPricingRule.city.trim() || null,
              ageBracket: newPricingRule.age_bracket || 'ALL',
              gender: newPricingRule.gender || 'ALL',
              interest: newPricingRule.interest || 'ALL',
              isAgencyRate: Boolean(newPricingRule.is_agency_rate),
              agencyPriceMinor: newPricingRule.is_agency_rate ? newPricingRule.agency_price_minor : null,
            },
          });
          setMsg('Nouveau barème publicitaire multi-critères ajouté avec succès.');
          setShowAddPricing(false);
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur création règle de prix.');
        }
      },
    });
  };

  const handleOpenRuleModal = (rule: PricingRule) => {
    setSelectedRuleForModal(rule);
    setIsEditingRuleInModal(false);
    setModalEditValues({
      country_code: rule.country_code,
      currency: rule.currency,
      channel_type: rule.channel_type,
      billing_model: rule.billing_model,
      min_rate_minor: rule.min_rate_minor,
      recommended_rate_minor: rule.recommended_rate_minor,
      max_rate_minor: rule.max_rate_minor,
      tax_rate_percent: rule.tax_rate_percent,
      region: rule.region && rule.region !== 'ALL' ? rule.region : '',
      city: rule.city && rule.city !== 'ALL' ? rule.city : '',
      age_bracket: rule.age_bracket || 'ALL',
      gender: rule.gender || 'ALL',
      interest: rule.interest || 'ALL',
      is_agency_rate: Boolean(rule.is_agency_rate),
      agency_price_minor: rule.agency_price_minor || rule.recommended_rate_minor,
    });
  };

  const handleSaveModalEdit = () => {
    if (!selectedRuleForModal) return;
    askConfirm({
      title: 'Confirmer la modification du barème',
      message: `Enregistrer les nouveaux paramètres pour ${modalEditValues.country_code} / ${modalEditValues.channel_type} ?`,
      confirmLabel: 'Enregistrer',
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/admin/pricing-rules/${selectedRuleForModal.id}`, {
            method: 'PUT',
            body: {
              countryCode: modalEditValues.country_code.toUpperCase(),
              currency: modalEditValues.currency.toUpperCase(),
              channelType: modalEditValues.channel_type,
              billingModel: modalEditValues.billing_model,
              minRateMinor: modalEditValues.min_rate_minor,
              recommendedRateMinor: modalEditValues.recommended_rate_minor,
              maxRateMinor: modalEditValues.max_rate_minor,
              taxRatePercent: modalEditValues.tax_rate_percent,
              region: modalEditValues.region.trim() || 'ALL',
              city: modalEditValues.city.trim() || 'ALL',
              ageBracket: modalEditValues.age_bracket || 'ALL',
              gender: modalEditValues.gender || 'ALL',
              interest: modalEditValues.interest || 'ALL',
              isAgencyRate: modalEditValues.is_agency_rate,
              agencyPriceMinor: modalEditValues.is_agency_rate ? modalEditValues.agency_price_minor : null,
            },
          });
          setMsg('Barème tarifaire mis à jour avec succès.');
          setIsEditingRuleInModal(false);
          setSelectedRuleForModal(null);
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur modification barème.');
        }
      },
    });
  };

  const handleDuplicatePricingRule = (rule: PricingRule) => {
    setNewPricingRule({
      country_code: rule.country_code,
      channel_type: rule.channel_type,
      billing_model: rule.billing_model,
      min_rate_minor: rule.min_rate_minor,
      recommended_rate_minor: rule.recommended_rate_minor,
      max_rate_minor: rule.max_rate_minor,
      currency: rule.currency,
      tax_rate_percent: rule.tax_rate_percent,
      region: rule.region || '',
      city: rule.city || '',
      age_bracket: rule.age_bracket || 'ALL',
      gender: rule.gender || 'ALL',
      interest: rule.interest || 'ALL',
      is_agency_rate: Boolean(rule.is_agency_rate),
      agency_price_minor: rule.agency_price_minor || rule.recommended_rate_minor,
    });
    setSelectedRuleForModal(null);
    setShowAddPricing(true);
    setMsg('Paramètres copiés dans le formulaire de création.');
  };

  const handleTogglePricingActive = (rule: PricingRule) => {
    const newActive = !rule.active;
    askConfirm({
      title: newActive ? 'Activer ce barème' : 'Désactiver ce barème',
      message: `Confirmer le passage au statut ${newActive ? 'ACTIF' : 'INACTIF'} pour ${rule.country_code} (${rule.channel_type}) ?`,
      confirmLabel: 'Confirmer',
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/admin/pricing-rules/${rule.id}`, {
            method: 'PUT',
            body: { active: newActive },
          });
          setSelectedRuleForModal((prev) => (prev && prev.id === rule.id ? { ...prev, active: newActive } : prev));
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur modification barème.');
        }
      },
    });
  };

  const handleDeletePricingRule = (ruleId: string) => {
    askConfirm({
      title: 'Supprimer cette règle tarifaire',
      message: 'Cette action supprimera définitivement ce barème publicitaire.',
      confirmLabel: 'Supprimer',
      danger: true,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/admin/pricing-rules/${ruleId}`, { method: 'DELETE' });
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur suppression barème.');
        }
      },
    });
  };

  const executeUserAction = (userId: string, action: 'suspend' | 'activate' | 'sanction' | 'verify_kyc') => {
    const labelMap = {
      suspend: 'Suspendre ce compte utilisateur ?',
      activate: 'Réactiver ce compte utilisateur ?',
      sanction: 'Appliquer une sanction disciplinaire à cet utilisateur ?',
      verify_kyc: 'Valider manuellement le KYC de cet utilisateur ?',
    };
    askConfirm({
      title: 'Confirmation action utilisateur',
      message: labelMap[action],
      confirmLabel: 'Confirmer',
      danger: action === 'suspend' || action === 'sanction',
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/admin/users/${userId}/action`, {
            method: 'POST',
            body: { action, kycStatus: action === 'verify_kyc' ? 'verified' : undefined },
          });
          setMsg('Statut utilisateur mis à jour.');
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur action utilisateur.');
        }
      },
    });
  };

  const deleteUserAccount = (userId: string) => {
    askConfirm({
      title: 'Suppression définitive du compte',
      message: 'Êtes-vous sûr de vouloir supprimer définitivement cet utilisateur et ses données associées ?',
      confirmLabel: 'Supprimer définitivement',
      danger: true,
      onConfirm: async () => {
        try {
          await apiRequest(`/api/v1/admin/users/${userId}`, { method: 'DELETE' });
          setMsg('Compte utilisateur supprimé.');
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur suppression utilisateur.');
        }
      },
    });
  };

  const saveTierConfig = (tierKey: PublisherTierKey) => {
    const draft = tierDrafts[tierKey];
    if (!draft) return;
    askConfirm({
      title: `Enregistrer le palier « ${draft.label} »`,
      message: `Appliquer le multiplicateur tarifaire ${draft.pricePercent}% et les critères universels/spécifiques dans WhatsAds & Supabase ?`,
      confirmLabel: 'Enregistrer',
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          await apiRequest(`/api/v1/admin/publisher-tiers/${tierKey}`, {
            method: 'PUT',
            body: {
              label: draft.label,
              pricePercent: Number(draft.pricePercent),
              commissionBps: Number(draft.commissionBps),
              minAudienceSize: Number(draft.minAudienceSize),
              minCalibrationClicks: Number(draft.minCalibrationClicks),
              minTrustScore: Number(draft.minTrustScore),
              minActiveChannels: Number(draft.minActiveChannels),
              minAccountAgeDays: Number(draft.minAccountAgeDays),
              description: draft.description,
              universalRules: draft.universalRulesText
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean),
              specificRules: draft.specificRulesText
                .split('\n')
                .map((s) => s.trim())
                .filter(Boolean),
            },
          });
          setMsg(`Configuration « ${draft.label} » (${draft.pricePercent}%) enregistrée et synchronisée.`);
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur sauvegarde catégorie éditeur.');
        }
      },
    });
  };

  const decideInfluencerApplication = (
    app: AdminInfluencerApplication,
    decision: 'approved' | 'rejected' | 'downgrade_standard',
    approvedTier?: 'creator' | 'influencer'
  ) => {
    const note = (infNotes[app.publisherId] || '').trim();
    const labelMap = {
      approved:
        approvedTier === 'creator'
          ? `Valider « ${app.publicName} » au rang Micro-Créateur ?`
          : `Valider « ${app.publicName} » au rang Influenceur Certifié ?`,
      rejected: `Rejeter la demande Influenceur de « ${app.publicName} » ?`,
      downgrade_standard: `Replacer « ${app.publicName} » au statut Particulier Simple (100%) ?`,
    };
    askConfirm({
      title: 'Décision Audit Technique Éditeur',
      message: labelMap[decision],
      confirmLabel: 'Confirmer & Notifier',
      danger: decision !== 'approved',
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          const res = await apiRequest<{ publisherTierLabel: string; tierPricePercent: number }>(
            `/api/v1/admin/influencer-applications/${app.publisherId}/decide`,
            {
              method: 'POST',
              body: { decision, approvedTier, note: note || undefined },
            }
          );
          setMsg(
            `Décision appliquée pour ${app.publicName} : ${res.publisherTierLabel} (${res.tierPricePercent}%).`
          );
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur décision technique.');
        }
      },
    });
  };

  const triggerDatabaseSync = () => {
    askConfirm({
      title: 'Synchroniser vers PostgreSQL / Supabase',
      message: 'Lancer la synchronisation complète des 45 tables et agrégats vers PostgreSQL / Supabase ?',
      confirmLabel: 'Synchroniser maintenant',
      onConfirm: async () => {
        setSyncingDb(true);
        setErr(null);
        setMsg(null);
        try {
          const res = await apiRequest<{
            syncResult: { postgresSynced: boolean; tablesSynced: number; recordsSynced: number; reason?: string };
            inventory: DatabaseInventoryPayload;
          }>('/api/v1/admin/database-sync', { method: 'POST' });
          setDbInventory(res.inventory);
          if (res.syncResult.postgresSynced) {
            setMsg(
              `Synchronisation PostgreSQL/Supabase réussie : ${res.syncResult.tablesSynced} tables et ${res.syncResult.recordsSynced} lignes.`
            );
          } else {
            setMsg(res.syncResult.reason || 'Tables et agrégats synchronisés.');
          }
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur lors de la synchronisation.');
        } finally {
          setSyncingDb(false);
        }
      },
    });
  };

  const downloadPostgresSchema = () => {
    askConfirm({
      title: 'Télécharger le schéma SQL PostgreSQL',
      message: 'Télécharger le fichier DDL complet des 45 tables pour PostgreSQL / Supabase ?',
      confirmLabel: 'Télécharger SQL',
      onConfirm: async () => {
        try {
          const res = await apiRequest<{ sql: string }>('/api/v1/admin/postgresql-schema');
          const blob = new Blob([res.sql], { type: 'text/sql;charset=utf-8' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = 'whatsads_postgresql_45_tables.sql';
          a.click();
          URL.revokeObjectURL(url);
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Impossible de télécharger le schéma SQL.');
        }
      },
    });
  };

  const purgeTestArtifacts = () => {
    askConfirm({
      title: 'Purger les résidus de tests automatisés',
      message:
        'Supprimer les comptes pollués (@whatsads.local, Editeur pub_mix_*, Editeur pub_rej_*) et leurs campagnes/réservations de test tout en conservant les 4 comptes démo officiels (Éditeur, Annonceur, Agence, Super Admin) ?',
      confirmLabel: 'Purger les résidus de test',
      danger: false,
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          const res = await apiRequest<{
            deletedUsers: number;
            deletedCampaigns: number;
            deletedReservations: number;
            inventory: DatabaseInventoryPayload;
          }>('/api/v1/admin/test-artifacts', {
            method: 'DELETE',
          });
          setDbInventory(res.inventory);
          setMsg(
            `Purge terminée : ${res.deletedUsers} compte(s) pollué(s), ${res.deletedCampaigns} campagne(s) et ${res.deletedReservations} réservation(s) de test supprimés. Les 4 comptes démo officiels ont été conservés.`
          );
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Impossible de purger les résidus de test.');
        }
      },
    });
  };

  const purgeTestAccounts = () => {
    askConfirm({
      title: 'Supprimer les 4 comptes démo @whatsads.test',
      message:
        'Attention : ceci supprime définitivement les 4 comptes démo @whatsads.test (Éditeur, Annonceur, Agence, Super Admin test). Le compte Super Admin réel est conservé.',
      confirmLabel: 'Supprimer les 4 comptes démo',
      danger: true,
      onConfirm: async () => {
        setErr(null);
        setMsg(null);
        try {
          const res = await apiRequest<{ deletedUsers: number; inventory: DatabaseInventoryPayload }>(
            '/api/v1/admin/test-accounts',
            {
              method: 'DELETE',
            }
          );
          setDbInventory(res.inventory);
          setMsg(`${res.deletedUsers} compte(s) de test temporaire(s) supprimé(s).`);
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Impossible de supprimer les comptes de test.');
        }
      },
    });
  };

  const updateStorageConfig = async (patch: {
    activeProvider?: 'backblaze_b2' | 'cloudflare_r2';
    b2Enabled?: boolean;
    r2Enabled?: boolean;
    autoFailoverEnabled?: boolean;
    zeroBase64InSupabase?: boolean;
    bucketPrivateMode?: boolean;
  }) => {
    setSavingStorageConfig(true);
    setErr(null);
    setMsg(null);
    try {
      const res = await apiRequest<{
        overview: DualStorageOverviewPayload;
        inventory: DatabaseInventoryPayload;
      }>('/api/v1/admin/storage-config', {
        method: 'PUT',
        body: patch,
      });
      setStorageOverview(res.overview);
      setDbInventory(res.inventory);
      setMsg(
        `Configuration stockage mise à jour : fournisseur principal ${
          res.overview.settings.activeProvider === 'backblaze_b2' ? 'Backblaze B2' : 'Cloudflare R2'
        }.`
      );
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur mise à jour stockage.');
    } finally {
      setSavingStorageConfig(false);
    }
  };

  const runStorageMigration = (fromProvider: 'backblaze_b2' | 'cloudflare_r2', toProvider: 'backblaze_b2' | 'cloudflare_r2') => {
    const fromLabel = fromProvider === 'backblaze_b2' ? 'Backblaze B2' : 'Cloudflare R2';
    const toLabel = toProvider === 'backblaze_b2' ? 'Backblaze B2' : 'Cloudflare R2';
    askConfirm({
      title: `Transférer les médias : ${fromLabel} → ${toLabel}`,
      message: `Copier tous les médias stockés sur ${fromLabel} vers ${toLabel}${
        migrateSwitchActive ? ` puis activer ${toLabel} comme stockage principal` : ''
      }${migrateDeleteSource ? ' et supprimer les copies sources après vérification' : ' (en gardant les sources par sécurité)'} ?`,
      confirmLabel: `Migrer vers ${toLabel}`,
      danger: migrateDeleteSource,
      onConfirm: async () => {
        setMigratingStorage(true);
        setErr(null);
        setMsg(null);
        try {
          let totalMigrated = 0;
          let totalDeleted = 0;
          let totalFailed = 0;
          let remaining = 1;
          let rounds = 0;

          while (remaining > 0 && rounds < 20) {
            rounds += 1;
            const res = await apiRequest<{
              migration: {
                migratedCount: number;
                skippedCount: number;
                failedCount: number;
                remainingCount: number;
                deletedFromSourceCount: number;
                errors: string[];
              };
              overview: DualStorageOverviewPayload;
              inventory: DatabaseInventoryPayload;
            }>('/api/v1/admin/storage/migrate', {
              method: 'POST',
              body: {
                fromProvider,
                toProvider,
                batchSize: 50,
                deleteSource: migrateDeleteSource,
                switchActiveOnComplete: migrateSwitchActive,
              },
            });

            totalMigrated += res.migration.migratedCount;
            totalDeleted += res.migration.deletedFromSourceCount;
            totalFailed += res.migration.failedCount;
            remaining = res.migration.remainingCount;
            setStorageOverview(res.overview);
            setDbInventory(res.inventory);

            if (res.migration.migratedCount === 0 || res.migration.failedCount > 0) {
              if (res.migration.errors.length > 0) {
                setErr(`Transfert partiel : ${res.migration.errors[0]}`);
              }
              break;
            }
          }

          setMsg(
            `Migration ${fromLabel} → ${toLabel} terminée : ${totalMigrated} objet(s) transféré(s)${
              totalDeleted > 0 ? `, ${totalDeleted} supprimé(s) sur la source` : ''
            }, ${remaining} restant(s)${totalFailed > 0 ? `, ${totalFailed} erreur(s)` : ''}.`
          );
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur lors du transfert de stockage.');
        } finally {
          setMigratingStorage(false);
        }
      },
    });
  };

  const runPurgeSupabaseBloat = () => {
    const days = Number(trimColdLogsDays || 0);
    askConfirm({
      title: 'Purger les Base64 & Compacter Supabase (VACUUM FULL)',
      message: `Cette action décharge les éventuels médias locaux vers le stockage actif, met à NULL toutes les colonnes Base64/QR lourdes, nettoie les sessions expirées${
        days > 0 ? ` et supprime les logs de télémétrie de plus de ${days} jours` : ''
      }, puis exécute VACUUM FULL sur Supabase pour libérer l'espace disque des 500 Mo.`,
      confirmLabel: 'Purger & Compacter maintenant',
      danger: days > 0,
      onConfirm: async () => {
        setPurgingBloat(true);
        setErr(null);
        setMsg(null);
        try {
          const res = await apiRequest<{
            report: SupabaseBloatPurgeReportPayload;
            overview: DualStorageOverviewPayload;
            inventory: DatabaseInventoryPayload;
          }>('/api/v1/admin/database/purge-bloat', {
            method: 'POST',
            body: {
              trimColdLogsDays: days,
              vacuumFull: true,
            },
          });
          setLastBloatReport(res.report);
          setStorageOverview(res.overview);
          setDbInventory(res.inventory);
          const freedMb =
            res.report.pgFreedBytes !== null
              ? `${(res.report.pgFreedBytes / (1024 * 1024)).toFixed(2)} Mo libérés sur Supabase`
              : `${res.report.sqliteScrubbedRows} ligne(s) nettoyée(s) localement`;
          setMsg(
            `Purge & compactage terminés (${res.report.backfilledMediaCount} média(s) transféré(s) vers le cloud, ${freedMb}).`
          );
          loadAdmin();
        } catch (e2: unknown) {
          setErr(e2 instanceof Error ? e2.message : 'Erreur lors de la purge & compactage Supabase.');
        } finally {
          setPurgingBloat(false);
        }
      },
    });
  };

  const handleVerifyViews = async (reservationId: string, decision: 'verified' | 'reject', defaultReported: number) => {
    setVerifyingViewId(reservationId);
    setErr(null);
    setMsg(null);
    try {
      const overrideVal = viewProofAdjustments[reservationId];
      const verifiedViews =
        decision === 'verified'
          ? overrideVal !== undefined && overrideVal.trim() !== ''
            ? Math.max(0, Number(overrideVal))
            : defaultReported
          : 0;
      await apiRequest(`/api/v1/admin/reservations/${reservationId}/verify-views`, {
        method: 'POST',
        body: { decision, verifiedViews },
      });
      setMsg(
        decision === 'verified'
          ? `Vues validées (${verifiedViews.toLocaleString('fr-FR')} vues).`
          : 'Preuve de vues rejetée ; l’éditeur a été notifié.'
      );
      loadAdmin();
    } catch (e2: unknown) {
      setErr(e2 instanceof Error ? e2.message : 'Erreur vérification des vues.');
    } finally {
      setVerifyingViewId(null);
    }
  };

  if (!data) {
    return <div className="text-xs text-slate-500">Chargement du Back-Office Administrateur...</div>;
  }

  const pendingPayoutsCount = data.payouts.filter((p) => ['requested', 'first_approved'].includes(p.status)).length;
  const openDisputesCount = data.disputes.filter((d) => d.status === 'open').length;
  const pendingModerationCount = data.campaigns.filter((c) => c.moderation_status === 'pending_review').length;

  const filteredUsers = data.users.filter((u) => {
    if (userRoleFilter !== 'ALL' && u.role !== userRoleFilter) return false;
    if (userStatusFilter !== 'ALL' && u.status !== userStatusFilter) return false;
    if (userKycFilter !== 'ALL' && u.kyc_status !== userKycFilter) return false;
    return matchesSmartQuery(
      userQuery,
      u.full_name,
      u.email,
      u.role,
      u.country_code,
      u.status,
      u.kyc_status,
      u.payout_provider,
      u.payout_account,
      u.payout_account_name
    );
  });

  const filteredPayouts = data.payouts.filter((p) => {
    if (payoutStatusFilter !== 'ALL' && p.status !== payoutStatusFilter) return false;
    return matchesSmartQuery(
      financeQuery,
      p.destination_masked,
      p.currency,
      p.status,
      p.net_minor,
      p.user_full_name,
      p.user_email,
      p.provider,
      p.resolved_payout_method_type,
      p.resolved_payout_account_name
    );
  });

  const filteredPaymentMethods = paymentMethods.filter((pm) => {
    if (pmTypeFilter !== 'ALL' && pm.provider_type !== pmTypeFilter) return false;
    if (pmStatusFilter === 'active' && !pm.active) return false;
    if (pmStatusFilter === 'inactive' && pm.active) return false;
    return matchesSmartQuery(
      pmQuery,
      pm.name,
      pm.code,
      pm.provider_type,
      pm.gateway_provider,
      pm.account_details,
      pm.instructions,
      ...(pm.supported_countries || []),
      ...(pm.supported_currencies || [])
    );
  });

  const filteredDisputes = data.disputes.filter((d) =>
    matchesSmartQuery(financeQuery, d.reason, d.status, d.currency, d.campaign_id, d.disputed_amount_minor)
  );

  const filteredFraudAlerts = data.fraudAlerts.filter((a) => {
    if (alertSeverityFilter !== 'ALL' && a.severity !== alertSeverityFilter) return false;
    return matchesSmartQuery(monitoringQuery, a.alert_type, a.severity, a.details_json);
  });

  const filteredAuditLogs = data.auditLogs.filter((l) =>
    matchesSmartQuery(monitoringQuery, l.action, l.actor_role, l.target_type)
  );

  const filteredBiByCountry = data.bi.byCountry.filter((b) => matchesSmartQuery(biQuery, b.country_code));
  const filteredBiByChannel = data.bi.byChannel.filter((b) => matchesSmartQuery(biQuery, b.channel_type));

  const filteredTips = tips.filter((t) => {
    if (tipRoleFilter !== 'ALL' && t.target_role !== tipRoleFilter) return false;
    if (tipTypeFilter !== 'ALL' && t.content_type !== tipTypeFilter) return false;
    if (tipCategoryFilter !== 'ALL' && (t.category || 'general') !== tipCategoryFilter) return false;
    if (tipStatusFilter === 'active' && !t.active) return false;
    if (tipStatusFilter === 'inactive' && t.active) return false;
    if (tipStatusFilter === 'priority' && !isTipPriorityActive(t.pinned_priority_until)) return false;
    return matchesSmartQuery(
      tipQuery,
      t.title,
      t.body_text,
      t.copy_template || '',
      t.badge_label || '',
      getTipCategoryMeta(t.category).label,
      t.target_role,
      t.content_type
    );
  });

  const filteredModerationCampaigns = data.campaigns.filter((c) => {
    if (modStatusFilter !== 'ALL' && c.moderation_status !== modStatusFilter) return false;
    if (modChannelFilter !== 'ALL' && c.channel_type !== modChannelFilter) return false;
    if (modModelFilter !== 'ALL' && c.billing_model !== modModelFilter) return false;
    return matchesSmartQuery(modQuery, c.title, c.channel_type, c.billing_model, c.country_code, c.moderation_status);
  });

  const filteredDbTables = (dbInventory?.tables || []).filter((t) => matchesSmartQuery(dbQuery, t.name, t.rowCount));
  const filteredDbSyncRuns = (dbInventory?.recentSyncRuns || []).filter((r) =>
    matchesSmartQuery(dbQuery, r.sync_type, r.target_engine, r.status)
  );

  return (
    <div className="space-y-6">
      {/* Executive Admin KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Utilisateurs inscrits</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900">{data.users.length}</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Campagnes totales</span>
            <Layers className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900">{data.campaigns.length}</div>
        </div>
        <button
          type="button"
          onClick={() => {
            setTab('payout_requests');
            onNavigateSection?.('payout_requests');
          }}
          className="bg-white border border-slate-200 hover:border-amber-400 rounded-2xl p-4 space-y-1 text-left transition-colors"
        >
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Retraits en attente</span>
            <Banknote className="w-4 h-4 text-amber-600" />
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-amber-700">{pendingPayoutsCount}</div>
          <div className="text-[11px] font-semibold text-emerald-700">Ouvrir Demandes de Paiement →</div>
        </button>
        <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-1">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Litiges / Modération</span>
            <Scale className="w-4 h-4 text-rose-600" />
          </div>
          <div className="text-xl font-extrabold font-mono tabular-nums text-rose-700">
            {openDisputesCount} litige(s) · {pendingModerationCount} attente
          </div>
        </div>
      </div>

      {/* Active Section Header Bar (Tabs relocated to PC Left Sidebar sub-menu) */}
      <div className="bg-white border border-slate-200 rounded-2xl px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-xl bg-slate-900 text-white flex items-center justify-center font-bold text-xs shrink-0">
            {tab === 'finance' && <Landmark className="w-4 h-4 text-emerald-400" />}
            {tab === 'payout_requests' && <Banknote className="w-4 h-4 text-emerald-400" />}
            {tab === 'payment_methods' && <CreditCard className="w-4 h-4" />}
            {tab === 'monitoring' && <Activity className="w-4 h-4" />}
            {tab === 'bi' && <TrendingUp className="w-4 h-4" />}
            {tab === 'users' && <Users className="w-4 h-4" />}
            {tab === 'publisher_tiers' && <Award className="w-4 h-4" />}
            {tab === 'pricing' && <Tag className="w-4 h-4" />}
            {tab === 'apps' && <Smartphone className="w-4 h-4" />}
            {tab === 'tips' && <Lightbulb className="w-4 h-4" />}
            {tab === 'youtube_config' && <Youtube className="w-4 h-4 text-rose-500" />}
            {tab === 'settings' && <Settings className="w-4 h-4" />}
            {tab === 'site_settings' && <Globe className="w-4 h-4" />}
            {tab === 'seo_war_room' && <Sparkles className="w-4 h-4 text-emerald-400" />}
            {tab === 'ecosystem_v2' && <Globe className="w-4 h-4 text-emerald-400" />}
            {tab === 'web_center' && <Globe className="w-4 h-4 text-emerald-400" />}
            {tab === 'moderation' && <ShieldCheck className="w-4 h-4" />}
            {tab === 'worth_control_room' && <ShieldCheck className="w-4 h-4 text-emerald-400" />}
            {tab === 'community' && <Trophy className="w-4 h-4 text-amber-400" />}
            {tab === 'compliance' && <ShieldAlert className="w-4 h-4 text-rose-400" />}
            {tab === 'legal_forensics' && <Scale className="w-4 h-4 text-rose-400" />}
            {tab === 'database' && <Database className="w-4 h-4" />}
            {tab === 'roles' && <UserCheck className="w-4 h-4" />}
            {tab === 'advisor_supervision' && <Bot className="w-4 h-4 text-emerald-500" />}
            {tab === 'guide_admin' && <BookOpen className="w-4 h-4 text-emerald-500" />}
            {tab === 'ai_studio' && <Wand2 className="w-4 h-4 text-emerald-400" />}
          </div>
          <div>
            <div className="text-[11px] text-slate-400 font-medium">Back-Office Administrateur</div>
            <h2 className="text-sm font-extrabold text-slate-900">
              {tab === 'finance' && 'Gestion Financière Globale & Chiffre d’Affaires Réel'}
              {tab === 'payout_requests' && `Demandes de Paiement Éditeurs (${pendingPayoutsCount} en attente)`}
              {tab === 'payment_methods' && `Modes de Paiement Annonceurs (${paymentMethods.filter((m) => m.active).length} actif(s))`}
              {tab === 'monitoring' && 'Plan de Suivi & Funnel de Conversion'}
              {tab === 'bi' && 'Statistiques & Business Intelligence (30J)'}
              {tab === 'users' && `Utilisateurs 360° (${data.users.length})`}
              {tab === 'publisher_tiers' &&
                `Statuts Éditeurs, Tarifs % & Vérification Influenceurs (${infApplications.filter((a) => a.influencerStatus === 'pending_review').length} en attente)`}
              {tab === 'pricing' && `Matrice Multi-Critères des Prix (${pricingRules.length})`}
              {tab === 'apps' && 'Gestion des Liens Applications Mobiles'}
              {tab === 'tips' && `Astuces & Push In-App (${tips.length})`}
              {tab === 'youtube_config' && 'Configuration YouTube Power-Boost, API v3 & Anti-Triche 30j'}
              {tab === 'settings' && 'Configuration Globale, Barèmes AdTech & OAuth'}
              {tab === 'site_settings' && 'Réglages Site, Contact, SEO Complet, Analytics, SMTP & OTP'}
              {tab === 'seo_war_room' && 'Genuis SEO War Room · Audit IA, Mots-Clés, Concurrence & Croisement GA4'}
              {tab === 'ecosystem_v2' && 'Écosystème V2 · Registre Canonique, Feature Flags, Supabase Low-Egress & RMND'}
              {tab === 'web_center' && 'Admin Web Center · Sites Web, Emplacements, Campagnes, Carte Trafic, SDK & Smart Links'}
              {tab === 'moderation' && `Modération des Campagnes (${pendingModerationCount})`}
              {tab === 'worth_control_room' && 'WhatsAds Control Room · Preuves WA, TikTok & YouTube Protection ($0.00)'}
              {tab === 'community' && 'WhatsAds Community · Défis, XP, Certifs & Parrainage'}
              {tab === 'compliance' && 'Conformité & Barème des Sanctions Éditeurs (Statuts WhatsApp, YouTube & Preuves)'}
              {tab === 'legal_forensics' && 'Service Juridique · Dossiers Forensiques, Incidents & Preuves Scellées'}
              {tab === 'database' && `Base de Données & Supabase (${dbInventory?.totalTables || 89} tables)`}
              {tab === 'roles' && 'Gestion des Rôles & Capacités Définissables (Financier, Superviseur...)'}
              {tab === 'advisor_supervision' && 'Conseiller Intégré, Supervision & Relais Humain'}
              {tab === 'guide_admin' && 'Guide Complet Admin — Architecture pour Équipes & Partenaires'}
              {tab === 'ai_studio' && 'Studio Créa · Moteur Interne & IA, Quotas, Packs & Pistes Audio'}
            </h2>
          </div>
        </div>

        <a
          href="/api/v1/openapi.json"
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-xl transition-colors"
        >
          <FileText className="w-3.5 h-3.5" /> Documentation OpenAPI /api/v1
        </a>
      </div>

      {msg && <div className="bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium rounded-2xl p-3.5">{msg}</div>}
      {err && <div className="bg-rose-50 border border-rose-200 text-rose-900 text-xs font-medium rounded-2xl p-3.5">{err}</div>}

      {/* Ledger Double Entry Reconciliation Banner */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2 text-xs">
          <ShieldCheck className={`w-4 h-4 ${data.ledgerIntegrity.balanced ? 'text-emerald-600' : 'text-rose-600'}`} />
          <span className="font-extrabold text-slate-900">
            Grand livre comptable (Double entrée) : {data.ledgerIntegrity.balanced ? 'ÉQUILIBRÉ (DEBIT = CREDIT)' : 'ALERTE DÉSÉQUILIBRE'}
          </span>
        </div>
        <div className="text-xs font-mono tabular-nums text-slate-600">
          Débits : {data.ledgerIntegrity.totalDebitsMinor} · Crédits : {data.ledgerIntegrity.totalCreditsMinor} · {data.ledgerIntegrity.transactionCount} transactions
        </div>
      </div>

      {/* TAB 1: GESTION FINANCIÈRE & CHIFFRE D'AFFAIRES */}
      {tab === 'finance' && (
        <Suspense fallback={<div className="p-6 text-xs text-slate-500">Chargement de la gestion financière...</div>}>
          <AdminFinancialManagementPanel
            onMessage={setMsg}
            onError={setErr}
          />
        </Suspense>
      )}

      {/* TAB 1B: DEMANDES DE PAIEMENT ÉDITEURS (PAYOUTS) */}
      {tab === 'payout_requests' && (
        <Suspense fallback={<div className="p-6 text-xs text-slate-500">Chargement des demandes de retrait...</div>}>
          <AdminPayoutRequestsPanel
            onMessage={setMsg}
            onError={setErr}
          />
        </Suspense>
      )}

      {/* TAB: MODES DE PAIEMENT ANNONCEURS */}
      {tab === 'payment_methods' && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <CreditCard className="w-4 h-4 text-emerald-600" />
                Configuration des Modes de Paiement Annonceurs ({paymentMethods.length})
              </div>
              <p className="text-xs text-slate-500">
                Tous les modes actifs définis ici sont automatiquement affichés aux annonceurs et agences lors du rechargement wallet et du paiement de campagne (1 choix requis).
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                if (showPmForm && !editingPmId) {
                  setShowPmForm(false);
                } else {
                  resetPmForm();
                  setShowPmForm(true);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-2xl shadow-xs transition-colors"
            >
              <Plus className="w-3.5 h-3.5" /> Nouveau Mode de Paiement
            </button>
          </div>

          {showPmForm && (
            <form onSubmit={savePaymentMethod} className="bg-white border-2 border-emerald-500/30 rounded-3xl p-6 space-y-4 shadow-sm">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h4 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                  <CreditCard className="w-4 h-4 text-emerald-600" />
                  {editingPmId ? 'Modifier le mode de paiement' : 'Créer un mode de paiement annonceur'}
                </h4>
                <button
                  type="button"
                  onClick={() => {
                    setShowPmForm(false);
                    resetPmForm();
                  }}
                  className="p-1 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nom affiché aux annonceurs *</label>
                  <input
                    type="text"
                    required
                    value={pmForm.name}
                    onChange={(e) => setPmForm({ ...pmForm, name: e.target.value })}
                    placeholder="Ex: MTN Mobile Money, Wave, Carte Visa..."
                    className="w-full h-10 border border-slate-300 rounded-xl px-3"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Code technique (optionnel)</label>
                  <input
                    type="text"
                    value={pmForm.code}
                    disabled={Boolean(editingPmId)}
                    onChange={(e) => setPmForm({ ...pmForm, code: e.target.value })}
                    placeholder="Ex: mtn_momo_bj"
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono disabled:bg-slate-100"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Catégorie / Type *</label>
                  <select
                    value={pmForm.provider_type}
                    onChange={(e) => setPmForm({ ...pmForm, provider_type: e.target.value })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                  >
                    <option value="mobile_money">Mobile Money</option>
                    <option value="card">Carte Bancaire (Visa / Mastercard)</option>
                    <option value="bank_transfer">Virement Bancaire</option>
                    <option value="wallet">Portefeuille / PayPal</option>
                    <option value="crypto">Crypto / Stablecoin</option>
                    <option value="cash">Dépôt / Espèces Agence</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Passerelle / Gateway</label>
                  <select
                    value={pmForm.gateway_provider}
                    onChange={(e) => setPmForm({ ...pmForm, gateway_provider: e.target.value })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white"
                  >
                    <option value="feexpay">FeexPay</option>
                    <option value="stripe">Stripe</option>
                    <option value="paystack">Paystack</option>
                    <option value="cinetpay">CinetPay</option>
                    <option value="manual">Vérification Manuelle / Virement</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Pays supportés (virgules ou ALL)</label>
                  <input
                    type="text"
                    value={pmForm.supported_countries}
                    onChange={(e) => setPmForm({ ...pmForm, supported_countries: e.target.value })}
                    placeholder="ALL ou BJ, CI, SN, TG, CM"
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Devises supportées (virgules)</label>
                  <input
                    type="text"
                    value={pmForm.supported_currencies}
                    onChange={(e) => setPmForm({ ...pmForm, supported_currencies: e.target.value })}
                    placeholder="XOF, XAF, EUR, USD, CAD"
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Frais (%)</label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    value={pmForm.fee_percent}
                    onChange={(e) => setPmForm({ ...pmForm, fee_percent: Number(e.target.value) })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Montant minimum (mineur)</label>
                  <input
                    type="number"
                    min={0}
                    value={pmForm.min_amount_minor}
                    onChange={(e) => setPmForm({ ...pmForm, min_amount_minor: Number(e.target.value) })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Montant maximum (mineur)</label>
                  <input
                    type="number"
                    min={100}
                    value={pmForm.max_amount_minor}
                    onChange={(e) => setPmForm({ ...pmForm, max_amount_minor: Number(e.target.value) })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Coordonnées de paiement / Numéro marchand</label>
                  <input
                    type="text"
                    value={pmForm.account_details}
                    onChange={(e) => setPmForm({ ...pmForm, account_details: e.target.value })}
                    placeholder="Ex: RIB / IBAN / Numéro Marchand WhatsAds..."
                    className="w-full h-10 border border-slate-300 rounded-xl px-3"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3 items-end">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Ordre d’affichage</label>
                    <input
                      type="number"
                      value={pmForm.sort_order}
                      onChange={(e) => setPmForm({ ...pmForm, sort_order: Number(e.target.value) })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                    />
                  </div>
                  <label className="flex items-center gap-2 h-10 px-3 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer font-bold text-slate-800">
                    <input
                      type="checkbox"
                      checked={pmForm.active}
                      onChange={(e) => setPmForm({ ...pmForm, active: e.target.checked })}
                      className="rounded text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Mode Actif</span>
                  </label>
                </div>
              </div>

              <div className="text-xs">
                <label className="block font-bold text-slate-700 mb-1">Instructions affichées à l’annonceur</label>
                <textarea
                  rows={2}
                  value={pmForm.instructions}
                  onChange={(e) => setPmForm({ ...pmForm, instructions: e.target.value })}
                  placeholder="Instructions claires affichées lors du choix de ce mode de paiement..."
                  className="w-full border border-slate-300 rounded-xl p-3"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setShowPmForm(false);
                    resetPmForm();
                  }}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs"
                >
                  {editingPmId ? 'Enregistrer les modifications' : 'Créer et publier aux annonceurs'}
                </button>
              </div>
            </form>
          )}

          <SmartFilterBar
            query={pmQuery}
            onQueryChange={setPmQuery}
            placeholder="Rechercher un mode de paiement, passerelle, pays ou devise..."
            facets={[
              {
                id: 'pmType',
                label: 'Catégorie',
                value: pmTypeFilter,
                onChange: setPmTypeFilter,
                options: [
                  { value: 'ALL', label: 'Toutes catégories' },
                  { value: 'mobile_money', label: 'Mobile Money' },
                  { value: 'card', label: 'Carte Bancaire' },
                  { value: 'bank_transfer', label: 'Virement Bancaire' },
                  { value: 'wallet', label: 'Portefeuille' },
                  { value: 'crypto', label: 'Crypto' },
                ],
              },
              {
                id: 'pmStatus',
                label: 'Statut',
                value: pmStatusFilter,
                onChange: setPmStatusFilter,
                options: [
                  { value: 'ALL', label: 'Tous' },
                  { value: 'active', label: 'Actifs' },
                  { value: 'inactive', label: 'Inactifs' },
                ],
              },
            ]}
            totalCount={paymentMethods.length}
            filteredCount={filteredPaymentMethods.length}
            unitLabel="mode(s)"
            onReset={() => {
              setPmQuery('');
              setPmTypeFilter('ALL');
              setPmStatusFilter('ALL');
            }}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {filteredPaymentMethods.map((pm) => (
              <div
                key={pm.id}
                className={`bg-white border rounded-3xl p-5 space-y-3 text-xs ${
                  pm.active ? 'border-slate-200' : 'border-slate-200 opacity-75 bg-slate-50/70'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-extrabold text-sm text-slate-900">{pm.name}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          pm.active
                            ? 'bg-emerald-100 dark:bg-emerald-950/75 text-emerald-800 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-700/50'
                            : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {pm.active ? 'ACTIF' : 'INACTIF'}
                      </span>
                    </div>
                    <div className="font-mono text-[11px] text-slate-500 mt-0.5">
                      {pm.code} · {pm.provider_type} · gateway: {pm.gateway_provider}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => togglePmActive(pm)}
                      className="px-2.5 py-1 rounded-xl border border-slate-200 hover:bg-slate-100 font-bold text-[11px] text-slate-700"
                    >
                      {pm.active ? 'Désactiver' : 'Activer'}
                    </button>
                    <button
                      type="button"
                      onClick={() => openEditPm(pm)}
                      className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg"
                      title="Modifier"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => deletePaymentMethod(pm)}
                      className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg"
                      title="Supprimer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[11px]">
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-mono">
                    Pays : {(pm.supported_countries || ['ALL']).join(', ')}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-mono">
                    Devises : {(pm.supported_currencies || ['XOF']).join(', ')}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 font-mono font-bold">
                    Frais : {pm.fee_percent}%
                  </span>
                </div>

                {(pm.account_details || pm.instructions) && (
                  <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 space-y-1 text-[11px] text-slate-600">
                    {pm.account_details && (
                      <div className="font-mono text-slate-800 font-semibold">Compte : {pm.account_details}</div>
                    )}
                    {pm.instructions && <div>{pm.instructions}</div>}
                  </div>
                )}

                <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 pt-1 border-t border-slate-100">
                  <span>Min : {pm.min_amount_minor} · Max : {pm.max_amount_minor}</span>
                  <span>Ordre : #{pm.sort_order}</span>
                </div>
              </div>
            ))}
            {filteredPaymentMethods.length === 0 && (
              <div className="md:col-span-2 bg-white border border-slate-200 rounded-3xl p-8 text-center text-xs text-slate-500">
                Aucun mode de paiement configuré correspondant aux filtres.
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MONITORING & CONVERSION FUNNEL */}
      {tab === 'monitoring' && (
        <div className="space-y-6">
          {/* Explication Admin : Carte des Visites Temps Réel & Liaison Service Juridique */}
          <div className="bg-slate-900 text-white border border-emerald-500/40 rounded-3xl p-5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="inline-flex items-center gap-2 text-xs font-extrabold text-emerald-400 uppercase tracking-wider">
                <Globe className="w-4 h-4" />
                Supervision Géo Temps Réel &amp; Liaison Service Juridique
              </div>
              <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-bold">
                100 % Éditeurs &amp; Campagnes · SHA-256
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Depuis l’onglet <strong>Carte des Visites en Direct</strong>, sélectionnez n’importe quel <strong>éditeur</strong> ou n’importe quelle <strong>campagne</strong> (sans plafond de liste) pour localiser en temps réel chaque abonné et spectateur (ville, quartier, Loupe HD OpenStreetMap, Passeport d’Audience). Chaque événement (validé, dédupliqué ou bloqué pour VPN/Proxy/WebRTC/bot) est simultanément archivé dans l’onglet <strong>Service Juridique → Suivi Spectateurs &amp; Télémétrie Géo</strong> avec empreinte SHA-256 pour justifier toute fraude.
            </p>
          </div>

          <FunnelChart
            analytics={timeSeriesData}
            currency={defaultCurrency}
            metrics={
              timeSeriesData?.funnel || {
                reach: 0,
                reportedViews: 0,
                verifiedViews: 0,
                clicks: 0,
                validClicks: 0,
                leads: 0,
                conversions: 0,
                fraudBlocked: 0,
              }
            }
          />

          {/* Confiance Écosystème, Anti-Monopole & Fenêtres Adaptatives */}
          {data.trustAndAntiMonopolyOverview && (
            <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/60 rounded-3xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-emerald-600" />
                    Confiance Écosystème, Anti-Monopole &amp; Clôture Automatique (8 Canaux)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Supervision de l’équité multi-éditeurs, des fenêtres adaptatives par modèle/durée et de la fiabilité du réseau.
                  </p>
                </div>
                <span className="font-mono text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-700/60">
                  Base référence : {data.trustAndAntiMonopolyOverview.configuredBaseGraceHours}h · Score Confiance moyen : {data.trustAndAntiMonopolyOverview.averagePublisherTrustScore}/100
                </span>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Éditeurs Haute Confiance (≥85)</div>
                  <div className="text-lg font-extrabold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {data.trustAndAntiMonopolyOverview.highTrustPublishersCount} / {data.trustAndAntiMonopolyOverview.totalPublishersCount}
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Campagnes Multi-Éditeurs Actives</div>
                  <div className="text-lg font-extrabold font-mono text-slate-900 dark:text-white mt-0.5">
                    {data.trustAndAntiMonopolyOverview.multiPublisherActiveCount}
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Réserves Solidaires en Cours</div>
                  <div className="text-lg font-extrabold font-mono text-amber-700 dark:text-amber-400 mt-0.5">
                    {data.trustAndAntiMonopolyOverview.activeSolidarityCampaignsCount}
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 p-3">
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Clôtures Auto à 100 %</div>
                  <div className="text-lg font-extrabold font-mono text-sky-700 dark:text-sky-400 mt-0.5">
                    {data.trustAndAntiMonopolyOverview.autoClosedCollectiveCount}
                  </div>
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-[11px]">
                  <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                    <tr>
                      <th className="py-2 px-3">Modèle / Canal / Durée</th>
                      <th className="py-2 px-3">Fenêtre Solidaire Adaptative</th>
                      <th className="py-2 px-3">Règle Anti-Monopole &amp; Clôture</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {data.trustAndAntiMonopolyOverview.adaptiveMatrix.map((row) => (
                      <tr key={row.segment}>
                        <td className="py-2 px-3 font-semibold text-slate-900 dark:text-white">{row.segment}</td>
                        <td className="py-2 px-3 font-mono text-emerald-700 dark:text-emerald-400 font-bold">{row.policyLabel}</td>
                        <td className="py-2 px-3 text-slate-600 dark:text-slate-300">{row.solidarityRatioLabel}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Contrôle des preuves de vues éditeurs (Statuts WhatsApp & Chaînes) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Eye className="w-4 h-4 text-sky-600" />
                  Vérification des preuves de vues éditeurs ({(data.viewProofs || []).length})
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  Les éditeurs soumettent le nombre de vues de leur statut WhatsApp avec capture d’écran. Les clics sur boutons restent mesurés automatiquement.
                </p>
              </div>
            </div>

            {!data.viewProofs || data.viewProofs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Aucune déclaration de vues soumise par les éditeurs pour le moment.
              </p>
            ) : (
              <div className="space-y-3 max-h-[420px] overflow-y-auto">
                {data.viewProofs.map((vp) => {
                  const ctr = vp.reported_views > 0 ? ((vp.valid_clicks / vp.reported_views) * 100).toFixed(2) : '0.00';
                  return (
                    <div
                      key={vp.reservation_id}
                      className="border border-slate-200 dark:border-slate-700 rounded-2xl p-3.5 text-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-800/60"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-slate-900 dark:text-white">{vp.campaign_title}</span>
                          <span className="text-[11px] text-slate-500 dark:text-slate-400">
                            · {vp.publisher_name} · {vp.billing_model} · {vp.channel_type}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-md ${
                              vp.views_verification_status === 'verified'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                                : vp.views_verification_status === 'rejected'
                                ? 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300'
                                : 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                            }`}
                          >
                            {vp.views_verification_status === 'verified'
                              ? 'Vues vérifiées'
                              : vp.views_verification_status === 'rejected'
                              ? 'Capture refusée'
                              : 'À vérifier'}
                          </span>
                        </div>
                        <div className="font-mono text-[11px] text-slate-700 dark:text-slate-300">
                          Vues déclarées : <strong>{vp.reported_views.toLocaleString('fr-FR')}</strong> · Vues validées :{' '}
                          <strong>{vp.verified_views.toLocaleString('fr-FR')}</strong> · Clics boutons :{' '}
                          <strong>{vp.valid_clicks}</strong> · CTR : <strong>{ctr}%</strong> (Audience profil :{' '}
                          {vp.declared_audience_size.toLocaleString('fr-FR')})
                        </div>
                        {vp.views_proof_url && (
                          <div className="pt-1">
                            <a
                              href={vp.views_proof_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-[11px] font-semibold text-sky-700 dark:text-sky-400 hover:underline"
                            >
                              <ExternalLink className="w-3 h-3" /> Ouvrir la capture de vues
                            </a>
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <input
                          type="number"
                          min="0"
                          placeholder={String(vp.reported_views)}
                          value={viewProofAdjustments[vp.reservation_id] ?? ''}
                          onChange={(e) =>
                            setViewProofAdjustments((prev) => ({
                              ...prev,
                              [vp.reservation_id]: e.target.value,
                            }))
                          }
                          className="w-24 h-8 px-2 rounded-xl border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-mono text-xs text-slate-900 dark:text-white"
                          title="Nombre de vues validées (optionnel)"
                        />
                        <button
                          type="button"
                          disabled={verifyingViewId === vp.reservation_id}
                          onClick={() => handleVerifyViews(vp.reservation_id, 'verified', vp.reported_views)}
                          className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] disabled:opacity-50"
                        >
                          Valider
                        </button>
                        <button
                          type="button"
                          disabled={verifyingViewId === vp.reservation_id}
                          onClick={() => handleVerifyViews(vp.reservation_id, 'reject', vp.reported_views)}
                          className="h-8 px-3 rounded-xl border border-rose-300 dark:border-rose-700 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/40 font-bold text-[11px] disabled:opacity-50"
                        >
                          Refuser
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <SmartFilterBar
            query={monitoringQuery}
            onQueryChange={setMonitoringQuery}
            placeholder="Filtrer alertes fraude & journaux d'audit (action, rôle, sévérité)..."
            facets={[
              {
                id: 'severity',
                label: 'Sévérité',
                value: alertSeverityFilter,
                onChange: setAlertSeverityFilter,
                options: [
                  { value: 'ALL', label: 'Toutes sévérités' },
                  { value: 'high', label: 'Haute' },
                  { value: 'medium', label: 'Moyenne' },
                  { value: 'low', label: 'Basse' },
                ],
              },
            ]}
            totalCount={data.fraudAlerts.length + data.auditLogs.length}
            filteredCount={filteredFraudAlerts.length + filteredAuditLogs.length}
            unitLabel="entrée(s)"
            onReset={() => {
              setMonitoringQuery('');
              setAlertSeverityFilter('ALL');
            }}
          />

          {/* Geo-Truth & Anti-VPN Live Telemetry Strip */}
          {data.geoTruthTelemetry && (
            <div className="bg-slate-900 text-white rounded-3xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm font-extrabold">
                    Télémétrie Bouclier Anti-VPN &amp; Geo-Truth (Admin Interne)
                  </h3>
                </div>
                <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${data.geoTruthTelemetry.settings.enabled ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'}`}>
                  {data.geoTruthTelemetry.settings.enabled ? 'Protection Active' : 'En pause'}
                </span>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div className="bg-slate-800/80 border border-slate-700 rounded-2xl p-3">
                  <div className="text-slate-400 text-[11px]">Clics / Événements VPN bloqués</div>
                  <div className="text-lg font-extrabold font-mono text-rose-400 mt-0.5">
                    {data.geoTruthTelemetry.blockedTrackingEventsCount}
                  </div>
                </div>
                <div className="bg-slate-800/80 border border-slate-700 rounded-2xl p-3">
                  <div className="text-slate-400 text-[11px]">Défis Géo-Cohérence déclenchés</div>
                  <div className="text-lg font-extrabold font-mono text-amber-300 mt-0.5">
                    {data.geoTruthTelemetry.geoChallengeAlertsCount}
                  </div>
                </div>
                <div className="bg-slate-800/80 border border-slate-700 rounded-2xl p-3">
                  <div className="text-slate-400 text-[11px]">Déclassement IP VPN/Proxy</div>
                  <div className="text-sm font-bold text-emerald-300 mt-1">
                    {data.geoTruthTelemetry.settings.downgradePublicIp ? 'weight = 0 actif' : 'Inactif'}
                  </div>
                </div>
                <div className="bg-slate-800/80 border border-slate-700 rounded-2xl p-3">
                  <div className="text-slate-400 text-[11px]">Verrou Facturation Pays X</div>
                  <div className="text-sm font-bold text-emerald-300 mt-1">
                    {data.geoTruthTelemetry.settings.strictBillingLock ? 'Verrouillé sur profil' : 'Souple'}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Alertes Anti-Fraude & Trafic Anormal ({filteredFraudAlerts.length})
              </h3>
              {filteredFraudAlerts.length === 0 ? (
                <p className="text-xs text-slate-500">Aucune alerte fraude correspondante.</p>
              ) : (
                <div className="space-y-2.5 max-h-96 overflow-y-auto">
                  {filteredFraudAlerts.map((a) => (
                    <div key={a.id} className="border border-slate-200 rounded-2xl p-3.5 text-xs space-y-1 bg-slate-50">
                      <div className="font-bold text-slate-900">{a.alert_type} ({a.severity})</div>
                      <div className="font-mono text-[11px] text-slate-500">{a.details_json}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Activity className="w-4 h-4 text-emerald-600" />
                Journaux d’Audit Immuables ({filteredAuditLogs.length})
              </h3>
              <div className="space-y-2.5 max-h-96 overflow-y-auto text-xs">
                {filteredAuditLogs.map((l, idx) => (
                  <div key={`${l.id}-${idx}`} className="flex items-center justify-between border-b border-slate-100 pb-2.5">
                    <div>
                      <div className="font-mono font-bold text-slate-900">{l.action}</div>
                      <div className="text-[11px] text-slate-500">{l.actor_role || 'system'} · {l.target_type}</div>
                    </div>
                    <span className="font-mono text-[11px] text-slate-400">{formatDateTime(l.created_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: STATISTIQUES & BI (30 JOURS) */}
      {tab === 'bi' && (
        <div className="space-y-6">
          <TimeSeriesChart days={timeSeriesData?.days || []} currency={defaultCurrency} />

          <SmartFilterBar
            query={biQuery}
            onQueryChange={setBiQuery}
            placeholder="Filtrer les marchés & canaux (code pays BJ/CI/FR, canal whatsapp_status...)..."
            totalCount={data.bi.byCountry.length + data.bi.byChannel.length}
            filteredCount={filteredBiByCountry.length + filteredBiByChannel.length}
            unitLabel="segment(s)"
            onReset={() => setBiQuery('')}
          />

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900">WhatsAds BI — Par Pays & Marché</h3>
              {filteredBiByCountry.length === 0 ? (
                <p className="text-xs text-slate-500">Aucune donnée par pays.</p>
              ) : (
                <div className="space-y-3 text-xs">
                  {filteredBiByCountry.map((b) => (
                    <div key={b.country_code} className="flex justify-between items-center border-b border-slate-100 pb-3">
                      <div>
                        <div className="font-bold text-slate-900 text-sm">{b.country_code}</div>
                        <div className="text-slate-500">{b.campaigns_count} campagne(s) active(s)</div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="font-bold text-emerald-700">Dépensé : {b.total_spent_minor}</div>
                        <div className="text-slate-400">Budget : {b.total_budget_minor}</div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
              <h3 className="text-sm font-extrabold text-slate-900">WhatsAds BI — Par Canal de Diffusion</h3>
              {filteredBiByChannel.length === 0 ? (
                <p className="text-xs text-slate-500">Aucune donnée par canal.</p>
              ) : (
                <div className="space-y-3 text-xs">
                  {filteredBiByChannel.map((b) => (
                    <div key={b.channel_type} className="flex justify-between items-center border-b border-slate-100 pb-3">
                      <div>
                        <div className="font-bold text-slate-900 text-sm">{b.channel_type}</div>
                        <div className="text-slate-500">{b.campaigns_count} campagne(s)</div>
                      </div>
                      <div className="font-mono tabular-nums font-bold text-emerald-700">
                        {b.total_spent_minor} dépensés
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: GESTION UTILISATEURS */}
      {tab === 'users' && (
        <div className="space-y-4">
          <SmartFilterBar
            query={userQuery}
            onQueryChange={setUserQuery}
            placeholder="Filtrer par nom, email, rôle, pays..."
            facets={[
              {
                id: 'role',
                label: 'Rôle',
                value: userRoleFilter,
                onChange: setUserRoleFilter,
                options: [
                  { value: 'ALL', label: 'Tous rôles' },
                  { value: 'advertiser', label: 'Annonceurs' },
                  { value: 'publisher', label: 'Éditeurs' },
                  { value: 'agency', label: 'Agences' },
                  { value: 'super_admin', label: 'Admins' },
                ],
              },
              {
                id: 'status',
                label: 'Statut',
                value: userStatusFilter,
                onChange: setUserStatusFilter,
                options: [
                  { value: 'ALL', label: 'Tous statuts' },
                  { value: 'active', label: 'Actifs' },
                  { value: 'suspended', label: 'Suspendus' },
                  { value: 'sanctioned', label: 'Sanctionnés' },
                ],
              },
              {
                id: 'kyc',
                label: 'KYC',
                value: userKycFilter,
                onChange: setUserKycFilter,
                options: [
                  { value: 'ALL', label: 'Tous KYC' },
                  { value: 'verified', label: 'Vérifiés' },
                  { value: 'pending', label: 'En attente' },
                ],
              },
            ]}
            totalCount={data.users.length}
            filteredCount={filteredUsers.length}
            unitLabel="utilisateur(s)"
            onReset={() => {
              setUserQuery('');
              setUserRoleFilter('ALL');
              setUserStatusFilter('ALL');
              setUserKycFilter('ALL');
            }}
          />

          <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
              <span className="text-sm font-extrabold text-slate-900">
                Gestion des utilisateurs ({filteredUsers.length})
              </span>
            </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4">Utilisateur</th>
                  <th className="py-3 px-3">Rôle</th>
                  <th className="py-3 px-3">Pays</th>
                  <th className="py-3 px-3">Mode de Paiement (Retrait)</th>
                  <th className="py-3 px-3">Statut & KYC</th>
                  <th className="py-3 px-4 text-right">Actions administratives</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredUsers.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4">
                      <div
                        onClick={() => setSelectedUserId(u.id)}
                        className="font-bold text-slate-900 hover:text-emerald-700 cursor-pointer flex items-center gap-1.5"
                      >
                        {u.full_name}
                      </div>
                      <div className="text-slate-500">{u.email}</div>
                    </td>
                    <td className="py-3 px-3 font-mono font-semibold text-slate-700">{u.role}</td>
                    <td className="py-3 px-3 font-mono">{u.country_code}</td>
                    <td className="py-3 px-3">
                      {u.payout_provider || u.payout_account ? (
                        <div className="space-y-0.5">
                          <div className="font-bold text-emerald-800">{u.payout_provider || u.payout_method_type}</div>
                          <div className="font-mono text-[11px] text-slate-600">{u.payout_account}</div>
                          {u.payout_account_name && (
                            <div className="text-[10px] text-slate-500">{u.payout_account_name}</div>
                          )}
                        </div>
                      ) : (
                        <span className="text-[11px] text-slate-400 italic">Non configuré</span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold font-mono ${
                          u.status === 'active'
                            ? 'bg-emerald-100 dark:bg-emerald-950/75 text-emerald-800 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-700/50'
                            : 'bg-rose-100 dark:bg-rose-950/75 text-rose-800 dark:text-rose-300 border border-rose-200/70 dark:border-rose-700/50'
                        }`}
                      >
                        {u.status}
                      </span>
                      <span className="ml-1.5 font-mono text-[11px] text-slate-500">({u.kyc_status})</span>
                    </td>
                    <td className="py-3 px-4 text-right space-x-1.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setSelectedUserId(u.id)}
                        className="px-2.5 py-1 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-[11px] font-bold inline-flex items-center gap-1 shadow-xs"
                      >
                        <Eye className="w-3 h-3" /> Dossier 360°
                      </button>
                      {u.kyc_status !== 'verified' && (
                        <button
                          type="button"
                          onClick={() => executeUserAction(u.id, 'verify_kyc')}
                          className="px-2.5 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-bold"
                        >
                          KYC
                        </button>
                      )}
                      {u.status === 'active' ? (
                        <button
                          type="button"
                          onClick={() => executeUserAction(u.id, 'suspend')}
                          className="px-2.5 py-1 bg-amber-50 text-amber-800 border border-amber-200 rounded-lg text-[11px] font-bold"
                        >
                          Suspendre
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => executeUserAction(u.id, 'activate')}
                          className="px-2.5 py-1 bg-emerald-50 text-emerald-800 border border-emerald-200 rounded-lg text-[11px] font-bold"
                        >
                          Activer
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => executeUserAction(u.id, 'sanction')}
                        className="px-2.5 py-1 bg-rose-50 text-rose-800 border border-rose-200 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <UserX className="w-3 h-3" /> Sanctionner
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteUserAccount(u.id)}
                        className="p-1 text-rose-600 hover:bg-rose-50 rounded"
                        title="Supprimer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        </div>
      )}

      {/* TAB 5: MATRICE DES PRIX & BARÈMES ADS MULTI-CRITÈRES */}
      {tab === 'pricing' && (
        <div className="space-y-6">
          {/* Multi-Currency Global Floors & Withdrawal Thresholds */}
          {currencyPolicies.length > 0 && (
            <div className="bg-white border border-emerald-200 rounded-3xl p-5 sm:p-6 space-y-4 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                    <Globe className="w-4 h-4 text-emerald-600" />
                    Planchers Publicitaires &amp; Seuils de Retrait par Devise (Dynamique sur tout le site)
                  </div>
                  <p className="text-xs text-slate-500 mt-0.5 max-w-3xl">
                    Définissez ici les tarifs minimums et seuils Pioneer/Standard pour chaque devise (EUR, XOF, XAF, USD, CAD, GNF, NGN). Chaque visiteur voit automatiquement les textes, simulateurs, FAQ et seuils de retrait adaptés à son pays et sa devise.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {currencyPolicies.map((cp) => (
                    <button
                      key={cp.currency}
                      type="button"
                      onClick={() => handleSelectPolicyCurrency(cp.currency)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors ${
                        selectedPolicyCurrency === cp.currency
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                          : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {cp.currency} ({cp.symbol})
                    </button>
                  ))}
                </div>
              </div>

              {(() => {
                const activeCp = currencyPolicies.find((p) => p.currency === selectedPolicyCurrency);
                if (!activeCp) return null;
                return (
                  <form onSubmit={handleSaveCurrencyPolicy} className="space-y-4 pt-2 border-t border-slate-100">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Plancher Annonceur CPV ({activeCp.symbol}/vue)
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0.001"
                          value={policyDraft.minCpvMajor}
                          onChange={(e) => setPolicyDraft({ ...policyDraft, minCpvMajor: e.target.value })}
                          className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold"
                          required
                        />
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Actuel : {formatSmartMoney(activeCp.minCpvMinor, activeCp.currency)}/vue
                        </div>
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Gain Net Minimum Éditeur ({activeCp.symbol}/vue)
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0.001"
                          value={policyDraft.minPublisherNetCpvMajor}
                          onChange={(e) => setPolicyDraft({ ...policyDraft, minPublisherNetCpvMajor: e.target.value })}
                          className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold text-emerald-700"
                          required
                        />
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Actuel : ≥ {formatSmartMoney(activeCp.minPublisherNetCpvMinor, activeCp.currency)}/vue net
                        </div>
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Plancher CPM ({activeCp.symbol} / 1 000 vues)
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0.1"
                          value={policyDraft.minCpmMajor}
                          onChange={(e) => setPolicyDraft({ ...policyDraft, minCpmMajor: e.target.value })}
                          className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold"
                          required
                        />
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Actuel : {formatSmartMoney(activeCp.minCpmMinor, activeCp.currency)}
                        </div>
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Plancher CPC ({activeCp.symbol}/clic) &amp; CPD ({activeCp.symbol}/j)
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          <input
                            type="number"
                            step="any"
                            min="0.01"
                            value={policyDraft.minCpcMajor}
                            onChange={(e) => setPolicyDraft({ ...policyDraft, minCpcMajor: e.target.value })}
                            placeholder="CPC"
                            className="w-full h-10 border border-slate-300 rounded-xl px-2.5 font-mono font-bold"
                            required
                          />
                          <input
                            type="number"
                            step="any"
                            min="0.1"
                            value={policyDraft.minCpdMajor}
                            onChange={(e) => setPolicyDraft({ ...policyDraft, minCpdMajor: e.target.value })}
                            placeholder="CPD"
                            className="w-full h-10 border border-slate-300 rounded-xl px-2.5 font-mono font-bold"
                            required
                          />
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          CPC {formatSmartMoney(activeCp.minCpcMinor, activeCp.currency)} · CPD {formatSmartMoney(activeCp.minCpdMinor, activeCp.currency)}
                        </div>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          1er Retrait Pioneer 100 ({activeCp.symbol})
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="0.5"
                          value={policyDraft.promoMinPayoutMajor}
                          onChange={(e) => setPolicyDraft({ ...policyDraft, promoMinPayoutMajor: e.target.value })}
                          className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold"
                          required
                        />
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Actuel : {formatSmartMoney(activeCp.promoMinPayoutMinor, activeCp.currency)}
                        </div>
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Retrait Standard ({activeCp.symbol})
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="1"
                          value={policyDraft.standardMinPayoutMajor}
                          onChange={(e) => setPolicyDraft({ ...policyDraft, standardMinPayoutMajor: e.target.value })}
                          className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold"
                          required
                        />
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Actuel : {formatSmartMoney(activeCp.standardMinPayoutMinor, activeCp.currency)}
                        </div>
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Plafond Fast-Track ({activeCp.symbol})
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="1"
                          value={policyDraft.fastTrackMaxMajor}
                          onChange={(e) => setPolicyDraft({ ...policyDraft, fastTrackMaxMajor: e.target.value })}
                          className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold"
                          required
                        />
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Actuel : {formatSmartMoney(activeCp.fastTrackMaxMinor, activeCp.currency)}
                        </div>
                      </div>
                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Budget exemple Guides &amp; FAQ ({activeCp.symbol})
                        </label>
                        <input
                          type="number"
                          step="any"
                          min="1"
                          value={policyDraft.sampleBudgetMajor}
                          onChange={(e) => setPolicyDraft({ ...policyDraft, sampleBudgetMajor: e.target.value })}
                          className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold"
                          required
                        />
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          Actuel : {formatSmartMoney(activeCp.sampleBudgetMinor, activeCp.currency)}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <label className="inline-flex items-center gap-2 text-xs text-slate-600 font-medium cursor-pointer">
                        <input
                          type="checkbox"
                          checked={policyDraft.syncMatchingPricingRules}
                          onChange={(e) =>
                            setPolicyDraft({ ...policyDraft, syncMatchingPricingRules: e.target.checked })
                          }
                          className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        Synchroniser automatiquement les barèmes Statut WhatsApp correspondants en {activeCp.currency}
                      </label>
                      <button
                        type="submit"
                        disabled={savingCurrencyPolicy}
                        className="inline-flex items-center gap-2 px-4 py-2.5 bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold rounded-2xl shadow-xs transition-colors"
                      >
                        <CheckCircle className="w-4 h-4 text-emerald-400" />
                        {savingCurrencyPolicy
                          ? 'Enregistrement...'
                          : `Enregistrer les planchers ${activeCp.currency}`}
                      </button>
                    </div>
                  </form>
                );
              })()}
            </div>
          )}

          <div className="bg-white border border-slate-200 rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Tag className="w-4 h-4 text-emerald-600" />
                Matrice Multi-Critères des Prix Ads ({pricingRules.length} barèmes)
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Configurez les prix par pays, région, ville, tranche d'âge, sexe, centre d'intérêt et tarification spéciale agence.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setShowAddPricing(!showAddPricing)}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-2xl shadow-xs transition-colors"
              >
                <Plus className="w-3.5 h-3.5" /> Nouveau Barème Multi-Critères
              </button>
            </div>
          </div>

          {showAddPricing && (
            <form onSubmit={handleCreatePricingRule} className="bg-white border-2 border-emerald-500/30 rounded-3xl p-6 space-y-5 shadow-sm animate-in fade-in">
              <div className="flex items-center justify-between border-b border-slate-100 pb-3">
                <h4 className="font-extrabold text-slate-900 text-sm flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-600" />
                  Nouveau Barème Tarifaire Multi-Critères
                </h4>
                <button
                  type="button"
                  onClick={() => setShowAddPricing(false)}
                  className="p-1 text-slate-400 hover:text-slate-600"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Geo & Channel */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Code Pays *</label>
                  <input
                    type="text"
                    value={newPricingRule.country_code}
                    onChange={(e) => {
                      const cc = e.target.value.toUpperCase();
                      setNewPricingRule({
                        ...newPricingRule,
                        country_code: cc,
                        currency: cc === 'FR' ? 'EUR' : cc === 'CA' ? 'CAD' : cc === 'CM' ? 'XAF' : 'XOF',
                      });
                    }}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold"
                    maxLength={2}
                    required
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Région / Département</label>
                  <input
                    type="text"
                    value={newPricingRule.region}
                    onChange={(e) => setNewPricingRule({ ...newPricingRule, region: e.target.value })}
                    placeholder="Ex: Littoral, Ouémé, Île-de-France (optionnel)"
                    className="w-full h-10 border border-slate-300 rounded-xl px-3"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Ville</label>
                  <input
                    type="text"
                    value={newPricingRule.city}
                    onChange={(e) => setNewPricingRule({ ...newPricingRule, city: e.target.value })}
                    placeholder="Ex: Cotonou, Porto-Novo, Paris (optionnel)"
                    className="w-full h-10 border border-slate-300 rounded-xl px-3"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Devise *</label>
                  <input
                    type="text"
                    value={newPricingRule.currency}
                    onChange={(e) => setNewPricingRule({ ...newPricingRule, currency: e.target.value.toUpperCase() })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold"
                    required
                  />
                </div>
              </div>

              {/* Delivery Channel & Model */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Canal de diffusion</label>
                  <select
                    value={newPricingRule.channel_type}
                    onChange={(e) => setNewPricingRule({ ...newPricingRule, channel_type: e.target.value })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-medium"
                  >
                    <option value="whatsapp_status">Statut WhatsApp (24h)</option>
                    <option value="whatsapp_story">Story WhatsApp</option>
                    <option value="whatsapp_channel">Chaîne WhatsApp</option>
                    <option value="whatsapp_group">Groupe de Diffusion</option>
                    <option value="tiktok">TikTok Ads (Vidéos &amp; Bio)</option>
                    <option value="youtube">YouTube (Vidéos, Shorts &amp; Chaînes)</option>
                    <option value="facebook">Facebook Ads</option>
                    <option value="instagram">Instagram Ads</option>
                    <option value="telegram">Telegram Ads</option>
                    <option value="web_partner">Sites Partenaires</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Modèle de facturation</label>
                  <select
                    value={newPricingRule.billing_model}
                    onChange={(e) => setNewPricingRule({ ...newPricingRule, billing_model: e.target.value })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-medium"
                  >
                    <option value="cpc">CPC (Coût par Clic)</option>
                    <option value="cpv">CPV (Coût par Vue Documentée WhatsAds P3)</option>
                    <option value="cpl">CPL (Coût par Lead)</option>
                    <option value="cpa">CPA (Coût par Action / Vente)</option>
                    <option value="forfait">Forfait Diffusion 24h</option>
                    <option value="cpm">CPM (Coût par Mille)</option>
                    <option value="hybride">Hybride</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Taux Min (unités mineures) *</label>
                  <input
                    type="number"
                    value={newPricingRule.min_rate_minor}
                    onChange={(e) => setNewPricingRule({ ...newPricingRule, min_rate_minor: Number(e.target.value) })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold"
                    required
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Taux Recommandé *</label>
                  <input
                    type="number"
                    value={newPricingRule.recommended_rate_minor}
                    onChange={(e) => setNewPricingRule({ ...newPricingRule, recommended_rate_minor: Number(e.target.value) })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold text-emerald-700"
                    required
                  />
                </div>
              </div>

              {/* Rates & Tax */}
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4 text-xs">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Taux Max Plafond *</label>
                  <input
                    type="number"
                    value={newPricingRule.max_rate_minor}
                    onChange={(e) => setNewPricingRule({ ...newPricingRule, max_rate_minor: Number(e.target.value) })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                    required
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">TVA / Taxe Locale (%)</label>
                  <input
                    type="number"
                    step="0.01"
                    value={newPricingRule.tax_rate_percent}
                    onChange={(e) => setNewPricingRule({ ...newPricingRule, tax_rate_percent: Number(e.target.value) })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Tranche d'Âge ciblée</label>
                  <select
                    value={newPricingRule.age_bracket}
                    onChange={(e) => setNewPricingRule({ ...newPricingRule, age_bracket: e.target.value })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white"
                  >
                    <option value="ALL">Tous âges confondus</option>
                    <option value="18-24">18-24 ans (Jeunes actifs / Étudiants)</option>
                    <option value="25-34">25-34 ans (Cœur de cible)</option>
                    <option value="35-44">35-44 ans (Cadres &amp; Actifs)</option>
                    <option value="45-54">45-54 ans (Décideurs)</option>
                    <option value="55+">55 ans et plus (Seniors)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Genre / Sexe</label>
                  <select
                    value={newPricingRule.gender}
                    onChange={(e) => setNewPricingRule({ ...newPricingRule, gender: e.target.value })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white"
                  >
                    <option value="ALL">Tous genres</option>
                    <option value="M">Hommes uniquement</option>
                    <option value="F">Femmes uniquement</option>
                  </select>
                </div>
              </div>

              {/* Interest & Agency Option */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs pt-2 border-t border-slate-100">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Centre d'Intérêt / Secteur</label>
                  <select
                    value={newPricingRule.interest}
                    onChange={(e) => setNewPricingRule({ ...newPricingRule, interest: e.target.value })}
                    className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white"
                  >
                    <option value="ALL">Tous les centres d'intérêt</option>
                    <option value="ecommerce">Commerce & Ventes en ligne</option>
                    <option value="mode_beaute">Mode, Beauté & Cosmétiques</option>
                    <option value="tech_digital">High-Tech, Mobile & Digital</option>
                    <option value="agro_alim">Agroalimentaire & Restauration</option>
                    <option value="education_emploi">Éducation, Formation & Emploi</option>
                    <option value="services_pro">Services Pro, Finance & B2B</option>
                    <option value="immobilier">Immobilier & Habitat</option>
                    <option value="divertissement">Loisirs, Événements & Musique</option>
                  </select>
                </div>

                <div className="bg-indigo-50/70 border border-indigo-200/80 rounded-2xl p-3 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer font-bold text-indigo-950">
                    <input
                      type="checkbox"
                      checked={newPricingRule.is_agency_rate}
                      onChange={(e) => setNewPricingRule({ ...newPricingRule, is_agency_rate: e.target.checked })}
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                    />
                    <span>Option Barème Spécial Agence Partenaire</span>
                  </label>
                  {newPricingRule.is_agency_rate && (
                    <div className="animate-in fade-in">
                      <label className="block text-[11px] text-indigo-800 font-semibold mb-1">
                        Prix unitaire préférentiel Agence (unités mineures) :
                      </label>
                      <input
                        type="number"
                        value={newPricingRule.agency_price_minor}
                        onChange={(e) => setNewPricingRule({ ...newPricingRule, agency_price_minor: Number(e.target.value) })}
                        className="w-full h-9 border border-indigo-200 rounded-xl px-3 font-mono font-bold bg-white text-indigo-950"
                        placeholder="Ex: 30"
                      />
                    </div>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddPricing(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs transition-colors"
                >
                  Enregistrer ce barème multi-critères
                </button>
              </div>
            </form>
          )}

          {/* Creative Interactive Multi-Criteria Pricing Simulator */}
          <div className="bg-gradient-to-br from-slate-900 via-slate-900 to-indigo-950 text-white rounded-3xl p-5 space-y-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-extrabold flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-emerald-400" />
                  Simulateur de Tarif en Direct (Moteur de Résolution Multi-Critères)
                </h4>
                <p className="text-[11px] text-slate-300">
                  Testez instantanément le tarif appliqué à une campagne selon la géographie, le ciblage démographique et l'option Agence.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-indigo-500/20 border border-indigo-400/40 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={simCriteria.isAgency}
                  onChange={(e) => setSimCriteria({ ...simCriteria, isAgency: e.target.checked })}
                  className="rounded text-indigo-400"
                />
                <span>Simuler Tarif Agence</span>
              </label>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2 text-[11px]">
              <input
                type="text"
                maxLength={2}
                value={simCriteria.countryCode}
                onChange={(e) => setSimCriteria({ ...simCriteria, countryCode: e.target.value.toUpperCase() })}
                placeholder="Pays (BJ)"
                className="h-9 px-2.5 rounded-xl bg-white/10 border border-white/15 font-mono font-bold text-white placeholder:text-slate-400"
              />
              <input
                type="text"
                value={simCriteria.region}
                onChange={(e) => setSimCriteria({ ...simCriteria, region: e.target.value })}
                placeholder="Région"
                className="h-9 px-2.5 rounded-xl bg-white/10 border border-white/15 text-white placeholder:text-slate-400"
              />
              <input
                type="text"
                value={simCriteria.city}
                onChange={(e) => setSimCriteria({ ...simCriteria, city: e.target.value })}
                placeholder="Ville (Cotonou)"
                className="h-9 px-2.5 rounded-xl bg-white/10 border border-white/15 text-white placeholder:text-slate-400"
              />
              <select
                value={simCriteria.channelType}
                onChange={(e) => setSimCriteria({ ...simCriteria, channelType: e.target.value })}
                className="h-9 px-2 rounded-xl bg-slate-800 border border-white/15 text-white"
              >
                <option value="whatsapp_status">Statut WA</option>
                <option value="whatsapp_channel">Chaîne WA</option>
                <option value="tiktok">TikTok</option>
                <option value="youtube">YouTube</option>
                <option value="facebook">Facebook</option>
                <option value="instagram">Instagram</option>
                <option value="telegram">Telegram</option>
              </select>
              <select
                value={simCriteria.billingModel}
                onChange={(e) => setSimCriteria({ ...simCriteria, billingModel: e.target.value })}
                className="h-9 px-2 rounded-xl bg-slate-800 border border-white/15 text-white font-mono"
              >
                <option value="CPC">CPC</option>
                <option value="CPL">CPL</option>
                <option value="CPA">CPA</option>
                <option value="FORFAIT">FORFAIT</option>
              </select>
              <select
                value={simCriteria.ageBracket}
                onChange={(e) => setSimCriteria({ ...simCriteria, ageBracket: e.target.value })}
                className="h-9 px-2 rounded-xl bg-slate-800 border border-white/15 text-white"
              >
                <option value="ALL">Tous âges</option>
                <option value="18-24">18-24</option>
                <option value="25-34">25-34</option>
                <option value="35-44">35-44</option>
                <option value="45-54">45-54</option>
                <option value="55+">55+</option>
              </select>
              <select
                value={simCriteria.gender}
                onChange={(e) => setSimCriteria({ ...simCriteria, gender: e.target.value })}
                className="h-9 px-2 rounded-xl bg-slate-800 border border-white/15 text-white"
              >
                <option value="ALL">Tous sexes</option>
                <option value="F">Femmes</option>
                <option value="M">Hommes</option>
              </select>
              <select
                value={simCriteria.interest}
                onChange={(e) => setSimCriteria({ ...simCriteria, interest: e.target.value })}
                className="h-9 px-2 rounded-xl bg-slate-800 border border-white/15 text-white"
              >
                <option value="ALL">Tous intérêts</option>
                <option value="ecommerce">E-commerce</option>
                <option value="mode_beaute">Mode &amp; Beauté</option>
                <option value="tech_digital">Tech &amp; Digital</option>
                <option value="agro_alim">Agroalimentaire</option>
              </select>
            </div>

            {simResult && (
              <div className="bg-white/10 border border-white/15 rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${simResult.matched ? 'bg-emerald-500 text-white' : 'bg-amber-500 text-slate-950'}`}>
                    {simResult.matched ? 'Règle exacte trouvée' : 'Repli standard'}
                  </span>
                  {simResult.isAgencyRate && simCriteria.isAgency && (
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-500 text-white">
                      Tarif Spécial Agence
                    </span>
                  )}
                  <span className="font-mono text-slate-300">
                    Min {simResult.minRateMinor} · Max {simResult.maxRateMinor} · TVA {simResult.taxRatePercent}%
                  </span>
                </div>
                <div className="text-base font-mono font-extrabold text-emerald-300">
                  Prix appliqué : {simResult.effectiveRecommendedMinor} {simResult.currency}
                </div>
              </div>
            )}
          </div>

          {/* Smart Filter Bar for Pricing Matrix */}
          <SmartFilterBar
            data={pricingRules}
            searchPlaceholder="Rechercher barème (pays, région, ville, canal, modèle, âge, intérêt)..."
            searchKeys={['country_code', 'region', 'city', 'channel_type', 'billing_model', 'interest', 'age_bracket']}
            facets={[
              { key: 'country_code', label: 'Pays' },
              { key: 'channel_type', label: 'Canal' },
              { key: 'billing_model', label: 'Modèle' },
              {
                key: 'is_agency_rate',
                label: 'Tarification',
                options: [
                  { label: 'Tarif Agence', value: true },
                  { label: 'Standard', value: false },
                ],
              },
            ]}
            onFiltered={setFilteredPricingRules}
          />

          {/* Pricing Rules Interactive Table */}
          <div className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-sm">
            <div className="px-5 py-3 border-b border-slate-100 flex items-center justify-between text-xs text-slate-500">
              <span className="font-semibold text-slate-700">
                {filteredPricingRules.length} barème(s) affiché(s) · <span className="text-emerald-700 font-bold">Cliquez sur une ligne</span> pour modifier, dupliquer ou ajuster les critères.
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                  <tr>
                    <th className="py-3 px-4">Pays & Zone Géo</th>
                    <th className="py-3 px-3">Canal & Modèle</th>
                    <th className="py-3 px-3">Audience Ciblée</th>
                    <th className="py-3 px-3">Type Barème</th>
                    <th className="py-3 px-3 text-right">Tarifs (Min / Rec / Max)</th>
                    <th className="py-3 px-3">TVA</th>
                    <th className="py-3 px-3 text-center">Statut</th>
                    <th className="py-3 px-4 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredPricingRules.map((r) => {
                    const isAgency = Boolean(r.is_agency_rate);
                    return (
                      <tr
                        key={r.id}
                        onClick={() => handleOpenRuleModal(r)}
                        className="hover:bg-emerald-50/50 cursor-pointer transition-colors group"
                      >
                        <td className="py-3 px-4">
                          <div className="font-mono font-bold text-slate-900 flex items-center gap-1.5">
                            <span className="px-1.5 py-0.5 rounded bg-slate-900 text-white text-[10px]">
                              {r.country_code}
                            </span>
                            <span>({r.currency})</span>
                          </div>
                          {(r.region || r.city) && (
                            <div className="text-[11px] text-slate-500 mt-0.5 flex items-center gap-1">
                              <MapPin className="w-3 h-3 text-slate-400" />
                              {r.region ? r.region : ''} {r.city ? `· ${r.city}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-slate-800">{r.channel_type}</div>
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-800 uppercase font-mono mt-0.5 inline-block">
                            {r.billing_model}
                          </span>
                        </td>
                        <td className="py-3 px-3">
                          <div className="flex flex-wrap gap-1">
                            <span className="px-1.5 py-0.5 bg-slate-100 rounded text-[10px] text-slate-600 font-medium">
                              Âge: {r.age_bracket || 'ALL'}
                            </span>
                            {r.gender && r.gender !== 'ALL' && (
                              <span className="px-1.5 py-0.5 bg-slate-100 rounded text-[10px] text-slate-600 font-medium">
                                Sexe: {r.gender}
                              </span>
                            )}
                            {r.interest && r.interest !== 'ALL' && (
                              <span className="px-1.5 py-0.5 bg-indigo-50 text-indigo-700 rounded text-[10px] font-medium">
                                {r.interest}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          {isAgency ? (
                            <div>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-100 text-indigo-800 border border-indigo-200">
                                🏢 Agence Partenaire
                              </span>
                              {r.agency_price_minor && (
                                <div className="text-[11px] font-mono font-bold text-indigo-900 mt-0.5">
                                  {r.agency_price_minor} {r.currency}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600">
                              Standard
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono">
                          <div className="font-bold text-emerald-700">
                            Rec : {r.recommended_rate_minor} {r.currency}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            Min {r.min_rate_minor} · Max {r.max_rate_minor}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono text-slate-600">{r.tax_rate_percent}%</td>
                        <td className="py-3 px-3 text-center" onClick={(e) => e.stopPropagation()}>
                          <button
                            type="button"
                            onClick={() => handleTogglePricingActive(r)}
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              r.active
                                ? 'bg-emerald-100 dark:bg-emerald-950/75 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-200 dark:hover:bg-emerald-900/75 border border-emerald-200/70 dark:border-emerald-700/50'
                                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-300 dark:hover:bg-slate-700'
                            }`}
                          >
                            {r.active ? 'ACTIF' : 'INACTIF'}
                          </button>
                        </td>
                        <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => handleOpenRuleModal(r)}
                              className="p-1.5 text-slate-600 hover:bg-slate-100 rounded-lg transition-colors"
                              title="Consulter / Modifier"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDuplicatePricingRule(r)}
                              className="p-1.5 text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors"
                              title="Dupliquer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeletePricingRule(r.id)}
                              className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                              title="Supprimer la règle"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                  {filteredPricingRules.length === 0 && (
                    <tr>
                      <td colSpan={8} className="py-12 text-center text-slate-400">
                        Aucun barème tarifaire ne correspond aux critères de recherche.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: CONFIGURATION GLOBALE & OAUTH */}
      {tab === 'settings' && (
        <div className="space-y-6 max-w-4xl">
          {/* Card 0: Contrôles d'Urgence & Coupe-Circuits (Kill-Switches) */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-6 space-y-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Contrôles d&apos;Urgence &amp; Coupe-Circuits (Kill-Switches)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Coupez instantanément un canal ou un flux financier sans redémarrer la plateforme.
                  </p>
                </div>
              </div>
              {treasuryHealth && (
                <div
                  className={`px-3 py-1.5 rounded-xl border text-xs font-mono font-bold tabular-nums ${
                    treasuryHealth.ledgerBalanced
                      ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-700/60 text-emerald-800 dark:text-emerald-300'
                      : 'bg-rose-50 dark:bg-rose-950/50 border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-300'
                  }`}
                >
                  Grand Livre : {treasuryHealth.status} ({treasuryHealth.transactionCount} tx)
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
              {[
                {
                  key: 'killswitch_feexpay' as const,
                  label: 'Geler Dépôts FeexPay / Mobile Money',
                  desc: 'Suspend les nouveaux rechargements via passerelle mobile.',
                },
                {
                  key: 'killswitch_payouts' as const,
                  label: 'Geler Retraits Éditeurs & Agences',
                  desc: 'Bloque les nouvelles demandes de décaissement en cas d’audit.',
                },
                {
                  key: 'killswitch_campaigns_launch' as const,
                  label: 'Geler Lancement de Campagnes',
                  desc: 'Empêche temporairement la création et l’activation de nouvelles annonces.',
                },
                {
                  key: 'killswitch_whatsapp_status' as const,
                  label: 'Pause Canal Statuts WhatsApp',
                  desc: 'Met en pause les réservations et créations sur WhatsApp Status.',
                },
                {
                  key: 'killswitch_whatsapp_channel' as const,
                  label: 'Pause Chaînes WhatsApp',
                  desc: 'Suspend les campagnes et acceptations sur WhatsApp Channels.',
                },
                {
                  key: 'killswitch_tiktok' as const,
                  label: 'Pause Canal TikTok',
                  desc: 'Suspend les campagnes TikTok en attente de vérification API.',
                },
                {
                  key: 'killswitch_youtube' as const,
                  label: 'Pause Canal YouTube',
                  desc: 'Suspend les campagnes YouTube (Vues / Abonnés) et verrouille les vérifications.',
                },
                {
                  key: 'killswitch_facebook' as const,
                  label: 'Pause Canal Facebook',
                  desc: 'Suspend les campagnes Facebook en attente de maintenance.',
                },
                {
                  key: 'killswitch_instagram' as const,
                  label: 'Pause Canal Instagram',
                  desc: 'Suspend les campagnes Instagram Graph en attente de maintenance.',
                },
                {
                  key: 'killswitch_telegram' as const,
                  label: 'Pause Canal Telegram',
                  desc: 'Suspend les campagnes Telegram et acceptations de réservations.',
                },
                {
                  key: 'killswitch_web_partner' as const,
                  label: 'Pause Sites & Blogs Partenaires',
                  desc: 'Suspend les campagnes Web & Médias partenaires.',
                },
              ].map((sw) => {
                const isTripped = emergencyControls[sw.key];
                return (
                  <button
                    key={sw.key}
                    type="button"
                    disabled={savingEmergency}
                    onClick={() => {
                      const next = { ...emergencyControls, [sw.key]: !isTripped };
                      setEmergencyControls(next);
                      void saveEmergencyControls(next);
                    }}
                    className={`p-3.5 rounded-2xl border text-left transition-all flex flex-col justify-between gap-2.5 ${
                      isTripped
                        ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-300 dark:border-rose-700'
                        : 'bg-slate-50/70 dark:bg-slate-950/40 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white leading-snug">{sw.label}</span>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold shrink-0 ${
                          isTripped
                            ? 'bg-rose-600 text-white'
                            : 'bg-emerald-100 dark:bg-emerald-950/70 text-emerald-800 dark:text-emerald-300'
                        }`}
                      >
                        {isTripped ? 'COUPÉ' : 'ACTIF'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">{sw.desc}</p>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 pt-2 border-t border-slate-100 dark:border-slate-800 text-xs">
              <div className="flex-1 max-w-sm">
                <label className="block font-bold text-slate-700 dark:text-slate-300 mb-1">
                  Seuil d&apos;alerte trésorerie (FCFA / unités mineures)
                </label>
                <input
                  type="number"
                  min={0}
                  value={emergencyControls.treasury_alert_threshold_fcfa}
                  onChange={(e) =>
                    setEmergencyControls((prev) => ({
                      ...prev,
                      treasury_alert_threshold_fcfa: Math.max(0, Number(e.target.value || 0)),
                    }))
                  }
                  className="w-full h-11 font-mono tabular-nums border border-slate-300 dark:border-slate-700 rounded-xl px-3 bg-white dark:bg-slate-950"
                />
              </div>
              <button
                type="button"
                disabled={savingEmergency}
                onClick={() => void saveEmergencyControls(emergencyControls)}
                className="h-11 px-5 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-700 disabled:opacity-50 text-white font-bold whitespace-nowrap shrink-0"
              >
                {savingEmergency ? 'Application...' : 'Enregistrer les seuils & coupe-circuits'}
              </button>
            </div>
          </div>

        <form onSubmit={saveSettings} className="space-y-6">
          {/* Card 1: Google & Facebook OAuth Dynamic Credentials */}
          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-indigo-50 text-indigo-700 flex items-center justify-center shrink-0">
                  <Key className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                    Authentification Réseaux Sociaux & OAuth
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                      Dynamique & Sans Redémarrage
                    </span>
                  </h3>
                  <p className="text-xs text-slate-500">
                    Renseignez vos clés d’API Google Cloud et Meta Developers pour activer instantanément la connexion sociale.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowOAuthSecrets((v) => !v)}
                className="text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-xl transition-colors flex items-center gap-1.5"
              >
                <Eye className="w-3.5 h-3.5" />
                {showOAuthSecrets ? 'Masquer les secrets' : 'Afficher les secrets'}
              </button>
            </div>

            {/* Callback URLs copy box */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
              <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <ExternalLink className="w-4 h-4 text-emerald-600" />
                URLs de redirection autorisées (Authorized Redirect URIs) à copier dans vos consoles :
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between font-bold text-slate-700">
                    <span>Google Cloud Console</span>
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}/api/v1/auth/oauth/google/callback`;
                        navigator.clipboard.writeText(url);
                        setCopiedCallback('google');
                        setTimeout(() => setCopiedCallback(null), 2000);
                      }}
                      className="text-[11px] text-emerald-700 hover:text-emerald-800 font-bold inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedCallback === 'google' ? 'Copié !' : 'Copier l’URL'}
                    </button>
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 break-all select-all bg-slate-50 p-2 rounded-lg border border-slate-100">
                    {typeof window !== 'undefined' ? `${window.location.origin}/api/v1/auth/oauth/google/callback` : '/api/v1/auth/oauth/google/callback'}
                  </div>
                </div>

                <div className="bg-white p-3 rounded-xl border border-slate-200 space-y-1.5">
                  <div className="flex items-center justify-between font-bold text-slate-700">
                    <span>Meta for Developers (Facebook)</span>
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}/api/v1/auth/oauth/facebook/callback`;
                        navigator.clipboard.writeText(url);
                        setCopiedCallback('facebook');
                        setTimeout(() => setCopiedCallback(null), 2000);
                      }}
                      className="text-[11px] text-indigo-700 hover:text-indigo-800 font-bold inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedCallback === 'facebook' ? 'Copié !' : 'Copier l’URL'}
                    </button>
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 break-all select-all bg-slate-50 p-2 rounded-lg border border-slate-100">
                    {typeof window !== 'undefined' ? `${window.location.origin}/api/v1/auth/oauth/facebook/callback` : '/api/v1/auth/oauth/facebook/callback'}
                  </div>
                </div>
                <div className="bg-white rounded-xl border border-sky-100 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800 text-[11px]">URL de redirection TikTok Login Kit / Display API</span>
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}/api/v1/tiktok/oauth/callback`;
                        navigator.clipboard.writeText(url);
                        setCopiedCallback('tiktok');
                        setTimeout(() => setCopiedCallback(null), 2000);
                      }}
                      className="text-[11px] text-sky-700 hover:text-sky-800 font-bold inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedCallback === 'tiktok' ? 'Copié !' : 'Copier l’URL'}
                    </button>
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 break-all select-all bg-slate-50 p-2 rounded-lg border border-slate-100">
                    {typeof window !== 'undefined' ? `${window.location.origin}/api/v1/tiktok/oauth/callback` : '/api/v1/tiktok/oauth/callback'}
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-pink-100 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800 text-[11px]">URL de redirection Instagram Graph API (Meta)</span>
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}/api/v1/social/instagram/oauth/callback`;
                        navigator.clipboard.writeText(url);
                        setCopiedCallback('instagram');
                        setTimeout(() => setCopiedCallback(null), 2000);
                      }}
                      className="text-[11px] text-pink-700 hover:text-pink-800 font-bold inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedCallback === 'instagram' ? 'Copié !' : 'Copier l’URL'}
                    </button>
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 break-all select-all bg-slate-50 p-2 rounded-lg border border-slate-100">
                    {typeof window !== 'undefined' ? `${window.location.origin}/api/v1/social/instagram/oauth/callback` : '/api/v1/social/instagram/oauth/callback'}
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-rose-100 p-3 space-y-1.5 md:col-span-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-800 text-[11px]">URL de redirection YouTube Data API v3 / OAuth Chaîne</span>
                    <button
                      type="button"
                      onClick={() => {
                        const url = `${window.location.origin}/api/v1/youtube/oauth/callback`;
                        navigator.clipboard.writeText(url);
                        setCopiedCallback('youtube');
                        setTimeout(() => setCopiedCallback(null), 2000);
                      }}
                      className="text-[11px] text-rose-700 hover:text-rose-800 font-bold inline-flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" />
                      {copiedCallback === 'youtube' ? 'Copié !' : 'Copier l’URL'}
                    </button>
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 break-all select-all bg-slate-50 p-2 rounded-lg border border-slate-100">
                    {typeof window !== 'undefined' ? `${window.location.origin}/api/v1/youtube/oauth/callback` : '/api/v1/youtube/oauth/callback'}
                  </div>
                </div>
              </div>
            </div>

            {/* Google OAuth Inputs */}
            <div className="border border-slate-200/80 rounded-2xl p-4 bg-slate-50/50 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-900 text-xs flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                  Configuration Google OAuth (Web Client ID)
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    googleClientId && googleClientSecret
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-100 text-amber-800 border border-amber-200'
                  }`}
                >
                  {googleClientId && googleClientSecret ? '🟢 Prêt & Opérationnel' : '🟡 En attente de clés'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Google Client ID</label>
                  <input
                    type="text"
                    value={googleClientId}
                    onChange={(e) => setGoogleClientId(e.target.value)}
                    placeholder="xxxx-xxxx.apps.googleusercontent.com"
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Google Client Secret</label>
                  <input
                    type={showOAuthSecrets ? 'text' : 'password'}
                    value={googleClientSecret}
                    onChange={(e) => setGoogleClientSecret(e.target.value)}
                    placeholder="GOCSPX-xxxxxxxxxxxxxx"
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
              </div>
            </div>

            {/* Facebook OAuth Inputs */}
            <div className="border border-slate-200/80 rounded-2xl p-4 bg-slate-50/50 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-900 text-xs flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 inline-block" />
                  Configuration Meta Facebook (App ID & Secret)
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    facebookAppId && facebookAppSecret
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-100 text-amber-800 border border-amber-200'
                  }`}
                >
                  {facebookAppId && facebookAppSecret ? '🟢 Prêt & Opérationnel' : '🟡 En attente de clés'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Facebook App ID</label>
                  <input
                    type="text"
                    value={facebookAppId}
                    onChange={(e) => setFacebookAppId(e.target.value)}
                    placeholder="ex: 123456789012345"
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Facebook App Secret</label>
                  <input
                    type={showOAuthSecrets ? 'text' : 'password'}
                    value={facebookAppSecret}
                    onChange={(e) => setFacebookAppSecret(e.target.value)}
                    placeholder="ex: 8f9e7b2a1c6d3e4f..."
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
              </div>
            </div>

            {/* TikTok OAuth Inputs */}
            <div className="border border-slate-200/80 rounded-2xl p-4 bg-slate-50/50 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-extrabold text-slate-900 text-xs flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-slate-900 inline-block" />
                  TikTok for Developers (Login Kit &amp; Display API v2)
                </span>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    tiktokClientKey && tiktokClientSecret
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-100 text-amber-800 border border-amber-200'
                  }`}
                >
                  {tiktokClientKey && tiktokClientSecret ? '🟢 Prêt & Opérationnel' : '🟡 En attente de clés'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">TikTok Client Key</label>
                  <input
                    type="text"
                    value={tiktokClientKey}
                    onChange={(e) => setTiktokClientKey(e.target.value)}
                    placeholder="awxxxxxxxxxxxxxx"
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">TikTok Client Secret</label>
                  <input
                    type={showOAuthSecrets ? 'text' : 'password'}
                    value={tiktokClientSecret}
                    onChange={(e) => setTiktokClientSecret(e.target.value)}
                    placeholder="Secret application TikTok"
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
              </div>
            </div>

            {/* Instagram Graph API Inputs */}
            <div className="border border-slate-200/80 rounded-2xl p-4 bg-slate-50/50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-extrabold text-slate-900 text-xs flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-pink-500 inline-block" />
                    Instagram Graph API (Meta Business &amp; Insights)
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Optionnel si déjà couvert par votre App Meta Facebook ci-dessus (repli automatique actif).
                  </p>
                </div>
                <span
                  className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                    (instagramAppId && instagramAppSecret) || (facebookAppId && facebookAppSecret)
                      ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                      : 'bg-amber-100 text-amber-800 border border-amber-200'
                  }`}
                >
                  {instagramAppId && instagramAppSecret
                    ? '🟢 Clés dédiées actives'
                    : facebookAppId && facebookAppSecret
                    ? '🟢 Actif via Meta Facebook'
                    : '🟡 En attente de clés'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Instagram App ID (Meta)</label>
                  <input
                    type="text"
                    value={instagramAppId}
                    onChange={(e) => setInstagramAppId(e.target.value)}
                    placeholder={facebookAppId ? `Repli Meta : ${facebookAppId}` : 'ex: 987654321098765'}
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Instagram App Secret</label>
                  <input
                    type={showOAuthSecrets ? 'text' : 'password'}
                    value={instagramAppSecret}
                    onChange={(e) => setInstagramAppSecret(e.target.value)}
                    placeholder="Secret application Instagram / Meta"
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
              </div>
            </div>

            {/* Telegram Bot API Inputs */}
            <div className="border border-slate-200/80 rounded-2xl p-4 bg-slate-50/50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-extrabold text-slate-900 text-xs flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-sky-500 inline-block" />
                    Telegram Bot API (@BotFather — Vérification Canaux &amp; Abonnés)
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Permet de vérifier automatiquement l’existence d’un canal Telegram et son nombre réel d’abonnés.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTestTelegramBot}
                    disabled={testingTelegramBot || !telegramBotToken.trim()}
                    className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white transition-colors"
                  >
                    {testingTelegramBot ? 'Test en cours...' : 'Tester le Bot'}
                  </button>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      telegramBotToken
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : 'bg-amber-100 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {telegramBotToken ? '🟢 Prêt & Opérationnel' : '🟡 En attente de token'}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Nom d’utilisateur du Bot (sans @)</label>
                  <input
                    type="text"
                    value={telegramBotUsername}
                    onChange={(e) => setTelegramBotUsername(e.target.value)}
                    placeholder="ex: WhatsAdsVerifyBot"
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Telegram Bot Token (@BotFather)</label>
                  <input
                    type={showOAuthSecrets ? 'text' : 'password'}
                    value={telegramBotToken}
                    onChange={(e) => setTelegramBotToken(e.target.value)}
                    placeholder="123456789:AAHxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
              </div>
            </div>

            {/* YouTube Data API v3 & OAuth Inputs */}
            <div className="border border-slate-200/80 rounded-2xl p-4 bg-slate-50/50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-extrabold text-slate-900 text-xs flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-600 inline-block" />
                    YouTube Data API v3 &amp; OAuth Chaîne (Vues ≥ 30s, Abonnés &amp; Anti-Désabonnement)
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Clé API Google Cloud pour vérifier les chaînes/vidéos YouTube. OAuth optionnel si déjà couvert par Google OAuth ci-dessus.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleTestYouTubeApi}
                    disabled={testingYouTubeApi || !youtubeApiKey.trim()}
                    className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white transition-colors"
                  >
                    {testingYouTubeApi ? 'Test en cours...' : 'Tester l’API YouTube'}
                  </button>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      youtubeApiKey
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                        : googleClientId && googleClientSecret
                        ? 'bg-sky-100 text-sky-800 border border-sky-200'
                        : 'bg-amber-100 text-amber-800 border border-amber-200'
                    }`}
                  >
                    {youtubeApiKey
                      ? '🟢 Data API v3 active'
                      : googleClientId && googleClientSecret
                      ? '🔵 OAuth via Google Cloud'
                      : '🟡 En attente de clé API'}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">YouTube Data API v3 Key</label>
                  <input
                    type={showOAuthSecrets ? 'text' : 'password'}
                    value={youtubeApiKey}
                    onChange={(e) => setYoutubeApiKey(e.target.value)}
                    placeholder="AIzaSyxxxxxxxxxxxxxxxxxxxxxxxxx"
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">YouTube OAuth Client ID (Optionnel)</label>
                  <input
                    type="text"
                    value={youtubeOAuthClientId}
                    onChange={(e) => setYoutubeOAuthClientId(e.target.value)}
                    placeholder={googleClientId ? `Repli Google : ${googleClientId.slice(0, 18)}...` : 'xxxx.apps.googleusercontent.com'}
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">YouTube OAuth Client Secret (Optionnel)</label>
                  <input
                    type={showOAuthSecrets ? 'text' : 'password'}
                    value={youtubeOAuthClientSecret}
                    onChange={(e) => setYoutubeOAuthClientSecret(e.target.value)}
                    placeholder="GOCSPX-xxxxxxxxxxxxxx"
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Barèmes AdTech & Paramètres Financiers */}
          <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5 shadow-xs">
            <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <Settings className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">Paramètres Financiers & Barèmes AdTech</h3>
                <p className="text-xs text-slate-500">Définissez les commissions, frais de transaction et seuils de validation.</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Commission de la plateforme (en bps, ex: 1500 = 15%)</label>
                <input
                  type="number"
                  value={platformCommissionBps}
                  onChange={(e) => setPlatformCommissionBps(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Frais de retrait Réseau (en bps, ex: 150 = 1.5%)</label>
                <input
                  type="number"
                  value={payoutFeeBps}
                  onChange={(e) => setPayoutFeeBps(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Seuil minimum standard après Pioneer (FCFA)</label>
                <input
                  type="number"
                  value={standardMinPayoutMinor}
                  onChange={(e) => {
                    setStandardMinPayoutMinor(e.target.value);
                    setMinWithdrawalMinor(e.target.value);
                  }}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Devise principale de référence</label>
                <input
                  type="text"
                  value={defaultCurrency}
                  onChange={(e) => setDefaultCurrency(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Quota Pioneer 100 (nb premiers éditeurs)</label>
                <input
                  type="number"
                  value={promoLowPayoutLimitCount}
                  onChange={(e) => setPromoLowPayoutLimitCount(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Seuil 1er retrait test Pioneer (FCFA)</label>
                <input
                  type="number"
                  value={promoMinPayoutMinor}
                  onChange={(e) => setPromoMinPayoutMinor(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Fast-Track Confiance Automatique</label>
                <select
                  value={fastTrackEnabled}
                  onChange={(e) => setFastTrackEnabled(e.target.value)}
                  className="w-full h-12 font-semibold border border-slate-300 rounded-2xl px-3.5 bg-white"
                >
                  <option value="true">Activé (virement auto éditeurs fiables)</option>
                  <option value="false">Désactivé (validation manuelle admin)</option>
                </select>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Plafond Fast-Track automatique (FCFA)</label>
                <input
                  type="number"
                  value={fastTrackPayoutMaxMinor}
                  onChange={(e) => setFastTrackPayoutMaxMinor(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Trust Score minimum Fast-Track (0–100)</label>
                <input
                  type="number"
                  value={fastTrackMinTrustScore}
                  onChange={(e) => setFastTrackMinTrustScore(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Garantie SLA retrait (heures · 0 frais si retard interne WhatsAds)</label>
                <input
                  type="number"
                  value={payoutLateSlaHours}
                  onChange={(e) => setPayoutLateSlaHours(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Provision Taxes &amp; Charges passerelle (bps, ex: 300 = 3%)</label>
                <input
                  type="number"
                  value={gatewayChargeBps}
                  onChange={(e) => setGatewayChargeBps(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Part Plateforme CPV / CPM après charges (bps, 5000 = 50/50)</label>
                <input
                  type="number"
                  value={splitCpvCpmPlatformBps}
                  onChange={(e) => setSplitCpvCpmPlatformBps(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Part Plateforme CPC / CPL après charges (bps, 3000 = 30%)</label>
                <input
                  type="number"
                  value={splitCpcCplPlatformBps}
                  onChange={(e) => setSplitCpcCplPlatformBps(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Part Plateforme CPA / Forfait / CPD après charges (bps, 2500 = 25%)</label>
                <input
                  type="number"
                  value={splitCpaForfaitCpdPlatformBps}
                  onChange={(e) => setSplitCpaForfaitCpdPlatformBps(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Seuil de double validation admin pour retraits élevés (unités mineures)</label>
                <input
                  type="number"
                  value={dualApprovalThresholdMinor}
                  onChange={(e) => setDualApprovalThresholdMinor(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Base référence Anti-Monopole (heures · 12 par défaut)</label>
                <input
                  type="number"
                  min={1}
                  max={72}
                  value={antiMonopolyGraceHours}
                  onChange={(e) => setAntiMonopolyGraceHours(e.target.value)}
                  className="w-full h-12 font-mono border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
            </div>

            {/* Card 2a-bis: Architecture Multi-Devises (Pays X / Pays Y), Taux de Change & Bouclier Anti-VPN Geo-Truth */}
            <div className="border-t border-slate-200 pt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                    <Globe className="w-4 h-4 text-emerald-600" />
                    Architecture Multi-Devises (Pays X / Pays Y), Taux de Change &amp; Bouclier Anti-VPN Geo-Truth
                  </h4>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Documentation interne &amp; paramétrage souverain. Ne jamais exposer les signaux techniques de détection VPN hors back-office Admin.
                  </p>
                </div>
                <span className="font-mono text-[11px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                  Grand Livre 2 Jambes Équilibré (DEBIT === CREDIT)
                </span>
              </div>

              {/* Explication Architecture Détaillée pour Équipe Admin */}
              <div className="bg-slate-900 text-slate-100 rounded-2xl p-4 space-y-3 text-xs">
                <div className="font-bold text-emerald-300 uppercase tracking-wider text-[11px]">
                  Fonctionnement interne détaillé (Réservé Admin &amp; Équipe Technique)
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-3 space-y-1">
                    <div className="font-bold text-white">1. Ancrage Pays X vs Ciblage Pays Y</div>
                    <p className="text-slate-300 leading-relaxed text-[11px]">
                      L’annonceur situé en <strong>Pays X</strong> (ex. Bénin / XOF) paie toujours dans sa devise locale (<em>Pays X</em>) avec ses moyens locaux (Mobile Money, carte locale). S’il cible le <strong>Pays Y</strong> (ex. France / EUR) ou plusieurs pays, WhatsAds convertit les planchers du marché Y vers X via les taux FX ci-dessous sans changer sa devise de paiement.
                    </p>
                  </div>
                  <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-3 space-y-1">
                    <div className="font-bold text-white">2. Compensation FX 2 Jambes (Éditeurs)</div>
                    <p className="text-slate-300 leading-relaxed text-[11px]">
                      Lorsqu’un éditeur du Pays Y diffuse une campagne payée en devise X, le moteur comptable passe <strong>2 écritures équilibrées</strong> : Jambe 1 en devise X (débit escrow campagne → crédit trésorerie plateforme X), puis Jambe 2 en devise locale de l’éditeur (trésorerie Y → wallet éditeur Y). L’intégrité globale reste à 0 écart par devise.
                    </p>
                  </div>
                  <div className="bg-slate-800/80 border border-slate-700 rounded-xl p-3 space-y-1">
                    <div className="font-bold text-white">3. Bouclier Geo-Truth 5 Signaux (Anti-VPN)</div>
                    <p className="text-slate-300 leading-relaxed text-[11px]">
                      Triangulation silencieuse : <strong>(1)</strong> Headers CDN/Tor (T1), <strong>(2)</strong> Proxy/VPN ASN &amp; Datacenters, <strong>(3)</strong> IP Intel (<code>ipwho.is</code>), <strong>(4)</strong> Fuseau horaire navigateur (<code>Intl</code>) + Locale (<code>navigator.language</code>), <strong>(5)</strong> Verrou strict sur le pays vérifié du compte connecté. En cas de VPN/proxy, l’IP passe à <code>weight = 0</code> et les clics/vues frauduleux sont rejetés avant crédit.
                    </p>
                  </div>
                </div>
              </div>

              {/* Taux de Change Configurables */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-slate-900">
                    Table de Conversion FX Plateforme (Équivalent en XOF pour 1 unité majeure)
                  </div>
                  <span className="text-[11px] font-mono text-slate-500">
                    Ex. EUR = 655.957 → 1 € ≈ 655,96 FCFA
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5 text-xs">
                  {(['XOF', 'XAF', 'EUR', 'USD', 'CAD', 'GNF', 'NGN'] as const).map((code) => (
                    <div key={code} className="bg-white border border-slate-200 rounded-xl p-2.5">
                      <label className="block font-bold text-slate-700 mb-1 font-mono">1 {code} → XOF</label>
                      <input
                        type="number"
                        step="0.001"
                        min="0.0001"
                        value={fxRatesDraft[code] ?? ''}
                        disabled={code === 'XOF'}
                        onChange={(e) =>
                          setFxRatesDraft((prev) => ({
                            ...prev,
                            [code]: e.target.value,
                          }))
                        }
                        className="w-full h-9 font-mono border border-slate-300 rounded-lg px-2 text-xs disabled:bg-slate-100"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {/* Contrôles Anti-VPN & Géo-Facturation */}
              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold text-slate-900">
                    Paramètres Actifs du Bouclier Anti-VPN &amp; Verrouillage Pays X
                  </div>
                  {data.geoTruthTelemetry && (
                    <div className="flex items-center gap-3 text-[11px] font-mono">
                      <span className="text-rose-700 font-bold">
                        {data.geoTruthTelemetry.blockedTrackingEventsCount} tracking(s) VPN bloqués
                      </span>
                      <span className="text-amber-700 font-bold">
                        {data.geoTruthTelemetry.geoChallengeAlertsCount} alerte(s) géo
                      </span>
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <label className="flex items-start gap-2.5 bg-white border border-slate-200 rounded-xl p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={antiVpnDraft.enabled}
                      onChange={(e) => setAntiVpnDraft((p) => ({ ...p, enabled: e.target.checked }))}
                      className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <div>
                      <div className="font-bold text-slate-900">Activer le moteur Geo-Truth Anti-VPN / Proxy</div>
                      <div className="text-[11px] text-slate-500">
                        Active l’analyse croisée IP, ASN/Datacenter, fuseau horaire et locale navigateur.
                      </div>
                    </div>
                  </label>
                  <label className="flex items-start gap-2.5 bg-white border border-slate-200 rounded-xl p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={antiVpnDraft.downgradePublicIp}
                      onChange={(e) => setAntiVpnDraft((p) => ({ ...p, downgradePublicIp: e.target.checked }))}
                      className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <div>
                      <div className="font-bold text-slate-900">Déclasser l’IP suspecte (weight = 0) en visite publique</div>
                      <div className="text-[11px] text-slate-500">
                        Ignore l’IP VPN/Tor/Datacenter pour la devise du simulateur et privilégie le fuseau/locale réel.
                      </div>
                    </div>
                  </label>
                  <label className="flex items-start gap-2.5 bg-white border border-slate-200 rounded-xl p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={antiVpnDraft.blockTrackingPayouts}
                      onChange={(e) => setAntiVpnDraft((p) => ({ ...p, blockTrackingPayouts: e.target.checked }))}
                      className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <div>
                      <div className="font-bold text-slate-900">Bloquer tout gain tracking sous VPN / Proxy</div>
                      <div className="text-[11px] text-slate-500">
                        Rejette en temps réel (payout = 0) les clics/vues provenant de proxys, nœuds Tor ou datacenters.
                      </div>
                    </div>
                  </label>
                  <label className="flex items-start gap-2.5 bg-white border border-slate-200 rounded-xl p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={antiVpnDraft.strictBillingLock}
                      onChange={(e) => setAntiVpnDraft((p) => ({ ...p, strictBillingLock: e.target.checked }))}
                      className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-600"
                    />
                    <div>
                      <div className="font-bold text-slate-900">Verrou strict de facturation sur Pays X du compte</div>
                      <div className="text-[11px] text-slate-500">
                        Empêche tout compte connecté de contourner sa devise de facturation vérifiée via VPN.
                      </div>
                    </div>
                  </label>
                </div>

                {data.geoTruthTelemetry && data.geoTruthTelemetry.recentVpnAlerts.length > 0 && (
                  <div className="pt-2 space-y-1.5">
                    <div className="text-[11px] font-bold text-slate-700">Dernières détections Geo-Truth / Anti-VPN :</div>
                    <div className="max-h-36 overflow-y-auto space-y-1.5">
                      {data.geoTruthTelemetry.recentVpnAlerts.slice(0, 5).map((al) => (
                        <div key={al.id} className="bg-white border border-rose-200 rounded-xl px-3 py-2 text-[11px] flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono font-bold text-rose-700">{al.alertType}</span>
                          <span className="text-slate-600 truncate max-w-md">{JSON.stringify(al.details)}</span>
                          <span className="font-mono text-[10px] text-slate-400">{formatDateTime(al.createdAt)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Card 2b: Configuration YouTube Power-Boost (Prix / 1 000 vues, Prorata & Quantités par défaut) */}
            <div className="border-t border-slate-200 pt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-extrabold text-slate-900">
                    Tarification YouTube Power-Boost (Prix / 1 000 vues, Prorata &amp; Quantités par défaut)
                  </h4>
                  <p className="text-xs text-slate-500">
                    Définissez le prix de référence pour 1 000 vues YouTube (appliqué automatiquement au prorata pour 1 200, 1 500, etc.), les tarifs par action et les quantités prédéfinies affichées aux annonceurs.
                  </p>
                </div>
                <span className="font-mono text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-lg">
                  Prorata exact actif · CPV Vidéo ≥ 30s
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Prix pour 1 000 vues YouTube ({defaultCurrency || 'XOF'})</label>
                  <input
                    type="number"
                    min={100}
                    value={ytPricePer1000ViewsMinor}
                    onChange={(e) => setYtPricePer1000ViewsMinor(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Prix / Abonné certifié 30j ({defaultCurrency || 'XOF'})</label>
                  <input
                    type="number"
                    min={1}
                    value={ytSubscriberPriceMinor}
                    onChange={(e) => setYtSubscriberPriceMinor(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Prix / Like vidéo ({defaultCurrency || 'XOF'})</label>
                  <input
                    type="number"
                    min={1}
                    value={ytLikePriceMinor}
                    onChange={(e) => setYtLikePriceMinor(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Prix / Commentaire qualifié ({defaultCurrency || 'XOF'})</label>
                  <input
                    type="number"
                    min={1}
                    value={ytCommentPriceMinor}
                    onChange={(e) => setYtCommentPriceMinor(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Quantités par défaut — Vues souhaitées (séparées par virgule)
                  </label>
                  <input
                    type="text"
                    value={ytDefaultViewQuantities}
                    onChange={(e) => setYtDefaultViewQuantities(e.target.value)}
                    placeholder="500,1000,1200,1500,2500,5000,10000"
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Quantités par défaut — Abonnés souhaités
                  </label>
                  <input
                    type="text"
                    value={ytDefaultSubQuantities}
                    onChange={(e) => setYtDefaultSubQuantities(e.target.value)}
                    placeholder="25,50,100,250,500"
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Quantités par défaut — Likes souhaités
                  </label>
                  <input
                    type="text"
                    value={ytDefaultLikeQuantities}
                    onChange={(e) => setYtDefaultLikeQuantities(e.target.value)}
                    placeholder="50,100,250,500,1000"
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Quantités par défaut — Commentaires souhaités
                  </label>
                  <input
                    type="text"
                    value={ytDefaultCommentQuantities}
                    onChange={(e) => setYtDefaultCommentQuantities(e.target.value)}
                    placeholder="10,25,50,100,250"
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
              </div>

              {/* Aperçu calcul Prorata en direct */}
              <div className="rounded-2xl bg-slate-900 text-white p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-emerald-300">
                    Simulation Prorata Automatique (Tarif : {Number(ytPricePer1000ViewsMinor || 0).toLocaleString('fr-FR')} {defaultCurrency || 'XOF'} / 1 000 vues)
                  </span>
                  <span className="font-mono text-[11px] text-slate-300">
                    Soit {(Number(ytPricePer1000ViewsMinor || 0) / 1000).toFixed(2)} {defaultCurrency || 'XOF'} / vue
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-1">
                  {[500, 1000, 1200, 1500, 2500, 5000].map((vCount) => {
                    const prorata = Math.round((vCount / 1000) * Math.max(0, Number(ytPricePer1000ViewsMinor || 0)));
                    return (
                      <div key={vCount} className="rounded-xl bg-slate-800 border border-slate-700 px-2.5 py-2 font-mono">
                        <div className="text-[10px] text-slate-400">{vCount.toLocaleString('fr-FR')} vues</div>
                        <div className="text-xs font-extrabold text-white mt-0.5">
                          {prorata.toLocaleString('fr-FR')} {defaultCurrency || 'XOF'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            <button
              type="submit"
              className="h-12 w-full rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-xs transition-colors flex items-center justify-center gap-2"
            >
              <CheckCircle className="w-4 h-4" />
              Enregistrer la configuration globale, YouTube &amp; les clés OAuth
            </button>
          </div>
        </form>
        </div>
      )}

      {/* TAB: DEDICATED YOUTUBE CONFIGURATION (API v3, POWER-BOOST PRICING, PACKS & ANTI-CHEAT 30J) */}
      {tab === 'youtube_config' && (
        <div className="space-y-6 max-w-5xl">
          <form onSubmit={saveYouTubeConfig} className="space-y-6">
            {/* 1. YouTube Data API v3 & OAuth Chaîne */}
            <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                    <Youtube className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-base font-extrabold text-slate-900 flex items-center gap-2">
                      YouTube Data API v3 &amp; Connexion Chaînes
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          youtubeApiKey
                            ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                            : 'bg-amber-100 text-amber-800 border border-amber-200'
                        }`}
                      >
                        {youtubeApiKey ? '🟢 Clé API active' : '🟡 Clé API à renseigner'}
                      </span>
                    </h3>
                    <p className="text-xs text-slate-500">
                      Configurez votre clé Google YouTube Data API v3 pour la vérification des chaînes, vidéos et compteurs d’engagement.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowOAuthSecrets((v) => !v)}
                    className="text-xs font-semibold text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 px-3 py-1.5 rounded-xl transition-colors flex items-center gap-1.5"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    {showOAuthSecrets ? 'Masquer' : 'Afficher'}
                  </button>
                  <button
                    type="button"
                    onClick={handleTestYouTubeApi}
                    disabled={testingYouTubeApi || !youtubeApiKey.trim()}
                    className="text-xs font-bold px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white transition-colors"
                  >
                    {testingYouTubeApi ? 'Test en cours...' : 'Tester l’API YouTube'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">YouTube Data API v3 Key</label>
                  <input
                    type={showOAuthSecrets ? 'text' : 'password'}
                    value={youtubeApiKey}
                    onChange={(e) => setYoutubeApiKey(e.target.value)}
                    placeholder="AIzaSyxxxxxxxxxxxxxxxxxxxxxxxxx"
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">YouTube OAuth Client ID (Optionnel)</label>
                  <input
                    type="text"
                    value={youtubeOAuthClientId}
                    onChange={(e) => setYoutubeOAuthClientId(e.target.value)}
                    placeholder={googleClientId ? `Repli Google : ${googleClientId.slice(0, 18)}...` : 'xxxx.apps.googleusercontent.com'}
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">YouTube OAuth Client Secret (Optionnel)</label>
                  <input
                    type={showOAuthSecrets ? 'text' : 'password'}
                    value={youtubeOAuthClientSecret}
                    onChange={(e) => setYoutubeOAuthClientSecret(e.target.value)}
                    placeholder="GOCSPX-xxxxxxxxxxxxxx"
                    className="w-full h-11 font-mono text-xs border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div className="font-bold text-slate-800">URL de redirection OAuth YouTube autorisée :</div>
                  <div className="font-mono text-[11px] text-slate-600 break-all">
                    {typeof window !== 'undefined' ? `${window.location.origin}/api/v1/youtube/oauth/callback` : '/api/v1/youtube/oauth/callback'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const url = `${window.location.origin}/api/v1/youtube/oauth/callback`;
                    navigator.clipboard.writeText(url);
                    setCopiedCallback('youtube');
                    setTimeout(() => setCopiedCallback(null), 2000);
                  }}
                  className="text-[11px] text-rose-700 hover:text-rose-800 font-bold inline-flex items-center gap-1 bg-white border border-rose-200 px-3 py-1.5 rounded-xl shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  {copiedCallback === 'youtube' ? 'Copié !' : 'Copier l’URL'}
                </button>
              </div>
            </div>

            {/* 2. Tarification YouTube Power-Boost & Prorata */}
            <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Tarification YouTube Power-Boost &amp; Quantités Prédéfinies
                  </h3>
                  <p className="text-xs text-slate-500">
                    Prix de référence pour 1 000 vues (calculé au prorata exact pour 1 200, 1 500, etc.) et tarifs unitaires abonnés, likes et commentaires.
                  </p>
                </div>
                <span className="font-mono text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2.5 py-1 rounded-lg">
                  Prorata exact actif · CPV Vidéo ≥ {ytMinWatchSeconds || '30'}s
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Prix pour 1 000 vues ({defaultCurrency || 'XOF'})</label>
                  <input
                    type="number"
                    min={100}
                    value={ytPricePer1000ViewsMinor}
                    onChange={(e) => setYtPricePer1000ViewsMinor(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Prix / Abonné {ytSubRetentionDays || '30'}j ({defaultCurrency || 'XOF'})</label>
                  <input
                    type="number"
                    min={1}
                    value={ytSubscriberPriceMinor}
                    onChange={(e) => setYtSubscriberPriceMinor(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Prix / Like vidéo ({defaultCurrency || 'XOF'})</label>
                  <input
                    type="number"
                    min={1}
                    value={ytLikePriceMinor}
                    onChange={(e) => setYtLikePriceMinor(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Prix / Commentaire ({defaultCurrency || 'XOF'})</label>
                  <input
                    type="number"
                    min={1}
                    value={ytCommentPriceMinor}
                    onChange={(e) => setYtCommentPriceMinor(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Quantités par défaut — Vues vidéo</label>
                  <input
                    type="text"
                    value={ytDefaultViewQuantities}
                    onChange={(e) => setYtDefaultViewQuantities(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Quantités par défaut — Abonnés</label>
                  <input
                    type="text"
                    value={ytDefaultSubQuantities}
                    onChange={(e) => setYtDefaultSubQuantities(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Quantités par défaut — Likes</label>
                  <input
                    type="text"
                    value={ytDefaultLikeQuantities}
                    onChange={(e) => setYtDefaultLikeQuantities(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Quantités par défaut — Commentaires</label>
                  <input
                    type="text"
                    value={ytDefaultCommentQuantities}
                    onChange={(e) => setYtDefaultCommentQuantities(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
              </div>

              <div className="rounded-2xl bg-slate-900 text-white p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-emerald-300">
                    Simulation Prorata Automatique ({Number(ytPricePer1000ViewsMinor || 0).toLocaleString('fr-FR')} {defaultCurrency || 'XOF'} / 1 000 vues)
                  </span>
                  <span className="font-mono text-[11px] text-slate-300">
                    Soit {(Number(ytPricePer1000ViewsMinor || 0) / 1000).toFixed(2)} {defaultCurrency || 'XOF'} / vue
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2 pt-1">
                  {[500, 1000, 1200, 1500, 2500, 5000].map((vCount) => {
                    const prorata = Math.round((vCount / 1000) * Math.max(0, Number(ytPricePer1000ViewsMinor || 0)));
                    return (
                      <div key={vCount} className="rounded-xl bg-slate-800 border border-slate-700 px-2.5 py-2 font-mono">
                        <div className="text-[10px] text-slate-400">{vCount.toLocaleString('fr-FR')} vues</div>
                        <div className="text-xs font-extrabold text-white mt-0.5">
                          {prorata.toLocaleString('fr-FR')} {defaultCurrency || 'XOF'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* 3. Règles Anti-Triche, Proof-of-Watch & Coupe-circuit YouTube */}
            <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Règles Anti-Triche, Rétention &amp; Proof-of-Watch YouTube
                  </h3>
                  <p className="text-xs text-slate-500">
                    Paramétrez la durée minimale de lecture YouTube, la période de verrouillage des abonnés et la pénalité de désabonnement anticipé.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateSection?.('worth_control_room')}
                  className="text-xs font-bold px-3 py-1.5 rounded-xl bg-slate-900 text-white hover:bg-slate-800 transition-colors"
                >
                  Ouvrir Control Room YouTube 30j →
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Lecture minimale Proof-of-Watch (sec)</label>
                  <input
                    type="number"
                    min={30}
                    max={300}
                    value={ytMinWatchSeconds}
                    onChange={(e) => setYtMinWatchSeconds(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Verrou anti-désabonnement (jours)</label>
                  <input
                    type="number"
                    min={7}
                    max={365}
                    value={ytSubRetentionDays}
                    onChange={(e) => setYtSubRetentionDays(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Pénalité Trust Score désabonnement (pts)</label>
                  <input
                    type="number"
                    min={5}
                    max={40}
                    value={ytUnsubscribePenaltyPts}
                    onChange={(e) => setYtUnsubscribePenaltyPts(e.target.value)}
                    className="w-full h-11 font-mono border border-slate-300 rounded-xl px-3 bg-white"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">Vérification auto via API v3</label>
                  <select
                    value={ytAutoVerifyApi}
                    onChange={(e) => setYtAutoVerifyApi(e.target.value)}
                    className="w-full h-11 font-semibold border border-slate-300 rounded-xl px-3 bg-white"
                  >
                    <option value="true">Activée (si clé API active)</option>
                    <option value="false">Validation manuelle / P3</option>
                  </select>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-bold text-slate-900">Coupe-circuit Canal YouTube (Kill-Switch)</div>
                  <div className="text-[11px] text-slate-500">
                    Suspend instantanément la création et les vérifications de campagnes YouTube en cas d’incident.
                  </div>
                </div>
                <button
                  type="button"
                  disabled={savingEmergency}
                  onClick={() => {
                    const next = { ...emergencyControls, killswitch_youtube: !emergencyControls.killswitch_youtube };
                    void saveEmergencyControls(next);
                  }}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors ${
                    emergencyControls.killswitch_youtube
                      ? 'bg-rose-600 text-white hover:bg-rose-700'
                      : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                  }`}
                >
                  {emergencyControls.killswitch_youtube ? '🔴 Canal YouTube GELÉ (Réactiver)' : '🟢 Canal YouTube ACTIF'}
                </button>
              </div>
            </div>

            {/* 4. Éditeur des 5 Packs YouTube Power-Boost */}
            <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4 shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Packs YouTube Power-Boost ({ytPacks.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Personnalisez les libellés, badges et objectifs par défaut de chaque pack affiché dans le créateur de campagne.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleResetYouTubePacks}
                  className="text-xs font-bold px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
                >
                  Réinitialiser les packs par défaut
                </button>
              </div>

              <div className="space-y-3">
                {ytPacks.map((pack, idx) => {
                  const p1000 = Math.max(100, Number(ytPricePer1000ViewsMinor || 5000));
                  const pSub = Math.max(1, Number(ytSubscriberPriceMinor || 150));
                  const pLike = Math.max(1, Number(ytLikePriceMinor || 35));
                  const pComment = Math.max(1, Number(ytCommentPriceMinor || 75));
                  const packTotal =
                    Math.round((pack.defaultViews / 1000) * p1000) +
                    pack.defaultSubscribers * pSub +
                    pack.defaultLikes * pLike +
                    pack.defaultComments * pComment;

                  return (
                    <div key={pack.id} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4 space-y-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-900 text-white">
                            {pack.id}
                          </span>
                          <span className="font-bold text-slate-900">{pack.label}</span>
                        </div>
                        <span className="font-mono font-extrabold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg">
                          Total prorata : {packTotal.toLocaleString('fr-FR')} {defaultCurrency || 'XOF'}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                        <div className="sm:col-span-2">
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Nom du Pack</label>
                          <input
                            type="text"
                            value={pack.label}
                            onChange={(e) =>
                              setYtPacks((prev) =>
                                prev.map((p, i) => (i === idx ? { ...p, label: e.target.value } : p))
                              )
                            }
                            className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Badge</label>
                          <input
                            type="text"
                            value={pack.badge}
                            onChange={(e) =>
                              setYtPacks((prev) =>
                                prev.map((p, i) => (i === idx ? { ...p, badge: e.target.value } : p))
                              )
                            }
                            className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-bold"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Action</label>
                          <select
                            value={pack.defaultActionType}
                            onChange={(e) =>
                              setYtPacks((prev) =>
                                prev.map((p, i) =>
                                  i === idx
                                    ? { ...p, defaultActionType: e.target.value as YouTubePackConfig['defaultActionType'] }
                                    : p
                                )
                              )
                            }
                            className="w-full h-10 border border-slate-300 rounded-xl px-2.5 bg-white font-semibold"
                          >
                            <option value="views_30s">views_30s</option>
                            <option value="like">like</option>
                            <option value="subscribe">subscribe</option>
                            <option value="comment">comment</option>
                            <option value="watch_and_sub">watch_and_sub</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Vues défaut</label>
                          <input
                            type="number"
                            min={0}
                            value={pack.defaultViews}
                            onChange={(e) =>
                              setYtPacks((prev) =>
                                prev.map((p, i) => (i === idx ? { ...p, defaultViews: Math.max(0, Number(e.target.value || 0)) } : p))
                              )
                            }
                            className="w-full h-10 font-mono border border-slate-300 rounded-xl px-2.5 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Abonnés défaut</label>
                          <input
                            type="number"
                            min={0}
                            value={pack.defaultSubscribers}
                            onChange={(e) =>
                              setYtPacks((prev) =>
                                prev.map((p, i) =>
                                  i === idx ? { ...p, defaultSubscribers: Math.max(0, Number(e.target.value || 0)) } : p
                                )
                              )
                            }
                            className="w-full h-10 font-mono border border-slate-300 rounded-xl px-2.5 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Likes défaut</label>
                          <input
                            type="number"
                            min={0}
                            value={pack.defaultLikes}
                            onChange={(e) =>
                              setYtPacks((prev) =>
                                prev.map((p, i) => (i === idx ? { ...p, defaultLikes: Math.max(0, Number(e.target.value || 0)) } : p))
                              )
                            }
                            className="w-full h-10 font-mono border border-slate-300 rounded-xl px-2.5 bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-1">Commentaires</label>
                          <input
                            type="number"
                            min={0}
                            value={pack.defaultComments}
                            onChange={(e) =>
                              setYtPacks((prev) =>
                                prev.map((p, i) =>
                                  i === idx ? { ...p, defaultComments: Math.max(0, Number(e.target.value || 0)) } : p
                                )
                              )
                            }
                            className="w-full h-10 font-mono border border-slate-300 rounded-xl px-2.5 bg-white"
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              className="h-12 w-full rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-bold shadow-xs transition-colors flex items-center justify-center gap-2"
            >
              <CheckCircle className="w-4 h-4" />
              Enregistrer toute la configuration YouTube
            </button>
          </form>
        </div>
      )}

      {/* TAB: REGLAGES SITE, CONTACT, SEO, ANALYTICS, SMTP & OTP + DIRECT WAR ROOM */}
      {(tab === 'site_settings' || tab === 'seo_war_room') && (
        <Suspense fallback={<div className="p-6 text-xs text-slate-500">Chargement des réglages...</div>}>
          <AdminSiteSettingsPanel
            initialSubTab={tab === 'seo_war_room' ? 'war_room' : 'identity'}
            onMessage={setMsg}
            onError={setErr}
          />
        </Suspense>
      )}

      {/* TAB: ECOSYSTEME V2 (REGISTRE CANONIQUE, FEATURE FLAGS, LOW-EGRESS & RMND) */}
      {tab === 'ecosystem_v2' && (
        <Suspense fallback={<div className="p-6 text-xs text-slate-500">Chargement de l&apos;écosystème V2...</div>}>
          <AdminEcosystemV2Panel />
        </Suspense>
      )}
      {tab === 'web_center' && (
        <Suspense fallback={<div className="p-6 text-xs text-slate-500">Chargement du Web Center...</div>}>
          <AdminWebCenterPanel />
        </Suspense>
      )}

      {/* TAB: ROLES & CAPACITES DEFINISSABLES (Financier, Superviseur, Modérateur...) */}
      {tab === 'roles' && (
        <div className="space-y-6 max-w-5xl">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                  <UserCheck className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    Gestion des Rôles & Capacités Définissables
                  </h3>
                  <p className="text-xs text-slate-500">
                    Définissez et personnalisez les autorisations et actions accordées à chaque rôle opérationnel (Financier, Superviseur, Modérateur, Support...).
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={loadRolesCapabilities}
                className="px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Rafraîchir
              </button>
            </div>

            {/* Role Selector Tabs */}
            <div className="flex flex-wrap gap-2 pt-2">
              {Object.entries(rolesCapabilities).map(([roleKey, roleDef]) => {
                const isSelected = selectedRoleForEdit === roleKey;
                const activeCount = Object.values(roleDef.capabilities).filter(Boolean).length;
                return (
                  <button
                    key={roleKey}
                    type="button"
                    onClick={() => setSelectedRoleForEdit(roleKey)}
                    className={`px-3.5 py-2 rounded-2xl text-xs font-bold transition-all flex items-center gap-2 ${
                      isSelected
                        ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-xs'
                        : 'bg-slate-50 dark:bg-slate-800/90 hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700'
                    }`}
                  >
                    <span>{roleDef.label}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.5 rounded-full ${
                        isSelected
                          ? 'bg-emerald-500 dark:bg-slate-950 text-slate-950 dark:text-emerald-300 font-extrabold'
                          : 'bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-200'
                      }`}
                    >
                      {activeCount}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Active Role Capabilities Matrix */}
          {rolesCapabilities[selectedRoleForEdit] && (
            <div className="bg-white border border-slate-200 rounded-3xl p-6 shadow-xs space-y-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-base font-extrabold text-slate-900">
                      {rolesCapabilities[selectedRoleForEdit].label}
                    </h4>
                    <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-slate-100 text-slate-600 font-bold">
                      role: {selectedRoleForEdit}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {rolesCapabilities[selectedRoleForEdit].description}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={savingRole === selectedRoleForEdit}
                  onClick={() => saveRoleCaps(selectedRoleForEdit)}
                  className="px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs transition-colors flex items-center gap-2"
                >
                  <CheckCircle className="w-4 h-4" />
                  {savingRole === selectedRoleForEdit ? 'Enregistrement...' : `Enregistrer les droits pour ${rolesCapabilities[selectedRoleForEdit].label}`}
                </button>
              </div>

              {/* Capabilities Grid */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {[
                  {
                    key: 'view_treasury',
                    label: 'Trésorerie & Bilans comptables',
                    desc: 'Consultation du solde global, réserves de séquestre et entrées/sorties de trésorerie.',
                    group: 'Finances',
                  },
                  {
                    key: 'approve_payouts',
                    label: 'Validation et approbation des retraits',
                    desc: 'Approuver ou rejeter les demandes de virement des éditeurs et agences.',
                    group: 'Finances',
                  },
                  {
                    key: 'manage_payment_methods',
                    label: 'Gestion des modes de paiement annonceurs',
                    desc: 'Ajouter, éditer, activer et configurer les passerelles Mobile Money et cartes.',
                    group: 'Finances',
                  },
                  {
                    key: 'resolve_disputes',
                    label: 'Arbitrage et résolution des litiges',
                    desc: 'Gérer les contestations annonceurs et les déblocages de fonds.',
                    group: 'Finances',
                  },
                  {
                    key: 'moderate_campaigns',
                    label: 'Modération des annonces WhatsApp',
                    desc: 'Valider les visuels, vidéos, liens de redirection et motifs de révision.',
                    group: 'Opérations',
                  },
                  {
                    key: 'inspect_users',
                    label: 'Dossiers utilisateurs 360° & Audit KYC',
                    desc: 'Consulter l’historique complet, les wallets et valider manuellement les KYC.',
                    group: 'Opérations',
                  },
                  {
                    key: 'manage_user_roles',
                    label: 'Attribution des rôles et sanctions',
                    desc: 'Changer le rôle d’un utilisateur, suspendre ou sanctionner un compte.',
                    group: 'Administration',
                  },
                  {
                    key: 'view_telemetry_traffic',
                    label: 'Carte du trafic & Télémétrie en temps réel',
                    desc: 'Surveiller les clics, impressions et événements mondiaux sur la carte interactive.',
                    group: 'Opérations',
                  },
                  {
                    key: 'manage_pricing_matrix',
                    label: 'Matrice multi-critères des prix',
                    desc: 'Configurer les tarifs CPC/CPL par région, ville, tranche d’âge et centre d’intérêt.',
                    group: 'AdTech',
                  },
                  {
                    key: 'verify_influencers',
                    label: 'Certification et audit des influenceurs',
                    desc: 'Auditer les justificatifs d’audience et valider le badge influenceur.',
                    group: 'Influenceurs',
                  },
                  {
                    key: 'system_settings_oauth',
                    label: 'Configuration Système & Clés OAuth Google/Facebook',
                    desc: 'Accès en écriture aux identifiants API et clés serveurs sensibles.',
                    group: 'Administration',
                  },
                ].map((cap) => {
                  const isChecked = Boolean(rolesCapabilities[selectedRoleForEdit]?.capabilities[cap.key]);
                  return (
                    <div
                      key={cap.key}
                      onClick={() => toggleCapability(selectedRoleForEdit, cap.key)}
                      className={`p-4 rounded-2xl border transition-all cursor-pointer flex items-start gap-3 select-none ${
                        isChecked
                          ? 'bg-emerald-50/70 dark:bg-emerald-950/45 border-emerald-300 dark:border-emerald-600/60 shadow-xs'
                          : 'bg-slate-50/60 dark:bg-slate-900/90 border-slate-200 dark:border-slate-700 hover:border-slate-300 dark:hover:border-slate-500'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onClick={(e) => e.stopPropagation()}
                        onChange={() => toggleCapability(selectedRoleForEdit, cap.key)}
                        className="mt-0.5 w-4 h-4 rounded text-emerald-600 accent-emerald-600 focus:ring-emerald-500 cursor-pointer"
                      />
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`text-xs font-bold ${isChecked ? 'text-emerald-950 dark:text-emerald-300' : 'text-slate-800 dark:text-slate-100'}`}>
                            {cap.label}
                          </span>
                          <span className="text-[9px] font-mono px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-300 font-semibold">
                            {cap.group}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-300 leading-snug">{cap.desc}</p>
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-between">
                <span className="text-xs text-slate-500">
                  Modifications appliquées immédiatement dans WhatsAds et synchronisées dans Supabase.
                </span>
                <button
                  type="button"
                  disabled={savingRole === selectedRoleForEdit}
                  onClick={() => saveRoleCaps(selectedRoleForEdit)}
                  className="px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold shadow-xs transition-colors flex items-center gap-2"
                >
                  <CheckCircle className="w-4 h-4" />
                  {savingRole === selectedRoleForEdit ? 'Enregistrement...' : 'Enregistrer les autorisations'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB: APPLICATIONS MOBILES (APK, PLAY STORE, APP STORE) & GENIIS BRIDGE */}
      {tab === 'apps' && (
        <div className="space-y-6">
          <form onSubmit={saveAppLinks} className="bg-white border border-slate-200 rounded-3xl p-6 space-y-5 max-w-4xl">
            <div className="flex items-center gap-3 border-b border-slate-100 pb-4">
              <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                <Smartphone className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-base font-extrabold text-slate-900">
                  Gestion des Applications (APK, Play Store, App Store)
                </h3>
                <p className="text-xs text-slate-500">
                  Ces URLs alimentent automatiquement les boutons de téléchargement sur la page d’accueil et dans les tableaux de bord.
                </p>
              </div>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Lien direct fichier APK Android (.apk)</label>
                <input
                  type="url"
                  value={apkUrl}
                  onChange={(e) => setApkUrl(e.target.value)}
                  placeholder="https://cdn.whatsads.com/downloads/whatsads-android.apk"
                  className="w-full h-11 border border-slate-300 rounded-2xl px-3.5"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Lien Google Play Store</label>
                <input
                  type="url"
                  value={playstoreUrl}
                  onChange={(e) => setPlaystoreUrl(e.target.value)}
                  placeholder="https://play.google.com/store/apps/details?id=com.whatsads.app"
                  className="w-full h-11 border border-slate-300 rounded-2xl px-3.5"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Lien Apple App Store (iOS)</label>
                <input
                  type="url"
                  value={appstoreUrl}
                  onChange={(e) => setAppstoreUrl(e.target.value)}
                  placeholder="https://apps.apple.com/app/whatsads/id0000000000"
                  className="w-full h-11 border border-slate-300 rounded-2xl px-3.5"
                />
              </div>
            </div>

            <button
              type="submit"
              className="h-12 w-full rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-xs"
            >
              Enregistrer & Synchroniser les liens applications
            </button>
          </form>

          <AdminGeniisBridgeCard />
        </div>
      )}

      {/* TAB: ASTUCES & IN-PUSH */}
      {tab === 'tips' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 space-y-4">
            <form onSubmit={handleCreateTip} className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2.5 border-b border-slate-100 pb-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                    <Lightbulb className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {editingTipId ? 'Modifier une Astuce' : 'Nouvelle Astuce & Push In-App'}
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      Prioritaire 24h en épinglé à la création, puis rotation aléatoire.
                    </p>
                  </div>
                </div>
                {editingTipId && (
                  <button
                    type="button"
                    onClick={resetTipForm}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-bold"
                  >
                    <X className="w-3.5 h-3.5" /> Annuler
                  </button>
                )}
              </div>

              <div className="space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Audience cible</label>
                    <select
                      value={tipTargetRole}
                      onChange={(e) => setTipTargetRole(e.target.value as typeof tipTargetRole)}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                    >
                      <option value="publisher">Éditeurs uniquement</option>
                      <option value="all">Tous (Éditeurs, Annonceurs, Agences)</option>
                      <option value="advertiser">Annonceurs uniquement</option>
                      <option value="agency">Agences uniquement</option>
                    </select>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Catégorie</label>
                    <select
                      value={tipCategory}
                      onChange={(e) => setTipCategory(e.target.value as TipCategoryId)}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                    >
                      {TIP_CATEGORIES.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Titre de l’astuce *</label>
                  <input
                    type="text"
                    required
                    value={tipTitle}
                    onChange={(e) => setTipTitle(e.target.value)}
                    placeholder="Ex: Publier aux créneaux 7h30–9h, 12h30–14h et 19h30–22h"
                    className="w-full h-10 border border-slate-300 rounded-xl px-3"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Badge court (optionnel)</label>
                    <input
                      type="text"
                      maxLength={60}
                      value={tipBadgeLabel}
                      onChange={(e) => setTipBadgeLabel(e.target.value)}
                      placeholder="Ex: Règle du 3 pour 1"
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Priorité d’épinglage</label>
                    <select
                      value={tipPinHours}
                      onChange={(e) => setTipPinHours(Number(e.target.value))}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-semibold"
                    >
                      <option value={24}>24 heures (1 journée · Défaut)</option>
                      <option value={48}>48 heures (2 jours)</option>
                      <option value={72}>72 heures (3 jours)</option>
                      <option value={0}>0h (rotation aléatoire directe)</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Format du média</label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'text', label: 'Texte' },
                        { id: 'image', label: 'Image' },
                        { id: 'video', label: 'Vidéo' },
                      ] as const
                    ).map((ct) => (
                      <button
                        key={ct.id}
                        type="button"
                        onClick={() => setTipContentType(ct.id)}
                        className={`h-9 rounded-xl font-bold border ${
                          tipContentType === ct.id
                            ? 'bg-emerald-50 border-emerald-600 text-emerald-900'
                            : 'bg-white border-slate-200 text-slate-700'
                        }`}
                      >
                        {ct.label}
                      </button>
                    ))}
                  </div>
                </div>

                {tipContentType !== 'text' && (
                  <div className="space-y-2">
                    <label className="block font-bold text-slate-700">
                      Média ({tipContentType === 'video' ? 'Vidéo' : 'Image'})
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="text"
                        value={tipMediaUrl}
                        onChange={(e) => setTipMediaUrl(e.target.value)}
                        placeholder="URL ou importer ci-contre..."
                        className="flex-1 min-w-0 h-10 border border-slate-300 rounded-xl px-3"
                      />
                      <label className="inline-flex items-center gap-1.5 px-3 h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer shrink-0">
                        <Upload className="w-3.5 h-3.5" />
                        {uploadingTipMedia ? 'Envoi...' : 'Importer'}
                        <input
                          type="file"
                          accept={tipContentType === 'video' ? 'video/*' : 'image/*'}
                          className="hidden"
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void handleTipFileUpload(f);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Contenu détaillé de l’astuce *</label>
                  <textarea
                    rows={4}
                    required
                    value={tipBodyText}
                    onChange={(e) => setTipBodyText(e.target.value)}
                    placeholder="Rédigez votre conseil pratique étape par étape..."
                    className="w-full border border-slate-300 rounded-xl p-3"
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    Modèle prêt à copier-coller (optionnel)
                  </label>
                  <textarea
                    rows={3}
                    value={tipCopyTemplate}
                    onChange={(e) => setTipCopyTemplate(e.target.value)}
                    placeholder="Ex: Salut la famille, je partage souvent des bons plans sur mon statut WhatsApp..."
                    className="w-full border border-slate-300 rounded-xl p-3 font-sans"
                  />
                </div>

                {editingTipId && (
                  <label className="flex items-center gap-2 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={tipNotifyOnUpdate}
                      onChange={(e) => setTipNotifyOnUpdate(e.target.checked)}
                      className="rounded border-amber-400 text-emerald-600"
                    />
                    <span className="font-semibold">
                      Renvoyer une notification &amp; épingler en priorité sur l’accueil
                    </span>
                  </label>
                )}
              </div>

              <button
                type="submit"
                className="h-11 w-full rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-2"
              >
                {editingTipId ? (
                  <>
                    <CheckCircle className="w-4 h-4" /> Enregistrer les modifications
                  </>
                ) : (
                  <>
                    <Bell className="w-4 h-4" /> Publier l’astuce &amp; Épingler {tipPinHours > 0 ? `${tipPinHours}h` : 'aléatoirement'}
                  </>
                )}
              </button>
            </form>

            {/* Live Pinned Banner Preview */}
            {(tipTitle.trim() || tipBodyText.trim()) && (
              <div className="bg-white border border-slate-200 rounded-3xl p-4 space-y-2.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500">
                  Aperçu en direct de l’épinglage
                </div>
                <div className="bg-gradient-to-r from-emerald-50 via-white to-amber-50 border border-emerald-300 rounded-2xl p-3.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-extrabold uppercase">
                      <Sparkles className="w-3 h-3" />
                      {tipPinHours > 0 ? `Nouveauté · Épinglé ${tipPinHours}h` : 'Épinglé · Aléatoire'}
                    </span>
                    <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold ${getTipCategoryMeta(tipCategory).badgeClass}`}>
                      {getTipCategoryMeta(tipCategory).shortLabel}
                    </span>
                    {tipBadgeLabel.trim() && (
                      <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 text-[10px] font-semibold">
                        {tipBadgeLabel.trim()}
                      </span>
                    )}
                  </div>
                  <div className="text-xs font-bold text-slate-900">{tipTitle || 'Titre de votre astuce'}</div>
                  <p className="text-xs text-slate-600 line-clamp-2">{tipBodyText || 'Contenu de votre astuce...'}</p>
                </div>
              </div>
            )}
          </div>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900">
                Base d’astuces administrable ({filteredTips.length}
                {filteredTips.length !== tips.length ? ` / ${tips.length}` : ''})
              </h3>
              <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2.5 py-1 rounded-xl">
                {tips.filter((t) => isTipPriorityActive(t.pinned_priority_until) && t.active).length} prioritaire(s) 24h ·{' '}
                {tips.filter((t) => t.active).length} active(s)
              </span>
            </div>

            <SmartFilterBar
              query={tipQuery}
              onQueryChange={setTipQuery}
              placeholder="Rechercher par titre, contenu, catégorie, modèle..."
              facets={[
                {
                  id: 'category',
                  label: 'Catégorie',
                  value: tipCategoryFilter,
                  onChange: setTipCategoryFilter,
                  options: [
                    { value: 'ALL', label: 'Toutes catégories' },
                    ...TIP_CATEGORIES.map((c) => ({ value: c.id, label: c.shortLabel })),
                  ],
                },
                {
                  id: 'targetRole',
                  label: 'Cible',
                  value: tipRoleFilter,
                  onChange: setTipRoleFilter,
                  options: [
                    { value: 'ALL', label: 'Toutes cibles' },
                    { value: 'publisher', label: 'Éditeurs' },
                    { value: 'all', label: 'Tous' },
                    { value: 'advertiser', label: 'Annonceurs' },
                    { value: 'agency', label: 'Agences' },
                  ],
                },
                {
                  id: 'status',
                  label: 'Statut',
                  value: tipStatusFilter,
                  onChange: setTipStatusFilter,
                  options: [
                    { value: 'ALL', label: 'Tous statuts' },
                    { value: 'active', label: 'Actives' },
                    { value: 'priority', label: 'Épinglées 24h' },
                    { value: 'inactive', label: 'Désactivées' },
                  ],
                },
                {
                  id: 'contentType',
                  label: 'Format',
                  value: tipTypeFilter,
                  onChange: setTipTypeFilter,
                  options: [
                    { value: 'ALL', label: 'Tous formats' },
                    { value: 'text', label: 'Texte' },
                    { value: 'image', label: 'Image' },
                    { value: 'video', label: 'Vidéo' },
                  ],
                },
              ]}
              totalCount={tips.length}
              filteredCount={filteredTips.length}
              unitLabel="astuce(s)"
              onReset={() => {
                setTipQuery('');
                setTipRoleFilter('ALL');
                setTipTypeFilter('ALL');
                setTipCategoryFilter('ALL');
                setTipStatusFilter('ALL');
              }}
            />

            {filteredTips.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">Aucune astuce correspondante.</p>
            ) : (
              <div className="space-y-3 max-h-[680px] overflow-y-auto pr-1">
                {filteredTips.map((t) => {
                  const catMeta = getTipCategoryMeta(t.category);
                  const isPriority = isTipPriorityActive(t.pinned_priority_until);
                  const rem = isPriority ? formatRemainingPriority(t.pinned_priority_until) : null;
                  const isActive = Boolean(t.active);

                  return (
                    <div
                      key={t.id}
                      className={`border rounded-2xl p-4 space-y-2.5 text-xs ${
                        !isActive
                          ? 'border-slate-200 bg-slate-50/70 opacity-75'
                          : isPriority
                          ? 'border-emerald-300 bg-emerald-50/30'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="space-y-1.5 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {isPriority && isActive && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white font-bold uppercase text-[10px]">
                                <Pin className="w-3 h-3" />
                                Prioritaire {rem ? `(${rem})` : '24h'}
                              </span>
                            )}
                            <span className={`px-2 py-0.5 rounded-md font-bold text-[10px] ${catMeta.badgeClass}`}>
                              {catMeta.shortLabel}
                            </span>
                            <span className="px-2 py-0.5 rounded-md bg-amber-100 text-amber-800 font-bold uppercase text-[10px]">
                              {t.target_role}
                            </span>
                            {t.badge_label && (
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-slate-700 font-semibold text-[10px]">
                                {t.badge_label}
                              </span>
                            )}
                            {!isActive && (
                              <span className="px-2 py-0.5 rounded-md bg-rose-100 text-rose-700 font-bold uppercase text-[10px]">
                                Désactivée
                              </span>
                            )}
                          </div>
                          <div className="font-extrabold text-slate-900 text-sm">{t.title}</div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => handlePinTip24h(t)}
                            className="p-2 text-emerald-700 hover:bg-emerald-50 rounded-xl"
                            title="Épingler en priorité 24h & Notifier"
                          >
                            <Pin className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleTipActive(t)}
                            className={`p-2 rounded-xl ${
                              isActive ? 'text-amber-700 hover:bg-amber-50' : 'text-emerald-700 hover:bg-emerald-50'
                            }`}
                            title={isActive ? 'Désactiver cette astuce' : 'Réactiver cette astuce'}
                          >
                            <Power className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => startEditTip(t)}
                            className="p-2 text-slate-700 hover:bg-slate-100 rounded-xl"
                            title="Modifier cette astuce"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTip(t.id, t.title)}
                            className="p-2 text-rose-600 hover:bg-rose-50 rounded-xl"
                            title="Supprimer l’astuce"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <p className="text-slate-600 whitespace-pre-line leading-relaxed">{t.body_text}</p>

                      {t.copy_template && (
                        <div className="rounded-xl bg-slate-50 border border-slate-200 p-2.5 text-[11px] text-slate-700 whitespace-pre-line">
                          <span className="font-bold text-slate-500 uppercase text-[10px] block mb-1">
                            Modèle copier-coller :
                          </span>
                          {t.copy_template}
                        </div>
                      )}

                      {t.media_url && (
                        <p className="text-[11px] font-mono text-emerald-700 truncate">Média : {t.media_url}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 7: MODÉRATION & BOUCLE DE CONFORMITÉ */}
      {tab === 'moderation' && (
        <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              Modération &amp; Conformité des Annonces ({filteredModerationCampaigns.length})
            </h3>
            <span className="text-xs text-slate-500">
              {data.campaigns.filter((c) => c.moderation_status === 'pending_review').length} en attente de vérification
            </span>
          </div>

          <SmartFilterBar
            query={modQuery}
            onQueryChange={setModQuery}
            placeholder="Filtrer campagnes à modérer (titre, canal, pays, modèle)..."
            facets={[
              {
                id: 'modStatus',
                label: 'Modération',
                value: modStatusFilter,
                onChange: setModStatusFilter,
                options: [
                  { value: 'ALL', label: 'Tous statuts' },
                  { value: 'pending_review', label: 'En attente' },
                  { value: 'needs_revision', label: 'Révision demandée' },
                  { value: 'approved', label: 'Approuvées' },
                  { value: 'rejected', label: 'Rejetées' },
                ],
              },
              {
                id: 'channel',
                label: 'Canal',
                value: modChannelFilter,
                onChange: setModChannelFilter,
                options: [
                  { value: 'ALL', label: 'Tous canaux' },
                  { value: 'whatsapp_status', label: 'Statut WhatsApp' },
                  { value: 'whatsapp_channel', label: 'Chaîne WhatsApp' },
                  { value: 'tiktok', label: 'TikTok' },
                  { value: 'youtube', label: 'YouTube' },
                  { value: 'facebook', label: 'Facebook' },
                  { value: 'instagram', label: 'Instagram' },
                  { value: 'telegram', label: 'Telegram' },
                  { value: 'web_partner', label: 'Sites Web' },
                ],
              },
              {
                id: 'model',
                label: 'Modèle',
                value: modModelFilter,
                onChange: setModModelFilter,
                options: [
                  { value: 'ALL', label: 'Tous modèles' },
                  { value: 'CPC', label: 'CPC' },
                  { value: 'CPL', label: 'CPL' },
                  { value: 'CPA', label: 'CPA' },
                  { value: 'FORFAIT', label: 'FORFAIT' },
                ],
              },
            ]}
            totalCount={data.campaigns.length}
            filteredCount={filteredModerationCampaigns.length}
            unitLabel="campagne(s)"
            onReset={() => {
              setModQuery('');
              setModStatusFilter('ALL');
              setModChannelFilter('ALL');
              setModModelFilter('ALL');
            }}
          />

          {filteredModerationCampaigns.length === 0 ? (
            <p className="text-xs text-slate-500">Aucune campagne correspondante.</p>
          ) : (
            <div className="space-y-4">
              {filteredModerationCampaigns.map((c) => {
                const isExpanded = selectedCampForMod === c.id;
                let parsedReasons: string[] = [];
                try {
                  parsedReasons = JSON.parse(c.moderation_reasons_json || '[]');
                } catch {}

                return (
                  <div
                    key={c.id}
                    className={`border rounded-3xl p-4 md:p-5 transition-all text-xs space-y-3 ${
                      c.moderation_status === 'pending_review'
                        ? 'border-amber-300 bg-amber-50/20'
                        : c.moderation_status === 'needs_revision'
                        ? 'border-blue-300 bg-blue-50/20'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                          <span>{c.title}</span>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              c.moderation_status === 'approved'
                                ? 'bg-emerald-100 text-emerald-800'
                                : c.moderation_status === 'needs_revision'
                                ? 'bg-blue-100 text-blue-800'
                                : c.moderation_status === 'rejected'
                                ? 'bg-rose-100 text-rose-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}
                          >
                            {c.moderation_status.toUpperCase()}
                          </span>
                        </div>
                        <div className="text-slate-500 mt-1 flex flex-wrap gap-2 text-[11px]">
                          <span>Canal : {c.channel_type}</span>
                          <span>•</span>
                          <span>Modèle : {c.billing_model}</span>
                          <span>•</span>
                          <span>Pays : {c.country_code}</span>
                          <span>•</span>
                          <span>Durée : {c.duration_days || 3} j</span>
                          <span>•</span>
                          <span>Vues : {(c.verified_views || c.reported_views || c.estimated_views || 0).toLocaleString('fr-FR')}</span>
                          <span>•</span>
                          <span>Clics : {c.valid_clicks ?? 0}</span>
                          <span>•</span>
                          <span>Budget : {c.budget_total_minor.toLocaleString('fr-FR')} {c.currency}</span>
                        </div>
                        {c.collectiveGoal && (
                          <div className="mt-1.5 inline-flex flex-wrap items-center gap-2 px-2.5 py-1 rounded-xl bg-emerald-50/80 border border-emerald-200 text-[11px] text-emerald-900 font-medium">
                            <span>
                              Confiance Anti-Monopole : <strong>{c.collectiveGoal.activePublishersCount}</strong> éditeur(s) ·{' '}
                              <strong>{c.collectiveGoal.progressPercent}%</strong> objectif
                            </span>
                            {c.collectiveGoal.gracePolicyLabel && (
                              <span className="font-mono text-[10px] text-emerald-800">
                                · {c.collectiveGoal.gracePolicyLabel}
                              </span>
                            )}
                            {c.collectiveGoal.solidarityHoldActive && (
                              <span className="font-mono text-[10px] font-bold text-amber-800 bg-amber-100 px-1.5 py-0.5 rounded">
                                Solidaire actif ({c.collectiveGoal.graceHoursRemaining}h rest.)
                              </span>
                            )}
                          </div>
                        )}
                        {c.channel_type === 'youtube' && (c.youtube_pack || (c.youtube_target_views ?? 0) > 0 || (c.youtube_target_subscribers ?? 0) > 0) && (
                          <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] font-mono text-rose-800 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1">
                            <span className="font-bold">Pack : {c.youtube_pack || 'power_boost'}</span>
                            {(c.youtube_target_views ?? 0) > 0 && <span>· {Number(c.youtube_target_views).toLocaleString('fr-FR')} vues ≥30s</span>}
                            {(c.youtube_target_subscribers ?? 0) > 0 && <span>· {Number(c.youtube_target_subscribers).toLocaleString('fr-FR')} abonnés (30j)</span>}
                            {(c.youtube_target_likes ?? 0) > 0 && <span>· {Number(c.youtube_target_likes).toLocaleString('fr-FR')} likes</span>}
                            {(c.youtube_target_comments ?? 0) > 0 && <span>· {Number(c.youtube_target_comments).toLocaleString('fr-FR')} commentaires</span>}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2 self-start sm:self-auto">
                        <button
                          type="button"
                          onClick={() => {
                            if (isExpanded) {
                              setSelectedCampForMod(null);
                            } else {
                              setSelectedCampForMod(c.id);
                              setModDecision(c.moderation_status === 'approved' ? 'approved' : 'needs_revision');
                              setModNote(c.moderation_note || '');
                              setModReasons(parsedReasons);
                            }
                          }}
                          className="px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold flex items-center gap-1.5"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          {isExpanded ? 'Masquer' : 'Examiner & Décider'}
                        </button>
                      </div>
                    </div>

                    {/* Show existing feedback if present */}
                    {c.moderation_note && !isExpanded && (
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-slate-700 text-xs space-y-1">
                        <span className="font-bold text-slate-900 block">Dernière note de conformité :</span>
                        <p>{c.moderation_note}</p>
                        {parsedReasons.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {parsedReasons.map((r, i) => (
                              <span key={i} className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-semibold">
                                {r}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Interactive Review Box */}
                    {isExpanded && (
                      <div className="pt-3 border-t border-slate-200 space-y-4 animate-in fade-in">
                        <div>
                          <label className="block text-xs font-bold text-slate-800 mb-1.5">
                            Décision de conformité :
                          </label>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <button
                              type="button"
                              onClick={() => setModDecision('approved')}
                              className={`p-3 rounded-2xl text-xs font-bold border transition-all text-left flex items-center gap-2 ${
                                modDecision === 'approved'
                                  ? 'bg-emerald-50 border-emerald-500 text-emerald-900 shadow-sm'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
                              <div>
                                <span className="block font-bold">Approuver</span>
                                <span className="text-[10px] text-slate-500 font-normal">Active immédiatement l'annonce</span>
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => setModDecision('needs_revision')}
                              className={`p-3 rounded-2xl text-xs font-bold border transition-all text-left flex items-center gap-2 ${
                                modDecision === 'needs_revision'
                                  ? 'bg-blue-50 border-blue-500 text-blue-900 shadow-sm'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <RefreshCw className="w-4 h-4 text-blue-600 shrink-0" />
                              <div>
                                <span className="block font-bold">Demander révisions</span>
                                <span className="text-[10px] text-slate-500 font-normal">L'annonceur pourra corriger</span>
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => setModDecision('rejected')}
                              className={`p-3 rounded-2xl text-xs font-bold border transition-all text-left flex items-center gap-2 ${
                                modDecision === 'rejected'
                                  ? 'bg-rose-50 border-rose-500 text-rose-900 shadow-sm'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <XCircle className="w-4 h-4 text-rose-600 shrink-0" />
                              <div>
                                <span className="block font-bold">Rejeter</span>
                                <span className="text-[10px] text-slate-500 font-normal">Refus définitif pour infraction</span>
                              </div>
                            </button>
                          </div>
                        </div>

                        {/* Reason Checkboxes if rejected or needs_revision */}
                        {modDecision !== 'approved' && (
                          <div className="space-y-2 p-3.5 bg-slate-50 rounded-2xl border border-slate-200">
                            <span className="text-xs font-bold text-slate-800 block">
                              Motifs de non-conformité constatés (cocher tout ce qui s'applique) :
                            </span>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                              {[
                                'Qualité visuelle ou résolution média non conforme',
                                'Allégation ou promesse financière irréaliste',
                                'Lien WhatsApp ou page cible non fonctionnelle',
                                'Non-respect de la charte de confiance WhatsAds',
                                'Secteur ou produit interdit dans ce pays',
                                'Prix ou conditions de vente opaques',
                              ].map((reason) => {
                                const checked = modReasons.includes(reason);
                                return (
                                  <label
                                    key={reason}
                                    className="flex items-center gap-2 p-2 rounded-xl bg-white border border-slate-200 cursor-pointer hover:bg-emerald-50/40"
                                  >
                                    <input
                                      type="checkbox"
                                      checked={checked}
                                      onChange={(e) => {
                                        const isNextChecked = e.target.checked;
                                        setModReasons((prev) =>
                                          isNextChecked
                                            ? prev.includes(reason)
                                              ? prev
                                              : [...prev, reason]
                                            : prev.filter((r) => r !== reason)
                                        );
                                      }}
                                      className="rounded text-emerald-600 focus:ring-emerald-500"
                                    />
                                    <span className="text-slate-800 text-[11px]">{reason}</span>
                                  </label>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div>
                          <label className="block text-xs font-bold text-slate-800 mb-1">
                            Instructions précises transmises à l'annonceur / agence :
                          </label>
                          <textarea
                            rows={3}
                            value={modNote}
                            onChange={(e) => setModNote(e.target.value)}
                            placeholder="Expliquez clairement ce que l'annonceur doit modifier pour être certifié..."
                            className="w-full text-xs border border-slate-300 rounded-2xl p-3 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />
                        </div>

                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setSelectedCampForMod(null)}
                            className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
                          >
                            Annuler
                          </button>
                          <button
                            type="button"
                            onClick={() => moderateCampaign(c.id, modDecision, modNote, modReasons)}
                            className="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-sm"
                          >
                            Enregistrer & Notifier l'annonceur
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB PUBLISHER TIERS & INFLUENCER TECHNICAL VERIFICATION */}
      {tab === 'publisher_tiers' && (
        <div className="space-y-6">
          {/* Section 1: Tier Multipliers & Universal / Specific Criteria */}
          <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                <Crown className="w-4 h-4 text-emerald-600" />
                Barèmes Tarifaires (%) &amp; Critères Universels / Spécifiques par Statut
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Définissez les pourcentages appliqués aux tarifs de base pour chaque catégorie d’éditeur ainsi que les
                règles techniques affichées dans l’espace éditeur.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {(['standard', 'creator', 'influencer'] as const).map((tierKey) => {
                const draft = tierDrafts[tierKey];
                if (!draft) return null;
                return (
                  <div
                    key={tierKey}
                    className="border border-slate-200 rounded-2xl p-4 bg-slate-50/70 space-y-3 text-xs flex flex-col justify-between"
                  >
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <PublisherTierBadge tier={tierKey} label={draft.label} pricePercent={draft.pricePercent} />
                        <span className="font-mono text-[11px] font-bold text-slate-500">clé : {tierKey}</span>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div className="col-span-2">
                          <label className="block font-bold text-slate-700 mb-1">Libellé du statut</label>
                          <input
                            type="text"
                            value={draft.label}
                            onChange={(e) =>
                              setTierDrafts((prev) => ({
                                ...prev,
                                [tierKey]: { ...prev[tierKey], label: e.target.value },
                              }))
                            }
                            className="w-full h-9 border border-slate-300 rounded-xl px-2.5 bg-white font-semibold"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Tarif (%)</label>
                          <input
                            type="number"
                            min={10}
                            max={1000}
                            value={draft.pricePercent}
                            onChange={(e) =>
                              setTierDrafts((prev) => ({
                                ...prev,
                                [tierKey]: { ...prev[tierKey], pricePercent: Number(e.target.value) },
                              }))
                            }
                            className="w-full h-9 border border-slate-300 rounded-xl px-2.5 bg-white font-mono font-bold text-emerald-700"
                          />
                        </div>
                        <div>
                          <label className="block font-bold text-slate-700 mb-1">Commission (bps)</label>
                          <input
                            type="number"
                            min={0}
                            max={5000}
                            value={draft.commissionBps}
                            onChange={(e) =>
                              setTierDrafts((prev) => ({
                                ...prev,
                                [tierKey]: { ...prev[tierKey], commissionBps: Number(e.target.value) },
                              }))
                            }
                            className="w-full h-9 border border-slate-300 rounded-xl px-2.5 bg-white font-mono"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">Audience min.</label>
                          <input
                            type="number"
                            min={0}
                            value={draft.minAudienceSize}
                            onChange={(e) =>
                              setTierDrafts((prev) => ({
                                ...prev,
                                [tierKey]: { ...prev[tierKey], minAudienceSize: Number(e.target.value) },
                              }))
                            }
                            className="w-full h-8 border border-slate-300 rounded-lg px-2 bg-white font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">Clics calibrage min.</label>
                          <input
                            type="number"
                            min={0}
                            value={draft.minCalibrationClicks}
                            onChange={(e) =>
                              setTierDrafts((prev) => ({
                                ...prev,
                                [tierKey]: { ...prev[tierKey], minCalibrationClicks: Number(e.target.value) },
                              }))
                            }
                            className="w-full h-8 border border-slate-300 rounded-lg px-2 bg-white font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">Trust score min.</label>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            value={draft.minTrustScore}
                            onChange={(e) =>
                              setTierDrafts((prev) => ({
                                ...prev,
                                [tierKey]: { ...prev[tierKey], minTrustScore: Number(e.target.value) },
                              }))
                            }
                            className="w-full h-8 border border-slate-300 rounded-lg px-2 bg-white font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-600 mb-0.5">Canaux min.</label>
                          <input
                            type="number"
                            min={0}
                            value={draft.minActiveChannels}
                            onChange={(e) =>
                              setTierDrafts((prev) => ({
                                ...prev,
                                [tierKey]: { ...prev[tierKey], minActiveChannels: Number(e.target.value) },
                              }))
                            }
                            className="w-full h-8 border border-slate-300 rounded-lg px-2 bg-white font-mono"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Conditions Universelles (1 règle par ligne)
                        </label>
                        <textarea
                          rows={3}
                          value={draft.universalRulesText}
                          onChange={(e) =>
                            setTierDrafts((prev) => ({
                              ...prev,
                              [tierKey]: { ...prev[tierKey], universalRulesText: e.target.value },
                            }))
                          }
                          className="w-full border border-slate-300 rounded-xl p-2 bg-white text-[11px]"
                        />
                      </div>

                      <div>
                        <label className="block font-bold text-slate-700 mb-1">
                          Critères Spécifiques (1 règle par ligne)
                        </label>
                        <textarea
                          rows={3}
                          value={draft.specificRulesText}
                          onChange={(e) =>
                            setTierDrafts((prev) => ({
                              ...prev,
                              [tierKey]: { ...prev[tierKey], specificRulesText: e.target.value },
                            }))
                          }
                          className="w-full border border-slate-300 rounded-xl p-2 bg-white text-[11px]"
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => saveTierConfig(tierKey)}
                      className="w-full h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold"
                    >
                      Enregistrer {draft.label}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Section 2: Influencer Technical Verification Queue */}
          <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  Vérification Technique &amp; Demandes « Je suis Influenceur » ({infApplications.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Auditez les comptes éditeurs, comparez leurs métriques aux critères requis et validez ou rétrogradez
                  leur statut tarifaire.
                </p>
              </div>
            </div>

            {(() => {
              const filteredApps = infApplications.filter((a) => {
                if (infStatusFilter !== 'ALL' && a.influencerStatus !== infStatusFilter) return false;
                return matchesSmartQuery(
                  infQuery,
                  a.publicName,
                  a.fullName,
                  a.email,
                  a.countryCode,
                  a.city,
                  a.publisherTierLabel,
                  a.influencerStatus,
                  a.requestedTier,
                  ...(a.evidence?.socialLinks || []).map((l) => `${l.platform} ${l.handle} ${l.url}`)
                );
              });

              return (
                <div className="space-y-4">
                  <SmartFilterBar
                    query={infQuery}
                    onQueryChange={setInfQuery}
                    placeholder="Rechercher un éditeur, réseau social, email, pays..."
                    facets={[
                      {
                        id: 'infStatus',
                        label: 'Statut audit',
                        value: infStatusFilter,
                        onChange: setInfStatusFilter,
                        options: [
                          { value: 'ALL', label: 'Tous dossiers' },
                          { value: 'pending_review', label: 'En attente audit' },
                          { value: 'approved', label: 'Validés' },
                          { value: 'rejected', label: 'Rejetés' },
                          { value: 'none', label: 'Standard (aucune demande)' },
                        ],
                      },
                    ]}
                    totalCount={infApplications.length}
                    filteredCount={filteredApps.length}
                    unitLabel="éditeur(s)"
                    onReset={
                      infQuery || infStatusFilter !== 'ALL'
                        ? () => {
                            setInfQuery('');
                            setInfStatusFilter('ALL');
                          }
                        : undefined
                    }
                  />

                  {filteredApps.length === 0 ? (
                    <div className="p-8 text-center text-xs text-slate-500 border border-slate-200 rounded-2xl">
                      Aucun dossier éditeur trouvé pour ce filtre.
                    </div>
                  ) : (
                    <div className="space-y-3">
                      {filteredApps.map((app) => (
                        <div
                          key={app.publisherId}
                          className="border border-slate-200 rounded-2xl p-4 space-y-3 bg-white text-xs"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="flex items-center gap-3 min-w-0">
                              {app.avatarUrl ? (
                                <img
                                  src={app.avatarUrl}
                                  alt={app.publicName}
                                  className="w-11 h-11 rounded-2xl object-cover border border-slate-200 shrink-0"
                                />
                              ) : (
                                <div className="w-11 h-11 rounded-2xl bg-slate-900 text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                                  {getInitials(app.publicName)}
                                </div>
                              )}
                              <div className="min-w-0">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="font-extrabold text-slate-900 text-sm">{app.publicName}</span>
                                  <PublisherTierBadge
                                    tier={app.publisherTier}
                                    label={app.publisherTierLabel}
                                    pricePercent={app.tierPricePercent}
                                  />
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase ${
                                      app.influencerStatus === 'pending_review'
                                        ? 'bg-amber-100 text-amber-900'
                                        : app.influencerStatus === 'approved'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : app.influencerStatus === 'rejected'
                                        ? 'bg-rose-100 text-rose-800'
                                        : 'bg-slate-100 text-slate-600'
                                    }`}
                                  >
                                    {app.influencerStatus === 'pending_review'
                                      ? `Demande : ${app.requestedTier || 'influencer'}`
                                      : app.influencerStatus}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-500 mt-0.5">
                                  {app.fullName} · {app.email} · {app.countryCode}
                                  {app.city ? ` (${app.city})` : ''} · Trust {app.trustScore}/100
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => setSelectedUserId(app.userId)}
                              className="px-3 py-1.5 rounded-xl border border-slate-300 hover:bg-slate-50 font-bold text-slate-700 inline-flex items-center gap-1"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              Dossier 360°
                            </button>
                          </div>

                          {/* Automated Eligibility Checks */}
                          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                            {app.eligibility.checks.map((chk) => (
                              <div
                                key={chk.key}
                                className={`p-2 rounded-xl border ${
                                  chk.passed ? 'bg-emerald-50/60 border-emerald-200' : 'bg-amber-50/60 border-amber-200'
                                }`}
                              >
                                <div className="flex items-center gap-1 font-semibold text-slate-700 truncate">
                                  {chk.passed ? (
                                    <CheckCircle className="w-3 h-3 text-emerald-600 shrink-0" />
                                  ) : (
                                    <AlertCircle className="w-3 h-3 text-amber-600 shrink-0" />
                                  )}
                                  <span className="truncate">{chk.label}</span>
                                </div>
                                <div className="font-mono font-bold text-slate-900 mt-0.5">
                                  {String(chk.actual)} / {String(chk.required)}
                                </div>
                              </div>
                            ))}
                          </div>

                          {/* Submitted Social Evidence */}
                          {app.evidence && (
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-bold text-slate-800">Réseaux &amp; Preuves soumis :</span>
                                {app.evidence.proofUrl && (
                                  <a
                                    href={app.evidence.proofUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-emerald-700 font-bold hover:underline"
                                  >
                                    Voir justificatif / capture <ExternalLink className="w-3 h-3" />
                                  </a>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {(app.evidence.socialLinks || []).map((lnk, idx) => (
                                  <span
                                    key={idx}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[11px]"
                                  >
                                    <strong>{lnk.platform}</strong>
                                    <span>{lnk.handle || lnk.url}</span>
                                    <span className="font-mono text-emerald-700 font-bold">
                                      ({Number(lnk.followers || 0).toLocaleString('fr-FR')})
                                    </span>
                                  </span>
                                ))}
                              </div>
                              {app.evidence.audienceNote && (
                                <p className="text-[11px] text-slate-600">{app.evidence.audienceNote}</p>
                              )}
                            </div>
                          )}

                          {/* Technical Decision Controls */}
                          <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
                            <input
                              type="text"
                              value={infNotes[app.publisherId] ?? app.reviewNote ?? ''}
                              onChange={(e) =>
                                setInfNotes((prev) => ({ ...prev, [app.publisherId]: e.target.value }))
                              }
                              placeholder="Note d’audit technique (transmise à l’éditeur)..."
                              className="flex-1 h-9 border border-slate-300 rounded-xl px-3 bg-white"
                            />
                            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => decideInfluencerApplication(app, 'approved', 'influencer')}
                                className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold"
                              >
                                Valider Influenceur
                              </button>
                              <button
                                type="button"
                                onClick={() => decideInfluencerApplication(app, 'approved', 'creator')}
                                className="px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-white font-bold"
                              >
                                Valider Créateur
                              </button>
                              <button
                                type="button"
                                onClick={() => decideInfluencerApplication(app, 'rejected')}
                                className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 hover:bg-rose-100 text-rose-700 font-bold"
                              >
                                Rejeter
                              </button>
                              {app.publisherTier !== 'standard' && (
                                <button
                                  type="button"
                                  onClick={() => decideInfluencerApplication(app, 'downgrade_standard')}
                                  className="px-3 py-2 rounded-xl border border-slate-300 hover:bg-slate-50 text-slate-700 font-bold"
                                >
                                  Rétrograder 100%
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* TAB: WORTH CONTROL ROOM */}
      {tab === 'worth_control_room' && <WorthControlRoomPanel onMessage={setMsg} onError={setErr} />}

      {/* TAB: WHATSADS COMMUNITY */}
      {tab === 'community' && <AdminCommunityPanel onMessage={setMsg} onError={setErr} />}

      {/* TAB: COMPLIANCE & SANCTIONS */}
      {tab === 'compliance' && (
        <Suspense fallback={<div className="p-6 text-xs text-slate-500">Chargement conformité &amp; sanctions...</div>}>
          <AdminSanctionsPanel onMessage={setMsg} onError={setErr} />
        </Suspense>
      )}

      {/* TAB: LEGAL FORENSICS & INCIDENT DOSSIERS */}
      {tab === 'legal_forensics' && (
        <Suspense fallback={<div className="p-6 text-xs text-slate-500">Chargement du dossier juridique...</div>}>
          <AdminLegalForensicsPanel onMessage={setMsg} onError={setErr} />
        </Suspense>
      )}

      {/* TAB: AI PRODUCT STUDIO CONFIGURATION */}
      {tab === 'ai_studio' && (
        <Suspense fallback={<div className="p-6 text-xs text-slate-500">Chargement du Studio Créa...</div>}>
          <AdminAiStudioPanel onMessage={setMsg} onError={setErr} />
        </Suspense>
      )}

      {/* TAB 7: DATABASE & SYNC */}
      {tab === 'database' && dbInventory && (
        <div className="space-y-6">
          <div className="bg-white border border-slate-200 rounded-3xl p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                <Database className="w-4 h-4 text-emerald-600" />
                Inventaire de la base de données ({dbInventory.totalTables} tables · {dbInventory.totalRows} enregistrements)
              </div>
              <p className="text-xs text-slate-500">
                Synchronisation des agrégats, portefeuilles, et réplication directe vers PostgreSQL / Supabase lorsque DATABASE_URL est configuré.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={purgeTestArtifacts}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold rounded-2xl"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Purger résidus de tests (garder 4 comptes démo)
              </button>
              {data.users.some((u) => u.email.endsWith('@whatsads.test')) && (
                <button
                  type="button"
                  onClick={purgeTestAccounts}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 border border-rose-300 bg-rose-50 hover:bg-rose-100 text-rose-800 text-xs font-bold rounded-2xl"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Supprimer les 4 comptes démo
                </button>
              )}
              <button
                type="button"
                onClick={downloadPostgresSchema}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 border border-slate-300 hover:bg-slate-50 text-slate-800 text-xs font-bold rounded-2xl"
              >
                <Download className="w-3.5 h-3.5" />
                Schéma SQL Supabase
              </button>
              <button
                type="button"
                onClick={triggerDatabaseSync}
                disabled={syncingDb}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold rounded-2xl shadow-xs"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingDb ? 'animate-spin' : ''}`} />
                Synchroniser toutes les données
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
            {[
              {
                label: 'PostgreSQL / Supabase',
                ok: dbInventory.integrations.databaseUrlConfigured && !dbInventory.integrations.databaseCircuitOpen,
                statusText: !dbInventory.integrations.databaseUrlConfigured
                  ? 'En attente'
                  : dbInventory.integrations.databaseQuotaWarning
                    ? 'Quota disque plein'
                    : dbInventory.integrations.databaseCircuitOpen
                      ? 'En pause (cache local)'
                      : 'Connecté',
              },
              { label: 'Supabase URL', ok: dbInventory.integrations.supabaseUrlConfigured, statusText: dbInventory.integrations.supabaseUrlConfigured ? 'Connecté' : 'En attente' },
              { label: 'Supabase Service Role', ok: dbInventory.integrations.supabaseServiceRoleConfigured, statusText: dbInventory.integrations.supabaseServiceRoleConfigured ? 'Connecté' : 'En attente' },
              {
                label: 'Backblaze B2 Médias',
                ok: Boolean(dbInventory.integrations.backblazeConfigured && dbInventory.integrations.backblazeEnabled !== false),
                statusText: dbInventory.integrations.backblazeConfigured
                  ? dbInventory.integrations.backblazeEnabled === false
                    ? 'Désactivé'
                    : dbInventory.integrations.activeStorageProvider === 'backblaze_b2'
                      ? 'Actif (Principal)'
                      : 'Prêt (Standby)'
                  : 'En attente clés',
              },
              {
                label: 'Cloudflare R2 Médias',
                ok: Boolean(dbInventory.integrations.cloudflareConfigured && dbInventory.integrations.cloudflareEnabled),
                statusText: dbInventory.integrations.cloudflareConfigured
                  ? dbInventory.integrations.cloudflareEnabled
                    ? dbInventory.integrations.activeStorageProvider === 'cloudflare_r2'
                      ? 'Actif (Principal)'
                      : 'Activé (Standby)'
                    : 'Désactivé'
                  : 'En attente clés',
              },
              { label: 'Google OAuth', ok: dbInventory.integrations.googleOAuthConfigured, statusText: dbInventory.integrations.googleOAuthConfigured ? 'Connecté' : 'En attente' },
              { label: 'Facebook OAuth', ok: dbInventory.integrations.facebookOAuthConfigured, statusText: dbInventory.integrations.facebookOAuthConfigured ? 'Connecté' : 'En attente' },
              { label: 'TikTok OAuth', ok: Boolean(dbInventory.integrations.tiktokOAuthConfigured), statusText: dbInventory.integrations.tiktokOAuthConfigured ? 'Connecté' : 'En attente' },
              { label: 'Instagram Graph', ok: Boolean(dbInventory.integrations.instagramOAuthConfigured), statusText: dbInventory.integrations.instagramOAuthConfigured ? 'Connecté' : 'En attente' },
              { label: 'Telegram Bot', ok: Boolean(dbInventory.integrations.telegramBotConfigured), statusText: dbInventory.integrations.telegramBotConfigured ? 'Connecté' : 'En attente' },
              { label: 'YouTube Data API v3', ok: Boolean(dbInventory.integrations.youtubeApiConfigured), statusText: dbInventory.integrations.youtubeApiConfigured ? 'Connecté' : 'En attente' },
              { label: 'YouTube OAuth', ok: Boolean(dbInventory.integrations.youtubeOAuthConfigured), statusText: dbInventory.integrations.youtubeOAuthConfigured ? 'Connecté' : 'En attente' },
            ].map((item) => (
              <div key={item.label} className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-1">
                <div className="text-[11px] text-slate-500">{item.label}</div>
                <div className={`font-semibold ${item.ok ? 'text-emerald-700' : 'text-amber-700'}`}>
                  {item.statusText}
                </div>
              </div>
            ))}
          </div>

          <div
            className={`rounded-2xl border p-4 text-xs leading-relaxed ${
              !dbInventory.integrations.databaseUrlConfigured
                ? 'bg-amber-50 border-amber-200 text-amber-900'
                : dbInventory.integrations.databaseCircuitOpen || dbInventory.integrations.databaseQuotaWarning
                  ? 'bg-rose-50 border-rose-200 text-rose-900'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
            }`}
          >
            {!dbInventory.integrations.databaseUrlConfigured ? (
              <span>
                <strong>Stockage local temporaire actif :</strong> la variable <code className="font-mono">DATABASE_URL</code> n’est pas encore renseignée dans les secrets AI Studio. Les données restent enregistrées sur le disque du serveur en cours, mais sont réinitialisées lorsque AI Studio reconstruit ou recycle le conteneur. Renseignez une URL PostgreSQL / Supabase dans <strong>Settings → Secrets</strong> pour conserver 100 % des opérations définitivement.
              </span>
            ) : dbInventory.integrations.databaseQuotaWarning || dbInventory.integrations.databaseCircuitOpen ? (
              <span>
                <strong>
                  {dbInventory.integrations.databaseQuotaWarning
                    ? 'Synchronisation Supabase suspendue (quota disque atteint) :'
                    : 'Synchronisation Supabase temporairement en pause :'}
                </strong>{' '}
                l’application fonctionne sur le cache local SQLite pour éviter toute coupure.{' '}
                {dbInventory.integrations.databaseLastError
                  ? `Détail : ${dbInventory.integrations.databaseLastError}`
                  : 'Vérifiez que votre projet Supabase dispose encore d’espace disque et que le mot de passe DATABASE_URL est valide.'}
              </span>
            ) : (
              <span>
                <strong>Persistance permanente active (PostgreSQL / Supabase) :</strong> chaque création de campagne, dépôt, clic ou paiement est synchronisé automatiquement vers votre base externe et restauré automatiquement au démarrage si le conteneur redémarre à vide.
              </span>
            )}
          </div>

          {storageOverview && (
            <div className="bg-white border border-slate-200 rounded-3xl p-5 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 pb-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900">
                    <HardDrive className="w-4 h-4 text-emerald-600" />
                    Stockage Médias Dual (Backblaze B2 ↔ Cloudflare R2) & Compactage Supabase 500 Mo
                  </div>
                  <p className="text-xs text-slate-500 max-w-3xl">
                    Zéro Base64 stocké dans Supabase PostgreSQL : les médias, rendus IA Studio et documents lourds partent vers Backblaze B2 (10 Go gratuits, 6,95 $/To) ou Cloudflare R2, avec bascule ou transfert complet à la demande.
                  </p>
                </div>
                <span className="px-3 py-1.5 rounded-xl bg-slate-100 text-slate-800 text-xs font-bold">
                  Upload actif :{' '}
                  {storageOverview.effectiveUploadProvider === 'backblaze_b2'
                    ? 'Backblaze B2'
                    : storageOverview.effectiveUploadProvider === 'cloudflare_r2'
                      ? 'Cloudflare R2'
                      : 'Cache disque local (hors DB)'}
                </span>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
                <div className="lg:col-span-6 space-y-4">
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                    <div className="font-bold text-slate-900">1. Fournisseur Principal & Activation Individuelle</div>
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        disabled={savingStorageConfig}
                        onClick={() => void updateStorageConfig({ activeProvider: 'backblaze_b2', b2Enabled: true })}
                        className={`p-3 rounded-2xl border text-left transition ${
                          storageOverview.settings.activeProvider === 'backblaze_b2'
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="font-bold flex items-center justify-between">
                          <span>Backblaze B2</span>
                          {storageOverview.settings.activeProvider === 'backblaze_b2' && (
                            <span className="text-[10px] font-bold text-emerald-700">Principal</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">
                          {storageOverview.backblaze.configured
                            ? `Bucket: ${storageOverview.backblaze.bucketName}`
                            : 'Clés B2_* à renseigner'}
                        </div>
                      </button>

                      <button
                        type="button"
                        disabled={savingStorageConfig}
                        onClick={() => void updateStorageConfig({ activeProvider: 'cloudflare_r2', r2Enabled: true })}
                        className={`p-3 rounded-2xl border text-left transition ${
                          storageOverview.settings.activeProvider === 'cloudflare_r2'
                            ? 'border-emerald-500 bg-emerald-50 text-emerald-950'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <div className="font-bold flex items-center justify-between">
                          <span>Cloudflare R2</span>
                          {storageOverview.settings.activeProvider === 'cloudflare_r2' && (
                            <span className="text-[10px] font-bold text-emerald-700">Principal</span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-1">
                          {storageOverview.cloudflare.configured
                            ? `Bucket: ${storageOverview.cloudflare.bucketName}`
                            : 'Clés R2 à renseigner'}
                        </div>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        disabled={savingStorageConfig}
                        onClick={() => void updateStorageConfig({ b2Enabled: !storageOverview.settings.b2Enabled })}
                        className={`flex items-center justify-between px-3 py-2 rounded-xl border font-semibold ${
                          storageOverview.settings.b2Enabled
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <span>Backblaze B2</span>
                        <span>{storageOverview.settings.b2Enabled ? 'Activé' : 'Désactivé'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={savingStorageConfig}
                        onClick={() => void updateStorageConfig({ r2Enabled: !storageOverview.settings.r2Enabled })}
                        className={`flex items-center justify-between px-3 py-2 rounded-xl border font-semibold ${
                          storageOverview.settings.r2Enabled
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <span>Cloudflare R2</span>
                        <span>{storageOverview.settings.r2Enabled ? 'Activé' : 'Désactivé'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={savingStorageConfig}
                        onClick={() =>
                          void updateStorageConfig({ autoFailoverEnabled: !storageOverview.settings.autoFailoverEnabled })
                        }
                        className={`flex items-center justify-between px-3 py-2 rounded-xl border font-semibold ${
                          storageOverview.settings.autoFailoverEnabled
                            ? 'border-sky-200 bg-sky-50 text-sky-800'
                            : 'border-slate-200 bg-white text-slate-600'
                        }`}
                      >
                        <span>Failover Auto</span>
                        <span>{storageOverview.settings.autoFailoverEnabled ? 'ON' : 'OFF'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={savingStorageConfig}
                        onClick={() =>
                          void updateStorageConfig({ zeroBase64InSupabase: !storageOverview.settings.zeroBase64InSupabase })
                        }
                        className={`flex items-center justify-between px-3 py-2 rounded-xl border font-semibold ${
                          storageOverview.settings.zeroBase64InSupabase
                            ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                            : 'border-amber-200 bg-amber-50 text-amber-800'
                        }`}
                      >
                        <span>Zéro Base64 PG</span>
                        <span>{storageOverview.settings.zeroBase64InSupabase ? 'Strict' : 'Relâché'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={savingStorageConfig}
                        onClick={() =>
                          void updateStorageConfig({ bucketPrivateMode: !storageOverview.settings.bucketPrivateMode })
                        }
                        className={`col-span-2 flex items-center justify-between px-3 py-2 rounded-xl border font-semibold ${
                          storageOverview.settings.bucketPrivateMode
                            ? 'border-emerald-300 bg-emerald-50 text-emerald-900'
                            : 'border-amber-200 bg-amber-50 text-amber-900'
                        }`}
                      >
                        <span>Bucket Privé (SigV4 + Séparation Public/Privé)</span>
                        <span>
                          {storageOverview.settings.bucketPrivateMode
                            ? `Activé (${storageOverview.stats.mediaAssetsPublicCount} publics / ${storageOverview.stats.mediaAssetsPrivateCount} privés)`
                            : 'Bucket Public'}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="bg-sky-50 border border-sky-200 rounded-2xl p-3.5 text-[11px] text-sky-900 leading-relaxed space-y-1.5">
                    <div>
                      <strong>Bucket Privé Backblaze B2 ↔ Public visible sans exposition :</strong> le bucket reste <strong>100 % privé</strong>. Les médias destinés au public (vitrines, bannières Web Ads, créas publiées, avatars) passent par <code className="font-mono">/api/v1/media/public/:id</code> (cache ETag 1 an + Cloudflare CDN), tandis que les captures de preuves et documents (<code className="font-mono">proofs/</code>, <code className="font-mono">docs/</code>, <code className="font-mono">private/</code>) exigent une session authentifiée autorisée.
                    </div>
                    <div className="text-sky-800">
                      Lorsque vous connecterez votre propre domaine sur Cloudflare Free, ajoutez simplement une règle de cache sur <code className="font-mono">/api/v1/media/public/*</code> pour absorber le trafic CDN mondial sans jamais ouvrir le bucket B2 en public.
                    </div>
                  </div>
                </div>

                <div className="lg:col-span-6 space-y-4">
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                    <div className="font-bold text-slate-900">2. Migration des Objets & Audit Poids Base de Données</div>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                        <div className="text-[10px] text-slate-500">Backblaze B2</div>
                        <div className="font-extrabold text-slate-900 text-sm">
                          {storageOverview.stats.mediaAssetsBackblaze}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {(storageOverview.stats.mediaAssetsBytesBackblaze / (1024 * 1024)).toFixed(2)} Mo
                        </div>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                        <div className="text-[10px] text-slate-500">Cloudflare R2</div>
                        <div className="font-extrabold text-slate-900 text-sm">
                          {storageOverview.stats.mediaAssetsCloudflare}
                        </div>
                        <div className="text-[10px] text-slate-500">
                          {(storageOverview.stats.mediaAssetsBytesCloudflare / (1024 * 1024)).toFixed(2)} Mo
                        </div>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                        <div className="text-[10px] text-slate-500">Cache Local</div>
                        <div className="font-extrabold text-slate-900 text-sm">
                          {storageOverview.stats.mediaAssetsLocalEphemeral}
                        </div>
                        <div className="text-[10px] text-slate-500">Hors DB</div>
                      </div>
                      <div className="bg-white border border-slate-200 rounded-xl p-2.5">
                        <div className="text-[10px] text-slate-500">Blobs Base64/QR</div>
                        <div
                          className={`font-extrabold text-sm ${
                            storageOverview.stats.mediaAssetsWithBase64 +
                              storageOverview.stats.studioAssetsWithBlobs +
                              storageOverview.stats.studioAudioWithBlobs +
                              storageOverview.stats.trackingLinksWithQrBlob >
                            0
                              ? 'text-rose-600'
                              : 'text-emerald-600'
                          }`}
                        >
                          {storageOverview.stats.mediaAssetsWithBase64 +
                            storageOverview.stats.studioAssetsWithBlobs +
                            storageOverview.stats.studioAudioWithBlobs +
                            storageOverview.stats.trackingLinksWithQrBlob}
                        </div>
                        <div className="text-[10px] text-slate-500">À purger</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-700 pt-1">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={migrateSwitchActive}
                          onChange={(e) => setMigrateSwitchActive(e.target.checked)}
                          className="rounded border-slate-300 text-emerald-600"
                        />
                        Basculer le principal une fois terminé
                      </label>
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={migrateDeleteSource}
                          onChange={(e) => setMigrateDeleteSource(e.target.checked)}
                          className="rounded border-slate-300 text-rose-600"
                        />
                        Supprimer la source après transfert
                      </label>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={
                          migratingStorage ||
                          !storageOverview.backblaze.configured ||
                          !storageOverview.cloudflare.configured
                        }
                        onClick={() => runStorageMigration('backblaze_b2', 'cloudflare_r2')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white font-bold text-xs"
                      >
                        <ArrowRightLeft className={`w-3.5 h-3.5 ${migratingStorage ? 'animate-spin' : ''}`} />
                        Transférer Backblaze B2 → Cloudflare R2
                      </button>

                      <button
                        type="button"
                        disabled={
                          migratingStorage ||
                          !storageOverview.backblaze.configured ||
                          !storageOverview.cloudflare.configured
                        }
                        onClick={() => runStorageMigration('cloudflare_r2', 'backblaze_b2')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-300 hover:bg-white disabled:opacity-45 text-slate-800 font-bold text-xs"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" />
                        Cloudflare R2 → Backblaze B2
                      </button>
                    </div>
                  </div>

                  <div className="bg-rose-50/70 border border-rose-200 rounded-2xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-bold text-rose-950">3. Libérer le Disque Supabase (500 Mo) — Purge & VACUUM FULL</div>
                        <div className="text-[11px] text-rose-800">
                          Efface Base64 historiques, QR enregistrés, sessions expirées et compacte physiquement Postgres.
                        </div>
                      </div>
                      <select
                        value={trimColdLogsDays}
                        onChange={(e) => setTrimColdLogsDays(e.target.value)}
                        className="px-2.5 py-1.5 rounded-xl border border-rose-200 bg-white text-xs font-semibold text-slate-800"
                      >
                        <option value="0">Conserver tous les logs analytiques</option>
                        <option value="90">Purger logs analytiques &gt; 90 j</option>
                        <option value="30">Purger logs analytiques &gt; 30 j</option>
                      </select>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <button
                        type="button"
                        disabled={purgingBloat}
                        onClick={runPurgeSupabaseBloat}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white font-bold text-xs"
                      >
                        <Trash2 className={`w-3.5 h-3.5 ${purgingBloat ? 'animate-pulse' : ''}`} />
                        {purgingBloat ? 'Compactage en cours...' : 'Purger Base64 & Compacter Supabase'}
                      </button>

                      {lastBloatReport && (
                        <div className="text-[11px] font-semibold text-rose-950">
                          {lastBloatReport.pgConnected && lastBloatReport.pgBeforeBytes !== null && lastBloatReport.pgAfterBytes !== null
                            ? `Supabase : ${(lastBloatReport.pgBeforeBytes / (1024 * 1024)).toFixed(2)} Mo → ${(lastBloatReport.pgAfterBytes / (1024 * 1024)).toFixed(2)} Mo (${lastBloatReport.vacuumedTables.length} tables compactées)`
                            : `SQLite local : ${lastBloatReport.sqliteScrubbedRows} ligne(s) nettoyée(s)`}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          <SmartFilterBar
            query={dbQuery}
            onQueryChange={setDbQuery}
            placeholder="Rechercher une table Enterprise ou un journal de synchronisation..."
            totalCount={dbInventory.tables.length}
            filteredCount={filteredDbTables.length}
            unitLabel="table(s)"
            onReset={() => setDbQuery('')}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <div className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-5 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900">
                Tables Enterprise &amp; Compteurs ({filteredDbTables.length})
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-96 overflow-y-auto text-xs">
                {filteredDbTables.map((t) => (
                  <div key={t.name} className="flex items-center justify-between border border-slate-200 rounded-xl px-3.5 py-2.5">
                    <span className="font-mono text-slate-800 truncate">{t.name}</span>
                    <span className="font-mono font-bold tabular-nums text-emerald-700">{t.rowCount}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="lg:col-span-5 bg-white border border-slate-200 rounded-3xl p-5 space-y-3">
              <h3 className="text-sm font-extrabold text-slate-900">Historique des synchronisations</h3>
              {filteredDbSyncRuns.length === 0 ? (
                <p className="text-xs text-slate-500">Aucune synchronisation enregistrée.</p>
              ) : (
                <div className="space-y-2.5 max-h-96 overflow-y-auto text-xs">
                  {filteredDbSyncRuns.map((run) => (
                    <div key={run.id} className="border border-slate-200 rounded-2xl p-3.5 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-slate-900">{run.sync_type}</span>
                        <span className={`font-mono text-[11px] font-bold ${run.status === 'completed' ? 'text-emerald-700' : 'text-rose-700'}`}>
                          {run.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 font-mono">
                        {run.target_engine} · {run.tables_synced} tables · {run.records_synced} lignes
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB: ADVISOR & HUMAN RELAY SUPERVISION */}
      {tab === 'advisor_supervision' && (
        <AdminAdvisorSupervisionPanel />
      )}

      {/* TAB: GUIDE ADMIN & ÉQUIPE */}
      {tab === 'guide_admin' && (
        <RoleGuidePanel
          role="admin"
          onNavigateTab={(target) => {
            if (target === 'control_room') {
              setTab('worth_control_room');
              onNavigateSection?.('worth_control_room');
            }
          }}
        />
      )}

      {/* Interactive Multi-Criteria Pricing Rule Modal */}
      {selectedRuleForModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-2xl rounded-3xl p-6 shadow-2xl space-y-5 animate-in fade-in">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                  <Tag className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-slate-900">
                    {isEditingRuleInModal ? 'Modifier le Barème Multi-Critères' : 'Barème Tarifaire WhatsAds'}
                  </h3>
                  <div className="text-xs text-slate-500 font-mono">
                    ID: {selectedRuleForModal.id} · Mis à jour : {formatDateTime(selectedRuleForModal.updated_at)}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRuleForModal(null)}
                className="w-8 h-8 rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!isEditingRuleInModal ? (
              <div className="space-y-4 text-xs">
                {/* Details view */}
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 bg-slate-50 border border-slate-200 rounded-2xl p-4">
                  <div>
                    <span className="text-slate-400 font-medium">Pays & Devise</span>
                    <div className="font-bold text-slate-900 text-sm font-mono mt-0.5">
                      {selectedRuleForModal.country_code} ({selectedRuleForModal.currency})
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400 font-medium">Région / Ville</span>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {selectedRuleForModal.region || 'Toutes'} {selectedRuleForModal.city ? `· ${selectedRuleForModal.city}` : ''}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400 font-medium">Canal & Modèle</span>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {selectedRuleForModal.channel_type} ({selectedRuleForModal.billing_model})
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400 font-medium">Ciblage Âge & Sexe</span>
                    <div className="font-bold text-slate-900 mt-0.5">
                      Âge: {selectedRuleForModal.age_bracket || 'ALL'} · Genre: {selectedRuleForModal.gender || 'ALL'}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400 font-medium">Centre d'Intérêt</span>
                    <div className="font-bold text-slate-900 mt-0.5">
                      {selectedRuleForModal.interest || 'ALL'}
                    </div>
                  </div>
                  <div>
                    <span className="text-slate-400 font-medium">Statut d'activation</span>
                    <div className="mt-0.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        selectedRuleForModal.active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-600'
                      }`}>
                        {selectedRuleForModal.active ? 'ACTIF' : 'INACTIF'}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 bg-white border border-slate-200 rounded-2xl p-4 font-mono">
                  <div>
                    <span className="text-[11px] text-slate-400">Taux Min</span>
                    <div className="font-bold text-slate-800 text-sm">{selectedRuleForModal.min_rate_minor} {selectedRuleForModal.currency}</div>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-400">Taux Recommandé</span>
                    <div className="font-extrabold text-emerald-700 text-sm">{selectedRuleForModal.recommended_rate_minor} {selectedRuleForModal.currency}</div>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-400">Taux Max Plafond</span>
                    <div className="font-bold text-slate-800 text-sm">{selectedRuleForModal.max_rate_minor} {selectedRuleForModal.currency}</div>
                  </div>
                  <div>
                    <span className="text-[11px] text-slate-400">Taxe Locale (TVA)</span>
                    <div className="font-bold text-slate-800 text-sm">{selectedRuleForModal.tax_rate_percent}%</div>
                  </div>
                </div>

                {selectedRuleForModal.is_agency_rate && (
                  <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-3.5 flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                        <Building2 className="w-4 h-4 text-indigo-600" />
                        Tarif Spécial Agence Partenaire Actif
                      </span>
                      <p className="text-[11px] text-indigo-700 mt-0.5">
                        Ce tarif s'applique exclusivement aux agences partenaires enregistrées.
                      </p>
                    </div>
                    <div className="font-mono font-extrabold text-indigo-950 text-base">
                      {selectedRuleForModal.agency_price_minor || selectedRuleForModal.recommended_rate_minor} {selectedRuleForModal.currency}
                    </div>
                  </div>
                )}

                {/* Action buttons */}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100">
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleTogglePricingActive(selectedRuleForModal)}
                      className="px-3.5 py-2 border border-slate-300 hover:bg-slate-50 font-bold rounded-xl text-slate-700"
                    >
                      {selectedRuleForModal.active ? '⚡ Désactiver' : '⚡ Activer'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicatePricingRule(selectedRuleForModal)}
                      className="px-3.5 py-2 border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 font-bold rounded-xl text-indigo-800 flex items-center gap-1.5"
                    >
                      <Copy className="w-3.5 h-3.5" /> Dupliquer
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleDeletePricingRule(selectedRuleForModal.id);
                        setSelectedRuleForModal(null);
                      }}
                      className="px-3.5 py-2 border border-rose-200 bg-rose-50 hover:bg-rose-100 font-bold rounded-xl text-rose-800 flex items-center gap-1.5"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Supprimer
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingRuleInModal(true)}
                      className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-xl flex items-center gap-1.5 shadow-xs"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Modifier les paramètres
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              /* Edit form view */
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Pays</label>
                    <input
                      type="text"
                      maxLength={2}
                      value={modalEditValues.country_code}
                      onChange={(e) => {
                        const cc = e.target.value.toUpperCase();
                        setModalEditValues({
                          ...modalEditValues,
                          country_code: cc,
                          currency: cc === 'FR' ? 'EUR' : cc === 'CA' ? 'CAD' : cc === 'CM' ? 'XAF' : 'XOF',
                        });
                      }}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Devise</label>
                    <input
                      type="text"
                      value={modalEditValues.currency}
                      onChange={(e) => setModalEditValues({ ...modalEditValues, currency: e.target.value.toUpperCase() })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Canal</label>
                    <select
                      value={modalEditValues.channel_type}
                      onChange={(e) => setModalEditValues({ ...modalEditValues, channel_type: e.target.value })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white"
                    >
                      <option value="whatsapp_status">Statut WhatsApp (24h)</option>
                      <option value="whatsapp_story">Story WhatsApp</option>
                      <option value="whatsapp_channel">Chaîne WhatsApp</option>
                      <option value="whatsapp_group">Groupe de Diffusion</option>
                      <option value="tiktok">TikTok Ads (Vidéos &amp; Bio)</option>
                      <option value="youtube">YouTube (Vidéos, Shorts &amp; Chaînes)</option>
                      <option value="facebook">Facebook Ads</option>
                      <option value="instagram">Instagram Ads</option>
                      <option value="telegram">Telegram Ads</option>
                      <option value="web_partner">Sites Partenaires</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Modèle</label>
                    <select
                      value={modalEditValues.billing_model}
                      onChange={(e) => setModalEditValues({ ...modalEditValues, billing_model: e.target.value })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white font-mono"
                    >
                      <option value="cpc">CPC</option>
                      <option value="cpv">CPV</option>
                      <option value="cpl">CPL</option>
                      <option value="cpa">CPA</option>
                      <option value="forfait">FORFAIT</option>
                      <option value="cpm">CPM</option>
                      <option value="hybride">HYBRIDE</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Région</label>
                    <input
                      type="text"
                      value={modalEditValues.region}
                      onChange={(e) => setModalEditValues({ ...modalEditValues, region: e.target.value })}
                      placeholder="Toutes si vide"
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Ville</label>
                    <input
                      type="text"
                      value={modalEditValues.city}
                      onChange={(e) => setModalEditValues({ ...modalEditValues, city: e.target.value })}
                      placeholder="Toutes si vide"
                      className="w-full h-10 border border-slate-300 rounded-xl px-3"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Tranche d'Âge</label>
                    <select
                      value={modalEditValues.age_bracket}
                      onChange={(e) => setModalEditValues({ ...modalEditValues, age_bracket: e.target.value })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white"
                    >
                      <option value="ALL">Tous âges</option>
                      <option value="18-24">18-24 ans</option>
                      <option value="25-34">25-34 ans</option>
                      <option value="35-44">35-44 ans</option>
                      <option value="45-54">45-54 ans</option>
                      <option value="55+">55 ans et plus</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Genre</label>
                    <select
                      value={modalEditValues.gender}
                      onChange={(e) => setModalEditValues({ ...modalEditValues, gender: e.target.value })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white"
                    >
                      <option value="ALL">Tous genres</option>
                      <option value="M">Hommes (M)</option>
                      <option value="F">Femmes (F)</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Taux Min</label>
                    <input
                      type="number"
                      value={modalEditValues.min_rate_minor}
                      onChange={(e) => setModalEditValues({ ...modalEditValues, min_rate_minor: Number(e.target.value) })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Taux Recommandé</label>
                    <input
                      type="number"
                      value={modalEditValues.recommended_rate_minor}
                      onChange={(e) => setModalEditValues({ ...modalEditValues, recommended_rate_minor: Number(e.target.value) })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono font-bold text-emerald-700"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Taux Max</label>
                    <input
                      type="number"
                      value={modalEditValues.max_rate_minor}
                      onChange={(e) => setModalEditValues({ ...modalEditValues, max_rate_minor: Number(e.target.value) })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">TVA (%)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={modalEditValues.tax_rate_percent}
                      onChange={(e) => setModalEditValues({ ...modalEditValues, tax_rate_percent: Number(e.target.value) })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                  <div>
                    <label className="block text-slate-700 font-bold mb-1">Centre d'Intérêt</label>
                    <select
                      value={modalEditValues.interest}
                      onChange={(e) => setModalEditValues({ ...modalEditValues, interest: e.target.value })}
                      className="w-full h-10 border border-slate-300 rounded-xl px-3 bg-white"
                    >
                      <option value="ALL">Tous les centres d'intérêt</option>
                      <option value="ecommerce">Commerce & Ventes en ligne</option>
                      <option value="mode_beaute">Mode, Beauté & Cosmétiques</option>
                      <option value="tech_digital">High-Tech, Mobile & Digital</option>
                      <option value="agro_alim">Agroalimentaire & Restauration</option>
                      <option value="education_emploi">Éducation, Formation & Emploi</option>
                      <option value="services_pro">Services Pro, Finance & B2B</option>
                      <option value="immobilier">Immobilier & Habitat</option>
                      <option value="divertissement">Loisirs, Événements & Musique</option>
                    </select>
                  </div>
                  <div className="bg-indigo-50 border border-indigo-200 rounded-2xl p-3 space-y-2">
                    <label className="flex items-center gap-2 cursor-pointer font-bold text-indigo-950">
                      <input
                        type="checkbox"
                        checked={modalEditValues.is_agency_rate}
                        onChange={(e) => setModalEditValues({ ...modalEditValues, is_agency_rate: e.target.checked })}
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 w-4 h-4"
                      />
                      <span>Option Tarif Agence Partenaire</span>
                    </label>
                    {modalEditValues.is_agency_rate && (
                      <div>
                        <label className="block text-[11px] text-indigo-800 font-semibold mb-1">Prix Spécifique Agence :</label>
                        <input
                          type="number"
                          value={modalEditValues.agency_price_minor}
                          onChange={(e) => setModalEditValues({ ...modalEditValues, agency_price_minor: Number(e.target.value) })}
                          className="w-full h-9 border border-indigo-200 rounded-xl px-3 font-mono font-bold bg-white"
                        />
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => setIsEditingRuleInModal(false)}
                    className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    Annuler
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveModalEdit}
                    className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-xs"
                  >
                    Enregistrer les modifications
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 360° Deep User Inspector Drawer / Modal */}
      {selectedUserId && (
        <UserInspectorModal
          userId={selectedUserId}
          onClose={() => setSelectedUserId(null)}
          onActionComplete={loadAdmin}
        />
      )}

      <ConfirmModal
        {...confirmModal}
        onClose={() => setConfirmModal((c) => ({ ...c, isOpen: false }))}
      />
    </div>
  );
}
