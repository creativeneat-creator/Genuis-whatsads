import { randomUUID, randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { getDb, withTransaction } from '../../db/client.ts';
import {
  deleteRemotePostgresRow,
  queueIncrementalPostgresRow,
  schedulePostgresTablesSync,
} from '../../db/sync.service.ts';
import {
  incrementDailyRollup,
  getRollupTotals,
  getSeoSnapshotsByAssetIds,
  registerOrUpdateCanonicalAsset,
  normalizeAssetUrl,
  type CanonicalAssetSeoSnapshot,
} from '../asset-registry/assetRegistry.service.ts';
import { getAdminSiteSettings } from '../site/siteConfig.service.ts';
import { settleLocalAffiliateWalletPayout } from '../finance/ledger.service.ts';
import { handleExpressStockDecrementOnOrderConfirmed } from './expressCheckout.service.ts';
import { sanitizeSafeHttpUrl } from '../../../shared/expressCheckout.ts';

function sanitizeLocalOrPublicMediaUrl(raw: unknown): string {
  const s = String(raw || '').trim().slice(0, 500);
  if (!s) return '';
  if (s.startsWith('/api/v1/') || s.startsWith('/assets/') || s.startsWith('/src/assets/')) {
    return s;
  }
  return normalizeAssetUrl(s) || '';
}

export type AffiliatePayoutMode = 'manual' | 'auto_wallet';
export type AffiliatePayoutStatus = 'none' | 'pending_manual' | 'paid_manual' | 'paid_wallet';
export type DeliveryMode = 'pickup' | 'local_delivery' | 'both' | 'national_shipping' | 'digital_service';

export interface ProductOptionGroup {
  name: string;
  choices: string[];
}

export interface InitialProductInput {
  itemType?: 'product' | 'service' | 'offer';
  title: string;
  description?: string;
  priceMinor: number;
  comparePriceMinor?: number | null;
  imageUrl?: string;
  studioAssetId?: string | null;
  affiliateCommissionBps?: number | null;
  options?: ProductOptionGroup[];
  deliveryNote?: string;
  isFeatured?: boolean;
}

export function buildPublisherAffiliateRef(userId: string): string {
  return `PUB-${String(userId || '').slice(0, 6).toUpperCase()}`;
}

export function resolvePublisherByAffiliateRef(ref: string): { id: string; fullName: string; countryCode: string } | null {
  const clean = String(ref || '').trim().toUpperCase();
  if (!clean.startsWith('PUB-') || clean.length < 10) return null;
  const prefix = clean.slice(4, 10).toLowerCase();
  if (!/^[a-z0-9_-]{6}$/.test(prefix)) return null;
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, full_name, country_code FROM users
       WHERE LOWER(SUBSTR(id, 1, 6)) = ? AND role IN ('publisher', 'creator', 'influencer')
       ORDER BY created_at ASC
       LIMIT 1`
    )
    .get(prefix) as { id: string; full_name: string; country_code: string } | undefined;
  if (!row) return null;
  return { id: String(row.id), fullName: String(row.full_name || 'Éditeur'), countryCode: String(row.country_code || 'BJ') };
}

export interface BusinessRecord {
  id: string;
  ownerUserId: string;
  organizationId: string | null;
  clientId: string | null;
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
  openingHours: Record<string, string>;
  socialLinks: Record<string, string>;
  logoUrl: string;
  coverImageUrl: string;
  themeColor: string;
  currency: string;
  status: 'draft' | 'published' | 'paused';
  affiliateEnabled: boolean;
  affiliateDefaultBps: number;
  affiliatePayoutMode: AffiliatePayoutMode;
  affiliateAttributionDays: number;
  affiliateNote: string;
  fallbackImpressionsCount: number;
  deliveryMode: DeliveryMode;
  deliveryFeeMinor: number;
  deliveryFreeThresholdMinor: number | null;
  deliveryDelayLabel: string;
  deliveryZonesText: string;
  pickupAddressNote: string;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessProductRecord {
  id: string;
  businessId: string;
  ownerUserId: string;
  itemType: 'product' | 'service' | 'offer';
  title: string;
  description: string;
  priceMinor: number;
  comparePriceMinor: number | null;
  currency: string;
  categoryLabel: string;
  imageUrl: string;
  studioAssetId: string | null;
  affiliateCommissionBps: number | null;
  options: ProductOptionGroup[];
  deliveryNote: string;
  isFeatured: boolean;
  available: boolean;
  sortOrder: number;
  trackStock?: boolean;
  stockQty?: number | null;
  autoDisableStockOnZero?: boolean;
  externalBuyUrl?: string;
  restockWaitlistCount?: number;
  restockWaitlist?: Array<{ contact: string; channel: string; variantLabel: string; createdAt: string }>;
  createdAt: string;
  updatedAt: string;
}

export interface BusinessOrderRecord {
  id: string;
  businessId: string;
  productId: string | null;
  productTitle?: string | null;
  verificationCode: string;
  customerName: string;
  customerPhone: string;
  note: string;
  quantity: number;
  declaredAmountMinor: number;
  currency: string;
  sourceCampaignId: string | null;
  sourceChannel: string;
  affiliateRef: string | null;
  affiliateCommissionMinor: number;
  affiliatePayoutStatus: AffiliatePayoutStatus;
  affiliatePaidAt: string | null;
  affiliatePaidBy: string | null;
  affiliatePayoutTxId: string | null;
  selectedOptions: Record<string, unknown>;
  status: 'whatsapp_initiated' | 'quote_requested' | 'confirmed_sale' | 'cancelled';
  verifiedByOwnerAt: string | null;
  fulfillmentMode?: string | null;
  paymentMethod?: string | null;
  shippingCountry?: string | null;
  shippingCity?: string | null;
  shippingPostalCode?: string | null;
  shippingAddress?: string | null;
  receiptUrl?: string;
  createdAt: string;
  updatedAt: string;
}

function nowIso(): string {
  return new Date().toISOString();
}

function escapeHtml(raw: string): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLd(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

function safeParseObj(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === 'string' && v.trim()) out[k] = v.trim();
    }
    return out;
  } catch {
    return {};
  }
}

export function slugifyBusinessName(raw: string): string {
  const base = String(raw || 'vitrine')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'vitrine';
}

function sanitizePhoneDigits(raw: string): string {
  return String(raw || '').replace(/[^\d]/g, '').slice(0, 16);
}

function sanitizeThemeColor(raw: unknown): string {
  const str = String(raw || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(str) ? str : '#059669';
}

const DELIVERY_MODES: DeliveryMode[] = [
  'pickup',
  'local_delivery',
  'both',
  'national_shipping',
  'digital_service',
];

function sanitizeDeliveryMode(raw: unknown): DeliveryMode {
  const val = String(raw || '').trim() as DeliveryMode;
  return DELIVERY_MODES.includes(val) ? val : 'both';
}

function sanitizeProductOptions(raw: unknown): ProductOptionGroup[] {
  let list: unknown[] = [];
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      return [];
    }
  } else if (Array.isArray(raw)) {
    list = raw;
  }
  const out: ProductOptionGroup[] = [];
  for (const entry of list.slice(0, 4)) {
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as { name?: unknown; choices?: unknown };
    const name = String(obj.name || '').trim().slice(0, 40);
    if (!name) continue;
    const rawChoices = Array.isArray(obj.choices)
      ? obj.choices
      : typeof obj.choices === 'string'
        ? obj.choices.split(',')
        : [];
    const seen = new Set<string>();
    const choices: string[] = [];
    for (const c of rawChoices) {
      const label = String(c || '').trim().slice(0, 40);
      if (!label) continue;
      const key = label.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      choices.push(label);
      if (choices.length >= 12) break;
    }
    if (choices.length > 0) {
      out.push({ name, choices });
    }
  }
  return out;
}

function safeParseAnyObj(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'string') return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function mapBusinessRow(r: Record<string, unknown>): BusinessRecord {
  return {
    id: String(r.id),
    ownerUserId: String(r.owner_user_id),
    organizationId: r.organization_id ? String(r.organization_id) : null,
    clientId: r.client_id ? String(r.client_id) : null,
    slug: String(r.slug),
    canonicalAssetId: r.canonical_asset_id ? String(r.canonical_asset_id) : null,
    businessName: String(r.business_name || ''),
    category: String(r.category || 'Commerce général'),
    tagline: String(r.tagline || ''),
    description: String(r.description || ''),
    countryCode: String(r.country_code || 'BJ'),
    city: String(r.city || 'Cotonou'),
    addressText: String(r.address_text || ''),
    whatsappPhone: String(r.whatsapp_phone || ''),
    callPhone: String(r.call_phone || ''),
    emailPublic: String(r.email_public || ''),
    websiteUrl: String(r.website_url || ''),
    openingHours: safeParseObj(r.opening_hours_json),
    socialLinks: safeParseObj(r.social_links_json),
    logoUrl: String(r.logo_url || ''),
    coverImageUrl: String(r.cover_image_url || ''),
    themeColor: sanitizeThemeColor(r.theme_color),
    currency: String(r.currency || 'XOF'),
    status: (['draft', 'published', 'paused'].includes(String(r.status))
      ? String(r.status)
      : 'draft') as BusinessRecord['status'],
    affiliateEnabled: Number(r.affiliate_enabled || 0) === 1,
    affiliateDefaultBps: Math.max(0, Math.min(5000, Number(r.affiliate_default_bps ?? 1000))),
    affiliatePayoutMode: String(r.affiliate_payout_mode || 'manual') === 'auto_wallet' ? 'auto_wallet' : 'manual',
    affiliateAttributionDays: Math.max(1, Math.min(90, Number(r.affiliate_attribution_days ?? 30))),
    affiliateNote: String(r.affiliate_note || ''),
    fallbackImpressionsCount: Math.max(0, Number(r.fallback_impressions_count || 0)),
    deliveryMode: sanitizeDeliveryMode(r.delivery_mode),
    deliveryFeeMinor: Math.max(0, Number(r.delivery_fee_minor || 0)),
    deliveryFreeThresholdMinor:
      r.delivery_free_threshold_minor != null && Number(r.delivery_free_threshold_minor) > 0
        ? Math.round(Number(r.delivery_free_threshold_minor))
        : null,
    deliveryDelayLabel: String(r.delivery_delay_label || ''),
    deliveryZonesText: String(r.delivery_zones_text || ''),
    pickupAddressNote: String(r.pickup_address_note || ''),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapProductRow(r: Record<string, unknown>): BusinessProductRecord {
  let expressBlob: Record<string, unknown> = {};
  if (r.express_config_json && typeof r.express_config_json === 'string') {
    try {
      const parsed = JSON.parse(r.express_config_json);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        expressBlob = parsed as Record<string, unknown>;
      }
    } catch {
      expressBlob = {};
    }
  }
  const rawWaitlist = Array.isArray(expressBlob.restockWaitlist) ? expressBlob.restockWaitlist : [];
  const restockWaitlist = rawWaitlist
    .filter((w): w is Record<string, unknown> => Boolean(w && typeof w === 'object'))
    .map((w) => ({
      contact: String(w.contact || ''),
      channel: String(w.channel || 'whatsapp'),
      variantLabel: String(w.variantLabel || ''),
      createdAt: String(w.createdAt || ''),
    }))
    .filter((w) => w.contact.length > 0);

  return {
    id: String(r.id),
    businessId: String(r.business_id),
    ownerUserId: String(r.owner_user_id),
    itemType: (['product', 'service', 'offer'].includes(String(r.item_type))
      ? String(r.item_type)
      : 'product') as BusinessProductRecord['itemType'],
    title: String(r.title || ''),
    description: String(r.description || ''),
    priceMinor: Math.max(0, Number(r.price_minor || 0)),
    comparePriceMinor: r.compare_price_minor != null ? Number(r.compare_price_minor) : null,
    currency: String(r.currency || 'XOF'),
    categoryLabel: String(r.category_label || 'Catalogue'),
    imageUrl: String(r.image_url || ''),
    studioAssetId: r.studio_asset_id ? String(r.studio_asset_id) : null,
    affiliateCommissionBps:
      r.affiliate_commission_bps != null ? Math.max(0, Math.min(5000, Number(r.affiliate_commission_bps))) : null,
    options: sanitizeProductOptions(r.options_json),
    deliveryNote: String(r.delivery_note || ''),
    isFeatured: Number(r.is_featured || 0) === 1,
    available: Number(r.available ?? 1) === 1,
    sortOrder: Number(r.sort_order || 0),
    trackStock: Number(r.track_stock || 0) === 1,
    stockQty: r.stock_qty != null ? Math.max(0, Math.round(Number(r.stock_qty))) : null,
    autoDisableStockOnZero: Number(r.auto_disable_stock_on_zero || 0) === 1,
    externalBuyUrl: String(r.external_buy_url || ''),
    restockWaitlistCount: restockWaitlist.length,
    restockWaitlist,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapOrderRow(r: Record<string, unknown>): BusinessOrderRecord {
  const verificationCode = String(r.verification_code);
  return {
    id: String(r.id),
    businessId: String(r.business_id),
    productId: r.product_id ? String(r.product_id) : null,
    productTitle: r.product_title ? String(r.product_title) : null,
    verificationCode,
    customerName: String(r.customer_name || ''),
    customerPhone: String(r.customer_phone || ''),
    note: String(r.note || ''),
    quantity: Math.max(1, Number(r.quantity || 1)),
    declaredAmountMinor: Math.max(0, Number(r.declared_amount_minor || 0)),
    currency: String(r.currency || 'XOF'),
    sourceCampaignId: r.source_campaign_id ? String(r.source_campaign_id) : null,
    sourceChannel: String(r.source_channel || 'direct'),
    affiliateRef: r.affiliate_ref ? String(r.affiliate_ref) : null,
    affiliateCommissionMinor: Math.max(0, Number(r.affiliate_commission_minor || 0)),
    affiliatePayoutStatus: (['none', 'pending_manual', 'paid_manual', 'paid_wallet'].includes(String(r.affiliate_payout_status))
      ? String(r.affiliate_payout_status)
      : 'none') as AffiliatePayoutStatus,
    affiliatePaidAt: r.affiliate_paid_at ? String(r.affiliate_paid_at) : null,
    affiliatePaidBy: r.affiliate_paid_by ? String(r.affiliate_paid_by) : null,
    affiliatePayoutTxId: r.affiliate_payout_tx_id ? String(r.affiliate_payout_tx_id) : null,
    selectedOptions: safeParseAnyObj(r.selected_options_json),
    status: (['whatsapp_initiated', 'quote_requested', 'confirmed_sale', 'cancelled'].includes(String(r.status))
      ? String(r.status)
      : 'whatsapp_initiated') as BusinessOrderRecord['status'],
    verifiedByOwnerAt: r.verified_by_owner_at ? String(r.verified_by_owner_at) : null,
    fulfillmentMode: r.fulfillment_mode ? String(r.fulfillment_mode) : null,
    paymentMethod: r.payment_method ? String(r.payment_method) : null,
    shippingCountry: r.shipping_country ? String(r.shipping_country) : null,
    shippingCity: r.shipping_city ? String(r.shipping_city) : null,
    shippingPostalCode: r.shipping_postal_code ? String(r.shipping_postal_code) : null,
    shippingAddress: r.shipping_address ? String(r.shipping_address) : null,
    receiptUrl: /^WA-[A-Z0-9]{4,10}$/.test(verificationCode.toUpperCase())
      ? `/c/${verificationCode.toUpperCase()}`
      : undefined,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function enrichBusinessesWithSeo(businesses: BusinessRecord[]): BusinessRecord[] {
  const assetIds = businesses.map((b) => b.canonicalAssetId).filter((id): id is string => Boolean(id));
  if (assetIds.length === 0) return businesses;
  const snapshots = getSeoSnapshotsByAssetIds(assetIds);
  return businesses.map((b) => {
    const seo = b.canonicalAssetId ? snapshots[b.canonicalAssetId] : undefined;
    if (!seo) return b;
    return {
      ...b,
      canonicalSiteId: seo.canonicalSiteId,
      seoSyncStatus: seo.seoSyncStatus,
      lastSyncedAt: seo.lastSyncedAt,
      seoSnapshot: seo.seoSnapshot,
    };
  });
}

export function listUserBusinesses(userId: string, clientId?: string | null): BusinessRecord[] {
  const db = getDb();
  const rows = clientId && clientId !== 'ALL'
    ? (db
        .prepare('SELECT * FROM businesses WHERE owner_user_id = ? AND client_id = ? ORDER BY updated_at DESC')
        .all(userId, clientId) as Array<Record<string, unknown>>)
    : (db
        .prepare('SELECT * FROM businesses WHERE owner_user_id = ? ORDER BY updated_at DESC')
        .all(userId) as Array<Record<string, unknown>>);
  return enrichBusinessesWithSeo(rows.map(mapBusinessRow));
}

export function getBusinessByIdForOwner(businessId: string, userId: string, isAdmin = false): BusinessRecord | null {
  const db = getDb();
  const row = (
    isAdmin
      ? db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId)
      : db.prepare('SELECT * FROM businesses WHERE id = ? AND owner_user_id = ?').get(businessId, userId)
  ) as Record<string, unknown> | undefined;
  if (!row) return null;
  return enrichBusinessesWithSeo([mapBusinessRow(row)])[0] || null;
}

export function getPublishedBusinessBySlug(slug: string): BusinessRecord | null {
  const db = getDb();
  const row = db
    .prepare("SELECT * FROM businesses WHERE slug = ? AND status = 'published'")
    .get(String(slug || '').trim().toLowerCase()) as Record<string, unknown> | undefined;
  return row ? mapBusinessRow(row) : null;
}

export function upsertBusiness(params: {
  id?: string;
  ownerUserId: string;
  organizationId?: string | null;
  clientId?: string | null;
  businessName: string;
  slug?: string;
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
  openingHours?: Record<string, string>;
  socialLinks?: Record<string, string>;
  logoUrl?: string;
  coverImageUrl?: string;
  themeColor?: string;
  currency?: string;
  status?: 'draft' | 'published' | 'paused';
  affiliateEnabled?: boolean;
  affiliateDefaultBps?: number;
  affiliatePayoutMode?: AffiliatePayoutMode;
  affiliateAttributionDays?: number;
  affiliateNote?: string;
  deliveryMode?: DeliveryMode;
  deliveryFeeMinor?: number;
  deliveryFreeThresholdMinor?: number | null;
  deliveryDelayLabel?: string;
  deliveryZonesText?: string;
  pickupAddressNote?: string;
  initialProducts?: InitialProductInput[];
  publicBaseUrl?: string;
}): BusinessRecord {
  const db = getDb();
  const ts = nowIso();
  const cleanName = String(params.businessName || '').trim().slice(0, 120);
  if (cleanName.length < 2) {
    throw new Error('Le nom du commerce doit contenir au moins 2 caractères.');
  }

  const baseUrl = (
    params.publicBaseUrl ||
    process.env.APP_URL ||
    process.env.PUBLIC_APP_URL ||
    getAdminSiteSettings().seoCanonicalUrl ||
    'https://whatsads.app'
  ).replace(/\/+$/, '');

  const existing = params.id
    ? (db
        .prepare('SELECT * FROM businesses WHERE id = ? AND owner_user_id = ?')
        .get(params.id, params.ownerUserId) as Record<string, unknown> | undefined)
    : undefined;

  let slug = slugifyBusinessName(params.slug || (existing ? String(existing.slug) : cleanName));
  if (!existing || slug !== String(existing.slug)) {
    const clash = db
      .prepare('SELECT id FROM businesses WHERE slug = ? AND id != ?')
      .get(slug, existing ? String(existing.id) : '') as { id?: string } | undefined;
    if (clash?.id) {
      slug = `${slug}-${randomBytes(2).toString('hex')}`;
    }
  }

  const status: BusinessRecord['status'] =
    params.status && ['draft', 'published', 'paused'].includes(params.status)
      ? params.status
      : existing
        ? (String(existing.status) as BusinessRecord['status'])
        : 'published';

  const safeWebsite = params.websiteUrl ? normalizeAssetUrl(params.websiteUrl) : existing ? String(existing.website_url || '') : '';
  const safeLogo = params.logoUrl !== undefined ? sanitizeLocalOrPublicMediaUrl(params.logoUrl) : existing ? sanitizeLocalOrPublicMediaUrl(existing.logo_url) : '';
  const safeCover = params.coverImageUrl !== undefined ? sanitizeLocalOrPublicMediaUrl(params.coverImageUrl) : existing ? sanitizeLocalOrPublicMediaUrl(existing.cover_image_url) : '';

  const bizId = existing ? String(existing.id) : randomUUID();

  // Register storefront in Canonical Asset Registry so GENIUS/GENIIS SEO automatically tracks it!
  const storefrontUrl = `${baseUrl}/vitrine/${slug}`;
  const canonicalAsset = registerOrUpdateCanonicalAsset({
    canonicalSiteId: `wa_store_${bizId.slice(0, 12)}`,
    assetKind: 'local_store',
    ownerUserId: params.ownerUserId,
    organizationId: params.organizationId || null,
    label: cleanName,
    url: storefrontUrl,
    countryCode: (params.countryCode || 'BJ').toUpperCase().slice(0, 2),
    verificationStatus: status === 'published' ? 'verified' : 'pending',
    metadata: {
      businessId: bizId,
      slug,
      category: String(params.category || 'Commerce général').slice(0, 60),
      city: String(params.city || 'Cotonou').slice(0, 60),
      whatsappPhone: String(params.whatsappPhone ?? (existing ? existing.whatsapp_phone : '')).trim().slice(0, 32),
      status,
    },
  });

  const cleanAffiliateEnabled =
    params.affiliateEnabled !== undefined
      ? params.affiliateEnabled
        ? 1
        : 0
      : existing
        ? Number(existing.affiliate_enabled || 0)
        : 0;
  const cleanAffiliateBps =
    params.affiliateDefaultBps !== undefined && Number.isFinite(Number(params.affiliateDefaultBps))
      ? Math.max(0, Math.min(5000, Math.round(Number(params.affiliateDefaultBps))))
      : existing
        ? Math.max(0, Math.min(5000, Number(existing.affiliate_default_bps ?? 1000)))
        : 1000;
  const cleanClientId =
    params.clientId !== undefined
      ? params.clientId
        ? String(params.clientId).trim().slice(0, 64)
        : null
      : existing && existing.client_id
        ? String(existing.client_id)
        : null;

  if (cleanClientId) {
    const ownedClient = db
      .prepare('SELECT id FROM agency_clients WHERE id = ? AND owner_user_id = ?')
      .get(cleanClientId, params.ownerUserId) as { id?: string } | undefined;
    if (!ownedClient?.id) {
      throw new Error('Client agence introuvable ou accès refusé.');
    }
  }

  const cleanAffiliatePayoutMode: AffiliatePayoutMode =
    params.affiliatePayoutMode === 'auto_wallet' || params.affiliatePayoutMode === 'manual'
      ? params.affiliatePayoutMode
      : existing && String(existing.affiliate_payout_mode) === 'auto_wallet'
        ? 'auto_wallet'
        : 'manual';
  const cleanAttributionDays =
    params.affiliateAttributionDays !== undefined && Number.isFinite(Number(params.affiliateAttributionDays))
      ? Math.max(1, Math.min(90, Math.round(Number(params.affiliateAttributionDays))))
      : existing
        ? Math.max(1, Math.min(90, Number(existing.affiliate_attribution_days ?? 30)))
        : 30;
  const cleanAffiliateNote =
    params.affiliateNote !== undefined
      ? String(params.affiliateNote || '').trim().slice(0, 400)
      : existing
        ? String(existing.affiliate_note || '')
        : '';

  const cleanDeliveryMode: DeliveryMode =
    params.deliveryMode !== undefined
      ? sanitizeDeliveryMode(params.deliveryMode)
      : existing
        ? sanitizeDeliveryMode(existing.delivery_mode)
        : 'both';
  const cleanDeliveryFeeMinor =
    params.deliveryFeeMinor !== undefined && Number.isFinite(Number(params.deliveryFeeMinor))
      ? Math.max(0, Math.round(Number(params.deliveryFeeMinor)))
      : existing
        ? Math.max(0, Number(existing.delivery_fee_minor || 0))
        : 0;
  const cleanDeliveryFreeThreshold =
    params.deliveryFreeThresholdMinor !== undefined
      ? params.deliveryFreeThresholdMinor != null && Number(params.deliveryFreeThresholdMinor) > 0
        ? Math.round(Number(params.deliveryFreeThresholdMinor))
        : null
      : existing && existing.delivery_free_threshold_minor != null && Number(existing.delivery_free_threshold_minor) > 0
        ? Math.round(Number(existing.delivery_free_threshold_minor))
        : null;
  const cleanDeliveryDelayLabel =
    params.deliveryDelayLabel !== undefined
      ? String(params.deliveryDelayLabel || '').trim().slice(0, 80)
      : existing
        ? String(existing.delivery_delay_label || '')
        : '';
  const cleanDeliveryZonesText =
    params.deliveryZonesText !== undefined
      ? String(params.deliveryZonesText || '').trim().slice(0, 220)
      : existing
        ? String(existing.delivery_zones_text || '')
        : '';
  const cleanPickupAddressNote =
    params.pickupAddressNote !== undefined
      ? String(params.pickupAddressNote || '').trim().slice(0, 200)
      : existing
        ? String(existing.pickup_address_note || '')
        : '';

  if (existing) {
    db.prepare(`
      UPDATE businesses
      SET slug = ?, canonical_asset_id = ?, client_id = ?, business_name = ?, category = ?, tagline = ?,
          description = ?, country_code = ?, city = ?, address_text = ?,
          whatsapp_phone = ?, call_phone = ?, email_public = ?, website_url = ?,
          opening_hours_json = ?, social_links_json = ?, logo_url = ?, cover_image_url = ?,
          theme_color = ?, currency = ?, status = ?, affiliate_enabled = ?, affiliate_default_bps = ?,
          affiliate_payout_mode = ?, affiliate_attribution_days = ?, affiliate_note = ?,
          delivery_mode = ?, delivery_fee_minor = ?, delivery_free_threshold_minor = ?,
          delivery_delay_label = ?, delivery_zones_text = ?, pickup_address_note = ?,
          updated_at = ?
      WHERE id = ? AND owner_user_id = ?
    `).run(
      slug,
      canonicalAsset.id,
      cleanClientId,
      cleanName,
      String(params.category || existing.category || 'Commerce général').slice(0, 60),
      String(params.tagline ?? existing.tagline ?? '').slice(0, 160),
      String(params.description ?? existing.description ?? '').slice(0, 1200),
      (params.countryCode || String(existing.country_code || 'BJ')).toUpperCase().slice(0, 2),
      String(params.city ?? existing.city ?? 'Cotonou').slice(0, 60),
      String(params.addressText ?? existing.address_text ?? '').slice(0, 220),
      String(params.whatsappPhone ?? existing.whatsapp_phone ?? '').slice(0, 32),
      String(params.callPhone ?? existing.call_phone ?? '').slice(0, 32),
      String(params.emailPublic ?? existing.email_public ?? '').slice(0, 120),
      safeWebsite,
      JSON.stringify(params.openingHours ?? safeParseObj(existing.opening_hours_json)),
      JSON.stringify(params.socialLinks ?? safeParseObj(existing.social_links_json)),
      safeLogo,
      safeCover,
      sanitizeThemeColor(params.themeColor ?? existing.theme_color),
      String(params.currency ?? existing.currency ?? 'XOF').toUpperCase().slice(0, 6),
      status,
      cleanAffiliateEnabled,
      cleanAffiliateBps,
      cleanAffiliatePayoutMode,
      cleanAttributionDays,
      cleanAffiliateNote,
      cleanDeliveryMode,
      cleanDeliveryFeeMinor,
      cleanDeliveryFreeThreshold,
      cleanDeliveryDelayLabel,
      cleanDeliveryZonesText,
      cleanPickupAddressNote,
      ts,
      bizId,
      params.ownerUserId
    );
  } else {
    db.prepare(`
      INSERT INTO businesses (
        id, owner_user_id, organization_id, client_id, slug, canonical_asset_id, business_name,
        category, tagline, description, country_code, city, address_text,
        whatsapp_phone, call_phone, email_public, website_url, opening_hours_json,
        social_links_json, logo_url, cover_image_url, theme_color, currency,
        status, affiliate_enabled, affiliate_default_bps, affiliate_payout_mode,
        affiliate_attribution_days, affiliate_note,
        delivery_mode, delivery_fee_minor, delivery_free_threshold_minor,
        delivery_delay_label, delivery_zones_text, pickup_address_note,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      bizId,
      params.ownerUserId,
      params.organizationId || null,
      cleanClientId,
      slug,
      canonicalAsset.id,
      cleanName,
      String(params.category || 'Commerce général').slice(0, 60),
      String(params.tagline || '').slice(0, 160),
      String(params.description || '').slice(0, 1200),
      (params.countryCode || 'BJ').toUpperCase().slice(0, 2),
      String(params.city || 'Cotonou').slice(0, 60),
      String(params.addressText || '').slice(0, 220),
      String(params.whatsappPhone || '').slice(0, 32),
      String(params.callPhone || '').slice(0, 32),
      String(params.emailPublic || '').slice(0, 120),
      safeWebsite,
      JSON.stringify(params.openingHours || {}),
      JSON.stringify(params.socialLinks || {}),
      safeLogo,
      safeCover,
      sanitizeThemeColor(params.themeColor),
      String(params.currency || 'XOF').toUpperCase().slice(0, 6),
      status,
      cleanAffiliateEnabled,
      cleanAffiliateBps,
      cleanAffiliatePayoutMode,
      cleanAttributionDays,
      cleanAffiliateNote,
      cleanDeliveryMode,
      cleanDeliveryFeeMinor,
      cleanDeliveryFreeThreshold,
      cleanDeliveryDelayLabel,
      cleanDeliveryZonesText,
      cleanPickupAddressNote,
      ts,
      ts
    );
  }

  // Allow adding featured/initial products directly during storefront creation (up to 8 at once)
  let addedInitial = 0;
  if (Array.isArray(params.initialProducts) && params.initialProducts.length > 0) {
    const bizCurrency = String(params.currency || (existing ? existing.currency : 'XOF') || 'XOF')
      .toUpperCase()
      .slice(0, 6);
    for (const item of params.initialProducts.slice(0, 8)) {
      const title = String(item?.title || '').trim().slice(0, 120);
      if (!title) continue;
      const itemType: BusinessProductRecord['itemType'] =
        item.itemType && ['product', 'service', 'offer'].includes(item.itemType) ? item.itemType : 'product';
      const cleanAffBps =
        item.affiliateCommissionBps != null && Number.isFinite(Number(item.affiliateCommissionBps))
          ? Math.max(0, Math.min(5000, Math.round(Number(item.affiliateCommissionBps))))
          : null;
      const cleanOptions = sanitizeProductOptions(item.options);
      db.prepare(`
        INSERT INTO business_products (
          id, business_id, owner_user_id, item_type, title, description,
          price_minor, compare_price_minor, currency, category_label, image_url,
          studio_asset_id, affiliate_commission_bps, options_json, delivery_note,
          is_featured, available, sort_order, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
      `).run(
        randomUUID(),
        bizId,
        params.ownerUserId,
        itemType,
        title,
        String(item.description || '').trim().slice(0, 600),
        Math.max(0, Math.round(Number(item.priceMinor || 0))),
        item.comparePriceMinor != null && Number(item.comparePriceMinor) > 0
          ? Math.round(Number(item.comparePriceMinor))
          : null,
        bizCurrency,
        'Catalogue',
        sanitizeLocalOrPublicMediaUrl(item.imageUrl),
        item.studioAssetId ? String(item.studioAssetId) : null,
        cleanAffBps,
        JSON.stringify(cleanOptions),
        String(item.deliveryNote || '').trim().slice(0, 120),
        item.isFeatured === false ? 0 : 1,
        addedInitial,
        ts,
        ts
      );
      addedInitial += 1;
    }
  }

  schedulePostgresTablesSync(
    addedInitial > 0 ? ['businesses', 'canonical_assets', 'business_products'] : ['businesses', 'canonical_assets'],
    600
  );
  const saved = db
    .prepare('SELECT * FROM businesses WHERE id = ?')
    .get(bizId) as Record<string, unknown>;
  return mapBusinessRow(saved);
}

