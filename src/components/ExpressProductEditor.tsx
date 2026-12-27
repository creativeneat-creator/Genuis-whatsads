import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ShoppingBag,
  Link2,
  Layers,
  Plus,
  Trash2,
  Globe,
  Bell,
  Sparkles,
  MessageCircle,
  Check,
  ChevronDown,
  ChevronUp,
  Package,
  Copy,
  Image as ImageIcon,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { uploadMediaFile } from '../lib/mediaUpload.ts';
import { stageMediaInLocalVault } from '../lib/draftMediaVault.ts';
import { StudioProtectedImage } from './ai-studio/StudioProtectedMedia.tsx';
import {
  ALL_EXPRESS_PAYMENT_METHODS,
  EXPRESS_PAYMENT_METHOD_LABELS,
  createDefaultExpressCheckoutConfig,
  formatExpressMoney,
  type ExpressBundleTier,
  type ExpressCheckoutConfig,
  type ExpressCheckoutMode,
  type ExpressDeliveryMode,
  type ExpressDestinationChannel,
  type ExpressPaymentMethodCode,
  type ExpressUpsellItem,
  type ExpressVariantGroup,
} from '../../shared/expressCheckout.ts';

interface ExpressTemplateProduct {
  id: string;
  businessId: string;
  businessName: string;
  clientId?: string | null;
  title: string;
  description: string;
  priceMinor: number;
  comparePriceMinor: number | null;
  currency: string;
  imageUrl: string;
  options: ExpressVariantGroup[];
  deliveryNote: string;
  trackStock: boolean;
  stockQty: number | null;
  autoDisableStockOnZero: boolean;
  externalBuyUrl: string;
  bundleTiers: ExpressBundleTier[];
  paymentMethods: ExpressPaymentMethodCode[];
  warrantyNote: string;
  galleryUrls: string[];
  minQty: number;
  maxQty: number;
  lowStockThreshold: number;
  allowRestockAlert: boolean;
  reservationMinutes: number;
  upsellItems: ExpressUpsellItem[];
  restockWaitlistCount: number;
}

interface ExpressProductEditorProps {
  value?: ExpressCheckoutConfig;
  currency: string;
  destinationUrl: string;
  adMediaUrl?: string;
  adHeadline?: string;
  adBody?: string;
  campaignTitle?: string;
  clientId?: string;
  clientName?: string;
  onChange: (next: ExpressCheckoutConfig) => void;
  onDestinationUrlChange?: (url: string) => void;
  onOpenMediaPicker?: (target: 'express_main' | 'express_gallery') => void;
  stageInBrowserVault?: boolean;
}

