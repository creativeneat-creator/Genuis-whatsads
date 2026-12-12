export type StudioSourceFormat =
  | 'psd'
  | 'svg'
  | 'ai'
  | 'eps'
  | 'png'
  | 'jpg'
  | 'webp'
  | 'flux_ai';

export type StudioDecompositionMethod =
  | 'psd_layers'
  | 'svg_dom'
  | 'vector_pdf_eps'
  | 'local_4pass_ocr_inpaint'
  | 'negative_space_zones'
  | 'manual';

export type StudioLayerRole =
  | 'title'
  | 'subtitle'
  | 'price_badge'
  | 'cta_button'
  | 'logo_slot'
  | 'product_slot'
  | 'accent_shape'
  | 'decor_image';

export interface StudioEditableLayer {
  id: string;
  role: StudioLayerRole;
  label: string;
  xPct: number; // 0..100 (left edge % of canvas)
  yPct: number; // 0..100 (top edge % of canvas)
  wPct: number; // 4..100 (% width)
  hPct: number; // 3..100 (% height)
  rotationDeg?: number;
  text?: string;
  fontFamily?: string;
  fontSizePct?: number; // % of canvas height
  fontWeight?: 'normal' | 'semibold' | 'bold' | 'black';
  align?: 'left' | 'center' | 'right';
  color?: string; // #hex text or shape color
  bgColor?: string | null; // #hex optional container fill
  borderRadiusPct?: number;
  opacity?: number; // 0.1..1
  locked?: boolean;
  removable?: boolean;
  /** Optional small auto-trimmed transparent graphic sprite (WebP/PNG data URL or API URL) */
  assetDataUrl?: string;
  zIndex?: number;
}

export interface StudioDecomposedSceneMeta {
  sourceFormat: StudioSourceFormat;
  decompositionMethod: StudioDecompositionMethod;
  canvasWidth: number;
  canvasHeight: number;
  aspectRatio: '9:16' | '1:1' | '16:9';
  originalBytes?: number;
  optimizedBytes?: number;
  cleanPlateGenerated: boolean;
  layers: StudioEditableLayer[];
}

export const STUDIO_LAYER_ROLE_META: Record<
  StudioLayerRole,
  {
    labelFr: string;
    shortFr: string;
    borderClass: string;
    badgeBgClass: string;
    accentHex: string;
  }
> = {
  title: {
    labelFr: 'Titre principal',
    shortFr: 'Titre',
    borderClass: 'border-sky-400',
    badgeBgClass: 'bg-sky-500 text-white',
    accentHex: '#0ea5e9',
  },
  subtitle: {
    labelFr: 'Sous-titre / Accroche',
    shortFr: 'Texte',
    borderClass: 'border-indigo-400',
    badgeBgClass: 'bg-indigo-500 text-white',
    accentHex: '#6366f1',
  },
  price_badge: {
    labelFr: 'Prix / Badge promo',
    shortFr: 'Prix / Promo',
    borderClass: 'border-amber-400',
    badgeBgClass: 'bg-amber-500 text-slate-950',
    accentHex: '#f59e0b',
  },
  cta_button: {
    labelFr: 'Bouton d’action (CTA)',
    shortFr: 'Bouton CTA',
    borderClass: 'border-rose-400',
    badgeBgClass: 'bg-rose-500 text-white',
    accentHex: '#f43f5e',
  },
  logo_slot: {
    labelFr: 'Emplacement Logo',
    shortFr: 'Logo',
    borderClass: 'border-violet-400',
    badgeBgClass: 'bg-violet-600 text-white',
    accentHex: '#8b5cf6',
  },
  product_slot: {
    labelFr: 'Zone Produit / Visuel',
    shortFr: 'Produit',
    borderClass: 'border-emerald-400',
    badgeBgClass: 'bg-emerald-500 text-slate-950',
    accentHex: '#10b981',
  },
  accent_shape: {
    labelFr: 'Forme / Bandeau couleur',
    shortFr: 'Forme',
    borderClass: 'border-teal-400',
    badgeBgClass: 'bg-teal-500 text-slate-950',
    accentHex: '#14b8a6',
  },
  decor_image: {
    labelFr: 'Élément graphique',
    shortFr: 'Décor',
    borderClass: 'border-slate-400',
    badgeBgClass: 'bg-slate-600 text-white',
    accentHex: '#64748b',
  },
};

export function inferAspectRatioFromDimensions(width: number, height: number): '9:16' | '1:1' | '16:9' {
  if (!width || !height) return '1:1';
  const ratio = width / height;
  if (ratio >= 1.25) return '16:9';
  if (ratio <= 0.8) return '9:16';
  return '1:1';
}

