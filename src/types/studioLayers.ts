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
  | 'screen_slot'
  | 'object_slot'
  | 'accent_shape'
  | 'decor_image';

export interface StudioPerspectivePoint {
  xPct: number;
  yPct: number;
}

export interface StudioEditableLayer {
  id: string;
  role: StudioLayerRole;
  label: string;
  xPct: number; // 0..100 (left edge % of canvas)
  yPct: number; // 0..100 (top edge % of canvas)
  wPct: number; // 4..100 (% width)
  hPct: number; // 3..100 (% height)
  rotationDeg?: number; // -180..360 free 360 rotation
  text?: string;
  fontFamily?: string;
  fontSizePct?: number; // % of canvas height
  fontWeight?: 'normal' | 'semibold' | 'bold' | 'black';
  align?: 'left' | 'center' | 'right';
  color?: string; // #hex text or shape color
  bgColor?: string | null; // #hex optional container fill
  borderRadiusPct?: number;
  opacity?: number; // 0.1..1
  hueRotateDeg?: number; // -180..180 per-element hue shift
  brightnessPct?: number; // 60..140 per-element brightness
  saturatePct?: number; // 0..200 per-element saturation
  colorTargetHex?: string | null; // #rrggbb exact tint replacement for extracted objects
  blendMode?: 'normal' | 'multiply' | 'screen';
  /** 4 corner points [TopLeft, TopRight, BottomRight, BottomLeft] in canvas % for perspective screen mockups */
  perspectiveQuad?: [
    StudioPerspectivePoint,
    StudioPerspectivePoint,
    StudioPerspectivePoint,
    StudioPerspectivePoint,
  ];
  glassSheen?: boolean;
  locked?: boolean;
  removable?: boolean;
  /** Optional small auto-trimmed transparent graphic sprite or replaced object/screen asset */
  assetDataUrl?: string;
  zIndex?: number;
}

export type StudioColorGradePresetId =
  | 'original'
  | 'studio_pro'
  | 'luxe_warm'
  | 'pop_vivid'
  | 'high_contrast';

export interface StudioSceneColorSettings {
  backdropTintColor?: string | null; // #rrggbb luminance-preserving backdrop recolor
  backdropTintSecondaryColor?: string | null; // #rrggbb optional bottom/gradient secondary tint
  backdropTintStrength?: number; // 0..100
  preset?: StudioColorGradePresetId;
  brightnessPct?: number; // 70..130 (default 100)
  contrastPct?: number; // 70..140 (default 100)
  saturatePct?: number; // 40..160 (default 100)
  warmthPct?: number; // -30..30 (default 0)
  autoHarmonizeAddedAssets?: boolean; // default true
}

export const DEFAULT_STUDIO_SCENE_COLOR_SETTINGS: StudioSceneColorSettings = {
  backdropTintColor: null,
  backdropTintSecondaryColor: null,
  backdropTintStrength: 96,
  preset: 'original',
  brightnessPct: 100,
  contrastPct: 100,
  saturatePct: 100,
  warmthPct: 0,
  autoHarmonizeAddedAssets: true,
};