const SectionToggle: React.FC<{
  title: string;
  subtitle?: string;
  icon?: React.ReactNode;
  open: boolean;
  onToggle: () => void;
  badge?: string;
}> = ({ title, subtitle, icon, open, onToggle, badge }) => (
  <button
    type="button"
    onClick={onToggle}
    aria-expanded={open}
    className="w-full flex items-center justify-between gap-2 text-left cursor-pointer group"
  >
    <div className="min-w-0 flex items-center gap-2">
      {icon}
      <div className="min-w-0">
        <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-2">
          <span className="truncate">{title}</span>
          {badge && (
            <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-200 text-[10px] font-semibold shrink-0">
              {badge}
            </span>
          )}
        </div>
        {subtitle && (
          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
            {subtitle}
          </div>
        )}
      </div>
    </div>
    <span className="w-7 h-7 rounded-lg bg-slate-100 dark:bg-slate-700/80 group-hover:bg-slate-200 dark:group-hover:bg-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-200 shrink-0 transition-colors">
      {open ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
    </span>
  </button>
);

export const ExpressProductEditor: React.FC<ExpressProductEditorProps> = ({
  value,
  currency,
  destinationUrl,
  adMediaUrl,
  adHeadline,
  adBody,
  campaignTitle,
  clientId,
  clientName,
  onChange,
  onDestinationUrlChange,
  onOpenMediaPicker,
  stageInBrowserVault = false,
}) => {
  const hasRealExternalUrl = Boolean(
    destinationUrl && destinationUrl.trim() && destinationUrl.trim() !== 'https://exemple-boutique.com'
  );

  const cfg = useMemo<ExpressCheckoutConfig>(() => {
    const base = createDefaultExpressCheckoutConfig(currency);
    if (!value) {
      return {
        ...base,
        externalLinkEnabled: hasRealExternalUrl,
      };
    }
    const isExp = Boolean(value.enabled && value.mode !== 'external_link');
    return {
      ...base,
      ...value,
      externalLinkEnabled:
        value.externalLinkEnabled !== undefined
          ? Boolean(value.externalLinkEnabled)
          : !isExp && hasRealExternalUrl,
      currency: value.currency || currency || 'XOF',
      variants: Array.isArray(value.variants) ? value.variants : [],
      bundleTiers: Array.isArray(value.bundleTiers) ? value.bundleTiers : [],
      paymentMethods:
        Array.isArray(value.paymentMethods) && value.paymentMethods.length > 0
          ? value.paymentMethods
          : base.paymentMethods,
      galleryUrls: Array.isArray(value.galleryUrls) ? value.galleryUrls : [],
      upsellItems: Array.isArray(value.upsellItems) ? value.upsellItems : [],
    };
  }, [value, currency, hasRealExternalUrl]);

  const galleryUrls = useMemo(() => cfg.galleryUrls || [], [cfg.galleryUrls]);
  const upsellItems = useMemo(() => cfg.upsellItems || [], [cfg.upsellItems]);

  const [sectionOpen, setSectionOpen] = useState(true);
  const [openSubs, setOpenSubs] = useState({
    product: true,
    contact: true,
    variants: false,
    stock: false,
    delivery: false,
    advanced: false,
  });

  const [templates, setTemplates] = useState<ExpressTemplateProduct[]>([]);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [galleryInput, setGalleryInput] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const isExpressActive = cfg.enabled && cfg.mode !== 'external_link';

  useEffect(() => {
    if (!isExpressActive) return;
    let alive = true;
    const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
    apiRequest<{ products: ExpressTemplateProduct[] }>(`/api/v1/local-commerce/express/my-products${qs}`)
      .then((res) => {
        if (!alive) return;
        setTemplates(Array.isArray(res.products) ? res.products : []);
      })
      .catch(() => {
        if (alive) setTemplates([]);
      });
    return () => {
      alive = false;
    };
  }, [isExpressActive, clientId]);

  const update = (patch: Partial<ExpressCheckoutConfig>) => {
    onChange({
      ...cfg,
      ...patch,
      currency: patch.currency || cfg.currency || currency || 'XOF',
    });
  };

  const toggleSub = (key: keyof typeof openSubs) => {
    setOpenSubs((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const isExternalLinkActive = !isExpressActive && Boolean(cfg.externalLinkEnabled);

  const setMode = (mode: ExpressCheckoutMode) => {
    if (mode === 'external_link') {
      if (isExternalLinkActive) {
        update({ enabled: false, externalLinkEnabled: false, mode: 'external_link' });
      } else {
        update({ enabled: false, externalLinkEnabled: true, mode: 'external_link' });
      }
      return;
    }
    if (isExpressActive && cfg.mode === mode) {
      update({ enabled: false });
      return;
    }
    update({
      enabled: true,
      externalLinkEnabled: mode === 'hybrid' ? true : false,
      mode,
      externalBuyUrl:
        cfg.externalBuyUrl ||
        (hasRealExternalUrl ? destinationUrl : ''),
    });
    setOpenSubs((prev) => ({ ...prev, product: true, contact: true }));
  };

  const handleImportTemplate = (tpl: ExpressTemplateProduct) => {
    update({
      enabled: true,
      mode: cfg.mode === 'external_link' ? 'instant_product' : cfg.mode,
      linkedBusinessId: tpl.businessId,
      linkedProductId: tpl.id,
      title: tpl.title,
      description: tpl.description,
      priceMinor: tpl.priceMinor,
      comparePriceMinor: tpl.comparePriceMinor,
      currency: tpl.currency || currency,
      imageUrl: tpl.imageUrl || cfg.imageUrl,
      galleryUrls: tpl.galleryUrls || [],
      variants: tpl.options || [],
      deliveryDelayLabel: tpl.deliveryNote || cfg.deliveryDelayLabel,
      trackStock: tpl.trackStock,
      stockQty: tpl.stockQty,
      autoDisableStockOnZero: tpl.autoDisableStockOnZero,
      externalBuyUrl: tpl.externalBuyUrl || cfg.externalBuyUrl,
      bundleTiers: tpl.bundleTiers || [],
      paymentMethods: tpl.paymentMethods?.length ? tpl.paymentMethods : cfg.paymentMethods,
      warrantyNote: tpl.warrantyNote || cfg.warrantyNote,
      minQty: tpl.minQty || 1,
      maxQty: tpl.maxQty || 10,
      lowStockThreshold: tpl.lowStockThreshold ?? 5,
      allowRestockAlert: tpl.allowRestockAlert !== false,
      reservationMinutes: tpl.reservationMinutes ?? 15,
      upsellItems: tpl.upsellItems || [],
    });
  };

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      let url = '';
      if (stageInBrowserVault) {
        const staged = await stageMediaInLocalVault(file);
        url = staged.vaultUrl;
      } else {
        const uploaded = await uploadMediaFile(file, 'storefronts', { commitMode: 'permanent' });
        url = uploaded.publicStreamUrl || uploaded.secureUrl || '';
      }
      if (!url) throw new Error('Impossible d’ajouter cette image, veuillez réessayer.');
      if (!cfg.imageUrl) {
        update({ imageUrl: url });
      } else {
        update({ galleryUrls: [...galleryUrls, url].slice(0, 6) });
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Échec de l’envoi de l’image.');
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const addVariantGroup = () => {
    const next: ExpressVariantGroup = {
      groupLabel: cfg.variants.length === 0 ? 'Taille' : 'Couleur',
      choices: [{ label: '' }, { label: '' }],
    };
    update({ variants: [...cfg.variants, next].slice(0, 4) });
    setOpenSubs((prev) => ({ ...prev, variants: true }));
  };

  const updateVariantGroup = (idx: number, patch: Partial<ExpressVariantGroup>) => {
    const copy = cfg.variants.map((g, i) => (i === idx ? { ...g, ...patch } : g));
    update({ variants: copy });
  };

  const removeVariantGroup = (idx: number) => {
    update({ variants: cfg.variants.filter((_, i) => i !== idx) });
  };

  const addBundleTier = () => {
    const next: ExpressBundleTier = { minQty: 2, discountPercent: 10, freeDelivery: false };
    update({ bundleTiers: [...cfg.bundleTiers, next].slice(0, 4) });
  };

  const addUpsellItem = () => {
    const next: ExpressUpsellItem = {
      id: `up_${Date.now().toString(36)}`,
      title: '',
      priceMinor: 0,
    };
    update({ upsellItems: [...upsellItems, next].slice(0, 4) });
  };

  const togglePaymentMethod = (code: ExpressPaymentMethodCode) => {
    const has = cfg.paymentMethods.includes(code);
    const next = has
      ? cfg.paymentMethods.filter((c) => c !== code)
      : [...cfg.paymentMethods, code];
    update({ paymentMethods: next.length > 0 ? next : [code] });
  };

  const collapsedSummary = isExpressActive
    ? `${cfg.title || 'Produit sans nom'} · ${formatExpressMoney(cfg.priceMinor || 0, cfg.currency || currency)} · ${
        cfg.destinationChannel === 'external_url'
          ? 'Site externe'
          : cfg.destinationChannel === 'both'
          ? 'WhatsApp + Site'
          : 'WhatsApp'
      }`
    : isExternalLinkActive
    ? hasRealExternalUrl
      ? `Lien externe · ${destinationUrl}`
      : 'Lien externe activé (à renseigner)'
    : 'Aucune option activée (optionnel)';

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-900/40 p-4 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => setSectionOpen((v) => !v)}
          aria-expanded={sectionOpen}
          className="flex-1 min-w-0 flex items-start justify-between gap-3 text-left cursor-pointer group"
        >
          <div className="min-w-0">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white flex flex-wrap items-center gap-2">
              <ShoppingBag className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Destination &amp; Produit Express</span>
              {isExpressActive && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 text-[10px] font-bold">
                  <Sparkles className="w-3 h-3" />
                  Vente directe active
                </span>
              )}
              {isExternalLinkActive && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300 text-[10px] font-bold">
                  <Link2 className="w-3 h-3" />
                  Lien externe actif
                </span>
              )}
              {clientName && (
                <span className="px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-200 text-[10px] font-bold">
                  Client : {clientName}
                </span>
              )}
            </h4>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">
              {sectionOpen
                ? 'Activez un lien externe ou une fiche d’achat produit selon votre besoin. Rien n’est exigé tant que l’option n’est pas activée.'
                : collapsedSummary}
            </p>
          </div>
          <span className="w-8 h-8 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 group-hover:bg-slate-100 flex items-center justify-center text-slate-600 dark:text-slate-200 shrink-0">
            {sectionOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </span>
        </button>
      </div>

      {sectionOpen && (
        <div className="space-y-4">
          {!isExpressActive && !isExternalLinkActive && (
            <div className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-white/80 dark:bg-slate-800/60 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
              Cliquez sur une carte ci-dessous pour l’activer. Tant qu’aucune option n’est activée, aucune alerte produit ou lien ne s’affiche dans l’aperçu.
            </div>
          )}

          {/* 3-Mode Activation Cards (Click to activate / click again to deactivate) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                {
                  id: 'external_link' as ExpressCheckoutMode,
                  icon: Link2,
                  title: 'Lien externe classique',
                  desc: 'Redirection directe vers votre site ou WhatsApp.',
                },
                {
                  id: 'instant_product' as ExpressCheckoutMode,
                  icon: ShoppingBag,
                  title: 'Produit Express (sans site)',
                  desc: 'Fiche produit interactive + quantité + commande directe.',
                },
                {
                  id: 'hybrid' as ExpressCheckoutMode,
                  icon: Layers,
                  title: 'Hybride (Fiche + Lien)',
                  desc: 'Commande WhatsApp rapide ET bouton vers votre site.',
                },
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              const active =
                m.id === 'external_link'
                  ? isExternalLinkActive
                  : isExpressActive && cfg.mode === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setMode(m.id)}
                  className={`text-left p-3 rounded-xl border transition-all cursor-pointer ${
                    active
                      ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 ring-1 ring-emerald-500/30'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white min-w-0">
                      <Icon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
                      <span className="truncate">{m.title}</span>
                    </div>
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold shrink-0 ${
                        active
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-700 text-slate-500 dark:text-slate-300'
                      }`}
                    >
                      {active ? 'Actif' : 'Inactif'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">{m.desc}</p>
                </button>
              );
            })}
          </div>

          {/* Mode: External Link (only shown when explicitly activated) */}
          {isExternalLinkActive && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Lien de destination (site web ou WhatsApp)
                </label>
                <button
                  type="button"
                  onClick={() => update({ enabled: false, externalLinkEnabled: false, mode: 'external_link' })}
                  className="text-[11px] font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
                >
                  Désactiver
                </button>
              </div>
              <input
                type="url"
                value={destinationUrl === 'https://exemple-boutique.com' ? '' : destinationUrl}
                onChange={(e) => onDestinationUrlChange?.(e.target.value)}
                placeholder="https://votre-boutique.com ou https://wa.me/..."
                className="w-full text-sm border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-3 py-2"
              />
            </div>
          )}

          {/* Mode: Instant Product or Hybrid (Full width, live preview unified in right column!) */}
          {isExpressActive && (
            <div className="space-y-3">
              {/* Quick import */}
              {(templates.length > 0 || adMediaUrl) && (
                <div className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-2.5">
                  {templates.length > 0 && (
                    <select
                      defaultValue=""
                      onChange={(e) => {
                        const found = templates.find((t) => t.id === e.target.value);
                        if (found) handleImportTemplate(found);
                        e.target.value = '';
                      }}
                      className="text-xs border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-2.5 py-1.5 flex-1 min-w-[200px]"
                    >
                      <option value="">
                        {clientName
                          ? `Importer un produit de ${clientName} (${templates.length})...`
                          : `Importer depuis mes produits existants (${templates.length})...`}
                      </option>
                      {templates.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} — {formatExpressMoney(t.priceMinor, t.currency)} ({t.businessName})
                        </option>
                      ))}
                    </select>
                  )}
                  {adMediaUrl && (
                    <button
                      type="button"
                      onClick={() => update({ imageUrl: adMediaUrl })}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-semibold cursor-pointer"
                    >
                      <Copy className="w-3 h-3" />
                      Reprendre le visuel de l&apos;annonce
                    </button>
                  )}
                </div>
              )}

              {/* Sub-section: Core product info */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3.5 space-y-3">
                <SectionToggle
                  title="Informations du produit"
                  subtitle={
                    openSubs.product
                      ? undefined
                      : `${cfg.title || 'Non renseigné'} · ${formatExpressMoney(cfg.priceMinor || 0, cfg.currency || currency)}`
                  }
                  icon={<ImageIcon className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                  open={openSubs.product}
                  onToggle={() => toggleSub('product')}
                />
                {openSubs.product && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                          Nom du produit / offre *
                        </label>
                        <input
                          type="text"
                          value={cfg.title}
                          onChange={(e) => update({ title: e.target.value })}
                          placeholder="Ex : Sneakers Urban Pro — Édition Limitée"
                          className="w-full text-sm border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-3 py-2"
                        />
                        <label className="mt-2 flex items-start gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 px-3 py-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={Boolean(cfg.sameNameAsCampaign)}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              if (checked && !cfg.title.trim() && (adHeadline || campaignTitle)) {
                                update({
                                  sameNameAsCampaign: true,
                                  title: (adHeadline || campaignTitle || '').trim(),
                                });
                              } else {
                                update({ sameNameAsCampaign: checked });
                              }
                            }}
                            className="mt-0.5 rounded border-slate-300 text-emerald-600"
                          />
                          <div className="min-w-0">
                            <span className="block text-xs font-semibold text-slate-800 dark:text-slate-100">
                              Le nom de la campagne / de l’annonce est le même que le nom du produit
                            </span>
                            <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                              {cfg.sameNameAsCampaign
                                ? 'Le titre de votre annonce suivra automatiquement le nom du produit.'
                                : campaignTitle || adHeadline
                                ? `Les deux restent séparés : votre annonce garde « ${adHeadline || campaignTitle} » et la fiche d’achat met le produit en avant avec le nom de la campagne en petit.`
                                : 'Décoché : le nom du produit ne remplace jamais le nom de la campagne ni le titre de votre annonce.'}
                            </span>
                          </div>
                        </label>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                          Prix unitaire ({cfg.currency || currency}) *
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={cfg.priceMinor || ''}
                          onChange={(e) =>
                            update({ priceMinor: Math.max(0, Math.round(Number(e.target.value || 0))) })
                          }
                          placeholder="15000"
                          className="w-full text-sm border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-3 py-2"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                          Prix barré / avant promo (optionnel)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={cfg.comparePriceMinor ?? ''}
                          onChange={(e) =>
                            update({
                              comparePriceMinor:
                                e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))),
                            })
                          }
                          placeholder="22000"
                          className="w-full text-sm border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-3 py-2"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200 mb-1">
                        Description courte &amp; arguments clés
                      </label>
                      <textarea
                        rows={2}
                        value={cfg.description}
                        onChange={(e) => update({ description: e.target.value })}
                        placeholder="Matière, caractéristiques, contenu du lot, délai d’expédition..."
                        className="w-full text-sm border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-3 py-2"
                      />
                    </div>

                    {/* Unified Media Button (replaces Uploader photo) */}
                    <div className="space-y-2">
                      <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                        Photo principale et galerie
                      </label>
                      <div className="flex flex-wrap items-center gap-2">
                        <input
                          type="url"
                          value={cfg.imageUrl}
                          onChange={(e) => update({ imageUrl: e.target.value })}
                          placeholder="Coller un lien d’image ou cliquez sur Média"
                          className="flex-1 min-w-[180px] text-xs border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-3 py-2"
                        />
                        <input
                          ref={fileRef}
                          type="file"
                          accept="image/*"
                          onChange={handleImageUpload}
                          className="hidden"
                        />
                        <button
                          type="button"
                          disabled={uploading}
                          onClick={() => {
                            if (onOpenMediaPicker) {
                              onOpenMediaPicker('express_main');
                            } else {
                              fileRef.current?.click();
                            }
                          }}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer shrink-0 transition-colors"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                          {uploading ? 'Ajout...' : 'Média'}
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Si vous ajoutez une photo produit ici, elle est aussi utilisée automatiquement pour l’aperçu de votre annonce.
                      </p>
                      {uploadError && <p className="text-[11px] text-rose-600">{uploadError}</p>}
                      {(cfg.imageUrl || galleryUrls.length > 0) && (
                        <div className="flex flex-wrap items-center gap-2 pt-1">
                          {cfg.imageUrl && (
                            <div className="relative">
                              <StudioProtectedImage
                                src={cfg.imageUrl}
                                alt="Principale"
                                className="w-14 h-14 rounded-lg object-cover border-2 border-emerald-500"
                              />
                              <button
                                type="button"
                                onClick={() => update({ imageUrl: '' })}
                                className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] flex items-center justify-center cursor-pointer"
                                title="Retirer cette photo"
                              >
                                ×
                              </button>
                            </div>
                          )}
                          {galleryUrls.map((g, i) => (
                            <div key={i} className="relative">
                              <StudioProtectedImage
                                src={g}
                                alt={`Photo ${i + 2}`}
                                className="w-14 h-14 rounded-lg object-cover border border-slate-300"
                              />
                              <button
                                type="button"
                                onClick={() => update({ galleryUrls: galleryUrls.filter((_, idx) => idx !== i) })}
                                className="absolute -top-1.5 -right-1.5 w-4 h-4 rounded-full bg-rose-600 text-white text-[10px] flex items-center justify-center cursor-pointer"
                                title="Retirer cette photo"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                      {galleryUrls.length < 6 && (
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="url"
                            value={galleryInput}
                            onChange={(e) => setGalleryInput(e.target.value)}
                            placeholder="Ajouter un lien d’image supplémentaire"
                            className="flex-1 min-w-[160px] text-[11px] border border-slate-200 dark:border-slate-700 dark:bg-slate-900 rounded-lg px-2.5 py-1.5"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const trimmed = galleryInput.trim();
                              if (trimmed) {
                                update({ galleryUrls: [...galleryUrls, trimmed].slice(0, 6) });
                                setGalleryInput('');
                              } else if (onOpenMediaPicker) {
                                onOpenMediaPicker('express_gallery');
                              } else {
                                fileRef.current?.click();
                              }
                            }}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-600 text-[11px] font-semibold hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
                          >
                            + Ajouter photo
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* Sub-section: Destination channel */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3.5 space-y-3">
                <SectionToggle
                  title="Destination de la commande & contact vendeur"
                  subtitle={
                    openSubs.contact
                      ? undefined
                      : `${
                          cfg.destinationChannel === 'external_url'
                            ? 'Site externe'
                            : cfg.destinationChannel === 'both'
                            ? 'WhatsApp + Site'
                            : 'WhatsApp direct'
                        }${cfg.whatsappNumber ? ` · ${cfg.whatsappNumber}` : ''}`
                  }
                  icon={<MessageCircle className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                  open={openSubs.contact}
                  onToggle={() => toggleSub('contact')}
                />
                {openSubs.contact && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      {(
                        [
                          { id: 'whatsapp', label: 'WhatsApp direct' },
                          { id: 'external_url', label: 'Lien d’achat externe' },
                          { id: 'both', label: 'WhatsApp + Site' },
                        ] as Array<{ id: ExpressDestinationChannel; label: string }>
                      ).map((ch) => (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => update({ destinationChannel: ch.id })}
                          className={`px-2.5 py-2 rounded-lg border text-xs font-semibold cursor-pointer ${
                            cfg.destinationChannel === ch.id
                              ? 'border-emerald-600 bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                              : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {ch.label}
                        </button>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                          Numéro WhatsApp vendeur (format international)
                        </label>
                        <input
                          type="tel"
                          value={cfg.whatsappNumber}
                          onChange={(e) => update({ whatsappNumber: e.target.value })}
                          placeholder="Ex : +229 01 97 00 00 00 ou +33 6 12 34 56 78"
                          className="w-full text-xs border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-3 py-2"
                        />
                      </div>
                      {(cfg.destinationChannel === 'external_url' ||
                        cfg.destinationChannel === 'both' ||
                        cfg.mode === 'hybrid') && (
                        <div>
                          <label className="block text-[11px] font-semibold text-slate-700 dark:text-slate-300 mb-1">
                            Lien d&apos;achat externe (optionnel)
                          </label>
                          <input
                            type="url"
                            value={cfg.externalBuyUrl}
                            onChange={(e) => {
                              update({ externalBuyUrl: e.target.value });
                              onDestinationUrlChange?.(e.target.value);
                            }}
                            placeholder="https://boutique.com/produit"
                            className="w-full text-xs border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-3 py-2"
                          />
                        </div>
                      )}
                    </div>
                    {(cfg.destinationChannel === 'external_url' || cfg.destinationChannel === 'both') && (
                      <label className="inline-flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={cfg.passParamsToExternal}
                          onChange={(e) => update({ passParamsToExternal: e.target.checked })}
                        />
                        Transmettre automatiquement les détails de la commande (référence, quantité, choix et montant) à votre site externe
                      </label>
                    )}
                  </div>
                )}
              </div>

              {/* Sub-section: Variants */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3.5 space-y-2.5">
                <SectionToggle
                  title="Variantes (Taille, Couleur, Modèle, Capacité...)"
                  badge={cfg.variants.length > 0 ? `${cfg.variants.length} groupe(s)` : 'Optionnel'}
                  open={openSubs.variants}
                  onToggle={() => toggleSub('variants')}
                />
                {openSubs.variants && (
                  <div className="space-y-2.5 pt-1">
                    {cfg.variants.length < 4 && (
                      <button
                        type="button"
                        onClick={addVariantGroup}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-700 hover:bg-slate-200 text-[11px] font-bold cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        Ajouter un groupe
                      </button>
                    )}
                    {cfg.variants.length === 0 && (
                      <p className="text-[11px] text-slate-500">
                        Aucune variante (produit unique). Ajoutez par exemple Taille (S, M, L) ou Couleur (Noir, Blanc).
                      </p>
                    )}
                    {cfg.variants.map((grp, gIdx) => (
                      <div key={gIdx} className="rounded-lg border border-slate-200 dark:border-slate-700 p-2.5 space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={grp.groupLabel}
                            onChange={(e) => updateVariantGroup(gIdx, { groupLabel: e.target.value })}
                            placeholder="Nom (ex : Taille, Couleur)"
                            className="flex-1 text-xs font-semibold border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-2.5 py-1.5"
                          />
                          <button
                            type="button"
                            onClick={() => removeVariantGroup(gIdx)}
                            className="p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                            title="Supprimer ce groupe"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="space-y-1.5">
                          {grp.choices.map((ch, cIdx) => (
                            <div key={cIdx} className="flex flex-wrap items-center gap-1.5">
                              <input
                                type="text"
                                value={ch.label}
                                onChange={(e) => {
                                  const nextChoices = grp.choices.map((x, idx) =>
                                    idx === cIdx ? { ...x, label: e.target.value } : x
                                  );
                                  updateVariantGroup(gIdx, { choices: nextChoices });
                                }}
                                placeholder="Option (ex : L, Noir, 128 Go)"
                                className="flex-1 min-w-[110px] text-[11px] border border-slate-200 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1"
                              />
                              <input
                                type="number"
                                min={0}
                                value={ch.priceMinor ?? ''}
                                onChange={(e) => {
                                  const nextChoices = grp.choices.map((x, idx) =>
                                    idx === cIdx
                                      ? {
                                          ...x,
                                          priceMinor:
                                            e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))),
                                        }
                                      : x
                                  );
                                  updateVariantGroup(gIdx, { choices: nextChoices });
                                }}
                                placeholder="Prix opt."
                                className="w-24 text-[11px] border border-slate-200 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1"
                              />
                              <input
                                type="number"
                                min={0}
                                value={ch.stockQty ?? ''}
                                onChange={(e) => {
                                  const nextChoices = grp.choices.map((x, idx) =>
                                    idx === cIdx
                                      ? {
                                          ...x,
                                          stockQty:
                                            e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))),
                                        }
                                      : x
                                  );
                                  updateVariantGroup(gIdx, { choices: nextChoices });
                                }}
                                placeholder="Stock opt."
                                className="w-20 text-[11px] border border-slate-200 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const nextChoices = grp.choices.filter((_, idx) => idx !== cIdx);
                                  updateVariantGroup(gIdx, { choices: nextChoices });
                                }}
                                className="text-slate-400 hover:text-rose-500 px-1 cursor-pointer"
                              >
                                ×
                              </button>
                            </div>
                          ))}
                          <button
                            type="button"
                            onClick={() => updateVariantGroup(gIdx, { choices: [...grp.choices, { label: '' }].slice(0, 20) })}
                            className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            + Ajouter une option
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Sub-section: Living Stock & Alert Rule */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3.5 space-y-3">
                <SectionToggle
                  title="Quantité & stock réel"
                  badge={cfg.trackStock ? `Stock : ${cfg.stockQty ?? 0}` : 'Illimité'}
                  icon={<Package className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                  open={openSubs.stock}
                  onToggle={() => toggleSub('stock')}
                />
                {openSubs.stock && (
                  <div className="space-y-3 pt-1">
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cfg.trackStock}
                        onChange={(e) => update({ trackStock: e.target.checked })}
                      />
                      Suivre le stock réel disponible
                    </label>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      {cfg.trackStock && (
                        <div>
                          <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                            Stock disponible
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={cfg.stockQty ?? ''}
                            onChange={(e) =>
                              update({
                                stockQty:
                                  e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))),
                              })
                            }
                            placeholder="Ex : 20"
                            className="w-full text-xs border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-2.5 py-1.5"
                          />
                        </div>
                      )}
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Quantité min
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={50}
                          value={cfg.minQty}
                          onChange={(e) => update({ minQty: Math.max(1, Math.min(50, Number(e.target.value || 1))) })}
                          className="w-full text-xs border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-2.5 py-1.5"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Quantité max
                        </label>
                        <input
                          type="number"
                          min={1}
                          max={100}
                          value={cfg.maxQty}
                          onChange={(e) =>
                            update({ maxQty: Math.max(cfg.minQty, Math.min(100, Number(e.target.value || 10))) })
                          }
                          className="w-full text-xs border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-2.5 py-1.5"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Maintien du panier
                        </label>
                        <select
                          value={cfg.reservationMinutes}
                          onChange={(e) => update({ reservationMinutes: Number(e.target.value) })}
                          className="w-full text-xs border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-2 py-1.5"
                        >
                          <option value={0}>Désactivé</option>
                          <option value={5}>5 min</option>
                          <option value={10}>10 min</option>
                          <option value={15}>15 min</option>
                          <option value={30}>30 min</option>
                        </select>
                      </div>
                    </div>

                    {cfg.trackStock && (
                      <div className="rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 p-2.5 space-y-2 text-[11px] text-amber-900 dark:text-amber-200">
                        <div className="flex items-start gap-2">
                          <Bell className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                          <span>
                            <strong>Important :</strong> lorsque le stock atteint 0, votre campagne <strong>reste active</strong> (elle n’est pas mise en pause automatiquement). Vous recevez une notification pour réapprovisionner.
                          </span>
                        </div>
                        <label className="flex items-start gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={cfg.autoDisableStockOnZero}
                            onChange={(e) => update({ autoDisableStockOnZero: e.target.checked })}
                            className="mt-0.5"
                          />
                          <span>
                            Désactiver automatiquement le suivi quantité/stock lorsque le stock atteint 0 (sinon, le bouton propose « Rupture — M&apos;alerter au réassort »).
                          </span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={cfg.allowRestockAlert}
                            onChange={(e) => update({ allowRestockAlert: e.target.checked })}
                          />
                          <span>Permettre aux clients de laisser leur WhatsApp ou e-mail pour être prévenus du retour en stock</span>
                        </label>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Sub-section: Delivery & International Payment */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3.5 space-y-3">
                <SectionToggle
                  title="Livraison & paiements internationaux"
                  badge={`${cfg.paymentMethods.length} mode(s)`}
                  icon={<Globe className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                  open={openSubs.delivery}
                  onToggle={() => toggleSub('delivery')}
                />
                {openSubs.delivery && (
                  <div className="space-y-3 pt-1">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Mode de remise
                        </label>
                        <select
                          value={cfg.deliveryMode}
                          onChange={(e) => update({ deliveryMode: e.target.value as ExpressDeliveryMode })}
                          className="w-full text-xs border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-2 py-1.5"
                        >
                          <option value="both">Livraison + Retrait</option>
                          <option value="delivery">Livraison uniquement</option>
                          <option value="pickup">Retrait en boutique</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Frais de livraison ({cfg.currency || currency})
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={cfg.deliveryFeeMinor || 0}
                          onChange={(e) =>
                            update({ deliveryFeeMinor: Math.max(0, Math.round(Number(e.target.value || 0))) })
                          }
                          className="w-full text-xs border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-2.5 py-1.5"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-1">
                          Offerte dès (optionnel)
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={cfg.deliveryFreeThresholdMinor ?? ''}
                          onChange={(e) =>
                            update({
                              deliveryFreeThresholdMinor:
                                e.target.value === '' ? null : Math.max(0, Math.round(Number(e.target.value))),
                            })
                          }
                          placeholder="Ex : 30000"
                          className="w-full text-xs border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-2.5 py-1.5"
                        />
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={cfg.deliveryDelayLabel}
                        onChange={(e) => update({ deliveryDelayLabel: e.target.value })}
                        placeholder="Délai (ex : Livraison 24–48h / Expédition internationale)"
                        className="text-xs border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-2.5 py-1.5"
                      />
                      <input
                        type="text"
                        value={cfg.warrantyNote}
                        onChange={(e) => update({ warrantyNote: e.target.value })}
                        placeholder="Garantie / Retour (ex : Échange gratuit 7 jours)"
                        className="text-xs border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded-lg px-2.5 py-1.5"
                      />
                    </div>
                    <div>
                      <div className="text-[10px] font-semibold text-slate-600 dark:text-slate-300 mb-1.5">
                        Modes de paiement acceptés (tous pays)
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {ALL_EXPRESS_PAYMENT_METHODS.map((code) => {
                          const active = cfg.paymentMethods.includes(code);
                          return (
                            <button
                              key={code}
                              type="button"
                              onClick={() => togglePaymentMethod(code)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold border cursor-pointer ${
                                active
                                  ? 'border-emerald-600 bg-emerald-600 text-white'
                                  : 'border-slate-300 dark:border-slate-600 text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              {active && <Check className="w-3 h-3" />}
                              {EXPRESS_PAYMENT_METHOD_LABELS[code].fr}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Sub-section: Offers by lot + Complementary items + Store sync */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 p-3.5 space-y-3">
                <SectionToggle
                  title="Offres par lot & articles complémentaires"
                  badge="Optionnel"
                  open={openSubs.advanced}
                  onToggle={() => toggleSub('advanced')}
                />
                {openSubs.advanced && (
                  <div className="space-y-4 pt-1 border-t border-slate-100 dark:border-slate-700">
                    {/* Quantity Discounts */}
                    <div className="space-y-2 pt-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                          Réductions par quantité
                        </span>
                        {cfg.bundleTiers.length < 4 && (
                          <button
                            type="button"
                            onClick={addBundleTier}
                            className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            + Ajouter un palier
                          </button>
                        )}
                      </div>
                      {cfg.bundleTiers.map((tier, idx) => (
                        <div key={idx} className="flex flex-wrap items-center gap-2 text-[11px]">
                          <span>Dès</span>
                          <input
                            type="number"
                            min={2}
                            value={tier.minQty}
                            onChange={(e) => {
                              const copy = cfg.bundleTiers.map((t, i) =>
                                i === idx ? { ...t, minQty: Math.max(2, Number(e.target.value || 2)) } : t
                              );
                              update({ bundleTiers: copy });
                            }}
                            className="w-14 border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1"
                          />
                          <span>unités : −</span>
                          <input
                            type="number"
                            min={1}
                            max={70}
                            value={tier.discountPercent}
                            onChange={(e) => {
                              const copy = cfg.bundleTiers.map((t, i) =>
                                i === idx
                                  ? { ...t, discountPercent: Math.max(0, Math.min(70, Number(e.target.value || 0))) }
                                  : t
                              );
                              update({ bundleTiers: copy });
                            }}
                            className="w-14 border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1"
                          />
                          <span>%</span>
                          <label className="inline-flex items-center gap-1 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(tier.freeDelivery)}
                              onChange={(e) => {
                                const copy = cfg.bundleTiers.map((t, i) =>
                                  i === idx ? { ...t, freeDelivery: e.target.checked } : t
                                );
                                update({ bundleTiers: copy });
                              }}
                            />
                            Livraison offerte
                          </label>
                          <button
                            type="button"
                            onClick={() => update({ bundleTiers: cfg.bundleTiers.filter((_, i) => i !== idx) })}
                            className="text-rose-500 cursor-pointer ml-auto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Complementary items */}
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-slate-700 dark:text-slate-200">
                          Articles complémentaires proposés avant commande
                        </span>
                        {upsellItems.length < 4 && (
                          <button
                            type="button"
                            onClick={addUpsellItem}
                            className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                          >
                            + Ajouter un article
                          </button>
                        )}
                      </div>
                      {upsellItems.map((up, idx) => (
                        <div key={up.id} className="flex flex-wrap items-center gap-2 text-[11px]">
                          <input
                            type="text"
                            value={up.title}
                            onChange={(e) => {
                              const copy = upsellItems.map((u, i) =>
                                i === idx ? { ...u, title: e.target.value } : u
                              );
                              update({ upsellItems: copy });
                            }}
                            placeholder="Ex : Emballage cadeau / Accessoire"
                            className="flex-1 min-w-[140px] border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1"
                          />
                          <input
                            type="number"
                            min={0}
                            value={up.priceMinor || ''}
                            onChange={(e) => {
                              const copy = upsellItems.map((u, i) =>
                                i === idx ? { ...u, priceMinor: Math.max(0, Math.round(Number(e.target.value || 0))) } : u
                              );
                              update({ upsellItems: copy });
                            }}
                            placeholder="Prix"
                            className="w-24 border border-slate-300 dark:border-slate-600 dark:bg-slate-900 rounded px-2 py-1"
                          />
                          <button
                            type="button"
                            onClick={() => update({ upsellItems: upsellItems.filter((_, i) => i !== idx) })}
                            className="text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>

                    {/* Storefront Sync */}
                    <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cfg.syncToStorefront !== false}
                        onChange={(e) => update({ syncToStorefront: e.target.checked })}
                      />
                      Retrouver ce produit, son stock et ses commandes dans mon espace Boutique
                    </label>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
