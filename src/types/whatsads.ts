import type { ExpressCheckoutConfig } from '../../shared/expressCheckout.ts';

export type UserRole =
  | 'advertiser'
  | 'publisher'
  | 'agency'
  | 'super_admin'
  | 'ops_admin'
  | 'finance_admin'
  | 'financier'
  | 'superviseur'
  | 'moderator'
  | 'support'
  | 'analyst'
  | 'compliance_officer';

export type CampaignMode = 'express' | 'advanced';
export type BillingModel = 'CPC' | 'CPL' | 'CPA' | 'CPD' | 'FORFAIT' | 'CPM' | 'CPV' | 'HYBRIDE';
export type CampaignObjective =
  | 'visibility'
  | 'traffic'
  | 'leads'
  | 'sales'
  | 'app_install'
  | 'engagement'
  | 'local_awareness'
  | 'event_promo'
  | 'appointment'
  | 'booking'
  | 'acquisition';

export type AdFormat =
  | 'image'
  | 'video'
  | 'audio'
  | 'text'
  | 'text_image'
  | 'text_video'
  | 'banner'
  | 'story_status'
  | 'social_post'
  | 'sponsored_link'
  | 'qr_code';

export type ChannelType =
  | 'whatsapp_status'
  | 'whatsapp_channel'
  | 'facebook'
  | 'instagram'
  | 'telegram'
  | 'tiktok'
  | 'youtube'
  | 'web_partner';

export type DataSourceLabel =
  | 'DECLARED_BY_PUBLISHER'
  | 'VERIFIED_INTEGRATION'
  | 'MEASURED_BY_WHATSADS'
  | 'ESTIMATED_BY_MODEL'
  | 'IMPORTED_AUTHORIZED';

export type TargetingOperator = 'AND' | 'OR' | 'NOT';

export interface TargetingCondition {
  id: string;
  field:
    | 'country'
    | 'contact_prefix'
    | 'region'
    | 'city'
    | 'district'
    | 'age_bracket'
    | 'gender'
    | 'language'
    | 'profession_family'
    | 'education_level'
    | 'interest'
    | 'channel'
    | 'format';
  operator: 'in' | 'not_in' | 'equals';
  values: string[];
}

export interface TargetingGroup {
  id: string;
  logic: TargetingOperator;
  conditions: TargetingCondition[];
  groups?: TargetingGroup[];
}

export type YouTubeActionType = 'views_30s' | 'subscribe' | 'like' | 'comment' | 'watch_and_sub';

export type YouTubePackId = 'views_only' | 'views_likes' | 'subscribers_30d' | 'full_growth' | 'custom';

export interface YouTubePackConfig {
  id: YouTubePackId;
  label: string;
  badge: string;
  description: string;
  defaultActionType: YouTubeActionType;
  defaultViews: number;
  defaultSubscribers: number;
  defaultLikes: number;
  defaultComments: number;
}

export interface YouTubePricingBreakdown {
  packId: YouTubePackId;
  packLabel: string;
  currency: string;
  pricePer1000ViewsMinor: number;
  subscriberPriceMinor: number;
  likePriceMinor: number;
  commentPriceMinor: number;
  targetViews: number;
  targetSubscribers: number;
  targetLikes: number;
  targetComments: number;
  viewsCostMinor: number;
  subscribersCostMinor: number;
  likesCostMinor: number;
  commentsCostMinor: number;
  totalBudgetMinor: number;
  effectiveUnitPriceMinor: number;
}

export interface YouTubeAdminPricingConfig {
  baseCurrency: string;
  pricePer1000ViewsMinor: number;
  subscriberPriceMinor: number;
  likePriceMinor: number;
  commentPriceMinor: number;
  defaultViewQuantities: number[];
  defaultSubQuantities: number[];
  defaultLikeQuantities: number[];
  defaultCommentQuantities: number[];
  packs: YouTubePackConfig[];
}

export interface YouTubeProtectionRulesConfig {
  minWatchSeconds: number;
  retentionDays: number;
  unsubscribePenaltyPts: number;
  autoVerifyApi: boolean;
}

export interface ChannelStatusSummary {
  campaignsLaunchPaused: boolean;
  feexpayPaused: boolean;
  payoutsPaused: boolean;
  pausedChannels: Record<ChannelType, boolean>;
}

