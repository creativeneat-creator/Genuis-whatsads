import { createHash, randomBytes, randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import dns from 'node:dns/promises';
import net from 'node:net';
import { getDb, withTransaction } from '../../db/client.ts';
import {
  deleteRemotePostgresRow,
  queueIncrementalPostgresRow,
  schedulePostgresRowSync,
  schedulePostgresTablesSync,
} from '../../db/sync.service.ts';
import {
  getRollupTotals,
  getSeoSnapshotsByAssetIds,
  incrementDailyRollup,
  isTrackableExternalWebUrl,
  normalizeAssetUrl,
  registerOrUpdateCanonicalAsset,
  type CanonicalAssetSeoSnapshot,
} from '../asset-registry/assetRegistry.service.ts';
import { getAdminSiteSettings } from '../site/siteConfig.service.ts';
import { resolveCountryGeo } from './geoCentroids.ts';
import { extractRequestTelemetry } from '../tracking/telemetry.service.ts';
import { evaluateAdvancedAntiVpnSignals } from '../security/geoRisk.service.ts';
import {
  computeEvidenceSha256,
  maskIpForLegalAudit,
  recordForensicIncident,
} from '../security/forensicDossier.service.ts';
import { applyPublisherSanction } from '../compliance/compliance.service.ts';
import { sendNotification } from '../notifications/notifications.service.ts';
import { releaseCampaignUnusedEscrow, reserveCampaignBudget, settleBillableWebAdEvent } from '../finance/ledger.service.ts';
import { convertCurrencyMinor, getCurrencyPricingPolicy } from '../finance/currencyPricing.service.ts';
import { ensureUserWallet } from '../identity/auth.service.ts';
import { recordBusinessFallbackImpression } from '../local-commerce/localCommerce.service.ts';

export class WebAdsInsufficientWalletError extends Error {
  code = 'INSUFFICIENT_WALLET_BALANCE' as const;
  requiredAmountMinor: number;
  availableMinor: number;
  currency: string;

  constructor(params: { requiredAmountMinor: number; availableMinor: number; currency: string }) {
    super(
      `Solde insuffisant pour lancer la campagne Web (actuel : ${params.availableMinor} ${params.currency}, requis : ${params.requiredAmountMinor} ${params.currency}). Veuillez approvisionner votre portefeuille.`
    );
    this.name = 'WebAdsInsufficientWalletError';
    this.requiredAmountMinor = params.requiredAmountMinor;
    this.availableMinor = params.availableMinor;
    this.currency = params.currency;
  }
}

function getWebCampaignSpentTodayMinor(db: ReturnType<typeof getDb>, campaignId: string): number {
  const todayUtcStart = `${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`;
  const row = db
    .prepare(
      "SELECT COALESCE(SUM(cost_minor), 0) AS spent FROM web_ad_events WHERE web_campaign_id = ? AND is_billable = 1 AND created_at >= ?"
    )
    .get(campaignId, todayUtcStart) as { spent?: number } | undefined;
  return Math.max(0, Number(row?.spent || 0));
}
import {
  applyKAnonymityJitter,
  findDistrictInAtlas,
  formatDistrictCertificationBadge,
  resolveCityAtlas,
} from '../../../src/lib/geoMatrixCatalog.ts';
import {
  DEFAULT_ALLOWED_MEDIA_TYPES,
  DEFAULT_BLOCKED_AD_CATEGORIES,
  SENSITIVE_KEYWORD_PATTERNS,
  type AdSensitivityLevel,
  type AudioAutoplayPolicy,
  type CategoryFilterMode,
  type FallbackBehavior,
  type SiteAgeRating,
  type WebAdMediaType,
} from '../../../shared/webAdsTaxonomy.ts';

export type WebAdFormat = 'banner' | 'native' | 'in_feed' | 'local_offer' | 'video' | 'interstitial';
export type WebBillingModel = 'CPM' | 'vCPM' | 'CPC' | 'CPA' | 'CPL' | 'CPV' | 'CPD' | 'FORFAIT';
export type WebDealType = 'open' | 'direct_deal' | 'sponsorship';

export interface WebAdsGlobalPolicy {
  allowAdult18Globally: boolean;
  allowGamblingGlobally: boolean;
  globallyBlockedCategories: string[];
  requireModerationCategories: string[];
  autoDetectSensitiveKeywords: boolean;
  defaultStandardShareBps: number;
  defaultCertifiedShareBps: number;
  defaultPremiumShareBps: number;
  autoBotWarningThreshold: number;
  autoBotFreezeThreshold: number;
  autoBotSuspendThreshold: number;
  updatedAt: string;
}

export interface WebsiteRecord {
  id: string;
  publisherUserId: string;
  canonicalAssetId: string | null;
  domain: string;
  siteName: string;
  category: string;
  subCategories: string[];
  countryCode: string;
  language: string;
  languages: string[];
  audienceCountries: string[];
  monthlyVisitorsTier: string;
  ageRating: SiteAgeRating;
  allowedMediaTypes: WebAdMediaType[];
  categoryFilterMode: CategoryFilterMode;
  allowedAdCategories: string[];
  blockedAdCategories: string[];
  blockedDomains: string[];
  blockedKeywords: string[];
  maxAdsPerPage: number;
  audioAutoplayPolicy: AudioAutoplayPolicy;
  fallbackBehavior: FallbackBehavior;
  allowCompetingAds: boolean;
  adminCategoryLocked: boolean;
  verificationToken: string;
  verificationMethod: 'dns' | 'html_meta' | 'file' | 'manual';
  verificationStatus: 'pending' | 'verified' | 'rejected';
  verifiedAt: string | null;
  lastCheckNote: string | null;
  qualityScore: number;
  revenueShareBps: number;
  calibrationToken: string | null;
  calibrationClicks: number;
  calibratedAt: string | null;
  botStrikeCount: number;
  lastBotSanctionAt: string | null;
  sanctionStatus: 'none' | 'warned' | 'payout_frozen' | 'suspended' | 'banned';
  status: 'active' | 'paused' | 'suspended';
  canonicalSiteId?: string | null;
  seoSyncStatus?: string | null;
  lastSyncedAt?: string | null;
  seoSnapshot?: CanonicalAssetSeoSnapshot | null;
  createdAt: string;
  updatedAt: string;
}

export interface WebPlacementRecord {
  id: string;
  websiteId: string;
  publisherUserId: string;
  placementKey: string;
  name: string;
  format: WebAdFormat;
  width: number;
  height: number;
  isResponsive: boolean;
  allowedDevices: 'all' | 'mobile' | 'desktop';
  acceptedMediaTypes: WebAdMediaType[];
  blockedAdCategories: string[];
  frequencyCapPerUserDay: number;
  refreshIntervalSec: number;
  themeMode: 'auto' | 'light' | 'dark';
  autoplayPolicy: 'inherit' | AudioAutoplayPolicy;
  dealType: WebDealType;
  floorCpmMinor: number;
  directDealPriceMinor: number;
  directDealDurationDays: number;
  currency: string;
  active: boolean;
  siteDomain?: string;
  siteName?: string;
  siteCategory?: string;
  siteCountry?: string;
  siteQualityScore?: number;
  createdAt: string;
  updatedAt: string;
}

export interface WebCampaignRecord {
  id: string;
  campaignId: string | null;
  clientId: string | null;
  advertiserUserId: string;
  title: string;
  objective: string;
  destinationUrl: string;
  adCategory: string;
  sensitivityLevel: AdSensitivityLevel;
  creativeMediaType: WebAdMediaType;
  videoUrl: string;
  audioUrl: string;
  mediaDurationSec: number;
  brandName: string;
  brandLogoUrl: string;
  pricingMode: 'manual' | 'both_auto';
  billingModel: WebBillingModel;
  bidMinor: number;
  budgetTotalMinor: number;
  budgetDailyMinor: number;
  budgetSpentMinor: number;
  currency: string;
  countryCodes: string[];
  formats: string[];
  targetSiteCategories: string[];
  targetLanguages: string[];
  targetDevices: 'all' | 'mobile' | 'desktop';
  targetOs: string[];
  minSiteQualityScore: number;
  excludedDomains: string[];
  frequencyCapPerDay: number;
  startsAt: string | null;
  endsAt: string | null;
  utmCampaign: string;
  conversionGoal: string;
  moderationStatus: 'approved' | 'pending_review' | 'rejected';
  moderationNote: string | null;
  targetPlacementId: string | null;
  headline: string;
  bodyText: string;
  ctaLabel: string;
  imageUrl: string;
  studioAssetId: string | null;
  dealKind: 'standard' | 'direct_deal' | 'sponsorship';
  status: 'draft' | 'active' | 'paused' | 'completed' | 'cancelled' | 'stopped';
  createdAt: string;
  updatedAt: string;
}

export interface ServedAdPayload {
  requestId: string;
  placementKey: string;
  format: WebAdFormat;
  creativeMediaType: WebAdMediaType;
  adCategory: string;
  sensitivityLevel: AdSensitivityLevel;
  width: number;
  height: number;
  isResponsive: boolean;
  themeMode: 'auto' | 'light' | 'dark';
  autoplayPolicy: AudioAutoplayPolicy;
  isCollapsed?: boolean;
  fallbackBehavior?: FallbackBehavior;
  isPreview: boolean;
  isFallbackLocalOffer: boolean;
  sourcePriority: 'sponsorship' | 'direct_deal' | 'open_auction_first_price' | 'local_commerce_fallback';
  webCampaignId: string | null;
  brandName: string;
  brandLogoUrl: string;
  headline: string;
  bodyText: string;
  ctaLabel: string;
  imageUrl: string;
  videoUrl: string;
  audioUrl: string;
  mediaDurationSec: number;
  utmCampaign: string;
  destinationUrl: string;
  sponsorBadge: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function hashValue(raw: string): string {
  return createHash('sha256').update(raw).digest('hex').slice(0, 24);
}

function safeJsonArray(raw: unknown, fallback: string[]): string[] {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((v) => String(v)) : fallback;
  } catch {
    return fallback;
  }
}

export function normalizeDomain(raw: string): string {
  const cleaned = String(raw || '').trim().toLowerCase();
  if (!cleaned) return '';
  try {
    const u = new URL(/^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`);
    return u.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '');
  } catch {
    return '';
  }
}

/**
 * SSRF Guard: rejects private, loopback, link-local, metadata, and internal hostnames.
 */
export function isSafePublicDomain(hostname: string): boolean {
  const h = hostname.trim().toLowerCase();
  if (!h || h.length > 253 || !h.includes('.')) return false;
  if (
    h === 'localhost' ||
    h.endsWith('.local') ||
    h.endsWith('.internal') ||
    h.endsWith('.localhost') ||
    h === '0.0.0.0' ||
    h === '::1' ||
    h.includes('[') ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(h) ||
    /^\d+\.\d+\.\d+\.\d+$/.test(h)
  ) {
    return false;
  }
  return /^[a-z0-9.-]+$/.test(h);
}

function isPrivateOrReservedIpAddress(ipRaw: string): boolean {
  const ip = ipRaw.trim().toLowerCase();
  if (!ip) return true;
  if (ip === '::1' || ip === '::' || ip.startsWith('fc') || ip.startsWith('fd') || ip.startsWith('fe80:')) {
    return true;
  }
  if (ip.startsWith('::ffff:')) {
    return isPrivateOrReservedIpAddress(ip.slice(7));
  }
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  return false;
}

export async function assertSafePublicDomain(hostname: string): Promise<void> {
  if (!isSafePublicDomain(hostname)) {
    throw new Error('Domaine non autorisé.');
  }
  const records = await dns.lookup(hostname, { all: true }).catch(() => []);
  if (!records || records.length === 0) {
    throw new Error('Domaine introuvable via DNS.');
  }
  for (const r of records) {
    if (isPrivateOrReservedIpAddress(r.address)) {
      throw new Error('Le domaine résout vers une adresse privée ou réservée interdite.');
    }
  }
}

const DEFAULT_GLOBAL_POLICY: WebAdsGlobalPolicy = {
  allowAdult18Globally: false,
  allowGamblingGlobally: true,
  globallyBlockedCategories: [],
  requireModerationCategories: ['adult_18', 'gambling', 'crypto_trading', 'dating', 'alcohol_tobacco', 'politics_news'],
  autoDetectSensitiveKeywords: true,
  defaultStandardShareBps: 6500,
  defaultCertifiedShareBps: 7500,
  defaultPremiumShareBps: 8500,
  autoBotWarningThreshold: 3,
  autoBotFreezeThreshold: 5,
  autoBotSuspendThreshold: 8,
  updatedAt: new Date(0).toISOString(),
};

export function getWebAdsGlobalPolicy(): WebAdsGlobalPolicy {
  const db = getDb();
  const row = db
    .prepare("SELECT value, updated_at FROM system_settings WHERE key = 'web_ads_global_policy'")
    .get() as { value?: string; updated_at?: string } | undefined;
  if (!row?.value) return { ...DEFAULT_GLOBAL_POLICY, updatedAt: nowIso() };
  try {
    const parsed = JSON.parse(row.value) as Partial<WebAdsGlobalPolicy>;
    return {
      allowAdult18Globally: Boolean(parsed.allowAdult18Globally ?? false),
      allowGamblingGlobally: Boolean(parsed.allowGamblingGlobally ?? true),
      globallyBlockedCategories: Array.isArray(parsed.globallyBlockedCategories)
        ? parsed.globallyBlockedCategories.map((x) => String(x))
        : [],
      requireModerationCategories: Array.isArray(parsed.requireModerationCategories)
        ? parsed.requireModerationCategories.map((x) => String(x))
        : DEFAULT_GLOBAL_POLICY.requireModerationCategories,
      autoDetectSensitiveKeywords: Boolean(parsed.autoDetectSensitiveKeywords ?? true),
      defaultStandardShareBps: Math.max(4000, Math.min(9000, Math.round(Number(parsed.defaultStandardShareBps ?? 6500)))),
      defaultCertifiedShareBps: Math.max(4500, Math.min(9200, Math.round(Number(parsed.defaultCertifiedShareBps ?? 7500)))),
      defaultPremiumShareBps: Math.max(5000, Math.min(9500, Math.round(Number(parsed.defaultPremiumShareBps ?? 8500)))),
      autoBotWarningThreshold: Math.max(1, Math.min(20, Math.round(Number(parsed.autoBotWarningThreshold ?? 3)))),
      autoBotFreezeThreshold: Math.max(2, Math.min(30, Math.round(Number(parsed.autoBotFreezeThreshold ?? 5)))),
      autoBotSuspendThreshold: Math.max(3, Math.min(50, Math.round(Number(parsed.autoBotSuspendThreshold ?? 8)))),
      updatedAt: row.updated_at || parsed.updatedAt || nowIso(),
    };
  } catch {
    return { ...DEFAULT_GLOBAL_POLICY, updatedAt: nowIso() };
  }
}

export function updateWebAdsGlobalPolicy(patch: Partial<WebAdsGlobalPolicy>): WebAdsGlobalPolicy {
  const db = getDb();
  const current = getWebAdsGlobalPolicy();
  const ts = nowIso();
  const next: WebAdsGlobalPolicy = {
    allowAdult18Globally: patch.allowAdult18Globally ?? current.allowAdult18Globally,
    allowGamblingGlobally: patch.allowGamblingGlobally ?? current.allowGamblingGlobally,
    globallyBlockedCategories: Array.isArray(patch.globallyBlockedCategories)
      ? Array.from(new Set(patch.globallyBlockedCategories.map((x) => String(x).trim()).filter(Boolean)))
      : current.globallyBlockedCategories,
    requireModerationCategories: Array.isArray(patch.requireModerationCategories)
      ? Array.from(new Set(patch.requireModerationCategories.map((x) => String(x).trim()).filter(Boolean)))
      : current.requireModerationCategories,
    autoDetectSensitiveKeywords: patch.autoDetectSensitiveKeywords ?? current.autoDetectSensitiveKeywords,
    defaultStandardShareBps:
      patch.defaultStandardShareBps != null && Number.isFinite(Number(patch.defaultStandardShareBps))
        ? Math.max(4000, Math.min(9000, Math.round(Number(patch.defaultStandardShareBps))))
        : current.defaultStandardShareBps,
    defaultCertifiedShareBps:
      patch.defaultCertifiedShareBps != null && Number.isFinite(Number(patch.defaultCertifiedShareBps))
        ? Math.max(4500, Math.min(9200, Math.round(Number(patch.defaultCertifiedShareBps))))
        : current.defaultCertifiedShareBps,
    defaultPremiumShareBps:
      patch.defaultPremiumShareBps != null && Number.isFinite(Number(patch.defaultPremiumShareBps))
        ? Math.max(5000, Math.min(9500, Math.round(Number(patch.defaultPremiumShareBps))))
        : current.defaultPremiumShareBps,
    autoBotWarningThreshold:
      patch.autoBotWarningThreshold != null && Number.isFinite(Number(patch.autoBotWarningThreshold))
        ? Math.max(1, Math.min(20, Math.round(Number(patch.autoBotWarningThreshold))))
        : current.autoBotWarningThreshold,
    autoBotFreezeThreshold:
      patch.autoBotFreezeThreshold != null && Number.isFinite(Number(patch.autoBotFreezeThreshold))
        ? Math.max(2, Math.min(30, Math.round(Number(patch.autoBotFreezeThreshold))))
        : current.autoBotFreezeThreshold,
    autoBotSuspendThreshold:
      patch.autoBotSuspendThreshold != null && Number.isFinite(Number(patch.autoBotSuspendThreshold))
        ? Math.max(3, Math.min(50, Math.round(Number(patch.autoBotSuspendThreshold))))
        : current.autoBotSuspendThreshold,
    updatedAt: ts,
  };
  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES ('web_ads_global_policy', ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(JSON.stringify(next), ts);
  schedulePostgresTablesSync(['system_settings'], 400);
  return next;
}

function cleanStringList(input: unknown, fallback: string[], maxItems = 40, lower = false): string[] {
  if (!Array.isArray(input)) return fallback;
  const out = input
    .map((x) => String(x || '').trim())
    .map((x) => (lower ? x.toLowerCase() : x))
    .filter(Boolean)
    .slice(0, maxItems);
  return Array.from(new Set(out));
}

function mapWebsite(r: Record<string, unknown>): WebsiteRecord {
  return {
    id: String(r.id),
    publisherUserId: String(r.publisher_user_id),
    canonicalAssetId: r.canonical_asset_id ? String(r.canonical_asset_id) : null,
    domain: String(r.domain),
    siteName: String(r.site_name || r.domain),
    category: String(r.category || 'Média & Actualités'),
    subCategories: safeJsonArray(r.sub_categories_json, []),
    countryCode: String(r.country_code || 'BJ'),
    language: String(r.language || 'fr'),
    languages: safeJsonArray(r.languages_json, [String(r.language || 'fr')]),
    audienceCountries: safeJsonArray(r.audience_countries_json, [String(r.country_code || 'BJ')]),
    monthlyVisitorsTier: String(r.monthly_visitors_tier || '1k_10k'),
    ageRating: (['general', '16+', '18+'].includes(String(r.age_rating))
      ? String(r.age_rating)
      : 'general') as SiteAgeRating,
    allowedMediaTypes: safeJsonArray(r.allowed_media_types_json, DEFAULT_ALLOWED_MEDIA_TYPES) as WebAdMediaType[],
    categoryFilterMode: (String(r.category_filter_mode) === 'allowlist' ? 'allowlist' : 'blocklist') as CategoryFilterMode,
    allowedAdCategories: safeJsonArray(r.allowed_ad_categories_json, []),
    blockedAdCategories: safeJsonArray(r.blocked_ad_categories_json, DEFAULT_BLOCKED_AD_CATEGORIES),
    blockedDomains: safeJsonArray(r.blocked_domains_json, []),
    blockedKeywords: safeJsonArray(r.blocked_keywords_json, []),
    maxAdsPerPage: Math.max(1, Math.min(10, Number(r.max_ads_per_page ?? 3))),
    audioAutoplayPolicy: (['muted_autoplay', 'click_to_play', 'sound_allowed'].includes(String(r.audio_autoplay_policy))
      ? String(r.audio_autoplay_policy)
      : 'muted_autoplay') as AudioAutoplayPolicy,
    fallbackBehavior: (['local_commerce', 'house_ad', 'collapse'].includes(String(r.fallback_behavior))
      ? String(r.fallback_behavior)
      : 'local_commerce') as FallbackBehavior,
    allowCompetingAds: Number(r.allow_competing_ads ?? 1) === 1,
    adminCategoryLocked: Number(r.admin_category_locked ?? 0) === 1,
    verificationToken: String(r.verification_token),
    verificationMethod: (['dns', 'html_meta', 'file', 'manual'].includes(String(r.verification_method))
      ? String(r.verification_method)
      : 'html_meta') as WebsiteRecord['verificationMethod'],
    verificationStatus: (['pending', 'verified', 'rejected'].includes(String(r.verification_status))
      ? String(r.verification_status)
      : 'pending') as WebsiteRecord['verificationStatus'],
    verifiedAt: r.verified_at ? String(r.verified_at) : null,
    lastCheckNote: r.last_check_note ? String(r.last_check_note) : null,
    qualityScore: Number(r.quality_score || 75),
    revenueShareBps: Number(r.revenue_share_bps || 7500),
    calibrationToken: r.calibration_token ? String(r.calibration_token) : null,
    calibrationClicks: Number(r.calibration_clicks || 0),
    calibratedAt: r.calibrated_at ? String(r.calibrated_at) : null,
    botStrikeCount: Number(r.bot_strike_count || 0),
    lastBotSanctionAt: r.last_bot_sanction_at ? String(r.last_bot_sanction_at) : null,
    sanctionStatus: (['none', 'warned', 'payout_frozen', 'suspended', 'banned'].includes(String(r.sanction_status))
      ? String(r.sanction_status)
      : 'none') as WebsiteRecord['sanctionStatus'],
    status: (['active', 'paused', 'suspended'].includes(String(r.status))
      ? String(r.status)
      : 'active') as WebsiteRecord['status'],
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapPlacement(r: Record<string, unknown>): WebPlacementRecord {
  return {
    id: String(r.id),
    websiteId: String(r.website_id),
    publisherUserId: String(r.publisher_user_id),
    placementKey: String(r.placement_key),
    name: String(r.name),
    format: String(r.format || 'banner') as WebAdFormat,
    width: Number(r.width || 728),
    height: Number(r.height || 90),
    isResponsive: Number(r.is_responsive ?? 0) === 1,
    allowedDevices: (['all', 'mobile', 'desktop'].includes(String(r.allowed_devices))
      ? String(r.allowed_devices)
      : 'all') as WebPlacementRecord['allowedDevices'],
    acceptedMediaTypes: safeJsonArray(r.accepted_media_types_json, []) as WebAdMediaType[],
    blockedAdCategories: safeJsonArray(r.blocked_ad_categories_json, []),
    frequencyCapPerUserDay: Math.max(0, Number(r.frequency_cap_per_user_day ?? 0)),
    refreshIntervalSec: Math.max(0, Number(r.refresh_interval_sec ?? 0)),
    themeMode: (['auto', 'light', 'dark'].includes(String(r.theme_mode))
      ? String(r.theme_mode)
      : 'auto') as WebPlacementRecord['themeMode'],
    autoplayPolicy: (['inherit', 'muted_autoplay', 'click_to_play', 'sound_allowed'].includes(String(r.autoplay_policy))
      ? String(r.autoplay_policy)
      : 'inherit') as WebPlacementRecord['autoplayPolicy'],
    dealType: (['open', 'direct_deal', 'sponsorship'].includes(String(r.deal_type))
      ? String(r.deal_type)
      : 'open') as WebDealType,
    floorCpmMinor: Math.max(0, Number(r.floor_cpm_minor || 250)),
    directDealPriceMinor: Math.max(0, Number(r.direct_deal_price_minor || 0)),
    directDealDurationDays: Math.max(1, Number(r.direct_deal_duration_days || 7)),
    currency: String(r.currency || 'XOF'),
    active: Number(r.active ?? 1) === 1,
    siteDomain: r.site_domain ? String(r.site_domain) : undefined,
    siteName: r.site_name ? String(r.site_name) : undefined,
    siteCategory: r.site_category ? String(r.site_category) : undefined,
    siteCountry: r.site_country ? String(r.site_country) : undefined,
    siteQualityScore: r.site_quality_score != null ? Number(r.site_quality_score) : undefined,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapCampaign(r: Record<string, unknown>): WebCampaignRecord {
  return {
    id: String(r.id),
    campaignId: r.campaign_id ? String(r.campaign_id) : null,
    clientId: r.client_id ? String(r.client_id) : null,
    advertiserUserId: String(r.advertiser_user_id),
    title: String(r.title || ''),
    objective: String(r.objective || 'traffic'),
    destinationUrl: String(r.destination_url || ''),
    adCategory: String(r.ad_category || 'ecommerce'),
    sensitivityLevel: (['standard', 'sensitive', 'adult_18_plus'].includes(String(r.sensitivity_level))
      ? String(r.sensitivity_level)
      : 'standard') as AdSensitivityLevel,
    creativeMediaType: ([
      'image',
      'video',
      'audio',
      'text_native',
      'rich_media',
      'interstitial_pop',
      'local_offer',
    ].includes(String(r.creative_media_type))
      ? String(r.creative_media_type)
      : 'image') as WebAdMediaType,
    videoUrl: String(r.video_url || ''),
    audioUrl: String(r.audio_url || ''),
    mediaDurationSec: Math.max(0, Number(r.media_duration_sec || 0)),
    brandName: String(r.brand_name || ''),
    brandLogoUrl: String(r.brand_logo_url || ''),
    pricingMode: String(r.pricing_mode) === 'both_auto' ? 'both_auto' : 'manual',
    billingModel: (['CPM', 'vCPM', 'CPC', 'CPA', 'CPL', 'CPV', 'CPD', 'FORFAIT'].includes(String(r.billing_model))
      ? String(r.billing_model)
      : 'CPM') as WebBillingModel,
    bidMinor: Math.max(0, Number(r.bid_minor || 0)),
    budgetTotalMinor: Math.max(0, Number(r.budget_total_minor || 0)),
    budgetDailyMinor: Math.max(0, Number(r.budget_daily_minor || 0)),
    budgetSpentMinor: Math.max(0, Number(r.budget_spent_minor || 0)),
    currency: String(r.currency || 'XOF'),
    countryCodes: safeJsonArray(r.country_codes_json, ['BJ']),
    formats: safeJsonArray(r.formats_json, ['banner', 'native']),
    targetSiteCategories: safeJsonArray(r.target_site_categories_json, ['ALL']),
    targetLanguages: safeJsonArray(r.target_languages_json, ['ALL']),
    targetDevices: (['all', 'mobile', 'desktop'].includes(String(r.target_devices))
      ? String(r.target_devices)
      : 'all') as WebCampaignRecord['targetDevices'],
    targetOs: safeJsonArray(r.target_os_json, ['ALL']),
    minSiteQualityScore: Math.max(0, Math.min(100, Number(r.min_site_quality_score ?? 50))),
    excludedDomains: safeJsonArray(r.excluded_domains_json, []),
    frequencyCapPerDay: Math.max(0, Number(r.frequency_cap_per_day ?? 0)),
    startsAt: r.starts_at ? String(r.starts_at) : null,
    endsAt: r.ends_at ? String(r.ends_at) : null,
    utmCampaign: String(r.utm_campaign || ''),
    conversionGoal: String(r.conversion_goal || 'page_view'),
    moderationStatus: (['approved', 'pending_review', 'rejected'].includes(String(r.moderation_status))
      ? String(r.moderation_status)
      : 'approved') as WebCampaignRecord['moderationStatus'],
    moderationNote: r.moderation_note ? String(r.moderation_note) : null,
    targetPlacementId: r.target_placement_id ? String(r.target_placement_id) : null,
    headline: String(r.headline || ''),
    bodyText: String(r.body_text || ''),
    ctaLabel: String(r.cta_label || 'Découvrir'),
    imageUrl: String(r.image_url || ''),
    studioAssetId: r.studio_asset_id ? String(r.studio_asset_id) : null,
    dealKind: (['standard', 'direct_deal', 'sponsorship'].includes(String(r.deal_kind))
      ? String(r.deal_kind)
      : 'standard') as WebCampaignRecord['dealKind'],
    status: (['draft', 'active', 'paused', 'completed', 'cancelled', 'stopped'].includes(String(r.status))
      ? String(r.status)
      : 'active') as WebCampaignRecord['status'],
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

// =============================================================================
// Publisher Web Center
// =============================================================================
export function listPublisherWebsites(publisherUserId: string) {
  const db = getDb();
  const rawSites = (
    db
      .prepare('SELECT * FROM websites WHERE publisher_user_id = ? ORDER BY created_at DESC')
      .all(publisherUserId) as Array<Record<string, unknown>>
  ).map(mapWebsite);
  const seoByAssetId = getSeoSnapshotsByAssetIds(
    rawSites.map((s) => s.canonicalAssetId).filter((id): id is string => Boolean(id))
  );
  const sites = rawSites.map((s) => {
    const seo = s.canonicalAssetId ? seoByAssetId[s.canonicalAssetId] : undefined;
    if (!seo) return s;
    return {
      ...s,
      canonicalSiteId: seo.canonicalSiteId,
      seoSyncStatus: seo.seoSyncStatus,
      lastSyncedAt: seo.lastSyncedAt,
      seoSnapshot: seo.seoSnapshot,
    };
  });

  const placements = (
    db
      .prepare('SELECT * FROM web_placements WHERE publisher_user_id = ? ORDER BY created_at DESC')
      .all(publisherUserId) as Array<Record<string, unknown>>
  ).map(mapPlacement);

  const rollupsByPlacement: Record<string, ReturnType<typeof getRollupTotals>> = {};
  let totalViews = 0;
  let totalClicks = 0;
  let totalRevenueMinor = 0;
  for (const p of placements) {
    const r = getRollupTotals({ scopeType: 'web_placement', scopeId: p.id, days: 30 });
    rollupsByPlacement[p.id] = r;
    totalViews += r.views;
    totalClicks += r.clicks;
    totalRevenueMinor += r.revenueMinor;
  }

  return {
    sites,
    placements,
    stats30d: {
      views: totalViews,
      clicks: totalClicks,
      revenueMinor: totalRevenueMinor,
      rollupsByPlacement,
    },
  };
}

export function registerPublisherWebsite(params: {
  publisherUserId: string;
  domain: string;
  siteName?: string;
  category?: string;
  subCategories?: string[];
  countryCode?: string;
  language?: string;
  languages?: string[];
  audienceCountries?: string[];
  monthlyVisitorsTier?: string;
  ageRating?: SiteAgeRating;
  allowedMediaTypes?: WebAdMediaType[];
  categoryFilterMode?: CategoryFilterMode;
  allowedAdCategories?: string[];
  blockedAdCategories?: string[];
  blockedDomains?: string[];
  blockedKeywords?: string[];
  maxAdsPerPage?: number;
  audioAutoplayPolicy?: AudioAutoplayPolicy;
  fallbackBehavior?: FallbackBehavior;
  allowCompetingAds?: boolean;
  verificationMethod?: 'dns' | 'html_meta' | 'file';
}): WebsiteRecord {
  const db = getDb();
  const domain = normalizeDomain(params.domain);
  if (!isSafePublicDomain(domain)) {
    throw new Error('Domaine invalide ou non public (ex. monblog.com).');
  }

  const clash = db.prepare('SELECT id, publisher_user_id FROM websites WHERE domain = ?').get(domain) as
    | { id: string; publisher_user_id: string }
    | undefined;
  if (clash) {
    throw new Error(
      clash.publisher_user_id === params.publisherUserId
        ? 'Ce domaine est déjà enregistré dans votre espace.'
        : 'Ce domaine est déjà revendiqué par un autre éditeur.'
    );
  }

  const id = randomUUID();
  const ts = nowIso();
  const token = `whatsads-verify-${randomBytes(8).toString('hex')}`;
  const siteName = String(params.siteName || domain).trim().slice(0, 120);
  const countryCode = (params.countryCode || 'BJ').toUpperCase().slice(0, 2);
  const language = String(params.language || 'fr').toLowerCase().slice(0, 8);
  const subCategories = cleanStringList(params.subCategories, [], 8);
  const languages = cleanStringList(params.languages, [language], 8, true);
  const audienceCountries = cleanStringList(params.audienceCountries, [countryCode], 25).map((c) => c.toUpperCase().slice(0, 2));
  const ageRating: SiteAgeRating =
    params.ageRating && ['general', '16+', '18+'].includes(params.ageRating) ? params.ageRating : 'general';
  const allowedMediaTypes = cleanStringList(params.allowedMediaTypes, DEFAULT_ALLOWED_MEDIA_TYPES, 10) as WebAdMediaType[];
  const categoryFilterMode: CategoryFilterMode = params.categoryFilterMode === 'allowlist' ? 'allowlist' : 'blocklist';
  const allowedAdCategories = cleanStringList(params.allowedAdCategories, [], 30);
  const blockedAdCategories = cleanStringList(params.blockedAdCategories, DEFAULT_BLOCKED_AD_CATEGORIES, 30);
  const blockedDomains = cleanStringList(params.blockedDomains, [], 50, true)
    .map((d) => normalizeDomain(d) || d)
    .filter(Boolean);
  const blockedKeywords = cleanStringList(params.blockedKeywords, [], 50, true);
  const maxAdsPerPage = Math.max(1, Math.min(10, Math.round(Number(params.maxAdsPerPage ?? 3))));
  const audioAutoplayPolicy: AudioAutoplayPolicy =
    params.audioAutoplayPolicy && ['muted_autoplay', 'click_to_play', 'sound_allowed'].includes(params.audioAutoplayPolicy)
      ? params.audioAutoplayPolicy
      : 'muted_autoplay';
  const fallbackBehavior: FallbackBehavior =
    params.fallbackBehavior && ['local_commerce', 'house_ad', 'collapse'].includes(params.fallbackBehavior)
      ? params.fallbackBehavior
      : 'local_commerce';
  const allowCompetingAds = params.allowCompetingAds !== false ? 1 : 0;

  const canonical = registerOrUpdateCanonicalAsset({
    canonicalSiteId: `wa_web_${id.slice(0, 12)}`,
    assetKind: 'website',
    ownerUserId: params.publisherUserId,
    label: siteName,
    url: `https://${domain}`,
    countryCode,
    verificationStatus: 'pending',
    metadata: { websiteId: id, domain, category: params.category || 'Média & Actualités', ageRating },
  });

  const policy = getWebAdsGlobalPolicy();
  const calToken = `cw_${randomBytes(6).toString('hex')}`;
  db.prepare(`
    INSERT INTO websites (
      id, publisher_user_id, canonical_asset_id, domain, site_name, category, sub_categories_json,
      country_code, language, languages_json, audience_countries_json, monthly_visitors_tier, age_rating,
      allowed_media_types_json, category_filter_mode, allowed_ad_categories_json, blocked_ad_categories_json,
      blocked_domains_json, blocked_keywords_json, max_ads_per_page, audio_autoplay_policy, fallback_behavior,
      allow_competing_ads, verification_token, verification_method, verification_status,
      quality_score, revenue_share_bps, calibration_token, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', 75, ?, ?, 'active', ?, ?)
  `).run(
    id,
    params.publisherUserId,
    canonical.id,
    domain,
    siteName,
    String(params.category || 'Média & Actualités').slice(0, 60),
    JSON.stringify(subCategories),
    countryCode,
    language,
    JSON.stringify(languages),
    JSON.stringify(audienceCountries),
    String(params.monthlyVisitorsTier || '1k_10k').slice(0, 24),
    ageRating,
    JSON.stringify(allowedMediaTypes),
    categoryFilterMode,
    JSON.stringify(allowedAdCategories),
    JSON.stringify(blockedAdCategories),
    JSON.stringify(blockedDomains),
    JSON.stringify(blockedKeywords),
    maxAdsPerPage,
    audioAutoplayPolicy,
    fallbackBehavior,
    allowCompetingAds,
    token,
    params.verificationMethod || 'html_meta',
    policy.defaultCertifiedShareBps,
    calToken,
    ts,
    ts
  );

  schedulePostgresTablesSync(['websites', 'canonical_assets'], 600);
  const created = db.prepare('SELECT * FROM websites WHERE id = ?').get(id) as Record<string, unknown>;
  return mapWebsite(created);
}

export function updatePublisherWebsite(
  websiteId: string,
  publisherUserId: string,
  patch: Partial<{
    siteName: string;
    category: string;
    subCategories: string[];
    countryCode: string;
    language: string;
    languages: string[];
    audienceCountries: string[];
    monthlyVisitorsTier: string;
    ageRating: SiteAgeRating;
    allowedMediaTypes: WebAdMediaType[];
    categoryFilterMode: CategoryFilterMode;
    allowedAdCategories: string[];
    blockedAdCategories: string[];
    blockedDomains: string[];
    blockedKeywords: string[];
    maxAdsPerPage: number;
    audioAutoplayPolicy: AudioAutoplayPolicy;
    fallbackBehavior: FallbackBehavior;
    allowCompetingAds: boolean;
    status: 'active' | 'paused';
  }>
): WebsiteRecord {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM websites WHERE id = ? AND publisher_user_id = ?')
    .get(websiteId, publisherUserId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Site introuvable ou accès refusé.');
  const existing = mapWebsite(row);
  const ts = nowIso();

  const siteName = patch.siteName != null ? String(patch.siteName).trim().slice(0, 120) || existing.siteName : existing.siteName;
  const category =
    !existing.adminCategoryLocked && patch.category != null
      ? String(patch.category).slice(0, 60)
      : existing.category;
  const ageRating: SiteAgeRating =
    !existing.adminCategoryLocked && patch.ageRating && ['general', '16+', '18+'].includes(patch.ageRating)
      ? patch.ageRating
      : existing.ageRating;
  const subCategories = patch.subCategories ? cleanStringList(patch.subCategories, existing.subCategories, 8) : existing.subCategories;
  const countryCode = patch.countryCode ? patch.countryCode.toUpperCase().slice(0, 2) : existing.countryCode;
  const language = patch.language ? patch.language.toLowerCase().slice(0, 8) : existing.language;
  const languages = patch.languages ? cleanStringList(patch.languages, existing.languages, 8, true) : existing.languages;
  const audienceCountries = patch.audienceCountries
    ? cleanStringList(patch.audienceCountries, existing.audienceCountries, 25).map((c) => c.toUpperCase().slice(0, 2))
    : existing.audienceCountries;
  const monthlyVisitorsTier = patch.monthlyVisitorsTier ? String(patch.monthlyVisitorsTier).slice(0, 24) : existing.monthlyVisitorsTier;
  const allowedMediaTypes = patch.allowedMediaTypes
    ? (cleanStringList(patch.allowedMediaTypes, existing.allowedMediaTypes, 10) as WebAdMediaType[])
    : existing.allowedMediaTypes;
  const categoryFilterMode: CategoryFilterMode = patch.categoryFilterMode
    ? patch.categoryFilterMode === 'allowlist'
      ? 'allowlist'
      : 'blocklist'
    : existing.categoryFilterMode;
  const allowedAdCategories = patch.allowedAdCategories
    ? cleanStringList(patch.allowedAdCategories, existing.allowedAdCategories, 30)
    : existing.allowedAdCategories;
  const blockedAdCategories = patch.blockedAdCategories
    ? cleanStringList(patch.blockedAdCategories, existing.blockedAdCategories, 30)
    : existing.blockedAdCategories;
  const blockedDomains = patch.blockedDomains
    ? cleanStringList(patch.blockedDomains, existing.blockedDomains, 50, true).map((d) => normalizeDomain(d) || d)
    : existing.blockedDomains;
  const blockedKeywords = patch.blockedKeywords
    ? cleanStringList(patch.blockedKeywords, existing.blockedKeywords, 50, true)
    : existing.blockedKeywords;
  const maxAdsPerPage =
    patch.maxAdsPerPage != null ? Math.max(1, Math.min(10, Math.round(Number(patch.maxAdsPerPage)))) : existing.maxAdsPerPage;
  const audioAutoplayPolicy: AudioAutoplayPolicy =
    patch.audioAutoplayPolicy && ['muted_autoplay', 'click_to_play', 'sound_allowed'].includes(patch.audioAutoplayPolicy)
      ? patch.audioAutoplayPolicy
      : existing.audioAutoplayPolicy;
  const fallbackBehavior: FallbackBehavior =
    patch.fallbackBehavior && ['local_commerce', 'house_ad', 'collapse'].includes(patch.fallbackBehavior)
      ? patch.fallbackBehavior
      : existing.fallbackBehavior;
  const allowCompetingAds = patch.allowCompetingAds != null ? (patch.allowCompetingAds ? 1 : 0) : existing.allowCompetingAds ? 1 : 0;
  const status =
    existing.status === 'suspended'
      ? 'suspended'
      : patch.status === 'paused' || patch.status === 'active'
        ? patch.status
        : existing.status;

  db.prepare(`
    UPDATE websites
    SET site_name = ?, category = ?, sub_categories_json = ?, country_code = ?, language = ?,
        languages_json = ?, audience_countries_json = ?, monthly_visitors_tier = ?, age_rating = ?,
        allowed_media_types_json = ?, category_filter_mode = ?, allowed_ad_categories_json = ?,
        blocked_ad_categories_json = ?, blocked_domains_json = ?, blocked_keywords_json = ?,
        max_ads_per_page = ?, audio_autoplay_policy = ?, fallback_behavior = ?,
        allow_competing_ads = ?, status = ?, updated_at = ?
    WHERE id = ?
  `).run(
    siteName,
    category,
    JSON.stringify(subCategories),
    countryCode,
    language,
    JSON.stringify(languages),
    JSON.stringify(audienceCountries),
    monthlyVisitorsTier,
    ageRating,
    JSON.stringify(allowedMediaTypes),
    categoryFilterMode,
    JSON.stringify(allowedAdCategories),
    JSON.stringify(blockedAdCategories),
    JSON.stringify(blockedDomains),
    JSON.stringify(blockedKeywords),
    maxAdsPerPage,
    audioAutoplayPolicy,
    fallbackBehavior,
    allowCompetingAds,
    status,
    ts,
    websiteId
  );
  schedulePostgresTablesSync(['websites'], 600);
  return mapWebsite(db.prepare('SELECT * FROM websites WHERE id = ?').get(websiteId) as Record<string, unknown>);
}

/**
 * SSRF-safe domain ownership check (DNS TXT, HTML meta tag, or /.well-known/whatsads-verify.txt).
 */
export async function verifyPublisherWebsite(params: {
  websiteId: string;
  publisherUserId: string;
  method?: 'dns' | 'html_meta' | 'file';
}): Promise<{ website: WebsiteRecord; verified: boolean; note: string }> {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM websites WHERE id = ? AND publisher_user_id = ?')
    .get(params.websiteId, params.publisherUserId) as Record<string, unknown> | undefined;
  if (!row) {
    throw new Error('Site introuvable ou accès refusé.');
  }

  const site = mapWebsite(row);
  await assertSafePublicDomain(site.domain);

  const method = params.method || site.verificationMethod || 'html_meta';
  let ok = false;
  let note = '';

  try {
    if (method === 'dns') {
      const records = await dns.resolveTxt(site.domain);
      const flat = records.map((parts) => parts.join(''));
      ok = flat.some((txt) => txt.includes(site.verificationToken));
      note = ok
        ? 'Enregistrement DNS TXT vérifié avec succès.'
        : `Enregistrement TXT introuvable sur ${site.domain}. Ajoutez : ${site.verificationToken}`;
    } else if (method === 'file') {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`https://${site.domain}/.well-known/whatsads-verify.txt`, {
        signal: controller.signal,
        redirect: 'manual',
      });
      clearTimeout(t);
      const body = res.ok ? (await res.text()).slice(0, 2048) : '';
      ok = body.includes(site.verificationToken);
      note = ok
        ? 'Fichier /.well-known/whatsads-verify.txt vérifié.'
        : `Fichier absent ou jeton incorrect (HTTP ${res.status}).`;
    } else {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 5000);
      const res = await fetch(`https://${site.domain}/`, {
        signal: controller.signal,
        redirect: 'manual',
      });
      clearTimeout(t);
      const html = res.ok ? (await res.text()).slice(0, 128_000) : '';
      ok =
        html.includes(site.verificationToken) &&
        /name=["']whatsads-verification["']/i.test(html);
      note = ok
        ? 'Balise <meta name="whatsads-verification"> détectée.'
        : `Balise meta non détectée sur https://${site.domain}/ (HTTP ${res.status}).`;
    }
  } catch (err) {
    note = err instanceof Error ? `Vérification impossible : ${err.message.slice(0, 120)}` : 'Erreur réseau.';
  }

  const ts = nowIso();
  if (ok) {
    db.prepare(`
      UPDATE websites
      SET verification_status = 'verified', verification_method = ?, verified_at = ?,
          last_check_note = ?, quality_score = MAX(quality_score, 82), updated_at = ?
      WHERE id = ?
    `).run(method, ts, note, ts, site.id);
    registerOrUpdateCanonicalAsset({
      canonicalSiteId: `wa_web_${site.id.slice(0, 12)}`,
      assetKind: 'website',
      ownerUserId: site.publisherUserId,
      label: site.siteName,
      url: `https://${site.domain}`,
      countryCode: site.countryCode,
      verificationStatus: 'verified',
      metadata: { websiteId: site.id, domain: site.domain, verifiedBy: method },
    });
    try {
      sendNotification({
        userId: site.publisherUserId,
        title: `Site vérifié : ${site.domain}`,
        body: `Votre site « ${site.siteName} » est vérifié (${method}). Intégrez /whatsads.js pour démarrer la monétisation et monter vers le palier Premium.`,
        linkView: 'web_monetization',
        dedupKey: `web_site_verified_${site.id}`,
      });
    } catch {
      // Non-blocking notification
    }
  } else {
    db.prepare(`
      UPDATE websites
      SET verification_method = ?, last_check_note = ?, updated_at = ?
      WHERE id = ?
    `).run(method, note, ts, site.id);
  }

  schedulePostgresTablesSync(['websites', 'canonical_assets'], 600);
  const updated = db.prepare('SELECT * FROM websites WHERE id = ?').get(site.id) as Record<string, unknown>;
  return { website: mapWebsite(updated), verified: ok, note };
}

export function createWebPlacement(params: {
  websiteId: string;
  publisherUserId: string;
  name: string;
  format: WebAdFormat;
  width?: number;
  height?: number;
  isResponsive?: boolean;
  allowedDevices?: 'all' | 'mobile' | 'desktop';
  acceptedMediaTypes?: WebAdMediaType[];
  blockedAdCategories?: string[];
  frequencyCapPerUserDay?: number;
  refreshIntervalSec?: number;
  themeMode?: 'auto' | 'light' | 'dark';
  autoplayPolicy?: 'inherit' | AudioAutoplayPolicy;
  dealType?: WebDealType;
  floorCpmMinor?: number;
  directDealPriceMinor?: number;
  directDealDurationDays?: number;
  currency?: string;
}): WebPlacementRecord {
  const db = getDb();
  const site = db
    .prepare('SELECT * FROM websites WHERE id = ? AND publisher_user_id = ?')
    .get(params.websiteId, params.publisherUserId) as Record<string, unknown> | undefined;
  if (!site) throw new Error('Site introuvable ou accès refusé.');

  const format: WebAdFormat = ['banner', 'native', 'in_feed', 'local_offer', 'video', 'interstitial'].includes(params.format)
    ? params.format
    : 'banner';
  const defaultDims: Record<WebAdFormat, [number, number]> = {
    banner: [728, 90],
    native: [360, 220],
    in_feed: [480, 140],
    local_offer: [320, 160],
    video: [640, 360],
    interstitial: [400, 520],
  };
  const [dw, dh] = defaultDims[format];
  const id = randomUUID();
  const ts = nowIso();
  const placementKey = `wp_${randomBytes(5).toString('hex')}`;
  const acceptedMediaTypes = cleanStringList(params.acceptedMediaTypes, [], 10) as WebAdMediaType[];
  const blockedAdCategories = cleanStringList(params.blockedAdCategories, [], 30);
  const frequencyCapPerUserDay = Math.max(0, Math.min(100, Math.round(Number(params.frequencyCapPerUserDay ?? 0))));
  const refreshRaw = Math.round(Number(params.refreshIntervalSec ?? 0));
  const refreshIntervalSec = refreshRaw > 0 ? Math.max(30, Math.min(600, refreshRaw)) : 0;
  const themeMode = params.themeMode && ['auto', 'light', 'dark'].includes(params.themeMode) ? params.themeMode : 'auto';
  const autoplayPolicy =
    params.autoplayPolicy && ['inherit', 'muted_autoplay', 'click_to_play', 'sound_allowed'].includes(params.autoplayPolicy)
      ? params.autoplayPolicy
      : 'inherit';

  db.prepare(`
    INSERT INTO web_placements (
      id, website_id, publisher_user_id, placement_key, name, format, width, height, is_responsive,
      allowed_devices, accepted_media_types_json, blocked_ad_categories_json,
      frequency_cap_per_user_day, refresh_interval_sec, theme_mode, autoplay_policy,
      deal_type, floor_cpm_minor, direct_deal_price_minor,
      direct_deal_duration_days, currency, active, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(
    id,
    params.websiteId,
    params.publisherUserId,
    placementKey,
    String(params.name || 'Emplacement principal').trim().slice(0, 100),
    format,
    Math.min(1400, Math.max(120, Math.round(Number(params.width || dw)))),
    Math.min(900, Math.max(50, Math.round(Number(params.height || dh)))),
    params.isResponsive ? 1 : 0,
    params.allowedDevices || 'all',
    JSON.stringify(acceptedMediaTypes),
    JSON.stringify(blockedAdCategories),
    frequencyCapPerUserDay,
    refreshIntervalSec,
    themeMode,
    autoplayPolicy,
    params.dealType || 'open',
    Math.max(100, Math.round(Number(params.floorCpmMinor || 250))),
    Math.max(0, Math.round(Number(params.directDealPriceMinor || 0))),
    Math.max(1, Math.min(90, Math.round(Number(params.directDealDurationDays || 7)))),
    String(params.currency || 'XOF').toUpperCase().slice(0, 6),
    ts,
    ts
  );
  schedulePostgresTablesSync(['web_placements'], 600);
  const created = db.prepare('SELECT * FROM web_placements WHERE id = ?').get(id) as Record<string, unknown>;
  return mapPlacement(created);
}

export function updateWebPlacement(
  placementId: string,
  publisherUserId: string,
  patch: Partial<{
    name: string;
    format: WebAdFormat;
    width: number;
    height: number;
    isResponsive: boolean;
    allowedDevices: 'all' | 'mobile' | 'desktop';
    acceptedMediaTypes: WebAdMediaType[];
    blockedAdCategories: string[];
    frequencyCapPerUserDay: number;
    refreshIntervalSec: number;
    themeMode: 'auto' | 'light' | 'dark';
    autoplayPolicy: 'inherit' | AudioAutoplayPolicy;
    dealType: WebDealType;
    floorCpmMinor: number;
    directDealPriceMinor: number;
    directDealDurationDays: number;
    active: boolean;
  }>
): WebPlacementRecord {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM web_placements WHERE id = ? AND publisher_user_id = ?')
    .get(placementId, publisherUserId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Emplacement introuvable ou accès refusé.');
  const ex = mapPlacement(row);
  const ts = nowIso();

  const name = patch.name != null ? String(patch.name).trim().slice(0, 100) || ex.name : ex.name;
  const format: WebAdFormat =
    patch.format && ['banner', 'native', 'in_feed', 'local_offer', 'video', 'interstitial'].includes(patch.format)
      ? patch.format
      : ex.format;
  const width = patch.width != null ? Math.min(1400, Math.max(120, Math.round(Number(patch.width)))) : ex.width;
  const height = patch.height != null ? Math.min(900, Math.max(50, Math.round(Number(patch.height)))) : ex.height;
  const isResponsive = patch.isResponsive != null ? (patch.isResponsive ? 1 : 0) : ex.isResponsive ? 1 : 0;
  const allowedDevices =
    patch.allowedDevices && ['all', 'mobile', 'desktop'].includes(patch.allowedDevices)
      ? patch.allowedDevices
      : ex.allowedDevices;
  const acceptedMediaTypes = patch.acceptedMediaTypes
    ? (cleanStringList(patch.acceptedMediaTypes, ex.acceptedMediaTypes, 10) as WebAdMediaType[])
    : ex.acceptedMediaTypes;
  const blockedAdCategories = patch.blockedAdCategories
    ? cleanStringList(patch.blockedAdCategories, ex.blockedAdCategories, 30)
    : ex.blockedAdCategories;
  const frequencyCapPerUserDay =
    patch.frequencyCapPerUserDay != null
      ? Math.max(0, Math.min(100, Math.round(Number(patch.frequencyCapPerUserDay))))
      : ex.frequencyCapPerUserDay;
  const refreshIntervalSec =
    patch.refreshIntervalSec != null
      ? Number(patch.refreshIntervalSec) > 0
        ? Math.max(30, Math.min(600, Math.round(Number(patch.refreshIntervalSec))))
        : 0
      : ex.refreshIntervalSec;
  const themeMode = patch.themeMode && ['auto', 'light', 'dark'].includes(patch.themeMode) ? patch.themeMode : ex.themeMode;
  const autoplayPolicy =
    patch.autoplayPolicy && ['inherit', 'muted_autoplay', 'click_to_play', 'sound_allowed'].includes(patch.autoplayPolicy)
      ? patch.autoplayPolicy
      : ex.autoplayPolicy;
  const dealType = patch.dealType && ['open', 'direct_deal', 'sponsorship'].includes(patch.dealType) ? patch.dealType : ex.dealType;
  const floorCpmMinor = patch.floorCpmMinor != null ? Math.max(100, Math.round(Number(patch.floorCpmMinor))) : ex.floorCpmMinor;
  const directDealPriceMinor =
    patch.directDealPriceMinor != null ? Math.max(0, Math.round(Number(patch.directDealPriceMinor))) : ex.directDealPriceMinor;
  const directDealDurationDays =
    patch.directDealDurationDays != null
      ? Math.max(1, Math.min(90, Math.round(Number(patch.directDealDurationDays))))
      : ex.directDealDurationDays;
  const active = patch.active != null ? (patch.active ? 1 : 0) : ex.active ? 1 : 0;

  db.prepare(`
    UPDATE web_placements
    SET name = ?, format = ?, width = ?, height = ?, is_responsive = ?, allowed_devices = ?,
        accepted_media_types_json = ?, blocked_ad_categories_json = ?, frequency_cap_per_user_day = ?,
        refresh_interval_sec = ?, theme_mode = ?, autoplay_policy = ?, deal_type = ?,
        floor_cpm_minor = ?, direct_deal_price_minor = ?, direct_deal_duration_days = ?,
        active = ?, updated_at = ?
    WHERE id = ?
  `).run(
    name,
    format,
    width,
    height,
    isResponsive,
    allowedDevices,
    JSON.stringify(acceptedMediaTypes),
    JSON.stringify(blockedAdCategories),
    frequencyCapPerUserDay,
    refreshIntervalSec,
    themeMode,
    autoplayPolicy,
    dealType,
    floorCpmMinor,
    directDealPriceMinor,
    directDealDurationDays,
    active,
    ts,
    placementId
  );
  schedulePostgresTablesSync(['web_placements'], 600);
  return mapPlacement(db.prepare('SELECT * FROM web_placements WHERE id = ?').get(placementId) as Record<string, unknown>);
}

export function deleteWebPlacement(placementId: string, publisherUserId: string): boolean {
  const db = getDb();
  const res = db
    .prepare('DELETE FROM web_placements WHERE id = ? AND publisher_user_id = ?')
    .run(placementId, publisherUserId);
  if (res.changes > 0) {
    void deleteRemotePostgresRow('web_placements', placementId).catch(() => {});
    schedulePostgresTablesSync(['web_placements'], 600);
    return true;
  }
  return false;
}

// =============================================================================
// Direct Deal Express Marketplace + Advertiser Web Campaigns
// =============================================================================
export function listDirectDealMarketplace(): WebPlacementRecord[] {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT p.*, w.domain AS site_domain, w.site_name, w.category AS site_category,
             w.country_code AS site_country, w.quality_score AS site_quality_score
      FROM web_placements p
      INNER JOIN websites w ON w.id = p.website_id
      WHERE p.active = 1 AND w.status = 'active'
      ORDER BY p.deal_type DESC, w.quality_score DESC, p.created_at DESC
      LIMIT 60
    `)
    .all() as Array<Record<string, unknown>>;
  return rows.map(mapPlacement);
}

export function listPublisherWebDeals(publisherUserId: string) {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT d.id, d.deal_type, d.price_minor, d.currency, d.duration_days,
             d.status, d.starts_at, d.ends_at, d.created_at,
             p.name AS placement_name, p.format AS placement_format,
             w.domain AS site_domain,
             c.title AS campaign_title, c.status AS campaign_status
      FROM web_deals d
      INNER JOIN web_placements p ON p.id = d.placement_id
      INNER JOIN websites w ON w.id = d.website_id
      LEFT JOIN web_campaigns c ON c.id = d.web_campaign_id
      WHERE d.publisher_user_id = ?
      ORDER BY d.created_at DESC
      LIMIT 50
    `)
    .all(publisherUserId) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    id: String(r.id),
    dealType: String(r.deal_type),
    priceMinor: Number(r.price_minor || 0),
    currency: String(r.currency || 'XOF'),
    durationDays: Number(r.duration_days || 7),
    status: String(r.status || 'active'),
    startsAt: String(r.starts_at),
    endsAt: String(r.ends_at),
    placementName: String(r.placement_name || ''),
    placementFormat: String(r.placement_format || 'banner'),
    siteDomain: String(r.site_domain || ''),
    campaignTitle: r.campaign_title ? String(r.campaign_title) : 'Campagne réservée',
    campaignStatus: r.campaign_status ? String(r.campaign_status) : 'active',
  }));
}

export function listAdvertiserWebCampaigns(advertiserUserId: string): WebCampaignRecord[] {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT wc.*
      FROM web_campaigns wc
      LEFT JOIN campaigns c ON c.id = wc.campaign_id
      WHERE wc.advertiser_user_id = ?
         OR wc.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
         OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
      ORDER BY wc.created_at DESC
    `)
    .all(advertiserUserId, advertiserUserId, advertiserUserId) as Array<Record<string, unknown>>;
  return rows.map(mapCampaign);
}

