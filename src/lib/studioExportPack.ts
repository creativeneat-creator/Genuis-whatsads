import type { StudioCaptionCue, StudioCaptionStyle } from './studioCaptions.ts';

export type StudioExportAspectRatio = '9:16' | '1:1' | '16:9';
export type StudioAbVariantPresetId = 'hook_direct' | 'hook_price' | 'hook_urgency';

export interface StudioAbVariantPreset {
  id: StudioAbVariantPresetId;
  label: string;
  shortTag: string;
  colorFilter: 'none' | 'cinema_warm' | 'vivid_punch' | 'bw_noir' | 'luxury_gold' | 'fresh_teal';
  captionStyle: StudioCaptionStyle;
  hookPrefix: string;
}

export const MAX_EXPORT_PACK_ITEMS = 3;

export const STUDIO_AB_VARIANT_PRESETS: ReadonlyArray<StudioAbVariantPreset> = [
  {
    id: 'hook_direct',
    label: 'Angle A · Direct & clair',
    shortTag: 'A · Direct',
    colorFilter: 'vivid_punch',
    captionStyle: 'karaoke_bold',
    hookPrefix: '',
  },
  {
    id: 'hook_price',
    label: 'Angle B · Focus prix',
    shortTag: 'B · Prix',
    colorFilter: 'luxury_gold',
    captionStyle: 'clean_pill',
    hookPrefix: 'Bon plan',
  },
  {
    id: 'hook_urgency',
    label: 'Angle C · Urgence',
    shortTag: 'C · Urgence',
    colorFilter: 'cinema_warm',
    captionStyle: 'minimal',
    hookPrefix: 'Dernières pièces',
  },
];

export const STUDIO_FORMAT_LABELS: Record<StudioExportAspectRatio, string> = {
  '9:16': '9:16 Statut / Reel',
  '1:1': '1:1 Fil carré',
  '16:9': '16:9 Web / Paysage',
};

export interface StudioExportPackJob {
  index: number;
  aspectRatio: StudioExportAspectRatio;
  variantId: StudioAbVariantPresetId;
  variantLabel: string;
  shortTag: string;
  colorFilter: 'none' | 'cinema_warm' | 'vivid_punch' | 'bw_noir' | 'luxury_gold' | 'fresh_teal';
  captionStyle: StudioCaptionStyle;
  captionCues: StudioCaptionCue[];
  titleSuffix: string;
}

const VALID_RATIOS = new Set<string>(['9:16', '1:1', '16:9']);
const VALID_FILTERS = new Set<string>([
  'none',
  'cinema_warm',
  'vivid_punch',
  'bw_noir',
  'luxury_gold',
  'fresh_teal',
]);
const PRESET_MAP = new Map<StudioAbVariantPresetId, StudioAbVariantPreset>(
  STUDIO_AB_VARIANT_PRESETS.map((p) => [p.id, p])
);

function normalizeRatioList(raw: unknown, fallback: StudioExportAspectRatio): StudioExportAspectRatio[] {
  const seen = new Set<StudioExportAspectRatio>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const s = String(item);
      if (VALID_RATIOS.has(s)) {
        seen.add(s as StudioExportAspectRatio);
      }
    }
  }
  if (seen.size === 0) seen.add(fallback);
  return Array.from(seen).slice(0, MAX_EXPORT_PACK_ITEMS);
}

function normalizeVariantList(raw: unknown): StudioAbVariantPreset[] {
  const out: StudioAbVariantPreset[] = [];
  const seen = new Set<StudioAbVariantPresetId>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const id = String(item) as StudioAbVariantPresetId;
      const preset = PRESET_MAP.get(id);
      if (preset && !seen.has(id)) {
        seen.add(id);
        out.push(preset);
      }
    }
  }
  if (out.length === 0) {
    out.push(STUDIO_AB_VARIANT_PRESETS[0], STUDIO_AB_VARIANT_PRESETS[1]);
  }
  return out.slice(0, MAX_EXPORT_PACK_ITEMS);
}

/**
 * Adapts the opening caption cue for A/B hook testing without mutating original timing.
 */
export function formatVariantCaptionCues(params: {
  baseCues: StudioCaptionCue[];
  preset: StudioAbVariantPreset;
  priceTag?: string;
  headline?: string;
}): StudioCaptionCue[] {
  if (!Array.isArray(params.baseCues) || params.baseCues.length === 0) return [];
  const cleanPrice = String(params.priceTag || '').trim();
  const cleanHeadline = String(params.headline || '').trim();

  return params.baseCues.map((cue, idx) => {
    if (idx !== 0 || params.preset.id === 'hook_direct') {
      return { ...cue };
    }
    let text = cue.text;
    if (params.preset.id === 'hook_price') {
      text = cleanPrice
        ? `${params.preset.hookPrefix} : ${cleanPrice}`.slice(0, 90)
        : `${params.preset.hookPrefix} · ${cleanHeadline || cue.text}`.slice(0, 90);
    } else if (params.preset.id === 'hook_urgency') {
      text = `${params.preset.hookPrefix} · ${cleanHeadline || cue.text}`.slice(0, 90);
    }
    return { ...cue, text };
  });
}

/**
 * Builds a deterministic, Render-safe export plan capped to MAX_EXPORT_PACK_ITEMS (3) sequential renders.
 * - mode 'formats': same creative exported across up to 3 aspect ratios (9:16, 1:1, 16:9).
 * - mode 'ab_variants': primary format exported across 2-3 A/B hook & style variants.
 */
export function buildExportPackPlan(params: {
  mode: 'formats' | 'ab_variants';
  primaryAspectRatio: StudioExportAspectRatio;
  formats?: unknown;
  variantIds?: unknown;
  baseColorFilter?: string;
  baseCaptionStyle: StudioCaptionStyle;
  baseCues: StudioCaptionCue[];
  priceTag?: string;
  headline?: string;
}): StudioExportPackJob[] {
  const safeBaseFilter = (
    VALID_FILTERS.has(String(params.baseColorFilter || '')) ? String(params.baseColorFilter) : 'none'
  ) as StudioAbVariantPreset['colorFilter'];

  if (params.mode === 'ab_variants') {
    const variants = normalizeVariantList(params.variantIds);
    return variants.slice(0, MAX_EXPORT_PACK_ITEMS).map((preset, index) => ({
      index,
      aspectRatio: params.primaryAspectRatio,
      variantId: preset.id,
      variantLabel: preset.label,
      shortTag: preset.shortTag,
      colorFilter: preset.id === 'hook_direct' ? safeBaseFilter : preset.colorFilter,
      captionStyle: preset.id === 'hook_direct' ? params.baseCaptionStyle : preset.captionStyle,
      captionCues: formatVariantCaptionCues({
        baseCues: params.baseCues,
        preset,
        priceTag: params.priceTag,
        headline: params.headline,
      }),
      titleSuffix: preset.shortTag,
    }));
  }

  const ratios = normalizeRatioList(params.formats, params.primaryAspectRatio);
  const direct = STUDIO_AB_VARIANT_PRESETS[0];
  return ratios.slice(0, MAX_EXPORT_PACK_ITEMS).map((ratio, index) => ({
    index,
    aspectRatio: ratio,
    variantId: direct.id,
    variantLabel: STUDIO_FORMAT_LABELS[ratio],
    shortTag: ratio,
    colorFilter: safeBaseFilter,
    captionStyle: params.baseCaptionStyle,
    captionCues: params.baseCues.map((c) => ({ ...c })),
    titleSuffix: ratio,
  }));
}
