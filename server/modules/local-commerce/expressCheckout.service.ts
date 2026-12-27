import { randomBytes, randomUUID } from 'node:crypto';
import { getDb, withTransaction } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { sendNotification } from '../notifications/notifications.service.ts';
import {
  ALL_EXPRESS_PAYMENT_METHODS,
  EXPRESS_PAYMENT_METHOD_LABELS,
  computeExpressTotals,
  createDefaultExpressCheckoutConfig,
  formatExpressMoney,
  normalizeWhatsappDigits,
  resolveExpressUnitPriceMinor,
  sanitizeSafeHttpUrl,
  type ExpressBundleTier,
  type ExpressCheckoutConfig,
  type ExpressDeliveryMode,
  type ExpressDestinationChannel,
  type ExpressPaymentMethodCode,
  type ExpressUpsellItem,
  type ExpressVariantGroup,
} from '../../../shared/expressCheckout.ts';

interface RestockWaitlistEntry {
  contact: string;
  channel: 'whatsapp' | 'email';
  variantLabel: string;
  createdAt: string;
}

interface StockHoldEntry {
  sessionKey: string;
  variantKey: string;
  qty: number;
  expiresAtMs: number;
}

interface ProductExpressBlob {
  bundleTiers?: ExpressBundleTier[];
  paymentMethods?: ExpressPaymentMethodCode[];
  warrantyNote?: string;
  galleryUrls?: string[];
  minQty?: number;
  maxQty?: number;
  lowStockThreshold?: number;
  allowRestockAlert?: boolean;
  reservationMinutes?: number;
  upsellItems?: ExpressUpsellItem[];
  whatsappOverride?: string;
  destinationChannel?: ExpressDestinationChannel;
  passParamsToExternal?: boolean;
  requireAddressFields?: boolean;
  deliveryMode?: ExpressDeliveryMode;
  deliveryFeeMinor?: number;
  deliveryFreeThresholdMinor?: number | null;
  deliveryDelayLabel?: string;
  deliveryZonesText?: string;
  pickupAddressNote?: string;
  stockAlertSentAt?: string | null;
  restockWaitlist?: RestockWaitlistEntry[];
  activeHolds?: StockHoldEntry[];
}

function nowIso(): string {
  return new Date().toISOString();
}