export interface StudioDecomposedSceneMeta {
  sourceFormat: StudioSourceFormat;
  decompositionMethod: StudioDecompositionMethod;
  canvasWidth: number;
  canvasHeight: number;
  aspectRatio: '9:16' | '1:1' | '16:9';
  originalBytes?: number;
  optimizedBytes?: number;
  cleanPlateGenerated: boolean;
  hasAlphaBackdrop?: boolean;
  shadowLayerDataUrl?: string;
  extractedBgColors?: string[];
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
  screen_slot: {
    labelFr: 'Écran / Cadre perspective',
    shortFr: 'Écran',
    borderClass: 'border-cyan-400',
    badgeBgClass: 'bg-cyan-500 text-slate-950',
    accentHex: '#06b6d4',
  },
  object_slot: {
    labelFr: 'Objet du décor remplaçable',
    shortFr: 'Objet',
    borderClass: 'border-pink-400',
    badgeBgClass: 'bg-pink-500 text-white',
    accentHex: '#ec4899',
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

  if (/\b(screen|ecran|écran|display|mockup)\b/.test(lowerName)) return 'screen_slot';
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

export function defaultQuadForBox(
  xPct: number,
  yPct: number,
  wPct: number,
  hPct: number
): [StudioPerspectivePoint, StudioPerspectivePoint, StudioPerspectivePoint, StudioPerspectivePoint] {
  return [
    { xPct: Math.round(xPct * 100) / 100, yPct: Math.round(yPct * 100) / 100 },
    { xPct: Math.round((xPct + wPct) * 100) / 100, yPct: Math.round(yPct * 100) / 100 },
    { xPct: Math.round((xPct + wPct) * 100) / 100, yPct: Math.round((yPct + hPct) * 100) / 100 },
    { xPct: Math.round(xPct * 100) / 100, yPct: Math.round((yPct + hPct) * 100) / 100 },
  ];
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
    'screen_slot',
    'object_slot',
    'accent_shape',
    'decor_image',
  ]);
  const out: StudioEditableLayer[] = [];
  for (let i = 0; i < Math.min(40, raw.length); i++) {
    const item = raw[i] as Record<string, unknown> | null;
    if (!item || typeof item !== 'object') continue;
    const role = validRoles.has(item.role as StudioLayerRole) ? (item.role as StudioLayerRole) : 'subtitle';
    const xPct = Math.max(-15, Math.min(98, Number(item.xPct ?? 10) || 0));
    const yPct = Math.max(-15, Math.min(98, Number(item.yPct ?? 10) || 0));
    const wPct = Math.max(4, Math.min(115, Number(item.wPct ?? 30) || 20));
    const hPct = Math.max(3, Math.min(115, Number(item.hPct ?? 10) || 8));
    const safeAssetUrl =
      typeof item.assetDataUrl === 'string' && item.assetDataUrl.startsWith('data:image/')
        ? item.assetDataUrl.slice(0, 900_000)
        : undefined;

    let perspectiveQuad: StudioEditableLayer['perspectiveQuad'];
    if (Array.isArray(item.perspectiveQuad) && item.perspectiveQuad.length === 4) {
      const pts = item.perspectiveQuad.map((p) => {
        const rec = (p || {}) as Record<string, unknown>;
        return {
          xPct: Math.max(-10, Math.min(110, Math.round((Number(rec.xPct ?? 0) || 0) * 100) / 100)),
          yPct: Math.max(-10, Math.min(110, Math.round((Number(rec.yPct ?? 0) || 0) * 100) / 100)),
        };
      });
      perspectiveQuad = [pts[0], pts[1], pts[2], pts[3]];
    } else if (role === 'screen_slot') {
      perspectiveQuad = defaultQuadForBox(xPct, yPct, wPct, hPct);
    }

    const rawRot = Number(item.rotationDeg ?? 0);
    const rotationDeg = Number.isFinite(rawRot)
      ? Math.max(-360, Math.min(360, Math.round(rawRot * 10) / 10))
      : 0;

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
      rotationDeg,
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
      hueRotateDeg:
        typeof item.hueRotateDeg === 'number' && Number.isFinite(item.hueRotateDeg)
          ? Math.max(-180, Math.min(180, Math.round(item.hueRotateDeg)))
          : 0,
      brightnessPct:
        typeof item.brightnessPct === 'number' && Number.isFinite(item.brightnessPct)
          ? Math.max(50, Math.min(150, Math.round(item.brightnessPct)))
          : 100,
      saturatePct:
        typeof item.saturatePct === 'number' && Number.isFinite(item.saturatePct)
          ? Math.max(0, Math.min(200, Math.round(item.saturatePct)))
          : 100,
      colorTargetHex:
        typeof item.colorTargetHex === 'string' && /^#[0-9a-fA-F]{6}$/.test(item.colorTargetHex)
          ? item.colorTargetHex
          : item.colorTargetHex === null
          ? null
          : undefined,
      blendMode:
        item.blendMode === 'multiply' || item.blendMode === 'screen' ? item.blendMode : 'normal',
      ...(perspectiveQuad ? { perspectiveQuad } : {}),
      glassSheen: item.glassSheen === true,
      locked: Boolean(item.locked),
      removable: item.removable !== false,
      ...(safeAssetUrl ? { assetDataUrl: safeAssetUrl } : {}),
      zIndex: typeof item.zIndex === 'number' && Number.isFinite(item.zIndex) ? Math.round(item.zIndex) : i + 1,
    });
  }
  return out;
}

export function sanitizeStudioSceneColorSettings(raw: unknown): StudioSceneColorSettings {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_STUDIO_SCENE_COLOR_SETTINGS };
  const rec = raw as Record<string, unknown>;
  const validPresets = new Set<StudioColorGradePresetId>([
    'original',
    'studio_pro',
    'luxe_warm',
    'pop_vivid',
    'high_contrast',
  ]);
  const preset = validPresets.has(rec.preset as StudioColorGradePresetId)
    ? (rec.preset as StudioColorGradePresetId)
    : 'original';
  return {
    backdropTintColor:
      typeof rec.backdropTintColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(rec.backdropTintColor)
        ? rec.backdropTintColor
        : null,
    backdropTintSecondaryColor:
      typeof rec.backdropTintSecondaryColor === 'string' && /^#[0-9a-fA-F]{6}$/.test(rec.backdropTintSecondaryColor)
        ? rec.backdropTintSecondaryColor
        : null,
    backdropTintStrength:
      typeof rec.backdropTintStrength === 'number' && Number.isFinite(rec.backdropTintStrength)
        ? Math.max(0, Math.min(100, Math.round(rec.backdropTintStrength)))
        : 78,
    preset,
    brightnessPct:
      typeof rec.brightnessPct === 'number' && Number.isFinite(rec.brightnessPct)
        ? Math.max(70, Math.min(130, Math.round(rec.brightnessPct)))
        : 100,
    contrastPct:
      typeof rec.contrastPct === 'number' && Number.isFinite(rec.contrastPct)
        ? Math.max(70, Math.min(140, Math.round(rec.contrastPct)))
        : 100,
    saturatePct:
      typeof rec.saturatePct === 'number' && Number.isFinite(rec.saturatePct)
        ? Math.max(40, Math.min(160, Math.round(rec.saturatePct)))
        : 100,
    warmthPct:
      typeof rec.warmthPct === 'number' && Number.isFinite(rec.warmthPct)
        ? Math.max(-30, Math.min(30, Math.round(rec.warmthPct)))
        : 0,
    autoHarmonizeAddedAssets: rec.autoHarmonizeAddedAssets !== false,
  };
}