export function classifyTextLayerRole(
  text: string,
  fontSizePct: number,
  yPct: number,
  layerName = ''
): StudioLayerRole {
  const lowerName = layerName.toLowerCase();
  const clean = text.trim();
  const lowerText = clean.toLowerCase();

  if (/\b(logo|brand|marque|enseigne)\b/.test(lowerName)) return 'logo_slot';
  if (/\b(cta|button|bouton|action)\b/.test(lowerName)) return 'cta_button';
  if (/\b(price|prix|promo|discount|badge|off|solde|tarif)\b/.test(lowerName)) return 'price_badge';

  if (
    /(\d[\d\s.,]*\s*(?:fcfa|cfa|xof|xaf|eur|usd|\$|€|%|off)\b)|(^-\s*\d+\s*%)/i.test(clean) ||
    /^(?:promo|flash|soldes?|-?\d+%|nouveau|new)\b/i.test(lowerText)
  ) {
    return 'price_badge';
  }

  if (
    /^(?:commander|acheter|découvrir|reserver|réserver|contacter|whatsapp|shop now|buy now|order now|get started|voir|profiter|cliquez)/i.test(
      lowerText
    ) ||
    (yPct >= 72 && clean.length <= 28 && fontSizePct <= 5.5)
  ) {
    return 'cta_button';
  }

  if (fontSizePct >= 4.0 || /\b(title|titre|headline|heading|main)\b/.test(lowerName)) {
    return 'title';
  }
  return 'subtitle';
}

export function sanitizeStudioEditableLayers(raw: unknown): StudioEditableLayer[] {
  if (!Array.isArray(raw)) return [];
  const validRoles = new Set<StudioLayerRole>([
    'title',
    'subtitle',
    'price_badge',
    'cta_button',
    'logo_slot',
    'product_slot',
    'accent_shape',
    'decor_image',
  ]);
  const out: StudioEditableLayer[] = [];
  for (let i = 0; i < Math.min(24, raw.length); i++) {
    const item = raw[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const role = validRoles.has(item.role as StudioLayerRole) ? (item.role as StudioLayerRole) : 'subtitle';
    const xPct = Math.max(0, Math.min(96, Number(item.xPct ?? 10) || 0));
    const yPct = Math.max(0, Math.min(96, Number(item.yPct ?? 10) || 0));
    const wPct = Math.max(4, Math.min(100 - xPct, Number(item.wPct ?? 30) || 20));
    const hPct = Math.max(3, Math.min(100 - yPct, Number(item.hPct ?? 10) || 8));
    const safeAssetUrl =
      typeof item.assetDataUrl === 'string' && item.assetDataUrl.startsWith('data:image/')
        ? item.assetDataUrl.slice(0, 260_000)
        : undefined;
    out.push({
      id: typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 48) : `layer_${i + 1}`,
      role,
      label:
        typeof item.label === 'string' && item.label.trim()
          ? item.label.trim().slice(0, 48)
          : STUDIO_LAYER_ROLE_META[role].labelFr,
      xPct: Math.round(xPct * 100) / 100,
      yPct: Math.round(yPct * 100) / 100,
      wPct: Math.round(wPct * 100) / 100,
      hPct: Math.round(hPct * 100) / 100,
      rotationDeg:
        typeof item.rotationDeg === 'number' && Number.isFinite(item.rotationDeg)
          ? Math.max(-180, Math.min(180, Math.round(item.rotationDeg * 10) / 10))
          : 0,
      text: typeof item.text === 'string' ? item.text.slice(0, 180) : undefined,
      fontFamily: typeof item.fontFamily === 'string' ? item.fontFamily.slice(0, 64) : undefined,
      fontSizePct:
        typeof item.fontSizePct === 'number' && Number.isFinite(item.fontSizePct)
          ? Math.max(1.2, Math.min(24, Math.round(item.fontSizePct * 10) / 10))
          : undefined,
      fontWeight:
        item.fontWeight === 'normal' ||
        item.fontWeight === 'semibold' ||
        item.fontWeight === 'bold' ||
        item.fontWeight === 'black'
          ? item.fontWeight
          : 'bold',
      align: item.align === 'left' || item.align === 'center' || item.align === 'right' ? item.align : 'center',
      color: typeof item.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.color) ? item.color : undefined,
      bgColor:
        typeof item.bgColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.bgColor)
          ? item.bgColor
          : item.bgColor === null
          ? null
          : undefined,
      borderRadiusPct:
        typeof item.borderRadiusPct === 'number' && Number.isFinite(item.borderRadiusPct)
          ? Math.max(0, Math.min(50, Math.round(item.borderRadiusPct)))
          : undefined,
      opacity:
        typeof item.opacity === 'number' && Number.isFinite(item.opacity)
          ? Math.max(0.1, Math.min(1, Math.round(item.opacity * 100) / 100))
          : 1,
      locked: Boolean(item.locked),
      removable: item.removable !== false,
      ...(safeAssetUrl ? { assetDataUrl: safeAssetUrl } : {}),
      zIndex: typeof item.zIndex === 'number' && Number.isFinite(item.zIndex) ? Math.round(item.zIndex) : i + 1,
    });
  }
  return out;
}
