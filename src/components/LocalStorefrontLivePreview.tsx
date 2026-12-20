import { useMemo, useState } from 'react';
import { Eye, Globe, MessageCircle, Monitor, Phone, Search, Share2, ShoppingBag, Smartphone, Truck, X } from 'lucide-react';

export interface ProductOptionGroup {
  name: string;
  choices: string[];
}

export type DeliveryMode = 'pickup' | 'local_delivery' | 'both' | 'national_shipping' | 'digital_service';

export interface PreviewBusinessData {
  businessName: string;
  category: string;
  tagline: string;
  description: string;
  countryCode: string;
  city: string;
  addressText: string;
  whatsappPhone: string;
  callPhone: string;
  logoUrl: string;
  coverImageUrl: string;
  themeColor: string;
  currency: string;
  status: 'draft' | 'published' | 'paused';
  slug?: string;
  deliveryMode?: DeliveryMode;
  deliveryFeeMinor?: string | number;
  deliveryFreeThresholdMinor?: string | number | null;
  deliveryDelayLabel?: string;
  deliveryZonesText?: string;
  pickupAddressNote?: string;
}

export interface PreviewProductItem {
  id: string;
  itemType: 'product' | 'service' | 'offer';
  title: string;
  description?: string;
  priceMinor: number;
  comparePriceMinor?: number | null;
  currency: string;
  imageUrl?: string;
  options?: ProductOptionGroup[];
  deliveryNote?: string;
  isFeatured?: boolean;
  isDraft?: boolean;
}

interface LocalStorefrontLivePreviewProps {
  business: PreviewBusinessData;
  products: PreviewProductItem[];
  draftProduct?: {
    itemType: 'product' | 'service' | 'offer';
    title: string;
    description?: string;
    priceMinor: string;
    comparePriceMinor?: string;
    imageUrl: string;
    options?: ProductOptionGroup[];
    deliveryNote?: string;
    isFeatured?: boolean;
  };
  defaultDevice?: 'mobile' | 'desktop';
  className?: string;
}

function safeImageSrc(raw?: string): string {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (
    value.startsWith('https://') ||
    value.startsWith('http://') ||
    value.startsWith('/') ||
    value.startsWith('data:image/')
  ) {
    return value;
  }
  return '';
}

