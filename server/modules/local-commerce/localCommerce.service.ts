import { randomUUID, randomBytes } from 'node:crypto';
import QRCode from 'qrcode';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import {
  incrementDailyRollup,
  getRollupTotals,
  registerOrUpdateCanonicalAsset,
  normalizeAssetUrl,
} from '../asset-registry/assetRegistry.service.ts';
import { getAdminSiteSettings } from '../site/siteConfig.service.ts';

export interface BusinessRecord {
  id: string;
  ownerUserId: string;
  organizationId: string | null;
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
  openingHours: Record<string, string>;
  socialLinks: Record<string, string>;
  logoUrl: string;
  coverImageUrl: string;
  themeColor: string;
  currency: string;
  status: 'draft' | 'published' | 'paused';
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
  isFeatured: boolean;
  available: boolean;
  sortOrder: number;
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
  status: 'whatsapp_initiated' | 'quote_requested' | 'confirmed_sale' | 'cancelled';
  verifiedByOwnerAt: string | null;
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

function mapBusinessRow(r: Record<string, unknown>): BusinessRecord {
  return {
    id: String(r.id),
    ownerUserId: String(r.owner_user_id),
    organizationId: r.organization_id ? String(r.organization_id) : null,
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
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapProductRow(r: Record<string, unknown>): BusinessProductRecord {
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
    isFeatured: Number(r.is_featured || 0) === 1,
    available: Number(r.available ?? 1) === 1,
    sortOrder: Number(r.sort_order || 0),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapOrderRow(r: Record<string, unknown>): BusinessOrderRecord {
  return {
    id: String(r.id),
    businessId: String(r.business_id),
    productId: r.product_id ? String(r.product_id) : null,
    productTitle: r.product_title ? String(r.product_title) : null,
    verificationCode: String(r.verification_code),
    customerName: String(r.customer_name || ''),
    customerPhone: String(r.customer_phone || ''),
    note: String(r.note || ''),
    quantity: Math.max(1, Number(r.quantity || 1)),
    declaredAmountMinor: Math.max(0, Number(r.declared_amount_minor || 0)),
    currency: String(r.currency || 'XOF'),
    sourceCampaignId: r.source_campaign_id ? String(r.source_campaign_id) : null,
    sourceChannel: String(r.source_channel || 'direct'),
    status: (['whatsapp_initiated', 'quote_requested', 'confirmed_sale', 'cancelled'].includes(String(r.status))
      ? String(r.status)
      : 'whatsapp_initiated') as BusinessOrderRecord['status'],
    verifiedByOwnerAt: r.verified_by_owner_at ? String(r.verified_by_owner_at) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export function listUserBusinesses(userId: string): BusinessRecord[] {
  const db = getDb();
  const rows = db
    .prepare('SELECT * FROM businesses WHERE owner_user_id = ? ORDER BY updated_at DESC')
    .all(userId) as Array<Record<string, unknown>>;
  return rows.map(mapBusinessRow);
}

export function getBusinessByIdForOwner(businessId: string, userId: string, isAdmin = false): BusinessRecord | null {
  const db = getDb();
  const row = (
    isAdmin
      ? db.prepare('SELECT * FROM businesses WHERE id = ?').get(businessId)
      : db.prepare('SELECT * FROM businesses WHERE id = ? AND owner_user_id = ?').get(businessId, userId)
  ) as Record<string, unknown> | undefined;
  return row ? mapBusinessRow(row) : null;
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
    getAdminSiteSettings().seoCanonicalUrl ||
    'https://whatsads.onrender.com'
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
  const safeLogo = String(params.logoUrl ?? (existing ? existing.logo_url : '')).trim().slice(0, 500);
  const safeCover = String(params.coverImageUrl ?? (existing ? existing.cover_image_url : '')).trim().slice(0, 500);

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
      status,
    },
  });

  if (existing) {
    db.prepare(`
      UPDATE businesses
      SET slug = ?, canonical_asset_id = ?, business_name = ?, category = ?, tagline = ?,
          description = ?, country_code = ?, city = ?, address_text = ?,
          whatsapp_phone = ?, call_phone = ?, email_public = ?, website_url = ?,
          opening_hours_json = ?, social_links_json = ?, logo_url = ?, cover_image_url = ?,
          theme_color = ?, currency = ?, status = ?, updated_at = ?
      WHERE id = ? AND owner_user_id = ?
    `).run(
      slug,
      canonicalAsset.id,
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
      ts,
      bizId,
      params.ownerUserId
    );
  } else {
    db.prepare(`
      INSERT INTO businesses (
        id, owner_user_id, organization_id, slug, canonical_asset_id, business_name,
        category, tagline, description, country_code, city, address_text,
        whatsapp_phone, call_phone, email_public, website_url, opening_hours_json,
        social_links_json, logo_url, cover_image_url, theme_color, currency,
        status, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      bizId,
      params.ownerUserId,
      params.organizationId || null,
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
      ts,
      ts
    );
  }

  schedulePostgresTablesSync(['businesses', 'canonical_assets'], 600);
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

  db.prepare(`
    INSERT INTO business_products (
      id, business_id, owner_user_id, item_type, title, description,
      price_minor, compare_price_minor, currency, category_label, image_url,
      studio_asset_id, is_featured, available, sort_order, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, ?, ?)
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

export function deleteBusinessProduct(productId: string, ownerUserId: string): boolean {
  const db = getDb();
  const res = db
    .prepare('DELETE FROM business_products WHERE id = ? AND owner_user_id = ?')
    .run(productId, ownerUserId);
  if (res.changes > 0) {
    schedulePostgresTablesSync(['business_products'], 600);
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
  countryCode?: string;
  deviceType?: string;
  revenueMinor?: number;
  idempotencyKey?: string;
}): void {
  const db = getDb();
  const ts = nowIso();
  const id = randomUUID();
  const country = (params.countryCode || 'ZZ').toUpperCase().slice(0, 2);

  try {
    db.prepare(`
      INSERT OR IGNORE INTO business_events (
        id, idempotency_key, business_id, product_id, event_type,
        source_campaign_id, country_code, device_type, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      params.idempotencyKey || null,
      params.businessId,
      params.productId || null,
      params.eventType,
      params.sourceCampaignId || null,
      country,
      String(params.deviceType || 'mobile').slice(0, 24),
      ts
    );
  } catch {
    // non-blocking telemetry
  }

  // Update low-egress compact rollup row immediately (1 row/day/store/country!)
  incrementDailyRollup({
    scopeType: 'local_store',
    scopeId: params.businessId,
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
  });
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
  customerName?: string;
  customerPhone?: string;
  note?: string;
  quantity?: number;
  sourceCampaignId?: string | null;
  sourceChannel?: string;
  kind?: 'whatsapp' | 'quote';
  countryCode?: string;
}): { order: BusinessOrderRecord; whatsappUrl: string | null } {
  const db = getDb();
  const biz = getPublishedBusinessBySlug(params.slug);
  if (!biz) {
    throw new Error('Vitrine publiée introuvable.');
  }

  let product: BusinessProductRecord | null = null;
  if (params.productId) {
    const pRow = db
      .prepare('SELECT * FROM business_products WHERE id = ? AND business_id = ?')
      .get(params.productId, biz.id) as Record<string, unknown> | undefined;
    if (pRow) product = mapProductRow(pRow);
  }

  const quantity = Math.min(99, Math.max(1, Math.round(Number(params.quantity || 1))));
  const unitPrice = product ? product.priceMinor : 0;
  const amountMinor = unitPrice * quantity;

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

  db.prepare(`
    INSERT INTO business_orders (
      id, business_id, product_id, verification_code, customer_name, customer_phone,
      note, quantity, declared_amount_minor, currency, source_campaign_id, source_channel,
      status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    biz.id,
    product?.id || null,
    code,
    String(params.customerName || '').trim().slice(0, 100),
    String(params.customerPhone || '').trim().slice(0, 32),
    String(params.note || '').trim().slice(0, 500),
    quantity,
    amountMinor,
    product?.currency || biz.currency,
    params.sourceCampaignId ? String(params.sourceCampaignId).slice(0, 64) : null,
    String(params.sourceChannel || 'vitrine').slice(0, 32),
    status,
    ts,
    ts
  );

  recordBusinessEvent({
    businessId: biz.id,
    productId: product?.id || null,
    eventType: params.kind === 'quote' ? 'local_quote_request' : 'local_whatsapp_click',
    sourceCampaignId: params.sourceCampaignId,
    countryCode: params.countryCode || biz.countryCode,
  });
  recordBusinessEvent({
    businessId: biz.id,
    productId: product?.id || null,
    eventType: 'local_order_created',
    sourceCampaignId: params.sourceCampaignId,
    countryCode: params.countryCode || biz.countryCode,
  });

  schedulePostgresTablesSync(['business_orders'], 600);

  const phoneDigits = sanitizePhoneDigits(biz.whatsappPhone || biz.callPhone);
  const msg = product
    ? `Bonjour ${biz.businessName} ! Je souhaite commander : ${product.title} (x${quantity}${amountMinor > 0 ? ` · ${amountMinor.toLocaleString('fr-FR')} ${biz.currency}` : ''}). Code vérifié : [${code}]`
    : `Bonjour ${biz.businessName} ! Je vous contacte depuis votre vitrine WhatsAds. Code référence : [${code}]`;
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

export function listBusinessOrders(businessId: string, ownerUserId: string): BusinessOrderRecord[] {
  const biz = getBusinessByIdForOwner(businessId, ownerUserId);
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
  status: 'confirmed_sale' | 'cancelled';
  confirmedAmountMinor?: number;
}): BusinessOrderRecord {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT o.*, b.owner_user_id, b.country_code
      FROM business_orders o
      INNER JOIN businesses b ON b.id = o.business_id
      WHERE o.id = ?
    `)
    .get(params.orderId) as Record<string, unknown> | undefined;
  if (!row || String(row.owner_user_id) !== params.ownerUserId) {
    throw new Error('Commande introuvable ou accès refusé.');
  }

  const prevStatus = String(row.status);
  const ts = nowIso();
  const nextAmount =
    params.confirmedAmountMinor != null && Number.isFinite(Number(params.confirmedAmountMinor))
      ? Math.max(0, Math.round(Number(params.confirmedAmountMinor)))
      : Math.max(0, Number(row.declared_amount_minor || 0));

  db.prepare(`
    UPDATE business_orders
    SET status = ?, declared_amount_minor = ?,
        verified_by_owner_at = CASE WHEN ? = 'confirmed_sale' THEN ? ELSE verified_by_owner_at END,
        updated_at = ?
    WHERE id = ?
  `).run(params.status, nextAmount, params.status, ts, ts, params.orderId);

  if (params.status === 'confirmed_sale' && prevStatus !== 'confirmed_sale') {
    recordBusinessEvent({
      businessId: String(row.business_id),
      productId: row.product_id ? String(row.product_id) : null,
      eventType: 'local_order_confirmed',
      sourceCampaignId: row.source_campaign_id ? String(row.source_campaign_id) : null,
      countryCode: String(row.country_code || 'ZZ'),
      revenueMinor: nextAmount,
    });
  }

  schedulePostgresTablesSync(['business_orders'], 600);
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

export async function generateBusinessQrKit(businessId: string, ownerUserId: string, baseUrl: string) {
  const biz = getBusinessByIdForOwner(businessId, ownerUserId);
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
        SELECT id, title, media_type, output_url, preview_url, aspect_ratio, created_at
        FROM ai_studio_assets
        WHERE user_id = ? AND output_url IS NOT NULL AND LENGTH(output_url) > 0
        ORDER BY created_at DESC
        LIMIT 30
      `)
      .all(userId) as Array<Record<string, unknown>>;
    return rows.map((r) => ({
      id: String(r.id),
      title: String(r.title || 'Création Studio'),
      mediaType: String(r.media_type || 'image'),
      url: String(r.preview_url || r.output_url || ''),
      outputUrl: String(r.output_url || ''),
      aspectRatio: String(r.aspect_ratio || '1:1'),
      createdAt: String(r.created_at),
    }));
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

  const productsHtml = products.length
    ? products
        .map((p) => {
          const priceLabel =
            p.priceMinor > 0 ? `${p.priceMinor.toLocaleString('fr-FR')} ${escapeHtml(p.currency)}` : 'Sur devis';
          const compareLabel =
            p.comparePriceMinor && p.comparePriceMinor > p.priceMinor
              ? `<span class="old">${p.comparePriceMinor.toLocaleString('fr-FR')} ${escapeHtml(p.currency)}</span>`
              : '';
          const imgBlock = p.imageUrl
            ? `<img src="${escapeHtml(p.imageUrl)}" alt="${escapeHtml(p.title)}" width="480" height="320" loading="lazy" decoding="async" />`
            : `<div class="ph">${escapeHtml(p.title.slice(0, 2).toUpperCase())}</div>`;
          return `<article class="card" id="prod-${escapeHtml(p.id)}">
            <div class="media">${imgBlock}<span class="tag">${p.itemType === 'service' ? 'Service' : p.itemType === 'offer' ? 'Offre' : 'Produit'}</span></div>
            <div class="body">
              <h3>${escapeHtml(p.title)}</h3>
              ${p.description ? `<p>${escapeHtml(p.description.slice(0, 140))}</p>` : ''}
              <div class="price-row"><strong>${priceLabel}</strong>${compareLabel}</div>
              <button type="button" class="btn-wa" data-product-id="${escapeHtml(p.id)}" data-product-title="${escapeHtml(p.title)}">Commander sur WhatsApp</button>
            </div>
          </article>`;
        })
        .join('')
    : `<div class="empty">Le catalogue est en cours d’enrichissement. Contactez ${escapeHtml(biz.businessName)} directement sur WhatsApp.</div>`;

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
    *{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg);color:var(--ink);line-height:1.5}
    .wrap{max-width:1040px;margin:0 auto;padding:16px}
    .hero{background:var(--card);border:1px solid var(--line);border-radius:20px;overflow:hidden;margin-bottom:20px}
    .cover{height:180px;background:linear-gradient(135deg,var(--brand),#0f172a);position:relative}
    .cover img{width:100%;height:100%;object-fit:cover;display:block}
    .hero-body{padding:20px;display:flex;flex-wrap:wrap;gap:16px;align-items:center;justify-content:space-between}
    .brand-row{display:flex;gap:14px;align-items:center}
    .logo{width:64px;height:64px;border-radius:16px;object-fit:cover;border:2px solid #fff;background:#e2e8f0;display:flex;align-items:center;justify-content:center;font-weight:800;color:var(--brand);font-size:22px;flex-shrink:0}
    h1{margin:0;font-size:clamp(22px,4vw,30px);line-height:1.15}
    .sub{margin:4px 0 0;color:var(--muted);font-size:14px}
    .meta{font-size:13px;color:var(--muted);margin-top:6px}
    .actions{display:flex;flex-wrap:wrap;gap:10px}
    .btn{display:inline-flex;align-items:center;justify-content:center;padding:11px 18px;border-radius:12px;font-weight:700;font-size:14px;text-decoration:none;border:0;cursor:pointer}
    .btn-primary{background:#16a34a;color:#fff}
    .btn-sec{background:#0f172a;color:#fff}
    .grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(240px,1fr));gap:16px}
    .card{background:var(--card);border:1px solid var(--line);border-radius:16px;overflow:hidden;display:flex;flex-direction:column}
    .media{position:relative;aspect-ratio:3/2;background:#f1f5f9}
    .media img{width:100%;height:100%;object-fit:cover;display:block}
    .ph{width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:28px;font-weight:800;color:var(--muted)}
    .tag{position:absolute;top:10px;left:10px;background:rgba(15,23,42,.82);color:#fff;font-size:11px;font-weight:700;padding:3px 9px;border-radius:999px}
    .body{padding:14px;display:flex;flex-direction:column;gap:8px;flex:1}
    .body h3{margin:0;font-size:16px}
    .body p{margin:0;font-size:13px;color:var(--muted);flex:1}
    .price-row{display:flex;gap:8px;align-items:baseline}
    .price-row strong{font-size:16px;color:var(--brand)}
    .price-row .old{font-size:12px;color:#94a3b8;text-decoration:line-through}
    .btn-wa{width:100%;padding:10px 12px;border-radius:10px;border:0;background:var(--brand);color:#fff;font-weight:700;font-size:13px;cursor:pointer}
    .quote{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px;margin-top:22px}
    .quote h2{margin:0 0 10px;font-size:17px}
    .qgrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}
    input,textarea{width:100%;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;font-family:inherit;font-size:14px}
    .empty{grid-column:1/-1;padding:24px;background:var(--card);border:1px dashed #cbd5e1;border-radius:16px;text-align:center;color:var(--muted)}
    footer{text-align:center;padding:24px 0 8px;font-size:12px;color:var(--muted)}
    footer a{color:var(--brand);text-decoration:none;font-weight:700}
    .toast{position:fixed;bottom:16px;left:50%;transform:translateX(-50%);background:#0f172a;color:#fff;padding:10px 16px;border-radius:12px;font-size:13px;display:none;z-index:50}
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
      ${biz.description ? `<div style="padding:0 20px 18px;font-size:14px;color:#334155">${escapeHtml(biz.description)}</div>` : ''}
    </section>

    <section class="grid" aria-label="Catalogue">${productsHtml}</section>

    <section class="quote">
      <h2>Demander un devis / disponibilité</h2>
      <form id="quote-form" class="qgrid">
        <input name="customerName" placeholder="Votre nom" required />
        <input name="customerPhone" placeholder="Votre téléphone / WhatsApp" required />
        <input name="note" placeholder="Produit ou besoin précis" />
        <button type="submit" class="btn btn-sec">Envoyer la demande</button>
      </form>
    </section>

    <footer>Vitrine locale propulsée par <a href="${escapeHtml(cleanBase)}/">${escapeHtml(cfg.siteName)}</a> · Commande vérifiée WhatsApp</footer>
  </main>
  <div class="toast" id="toast"></div>
  <script>
    (function(){
      var slug=${safeJsonLd(biz.slug)};
      var params=new URLSearchParams(location.search);
      var campaignId=params.get('cid')||params.get('utm_campaign')||'';
      var focusProductId=params.get('product')||'';
      if(focusProductId){
        var targetCard=document.getElementById('prod-'+focusProductId);
        if(targetCard){
          targetCard.style.outline='3px solid var(--brand)';
          targetCard.style.boxShadow='0 10px 28px rgba(5,150,105,.18)';
          setTimeout(function(){try{targetCard.scrollIntoView({behavior:'smooth',block:'center'});}catch(e){}},120);
        }
      }
      var toast=document.getElementById('toast');
      function show(m){toast.textContent=m;toast.style.display='block';setTimeout(function(){toast.style.display='none'},3200);}
      fetch('/api/v1/local-commerce/public/'+encodeURIComponent(slug)+'/event',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({eventType:'local_store_view',sourceCampaignId:campaignId||null})}).catch(function(){});
      function order(productId){
        fetch('/api/v1/local-commerce/public/'+encodeURIComponent(slug)+'/order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({productId:productId||null,kind:'whatsapp',sourceCampaignId:campaignId||null})})
          .then(function(r){return r.json()})
          .then(function(d){
            if(d&&d.order&&d.order.verificationCode){show('Code commande généré : '+d.order.verificationCode);}
            if(d&&d.whatsappUrl){location.href=d.whatsappUrl;}
          }).catch(function(){show('Erreur réseau, réessayez.');});
      }
      var mainWa=document.getElementById('btn-main-wa');
      if(mainWa) mainWa.addEventListener('click',function(){order(null)});
      var callBtn=document.getElementById('btn-call');
      if(callBtn) callBtn.addEventListener('click',function(){navigator.sendBeacon&&navigator.sendBeacon('/api/v1/local-commerce/public/'+encodeURIComponent(slug)+'/event',new Blob([JSON.stringify({eventType:'local_phone_click',sourceCampaignId:campaignId||null})],{type:'application/json'}))});
      document.querySelectorAll('.btn-wa').forEach(function(b){b.addEventListener('click',function(){order(b.getAttribute('data-product-id'))})});
      document.getElementById('quote-form').addEventListener('submit',function(e){
        e.preventDefault();
        var fd=new FormData(e.target);
        fetch('/api/v1/local-commerce/public/'+encodeURIComponent(slug)+'/order',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({kind:'quote',customerName:fd.get('customerName'),customerPhone:fd.get('customerPhone'),note:fd.get('note'),sourceCampaignId:campaignId||null})})
          .then(function(r){return r.json()})
          .then(function(d){e.target.reset();show('Demande envoyée ! Code : '+(d&&d.order?d.order.verificationCode:'OK'));})
          .catch(function(){show('Impossible d’envoyer la demande.');});
      });
    })();
  </script>
</body>
</html>`;
}