function detectCampaignModeration(params: {
  title: string;
  headline: string;
  bodyText: string;
  destinationUrl: string;
  adCategory: string;
  sensitivityLevel: AdSensitivityLevel;
}): {
  adCategory: string;
  sensitivityLevel: AdSensitivityLevel;
  moderationStatus: 'approved' | 'pending_review';
  moderationNote: string | null;
} {
  const policy = getWebAdsGlobalPolicy();
  let adCategory = String(params.adCategory || 'ecommerce').trim() || 'ecommerce';
  let sensitivityLevel: AdSensitivityLevel =
    adCategory === 'adult_18'
      ? 'adult_18_plus'
      : params.sensitivityLevel && ['standard', 'sensitive', 'adult_18_plus'].includes(params.sensitivityLevel)
        ? params.sensitivityLevel
        : 'standard';

  if (policy.globallyBlockedCategories.includes(adCategory) || (adCategory === 'adult_18' && !policy.allowAdult18Globally)) {
    throw new Error(
      `La catégorie « ${adCategory} » est désactivée par la politique globale de la plateforme (activable uniquement par l’administrateur).`
    );
  }
  if (adCategory === 'gambling' && !policy.allowGamblingGlobally) {
    throw new Error('Les annonces Jeux d’argent / Paris sont actuellement désactivées par l’administrateur.');
  }

  let moderationStatus: 'approved' | 'pending_review' = 'approved';
  let moderationNote: string | null = null;

  if (policy.autoDetectSensitiveKeywords) {
    const combined = `${params.title} ${params.headline} ${params.bodyText} ${params.destinationUrl}`;
    for (const pat of SENSITIVE_KEYWORD_PATTERNS) {
      if (pat.regex.test(combined)) {
        if (pat.category === 'adult_18' && !policy.allowAdult18Globally) {
          throw new Error('Contenu +18 détecté dans le texte ou l’URL alors que la catégorie Adulte +18 est bloquée sur la plateforme.');
        }
        if (pat.category !== adCategory) {
          moderationStatus = 'pending_review';
          moderationNote = `Mots-clés sensibles détectés (${pat.category}) alors que la catégorie déclarée est « ${adCategory} ». Validation admin requise.`;
          if (pat.sensitivity === 'adult_18_plus') sensitivityLevel = 'adult_18_plus';
          else if (sensitivityLevel === 'standard') sensitivityLevel = 'sensitive';
        }
        break;
      }
    }
  }

  if (moderationStatus === 'approved' && (policy.requireModerationCategories.includes(adCategory) || sensitivityLevel !== 'standard')) {
    moderationStatus = 'pending_review';
    moderationNote = `Catégorie sensible (${adCategory}) soumise à validation Admin avant diffusion publique.`;
  }

  return { adCategory, sensitivityLevel, moderationStatus, moderationNote };
}

