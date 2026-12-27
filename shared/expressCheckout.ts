export type ExpressCheckoutMode = 'external_link' | 'instant_product' | 'hybrid';

export type ExpressDeliveryMode = 'delivery' | 'pickup' | 'both';

export type ExpressDestinationChannel = 'whatsapp' | 'external_url' | 'both';

export type ExpressPaymentMethodCode =
  | 'cod'
  | 'mobile_money'
  | 'card_online'
  | 'bank_transfer'
  | 'pickup';

export interface ExpressVariantChoice {
  label: string;
  priceMinor?: number | null;
  stockQty?: number | null;
  imageUrl?: string;
}

export interface ExpressVariantGroup {
  groupLabel: string;
  choices: ExpressVariantChoice[];
}

export interface ExpressBundleTier {
  minQty: number;
  discountPercent: number;
  freeDelivery?: boolean;
  label?: string;
}

export interface ExpressUpsellItem {
  id: string;
  title: string;
  priceMinor: number;
  imageUrl?: string;
  productId?: string;
}

export interface ExpressCheckoutConfig {
  enabled: boolean;
  externalLinkEnabled?: boolean;
  mode: ExpressCheckoutMode;
  title: string;
  sameNameAsCampaign?: boolean;
  description: string;
  priceMinor: number;
  comparePriceMinor?: number | null;
  currency: string;
  imageUrl: string;
  galleryUrls?: string[];
  studioAssetId?: string | null;
  linkedBusinessId?: string | null;
  linkedProductId?: string | null;
  syncToStorefront?: boolean;
  variants: ExpressVariantGroup[];
  trackStock: boolean;
  stockQty: number | null;
  lowStockThreshold?: number;
  minQty: number;
  maxQty: number;
  autoDisableStockOnZero: boolean;
  allowRestockAlert: boolean;
  bundleTiers: ExpressBundleTier[];
  deliveryMode: ExpressDeliveryMode;
  deliveryFeeMinor: number;
  deliveryFreeThresholdMinor?: number | null;
  deliveryDelayLabel: string;
  deliveryZonesText: string;
  pickupAddressNote: string;
  warrantyNote: string;
  paymentMethods: ExpressPaymentMethodCode[];
  destinationChannel: ExpressDestinationChannel;
  whatsappNumber: string;
  externalBuyUrl: string;
  passParamsToExternal?: boolean;
  requireAddressFields?: boolean;
  reservationMinutes?: number;
  upsellItems?: ExpressUpsellItem[];
}

export interface ExpressOrderItemInput {
  productId?: string;
  upsellId?: string;
  title?: string;
  quantity: number;
  selectedOptions?: Record<string, string>;
}

export interface ExpressComputedTotals {
  unitPriceMinor: number;
  baseSubtotalMinor: number;
  upsellSubtotalMinor: number;
  discountPercent: number;
  discountAmountMinor: number;
  appliedBundleLabel: string | null;
  nextBundleTier: ExpressBundleTier | null;
  nextBundleQtyNeeded: number;
  deliveryFeeMinor: number;
  freeDeliveryReason: 'pickup' | 'threshold' | 'bundle' | 'included' | null;
  totalMinor: number;
  totalQty: number;
}

export const EXPRESS_PAYMENT_METHOD_LABELS: Record<
  ExpressPaymentMethodCode,
  { fr: string; en: string; shortFr: string; shortEn: string }
> = {
  cod: {
    fr: 'Paiement à la livraison',
    en: 'Cash on delivery',
    shortFr: 'À la livraison',
    shortEn: 'COD',
  },
  mobile_money: {
    fr: 'Mobile Money',
    en: 'Mobile Money',
    shortFr: 'Mobile Money',
    shortEn: 'Mobile Money',
  },
  card_online: {
    fr: 'Carte bancaire / Lien en ligne',
    en: 'Card / Online payment link',
    shortFr: 'Carte / En ligne',
    shortEn: 'Card / Online',
  },
  bank_transfer: {
    fr: 'Virement bancaire',
    en: 'Bank transfer',
    shortFr: 'Virement',
    shortEn: 'Bank transfer',
  },
  pickup: {
    fr: 'Paiement au retrait',
    en: 'Pay on pickup',
    shortFr: 'Au retrait',
    shortEn: 'At pickup',
  },
};

export const ALL_EXPRESS_PAYMENT_METHODS: ExpressPaymentMethodCode[] = [
  'cod',
  'mobile_money',
  'card_online',
  'bank_transfer',
  'pickup',
];

export function sanitizeSafeHttpUrl(raw: unknown): string {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s) return '';
  if (s.startsWith('/') && !s.startsWith('//')) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

export function normalizeWhatsappDigits(raw: unknown): string {
  return String(raw || '').replace(/[^\d]/g, '').slice(0, 18);
}

export function resolveExpressUnitPriceMinor(
  basePriceMinor: number,
  variants: ExpressVariantGroup[] | undefined,
  selectedOptions: Record<string, string> | undefined
): number {
  let price = Math.max(0, Math.round(Number(basePriceMinor || 0)));
  if (!Array.isArray(variants) || !selectedOptions) return price;
  for (const group of variants) {
    const chosen = selectedOptions[group.groupLabel];
    if (!chosen) continue;
    const match = group.choices.find((c) => c.label === chosen);
    if (match && match.priceMinor != null && Number.isFinite(Number(match.priceMinor)) && Number(match.priceMinor) >= 0) {
      price = Math.round(Number(match.priceMinor));
    }
  }
  return price;
}