export interface CreativeData {
  headline: string;
  bodyText: string;
  description: string;
  ctaText: string;
  destinationUrl: string;
  brandName: string;
  logoUrl: string;
  mediaUrl: string;
  mediaType: 'image' | 'video' | 'audio' | 'none';
  mediaPublicId?: string;
  mediaWidth?: number;
  mediaHeight?: number;
  mediaSizeBytes?: number;
  mediaDurationSec?: number;
  format: AdFormat;
  language: string;
  languages?: string[];
  youtubeVideoUrl?: string;
  youtubeActionType?: YouTubeActionType;
  youtubePack?: YouTubePackId;
  youtubePackLabel?: string;
  youtubeTargetViews?: number;
  youtubeTargetSubscribers?: number;
  youtubeTargetLikes?: number;
  youtubeTargetComments?: number;
  youtubePricingBreakdown?: YouTubePricingBreakdown;
  tiktokBriefMode?: 'ready_video' | 'creator_ugc';
  tiktokUgcFormat?: 'face_cam' | 'product_demo' | 'green_screen' | 'street_interview';
  tiktokUgcDurationSec?: number;
  tiktokUgcLanguage?: string;
  tiktokUgcConditions?: string;
  tiktokUgcRequirePreApproval?: boolean;
  tiktokUgcSourceAssets?: Array<{ url: string; label?: string }>;
  tiktokWhatsappBridge?: boolean;
  tiktokEnableCommentCode?: boolean;
  audioUrl?: string;
  audioTitle?: string;
  audioAssetId?: string;
  compiledVideoUrl?: string;
  studioAssetIds?: string[];
  studioTextBaked?: boolean;
  expressCheckout?: ExpressCheckoutConfig;
}

export interface AiStudioCampaignContext {
  draftId: string;
  mode: CampaignMode;
  step: number;
  objective: CampaignObjective;
  channelType: ChannelType;
  brandName?: string;
  headline?: string;
  bodyText?: string;
  description?: string;
  ctaText?: string;
  destinationUrl?: string;
  language?: string;
  currency?: string;
  countryCode?: string;
}

export interface AiStudioCampaignReturnPayload {
  nonce: number;
  mediaUrl: string;
  mediaType: 'image' | 'video' | 'audio';
  aspectRatio?: '9:16' | '1:1' | '16:9';
  width?: number | null;
  height?: number | null;
  sizeBytes?: number;
  durationSec?: number | null;
  audioUrl?: string;
  audioTitle?: string;
  audioAssetId?: string;
  compiledVideoUrl?: string;
  studioAssetIds?: string[];
  suggestedHeadline?: string;
  suggestedCtaText?: string;
  suggestedBrandName?: string;
  suggestedDestinationUrl?: string;
  studioTextBaked?: boolean;
}

export interface ForecastScenario {
  label: 'Prudent' | 'Central' | 'Optimiste';
  potentialReach: number;
  measurableImpressions: number | null;
  estimatedClicks: number;
  estimatedLeads: number;
  estimatedConversions: number;
  estimatedCostPerResultMinor: number;
  estimatedSpendMinor: number;
  estimatedAttributableRevenueMinor: number;
  estimatedRoas: number;
}

export interface ForecastResult {
  id: string;
  generatedAt: string;
  modelVersion: string;
  comparableCampaignsCount: number;
  dataPeriodLabel: string;
  insufficientData: boolean;
  confidenceLevel: 'low' | 'medium' | 'high';
  recommendedTestBudgetMinor: number | null;
  assumptions: string[];
  limits: string[];
  currency: string;
  scenarios: [ForecastScenario, ForecastScenario, ForecastScenario];
}

export interface WalletBalances {
  currency: string;
  availableMinor: number;
  reservedMinor: number;
  spentMinor: number;
  disputedMinor: number;
  pendingMinor: number;
  lockedDisputeMinor: number;
  paidMinor: number;
}

export interface LedgerIntegrityReport {
  balanced: boolean;
  totalDebitsMinor: number;
  totalCreditsMinor: number;
  transactionCount: number;
  checkedAt: string;
}

export type PayoutMethodType = 'mobile_money' | 'bank_transfer' | 'card' | 'crypto_wallet' | 'cash_pickup';

export interface PayoutPreference {
  methodType: PayoutMethodType | string;
  provider: string;
  account: string;
  accountName: string;
  updatedAt?: string | null;
}

export interface AdvertiserPaymentMethod {
  id: string;
  code: string;
  name: string;
  provider_type: string;
  gateway_provider: string;
  supported_countries: string[];
  supported_currencies: string[];
  account_details?: string | null;
  instructions?: string | null;
  fee_percent: number;
  min_amount_minor: number;
  max_amount_minor: number;
  sort_order: number;
  active: boolean;
  created_at?: string;
  updated_at?: string;
}

export type PublisherTierKey = 'standard' | 'creator' | 'influencer';
export type InfluencerStatus = 'none' | 'pending_review' | 'approved' | 'rejected';

export interface PublisherTierConfig {
  tierKey: PublisherTierKey;
  label: string;
  pricePercent: number;
  commissionBps: number;
  minAudienceSize: number;
  minCalibrationClicks: number;
  minTrustScore: number;
  minActiveChannels: number;
  minAccountAgeDays: number;
  universalRules: string[];
  specificRules: string[];
  requiresTechnicalReview: boolean;
  description: string;
  active: boolean;
  updatedAt?: string;
}

export interface InfluencerSocialLink {
  platform: string;
  url: string;
  handle: string;
  followers: number;
}