export function createWebCampaign(params: {
  advertiserUserId: string;
  campaignId?: string | null;
  clientId?: string | null;
  title: string;
  objective?: string;
  destinationUrl: string;
  adCategory?: string;
  sensitivityLevel?: AdSensitivityLevel;
  creativeMediaType?: WebAdMediaType;
  videoUrl?: string;
  audioUrl?: string;
  mediaDurationSec?: number;
  brandName?: string;
  brandLogoUrl?: string;
  pricingMode?: 'manual' | 'both_auto';
  billingModel?: WebBillingModel;
  bidMinor?: number;
  budgetTotalMinor: number;
  budgetDailyMinor?: number;
  currency?: string;
  countryCodes?: string[];
  formats?: string[];
  targetSiteCategories?: string[];
  targetLanguages?: string[];
  targetDevices?: 'all' | 'mobile' | 'desktop';
  targetOs?: string[];
  minSiteQualityScore?: number;
  excludedDomains?: string[];
  frequencyCapPerDay?: number;
  startsAt?: string | null;
  endsAt?: string | null;
  utmCampaign?: string;
  conversionGoal?: string;
  targetPlacementId?: string | null;
  headline: string;
  bodyText?: string;
  ctaLabel?: string;
  imageUrl?: string;
  studioAssetId?: string | null;
  dealKind?: 'standard' | 'direct_deal' | 'sponsorship';
  skipPayment?: boolean;
  isAdmin?: boolean;
}): WebCampaignRecord {
  const db = getDb();
  const dest = normalizeAssetUrl(params.destinationUrl);
  if (!dest) throw new Error('URL de destination invalide.');

  let resolvedClientId: string | null = null;
  if (params.campaignId) {
    const parentCamp = db
      .prepare('SELECT id, advertiser_user_id, client_id FROM campaigns WHERE id = ?')
      .get(params.campaignId) as { id: string; advertiser_user_id: string; client_id?: string | null } | undefined;
    if (!parentCamp) {
      throw new Error('Campagne parente introuvable.');
    }
    if (!params.isAdmin && parentCamp.advertiser_user_id !== params.advertiserUserId) {
      let isOwningAgency = false;
      if (parentCamp.client_id) {
        const clientRow = db
          .prepare('SELECT owner_user_id FROM agency_clients WHERE id = ?')
          .get(parentCamp.client_id) as { owner_user_id?: string } | undefined;
        isOwningAgency = Boolean(clientRow?.owner_user_id && clientRow.owner_user_id === params.advertiserUserId);
      }
      if (!isOwningAgency) {
        throw new Error('Accès refusé à la campagne parente spécifiée.');
      }
    }
    resolvedClientId = parentCamp.client_id ? String(parentCamp.client_id) : null;
  }

  if (params.clientId) {
    const reqClientId = String(params.clientId).trim();
    if (reqClientId) {
      const clientRow = db
        .prepare('SELECT id, name, owner_user_id, budget_cap_minor, currency FROM agency_clients WHERE id = ?')
        .get(reqClientId) as
        | { id: string; name: string; owner_user_id: string; budget_cap_minor: number; currency: string }
        | undefined;
      if (!clientRow) {
        throw new Error('Client agence introuvable.');
      }
      if (!params.isAdmin && clientRow.owner_user_id !== params.advertiserUserId) {
        throw new Error('Accès refusé à ce client agence.');
      }
      resolvedClientId = clientRow.id;
      const capMinor = Number(clientRow.budget_cap_minor || 0);
      if (capMinor > 0) {
        const monthPrefix = nowIso().slice(0, 7);
        const socialMonthRows = db
          .prepare(`
            SELECT budget_total_minor, currency
            FROM campaigns
            WHERE client_id = ? AND substr(created_at, 1, 7) = ? AND status IN ('active', 'completed', 'paused', 'stopping')
          `)
          .all(clientRow.id, monthPrefix) as Array<{ budget_total_minor: number; currency: string }>;
        const webMonthRows = db
          .prepare(`
            SELECT wc.budget_total_minor, wc.currency
            FROM web_campaigns wc
            LEFT JOIN campaigns c ON c.id = wc.campaign_id
            WHERE COALESCE(wc.client_id, c.client_id) = ?
              AND substr(wc.created_at, 1, 7) = ?
              AND wc.status IN ('active', 'completed', 'paused')
          `)
          .all(clientRow.id, monthPrefix) as Array<{ budget_total_minor: number; currency: string }>;
        const clientCurr = clientRow.currency || String(params.currency || 'XOF');
        const allocatedMinor = [...socialMonthRows, ...webMonthRows].reduce(
          (sum, r) => sum + convertCurrencyMinor(Number(r.budget_total_minor || 0), String(r.currency || clientCurr), clientCurr),
          0
        );
        const requestedMinorInClientCurr = convertCurrencyMinor(
          Math.max(500, Math.round(Number(params.budgetTotalMinor || 0))),
          String(params.currency || 'XOF'),
          clientCurr
        );
        if (allocatedMinor + requestedMinorInClientCurr > capMinor) {
          throw new Error(
            `Plafond mensuel dépassé pour le client ${clientRow.name} (${allocatedMinor.toLocaleString('fr-FR')} + ${requestedMinorInClientCurr.toLocaleString('fr-FR')} > ${capMinor.toLocaleString('fr-FR')} ${clientCurr}).`
          );
        }
      }
    }
  }

  const creativeMediaType: WebAdMediaType =
    params.creativeMediaType &&
    ['image', 'video', 'audio', 'text_native', 'rich_media', 'interstitial_pop', 'local_offer'].includes(params.creativeMediaType)
      ? params.creativeMediaType
      : 'image';
  const videoUrl = params.videoUrl ? normalizeAssetUrl(params.videoUrl) || '' : '';
  const audioUrl = params.audioUrl ? normalizeAssetUrl(params.audioUrl) || '' : '';
  const brandLogoUrl = params.brandLogoUrl ? normalizeAssetUrl(params.brandLogoUrl) || '' : '';

  if (creativeMediaType === 'video' && !videoUrl) {
    throw new Error('Une URL vidéo valide (MP4/WebM) est requise pour une annonce Vidéo.');
  }
  if (creativeMediaType === 'audio' && !audioUrl) {
    throw new Error('Une URL audio valide (MP3/AAC) est requise pour une annonce Audio.');
  }

  const modCheck = detectCampaignModeration({
    title: String(params.title || ''),
    headline: String(params.headline || params.title || ''),
    bodyText: String(params.bodyText || ''),
    destinationUrl: dest,
    adCategory: String(params.adCategory || 'ecommerce'),
    sensitivityLevel: params.sensitivityLevel || 'standard',
  });

  const id = randomUUID();
  const ts = nowIso();
  const pricingMode = params.pricingMode === 'both_auto' ? 'both_auto' : 'manual';
  const billingModel: WebBillingModel =
    params.billingModel && ['CPM', 'vCPM', 'CPC', 'CPA', 'CPL', 'CPV', 'CPD', 'FORFAIT'].includes(params.billingModel)
      ? params.billingModel
      : 'CPM';

  const campCurrency = String(params.currency || 'XOF').toUpperCase().slice(0, 6);
  const currPolicy = getCurrencyPricingPolicy(campCurrency);
  const minCurrencyBudget = Math.max(currPolicy.minorFactor, Math.round(currPolicy.promoMinPayoutMinor || 0));
  const minCurrencyDaily = Math.max(1, Math.round(minCurrencyBudget / 2));

  const budgetTotal = Math.max(minCurrencyBudget, Math.round(Number(params.budgetTotalMinor || 0)));
  const budgetDaily = Math.max(minCurrencyDaily, Math.min(budgetTotal, Math.round(Number(params.budgetDailyMinor || budgetTotal / 5))));

  const defaultBid =
    billingModel === 'CPC'
      ? Math.max(currPolicy.minorFactor, Math.round(currPolicy.minCpcMinor))
      : billingModel === 'CPV'
        ? Math.max(1, Math.round(currPolicy.minCpvMinor))
        : billingModel === 'CPL'
          ? Math.max(currPolicy.minorFactor, Math.round(currPolicy.minCpcMinor * 5))
          : billingModel === 'CPA'
            ? Math.max(currPolicy.minorFactor, Math.round(currPolicy.minCpcMinor * 15))
            : billingModel === 'vCPM'
              ? Math.max(currPolicy.minorFactor, Math.round(currPolicy.minCpmMinor / 2))
              : Math.max(currPolicy.minorFactor, Math.round(currPolicy.minCpmMinor / 4));
  const bid = Math.max(1, Math.round(Number(params.bidMinor || defaultBid)));

  const dealKind =
    params.dealKind && ['standard', 'direct_deal', 'sponsorship'].includes(params.dealKind)
      ? params.dealKind
      : 'standard';

  const targetSiteCategories = cleanStringList(params.targetSiteCategories, ['ALL'], 20);
  const targetLanguages = cleanStringList(params.targetLanguages, ['ALL'], 10, true).map((l) => (l === 'all' ? 'ALL' : l));
  const targetDevices =
    params.targetDevices && ['all', 'mobile', 'desktop'].includes(params.targetDevices) ? params.targetDevices : 'all';
  const targetOs = cleanStringList(params.targetOs, ['ALL'], 10).map((o) => (o.toUpperCase() === 'ALL' ? 'ALL' : o.toLowerCase()));
  const minSiteQualityScore = Math.max(0, Math.min(100, Math.round(Number(params.minSiteQualityScore ?? 50))));
  const excludedDomains = cleanStringList(params.excludedDomains, [], 50, true).map((d) => normalizeDomain(d) || d);
  const frequencyCapPerDay = Math.max(0, Math.min(100, Math.round(Number(params.frequencyCapPerDay ?? 0))));
  const campaignStatus = modCheck.moderationStatus === 'pending_review' ? 'paused' : 'active';
  const dealStatus = campaignStatus === 'active' ? 'active' : 'paused';

  let reservedDealPlacement: Record<string, unknown> | undefined;
  let reservedDealDurationDays = 7;

  withTransaction((database) => {
    if (!params.skipPayment) {
      const advWalletId = ensureUserWallet('advertiser', params.advertiserUserId, campCurrency);
      const wBal = database
        .prepare('SELECT available_minor FROM wallets WHERE id = ?')
        .get(advWalletId) as { available_minor?: number } | undefined;
      const currentAvailable = Number(wBal?.available_minor || 0);
      if (currentAvailable < budgetTotal) {
        throw new WebAdsInsufficientWalletError({
          requiredAmountMinor: budgetTotal,
          availableMinor: currentAvailable,
          currency: campCurrency,
        });
      }
    }

    if (params.targetPlacementId && (dealKind === 'direct_deal' || dealKind === 'sponsorship')) {
      reservedDealPlacement = database
        .prepare('SELECT * FROM web_placements WHERE id = ?')
        .get(params.targetPlacementId) as Record<string, unknown> | undefined;
      if (reservedDealPlacement) {
        const overlappingDeal = database
          .prepare(
            `SELECT id, ends_at FROM web_deals
             WHERE placement_id = ? AND status = 'active' AND ends_at > ?
             LIMIT 1`
          )
          .get(params.targetPlacementId, ts) as { id: string; ends_at: string } | undefined;
        if (overlappingDeal) {
          throw new Error(
            `Cet emplacement Web est déjà réservé jusqu’au ${overlappingDeal.ends_at.slice(0, 10)}. Choisissez un autre emplacement ou attendez sa libération.`
          );
        }
        const minDealPrice = Number(reservedDealPlacement.direct_deal_price_minor || 0);
        if (minDealPrice > 0 && budgetTotal < minDealPrice) {
          throw new Error(
            `Budget insuffisant pour cet emplacement en ${dealKind === 'sponsorship' ? 'Sponsoring' : 'Direct Deal'} (minimum requis : ${minDealPrice.toLocaleString('fr-FR')} ${String(reservedDealPlacement.currency || campCurrency)}).`
          );
        }
        reservedDealDurationDays = Math.max(1, Number(reservedDealPlacement.direct_deal_duration_days || 7));
      }
    }

    database.prepare(`
      INSERT INTO web_campaigns (
        id, campaign_id, client_id, advertiser_user_id, title, objective, destination_url,
        ad_category, sensitivity_level, creative_media_type, video_url, audio_url, media_duration_sec,
        brand_name, brand_logo_url, pricing_mode, billing_model, bid_minor, budget_total_minor, budget_daily_minor,
        budget_spent_minor, currency, country_codes_json, formats_json,
        target_site_categories_json, target_languages_json, target_devices, target_os_json,
        min_site_quality_score, excluded_domains_json, frequency_cap_per_day,
        starts_at, ends_at, utm_campaign, conversion_goal, moderation_status, moderation_note,
        target_placement_id, headline, body_text, cta_label, image_url, studio_asset_id, deal_kind, status,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      params.campaignId || null,
      resolvedClientId,
      params.advertiserUserId,
      String(params.title || 'Campagne Web').trim().slice(0, 120),
      String(params.objective || 'traffic').slice(0, 40),
      dest,
      modCheck.adCategory,
      modCheck.sensitivityLevel,
      creativeMediaType,
      videoUrl,
      audioUrl,
      Math.max(0, Math.min(600, Math.round(Number(params.mediaDurationSec || 0)))),
      String(params.brandName || '').trim().slice(0, 80),
      brandLogoUrl,
      pricingMode,
      billingModel,
      bid,
      budgetTotal,
      budgetDaily,
      campCurrency,
      JSON.stringify(params.countryCodes?.length ? params.countryCodes.map((c) => c.toUpperCase().slice(0, 2)) : ['BJ']),
      JSON.stringify(params.formats?.length ? params.formats : ['banner', 'native']),
      JSON.stringify(targetSiteCategories),
      JSON.stringify(targetLanguages),
      targetDevices,
      JSON.stringify(targetOs),
      minSiteQualityScore,
      JSON.stringify(excludedDomains),
      frequencyCapPerDay,
      params.startsAt || null,
      params.endsAt || null,
      String(params.utmCampaign || '').trim().slice(0, 80),
      String(params.conversionGoal || 'page_view').slice(0, 40),
      modCheck.moderationStatus,
      modCheck.moderationNote,
      params.targetPlacementId || null,
      String(params.headline || params.title).trim().slice(0, 100),
      String(params.bodyText || '').trim().slice(0, 180),
      String(params.ctaLabel || 'Découvrir').trim().slice(0, 28),
      String(params.imageUrl || '').trim().slice(0, 500),
      params.studioAssetId || null,
      dealKind,
      campaignStatus,
      ts,
      ts
    );

    if (reservedDealPlacement) {
      const ends = new Date(Date.now() + reservedDealDurationDays * 86_400_000).toISOString();
      database.prepare(`
        INSERT INTO web_deals (
          id, placement_id, website_id, publisher_user_id, advertiser_user_id,
          web_campaign_id, deal_type, price_minor, currency, duration_days,
          status, starts_at, ends_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        randomUUID(),
        String(reservedDealPlacement.id),
        String(reservedDealPlacement.website_id),
        String(reservedDealPlacement.publisher_user_id),
        params.advertiserUserId,
        id,
        dealKind,
        Math.max(budgetTotal, Number(reservedDealPlacement.direct_deal_price_minor || 0)),
        String(reservedDealPlacement.currency || campCurrency),
        reservedDealDurationDays,
        dealStatus,
        ts,
        ends,
        ts,
        ts
      );
    }

    if (!params.skipPayment) {
      try {
        reserveCampaignBudget({
          advertiserUserId: params.advertiserUserId,
          campaignId: id,
          currency: campCurrency,
          amountMinor: budgetTotal,
        });
      } catch (reserveErr) {
        const errMsg = reserveErr instanceof Error ? reserveErr.message : String(reserveErr);
        console.error('[WhatsAds Web Escrow] Échec réservation budget campagne Web:', errMsg);
        throw reserveErr;
      }
    }
  });

  // Auto-register valid external landing page in Canonical Asset Registry for Genuis SEO tracking
  if (isTrackableExternalWebUrl(dest)) {
    try {
      const lpHash = createHash('sha256')
        .update(`${params.advertiserUserId}|${dest}`)
        .digest('hex')
        .slice(0, 12);
      registerOrUpdateCanonicalAsset({
        canonicalSiteId: `wa_lp_web_${lpHash}`,
        assetKind: 'landing_page',
        ownerUserId: params.advertiserUserId,
        label: String(params.title || dest).trim().slice(0, 120),
        url: dest,
        countryCode: (params.countryCodes?.[0] || 'BJ').toUpperCase().slice(0, 2),
        verificationStatus: 'pending',
        metadata: {
          source: 'web_campaign',
          webCampaignId: id,
        },
      });
    } catch {
      // Non-blocking: never prevent web campaign creation if SEO registry write fails
    }
  }

  if (reservedDealPlacement) {
    schedulePostgresTablesSync(['web_deals'], 600);
    try {
      sendNotification({
        userId: String(reservedDealPlacement.publisher_user_id),
        title: dealKind === 'sponsorship' ? 'Nouveau Sponsoring Web signé' : 'Nouveau Direct Deal Web signé',
        body: `Une campagne « ${String(params.title || 'Campagne Web').trim().slice(0, 80)} » a réservé votre emplacement Web pour ${reservedDealDurationDays} jour(s).`,
        linkView: 'web_monetization',
        dedupKey: `web_deal_created_${id}_${String(reservedDealPlacement.id)}`,
      });
    } catch (notifErr) {
      console.error('[WhatsAds Web Ads] Échec notification Direct Deal:', notifErr instanceof Error ? notifErr.message : notifErr);
    }
  }

  schedulePostgresTablesSync(['web_campaigns', 'wallets', 'ledger_transactions', 'ledger_entries'], 600);
  const created = db.prepare('SELECT * FROM web_campaigns WHERE id = ?').get(id) as Record<string, unknown>;
  return mapCampaign(created);
}