function safeHexColor(raw?: string): string {
  const value = String(raw || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(value) ? value : '#059669';
}

function slugPreview(name: string, city: string, existing?: string): string {
  if (existing && existing.trim()) return existing.trim();
  const base = `${name || 'ma-vitrine'}-${city || ''}`
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return base || 'ma-vitrine';
}

function itemTypeLabel(itemType: 'product' | 'service' | 'offer'): string {
  if (itemType === 'service') return 'Service';
  if (itemType === 'offer') return 'Offre';
  return 'Produit';
}

function buildDeliveryPills(business: PreviewBusinessData): string[] {
  const mode = business.deliveryMode || 'both';
  const cur = business.currency || 'XOF';
  const fee = Number(business.deliveryFeeMinor || 0);
  const threshold = Number(business.deliveryFreeThresholdMinor || 0);
  const pills: string[] = [];

  if (mode === 'pickup') pills.push('Retrait sur place');
  else if (mode === 'local_delivery') pills.push('Livraison locale');
  else if (mode === 'national_shipping') pills.push('Livraison & Expédition');
  else if (mode === 'digital_service') pills.push('Service / Sur rendez-vous');
  else pills.push('Livraison & Retrait');

  if (business.deliveryDelayLabel?.trim()) {
    pills.push(`Délai : ${business.deliveryDelayLabel.trim()}`);
  }
  if (mode !== 'pickup' && mode !== 'digital_service') {
    if (Number.isFinite(fee) && fee > 0) {
      pills.push(`Livraison : ${Math.round(fee).toLocaleString('fr-FR')} ${cur}`);
    } else {
      pills.push('Livraison offerte');
    }
    if (Number.isFinite(threshold) && threshold > 0) {
      pills.push(`Offerte dès ${Math.round(threshold).toLocaleString('fr-FR')} ${cur}`);
    }
  }
  if (mode !== 'local_delivery' && mode !== 'digital_service' && business.pickupAddressNote?.trim()) {
    pills.push(business.pickupAddressNote.trim());
  }
  if (business.deliveryZonesText?.trim()) {
    pills.push(`Zones : ${business.deliveryZonesText.trim()}`);
  }
  return pills;
}

export function LocalStorefrontProductCardPreview({
  item,
  brandColor,
  onTestCartAdd,
}: {
  item: PreviewProductItem;
  brandColor: string;
  onTestCartAdd?: (item: PreviewProductItem, selectedChoices: Record<string, string>) => void;
}) {
  const [selectedChoices, setSelectedChoices] = useState<Record<string, string>>({});
  const imgSrc = safeImageSrc(item.imageUrl);
  const priceLabel =
    item.priceMinor > 0
      ? `${item.priceMinor.toLocaleString('fr-FR')} ${item.currency}`
      : 'Sur devis';
  const hasPromo = Boolean(item.comparePriceMinor && item.comparePriceMinor > item.priceMinor);
  const compareLabel = hasPromo
    ? `${item.comparePriceMinor!.toLocaleString('fr-FR')} ${item.currency}`
    : '';
  const displayTitle = item.title.trim() || 'Nom de votre article';

  return (
    <article
      className={`bg-white rounded-2xl overflow-hidden border flex flex-col min-w-0 ${
        item.isDraft
          ? 'border-emerald-400 ring-2 ring-emerald-200/80 shadow-sm'
          : 'border-slate-200'
      }`}
    >
      <div className="relative aspect-[3/2] bg-slate-100 overflow-hidden">
        {imgSrc ? (
          <img
            src={imgSrc}
            alt={displayTitle}
            className="w-full h-full object-cover block"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-2xl font-extrabold text-slate-400 select-none">
            {displayTitle.slice(0, 2).toUpperCase()}
          </div>
        )}
        <span className="absolute top-2 left-2 bg-slate-900/85 text-white text-[10px] font-bold px-2 py-0.5 rounded-full">
          {itemTypeLabel(item.itemType)}
        </span>
        {hasPromo && !item.isDraft && (
          <span className="absolute top-2 right-2 bg-rose-600 text-white text-[9px] font-extrabold px-2 py-0.5 rounded-full">
            Promo
          </span>
        )}
        {item.isDraft && (
          <span className="absolute top-2 right-2 bg-emerald-600 text-white text-[9px] font-bold px-2 py-0.5 rounded-full">
            En cours
          </span>
        )}
      </div>
      <div className="p-3 flex flex-col gap-1.5 flex-1 min-w-0">
        <h4 className="text-[13px] font-bold text-slate-900 leading-snug line-clamp-2 break-words">
          {displayTitle}
        </h4>
        {item.description ? (
          <p className="text-[11px] text-slate-600 line-clamp-2 break-words">
            {item.description.slice(0, 140)}
          </p>
        ) : null}

        {item.deliveryNote?.trim() && (
          <span className="inline-flex items-center gap-1 self-start bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold px-2 py-0.5 rounded-md">
            <Truck className="w-2.5 h-2.5 shrink-0" />
            {item.deliveryNote.trim()}
          </span>
        )}

        {item.options && item.options.length > 0 && (
          <div className="space-y-1 pt-0.5">
            {item.options.map((grp) => {
              const activeVal = selectedChoices[grp.name] || grp.choices[0];
              return (
                <div key={grp.name} className="space-y-0.5">
                  <div className="text-[9px] font-bold uppercase tracking-wide text-slate-500">
                    {grp.name}
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {grp.choices.map((choice) => {
                      const active = activeVal === choice;
                      return (
                        <button
                          key={choice}
                          type="button"
                          onClick={() =>
                            setSelectedChoices((prev) => ({ ...prev, [grp.name]: choice }))
                          }
                          style={active ? { backgroundColor: brandColor, borderColor: brandColor } : undefined}
                          className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold border transition cursor-pointer ${
                            active
                              ? 'text-white'
                              : 'bg-slate-50 border-slate-300 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {choice}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        <div className="flex flex-wrap items-baseline gap-1.5 pt-1 mt-auto">
          <strong className="text-[14px] font-extrabold" style={{ color: brandColor }}>
            {priceLabel}
          </strong>
          {compareLabel && (
            <span className="text-[11px] text-slate-400 line-through">{compareLabel}</span>
          )}
        </div>
        <div className="flex gap-1.5">
          <button
            type="button"
            onClick={() => {
              const resolved: Record<string, string> = {};
              for (const grp of item.options || []) {
                const chosen = selectedChoices[grp.name] || grp.choices[0];
                if (chosen) resolved[grp.name] = chosen;
              }
              onTestCartAdd?.(item, resolved);
            }}
            className="px-2.5 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-[10px] font-bold shrink-0 cursor-pointer"
          >
            + Panier
          </button>
          <div
            className="flex-1 py-1.5 px-2 rounded-xl text-center text-white text-[10px] font-bold select-none"
            style={{ backgroundColor: brandColor }}
          >
            WhatsApp
          </div>
        </div>
      </div>
    </article>
  );
}

export function LocalStorefrontLivePreview({
  business,
  products,
  draftProduct,
  defaultDevice = 'mobile',
  className = '',
}: LocalStorefrontLivePreviewProps) {
  const [viewMode, setViewMode] = useState<'storefront' | 'share'>('storefront');
  const [device, setDevice] = useState<'mobile' | 'desktop'>(defaultDevice);
  const [catFilter, setCatFilter] = useState<'all' | 'product' | 'service' | 'offer' | 'promo'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [demoCartItems, setDemoCartItems] = useState<
    Array<{
      key: string;
      id: string;
      title: string;
      priceMinor: number;
      selectedChoices: Record<string, string>;
      qty: number;
    }>
  >([]);
  const [demoCartOpen, setDemoCartOpen] = useState(false);
  const [demoFulfillment, setDemoFulfillment] = useState<'delivery' | 'pickup'>('delivery');

  const brandColor = safeHexColor(business.themeColor);
  const coverSrc = safeImageSrc(business.coverImageUrl);
  const logoSrc = safeImageSrc(business.logoUrl);
  const displayName = business.businessName.trim() || 'Nom de votre commerce';
  const displayCategory = business.category.trim() || 'Commerce local';
  const displayCity = business.city.trim() || 'Votre ville';
  const displayCountry = (business.countryCode || 'BJ').toUpperCase();
  const displayTagline = business.tagline.trim() || displayCategory;
  const hasPhoneDigits = Boolean(
    String(business.whatsappPhone || business.callPhone || '').replace(/\D+/g, '')
  );
  const hasCallPhone = Boolean(business.callPhone.trim());
  const effectiveSlug = slugPreview(business.businessName, business.city, business.slug);
  const originHost =
    typeof window !== 'undefined' && window.location?.host
      ? window.location.host
      : 'whatsads.app';
  const seoTitle = `${displayName} — ${displayCategory} à ${displayCity}`;
  const seoDesc = (
    business.tagline.trim() ||
    business.description.trim() ||
    `Découvrez ${displayName} (${displayCategory}) à ${displayCity}. Commandez directement sur WhatsApp.`
  ).slice(0, 160);
  const shareImage = coverSrc || logoSrc;
  const deliveryPills = useMemo(() => buildDeliveryPills(business), [business]);

  const previewItems = useMemo<PreviewProductItem[]>(() => {
    const out: PreviewProductItem[] = [];
    const hasDraft =
      draftProduct &&
      (draftProduct.title.trim() ||
        draftProduct.imageUrl.trim() ||
        draftProduct.priceMinor.trim() ||
        (draftProduct.options && draftProduct.options.length > 0));
    if (hasDraft && draftProduct) {
      const parsedPrice = Number(draftProduct.priceMinor || 0);
      const parsedCompare = Number(draftProduct.comparePriceMinor || 0);
      out.push({
        id: '__draft__',
        itemType: draftProduct.itemType,
        title: draftProduct.title || 'Nouvel article',
        description: draftProduct.description || '',
        priceMinor: Number.isFinite(parsedPrice) && parsedPrice > 0 ? Math.round(parsedPrice) : 0,
        comparePriceMinor:
          Number.isFinite(parsedCompare) && parsedCompare > 0 ? Math.round(parsedCompare) : null,
        currency: business.currency || 'XOF',
        imageUrl: draftProduct.imageUrl,
        options: draftProduct.options,
        deliveryNote: draftProduct.deliveryNote,
        isFeatured: draftProduct.isFeatured,
        isDraft: true,
      });
    }
    return [...out, ...products];
  }, [business.currency, draftProduct, products]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return previewItems.filter((p) => {
      if (catFilter === 'promo') {
        if (!(p.comparePriceMinor && p.comparePriceMinor > p.priceMinor)) return false;
      } else if (catFilter !== 'all' && p.itemType !== catFilter) {
        return false;
      }
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q) ||
        (p.deliveryNote || '').toLowerCase().includes(q)
      );
    });
  }, [catFilter, previewItems, searchQuery]);

  const directFeatured = useMemo(() => {
    if (previewItems.length <= 4) return [];
    const marked = previewItems.filter((p) => p.isFeatured);
    return marked.length > 0 ? marked.slice(0, 4) : previewItems.slice(0, 4);
  }, [previewItems]);

  const statusMeta =
    business.status === 'published'
      ? { label: 'Publiée (SEO)', cls: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300' }
      : business.status === 'paused'
        ? { label: 'En pause', cls: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300' }
        : { label: 'Brouillon', cls: 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300' };

  const isMobileFrame = device === 'mobile';

  const handleTestCartAdd = (item: PreviewProductItem, selectedChoices: Record<string, string>) => {
    const optSig = Object.keys(selectedChoices)
      .sort()
      .map((k) => `${k}:${selectedChoices[k]}`)
      .join('|');
    const key = `${item.id}__${optSig}`;
    setDemoCartItems((prev) => {
      const idx = prev.findIndex((c) => c.key === key);
      if (idx >= 0) {
        return prev.map((c, i) => (i === idx ? { ...c, qty: Math.min(99, c.qty + 1) } : c));
      }
      return [
        ...prev,
        {
          key,
          id: item.id,
          title: item.title.trim() || 'Article',
          priceMinor: item.priceMinor || 0,
          selectedChoices,
          qty: 1,
        },
      ];
    });
  };

  const demoCartCount = demoCartItems.reduce((acc, it) => acc + it.qty, 0);
  const demoCartSubtotal = demoCartItems.reduce((acc, it) => acc + it.priceMinor * it.qty, 0);
  const dMode = business.deliveryMode || 'both';
  const effectiveFulfillment =
    dMode === 'pickup'
      ? 'pickup'
      : dMode === 'local_delivery' || dMode === 'national_shipping'
        ? 'delivery'
        : dMode === 'digital_service'
          ? 'pickup'
          : demoFulfillment;
  const baseDeliveryFee = Math.max(0, Math.round(Number(business.deliveryFeeMinor || 0) || 0));
  const freeThreshold = Math.max(0, Math.round(Number(business.deliveryFreeThresholdMinor || 0) || 0));
  const appliedDemoDeliveryFee =
    effectiveFulfillment === 'delivery' && demoCartSubtotal > 0 && baseDeliveryFee > 0
      ? freeThreshold > 0 && demoCartSubtotal >= freeThreshold
        ? 0
        : baseDeliveryFee
      : 0;
  const demoCartGrandTotal = demoCartSubtotal + appliedDemoDeliveryFee;

  return (
    <div
      className={`rounded-3xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden min-w-0 ${className}`}
    >
      {/* Toolbar */}
      <div className="px-3.5 sm:px-4 py-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/90 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="inline-flex h-2 w-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
          <span className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5 truncate">
            <Eye className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
            Aperçu réel en direct
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${statusMeta.cls}`}>
            {statusMeta.label}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-xl bg-slate-200/75 dark:bg-slate-800 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode('storefront')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                viewMode === 'storefront'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Globe className="w-3 h-3" />
              Fiche
            </button>
            <button
              type="button"
              onClick={() => setViewMode('share')}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                viewMode === 'share'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Share2 className="w-3 h-3" />
              Partage
            </button>
          </div>

          {viewMode === 'storefront' && (
            <div className="hidden sm:inline-flex rounded-xl bg-slate-200/75 dark:bg-slate-800 p-0.5">
              <button
                type="button"
                onClick={() => setDevice('mobile')}
                aria-label="Aperçu mobile"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                  isMobileFrame
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Smartphone className="w-3 h-3" />
                Mobile
              </button>
              <button
                type="button"
                onClick={() => setDevice('desktop')}
                aria-label="Aperçu ordinateur"
                className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                  !isMobileFrame
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Monitor className="w-3 h-3" />
                PC
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Preview Canvas */}
      <div className="p-2.5 sm:p-4 bg-slate-100 dark:bg-slate-950/60">
        {viewMode === 'storefront' ? (
          <div
            className={`mx-auto rounded-2xl border border-slate-300/80 dark:border-slate-700 bg-[#f8fafc] overflow-hidden shadow-md transition-all min-w-0 ${
              isMobileFrame ? 'w-full max-w-[390px]' : 'w-full'
            }`}
          >
            {/* Browser address chrome */}
            <div className="px-3 py-1.5 bg-slate-900 text-slate-200 flex items-center gap-2 text-[10px] font-mono min-w-0">
              <span className="inline-flex gap-1 shrink-0" aria-hidden="true">
                <span className="w-2 h-2 rounded-full bg-rose-400/80" />
                <span className="w-2 h-2 rounded-full bg-amber-400/80" />
                <span className="w-2 h-2 rounded-full bg-emerald-400/80" />
              </span>
              <span className="truncate text-slate-300">
                {originHost}/vitrine/{effectiveSlug}
              </span>
            </div>

            {/* Public storefront faithful body */}
            <div className="p-3 sm:p-3.5 space-y-3 max-h-[650px] overflow-y-auto text-slate-900 relative">
              {/* Hero card */}
              <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                <div
                  className={isMobileFrame ? 'h-28 sm:h-32 relative' : 'h-36 sm:h-40 relative'}
                  style={{
                    background: `linear-gradient(135deg, ${brandColor}, #0f172a)`,
                  }}
                >
                  {coverSrc && (
                    <img
                      src={coverSrc}
                      alt={displayName}
                      className="w-full h-full object-cover block"
                    />
                  )}
                </div>

                <div
                  className={`p-3.5 flex gap-3 ${
                    isMobileFrame
                      ? 'flex-col items-start'
                      : 'flex-col sm:flex-row sm:items-center sm:justify-between'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {logoSrc ? (
                      <img
                        src={logoSrc}
                        alt={displayName}
                        className="w-14 h-14 rounded-2xl object-cover border-2 border-white shadow-sm bg-slate-200 shrink-0"
                      />
                    ) : (
                      <div
                        className="w-14 h-14 rounded-2xl border-2 border-white shadow-sm bg-slate-100 flex items-center justify-center font-extrabold text-lg shrink-0 select-none"
                        style={{ color: brandColor }}
                      >
                        {displayName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <h3 className="text-[17px] font-extrabold text-slate-900 leading-tight break-words">
                        {displayName}
                      </h3>
                      <p className="text-xs text-slate-600 mt-0.5 break-words">{displayTagline}</p>
                      <div className="text-[11px] text-slate-500 mt-1 break-words">
                        {displayCity}
                        {business.addressText.trim() ? ` · ${business.addressText.trim()}` : ''} ·{' '}
                        {displayCountry}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2 w-full sm:w-auto shrink-0">
                    {hasPhoneDigits ? (
                      <span className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold flex-1 sm:flex-none select-none">
                        <MessageCircle className="w-3.5 h-3.5 shrink-0" />
                        Contacter sur WhatsApp
                      </span>
                    ) : (
                      <span className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-dashed border-emerald-400 text-emerald-700 text-[10px] font-semibold flex-1 sm:flex-none">
                        <MessageCircle className="w-3 h-3 shrink-0" />
                        Ajoutez un n° WhatsApp
                      </span>
                    )}
                    {hasCallPhone && (
                      <span className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold select-none">
                        <Phone className="w-3.5 h-3.5 shrink-0" />
                        Appeler
                      </span>
                    )}
                  </div>
                </div>

                {business.description.trim() && (
                  <div className="px-3.5 pb-3.5 text-xs text-slate-700 leading-relaxed break-words">
                    {business.description.trim()}
                  </div>
                )}
              </section>

              {/* Delivery & Pickup Bar */}
              <section className="bg-white border border-slate-200 rounded-2xl px-3 py-2 flex flex-wrap gap-1.5 items-center">
                {deliveryPills.map((pill, i) => (
                  <span
                    key={`${pill}-${i}`}
                    style={i === 0 ? { color: brandColor } : undefined}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold ${
                      i === 0 ? 'bg-emerald-50' : 'bg-slate-100 text-slate-700'
                    }`}
                  >
                    {i === 0 && <Truck className="w-3 h-3 shrink-0" />}
                    {pill}
                  </span>
                ))}
              </section>

              {/* Hybrid: Direct Featured Rail when catalog > 4 */}
              {directFeatured.length > 0 && (
                <section className="space-y-2">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs font-extrabold text-slate-900">Sélection en direct</span>
                    <span className="text-[10px] text-slate-500">En 1 appui WhatsApp</span>
                  </div>
                  <div className="flex gap-2.5 overflow-x-auto pb-1">
                    {directFeatured.map((item) => (
                      <div key={`feat-${item.id}`} className="w-[210px] shrink-0">
                        <LocalStorefrontProductCardPreview
                          item={item}
                          brandColor={brandColor}
                          onTestCartAdd={handleTestCartAdd}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Catalog search & filters */}
              {previewItems.length >= 3 && (
                <div className="space-y-1.5">
                  <div className="relative">
                    <Search className="w-3 h-3 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="Rechercher un article, service…"
                      className="w-full rounded-xl border border-slate-200 bg-white pl-7 pr-2.5 py-1.5 text-[11px] text-slate-800 placeholder:text-slate-400"
                    />
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {[
                      { id: 'all', label: `Tout (${previewItems.length})` },
                      { id: 'product', label: 'Produits' },
                      { id: 'service', label: 'Services' },
                      { id: 'offer', label: 'Offres' },
                      { id: 'promo', label: 'Promos' },
                    ].map((tab) => {
                      const active = catFilter === tab.id;
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setCatFilter(tab.id as typeof catFilter)}
                          style={active ? { backgroundColor: brandColor, borderColor: brandColor } : undefined}
                          className={`px-2.5 py-1 rounded-full text-[10px] font-bold border cursor-pointer ${
                            active ? 'text-white' : 'bg-white border-slate-200 text-slate-600'
                          }`}
                        >
                          {tab.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Catalog grid */}
              <section
                aria-label="Aperçu catalogue"
                className={`grid gap-2.5 ${
                  isMobileFrame ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                }`}
              >
                {filteredItems.length > 0 ? (
                  filteredItems.slice(0, 6).map((item) => (
                    <LocalStorefrontProductCardPreview
                      key={item.id}
                      item={item}
                      brandColor={brandColor}
                      onTestCartAdd={handleTestCartAdd}
                    />
                  ))
                ) : (
                  <div className="col-span-full p-4 rounded-2xl bg-white border border-dashed border-slate-300 text-center text-[11px] text-slate-500">
                    {previewItems.length > 0
                      ? 'Aucun article dans ce filtre.'
                      : `Ajoutez vos premiers produits dans le formulaire pour qu’ils apparaissent directement ici.`}
                  </div>
                )}
              </section>
              {filteredItems.length > 6 && (
                <div className="text-center text-[10px] text-slate-500">
                  + {filteredItems.length - 6} autre(s) article(s) affiché(s) sur la vitrine publiée
                </div>
              )}

              {/* Simulated sticky mini-cart bar & interactive drawer preview */}
              {demoCartCount > 0 && (
                <div className="sticky bottom-1 space-y-2 z-10">
                  {demoCartOpen && (
                    <div className="rounded-2xl bg-white border border-slate-200 shadow-xl p-3 space-y-2.5 text-slate-900">
                      <div className="flex items-center justify-between border-b border-slate-100 pb-1.5">
                        <span className="text-[11px] font-extrabold flex items-center gap-1.5">
                          <ShoppingBag className="w-3.5 h-3.5 text-emerald-600" />
                          Aperçu Mini-Panier WhatsApp
                        </span>
                        <button
                          type="button"
                          onClick={() => setDemoCartOpen(false)}
                          className="p-1 rounded-lg hover:bg-slate-100 text-slate-500 cursor-pointer"
                          aria-label="Fermer l’aperçu panier"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="space-y-1.5 max-h-36 overflow-y-auto">
                        {demoCartItems.map((ci) => {
                          const optsText = Object.entries(ci.selectedChoices)
                            .map(([k, v]) => `${k}: ${v}`)
                            .join(' · ');
                          return (
                            <div
                              key={ci.key}
                              className="flex items-center justify-between gap-2 text-[11px] border-b border-slate-100 pb-1.5"
                            >
                              <div className="min-w-0">
                                <div className="font-bold truncate">{ci.title}</div>
                                {optsText && <div className="text-[10px] text-slate-500 truncate">{optsText}</div>}
                                <div className="text-[10px] font-semibold" style={{ color: brandColor }}>
                                  {ci.priceMinor > 0
                                    ? `${(ci.priceMinor * ci.qty).toLocaleString('fr-FR')} ${business.currency || 'XOF'}`
                                    : 'Sur devis'}
                                </div>
                              </div>
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDemoCartItems((prev) =>
                                      prev
                                        .map((row) => (row.key === ci.key ? { ...row, qty: row.qty - 1 } : row))
                                        .filter((row) => row.qty > 0)
                                    )
                                  }
                                  className="w-5 h-5 rounded-md border border-slate-200 bg-slate-50 font-bold text-slate-700 cursor-pointer"
                                >
                                  -
                                </button>
                                <span className="w-4 text-center font-bold tabular-nums">{ci.qty}</span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDemoCartItems((prev) =>
                                      prev.map((row) =>
                                        row.key === ci.key ? { ...row, qty: Math.min(99, row.qty + 1) } : row
                                      )
                                    )
                                  }
                                  className="w-5 h-5 rounded-md border border-slate-200 bg-slate-50 font-bold text-slate-700 cursor-pointer"
                                >
                                  +
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {(dMode === 'both' || dMode === 'national_shipping') && (
                        <div className="flex gap-1.5">
                          <button
                            type="button"
                            onClick={() => setDemoFulfillment('delivery')}
                            className={`flex-1 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                              effectiveFulfillment === 'delivery'
                                ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                                : 'bg-slate-50 border-slate-200 text-slate-600'
                            }`}
                          >
                            Livraison
                          </button>
                          <button
                            type="button"
                            onClick={() => setDemoFulfillment('pickup')}
                            className={`flex-1 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                              effectiveFulfillment === 'pickup'
                                ? 'bg-emerald-50 border-emerald-500 text-emerald-800'
                                : 'bg-slate-50 border-slate-200 text-slate-600'
                            }`}
                          >
                            Retrait sur place
                          </button>
                        </div>
                      )}

                      <div className="flex items-center justify-between text-[11px] bg-slate-50 rounded-xl px-2.5 py-2">
                        <div>
                          <div className="text-[10px] text-slate-500">
                            {effectiveFulfillment === 'delivery'
                              ? appliedDemoDeliveryFee > 0
                                ? `Livraison : +${appliedDemoDeliveryFee.toLocaleString('fr-FR')} ${business.currency || 'XOF'}`
                                : 'Livraison offerte'
                              : 'Retrait gratuit sur place'}
                          </div>
                          <div className="font-extrabold text-slate-900">
                            Total :{' '}
                            {demoCartGrandTotal > 0
                              ? `${demoCartGrandTotal.toLocaleString('fr-FR')} ${business.currency || 'XOF'}`
                              : 'Sur devis'}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setDemoCartItems([]);
                            setDemoCartOpen(false);
                          }}
                          className="px-2.5 py-1 rounded-lg border border-slate-200 bg-white text-[10px] font-bold text-slate-600 cursor-pointer"
                        >
                          Vider
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="rounded-2xl bg-slate-900 text-white px-3 py-2 flex items-center justify-between gap-2 shadow-lg">
                    <div className="flex items-center gap-2 text-[11px] font-bold min-w-0">
                      <ShoppingBag className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      <span className="truncate">
                        {demoCartCount} article(s) ·{' '}
                        {demoCartGrandTotal > 0
                          ? `${demoCartGrandTotal.toLocaleString('fr-FR')} ${business.currency || 'XOF'}`
                          : 'Sur devis'}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => setDemoCartOpen((v) => !v)}
                        className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-[10px] font-bold cursor-pointer"
                      >
                        {demoCartOpen ? 'Masquer' : 'Voir panier'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDemoCartItems([]);
                          setDemoCartOpen(false);
                        }}
                        className="px-2 py-1 rounded-lg bg-slate-800 text-slate-200 text-[10px] font-bold cursor-pointer"
                      >
                        Vider
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Quote form preview */}
              <section className="bg-white border border-slate-200 rounded-2xl p-3.5 space-y-2">
                <h4 className="text-[13px] font-bold text-slate-900">
                  Demander un devis / disponibilité
                </h4>
                <div
                  className={`grid gap-2 ${
                    isMobileFrame ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                  }`}
                >
                  <div className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-[11px] text-slate-400">
                    Votre nom
                  </div>
                  <div className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-[11px] text-slate-400">
                    Votre téléphone / WhatsApp
                  </div>
                  <div className="rounded-lg border border-slate-300 bg-slate-50 px-2.5 py-2 text-[11px] text-slate-400">
                    Produit ou besoin précis
                  </div>
                  <div className="rounded-lg bg-slate-900 text-white px-2.5 py-2 text-[11px] font-bold text-center select-none">
                    Envoyer la demande
                  </div>
                </div>
              </section>

              <footer className="text-center pt-1 pb-0.5 text-[10px] text-slate-500">
                Vitrine locale propulsée par{' '}
                <span className="font-bold" style={{ color: brandColor }}>
                  WhatsAds
                </span>{' '}
                · Commande vérifiée WhatsApp
              </footer>
            </div>
          </div>
        ) : (
          <div className="space-y-3 max-w-[440px] mx-auto">
            {/* WhatsApp share card */}
            <div className="rounded-2xl bg-[#d9fdd3] p-3 border border-emerald-200 shadow-sm space-y-1.5">
              <div className="text-[10px] font-bold text-emerald-900 uppercase tracking-wide flex items-center gap-1">
                <MessageCircle className="w-3 h-3" />
                Aperçu partagé sur WhatsApp
              </div>
              <div className="rounded-xl overflow-hidden bg-white border border-emerald-200/80">
                {shareImage ? (
                  <img
                    src={shareImage}
                    alt={seoTitle}
                    className="w-full h-36 object-cover block"
                  />
                ) : (
                  <div
                    className="w-full h-24 flex items-center justify-center text-white font-extrabold text-xl"
                    style={{ background: `linear-gradient(135deg, ${brandColor}, #0f172a)` }}
                  >
                    {displayName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="p-2.5 space-y-0.5">
                  <div className="text-[12px] font-bold text-slate-900 line-clamp-2">
                    {seoTitle}
                  </div>
                  <div className="text-[11px] text-slate-600 line-clamp-2">{seoDesc}</div>
                  <div className="text-[10px] text-slate-400 truncate pt-0.5">{originHost}</div>
                </div>
              </div>
              <div className="text-[11px] text-emerald-950 font-mono truncate">
                https://{originHost}/vitrine/{effectiveSlug}
              </div>
            </div>

            {/* Google search snippet */}
            <div className="rounded-2xl bg-white p-3.5 border border-slate-200 shadow-sm space-y-1.5">
              <div className="text-[10px] font-bold text-slate-500 uppercase tracking-wide flex items-center gap-1">
                <Globe className="w-3 h-3" />
                Aperçu résultat Google (SEO)
              </div>
              <div className="flex items-center gap-2 pt-0.5 min-w-0">
                <span
                  className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-extrabold text-white shrink-0"
                  style={{ backgroundColor: brandColor }}
                >
                  {displayName.slice(0, 1).toUpperCase()}
                </span>
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold text-slate-800 truncate">
                    {displayName}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate">
                    https://{originHost} › vitrine › {effectiveSlug}
                  </div>
                </div>
              </div>
              <div className="text-[14px] font-semibold text-blue-700 leading-snug line-clamp-2">
                {seoTitle}
              </div>
              <p className="text-[11px] text-slate-600 leading-relaxed line-clamp-2">{seoDesc}</p>
            </div>
          </div>
        )}
      </div>

      {/* Confidentiality reassurance */}
      <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-[10px] text-slate-500 dark:text-slate-400">
        Vue client publique : livraison, options produits et mini-panier WhatsApp inclus — aucune commission n’apparaît ici.
      </div>
    </div>
  );
}