export function listBusinessProducts(businessId: string, onlyAvailable = false): BusinessProductRecord[] {
  const db = getDb();
  const rows = (
    onlyAvailable
      ? db
          .prepare('SELECT * FROM business_products WHERE business_id = ? AND available = 1 ORDER BY is_featured DESC, sort_order ASC, created_at DESC')
          .all(businessId)
      : db
          .prepare('SELECT * FROM business_products WHERE business_id = ? ORDER BY is_featured DESC, sort_order ASC, created_at DESC')
          .all(businessId)
  ) as Array<Record<string, unknown>>;
  return rows.map(mapProductRow);
}

export function addBusinessProduct(params: {
  businessId: string;
  ownerUserId: string;
  itemType?: 'product' | 'service' | 'offer';
  title: string;
  description?: string;
  priceMinor: number;
  comparePriceMinor?: number | null;
  currency?: string;
  categoryLabel?: string;
  imageUrl?: string;
  studioAssetId?: string | null;
  affiliateCommissionBps?: number | null;
  options?: ProductOptionGroup[];
  deliveryNote?: string;
  isFeatured?: boolean;
}): BusinessProductRecord {
  const db = getDb();
  const biz = getBusinessByIdForOwner(params.businessId, params.ownerUserId);
  if (!biz) {
    throw new Error('Vitrine introuvable ou accès refusé.');
  }
  const title = String(params.title || '').trim().slice(0, 120);
  if (!title) throw new Error('Le titre du produit/service est requis.');

  const id = randomUUID();
  const ts = nowIso();
  const itemType: BusinessProductRecord['itemType'] =
    params.itemType && ['product', 'service', 'offer'].includes(params.itemType) ? params.itemType : 'product';
  const cleanAffBps =
    params.affiliateCommissionBps != null && Number.isFinite(Number(params.affiliateCommissionBps))
      ? Math.max(0, Math.min(5000, Math.round(Number(params.affiliateCommissionBps))))
      : null;
  const cleanOptions = sanitizeProductOptions(params.options);

  db.prepare(`
    INSERT INTO business_products (
      id, business_id, owner_user_id, item_type, title, description,
      price_minor, compare_price_minor, currency, category_label, image_url,
      studio_asset_id, affiliate_commission_bps, options_json, delivery_note,
      is_featured, available, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
  `).run(
    id,
    biz.id,
    params.ownerUserId,
    itemType,
    title,
    String(params.description || '').slice(0, 600),
    Math.max(0, Math.round(Number(params.priceMinor || 0))),
    params.comparePriceMinor != null && Number(params.comparePriceMinor) > 0
      ? Math.round(Number(params.comparePriceMinor))
      : null,
    String(params.currency || biz.currency || 'XOF').toUpperCase().slice(0, 6),
    String(params.categoryLabel || 'Catalogue').slice(0, 60),
    String(params.imageUrl || '').trim().slice(0, 500),
    params.studioAssetId ? String(params.studioAssetId) : null,
    cleanAffBps,
    JSON.stringify(cleanOptions),
    String(params.deliveryNote || '').trim().slice(0, 120),
    params.isFeatured ? 1 : 0,
    ts,
    ts
  );
  schedulePostgresTablesSync(['business_products'], 600);
  const created = db
    .prepare('SELECT * FROM business_products WHERE id = ?')
    .get(id) as Record<string, unknown>;
  return mapProductRow(created);
}

export function updateBusinessProduct(params: {
  productId: string;
  ownerUserId: string;
  isAdmin?: boolean;
  itemType?: 'product' | 'service' | 'offer';
  title?: string;
  description?: string;
  priceMinor?: number;
  comparePriceMinor?: number | null;
  imageUrl?: string;
  studioAssetId?: string | null;
  affiliateCommissionBps?: number | null;
  isFeatured?: boolean;
  available?: boolean;
  options?: ProductOptionGroup[];
  deliveryNote?: string;
  trackStock?: boolean;
  stockQty?: number | null;
  autoDisableStockOnZero?: boolean;
  externalBuyUrl?: string;
}): BusinessProductRecord {
  const db = getDb();
  const existing = (
    params.isAdmin
      ? db.prepare('SELECT * FROM business_products WHERE id = ?').get(params.productId)
      : db.prepare('SELECT * FROM business_products WHERE id = ? AND owner_user_id = ?').get(params.productId, params.ownerUserId)
  ) as Record<string, unknown> | undefined;
  if (!existing) throw new Error('Produit introuvable ou accès refusé.');
  const ts = nowIso();
  const itemType: BusinessProductRecord['itemType'] =
    params.itemType && ['product', 'service', 'offer'].includes(params.itemType)
      ? params.itemType
      : (['product', 'service', 'offer'].includes(String(existing.item_type))
          ? (String(existing.item_type) as BusinessProductRecord['itemType'])
          : 'product');
  const title =
    params.title !== undefined
      ? String(params.title || '').trim().slice(0, 120) || String(existing.title || '')
      : String(existing.title || '');
  const description =
    params.description !== undefined
      ? String(params.description || '').trim().slice(0, 600)
      : String(existing.description || '');
  const priceMinor =
    params.priceMinor !== undefined && Number.isFinite(Number(params.priceMinor))
      ? Math.max(0, Math.round(Number(params.priceMinor)))
      : Math.max(0, Number(existing.price_minor || 0));
  const comparePriceMinor =
    params.comparePriceMinor !== undefined
      ? params.comparePriceMinor != null && Number(params.comparePriceMinor) > 0
        ? Math.round(Number(params.comparePriceMinor))
        : null
      : existing.compare_price_minor != null
        ? Number(existing.compare_price_minor)
        : null;
  const imageUrl =
    params.imageUrl !== undefined ? String(params.imageUrl || '').trim().slice(0, 500) : String(existing.image_url || '');
  const studioAssetId =
    params.studioAssetId !== undefined
      ? params.studioAssetId
        ? String(params.studioAssetId)
        : null
      : existing.studio_asset_id
        ? String(existing.studio_asset_id)
        : null;
  const affiliateCommissionBps =
    params.affiliateCommissionBps !== undefined
      ? params.affiliateCommissionBps != null && Number.isFinite(Number(params.affiliateCommissionBps))
        ? Math.max(0, Math.min(5000, Math.round(Number(params.affiliateCommissionBps))))
        : null
      : existing.affiliate_commission_bps != null
        ? Math.max(0, Math.min(5000, Number(existing.affiliate_commission_bps)))
        : null;
  const isFeatured = params.isFeatured !== undefined ? (params.isFeatured ? 1 : 0) : Number(existing.is_featured || 0);
  const available = params.available !== undefined ? (params.available ? 1 : 0) : Number(existing.available ?? 1);
  const optionsJson =
    params.options !== undefined ? JSON.stringify(sanitizeProductOptions(params.options)) : String(existing.options_json || '[]');
  const deliveryNote =
    params.deliveryNote !== undefined ? String(params.deliveryNote || '').trim().slice(0, 120) : String(existing.delivery_note || '');
  const trackStock =
    params.trackStock !== undefined ? (params.trackStock ? 1 : 0) : Number(existing.track_stock || 0);
  const stockQty =
    params.stockQty !== undefined
      ? params.stockQty != null && Number.isFinite(Number(params.stockQty))
        ? Math.max(0, Math.round(Number(params.stockQty)))
        : null
      : existing.stock_qty != null
        ? Math.max(0, Math.round(Number(existing.stock_qty)))
        : null;
  const autoDisableStockOnZero =
    params.autoDisableStockOnZero !== undefined
      ? params.autoDisableStockOnZero
        ? 1
        : 0
      : Number(existing.auto_disable_stock_on_zero || 0);
  const externalBuyUrl =
    params.externalBuyUrl !== undefined
      ? sanitizeSafeHttpUrl(String(params.externalBuyUrl || '').trim().slice(0, 500))
      : sanitizeSafeHttpUrl(String(existing.external_buy_url || ''));

  db.prepare(`
    UPDATE business_products
    SET item_type = ?, title = ?, description = ?, price_minor = ?, compare_price_minor = ?,
        image_url = ?, studio_asset_id = ?, affiliate_commission_bps = ?,
        is_featured = ?, available = ?, options_json = ?, delivery_note = ?,
        track_stock = ?, stock_qty = ?, auto_disable_stock_on_zero = ?, external_buy_url = ?,
        updated_at = ?
    WHERE id = ? AND (? = 1 OR owner_user_id = ?)
  `).run(
    itemType,
    title,
    description,
    priceMinor,
    comparePriceMinor,
    imageUrl,
    studioAssetId,
    affiliateCommissionBps,
    isFeatured,
    available,
    optionsJson,
    deliveryNote,
    trackStock,
    stockQty,
    autoDisableStockOnZero,
    externalBuyUrl,
    ts,
    params.productId,
    params.isAdmin ? 1 : 0,
    params.ownerUserId
  );

  schedulePostgresTablesSync(['business_products'], 600);
  const updated = db.prepare('SELECT * FROM business_products WHERE id = ?').get(params.productId) as Record<string, unknown>;
  return mapProductRow(updated);
}

export function deleteBusinessProduct(productId: string, ownerUserId: string, isAdmin = false): boolean {
  const db = getDb();
  const res = (
    isAdmin
      ? db.prepare('DELETE FROM business_products WHERE id = ?').run(productId)
      : db.prepare('DELETE FROM business_products WHERE id = ? AND owner_user_id = ?').run(productId, ownerUserId)
  );
  if (res.changes > 0) {
    void deleteRemotePostgresRow('business_products', productId).catch(() => {});
    schedulePostgresTablesSync(['business_products'], 600);
    return true;
  }
  return false;
}

export function deleteBusinessForUser(businessId: string, ownerUserId: string, isAdmin = false): boolean {
  const biz = getBusinessByIdForOwner(businessId, ownerUserId, isAdmin);
  if (!biz) return false;
  const db = getDb();
  db.prepare('DELETE FROM business_events WHERE business_id = ?').run(biz.id);
  db.prepare('DELETE FROM business_orders WHERE business_id = ?').run(biz.id);
  db.prepare('DELETE FROM business_products WHERE business_id = ?').run(biz.id);
  const res = (
    isAdmin
      ? db.prepare('DELETE FROM businesses WHERE id = ?').run(biz.id)
      : db.prepare('DELETE FROM businesses WHERE id = ? AND owner_user_id = ?').run(biz.id, ownerUserId)
  );
  if (res.changes > 0) {
    if (biz.canonicalAssetId) {
      db.prepare('DELETE FROM canonical_assets WHERE id = ?').run(biz.canonicalAssetId);
      void deleteRemotePostgresRow('canonical_assets', biz.canonicalAssetId).catch(() => {});
    }
    void deleteRemotePostgresRow('businesses', biz.id).catch(() => {});
    schedulePostgresTablesSync(['businesses', 'business_products', 'business_orders', 'canonical_assets'], 600);
    return true;
  }
  return false;
}