export function setWebCampaignStatus(
  campaignId: string,
  actorUserId: string,
  status: 'active' | 'paused' | 'completed' | 'cancelled' | 'stopped',
  options?: { isAdmin?: boolean }
): WebCampaignRecord {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM web_campaigns WHERE id = ?')
    .get(campaignId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Campagne Web introuvable.');
  const ownerUserId = String(row.advertiser_user_id || '');
  if (!options?.isAdmin && ownerUserId !== actorUserId) {
    let isOwningAgency = Boolean(
      row.client_id &&
        (db.prepare('SELECT owner_user_id FROM agency_clients WHERE id = ?').get(String(row.client_id)) as { owner_user_id?: string } | undefined)
          ?.owner_user_id === actorUserId
    );
    if (!isOwningAgency && row.campaign_id) {
      const parentCamp = db
        .prepare('SELECT client_id FROM campaigns WHERE id = ?')
        .get(String(row.campaign_id)) as { client_id?: string | null } | undefined;
      if (parentCamp?.client_id) {
        const clientRow = db
          .prepare('SELECT owner_user_id FROM agency_clients WHERE id = ?')
          .get(parentCamp.client_id) as { owner_user_id?: string } | undefined;
        isOwningAgency = Boolean(clientRow?.owner_user_id && clientRow.owner_user_id === actorUserId);
      }
    }
    if (!isOwningAgency) {
      throw new Error('Campagne Web introuvable.');
    }
  }
  const prevStatus = String(row.status || '');
  if (['completed', 'cancelled', 'stopped'].includes(prevStatus) && (status === 'active' || status === 'paused')) {
    throw new Error('Cette campagne Web est déjà clôturée ou arrêtée.');
  }
  if (status === 'active' && String(row.moderation_status || 'approved') !== 'approved') {
    throw new Error('Cette campagne nécessite une validation Admin avant d’être activée.');
  }
  const ts = nowIso();
  const isTerminal = status === 'completed' || status === 'cancelled' || status === 'stopped';
  db.prepare('UPDATE web_campaigns SET status = ?, updated_at = ? WHERE id = ?').run(status, ts, campaignId);

  // Sync linked web_deals status with campaign lifecycle
  if (status === 'paused') {
    db.prepare("UPDATE web_deals SET status = 'paused', updated_at = ? WHERE web_campaign_id = ? AND status = 'active'").run(
      ts,
      campaignId
    );
  } else if (status === 'active') {
    db.prepare("UPDATE web_deals SET status = 'active', updated_at = ? WHERE web_campaign_id = ? AND status = 'paused'").run(
      ts,
      campaignId
    );
  } else if (isTerminal) {
    const dealTerminalStatus = status === 'completed' ? 'completed' : 'cancelled';
    db.prepare(
      "UPDATE web_deals SET status = ?, updated_at = ? WHERE web_campaign_id = ? AND status IN ('active', 'paused')"
    ).run(dealTerminalStatus, ts, campaignId);
  }

  if (isTerminal && !['completed', 'cancelled', 'stopped'].includes(prevStatus)) {
    const unusedMinor = Math.max(0, Number(row.budget_total_minor || 0) - Number(row.budget_spent_minor || 0));
    if (unusedMinor > 0) {
      try {
        const released = releaseCampaignUnusedEscrow({
          advertiserUserId: ownerUserId,
          campaignId,
          currency: String(row.currency || 'XOF'),
          amountMinor: unusedMinor,
          seq: 1,
          actorUserId,
          reason: `Libération séquestre ${status === 'completed' ? 'fin' : 'arrêt'} de campagne Web ${String(row.title || campaignId)}`,
        });
        if (released.releasedMinor > 0) {
          schedulePostgresTablesSync(['wallets', 'ledger_transactions', 'ledger_entries'], 800);
          sendNotification({
            userId: ownerUserId,
            title: 'Séquestre Web libéré',
            body: `Campagne Web « ${String(row.title || campaignId)} » ${status === 'completed' ? 'clôturée' : 'arrêtée'} : ${released.releasedMinor.toLocaleString('fr-FR')} ${String(row.currency || 'XOF')} non dépensés restitués.`,
            linkView: 'web_ads',
            dedupKey: `web_camp_escrow_release_${campaignId}`,
          });
        }
      } catch (releaseErr) {
        const errMsg = releaseErr instanceof Error ? releaseErr.message : String(releaseErr);
        console.error('[WhatsAds Web Escrow] Échec libération séquestre:', errMsg);
      }
    }
  }

  schedulePostgresTablesSync(['web_campaigns', 'web_deals'], 600);
  const updated = db.prepare('SELECT * FROM web_campaigns WHERE id = ?').get(campaignId) as Record<string, unknown>;
  return mapCampaign(updated);
}

/**
 * Expires Web Campaigns past `ends_at` and expired `web_deals`, settling any delivered FORFAIT balance
 * before marking completed and releasing unused escrow back to the advertiser/agency wallet.
 */
export function processWebCampaignLifecycle(): { expiredCampaigns: number; expiredDeals: number; settledForfaitDeals: number } {
  const db = getDb();
  const now = nowIso();
  let expiredCampaigns = 0;
  let expiredDeals = 0;
  let settledForfaitDeals = 0;

  // 1. Close expired active/paused web_deals whose duration elapsed
  const dueDeals = db
    .prepare(`
      SELECT d.*, wc.billing_model, wc.budget_total_minor, wc.budget_spent_minor, wc.status AS camp_status,
             wc.currency AS camp_currency, COALESCE(w.revenue_share_bps, 7500) AS share_bps
      FROM web_deals d
      LEFT JOIN web_campaigns wc ON wc.id = d.web_campaign_id
      LEFT JOIN websites w ON w.id = d.website_id
      WHERE d.status IN ('active', 'paused') AND d.ends_at <= ?
    `)
    .all(now) as Array<Record<string, unknown>>;

  for (const deal of dueDeals) {
    const dealId = String(deal.id);
    const webCampId = deal.web_campaign_id ? String(deal.web_campaign_id) : null;
    if (
      webCampId &&
      String(deal.billing_model || '') === 'FORFAIT' &&
      String(deal.camp_status || '') === 'active'
    ) {
      const remMinor = Math.max(0, Number(deal.budget_total_minor || 0) - Number(deal.budget_spent_minor || 0));
      const deliveredEv = db
        .prepare("SELECT COUNT(*) AS cnt FROM web_ad_events WHERE web_campaign_id = ? AND quality_status != 'blocked' AND is_preview = 0")
        .get(webCampId) as { cnt?: number } | undefined;
      if (remMinor > 0 && Number(deliveredEv?.cnt || 0) > 0) {
        const shareBps = Math.min(9500, Math.max(4000, Number(deal.share_bps || 7500)));
        const pubNet = Math.round((remMinor * shareBps) / 10_000);
        const comm = Math.max(0, remMinor - pubNet);
        try {
          settleBillableWebAdEvent({
            eventId: `forfait_close_${dealId}`,
            advertiserUserId: String(deal.advertiser_user_id),
            publisherUserId: String(deal.publisher_user_id),
            currency: String(deal.camp_currency || deal.currency || 'XOF'),
            grossSpendMinor: remMinor,
            commissionMinor: comm,
            publisherNetMinor: pubNet,
          });
          db.prepare('UPDATE web_campaigns SET budget_spent_minor = budget_spent_minor + ?, updated_at = ? WHERE id = ?').run(
            remMinor,
            now,
            webCampId
          );
          settledForfaitDeals += 1;
        } catch (err) {
          console.error('[WhatsAds Web Lifecycle] Échec règlement final FORFAIT deal:', err instanceof Error ? err.message : err);
        }
      }
    }
    db.prepare("UPDATE web_deals SET status = 'completed', updated_at = ? WHERE id = ?").run(now, dealId);
    expiredDeals += 1;
    if (webCampId && ['active', 'paused'].includes(String(deal.camp_status || ''))) {
      try {
        setWebCampaignStatus(webCampId, String(deal.advertiser_user_id), 'completed', { isAdmin: true });
        expiredCampaigns += 1;
      } catch {}
    }
  }

  // 2. Complete any web_campaigns past ends_at
  const dueCampaigns = db
    .prepare(`
      SELECT id, advertiser_user_id
      FROM web_campaigns
      WHERE status IN ('active', 'paused') AND ends_at IS NOT NULL AND ends_at <= ?
    `)
    .all(now) as Array<{ id: string; advertiser_user_id: string }>;

  for (const wc of dueCampaigns) {
    try {
      setWebCampaignStatus(wc.id, wc.advertiser_user_id, 'completed', { isAdmin: true });
      expiredCampaigns += 1;
    } catch {}
  }

  if (expiredCampaigns > 0 || expiredDeals > 0 || settledForfaitDeals > 0) {
    schedulePostgresTablesSync(['web_campaigns', 'web_deals', 'wallets', 'ledger_transactions', 'ledger_entries'], 600);
  }
  return { expiredCampaigns, expiredDeals, settledForfaitDeals };
}

// =============================================================================
// Ad Selection Engine (Strict Brand-Safety, Media, Geo, Device & Cap Filtering)
// =============================================================================
function normalizeEcpm(c: WebCampaignRecord): number {
  if (c.billingModel === 'CPM' || c.billingModel === 'vCPM') return c.bidMinor;
  if (c.billingModel === 'CPC') return Math.round(c.bidMinor * 0.015 * 1000);
  if (c.billingModel === 'CPV') return Math.round(c.bidMinor * 0.25 * 1000);
  if (c.billingModel === 'CPL') return Math.round(c.bidMinor * 0.004 * 1000);
  if (c.billingModel === 'CPA') return Math.round(c.bidMinor * 0.0015 * 1000);
  return c.bidMinor;
}

function detectDeviceAndOs(userAgent: string): { device: 'mobile' | 'desktop'; os: string } {
  const ua = userAgent || '';
  const device: 'mobile' | 'desktop' = /mobile|android|iphone|ipad|ipod/i.test(ua) ? 'mobile' : 'desktop';
  let os = 'unknown';
  if (/android/i.test(ua)) os = 'android';
  else if (/iphone|ipad|ipod/i.test(ua)) os = 'ios';
  else if (/windows/i.test(ua)) os = 'windows';
  else if (/mac os x|macintosh/i.test(ua)) os = 'macos';
  else if (/linux/i.test(ua)) os = 'linux';
  return { device, os };
}

function isCampaignCompatible(params: {
  campaign: WebCampaignRecord;
  website: WebsiteRecord;
  placement: WebPlacementRecord;
  policy: WebAdsGlobalPolicy;
  visitorCountry: string;
  visitorDevice: 'mobile' | 'desktop';
  visitorOs: string;
  visitorIpHash: string | null;
  isPreview: boolean;
  nowIsoStr: string;
}): boolean {
  const { campaign: c, website: w, placement: p, policy, visitorCountry, visitorDevice, visitorOs, visitorIpHash, isPreview, nowIsoStr } = params;

  // 1. Moderation & global platform policy
  if (!isPreview && c.moderationStatus !== 'approved') return false;
  if (c.moderationStatus === 'rejected') return false;
  if (policy.globallyBlockedCategories.includes(c.adCategory)) return false;
  if ((c.adCategory === 'adult_18' || c.sensitivityLevel === 'adult_18_plus') && !policy.allowAdult18Globally) return false;
  if (c.adCategory === 'gambling' && !policy.allowGamblingGlobally) return false;

  // 2. Campaign schedule window & daily budget cap
  if (!isPreview) {
    if (c.startsAt && c.startsAt > nowIsoStr) return false;
    if (c.endsAt && c.endsAt < nowIsoStr) return false;
    if (c.budgetDailyMinor > 0 && getWebCampaignSpentTodayMinor(getDb(), c.id) >= c.budgetDailyMinor) {
      return false;
    }
  }

  // 3. Publisher Website & Placement Content Category Rules (Allowlist / Blocklist)
  const blockedCats = new Set([...w.blockedAdCategories, ...p.blockedAdCategories]);
  if (blockedCats.has(c.adCategory)) return false;
  if (c.sensitivityLevel === 'adult_18_plus' && (blockedCats.has('adult_18') || w.ageRating === 'general')) {
    return false;
  }
  if (w.categoryFilterMode === 'allowlist' && w.allowedAdCategories.length > 0 && !w.allowedAdCategories.includes(c.adCategory)) {
    return false;
  }

  // 4. Publisher Website & Placement Blocked Domains & Keywords
  const destHost = normalizeDomain(c.destinationUrl);
  if (destHost && w.blockedDomains.some((bd) => destHost === bd || destHost.endsWith(`.${bd}`))) {
    return false;
  }
  if (w.blockedKeywords.length > 0) {
    const adText = `${c.headline} ${c.bodyText} ${c.brandName} ${c.destinationUrl}`.toLowerCase();
    if (w.blockedKeywords.some((kw) => kw && adText.includes(kw))) return false;
  }

  // 5. Accepted Media Types (Placement override or Website rule)
  const acceptedMedia = p.acceptedMediaTypes.length > 0 ? p.acceptedMediaTypes : w.allowedMediaTypes;
  if (acceptedMedia.length > 0 && !acceptedMedia.includes(c.creativeMediaType)) {
    return false;
  }

  // 6. Placement Format & Target Placement
  if (c.targetPlacementId && c.targetPlacementId !== p.id) return false;
  if (!c.formats.includes('ALL') && !c.formats.includes(p.format)) return false;

  // 7. Device & OS Targeting
  if (p.allowedDevices !== 'all' && p.allowedDevices !== visitorDevice) return false;
  if (c.targetDevices !== 'all' && c.targetDevices !== visitorDevice) return false;
  if (!c.targetOs.includes('ALL') && visitorOs !== 'unknown' && !c.targetOs.includes(visitorOs)) return false;

  // 8. Geo & Language Targeting
  if (!isPreview) {
    const cc = visitorCountry.toUpperCase();
    if (!c.countryCodes.includes('ALL') && !c.countryCodes.includes(cc)) return false;
  }
  const siteLangs = new Set([w.language.toLowerCase(), ...w.languages.map((l) => l.toLowerCase())]);
  if (!c.targetLanguages.includes('ALL') && !c.targetLanguages.some((l) => siteLangs.has(l.toLowerCase()))) {
    return false;
  }

  // 9. Advertiser Site Quality, Site Category & Domain Exclusions
  if (w.qualityScore < c.minSiteQualityScore) return false;
  if (!c.targetSiteCategories.includes('ALL') && !c.targetSiteCategories.includes(w.category)) return false;
  if (c.excludedDomains.some((ed) => w.domain === ed || w.domain.endsWith(`.${ed}`))) return false;

  // 10. Frequency Cap (24h per IP hash)
  if (!isPreview && visitorIpHash && (c.frequencyCapPerDay > 0 || p.frequencyCapPerUserDay > 0)) {
    const db = getDb();
    const since24h = new Date(Date.now() - 86_400_000).toISOString();
    if (c.frequencyCapPerDay > 0) {
      const cnt = (
        db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM web_ad_events WHERE event_type = 'web_ad_impression' AND ip_hash = ? AND web_campaign_id = ? AND created_at >= ?"
          )
          .get(visitorIpHash, c.id, since24h) as { cnt?: number }
      )?.cnt;
      if (Number(cnt || 0) >= c.frequencyCapPerDay) return false;
    }
    if (p.frequencyCapPerUserDay > 0) {
      const cntP = (
        db
          .prepare(
            "SELECT COUNT(*) AS cnt FROM web_ad_events WHERE event_type = 'web_ad_impression' AND ip_hash = ? AND placement_id = ? AND created_at >= ?"
          )
          .get(visitorIpHash, p.id, since24h) as { cnt?: number }
      )?.cnt;
      if (Number(cntP || 0) >= p.frequencyCapPerUserDay) return false;
    }
  }

  return true;
}

export function selectAdForPlacement(params: {
  placementKey: string;
  baseUrl: string;
  isPreview?: boolean;
  countryCode?: string;
  userAgent?: string;
  visitorIp?: string;
}): ServedAdPayload | null {
  const db = getDb();
  const pRow = db
    .prepare(`SELECT * FROM web_placements WHERE placement_key = ?`)
    .get(params.placementKey) as Record<string, unknown> | undefined;
  if (!pRow) return null;

  const wRow = db
    .prepare(`SELECT * FROM websites WHERE id = ?`)
    .get(String(pRow.website_id)) as Record<string, unknown> | undefined;
  if (!wRow) return null;

  const placement = mapPlacement(pRow);
  const website = mapWebsite(wRow);
  const policy = getWebAdsGlobalPolicy();
  const requestId = `req_${randomUUID().slice(0, 16)}`;
  const isPreview = Boolean(params.isPreview);
  const now = nowIso();
  const visitorCountry = (params.countryCode || website.countryCode || 'BJ').toUpperCase().slice(0, 2);
  const { device: visitorDevice, os: visitorOs } = detectDeviceAndOs(params.userAgent || '');
  const visitorIpHash = params.visitorIp ? hashValue(params.visitorIp) : null;
  const effectiveAutoplay: AudioAutoplayPolicy =
    placement.autoplayPolicy !== 'inherit' ? placement.autoplayPolicy : website.audioAutoplayPolicy;

  const canServeCampaigns = isPreview || (website.status === 'active' && placement.active);

  if (canServeCampaigns) {
    // 1 & 2. Sponsorship / Direct Deal active reservation for this placement
    const dealRows = db
      .prepare(`
        SELECT c.*
        FROM web_deals d
        INNER JOIN web_campaigns c ON c.id = d.web_campaign_id
        WHERE d.placement_id = ? AND d.status = 'active' AND d.ends_at >= ?
          AND c.status = 'active' AND c.budget_spent_minor < c.budget_total_minor
        ORDER BY CASE d.deal_type WHEN 'sponsorship' THEN 1 ELSE 2 END ASC, d.created_at DESC
        LIMIT 5
      `)
      .all(placement.id, now) as Array<Record<string, unknown>>;

    for (const dealRow of dealRows) {
      const c = mapCampaign(dealRow);
      if (
        isCampaignCompatible({
          campaign: c,
          website,
          placement,
          policy,
          visitorCountry,
          visitorDevice,
          visitorOs,
          visitorIpHash,
          isPreview,
          nowIsoStr: now,
        })
      ) {
        return {
          requestId,
          placementKey: placement.placementKey,
          format: placement.format,
          creativeMediaType: c.creativeMediaType,
          adCategory: c.adCategory,
          sensitivityLevel: c.sensitivityLevel,
          width: placement.width,
          height: placement.height,
          isResponsive: placement.isResponsive,
          themeMode: placement.themeMode,
          autoplayPolicy: effectiveAutoplay,
          isPreview,
          isFallbackLocalOffer: false,
          sourcePriority: c.dealKind === 'sponsorship' ? 'sponsorship' : 'direct_deal',
          webCampaignId: c.id,
          brandName: c.brandName || c.title,
          brandLogoUrl: c.brandLogoUrl,
          headline: c.headline,
          bodyText: c.bodyText,
          ctaLabel: c.ctaLabel,
          imageUrl: c.imageUrl,
          videoUrl: c.videoUrl,
          audioUrl: c.audioUrl,
          mediaDurationSec: c.mediaDurationSec,
          utmCampaign: c.utmCampaign,
          destinationUrl: c.destinationUrl,
          sponsorBadge: c.dealKind === 'sponsorship' ? 'Sponsorisé' : 'Annonce directe',
        };
      }
    }

    // 3. Open Auction First-Price normalized by eCPM (strict filtering + floor_cpm_minor)
    const candidates = (
      db
        .prepare(`
          SELECT * FROM web_campaigns
          WHERE status = 'active' AND budget_spent_minor < budget_total_minor
          ORDER BY bid_minor DESC
          LIMIT 60
        `)
        .all() as Array<Record<string, unknown>>
    ).map(mapCampaign);

    const eligible = candidates
      .filter((c) => {
        if (!isCampaignCompatible({
          campaign: c,
          website,
          placement,
          policy,
          visitorCountry,
          visitorDevice,
          visitorOs,
          visitorIpHash,
          isPreview,
          nowIsoStr: now,
        })) {
          return false;
        }
        const ecpmInPlacementCurrency = convertCurrencyMinor(
          normalizeEcpm(c),
          c.currency || 'XOF',
          placement.currency || 'XOF'
        );
        return ecpmInPlacementCurrency >= placement.floorCpmMinor || isPreview;
      })
      .sort(
        (a, b) =>
          convertCurrencyMinor(normalizeEcpm(b), b.currency || 'XOF', placement.currency || 'XOF') -
          convertCurrencyMinor(normalizeEcpm(a), a.currency || 'XOF', placement.currency || 'XOF')
      );

    if (eligible.length > 0) {
      const winner = eligible[0];
      return {
        requestId,
        placementKey: placement.placementKey,
        format: placement.format,
        creativeMediaType: winner.creativeMediaType,
        adCategory: winner.adCategory,
        sensitivityLevel: winner.sensitivityLevel,
        width: placement.width,
        height: placement.height,
        isResponsive: placement.isResponsive,
        themeMode: placement.themeMode,
        autoplayPolicy: effectiveAutoplay,
        isPreview,
        isFallbackLocalOffer: false,
        sourcePriority: 'open_auction_first_price',
        webCampaignId: winner.id,
        brandName: winner.brandName || winner.title,
        brandLogoUrl: winner.brandLogoUrl,
        headline: winner.headline,
        bodyText: winner.bodyText,
        ctaLabel: winner.ctaLabel,
        imageUrl: winner.imageUrl,
        videoUrl: winner.videoUrl,
        audioUrl: winner.audioUrl,
        mediaDurationSec: winner.mediaDurationSec,
        utmCampaign: winner.utmCampaign,
        destinationUrl: winner.destinationUrl,
        sponsorBadge: winner.brandName ? `Annonce · ${winner.brandName}` : 'Annonce WhatsAds',
      };
    }
  }

  // 4. Fallback behavior configured by publisher
  const cleanBase = params.baseUrl.replace(/\/+$/, '');
  if (!isPreview && website.fallbackBehavior === 'collapse') {
    return {
      requestId,
      placementKey: placement.placementKey,
      format: placement.format,
      creativeMediaType: 'text_native',
      adCategory: 'ecommerce',
      sensitivityLevel: 'standard',
      width: placement.width,
      height: placement.height,
      isResponsive: placement.isResponsive,
      themeMode: placement.themeMode,
      autoplayPolicy: effectiveAutoplay,
      isCollapsed: true,
      fallbackBehavior: 'collapse',
      isPreview,
      isFallbackLocalOffer: true,
      sourcePriority: 'local_commerce_fallback',
      webCampaignId: null,
      brandName: '',
      brandLogoUrl: '',
      headline: '',
      bodyText: '',
      ctaLabel: '',
      imageUrl: '',
      videoUrl: '',
      audioUrl: '',
      mediaDurationSec: 0,
      utmCampaign: '',
      destinationUrl: `${cleanBase}/`,
      sponsorBadge: '',
    };
  }

  const localOfferAllowed =
    website.fallbackBehavior === 'local_commerce' &&
    !website.blockedAdCategories.includes('local_commerce') &&
    website.allowedMediaTypes.includes('local_offer');

  if (localOfferAllowed) {
    const localBiz = db
      .prepare(`
        SELECT id, slug, business_name, tagline, category, city, cover_image_url
        FROM businesses
        WHERE status = 'published'
        ORDER BY CASE WHEN country_code = ? THEN 0 ELSE 1 END, updated_at DESC
        LIMIT 1
      `)
      .get(website.countryCode || 'BJ') as Record<string, unknown> | undefined;

    if (localBiz) {
      if (!isPreview && localBiz.id) {
        recordBusinessFallbackImpression(String(localBiz.id));
      }
      return {
        requestId,
        placementKey: placement.placementKey,
        format: placement.format,
        creativeMediaType: 'local_offer',
        adCategory: 'local_commerce',
        sensitivityLevel: 'standard',
        width: placement.width,
        height: placement.height,
        isResponsive: placement.isResponsive,
        themeMode: placement.themeMode,
        autoplayPolicy: effectiveAutoplay,
        fallbackBehavior: 'local_commerce',
        isPreview,
        isFallbackLocalOffer: true,
        sourcePriority: 'local_commerce_fallback',
        webCampaignId: null,
        brandName: String(localBiz.business_name),
        brandLogoUrl: '',
        headline: String(localBiz.business_name),
        bodyText: String(localBiz.tagline || `${localBiz.category} à ${localBiz.city}`),
        ctaLabel: 'Voir la vitrine',
        imageUrl: String(localBiz.cover_image_url || ''),
        videoUrl: '',
        audioUrl: '',
        mediaDurationSec: 0,
        utmCampaign: 'local_commerce_fallback',
        destinationUrl: `${cleanBase}/vitrine/${encodeURIComponent(String(localBiz.slug))}`,
        sponsorBadge: 'Commerce local',
      };
    }
  }

  // Safe default house promo (strictly non-billable)
  const cfg = getAdminSiteSettings();
  return {
    requestId,
    placementKey: placement.placementKey,
    format: placement.format,
    creativeMediaType: 'text_native',
    adCategory: 'tech_saas',
    sensitivityLevel: 'standard',
    width: placement.width,
    height: placement.height,
    isResponsive: placement.isResponsive,
    themeMode: placement.themeMode,
    autoplayPolicy: effectiveAutoplay,
    fallbackBehavior: website.fallbackBehavior,
    isPreview,
    isFallbackLocalOffer: true,
    sourcePriority: 'local_commerce_fallback',
    webCampaignId: null,
    brandName: cfg.siteName,
    brandLogoUrl: '',
    headline: `${cfg.siteName} — Publicité Locale & Web`,
    bodyText: 'Diffusez vos campagnes sur les meilleurs sites et créateurs locaux.',
    ctaLabel: 'Découvrir',
    imageUrl: '',
    videoUrl: '',
    audioUrl: '',
    mediaDurationSec: 0,
    utmCampaign: 'whatsads_house',
    destinationUrl: `${cleanBase}/`,
    sponsorBadge: 'Partenaire WhatsAds',
  };
}