export interface InfluencerEvidence {
  socialLinks: InfluencerSocialLink[];
  proofUrl?: string;
  audienceNote?: string;
  acceptedTechnicalAudit?: boolean;
  submittedAt?: string;
}

export interface PublisherEligibilityCheckItem {
  key: string;
  label: string;
  actual: string | number | boolean;
  required: string | number | boolean;
  passed: boolean;
}

export interface PublisherEligibilityResult {
  tierKey: PublisherTierKey;
  label: string;
  eligibleForReview: boolean;
  checks: PublisherEligibilityCheckItem[];
}

export interface MarketplacePublisherChannel {
  channel_type: string;
  handle_or_name: string;
  declared_reach: number;
  verified_reach: number | null;
  reach_source: string;
}

export interface MarketplacePublisher {
  id: string;
  publicName: string;
  avatarUrl: string | null;
  bio: string | null;
  countryCode: string;
  region: string | null;
  city: string | null;
  district: string | null;
  languages: string[];
  categories: string[];
  interests: string[];
  ageBrackets: string[];
  educationLevels: string[];
  professions: string[];
  acceptedFormats: string[];
  availabilitySlotsPerDay: number;
  availabilityHours: string | null;
  declaredAudienceSize: number;
  calibrationClicks: number;
  audienceSource: string;
  baseRateCpcMinor: number;
  baseRateCplMinor: number;
  baseRateCpaMinor: number;
  baseRateForfaitMinor: number;
  effectiveRateCpcMinor: number;
  effectiveRateCplMinor: number;
  effectiveRateCpaMinor: number;
  effectiveRateForfaitMinor: number;
  currency: string;
  verificationStatus: string;
  isPremium: boolean;
  trustScore: number;
  publisherTier: PublisherTierKey;
  publisherTierLabel: string;
  tierPricePercent: number;
  influencerStatus: InfluencerStatus;
  certifiedDistrictBadges?: Array<{
    badgeLabel: string;
    district: string;
    city: string;
    countryCode: string;
    sharePct: number;
    interactionsCount: number;
    certifiedAt: string;
  }>;
  channels: MarketplacePublisherChannel[];
  hasVerifiedWebsite?: boolean;
  websitesCount?: number;
  webCategories?: string[];
  webDirectDealAvailable?: boolean;
  webMonthlyViewsEst?: number;
  verifiedWebsiteDomains?: string[];
}

export type WorthProofLevel = 'P1' | 'P2' | 'P3' | 'P4';
export type WorthDecisionCode = 'A' | 'B' | 'C' | 'D' | 'E';
export type WorthCaptureType = 'NATIVE_VIDEO' | 'SCREENSHOT_PRIMARY' | 'MANUAL_OBSERVED';
export type WorthCaseStatus = 'open' | 'investigating' | 'resolved_valid' | 'resolved_rejected' | 'false_positive' | 'appealed';

export interface WorthCampaignProfile {
  id: string;
  campaignId: string;
  proofMode: 'WHATSADS_P3_ESCROW' | 'WHATSADS_HYBRID' | 'WORTH_P3_ESCROW' | 'WORTH_HYBRID' | 'STANDARD_P4';
  requiredProofLevel: WorthProofLevel;
  schedulePreset: 'standard_6h_18h_24h' | 'express_2h_12h_24h' | 'high_assurance';
  maxBillableViewsCap: number | null;
  minAuthenticityScore: number;
  status: string;
  createdAt: string;
}

export interface WorthProofSummaryPublic {
  id: string;
  campaignId: string;
  reservationId: string | null;
  sessionCode: string;
  captureType: WorthCaptureType;
  proofLevel: WorthProofLevel;
  decisionCode: WorthDecisionCode;
  decisionLabel: string;
  observedViewsCount: number;
  validatedBillableViews: number;
  verifiedInteractionsCount: number;
  publicReason: string;
  appealStatus: string | null;
  submittedAt: string;
}

export interface WorthControlRoomOverview {
  totalProofs: number;
  proofsLast24h: number;
  acceptanceRatePercent: number;
  openCasesCount: number;
  heldAmountMinor: number;
  settledViewsCount: number;
  tamperAlertsCount?: number;
  totalExternalApiCostUsd: number;
  localEngineCoveragePercent: number;
  activePolicyVersion: string;
  decisionBreakdown: Record<WorthDecisionCode, number>;
}

export interface VerificationBadgeCriterion {
  key: string;
  label: string;
  passed: boolean;
  actual: string | number;
  required: string | number;
  detail: string;
}

export interface VerificationBadgeProgress {
  publisherId: string;
  currentStatus: string;
  verificationSource: string;
  autoVerifiedAt: string | null;
  eligible: boolean;
  shouldRevoke: boolean;
  progressPercent: number;
  passedCriteria: number;
  totalCriteria: number;
  criteria: VerificationBadgeCriterion[];
}