export function recordBusinessEvent(params: {
  businessId: string;
  productId?: string | null;
  eventType:
    | 'local_store_view'
    | 'local_product_view'
    | 'local_whatsapp_click'
    | 'local_phone_click'
    | 'local_quote_request'
    | 'local_order_created'
    | 'local_order_confirmed';
  sourceCampaignId?: string | null;
  affiliateRef?: string | null;
  countryCode?: string;
  city?: string | null;
  region?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  deviceType?: string;
  revenueMinor?: number;
  idempotencyKey?: string;
}): void {
  const db = getDb();
  const ts = nowIso();
  const id = randomUUID();
  const country = (params.countryCode || 'ZZ').toUpperCase().slice(0, 2);
  const cleanAffRef = params.affiliateRef
    ? String(params.affiliateRef).trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48).toUpperCase() || null
    : null;

  try {
    db.prepare(`
      INSERT OR IGNORE INTO business_events (
        id, idempotency_key, business_id, product_id, event_type,
        source_campaign_id, affiliate_ref, country_code, city, region,
        latitude, longitude, device_type, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      params.idempotencyKey || null,
      params.businessId,
      params.productId || null,
      params.eventType,
      params.sourceCampaignId || null,
      cleanAffRef,
      country,
      params.city ? String(params.city).slice(0, 80) : null,
      params.region ? String(params.region).slice(0, 80) : null,
      typeof params.latitude === 'number' && Number.isFinite(params.latitude) ? params.latitude : null,
      typeof params.longitude === 'number' && Number.isFinite(params.longitude) ? params.longitude : null,
      String(params.deviceType || 'mobile').slice(0, 24),
      ts
    );
    const insertedEv = db
      .prepare('SELECT * FROM business_events WHERE id = ?')
      .get(id) as Record<string, unknown> | undefined;
    if (insertedEv) {
      queueIncrementalPostgresRow('business_events', insertedEv);
    }
  } catch {
    // non-blocking telemetry
  }

  // Update low-egress compact rollup row immediately (1 row/day/store/country!)
  const rollupPayload = {
    countryCode: country,
    views: params.eventType === 'local_store_view' || params.eventType === 'local_product_view' ? 1 : 0,
    clicks:
      params.eventType === 'local_product_view' ||
      params.eventType === 'local_whatsapp_click' ||
      params.eventType === 'local_phone_click'
        ? 1
        : 0,
    whatsappClicks: params.eventType === 'local_whatsapp_click' ? 1 : 0,
    phoneClicks: params.eventType === 'local_phone_click' ? 1 : 0,
    leads: params.eventType === 'local_quote_request' ? 1 : 0,
    ordersCreated: params.eventType === 'local_order_created' ? 1 : 0,
    ordersConfirmed: params.eventType === 'local_order_confirmed' ? 1 : 0,
    revenueMinor: params.revenueMinor || 0,
  };
  incrementDailyRollup({
    scopeType: 'local_store',
    scopeId: params.businessId,
    ...rollupPayload,
  });
  if (cleanAffRef) {
    incrementDailyRollup({
      scopeType: 'local_store_aff',
      scopeId: `${params.businessId}::${cleanAffRef}`,
      ...rollupPayload,
    });
  }
}

function generateOrderVerificationCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(4);
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `WA-${suffix}`;
}

export function createBusinessOrderOrLead(params: {
  slug: string;
  productId?: string | null;
  selectedOptions?: Record<string, string>;
  items?: Array<{ productId: string; quantity?: number; selectedOptions?: Record<string, string> }>;
  fulfillmentMode?: 'delivery' | 'pickup';
  deliveryAddress?: string;
  customerName?: string;
  customerPhone?: string;
  note?: string;
  quantity?: number;
  sourceCampaignId?: string | null;
  sourceChannel?: string;
  affiliateRef?: string | null;
  kind?: 'whatsapp' | 'quote';
  countryCode?: string;
}): { order: BusinessOrderRecord; whatsappUrl: string | null } {
  const db = getDb();
  const biz = getPublishedBusinessBySlug(params.slug);
  if (!biz) {
    throw new Error('Vitrine publiée introuvable.');
  }

  const cleanAffRef = params.affiliateRef
    ? String(params.affiliateRef).trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48).toUpperCase() || null
    : null;

  const sanitizeOptSelection = (raw?: Record<string, string>): Record<string, string> => {
    const res: Record<string, string> = {};
    if (!raw || typeof raw !== 'object') return res;
    for (const [k, v] of Object.entries(raw)) {
      const ck = String(k || '').trim().slice(0, 40);
      const cv = String(v || '').trim().slice(0, 60);
      if (ck && cv) res[ck] = cv;
    }
    return res;
  };

  interface ResolvedCartLine {
    product: BusinessProductRecord;
    quantity: number;
    selectedOptions: Record<string, string>;
    lineSubtotalMinor: number;
    lineCommissionMinor: number;
  }

  const cartLines: ResolvedCartLine[] = [];
  if (Array.isArray(params.items) && params.items.length > 0) {
    for (const rawItem of params.items.slice(0, 20)) {
      if (!rawItem?.productId) continue;
      const pRow = db
        .prepare('SELECT * FROM business_products WHERE id = ? AND business_id = ?')
        .get(rawItem.productId, biz.id) as Record<string, unknown> | undefined;
      if (!pRow) continue;
      const prod = mapProductRow(pRow);
      const qty = Math.min(99, Math.max(1, Math.round(Number(rawItem.quantity || 1))));
      const trackStock = Number(pRow.track_stock || 0) === 1;
      const stockQty = pRow.stock_qty != null ? Math.max(0, Math.round(Number(pRow.stock_qty))) : null;
      if (trackStock && stockQty !== null) {
        if (stockQty <= 0) {
          throw new Error(`Le produit « ${prod.title} » est actuellement en rupture de stock.`);
        }
        if (qty > stockQty) {
          throw new Error(`Stock insuffisant pour « ${prod.title} » (${stockQty} disponible(s)).`);
        }
      }
      const sub = prod.priceMinor * qty;
      const effBps =
        biz.affiliateEnabled && cleanAffRef
          ? prod.affiliateCommissionBps != null
            ? prod.affiliateCommissionBps
            : biz.affiliateDefaultBps
          : 0;
      const comm = effBps > 0 && sub > 0 ? Math.round((sub * effBps) / 10000) : 0;
      cartLines.push({
        product: prod,
        quantity: qty,
        selectedOptions: sanitizeOptSelection(rawItem.selectedOptions),
        lineSubtotalMinor: sub,
        lineCommissionMinor: comm,
      });
    }
  } else if (params.productId) {
    const pRow = db
      .prepare('SELECT * FROM business_products WHERE id = ? AND business_id = ?')
      .get(params.productId, biz.id) as Record<string, unknown> | undefined;
    if (pRow) {
      const prod = mapProductRow(pRow);
      const qty = Math.min(99, Math.max(1, Math.round(Number(params.quantity || 1))));
      const trackStock = Number(pRow.track_stock || 0) === 1;
      const stockQty = pRow.stock_qty != null ? Math.max(0, Math.round(Number(pRow.stock_qty))) : null;
      if (trackStock && stockQty !== null) {
        if (stockQty <= 0) {
          throw new Error(`Le produit « ${prod.title} » est actuellement en rupture de stock.`);
        }
        if (qty > stockQty) {
          throw new Error(`Stock insuffisant pour « ${prod.title} » (${stockQty} disponible(s)).`);
        }
      }
      const sub = prod.priceMinor * qty;
      const effBps =
        biz.affiliateEnabled && cleanAffRef
          ? prod.affiliateCommissionBps != null
            ? prod.affiliateCommissionBps
            : biz.affiliateDefaultBps
          : 0;
      const comm = effBps > 0 && sub > 0 ? Math.round((sub * effBps) / 10000) : 0;
      cartLines.push({
        product: prod,
        quantity: qty,
        selectedOptions: sanitizeOptSelection(params.selectedOptions),
        lineSubtotalMinor: sub,
        lineCommissionMinor: comm,
      });
    }
  }

  const primaryProduct = cartLines[0]?.product || null;
  const totalQuantity = cartLines.reduce((acc, l) => acc + l.quantity, 0) || Math.min(99, Math.max(1, Math.round(Number(params.quantity || 1))));
  const itemsSubtotalMinor = cartLines.reduce((acc, l) => acc + l.lineSubtotalMinor, 0);
  const affiliateCommissionMinor = cartLines.reduce((acc, l) => acc + l.lineCommissionMinor, 0);

  const fulfillmentMode: 'delivery' | 'pickup' =
    params.fulfillmentMode === 'pickup' || biz.deliveryMode === 'pickup' || biz.deliveryMode === 'digital_service'
      ? 'pickup'
      : 'delivery';

  let deliveryFeeAppliedMinor = 0;
  if (fulfillmentMode === 'delivery' && cartLines.length > 0 && biz.deliveryFeeMinor > 0) {
    const freeReached =
      biz.deliveryFreeThresholdMinor != null &&
      biz.deliveryFreeThresholdMinor > 0 &&
      itemsSubtotalMinor >= biz.deliveryFreeThresholdMinor;
    deliveryFeeAppliedMinor = freeReached ? 0 : biz.deliveryFeeMinor;
  }

  const amountMinor = itemsSubtotalMinor + deliveryFeeAppliedMinor;

  let code = generateOrderVerificationCode();
  for (let tries = 0; tries < 5; tries++) {
    const clash = db
      .prepare('SELECT id FROM business_orders WHERE verification_code = ?')
      .get(code);
    if (!clash) break;
    code = generateOrderVerificationCode();
  }

  const id = randomUUID();
  const ts = nowIso();
  const status: BusinessOrderRecord['status'] = params.kind === 'quote' ? 'quote_requested' : 'whatsapp_initiated';
  const cleanDeliveryAddr = String(params.deliveryAddress || '').trim().slice(0, 180);
  const cartSummaryNoteParts: string[] = [];
  if (cartLines.length > 1) {
    cartSummaryNoteParts.push(
      cartLines
        .map((l) => {
          const opts = Object.entries(l.selectedOptions)
            .map(([k, v]) => `${k}:${v}`)
            .join(', ');
          return `${l.product.title}${opts ? ` (${opts})` : ''} x${l.quantity}`;
        })
        .join(' + ')
    );
  } else if (cartLines.length === 1 && Object.keys(cartLines[0].selectedOptions).length > 0) {
    cartSummaryNoteParts.push(
      Object.entries(cartLines[0].selectedOptions)
        .map(([k, v]) => `${k}: ${v}`)
        .join(' · ')
    );
  }
  if (cartLines.length > 0 && biz.deliveryMode !== 'digital_service') {
    const modeTxt =
      fulfillmentMode === 'pickup'
        ? 'Retrait sur place'
        : `Livraison${cleanDeliveryAddr ? ` (${cleanDeliveryAddr})` : ''}${deliveryFeeAppliedMinor > 0 ? ` · +${deliveryFeeAppliedMinor.toLocaleString('fr-FR')} ${biz.currency}` : biz.deliveryFreeThresholdMinor && itemsSubtotalMinor >= biz.deliveryFreeThresholdMinor ? ' · Offerte' : ''}`;
    cartSummaryNoteParts.push(modeTxt);
  }
  if (params.note && String(params.note).trim()) {
    cartSummaryNoteParts.push(String(params.note).trim());
  }
  const combinedNote = cartSummaryNoteParts.join(' | ').slice(0, 500);

  const storedOptionsPayload = {
    fulfillmentMode: cartLines.length > 0 ? fulfillmentMode : null,
    deliveryAddress: cleanDeliveryAddr || null,
    deliveryFeeAppliedMinor,
    items: cartLines.map((l) => ({
      productId: l.product.id,
      title: l.product.title,
      quantity: l.quantity,
      unitPriceMinor: l.product.priceMinor,
      lineSubtotalMinor: l.product.priceMinor * l.quantity,
      selectedOptions: l.selectedOptions,
    })),
  };

  db.prepare(`
    INSERT INTO business_orders (
      id, business_id, product_id, verification_code, customer_name, customer_phone,
      note, quantity, declared_amount_minor, currency, source_campaign_id, source_channel,
      affiliate_ref, affiliate_commission_minor, selected_options_json, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    biz.id,
    primaryProduct?.id || null,
    code,
    String(params.customerName || '').trim().slice(0, 100),
    String(params.customerPhone || '').trim().slice(0, 32),
    combinedNote,
    totalQuantity,
    amountMinor,
    primaryProduct?.currency || biz.currency,
    params.sourceCampaignId ? String(params.sourceCampaignId).slice(0, 64) : null,
    String(params.sourceChannel || (cleanAffRef ? 'affiliation_locale' : 'vitrine')).slice(0, 32),
    cleanAffRef,
    affiliateCommissionMinor,
    JSON.stringify(storedOptionsPayload),
    status,
    ts,
    ts
  );

  recordBusinessEvent({
    businessId: biz.id,
    productId: primaryProduct?.id || null,
    eventType: params.kind === 'quote' ? 'local_quote_request' : 'local_whatsapp_click',
    sourceCampaignId: params.sourceCampaignId,
    affiliateRef: cleanAffRef,
    countryCode: params.countryCode || biz.countryCode,
    city: biz.city,
  });
  recordBusinessEvent({
    businessId: biz.id,
    productId: primaryProduct?.id || null,
    eventType: 'local_order_created',
    sourceCampaignId: params.sourceCampaignId,
    affiliateRef: cleanAffRef,
    countryCode: params.countryCode || biz.countryCode,
    city: biz.city,
  });

  schedulePostgresTablesSync(['business_orders'], 600);

  const phoneDigits = sanitizePhoneDigits(biz.whatsappPhone || biz.callPhone);
  const affSuffix = cleanAffRef ? ` (Partenaire: ${cleanAffRef})` : '';
  let msg = '';
  if (cartLines.length > 1) {
    const lineSummary = cartLines
      .map((l) => {
        const opts = Object.entries(l.selectedOptions)
          .map(([k, v]) => `${k}: ${v}`)
          .join(', ');
        return `• ${l.product.title}${opts ? ` [${opts}]` : ''} x${l.quantity}${l.lineSubtotalMinor > 0 ? ` = ${l.lineSubtotalMinor.toLocaleString('fr-FR')} ${biz.currency}` : ''}`;
      })
      .join('\n');
    const modeLine =
      fulfillmentMode === 'pickup'
        ? '\nMode : Retrait sur place'
        : `\nLivraison${cleanDeliveryAddr ? ` : ${cleanDeliveryAddr}` : ''}${deliveryFeeAppliedMinor > 0 ? ` (+${deliveryFeeAppliedMinor.toLocaleString('fr-FR')} ${biz.currency})` : ' (offerte / selon zone)'}`;
    msg = `Bonjour ${biz.businessName} ! Voici ma commande :\n${lineSummary}${modeLine}${amountMinor > 0 ? `\nTotal estimé : ${amountMinor.toLocaleString('fr-FR')} ${biz.currency}` : ''}\nCode vérifié : [${code}]${affSuffix}`;
  } else if (primaryProduct) {
    const opts = Object.entries(cartLines[0].selectedOptions)
      .map(([k, v]) => `${k}: ${v}`)
      .join(', ');
    const optPart = opts ? ` [${opts}]` : '';
    const modePart =
      biz.deliveryMode !== 'digital_service'
        ? fulfillmentMode === 'pickup'
          ? ' · Retrait sur place'
          : cleanDeliveryAddr
            ? ` · Livraison: ${cleanDeliveryAddr}`
            : ''
        : '';
    msg = `Bonjour ${biz.businessName} ! Je souhaite commander : ${primaryProduct.title}${optPart} (x${totalQuantity}${amountMinor > 0 ? ` · ${amountMinor.toLocaleString('fr-FR')} ${biz.currency}` : ''})${modePart}. Code vérifié : [${code}]${affSuffix}`;
  } else {
    msg = `Bonjour ${biz.businessName} ! Je vous contacte depuis votre vitrine WhatsAds. Code référence : [${code}]${affSuffix}`;
  }
  const whatsappUrl = phoneDigits ? `https://wa.me/${phoneDigits}?text=${encodeURIComponent(msg)}` : null;

  const row = db
    .prepare(`
      SELECT o.*, p.title AS product_title
      FROM business_orders o
      LEFT JOIN business_products p ON p.id = o.product_id
      WHERE o.id = ?
    `)
    .get(id) as Record<string, unknown>;

  return { order: mapOrderRow(row), whatsappUrl };
}

export function listBusinessOrders(businessId: string, ownerUserId: string, isAdmin = false): BusinessOrderRecord[] {
  const biz = getBusinessByIdForOwner(businessId, ownerUserId, isAdmin);
  if (!biz) return [];
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT o.*, p.title AS product_title
      FROM business_orders o
      LEFT JOIN business_products p ON p.id = o.product_id
      WHERE o.business_id = ?
      ORDER BY o.created_at DESC
      LIMIT 80
    `)
    .all(businessId) as Array<Record<string, unknown>>;
  return rows.map(mapOrderRow);
}

/**
 * Merchant 1-tap Order Verification (PDF §24.4: WhatsApp click != confirmed sale until validated).
 */
export function updateBusinessOrderStatus(params: {
  orderId: string;
  ownerUserId: string;
  isAdmin?: boolean;
  status: 'confirmed_sale' | 'cancelled';
  confirmedAmountMinor?: number;
}): BusinessOrderRecord & { payoutWarning?: string | null } {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT o.*, b.owner_user_id, b.country_code, b.city, b.affiliate_enabled,
             b.affiliate_default_bps, b.affiliate_payout_mode, p.affiliate_commission_bps
      FROM business_orders o
      INNER JOIN businesses b ON b.id = o.business_id
      LEFT JOIN business_products p ON p.id = o.product_id
      WHERE o.id = ?
    `)
    .get(params.orderId) as Record<string, unknown> | undefined;
  if (!row || (!params.isAdmin && String(row.owner_user_id) !== params.ownerUserId)) {
    throw new Error('Commande introuvable ou accès refusé.');
  }

  const prevStatus = String(row.status);
  const prevPayoutStatus = String(row.affiliate_payout_status || 'none') as AffiliatePayoutStatus;
  const ts = nowIso();
  const prevAmount = Math.max(0, Number(row.declared_amount_minor || 0));
  const nextAmount =
    params.confirmedAmountMinor != null && Number.isFinite(Number(params.confirmedAmountMinor))
      ? Math.max(0, Math.round(Number(params.confirmedAmountMinor)))
      : prevAmount;
  const affRef = row.affiliate_ref ? String(row.affiliate_ref).trim().toUpperCase() : null;
  const affEnabled = Number(row.affiliate_enabled || 0) === 1 && Boolean(affRef);
  const storedMeta = safeParseAnyObj(row.selected_options_json);
  const deliveryApplied = Math.max(0, Number(storedMeta.deliveryFeeAppliedMinor || 0));
  const existingCommMinor = Math.max(0, Number(row.affiliate_commission_minor || 0));
  const prevNetSubtotal = Math.max(0, prevAmount - deliveryApplied);
  const nextNetSubtotal = Math.max(0, nextAmount - deliveryApplied);
  const storedItems = Array.isArray(storedMeta.items) ? (storedMeta.items as Array<Record<string, unknown>>) : [];
  const defaultStoreBps = Math.max(0, Math.min(5000, Number(row.affiliate_default_bps ?? 1000)));
  let weightedCartBps =
    row.affiliate_commission_bps != null
      ? Math.max(0, Math.min(5000, Number(row.affiliate_commission_bps)))
      : defaultStoreBps;
  if (storedItems.length > 0) {
    let weightedSum = 0;
    let totalSubtotal = 0;
    for (const it of storedItems) {
      const pid = typeof it.productId === 'string' ? it.productId : '';
      const lineSub = Math.max(
        0,
        Number(it.lineSubtotalMinor || (Number(it.unitPriceMinor || 0) * Number(it.quantity || 1)))
      );
      if (!pid || lineSub <= 0) continue;
      const prodRow = db
        .prepare('SELECT affiliate_commission_bps FROM business_products WHERE id = ?')
        .get(pid) as { affiliate_commission_bps: number | null } | undefined;
      const itemBps =
        prodRow?.affiliate_commission_bps != null
          ? Math.max(0, Math.min(5000, Number(prodRow.affiliate_commission_bps)))
          : defaultStoreBps;
      weightedSum += itemBps * lineSub;
      totalSubtotal += lineSub;
    }
    if (totalSubtotal > 0) {
      weightedCartBps = Math.round(weightedSum / totalSubtotal);
    }
  }
  const affBps = affEnabled ? weightedCartBps : 0;
  let nextAffComm = existingCommMinor;
  if (params.status === 'cancelled') {
    nextAffComm = prevPayoutStatus === 'paid_wallet' ? existingCommMinor : 0;
  } else if (affEnabled && nextNetSubtotal > 0) {
    if (nextAmount === prevAmount && existingCommMinor > 0) {
      nextAffComm = existingCommMinor;
    } else if (prevNetSubtotal > 0 && existingCommMinor > 0) {
      nextAffComm = Math.max(0, Math.round((existingCommMinor * nextNetSubtotal) / prevNetSubtotal));
    } else if (affBps > 0) {
      nextAffComm = Math.round((nextNetSubtotal * affBps) / 10000);
    }
  }

  let nextPayoutStatus: AffiliatePayoutStatus = prevPayoutStatus;
  let paidAt: string | null = row.affiliate_paid_at ? String(row.affiliate_paid_at) : null;
  let paidBy: string | null = row.affiliate_paid_by ? String(row.affiliate_paid_by) : null;
  let paidTxId: string | null = row.affiliate_payout_tx_id ? String(row.affiliate_payout_tx_id) : null;
  let payoutWarning: string | null = null;

  withTransaction((database) => {
    const freshOrder = database
      .prepare('SELECT status, affiliate_payout_status FROM business_orders WHERE id = ?')
      .get(params.orderId) as { status?: string; affiliate_payout_status?: string } | undefined;
    const curOrderStatus = String(freshOrder?.status || prevStatus);
    const curPayoutStatus = String(freshOrder?.affiliate_payout_status || prevPayoutStatus) as AffiliatePayoutStatus;

    if (params.status === 'cancelled' && curPayoutStatus !== 'paid_wallet') {
      nextPayoutStatus = 'none';
    } else if (
      params.status === 'confirmed_sale' &&
      nextAffComm > 0 &&
      affRef &&
      curPayoutStatus !== 'paid_wallet' &&
      curPayoutStatus !== 'paid_manual'
    ) {
      const mode: AffiliatePayoutMode = String(row.affiliate_payout_mode || 'manual') === 'auto_wallet' ? 'auto_wallet' : 'manual';
      if (mode === 'auto_wallet') {
        const pub = resolvePublisherByAffiliateRef(affRef);
        if (!pub) {
          nextPayoutStatus = 'pending_manual';
          payoutWarning = `Code partenaire ${affRef} non rattaché à un compte éditeur actif : commission passée en validation manuelle.`;
        } else {
          try {
            const tx = settleLocalAffiliateWalletPayout({
              ownerUserId: String(row.owner_user_id),
              publisherUserId: pub.id,
              currency: String(row.currency || 'XOF'),
              amountMinor: nextAffComm,
              orderId: params.orderId,
              verificationCode: String(row.verification_code || ''),
              affiliateRef: affRef,
              createdBy: params.ownerUserId,
            });
            nextPayoutStatus = 'paid_wallet';
            paidAt = ts;
            paidBy = params.ownerUserId;
            paidTxId = tx.transactionId;
          } catch (err) {
            nextPayoutStatus = 'pending_manual';
            payoutWarning = `Paiement auto portefeuille impossible (${err instanceof Error ? err.message : 'solde insuffisant'}). Commission conservée en attente de paiement manuel.`;
          }
        }
      } else {
        nextPayoutStatus = 'pending_manual';
      }
    }

    database.prepare(`
      UPDATE business_orders
      SET status = ?, declared_amount_minor = ?, affiliate_commission_minor = ?,
          affiliate_payout_status = ?, affiliate_paid_at = ?, affiliate_paid_by = ?, affiliate_payout_tx_id = ?,
          verified_by_owner_at = CASE WHEN ? = 'confirmed_sale' THEN ? ELSE verified_by_owner_at END,
          updated_at = ?
      WHERE id = ?
    `).run(
      params.status,
      nextAmount,
      nextAffComm,
      nextPayoutStatus,
      paidAt,
      paidBy,
      paidTxId,
      params.status,
      ts,
      ts,
      params.orderId
    );

    if (params.status === 'confirmed_sale' && curOrderStatus !== 'confirmed_sale') {
      handleExpressStockDecrementOnOrderConfirmed(params.orderId);
    }
  });

  if (params.status === 'confirmed_sale' && prevStatus !== 'confirmed_sale') {
    recordBusinessEvent({
      businessId: String(row.business_id),
      productId: row.product_id ? String(row.product_id) : null,
      eventType: 'local_order_confirmed',
      sourceCampaignId: row.source_campaign_id ? String(row.source_campaign_id) : null,
      affiliateRef: affRef,
      countryCode: String(row.country_code || 'ZZ'),
      city: row.city ? String(row.city) : null,
      revenueMinor: nextAmount,
    });
  }

  schedulePostgresTablesSync(
    nextPayoutStatus === 'paid_wallet'
      ? ['business_orders', 'wallets', 'ledger_transactions', 'ledger_entries', 'business_products']
      : ['business_orders', 'business_products'],
    600
  );
  const updated = db
    .prepare(`
      SELECT o.*, p.title AS product_title
      FROM business_orders o
      LEFT JOIN business_products p ON p.id = o.product_id
      WHERE o.id = ?
    `)
    .get(params.orderId) as Record<string, unknown>;
  return { ...mapOrderRow(updated), payoutWarning };
}