export function computeExpressTotals(params: {
  unitPriceMinor: number;
  quantity: number;
  upsellSubtotalMinor?: number;
  bundleTiers?: ExpressBundleTier[];
  fulfillmentMode: 'delivery' | 'pickup';
  deliveryFeeMinor: number;
  deliveryFreeThresholdMinor?: number | null;
}): ExpressComputedTotals {
  const unitPriceMinor = Math.max(0, Math.round(Number(params.unitPriceMinor || 0)));
  const totalQty = Math.max(1, Math.min(999, Math.round(Number(params.quantity || 1))));
  const upsellSubtotalMinor = Math.max(0, Math.round(Number(params.upsellSubtotalMinor || 0)));
  const baseSubtotalMinor = unitPriceMinor * totalQty;

  const sortedTiers = [...(params.bundleTiers || [])]
    .filter((t) => Number(t.minQty) >= 2 && Number(t.discountPercent) >= 0 && Number(t.discountPercent) <= 80)
    .sort((a, b) => a.minQty - b.minQty);

  let appliedTier: ExpressBundleTier | null = null;
  let nextTier: ExpressBundleTier | null = null;
  for (const t of sortedTiers) {
    if (totalQty >= t.minQty) appliedTier = t;
    else if (!nextTier) nextTier = t;
  }

  const discountPercent = appliedTier ? Math.max(0, Math.min(80, Number(appliedTier.discountPercent || 0))) : 0;
  const discountAmountMinor = Math.round((baseSubtotalMinor * discountPercent) / 100);
  const netProductSubtotal = Math.max(0, baseSubtotalMinor - discountAmountMinor) + upsellSubtotalMinor;

  let deliveryFeeMinor = Math.max(0, Math.round(Number(params.deliveryFeeMinor || 0)));
  let freeDeliveryReason: ExpressComputedTotals['freeDeliveryReason'] = null;

  if (params.fulfillmentMode === 'pickup') {
    deliveryFeeMinor = 0;
    freeDeliveryReason = 'pickup';
  } else if (appliedTier?.freeDelivery) {
    deliveryFeeMinor = 0;
    freeDeliveryReason = 'bundle';
  } else if (
    params.deliveryFreeThresholdMinor != null &&
    Number(params.deliveryFreeThresholdMinor) > 0 &&
    netProductSubtotal >= Number(params.deliveryFreeThresholdMinor)
  ) {
    deliveryFeeMinor = 0;
    freeDeliveryReason = 'threshold';
  } else if (deliveryFeeMinor === 0) {
    freeDeliveryReason = 'included';
  }

  const totalMinor = Math.max(0, netProductSubtotal + deliveryFeeMinor);

  return {
    unitPriceMinor,
    baseSubtotalMinor,
    upsellSubtotalMinor,
    discountPercent,
    discountAmountMinor,
    appliedBundleLabel: appliedTier
      ? appliedTier.label?.trim() || `${appliedTier.minQty}+ : -${appliedTier.discountPercent}%${appliedTier.freeDelivery ? ' + livraison offerte' : ''}`
      : null,
    nextBundleTier: nextTier,
    nextBundleQtyNeeded: nextTier ? Math.max(0, nextTier.minQty - totalQty) : 0,
    deliveryFeeMinor,
    freeDeliveryReason,
    totalMinor,
    totalQty,
  };
}

export function createDefaultExpressCheckoutConfig(currency = 'XOF'): ExpressCheckoutConfig {
  return {
    enabled: false,
    externalLinkEnabled: false,
    mode: 'instant_product',
    title: '',
    sameNameAsCampaign: false,
    description: '',
    priceMinor: 0,
    comparePriceMinor: null,
    currency: currency || 'XOF',
    imageUrl: '',
    galleryUrls: [],
    studioAssetId: null,
    linkedBusinessId: null,
    linkedProductId: null,
    syncToStorefront: true,
    variants: [],
    trackStock: false,
    stockQty: null,
    lowStockThreshold: 5,
    minQty: 1,
    maxQty: 10,
    autoDisableStockOnZero: false,
    allowRestockAlert: true,
    bundleTiers: [],
    deliveryMode: 'both',
    deliveryFeeMinor: 0,
    deliveryFreeThresholdMinor: null,
    deliveryDelayLabel: '24h – 48h',
    deliveryZonesText: '',
    pickupAddressNote: '',
    warrantyNote: '',
    paymentMethods: ['cod', 'mobile_money', 'card_online'],
    destinationChannel: 'whatsapp',
    whatsappNumber: '',
    externalBuyUrl: '',
    passParamsToExternal: true,
    requireAddressFields: true,
    reservationMinutes: 15,
    upsellItems: [],
  };
}

export function formatExpressMoney(amountMinor: number, currency: string): string {
  const cur = (currency || 'XOF').toUpperCase();
  const num = Number(amountMinor || 0);
  try {
    return `${Math.round(num).toLocaleString('fr-FR')} ${cur}`;
  } catch {
    return `${Math.round(num)} ${cur}`;
  }
}