function safeParseObj<T extends object>(raw: unknown, fallback: T): T {
  if (!raw || typeof raw !== 'string') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

function safeParseArray<T>(raw: unknown): T[] {
  if (!raw || typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeInlineJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function generateVerificationCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(6);
  let suffix = '';
  for (let i = 0; i < 6; i++) {
    suffix += alphabet[bytes[i] % alphabet.length];
  }
  return `WA-${suffix}`;
}

function maskContactForReceipt(raw: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  if (s.includes('@')) {
    const [u, d] = s.split('@');
    return `${u.slice(0, 2)}***@${d}`;
  }
  if (s.length <= 4) return '***';
  return `${s.slice(0, 3)}•••${s.slice(-2)}`;
}

function sanitizeVariantGroups(raw: unknown): ExpressVariantGroup[] {
  if (!Array.isArray(raw)) return [];
  const out: ExpressVariantGroup[] = [];
  for (const g of raw.slice(0, 5)) {
    if (!g || typeof g !== 'object') continue;
    const obj = g as Record<string, unknown>;
    const groupLabel = String(obj.groupLabel || obj.label || '').trim().slice(0, 40);
    if (!groupLabel) continue;
    const rawChoices = Array.isArray(obj.choices) ? obj.choices : [];
    const choices = rawChoices
      .slice(0, 12)
      .map((c) => {
        if (typeof c === 'string') {
          const label = c.trim().slice(0, 40);
          return label ? { label } : null;
        }
        if (!c || typeof c !== 'object') return null;
        const co = c as Record<string, unknown>;
        const label = String(co.label || '').trim().slice(0, 40);
        if (!label) return null;
        const priceMinor =
          co.priceMinor != null && co.priceMinor !== '' && Number.isFinite(Number(co.priceMinor))
            ? Math.max(0, Math.round(Number(co.priceMinor)))
            : null;
        const stockQty =
          co.stockQty != null && co.stockQty !== '' && Number.isFinite(Number(co.stockQty))
            ? Math.max(0, Math.round(Number(co.stockQty)))
            : null;
        const imageUrl = sanitizeSafeHttpUrl(co.imageUrl);
        return {
          label,
          ...(priceMinor != null ? { priceMinor } : {}),
          ...(stockQty != null ? { stockQty } : {}),
          ...(imageUrl ? { imageUrl } : {}),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (choices.length > 0) {
      out.push({ groupLabel, choices });
    }
  }
  return out;
}

function sanitizeBundleTiers(raw: unknown): ExpressBundleTier[] {
  if (!Array.isArray(raw)) return [];
  const tiers: ExpressBundleTier[] = [];
  for (const t of raw.slice(0, 5)) {
    if (!t || typeof t !== 'object') continue;
    const o = t as Record<string, unknown>;
    const minQty = Math.max(2, Math.min(100, Math.round(Number(o.minQty || 0))));
    const discountPercent = Math.max(0, Math.min(80, Math.round(Number(o.discountPercent || 0))));
    if (!Number.isFinite(minQty)) continue;
    tiers.push({
      minQty,
      discountPercent,
      freeDelivery: Boolean(o.freeDelivery),
      ...(typeof o.label === 'string' && o.label.trim() ? { label: o.label.trim().slice(0, 60) } : {}),
    });
  }
  return tiers.sort((a, b) => a.minQty - b.minQty);
}

function sanitizePaymentMethods(raw: unknown): ExpressPaymentMethodCode[] {
  if (!Array.isArray(raw)) return ['cod', 'mobile_money', 'card_online'];
  const allowed = new Set<ExpressPaymentMethodCode>(ALL_EXPRESS_PAYMENT_METHODS);
  const filtered = raw
    .map((x) => String(x || '').trim() as ExpressPaymentMethodCode)
    .filter((x) => allowed.has(x));
  return filtered.length > 0 ? Array.from(new Set(filtered)) : ['cod', 'mobile_money', 'card_online'];
}

function sanitizeUpsellItems(raw: unknown): ExpressUpsellItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 4)
    .map((u, idx) => {
      if (!u || typeof u !== 'object') return null;
      const o = u as Record<string, unknown>;
      const title = String(o.title || '').trim().slice(0, 80);
      if (!title) return null;
      const priceMinor = Math.max(0, Math.round(Number(o.priceMinor || 0)));
      const id = String(o.id || `upsell_${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 48) || `upsell_${idx + 1}`;
      const imageUrl = sanitizeSafeHttpUrl(o.imageUrl);
      return {
        id,
        title,
        priceMinor,
        ...(imageUrl ? { imageUrl } : {}),
        ...(typeof o.productId === 'string' && o.productId.trim() ? { productId: o.productId.trim().slice(0, 64) } : {}),
      };
    })
    .filter((x): x is ExpressUpsellItem => Boolean(x));
}

export function sanitizeExpressCheckoutConfig(
  raw: unknown,
  fallbackCurrency = 'XOF'
): ExpressCheckoutConfig | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const defaults = createDefaultExpressCheckoutConfig(fallbackCurrency);
  const enabled = Boolean(o.enabled);
  const mode =
    o.mode === 'external_link' || o.mode === 'instant_product' || o.mode === 'hybrid'
      ? o.mode
      : defaults.mode;
  const deliveryMode =
    o.deliveryMode === 'delivery' || o.deliveryMode === 'pickup' || o.deliveryMode === 'both'
      ? o.deliveryMode
      : defaults.deliveryMode;
  const destinationChannel =
    o.destinationChannel === 'whatsapp' || o.destinationChannel === 'external_url' || o.destinationChannel === 'both'
      ? o.destinationChannel
      : defaults.destinationChannel;

  const galleryUrls = Array.isArray(o.galleryUrls)
    ? o.galleryUrls.map((u) => sanitizeSafeHttpUrl(u)).filter(Boolean).slice(0, 6)
    : [];

  const minQty = Math.max(1, Math.min(50, Math.round(Number(o.minQty || 1))));
  const maxQty = Math.max(minQty, Math.min(100, Math.round(Number(o.maxQty || 10))));
  const trackStock = Boolean(o.trackStock);
  const stockQty =
    o.stockQty != null && o.stockQty !== '' && Number.isFinite(Number(o.stockQty))
      ? Math.max(0, Math.round(Number(o.stockQty)))
      : null;

  return {
    enabled,
    externalLinkEnabled: o.externalLinkEnabled === undefined ? undefined : Boolean(o.externalLinkEnabled),
    mode,
    title: String(o.title || '').trim().slice(0, 120),
    sameNameAsCampaign: Boolean(o.sameNameAsCampaign),
    description: String(o.description || '').trim().slice(0, 800),
    priceMinor: Math.max(0, Math.round(Number(o.priceMinor || 0))),
    comparePriceMinor:
      o.comparePriceMinor != null && o.comparePriceMinor !== '' && Number.isFinite(Number(o.comparePriceMinor))
        ? Math.max(0, Math.round(Number(o.comparePriceMinor)))
        : null,
    currency: String(o.currency || fallbackCurrency || 'XOF').trim().toUpperCase().slice(0, 6),
    imageUrl: sanitizeSafeHttpUrl(o.imageUrl),
    galleryUrls,
    studioAssetId: typeof o.studioAssetId === 'string' && o.studioAssetId.trim() ? o.studioAssetId.trim().slice(0, 80) : null,
    linkedBusinessId: typeof o.linkedBusinessId === 'string' && o.linkedBusinessId.trim() ? o.linkedBusinessId.trim().slice(0, 80) : null,
    linkedProductId: typeof o.linkedProductId === 'string' && o.linkedProductId.trim() ? o.linkedProductId.trim().slice(0, 80) : null,
    syncToStorefront: o.syncToStorefront !== false,
    variants: sanitizeVariantGroups(o.variants),
    trackStock,
    stockQty,
    lowStockThreshold: Math.max(1, Math.min(50, Math.round(Number(o.lowStockThreshold || 5)))),
    minQty,
    maxQty,
    autoDisableStockOnZero: Boolean(o.autoDisableStockOnZero),
    allowRestockAlert: o.allowRestockAlert !== false,
    bundleTiers: sanitizeBundleTiers(o.bundleTiers),
    deliveryMode,
    deliveryFeeMinor: Math.max(0, Math.round(Number(o.deliveryFeeMinor || 0))),
    deliveryFreeThresholdMinor:
      o.deliveryFreeThresholdMinor != null &&
      o.deliveryFreeThresholdMinor !== '' &&
      Number.isFinite(Number(o.deliveryFreeThresholdMinor))
        ? Math.max(0, Math.round(Number(o.deliveryFreeThresholdMinor)))
        : null,
    deliveryDelayLabel: String(o.deliveryDelayLabel || '').trim().slice(0, 80),
    deliveryZonesText: String(o.deliveryZonesText || '').trim().slice(0, 200),
    pickupAddressNote: String(o.pickupAddressNote || '').trim().slice(0, 200),
    warrantyNote: String(o.warrantyNote || '').trim().slice(0, 240),
    paymentMethods: sanitizePaymentMethods(o.paymentMethods),
    destinationChannel,
    whatsappNumber: normalizeWhatsappDigits(o.whatsappNumber),
    externalBuyUrl: sanitizeSafeHttpUrl(o.externalBuyUrl),
    passParamsToExternal: o.passParamsToExternal !== false,
    requireAddressFields: o.requireAddressFields !== false,
    reservationMinutes: Math.max(0, Math.min(60, Math.round(Number(o.reservationMinutes ?? 15)))),
    upsellItems: sanitizeUpsellItems(o.upsellItems),
  };
}

function pruneActiveHolds(holds: StockHoldEntry[] | undefined): StockHoldEntry[] {
  if (!Array.isArray(holds)) return [];
  const nowMs = Date.now();
  return holds
    .filter((h) => h && typeof h.sessionKey === 'string' && Number(h.expiresAtMs) > nowMs && Number(h.qty) > 0)
    .slice(-100);
}

function variantSelectionKey(selectedOptions: Record<string, string> | undefined): string {
  if (!selectedOptions || typeof selectedOptions !== 'object') return '__default__';
  const keys = Object.keys(selectedOptions).sort();
  if (keys.length === 0) return '__default__';
  return keys.map((k) => `${k}=${String(selectedOptions[k] || '')}`).join('|');
}

function computeAvailableStock(params: {
  trackStock: boolean;
  stockQty: number | null;
  variants: ExpressVariantGroup[];
  selectedOptions?: Record<string, string>;
  holds: StockHoldEntry[];
  excludeSessionKey?: string;
}): number | null {
  if (!params.trackStock) return null;
  let rawStock: number | null = params.stockQty != null ? Math.max(0, Math.round(Number(params.stockQty))) : null;
  if (params.selectedOptions && Array.isArray(params.variants)) {
    for (const g of params.variants) {
      const chosen = params.selectedOptions[g.groupLabel];
      const match = g.choices.find((c) => c.label === chosen);
      if (match && match.stockQty != null && Number.isFinite(Number(match.stockQty))) {
        rawStock = Math.max(0, Math.round(Number(match.stockQty)));
      }
    }
  }
  if (rawStock == null) return null;
  const vKey = variantSelectionKey(params.selectedOptions);
  const heldQty = pruneActiveHolds(params.holds)
    .filter((h) => (params.excludeSessionKey ? h.sessionKey !== params.excludeSessionKey : true))
    .filter((h) => h.variantKey === vKey || h.variantKey === '__default__' || vKey === '__default__')
    .reduce((sum, h) => sum + Math.max(0, Math.round(Number(h.qty || 0))), 0);
  return Math.max(0, rawStock - heldQty);
}

/**
 * Guarantees a lightweight storefront exists for an advertiser so Express Products
 * can persist real orders [WA-XXXX], ROAS & stock without manual storefront setup.
 */
export function ensureDefaultExpressBusinessForUser(params: {
  userId: string;
  brandName?: string;
  countryCode?: string;
  currency?: string;
  whatsappPhone?: string;
  clientId?: string | null;
  organizationId?: string | null;
}): { id: string; slug: string; whatsappPhone: string; businessName: string } {
  const db = getDb();
  const cleanClientId = params.clientId && String(params.clientId).trim() ? String(params.clientId).trim() : null;
  const cleanOrgId = params.organizationId && String(params.organizationId).trim() ? String(params.organizationId).trim() : null;

  const existing = (
    cleanClientId
      ? db
          .prepare(
            `SELECT id, slug, whatsapp_phone, business_name
             FROM businesses
             WHERE owner_user_id = ? AND client_id = ?
             ORDER BY CASE WHEN status = 'published' THEN 0 ELSE 1 END, created_at ASC
             LIMIT 1`
          )
          .get(params.userId, cleanClientId)
      : db
          .prepare(
            `SELECT id, slug, whatsapp_phone, business_name
             FROM businesses
             WHERE owner_user_id = ? AND (client_id IS NULL OR client_id = '')
             ORDER BY CASE WHEN status = 'published' THEN 0 ELSE 1 END, created_at ASC
             LIMIT 1`
          )
          .get(params.userId)
  ) as
    | { id: string; slug: string; whatsapp_phone: string; business_name: string }
    | undefined;

  if (existing) {
    if (!existing.whatsapp_phone && params.whatsappPhone) {
      db.prepare('UPDATE businesses SET whatsapp_phone = ?, updated_at = ? WHERE id = ?').run(
        normalizeWhatsappDigits(params.whatsappPhone),
        nowIso(),
        existing.id
      );
      schedulePostgresTablesSync(['businesses'], 400);
    }
    return {
      id: existing.id,
      slug: existing.slug,
      whatsappPhone: existing.whatsapp_phone || normalizeWhatsappDigits(params.whatsappPhone),
      businessName: existing.business_name,
    };
  }

  const userRow = db
    .prepare('SELECT full_name, phone, country_code, email FROM users WHERE id = ?')
    .get(params.userId) as
    | { full_name?: string; phone?: string | null; country_code?: string; email?: string }
    | undefined;

  const id = randomUUID();
  const slugBase = cleanClientId
    ? `express-c-${cleanClientId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 10).toLowerCase()}`
    : `express-${params.userId.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12).toLowerCase()}`;
  const slugTaken = db.prepare('SELECT 1 FROM businesses WHERE slug = ? LIMIT 1').get(slugBase);
  const slug = slugTaken ? `${slugBase}-${id.slice(0, 4)}` : slugBase;
  const businessName = String(params.brandName || userRow?.full_name || 'Ma Boutique WhatsAds').trim().slice(0, 100);
  const waDigits = normalizeWhatsappDigits(params.whatsappPhone || userRow?.phone || '');
  const now = nowIso();

  db.prepare(
    `INSERT INTO businesses (
       id, owner_user_id, organization_id, client_id, slug, business_name, category, tagline, description,
       country_code, city, whatsapp_phone, email_public, currency, status, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, 'Boutique Express', 'Commande directe depuis nos annonces', '', ?, '', ?, ?, ?, 'draft', ?, ?)`
  ).run(
    id,
    params.userId,
    cleanOrgId,
    cleanClientId,
    slug,
    businessName,
    String(params.countryCode || userRow?.country_code || 'BJ').toUpperCase().slice(0, 4),
    waDigits,
    String(userRow?.email || ''),
    String(params.currency || 'XOF').toUpperCase().slice(0, 6),
    now,
    now
  );

  schedulePostgresTablesSync(['businesses'], 400);
  return { id, slug, whatsappPhone: waDigits, businessName };
}

/**
 * Syncs a campaign's Express Product configuration into `business_products`
 * so orders, stock decrements, restock alerts, and storefront catalog stay unified.
 */
export function syncCampaignExpressProduct(params: {
  campaignId: string;
  advertiserUserId: string;
  express: ExpressCheckoutConfig;
  brandName?: string;
  fallbackTitle?: string;
  fallbackImageUrl?: string;
  currency?: string;
  countryCode?: string;
  clientId?: string | null;
  organizationId?: string | null;
}): { businessId: string; productId: string; businessSlug: string } {
  const db = getDb();
  const now = nowIso();
  const biz = ensureDefaultExpressBusinessForUser({
    userId: params.advertiserUserId,
    brandName: params.brandName,
    countryCode: params.countryCode,
    currency: params.express.currency || params.currency,
    whatsappPhone: params.express.whatsappNumber,
    clientId: params.clientId,
    organizationId: params.organizationId,
  });

  const existingProdId = params.express.linkedProductId?.trim() || '';
  const existingProd = existingProdId
    ? (db
        .prepare('SELECT id, business_id, express_config_json FROM business_products WHERE id = ? AND owner_user_id = ? AND business_id = ?')
        .get(existingProdId, params.advertiserUserId, biz.id) as
        | { id: string; business_id: string; express_config_json: string }
        | undefined)
    : undefined;

  const prevBlob = safeParseObj<ProductExpressBlob>(existingProd?.express_config_json, {});
  const nextBlob: ProductExpressBlob = {
    ...prevBlob,
    bundleTiers: params.express.bundleTiers,
    paymentMethods: params.express.paymentMethods,
    warrantyNote: params.express.warrantyNote,
    galleryUrls: params.express.galleryUrls || [],
    minQty: params.express.minQty,
    maxQty: params.express.maxQty,
    lowStockThreshold: params.express.lowStockThreshold ?? 5,
    allowRestockAlert: params.express.allowRestockAlert !== false,
    reservationMinutes: params.express.reservationMinutes ?? 15,
    upsellItems: params.express.upsellItems || [],
    whatsappOverride: normalizeWhatsappDigits(params.express.whatsappNumber),
    destinationChannel: params.express.destinationChannel,
    passParamsToExternal: params.express.passParamsToExternal !== false,
    requireAddressFields: params.express.requireAddressFields !== false,
    deliveryMode: params.express.deliveryMode,
    deliveryFeeMinor: params.express.deliveryFeeMinor,
    deliveryFreeThresholdMinor: params.express.deliveryFreeThresholdMinor ?? null,
    deliveryDelayLabel: params.express.deliveryDelayLabel,
    deliveryZonesText: params.express.deliveryZonesText,
    pickupAddressNote: params.express.pickupAddressNote,
    // Reset out-of-stock alert marker when advertiser replenishes stock > 0
    stockAlertSentAt:
      params.express.trackStock && (params.express.stockQty ?? 0) > 0
        ? null
        : prevBlob.stockAlertSentAt || null,
  };

  const title = (params.express.title || params.fallbackTitle || 'Produit Express').slice(0, 120);
  const imageUrl = sanitizeSafeHttpUrl(params.express.imageUrl || params.fallbackImageUrl || '');
  const optionsJson = JSON.stringify(params.express.variants || []);
  const expressJson = JSON.stringify(nextBlob);

  if (existingProd) {
    db.prepare(
      `UPDATE business_products
       SET title = ?, description = ?, price_minor = ?, compare_price_minor = ?, currency = ?,
           image_url = ?, studio_asset_id = ?, options_json = ?, delivery_note = ?,
           track_stock = ?, stock_qty = ?, auto_disable_stock_on_zero = ?,
           external_buy_url = ?, express_config_json = ?, available = 1, updated_at = ?
       WHERE id = ? AND owner_user_id = ?`
    ).run(
      title,
      params.express.description || '',
      Math.max(0, Math.round(params.express.priceMinor || 0)),
      params.express.comparePriceMinor ?? null,
      (params.express.currency || params.currency || 'XOF').toUpperCase(),
      imageUrl,
      params.express.studioAssetId || null,
      optionsJson,
      params.express.deliveryDelayLabel || '',
      params.express.trackStock ? 1 : 0,
      params.express.trackStock ? params.express.stockQty ?? 0 : null,
      params.express.autoDisableStockOnZero ? 1 : 0,
      sanitizeSafeHttpUrl(params.express.externalBuyUrl),
      expressJson,
      now,
      existingProd.id,
      params.advertiserUserId
    );
    schedulePostgresTablesSync(['business_products'], 400);
    return { businessId: existingProd.business_id, productId: existingProd.id, businessSlug: biz.slug };
  }

  const productId = randomUUID();
  db.prepare(
    `INSERT INTO business_products (
       id, business_id, owner_user_id, item_type, title, description,
       price_minor, compare_price_minor, currency, category_label, image_url,
       studio_asset_id, options_json, delivery_note, is_featured, available,
       track_stock, stock_qty, auto_disable_stock_on_zero, external_buy_url, express_config_json,
       sort_order, created_at, updated_at
     ) VALUES (?, ?, ?, 'product', ?, ?, ?, ?, ?, 'Annonce Express', ?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, 0, ?, ?)`
  ).run(
    productId,
    biz.id,
    params.advertiserUserId,
    title,
    params.express.description || '',
    Math.max(0, Math.round(params.express.priceMinor || 0)),
    params.express.comparePriceMinor ?? null,
    (params.express.currency || params.currency || 'XOF').toUpperCase(),
    imageUrl,
    params.express.studioAssetId || null,
    optionsJson,
    params.express.deliveryDelayLabel || '',
    params.express.trackStock ? 1 : 0,
    params.express.trackStock ? params.express.stockQty ?? 0 : null,
    params.express.autoDisableStockOnZero ? 1 : 0,
    sanitizeSafeHttpUrl(params.express.externalBuyUrl),
    expressJson,
    now,
    now
  );

  schedulePostgresTablesSync(['business_products'], 400);
  return { businessId: biz.id, productId, businessSlug: biz.slug };
}

export function listUserExpressProductTemplates(userId: string, clientId?: string | null) {
  const db = getDb();
  const cleanClientId = clientId && String(clientId).trim() && String(clientId).trim() !== 'ALL' ? String(clientId).trim() : null;
  const rows = (
    cleanClientId === 'DIRECT'
      ? db
          .prepare(
            `SELECT p.*, b.business_name, b.client_id, b.whatsapp_phone, b.delivery_mode, b.delivery_fee_minor,
                    b.delivery_free_threshold_minor, b.delivery_delay_label, b.delivery_zones_text,
                    b.pickup_address_note
             FROM business_products p
             INNER JOIN businesses b ON b.id = p.business_id
             WHERE p.owner_user_id = ? AND (b.client_id IS NULL OR b.client_id = '')
             ORDER BY p.updated_at DESC
             LIMIT 40`
          )
          .all(userId)
      : cleanClientId
        ? db
            .prepare(
              `SELECT p.*, b.business_name, b.client_id, b.whatsapp_phone, b.delivery_mode, b.delivery_fee_minor,
                      b.delivery_free_threshold_minor, b.delivery_delay_label, b.delivery_zones_text,
                      b.pickup_address_note
               FROM business_products p
               INNER JOIN businesses b ON b.id = p.business_id
               WHERE p.owner_user_id = ? AND b.client_id = ?
               ORDER BY p.updated_at DESC
               LIMIT 40`
            )
            .all(userId, cleanClientId)
        : db
            .prepare(
              `SELECT p.*, b.business_name, b.client_id, b.whatsapp_phone, b.delivery_mode, b.delivery_fee_minor,
                      b.delivery_free_threshold_minor, b.delivery_delay_label, b.delivery_zones_text,
                      b.pickup_address_note
               FROM business_products p
               INNER JOIN businesses b ON b.id = p.business_id
               WHERE p.owner_user_id = ?
               ORDER BY p.updated_at DESC
               LIMIT 40`
            )
            .all(userId)
  ) as Array<Record<string, unknown>>;

  return rows.map((r) => {
    const blob = safeParseObj<ProductExpressBlob>(r.express_config_json, {});
    return {
      id: String(r.id),
      businessId: String(r.business_id),
      businessName: String(r.business_name || ''),
      clientId: r.client_id ? String(r.client_id) : null,
      title: String(r.title || ''),
      description: String(r.description || ''),
      priceMinor: Number(r.price_minor || 0),
      comparePriceMinor: r.compare_price_minor != null ? Number(r.compare_price_minor) : null,
      currency: String(r.currency || 'XOF'),
      imageUrl: String(r.image_url || ''),
      studioAssetId: r.studio_asset_id ? String(r.studio_asset_id) : null,
      variants: sanitizeVariantGroups(safeParseArray(r.options_json)),
      trackStock: Number(r.track_stock || 0) === 1,
      stockQty: r.stock_qty != null ? Number(r.stock_qty) : null,
      autoDisableStockOnZero: Number(r.auto_disable_stock_on_zero || 0) === 1,
      externalBuyUrl: String(r.external_buy_url || ''),
      whatsappNumber: String(blob.whatsappOverride || r.whatsapp_phone || ''),
      bundleTiers: blob.bundleTiers || [],
      paymentMethods: blob.paymentMethods || ['cod', 'mobile_money', 'card_online'],
      warrantyNote: blob.warrantyNote || '',
      galleryUrls: blob.galleryUrls || [],
      minQty: blob.minQty || 1,
      maxQty: blob.maxQty || 10,
      deliveryMode: blob.deliveryMode || (String(r.delivery_mode || 'both') as ExpressDeliveryMode),
      deliveryFeeMinor: blob.deliveryFeeMinor ?? Number(r.delivery_fee_minor || 0),
      deliveryFreeThresholdMinor:
        blob.deliveryFreeThresholdMinor !== undefined
          ? blob.deliveryFreeThresholdMinor
          : r.delivery_free_threshold_minor != null
          ? Number(r.delivery_free_threshold_minor)
          : null,
      deliveryDelayLabel: blob.deliveryDelayLabel || String(r.delivery_delay_label || r.delivery_note || ''),
      deliveryZonesText: blob.deliveryZonesText || String(r.delivery_zones_text || ''),
      pickupAddressNote: blob.pickupAddressNote || String(r.pickup_address_note || ''),
      reservationMinutes: blob.reservationMinutes ?? 15,
      upsellItems: blob.upsellItems || [],
      restockWaitlistCount: Array.isArray(blob.restockWaitlist) ? blob.restockWaitlist.length : 0,
      restockWaitlist: Array.isArray(blob.restockWaitlist) ? blob.restockWaitlist.slice(-30) : [],
    };
  });
}

export interface PublicExpressCheckoutPayload {
  trackingCode: string;
  campaignId: string;
  campaignTitle: string;
  publisherId: string | null;
  affiliateRef: string | null;
  brandName: string;
  sellerVerified: boolean;
  sellerConfirmedOrdersTotal: number;
  todayConfirmedOrders: number;
  businessId: string;
  productId: string;
  title: string;
  sameNameAsCampaign?: boolean;
  description: string;
  currency: string;
  priceMinor: number;
  comparePriceMinor: number | null;
  imageUrl: string;
  galleryUrls: string[];
  variants: ExpressVariantGroup[];
  trackStock: boolean;
  stockQty: number | null;
  lowStockThreshold: number;
  autoDisableStockOnZero: boolean;
  allowRestockAlert: boolean;
  minQty: number;
  maxQty: number;
  bundleTiers: ExpressBundleTier[];
  deliveryMode: ExpressDeliveryMode;
  deliveryFeeMinor: number;
  deliveryFreeThresholdMinor: number | null;
  deliveryDelayLabel: string;
  deliveryZonesText: string;
  pickupAddressNote: string;
  warrantyNote: string;
  paymentMethods: ExpressPaymentMethodCode[];
  destinationChannel: ExpressDestinationChannel;
  hasWhatsapp: boolean;
  hasExternalUrl: boolean;
  externalBuyUrl: string;
  requireAddressFields: boolean;
  reservationMinutes: number;
  upsellItems: ExpressUpsellItem[];
  countryCode: string;
  fallbackDestinationUrl: string;
}

export function getPublicExpressCheckoutByTrackingCode(code: string): PublicExpressCheckoutPayload | null {
  const db = getDb();
  const cleanCode = String(code || '').trim();
  if (!cleanCode) return null;

  const link = db
    .prepare(
      `SELECT tl.code, tl.campaign_id, tl.publisher_id, tl.destination_url,
              c.title, c.status, c.advertiser_user_id, c.currency, c.country_code, c.creative_json,
              u.phone_verified, u.email_verified, u.kyc_status
       FROM tracking_links tl
       INNER JOIN campaigns c ON c.id = tl.campaign_id
       INNER JOIN users u ON u.id = c.advertiser_user_id
       WHERE tl.code = ?`
    )
    .get(cleanCode) as Record<string, unknown> | undefined;
  if (!link) return null;
  if (['draft', 'paused', 'stopped', 'cancelled', 'rejected', 'archived', 'completed'].includes(String(link.status || '').toLowerCase())) {
    return null;
  }

  const creative = safeParseObj<Record<string, unknown>>(link.creative_json, {});
  const rawExpress = creative.expressCheckout as ExpressCheckoutConfig | undefined;
  if (!rawExpress || !rawExpress.enabled || rawExpress.mode === 'external_link') {
    return null;
  }

  let productRow: Record<string, unknown> | undefined;
  if (rawExpress.linkedProductId) {
    productRow = db
      .prepare(
        `SELECT p.*, b.business_name, b.whatsapp_phone, b.delivery_mode, b.delivery_fee_minor,
                b.delivery_free_threshold_minor, b.delivery_delay_label, b.delivery_zones_text,
                b.pickup_address_note
         FROM business_products p
         INNER JOIN businesses b ON b.id = p.business_id
         WHERE p.id = ?`
      )
      .get(rawExpress.linkedProductId) as Record<string, unknown> | undefined;
  }

  const blob = safeParseObj<ProductExpressBlob>(productRow?.express_config_json, {});
  const holds = pruneActiveHolds(blob.activeHolds);

  const trackStock = productRow ? Number(productRow.track_stock || 0) === 1 : Boolean(rawExpress.trackStock);
  const rawStockQty = productRow
    ? productRow.stock_qty != null
      ? Number(productRow.stock_qty)
      : null
    : rawExpress.stockQty ?? null;
  const variants = productRow
    ? sanitizeVariantGroups(safeParseArray(productRow.options_json))
    : sanitizeVariantGroups(rawExpress.variants);

  const availableStock = computeAvailableStock({
    trackStock,
    stockQty: rawStockQty,
    variants,
    holds,
  });

  const businessId = String(productRow?.business_id || rawExpress.linkedBusinessId || '');
  const productId = String(productRow?.id || rawExpress.linkedProductId || '');

  // Real social proof counts strictly from confirmed orders in DB (zero fake counters!)
  let sellerConfirmedOrdersTotal = 0;
  let todayConfirmedOrders = 0;
  const todayPrefix = new Date().toISOString().slice(0, 10);
  if (businessId) {
    const totalRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM business_orders WHERE business_id = ? AND status = 'confirmed_sale'`
      )
      .get(businessId) as { cnt: number };
    sellerConfirmedOrdersTotal = Number(totalRow?.cnt || 0);
  }
  if (productId) {
    const todayRow = db
      .prepare(
        `SELECT COUNT(*) AS cnt FROM business_orders
         WHERE product_id = ? AND status = 'confirmed_sale' AND created_at >= ?`
      )
      .get(productId, `${todayPrefix}T00:00:00.000Z`) as { cnt: number };
    todayConfirmedOrders = Number(todayRow?.cnt || 0);
  }

  // Publisher affiliate ref (if click came from an enrolled publisher link)
  let affiliateRef: string | null = null;
  if (link.publisher_id) {
    const pub = db
      .prepare('SELECT id, user_id FROM publisher_profiles WHERE id = ?')
      .get(String(link.publisher_id)) as { id: string; user_id: string } | undefined;
    if (pub?.user_id) {
      affiliateRef = `PUB-${pub.user_id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase()}`;
    }
  }

  const waDigits = normalizeWhatsappDigits(
    blob.whatsappOverride || productRow?.whatsapp_phone || rawExpress.whatsappNumber || ''
  );
  const extUrl = sanitizeSafeHttpUrl(productRow?.external_buy_url || rawExpress.externalBuyUrl || '');
  const imgUrl = sanitizeSafeHttpUrl(productRow?.image_url || rawExpress.imageUrl || creative.mediaUrl || '');
  const gallery = (blob.galleryUrls || rawExpress.galleryUrls || [])
    .map((u) => sanitizeSafeHttpUrl(u))
    .filter(Boolean);
  if (imgUrl && !gallery.includes(imgUrl)) gallery.unshift(imgUrl);

  const autoDisable = productRow
    ? Number(productRow.auto_disable_stock_on_zero || 0) === 1
    : Boolean(rawExpress.autoDisableStockOnZero);

  return {
    trackingCode: String(link.code),
    campaignId: String(link.campaign_id),
    campaignTitle: String(link.title || creative.headline || 'Offre'),
    publisherId: link.publisher_id ? String(link.publisher_id) : null,
    affiliateRef,
    brandName: String(productRow?.business_name || creative.brandName || 'Boutique Vérifiée'),
    sellerVerified:
      Number(link.phone_verified || 0) === 1 ||
      Number(link.email_verified || 0) === 1 ||
      String(link.kyc_status || '') === 'verified',
    sellerConfirmedOrdersTotal,
    todayConfirmedOrders,
    businessId,
    productId,
    title: String(productRow?.title || rawExpress.title || link.title || 'Produit'),
    sameNameAsCampaign: Boolean(rawExpress.sameNameAsCampaign),
    description: String(productRow?.description || rawExpress.description || creative.bodyText || ''),
    currency: String(productRow?.currency || rawExpress.currency || link.currency || 'XOF').toUpperCase(),
    priceMinor: Number(productRow?.price_minor ?? rawExpress.priceMinor ?? 0),
    comparePriceMinor:
      productRow?.compare_price_minor != null
        ? Number(productRow.compare_price_minor)
        : rawExpress.comparePriceMinor ?? null,
    imageUrl: imgUrl,
    galleryUrls: gallery.slice(0, 6),
    variants,
    trackStock,
    stockQty: availableStock,
    lowStockThreshold: blob.lowStockThreshold ?? rawExpress.lowStockThreshold ?? 5,
    autoDisableStockOnZero: autoDisable,
    allowRestockAlert: blob.allowRestockAlert !== false && rawExpress.allowRestockAlert !== false,
    minQty: blob.minQty ?? rawExpress.minQty ?? 1,
    maxQty: blob.maxQty ?? rawExpress.maxQty ?? 10,
    bundleTiers: blob.bundleTiers || rawExpress.bundleTiers || [],
    deliveryMode: blob.deliveryMode || rawExpress.deliveryMode || 'both',
    deliveryFeeMinor: blob.deliveryFeeMinor ?? rawExpress.deliveryFeeMinor ?? 0,
    deliveryFreeThresholdMinor:
      blob.deliveryFreeThresholdMinor !== undefined
        ? blob.deliveryFreeThresholdMinor
        : rawExpress.deliveryFreeThresholdMinor ?? null,
    deliveryDelayLabel: blob.deliveryDelayLabel || rawExpress.deliveryDelayLabel || '',
    deliveryZonesText: blob.deliveryZonesText || rawExpress.deliveryZonesText || '',
    pickupAddressNote: blob.pickupAddressNote || rawExpress.pickupAddressNote || '',
    warrantyNote: blob.warrantyNote || rawExpress.warrantyNote || '',
    paymentMethods: blob.paymentMethods || rawExpress.paymentMethods || ['cod', 'mobile_money', 'card_online'],
    destinationChannel: blob.destinationChannel || rawExpress.destinationChannel || 'whatsapp',
    hasWhatsapp: waDigits.length >= 6,
    hasExternalUrl: Boolean(extUrl),
    externalBuyUrl: extUrl,
    requireAddressFields: blob.requireAddressFields ?? rawExpress.requireAddressFields ?? true,
    reservationMinutes: blob.reservationMinutes ?? rawExpress.reservationMinutes ?? 15,
    upsellItems: blob.upsellItems || rawExpress.upsellItems || [],
    countryCode: String(link.country_code || 'BJ'),
    fallbackDestinationUrl: sanitizeSafeHttpUrl(link.destination_url),
  };
}

export function createExpressHold(params: {
  trackingCode: string;
  sessionKey: string;
  selectedOptions?: Record<string, string>;
  qty: number;
}): { held: boolean; expiresAtMs: number | null; availableStock: number | null } {
  const db = getDb();
  const payload = getPublicExpressCheckoutByTrackingCode(params.trackingCode);
  if (!payload || !payload.productId || !payload.trackStock || payload.reservationMinutes <= 0) {
    return { held: false, expiresAtMs: null, availableStock: payload?.stockQty ?? null };
  }
  const prod = db
    .prepare('SELECT stock_qty, express_config_json, options_json FROM business_products WHERE id = ?')
    .get(payload.productId) as
    | { stock_qty: number | null; express_config_json: string; options_json: string }
    | undefined;
  if (!prod) return { held: false, expiresAtMs: null, availableStock: null };

  const blob = safeParseObj<ProductExpressBlob>(prod.express_config_json, {});
  const variants = sanitizeVariantGroups(safeParseArray(prod.options_json));
  const cleanSession = String(params.sessionKey || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  if (!cleanSession) return { held: false, expiresAtMs: null, availableStock: payload.stockQty };

  const holds = pruneActiveHolds(blob.activeHolds).filter((h) => h.sessionKey !== cleanSession);
  const reqQty = Math.max(1, Math.min(payload.maxQty, Math.round(Number(params.qty || 1))));
  const avail = computeAvailableStock({
    trackStock: true,
    stockQty: prod.stock_qty,
    variants,
    selectedOptions: params.selectedOptions,
    holds,
    excludeSessionKey: cleanSession,
  });

  if (avail != null && avail <= 0) {
    return { held: false, expiresAtMs: null, availableStock: 0 };
  }

  const expiresAtMs = Date.now() + payload.reservationMinutes * 60_000;
  holds.push({
    sessionKey: cleanSession,
    variantKey: variantSelectionKey(params.selectedOptions),
    qty: avail != null ? Math.min(reqQty, avail) : reqQty,
    expiresAtMs,
  });
  blob.activeHolds = holds.slice(-100);
  db.prepare('UPDATE business_products SET express_config_json = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(blob),
    nowIso(),
    payload.productId
  );

  return { held: true, expiresAtMs, availableStock: avail };
}

export function submitExpressOrder(params: {
  trackingCode: string;
  baseUrl: string;
  sessionKey?: string;
  quantity: number;
  selectedOptions?: Record<string, string>;
  upsellIds?: string[];
  fulfillmentMode: 'delivery' | 'pickup';
  paymentMethod: ExpressPaymentMethodCode;
  customerName?: string;
  customerPhone?: string;
  shippingCountry?: string;
  shippingCity?: string;
  shippingPostalCode?: string;
  shippingAddress?: string;
  note?: string;
  lang?: 'fr' | 'en';
}) {
  const db = getDb();
  const link = db
    .prepare(
      `SELECT tl.code, tl.campaign_id, tl.publisher_id, tl.destination_url,
              c.advertiser_user_id, c.status, c.title, c.currency, c.country_code, c.creative_json
       FROM tracking_links tl
       INNER JOIN campaigns c ON c.id = tl.campaign_id
       WHERE tl.code = ?`
    )
    .get(params.trackingCode) as Record<string, unknown> | undefined;
  if (!link) throw new Error('Lien d’annonce introuvable.');
  if (['draft', 'paused', 'stopped', 'cancelled', 'rejected', 'archived', 'completed'].includes(String(link.status || '').toLowerCase())) {
    throw new Error('Cette campagne n’est plus active pour les commandes express.');
  }

  const creative = safeParseObj<Record<string, unknown>>(link.creative_json, {});
  const rawExpress = creative.expressCheckout as ExpressCheckoutConfig | undefined;
  if (!rawExpress || !rawExpress.enabled) {
    throw new Error('La commande express n’est pas activée sur cette annonce.');
  }

  // Ensure product + storefront exist for real SQL persistence & ROAS
  let businessId = rawExpress.linkedBusinessId || '';
  let productId = rawExpress.linkedProductId || '';
  if (!businessId || !productId) {
    const synced = syncCampaignExpressProduct({
      campaignId: String(link.campaign_id),
      advertiserUserId: String(link.advertiser_user_id),
      express: rawExpress,
      brandName: String(creative.brandName || ''),
      fallbackTitle: String(link.title || ''),
      fallbackImageUrl: String(creative.mediaUrl || ''),
      currency: String(link.currency || 'XOF'),
      countryCode: String(link.country_code || 'BJ'),
    });
    businessId = synced.businessId;
    productId = synced.productId;
  }

  const prod = db
    .prepare(
      `SELECT p.*, b.whatsapp_phone, b.business_name
       FROM business_products p
       INNER JOIN businesses b ON b.id = p.business_id
       WHERE p.id = ?`
    )
    .get(productId) as Record<string, unknown> | undefined;
  if (!prod) throw new Error('Produit introuvable.');

  const blob = safeParseObj<ProductExpressBlob>(prod.express_config_json, {});
  const variants = sanitizeVariantGroups(safeParseArray(prod.options_json));
  const trackStock = Number(prod.track_stock || 0) === 1;
  const minQty = blob.minQty ?? 1;
  const maxQty = blob.maxQty ?? 10;
  const qty = Math.max(minQty, Math.min(maxQty, Math.round(Number(params.quantity || 1))));

  // Normalize selected options strictly against declared choices
  const cleanOptions: Record<string, string> = {};
  if (params.selectedOptions && typeof params.selectedOptions === 'object') {
    for (const g of variants) {
      const val = String(params.selectedOptions[g.groupLabel] || '').trim();
      const valid = g.choices.find((c) => c.label === val);
      if (valid) cleanOptions[g.groupLabel] = valid.label;
    }
  }

  // Verify live stock (excluding caller's own hold!)
  const holds = pruneActiveHolds(blob.activeHolds);
  if (trackStock) {
    const avail = computeAvailableStock({
      trackStock: true,
      stockQty: prod.stock_qty != null ? Number(prod.stock_qty) : null,
      variants,
      selectedOptions: cleanOptions,
      holds,
      excludeSessionKey: params.sessionKey,
    });
    if (avail != null && avail <= 0) {
      throw new Error('Ce produit est actuellement en rupture de stock. Inscrivez-vous à l’alerte réassort.');
    }
    if (avail != null && qty > avail) {
      throw new Error(`Stock disponible insuffisant (${avail} unité(s) restante(s)).`);
    }
  }

  // Server-authoritative pricing (never trusts client totals!)
  const unitPriceMinor = resolveExpressUnitPriceMinor(
    Number(prod.price_minor || 0),
    variants,
    cleanOptions
  );

  const selectedUpsells = (blob.upsellItems || []).filter((u) =>
    Array.isArray(params.upsellIds) && params.upsellIds.includes(u.id)
  );
  const upsellSubtotalMinor = selectedUpsells.reduce((s, u) => s + Math.max(0, Math.round(u.priceMinor || 0)), 0);

  const allowedDeliveryMode = blob.deliveryMode || 'both';
  const fulfillmentMode: 'delivery' | 'pickup' =
    allowedDeliveryMode === 'pickup'
      ? 'pickup'
      : allowedDeliveryMode === 'delivery'
      ? 'delivery'
      : params.fulfillmentMode === 'pickup'
      ? 'pickup'
      : 'delivery';

  const totals = computeExpressTotals({
    unitPriceMinor,
    quantity: qty,
    upsellSubtotalMinor,
    bundleTiers: blob.bundleTiers || [],
    fulfillmentMode,
    deliveryFeeMinor: blob.deliveryFeeMinor ?? 0,
    deliveryFreeThresholdMinor: blob.deliveryFreeThresholdMinor ?? null,
  });

  const allowedPay = new Set<ExpressPaymentMethodCode>(
    blob.paymentMethods && blob.paymentMethods.length > 0 ? blob.paymentMethods : ['cod', 'mobile_money', 'card_online']
  );
  const paymentMethod: ExpressPaymentMethodCode = allowedPay.has(params.paymentMethod)
    ? params.paymentMethod
    : [...allowedPay][0];

  const orderId = randomUUID();
  const verificationCode = generateVerificationCode();
  const receiptToken = randomBytes(12).toString('hex');
  const now = nowIso();
  const currency = String(prod.currency || 'XOF').toUpperCase();

  let affiliateRef: string | null = null;
  if (link.publisher_id) {
    const pub = db
      .prepare('SELECT user_id FROM publisher_profiles WHERE id = ?')
      .get(String(link.publisher_id)) as { user_id?: string } | undefined;
    if (pub?.user_id) {
      affiliateRef = `PUB-${pub.user_id.replace(/[^a-zA-Z0-9]/g, '').slice(0, 6).toUpperCase()}`;
    }
  }

  const cartItems = [
    {
      productId,
      title: String(prod.title || 'Produit'),
      quantity: qty,
      unitPriceMinor,
      lineSubtotalMinor: totals.baseSubtotalMinor,
      selectedOptions: cleanOptions,
      imageUrl: String(prod.image_url || ''),
    },
    ...selectedUpsells.map((u) => ({
      productId: u.productId || null,
      upsellId: u.id,
      title: u.title,
      quantity: 1,
      unitPriceMinor: u.priceMinor,
      lineSubtotalMinor: u.priceMinor,
      selectedOptions: {},
      imageUrl: u.imageUrl || '',
    })),
  ];

  const cleanMeta = {
    ...cleanOptions,
    source: 'express_ad_card',
    trackingCode: String(link.code),
    discountPercent: totals.discountPercent,
    discountAmountMinor: totals.discountAmountMinor,
    appliedBundleLabel: totals.appliedBundleLabel,
    deliveryFeeAppliedMinor: totals.deliveryFeeMinor,
    items: cartItems,
  };

  withTransaction((database) => {
    const freshProd = database
      .prepare('SELECT stock_qty, express_config_json, options_json FROM business_products WHERE id = ?')
      .get(productId) as
      | { stock_qty: number | null; express_config_json: string; options_json: string }
      | undefined;
    if (!freshProd) {
      throw new Error('Produit introuvable.');
    }
    const freshBlob = safeParseObj<ProductExpressBlob>(freshProd.express_config_json, blob);
    const freshVariants = sanitizeVariantGroups(safeParseArray(freshProd.options_json));
    const freshHolds = pruneActiveHolds(freshBlob.activeHolds);

    if (trackStock) {
      const freshAvail = computeAvailableStock({
        trackStock: true,
        stockQty: freshProd.stock_qty != null ? Number(freshProd.stock_qty) : null,
        variants: freshVariants,
        selectedOptions: cleanOptions,
        holds: freshHolds,
        excludeSessionKey: params.sessionKey,
      });
      if (freshAvail != null && freshAvail <= 0) {
        throw new Error('Ce produit est actuellement en rupture de stock. Inscrivez-vous à l’alerte réassort.');
      }
      if (freshAvail != null && qty > freshAvail) {
        throw new Error(`Stock disponible insuffisant (${freshAvail} unité(s) restante(s)).`);
      }
    }

    database.prepare(
      `INSERT INTO business_orders (
         id, business_id, product_id, verification_code, customer_name, customer_phone, note,
         quantity, declared_amount_minor, currency, source_campaign_id, source_channel, affiliate_ref,
         selected_options_json, fulfillment_mode, payment_method,
         shipping_country, shipping_city, shipping_postal_code, shipping_address,
         items_json, receipt_token, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'express_ad', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'whatsapp_initiated', ?, ?)`
    ).run(
      orderId,
      businessId,
      productId,
      verificationCode,
      String(params.customerName || '').trim().slice(0, 80),
      String(params.customerPhone || '').trim().slice(0, 40),
      String(params.note || '').trim().slice(0, 400),
      qty + selectedUpsells.length,
      totals.totalMinor,
      currency,
      String(link.campaign_id),
      affiliateRef,
      JSON.stringify(cleanMeta),
      fulfillmentMode,
      paymentMethod,
      String(params.shippingCountry || '').trim().slice(0, 60),
      String(params.shippingCity || '').trim().slice(0, 80),
      String(params.shippingPostalCode || '').trim().slice(0, 24),
      String(params.shippingAddress || '').trim().slice(0, 220),
      JSON.stringify(cartItems),
      receiptToken,
      now,
      now
    );

    if (params.sessionKey) {
      freshBlob.activeHolds = freshHolds.filter((h) => h.sessionKey !== params.sessionKey);
      database.prepare('UPDATE business_products SET express_config_json = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(freshBlob),
        now,
        productId
      );
    }
  });

  // Notify advertiser of new order request immediately
  try {
    sendNotification({
      userId: String(link.advertiser_user_id),
      title: `Nouvelle commande express [${verificationCode}]`,
      body: `${qty}× ${String(prod.title || 'Produit')} — ${formatExpressMoney(totals.totalMinor, currency)}. Confirmez la vente dans Vitrines & Local pour mettre à jour le stock et vos résultats.`,
      channel: 'in_app',
      dedupKey: `express_order_${verificationCode}`,
      linkView: 'local_commerce',
    });
  } catch {
    // Non-fatal
  }

  schedulePostgresTablesSync(['business_orders', 'business_products', 'notifications'], 400);

  const cleanBase = params.baseUrl.replace(/\/+$/, '');
  const receiptUrl = `${cleanBase}/c/${verificationCode}`;
  const isEn = params.lang === 'en';
  const payLabel = EXPRESS_PAYMENT_METHOD_LABELS[paymentMethod]?.[isEn ? 'en' : 'fr'] || paymentMethod;
  const optText = Object.entries(cleanOptions)
    .map(([k, v]) => `${k}: ${v}`)
    .join(', ');
  const upsellText = selectedUpsells.map((u) => `+ ${u.title} (${formatExpressMoney(u.priceMinor, currency)})`).join('\n');
  const addressParts = [
    params.shippingAddress?.trim(),
    params.shippingPostalCode?.trim(),
    params.shippingCity?.trim(),
    params.shippingCountry?.trim(),
  ].filter(Boolean);

  const waLines = [
    isEn ? `Hello, I'd like to order [${verificationCode}]:` : `Bonjour, je souhaite commander [${verificationCode}] :`,
    `• ${qty}× ${String(prod.title || 'Produit')}${optText ? ` (${optText})` : ''} — ${formatExpressMoney(totals.baseSubtotalMinor, currency)}`,
    ...(upsellText ? [upsellText] : []),
    ...(totals.discountAmountMinor > 0
      ? [`• ${isEn ? 'Bundle discount' : 'Remise lot'} (-${totals.discountPercent}%) : -${formatExpressMoney(totals.discountAmountMinor, currency)}`]
      : []),
    `• ${isEn ? 'Delivery' : 'Livraison'} : ${
      fulfillmentMode === 'pickup'
        ? isEn ? 'In-store pickup (free)' : 'Retrait en boutique (gratuit)'
        : totals.deliveryFeeMinor === 0
        ? isEn ? 'Free' : 'Gratuite'
        : formatExpressMoney(totals.deliveryFeeMinor, currency)
    }`,
    `• ${isEn ? 'Total' : 'Total verrouillé'} : ${formatExpressMoney(totals.totalMinor, currency)}`,
    `• ${isEn ? 'Payment' : 'Paiement'} : ${payLabel}`,
    ...(addressParts.length > 0 ? [`• ${isEn ? 'Address' : 'Livraison / Adresse'} : ${addressParts.join(', ')}`] : []),
    ...(params.customerName?.trim() ? [`• ${isEn ? 'Name' : 'Nom'} : ${params.customerName.trim()}`] : []),
    ...(params.note?.trim() ? [`• Note : ${params.note.trim()}`] : []),
    `• ${isEn ? 'Verified receipt' : 'Reçu vérifié'} : ${receiptUrl}`,
  ];

  const waDigits = normalizeWhatsappDigits(blob.whatsappOverride || prod.whatsapp_phone || '');
  const whatsappUrl =
    waDigits.length >= 6
      ? `https://wa.me/${waDigits}?text=${encodeURIComponent(waLines.join('\n'))}`
      : null;

  const rawExtUrl = sanitizeSafeHttpUrl(prod.external_buy_url || rawExpress.externalBuyUrl || '');
  let externalRedirectUrl: string | null = null;
  if (rawExtUrl) {
    try {
      const u = new URL(rawExtUrl);
      if (blob.passParamsToExternal !== false) {
        u.searchParams.set('wa_code', verificationCode);
        u.searchParams.set('qty', String(qty));
        u.searchParams.set('total', String(totals.totalMinor));
        u.searchParams.set('currency', currency);
        if (optText) u.searchParams.set('options', optText);
        if (affiliateRef) u.searchParams.set('ref', affiliateRef);
      }
      externalRedirectUrl = u.toString();
    } catch {
      externalRedirectUrl = rawExtUrl;
    }
  }

  return {
    orderId,
    verificationCode,
    receiptUrl,
    whatsappUrl,
    externalRedirectUrl,
    destinationChannel: blob.destinationChannel || rawExpress.destinationChannel || 'whatsapp',
    totals,
    currency,
    createdAt: now,
  };
}

/**
 * Called automatically when a merchant confirms a sale [WA-XXXX].
 * Atomically decrements stock. When stock hits 0:
 *  - NEVER pauses the campaign! (per advertiser preference)
 *  - Sends an in-app notification to replenish stock in config
 *  - Optionally auto-disables stock/quantity tracking if `auto_disable_stock_on_zero === 1`
 */
export function handleExpressStockDecrementOnOrderConfirmed(orderId: string): {
  decremented: boolean;
  remainingStock: number | null;
  stockDepleted: boolean;
  autoDisabled: boolean;
} {
  const db = getDb();
  const order = db
    .prepare(
      `SELECT o.id, o.business_id, o.product_id, o.quantity, o.selected_options_json, o.items_json,
              o.source_campaign_id, o.verification_code,
              p.owner_user_id, p.title, p.track_stock, p.stock_qty, p.auto_disable_stock_on_zero,
              p.options_json, p.express_config_json,
              c.organization_id
       FROM business_orders o
       INNER JOIN business_products p ON p.id = o.product_id
       LEFT JOIN campaigns c ON c.id = o.source_campaign_id
       WHERE o.id = ?`
    )
    .get(orderId) as Record<string, unknown> | undefined;

  if (!order || Number(order.track_stock || 0) !== 1) {
    return { decremented: false, remainingStock: null, stockDepleted: false, autoDisabled: false };
  }

  const productId = String(order.product_id);
  const items = safeParseArray<Record<string, unknown>>(order.items_json);
  const primaryItem = items.find((i) => String(i.productId || '') === productId);
  const qtyOrdered = Math.max(1, Math.round(Number(primaryItem?.quantity ?? order.quantity ?? 1)));
  const selectedOptions = safeParseObj<Record<string, string>>(
    order.selected_options_json,
    {}
  );

  const blob = safeParseObj<ProductExpressBlob>(order.express_config_json, {});
  const variants = sanitizeVariantGroups(safeParseArray(order.options_json));
  let globalStock = order.stock_qty != null ? Math.max(0, Math.round(Number(order.stock_qty))) : null;
  let variantDepleted = false;

  // Decrement per-variant stock if configured
  for (const g of variants) {
    const chosen = selectedOptions[g.groupLabel];
    const idx = g.choices.findIndex((c) => c.label === chosen);
    if (idx >= 0 && g.choices[idx].stockQty != null) {
      const nextVarStock = Math.max(0, Math.round(Number(g.choices[idx].stockQty)) - qtyOrdered);
      g.choices[idx].stockQty = nextVarStock;
      if (nextVarStock === 0) variantDepleted = true;
    }
  }

  if (globalStock != null) {
    globalStock = Math.max(0, globalStock - qtyOrdered);
  }

  const stockDepleted = globalStock === 0 || variantDepleted;
  const autoDisableFlag = Number(order.auto_disable_stock_on_zero || 0) === 1;
  const shouldAutoDisable = globalStock === 0 && autoDisableFlag;
  const now = nowIso();

  if (stockDepleted && !blob.stockAlertSentAt) {
    blob.stockAlertSentAt = now;
    try {
      const ownerUserId = String(order.owner_user_id);
      const alertTitle = `Stock épuisé — ${String(order.title || 'Produit Express')}`;
      const alertBody = shouldAutoDisable
        ? `Le stock a atteint 0 suite à la commande [${String(order.verification_code)}]. Conformément à votre réglage, le compteur quantité/stock a été désactivé automatiquement (la campagne reste active).`
        : `Le stock a atteint 0 suite à la commande [${String(order.verification_code)}]. Votre campagne reste active : pensez à renouveler le stock dans vos configurations produit ou à désactiver le bouton quantité/stock.`;
      const recipients = new Set<string>([ownerUserId]);
      if (order.organization_id) {
        const members = db
          .prepare(
            `SELECT user_id FROM organization_members
             WHERE organization_id = ? AND status = 'active' AND user_id != ?
             LIMIT 5`
          )
          .all(String(order.organization_id), ownerUserId) as Array<{ user_id: string }>;
        for (const m of members) {
          if (m.user_id) recipients.add(String(m.user_id));
        }
      }
      for (const uid of recipients) {
        sendNotification({
          userId: uid,
          title: alertTitle,
          body: alertBody,
          channel: 'in_app',
          dedupKey: `stock_zero_${productId}_${uid}_${now.slice(0, 13)}`,
          linkView: 'local_commerce',
        });
      }
    } catch {
      // Non-fatal
    }
  }

  withTransaction((database) => {
    database
      .prepare(
        `UPDATE business_products
         SET stock_qty = ?,
             track_stock = ?,
             options_json = ?,
             express_config_json = ?,
             updated_at = ?
         WHERE id = ?`
      )
      .run(
        globalStock,
        shouldAutoDisable ? 0 : 1,
        JSON.stringify(variants),
        JSON.stringify(blob),
        now,
        productId
      );
  });

  schedulePostgresTablesSync(['business_products', 'notifications'], 400);
  return { decremented: true, remainingStock: globalStock, stockDepleted, autoDisabled: shouldAutoDisable };
}

export function submitExpressRestockAlert(params: {
  trackingCode: string;
  contact: string;
  channel?: 'whatsapp' | 'email';
  variantLabel?: string;
}): { subscribed: boolean; waitlistCount: number } {
  const db = getDb();
  const payload = getPublicExpressCheckoutByTrackingCode(params.trackingCode);
  if (!payload || !payload.productId) {
    throw new Error('Produit introuvable.');
  }
  const cleanContact = String(params.contact || '').trim().slice(0, 100);
  if (cleanContact.length < 5) {
    throw new Error('Veuillez saisir un numéro WhatsApp ou une adresse email valide.');
  }

  const prod = db
    .prepare('SELECT owner_user_id, title, express_config_json FROM business_products WHERE id = ?')
    .get(payload.productId) as
    | { owner_user_id: string; title: string; express_config_json: string }
    | undefined;
  if (!prod) throw new Error('Produit introuvable.');

  const blob = safeParseObj<ProductExpressBlob>(prod.express_config_json, {});
  const list = Array.isArray(blob.restockWaitlist) ? blob.restockWaitlist : [];
  const exists = list.some((x) => x.contact.toLowerCase() === cleanContact.toLowerCase());
  if (!exists) {
    list.push({
      contact: cleanContact,
      channel: params.channel === 'email' || cleanContact.includes('@') ? 'email' : 'whatsapp',
      variantLabel: String(params.variantLabel || '').trim().slice(0, 60),
      createdAt: nowIso(),
    });
    // Hard cap at 100 entries to stay ultra-lightweight on Supabase disk
    blob.restockWaitlist = list.slice(-100);
    db.prepare('UPDATE business_products SET express_config_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(blob),
      nowIso(),
      payload.productId
    );
    schedulePostgresTablesSync(['business_products'], 600);

    try {
      sendNotification({
        userId: String(prod.owner_user_id),
        title: `Demande de réassort — ${String(prod.title || 'Produit')}`,
        body: `Un client souhaite être alerté dès le retour en stock (${blob.restockWaitlist.length} personne(s) en attente).`,
        channel: 'in_app',
        dedupKey: `restock_wait_${payload.productId}_${new Date().toISOString().slice(0, 10)}`,
        linkView: 'local_commerce',
      });
    } catch {
      // Non-fatal
    }
  }
  return { subscribed: true, waitlistCount: blob.restockWaitlist?.length ?? list.length };
}

export function reportExpressCheckoutIssue(params: {
  trackingCode: string;
  reason: string;
  details?: string;
  reporterContact?: string;
}): { reported: boolean } {
  const db = getDb();
  const payload = getPublicExpressCheckoutByTrackingCode(params.trackingCode);
  const reason = String(params.reason || 'Signalement acheteur').trim().slice(0, 120);
  const details = String(params.details || '').trim().slice(0, 500);
  const id = randomUUID();
  const now = nowIso();

  try {
    db.prepare(
      `INSERT INTO fraud_alerts (id, campaign_id, severity, alert_type, description, status, created_at)
       VALUES (?, ?, 'medium', 'express_checkout_report', ?, 'open', ?)`
    ).run(
      id,
      payload?.campaignId || null,
      `[${params.trackingCode}] ${reason}${details ? ` — ${details}` : ''}${params.reporterContact ? ` (Contact: ${params.reporterContact.slice(0, 80)})` : ''}`,
      now
    );
    schedulePostgresTablesSync(['fraud_alerts'], 600);
  } catch {
    // Fallback notification to super admins if fraud_alerts schema differs
    const admin = db.prepare("SELECT id FROM users WHERE role = 'super_admin' LIMIT 1").get() as { id: string } | undefined;
    if (admin?.id) {
      sendNotification({
        userId: admin.id,
        title: `Signalement Carte d’Achat [${params.trackingCode}]`,
        body: `${reason}${details ? ` — ${details}` : ''}`,
        channel: 'in_app',
        dedupKey: `report_${params.trackingCode}_${now.slice(0, 13)}`,
      });
    }
  }

  return { reported: true };
}

export interface PublicOrderReceipt {
  verificationCode: string;
  status: string;
  createdAt: string;
  verifiedAt: string | null;
  businessName: string;
  sellerVerified: boolean;
  currency: string;
  totalMinor: number;
  fulfillmentMode: string;
  paymentMethodLabel: string;
  shippingSummary: string;
  customerNameMasked: string;
  customerContactMasked: string;
  items: Array<{
    title: string;
    quantity: number;
    unitPriceMinor: number;
    lineSubtotalMinor: number;
    selectedOptions: Record<string, string>;
    imageUrl: string;
  }>;
  discountPercent: number;
  discountAmountMinor: number;
  deliveryFeeMinor: number;
  warrantyNote: string;
  deliveryDelayLabel: string;
  trackingCode: string | null;
}

export function getPublicReceiptByCode(verificationCode: string): PublicOrderReceipt | null {
  const db = getDb();
  const cleanCode = String(verificationCode || '').trim().toUpperCase();
  if (!/^WA-[A-Z0-9]{4,10}$/.test(cleanCode)) return null;

  const row = db
    .prepare(
      `SELECT o.*, b.business_name, u.phone_verified, u.email_verified, u.kyc_status,
              p.express_config_json, p.delivery_note
       FROM business_orders o
       INNER JOIN businesses b ON b.id = o.business_id
       INNER JOIN users u ON u.id = b.owner_user_id
       LEFT JOIN business_products p ON p.id = o.product_id
       WHERE o.verification_code = ?`
    )
    .get(cleanCode) as Record<string, unknown> | undefined;
  if (!row) return null;

  const meta = safeParseObj<Record<string, unknown>>(row.selected_options_json, {});
  const prodBlob = safeParseObj<ProductExpressBlob>(row.express_config_json, {});
  const rawItems = safeParseArray<Record<string, unknown>>(row.items_json);
  const items = rawItems.length > 0
    ? rawItems.map((it) => ({
        title: String(it.title || 'Produit'),
        quantity: Number(it.quantity || 1),
        unitPriceMinor: Number(it.unitPriceMinor || 0),
        lineSubtotalMinor: Number(it.lineSubtotalMinor || 0),
        selectedOptions: (it.selectedOptions && typeof it.selectedOptions === 'object'
          ? (it.selectedOptions as Record<string, string>)
          : {}),
        imageUrl: sanitizeSafeHttpUrl(it.imageUrl),
      }))
    : [];

  const payCode = String(row.payment_method || 'cod') as ExpressPaymentMethodCode;
  const paymentMethodLabel =
    EXPRESS_PAYMENT_METHOD_LABELS[payCode]?.fr || String(row.payment_method || 'À la livraison');

  const shipParts = [
    String(row.shipping_address || '').trim(),
    String(row.shipping_postal_code || '').trim(),
    String(row.shipping_city || '').trim(),
    String(row.shipping_country || '').trim(),
  ].filter(Boolean);

  return {
    verificationCode: String(row.verification_code),
    status: String(row.status || 'whatsapp_initiated'),
    createdAt: String(row.created_at),
    verifiedAt: row.verified_by_owner_at ? String(row.verified_by_owner_at) : null,
    businessName: String(row.business_name || 'Boutique'),
    sellerVerified:
      Number(row.phone_verified || 0) === 1 ||
      Number(row.email_verified || 0) === 1 ||
      String(row.kyc_status || '') === 'verified',
    currency: String(row.currency || 'XOF'),
    totalMinor: Number(row.declared_amount_minor || 0),
    fulfillmentMode: String(row.fulfillment_mode || 'delivery'),
    paymentMethodLabel,
    shippingSummary: shipParts.join(', '),
    customerNameMasked: String(row.customer_name || '').trim()
      ? `${String(row.customer_name).trim().split(' ')[0]}***`
      : '',
    customerContactMasked: maskContactForReceipt(String(row.customer_phone || '')),
    items,
    discountPercent: Number(meta.discountPercent || 0),
    discountAmountMinor: Number(meta.discountAmountMinor || 0),
    deliveryFeeMinor: Number(meta.deliveryFeeAppliedMinor || 0),
    warrantyNote: prodBlob.warrantyNote || '',
    deliveryDelayLabel: prodBlob.deliveryDelayLabel || String(row.delivery_note || ''),
    trackingCode: typeof meta.trackingCode === 'string' ? meta.trackingCode : null,
  };
}

/**
 * Ultra-fast, mobile-first, zero-framework Instant Checkout Card rendered at /t/:code.
 * Strictly XSS-safe: uses textContent/createElement for all dynamic updates.
 */
export function buildExpressCheckoutPageHtml(data: PublicExpressCheckoutPayload, baseUrl: string): string {
  const safeBase = baseUrl.replace(/\/+$/, '');
  const titleEsc = escapeHtml(data.title);
  const brandEsc = escapeHtml(data.brandName);
  const descEsc = escapeHtml(data.description);
  const priceLabel = formatExpressMoney(data.priceMinor, data.currency);
  const ogImg = data.imageUrl ? escapeHtml(data.imageUrl) : '';
  const initJson = safeInlineJson({
    ...data,
    baseUrl: safeBase,
    paymentLabels: EXPRESS_PAYMENT_METHOD_LABELS,
  });

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=5" />
  <title>${titleEsc} — ${brandEsc}</title>
  <meta property="og:title" content="${titleEsc} · ${escapeHtml(priceLabel)}" />
  <meta property="og:description" content="${descEsc.slice(0, 180)}" />
  ${ogImg ? `<meta property="og:image" content="${ogImg}" />` : ''}
  <meta property="og:type" content="product" />
  <style>
    :root{--bg:#f8fafc;--card:#ffffff;--ink:#0f172a;--muted:#64748b;--line:#e2e8f0;--brand:#059669;--brand-d:#047857;--amber:#d97706;--rose:#e11d48}
    *{box-sizing:border-box}
    body{margin:0;background:var(--bg);color:var(--ink);font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.45;-webkit-font-smoothing:antialiased}
    .wrap{max-width:560px;margin:0 auto;padding:12px 12px 110px}
    .top{display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:10px}
    .brand{display:flex;align-items:center;gap:8px;font-weight:800;font-size:13px}
    .badge{display:inline-flex;align-items:center;gap:4px;font-size:11px;font-weight:700;padding:3px 8px;border-radius:999px;background:#ecfdf5;color:#065f46;border:1px solid #a7f3d0}
    .badge-warn{background:#fffbeb;color:#92400e;border-color:#fde68a}
    .badge-out{background:#fff1f2;color:#9f1239;border-color:#fecdd3}
    .langbtn{border:1px solid var(--line);background:#fff;border-radius:10px;padding:4px 10px;font-size:11px;font-weight:700;cursor:pointer}
    .card{background:var(--card);border:1px solid var(--line);border-radius:20px;overflow:hidden;box-shadow:0 8px 24px -16px rgba(15,23,42,.2)}
    .hero{position:relative;background:#0f172a;aspect-ratio:4/3;display:flex;align-items:center;justify-content:center;overflow:hidden}
    .hero img{width:100%;height:100%;object-fit:cover;display:block}
    .thumbs{display:flex;gap:8px;padding:10px 14px 0;overflow-x:auto}
    .thumbs img{width:54px;height:54px;object-fit:cover;border-radius:10px;border:2px solid transparent;cursor:pointer;flex-shrink:0}
    .thumbs img.active{border-color:var(--brand)}
    .body{padding:16px}
    h1{margin:0 0 6px;font-size:20px;line-height:1.25;font-weight:800}
    .price-row{display:flex;align-items:baseline;gap:10px;flex-wrap:wrap;margin-bottom:8px}
    .price{font-size:24px;font-weight:900;color:var(--brand)}
    .old{font-size:14px;color:var(--muted);text-decoration:line-through}
    .desc{font-size:13.5px;color:#334155;margin:8px 0 12px;white-space:pre-line}
    .pills{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
    .pill{font-size:11px;font-weight:700;background:#f1f5f9;color:#334155;border:1px solid var(--line);border-radius:999px;padding:4px 9px}
    .sec{border-top:1px solid var(--line);padding-top:12px;margin-top:12px}
    .lbl{font-size:12px;font-weight:800;margin-bottom:6px;display:flex;justify-content:space-between;align-items:center}
    .chips{display:flex;flex-wrap:wrap;gap:8px}
    .chip{border:1.5px solid var(--line);background:#fff;border-radius:12px;padding:8px 12px;font-size:12.5px;font-weight:700;cursor:pointer;transition:.12s}
    .chip.active{border-color:var(--brand);background:#ecfdf5;color:#065f46}
    .chip:disabled{opacity:.4;text-decoration:line-through;cursor:not-allowed}
    .qty-row{display:flex;align-items:center;justify-content:space-between;gap:12px}
    .qty{display:inline-flex;align-items:center;border:1.5px solid var(--line);border-radius:14px;overflow:hidden;background:#fff}
    .qty button{width:40px;height:40px;border:0;background:#f8fafc;font-size:20px;font-weight:800;cursor:pointer;color:var(--ink)}
    .qty span{min-width:44px;text-align:center;font-weight:900;font-size:16px}
    .promo-bar{margin-top:8px;padding:9px 12px;border-radius:12px;background:#ecfdf5;border:1px solid #a7f3d0;color:#065f46;font-size:12px;font-weight:700}
    .timer{margin-top:8px;padding:8px 12px;border-radius:12px;background:#fffbeb;border:1px solid #fde68a;color:#92400e;font-size:12px;font-weight:700;display:none}
    .grid2{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    .inpt{width:100%;border:1px solid #cbd5e1;border-radius:12px;padding:10px 12px;font-size:13.5px;background:#fff;font-family:inherit}
    .inpt:focus{outline:none;border-color:var(--brand);box-shadow:0 0 0 3px rgba(5,150,105,.12)}
    .upsell{display:flex;align-items:center;justify-content:space-between;gap:10px;border:1px solid var(--line);border-radius:12px;padding:8px 10px;margin-top:6px;cursor:pointer}
    .upsell.active{border-color:var(--brand);background:#ecfdf5}
    .upsell img{width:40px;height:40px;object-fit:cover;border-radius:8px;flex-shrink:0}
    .totals{background:#f8fafc;border:1px solid var(--line);border-radius:14px;padding:12px;margin-top:12px;font-size:13px}
    .trow{display:flex;justify-content:space-between;margin:4px 0}
    .trow.grand{font-size:16px;font-weight:900;color:var(--brand);border-top:1px dashed #cbd5e1;padding-top:8px;margin-top:8px}
    .btn-primary{width:100%;border:0;background:var(--brand);color:#fff;font-weight:800;font-size:15px;padding:14px 16px;border-radius:14px;cursor:pointer;margin-top:10px;box-shadow:0 8px 18px -10px rgba(5,150,105,.65)}
    .btn-primary:hover{background:var(--brand-d)}
    .btn-primary:disabled{opacity:.55;cursor:not-allowed}
    .btn-sec{width:100%;border:1.5px solid var(--line);background:#fff;color:var(--ink);font-weight:700;font-size:13px;padding:11px 14px;border-radius:12px;cursor:pointer;margin-top:8px}
    .sticky{position:fixed;bottom:0;left:0;right:0;background:rgba(255,255,255,.96);backdrop-filter:blur(8px);border-top:1px solid var(--line);padding:10px 12px;display:flex;justify-content:center;z-index:20}
    .sticky-inner{width:100%;max-width:560px;display:flex;align-items:center;gap:10px}
    .sticky-tot{min-width:0;flex:1}
    .sticky-tot small{display:block;font-size:10.5px;color:var(--muted);font-weight:700}
    .sticky-tot strong{font-size:16px;color:var(--brand)}
    .sticky .btn-primary{width:auto;margin:0;padding:12px 18px;font-size:13.5px;white-space:nowrap}
    .trust{margin-top:12px;background:#fff;border:1px solid var(--line);border-radius:16px;padding:12px 14px;font-size:12px;color:#334155}
    .trust-grid{display:flex;flex-wrap:wrap;gap:8px 14px;margin-bottom:8px}
    .report-link{font-size:11px;color:var(--muted);background:none;border:0;text-decoration:underline;cursor:pointer;padding:0}
    .modal-bg{position:fixed;inset:0;background:rgba(15,23,42,.55);display:none;align-items:center;justify-content:center;padding:16px;z-index:50}
    .modal{background:#fff;border-radius:20px;max-width:420px;width:100%;padding:18px;box-shadow:0 24px 60px rgba(0,0,0,.35)}
    .ok-box{background:#ecfdf5;border:1px solid #6ee7b7;border-radius:16px;padding:16px;margin-top:12px;display:none}
    .err{color:var(--rose);font-size:12.5px;font-weight:700;margin-top:8px}
    @media(max-width:420px){.grid2{grid-template-columns:1fr}}
  </style>
</head>
<body>
  <div class="wrap">
    <div class="top">
      <div class="brand">
        <span id="brand-name">${brandEsc}</span>
        ${data.sellerVerified ? `<span class="badge" id="seller-badge">✓ Vendeur vérifié</span>` : ''}
      </div>
      <button type="button" class="langbtn" id="lang-toggle">EN</button>
    </div>

    <div class="card">
      <div class="hero" id="hero-wrap">
        ${data.imageUrl ? `<img id="hero-img" src="${ogImg}" alt="${titleEsc}" />` : `<div style="color:#94a3b8;font-size:13px;font-weight:700">${titleEsc}</div>`}
      </div>
      <div class="thumbs" id="thumbs"></div>

      <div class="body">
        ${
          !data.sameNameAsCampaign &&
          data.campaignTitle &&
          data.campaignTitle.trim().toLowerCase() !== data.title.trim().toLowerCase() &&
          data.campaignTitle.trim().toLowerCase() !== 'offre'
            ? `<div style="font-size:11.5px;font-weight:700;color:var(--muted);margin-bottom:3px;letter-spacing:.01em">${escapeHtml(data.campaignTitle.trim())}</div>`
            : ''
        }
        <h1 id="prod-title">${titleEsc}</h1>
        <div class="price-row">
          <span class="price" id="live-price">${escapeHtml(priceLabel)}</span>
          ${data.comparePriceMinor && data.comparePriceMinor > data.priceMinor ? `<span class="old">${escapeHtml(formatExpressMoney(data.comparePriceMinor, data.currency))}</span>` : ''}
          <span id="stock-badge"></span>
        </div>

        <div class="pills" id="reassurance-pills"></div>
        ${data.description ? `<div class="desc">${descEsc}</div>` : ''}

        <div id="variants-container"></div>

        <div class="sec" id="qty-section">
          <div class="lbl"><span id="lbl-qty">Quantité</span><span id="bundle-hint" style="color:var(--brand)"></span></div>
          <div class="qty-row">
            <div class="qty">
              <button type="button" id="btn-dec" aria-label="-">−</button>
              <span id="qty-val">1</span>
              <button type="button" id="btn-inc" aria-label="+">+</button>
            </div>
            <div id="today-proof" style="font-size:11.5px;color:#065f46;font-weight:700"></div>
          </div>
          <div class="promo-bar" id="bundle-bar" style="display:none"></div>
          <div class="timer" id="hold-timer"></div>
        </div>

        <div class="sec" id="upsells-section" style="display:none">
          <div class="lbl" id="lbl-upsell">Souvent ajouté avec</div>
          <div id="upsells-list"></div>
        </div>

        <div class="sec" id="restock-section" style="display:none">
          <div class="badge badge-out" style="margin-bottom:8px" id="out-label">Rupture temporaire</div>
          <div style="font-size:13px;color:#334155;margin-bottom:8px" id="restock-desc">Laissez votre WhatsApp ou email pour être prévenu(e) en priorité dès le réassort.</div>
          <div style="display:flex;gap:8px">
            <input class="inpt" id="restock-contact" placeholder="Ex: +229 01... ou email@exemple.com" />
            <button type="button" class="btn-primary" style="width:auto;margin:0;padding:10px 14px;white-space:nowrap" id="btn-restock">M’alerter</button>
          </div>
          <div id="restock-msg" style="font-size:12px;margin-top:6px;font-weight:700"></div>
        </div>

        <form id="order-form">
          <div class="sec" id="fulfill-section">
            <div class="lbl" id="lbl-fulfill">Mode de réception</div>
            <div class="chips" id="fulfill-chips"></div>
          </div>

          <div class="sec" id="pay-section">
            <div class="lbl" id="lbl-pay">Mode de paiement préféré</div>
            <div class="chips" id="pay-chips"></div>
          </div>

          <div class="sec" id="address-section">
            <div class="lbl" id="lbl-addr">Coordonnées &amp; livraison</div>
            <div class="grid2" style="margin-bottom:8px">
              <input class="inpt" id="inp-name" placeholder="Votre nom (optionnel)" maxlength="80" />
              <input class="inpt" id="inp-phone" placeholder="Téléphone / WhatsApp" maxlength="40" />
            </div>
            <div class="grid2" style="margin-bottom:8px" id="ship-geo-row">
              <input class="inpt" id="inp-country" placeholder="Pays" maxlength="60" />
              <input class="inpt" id="inp-city" placeholder="Ville" maxlength="80" />
            </div>
            <div class="grid2" style="margin-bottom:8px" id="ship-addr-row">
              <input class="inpt" id="inp-postal" placeholder="Code postal (optionnel)" maxlength="24" />
              <input class="inpt" id="inp-address" placeholder="Adresse, quartier ou repère" maxlength="220" />
            </div>
            <input class="inpt" id="inp-note" placeholder="Précision pour le vendeur / livreur (optionnel)" maxlength="400" />
          </div>

          <div class="totals" id="totals-box"></div>
          <div class="err" id="form-err"></div>
          <button type="submit" class="btn-primary" id="btn-order">Commander maintenant</button>
          <a class="btn-sec" id="btn-ext" target="_blank" rel="noopener noreferrer" style="display:none;text-align:center;text-decoration:none">Voir la page officielle / payer en ligne</a>
        </form>

        <div class="ok-box" id="ok-box">
          <div style="font-size:15px;font-weight:900;color:#065f46;margin-bottom:4px" id="ok-title">Commande enregistrée !</div>
          <div style="font-size:12.5px;color:#065f46;margin-bottom:10px" id="ok-code"></div>
          <a id="ok-wa" class="btn-primary" style="display:none;text-align:center;text-decoration:none" target="_blank" rel="noopener">Envoyer sur WhatsApp</a>
          <a id="ok-ext" class="btn-sec" style="display:none;text-align:center;text-decoration:none" target="_blank" rel="noopener">Ouvrir la page de paiement</a>
          <a id="ok-receipt" class="btn-sec" style="display:block;text-align:center;text-decoration:none" target="_blank" rel="noopener">Voir mon reçu vérifié</a>
        </div>
      </div>
    </div>

    <div class="trust">
      <div class="trust-grid" id="trust-grid"></div>
      <button type="button" class="report-link" id="open-report">Signaler un problème sur cette annonce</button>
    </div>
  </div>

  <div class="sticky" id="sticky-bar">
    <div class="sticky-inner">
      <div class="sticky-tot">
        <small id="sticky-sub">Total estimé</small>
        <strong id="sticky-total">${escapeHtml(priceLabel)}</strong>
      </div>
      <button type="button" class="btn-primary" id="sticky-cta">Commander</button>
    </div>
  </div>

  <div class="modal-bg" id="report-modal">
    <div class="modal">
      <div style="font-weight:800;font-size:15px;margin-bottom:10px">Signaler un problème</div>
      <select class="inpt" id="rep-reason" style="margin-bottom:8px">
        <option value="Prix différent de l’annonce">Prix différent de l’annonce</option>
        <option value="Produit indisponible / non livré">Produit indisponible / non livré</option>
        <option value="Annonce trompeuse ou suspecte">Annonce trompeuse ou suspecte</option>
        <option value="Autre problème">Autre problème</option>
      </select>
      <input class="inpt" id="rep-contact" placeholder="Votre contact (optionnel)" style="margin-bottom:8px" />
      <textarea class="inpt" id="rep-details" rows="3" placeholder="Expliquez brièvement..." style="margin-bottom:8px"></textarea>
      <div id="rep-msg" style="font-size:12px;font-weight:700;margin-bottom:6px"></div>
      <div style="display:flex;gap:8px;justify-content:flex-end">
        <button type="button" class="btn-sec" style="width:auto;margin:0" id="rep-close">Fermer</button>
        <button type="button" class="btn-primary" style="width:auto;margin:0" id="rep-send">Envoyer</button>
      </div>
    </div>
  </div>

  <script>
  (function(){
    var D=${initJson};
    var lang='fr';
    var qty=Math.max(1,D.minQty||1);
    var selectedOpts={};
    var selectedUpsells={};
    var fulfillment=(D.deliveryMode==='pickup')?'pickup':'delivery';
    var payMethod=(D.paymentMethods&&D.paymentMethods[0])||'cod';
    var holdExpiresMs=0;
    var holdTimerId=null;
    var sessionKey=(function(){
      try{
        var k=localStorage.getItem('wa_exp_sk');
        if(!k){k='sk_'+Math.random().toString(36).slice(2,10)+Date.now().toString(36);localStorage.setItem('wa_exp_sk',k);}
        return k;
      }catch(e){return 'sk_'+Math.random().toString(36).slice(2,10);}
    })();

    (D.variants||[]).forEach(function(g){if(g.choices&&g.choices[0])selectedOpts[g.groupLabel]=g.choices[0].label;});

    // Record ad click once safely in background
    try{
      fetch('/t/'+encodeURIComponent(D.trackingCode)+'/go',{
        method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',
        body:JSON.stringify({lid:sessionKey,tz:(Intl&&Intl.DateTimeFormat)?Intl.DateTimeFormat().resolvedOptions().timeZone:'',lang:navigator.language||''})
      }).catch(function(){});
    }catch(e){}

    function fmt(n){return Math.round(Number(n||0)).toLocaleString('fr-FR')+' '+D.currency;}
    function currentUnitPrice(){
      var p=Number(D.priceMinor||0);
      (D.variants||[]).forEach(function(g){
        var ch=(g.choices||[]).find(function(c){return c.label===selectedOpts[g.groupLabel];});
        if(ch&&ch.priceMinor!=null)p=Number(ch.priceMinor);
      });
      return p;
    }
    function currentStock(){
      if(!D.trackStock)return null;
      var s=D.stockQty;
      (D.variants||[]).forEach(function(g){
        var ch=(g.choices||[]).find(function(c){return c.label===selectedOpts[g.groupLabel];});
        if(ch&&ch.stockQty!=null)s=Number(ch.stockQty);
      });
      return s;
    }
    function calcTotals(){
      var unit=currentUnitPrice();
      var baseSub=unit*qty;
      var upsellSub=0;
      (D.upsellItems||[]).forEach(function(u){if(selectedUpsells[u.id])upsellSub+=Number(u.priceMinor||0);});
      var tiers=(D.bundleTiers||[]).slice().sort(function(a,b){return a.minQty-b.minQty;});
      var applied=null,next=null;
      tiers.forEach(function(t){if(qty>=t.minQty)applied=t;else if(!next)next=t;});
      var discPct=applied?Number(applied.discountPercent||0):0;
      var discAmt=Math.round((baseSub*discPct)/100);
      var netSub=Math.max(0,baseSub-discAmt)+upsellSub;
      var deliv=Number(D.deliveryFeeMinor||0);
      var delivReason=null;
      if(fulfillment==='pickup'){deliv=0;delivReason='pickup';}
      else if(applied&&applied.freeDelivery){deliv=0;delivReason='bundle';}
      else if(D.deliveryFreeThresholdMinor&&netSub>=Number(D.deliveryFreeThresholdMinor)){deliv=0;delivReason='threshold';}
      else if(deliv===0){delivReason='included';}
      return {unit:unit,baseSub:baseSub,upsellSub:upsellSub,discPct:discPct,discAmt:discAmt,applied:applied,next:next,deliv:deliv,delivReason:delivReason,total:Math.max(0,netSub+deliv)};
    }
    function triggerHold(){
      if(!D.trackStock||!D.reservationMinutes||D.reservationMinutes<=0)return;
      var st=currentStock();if(st!=null&&st<=0)return;
      fetch('/api/v1/local-commerce/express/tracking/'+encodeURIComponent(D.trackingCode)+'/hold',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({sessionKey:sessionKey,qty:qty,selectedOptions:selectedOpts})
      }).then(function(r){return r.json();}).then(function(res){
        if(res&&res.held&&res.expiresAtMs){holdExpiresMs=res.expiresAtMs;startHoldTimer();}
      }).catch(function(){});
    }
    function startHoldTimer(){
      if(holdTimerId)clearInterval(holdTimerId);
      var el=document.getElementById('hold-timer');
      function tick(){
        var left=Math.max(0,holdExpiresMs-Date.now());
        if(left<=0){el.style.display='none';clearInterval(holdTimerId);return;}
        var m=Math.floor(left/60000),s=Math.floor((left%60000)/1000);
        el.style.display='block';
        el.textContent=(lang==='en'?'Price & unit reserved for ':'Prix promo & stock réservés pour ')+m+':'+(s<10?'0':'')+s;
      }
      tick();holdTimerId=setInterval(tick,1000);
    }
    function renderThumbs(){
      var wrap=document.getElementById('thumbs');wrap.textContent='';
      if(!D.galleryUrls||D.galleryUrls.length<=1)return;
      D.galleryUrls.forEach(function(u,idx){
        var im=document.createElement('img');im.src=u;if(idx===0)im.className='active';
        im.onclick=function(){
          var h=document.getElementById('hero-img');if(h)h.src=u;
          wrap.querySelectorAll('img').forEach(function(x){x.classList.remove('active');});
          im.classList.add('active');
        };
        wrap.appendChild(im);
      });
    }
    function renderPills(){
      var p=document.getElementById('reassurance-pills');p.textContent='';
      var items=[];
      if(D.deliveryFeeMinor===0)items.push(lang==='en'?'Free delivery':'Livraison gratuite');
      else if(D.deliveryFreeThresholdMinor)items.push((lang==='en'?'Free from ':'Offerte dès ')+fmt(D.deliveryFreeThresholdMinor));
      if(D.deliveryDelayLabel)items.push(D.deliveryDelayLabel);
      if(D.deliveryMode==='pickup'||D.deliveryMode==='both')items.push(lang==='en'?'In-store pickup':'Retrait possible');
      if(D.paymentMethods&&D.paymentMethods.indexOf('cod')>=0)items.push(lang==='en'?'Cash on delivery':'Paiement à la livraison');
      if(D.warrantyNote)items.push(D.warrantyNote);
      items.forEach(function(txt){var sp=document.createElement('span');sp.className='pill';sp.textContent=txt;p.appendChild(sp);});
    }
    function renderVariants(){
      var wrap=document.getElementById('variants-container');wrap.textContent='';
      (D.variants||[]).forEach(function(g){
        var sec=document.createElement('div');sec.className='sec';
        var lbl=document.createElement('div');lbl.className='lbl';lbl.textContent=g.groupLabel;
        var chips=document.createElement('div');chips.className='chips';
        (g.choices||[]).forEach(function(c){
          var b=document.createElement('button');b.type='button';b.className='chip'+(selectedOpts[g.groupLabel]===c.label?' active':'');
          b.textContent=c.label+(c.priceMinor!=null?' · '+fmt(c.priceMinor):'');
          if(D.trackStock&&c.stockQty!=null&&c.stockQty<=0&&!D.allowRestockAlert)b.disabled=true;
          b.onclick=function(){
            selectedOpts[g.groupLabel]=c.label;
            if(c.imageUrl){var h=document.getElementById('hero-img');if(h)h.src=c.imageUrl;}
            renderAll();triggerHold();
          };
          chips.appendChild(b);
        });
        sec.appendChild(lbl);sec.appendChild(chips);wrap.appendChild(sec);
      });
    }
    function renderUpsells(){
      var sec=document.getElementById('upsells-section');
      var list=document.getElementById('upsells-list');list.textContent='';
      if(!D.upsellItems||D.upsellItems.length===0){sec.style.display='none';return;}
      sec.style.display='block';
      D.upsellItems.forEach(function(u){
        var row=document.createElement('div');row.className='upsell'+(selectedUpsells[u.id]?' active':'');
        var left=document.createElement('div');left.style.display='flex';left.style.alignItems='center';left.style.gap='10px';
        if(u.imageUrl){var im=document.createElement('img');im.src=u.imageUrl;left.appendChild(im);}
        var txt=document.createElement('div');
        var t1=document.createElement('div');t1.style.fontWeight='700';t1.style.fontSize='13px';t1.textContent=u.title;
        var t2=document.createElement('div');t2.style.fontSize='12px';t2.style.color='var(--brand)';t2.style.fontWeight='800';t2.textContent='+ '+fmt(u.priceMinor);
        txt.appendChild(t1);txt.appendChild(t2);left.appendChild(txt);
        var chk=document.createElement('span');chk.style.fontWeight='900';chk.style.color=selectedUpsells[u.id]?'var(--brand)':'var(--muted)';chk.textContent=selectedUpsells[u.id]?'✓':'+';
        row.appendChild(left);row.appendChild(chk);
        row.onclick=function(){selectedUpsells[u.id]=!selectedUpsells[u.id];renderAll();};
        list.appendChild(row);
      });
    }
    function renderFulfillAndPay(){
      var fc=document.getElementById('fulfill-chips');fc.textContent='';
      var fSec=document.getElementById('fulfill-section');
      var modes=(D.deliveryMode==='both')?['delivery','pickup']:[D.deliveryMode||'delivery'];
      fSec.style.display=modes.length>1?'block':'none';
      modes.forEach(function(m){
        var b=document.createElement('button');b.type='button';b.className='chip'+(fulfillment===m?' active':'');
        b.textContent=m==='pickup'?(lang==='en'?'In-store pickup':'Retrait en boutique'):(lang==='en'?'Delivery':'Livraison');
        b.onclick=function(){fulfillment=m;renderAll();};
        fc.appendChild(b);
      });

      var pc=document.getElementById('pay-chips');pc.textContent='';
      (D.paymentMethods||['cod']).forEach(function(pm){
        var b=document.createElement('button');b.type='button';b.className='chip'+(payMethod===pm?' active':'');
        var lblObj=D.paymentLabels[pm]||{fr:pm,en:pm};
        b.textContent=lblObj[lang==='en'?'shortEn':'shortFr']||lblObj.fr;
        b.onclick=function(){payMethod=pm;renderAll();};
        pc.appendChild(b);
      });

      var isPickup=fulfillment==='pickup';
      document.getElementById('ship-geo-row').style.display=isPickup?'none':'grid';
      document.getElementById('ship-addr-row').style.display=isPickup?'none':'grid';
    }
    function renderTrust(){
      var g=document.getElementById('trust-grid');g.textContent='';
      var parts=[];
      if(D.sellerVerified)parts.push(lang==='en'?'✓ Verified seller':'✓ Vendeur vérifié WhatsAds');
      if(D.sellerConfirmedOrdersTotal>0)parts.push(D.sellerConfirmedOrdersTotal+' '+(lang==='en'?'confirmed orders':'commande(s) confirmée(s)'));
      if(D.deliveryZonesText)parts.push((lang==='en'?'Zones: ':'Zones : ')+D.deliveryZonesText);
      if(D.pickupAddressNote&&fulfillment==='pickup')parts.push((lang==='en'?'Pickup: ':'Retrait : ')+D.pickupAddressNote);
      parts.push(lang==='en'?'Locked price receipt [WA-XXXX]':'Reçu certifié prix figé [WA-XXXX]');
      parts.forEach(function(txt){var s=document.createElement('span');s.textContent=txt;g.appendChild(s);});
    }
    function renderAll(){
      var st=currentStock();
      var outOfStock=(D.trackStock&&st!=null&&st<=0);
      var sb=document.getElementById('stock-badge');sb.textContent='';
      if(D.trackStock&&st!=null){
        var sp=document.createElement('span');
        if(st<=0){sp.className='badge badge-out';sp.textContent=lang==='en'?'Out of stock':'Rupture de stock';}
        else if(st<=(D.lowStockThreshold||5)){sp.className='badge badge-warn';sp.textContent=(lang==='en'?'Only ':'Plus que ')+st+(lang==='en'?' left':' en stock');}
        else{sp.className='badge';sp.textContent=st+' '+(lang==='en'?'in stock':'disponible(s)');}
        sb.appendChild(sp);
      }
      document.getElementById('today-proof').textContent=D.todayConfirmedOrders>0?(D.todayConfirmedOrders+' '+(lang==='en'?'order(s) confirmed today':'commande(s) validée(s) aujourd’hui')):'';

      var restockSec=document.getElementById('restock-section');
      var orderForm=document.getElementById('order-form');
      var sticky=document.getElementById('sticky-bar');
      if(outOfStock&&D.allowRestockAlert){
        restockSec.style.display='block';
        orderForm.style.display='none';
        sticky.style.display='none';
      }else{
        restockSec.style.display='none';
        orderForm.style.display='block';
        sticky.style.display='flex';
      }

      var tot=calcTotals();
      document.getElementById('live-price').textContent=fmt(tot.unit);
      document.getElementById('qty-val').textContent=String(qty);
      var bBar=document.getElementById('bundle-bar');
      if(tot.applied){
        bBar.style.display='block';
        bBar.textContent=(lang==='en'?'Bundle unlocked: -':'Offre lot activée : -')+tot.discPct+'%'+((tot.applied.freeDelivery)?(lang==='en'?' + free delivery':' + livraison offerte'):'');
      }else if(tot.next){
        bBar.style.display='block';
        bBar.textContent=(lang==='en'?'Add ':'Ajoutez ')+(tot.next.minQty-qty)+' '+(lang==='en'?'more for -':'article(s) pour -')+tot.next.discountPercent+'%'+(tot.next.freeDelivery?(lang==='en'?' + free delivery':' + livraison offerte'):'');
      }else{bBar.style.display='none';}

      var tBox=document.getElementById('totals-box');tBox.textContent='';
      function addRow(k,v,cls){
        var r=document.createElement('div');r.className='trow'+(cls?' '+cls:'');
        var s1=document.createElement('span');s1.textContent=k;
        var s2=document.createElement('strong');s2.textContent=v;
        r.appendChild(s1);r.appendChild(s2);tBox.appendChild(r);
      }
      addRow((lang==='en'?'Subtotal':'Sous-total')+' ('+qty+'×)',fmt(tot.baseSub));
      if(tot.upsellSub>0)addRow(lang==='en'?'Add-ons':'Compléments','+ '+fmt(tot.upsellSub));
      if(tot.discAmt>0)addRow((lang==='en'?'Bundle discount':'Remise lot')+' (-'+tot.discPct+'%)','- '+fmt(tot.discAmt));
      addRow(lang==='en'?'Delivery':'Livraison',tot.deliv===0?(lang==='en'?'Free':'Gratuite'):fmt(tot.deliv));
      addRow(lang==='en'?'Total':'Total',fmt(tot.total),'grand');

      document.getElementById('sticky-total').textContent=fmt(tot.total);
      document.getElementById('btn-order').disabled=outOfStock;
      var extBtn=document.getElementById('btn-ext');
      if(D.hasExternalUrl&&D.externalBuyUrl&&(D.destinationChannel==='both'||D.destinationChannel==='external_url')){
        extBtn.href=D.externalBuyUrl;
        extBtn.style.display='block';
        extBtn.textContent=lang==='en'?'Open official checkout page':'Ouvrir la page de commande / site';
      }else{extBtn.style.display='none';extBtn.removeAttribute('href');}

      renderPills();renderVariants();renderUpsells();renderFulfillAndPay();renderTrust();
      document.getElementById('lbl-qty').textContent=lang==='en'?'Quantity':'Quantité';
      document.getElementById('lbl-fulfill').textContent=lang==='en'?'Fulfillment':'Mode de réception';
      document.getElementById('lbl-pay').textContent=lang==='en'?'Preferred payment':'Mode de paiement préféré';
      document.getElementById('lbl-addr').textContent=lang==='en'?'Contact & delivery address':'Coordonnées & livraison';
      document.getElementById('btn-order').textContent=lang==='en'?'Order now':'Commander maintenant';
      document.getElementById('sticky-cta').textContent=lang==='en'?'Order':'Commander';
      document.getElementById('lang-toggle').textContent=lang==='en'?'FR':'EN';
    }

    document.getElementById('btn-dec').onclick=function(){qty=Math.max(D.minQty||1,qty-1);renderAll();};
    document.getElementById('btn-inc').onclick=function(){
      var st=currentStock();
      var cap=Math.min(D.maxQty||10,(st!=null&&st>0)?st:(D.maxQty||10));
      qty=Math.min(cap,qty+1);renderAll();triggerHold();
    };
    document.getElementById('lang-toggle').onclick=function(){lang=lang==='fr'?'en':'fr';renderAll();};
    document.getElementById('sticky-cta').onclick=function(){
      var btn=document.getElementById('btn-order');
      if(btn&&btn.offsetParent!==null){btn.scrollIntoView({behavior:'smooth',block:'center'});btn.click();}
    };

    document.getElementById('order-form').addEventListener('submit',function(e){
      e.preventDefault();
      var errEl=document.getElementById('form-err');errEl.textContent='';
      var btn=document.getElementById('btn-order');btn.disabled=true;btn.textContent=lang==='en'?'Confirming...':'Création du ticket...';
      var upsells=Object.keys(selectedUpsells).filter(function(k){return selectedUpsells[k];});
      fetch('/api/v1/local-commerce/express/tracking/'+encodeURIComponent(D.trackingCode)+'/order',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          sessionKey:sessionKey,
          quantity:qty,
          selectedOptions:selectedOpts,
          upsellIds:upsells,
          fulfillmentMode:fulfillment,
          paymentMethod:payMethod,
          customerName:document.getElementById('inp-name').value,
          customerPhone:document.getElementById('inp-phone').value,
          shippingCountry:document.getElementById('inp-country').value,
          shippingCity:document.getElementById('inp-city').value,
          shippingPostalCode:document.getElementById('inp-postal').value,
          shippingAddress:document.getElementById('inp-address').value,
          note:document.getElementById('inp-note').value,
          lang:lang
        })
      }).then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j};});}).then(function(res){
        btn.disabled=false;btn.textContent=lang==='en'?'Order now':'Commander maintenant';
        if(!res.ok){errEl.textContent=(res.j&&res.j.error)||'Erreur lors de la commande.';return;}
        var d=res.j;
        document.getElementById('order-form').style.display='none';
        document.getElementById('sticky-bar').style.display='none';
        var ok=document.getElementById('ok-box');ok.style.display='block';
        document.getElementById('ok-code').textContent=(lang==='en'?'Certified ticket: ':'Ticket certifié : ')+'['+d.verificationCode+'] · '+fmt(d.totals.totalMinor);
        var wa=document.getElementById('ok-wa');
        if(d.whatsappUrl){wa.href=d.whatsappUrl;wa.style.display='block';}
        var ex=document.getElementById('ok-ext');
        if(d.externalRedirectUrl){ex.href=d.externalRedirectUrl;ex.style.display='block';}
        document.getElementById('ok-receipt').href=d.receiptUrl;
        ok.scrollIntoView({behavior:'smooth',block:'center'});
      }).catch(function(){
        btn.disabled=false;btn.textContent=lang==='en'?'Order now':'Commander maintenant';
        errEl.textContent=lang==='en'?'Network error. Please retry.':'Erreur réseau. Veuillez réessayer.';
      });
    });

    document.getElementById('btn-restock').onclick=function(){
      var c=document.getElementById('restock-contact').value.trim();
      var m=document.getElementById('restock-msg');m.textContent='';
      if(c.length<5){m.style.color='var(--rose)';m.textContent='Contact invalide.';return;}
      var vLbl=Object.keys(selectedOpts).map(function(k){return selectedOpts[k];}).join(' / ');
      fetch('/api/v1/local-commerce/express/tracking/'+encodeURIComponent(D.trackingCode)+'/restock-alert',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({contact:c,variantLabel:vLbl})
      }).then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j};});}).then(function(res){
        if(!res.ok){m.style.color='var(--rose)';m.textContent=(res.j&&res.j.error)||'Erreur.';return;}
        m.style.color='var(--brand)';
        m.textContent='✓ Vous êtes inscrit(e) ! Nous vous alerterons dès le retour en stock.';
      }).catch(function(){m.style.color='var(--rose)';m.textContent='Erreur réseau.';});
    };

    var repMod=document.getElementById('report-modal');
    document.getElementById('open-report').onclick=function(){repMod.style.display='flex';};
    document.getElementById('rep-close').onclick=function(){repMod.style.display='none';};
    document.getElementById('rep-send').onclick=function(){
      var rm=document.getElementById('rep-msg');rm.textContent='';
      fetch('/api/v1/local-commerce/express/tracking/'+encodeURIComponent(D.trackingCode)+'/report',{
        method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({
          reason:document.getElementById('rep-reason').value,
          reporterContact:document.getElementById('rep-contact').value,
          details:document.getElementById('rep-details').value
        })
      }).then(function(){rm.style.color='var(--brand)';rm.textContent='✓ Signalement transmis à la modération.';})
        .catch(function(){rm.style.color='var(--rose)';rm.textContent='Erreur réseau.';});
    };

    renderThumbs();renderAll();
  })();
  </script>
</body>
</html>`;
}

export function buildOrderReceiptPageHtml(receipt: PublicOrderReceipt): string {
  const statusLabel =
    receipt.status === 'confirmed_sale'
      ? 'Vente confirmée par le vendeur'
      : receipt.status === 'cancelled'
      ? 'Commande annulée'
      : 'En attente de confirmation vendeur';
  const statusColor =
    receipt.status === 'confirmed_sale'
      ? '#065f46;background:#ecfdf5;border:1px solid #a7f3d0'
      : receipt.status === 'cancelled'
      ? '#9f1239;background:#fff1f2;border:1px solid #fecdd3'
      : '#92400e;background:#fffbeb;border:1px solid #fde68a';

  const itemsHtml = receipt.items
    .map((it) => {
      const opts = Object.entries(it.selectedOptions || {})
        .map(([k, v]) => `${escapeHtml(k)}: ${escapeHtml(v)}`)
        .join(' · ');
      return `<div style="display:flex;gap:10px;align-items:center;padding:10px 0;border-bottom:1px solid #e2e8f0">
        ${it.imageUrl ? `<img src="${escapeHtml(it.imageUrl)}" style="width:52px;height:52px;object-fit:cover;border-radius:10px;flex-shrink:0" />` : ''}
        <div style="flex:1;min-width:0">
          <div style="font-weight:800;font-size:13.5px">${escapeHtml(it.quantity)}× ${escapeHtml(it.title)}</div>
          ${opts ? `<div style="font-size:11.5px;color:#64748b">${opts}</div>` : ''}
        </div>
        <strong style="font-size:13px">${escapeHtml(formatExpressMoney(it.lineSubtotalMinor, receipt.currency))}</strong>
      </div>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <meta name="robots" content="noindex,nofollow" />
  <title>Reçu ${escapeHtml(receipt.verificationCode)} — ${escapeHtml(receipt.businessName)}</title>
</head>
<body style="margin:0;background:#f8fafc;color:#0f172a;font-family:system-ui,-apple-system,sans-serif;padding:16px">
  <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:20px;padding:20px;box-shadow:0 10px 28px -18px rgba(15,23,42,.25)">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:12px">
      <div>
        <div style="font-size:11px;font-weight:700;color:#64748b;text-transform:uppercase">Reçu certifié WhatsAds</div>
        <div style="font-size:20px;font-weight:900;font-family:ui-monospace,monospace">${escapeHtml(receipt.verificationCode)}</div>
      </div>
      <span style="font-size:11px;font-weight:800;padding:5px 10px;border-radius:999px;color:${statusColor}">${escapeHtml(statusLabel)}</span>
    </div>
    <div style="font-size:13px;color:#334155;margin-bottom:12px">
      <strong>${escapeHtml(receipt.businessName)}</strong>${receipt.sellerVerified ? ' <span style="color:#059669;font-weight:800">✓ Vérifié</span>' : ''}<br/>
      <span style="font-size:11.5px;color:#64748b">Émis le ${escapeHtml(new Date(receipt.createdAt).toLocaleString('fr-FR'))}</span>
    </div>
    <div style="border-top:1px solid #e2e8f0">${itemsHtml}</div>
    <div style="padding-top:12px;font-size:13px">
      ${receipt.discountAmountMinor > 0 ? `<div style="display:flex;justify-content:space-between;margin:4px 0;color:#059669"><span>Remise lot (-${escapeHtml(receipt.discountPercent)}%)</span><strong>- ${escapeHtml(formatExpressMoney(receipt.discountAmountMinor, receipt.currency))}</strong></div>` : ''}
      <div style="display:flex;justify-content:space-between;margin:4px 0"><span>Livraison</span><strong>${receipt.deliveryFeeMinor === 0 ? 'Gratuite' : escapeHtml(formatExpressMoney(receipt.deliveryFeeMinor, receipt.currency))}</strong></div>
      <div style="display:flex;justify-content:space-between;margin-top:8px;padding-top:8px;border-top:1px dashed #cbd5e1;font-size:17px;font-weight:900;color:#059669"><span>Total verrouillé</span><span>${escapeHtml(formatExpressMoney(receipt.totalMinor, receipt.currency))}</span></div>
    </div>
    <div style="margin-top:14px;background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:12px;font-size:12.5px;color:#334155">
      <div><strong>Paiement :</strong> ${escapeHtml(receipt.paymentMethodLabel)}</div>
      <div><strong>Mode :</strong> ${receipt.fulfillmentMode === 'pickup' ? 'Retrait en boutique' : 'Livraison'}</div>
      ${receipt.shippingSummary ? `<div><strong>Adresse :</strong> ${escapeHtml(receipt.shippingSummary)}</div>` : ''}
      ${receipt.customerNameMasked ? `<div><strong>Client :</strong> ${escapeHtml(receipt.customerNameMasked)} ${receipt.customerContactMasked ? `(${escapeHtml(receipt.customerContactMasked)})` : ''}</div>` : ''}
      ${receipt.deliveryDelayLabel ? `<div><strong>Délai :</strong> ${escapeHtml(receipt.deliveryDelayLabel)}</div>` : ''}
      ${receipt.warrantyNote ? `<div><strong>Garantie :</strong> ${escapeHtml(receipt.warrantyNote)}</div>` : ''}
    </div>
    ${receipt.trackingCode ? `<div style="margin-top:14px;text-align:center"><a href="/t/${encodeURIComponent(receipt.trackingCode)}" style="display:inline-block;padding:10px 16px;border-radius:12px;background:#0f172a;color:#fff;font-size:12.5px;font-weight:700;text-decoration:none">Revenir à l’annonce</a></div>` : ''}
  </div>
</body>
</html>`;
}