export function settleBusinessOrderAffiliatePayout(params: {
  orderId: string;
  actorUserId: string;
  isAdmin?: boolean;
  mode: 'manual' | 'wallet';
}): BusinessOrderRecord {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT o.*, b.owner_user_id
      FROM business_orders o
      INNER JOIN businesses b ON b.id = o.business_id
      WHERE o.id = ?
    `)
    .get(params.orderId) as Record<string, unknown> | undefined;
  if (!row || (!params.isAdmin && String(row.owner_user_id) !== params.actorUserId)) {
    throw new Error('Commande introuvable ou accès refusé.');
  }
  if (String(row.status) !== 'confirmed_sale') {
    throw new Error('La commission ne peut être réglée que sur une vente confirmée.');
  }
  const commMinor = Math.max(0, Number(row.affiliate_commission_minor || 0));
  if (commMinor <= 0) {
    throw new Error('Aucune commission à régler sur cette commande.');
  }
  const affRef = String(row.affiliate_ref || '').trim().toUpperCase();
  if (!affRef) throw new Error('Aucun code partenaire associé.');

  const ts = nowIso();
  let nextStatus: AffiliatePayoutStatus = 'paid_manual';
  let txId: string | null = null;

  withTransaction((database) => {
    const fresh = database
      .prepare('SELECT affiliate_payout_status FROM business_orders WHERE id = ?')
      .get(params.orderId) as { affiliate_payout_status?: string } | undefined;
    const curStatus = String(fresh?.affiliate_payout_status || 'none');
    if (curStatus === 'paid_manual' || curStatus === 'paid_wallet') {
      throw new Error('Cette commission a déjà été réglée.');
    }

    if (params.mode === 'wallet') {
      const pub = resolvePublisherByAffiliateRef(affRef);
      if (!pub) {
        throw new Error(`Code partenaire ${affRef} introuvable parmi les éditeurs inscrits.`);
      }
      const tx = settleLocalAffiliateWalletPayout({
        ownerUserId: String(row.owner_user_id),
        publisherUserId: pub.id,
        currency: String(row.currency || 'XOF'),
        amountMinor: commMinor,
        orderId: params.orderId,
        verificationCode: String(row.verification_code || ''),
        affiliateRef: affRef,
        createdBy: params.actorUserId,
      });
      nextStatus = 'paid_wallet';
      txId = tx.transactionId;
    }

    const updateRes = database.prepare(`
      UPDATE business_orders
      SET affiliate_payout_status = ?, affiliate_paid_at = ?, affiliate_paid_by = ?,
          affiliate_payout_tx_id = ?, updated_at = ?
      WHERE id = ? AND COALESCE(affiliate_payout_status, 'none') NOT IN ('paid_manual', 'paid_wallet')
    `).run(nextStatus, ts, params.actorUserId, txId, ts, params.orderId);

    if (updateRes.changes === 0) {
      throw new Error('Cette commission a déjà été réglée.');
    }
  });

  schedulePostgresTablesSync(
    params.mode === 'wallet'
      ? ['business_orders', 'wallets', 'ledger_transactions', 'ledger_entries']
      : ['business_orders'],
    600
  );
  const updated = db
    .prepare(`
      SELECT o.*, p.title AS product_title
      FROM business_orders o
      LEFT JOIN business_products p ON p.id = o.product_id
      WHERE o.id = ?
    `)
    .get(params.orderId) as Record<string, unknown>;
  return mapOrderRow(updated);
}

export function getBusinessDashboardStats(businessId: string, days = 30) {
  return getRollupTotals({ scopeType: 'local_store', scopeId: businessId, days });
}

export function recordBusinessFallbackImpression(businessId: string): void {
  if (!businessId) return;
  try {
    const db = getDb();
    db.prepare('UPDATE businesses SET fallback_impressions_count = fallback_impressions_count + 1 WHERE id = ?').run(businessId);
    schedulePostgresTablesSync(['businesses'], 5000);
  } catch {}
}

export interface BusinessRoasCampaignRow {
  campaignId: string;
  campaignTitle: string;
  domain: 'social' | 'web_ads' | 'direct';
  ordersCount: number;
  revenueMinor: number;
  spendMinor: number;
  roas: number | null;
}

export interface BusinessRoasSummary {
  totalConfirmedOrders: number;
  totalConfirmedRevenueMinor: number;
  totalAttributedSpendMinor: number;
  overallRoas: number | null;
  byCampaign: BusinessRoasCampaignRow[];
}

export function getBusinessRoasSummary(businessId: string): BusinessRoasSummary {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT COALESCE(NULLIF(TRIM(source_campaign_id), ''), '__direct__') AS cid,
             COUNT(*) AS orders_count,
             COALESCE(SUM(declared_amount_minor), 0) AS revenue_minor
      FROM business_orders
      WHERE business_id = ? AND status = 'confirmed_sale'
      GROUP BY cid
      ORDER BY revenue_minor DESC
    `)
    .all(businessId) as Array<{ cid: string; orders_count: number; revenue_minor: number }>;

  let totalConfirmedOrders = 0;
  let totalConfirmedRevenueMinor = 0;
  let totalAttributedSpendMinor = 0;
  const byCampaign: BusinessRoasCampaignRow[] = [];

  for (const r of rows) {
    const ordersCount = Number(r.orders_count || 0);
    const revenueMinor = Number(r.revenue_minor || 0);
    totalConfirmedOrders += ordersCount;
    totalConfirmedRevenueMinor += revenueMinor;

    if (r.cid === '__direct__') {
      byCampaign.push({
        campaignId: '__direct__',
        campaignTitle: 'Trafic direct / QR / SEO',
        domain: 'direct',
        ordersCount,
        revenueMinor,
        spendMinor: 0,
        roas: null,
      });
      continue;
    }

    let campaignTitle = `Campagne ${r.cid.slice(0, 8)}`;
    let domain: 'social' | 'web_ads' | 'direct' = 'social';
    let spendMinor = 0;

    const soc = db
      .prepare('SELECT title, budget_spent_minor FROM campaigns WHERE id = ?')
      .get(r.cid) as { title?: string; budget_spent_minor?: number } | undefined;
    if (soc) {
      campaignTitle = String(soc.title || campaignTitle);
      spendMinor = Math.max(0, Number(soc.budget_spent_minor || 0));
      domain = 'social';
    } else {
      const wc = db
        .prepare('SELECT title, budget_spent_minor FROM web_campaigns WHERE id = ?')
        .get(r.cid) as { title?: string; budget_spent_minor?: number } | undefined;
      if (wc) {
        campaignTitle = String(wc.title || campaignTitle);
        spendMinor = Math.max(0, Number(wc.budget_spent_minor || 0));
        domain = 'web_ads';
      }
    }

    totalAttributedSpendMinor += spendMinor;
    const roas = spendMinor > 0 ? Math.round((revenueMinor / spendMinor) * 100) / 100 : null;
    byCampaign.push({
      campaignId: r.cid,
      campaignTitle,
      domain,
      ordersCount,
      revenueMinor,
      spendMinor,
      roas,
    });
  }

  const overallRoas =
    totalAttributedSpendMinor > 0
      ? Math.round((totalConfirmedRevenueMinor / totalAttributedSpendMinor) * 100) / 100
      : null;

  return {
    totalConfirmedOrders,
    totalConfirmedRevenueMinor,
    totalAttributedSpendMinor,
    overallRoas,
    byCampaign,
  };
}

export interface BusinessAffiliateSummary {
  pendingOrders: number;
  confirmedOrders: number;
  totalCommissionMinor: number;
  topAffiliates: Array<{ ref: string; ordersCount: number; confirmedCount: number; commissionMinor: number }>;
}

export function getBusinessAffiliateSummary(businessId: string): BusinessAffiliateSummary {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT affiliate_ref,
             COUNT(*) AS orders_count,
             SUM(CASE WHEN status = 'confirmed_sale' THEN 1 ELSE 0 END) AS confirmed_count,
             SUM(CASE WHEN status = 'confirmed_sale' THEN affiliate_commission_minor ELSE 0 END) AS confirmed_comm,
             SUM(CASE WHEN status IN ('whatsapp_initiated','quote_requested') THEN 1 ELSE 0 END) AS pending_count
      FROM business_orders
      WHERE business_id = ? AND affiliate_ref IS NOT NULL AND LENGTH(TRIM(affiliate_ref)) > 0
      GROUP BY affiliate_ref
      ORDER BY confirmed_comm DESC, orders_count DESC
      LIMIT 20
    `)
    .all(businessId) as Array<{
      affiliate_ref: string;
      orders_count: number;
      confirmed_count: number;
      confirmed_comm: number;
      pending_count: number;
    }>;

  let pendingOrders = 0;
  let confirmedOrders = 0;
  let totalCommissionMinor = 0;
  const topAffiliates = rows.map((r) => {
    const p = Number(r.pending_count || 0);
    const c = Number(r.confirmed_count || 0);
    const comm = Number(r.confirmed_comm || 0);
    pendingOrders += p;
    confirmedOrders += c;
    totalCommissionMinor += comm;
    return {
      ref: String(r.affiliate_ref),
      ordersCount: Number(r.orders_count || 0),
      confirmedCount: c,
      commissionMinor: comm,
    };
  });

  return { pendingOrders, confirmedOrders, totalCommissionMinor, topAffiliates };
}

export function getPublicAffiliateStorefronts(countryCode?: string, limit = 20) {
  const db = getDb();
  const cleanCountry = countryCode && countryCode.trim() ? countryCode.trim().toUpperCase().slice(0, 2) : null;
  const rows = (cleanCountry
    ? db
        .prepare(`
          SELECT id, slug, business_name, category, city, country_code, tagline, currency,
                 affiliate_default_bps, affiliate_payout_mode, affiliate_attribution_days,
                 affiliate_note, cover_image_url, logo_url
          FROM businesses
          WHERE status = 'published' AND affiliate_enabled = 1
          ORDER BY CASE WHEN country_code = ? THEN 0 ELSE 1 END, updated_at DESC
          LIMIT ?
        `)
        .all(cleanCountry, limit)
    : db
        .prepare(`
          SELECT id, slug, business_name, category, city, country_code, tagline, currency,
                 affiliate_default_bps, affiliate_payout_mode, affiliate_attribution_days,
                 affiliate_note, cover_image_url, logo_url
          FROM businesses
          WHERE status = 'published' AND affiliate_enabled = 1
          ORDER BY updated_at DESC
          LIMIT ?
        `)
        .all(limit)) as Array<Record<string, unknown>>;

  const customRatesStmt = db.prepare(
    `SELECT id, title, price_minor, currency, affiliate_commission_bps
     FROM business_products
     WHERE business_id = ? AND available = 1 AND affiliate_commission_bps IS NOT NULL
     ORDER BY is_featured DESC, created_at DESC
     LIMIT 8`
  );

  return rows.map((r) => {
    const bizId = String(r.id);
    const customProducts = customRatesStmt.all(bizId) as Array<Record<string, unknown>>;
    return {
      id: bizId,
      slug: String(r.slug),
      businessName: String(r.business_name),
      category: String(r.category || 'Commerce général'),
      city: String(r.city || ''),
      countryCode: String(r.country_code || 'BJ'),
      tagline: String(r.tagline || ''),
      currency: String(r.currency || 'XOF'),
      commissionPercent: Math.round(Number(r.affiliate_default_bps ?? 1000) / 100),
      payoutMode: (String(r.affiliate_payout_mode || 'manual') === 'auto_wallet' ? 'auto_wallet' : 'manual') as AffiliatePayoutMode,
      attributionDays: Math.max(1, Math.min(90, Number(r.affiliate_attribution_days ?? 30))),
      affiliateNote: String(r.affiliate_note || ''),
      coverImageUrl: String(r.cover_image_url || ''),
      logoUrl: String(r.logo_url || ''),
      productRates: customProducts.map((p) => ({
        id: String(p.id),
        title: String(p.title),
        priceMinor: Math.max(0, Number(p.price_minor || 0)),
        currency: String(p.currency || r.currency || 'XOF'),
        commissionPercent: Math.round(Number(p.affiliate_commission_bps || 0) / 100),
      })),
    };
  });
}

export function getPublisherAffiliateDashboard(publisherUserId: string, countryCode?: string) {
  const db = getDb();
  const refCode = buildPublisherAffiliateRef(publisherUserId);
  const offers = getPublicAffiliateStorefronts(countryCode, 50);

  const eventRows = db
    .prepare(
      `SELECT business_id,
              SUM(CASE WHEN event_type IN ('local_store_view','local_product_view') THEN 1 ELSE 0 END) AS views_count,
              SUM(CASE WHEN event_type = 'local_whatsapp_click' THEN 1 ELSE 0 END) AS wa_clicks,
              SUM(CASE WHEN event_type = 'local_phone_click' THEN 1 ELSE 0 END) AS phone_clicks
       FROM business_events
       WHERE UPPER(COALESCE(affiliate_ref, '')) = UPPER(?)
       GROUP BY business_id`
    )
    .all(refCode) as Array<{ business_id: string; views_count: number; wa_clicks: number; phone_clicks: number }>;
  const eventMap = new Map(eventRows.map((r) => [String(r.business_id), r]));

  const affSuffix = `::${refCode.toUpperCase()}`;
  const rollupRows = db
    .prepare(
      `SELECT scope_id,
              COALESCE(SUM(views), 0) AS views_count,
              COALESCE(SUM(whatsapp_clicks), 0) AS wa_clicks
       FROM daily_traffic_rollups
       WHERE scope_type = 'local_store_aff' AND UPPER(scope_id) LIKE UPPER(?)
       GROUP BY scope_id`
    )
    .all(`%${affSuffix}`) as Array<{ scope_id: string; views_count: number; wa_clicks: number }>;
  const rollupMap = new Map<string, { views_count: number; wa_clicks: number }>();
  for (const r of rollupRows) {
    const sid = String(r.scope_id || '');
    if (sid.toUpperCase().endsWith(affSuffix)) {
      const bizId = sid.slice(0, sid.length - affSuffix.length);
      rollupMap.set(bizId, {
        views_count: Number(r.views_count || 0),
        wa_clicks: Number(r.wa_clicks || 0),
      });
    }
  }

  const orderAggRows = db
    .prepare(
      `SELECT business_id,
              COUNT(*) AS orders_count,
              SUM(CASE WHEN status IN ('whatsapp_initiated','quote_requested') THEN 1 ELSE 0 END) AS pending_orders,
              SUM(CASE WHEN status = 'confirmed_sale' THEN 1 ELSE 0 END) AS confirmed_sales,
              SUM(CASE WHEN status = 'confirmed_sale' AND affiliate_payout_status = 'pending_manual' THEN affiliate_commission_minor ELSE 0 END) AS pending_comm_minor,
              SUM(CASE WHEN status = 'confirmed_sale' AND affiliate_payout_status IN ('paid_manual','paid_wallet') THEN affiliate_commission_minor ELSE 0 END) AS paid_comm_minor
       FROM business_orders
       WHERE UPPER(COALESCE(affiliate_ref, '')) = UPPER(?)
       GROUP BY business_id`
    )
    .all(refCode) as Array<{
      business_id: string;
      orders_count: number;
      pending_orders: number;
      confirmed_sales: number;
      pending_comm_minor: number;
      paid_comm_minor: number;
    }>;
  const orderAggMap = new Map(orderAggRows.map((r) => [String(r.business_id), r]));

  const enrichedOffers = offers.map((o) => {
    const ev = eventMap.get(o.id);
    const roll = rollupMap.get(o.id);
    const ord = orderAggMap.get(o.id);
    return {
      ...o,
      myViews: Math.max(Number(ev?.views_count || 0), Number(roll?.views_count || 0)),
      myWhatsappClicks: Math.max(Number(ev?.wa_clicks || 0), Number(roll?.wa_clicks || 0)),
      myOrdersCount: Number(ord?.orders_count || 0),
      myPendingOrders: Number(ord?.pending_orders || 0),
      myConfirmedSales: Number(ord?.confirmed_sales || 0),
      myPendingCommissionMinor: Number(ord?.pending_comm_minor || 0),
      myPaidCommissionMinor: Number(ord?.paid_comm_minor || 0),
    };
  });

  const orderRows = db
    .prepare(
      `SELECT o.id, o.business_id, b.business_name, b.slug AS business_slug, p.title AS product_title,
              o.verification_code, o.quantity, o.declared_amount_minor, o.currency,
              o.affiliate_commission_minor, o.affiliate_payout_status, o.affiliate_paid_at,
              o.status, o.created_at
       FROM business_orders o
       INNER JOIN businesses b ON b.id = o.business_id
       LEFT JOIN business_products p ON p.id = o.product_id
       WHERE UPPER(COALESCE(o.affiliate_ref, '')) = UPPER(?)
       ORDER BY o.created_at DESC
       LIMIT 100`
    )
    .all(refCode) as Array<Record<string, unknown>>;

  const orders = orderRows.map((r) => ({
    id: String(r.id),
    businessId: String(r.business_id),
    businessName: String(r.business_name || ''),
    businessSlug: String(r.business_slug || ''),
    productTitle: r.product_title ? String(r.product_title) : null,
    verificationCode: String(r.verification_code || ''),
    quantity: Math.max(1, Number(r.quantity || 1)),
    amountMinor: Math.max(0, Number(r.declared_amount_minor || 0)),
    currency: String(r.currency || 'XOF'),
    commissionMinor: Math.max(0, Number(r.affiliate_commission_minor || 0)),
    payoutStatus: String(r.affiliate_payout_status || 'none') as AffiliatePayoutStatus,
    paidAt: r.affiliate_paid_at ? String(r.affiliate_paid_at) : null,
    status: String(r.status || 'whatsapp_initiated'),
    createdAt: String(r.created_at),
  }));

  const viewsRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM business_events WHERE UPPER(COALESCE(affiliate_ref, '')) = UPPER(?) AND event_type = 'page_view'")
    .get(refCode) as { cnt: number } | undefined;
  const waClicksRow = db
    .prepare("SELECT COUNT(*) AS cnt FROM business_events WHERE UPPER(COALESCE(affiliate_ref, '')) = UPPER(?) AND event_type = 'whatsapp_click'")
    .get(refCode) as { cnt: number } | undefined;
  const allRollupViews = Array.from(rollupMap.values()).reduce((s, r) => s + r.views_count, 0);
  const allRollupWaClicks = Array.from(rollupMap.values()).reduce((s, r) => s + r.wa_clicks, 0);

  const totalViews = Math.max(
    enrichedOffers.reduce((s, o) => s + o.myViews, 0),
    Number(viewsRow?.cnt || 0),
    allRollupViews
  );
  const totalWaClicks = Math.max(
    enrichedOffers.reduce((s, o) => s + o.myWhatsappClicks, 0),
    Number(waClicksRow?.cnt || 0),
    allRollupWaClicks
  );

  const byCurrency: Record<string, { pendingMinor: number; paidMinor: number }> = {};
  for (const ord of orders) {
    const cur = ord.currency || 'XOF';
    if (!byCurrency[cur]) byCurrency[cur] = { pendingMinor: 0, paidMinor: 0 };
    if (ord.payoutStatus === 'pending_manual') {
      byCurrency[cur].pendingMinor += ord.commissionMinor;
    } else if (ord.payoutStatus === 'paid_manual' || ord.payoutStatus === 'paid_wallet') {
      byCurrency[cur].paidMinor += ord.commissionMinor;
    }
  }
  for (const o of enrichedOffers) {
    const cur = o.currency || 'XOF';
    if (!byCurrency[cur]) byCurrency[cur] = { pendingMinor: 0, paidMinor: 0 };
  }

  const totals = {
    views: totalViews,
    whatsappClicks: totalWaClicks,
    ordersCount: orders.length,
    confirmedSales: orders.filter((o) => o.status === 'confirmed_sale').length,
    pendingCommissionMinor: orders
      .filter((o) => o.payoutStatus === 'pending_manual')
      .reduce((s, o) => s + o.commissionMinor, 0),
    paidCommissionMinor: orders
      .filter((o) => o.payoutStatus === 'paid_manual' || o.payoutStatus === 'paid_wallet')
      .reduce((s, o) => s + o.commissionMinor, 0),
    byCurrency,
  };

  return {
    refCode,
    totals,
    offers: enrichedOffers,
    orders,
  };
}

export function listAllBusinessesForAdmin(limit = 100) {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT b.*, u.full_name AS owner_name, u.email AS owner_email, u.role AS owner_role,
              (SELECT COUNT(*) FROM business_orders o WHERE o.business_id = b.id AND o.status = 'confirmed_sale') AS confirmed_sales,
              (SELECT COALESCE(SUM(o.declared_amount_minor), 0) FROM business_orders o WHERE o.business_id = b.id AND o.status = 'confirmed_sale') AS confirmed_revenue_minor,
              (SELECT COALESCE(SUM(o.affiliate_commission_minor), 0) FROM business_orders o WHERE o.business_id = b.id AND o.status = 'confirmed_sale' AND o.affiliate_payout_status = 'pending_manual') AS pending_comm_minor,
              (SELECT COALESCE(SUM(o.affiliate_commission_minor), 0) FROM business_orders o WHERE o.business_id = b.id AND o.status = 'confirmed_sale' AND o.affiliate_payout_status IN ('paid_manual','paid_wallet')) AS paid_comm_minor
       FROM businesses b
       LEFT JOIN users u ON u.id = b.owner_user_id
       ORDER BY b.updated_at DESC
       LIMIT ?`
    )
    .all(limit) as Array<Record<string, unknown>>;

  return rows.map((r) => ({
    ...mapBusinessRow(r),
    ownerName: String(r.owner_name || 'Marchand'),
    ownerEmail: String(r.owner_email || ''),
    ownerRole: String(r.owner_role || 'advertiser'),
    confirmedSales: Number(r.confirmed_sales || 0),
    confirmedRevenueMinor: Number(r.confirmed_revenue_minor || 0),
    pendingCommissionMinor: Number(r.pending_comm_minor || 0),
    paidCommissionMinor: Number(r.paid_comm_minor || 0),
  }));
}