// =============================================================================
// Quality Shield Web (Anti-Bot, Boost & Click-Farm Detection, Anti-VPN, Sanctions)
// =============================================================================
export type WebAdEventType =
  | 'web_ad_impression'
  | 'web_ad_viewable_impression'
  | 'web_ad_click'
  | 'web_lead'
  | 'web_signup'
  | 'web_purchase'
  | 'web_whatsapp_click'
  | 'web_phone_click'
  | 'web_conversion_validated';

const WEB_BOT_UA_RE =
  /bot|crawler|spider|headless|phantom|selenium|playwright|puppeteer|curl|wget|python-requests|httpclient|scrapy|go-http-client|lighthouse|pagespeed/i;

function enforceWebBotAndBoostSanction(params: {
  websiteId: string;
  domain: string;
  publisherUserId: string;
  webCampaignId?: string | null;
  reasonCode: string;
  reasonLabel: string;
  ip: string;
  ipHash: string;
  userAgent: string;
  countryCode: string;
  ispOrAsn?: string | null;
  latencyMs?: number | null;
  webrtcLeak?: boolean;
  browserTimezone?: string | null;
  browserLocale?: string | null;
  headers?: IncomingHttpHeaders;
}) {
  const db = getDb();
  const ts = nowIso();
  const policy = getWebAdsGlobalPolicy();

  // Log fraud alert visible in Admin Fraud Queue & Publisher Web Alerts
  db.prepare(`
    INSERT INTO fraud_alerts (id, severity, alert_type, campaign_id, user_id, details_json, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'open', ?)
  `).run(
    randomUUID(),
    params.reasonCode.includes('BOOST') || params.reasonCode.includes('VPN') ? 'high' : 'medium',
    params.reasonCode,
    params.webCampaignId || null,
    params.publisherUserId,
    JSON.stringify({
      domain: params.domain,
      websiteId: params.websiteId,
      publisherUserId: params.publisherUserId,
      reason: params.reasonLabel,
      ipMasked: maskIpForLegalAudit(params.ip),
      ipHash: params.ipHash,
      countryCode: params.countryCode,
      userAgent: params.userAgent.slice(0, 160),
    }),
    ts
  );

  // Record cryptographic legal forensic dossier incident
  recordForensicIncident({
    userId: params.publisherUserId,
    userRole: 'publisher',
    actorType: 'visitor',
    subscriberRef: `WEB-${params.ipHash.slice(0, 10)}`,
    campaignId: params.webCampaignId || null,
    channelType: 'web_ads',
    sourceModule: 'web_quality_shield',
    incidentCategory: params.reasonCode.includes('BOOST') ? 'artificial_boost_traffic' : 'bot_or_vpn_traffic',
    methodCode: params.reasonCode,
    severity: params.reasonCode.includes('BOOST') ? 'high' : 'medium',
    actionTaken: 'blocked_zero_payout_sanction_evaluated',
    cause: `${params.domain} : ${params.reasonLabel}`,
    reason: 'Trafic bot/boost neutralisé à 0 FCFA et soumis aux règles d’avertissement/sanction.',
    financialImpactMinor: 0,
    ipAddress: params.ip,
    ipHash: params.ipHash,
    countryDetected: params.countryCode,
    ispOrAsn: params.ispOrAsn || null,
    browserTimezone: params.browserTimezone || null,
    browserLocale: params.browserLocale || null,
    latencyMs: params.latencyMs ?? null,
    webrtcLeak: Boolean(params.webrtcLeak),
    userAgent: params.userAgent,
    requestPath: '/api/v1/web-ads/track',
    httpStatus: 200,
    headers: params.headers,
  });

  // Increment strike counter on the website
  db.prepare(`
    UPDATE websites
    SET bot_strike_count = COALESCE(bot_strike_count, 0) + 1,
        updated_at = ?
    WHERE id = ?
  `).run(ts, params.websiteId);

  const updatedRow = db
    .prepare('SELECT bot_strike_count, sanction_status, status FROM websites WHERE id = ?')
    .get(params.websiteId) as { bot_strike_count?: number; sanction_status?: string; status?: string } | undefined;

  const strikes = Number(updatedRow?.bot_strike_count || 1);
  const currentSanction = String(updatedRow?.sanction_status || 'none');

  if (strikes >= policy.autoBotSuspendThreshold && currentSanction !== 'suspended' && currentSanction !== 'banned') {
    db.prepare(`
      UPDATE websites
      SET sanction_status = 'suspended', status = 'suspended', last_bot_sanction_at = ?,
          last_check_note = ?, updated_at = ?
      WHERE id = ?
    `).run(
      ts,
      `Suspension automatique anti-bot/boost (${strikes} infractions détectées — trafic payé 0 FCFA).`,
      ts,
      params.websiteId
    );
    applyPublisherSanction({
      publisherUserId: params.publisherUserId,
      campaignId: params.webCampaignId || undefined,
      sanctionType: 'temporary_ban',
      severityLevel: 3,
      reason: `[WhatsAds Web Shield] Site ${params.domain} suspendu automatiquement après ${strikes} incidents bots/boost (${params.reasonLabel}). Paiement 0 FCFA.`,
      automatic: true,
    });
  } else if (strikes >= policy.autoBotFreezeThreshold && currentSanction !== 'payout_frozen' && currentSanction !== 'suspended' && currentSanction !== 'banned') {
    db.prepare(`
      UPDATE websites
      SET sanction_status = 'payout_frozen', last_bot_sanction_at = ?,
          last_check_note = ?, updated_at = ?
      WHERE id = ?
    `).run(
      ts,
      `Paiements Web gelés à 0 FCFA pour trafic artificiel/boost ou bot répété (${strikes} détections).`,
      ts,
      params.websiteId
    );
    applyPublisherSanction({
      publisherUserId: params.publisherUserId,
      campaignId: params.webCampaignId || undefined,
      sanctionType: 'earnings_penalty',
      severityLevel: 2,
      reason: `[WhatsAds Web Shield] Gel des gains (0 FCFA) sur ${params.domain} après ${strikes} détections bot/boost (${params.reasonLabel}).`,
      automatic: true,
    });
  } else if (strikes >= policy.autoBotWarningThreshold && currentSanction === 'none') {
    db.prepare(`
      UPDATE websites
      SET sanction_status = 'warned', last_bot_sanction_at = ?,
          last_check_note = ?, updated_at = ?
      WHERE id = ?
    `).run(
      ts,
      `Avertissement anti-bot/boost émis (${strikes} événements bloqués à 0 FCFA).`,
      ts,
      params.websiteId
    );
    applyPublisherSanction({
      publisherUserId: params.publisherUserId,
      campaignId: params.webCampaignId || undefined,
      sanctionType: 'warning',
      severityLevel: 1,
      reason: `[WhatsAds Web Shield] Avertissement officiel sur ${params.domain} : ${strikes} tentatives bot/boost détectées (${params.reasonLabel}).`,
      automatic: true,
    });
  }
}