export function adminUpdateBusinessAffiliateConfig(params: {
  businessId: string;
  affiliateEnabled?: boolean;
  affiliateDefaultBps?: number;
  affiliatePayoutMode?: AffiliatePayoutMode;
  affiliateAttributionDays?: number;
  affiliateNote?: string;
}): BusinessRecord {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM businesses WHERE id = ?').get(params.businessId) as Record<string, unknown> | undefined;
  if (!existing) throw new Error('Vitrine introuvable.');
  const ts = nowIso();
  const enabled = params.affiliateEnabled !== undefined ? (params.affiliateEnabled ? 1 : 0) : Number(existing.affiliate_enabled || 0);
  const bps =
    params.affiliateDefaultBps !== undefined && Number.isFinite(Number(params.affiliateDefaultBps))
      ? Math.max(0, Math.min(5000, Math.round(Number(params.affiliateDefaultBps))))
      : Math.max(0, Math.min(5000, Number(existing.affiliate_default_bps ?? 1000)));
  const mode: AffiliatePayoutMode =
    params.affiliatePayoutMode === 'auto_wallet' || params.affiliatePayoutMode === 'manual'
      ? params.affiliatePayoutMode
      : String(existing.affiliate_payout_mode) === 'auto_wallet'
        ? 'auto_wallet'
        : 'manual';
  const days =
    params.affiliateAttributionDays !== undefined && Number.isFinite(Number(params.affiliateAttributionDays))
      ? Math.max(1, Math.min(90, Math.round(Number(params.affiliateAttributionDays))))
      : Math.max(1, Math.min(90, Number(existing.affiliate_attribution_days ?? 30)));
  const note = params.affiliateNote !== undefined ? String(params.affiliateNote || '').trim().slice(0, 400) : String(existing.affiliate_note || '');

  db.prepare(
    `UPDATE businesses
     SET affiliate_enabled = ?, affiliate_default_bps = ?, affiliate_payout_mode = ?,
         affiliate_attribution_days = ?, affiliate_note = ?, updated_at = ?
     WHERE id = ?`
  ).run(enabled, bps, mode, days, note, ts, params.businessId);
  schedulePostgresTablesSync(['businesses'], 600);
  const updated = db.prepare('SELECT * FROM businesses WHERE id = ?').get(params.businessId) as Record<string, unknown>;
  return mapBusinessRow(updated);
}

export async function generateBusinessQrKit(
  businessId: string,
  ownerUserId: string,
  baseUrl: string,
  isAdmin = false
) {
  const biz = getBusinessByIdForOwner(businessId, ownerUserId, isAdmin);
  if (!biz) throw new Error('Vitrine introuvable ou accès refusé.');
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const shortUrl = `${cleanBase}/vitrine/${encodeURIComponent(biz.slug)}`;
  const qrDataUrl = await QRCode.toDataURL(shortUrl, {
    width: 360,
    margin: 2,
    color: { dark: '#0f172a', light: '#ffffff' },
  });
  return {
    title: biz.businessName,
    headline: biz.tagline || `${biz.category} · ${biz.city}`,
    bodyText: biz.description.slice(0, 140),
    shortUrl,
    qrDataUrl,
  };
}

/**
 * Lists real unlocked Studio Créa assets owned by the merchant so they can import them in 1 click.
 */
export function listUserStudioAssetsForCommerce(userId: string) {
  const db = getDb();
  try {
    const rows = db
      .prepare(`
        SELECT id, title, asset_kind, unlocked_media_asset_id, unlocked_url,
               thumbnail_preview_base64, aspect_ratio, created_at
        FROM ai_studio_assets
        WHERE user_id = ?
          AND status = 'unlocked'
          AND COALESCE(storage_purged, 0) = 0
          AND asset_kind IN ('image', 'video')
        ORDER BY created_at DESC
        LIMIT 30
      `)
      .all(userId) as Array<Record<string, unknown>>;
    return rows
      .map((r) => {
        const proxyUrl = r.unlocked_media_asset_id
          ? `/api/v1/campaigns/media/asset/${String(r.unlocked_media_asset_id)}`
          : r.unlocked_url
            ? String(r.unlocked_url)
            : '';
        const previewDataUrl = r.thumbnail_preview_base64
          ? `data:image/jpeg;base64,${String(r.thumbnail_preview_base64)}`
          : proxyUrl;
        return {
          id: String(r.id),
          title: String(r.title || 'Création Studio'),
          mediaType: String(r.asset_kind || 'image'),
          url: previewDataUrl,
          outputUrl: proxyUrl,
          aspectRatio: String(r.aspect_ratio || '1:1'),
          createdAt: String(r.created_at),
        };
      })
      .filter((a) => Boolean(a.outputUrl || a.url));
  } catch {
    return [];
  }
}

export function linkCreativeToCampaign(params: {
  userId: string;
  campaignId?: string | null;
  draftId?: string | null;
  studioAssetId?: string | null;
  sourceType?: 'ai_studio' | 'local_store' | 'upload';
  assetUrl: string;
  format?: string;
  title?: string;
}) {
  const db = getDb();
  const id = randomUUID();
  const ts = nowIso();
  db.prepare(`
    INSERT INTO campaign_creative_links (
      id, campaign_id, draft_id, user_id, studio_asset_id, source_type,
      asset_url, format, title, creative_version, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
  `).run(
    id,
    params.campaignId || null,
    params.draftId || null,
    params.userId,
    params.studioAssetId || null,
    params.sourceType || 'ai_studio',
    String(params.assetUrl || '').trim().slice(0, 500),
    String(params.format || 'image').slice(0, 32),
    String(params.title || '').slice(0, 120),
    ts
  );
  schedulePostgresTablesSync(['campaign_creative_links'], 800);
  return { id, createdAt: ts };
}

/**
 * Ultra-fast, zero-JS-bloat SSR storefront (/vitrine/:slug) — targets PageSpeed 98–100 & rich Schema.org LocalBusiness.
 */
function formatDeliveryModeSummary(biz: BusinessRecord): { modeLabel: string; pills: string[]; allowsDelivery: boolean; allowsPickup: boolean } {
  const cur = biz.currency || 'XOF';
  const pills: string[] = [];
  let modeLabel = 'Livraison & Retrait';
  let allowsDelivery = true;
  let allowsPickup = true;

  if (biz.deliveryMode === 'pickup') {
    modeLabel = 'Retrait sur place';
    allowsDelivery = false;
  } else if (biz.deliveryMode === 'local_delivery') {
    modeLabel = 'Livraison locale';
    allowsPickup = false;
  } else if (biz.deliveryMode === 'national_shipping') {
    modeLabel = 'Livraison & Expédition';
  } else if (biz.deliveryMode === 'digital_service') {
    modeLabel = 'Service / Sur rendez-vous';
    allowsDelivery = false;
    allowsPickup = false;
  }

  pills.push(modeLabel);
  if (biz.deliveryDelayLabel) pills.push(`Délai : ${biz.deliveryDelayLabel}`);
  if (allowsDelivery) {
    if (biz.deliveryFeeMinor > 0) {
      pills.push(`Livraison : ${biz.deliveryFeeMinor.toLocaleString('fr-FR')} ${cur}`);
    } else if (biz.deliveryMode !== 'digital_service') {
      pills.push('Livraison offerte');
    }
    if (biz.deliveryFreeThresholdMinor && biz.deliveryFreeThresholdMinor > 0) {
      pills.push(`Offerte dès ${biz.deliveryFreeThresholdMinor.toLocaleString('fr-FR')} ${cur}`);
    }
  }
  if (allowsPickup && biz.pickupAddressNote) {
    pills.push(biz.pickupAddressNote);
  } else if (allowsPickup && biz.deliveryMode === 'pickup') {
    pills.push('Retrait gratuit en boutique');
  }
  if (biz.deliveryZonesText) {
    pills.push(`Zones : ${biz.deliveryZonesText}`);
  }
  return { modeLabel, pills, allowsDelivery, allowsPickup };
}

export function renderLocalStorefrontHtml(baseUrl: string, slug: string): string | null {
  const biz = getPublishedBusinessBySlug(slug);
  if (!biz) return null;

  const products = listBusinessProducts(biz.id, true);
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const canonical = `${cleanBase}/vitrine/${encodeURIComponent(biz.slug)}`;
  const cfg = getAdminSiteSettings();
  const title = `${biz.businessName} — ${biz.category} à ${biz.city} | ${cfg.siteName}`;
  const desc = (biz.tagline || biz.description || `Découvrez ${biz.businessName} (${biz.category}) à ${biz.city}. Commandez directement sur WhatsApp.`).slice(0, 160);
  const phoneDigits = sanitizePhoneDigits(biz.whatsappPhone || biz.callPhone);
  const deliveryInfo = formatDeliveryModeSummary(biz);

  const jsonLd = safeJsonLd({
    '@context': 'https://schema.org',
    '@type': 'LocalBusiness',
    name: biz.businessName,
    description: desc,
    url: canonical,
    image: biz.coverImageUrl || biz.logoUrl || undefined,
    telephone: biz.callPhone || biz.whatsappPhone || undefined,
    address: {
      '@type': 'PostalAddress',
      streetAddress: biz.addressText || biz.city,
      addressLocality: biz.city,
      addressCountry: biz.countryCode,
    },
    hasOfferCatalog: {
      '@type': 'OfferCatalog',
      name: `Catalogue ${biz.businessName}`,
      itemListElement: products.slice(0, 20).map((p) => ({
        '@type': 'Offer',
        itemOffered: {
          '@type': p.itemType === 'service' ? 'Service' : 'Product',
          name: p.title,
          description: p.description || undefined,
          image: p.imageUrl || undefined,
        },
        price: p.priceMinor > 0 ? p.priceMinor : undefined,
        priceCurrency: p.currency,
      })),
    },
  });

  const renderProductCard = (p: BusinessProductRecord, isDirectCard: boolean) => {
    const priceLabel =
      p.priceMinor > 0 ? `${p.priceMinor.toLocaleString('fr-FR')} ${escapeHtml(p.currency)}` : 'Sur devis';
    const hasPromo = Boolean(p.comparePriceMinor && p.comparePriceMinor > p.priceMinor);
    const compareLabel = hasPromo
      ? `<span class="old">${p.comparePriceMinor!.toLocaleString('fr-FR')} ${escapeHtml(p.currency)}</span>`
      : '';
    const imgBlock = p.imageUrl
      ? `<img src="${escapeHtml(p.imageUrl)}" alt="${escapeHtml(p.title)}" width="480" height="320" loading="lazy" decoding="async" />`
      : `<div class="ph">${escapeHtml(p.title.slice(0, 2).toUpperCase())}</div>`;

    const optionsHtml =
      p.options && p.options.length > 0
        ? `<div class="opt-wrap" data-product-id="${escapeHtml(p.id)}">${p.options
            .map(
              (grp) => `<div class="opt-group">
                <div class="opt-lbl">${escapeHtml(grp.name)}</div>
                <div class="opt-chips">${grp.choices
                  .map(
                    (choice, idx) =>
                      `<button type="button" class="opt-chip${idx === 0 ? ' active' : ''}" data-opt-name="${escapeHtml(grp.name)}" data-opt-val="${escapeHtml(choice)}">${escapeHtml(choice)}</button>`
                  )
                  .join('')}</div>
              </div>`
            )
            .join('')}</div>`
        : '';

    const deliveryBadge = p.deliveryNote
      ? `<div class="deliv-badge">${escapeHtml(p.deliveryNote)}</div>`
      : '';

    return `<article class="card${isDirectCard ? ' card-direct' : ''}" id="${isDirectCard ? 'feat-' : 'prod-'}${escapeHtml(p.id)}" data-product-id="${escapeHtml(p.id)}" data-item-type="${escapeHtml(p.itemType)}" data-promo="${hasPromo ? '1' : '0'}" data-search="${escapeHtml((p.title + ' ' + p.description).toLowerCase())}">
      <div class="media">${imgBlock}<span class="tag">${p.itemType === 'service' ? 'Service' : p.itemType === 'offer' ? 'Offre' : 'Produit'}</span>${hasPromo ? '<span class="tag-promo">Promo</span>' : ''}</div>
      <div class="body">
        <h3>${escapeHtml(p.title)}</h3>
        ${p.description ? `<p>${escapeHtml(p.description.slice(0, 140))}</p>` : ''}
        ${deliveryBadge}
        ${optionsHtml}
        <div class="price-row"><strong>${priceLabel}</strong>${compareLabel}</div>
        <div class="card-actions">
          <button type="button" class="btn-add-cart" data-product-id="${escapeHtml(p.id)}" title="Ajouter au panier">+ Panier</button>
          <button type="button" class="btn-wa" data-product-id="${escapeHtml(p.id)}" data-product-title="${escapeHtml(p.title)}">WhatsApp</button>
        </div>
      </div>
    </article>`;
  };

  const explicitFeatured = products.filter((p) => p.isFeatured);
  const directItems = explicitFeatured.length > 0 ? explicitFeatured.slice(0, 6) : products.length > 4 ? products.slice(0, 4) : [];
  const showDirectStrip = directItems.length > 0 && products.length > 4;
  const directHtml = showDirectStrip
    ? `<section class="direct-section" aria-label="Sélection directe">
        <div class="sec-head">
          <h2>Sélection en direct</h2>
          <span>Prêt à commander sur WhatsApp</span>
        </div>
        <div class="direct-rail">${directItems.map((p) => renderProductCard(p, true)).join('')}</div>
      </section>`
    : '';

  const showCatalogFilters = products.length >= 3;
  const catalogFilterHtml = showCatalogFilters
    ? `<div class="cat-toolbar">
        <div class="cat-pills" id="cat-pills">
          <button type="button" class="pill active" data-filter="all">Tout (${products.length})</button>
          <button type="button" class="pill" data-filter="product">Produits</button>
          <button type="button" class="pill" data-filter="service">Services</button>
          <button type="button" class="pill" data-filter="offer">Offres</button>
          ${products.some((p) => p.comparePriceMinor && p.comparePriceMinor > p.priceMinor) ? '<button type="button" class="pill" data-filter="promo">Promos</button>' : ''}
        </div>
        <input type="search" id="cat-search" class="cat-search" placeholder="Rechercher un article..." aria-label="Rechercher dans le catalogue" />
      </div>`
    : '';

  const productsHtml = products.length
    ? products.map((p) => renderProductCard(p, false)).join('')
    : `<div class="empty">Le catalogue est en cours d’enrichissement. Contactez ${escapeHtml(biz.businessName)} directement sur WhatsApp.</div>`;

  const clientCatalogData = safeJsonLd(
    products.map((p) => ({
      id: p.id,
      title: p.title,
      priceMinor: p.priceMinor,
      currency: p.currency,
      options: p.options || [],
    }))
  );

  const clientBizData = safeJsonLd({
    slug: biz.slug,
    businessName: biz.businessName,
    currency: biz.currency,
    deliveryMode: biz.deliveryMode,
    deliveryFeeMinor: biz.deliveryFeeMinor,
    deliveryFreeThresholdMinor: biz.deliveryFreeThresholdMinor,
    allowsDelivery: deliveryInfo.allowsDelivery,
    allowsPickup: deliveryInfo.allowsPickup,
    attributionDays: biz.affiliateAttributionDays,
    hasWhatsappTarget: Boolean(phoneDigits),
  });

  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(desc)}" />
  <link rel="canonical" href="${escapeHtml(canonical)}" />
  <meta property="og:site_name" content="WhatsAds" />
  <meta property="og:title" content="${escapeHtml(title)}" />
  <meta property="og:description" content="${escapeHtml(desc)}" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${escapeHtml(canonical)}" />
  ${biz.coverImageUrl || biz.logoUrl ? `<meta property="og:image" content="${escapeHtml(biz.coverImageUrl || biz.logoUrl)}" />` : ''}
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="${escapeHtml(title)}" />
  <meta name="twitter:description" content="${escapeHtml(desc)}" />
  ${biz.coverImageUrl || biz.logoUrl ? `<meta name="twitter:image" content="${escapeHtml(biz.coverImageUrl || biz.logoUrl)}" />` : ''}
  <meta name="theme-color" content="${escapeHtml(biz.themeColor)}" />
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    :root{--brand:${escapeHtml(biz.themeColor)};--ink:#0f172a;--muted:#475569;--bg:#f8fafc;--card:#fff;--line:#e2e8f0}
    *{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink);line-height:1.5;padding-bottom:76px}
    .wrap{max-width:1040px;margin:0 auto;padding:14px}
    .hero{background:var(--card);border:1px solid var(--line);border-radius:20px;overflow:hidden;margin-bottom:14px}
    .cover{height:168px;background:linear-gradient(135deg,var(--brand),#0f172a);position:relative}
    .cover img{width:100%;height:100%;object-fit:cover;display:block}
    .hero-body{padding:16px 18px;display:flex;flex-wrap:wrap;gap:14px;align-items:center;justify-content:space-between}
    .brand-row{display:flex;gap:12px;align-items:center;min-width:0}
    .logo{width:60px;height:60px;border-radius:16px;object-fit:cover;border:2px solid #fff;background:#e2e8f0;display:flex;align-items:center;justify-content:center;font-weight:800;color:var(--brand);font-size:21px;flex-shrink:0}
    h1{margin:0;font-size:clamp(20px,4vw,28px);line-height:1.15;word-break:break-word}
    .sub{margin:3px 0 0;color:var(--muted);font-size:13.5px}
    .meta{font-size:12.5px;color:var(--muted);margin-top:4px}
    .actions{display:flex;flex-wrap:wrap;gap:8px}
    .btn{display:inline-flex;align-items:center;justify-content:center;padding:10px 16px;border-radius:12px;font-weight:700;font-size:13.5px;text-decoration:none;border:0;cursor:pointer}
    .btn-primary{background:#16a34a;color:#fff}
    .btn-sec{background:#0f172a;color:#fff}
    .deliv-bar{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:10px 14px;margin-bottom:16px;display:flex;flex-wrap:wrap;gap:8px;align-items:center}
    .deliv-pill{display:inline-flex;align-items:center;gap:4px;background:#f1f5f9;color:#0f172a;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:600}
    .deliv-pill:first-child{background:rgba(5,150,105,.12);color:var(--brand);font-weight:700}
    .sec-head{display:flex;flex-wrap:wrap;align-items:baseline;justify-content:space-between;gap:6px;margin:6px 0 10px}
    .sec-head h2{margin:0;font-size:17px;font-weight:800}
    .sec-head span{font-size:12px;color:var(--muted)}
    .direct-section{margin-bottom:18px}
    .direct-rail{display:grid;grid-auto-flow:column;grid-auto-columns:minmax(236px,265px);gap:12px;overflow-x:auto;padding-bottom:6px;scroll-snap-type:x mandatory}
    .card-direct{scroll-snap-align:start}
    .cat-toolbar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;margin-bottom:14px}
    .cat-pills{display:flex;flex-wrap:wrap;gap:6px}
    .pill{border:1px solid var(--line);background:var(--card);color:#334155;padding:6px 12px;border-radius:999px;font-size:12px;font-weight:700;cursor:pointer}
    .pill.active{background:var(--brand);border-color:var(--brand);color:#fff}
    .cat-search{width:100%;max-width:260px;padding:8px 12px;border:1px solid #cbd5e1;border-radius:10px;font-size:13px;background:#fff}
    .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(235px,1fr));gap:14px}
    .card{background:var(--card);border:1px solid var(--line);border-radius:16px;overflow:hidden;display:flex;flex-direction:column}
    .media{position:relative;aspect-ratio:3/2;background:#f1f5f9}
    .media img{width:100%;height:100%;object-fit:cover;display:block}
    .ph{width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:26px;font-weight:800;color:var(--muted)}
    .tag{position:absolute;top:9px;left:9px;background:rgba(15,23,42,.82);color:#fff;font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px}
    .tag-promo{position:absolute;top:9px;right:9px;background:#e11d48;color:#fff;font-size:10.5px;font-weight:800;padding:3px 8px;border-radius:999px}
    .body{padding:13px;display:flex;flex-direction:column;gap:7px;flex:1}
    .body h3{margin:0;font-size:15.5px;line-height:1.25}
    .body p{margin:0;font-size:12.5px;color:var(--muted);flex:1}
    .deliv-badge{display:inline-flex;align-self:flex-start;background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0;font-size:11px;font-weight:700;padding:2px 8px;border-radius:8px}
    .opt-wrap{display:flex;flex-direction:column;gap:5px;padding-top:2px}
    .opt-lbl{font-size:10.5px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.03em}
    .opt-chips{display:flex;flex-wrap:wrap;gap:4px}
    .opt-chip{border:1px solid #cbd5e1;background:#f8fafc;color:#1e293b;padding:3px 8px;border-radius:8px;font-size:11px;font-weight:600;cursor:pointer}
    .opt-chip.active{border-color:var(--brand);background:var(--brand);color:#fff}
    .price-row{display:flex;gap:8px;align-items:baseline;margin-top:2px}
    .price-row strong{font-size:16px;color:var(--brand)}
    .price-row .old{font-size:12px;color:#94a3b8;text-decoration:line-through}
    .card-actions{display:flex;gap:7px;margin-top:2px}
    .btn-add-cart{padding:9px 11px;border-radius:10px;border:1px solid var(--line);background:#f8fafc;color:#0f172a;font-weight:700;font-size:12.5px;cursor:pointer;white-space:nowrap}
    .btn-wa{flex:1;padding:9px 11px;border-radius:10px;border:0;background:var(--brand);color:#fff;font-weight:700;font-size:12.5px;cursor:pointer}
    .quote{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:16px;margin-top:22px}
    .quote h2{margin:0 0 10px;font-size:16.5px}
    .qgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:10px}
    input,textarea,select{width:100%;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;font-family:inherit;font-size:14px}
    .empty{grid-column:1/-1;padding:24px;background:var(--card);border:1px dashed #cbd5e1;border-radius:16px;text-align:center;color:var(--muted)}
    footer{text-align:center;padding:20px 0 8px;font-size:12px;color:var(--muted)}
    footer a{color:var(--brand);text-decoration:none;font-weight:700}
    .toast{position:fixed;bottom:84px;left:50%;transform:translateX(-50%);background:#0f172a;color:#fff;padding:10px 16px;border-radius:12px;font-size:13px;display:none;z-index:70;max-width:90vw;text-align:center}
    .cart-bar{position:fixed;bottom:12px;left:50%;transform:translateX(-50%);width:calc(100% - 24px);max-width:560px;background:#0f172a;color:#fff;border-radius:16px;padding:10px 14px;display:none;align-items:center;justify-content:space-between;gap:10px;box-shadow:0 12px 32px rgba(15,23,42,.32);z-index:55}
    .cart-bar-btn{background:#16a34a;color:#fff;border:0;border-radius:10px;padding:9px 14px;font-weight:800;font-size:13px;cursor:pointer;white-space:nowrap}
    .drawer-backdrop{position:fixed;inset:0;background:rgba(15,23,42,.55);display:none;align-items:flex-end;justify-content:center;z-index:60}
    @media(min-width:640px){.drawer-backdrop{align-items:center;padding:16px}}
    .drawer{background:#fff;width:100%;max-width:500px;max-height:88vh;overflow-y:auto;border-radius:20px 20px 0 0;padding:16px;display:flex;flex-direction:column;gap:12px}
    @media(min-width:640px){.drawer{border-radius:20px}}
    .drawer-head{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:8px}
    .drawer-item{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:8px 0;border-bottom:1px solid #f1f5f9;font-size:13px}
    .qty-ctrl{display:inline-flex;align-items:center;gap:6px}
    .qty-btn{width:26px;height:26px;border-radius:8px;border:1px solid #cbd5e1;background:#f8fafc;font-weight:800;cursor:pointer}
    .mode-switch{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    .mode-btn{padding:9px;border-radius:10px;border:1px solid #cbd5e1;background:#f8fafc;font-size:12.5px;font-weight:700;cursor:pointer}
    .mode-btn.active{border-color:var(--brand);background:rgba(5,150,105,.1);color:var(--brand)}
    @media(max-width:639px){.cat-search{max-width:none}.actions{width:100%}.btn{flex:1}}
  </style>
</head>
<body>
  <main class="wrap">
    <section class="hero">
      <div class="cover">${biz.coverImageUrl ? `<img src="${escapeHtml(biz.coverImageUrl)}" alt="${escapeHtml(biz.businessName)}" width="1040" height="180" fetchpriority="high" />` : ''}</div>
      <div class="hero-body">
        <div class="brand-row">
          ${biz.logoUrl ? `<img class="logo" src="${escapeHtml(biz.logoUrl)}" alt="${escapeHtml(biz.businessName)}" width="64" height="64" />` : `<div class="logo">${escapeHtml(biz.businessName.slice(0, 2).toUpperCase())}</div>`}
          <div>
            <h1>${escapeHtml(biz.businessName)}</h1>
            <p class="sub">${escapeHtml(biz.tagline || biz.category)}</p>
            <div class="meta">${escapeHtml(biz.city)}${biz.addressText ? ` · ${escapeHtml(biz.addressText)}` : ''} · ${escapeHtml(biz.countryCode)}</div>
          </div>
        </div>
        <div class="actions">
          ${phoneDigits ? `<button type="button" class="btn btn-primary" id="btn-main-wa">Contacter sur WhatsApp</button>` : ''}
          ${biz.callPhone ? `<a class="btn btn-sec" id="btn-call" href="tel:${escapeHtml(biz.callPhone)}">Appeler</a>` : ''}
        </div>
      </div>
      ${biz.description ? `<div style="padding:0 18px 16px;font-size:13.5px;color:#334155">${escapeHtml(biz.description)}</div>` : ''}
    </section>

    <section class="deliv-bar" aria-label="Livraison et retrait">
      ${deliveryInfo.pills.map((pill) => `<span class="deliv-pill">${escapeHtml(pill)}</span>`).join('')}
      ${deliveryInfo.allowsDelivery && deliveryInfo.allowsPickup ? `<div style="margin-left:auto;display:inline-flex;gap:6px;flex-wrap:wrap" id="global-fulfill-switch">
        <button type="button" class="mode-btn active" style="padding:5px 10px;font-size:11.5px" data-fulfill="delivery">Livraison</button>
        <button type="button" class="mode-btn" style="padding:5px 10px;font-size:11.5px" data-fulfill="pickup">Retrait sur place</button>
      </div>` : ''}
    </section>

    <div id="order-confirm-box" style="display:none;background:#ecfdf5;border:1px solid #6ee7b7;border-radius:16px;padding:12px 14px;margin-bottom:14px;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
      <div style="font-size:13px;color:#065f46">
        <strong>Commande enregistrée</strong> · Code : <span id="order-confirm-code" style="font-family:monospace;font-weight:800"></span>
      </div>
      <a id="order-wa-fallback" target="_blank" rel="noopener noreferrer" class="btn btn-primary" style="padding:8px 14px;font-size:12.5px">Ouvrir WhatsApp maintenant</a>
    </div>

    ${directHtml}

    <section aria-label="Catalogue complet">
      ${products.length > 0 ? `<div class="sec-head"><h2>Catalogue (${products.length})</h2><span>Choisissez vos options et commandez</span></div>` : ''}
      ${catalogFilterHtml}
      <div class="grid" id="catalog-grid">${productsHtml}</div>
    </section>

    <section class="quote">
      <h2>Demander un devis / disponibilité</h2>
      <form id="quote-form" class="qgrid">
        <input name="customerName" placeholder="Votre nom" required />
        <input name="customerPhone" placeholder="Votre téléphone / WhatsApp" required />
        <input name="note" placeholder="Produit ou besoin précis" />
        <button type="submit" class="btn btn-sec">Envoyer la demande</button>
      </form>
    </section>

    ${(() => {
      const comp = getComplementaryLocalBusinesses(biz.id, biz.countryCode, biz.city, biz.category, 3);
      if (comp.length === 0) return '';
      return `<section style="margin-top:20px" aria-label="Services complémentaires à proximité">
        <div class="sec-head" style="margin-bottom:8px">
          <h2 style="font-size:15px">Découvrir aussi près de chez vous</h2>
          <a href="${escapeHtml(cleanBase)}/explorer/${encodeURIComponent(biz.countryCode.toLowerCase())}${biz.city ? '/' + encodeURIComponent(slugifyGeoSegment(biz.city)) : ''}" style="font-size:12px;font-weight:700;color:var(--brand);text-decoration:none">Explorer →</a>
        </div>
        <div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px">
          ${comp
            .map(
              (c) => `<a href="${escapeHtml(cleanBase)}/vitrine/${encodeURIComponent(c.slug)}" style="display:flex;align-items:center;gap:10px;background:#fff;border:1px solid var(--line);border-radius:14px;padding:10px;text-decoration:none;color:inherit">
                ${
                  c.logoUrl || c.coverImageUrl
                    ? `<img src="${escapeHtml(c.logoUrl || c.coverImageUrl)}" alt="${escapeHtml(c.businessName)}" loading="lazy" style="width:42px;height:42px;border-radius:10px;object-fit:cover;flex-shrink:0;border:1px solid var(--line)" />`
                    : `<div style="width:42px;height:42px;border-radius:10px;background:#ecfdf5;color:#059669;font-weight:900;display:flex;align-items:center;justify-content:center;flex-shrink:0">${escapeHtml(c.businessName.slice(0, 1).toUpperCase())}</div>`
                }
                <div style="min-width:0">
                  <div style="font-size:13px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(c.businessName)}</div>
                  <div style="font-size:11px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${escapeHtml(c.category)}${c.city ? ` · ${escapeHtml(c.city)}` : ''}</div>
                </div>
              </a>`
            )
            .join('')}
        </div>
      </section>`;
    })()}

    <footer>Vitrine locale propulsée par <a href="${escapeHtml(cleanBase)}/">${escapeHtml(cfg.siteName)}</a> · <a href="${escapeHtml(cleanBase)}/explorer">Explorer les services locaux</a> · Commande vérifiée WhatsApp</footer>
  </main>

  <div class="cart-bar" id="cart-bar">
    <div style="min-width:0">
      <div style="font-size:13px;font-weight:800" id="cart-bar-title">0 article</div>
      <div style="font-size:11px;color:#cbd5e1" id="cart-bar-sub">Finalisez sur WhatsApp</div>
    </div>
    <button type="button" class="cart-bar-btn" id="open-cart-btn">Voir panier</button>
  </div>

  <div class="drawer-backdrop" id="cart-drawer">
    <div class="drawer" role="dialog" aria-modal="true" aria-label="Votre panier WhatsApp">
      <div class="drawer-head">
        <strong style="font-size:16px">Votre commande WhatsApp</strong>
        <button type="button" id="close-cart-btn" style="border:0;background:transparent;font-size:20px;cursor:pointer" aria-label="Fermer">&times;</button>
      </div>
      <div id="cart-items-list"></div>
      <div id="fulfillment-box" style="display:flex;flex-direction:column;gap:8px">
        ${deliveryInfo.allowsDelivery && deliveryInfo.allowsPickup ? `<div class="mode-switch">
          <button type="button" class="mode-btn active" data-fulfill="delivery">Livraison</button>
          <button type="button" class="mode-btn" data-fulfill="pickup">Retrait boutique</button>
        </div>` : ''}
        <input id="cart-delivery-addr" placeholder="Quartier / adresse de livraison" style="display:${deliveryInfo.allowsDelivery ? 'block' : 'none'}" />
        <input id="cart-cust-name" placeholder="Votre nom (optionnel)" />
      </div>
      <div id="cart-totals" style="background:#f8fafc;border:1px solid var(--line);border-radius:12px;padding:10px 12px;font-size:13px"></div>
      <button type="button" class="btn btn-primary" id="checkout-cart-btn" style="width:100%">Envoyer la commande sur WhatsApp</button>
    </div>
  </div>

  <div class="toast" id="toast"></div>
  <script>
    (function(){
      var biz=${clientBizData};
      var catalog=${clientCatalogData};
      var catalogMap={};
      catalog.forEach(function(item){catalogMap[item.id]=item;});
      var slug=biz.slug;
      var params=new URLSearchParams(location.search);
      var campaignId=params.get('cid')||params.get('utm_campaign')||'';
      var urlRef=(params.get('ref')||params.get('aff')||'').trim().toUpperCase();
      var affStoreKey='wa_aff_'+slug;
      var affiliateRef=urlRef;
      try{
        var days=Math.max(1,Math.min(90,Number(biz.attributionDays||30)));
        if(urlRef){
          localStorage.setItem(affStoreKey,JSON.stringify({ref:urlRef,exp:Date.now()+days*86400000}));
        }else{
          var savedAff=localStorage.getItem(affStoreKey);
          if(savedAff){
            var parsedAff=JSON.parse(savedAff);
            if(parsedAff&&parsedAff.ref&&Number(parsedAff.exp||0)>Date.now()){
              affiliateRef=String(parsedAff.ref).toUpperCase();
            }else{
              localStorage.removeItem(affStoreKey);
            }
          }
        }
      }catch(e){}
      var focusProductId=params.get('product')||'';
      var toast=document.getElementById('toast');
      function show(m){toast.textContent=m;toast.style.display='block';setTimeout(function(){toast.style.display='none'},3600);}
      fetch('/api/v1/local-commerce/public/'+encodeURIComponent(slug)+'/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({eventType:'local_store_view',sourceCampaignId:campaignId||null,affiliateRef:affiliateRef||null})}).catch(function(){});
      var viewedProds={};
      function trackProductView(pid){
        if(!pid||viewedProds[pid]) return;
        viewedProds[pid]=true;
        fetch('/api/v1/local-commerce/public/'+encodeURIComponent(slug)+'/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({eventType:'local_product_view',productId:pid,sourceCampaignId:campaignId||null,affiliateRef:affiliateRef||null})}).catch(function(){});
      }
      if(focusProductId){
        var targetCard=document.getElementById('prod-'+focusProductId)||document.getElementById('feat-'+focusProductId);
        if(targetCard){
          targetCard.style.outline='3px solid var(--brand)';
          targetCard.style.boxShadow='0 10px 28px rgba(5,150,105,.18)';
          setTimeout(function(){try{targetCard.scrollIntoView({behavior:'smooth',block:'center'});}catch(e){}},120);
        }
        trackProductView(focusProductId);
      }

      function readCardOptions(cardEl){
        var chosen={};
        if(!cardEl) return chosen;
        cardEl.querySelectorAll('.opt-chip.active').forEach(function(chip){
          var k=chip.getAttribute('data-opt-name');
          var v=chip.getAttribute('data-opt-val');
          if(k&&v) chosen[k]=v;
        });
        return chosen;
      }

      document.querySelectorAll('.opt-chip').forEach(function(chip){
        chip.addEventListener('click',function(){
          var optName=chip.getAttribute('data-opt-name');
          var optVal=chip.getAttribute('data-opt-val');
          var card=chip.closest('.card');
          var pid=card?card.getAttribute('data-product-id'):'';
          var scopeCards=[];
          if(pid){
            document.querySelectorAll('.card[data-product-id]').forEach(function(c){
              if(c.getAttribute('data-product-id')===pid) scopeCards.push(c);
            });
          }else if(card){
            scopeCards=[card];
          }
          scopeCards.forEach(function(sc){
            sc.querySelectorAll('.opt-chip').forEach(function(c){
              if(c.getAttribute('data-opt-name')!==optName) return;
              if(c.getAttribute('data-opt-val')===optVal) c.classList.add('active');
              else c.classList.remove('active');
            });
          });
          if(pid) trackProductView(pid);
        });
      });

      // Catalog filtering & search
      var activeFilter='all';
      var searchInput=document.getElementById('cat-search');
      function applyCatalogFilter(){
        var q=searchInput?String(searchInput.value||'').trim().toLowerCase():'';
        document.querySelectorAll('#catalog-grid .card').forEach(function(card){
          var t=card.getAttribute('data-item-type')||'';
          var promo=card.getAttribute('data-promo')==='1';
          var hay=card.getAttribute('data-search')||'';
          var matchFilter=activeFilter==='all'||(activeFilter==='promo'?promo:t===activeFilter);
          var matchSearch=!q||hay.indexOf(q)!==-1;
          card.style.display=(matchFilter&&matchSearch)?'flex':'none';
        });
      }
      document.querySelectorAll('#cat-pills .pill').forEach(function(btn){
        btn.addEventListener('click',function(){
          document.querySelectorAll('#cat-pills .pill').forEach(function(p){p.classList.remove('active');});
          btn.classList.add('active');
          activeFilter=btn.getAttribute('data-filter')||'all';
          applyCatalogFilter();
        });
      });
      if(searchInput) searchInput.addEventListener('input',applyCatalogFilter);

      function handleOrderResult(d){
        var code=d&&d.order&&d.order.verificationCode?d.order.verificationCode:'';
        var box=document.getElementById('order-confirm-box');
        var codeEl=document.getElementById('order-confirm-code');
        var waLink=document.getElementById('order-wa-fallback');
        if(d&&d.whatsappUrl){
          if(box&&waLink&&codeEl){
            codeEl.textContent=code||'OK';
            waLink.setAttribute('href',d.whatsappUrl);
            box.style.display='flex';
          }
          if(code) show('Code commande généré : '+code);
          setTimeout(function(){try{location.href=d.whatsappUrl;}catch(e){}},120);
        }else{
          if(box) box.style.display='none';
          show((code?'Demande enregistrée ('+code+'). ':'Demande enregistrée. ')+'Laissez vos coordonnées dans le formulaire ci-dessous.');
          var qf=document.getElementById('quote-form');
          if(qf) try{qf.scrollIntoView({behavior:'smooth',block:'center'});}catch(e){}
        }
      }

      // Single-item WhatsApp order
      function orderSingle(productId, cardEl){
        if(productId) trackProductView(productId);
        var selOpts=readCardOptions(cardEl);
        fetch('/api/v1/local-commerce/public/'+encodeURIComponent(slug)+'/order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({productId:productId||null,selectedOptions:selOpts,fulfillmentMode:fulfillmentMode,kind:'whatsapp',sourceCampaignId:campaignId||null,affiliateRef:affiliateRef||null})})
          .then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error((d&&d.error)||'Erreur commande');return d;});})
          .then(handleOrderResult).catch(function(err){show((err&&err.message)||'Erreur réseau, réessayez.');});
      }

      // Mini-panier state
      var cart=[];
      var fulfillmentMode=biz.allowsDelivery?'delivery':'pickup';
      var cartBar=document.getElementById('cart-bar');
      var cartDrawer=document.getElementById('cart-drawer');

      function renderCart(){
        var totalQty=cart.reduce(function(s,i){return s+i.quantity;},0);
        var subtotal=cart.reduce(function(s,i){return s+(i.unitPriceMinor*i.quantity);},0);
        if(totalQty===0){
          cartBar.style.display='none';
          cartDrawer.style.display='none';
          return;
        }
        var freeReached=biz.deliveryFreeThresholdMinor&&subtotal>=biz.deliveryFreeThresholdMinor;
        var delivFee=(fulfillmentMode==='delivery'&&biz.deliveryFeeMinor>0&&!freeReached)?biz.deliveryFeeMinor:0;
        var total=subtotal+delivFee;
        cartBar.style.display='flex';
        document.getElementById('cart-bar-title').textContent=totalQty+(totalQty>1?' articles':' article')+(total>0?' · '+total.toLocaleString('fr-FR')+' '+biz.currency:'');
        var listEl=document.getElementById('cart-items-list');
        listEl.innerHTML='';
        cart.forEach(function(item,idx){
          var row=document.createElement('div');
          row.className='drawer-item';
          var optTxt=Object.keys(item.selectedOptions||{}).map(function(k){return k+': '+item.selectedOptions[k];}).join(' · ');
          var left=document.createElement('div');
          left.innerHTML='<div style="font-weight:700"></div>'+(optTxt?'<div style="font-size:11px;color:#64748b"></div>':'')+'<div style="font-size:11px;color:var(--brand);font-weight:700"></div>';
          left.children[0].textContent=item.title;
          if(optTxt){left.children[1].textContent=optTxt;left.children[2].textContent=item.unitPriceMinor>0?(item.unitPriceMinor*item.quantity).toLocaleString('fr-FR')+' '+biz.currency:'Sur devis';}
          else{left.children[1].textContent=item.unitPriceMinor>0?(item.unitPriceMinor*item.quantity).toLocaleString('fr-FR')+' '+biz.currency:'Sur devis';}
          var ctrl=document.createElement('div');
          ctrl.className='qty-ctrl';
          var dec=document.createElement('button');dec.type='button';dec.className='qty-btn';dec.textContent='-';
          dec.onclick=function(){item.quantity-=1;if(item.quantity<=0)cart.splice(idx,1);renderCart();};
          var qtySpan=document.createElement('span');qtySpan.textContent=String(item.quantity);qtySpan.style.fontWeight='700';
          var inc=document.createElement('button');inc.type='button';inc.className='qty-btn';inc.textContent='+';
          inc.onclick=function(){item.quantity=Math.min(99,item.quantity+1);renderCart();};
          ctrl.appendChild(dec);ctrl.appendChild(qtySpan);ctrl.appendChild(inc);
          row.appendChild(left);row.appendChild(ctrl);
          listEl.appendChild(row);
        });
        var delivTxt=fulfillmentMode==='pickup'?'Retrait gratuit':(delivFee>0?(delivFee.toLocaleString('fr-FR')+' '+biz.currency):(freeReached?'Offerte (seuil atteint)':'Offerte / selon zone'));
        var totalsEl=document.getElementById('cart-totals');
        totalsEl.textContent='';
        var subRow=document.createElement('div');subRow.appendChild(document.createTextNode('Sous-total : '));var subStrong=document.createElement('strong');subStrong.textContent=subtotal.toLocaleString('fr-FR')+' '+biz.currency;subRow.appendChild(subStrong);
        var delRow=document.createElement('div');delRow.appendChild(document.createTextNode('Livraison : '));var delStrong=document.createElement('strong');delStrong.textContent=delivTxt;delRow.appendChild(delStrong);
        var totRow=document.createElement('div');totRow.style.fontSize='15px';totRow.style.marginTop='4px';totRow.style.color='var(--brand)';totRow.appendChild(document.createTextNode('Total estimé : '));var totStrong=document.createElement('strong');totStrong.textContent=total.toLocaleString('fr-FR')+' '+biz.currency;totRow.appendChild(totStrong);
        totalsEl.appendChild(subRow);totalsEl.appendChild(delRow);totalsEl.appendChild(totRow);
      }

      document.querySelectorAll('.btn-add-cart').forEach(function(b){
        b.addEventListener('click',function(){
          var pid=b.getAttribute('data-product-id');
          var info=catalogMap[pid];
          if(!info) return;
          var opts=readCardOptions(b.closest('.card'));
          var key=pid+'::'+JSON.stringify(opts);
          var found=cart.find(function(c){return c.key===key;});
          if(found){found.quantity=Math.min(99,found.quantity+1);}
          else{cart.push({key:key,productId:pid,title:info.title,unitPriceMinor:info.priceMinor,quantity:1,selectedOptions:opts});}
          renderCart();
          trackProductView(pid);
          show(info.title+' ajouté au panier');
        });
      });

      document.querySelectorAll('.mode-btn').forEach(function(btn){
        btn.addEventListener('click',function(){
          var nextMode=btn.getAttribute('data-fulfill')||'delivery';
          fulfillmentMode=nextMode;
          document.querySelectorAll('.mode-btn').forEach(function(m){
            if((m.getAttribute('data-fulfill')||'delivery')===nextMode) m.classList.add('active');
            else m.classList.remove('active');
          });
          var addrInput=document.getElementById('cart-delivery-addr');
          if(addrInput) addrInput.style.display=fulfillmentMode==='delivery'?'block':'none';
          renderCart();
        });
      });

      document.getElementById('open-cart-btn').addEventListener('click',function(){cartDrawer.style.display='flex';});
      document.getElementById('close-cart-btn').addEventListener('click',function(){cartDrawer.style.display='none';});
      cartDrawer.addEventListener('click',function(e){if(e.target===cartDrawer)cartDrawer.style.display='none';});

      document.getElementById('checkout-cart-btn').addEventListener('click',function(){
        if(cart.length===0) return;
        var addrEl=document.getElementById('cart-delivery-addr');
        var nameEl=document.getElementById('cart-cust-name');
        fetch('/api/v1/local-commerce/public/'+encodeURIComponent(slug)+'/order',{
          method:'POST',
          headers:{'Content-Type':'application/json'},
          body:JSON.stringify({
            kind:'whatsapp',
            items:cart.map(function(i){return{productId:i.productId,quantity:i.quantity,selectedOptions:i.selectedOptions};}),
            fulfillmentMode:fulfillmentMode,
            deliveryAddress:addrEl?addrEl.value:'',
            customerName:nameEl?nameEl.value:'',
            sourceCampaignId:campaignId||null,
            affiliateRef:affiliateRef||null
          })
        }).then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error((d&&d.error)||'Erreur commande');return d;});}).then(function(d){
          cart=[];renderCart();
          handleOrderResult(d);
        }).catch(function(err){show((err&&err.message)||'Erreur réseau, réessayez.');});
      });

      var mainWa=document.getElementById('btn-main-wa');
      if(mainWa) mainWa.addEventListener('click',function(){orderSingle(null,null)});
      var callBtn=document.getElementById('btn-call');
      if(callBtn) callBtn.addEventListener('click',function(){navigator.sendBeacon&&navigator.sendBeacon('/api/v1/local-commerce/public/'+encodeURIComponent(slug)+'/event',new Blob([JSON.stringify({eventType:'local_phone_click',sourceCampaignId:campaignId||null,affiliateRef:affiliateRef||null})],{type:'application/json'}))});
      document.querySelectorAll('.btn-wa').forEach(function(b){b.addEventListener('click',function(){orderSingle(b.getAttribute('data-product-id'),b.closest('.card'))})});
      document.getElementById('quote-form').addEventListener('submit',function(e){
        e.preventDefault();
        var fd=new FormData(e.target);
        fetch('/api/v1/local-commerce/public/'+encodeURIComponent(slug)+'/order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'quote',customerName:fd.get('customerName'),customerPhone:fd.get('customerPhone'),note:fd.get('note'),sourceCampaignId:campaignId||null,affiliateRef:affiliateRef||null})})
          .then(function(r){return r.json().then(function(d){if(!r.ok)throw new Error((d&&d.error)||'Erreur envoi');return d;});})
          .then(function(d){e.target.reset();show('Demande envoyée ! Code : '+(d&&d.order?d.order.verificationCode:'OK'));})
          .catch(function(err){show((err&&err.message)||'Impossible d’envoyer la demande.');});
      });
    })();
  </script>
</body>
</html>`;
}

// =============================================================================
// Public Mini-Google Discovery Engine (/explorer & /api/v1/local-commerce/public/search)
// Zero affiliate/private data exposure, meritocratic anti-fraud ranking & Ghost SEO
// =============================================================================

export interface PublicExplorerBusiness {
  id: string;
  slug: string;
  businessName: string;
  category: string;
  categorySlug: string;
  tagline: string;
  countryCode: string;
  city: string;
  citySlug: string;
  logoUrl: string;
  coverImageUrl: string;
  themeColor: string;
  currency: string;
  deliveryMode: DeliveryMode;
  deliveryFeeMinor: number;
  deliveryFreeThresholdMinor: number | null;
  deliveryDelayLabel: string;
  allowsDelivery: boolean;
  allowsPickup: boolean;
  isNationalOrOnline: boolean;
  hasPromo: boolean;
  productCount: number;
  confirmedOrdersCount: number;
  qualityScore: number;
  url: string;
}

export interface PublicExplorerProduct {
  id: string;
  businessId: string;
  businessSlug: string;
  businessName: string;
  category: string;
  city: string;
  countryCode: string;
  itemType: 'product' | 'service' | 'offer';
  title: string;
  description: string;
  priceMinor: number;
  comparePriceMinor: number | null;
  currency: string;
  imageUrl: string;
  isFeatured: boolean;
  hasPromo: boolean;
  allowsDelivery: boolean;
  allowsPickup: boolean;
  hasFreeDelivery: boolean;
  deliveryMode: DeliveryMode;
  deliveryDelayLabel: string;
  url: string;
}

export interface PublicExplorerSearchResult {
  query: string;
  normalizedTokens: string[];
  parsedIntent: {
    wantsFreeDelivery: boolean;
    wantsDelivery: boolean;
    wantsPickup: boolean;
    wantsPromo: boolean;
  };
  filters: {
    country: string | null;
    city: string | null;
    category: string | null;
    delivery: string | null;
    promo: boolean;
  };
  businesses: PublicExplorerBusiness[];
  products: PublicExplorerProduct[];
  fallbackBusinesses: PublicExplorerBusiness[];
  fallbackProducts: PublicExplorerProduct[];
  isSparseLocalResult: boolean;
  facets: {
    countries: Array<{ code: string; count: number }>;
    cities: Array<{ name: string; slug: string; countryCode: string; count: number }>;
    categories: Array<{ name: string; slug: string; count: number }>;
  };
  stats: {
    totalPublishedBusinesses: number;
    totalAvailableProducts: number;
    matchedBusinesses: number;
    matchedProducts: number;
  };
}

export function slugifyGeoSegment(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

function normalizeSearchText(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const EXPLORER_STOP_WORDS = new Set([
  'je', 'cherche', 'trouver', 'trouve', 'ou', 'un', 'une', 'des', 'de', 'du', 'la', 'le', 'les',
  'a', 'au', 'aux', 'en', 'et', 'pour', 'avec', 'sans', 'sur', 'dans', 'pres', 'proche', 'moi',
  'mon', 'ma', 'mes', 'est', 'ce', 'que', 'qui', 'veux', 'besoin', 'acheter', 'commander', 'service',
  'services', 'boutique', 'magasin', 'vitrine', 'meilleur', 'meilleure', 'pas', 'cher',
]);

function deliveryFlags(mode: DeliveryMode, feeMinor: number, freeThresholdMinor: number | null) {
  const allowsDelivery = mode === 'local_delivery' || mode === 'both' || mode === 'national_shipping';
  const allowsPickup = mode === 'pickup' || mode === 'both';
  const isNationalOrOnline = mode === 'national_shipping' || mode === 'digital_service';
  const hasFreeDelivery = allowsDelivery && (feeMinor === 0 || (freeThresholdMinor !== null && freeThresholdMinor >= 0));
  return { allowsDelivery, allowsPickup, isNationalOrOnline, hasFreeDelivery };
}

export function getComplementaryLocalBusinesses(
  excludeBusinessId: string,
  countryCode: string,
  city: string,
  category: string,
  limit = 3
): Array<{ id: string; slug: string; businessName: string; category: string; city: string; countryCode: string; logoUrl: string; coverImageUrl: string }> {
  const db = getDb();
  const catNorm = normalizeSearchText(category);
  const cityNorm = normalizeSearchText(city);
  const cc = String(countryCode || '').trim().toUpperCase();
  const rows = db
    .prepare(
      `SELECT id, slug, business_name, category, city, country_code, logo_url, cover_image_url, updated_at
       FROM businesses
       WHERE status = 'published' AND id != ?
       ORDER BY CASE WHEN UPPER(country_code) = ? THEN 0 ELSE 1 END, updated_at DESC
       LIMIT 60`
    )
    .all(excludeBusinessId, cc) as Array<Record<string, unknown>>;

  const nonCompeting = rows.filter((r) => normalizeSearchText(String(r.category || '')) !== catNorm);
  nonCompeting.sort((a, b) => {
    const aSameCity = cityNorm && normalizeSearchText(String(a.city || '')) === cityNorm ? 0 : 1;
    const bSameCity = cityNorm && normalizeSearchText(String(b.city || '')) === cityNorm ? 0 : 1;
    if (aSameCity !== bSameCity) return aSameCity - bSameCity;
    const aSameCountry = String(a.country_code || '').toUpperCase() === cc ? 0 : 1;
    const bSameCountry = String(b.country_code || '').toUpperCase() === cc ? 0 : 1;
    return aSameCountry - bSameCountry;
  });

  return nonCompeting.slice(0, limit).map((r) => ({
    id: String(r.id),
    slug: String(r.slug),
    businessName: String(r.business_name),
    category: String(r.category || 'Commerce local'),
    city: String(r.city || ''),
    countryCode: String(r.country_code || 'BJ'),
    logoUrl: String(r.logo_url || ''),
    coverImageUrl: String(r.cover_image_url || ''),
  }));
}

export function getGhostSeoExplorerClusters(minCount = 3): Array<{
  countryCode: string;
  countrySlug: string;
  city: string;
  citySlug: string;
  category: string | null;
  categorySlug: string | null;
  count: number;
}> {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT UPPER(country_code) as country_code, city, category
       FROM businesses
       WHERE status = 'published' AND city IS NOT NULL AND LENGTH(TRIM(city)) > 0`
    )
    .all() as Array<{ country_code: string; city: string; category: string }>;

  const cityMap = new Map<string, { countryCode: string; city: string; count: number }>();
  const cityCatMap = new Map<string, { countryCode: string; city: string; category: string; count: number }>();

  for (const r of rows) {
    const cc = String(r.country_code || '').toUpperCase();
    const city = String(r.city || '').trim();
    const cat = String(r.category || '').trim();
    const cSlug = slugifyGeoSegment(city);
    if (!cc || !cSlug) continue;
    const cKey = `${cc}::${cSlug}`;
    const prevCity = cityMap.get(cKey);
    if (prevCity) prevCity.count += 1;
    else cityMap.set(cKey, { countryCode: cc, city, count: 1 });

    const catSlug = slugifyGeoSegment(cat);
    if (catSlug) {
      const ccKey = `${cc}::${cSlug}::${catSlug}`;
      const prevCat = cityCatMap.get(ccKey);
      if (prevCat) prevCat.count += 1;
      else cityCatMap.set(ccKey, { countryCode: cc, city, category: cat, count: 1 });
    }
  }

  const out: Array<{
    countryCode: string;
    countrySlug: string;
    city: string;
    citySlug: string;
    category: string | null;
    categorySlug: string | null;
    count: number;
  }> = [];

  for (const v of cityMap.values()) {
    if (v.count >= minCount) {
      out.push({
        countryCode: v.countryCode,
        countrySlug: v.countryCode.toLowerCase(),
        city: v.city,
        citySlug: slugifyGeoSegment(v.city),
        category: null,
        categorySlug: null,
        count: v.count,
      });
    }
  }
  for (const v of cityCatMap.values()) {
    if (v.count >= minCount) {
      out.push({
        countryCode: v.countryCode,
        countrySlug: v.countryCode.toLowerCase(),
        city: v.city,
        citySlug: slugifyGeoSegment(v.city),
        category: v.category,
        categorySlug: slugifyGeoSegment(v.category),
        count: v.count,
      });
    }
  }

  out.sort((a, b) => b.count - a.count);
  return out;
}

export function searchPublicLocalCommerce(params: {
  q?: string;
  country?: string | null;
  city?: string | null;
  category?: string | null;
  delivery?: string | null;
  promo?: boolean;
  limit?: number;
}): PublicExplorerSearchResult {
  const db = getDb();
  const rawQuery = String(params.q || '').trim().slice(0, 120);
  const normQuery = normalizeSearchText(rawQuery);
  const wantsFreeDelivery = normQuery.includes('livraison gratuite') || normQuery.includes('livraison offerte') || params.delivery === 'free';
  const wantsDelivery = wantsFreeDelivery || normQuery.includes('livraison') || normQuery.includes('livrer') || params.delivery === 'delivery';
  const wantsPickup = normQuery.includes('retrait') || normQuery.includes('sur place') || params.delivery === 'pickup';
  const wantsPromo = Boolean(params.promo) || normQuery.includes('promo') || normQuery.includes('reduction') || normQuery.includes('solde');

  const rawTokens = normQuery
    .split(' ')
    .filter((t) => t.length >= 2 && !EXPLORER_STOP_WORDS.has(t));
  const normalizedTokens = rawTokens.filter((t) => !['livraison', 'gratuite', 'offerte', 'retrait', 'promo', 'reduction', 'solde'].includes(t));

  const countryFilter = params.country && params.country.trim() ? params.country.trim().toUpperCase().slice(0, 2) : null;
  const cityFilterSlug = params.city && params.city.trim() ? slugifyGeoSegment(params.city) : null;
  const categoryFilterSlug = params.category && params.category.trim() ? slugifyGeoSegment(params.category) : null;
  const limit = Math.max(1, Math.min(48, Number(params.limit || 24)));

  const bizRows = db
    .prepare(
      `SELECT id, slug, business_name, category, tagline, description, country_code, city, address_text,
              logo_url, cover_image_url, theme_color, currency,
              delivery_mode, delivery_fee_minor, delivery_free_threshold_minor, delivery_delay_label,
              updated_at
       FROM businesses
       WHERE status = 'published'
       ORDER BY updated_at DESC
       LIMIT 500`
    )
    .all() as Array<Record<string, unknown>>;

  const orderCountsRows = db
    .prepare(
      `SELECT business_id, COUNT(*) as cnt
       FROM business_orders
       WHERE status = 'confirmed_sale'
       GROUP BY business_id`
    )
    .all() as Array<{ business_id: string; cnt: number }>;
  const orderCountMap = new Map<string, number>();
  for (const r of orderCountsRows) {
    orderCountMap.set(String(r.business_id), Number(r.cnt || 0));
  }

  const prodRows = db
    .prepare(
      `SELECT p.id, p.business_id, p.item_type, p.title, p.description, p.price_minor, p.compare_price_minor,
              p.currency, p.category_label, p.image_url, p.is_featured, p.updated_at
       FROM business_products p
       JOIN businesses b ON b.id = p.business_id
       WHERE p.available = 1 AND b.status = 'published'
       ORDER BY p.is_featured DESC, p.updated_at DESC
       LIMIT 1500`
    )
    .all() as Array<Record<string, unknown>>;

  const productsByBiz = new Map<string, Array<Record<string, unknown>>>();
  for (const p of prodRows) {
    const bid = String(p.business_id);
    const list = productsByBiz.get(bid) || [];
    list.push(p);
    productsByBiz.set(bid, list);
  }

  // Build facets from all published businesses (before filtering)
  const countryFacets = new Map<string, number>();
  const cityFacets = new Map<string, { name: string; slug: string; countryCode: string; count: number }>();
  const catFacets = new Map<string, { name: string; slug: string; count: number }>();

  for (const r of bizRows) {
    const cc = String(r.country_code || 'BJ').toUpperCase();
    countryFacets.set(cc, (countryFacets.get(cc) || 0) + 1);
    const cityName = String(r.city || '').trim();
    const cSlug = slugifyGeoSegment(cityName);
    if (cSlug) {
      const ck = `${cc}::${cSlug}`;
      const existing = cityFacets.get(ck);
      if (existing) existing.count += 1;
      else cityFacets.set(ck, { name: cityName, slug: cSlug, countryCode: cc, count: 1 });
    }
    const catName = String(r.category || 'Commerce local').trim();
    const catSlug = slugifyGeoSegment(catName);
    if (catSlug) {
      const existing = catFacets.get(catSlug);
      if (existing) existing.count += 1;
      else catFacets.set(catSlug, { name: catName, slug: catSlug, count: 1 });
    }
  }

  const nowMs = Date.now();
  const buildBizEntry = (r: Record<string, unknown>): PublicExplorerBusiness & { _blob: string; _cityNorm: string; _updatedMs: number; _hasFreeDeliv: boolean } => {
    const id = String(r.id);
    const slug = String(r.slug);
    const businessName = String(r.business_name);
    const category = String(r.category || 'Commerce local');
    const city = String(r.city || '');
    const countryCode = String(r.country_code || 'BJ').toUpperCase();
    const deliveryMode = (String(r.delivery_mode || 'both') as DeliveryMode);
    const deliveryFeeMinor = Math.max(0, Number(r.delivery_fee_minor || 0));
    const deliveryFreeThresholdMinor =
      r.delivery_free_threshold_minor !== null && r.delivery_free_threshold_minor !== undefined
        ? Math.max(0, Number(r.delivery_free_threshold_minor))
        : null;
    const flags = deliveryFlags(deliveryMode, deliveryFeeMinor, deliveryFreeThresholdMinor);
    const bizProds = productsByBiz.get(id) || [];
    const hasPromo = bizProds.some(
      (p) => p.compare_price_minor != null && Number(p.compare_price_minor) > Number(p.price_minor || 0)
    );
    const withImagesCount = bizProds.filter((p) => String(p.image_url || '').trim().length > 0).length;
    const confirmedOrdersCount = orderCountMap.get(id) || 0;
    const updatedMs = Date.parse(String(r.updated_at || '')) || 0;
    const daysOld = updatedMs > 0 ? Math.max(0, (nowMs - updatedMs) / 86_400_000) : 90;
    const freshnessBoost = Math.max(0, Math.round(15 - Math.min(daysOld, 60) * 0.25));
    const qualityScore = Math.min(
      100,
      20 +
        Math.min(confirmedOrdersCount * 8, 32) +
        Math.min(withImagesCount * 4, 20) +
        (String(r.logo_url || '').trim() ? 6 : 0) +
        (String(r.cover_image_url || '').trim() ? 6 : 0) +
        freshnessBoost +
        (hasPromo ? 4 : 0)
    );
    const prodText = bizProds
      .slice(0, 12)
      .map((p) => `${String(p.title || '')} ${String(p.category_label || '')}`)
      .join(' ');
    const blob = normalizeSearchText(
      `${businessName} ${category} ${String(r.tagline || '')} ${String(r.description || '')} ${city} ${String(r.address_text || '')} ${countryCode} ${prodText}`
    );

    return {
      id,
      slug,
      businessName,
      category,
      categorySlug: slugifyGeoSegment(category),
      tagline: String(r.tagline || ''),
      countryCode,
      city,
      citySlug: slugifyGeoSegment(city),
      logoUrl: String(r.logo_url || ''),
      coverImageUrl: String(r.cover_image_url || ''),
      themeColor: String(r.theme_color || '#059669'),
      currency: String(r.currency || 'XOF'),
      deliveryMode,
      deliveryFeeMinor,
      deliveryFreeThresholdMinor,
      deliveryDelayLabel: String(r.delivery_delay_label || ''),
      allowsDelivery: flags.allowsDelivery,
      allowsPickup: flags.allowsPickup,
      isNationalOrOnline: flags.isNationalOrOnline,
      hasPromo,
      productCount: bizProds.length,
      confirmedOrdersCount,
      qualityScore,
      url: `/vitrine/${encodeURIComponent(slug)}`,
      _blob: blob,
      _cityNorm: normalizeSearchText(city),
      _updatedMs: updatedMs,
      _hasFreeDeliv: flags.hasFreeDelivery,
    };
  };

  const allBizEntries = bizRows.map(buildBizEntry);
  const bizById = new Map(allBizEntries.map((b) => [b.id, b]));

  const scoreBusiness = (b: ReturnType<typeof buildBizEntry>): number => {
    let score = b.qualityScore;
    if (normalizedTokens.length === 0) return score;
    let matched = 0;
    const nameNorm = normalizeSearchText(b.businessName);
    const catNorm = normalizeSearchText(b.category);
    for (const tok of normalizedTokens) {
      if (b._blob.includes(tok)) {
        matched += 1;
        score += nameNorm.includes(tok) ? 28 : catNorm.includes(tok) ? 20 : b._cityNorm.includes(tok) ? 18 : 10;
      }
    }
    if (matched === 0) return -1;
    if (matched === normalizedTokens.length) score += 20;
    return score;
  };

  const matchesIntentFlags = (b: ReturnType<typeof buildBizEntry>): boolean => {
    if (wantsFreeDelivery && !b._hasFreeDeliv) return false;
    if (wantsDelivery && !b.allowsDelivery) return false;
    if (wantsPickup && !b.allowsPickup) return false;
    if (wantsPromo && !b.hasPromo) return false;
    return true;
  };

  const scoredBiz: Array<{ entry: ReturnType<typeof buildBizEntry>; score: number }> = [];
  for (const b of allBizEntries) {
    if (countryFilter && b.countryCode !== countryFilter) continue;
    if (cityFilterSlug && b.citySlug !== cityFilterSlug) continue;
    if (categoryFilterSlug && b.categorySlug !== categoryFilterSlug) continue;
    if (!matchesIntentFlags(b)) continue;
    const s = scoreBusiness(b);
    if (s >= 0) scoredBiz.push({ entry: b, score: s });
  }
  scoredBiz.sort((a, b) => b.score - a.score || b.entry._updatedMs - a.entry._updatedMs);

  const stripInternal = (e: ReturnType<typeof buildBizEntry>): PublicExplorerBusiness => {
    const { _blob, _cityNorm, _updatedMs, _hasFreeDeliv, ...pub } = e;
    void _blob;
    void _cityNorm;
    void _updatedMs;
    void _hasFreeDeliv;
    return pub;
  };

  const businesses = scoredBiz.slice(0, limit).map((x) => stripInternal(x.entry));
  const matchedBizIds = new Set(businesses.map((b) => b.id));

  // Score matching products/services directly (Google that closes on WhatsApp)
  const scoredProds: Array<{ entry: PublicExplorerProduct; score: number }> = [];
  for (const p of prodRows) {
    const b = bizById.get(String(p.business_id));
    if (!b) continue;
    if (countryFilter && b.countryCode !== countryFilter) continue;
    if (cityFilterSlug && b.citySlug !== cityFilterSlug) continue;
    if (categoryFilterSlug && b.categorySlug !== categoryFilterSlug) continue;
    const priceMinor = Math.max(0, Number(p.price_minor || 0));
    const comparePriceMinor =
      p.compare_price_minor !== null && p.compare_price_minor !== undefined ? Math.max(0, Number(p.compare_price_minor)) : null;
    const hasPromo = comparePriceMinor !== null && comparePriceMinor > priceMinor;
    if (wantsPromo && !hasPromo) continue;
    if (wantsFreeDelivery && !b._hasFreeDeliv) continue;
    if (wantsDelivery && !b.allowsDelivery) continue;
    if (wantsPickup && !b.allowsPickup) continue;

    const pTitleNorm = normalizeSearchText(String(p.title || ''));
    const pBlob = normalizeSearchText(
      `${String(p.title || '')} ${String(p.description || '')} ${String(p.category_label || '')} ${b.businessName} ${b.category} ${b.city}`
    );
    let score = b.qualityScore + (Boolean(p.is_featured) ? 14 : 0) + (String(p.image_url || '').trim() ? 10 : 0) + (hasPromo ? 8 : 0);
    if (normalizedTokens.length > 0) {
      let matched = 0;
      for (const tok of normalizedTokens) {
        if (pBlob.includes(tok)) {
          matched += 1;
          score += pTitleNorm.includes(tok) ? 30 : 12;
        }
      }
      if (matched === 0) continue;
      if (matched === normalizedTokens.length) score += 20;
    }

    scoredProds.push({
      score,
      entry: {
        id: String(p.id),
        businessId: b.id,
        businessSlug: b.slug,
        businessName: b.businessName,
        category: b.category,
        city: b.city,
        countryCode: b.countryCode,
        itemType: (String(p.item_type || 'product') as 'product' | 'service' | 'offer'),
        title: String(p.title || ''),
        description: String(p.description || '').slice(0, 140),
        priceMinor,
        comparePriceMinor,
        currency: String(p.currency || b.currency || 'XOF'),
        imageUrl: String(p.image_url || b.coverImageUrl || ''),
        isFeatured: Boolean(p.is_featured),
        hasPromo,
        allowsDelivery: b.allowsDelivery,
        allowsPickup: b.allowsPickup,
        hasFreeDelivery: b._hasFreeDeliv,
        deliveryMode: b.deliveryMode,
        deliveryDelayLabel: b.deliveryDelayLabel,
        url: `/vitrine/${encodeURIComponent(b.slug)}?product=${encodeURIComponent(String(p.id))}`,
      },
    });
  }
  scoredProds.sort((a, b) => b.score - a.score);
  const products = scoredProds.slice(0, limit).map((x) => x.entry);

  // Anti-empty-city fallback: when < 3 businesses match, suggest national shipping / digital services
  const isSparseLocalResult = businesses.length < 3;
  let fallbackBusinesses: PublicExplorerBusiness[] = [];
  let fallbackProducts: PublicExplorerProduct[] = [];
  if (isSparseLocalResult) {
    const fbCandidates = allBizEntries
      .filter((b) => !matchedBizIds.has(b.id) && (b.isNationalOrOnline || (countryFilter ? b.countryCode === countryFilter : true)))
      .sort((a, b) => {
        const aNat = a.isNationalOrOnline ? 0 : 1;
        const bNat = b.isNationalOrOnline ? 0 : 1;
        if (aNat !== bNat) return aNat - bNat;
        return b.qualityScore - a.qualityScore;
      })
      .slice(0, 6);
    fallbackBusinesses = fbCandidates.map(stripInternal);
    const fbIds = new Set(fallbackBusinesses.map((b) => b.id));
    fallbackProducts = prodRows
      .filter((p) => fbIds.has(String(p.business_id)))
      .slice(0, 6)
      .map((p) => {
        const b = bizById.get(String(p.business_id))!;
        const priceMinor = Math.max(0, Number(p.price_minor || 0));
        const comparePriceMinor =
          p.compare_price_minor !== null && p.compare_price_minor !== undefined ? Math.max(0, Number(p.compare_price_minor)) : null;
        return {
          id: String(p.id),
          businessId: b.id,
          businessSlug: b.slug,
          businessName: b.businessName,
          category: b.category,
          city: b.city,
          countryCode: b.countryCode,
          itemType: (String(p.item_type || 'product') as 'product' | 'service' | 'offer'),
          title: String(p.title || ''),
          description: String(p.description || '').slice(0, 140),
          priceMinor,
          comparePriceMinor,
          currency: String(p.currency || b.currency || 'XOF'),
          imageUrl: String(p.image_url || b.coverImageUrl || ''),
          isFeatured: Boolean(p.is_featured),
          hasPromo: comparePriceMinor !== null && comparePriceMinor > priceMinor,
          allowsDelivery: b.allowsDelivery,
          allowsPickup: b.allowsPickup,
          hasFreeDelivery: b._hasFreeDeliv,
          deliveryMode: b.deliveryMode,
          deliveryDelayLabel: b.deliveryDelayLabel,
          url: `/vitrine/${encodeURIComponent(b.slug)}?product=${encodeURIComponent(String(p.id))}`,
        };
      });
  }

  return {
    query: rawQuery,
    normalizedTokens,
    parsedIntent: { wantsFreeDelivery, wantsDelivery, wantsPickup, wantsPromo },
    filters: {
      country: countryFilter,
      city: cityFilterSlug,
      category: categoryFilterSlug,
      delivery: params.delivery || null,
      promo: Boolean(params.promo),
    },
    businesses,
    products,
    fallbackBusinesses,
    fallbackProducts,
    isSparseLocalResult,
    facets: {
      countries: Array.from(countryFacets.entries())
        .map(([code, count]) => ({ code, count }))
        .sort((a, b) => b.count - a.count),
      cities: Array.from(cityFacets.values()).sort((a, b) => b.count - a.count).slice(0, 30),
      categories: Array.from(catFacets.values()).sort((a, b) => b.count - a.count).slice(0, 30),
    },
    stats: {
      totalPublishedBusinesses: allBizEntries.length,
      totalAvailableProducts: prodRows.length,
      matchedBusinesses: scoredBiz.length,
      matchedProducts: scoredProds.length,
    },
  };
}

export function renderLocalExplorerHtml(params: {
  baseUrl: string;
  q?: string;
  country?: string | null;
  city?: string | null;
  category?: string | null;
  delivery?: string | null;
  promo?: boolean;
}): string {
  const cleanBase = params.baseUrl.replace(/\/+$/, '');
  const cfg = getAdminSiteSettings();
  const data = searchPublicLocalCommerce({
    q: params.q,
    country: params.country,
    city: params.city,
    category: params.category,
    delivery: params.delivery,
    promo: params.promo,
    limit: 24,
  });

  const cityObj = data.filters.city ? data.facets.cities.find((c) => c.slug === data.filters.city) : null;
  const catObj = data.filters.category ? data.facets.categories.find((c) => c.slug === data.filters.category) : null;
  const titleParts = [
    catObj ? catObj.name : 'Services & Vitrines Locales',
    cityObj ? `à ${cityObj.name}` : data.filters.country ? `(${data.filters.country})` : '',
  ].filter(Boolean);
  const pageHeading = titleParts.join(' ');
  const pageTitle = `${pageHeading} | Explorer ${cfg.siteName}`;
  const pageDesc = `Trouvez des commerces, services et produits vérifiés${cityObj ? ` à ${cityObj.name}` : ''} et commandez directement sur WhatsApp.`;

  const pathSegs = ['/explorer'];
  if (data.filters.country) pathSegs.push(encodeURIComponent(data.filters.country.toLowerCase()));
  if (data.filters.city) pathSegs.push(encodeURIComponent(data.filters.city));
  if (data.filters.category) pathSegs.push(encodeURIComponent(data.filters.category));
  const canonical = `${cleanBase}${pathSegs.join('/')}`;

  const jsonLd = safeJsonLd({
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: pageTitle,
    description: pageDesc,
    url: canonical,
    mainEntity: {
      '@type': 'ItemList',
      numberOfItems: data.businesses.length,
      itemListElement: data.businesses.slice(0, 20).map((b, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        name: b.businessName,
        url: `${cleanBase}/vitrine/${encodeURIComponent(b.slug)}`,
      })),
    },
  });

  const initPayload = JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');

  const prodCardsHtml = data.products
    .slice(0, 12)
    .map(
      (p) => `<a class="pcard" href="${escapeHtml(p.url)}">
        <div class="pimg">${
          p.imageUrl
            ? `<img src="${escapeHtml(p.imageUrl)}" alt="${escapeHtml(p.title)}" loading="lazy" />`
            : `<div class="pph">${escapeHtml(p.title.slice(0, 1).toUpperCase())}</div>`
        }${p.hasPromo ? `<span class="badge-promo">PROMO</span>` : ''}</div>
        <div class="pbody">
          <div class="ptitle">${escapeHtml(p.title)}</div>
          <div class="pmeta">${escapeHtml(p.businessName)}${p.city ? ` · ${escapeHtml(p.city)}` : ''}</div>
          <div class="pprice">${p.priceMinor > 0 ? `${p.priceMinor.toLocaleString('fr-FR')} ${escapeHtml(p.currency)}` : 'Sur devis'}${
            p.hasPromo && p.comparePriceMinor
              ? ` <span class="pold">${p.comparePriceMinor.toLocaleString('fr-FR')}</span>`
              : ''
          }</div>
          <div class="pcta">Commander sur WhatsApp →</div>
        </div>
      </a>`
    )
    .join('');

  const bizCardsHtml = data.businesses
    .map(
      (b) => `<a class="bcard" href="${escapeHtml(b.url)}">
        <div class="btop">
          ${
            b.logoUrl || b.coverImageUrl
              ? `<img class="blogo" src="${escapeHtml(b.logoUrl || b.coverImageUrl)}" alt="${escapeHtml(b.businessName)}" loading="lazy" />`
              : `<div class="blogo bph">${escapeHtml(b.businessName.slice(0, 1).toUpperCase())}</div>`
          }
          <div style="min-width:0;flex:1">
            <div class="bname">${escapeHtml(b.businessName)}</div>
            <div class="bsub">${escapeHtml(b.category)}${b.city ? ` · ${escapeHtml(b.city)}` : ''} (${escapeHtml(b.countryCode)})</div>
          </div>
          ${b.confirmedOrdersCount > 0 ? `<span class="bbadge">✓ ${b.confirmedOrdersCount}</span>` : ''}
        </div>
        ${b.tagline ? `<p class="btag">${escapeHtml(b.tagline)}</p>` : ''}
        <div class="bpills">
          ${b.allowsDelivery ? `<span class="bpill">Livraison</span>` : ''}
          ${b.allowsPickup ? `<span class="bpill">Retrait</span>` : ''}
          ${b.hasPromo ? `<span class="bpill promo">En promo</span>` : ''}
          ${b.productCount > 0 ? `<span class="bpill">${b.productCount} offre(s)</span>` : ''}
        </div>
      </a>`
    )
    .join('');

  return `<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(pageTitle)}</title>
  <meta name="description" content="${escapeHtml(pageDesc)}" />
  <link rel="canonical" href="${escapeHtml(canonical)}" />
  <meta property="og:title" content="${escapeHtml(pageTitle)}" />
  <meta property="og:description" content="${escapeHtml(pageDesc)}" />
  <meta property="og:type" content="website" />
  <meta property="og:url" content="${escapeHtml(canonical)}" />
  <script type="application/ld+json">${jsonLd}</script>
  <style>
    :root{--bg:#f8fafc;--card:#fff;--ink:#0f172a;--muted:#64748b;--line:#e2e8f0;--brand:#059669;--brand-soft:#ecfdf5}
    *{box-sizing:border-box}
    body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink);line-height:1.45}
    .wrap{max-width:1080px;margin:0 auto;padding:18px 16px 64px}
    .top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:18px}
    .brand{display:inline-flex;align-items:center;gap:8px;font-weight:900;font-size:15px;color:var(--ink);text-decoration:none}
    .dot{width:10px;height:10px;border-radius:999px;background:var(--brand)}
    .cta-top{font-size:12px;font-weight:700;color:var(--brand);background:var(--brand-soft);border:1px solid #a7f3d0;padding:7px 12px;border-radius:999px;text-decoration:none;white-space:nowrap}
    .hero{background:#fff;border:1px solid var(--line);border-radius:24px;padding:24px 20px;box-shadow:0 8px 28px rgba(15,23,42,.04);margin-bottom:18px}
    h1{margin:0 0 6px;font-size:clamp(22px,4vw,30px);letter-spacing:-.02em}
    .lead{margin:0 0 16px;color:var(--muted);font-size:14px}
    .searchbox{display:flex;gap:8px;align-items:center;background:#f8fafc;border:2px solid var(--line);border-radius:16px;padding:6px 6px 6px 14px;transition:border-color .15s}
    .searchbox:focus-within{border-color:var(--brand);background:#fff}
    .searchbox input{flex:1;min-width:0;border:0;background:transparent;font-size:15px;outline:none;color:var(--ink);padding:8px 0}
    .sbtn{border:0;border-radius:12px;background:var(--brand);color:#fff;font-weight:800;font-size:13.5px;padding:10px 18px;cursor:pointer;white-space:nowrap}
    .filters{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;align-items:center}
    .chip{border:1px solid var(--line);background:#fff;color:#334155;border-radius:999px;padding:6px 12px;font-size:12.5px;font-weight:700;cursor:pointer;transition:all .15s}
    .chip.active{background:var(--brand);border-color:var(--brand);color:#fff}
    .sel{border:1px solid var(--line);background:#fff;color:#334155;border-radius:999px;padding:6px 10px;font-size:12.5px;font-weight:600;max-width:190px}
    .sec-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:20px 0 10px}
    .sec-head h2{margin:0;font-size:16px;font-weight:800}
    .sec-head span{font-size:12px;color:var(--muted);font-weight:600}
    .pgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:12px}
    .pcard{display:flex;flex-direction:column;background:var(--card);border:1px solid var(--line);border-radius:16px;overflow:hidden;text-decoration:none;color:inherit;transition:transform .12s,box-shadow .12s}
    .pcard:hover,.bcard:hover{transform:translateY(-2px);box-shadow:0 10px 24px rgba(15,23,42,.07)}
    .pimg{position:relative;aspect-ratio:4/3;background:#f1f5f9;overflow:hidden}
    .pimg img{width:100%;height:100%;object-fit:cover;display:block}
    .pph{width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:32px;font-weight:900;color:#94a3b8}
    .badge-promo{position:absolute;top:8px;left:8px;background:#e11d48;color:#fff;font-size:10px;font-weight:900;padding:3px 7px;border-radius:999px}
    .pbody{padding:11px 12px;display:flex;flex-direction:column;gap:4px;flex:1}
    .ptitle{font-size:14px;font-weight:800;line-height:1.25}
    .pmeta{font-size:11.5px;color:var(--muted)}
    .pprice{font-size:14px;font-weight:900;color:var(--brand);margin-top:2px}
    .pold{font-size:11.5px;color:#94a3b8;text-decoration:line-through;font-weight:600}
    .pcta{margin-top:auto;padding-top:6px;font-size:12px;font-weight:800;color:#065f46}
    .bgrid{display:grid;grid-template-columns:repeat(auto-fill,minmax(290px,1fr));gap:12px}
    .bcard{display:flex;flex-direction:column;gap:10px;background:var(--card);border:1px solid var(--line);border-radius:18px;padding:14px;text-decoration:none;color:inherit;transition:transform .12s,box-shadow .12s}
    .btop{display:flex;align-items:center;gap:11px}
    .blogo{width:46px;height:46px;border-radius:12px;object-fit:cover;border:1px solid var(--line);flex-shrink:0}
    .bph{background:var(--brand-soft);color:var(--brand);font-weight:900;font-size:18px;display:flex;align-items:center;justify-content:center}
    .bname{font-size:14.5px;font-weight:800;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .bsub{font-size:12px;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .bbadge{font-size:11px;font-weight:800;background:#ecfdf5;color:#047857;border:1px solid #a7f3d0;padding:3px 7px;border-radius:999px;white-space:nowrap}
    .btag{margin:0;font-size:12.5px;color:#475569;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    .bpills{display:flex;flex-wrap:wrap;gap:6px}
    .bpill{font-size:11px;font-weight:700;padding:3px 8px;border-radius:999px;background:#f1f5f9;color:#334155}
    .bpill.promo{background:#fff1f2;color:#be123c}
    .empty-box{background:linear-gradient(135deg,#ecfdf5,#f0fdfa);border:1px solid #a7f3d0;border-radius:18px;padding:18px;margin-top:20px;display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px}
    .empty-box h3{margin:0 0 4px;font-size:15px;color:#065f46}
    .empty-box p{margin:0;font-size:13px;color:#047857}
    .empty-btn{background:var(--brand);color:#fff;text-decoration:none;font-size:13px;font-weight:800;padding:10px 16px;border-radius:12px;white-space:nowrap}
    footer{margin-top:36px;text-align:center;font-size:12px;color:var(--muted)}
    footer a{color:var(--brand);font-weight:700;text-decoration:none}
  </style>
</head>
<body>
  <main class="wrap">
    <div class="top">
      <a class="brand" href="${escapeHtml(cleanBase)}/"><span class="dot"></span>${escapeHtml(cfg.siteName)} · Explorer</a>
      <a class="cta-top" href="${escapeHtml(cleanBase)}/?mode=register&role=advertiser">Créer ma vitrine gratuite</a>
    </div>

    <section class="hero">
      <h1>${escapeHtml(pageHeading)}</h1>
      <p class="lead">Recherchez des produits, services et boutiques vérifiées près de chez vous — et commandez directement sur WhatsApp.</p>
      <form id="exp-form" class="searchbox" role="search">
        <input id="exp-q" type="search" value="${escapeHtml(data.query)}" placeholder="Ex : resto grillades Cotonou, coiffure livraison gratuite, promo chaussures..." autocomplete="off" />
        <button class="sbtn" type="submit">Rechercher</button>
      </form>
      <div class="filters">
        <button type="button" class="chip ${!data.filters.delivery && !data.filters.promo ? 'active' : ''}" data-filter="all">Tout</button>
        <button type="button" class="chip ${data.filters.delivery === 'delivery' ? 'active' : ''}" data-filter="delivery">Livraison</button>
        <button type="button" class="chip ${data.filters.delivery === 'pickup' ? 'active' : ''}" data-filter="pickup">Retrait</button>
        <button type="button" class="chip ${data.filters.delivery === 'free' ? 'active' : ''}" data-filter="free">Livraison gratuite</button>
        <button type="button" class="chip ${data.filters.promo ? 'active' : ''}" data-filter="promo">En promo</button>
        <select id="exp-city" class="sel" aria-label="Filtrer par ville">
          <option value="">Toutes les villes</option>
          ${data.facets.cities
            .map((c) => `<option value="${escapeHtml(c.slug)}"${data.filters.city === c.slug ? ' selected' : ''}>${escapeHtml(c.name)} (${c.count})</option>`)
            .join('')}
        </select>
        <select id="exp-cat" class="sel" aria-label="Filtrer par catégorie">
          <option value="">Toutes catégories</option>
          ${data.facets.categories
            .map((c) => `<option value="${escapeHtml(c.slug)}"${data.filters.category === c.slug ? ' selected' : ''}>${escapeHtml(c.name)} (${c.count})</option>`)
            .join('')}
        </select>
      </div>
    </section>

    <section id="sec-products" style="display:${data.products.length > 0 ? 'block' : 'none'}">
      <div class="sec-head">
        <h2>Produits & services prêts à commander</h2>
        <span id="cnt-products">${data.stats.matchedProducts} résultat(s)</span>
      </div>
      <div class="pgrid" id="grid-products">${prodCardsHtml}</div>
    </section>

    <section id="sec-businesses">
      <div class="sec-head">
        <h2>Vitrines locales vérifiées</h2>
        <span id="cnt-businesses">${data.stats.matchedBusinesses} vitrine(s)</span>
      </div>
      <div class="bgrid" id="grid-businesses">${bizCardsHtml || '<p style="color:#64748b;font-size:13.5px">Aucune vitrine exacte sur ce filtre pour le moment.</p>'}</div>
    </section>

    <section id="sec-fallback" style="display:${data.fallbackBusinesses.length > 0 ? 'block' : 'none'}">
      <div class="sec-head">
        <h2>Aussi disponibles (livraison nationale / en ligne)</h2>
        <span>Élargi automatiquement</span>
      </div>
      <div class="bgrid" id="grid-fallback"></div>
    </section>

    <div class="empty-box" id="anti-empty-cta" style="display:${data.isSparseLocalResult ? 'flex' : 'none'}">
      <div>
        <h3>Vous proposez ce service ici ?</h3>
        <p>Créez votre vitrine locale gratuitement sur ${escapeHtml(cfg.siteName)} et prenez la 1ʳᵉ place sur cette recherche.</p>
      </div>
      <a class="empty-btn" href="${escapeHtml(cleanBase)}/?mode=register&role=advertiser">Créer ma vitrine (1ʳᵉ place)</a>
    </div>

    <footer>Propulsé par <a href="${escapeHtml(cleanBase)}/">${escapeHtml(cfg.siteName)}</a> · Découverte locale & Commandes WhatsApp vérifiées</footer>
  </main>

  <script>
    (function(){
      var initData=${initPayload};
      var state={
        q:initData.query||'',
        country:initData.filters.country||'',
        city:initData.filters.city||'',
        category:initData.filters.category||'',
        delivery:initData.filters.delivery||'',
        promo:Boolean(initData.filters.promo)
      };
      var qInput=document.getElementById('exp-q');
      var citySel=document.getElementById('exp-city');
      var catSel=document.getElementById('exp-cat');
      var timer=null;
      function esc(s){return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');}
      function safeUrl(u){var s=String(u||'').trim();if(!s)return '#';if(s.charAt(0)==='/'&&s.charAt(1)!=='/')return s;if(/^https?:\/\//i.test(s))return s;return '#';}
      function fmtPrice(n,cur){return Number(n||0)>0?Number(n).toLocaleString('fr-FR')+' '+esc(cur||'XOF'):'Sur devis';}
      function renderProdCard(p){
        var imgSrc=safeUrl(p.imageUrl);
        var img=(p.imageUrl&&imgSrc!=='#')?'<img src="'+esc(imgSrc)+'" alt="'+esc(p.title)+'" loading="lazy" />':'<div class="pph">'+esc(String(p.title||'P').slice(0,1).toUpperCase())+'</div>';
        var promo=p.hasPromo?'<span class="badge-promo">PROMO</span>':'';
        var old=p.hasPromo&&p.comparePriceMinor?' <span class="pold">'+Number(p.comparePriceMinor).toLocaleString('fr-FR')+'</span>':'';
        return '<a class="pcard" href="'+esc(safeUrl(p.url))+'"><div class="pimg">'+img+promo+'</div><div class="pbody"><div class="ptitle">'+esc(p.title)+'</div><div class="pmeta">'+esc(p.businessName)+(p.city?' · '+esc(p.city):'')+'</div><div class="pprice">'+fmtPrice(p.priceMinor,p.currency)+old+'</div><div class="pcta">Commander sur WhatsApp →</div></div></a>';
      }
      function renderBizCard(b){
        var rawLogo=b.logoUrl||b.coverImageUrl;
        var logoSrc=safeUrl(rawLogo);
        var logo=(rawLogo&&logoSrc!=='#')?'<img class="blogo" src="'+esc(logoSrc)+'" alt="'+esc(b.businessName)+'" loading="lazy" />':'<div class="blogo bph">'+esc(String(b.businessName||'V').slice(0,1).toUpperCase())+'</div>';
        var badge=b.confirmedOrdersCount>0?'<span class="bbadge">✓ '+Number(b.confirmedOrdersCount)+'</span>':'';
        var pills=(b.allowsDelivery?'<span class="bpill">Livraison</span>':'')+(b.allowsPickup?'<span class="bpill">Retrait</span>':'')+(b.hasPromo?'<span class="bpill promo">En promo</span>':'')+(b.productCount>0?'<span class="bpill">'+Number(b.productCount)+' offre(s)</span>':'');
        return '<a class="bcard" href="'+esc(safeUrl(b.url))+'"><div class="btop">'+logo+'<div style="min-width:0;flex:1"><div class="bname">'+esc(b.businessName)+'</div><div class="bsub">'+esc(b.category)+(b.city?' · '+esc(b.city):'')+' ('+esc(b.countryCode)+')</div></div>'+badge+'</div>'+(b.tagline?'<p class="btag">'+esc(b.tagline)+'</p>':'')+'<div class="bpills">'+pills+'</div></a>';
      }
      function renderAll(d){
        document.getElementById('sec-products').style.display=d.products.length>0?'block':'none';
        document.getElementById('cnt-products').textContent=d.stats.matchedProducts+' résultat(s)';
        document.getElementById('grid-products').innerHTML=d.products.slice(0,12).map(renderProdCard).join('');
        document.getElementById('cnt-businesses').textContent=d.stats.matchedBusinesses+' vitrine(s)';
        document.getElementById('grid-businesses').innerHTML=d.businesses.length>0?d.businesses.map(renderBizCard).join(''):'<p style="color:#64748b;font-size:13.5px">Aucune vitrine exacte sur ce filtre pour le moment.</p>';
        document.getElementById('sec-fallback').style.display=d.fallbackBusinesses.length>0?'block':'none';
        document.getElementById('grid-fallback').innerHTML=d.fallbackBusinesses.map(renderBizCard).join('');
        document.getElementById('anti-empty-cta').style.display=d.isSparseLocalResult?'flex':'none';
      }
      function syncChips(){
        document.querySelectorAll('.chip').forEach(function(ch){
          var f=ch.getAttribute('data-filter');
          var active=(f==='all'&&!state.delivery&&!state.promo)||(f==='promo'&&state.promo)||(f===state.delivery&&!state.promo);
          ch.classList.toggle('active',Boolean(active));
        });
      }
      function runSearch(){
        var sp=new URLSearchParams();
        if(state.q) sp.set('q',state.q);
        if(state.country) sp.set('country',state.country);
        if(state.city) sp.set('city',state.city);
        if(state.category) sp.set('category',state.category);
        if(state.delivery) sp.set('delivery',state.delivery);
        if(state.promo) sp.set('promo','1');
        fetch('/api/v1/local-commerce/public/search?'+sp.toString())
          .then(function(r){return r.json();})
          .then(function(d){renderAll(d);})
          .catch(function(){});
      }
      renderAll(initData);
      document.getElementById('exp-form').addEventListener('submit',function(e){e.preventDefault();state.q=qInput.value.trim();runSearch();});
      qInput.addEventListener('input',function(){state.q=qInput.value.trim();clearTimeout(timer);timer=setTimeout(runSearch,220);});
      citySel.addEventListener('change',function(){state.city=citySel.value;runSearch();});
      catSel.addEventListener('change',function(){state.category=catSel.value;runSearch();});
      document.querySelectorAll('.chip').forEach(function(ch){
        ch.addEventListener('click',function(){
          var f=ch.getAttribute('data-filter');
          if(f==='all'){state.delivery='';state.promo=false;}
          else if(f==='promo'){state.promo=!state.promo;}
          else{state.delivery=state.delivery===f?'':f;}
          syncChips();
          runSearch();
        });
      });
    })();
  </script>
</body>
</html>`;
}