export function recordWebAdEvent(params: {
  requestId: string;
  placementKey: string;
  webCampaignId?: string | null;
  eventType: WebAdEventType;
  isPreview?: boolean;
  ip: string;
  userAgent: string;
  countryCode?: string;
  headers?: IncomingHttpHeaders;
  metadata?: Record<string, unknown>;
}): { accepted: boolean; qualityStatus: string; isBillable: boolean; reason?: string } {
  if (params.isPreview) {
    // STRICT PDF §21: preview mode NEVER bills advertisers or pays publishers
    return { accepted: true, qualityStatus: 'green', isBillable: false, reason: 'preview_non_billable' };
  }

  const db = getDb();
  const pRow = db
    .prepare(`
      SELECT p.id, p.website_id, p.publisher_user_id,
             w.domain, w.site_name, w.revenue_share_bps, w.country_code, w.status AS site_status,
             w.sanction_status, w.bot_strike_count, w.quality_score, w.verification_status
      FROM web_placements p
      INNER JOIN websites w ON w.id = p.website_id
      WHERE p.placement_key = ?
    `)
    .get(params.placementKey) as Record<string, unknown> | undefined;
  if (!pRow) return { accepted: false, qualityStatus: 'blocked', isBillable: false, reason: 'unknown_placement' };

  const meta = params.metadata && typeof params.metadata === 'object' ? params.metadata : {};
  const cleanIp = String(params.ip || '').trim().replace(/^::ffff:/i, '') || '0.0.0.0';
  const ipHash = hashValue(cleanIp);
  const uaHash = hashValue(params.userAgent || 'unknown');

  const tel = extractRequestTelemetry({
    headers: params.headers,
    userAgent: params.userAgent,
    fallbackCountryCode: params.countryCode || String(pRow.country_code || 'BJ'),
    explicitSource: 'web_ads',
    metadata: meta,
  });

  const vpnSignals = evaluateAdvancedAntiVpnSignals({
    ipAddress: cleanIp,
    headers: params.headers,
    browserTimezone: typeof meta.browserTimezone === 'string' ? meta.browserTimezone : null,
    browserLocale: typeof meta.browserLocale === 'string' ? meta.browserLocale : null,
    latencyMs: typeof meta.latencyMs === 'number' ? meta.latencyMs : null,
    webrtcLeak: Boolean(meta.webrtcLeak),
    claimedCountryCode: tel.countryCode,
  });

  const sessionId = typeof meta.sessionId === 'string' && meta.sessionId.trim()
    ? meta.sessionId.trim().slice(0, 64)
    : `ws_${ipHash.slice(0, 12)}`;
  const language = typeof meta.language === 'string' && meta.language.trim()
    ? meta.language.trim().slice(0, 16).toLowerCase()
    : 'fr';
  const pageUrl = typeof meta.pageUrl === 'string' ? meta.pageUrl.trim().slice(0, 400) : null;
  const referrerHost =
    (typeof meta.referrerHost === 'string' && meta.referrerHost.trim().slice(0, 120)) || tel.referrerHost || null;
  const ageBracket = typeof meta.ageBracket === 'string' ? meta.ageBracket.trim().slice(0, 16) : null;
  const gender = typeof meta.gender === 'string' ? meta.gender.trim().slice(0, 16) : null;

  const isBotUa = WEB_BOT_UA_RE.test(params.userAgent || '') || meta.isWebdriver === true;
  const websiteId = String(pRow.website_id);
  const domain = String(pRow.domain || '');
  const siteSanction = String(pRow.sanction_status || 'none');
  const siteStatus = String(pRow.site_status || 'active');

  // Check boost/click-farm burst on same IP hash within 10 minutes
  const since10m = new Date(Date.now() - 600_000).toISOString();
  const burstRow = db
    .prepare(`
      SELECT
        SUM(CASE WHEN event_type = 'web_ad_click' THEN 1 ELSE 0 END) AS clicks_10m,
        SUM(CASE WHEN event_type = 'web_ad_impression' THEN 1 ELSE 0 END) AS imps_10m
      FROM web_ad_events
      WHERE website_id = ? AND ip_hash = ? AND created_at >= ?
    `)
    .get(websiteId, ipHash, since10m) as { clicks_10m?: number; imps_10m?: number } | undefined;

  const isClickBoostBurst = params.eventType === 'web_ad_click' && Number(burstRow?.clicks_10m || 0) >= 5;
  const isImpBoostBurst = params.eventType === 'web_ad_impression' && Number(burstRow?.imps_10m || 0) >= 30;
  const isBoostTraffic = isClickBoostBurst || isImpBoostBurst;
  const isSanctionedSite =
    siteStatus === 'suspended' || siteSanction === 'payout_frozen' || siteSanction === 'suspended' || siteSanction === 'banned';

  const priorVisitRow = db
    .prepare(`
      SELECT 1 AS hit FROM web_ad_events
      WHERE website_id = ? AND (session_id = ? OR ip_hash = ?)
      LIMIT 1
    `)
    .get(websiteId, sessionId, ipHash) as { hit?: number } | undefined;
  const isRepeatVisit = Boolean(priorVisitRow?.hit);

  const visitObjective =
    typeof meta.visitObjective === 'string' && meta.visitObjective.trim()
      ? meta.visitObjective.trim().slice(0, 40)
      : params.eventType === 'web_purchase' || params.eventType === 'web_conversion_validated'
      ? 'conversion'
      : params.eventType === 'web_lead' || params.eventType === 'web_signup' || params.eventType === 'web_whatsapp_click' || params.eventType === 'web_phone_click'
      ? 'lead_capture'
      : params.eventType === 'web_ad_click'
      ? 'outbound_click'
      : isRepeatVisit
      ? 'revisit_engagement'
      : 'discovery_impression';

  let qualityStatus: 'green' | 'yellow' | 'orange' | 'blocked' = 'green';
  let qualityReason: string | null = null;
  let isBillable = false;
  let isBotFlagged = 0;
  let costMinor = 0;
  let pubEarningMinor = 0;
  let feeMinor = 0;

  const blockedFraud = isBotUa || isBoostTraffic || vpnSignals.isHighRisk;
  const idem = blockedFraud
    ? `blk|${params.requestId}|${params.eventType}|${randomUUID().slice(0, 8)}`
    : `${params.requestId}|${params.eventType}`;

  if (blockedFraud) {
    qualityStatus = 'blocked';
    isBotFlagged = 1;
    qualityReason = isBotUa
      ? 'bot_user_agent_or_headless'
      : isBoostTraffic
      ? 'artificial_boost_burst'
      : `vpn_proxy_${vpnSignals.primaryMethodCode.toLowerCase()}`;

    enforceWebBotAndBoostSanction({
      websiteId,
      domain,
      publisherUserId: String(pRow.publisher_user_id),
      webCampaignId: params.webCampaignId || null,
      reasonCode: isBotUa ? 'WEB_BOT_BLOCKED' : isBoostTraffic ? 'WEB_BOOST_TRAFFIC_BLOCKED' : 'WEB_VPN_PROXY_BLOCKED',
      reasonLabel: isBotUa
        ? `Robot/Crawler automatisé (${params.userAgent.slice(0, 60)})`
        : isBoostTraffic
        ? `Boost artificiel / ferme de clics détecté (${Number(burstRow?.clicks_10m || 0)} clics / ${Number(burstRow?.imps_10m || 0)} imps en 10 min)`
        : `VPN / Datacenter suspect (${vpnSignals.reasons.join('; ') || vpnSignals.primaryMethodCode})`,
      ip: cleanIp,
      ipHash,
      userAgent: params.userAgent,
      countryCode: tel.countryCode,
      ispOrAsn: vpnSignals.ispOrOrg,
      latencyMs: vpnSignals.latencyMs,
      webrtcLeak: vpnSignals.webrtcLeak,
      browserTimezone: typeof meta.browserTimezone === 'string' ? meta.browserTimezone : null,
      browserLocale: typeof meta.browserLocale === 'string' ? meta.browserLocale : null,
      headers: params.headers,
    });
  } else {
    // Deduplicate identical request_id + event_type
    const dup = db.prepare('SELECT id FROM web_ad_events WHERE idempotency_key = ?').get(idem);
    if (dup) {
      return { accepted: true, qualityStatus: 'yellow', isBillable: false, reason: 'duplicate_event' };
    }

    let isReferrerSpoofed = false;
    if (pageUrl && domain) {
      try {
        const parsedHost = new URL(pageUrl.startsWith('http') ? pageUrl : `https://${pageUrl}`).hostname.toLowerCase().replace(/^www\./, '');
        const cleanDomain = domain.toLowerCase().replace(/^www\./, '');
        const isLocalTestHost = parsedHost === 'localhost' || parsedHost === '127.0.0.1' || parsedHost.endsWith('.local');
        if (parsedHost && cleanDomain && !isLocalTestHost && parsedHost !== cleanDomain && !parsedHost.endsWith(`.${cleanDomain}`)) {
          isReferrerSpoofed = true;
        }
      } catch {}
    }

    if (isSanctionedSite) {
      qualityStatus = 'blocked';
      qualityReason = `site_${siteSanction}_zero_payout`;
      recordForensicIncident({
        userId: String(pRow.publisher_user_id),
        userRole: 'publisher',
        actorType: 'publisher',
        campaignId: params.webCampaignId || null,
        channelType: 'web_ads',
        sourceModule: 'web_ads_shield',
        incidentCategory: 'sanctioned_site_traffic',
        methodCode: 'WEB_SANCTIONED_SITE_ZERO_PAYOUT',
        severity: siteSanction === 'banned' ? 'critical' : 'high',
        actionTaken: 'blocked_zero_payout',
        cause: `${domain} (${siteSanction})`,
        reason: `Tentative de monétisation sur un site Web sanctionné (${siteSanction}). Trafic neutre à 0 FCFA.`,
        ipAddress: cleanIp === '0.0.0.0' ? null : cleanIp,
        ipHash,
        countryDetected: tel.countryCode,
        ispOrAsn: vpnSignals.ispOrOrg,
        latencyMs: vpnSignals.latencyMs,
        webrtcLeak: vpnSignals.webrtcLeak,
        browserTimezone: typeof meta.browserTimezone === 'string' ? meta.browserTimezone : null,
        browserLocale: typeof meta.browserLocale === 'string' ? meta.browserLocale : null,
        userAgent: params.userAgent,
        referrerHost,
        requestPath: '/api/v1/web-ads/track',
        httpStatus: 200,
        headers: params.headers,
        rawEvidence: { websiteId, domain, eventType: params.eventType, pageUrl, siteSanction },
      });
    } else if (isReferrerSpoofed) {
      qualityStatus = 'blocked';
      qualityReason = 'domain_referrer_mismatch';
      recordForensicIncident({
        userId: String(pRow.publisher_user_id),
        userRole: 'publisher',
        actorType: 'publisher',
        campaignId: params.webCampaignId || null,
        channelType: 'web_ads',
        sourceModule: 'web_ads_shield',
        incidentCategory: 'domain_spoofing',
        methodCode: 'WEB_DOMAIN_SPOOFING',
        severity: 'high',
        actionTaken: 'blocked_zero_payout',
        cause: `Domaine attendu ${domain} ≠ URL ${pageUrl}`,
        reason: `Événement /whatsads.js détecté sur un domaine non autorisé ou usurpé (${pageUrl}) ne correspondant pas au site vérifié ${domain}.`,
        ipAddress: cleanIp === '0.0.0.0' ? null : cleanIp,
        ipHash,
        countryDetected: tel.countryCode,
        ispOrAsn: vpnSignals.ispOrOrg,
        latencyMs: vpnSignals.latencyMs,
        webrtcLeak: vpnSignals.webrtcLeak,
        userAgent: params.userAgent,
        referrerHost,
        requestPath: '/api/v1/web-ads/track',
        httpStatus: 200,
        headers: params.headers,
        rawEvidence: { websiteId, domain, pageUrl, referrerHost, eventType: params.eventType },
      });
    } else {
      const isConversionEvt =
        params.eventType === 'web_lead' ||
        params.eventType === 'web_signup' ||
        params.eventType === 'web_purchase' ||
        params.eventType === 'web_conversion_validated';

      if (params.eventType === 'web_ad_click' && params.webCampaignId) {
        const since1h = new Date(Date.now() - 3_600_000).toISOString();
        const recent = db
          .prepare(`
            SELECT COUNT(*) AS cnt FROM web_ad_events
            WHERE event_type = 'web_ad_click' AND ip_hash = ? AND web_campaign_id = ? AND created_at >= ?
          `)
          .get(ipHash, params.webCampaignId, since1h) as { cnt?: number };
        if (Number(recent?.cnt || 0) >= 5) {
          qualityStatus = 'orange';
          qualityReason = 'rapid_click_throttle';
          recordForensicIncident({
            userId: String(pRow.publisher_user_id),
            userRole: 'publisher',
            actorType: 'visitor',
            subscriberRef: `WEB-${sessionId.slice(0, 12)}`,
            campaignId: params.webCampaignId || null,
            channelType: 'web_ads',
            sourceModule: 'web_ads_shield',
            incidentCategory: 'click_throttle',
            methodCode: 'WEB_RAPID_CLICK_THROTTLE',
            severity: 'medium',
            actionTaken: 'throttled_zero_payout',
            cause: `Rafale de clics sur ${domain}`,
            reason: `Plus de 5 clics sur la même campagne en 1 heure depuis le même hash IP (${ipHash.slice(0, 10)}). Facturation et gain bloqués à 0.`,
            ipAddress: cleanIp === '0.0.0.0' ? null : cleanIp,
            ipHash,
            countryDetected: tel.countryCode,
            ispOrAsn: vpnSignals.ispOrOrg,
            latencyMs: vpnSignals.latencyMs,
            webrtcLeak: vpnSignals.webrtcLeak,
            userAgent: params.userAgent,
            referrerHost,
            requestPath: '/api/v1/web-ads/track',
            httpStatus: 200,
            headers: params.headers,
            rawEvidence: { websiteId, domain, clicksLastHour: Number(recent?.cnt || 0) + 1, eventType: params.eventType },
          });
        } else {
          isBillable = true;
        }
      } else if (
        params.webCampaignId &&
        (params.eventType === 'web_ad_impression' || params.eventType === 'web_ad_viewable_impression' || isConversionEvt)
      ) {
        isBillable = true;
      }
    }

    if (isBillable && params.webCampaignId) {
      const cRow = db
        .prepare('SELECT advertiser_user_id, currency, billing_model, bid_minor, budget_total_minor, budget_daily_minor, budget_spent_minor, target_placement_id, status FROM web_campaigns WHERE id = ?')
        .get(params.webCampaignId) as Record<string, unknown> | undefined;
      if (!cRow || String(cRow.status || '') !== 'active') {
        isBillable = false;
        costMinor = 0;
        qualityReason = cRow ? 'campaign_not_active' : 'campaign_not_found';
      } else {
        const bm = String(cRow.billing_model);
        const bid = Number(cRow.bid_minor || 0);
        const isDeliveryHit =
          params.eventType === 'web_ad_impression' ||
          params.eventType === 'web_ad_viewable_impression' ||
          params.eventType === 'web_ad_click';

        if (bm === 'CPC' && params.eventType === 'web_ad_click') {
          costMinor = bid;
        } else if (bm === 'CPM' && params.eventType === 'web_ad_impression') {
          costMinor = Math.max(1, Math.round(bid / 1000));
        } else if (bm === 'vCPM' && params.eventType === 'web_ad_viewable_impression') {
          costMinor = Math.max(1, Math.round(bid / 1000));
        } else if (bm === 'CPV' && params.eventType === 'web_ad_viewable_impression') {
          costMinor = Math.max(1, bid);
        } else if (bm === 'CPL' && (params.eventType === 'web_lead' || params.eventType === 'web_signup')) {
          costMinor = Math.max(1, bid);
        } else if (bm === 'CPA' && (params.eventType === 'web_purchase' || params.eventType === 'web_conversion_validated')) {
          costMinor = Math.max(1, bid);
        } else if (bm === 'CPD' && isDeliveryHit) {
          const spentToday = getWebCampaignSpentTodayMinor(db, params.webCampaignId);
          costMinor = Math.max(0, bid - spentToday);
        } else if (bm === 'FORFAIT' && isDeliveryHit) {
          const dealRow = db
            .prepare("SELECT duration_days FROM web_deals WHERE web_campaign_id = ? AND status = 'active' LIMIT 1")
            .get(params.webCampaignId) as { duration_days?: number } | undefined;
          const totalBud = Math.max(1, Number(cRow.budget_total_minor || 0));
          const dailyTarget = dealRow?.duration_days
            ? Math.max(1, Math.round(totalBud / Math.max(1, Number(dealRow.duration_days))))
            : Math.max(1, bid || totalBud);
          const spentToday = getWebCampaignSpentTodayMinor(db, params.webCampaignId);
          costMinor = Math.max(0, dailyTarget - spentToday);
        }

        const remaining = Math.max(0, Number(cRow.budget_total_minor || 0) - Number(cRow.budget_spent_minor || 0));
        if (costMinor > remaining) {
          costMinor = remaining;
        }
        const dailyCap = Number(cRow.budget_daily_minor || 0);
        if (dailyCap > 0 && costMinor > 0) {
          const spentToday = getWebCampaignSpentTodayMinor(db, params.webCampaignId);
          const dailyRemaining = Math.max(0, dailyCap - spentToday);
          if (dailyRemaining <= 0) {
            costMinor = 0;
            isBillable = false;
            qualityReason = 'daily_budget_cap_reached';
          } else if (costMinor > dailyRemaining) {
            costMinor = dailyRemaining;
          }
        }
        if (costMinor <= 0) {
          isBillable = false;
          if (!qualityReason) {
            qualityReason =
              remaining <= 0
                ? 'budget_total_exhausted'
                : bm === 'CPD' || bm === 'FORFAIT'
                  ? 'daily_forfait_already_settled'
                  : 'non_billable_event_type';
          }
        }
        if (costMinor > 0) {
          const policy = getWebAdsGlobalPolicy();
          const qScore = Number(pRow.quality_score ?? 65);
          const isVerified = String(pRow.verification_status || '') === 'verified';
          const tierShareBps =
            qScore >= 85 && isVerified
              ? policy.defaultPremiumShareBps
              : isVerified || qScore >= 60
                ? policy.defaultCertifiedShareBps
                : policy.defaultStandardShareBps;
          const storedShareBps = Number(pRow.revenue_share_bps || 0);
          const effectiveRawBps =
            storedShareBps > 0 && Math.abs(storedShareBps - policy.defaultCertifiedShareBps) > 50
              ? storedShareBps
              : tierShareBps;
          let communityDiscountBps = 0;
          try {
            const cp = db
              .prepare('SELECT commission_discount_bps, discount_expires_at FROM community_profiles WHERE user_id = ?')
              .get(String(pRow.publisher_user_id)) as
              | { commission_discount_bps?: number; discount_expires_at?: string | null }
              | undefined;
            if (cp && Number(cp.commission_discount_bps || 0) > 0) {
              const exp = cp.discount_expires_at ? Date.parse(cp.discount_expires_at) : 0;
              if (!cp.discount_expires_at || (!Number.isNaN(exp) && exp > Date.now())) {
                communityDiscountBps = Math.min(1000, Math.max(0, Number(cp.commission_discount_bps || 0)));
              }
            }
          } catch {}
          const shareBps = Math.min(9500, Math.max(4000, effectiveRawBps + communityDiscountBps));
          pubEarningMinor = Math.round((costMinor * shareBps) / 10_000);
          feeMinor = Math.max(0, costMinor - pubEarningMinor);
          db.prepare(`
            UPDATE web_campaigns
            SET budget_spent_minor = budget_spent_minor + ?,
                updated_at = ?
            WHERE id = ?
          `).run(costMinor, nowIso(), params.webCampaignId);

          let settlementOk = false;
          try {
            settleBillableWebAdEvent({
              eventId: idem,
              advertiserUserId: String(cRow.advertiser_user_id),
              publisherUserId: String(pRow.publisher_user_id),
              currency: String(cRow.currency || 'XOF'),
              grossSpendMinor: costMinor,
              commissionMinor: feeMinor,
              publisherNetMinor: pubEarningMinor,
            });
            settlementOk = true;
          } catch (settlementErr) {
            const errMsg = settlementErr instanceof Error ? settlementErr.message : String(settlementErr);
            console.error('[WhatsAds Web Ledger] Échec du règlement Grand Livre sur événement Web:', errMsg);
            recordForensicIncident({
              userId: String(pRow.publisher_user_id),
              userRole: 'publisher',
              actorType: 'system',
              channelType: 'web_ads',
              sourceModule: 'web_ads_ledger_settlement',
              incidentCategory: 'ledger_settlement_failure',
              methodCode: 'WEB_LEDGER_SETTLE_ERROR',
              severity: 'high',
              actionTaken: 'settlement_flagged_zero_accrual',
              cause: `${params.webCampaignId || websiteId} : ${errMsg.slice(0, 220)}`,
              reason: `Échec de crédit Grand Livre pour l’événement Web ${idem} (brut=${costMinor}, net=${pubEarningMinor}).`,
              ipAddress: cleanIp === '0.0.0.0' ? null : cleanIp,
              userAgent: params.userAgent,
              requestPath: '/api/v1/web-ads/track',
              httpStatus: 500,
              headers: params.headers,
            });
            db.prepare(`
              UPDATE web_campaigns
              SET budget_spent_minor = MAX(0, budget_spent_minor - ?),
                  updated_at = ?
              WHERE id = ?
            `).run(costMinor, nowIso(), params.webCampaignId);
            costMinor = 0;
            pubEarningMinor = 0;
            feeMinor = 0;
            isBillable = false;
            qualityStatus = 'orange';
            qualityReason = 'ledger_settlement_retry_required';
          }
          if (settlementOk) {
            const remainingAfter = Math.max(0, remaining - costMinor);
            const minUnitCost =
              bm === 'CPM' || bm === 'vCPM'
                ? Math.max(1, Math.round(bid / 1000))
                : bm === 'CPD' || bm === 'FORFAIT'
                  ? 1
                  : Math.max(1, bid);
            if (remainingAfter === 0 || (remainingAfter > 0 && remainingAfter < minUnitCost)) {
              try {
                setWebCampaignStatus(params.webCampaignId, String(cRow.advertiser_user_id), 'completed', { isAdmin: true });
              } catch {}
            }
            schedulePostgresTablesSync(['web_campaigns', 'web_deals', 'wallets', 'ledger_transactions', 'ledger_entries'], 1000);
          }
        }
      }
    }
  }

  const tsNow = nowIso();
  const eventId = randomUUID();
  const evidenceSha256 = computeEvidenceSha256({
    eventId,
    requestId: params.requestId,
    placementKey: params.placementKey,
    webCampaignId: params.webCampaignId || null,
    eventType: params.eventType,
    countryCode: tel.countryCode,
    city: tel.city,
    district: tel.district,
    ipHash,
    uaHash,
    vpnRiskScore: vpnSignals.riskScore,
    qualityStatus,
    ts: tsNow,
  });

  db.prepare(`
    INSERT OR IGNORE INTO web_ad_events (
      id, idempotency_key, request_id, web_campaign_id, placement_id, website_id,
      event_type, is_billable, is_preview, quality_status, quality_reason,
      ip_hash, ua_hash, country_code, device_type, cost_minor,
      publisher_earning_minor, platform_fee_minor, created_at,
      continent, region, city, district, latitude, longitude,
      os_name, browser_name, language, connection_type, referrer_host, page_url,
      session_id, is_repeat_visit, visit_objective, age_bracket, gender,
      ip_address, isp_or_asn, latency_ms, webrtc_leak, browser_timezone, browser_locale,
      vpn_risk_score, is_bot_flagged, evidence_sha256
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    eventId,
    idem,
    params.requestId,
    params.webCampaignId || null,
    String(pRow.id),
    websiteId,
    params.eventType,
    isBillable ? 1 : 0,
    qualityStatus,
    qualityReason,
    ipHash,
    uaHash,
    tel.countryCode,
    tel.deviceType,
    costMinor,
    pubEarningMinor,
    feeMinor,
    tsNow,
    tel.continent,
    tel.region,
    tel.city,
    tel.district,
    tel.latitude,
    tel.longitude,
    tel.osName,
    tel.browserName,
    language,
    tel.connectionType,
    referrerHost,
    pageUrl,
    sessionId,
    isRepeatVisit ? 1 : 0,
    visitObjective,
    ageBracket,
    gender,
    cleanIp === '0.0.0.0' ? null : cleanIp,
    vpnSignals.ispOrOrg,
    vpnSignals.latencyMs,
    vpnSignals.webrtcLeak ? 1 : 0,
    typeof meta.browserTimezone === 'string' ? meta.browserTimezone.slice(0, 64) : null,
    typeof meta.browserLocale === 'string' ? meta.browserLocale.slice(0, 32) : null,
    vpnSignals.riskScore,
    isBotFlagged,
    evidenceSha256
  );

  if (!blockedFraud && !isSanctionedSite) {
    incrementDailyRollup({
      scopeType: 'web_placement',
      scopeId: String(pRow.id),
      countryCode: tel.countryCode,
      views: params.eventType === 'web_ad_impression' ? 1 : 0,
      clicks: params.eventType === 'web_ad_click' && qualityStatus === 'green' ? 1 : 0,
      whatsappClicks: params.eventType === 'web_whatsapp_click' ? 1 : 0,
      phoneClicks: params.eventType === 'web_phone_click' ? 1 : 0,
      leads: params.eventType === 'web_lead' || params.eventType === 'web_signup' ? 1 : 0,
      ordersConfirmed: params.eventType === 'web_purchase' || params.eventType === 'web_conversion_validated' ? 1 : 0,
      revenueMinor: pubEarningMinor,
    });
  }

  const insertedEv = db
    .prepare('SELECT * FROM web_ad_events WHERE id = ?')
    .get(eventId) as Record<string, unknown> | undefined;
  if (insertedEv) {
    queueIncrementalPostgresRow('web_ad_events', insertedEv);
  }
  schedulePostgresTablesSync(['websites', 'fraud_alerts'], 1500);
  return { accepted: qualityStatus !== 'blocked', qualityStatus, isBillable, reason: qualityReason || undefined };
}

/**
 * Production-grade, Zero-CLS, Async Publisher Ad Tag.
 * Sends full session/device/language/latency telemetry, fixes consent reload bug,
 * and avoids any innerHTML injection.
 */
export function buildWhatsAdsTagScript(publicBaseUrl: string): string {
  const origin = publicBaseUrl.replace(/\/+$/, '');
  return `/*! WhatsAds Web Tag v3.0 — Zero-CLS, Full Telemetry, Consent Reload & Video/Audio/Native */
(function(){
  var ORIGIN=${JSON.stringify(origin)};
  var SID_KEY='wa_web_sid_v1';
  function getSid(){
    try{
      var s=sessionStorage.getItem(SID_KEY);
      if(!s){s='ws_'+Math.random().toString(36).slice(2,10)+Date.now().toString(36);sessionStorage.setItem(SID_KEY,s);}
      return s;
    }catch(e){return 'ws_'+Date.now().toString(36);}
  }
  function safeUrl(u){try{var p=new URL(u,ORIGIN);return(p.protocol==='https:'||p.protocol==='http:')?p.href:ORIGIN;}catch(e){return ORIGIN;}}
  function appendUtm(u,utm){
    var url=safeUrl(u);if(!utm)return url;
    try{var p=new URL(url);if(!p.searchParams.has('utm_source'))p.searchParams.set('utm_source','whatsads');if(!p.searchParams.has('utm_campaign'))p.searchParams.set('utm_campaign',String(utm));return p.href;}catch(e){return url;}
  }
  function hasConsent(el){
    if(el&&el.getAttribute&&el.getAttribute('data-consent')==='denied')return false;
    try{if(localStorage.getItem('wa_consent_v1')==='denied')return false;}catch(e){}
    if(window.WhatsAdsConsent&&window.WhatsAdsConsent.granted===false)return false;
    return true;
  }
  function collectMeta(extra){
    var aud=window.WhatsAdsAudience||{};
    var nav=window.navigator||{};
    var tz='';var lat=null;
    try{tz=Intl.DateTimeFormat().resolvedOptions().timeZone||'';}catch(e){}
    try{var n=performance.getEntriesByType&&performance.getEntriesByType('navigation')[0];if(n&&n.responseStart>0)lat=Math.round(n.responseStart-n.requestStart);}catch(e){}
    var refHost='';
    try{if(document.referrer)refHost=new URL(document.referrer).hostname;}catch(e){}
    return Object.assign({
      sessionId:getSid(),
      language:(nav.language||'fr').slice(0,12),
      browserLocale:(nav.language||'fr').slice(0,24),
      browserTimezone:tz,
      latencyMs:lat,
      isWebdriver:Boolean(nav.webdriver),
      pageUrl:(window.location&&window.location.href?window.location.href.slice(0,300):''),
      referrerHost:refHost,
      ageBracket:aud.ageBracket||null,
      gender:aud.gender||null,
      visitObjective:aud.visitObjective||null
    },extra||{});
  }
  function beacon(path,data,el){
    var consentOk=hasConsent(el);
    var payload=Object.assign({},data,{metadata:collectMeta(data.metadata),consentGranted:consentOk});
    if(!consentOk)return;
    try{
      var b=JSON.stringify(payload);
      if(navigator.sendBeacon){navigator.sendBeacon(ORIGIN+path,new Blob([b],{type:'application/json'}));}
      else{fetch(ORIGIN+path,{method:'POST',headers:{'Content-Type':'application/json'},body:b,keepalive:true}).catch(function(){});}
    }catch(e){}
  }
  function render(el){
    var consentOk=hasConsent(el);
    var prevState=el.getAttribute('data-wa-loaded');
    if(prevState==='1'||(prevState==='npa'&&!consentOk))return;
    el.setAttribute('data-wa-loaded',consentOk?'1':'npa');
    var key=el.getAttribute('data-whatsads-placement');
    if(!key)return;
    el.style.display='block';
    el.style.minHeight='90px';
    el.style.boxSizing='border-box';
    fetch(ORIGIN+'/api/v1/web-ads/serve/'+encodeURIComponent(key)+(consentOk?'':'?npa=1'))
      .then(function(r){return r.ok?r.json():null;})
      .then(function(d){
        if(!d||!d.ad)return;
        var ad=d.ad;
        if(ad.isCollapsed){el.style.display='none';el.style.minHeight='0';return;}
        var dark=(ad.themeMode==='dark')||(ad.themeMode==='auto'&&window.matchMedia&&window.matchMedia('(prefers-color-scheme:dark)').matches);
        var bg=dark?'#0f172a':'#fff';var fg=dark?'#f8fafc':'#0f172a';var sub=dark?'#94a3b8':'#475569';var bd=dark?'#1e293b':'#e2e8f0';
        var wrap=document.createElement('div');
        wrap.style.cssText='border:1px solid '+bd+';border-radius:12px;background:'+bg+';color:'+fg+';font-family:system-ui,-apple-system,sans-serif;overflow:hidden;box-sizing:border-box;width:'+(ad.isResponsive?'100%':Math.min(ad.width||728,1200)+'px')+';max-width:100%';
        if(ad.creativeMediaType==='video'&&ad.videoUrl){
          var vid=document.createElement('video');
          vid.src=safeUrl(ad.videoUrl);if(ad.imageUrl)vid.poster=safeUrl(ad.imageUrl);
          vid.controls=true;vid.playsInline=true;vid.muted=ad.autoplayPolicy!=='sound_allowed';
          if(ad.autoplayPolicy==='muted_autoplay')vid.autoplay=true;
          vid.style.cssText='width:100%;max-height:240px;object-fit:cover;display:block;background:#000';
          wrap.appendChild(vid);
        }
        var card=document.createElement('a');
        card.href=appendUtm(ad.destinationUrl,ad.utmCampaign);
        card.target='_blank';
        card.rel='noopener sponsored';
        card.style.cssText='display:flex;align-items:center;gap:12px;padding:10px 12px;color:inherit;text-decoration:none;box-sizing:border-box;max-width:100%';
        if(ad.creativeMediaType!=='video'&&(ad.imageUrl||ad.brandLogoUrl)){
          var img=document.createElement('img');
          img.src=safeUrl(ad.imageUrl||ad.brandLogoUrl);
          img.alt=String(ad.headline||'Annonce');
          img.loading='lazy';
          img.width=72;img.height=72;
          img.style.cssText='width:64px;height:64px;object-fit:cover;border-radius:8px;flex-shrink:0';
          card.appendChild(img);
        }
        var box=document.createElement('div');
        box.style.cssText='flex:1;min-width:0';
        var b=document.createElement('div');
        b.textContent=String(ad.sponsorBadge||'Annonce');
        b.style.cssText='font-size:10px;font-weight:700;text-transform:uppercase;color:#059669;letter-spacing:.04em';
        var h=document.createElement('div');
        h.textContent=String(ad.headline||'');
        h.style.cssText='font-size:13px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
        var p=document.createElement('div');
        p.textContent=String(ad.bodyText||'');
        p.style.cssText='font-size:11px;color:'+sub+';white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
        box.appendChild(b);box.appendChild(h);if(ad.bodyText)box.appendChild(p);
        card.appendChild(box);
        var cta=document.createElement('span');
        cta.textContent=String(ad.ctaLabel||'Voir');
        cta.style.cssText='padding:6px 10px;border-radius:8px;background:#059669;color:#fff;font-size:11px;font-weight:700;flex-shrink:0';
        card.appendChild(cta);
        card.addEventListener('click',function(){beacon('/api/v1/web-ads/track',{requestId:ad.requestId,placementKey:key,webCampaignId:ad.webCampaignId,eventType:'web_ad_click'},el);});
        wrap.appendChild(card);
        if(ad.creativeMediaType==='audio'&&ad.audioUrl){
          var aud=document.createElement('audio');aud.src=safeUrl(ad.audioUrl);aud.controls=true;
          if(ad.autoplayPolicy==='sound_allowed')aud.autoplay=true;
          aud.style.cssText='width:100%;height:34px;display:block;padding:0 10px 8px;box-sizing:border-box';
          wrap.appendChild(aud);
        }
        while(el.firstChild){el.removeChild(el.firstChild);}el.appendChild(wrap);
        beacon('/api/v1/web-ads/track',{requestId:ad.requestId,placementKey:key,webCampaignId:ad.webCampaignId,eventType:'web_ad_impression'},el);
        if('IntersectionObserver' in window){
          var sent=false;
          var io=new IntersectionObserver(function(entries){
            entries.forEach(function(en){
              if(!sent&&en.isIntersecting&&en.intersectionRatio>=0.5){
                sent=true;io.disconnect();
                setTimeout(function(){beacon('/api/v1/web-ads/track',{requestId:ad.requestId,placementKey:key,webCampaignId:ad.webCampaignId,eventType:'web_ad_viewable_impression'},el);},1000);
              }
            });
          },{threshold:[0.5]});
          io.observe(el);
        }
      }).catch(function(){el.removeAttribute('data-wa-loaded');});
  }
  function boot(){
    var slots=document.querySelectorAll('[data-whatsads-placement]');
    if('IntersectionObserver' in window){
      var obs=new IntersectionObserver(function(entries){
        entries.forEach(function(en){if(en.isIntersecting){obs.unobserve(en.target);render(en.target);}});
      },{rootMargin:'200px'});
      slots.forEach(function(s){obs.observe(s);});
    }else{slots.forEach(render);}
  }
  function setConsent(g){
    var granted=Boolean(g);
    window.WhatsAdsConsent={granted:granted};
    try{localStorage.setItem('wa_consent_v1',granted?'granted':'denied');}catch(e){}
    document.querySelectorAll('[data-whatsads-placement]').forEach(function(el){
      el.setAttribute('data-consent',granted?'granted':'denied');
      if(granted&&el.getAttribute('data-wa-loaded')==='npa'){el.removeAttribute('data-wa-loaded');}
    });
    if(granted){boot();}
  }
  function trackConversion(placementKey,eventType,meta){
    beacon('/api/v1/web-ads/track',{
      requestId:'conv_'+Date.now().toString(36),
      placementKey:String(placementKey||''),
      eventType:String(eventType||'web_lead'),
      metadata:meta||{}
    },null);
  }
  window.WhatsAdsWeb={refresh:boot,setConsent:setConsent,trackConversion:trackConversion};
  if(document.readyState==='loading'){document.addEventListener('DOMContentLoaded',boot);}else{boot();}
})();`;
}

/**
 * Turnkey RGPD / UEMOA Privacy-First Consent Banner (/whatsads-consent.js).
 * Safe DOM manipulation only, zero innerHTML, automatically syncs Web Tag & App Growth SDK.
 */
export function buildWhatsAdsConsentScript(publicBaseUrl: string): string {
  const origin = publicBaseUrl.replace(/\/+$/, '');
  return `/*! WhatsAds Consent CMP v1.0 — Turnkey RGPD / UEMOA Privacy Banner */
(function(w,d){
  var ORIGIN=${JSON.stringify(origin)};
  var STORE_KEY='wa_consent_v1';
  function applyConsent(granted){
    w.WhatsAdsConsent={granted:granted};
    try{localStorage.setItem(STORE_KEY,granted?'granted':'denied');}catch(e){}
    if(w.WhatsAdsWeb&&typeof w.WhatsAdsWeb.setConsent==='function'){w.WhatsAdsWeb.setConsent(granted);}
    if(w.WhatsAdsSDK&&typeof w.WhatsAdsSDK.setConsent==='function'){w.WhatsAdsSDK.setConsent(granted);}
    try{w.dispatchEvent(new CustomEvent('whatsads:consent',{detail:{granted:granted}}));}catch(e){}
  }
  function mountConsentBanner(opts){
    opts=opts||{};
    try{
      var saved=localStorage.getItem(STORE_KEY);
      if(saved==='granted'||saved==='denied'){applyConsent(saved==='granted');return;}
    }catch(e){}
    if(d.getElementById('wa-consent-banner'))return;
    var bar=d.createElement('div');
    bar.id='wa-consent-banner';
    bar.setAttribute('role','dialog');
    bar.style.cssText='position:fixed;bottom:16px;left:16px;right:16px;max-width:560px;margin:0 auto;z-index:2147483000;background:#0f172a;color:#f8fafc;border:1px solid #334155;border-radius:14px;padding:14px 16px;box-shadow:0 20px 45px rgba(15,23,42,.35);font-family:system-ui,-apple-system,sans-serif;font-size:12px;line-height:1.45';
    var title=d.createElement('div');
    title.textContent=String(opts.title||'Mesure d’audience & publicités éthiques');
    title.style.cssText='font-weight:800;font-size:13px;margin-bottom:4px;color:#fff';
    var msg=d.createElement('div');
    msg.textContent=String(opts.message||'Ce site utilise WhatsAds avec protection anti-fraude et K-anonymat. Acceptez-vous la mesure publicitaire certifiée ?');
    msg.style.cssText='color:#cbd5e1;margin-bottom:10px';
    var row=d.createElement('div');
    row.style.cssText='display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end';
    var btnDeny=d.createElement('button');
    btnDeny.type='button';
    btnDeny.textContent=String(opts.denyLabel||'Essentiel uniquement');
    btnDeny.style.cssText='padding:7px 12px;border-radius:8px;border:1px solid #475569;background:transparent;color:#e2e8f0;font-weight:600;cursor:pointer';
    btnDeny.onclick=function(){applyConsent(false);bar.remove();};
    var btnAllow=d.createElement('button');
    btnAllow.type='button';
    btnAllow.textContent=String(opts.acceptLabel||'Tout accepter');
    btnAllow.style.cssText='padding:7px 14px;border-radius:8px;border:0;background:#059669;color:#fff;font-weight:700;cursor:pointer';
    btnAllow.onclick=function(){applyConsent(true);bar.remove();};
    row.appendChild(btnDeny);row.appendChild(btnAllow);
    bar.appendChild(title);bar.appendChild(msg);bar.appendChild(row);
    d.body.appendChild(bar);
  }
  w.WhatsAdsConsentCMP={mount:mountConsentBanner,apply:applyConsent,origin:ORIGIN};
  if(d.readyState==='loading'){d.addEventListener('DOMContentLoaded',function(){mountConsentBanner();});}
  else{mountConsentBanner();}
})(window,document);`;
}

// =============================================================================
// PDF §10 Étape 9 — Web Campaign Forecast (Prudent / Central / Favorable)
// Strictly labeled as non-guaranteed estimates grounded in real network rates.
// =============================================================================
export function computeWebCampaignForecast(params: {
  budgetTotalMinor: number;
  budgetDailyMinor?: number;
  billingModel: WebBillingModel;
  bidMinor?: number;
  currency?: string;
  countryCodes?: string[];
  formats?: string[];
  targetSiteCategories?: string[];
  conversionGoal?: string;
}) {
  const db = getDb();
  const budget = Math.max(500, Math.round(Number(params.budgetTotalMinor || 15000)));
  const daily = Math.max(250, Math.min(budget, Math.round(Number(params.budgetDailyMinor || budget / 5))));
  const bm: WebBillingModel = ['CPM', 'vCPM', 'CPC', 'CPA', 'CPL', 'CPV', 'CPD', 'FORFAIT'].includes(params.billingModel)
    ? params.billingModel
    : 'CPM';
  const defaultBid =
    bm === 'CPC' ? 50 : bm === 'CPV' ? 20 : bm === 'CPL' ? 250 : bm === 'CPA' ? 800 : bm === 'vCPM' ? 600 : bm === 'CPD' ? 2500 : 450;
  const bid = Math.max(10, Math.round(Number(params.bidMinor || defaultBid)));
  const currency = String(params.currency || 'XOF').toUpperCase().slice(0, 6);
  const countries = Array.isArray(params.countryCodes)
    ? params.countryCodes.map((c) => String(c || '').trim().toUpperCase().slice(0, 2)).filter(Boolean)
    : [];
  const filterByCountry = countries.length > 0 && !countries.includes('ALL');
  const requestedFormats = Array.isArray(params.formats)
    ? params.formats.map((f) => String(f || '').trim()).filter((f) => f && f !== 'ALL')
    : [];
  const requestedCategories = Array.isArray(params.targetSiteCategories)
    ? params.targetSiteCategories.map((c) => String(c || '').trim()).filter((c) => c && c !== 'ALL')
    : [];

  const placementRows = db
    .prepare(`
      SELECT p.id, p.format, p.floor_cpm_minor, w.id AS website_id, w.country_code, w.audience_countries_json,
             w.category, w.revenue_share_bps
      FROM web_placements p
      INNER JOIN websites w ON w.id = p.website_id
      WHERE p.active = 1 AND w.status = 'active'
    `)
    .all() as Array<Record<string, unknown>>;

  const matchingPlacements = placementRows.filter((r) => {
    if (filterByCountry) {
      const siteCc = String(r.country_code || '').toUpperCase();
      const audCcs = safeJsonArray(r.audience_countries_json, []).map((x) => x.toUpperCase());
      const matchesCountry = countries.some((cc) => cc === siteCc || audCcs.includes(cc));
      if (!matchesCountry) return false;
    }
    if (requestedFormats.length > 0 && !requestedFormats.includes(String(r.format || ''))) {
      return false;
    }
    if (requestedCategories.length > 0 && !requestedCategories.includes(String(r.category || ''))) {
      return false;
    }
    return true;
  });

  const activePlacements = matchingPlacements.length;
  const activeSites = new Set(matchingPlacements.map((r) => String(r.website_id))).size;
  const avgShareRaw =
    matchingPlacements.length > 0
      ? matchingPlacements.reduce((s, r) => s + Number(r.revenue_share_bps || 7500), 0) / matchingPlacements.length
      : 7500;
  const avgShareBps = Math.min(8500, Math.max(6500, Math.round(avgShareRaw)));

  const estimatedDays = Math.max(1, Math.ceil(budget / daily));
  const geoScopeMult = filterByCountry
    ? Math.min(1.35, Math.max(0.85, 0.85 + countries.length * 0.12))
    : 1.25;
  const formatMult = requestedFormats.length > 0 ? Math.min(1.2, 0.85 + requestedFormats.length * 0.08) : 1;

  let baseImpressions = 0;
  if (bm === 'CPM') baseImpressions = Math.round((budget / bid) * 1000);
  else if (bm === 'vCPM') baseImpressions = Math.round((budget / bid) * 1000 * 1.35);
  else if (bm === 'CPC') baseImpressions = Math.round((budget / bid) / 0.018);
  else if (bm === 'CPV') baseImpressions = Math.round((budget / bid) / 0.28);
  else if (bm === 'CPL') baseImpressions = Math.round((budget / bid) / 0.005);
  else if (bm === 'CPA') baseImpressions = Math.round((budget / bid) / 0.002);
  else if (bm === 'CPD') {
    const activeDays = Math.max(1, Math.round(budget / Math.max(50, bid)));
    baseImpressions = Math.round(activeDays * 2200 * geoScopeMult * formatMult);
  } else {
    // FORFAIT
    const effectiveEcpm = Math.max(250, Math.min(1200, bid > 100 ? Math.round(bid * 0.05) : 420));
    baseImpressions = Math.round((budget / effectiveEcpm) * 1000 * geoScopeMult);
  }

  baseImpressions = Math.max(100, Math.round(baseImpressions * (bm === 'CPD' || bm === 'FORFAIT' ? 1 : geoScopeMult * formatMult)));
  const goalCvrBoost =
    params.conversionGoal === 'whatsapp' ? 1.25 : params.conversionGoal === 'lead' ? 1.15 : params.conversionGoal === 'purchase' ? 0.85 : 1;

  const mkScenario = (label: string, mult: number, ctr: number, cvr: number) => {
    const impressions = Math.max(100, Math.round(baseImpressions * mult));
    const viewableImpressions = Math.round(impressions * (bm === 'vCPM' ? 0.78 : 0.66));
    const clicks = Math.max(1, Math.round(impressions * ctr));
    const conversions = Math.max(0, Math.round(clicks * cvr * goalCvrBoost));
    return { label, impressions, viewableImpressions, clicks, conversions };
  };

  return {
    currency,
    billingModel: bm,
    bidMinor: bid,
    budgetTotalMinor: budget,
    budgetDailyMinor: daily,
    estimatedDays,
    targetedCountries: filterByCountry ? countries : ['ALL'],
    eligibleInventory: {
      activeSites,
      activePlacements,
    },
    estimatedPublisherSharePct: Number((avgShareBps / 100).toFixed(1)),
    estimatedPublisherNetMinor: Math.round((budget * avgShareBps) / 10_000),
    estimatedPlatformFeeMinor: Math.round((budget * (10_000 - avgShareBps)) / 10_000),
    confidenceLevel: activePlacements >= 5 ? 'medium' : 'low',
    scenarios: {
      prudent: mkScenario('Prudent', 0.75, 0.012, 0.03),
      central: mkScenario('Central', 1.0, 0.018, 0.05),
      favorable: mkScenario('Favorable', 1.32, 0.026, 0.075),
    },
    disclaimer:
      'Estimations indicatives basées sur l’inventaire compatible sélectionné et des hypothèses prudentes. Aucun résultat n’est garanti.',
  };
}

// =============================================================================
// PDF §18.4 — SSRF-Safe Website Quality Analysis (Speed, Mobile, SEO, Security)
// =============================================================================
export async function analyzePublisherWebsiteQuality(websiteId: string, publisherUserId: string) {
  const db = getDb();
  const row = db
    .prepare('SELECT * FROM websites WHERE id = ? AND publisher_user_id = ?')
    .get(websiteId, publisherUserId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Site introuvable ou accès refusé.');

  const site = mapWebsite(row);
  await assertSafePublicDomain(site.domain);

  const checks: Array<{ key: string; label: string; ok: boolean; detail: string; weight: number }> = [];
  let ttfbMs = 0;
  let httpStatus = 0;
  let html = '';

  const t0 = Date.now();
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    const res = await fetch(`https://${site.domain}/`, {
      signal: controller.signal,
      redirect: 'manual',
      headers: { 'User-Agent': 'WhatsAds-QualityBot/2.0 (+https://whatsads.app)' },
    });
    clearTimeout(timer);
    ttfbMs = Date.now() - t0;
    httpStatus = res.status;
    if (res.ok) {
      html = (await res.text()).slice(0, 128_000);
    }
  } catch (err) {
    ttfbMs = Date.now() - t0;
    checks.push({
      key: 'accessibility',
      label: 'Accessibilité HTTPS',
      ok: false,
      detail: err instanceof Error ? err.message.slice(0, 100) : 'Délai dépassé',
      weight: 25,
    });
  }

  if (httpStatus > 0) {
    const httpsOk = httpStatus >= 200 && httpStatus < 400;
    checks.push({
      key: 'accessibility',
      label: 'Accessibilité HTTPS',
      ok: httpsOk,
      detail: `Réponse HTTP ${httpStatus}`,
      weight: 25,
    });
    checks.push({
      key: 'speed',
      label: 'Rapidité serveur (TTFB)',
      ok: ttfbMs <= 1200,
      detail: `${ttfbMs} ms (${ttfbMs <= 600 ? 'excellent' : ttfbMs <= 1200 ? 'bon' : 'lent — optimise le cache'})`,
      weight: 20,
    });
    const hasViewport = /<meta[^>]+name=["']viewport["']/i.test(html);
    checks.push({
      key: 'mobile',
      label: 'Compatibilité mobile (viewport)',
      ok: hasViewport,
      detail: hasViewport ? 'Balise viewport détectée' : 'Balise viewport manquante',
      weight: 15,
    });
    const hasTitle = /<title[^>]*>[^<]{5,}/i.test(html);
    checks.push({
      key: 'seo_title',
      label: 'Titre SEO valide',
      ok: hasTitle,
      detail: hasTitle ? 'Balise <title> présente' : 'Balise <title> absente ou trop courte',
      weight: 15,
    });
    const hasDesc = /<meta[^>]+name=["']description["'][^>]+content=["'][^"']{20,}/i.test(html);
    checks.push({
      key: 'seo_desc',
      label: 'Meta Description',
      ok: hasDesc,
      detail: hasDesc ? 'Meta description détectée' : 'Meta description absente ou trop courte',
      weight: 10,
    });
    const noSpammyPopups = !/alert\(|document\.write\(/i.test(html);
    checks.push({
      key: 'ux_safety',
      label: 'Sécurité & UX propre',
      ok: noSpammyPopups,
      detail: noSpammyPopups ? 'Aucun script intrusif évident' : 'Scripts intrusifs potentiels détectés',
      weight: 15,
    });
  }

  const totalWeight = checks.reduce((a, c) => a + c.weight, 0) || 100;
  const passedWeight = checks.reduce((a, c) => a + (c.ok ? c.weight : 0), 0);
  const analysisScore = Math.max(30, Math.min(100, Math.round((passedWeight / totalWeight) * 100)));
  const note = `Analyse ${new Date().toLocaleDateString('fr-FR')} : ${analysisScore}/100 (HTTP ${httpStatus || 'err'}, TTFB ${ttfbMs} ms).`;

  const ts = nowIso();
  db.prepare(`
    UPDATE websites
    SET quality_score = ?, last_check_note = ?, updated_at = ?
    WHERE id = ?
  `).run(analysisScore, note, ts, site.id);
  schedulePostgresTablesSync(['websites'], 600);

  return {
    websiteId: site.id,
    domain: site.domain,
    analysisScore,
    ttfbMs,
    httpStatus,
    checks,
    note,
  };
}

// =============================================================================
// Full Per-Campaign Website Analytics, Bot/Boost Alerts & RBAC IP Visibility
// =============================================================================
function aggregateWebEventsAnalytics(
  scopeSql: string,
  args: Array<string | number | null>,
  opts?: { includeRawIp?: boolean }
) {
  const db = getDb();
  const includeRawIp = Boolean(opts?.includeRawIp);

  const summary = db
    .prepare(`
      SELECT
        COUNT(*) AS total_events,
        SUM(CASE WHEN e.event_type = 'web_ad_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN e.event_type = 'web_ad_viewable_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS viewable_impressions,
        SUM(CASE WHEN e.event_type = 'web_ad_click' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS clicks,
        COUNT(DISTINCT CASE WHEN e.quality_status = 'green' THEN COALESCE(NULLIF(e.session_id, ''), e.ip_hash) END) AS real_visits,
        SUM(CASE WHEN e.quality_status = 'green' AND COALESCE(e.is_repeat_visit, 0) = 1 THEN 1 ELSE 0 END) AS repeat_visits,
        SUM(CASE WHEN e.event_type IN ('web_lead', 'web_signup', 'web_purchase', 'web_conversion_validated') AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS conversions,
        SUM(CASE WHEN e.quality_status = 'green' THEN 1 ELSE 0 END) AS valid_count,
        SUM(CASE WHEN e.quality_status IN ('yellow', 'orange', 'blocked') THEN 1 ELSE 0 END) AS filtered_count,
        SUM(CASE WHEN e.quality_status = 'blocked' THEN 1 ELSE 0 END) AS blocked_count,
        SUM(CASE WHEN COALESCE(e.is_bot_flagged, 0) = 1 THEN 1 ELSE 0 END) AS bot_blocked_count,
        SUM(CASE WHEN e.quality_status = 'green' THEN e.publisher_earning_minor ELSE 0 END) AS publisher_earning_minor,
        SUM(CASE WHEN e.quality_status = 'green' THEN e.cost_minor ELSE 0 END) AS gross_spend_minor
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_placements p ON p.id = e.placement_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${scopeSql}
    `)
    .get(...args) as Record<string, unknown>;

  const byCampaignRaw = db
    .prepare(`
      SELECT
        COALESCE(c.id, 'direct_or_house') AS web_campaign_id,
        COALESCE(c.title, 'Trafic Direct / Vitrine Locale') AS campaign_title,
        COALESCE(c.billing_model, 'CPM') AS billing_model,
        COALESCE(c.objective, 'traffic') AS objective,
        SUM(CASE WHEN e.event_type = 'web_ad_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN e.event_type = 'web_ad_viewable_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS viewable_impressions,
        SUM(CASE WHEN e.event_type = 'web_ad_click' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS clicks,
        COUNT(DISTINCT CASE WHEN e.quality_status = 'green' THEN COALESCE(NULLIF(e.session_id, ''), e.ip_hash) END) AS real_visits,
        SUM(CASE WHEN e.quality_status = 'green' AND COALESCE(e.is_repeat_visit, 0) = 1 THEN 1 ELSE 0 END) AS repeat_visits,
        SUM(CASE WHEN e.event_type IN ('web_lead', 'web_signup', 'web_purchase', 'web_conversion_validated') AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS conversions,
        SUM(CASE WHEN COALESCE(e.is_bot_flagged, 0) = 1 OR e.quality_status = 'blocked' THEN 1 ELSE 0 END) AS bots_blocked,
        SUM(CASE WHEN e.quality_status = 'green' THEN e.publisher_earning_minor ELSE 0 END) AS publisher_earning_minor,
        SUM(CASE WHEN e.quality_status = 'green' THEN e.cost_minor ELSE 0 END) AS gross_spend_minor
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_placements p ON p.id = e.placement_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${scopeSql}
      GROUP BY COALESCE(c.id, 'direct_or_house'), COALESCE(c.title, 'Trafic Direct / Vitrine Locale'), COALESCE(c.billing_model, 'CPM'), COALESCE(c.objective, 'traffic')
      ORDER BY impressions DESC, clicks DESC
      LIMIT 40
    `)
    .all(...args) as Array<Record<string, unknown>>;

  const byCountryRaw = db
    .prepare(`
      SELECT
        e.country_code,
        SUM(CASE WHEN e.event_type = 'web_ad_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN e.event_type = 'web_ad_click' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN e.event_type IN ('web_lead', 'web_signup', 'web_purchase', 'web_conversion_validated') AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS conversions,
        SUM(CASE WHEN e.quality_status IN ('orange', 'blocked') THEN 1 ELSE 0 END) AS blocked,
        SUM(CASE WHEN e.quality_status = 'green' THEN e.publisher_earning_minor ELSE 0 END) AS revenue_minor
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_placements p ON p.id = e.placement_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${scopeSql}
      GROUP BY e.country_code
      ORDER BY impressions DESC, clicks DESC
      LIMIT 40
    `)
    .all(...args) as Array<Record<string, unknown>>;

  const byCityRaw = db
    .prepare(`
      SELECT e.country_code, COALESCE(NULLIF(e.city, ''), 'Non précisée') AS city, COUNT(*) AS events,
        SUM(CASE WHEN e.quality_status = 'blocked' THEN 1 ELSE 0 END) AS blocked
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_placements p ON p.id = e.placement_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${scopeSql}
      GROUP BY e.country_code, COALESCE(NULLIF(e.city, ''), 'Non précisée')
      ORDER BY events DESC
      LIMIT 30
    `)
    .all(...args) as Array<Record<string, unknown>>;

  const byDistrictRaw = db
    .prepare(`
      SELECT e.country_code, COALESCE(NULLIF(e.city, ''), '') AS city, COALESCE(NULLIF(e.district, ''), 'Zone Urbaine') AS district, COUNT(*) AS events
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_placements p ON p.id = e.placement_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${scopeSql}
      GROUP BY e.country_code, COALESCE(NULLIF(e.city, ''), ''), COALESCE(NULLIF(e.district, ''), 'Zone Urbaine')
      ORDER BY events DESC
      LIMIT 30
    `)
    .all(...args) as Array<Record<string, unknown>>;

  const simpleGroup = (colExpr: string, limit = 16) =>
    db
      .prepare(`
        SELECT ${colExpr} AS label, COUNT(*) AS events,
          SUM(CASE WHEN e.quality_status = 'green' THEN 1 ELSE 0 END) AS valid_events,
          SUM(CASE WHEN COALESCE(e.is_bot_flagged, 0) = 1 OR e.quality_status = 'blocked' THEN 1 ELSE 0 END) AS blocked_events
        FROM web_ad_events e
        INNER JOIN websites w ON w.id = e.website_id
        LEFT JOIN web_placements p ON p.id = e.placement_id
        LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
        WHERE ${scopeSql}
        GROUP BY ${colExpr}
        ORDER BY events DESC
        LIMIT ${limit}
      `)
      .all(...args) as Array<{ label: string; events: number; valid_events: number; blocked_events: number }>;

  const byDeviceRaw = db
    .prepare(`
      SELECT e.device_type,
        SUM(CASE WHEN e.event_type = 'web_ad_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN e.event_type = 'web_ad_click' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS clicks
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_placements p ON p.id = e.placement_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${scopeSql}
      GROUP BY e.device_type
    `)
    .all(...args) as Array<Record<string, unknown>>;

  const byFormatRaw = db
    .prepare(`
      SELECT COALESCE(p.format, 'banner') AS format,
        SUM(CASE WHEN e.event_type = 'web_ad_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN e.event_type = 'web_ad_click' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN e.quality_status = 'green' THEN e.publisher_earning_minor ELSE 0 END) AS revenue_minor
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_placements p ON p.id = e.placement_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${scopeSql}
      GROUP BY COALESCE(p.format, 'banner')
      ORDER BY impressions DESC
    `)
    .all(...args) as Array<Record<string, unknown>>;

  const bySiteRaw = db
    .prepare(`
      SELECT w.id AS website_id, w.domain, w.site_name, w.sanction_status, w.bot_strike_count,
        SUM(CASE WHEN e.event_type = 'web_ad_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN e.event_type = 'web_ad_click' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN e.quality_status IN ('orange', 'blocked') THEN 1 ELSE 0 END) AS blocked,
        SUM(CASE WHEN e.quality_status = 'green' THEN e.publisher_earning_minor ELSE 0 END) AS revenue_minor
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_placements p ON p.id = e.placement_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${scopeSql}
      GROUP BY w.id, w.domain, w.site_name, w.sanction_status, w.bot_strike_count
      ORDER BY impressions DESC
      LIMIT 30
    `)
    .all(...args) as Array<Record<string, unknown>>;

  const dailyRaw = db
    .prepare(`
      SELECT substr(e.created_at, 1, 10) AS day,
        SUM(CASE WHEN e.event_type = 'web_ad_impression' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS impressions,
        SUM(CASE WHEN e.event_type = 'web_ad_click' AND e.quality_status = 'green' THEN 1 ELSE 0 END) AS clicks,
        SUM(CASE WHEN e.quality_status IN ('orange', 'blocked') THEN 1 ELSE 0 END) AS blocked
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_placements p ON p.id = e.placement_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${scopeSql}
      GROUP BY substr(e.created_at, 1, 10)
      ORDER BY day DESC
      LIMIT 14
    `)
    .all(...args) as Array<Record<string, unknown>>;

  const recentRaw = db
    .prepare(`
      SELECT e.id, e.request_id, e.web_campaign_id, COALESCE(c.title, 'Trafic Direct / Vitrine') AS campaign_title,
             e.event_type, e.is_billable, e.quality_status, e.quality_reason,
             e.country_code, e.city, e.district, e.device_type, e.os_name, e.browser_name, e.language,
             e.session_id, e.is_repeat_visit, e.visit_objective, e.age_bracket, e.gender,
             e.ip_address, e.isp_or_asn, e.latency_ms, e.webrtc_leak, e.vpn_risk_score, e.is_bot_flagged, e.evidence_sha256,
             e.cost_minor, e.publisher_earning_minor, e.created_at,
             w.domain AS site_domain, p.name AS placement_name, p.format AS placement_format
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_placements p ON p.id = e.placement_id
      LEFT JOIN web_campaigns c ON c.id = e.web_campaign_id
      WHERE ${scopeSql}
      ORDER BY e.created_at DESC
      LIMIT 80
    `)
    .all(...args) as Array<Record<string, unknown>>;

  const recentAlerts = db
    .prepare(`
      SELECT f.id, f.alert_type, f.severity, f.details_json,
             CASE WHEN f.status != 'open' THEN 1 ELSE 0 END AS resolved,
             f.created_at
      FROM fraud_alerts f
      WHERE f.alert_type IN ('WEB_BOT_BLOCKED', 'WEB_BOOST_TRAFFIC_BLOCKED', 'WEB_VPN_PROXY_BLOCKED')
      ORDER BY f.created_at DESC
      LIMIT 30
    `)
    .all() as Array<Record<string, unknown>>;

  const impressions = Number(summary?.impressions || 0);
  const viewable = Number(summary?.viewable_impressions || 0);
  const clicks = Number(summary?.clicks || 0);
  const publisherEarningMinor = Number(summary?.publisher_earning_minor || 0);

  return {
    ipVisibleToViewer: includeRawIp,
    summary: {
      totalEvents: Number(summary?.total_events || 0),
      impressions,
      viewableImpressions: viewable,
      clicks,
      realVisits: Number(summary?.real_visits || 0),
      repeatVisits: Number(summary?.repeat_visits || 0),
      conversions: Number(summary?.conversions || 0),
      validCount: Number(summary?.valid_count || 0),
      filteredCount: Number(summary?.filtered_count || 0),
      blockedCount: Number(summary?.blocked_count || 0),
      botBlockedCount: Number(summary?.bot_blocked_count || 0),
      ctrPct: impressions > 0 ? Number(((clicks / impressions) * 100).toFixed(2)) : 0,
      viewabilityPct: impressions > 0 ? Number(((viewable / impressions) * 100).toFixed(1)) : 0,
      ecpmMinor: impressions > 0 ? Math.round((publisherEarningMinor / impressions) * 1000) : 0,
      publisherEarningMinor,
      grossSpendMinor: Number(summary?.gross_spend_minor || 0),
    },
    byCampaign: byCampaignRaw.map((c) => {
      const imp = Number(c.impressions || 0);
      const clk = Number(c.clicks || 0);
      return {
        webCampaignId: String(c.web_campaign_id),
        campaignTitle: String(c.campaign_title || 'Campagne Web'),
        billingModel: String(c.billing_model || 'CPM'),
        objective: String(c.objective || 'traffic'),
        impressions: imp,
        viewableImpressions: Number(c.viewable_impressions || 0),
        clicks: clk,
        realVisits: Number(c.real_visits || 0),
        repeatVisits: Number(c.repeat_visits || 0),
        conversions: Number(c.conversions || 0),
        botsBlocked: Number(c.bots_blocked || 0),
        ctrPct: imp > 0 ? Number(((clk / imp) * 100).toFixed(2)) : 0,
        publisherEarningMinor: Number(c.publisher_earning_minor || 0),
        grossSpendMinor: Number(c.gross_spend_minor || 0),
      };
    }),
    byCountry: byCountryRaw.map((c) => {
      const cc = String(c.country_code || 'ZZ');
      const geo = resolveCountryGeo(cc);
      return {
        countryCode: cc,
        countryName: geo.name,
        lat: geo.lat,
        lng: geo.lng,
        impressions: Number(c.impressions || 0),
        clicks: Number(c.clicks || 0),
        conversions: Number(c.conversions || 0),
        blocked: Number(c.blocked || 0),
        revenueMinor: Number(c.revenue_minor || 0),
      };
    }),
    byCity: byCityRaw.map((c) => ({
      countryCode: String(c.country_code || 'ZZ'),
      city: String(c.city || 'Non précisée'),
      events: Number(c.events || 0),
      blocked: Number(c.blocked || 0),
    })),
    byDistrict: byDistrictRaw.map((d) => ({
      countryCode: String(d.country_code || 'ZZ'),
      city: String(d.city || ''),
      district: String(d.district || 'Zone Urbaine'),
      events: Number(d.events || 0),
    })),
    byDevice: byDeviceRaw.map((d) => ({
      device: String(d.device_type || 'mobile'),
      impressions: Number(d.impressions || 0),
      clicks: Number(d.clicks || 0),
    })),
    byOs: simpleGroup("COALESCE(NULLIF(e.os_name, ''), 'Autre')"),
    byBrowser: simpleGroup("COALESCE(NULLIF(e.browser_name, ''), 'Navigateur Web')"),
    byLanguage: simpleGroup("COALESCE(NULLIF(e.language, ''), 'fr')"),
    byObjective: simpleGroup("COALESCE(NULLIF(e.visit_objective, ''), 'discovery_impression')"),
    byAgeBracket: simpleGroup("COALESCE(NULLIF(e.age_bracket, ''), 'Non renseigné')"),
    byGender: simpleGroup("COALESCE(NULLIF(e.gender, ''), 'Non renseigné')"),
    byFormat: byFormatRaw.map((f) => ({
      format: String(f.format || 'banner'),
      impressions: Number(f.impressions || 0),
      clicks: Number(f.clicks || 0),
      revenueMinor: Number(f.revenue_minor || 0),
    })),
    bySite: bySiteRaw.map((s) => ({
      websiteId: String(s.website_id),
      domain: String(s.domain),
      siteName: String(s.site_name || s.domain),
      sanctionStatus: String(s.sanction_status || 'none'),
      botStrikeCount: Number(s.bot_strike_count || 0),
      impressions: Number(s.impressions || 0),
      clicks: Number(s.clicks || 0),
      blocked: Number(s.blocked || 0),
      revenueMinor: Number(s.revenue_minor || 0),
    })),
    dailySeries: dailyRaw.reverse().map((d) => ({
      day: String(d.day),
      impressions: Number(d.impressions || 0),
      clicks: Number(d.clicks || 0),
      blocked: Number(d.blocked || 0),
    })),
    botAlerts: recentAlerts.map((a) => {
      let details: Record<string, unknown> = {};
      try {
        details = JSON.parse(String(a.details_json || '{}')) as Record<string, unknown>;
      } catch {
        details = {};
      }
      return {
        id: String(a.id),
        alertType: String(a.alert_type),
        severity: String(a.severity),
        details,
        resolved: Number(a.resolved || 0) === 1,
        createdAt: String(a.created_at),
      };
    }),
    recentEvents: recentRaw.map((r) => ({
      id: String(r.id),
      requestId: String(r.request_id || ''),
      webCampaignId: r.web_campaign_id ? String(r.web_campaign_id) : null,
      campaignTitle: String(r.campaign_title || 'Trafic Direct'),
      eventType: String(r.event_type),
      isBillable: Number(r.is_billable) === 1,
      qualityStatus: String(r.quality_status || 'green'),
      qualityReason: r.quality_reason ? String(r.quality_reason) : null,
      countryCode: String(r.country_code || 'ZZ'),
      city: r.city ? String(r.city) : null,
      district: r.district ? String(r.district) : null,
      deviceType: String(r.device_type || 'mobile'),
      osName: r.os_name ? String(r.os_name) : 'Autre',
      browserName: r.browser_name ? String(r.browser_name) : 'Navigateur Web',
      language: r.language ? String(r.language) : 'fr',
      sessionId: r.session_id ? String(r.session_id) : null,
      isRepeatVisit: Number(r.is_repeat_visit || 0) === 1,
      visitObjective: r.visit_objective ? String(r.visit_objective) : 'discovery_impression',
      ageBracket: r.age_bracket ? String(r.age_bracket) : null,
      gender: r.gender ? String(r.gender) : null,
      // Strict RBAC: raw IP NEVER sent to Publishers
      ipAddress: includeRawIp && r.ip_address ? String(r.ip_address) : null,
      ispOrAsn: r.isp_or_asn ? String(r.isp_or_asn) : null,
      latencyMs: r.latency_ms != null ? Number(r.latency_ms) : null,
      webrtcLeak: Number(r.webrtc_leak || 0) === 1,
      vpnRiskScore: r.vpn_risk_score != null ? Number(r.vpn_risk_score) : 0,
      isBotFlagged: Number(r.is_bot_flagged || 0) === 1,
      evidenceSha256: r.evidence_sha256 ? String(r.evidence_sha256) : null,
      costMinor: Number(r.cost_minor || 0),
      publisherEarningMinor: Number(r.publisher_earning_minor || 0),
      siteDomain: String(r.site_domain || ''),
      placementName: r.placement_name ? String(r.placement_name) : '',
      placementFormat: r.placement_format ? String(r.placement_format) : '',
      createdAt: String(r.created_at),
    })),
  };
}

export function getPublisherWebAnalytics(publisherUserId: string, websiteId?: string) {
  if (websiteId) {
    return aggregateWebEventsAnalytics('w.publisher_user_id = ? AND w.id = ?', [publisherUserId, websiteId], {
      includeRawIp: false,
    });
  }
  return aggregateWebEventsAnalytics('w.publisher_user_id = ?', [publisherUserId], {
    includeRawIp: false,
  });
}

export function getAdvertiserWebAnalytics(advertiserUserId: string, webCampaignId?: string) {
  if (webCampaignId) {
    return aggregateWebEventsAnalytics(
      'c.advertiser_user_id = ? AND c.id = ?',
      [advertiserUserId, webCampaignId],
      { includeRawIp: true }
    );
  }
  return aggregateWebEventsAnalytics('c.advertiser_user_id = ?', [advertiserUserId], {
    includeRawIp: true,
  });
}

export function getAgencyWebAnalytics(agencyUserId: string, webCampaignId?: string) {
  const baseScope = `(c.advertiser_user_id = ?
    OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
    OR c.campaign_id IN (
      SELECT id FROM campaigns WHERE advertiser_user_id = ? OR client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
    ))`;
  if (webCampaignId) {
    return aggregateWebEventsAnalytics(
      `${baseScope} AND c.id = ?`,
      [agencyUserId, agencyUserId, agencyUserId, agencyUserId, webCampaignId],
      { includeRawIp: true }
    );
  }
  return aggregateWebEventsAnalytics(baseScope, [agencyUserId, agencyUserId, agencyUserId, agencyUserId], {
    includeRawIp: true,
  });
}

export function recordWebsiteCalibrationProbe(params: {
  token: string;
  ip: string;
  userAgent: string;
  headers?: IncomingHttpHeaders;
  countryCode?: string | null;
}): { site: WebsiteRecord; detectedCountry: string; city: string | null; district: string | null } | null {
  const db = getDb();
  const row = db.prepare('SELECT * FROM websites WHERE calibration_token = ?').get(params.token) as
    | Record<string, unknown>
    | undefined;
  if (!row) return null;

  const isBot = WEB_BOT_UA_RE.test(params.userAgent || '');
  const tel = extractRequestTelemetry({
    headers: params.headers,
    userAgent: params.userAgent,
    fallbackCountryCode: params.countryCode || String(row.country_code || 'BJ'),
    explicitSource: 'web_calibration',
  });

  if (!isBot) {
    let districts: Record<
      string,
      { key: string; countryCode: string; city: string; district: string; count: number; pct: number }
    > = {};
    try {
      districts = JSON.parse(String(row.measured_districts_json || '{}'));
    } catch {
      districts = {};
    }
    const cityLabel = tel.city || 'Cotonou';
    const distLabel = tel.district || 'Centre Urbain';
    const dKey = `${tel.countryCode}|${cityLabel.toLowerCase()}|${distLabel.toLowerCase()}`;
    const prev = districts[dKey];
    districts[dKey] = {
      key: dKey,
      countryCode: tel.countryCode,
      city: cityLabel,
      district: distLabel,
      count: (prev?.count || 0) + 1,
      pct: 0,
    };
    const total = Object.values(districts).reduce((s, d) => s + d.count, 0) || 1;
    for (const d of Object.values(districts)) {
      d.pct = Math.round((d.count / total) * 100);
    }
    const now = nowIso();
    const badges = Object.values(districts)
      .filter((d) => (d.pct >= 50 && d.count >= 2) || d.count >= 4)
      .map((d) => ({
        badgeLabel: formatDistrictCertificationBadge(d.district, d.city),
        district: d.district,
        city: d.city,
        countryCode: d.countryCode,
        sharePct: d.pct,
        interactionsCount: d.count,
        certifiedAt: now,
      }));

    db.prepare(`
      UPDATE websites
      SET calibration_clicks = COALESCE(calibration_clicks, 0) + 1,
          calibrated_at = COALESCE(calibrated_at, ?),
          measured_districts_json = ?,
          certified_district_badges_json = ?,
          updated_at = ?
      WHERE id = ?
    `).run(now, JSON.stringify(districts), JSON.stringify(badges), now, String(row.id));
    schedulePostgresRowSync('websites', String(row.id), 1500);
  }

  return {
    site: mapWebsite(db.prepare('SELECT * FROM websites WHERE id = ?').get(String(row.id)) as Record<string, unknown>),
    detectedCountry: tel.countryCode,
    city: tel.city,
    district: tel.district,
  };
}

export function adminSanctionWebsite(params: {
  websiteId: string;
  action: 'warning' | 'freeze_payout' | 'suspend' | 'ban' | 'rehabilitate';
  reason: string;
  adminUserId: string;
}): WebsiteRecord {
  const db = getDb();
  const row = db.prepare('SELECT * FROM websites WHERE id = ?').get(params.websiteId) as
    | Record<string, unknown>
    | undefined;
  if (!row) throw new Error('Site introuvable.');

  const existing = mapWebsite(row);
  const ts = nowIso();
  const cleanReason = String(params.reason || 'Décision modération anti-fraude Web').trim().slice(0, 240);

  if (params.action === 'rehabilitate') {
    db.prepare(`
      UPDATE websites
      SET sanction_status = 'none', status = 'active', bot_strike_count = 0,
          last_check_note = ?, updated_at = ?
      WHERE id = ?
    `).run(`Site réhabilité par Admin : ${cleanReason}`, ts, existing.id);
    sendNotification({
      userId: existing.publisherUserId,
      title: '✅ Site Web réhabilité sur WhatsAds',
      body: `Votre site ${existing.domain} est de nouveau actif et rémunéré. Motif : ${cleanReason}`,
      channel: 'in_app',
    });
  } else if (params.action === 'warning') {
    db.prepare(`
      UPDATE websites
      SET sanction_status = 'warned', last_bot_sanction_at = ?, last_check_note = ?, updated_at = ?
      WHERE id = ?
    `).run(ts, `Avertissement Admin : ${cleanReason}`, ts, existing.id);
    applyPublisherSanction({
      publisherUserId: existing.publisherUserId,
      sanctionType: 'warning',
      severityLevel: 1,
      reason: `[Site ${existing.domain}] ${cleanReason}`,
      adminUserId: params.adminUserId,
      automatic: false,
    });
  } else if (params.action === 'freeze_payout') {
    db.prepare(`
      UPDATE websites
      SET sanction_status = 'payout_frozen', last_bot_sanction_at = ?, last_check_note = ?, updated_at = ?
      WHERE id = ?
    `).run(ts, `Paiements gelés (0 FCFA) : ${cleanReason}`, ts, existing.id);
    applyPublisherSanction({
      publisherUserId: existing.publisherUserId,
      sanctionType: 'earnings_penalty',
      severityLevel: 2,
      reason: `[Site ${existing.domain} - 0 FCFA boost/bot] ${cleanReason}`,
      adminUserId: params.adminUserId,
      automatic: false,
    });
  } else if (params.action === 'suspend') {
    db.prepare(`
      UPDATE websites
      SET sanction_status = 'suspended', status = 'suspended', last_bot_sanction_at = ?, last_check_note = ?, updated_at = ?
      WHERE id = ?
    `).run(ts, `Site suspendu : ${cleanReason}`, ts, existing.id);
    applyPublisherSanction({
      publisherUserId: existing.publisherUserId,
      sanctionType: 'temporary_ban',
      severityLevel: 3,
      reason: `[Suspension Site ${existing.domain}] ${cleanReason}`,
      adminUserId: params.adminUserId,
      automatic: false,
    });
  } else if (params.action === 'ban') {
    db.prepare(`
      UPDATE websites
      SET sanction_status = 'banned', status = 'suspended', last_bot_sanction_at = ?, last_check_note = ?, updated_at = ?
      WHERE id = ?
    `).run(ts, `Site banni : ${cleanReason}`, ts, existing.id);
    applyPublisherSanction({
      publisherUserId: existing.publisherUserId,
      sanctionType: 'permanent_ban',
      severityLevel: 4,
      reason: `[Bannissement définitif Site ${existing.domain}] ${cleanReason}`,
      adminUserId: params.adminUserId,
      automatic: false,
    });
  }

  schedulePostgresTablesSync(['websites', 'users', 'publisher_profiles', 'notifications', 'audit_logs'], 400);
  return mapWebsite(db.prepare('SELECT * FROM websites WHERE id = ?').get(existing.id) as Record<string, unknown>);
}

// =============================================================================
// Dedicated Admin Web Center (Sites, Placements, Campaigns, Traffic & Map)
// =============================================================================
export function getAdminWebCenterOverview() {
  const db = getDb();
  const sites = db
    .prepare(`
      SELECT w.*, u.email AS publisher_email,
        (SELECT COUNT(*) FROM web_placements p WHERE p.website_id = w.id) AS placements_count
      FROM websites w
      LEFT JOIN users u ON u.id = w.publisher_user_id
      ORDER BY w.created_at DESC
      LIMIT 150
    `)
    .all() as Array<Record<string, unknown>>;

  const placements = db
    .prepare(`
      SELECT p.*, w.domain AS site_domain, w.site_name, w.category AS site_category,
             w.country_code AS site_country, w.quality_score AS site_quality_score
      FROM web_placements p
      INNER JOIN websites w ON w.id = p.website_id
      ORDER BY p.created_at DESC
      LIMIT 150
    `)
    .all() as Array<Record<string, unknown>>;

  const campaigns = db
    .prepare(`
      SELECT c.*, u.email AS advertiser_email
      FROM web_campaigns c
      LEFT JOIN users u ON u.id = c.advertiser_user_id
      ORDER BY c.created_at DESC
      LIMIT 150
    `)
    .all() as Array<Record<string, unknown>>;

  const analytics = aggregateWebEventsAnalytics('1=1', [], { includeRawIp: true });
  const globalPolicy = getWebAdsGlobalPolicy();

  return {
    globalPolicy,
    sites: sites.map((r) => ({
      ...mapWebsite(r),
      publisherEmail: r.publisher_email ? String(r.publisher_email) : '',
      placementsCount: Number(r.placements_count || 0),
    })),
    placements: placements.map(mapPlacement),
    campaigns: campaigns.map((r) => ({
      ...mapCampaign(r),
      advertiserEmail: r.advertiser_email ? String(r.advertiser_email) : '',
    })),
    analytics,
  };
}

export function adminUpdateWebsite(
  websiteId: string,
  patch: {
    verificationStatus?: 'pending' | 'verified' | 'rejected';
    status?: 'active' | 'paused' | 'suspended';
    qualityScore?: number;
    revenueShareBps?: number;
    category?: string;
    ageRating?: SiteAgeRating;
    adminCategoryLocked?: boolean;
    blockedAdCategories?: string[];
    allowedMediaTypes?: WebAdMediaType[];
    note?: string;
  }
): WebsiteRecord {
  const db = getDb();
  const row = db.prepare('SELECT * FROM websites WHERE id = ?').get(websiteId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Site introuvable.');
  const existing = mapWebsite(row);
  const ts = nowIso();

  const verificationStatus =
    patch.verificationStatus && ['pending', 'verified', 'rejected'].includes(patch.verificationStatus)
      ? patch.verificationStatus
      : existing.verificationStatus;
  const status =
    patch.status && ['active', 'paused', 'suspended'].includes(patch.status) ? patch.status : existing.status;
  const qualityScore =
    patch.qualityScore != null && Number.isFinite(Number(patch.qualityScore))
      ? Math.max(10, Math.min(100, Math.round(Number(patch.qualityScore))))
      : existing.qualityScore;
  const revenueShareBps =
    patch.revenueShareBps != null && Number.isFinite(Number(patch.revenueShareBps))
      ? Math.max(6500, Math.min(8500, Math.round(Number(patch.revenueShareBps))))
      : existing.revenueShareBps;
  const category = patch.category != null ? String(patch.category).slice(0, 60) : existing.category;
  const ageRating: SiteAgeRating =
    patch.ageRating && ['general', '16+', '18+'].includes(patch.ageRating) ? patch.ageRating : existing.ageRating;
  const adminCategoryLocked =
    patch.adminCategoryLocked != null ? (patch.adminCategoryLocked ? 1 : 0) : existing.adminCategoryLocked ? 1 : 0;
  const blockedAdCategories = patch.blockedAdCategories
    ? cleanStringList(patch.blockedAdCategories, existing.blockedAdCategories, 30)
    : existing.blockedAdCategories;
  const allowedMediaTypes = patch.allowedMediaTypes
    ? (cleanStringList(patch.allowedMediaTypes, existing.allowedMediaTypes, 10) as WebAdMediaType[])
    : existing.allowedMediaTypes;
  const note = patch.note != null ? String(patch.note).slice(0, 240) : existing.lastCheckNote;
  const verifiedAt = verificationStatus === 'verified' ? existing.verifiedAt || ts : existing.verifiedAt;

  db.prepare(`
    UPDATE websites
    SET verification_status = ?, status = ?, quality_score = ?, revenue_share_bps = ?,
        category = ?, age_rating = ?, admin_category_locked = ?,
        blocked_ad_categories_json = ?, allowed_media_types_json = ?,
        last_check_note = ?, verified_at = ?, updated_at = ?
    WHERE id = ?
  `).run(
    verificationStatus,
    status,
    qualityScore,
    revenueShareBps,
    category,
    ageRating,
    adminCategoryLocked,
    JSON.stringify(blockedAdCategories),
    JSON.stringify(allowedMediaTypes),
    note,
    verifiedAt,
    ts,
    websiteId
  );

  if (existing.canonicalAssetId) {
    registerOrUpdateCanonicalAsset({
      canonicalSiteId: `wa_web_${existing.id.slice(0, 12)}`,
      assetKind: 'website',
      ownerUserId: existing.publisherUserId,
      label: existing.siteName,
      url: `https://${existing.domain}`,
      countryCode: existing.countryCode,
      verificationStatus: verificationStatus === 'verified' ? 'verified' : 'pending',
      metadata: { websiteId: existing.id, domain: existing.domain, adminStatus: status, category, ageRating },
    });
  }
  schedulePostgresTablesSync(['websites', 'canonical_assets'], 600);
  return mapWebsite(db.prepare('SELECT * FROM websites WHERE id = ?').get(websiteId) as Record<string, unknown>);
}

export function adminUpdatePlacement(
  placementId: string,
  patch: {
    active?: boolean;
    floorCpmMinor?: number;
    dealType?: WebDealType;
    allowedDevices?: 'all' | 'mobile' | 'desktop';
  }
): WebPlacementRecord {
  const db = getDb();
  const row = db.prepare('SELECT * FROM web_placements WHERE id = ?').get(placementId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Emplacement introuvable.');
  const existing = mapPlacement(row);

  const active = patch.active != null ? (patch.active ? 1 : 0) : existing.active ? 1 : 0;
  const floorCpmMinor =
    patch.floorCpmMinor != null && Number.isFinite(Number(patch.floorCpmMinor))
      ? Math.max(50, Math.round(Number(patch.floorCpmMinor)))
      : existing.floorCpmMinor;
  const dealType =
    patch.dealType && ['open', 'direct_deal', 'sponsorship'].includes(patch.dealType) ? patch.dealType : existing.dealType;
  const allowedDevices =
    patch.allowedDevices && ['all', 'mobile', 'desktop'].includes(patch.allowedDevices)
      ? patch.allowedDevices
      : existing.allowedDevices;

  db.prepare(`
    UPDATE web_placements SET active = ?, floor_cpm_minor = ?, deal_type = ?, allowed_devices = ?, updated_at = ? WHERE id = ?
  `).run(active, floorCpmMinor, dealType, allowedDevices, nowIso(), placementId);
  schedulePostgresTablesSync(['web_placements'], 600);
  return mapPlacement(db.prepare('SELECT * FROM web_placements WHERE id = ?').get(placementId) as Record<string, unknown>);
}

export function adminUpdateWebCampaign(
  campaignId: string,
  patch: {
    status?: 'draft' | 'active' | 'paused' | 'completed' | 'cancelled' | 'stopped';
    adCategory?: string;
    sensitivityLevel?: AdSensitivityLevel;
    moderationStatus?: 'approved' | 'pending_review' | 'rejected';
    moderationNote?: string;
  }
): WebCampaignRecord {
  const db = getDb();
  const row = db.prepare('SELECT * FROM web_campaigns WHERE id = ?').get(campaignId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('Campagne Web introuvable.');
  const existing = mapCampaign(row);

  const moderationStatus =
    patch.moderationStatus && ['approved', 'pending_review', 'rejected'].includes(patch.moderationStatus)
      ? patch.moderationStatus
      : existing.moderationStatus;
  let targetStatus: WebCampaignRecord['status'] =
    patch.status && ['draft', 'active', 'paused', 'completed', 'cancelled', 'stopped'].includes(patch.status)
      ? patch.status
      : existing.status;

  if (moderationStatus === 'rejected' && !patch.status) {
    targetStatus = 'cancelled';
  } else if (patch.moderationStatus === 'approved' && !patch.status && existing.status === 'paused') {
    targetStatus = 'active';
  }

  if (
    ['completed', 'cancelled', 'stopped'].includes(existing.status) &&
    ['draft', 'active', 'paused'].includes(targetStatus)
  ) {
    throw new Error('Impossible de réactiver ou modifier vers un état actif une campagne Web déjà clôturée ou annulée.');
  }

  const adCategory = patch.adCategory ? String(patch.adCategory).slice(0, 60) : existing.adCategory;
  const sensitivityLevel: AdSensitivityLevel =
    patch.sensitivityLevel && ['standard', 'sensitive', 'adult_18_plus'].includes(patch.sensitivityLevel)
      ? patch.sensitivityLevel
      : adCategory === 'adult_18'
        ? 'adult_18_plus'
        : existing.sensitivityLevel;
  const moderationNote = patch.moderationNote != null ? String(patch.moderationNote).slice(0, 240) : existing.moderationNote;

  db.prepare(`
    UPDATE web_campaigns
    SET ad_category = ?, sensitivity_level = ?, moderation_status = ?, moderation_note = ?, updated_at = ?
    WHERE id = ?
  `).run(adCategory, sensitivityLevel, moderationStatus, moderationNote, nowIso(), campaignId);

  if (moderationStatus === 'rejected' && existing.moderationStatus !== 'rejected') {
    recordForensicIncident({
      userId: existing.advertiserUserId,
      userRole: 'advertiser',
      actorType: 'advertiser',
      campaignId,
      campaignTitle: existing.title,
      channelType: 'web_ads',
      sourceModule: 'web_ads_moderation',
      incidentCategory: 'creative_policy_rejection',
      methodCode: 'WEB_CAMPAIGN_MODERATION_REJECTED',
      severity: sensitivityLevel === 'adult_18_plus' ? 'high' : 'medium',
      actionTaken: 'campaign_rejected_cancelled',
      cause: `Refus modération Brand Safety (${adCategory})`,
      reason: moderationNote || 'Campagne Web refusée par la modération Brand Safety WhatsAds.',
      currency: existing.currency,
      requestPath: `/api/v1/web-ads/admin/campaigns/${campaignId}`,
      httpStatus: 200,
      rawEvidence: { adCategory, sensitivityLevel, previousStatus: existing.status, nextStatus: targetStatus },
    });
  }

  if (targetStatus !== existing.status) {
    if (targetStatus === 'draft') {
      db.prepare('UPDATE web_campaigns SET status = ?, updated_at = ? WHERE id = ?').run('draft', nowIso(), campaignId);
    } else {
      return setWebCampaignStatus(campaignId, existing.advertiserUserId, targetStatus, { isAdmin: true });
    }
  }

  schedulePostgresTablesSync(['web_campaigns'], 600);
  return mapCampaign(db.prepare('SELECT * FROM web_campaigns WHERE id = ?').get(campaignId) as Record<string, unknown>);
}



