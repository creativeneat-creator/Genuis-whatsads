import fs from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';
import sharp from 'sharp';
import type { StudioAspectRatio, StudioBackdropStyle, StudioVertical } from './studioMediaEngine.service.ts';
import { getCustomBackdropRowSync } from './studioCustomBackdrops.service.ts';
import {
  TEMPLATE_CATEGORY_META,
  type CatalogLayoutStyle,
  type TemplateBackdropKey,
  type TemplateCategory,
} from './studioTemplates.service.ts';
import {
  clampStudioLayerPositions,
  clampStudioTextStyle,
  TEXT_FONT_OPTIONS,
  type StudioLayerPositions,
  type StudioTextStyleConfig,
} from '../../../src/lib/studioMotionCatalog.ts';
import type {
  StudioEditableLayer,
  StudioSceneColorSettings,
} from '../../../src/types/studioLayers.ts';

const FONT_FILES = [
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf',
  '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Bold.ttf',
  '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-ExtraBold.ttf',
];

export interface StudioColorOverrides {
  primaryColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  textColor?: string;
  cardColor?: string;
  ctaBgColor?: string;
  ctaTextColor?: string;
}

export interface BackdropThemePalette {
  id: StudioBackdropStyle;
  label: string;
  bgTop: string;
  bgMid: string;
  bgBottom: string;
  glowColor: string;
  secondaryGlow: string;
  accent: string;
  textPrimary: string;
  textSecondary?: string;
  textMuted: string;
  cardFill: string;
  cardStroke: string;
  itemWellFill: string;
  podiumTop: string;
  podiumSide: string;
  ctaBg: string;
  ctaText: string;
  isLight: boolean;
  hasCustomCtaBg?: boolean;
  photoAssetFilename?: string;
  photoTintHex?: string;
}

export const BACKDROP_THEMES: Record<TemplateBackdropKey, BackdropThemePalette> = {
  mannequin_editorial_arch: {
    id: 'mannequin_editorial_arch',
    label: 'Mannequin Arche Éditoriale',
    bgTop: '#eee6db',
    bgMid: '#e2d6c5',
    bgBottom: '#d6c6b3',
    glowColor: '#c59b27',
    secondaryGlow: '#fef3c7',
    accent: '#c59b27',
    textPrimary: '#1c1917',
    textMuted: '#44403c',
    cardFill: '#ffffff',
    cardStroke: '#c59b27',
    itemWellFill: '#f5efe6',
    podiumTop: '#ffffff',
    podiumSide: '#d6c6b3',
    ctaBg: '#1c1917',
    ctaText: '#ffffff',
    isLight: true,
    photoAssetFilename: 'mannequin_editorial_arch_1796971286261.jpg',
  },
  mannequin_boutique_counter: {
    id: 'mannequin_boutique_counter',
    label: 'Mannequin Boutique & Présentoir',
    bgTop: '#f7f1e7',
    bgMid: '#ece1d1',
    bgBottom: '#e0d1bc',
    glowColor: '#b45309',
    secondaryGlow: '#fde68a',
    accent: '#b45309',
    textPrimary: '#1c1917',
    textMuted: '#57534e',
    cardFill: '#ffffff',
    cardStroke: '#b45309',
    itemWellFill: '#f5efe6',
    podiumTop: '#ffffff',
    podiumSide: '#d6c6b3',
    ctaBg: '#b45309',
    ctaText: '#ffffff',
    isLight: true,
    photoAssetFilename: 'mannequin_boutique_counter_1796971286675.jpg',
  },
  emerald_brand: {
    id: 'emerald_brand',
    label: 'Émeraude Signature',
    bgTop: '#041f18',
    bgMid: '#09382b',
    bgBottom: '#02120e',
    glowColor: '#10b981',
    secondaryGlow: '#fbbf24',
    accent: '#10b981',
    textPrimary: '#f8fafc',
    textMuted: '#a7f3d0',
    cardFill: '#072b21',
    cardStroke: '#10b981',
    itemWellFill: '#0b3f31',
    podiumTop: '#135340',
    podiumSide: '#06261d',
    ctaBg: '#10b981',
    ctaText: '#022c22',
    isLight: false,
    photoAssetFilename: 'backdrop_executive_corporate_1796811648935.jpg',
  },
  studio_light: {
    id: 'studio_light',
    label: 'Studio Blanc Pur',
    bgTop: '#f8fafc',
    bgMid: '#eef2f6',
    bgBottom: '#dbe3ec',
    glowColor: '#ffffff',
    secondaryGlow: '#38bdf8',
    accent: '#0f172a',
    textPrimary: '#0f172a',
    textMuted: '#475569',
    cardFill: '#ffffff',
    cardStroke: '#cbd5e1',
    itemWellFill: '#f1f5f9',
    podiumTop: '#ffffff',
    podiumSide: '#cbd5e1',
    ctaBg: '#0f172a',
    ctaText: '#ffffff',
    isLight: true,
    photoAssetFilename: 'backdrop_studio_cyclorama_1796971286495.jpg',
  },
  marble_luxury: {
    id: 'marble_luxury',
    label: 'Marbre Noir & Or',
    bgTop: '#110f0d',
    bgMid: '#1f1a16',
    bgBottom: '#090807',
    glowColor: '#f59e0b',
    secondaryGlow: '#fde68a',
    accent: '#eab308',
    textPrimary: '#fafaf9',
    textMuted: '#d6d3d1',
    cardFill: '#1c1814',
    cardStroke: '#ca8a04',
    itemWellFill: '#29231d',
    podiumTop: '#3a3026',
    podiumSide: '#181410',
    ctaBg: '#eab308',
    ctaText: '#1c1917',
    isLight: false,
    photoAssetFilename: 'backdrop_luxury_marble_1796811644881.jpg',
  },
  sunset_warm: {
    id: 'sunset_warm',
    label: 'Horizon Sunset & Voyage',
    bgTop: '#331209',
    bgMid: '#6b2511',
    bgBottom: '#1c0905',
    glowColor: '#fb923c',
    secondaryGlow: '#fde047',
    accent: '#f97316',
    textPrimary: '#fff7ed',
    textMuted: '#fed7aa',
    cardFill: '#3b170c',
    cardStroke: '#fb923c',
    itemWellFill: '#4d1e0f',
    podiumTop: '#7c2d12',
    podiumSide: '#2e1007',
    ctaBg: '#f97316',
    ctaText: '#ffffff',
    isLight: false,
    photoAssetFilename: 'backdrop_modern_interior_1796811645559.jpg',
    photoTintHex: '#7c2d12',
  },
  neon_tech: {
    id: 'neon_tech',
    label: 'Cyber Néon Tech & SaaS',
    bgTop: '#050b18',
    bgMid: '#0d1b38',
    bgBottom: '#030712',
    glowColor: '#06b6d4',
    secondaryGlow: '#a855f7',
    accent: '#06b6d4',
    textPrimary: '#f8fafc',
    textMuted: '#bae6fd',
    cardFill: '#0b162e',
    cardStroke: '#22d3ee',
    itemWellFill: '#132447',
    podiumTop: '#16305a',
    podiumSide: '#071124',
    ctaBg: '#06b6d4',
    ctaText: '#082f49',
    isLight: false,
    photoAssetFilename: 'backdrop_tech_cyber_1796811645210.jpg',
  },
  craft_table: {
    id: 'craft_table',
    label: 'Atelier Chêne & Artisanat',
    bgTop: '#241811',
    bgMid: '#3d281c',
    bgBottom: '#170f0a',
    glowColor: '#f59e0b',
    secondaryGlow: '#fcd34d',
    accent: '#d97706',
    textPrimary: '#fef3c7',
    textMuted: '#e7d5b8',
    cardFill: '#2c1d14',
    cardStroke: '#b45309',
    itemWellFill: '#452e20',
    podiumTop: '#5c3c28',
    podiumSide: '#24170f',
    ctaBg: '#d97706',
    ctaText: '#ffffff',
    isLight: false,
  },
  kitchen_food: {
    id: 'kitchen_food',
    label: 'Cuisine & Gastronomie',
    bgTop: '#1a0c06',
    bgMid: '#34160b',
    bgBottom: '#0e0503',
    glowColor: '#ea580c',
    secondaryGlow: '#fbbf24',
    accent: '#f59e0b',
    textPrimary: '#ffffff',
    textMuted: '#fed7aa',
    cardFill: '#260e06',
    cardStroke: '#f97316',
    itemWellFill: '#38160a',
    podiumTop: '#451a03',
    podiumSide: '#1c0a02',
    ctaBg: '#10b981',
    ctaText: '#ffffff',
    isLight: false,
    photoAssetFilename: 'backdrop_gourmet_dining_1796811644847.jpg',
  },
  nature_fresh: {
    id: 'nature_fresh',
    label: 'Botanique, Bio & Spa',
    bgTop: '#062013',
    bgMid: '#0e3822',
    bgBottom: '#03120a',
    glowColor: '#22c55e',
    secondaryGlow: '#86efac',
    accent: '#4ade80',
    textPrimary: '#f0fdf4',
    textMuted: '#bbf7d0',
    cardFill: '#0a2e1b',
    cardStroke: '#22c55e',
    itemWellFill: '#114227',
    podiumTop: '#155234',
    podiumSide: '#082818',
    ctaBg: '#22c55e',
    ctaText: '#052e16',
    isLight: false,
    photoAssetFilename: 'backdrop_botanical_fresh_1796811646605.jpg',
  },
  modern_interior: {
    id: 'modern_interior',
    label: 'Villa & Architecture',
    bgTop: '#241d17',
    bgMid: '#3d3126',
    bgBottom: '#14100d',
    glowColor: '#f59e0b',
    secondaryGlow: '#fde68a',
    accent: '#d97706',
    textPrimary: '#fefce8',
    textMuted: '#e7e5e4',
    cardFill: '#292119',
    cardStroke: '#d97706',
    itemWellFill: '#3b3024',
    podiumTop: '#574736',
    podiumSide: '#211a13',
    ctaBg: '#d97706',
    ctaText: '#ffffff',
    isLight: false,
    photoAssetFilename: 'backdrop_modern_interior_1796811645559.jpg',
  },
  executive_office: {
    id: 'executive_office',
    label: 'Cabinet Conseil & Finance',
    bgTop: '#071426',
    bgMid: '#0f2847',
    bgBottom: '#040a14',
    glowColor: '#38bdf8',
    secondaryGlow: '#fbbf24',
    accent: '#fbbf24',
    textPrimary: '#f8fafc',
    textMuted: '#cbd5e1',
    cardFill: '#0c1e38',
    cardStroke: '#38bdf8',
    itemWellFill: '#153259',
    podiumTop: '#1e3a5f',
    podiumSide: '#081526',
    ctaBg: '#fbbf24',
    ctaText: '#0f172a',
    isLight: false,
    photoAssetFilename: 'backdrop_executive_corporate_1796811648935.jpg',
    photoTintHex: '#0f2847',
  },
  clinical_clean: {
    id: 'clinical_clean',
    label: 'Clinique, Santé & Pharma',
    bgTop: '#082f49',
    bgMid: '#0e4c6d',
    bgBottom: '#041b2b',
    glowColor: '#2dd4bf',
    secondaryGlow: '#bae6fd',
    accent: '#2dd4bf',
    textPrimary: '#f0fdfa',
    textMuted: '#bae6fd',
    cardFill: '#0b3b57',
    cardStroke: '#2dd4bf',
    itemWellFill: '#114d6e',
    podiumTop: '#16658c',
    podiumSide: '#07273b',
    ctaBg: '#2dd4bf',
    ctaText: '#042f2e',
    isLight: false,
    photoAssetFilename: 'backdrop_clinical_spa_1796971287916.jpg',
  },
  showroom_auto: {
    id: 'showroom_auto',
    label: 'Showroom Auto & Moto',
    bgTop: '#090d16',
    bgMid: '#181e2c',
    bgBottom: '#030508',
    glowColor: '#ef4444',
    secondaryGlow: '#94a3b8',
    accent: '#ef4444',
    textPrimary: '#f8fafc',
    textMuted: '#cbd5e1',
    cardFill: '#111622',
    cardStroke: '#ef4444',
    itemWellFill: '#1b2233',
    podiumTop: '#262f45',
    podiumSide: '#0a0e17',
    ctaBg: '#ef4444',
    ctaText: '#ffffff',
    isLight: false,
    photoAssetFilename: 'backdrop_showroom_stage_1796971287525.jpg',
  },
  cafe_bistro: {
    id: 'cafe_bistro',
    label: 'Café, Pâtisserie & Lounge',
    bgTop: '#23140d',
    bgMid: '#432517',
    bgBottom: '#120905',
    glowColor: '#f59e0b',
    secondaryGlow: '#fde68a',
    accent: '#fbbf24',
    textPrimary: '#fffbeb',
    textMuted: '#fde68a',
    cardFill: '#2f1a10',
    cardStroke: '#f59e0b',
    itemWellFill: '#452718',
    podiumTop: '#5e3621',
    podiumSide: '#21120a',
    ctaBg: '#fbbf24',
    ctaText: '#23140d',
    isLight: false,
    photoAssetFilename: 'backdrop_gourmet_dining_1796811644847.jpg',
    photoTintHex: '#432517',
  },
  event_stage: {
    id: 'event_stage',
    label: 'Scène Concert & Événements',
    bgTop: '#1d0b3b',
    bgMid: '#37146e',
    bgBottom: '#0d041c',
    glowColor: '#c084fc',
    secondaryGlow: '#f472b6',
    accent: '#e879f9',
    textPrimary: '#faf5ff',
    textMuted: '#e9d5ff',
    cardFill: '#280f52',
    cardStroke: '#c084fc',
    itemWellFill: '#3b1875',
    podiumTop: '#4c1d95',
    podiumSide: '#190836',
    ctaBg: '#e879f9',
    ctaText: '#1d0b3b',
    isLight: false,
    photoAssetFilename: 'backdrop_event_vip_stage_1796971287470.jpg',
  },
  sport_arena: {
    id: 'sport_arena',
    label: 'Arène Fitness & Sport',
    bgTop: '#0a0f12',
    bgMid: '#152229',
    bgBottom: '#040608',
    glowColor: '#84cc16',
    secondaryGlow: '#22d3ee',
    accent: '#a3e635',
    textPrimary: '#f7fee7',
    textMuted: '#d9f99d',
    cardFill: '#121d24',
    cardStroke: '#84cc16',
    itemWellFill: '#1c2d38',
    podiumTop: '#263d4d',
    podiumSide: '#0c1317',
    ctaBg: '#a3e635',
    ctaText: '#0a0f12',
    isLight: false,
  },
  academy_campus: {
    id: 'academy_campus',
    label: 'Académie, Formation & EdTech',
    bgTop: '#16143d',
    bgMid: '#26236b',
    bgBottom: '#0c0b24',
    glowColor: '#818cf8',
    secondaryGlow: '#fbbf24',
    accent: '#818cf8',
    textPrimary: '#eef2ff',
    textMuted: '#c7d2fe',
    cardFill: '#1e1b54',
    cardStroke: '#818cf8',
    itemWellFill: '#2c2878',
    podiumTop: '#3730a3',
    podiumSide: '#15133b',
    ctaBg: '#fbbf24',
    ctaText: '#1e1b4b',
    isLight: false,
  },
  catalog_travertine: {
    id: 'catalog_travertine',
    label: 'Galerie Travertin & Laiton',
    bgTop: '#f5f0e8',
    bgMid: '#e8dfd1',
    bgBottom: '#d6c8b4',
    glowColor: '#b48a4e',
    secondaryGlow: '#ffffff',
    accent: '#9a7137',
    textPrimary: '#1c1917',
    textMuted: '#57534e',
    cardFill: '#ffffff',
    cardStroke: '#c8b393',
    itemWellFill: '#f4efe7',
    podiumTop: '#ede5d8',
    podiumSide: '#cbbca4',
    ctaBg: '#1c1917',
    ctaText: '#f5f0e8',
    isLight: true,
    photoAssetFilename: 'catalog_boutique_travertine_1796813124494.jpg',
  },
  catalog_obsidian: {
    id: 'catalog_obsidian',
    label: 'Showroom Obsidienne & Or',
    bgTop: '#0b0a09',
    bgMid: '#181512',
    bgBottom: '#050404',
    glowColor: '#d4af37',
    secondaryGlow: '#f59e0b',
    accent: '#e2be52',
    textPrimary: '#fafaf9',
    textMuted: '#d6d3d1',
    cardFill: '#171411',
    cardStroke: '#d4af37',
    itemWellFill: '#221d18',
    podiumTop: '#2c251d',
    podiumSide: '#110e0b',
    ctaBg: '#e2be52',
    ctaText: '#14110e',
    isLight: false,
    photoAssetFilename: 'catalog_luxury_obsidian_1796813123609.jpg',
  },
  catalog_culinary: {
    id: 'catalog_culinary',
    label: 'Table Ardoise & Chêne',
    bgTop: '#160d08',
    bgMid: '#2a180f',
    bgBottom: '#0d0704',
    glowColor: '#f59e0b',
    secondaryGlow: '#fb923c',
    accent: '#f59e0b',
    textPrimary: '#fffbeb',
    textMuted: '#fde68a',
    cardFill: '#21130c',
    cardStroke: '#d97706',
    itemWellFill: '#321e13',
    podiumTop: '#422717',
    podiumSide: '#190e08',
    ctaBg: '#f59e0b',
    ctaText: '#1a0c06',
    isLight: false,
    photoAssetFilename: 'catalog_culinary_slate_1796813124126.jpg',
  },
  catalog_tech_glass: {
    id: 'catalog_tech_glass',
    label: 'Verre Fumé & Aluminium',
    bgTop: '#090f17',
    bgMid: '#121d2b',
    bgBottom: '#05080d',
    glowColor: '#38bdf8',
    secondaryGlow: '#94a3b8',
    accent: '#38bdf8',
    textPrimary: '#f8fafc',
    textMuted: '#cbd5e1',
    cardFill: '#101926',
    cardStroke: '#38bdf8',
    itemWellFill: '#182436',
    podiumTop: '#1e2c40',
    podiumSide: '#0b121c',
    ctaBg: '#38bdf8',
    ctaText: '#08121f',
    isLight: false,
    photoAssetFilename: 'catalog_tech_glass_1796813124472.jpg',
  },
  catalog_botanical_linen: {
    id: 'catalog_botanical_linen',
    label: 'Lin Organique & Botanique',
    bgTop: '#f3efe8',
    bgMid: '#e5dfd3',
    bgBottom: '#d0c9ba',
    glowColor: '#16a34a',
    secondaryGlow: '#a7f3d0',
    accent: '#15803d',
    textPrimary: '#14261c',
    textMuted: '#4b5f52',
    cardFill: '#ffffff',
    cardStroke: '#86efac',
    itemWellFill: '#eef3ef',
    podiumTop: '#e3ebe4',
    podiumSide: '#b8c8bb',
    ctaBg: '#15803d',
    ctaText: '#ffffff',
    isLight: true,
    photoAssetFilename: 'catalog_botanical_linen_1796813124355.jpg',
  },
  catalog_executive: {
    id: 'catalog_executive',
    label: 'Architecture Béton & Noyer',
    bgTop: '#18181b',
    bgMid: '#272320',
    bgBottom: '#0f0e0d',
    glowColor: '#10b981',
    secondaryGlow: '#d97706',
    accent: '#10b981',
    textPrimary: '#fafafa',
    textMuted: '#d4d4d8',
    cardFill: '#201e1c',
    cardStroke: '#10b981',
    itemWellFill: '#2c2925',
    podiumTop: '#36312c',
    podiumSide: '#161412',
    ctaBg: '#10b981',
    ctaText: '#022c22',
    isLight: false,
    photoAssetFilename: 'catalog_executive_lounge_1796813125969.jpg',
  },
};

export function getPhotorealisticBackdropPath(backdrop: StudioBackdropStyle): string | null {
  const theme = (BACKDROP_THEMES as Record<string, BackdropThemePalette | undefined>)[backdrop];
  if (!theme?.photoAssetFilename) return null;
  const fullPath = path.resolve(process.cwd(), 'src/assets/images', theme.photoAssetFilename);
  return fs.existsSync(fullPath) ? fullPath : null;
}

function sanitizeHex(raw: string | undefined, fallback: string): string {
  const clean = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean;
  return fallback;
}

function escapeXml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isDarkColor(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return true;
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum < 0.58;
}

function mixHex(hexA: string, hexB: string, ratioB: number): string {
  const cleanA = sanitizeHex(hexA, '#0f172a').replace('#', '');
  const cleanB = sanitizeHex(hexB, '#10b981').replace('#', '');
  const t = Math.max(0, Math.min(1, ratioB));
  const r = Math.round(parseInt(cleanA.slice(0, 2), 16) * (1 - t) + parseInt(cleanB.slice(0, 2), 16) * t);
  const g = Math.round(parseInt(cleanA.slice(2, 4), 16) * (1 - t) + parseInt(cleanB.slice(2, 4), 16) * t);
  const b = Math.round(parseInt(cleanA.slice(4, 6), 16) * (1 - t) + parseInt(cleanB.slice(4, 6), 16) * t);
  return `#${[r, g, b].map((n) => n.toString(16).padStart(2, '0')).join('')}`;
}

export function resolveBackdropTheme(
  backdrop: StudioBackdropStyle,
  _vertical: StudioVertical,
  customAccent?: string,
  customPrimary?: string,
  colorOverrides?: StudioColorOverrides
): BackdropThemePalette {
  const builtin = (BACKDROP_THEMES as Record<string, BackdropThemePalette | undefined>)[backdrop];
  let base: BackdropThemePalette;
  if (builtin) {
    base = builtin;
  } else {
    const customRow = getCustomBackdropRowSync(backdrop);
    if (customRow) {
      const isLightCustom = Boolean(customRow.is_light);
      base = {
        id: customRow.id,
        label: customRow.label,
        bgTop: sanitizeHex(customRow.primary_color, '#111827'),
        bgMid: mixHex(sanitizeHex(customRow.primary_color, '#111827'), sanitizeHex(customRow.secondary_color, '#090d16'), 0.48),
        bgBottom: sanitizeHex(customRow.secondary_color, '#090d16'),
        glowColor: sanitizeHex(customRow.accent_color, '#10b981'),
        secondaryGlow: sanitizeHex(customRow.accent_color, '#fbbf24'),
        accent: sanitizeHex(customRow.accent_color, '#10b981'),
        textPrimary: sanitizeHex(customRow.text_color, isLightCustom ? '#0f172a' : '#f8fafc'),
        textMuted: mixHex(
          sanitizeHex(customRow.text_color, isLightCustom ? '#0f172a' : '#f8fafc'),
          sanitizeHex(customRow.primary_color, '#111827'),
          0.26
        ),
        cardFill: sanitizeHex(customRow.card_color, isLightCustom ? '#ffffff' : '#181e2c'),
        cardStroke: sanitizeHex(customRow.accent_color, '#10b981'),
        itemWellFill: mixHex(sanitizeHex(customRow.card_color, '#181e2c'), isLightCustom ? '#0f172a' : '#ffffff', 0.08),
        podiumTop: mixHex(sanitizeHex(customRow.primary_color, '#111827'), '#ffffff', 0.14),
        podiumSide: sanitizeHex(customRow.secondary_color, '#090d16'),
        ctaBg: sanitizeHex(customRow.cta_bg_color, '#10b981'),
        ctaText: sanitizeHex(customRow.cta_text_color, '#022c22'),
        isLight: isLightCustom,
      };
    } else {
      base = BACKDROP_THEMES.emerald_brand;
    }
  }
  const resolvedPrimary = sanitizeHex(colorOverrides?.primaryColor || customPrimary, base.bgTop);
  const resolvedSecondary = sanitizeHex(
    colorOverrides?.secondaryColor,
    colorOverrides?.primaryColor || customPrimary
      ? mixHex(resolvedPrimary, isDarkColor(resolvedPrimary) ? '#000000' : '#cbd5e1', 0.35)
      : base.bgBottom
  );
  const resolvedMid =
    colorOverrides?.primaryColor || colorOverrides?.secondaryColor || customPrimary
      ? mixHex(resolvedPrimary, resolvedSecondary, 0.45)
      : base.bgMid;
  const resolvedAccent = sanitizeHex(colorOverrides?.accentColor || customAccent, base.accent);
  const isLightTheme = colorOverrides?.primaryColor || customPrimary ? !isDarkColor(resolvedPrimary) : base.isLight;
  const resolvedText = sanitizeHex(
    colorOverrides?.textColor,
    colorOverrides?.primaryColor || customPrimary ? (isLightTheme ? '#0f172a' : '#f8fafc') : base.textPrimary
  );
  const resolvedMuted =
    colorOverrides?.textColor
      ? mixHex(resolvedText, resolvedPrimary, 0.28)
      : colorOverrides?.primaryColor || customPrimary
      ? isLightTheme
        ? '#475569'
        : '#cbd5e1'
      : base.textMuted;
  const resolvedCard = sanitizeHex(
    colorOverrides?.cardColor,
    colorOverrides?.primaryColor || customPrimary
      ? isLightTheme
        ? '#ffffff'
        : mixHex(resolvedPrimary, '#ffffff', 0.08)
      : base.cardFill
  );
  const resolvedWell =
    colorOverrides?.cardColor
      ? mixHex(resolvedCard, isDarkColor(resolvedCard) ? '#ffffff' : '#0f172a', 0.08)
      : base.itemWellFill;
  const resolvedCtaBg = sanitizeHex(colorOverrides?.ctaBgColor, resolvedAccent);
  const resolvedCtaText = sanitizeHex(
    colorOverrides?.ctaTextColor,
    isDarkColor(resolvedCtaBg) ? '#ffffff' : '#0f172a'
  );
  const primaryChanged = Boolean(
    (colorOverrides?.primaryColor && colorOverrides.primaryColor.toLowerCase() !== base.bgTop.toLowerCase()) ||
      (customPrimary && customPrimary.toLowerCase() !== base.bgTop.toLowerCase())
  );

  return {
    ...base,
    bgTop: resolvedPrimary,
    bgMid: resolvedMid,
    bgBottom: resolvedSecondary,
    accent: resolvedAccent,
    glowColor: resolvedAccent,
    textPrimary: resolvedText,
    textMuted: resolvedMuted,
    cardFill: resolvedCard,
    cardStroke: resolvedAccent,
    itemWellFill: resolvedWell,
    ctaBg: resolvedCtaBg,
    ctaText: resolvedCtaText,
    isLight: isLightTheme,
    hasCustomCtaBg: Boolean(colorOverrides?.ctaBgColor),
    photoTintHex: primaryChanged ? resolvedPrimary : base.photoTintHex,
  };
}

function renderSvgDecorLayer(
  backdrop: StudioBackdropStyle,
  width: number,
  height: number,
  theme: BackdropThemePalette,
  stageCenterX: number,
  stageCenterY: number,
  horizonY: number
): string {
  const w = width;
  const h = height;

  switch (backdrop) {
    case 'studio_light':
      return `
        <ellipse cx="${Math.round(w * 0.22)}" cy="${Math.round(h * 0.14)}" rx="${Math.round(w * 0.38)}" ry="${Math.round(h * 0.22)}" fill="#ffffff" opacity="0.95" filter="url(#waSoftBlur)"/>
        <ellipse cx="${Math.round(w * 0.85)}" cy="${Math.round(h * 0.28)}" rx="${Math.round(w * 0.28)}" ry="${Math.round(h * 0.18)}" fill="#e0f2fe" opacity="0.55" filter="url(#waSoftBlur)"/>
        <path d="M 0 ${horizonY} Q ${Math.round(w * 0.5)} ${horizonY - 26} ${w} ${horizonY} L ${w} ${h} L 0 ${h} Z" fill="url(#waFloorGrad)" />
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="#ffffff" stroke-opacity="0.7" stroke-width="2" />
      `;

    case 'marble_luxury':
      return `
        <ellipse cx="${stageCenterX}" cy="${stageCenterY}" rx="${Math.round(w * 0.42)}" ry="${Math.round(h * 0.28)}" fill="${theme.glowColor}" opacity="0.16" filter="url(#waSoftBlur)"/>
        <path d="M -40 ${Math.round(h * 0.18)} C ${Math.round(w * 0.28)} ${Math.round(h * 0.25)}, ${Math.round(w * 0.62)} ${Math.round(h * 0.08)}, ${w + 40} ${Math.round(h * 0.34)}" fill="none" stroke="#eab308" stroke-opacity="0.22" stroke-width="2.2"/>
        <path d="M -20 ${Math.round(h * 0.72)} C ${Math.round(w * 0.35)} ${Math.round(h * 0.60)}, ${Math.round(w * 0.72)} ${Math.round(h * 0.82)}, ${w + 30} ${Math.round(h * 0.64)}" fill="none" stroke="#f59e0b" stroke-opacity="0.20" stroke-width="1.8"/>
        <rect x="24" y="24" width="${w - 48}" height="${h - 48}" rx="20" fill="none" stroke="#eab308" stroke-opacity="0.24" stroke-width="1.2"/>
        <path d="M 0 ${horizonY} L ${w} ${horizonY} L ${w} ${h} L 0 ${h} Z" fill="#070605" fill-opacity="0.65"/>
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="#eab308" stroke-opacity="0.35" stroke-width="1.5"/>
      `;

    case 'neon_tech': {
      const gridLines: string[] = [];
      for (let i = -5; i <= 5; i++) {
        const topX = stageCenterX + i * Math.round(w * 0.08);
        const botX = stageCenterX + i * Math.round(w * 0.24);
        gridLines.push(`<line x1="${topX}" y1="${horizonY}" x2="${botX}" y2="${h}" stroke="#22d3ee" stroke-opacity="0.22" stroke-width="1.2"/>`);
      }
      for (let r = 1; r <= 5; r++) {
        const ry = horizonY + Math.round(((h - horizonY) * (r * r)) / 26);
        gridLines.push(`<line x1="0" y1="${ry}" x2="${w}" y2="${ry}" stroke="#22d3ee" stroke-opacity="0.18" stroke-width="1"/>`);
      }
      return `
        <ellipse cx="${Math.round(w * 0.24)}" cy="${Math.round(h * 0.24)}" rx="${Math.round(w * 0.35)}" ry="${Math.round(h * 0.20)}" fill="#a855f7" opacity="0.22" filter="url(#waSoftBlur)"/>
        <ellipse cx="${stageCenterX}" cy="${stageCenterY}" rx="${Math.round(w * 0.42)}" ry="${Math.round(h * 0.24)}" fill="#06b6d4" opacity="0.26" filter="url(#waSoftBlur)"/>
        <circle cx="${stageCenterX}" cy="${stageCenterY}" r="${Math.round(Math.min(w, h) * 0.26)}" fill="none" stroke="#22d3ee" stroke-opacity="0.30" stroke-width="2"/>
        <circle cx="${stageCenterX}" cy="${stageCenterY}" r="${Math.round(Math.min(w, h) * 0.32)}" fill="none" stroke="#a855f7" stroke-opacity="0.22" stroke-dasharray="10 8" stroke-width="1.5"/>
        <rect x="0" y="${horizonY}" width="${w}" height="${h - horizonY}" fill="#020617" fill-opacity="0.72"/>
        ${gridLines.join('')}
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="#22d3ee" stroke-opacity="0.65" stroke-width="2"/>
      `;
    }

    case 'sunset_warm':
    case 'modern_interior':
      return `
        <circle cx="${Math.round(w * 0.78)}" cy="${Math.round(h * 0.18)}" r="${Math.round(w * 0.28)}" fill="${theme.glowColor}" opacity="0.24" filter="url(#waSoftBlur)"/>
        <path d="M ${Math.round(w * 0.12)} ${horizonY} L ${Math.round(w * 0.12)} ${Math.round(h * 0.36)} A ${Math.round(w * 0.38)} ${Math.round(w * 0.38)} 0 0 1 ${Math.round(w * 0.88)} ${Math.round(h * 0.36)} L ${Math.round(w * 0.88)} ${horizonY} Z" fill="${theme.accent}" fill-opacity="0.10" stroke="#fed7aa" stroke-opacity="0.18" stroke-width="1.5"/>
        <polygon points="0,0 ${Math.round(w * 0.52)},0 ${w},${Math.round(h * 0.78)} ${Math.round(w * 0.25)},${Math.round(h * 0.78)}" fill="#fff7ed" fill-opacity="0.06"/>
        <rect x="0" y="${horizonY}" width="${w}" height="${h - horizonY}" fill="#1a0d06" fill-opacity="0.54"/>
      `;

    case 'craft_table': {
      const woodWaves: string[] = [];
      for (let i = 0; i < 6; i++) {
        const yOff = horizonY + 18 + i * Math.round((h - horizonY) / 6);
        woodWaves.push(`<path d="M 0 ${yOff} Q ${Math.round(w * 0.35)} ${yOff - 8} ${Math.round(w * 0.65)} ${yOff + 6} T ${w} ${yOff}" fill="none" stroke="#fbbf24" stroke-opacity="0.11" stroke-width="1.4"/>`);
      }
      return `
        <ellipse cx="${Math.round(w * 0.25)}" cy="${Math.round(h * 0.22)}" rx="${Math.round(w * 0.38)}" ry="${Math.round(h * 0.24)}" fill="#fde68a" opacity="0.16" filter="url(#waSoftBlur)"/>
        <polygon points="${Math.round(w * 0.05)},0 ${Math.round(w * 0.42)},0 ${Math.round(w * 0.85)},${horizonY} ${Math.round(w * 0.32)},${horizonY}" fill="#fef3c7" fill-opacity="0.07"/>
        <rect x="0" y="${horizonY}" width="${w}" height="${h - horizonY}" fill="#3b2314"/>
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="#b45309" stroke-opacity="0.55" stroke-width="2"/>
        ${woodWaves.join('')}
      `;
    }

    case 'kitchen_food':
    case 'cafe_bistro': {
      const bokehPoints = [
        [0.16, 0.18, 38],
        [0.34, 0.12, 48],
        [0.68, 0.14, 54],
        [0.86, 0.22, 40],
        [0.50, 0.08, 62],
      ];
      const bokeh = bokehPoints.map(([px, py, pr]) =>
        `<circle cx="${Math.round(w * px)}" cy="${Math.round(h * py)}" r="${Math.round(w * 0.05 + pr)}" fill="#fbbf24" opacity="0.18" filter="url(#waSoftBlur)"/>`
      );
      return `
        ${bokeh.join('')}
        <ellipse cx="${stageCenterX}" cy="${horizonY - 30}" rx="${Math.round(w * 0.44)}" ry="${Math.round(h * 0.22)}" fill="#ea580c" opacity="0.16" filter="url(#waSoftBlur)"/>
        <rect x="0" y="${horizonY}" width="${w}" height="${h - horizonY}" fill="#160803"/>
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="#ea580c" stroke-opacity="0.55" stroke-width="2"/>
      `;
    }

    case 'nature_fresh':
      return `
        <circle cx="${Math.round(w * 0.78)}" cy="${Math.round(h * 0.14)}" r="${Math.round(w * 0.32)}" fill="#86efac" opacity="0.22" filter="url(#waSoftBlur)"/>
        <ellipse cx="${stageCenterX}" cy="${stageCenterY}" rx="${Math.round(w * 0.40)}" ry="${Math.round(h * 0.25)}" fill="#22c55e" opacity="0.18" filter="url(#waSoftBlur)"/>
        <rect x="0" y="${horizonY}" width="${w}" height="${h - horizonY}" fill="#051c10"/>
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="#4ade80" stroke-opacity="0.35" stroke-width="2"/>
      `;

    case 'clinical_clean':
      return `
        <ellipse cx="${stageCenterX}" cy="${stageCenterY}" rx="${Math.round(w * 0.44)}" ry="${Math.round(h * 0.28)}" fill="#2dd4bf" opacity="0.22" filter="url(#waSoftBlur)"/>
        <circle cx="${Math.round(w * 0.2)}" cy="${Math.round(h * 0.22)}" r="${Math.round(w * 0.18)}" fill="#bae6fd" opacity="0.12" filter="url(#waSoftBlur)"/>
        <rect x="30" y="30" width="${w - 60}" height="${h - 60}" rx="28" fill="none" stroke="#2dd4bf" stroke-opacity="0.28" stroke-width="1.5"/>
        <rect x="0" y="${horizonY}" width="${w}" height="${h - horizonY}" fill="#041b2b" fill-opacity="0.65"/>
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="#2dd4bf" stroke-opacity="0.45" stroke-width="1.8"/>
      `;

    case 'showroom_auto':
    case 'sport_arena':
      return `
        <polygon points="0,0 ${Math.round(w * 0.24)},0 ${Math.round(w * 0.56)},${horizonY} ${Math.round(w * 0.14)},${horizonY}" fill="${theme.glowColor}" fill-opacity="0.10"/>
        <polygon points="${Math.round(w * 0.72)},0 ${w},0 ${w},${Math.round(h * 0.6)} ${Math.round(w * 0.54)},${horizonY}" fill="${theme.secondaryGlow}" fill-opacity="0.08"/>
        <rect x="${Math.round(w * 0.15)}" y="24" width="${Math.round(w * 0.70)}" height="6" rx="3" fill="#ffffff" fill-opacity="0.55"/>
        <rect x="0" y="${horizonY}" width="${w}" height="${h - horizonY}" fill="#030508" fill-opacity="0.72"/>
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="${theme.accent}" stroke-opacity="0.75" stroke-width="2.5"/>
      `;

    case 'event_stage':
      return `
        <polygon points="${Math.round(w * 0.12)},0 ${Math.round(w * 0.42)},0 ${Math.round(w * 0.76)},${horizonY} ${Math.round(w * 0.14)},${horizonY}" fill="#c084fc" fill-opacity="0.16"/>
        <polygon points="${Math.round(w * 0.62)},0 ${Math.round(w * 0.90)},0 ${Math.round(w * 0.88)},${horizonY} ${Math.round(w * 0.28)},${horizonY}" fill="#f472b6" fill-opacity="0.14"/>
        <circle cx="${stageCenterX}" cy="${stageCenterY}" r="${Math.round(w * 0.30)}" fill="${theme.accent}" opacity="0.20" filter="url(#waSoftBlur)"/>
        <rect x="0" y="${horizonY}" width="${w}" height="${h - horizonY}" fill="#0d041c" fill-opacity="0.74"/>
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="${theme.accent}" stroke-opacity="0.65" stroke-width="2"/>
      `;

    case 'executive_office':
    case 'academy_campus':
    case 'emerald_brand':
    case 'catalog_travertine':
    case 'catalog_obsidian':
    case 'catalog_culinary':
    case 'catalog_tech_glass':
    case 'catalog_botanical_linen':
    case 'catalog_executive':
    default:
      return `
        <ellipse cx="${stageCenterX}" cy="${stageCenterY}" rx="${Math.round(w * 0.44)}" ry="${Math.round(h * 0.28)}" fill="${theme.glowColor}" opacity="0.22" filter="url(#waSoftBlur)"/>
        <ellipse cx="${Math.round(w * 0.82)}" cy="${Math.round(h * 0.16)}" rx="${Math.round(w * 0.26)}" ry="${Math.round(h * 0.16)}" fill="${theme.secondaryGlow}" opacity="0.12" filter="url(#waSoftBlur)"/>
        <rect x="26" y="26" width="${w - 52}" height="${h - 52}" rx="22" fill="none" stroke="${theme.accent}" stroke-opacity="0.28" stroke-width="1.2"/>
        <path d="M 0 ${horizonY} L ${w} ${horizonY} L ${w} ${h} L 0 ${h} Z" fill="${theme.isLight ? '#cbd5e1' : '#020c14'}" fill-opacity="${theme.isLight ? '0.32' : '0.62'}"/>
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="${theme.accent}" stroke-opacity="0.45" stroke-width="1.5"/>
      `;
  }
}

export function computeSceneQrPlacement(params: {
  width: number;
  height: number;
  aspectRatio: StudioAspectRatio;
  qrSize: number;
  ctaLabel?: string;
  overlayPositions?: Partial<StudioLayerPositions> | null;
}): { qrX: number; qrY: number; ctaX: number; ctaY: number; ctaW: number } {
  const { width, height, aspectRatio, qrSize } = params;
  const isLandscape = aspectRatio === '16:9';
  const safeBottom = aspectRatio === '9:16' ? Math.round(height * 0.74) : Math.round(height * 0.92);
  const cx = Math.round(width / 2);
  const ctaClean = params.ctaLabel?.trim() ? params.ctaLabel.trim().slice(0, 28) : '';
  const pos = clampStudioLayerPositions(params.overlayPositions);
  const dx = Math.round((pos.ctaOffsetX / 100) * width);
  const dy = Math.round((pos.ctaOffsetY / 100) * height);

  if (isLandscape) {
    const textX = Math.round(width * 0.065);
    const ctaY = height - 134;
    const ctaW = ctaClean ? Math.min(300, Math.max(190, ctaClean.length * 11 + 52)) : 0;
    const baseQrX = ctaW > 0 ? textX + ctaW + 14 : textX;
    const baseQrY = ctaY + Math.round((54 - qrSize) / 2);
    return {
      qrX: Math.max(4, Math.min(width - qrSize - 4, baseQrX + dx)),
      qrY: Math.max(4, Math.min(height - qrSize - 4, baseQrY + dy)),
      ctaX: textX,
      ctaY,
      ctaW,
    };
  }

  const ctaY = safeBottom - 68;
  const maxRowW = Math.min(460, width - 72);
  const ctaW = ctaClean ? Math.max(180, maxRowW - qrSize - 16) : 0;
  const totalRowW = ctaW > 0 ? ctaW + 16 + qrSize : qrSize;
  const startX = cx - Math.round(totalRowW / 2);
  const baseQrX = ctaW > 0 ? startX + ctaW + 16 : cx - Math.round(qrSize / 2);
  const baseQrY = ctaY + Math.round((54 - qrSize) / 2);
  return {
    qrX: Math.max(4, Math.min(width - qrSize - 4, baseQrX + dx)),
    qrY: Math.max(4, Math.min(height - qrSize - 4, baseQrY + dy)),
    ctaX: startX,
    ctaY,
    ctaW,
  };
}

function buildInternalMannequinPromptLightingSvg(params: {
  promptText?: string;
  width: number;
  height: number;
  stageCenterX: number;
  stageCenterY: number;
  horizonY: number;
  accentHex: string;
}): string {
  const low = String(params.promptText || '').toLowerCase();
  let rimColor = params.accentHex;
  let secondaryGlow = '#f8fafc';
  if (/(nuit|night|neon|cyber|futur|club|violet|electro)/i.test(low)) {
    rimColor = '#22d3ee';
    secondaryGlow = '#a855f7';
  } else if (/(soleil|dor[ée]|gold|sunset|chaud|warm|plage|été|ete)/i.test(low)) {
    rimColor = '#f59e0b';
    secondaryGlow = '#fb7185';
  } else if (/(blanc|studio|minimal|épuré|epure|luxe|propre)/i.test(low)) {
    rimColor = '#e2e8f0';
    secondaryGlow = '#ffffff';
  } else if (/(nature|vert|botan|frais|bio|jardin)/i.test(low)) {
    rimColor = '#34d399';
    secondaryGlow = '#bef264';
  } else if (/(urbain|street|ville|chic|mode|paris|abidjan|dakar|lagos)/i.test(low)) {
    rimColor = '#fbbf24';
    secondaryGlow = '#38bdf8';
  }

  const archR = Math.round(Math.min(params.width, params.height) * 0.29);
  const archTopY = Math.max(90, params.stageCenterY - Math.round(archR * 1.15));
  return `
    <ellipse cx="${params.stageCenterX}" cy="${params.stageCenterY - 24}" rx="${Math.round(archR * 1.18)}" ry="${Math.round(archR * 1.32)}" fill="${rimColor}" opacity="0.16" filter="url(#waSoftBlur)"/>
    <ellipse cx="${Math.round(params.stageCenterX + archR * 0.35)}" cy="${Math.round(params.stageCenterY - archR * 0.45)}" rx="${Math.round(archR * 0.55)}" ry="${Math.round(archR * 0.55)}" fill="${secondaryGlow}" opacity="0.12" filter="url(#waSoftBlur)"/>
    <path d="M ${params.stageCenterX - archR} ${params.horizonY} L ${params.stageCenterX - archR} ${archTopY + archR} A ${archR} ${archR} 0 0 1 ${params.stageCenterX + archR} ${archTopY + archR} L ${params.stageCenterX + archR} ${params.horizonY}" fill="none" stroke="${rimColor}" stroke-opacity="0.34" stroke-width="2"/>
  `;
}

export function renderEditorialSceneSvgToPng(params: {
  width: number;
  height: number;
  aspectRatio: StudioAspectRatio;
  backdrop: StudioBackdropStyle;
  vertical: StudioVertical;
  customAccent?: string;
  customPrimary?: string;
  colorOverrides?: StudioColorOverrides;
  textStyle?: Partial<StudioTextStyleConfig> | null;
  overlayPositions?: Partial<StudioLayerPositions> | null;
  brandName?: string;
  badgeText?: string;
  headlineLines: string[];
  subtitleLines: string[];
  priceTag?: string;
  ctaLabel?: string;
  hasQr?: boolean;
  qrSize?: number;
  isMannequinLocal?: boolean;
  sceneHintPrompt?: string;
  hasProductPhoto: boolean;
  hideTextOverlay?: boolean;
  showCenterEmblemWhenNoPhoto?: boolean;
  skipBaseBackground?: boolean;
  applyScrims?: boolean;
}): Buffer {
  const { width, height, aspectRatio } = params;
  const theme = resolveBackdropTheme(
    params.backdrop,
    params.vertical,
    params.customAccent,
    params.customPrimary,
    params.colorOverrides
  );
  const tStyle = clampStudioTextStyle(params.textStyle);
  const pos = clampStudioLayerPositions(params.overlayPositions);
  const hasExplicitFont = Boolean(params.textStyle?.fontFamily);
  const explicitAlign = params.textStyle?.textAlign;

  const isLandscape = aspectRatio === '16:9';
  const safeTop = aspectRatio === '9:16' ? Math.round(height * 0.08) : Math.round(height * 0.07);
  const safeBottom = aspectRatio === '9:16' ? Math.round(height * 0.74) : Math.round(height * 0.92);
  const safeHeight = safeBottom - safeTop;
  const cx = Math.round(width / 2);

  const stageCenterX = isLandscape ? Math.round(width * 0.72) : cx;
  const stageCenterY = isLandscape ? Math.round(height * 0.50) : Math.round(safeTop + safeHeight * 0.56);
  const horizonY = isLandscape ? Math.round(height * 0.72) : Math.round(stageCenterY + safeHeight * 0.22);

  const podiumRx = Math.round(Math.min(width, height) * (isLandscape ? 0.20 : 0.28));
  const podiumRy = Math.max(20, Math.round(podiumRx * 0.20));
  const podiumY = horizonY + 4;

  const isLuxurySerif =
    params.backdrop === 'marble_luxury' ||
    params.backdrop === 'catalog_obsidian' ||
    params.backdrop === 'catalog_travertine' ||
    params.vertical === 'beaute' ||
    params.vertical === 'mode' ||
    params.vertical === 'bijoux_luxe';
  const fontMeta = TEXT_FONT_OPTIONS.find((f) => f.id === tStyle.fontFamily);
  const titleFont = hasExplicitFont && fontMeta
    ? `${fontMeta.svgFont}, Liberation Sans, sans-serif`
    : isLuxurySerif
    ? 'Liberation Serif'
    : 'Liberation Sans';
  const uiFont = hasExplicitFont && fontMeta
    ? `${fontMeta.svgFont}, Liberation Sans, sans-serif`
    : 'Liberation Sans';

  const brandClean = params.brandName?.trim() ? params.brandName.trim().toUpperCase().slice(0, 28) : '';
  const badgeClean = params.badgeText?.trim() ? params.badgeText.trim().toUpperCase().slice(0, 26) : '';
  const priceClean = params.priceTag?.trim() ? params.priceTag.trim().slice(0, 22) : '';
  const ctaClean = params.ctaLabel?.trim() ? params.ctaLabel.trim().slice(0, 28) : '';

  const defaultAnchor = isLandscape ? 'start' : 'middle';
  const textAnchor =
    explicitAlign === 'left'
      ? 'start'
      : explicitAlign === 'right'
      ? 'end'
      : explicitAlign === 'center' && params.textStyle?.textAlign
      ? isLandscape && !params.textStyle?.textAlign
        ? 'start'
        : 'middle'
      : defaultAnchor;
  const blockW = isLandscape ? Math.round(width * 0.44) : width - 96;
  const blockLeft = isLandscape ? Math.round(width * 0.065) : 48;
  const textX =
    textAnchor === 'start'
      ? blockLeft
      : textAnchor === 'end'
      ? blockLeft + blockW
      : isLandscape
      ? blockLeft + Math.round(blockW / 2)
      : cx;

  let cursorY = safeTop + (isLandscape ? 54 : 26);

  const overlayParts: string[] = [];
  const badgeBg = tStyle.badgeBgColor || theme.cardFill;
  const badgeTextCol = tStyle.badgeTextColor || theme.accent;
  const brandTextCol = tStyle.brandColor || (isDarkColor(theme.cardFill) ? '#ffffff' : '#0f172a');
  const priceBg = tStyle.priceBgColor || theme.cardFill;
  const priceTextCol = tStyle.priceTextColor || (isDarkColor(priceBg) ? '#ffffff' : '#0f172a');

  const wrapLayer = (content: string, dxPct: number, dyPct: number, scl: number, anchorX: number, anchorY: number) => {
    const dx = Math.round((dxPct / 100) * width);
    const dy = Math.round((dyPct / 100) * height);
    if (dx === 0 && dy === 0 && Math.abs(scl - 1) < 0.01) return content;
    return `<g transform="translate(${dx} ${dy}) translate(${anchorX} ${anchorY}) scale(${scl.toFixed(2)}) translate(${-anchorX} ${-anchorY})">${content}</g>`;
  };

  const strokeAttr =
    tStyle.strokeWidth > 0
      ? `stroke="${tStyle.strokeColor}" stroke-width="${(tStyle.strokeWidth * 1.4).toFixed(1)}" paint-order="stroke fill" stroke-linejoin="round"`
      : '';
  const textShadowAttr = tStyle.shadowEnabled ? `filter="url(#waTextShadow)"` : '';

  if (!params.hideTextOverlay) {
    // Agency-grade architectural corner frame & subtle hairline inset on editorial posters
    const inset = isLandscape ? 16 : 18;
    const arm = 18;
    overlayParts.push(`
      <g opacity="0.52">
        <rect x="${inset}" y="${inset}" width="${width - inset * 2}" height="${height - inset * 2}" rx="10" fill="none" stroke="${theme.accent}" stroke-opacity="0.22" stroke-width="1"/>
        <path d="M ${inset} ${inset + arm} L ${inset} ${inset} L ${inset + arm} ${inset}" fill="none" stroke="${theme.accent}" stroke-opacity="0.72" stroke-width="2" stroke-linecap="square"/>
        <path d="M ${width - inset - arm} ${inset} L ${width - inset} ${inset} L ${width - inset} ${inset + arm}" fill="none" stroke="${theme.accent}" stroke-opacity="0.72" stroke-width="2" stroke-linecap="square"/>
        <path d="M ${inset} ${height - inset - arm} L ${inset} ${height - inset} L ${inset + arm} ${height - inset}" fill="none" stroke="${theme.accent}" stroke-opacity="0.72" stroke-width="2" stroke-linecap="square"/>
        <path d="M ${width - inset - arm} ${height - inset} L ${width - inset} ${height - inset} L ${width - inset} ${height - inset - arm}" fill="none" stroke="${theme.accent}" stroke-opacity="0.72" stroke-width="2" stroke-linecap="square"/>
      </g>
    `);

    if (badgeClean && brandClean) {
      const badgeW = Math.min(Math.round(width * 0.44), Math.max(126, badgeClean.length * 9.5 + 34));
      const brandW = Math.min(Math.round(width * 0.44), Math.max(120, brandClean.length * 10 + 36));
      let hdrSvg = '';
      if (isLandscape) {
        hdrSvg = `
          <g filter="url(#waCardShadow)">
            <rect x="${blockLeft}" y="${cursorY - 18}" width="${badgeW}" height="30" rx="6" fill="${badgeBg}" fill-opacity="0.94" stroke="${theme.accent}" stroke-width="1.5"/>
            <rect x="${blockLeft}" y="${cursorY - 18}" width="5" height="30" rx="2" fill="${theme.accent}"/>
            <text x="${blockLeft + Math.round((badgeW + 4) / 2)}" y="${cursorY + 2}" text-anchor="middle" font-family="${uiFont}" font-weight="bold" font-size="11.5" letter-spacing="1.5" fill="${badgeTextCol}">${escapeXml(badgeClean)}</text>
            <rect x="${blockLeft + badgeW + 10}" y="${cursorY - 18}" width="${brandW}" height="30" rx="6" fill="${theme.cardFill}" fill-opacity="0.88" stroke="${theme.accent}" stroke-opacity="0.52" stroke-width="1.1"/>
            <text x="${blockLeft + badgeW + 10 + Math.round(brandW / 2)}" y="${cursorY + 2}" text-anchor="middle" font-family="${uiFont}" font-weight="bold" font-size="12" letter-spacing="2.2" fill="${brandTextCol}">${escapeXml(brandClean)}</text>
          </g>
        `;
      } else {
        const padSide = 36;
        hdrSvg = `
          <g filter="url(#waCardShadow)">
            <rect x="${padSide}" y="${cursorY - 18}" width="${badgeW}" height="30" rx="6" fill="${badgeBg}" fill-opacity="0.94" stroke="${theme.accent}" stroke-width="1.5"/>
            <rect x="${padSide}" y="${cursorY - 18}" width="5" height="30" rx="2" fill="${theme.accent}"/>
            <text x="${padSide + Math.round((badgeW + 4) / 2)}" y="${cursorY + 2}" text-anchor="middle" font-family="${uiFont}" font-weight="bold" font-size="11" letter-spacing="1.4" fill="${badgeTextCol}">${escapeXml(badgeClean)}</text>
            <rect x="${width - padSide - brandW}" y="${cursorY - 18}" width="${brandW}" height="30" rx="6" fill="${theme.cardFill}" fill-opacity="0.88" stroke="${theme.accent}" stroke-opacity="0.52" stroke-width="1.1"/>
            <text x="${width - padSide - Math.round(brandW / 2)}" y="${cursorY + 2}" text-anchor="middle" font-family="${uiFont}" font-weight="bold" font-size="12" letter-spacing="2.2" fill="${brandTextCol}">${escapeXml(brandClean)}</text>
          </g>
        `;
      }
      overlayParts.push(wrapLayer(hdrSvg, pos.headerOffsetX, pos.headerOffsetY, pos.headerScale, isLandscape ? blockLeft + 120 : cx, cursorY));
      cursorY += 46;
    } else if (badgeClean) {
      const badgeW = Math.min(width - 80, Math.max(134, badgeClean.length * 10 + 40));
      const bx = isLandscape ? blockLeft : cx - Math.round(badgeW / 2);
      const hdrSvg = `
        <g filter="url(#waCardShadow)">
          <rect x="${bx}" y="${cursorY - 18}" width="${badgeW}" height="30" rx="6" fill="${badgeBg}" fill-opacity="0.94" stroke="${theme.accent}" stroke-width="1.5"/>
          <rect x="${bx}" y="${cursorY - 18}" width="5" height="30" rx="2" fill="${theme.accent}"/>
          <text x="${bx + Math.round((badgeW + 4) / 2)}" y="${cursorY + 2}" text-anchor="middle" font-family="${uiFont}" font-weight="bold" font-size="11.5" letter-spacing="1.6" fill="${badgeTextCol}">${escapeXml(badgeClean)}</text>
        </g>
      `;
      overlayParts.push(wrapLayer(hdrSvg, pos.headerOffsetX, pos.headerOffsetY, pos.headerScale, bx + Math.round(badgeW / 2), cursorY));
      cursorY += 46;
    } else if (brandClean) {
      const bw = Math.min(width - 80, brandClean.length * 11 + 48);
      const bx = isLandscape ? blockLeft : cx - Math.round(bw / 2);
      const hdrSvg = `
        <g filter="url(#waCardShadow)">
          <rect x="${bx}" y="${cursorY - 18}" width="${bw}" height="32" rx="6" fill="${theme.cardFill}" fill-opacity="0.88" stroke="${theme.accent}" stroke-opacity="0.72" stroke-width="1.2"/>
          <line x1="${bx + 12}" y1="${cursorY - 16}" x2="${bx + bw - 12}" y2="${cursorY - 16}" stroke="#ffffff" stroke-opacity="0.28" stroke-width="1"/>
          <text x="${bx + Math.round(bw / 2)}" y="${cursorY + 3}" text-anchor="middle" font-family="${uiFont}" font-weight="bold" font-size="13" letter-spacing="2.8" fill="${brandTextCol}">${escapeXml(brandClean)}</text>
        </g>
      `;
      overlayParts.push(wrapLayer(hdrSvg, pos.headerOffsetX, pos.headerOffsetY, pos.headerScale, bx + Math.round(bw / 2), cursorY));
      cursorY += 48;
    }

    if (params.headlineLines.length > 0 || params.subtitleLines.length > 0) {
      const fSize = Math.round((isLandscape ? 39 : 35) * tStyle.titleSizeScale);
      const lineStep = Math.round(fSize * 1.18);
      const subSize = Math.round(15.5 * Math.max(0.85, Math.min(1.25, tStyle.titleSizeScale)));
      const subStep = Math.round(subSize * 1.45);
      const headlineFill =
        tStyle.headlineColor
          ? tStyle.headlineColor
          : params.colorOverrides?.textColor
          ? theme.textPrimary
          : params.skipBaseBackground && !theme.isLight
          ? '#ffffff'
          : theme.textPrimary;
      const subFill = tStyle.subtitleColor || theme.textMuted;

      const blockTop = cursorY - Math.round(fSize * 0.85) - 8;
      const headlineBlockH =
        params.headlineLines.length * lineStep +
        (params.subtitleLines.length > 0 ? params.subtitleLines.length * subStep + 6 : 0) +
        14;
      const titleParts: string[] = [];

      if (tStyle.titleBgOpacity > 0) {
        titleParts.push(
          `<rect x="${blockLeft - 14}" y="${blockTop}" width="${blockW + 28}" height="${headlineBlockH}" rx="14" fill="${tStyle.titleBgColor}" fill-opacity="${(tStyle.titleBgOpacity / 100).toFixed(2)}" stroke="rgba(255,255,255,0.14)" stroke-width="1"/>`
        );
      }

      if (params.headlineLines.length > 0) {
        params.headlineLines.forEach((line, idx) => {
          const formatted = tStyle.uppercaseHeadline ? line.toUpperCase() : line;
          titleParts.push(`
            <text x="${textX}" y="${cursorY + idx * lineStep}" text-anchor="${textAnchor}" font-family="${titleFont}" font-weight="bold" font-size="${fSize}" fill="${headlineFill}" ${strokeAttr} ${textShadowAttr}>${escapeXml(formatted)}</text>
          `);
        });
        cursorY += params.headlineLines.length * lineStep + 6;
      }

      if (params.subtitleLines.length > 0) {
        params.subtitleLines.forEach((line, idx) => {
          titleParts.push(`
            <text x="${textX}" y="${cursorY + idx * subStep}" text-anchor="${textAnchor}" font-family="${uiFont}" font-size="${subSize}" fill="${subFill}" ${strokeAttr} ${textShadowAttr}>${escapeXml(line)}</text>
          `);
        });
        cursorY += params.subtitleLines.length * subStep + 8;
      }

      overlayParts.push(
        wrapLayer(
          titleParts.join(''),
          pos.titleOffsetX,
          pos.titleOffsetY,
          pos.titleScale,
          blockLeft + Math.round(blockW / 2),
          blockTop + Math.round(headlineBlockH / 2)
        )
      );
    }

    if (priceClean) {
      const pw = Math.max(142, priceClean.length * 13 + 48);
      const px = isLandscape ? blockLeft : Math.min(width - pw - 28, stageCenterX + Math.round(podiumRx * 0.42));
      const py = isLandscape ? Math.max(cursorY + 12, height - 208) : Math.max(safeTop + 145, stageCenterY - Math.round(safeHeight * 0.30));
      const priceSvg = `
        <g filter="url(#waCardShadow)">
          <rect x="${px}" y="${py}" width="${pw}" height="46" rx="10" fill="${priceBg}" fill-opacity="0.95" stroke="${theme.accent}" stroke-width="1.8"/>
          <rect x="${px}" y="${py}" width="7" height="46" rx="3" fill="${theme.accent}"/>
          <line x1="${px + 12}" y1="${py + 2}" x2="${px + pw - 10}" y2="${py + 2}" stroke="#ffffff" stroke-opacity="0.32" stroke-width="1"/>
          <text x="${px + Math.round((pw + 6) / 2)}" y="${py + 29}" text-anchor="middle" font-family="JetBrains Mono" font-weight="bold" font-size="18" fill="${priceTextCol}">${escapeXml(priceClean)}</text>
        </g>
      `;
      overlayParts.push(wrapLayer(priceSvg, pos.priceOffsetX, pos.priceOffsetY, pos.priceScale, px + Math.round(pw / 2), py + 23));
    }

    const qrSize = params.qrSize || 58;
    const ctaDx = Math.round((pos.ctaOffsetX / 100) * width);
    const ctaDy = Math.round((pos.ctaOffsetY / 100) * height);
    if (params.hasQr) {
      const placement = computeSceneQrPlacement({
        width,
        height,
        aspectRatio,
        qrSize,
        ctaLabel: ctaClean,
        overlayPositions: pos,
      });
      if (ctaClean) {
        const isWhatsApp = /whatsapp|commander|chat|message/i.test(ctaClean) && !theme.hasCustomCtaBg && !tStyle.ctaBgColor;
        const ctaFill = tStyle.ctaBgColor || (isWhatsApp ? 'url(#waCtaGrad)' : theme.ctaBg);
        const ctaTextColor = tStyle.ctaTextColor || (isWhatsApp ? '#ffffff' : theme.ctaText);
        const ctaSvg = `
          <g filter="url(#waCardShadow)">
            <rect x="${placement.ctaX}" y="${placement.ctaY}" width="${placement.ctaW}" height="54" rx="14" fill="${ctaFill}"/>
            <rect x="${placement.ctaX + 1.5}" y="${placement.ctaY + 1.5}" width="${placement.ctaW - 3}" height="51" rx="12.5" fill="none" stroke="#ffffff" stroke-opacity="0.36" stroke-width="1.2"/>
            <text x="${placement.ctaX + Math.round(placement.ctaW / 2)}" y="${placement.ctaY + 34}" text-anchor="middle" font-family="${uiFont}" font-weight="bold" font-size="16" fill="${ctaTextColor}" ${textShadowAttr}>${escapeXml(ctaClean)}</text>
          </g>
        `;
        overlayParts.push(
          wrapLayer(ctaSvg, pos.ctaOffsetX, pos.ctaOffsetY, pos.ctaScale, placement.ctaX + Math.round(placement.ctaW / 2), placement.ctaY + 27)
        );
      }
      overlayParts.push(`
        <g filter="url(#waCardShadow)">
          <rect x="${placement.qrX - 4}" y="${placement.qrY - 4}" width="${qrSize + 8}" height="${qrSize + 8}" rx="10" fill="#ffffff"/>
        </g>
      `);
    } else if (ctaClean) {
      const isWhatsApp = /whatsapp|commander|chat|message/i.test(ctaClean) && !theme.hasCustomCtaBg && !tStyle.ctaBgColor;
      const ctaW = isLandscape ? Math.min(360, Math.max(220, ctaClean.length * 12 + 64)) : Math.min(440, width - 96);
      const ctaX = isLandscape ? blockLeft : cx - Math.round(ctaW / 2);
      const ctaY = isLandscape ? height - 134 : safeBottom - 68;
      const ctaFill = tStyle.ctaBgColor || (isWhatsApp ? 'url(#waCtaGrad)' : theme.ctaBg);
      const ctaTextColor = tStyle.ctaTextColor || (isWhatsApp ? '#ffffff' : theme.ctaText);
      const ctaSvg = `
        <g filter="url(#waCardShadow)">
          <rect x="${ctaX}" y="${ctaY}" width="${ctaW}" height="54" rx="14" fill="${ctaFill}"/>
          <rect x="${ctaX + 1.5}" y="${ctaY + 1.5}" width="${ctaW - 3}" height="51" rx="12.5" fill="none" stroke="#ffffff" stroke-opacity="0.36" stroke-width="1.2"/>
          <text x="${ctaX + Math.round(ctaW / 2)}" y="${ctaY + 34}" text-anchor="middle" font-family="${uiFont}" font-weight="bold" font-size="17" fill="${ctaTextColor}" ${textShadowAttr}>${escapeXml(ctaClean)}</text>
        </g>
      `;
      if (ctaDx !== 0 || ctaDy !== 0 || Math.abs(pos.ctaScale - 1) > 0.01) {
        overlayParts.push(wrapLayer(ctaSvg, pos.ctaOffsetX, pos.ctaOffsetY, pos.ctaScale, ctaX + Math.round(ctaW / 2), ctaY + 27));
      } else {
        overlayParts.push(ctaSvg);
      }
    }
  }

  const sectorMeta = TEMPLATE_CATEGORY_META[params.vertical as TemplateCategory];
  const isServiceSector = sectorMeta?.offerType === 'service';
  const sectorLabelShort = sectorMeta ? sectorMeta.label.split('&')[0].trim().slice(0, 22).toUpperCase() : 'OFFRE PREMIUM';

  const noPhotoCardW = Math.round(Math.min(width, height) * 0.48);
  const noPhotoCardH = Math.round(noPhotoCardW * 0.92);
  const noPhotoEmblem =
    !params.hasProductPhoto && params.showCenterEmblemWhenNoPhoto
      ? isServiceSector
        ? `
          <g filter="url(#waCardShadow)">
            <rect x="${stageCenterX - Math.round(noPhotoCardW / 2)}" y="${stageCenterY - Math.round(noPhotoCardH / 2)}" width="${noPhotoCardW}" height="${noPhotoCardH}" rx="28" fill="#090d16" fill-opacity="0.72" stroke="${theme.accent}" stroke-opacity="0.75" stroke-width="2"/>
            <rect x="${stageCenterX - Math.round(noPhotoCardW * 0.36)}" y="${stageCenterY - Math.round(noPhotoCardH * 0.32)}" width="${Math.round(noPhotoCardW * 0.72)}" height="32" rx="16" fill="${theme.accent}" fill-opacity="0.22"/>
            <text x="${stageCenterX}" y="${stageCenterY - Math.round(noPhotoCardH * 0.32) + 21}" text-anchor="middle" font-family="Liberation Sans" font-weight="bold" font-size="12" letter-spacing="1.5" fill="${theme.accent}">${escapeXml(sectorLabelShort)}</text>
            <polyline points="${stageCenterX - 64},${stageCenterY + 26} ${stageCenterX - 24},${stageCenterY - 2} ${stageCenterX + 12},${stageCenterY + 14} ${stageCenterX + 64},${stageCenterY - 24}" fill="none" stroke="${theme.accent}" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
            <circle cx="${stageCenterX + 64}" cy="${stageCenterY - 24}" r="6" fill="#ffffff"/>
            <rect x="${stageCenterX - 68}" y="${stageCenterY + 48}" width="136" height="8" rx="4" fill="#ffffff" fill-opacity="0.25"/>
            <rect x="${stageCenterX - 44}" y="${stageCenterY + 64}" width="88" height="7" rx="3.5" fill="#ffffff" fill-opacity="0.16"/>
          </g>
        `
        : `
          <g filter="url(#waCardShadow)">
            <rect x="${stageCenterX - Math.round(noPhotoCardW / 2)}" y="${stageCenterY - Math.round(noPhotoCardH / 2)}" width="${noPhotoCardW}" height="${noPhotoCardH}" rx="28" fill="${theme.cardFill}" fill-opacity="0.78" stroke="${theme.accent}" stroke-opacity="0.6" stroke-width="2"/>
            <circle cx="${stageCenterX}" cy="${stageCenterY - 12}" r="${Math.round(noPhotoCardW * 0.22)}" fill="${theme.accent}" fill-opacity="0.18" stroke="${theme.accent}" stroke-width="1.5"/>
            <polygon points="${stageCenterX},${stageCenterY - 40} ${stageCenterX + 24},${stageCenterY - 12} ${stageCenterX},${stageCenterY + 16} ${stageCenterX - 24},${stageCenterY - 12}" fill="${theme.accent}" fill-opacity="0.88"/>
            <text x="${stageCenterX}" y="${stageCenterY + 56}" text-anchor="middle" font-family="Liberation Sans" font-weight="bold" font-size="12" letter-spacing="1.8" fill="${theme.textMuted}">${escapeXml(sectorLabelShort)}</text>
          </g>
        `
      : '';

  const mannequinLookbookLayer =
    params.isMannequinLocal && !params.skipBaseBackground
      ? buildInternalMannequinPromptLightingSvg({
          promptText: params.sceneHintPrompt,
          width,
          height,
          stageCenterX,
          stageCenterY,
          horizonY,
          accentHex: theme.accent,
        })
      : '';

  const baseLayer = params.skipBaseBackground
    ? params.applyScrims && !params.hideTextOverlay
      ? `
      <rect x="0" y="0" width="${width}" height="${Math.min(height, safeTop + 155)}" fill="url(#waTopScrim)"/>
      <rect x="0" y="${Math.max(0, height - (isLandscape ? 190 : 390))}" width="${width}" height="${isLandscape ? 190 : 390}" fill="url(#waBottomScrim)"/>
    `
      : ''
    : `
      <rect x="0" y="0" width="${width}" height="${height}" fill="url(#waBgGrad)"/>
      ${renderSvgDecorLayer(params.backdrop, width, height, theme, stageCenterX, stageCenterY, horizonY)}
      ${mannequinLookbookLayer}
      <ellipse cx="${stageCenterX}" cy="${podiumY + 26}" rx="${Math.round(podiumRx * 1.06)}" ry="${Math.round(podiumRy * 1.15)}" fill="#000000" fill-opacity="${theme.isLight ? '0.16' : '0.52'}" filter="url(#waSoftBlur)"/>
      <path d="M ${stageCenterX - podiumRx} ${podiumY} L ${stageCenterX - podiumRx} ${podiumY + 22} A ${podiumRx} ${podiumRy} 0 0 0 ${stageCenterX + podiumRx} ${podiumY + 22} L ${stageCenterX + podiumRx} ${podiumY} Z" fill="${theme.podiumSide}"/>
      <ellipse cx="${stageCenterX}" cy="${podiumY}" rx="${podiumRx}" ry="${podiumRy}" fill="${theme.podiumTop}" stroke="${theme.accent}" stroke-opacity="0.55" stroke-width="1.5"/>
      <ellipse cx="${stageCenterX}" cy="${podiumY - 2}" rx="${Math.round(podiumRx * 0.72)}" ry="${Math.round(podiumRy * 0.60)}" fill="#ffffff" fill-opacity="${theme.isLight ? '0.65' : '0.10'}"/>
    `;

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <defs>
        <linearGradient id="waBgGrad" x1="0" y1="0" x2="0.3" y2="1">
          <stop offset="0%" stop-color="${theme.bgTop}"/>
          <stop offset="52%" stop-color="${theme.bgMid}"/>
          <stop offset="100%" stop-color="${theme.bgBottom}"/>
        </linearGradient>
        <linearGradient id="waFloorGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#e2e8f0"/>
          <stop offset="100%" stop-color="#cbd5e1"/>
        </linearGradient>
        <linearGradient id="waTopScrim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${theme.isLight ? theme.bgTop : '#020617'}" stop-opacity="${theme.isLight ? '0.78' : '0.58'}"/>
          <stop offset="100%" stop-color="${theme.isLight ? theme.bgTop : '#020617'}" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="waBottomScrim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${theme.isLight ? theme.bgBottom : '#020617'}" stop-opacity="0"/>
          <stop offset="100%" stop-color="${theme.isLight ? theme.bgBottom : '#020617'}" stop-opacity="${theme.isLight ? '0.82' : '0.64'}"/>
        </linearGradient>
        <linearGradient id="waCtaGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#25d366"/>
          <stop offset="100%" stop-color="#059669"/>
        </linearGradient>
        <filter id="waSoftBlur" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="24"/>
        </filter>
        <filter id="waCardShadow" x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="8" stdDeviation="10" flood-color="#000000" flood-opacity="0.32"/>
        </filter>
        <filter id="waTextShadow" x="-10%" y="-10%" width="120%" height="120%">
          <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="${tStyle.shadowColor || '#000000'}" flood-opacity="${theme.isLight && !params.textStyle?.shadowEnabled ? '0.08' : '0.58'}"/>
        </filter>
      </defs>
      ${baseLayer}
      ${noPhotoEmblem}
      ${overlayParts.join('\n')}
    </svg>
  `;

  const resvg = new Resvg(svg, {
    font: {
      fontFiles: FONT_FILES,
      loadSystemFonts: false,
      defaultFontFamily: 'Liberation Sans',
    },
  });
  return resvg.render().asPng();
}

export function renderEditorialCatalogSvgToPng(params: {
  width: number;
  height: number;
  aspectRatio: StudioAspectRatio;
  backdrop: StudioBackdropStyle;
  vertical: StudioVertical;
  customAccent?: string;
  customPrimary?: string;
  colorOverrides?: StudioColorOverrides;
  textStyle?: Partial<StudioTextStyleConfig> | null;
  overlayPositions?: Partial<StudioLayerPositions> | null;
  catalogLayout?: CatalogLayoutStyle;
  brandName?: string;
  badgeText?: string;
  headline?: string;
  subtitle?: string;
  ctaLabel?: string;
  hasQr: boolean;
  qrSize: number;
  items: Array<{ title: string; priceLabel?: string; tagLabel?: string; hasPhoto?: boolean }>;
  hideTextOverlay?: boolean;
  skipBaseBackground?: boolean;
}): {
  pngBuffer: Buffer;
  cellRects: Array<{ x: number; y: number; w: number; h: number }>;
  qrRect: { x: number; y: number };
} {
  const { width, height, aspectRatio, items } = params;
  const layout: CatalogLayoutStyle = params.catalogLayout || 'grid_glass';
  const theme = resolveBackdropTheme(
    params.backdrop,
    params.vertical,
    params.customAccent,
    params.customPrimary,
    params.colorOverrides
  );
  const tStyle = clampStudioTextStyle(params.textStyle);
  const pos = clampStudioLayerPositions(params.overlayPositions);
  const fontMeta = TEXT_FONT_OPTIONS.find((f) => f.id === tStyle.fontFamily);
  const hasExplicitFont = Boolean(params.textStyle?.fontFamily);

  const safeTop = aspectRatio === '9:16' ? Math.round(height * 0.08) : Math.round(height * 0.065);
  const safeBottom = aspectRatio === '9:16' ? Math.round(height * 0.74) : Math.round(height * 0.93);
  const safeHeight = safeBottom - safeTop;
  const padX = Math.round(width * 0.055);
  const usableW = width - padX * 2;

  const brandClean = params.brandName?.trim() ? params.brandName.trim().toUpperCase().slice(0, 26) : '';
  const badgeClean = params.badgeText?.trim() ? params.badgeText.trim().toUpperCase().slice(0, 24) : '';
  const rawHead = params.headline?.trim() ? params.headline.trim().slice(0, 36) : '';
  const headlineClean = tStyle.uppercaseHeadline ? rawHead.toUpperCase() : rawHead;
  const subtitleClean = params.subtitle?.trim() ? params.subtitle.trim().slice(0, 60) : '';
  const hasHeaderCopy = !params.hideTextOverlay && Boolean(brandClean || badgeClean || headlineClean || subtitleClean);
  const headerH = hasHeaderCopy ? (aspectRatio === '9:16' ? (subtitleClean ? 112 : 96) : (subtitleClean ? 92 : 78)) : 14;
  const footerH = !params.hideTextOverlay ? (aspectRatio === '9:16' ? 90 : 78) : 16;

  const gridTop = safeTop + headerH;
  const gridH = Math.max(240, safeHeight - headerH - footerH);
  const gap = 14;

  const isLuxuryFont =
    layout === 'luxe_showcase' ||
    layout === 'editorial_magazine' ||
    params.backdrop === 'marble_luxury' ||
    params.backdrop === 'catalog_obsidian' ||
    params.backdrop === 'catalog_travertine';
  const headerFont = hasExplicitFont && fontMeta
    ? `${fontMeta.svgFont}, Liberation Sans, sans-serif`
    : isLuxuryFont
    ? 'Liberation Serif'
    : 'Liberation Sans';
  const cardTextFill = isDarkColor(theme.cardFill) ? '#f8fafc' : '#0f172a';
  const cardMutedFill = isDarkColor(theme.cardFill) ? '#cbd5e1' : '#475569';
  const catStrokeAttr =
    tStyle.strokeWidth > 0
      ? `stroke="${tStyle.strokeColor}" stroke-width="${(tStyle.strokeWidth * 1.25).toFixed(1)}" paint-order="stroke fill" stroke-linejoin="round"`
      : '';
  const catShadowAttr = tStyle.shadowEnabled ? `filter="url(#waTextShadow)"` : '';
  const catHeadColor = tStyle.headlineColor || theme.textPrimary;
  const catSubColor = tStyle.subtitleColor || theme.textSecondary || '#cbd5e1';

  const headerParts: string[] = [];
  if (hasHeaderCopy) {
    let hy = safeTop + 22;
    if (brandClean) {
      headerParts.push(`
        <text x="${padX}" y="${hy}" font-family="${headerFont}" font-weight="bold" font-size="13" letter-spacing="2.4" fill="${tStyle.brandColor || theme.accent}">${escapeXml(brandClean)}</text>
      `);
    }
    if (badgeClean) {
      const bw = Math.min(Math.round(usableW * 0.45), Math.max(114, badgeClean.length * 9 + 32));
      const bx = width - padX - bw;
      headerParts.push(`
        <rect x="${bx}" y="${safeTop + 6}" width="${bw}" height="24" rx="5" fill="${tStyle.badgeBgColor || theme.cardFill}" fill-opacity="0.94" stroke="${theme.accent}" stroke-width="1.4"/>
        <rect x="${bx}" y="${safeTop + 6}" width="4" height="24" rx="1.5" fill="${theme.accent}"/>
        <text x="${bx + Math.round((bw + 4) / 2)}" y="${safeTop + 22}" text-anchor="middle" font-family="Liberation Sans" font-weight="bold" font-size="10.5" letter-spacing="1.2" fill="${tStyle.badgeTextColor || theme.accent}">${escapeXml(badgeClean)}</text>
      `);
    }
    if (brandClean || badgeClean) {
      hy += 30;
    }
    const catHeadX = tStyle.textAlign === 'center' ? Math.round(width / 2) : tStyle.textAlign === 'right' ? width - padX : padX;
    const catAnchor = tStyle.textAlign === 'center' ? 'middle' : tStyle.textAlign === 'right' ? 'end' : 'start';
    const catHeadSize = Math.round(27 * tStyle.titleSizeScale);
    if (headlineClean) {
      headerParts.push(`
        <text x="${catHeadX}" y="${hy}" text-anchor="${catAnchor}" font-family="${headerFont}" font-weight="bold" font-size="${catHeadSize}" fill="${catHeadColor}" ${catStrokeAttr} ${catShadowAttr}>${escapeXml(headlineClean)}</text>
      `);
      if (subtitleClean) {
        hy += 20;
        headerParts.push(`
          <text x="${catHeadX}" y="${hy}" text-anchor="${catAnchor}" font-family="${headerFont}" font-weight="500" font-size="13" fill="${catSubColor}" ${catStrokeAttr} ${catShadowAttr}>${escapeXml(subtitleClean)}</text>
        `);
      }
    } else if (subtitleClean) {
      headerParts.push(`
        <text x="${catHeadX}" y="${hy}" text-anchor="${catAnchor}" font-family="${headerFont}" font-weight="500" font-size="14" fill="${catSubColor}" ${catStrokeAttr} ${catShadowAttr}>${escapeXml(subtitleClean)}</text>
      `);
    }
  }

  // Compute flexible cell boxes according to layout style
  const boxes: Array<{ x: number; y: number; w: number; h: number; featured?: boolean; horizontal?: boolean }> = [];
  const n = items.length;

  if (layout === 'service_menu') {
    // Sleek 1-column (for 2-3 items) or 2-column horizontal rows (for 4-6 items) ideal for services & menus
    const cols = n >= 4 && aspectRatio !== '9:16' ? 2 : 1;
    const rows = Math.ceil(n / cols);
    const cellW = Math.floor((usableW - gap * (cols - 1)) / cols);
    const cellH = Math.floor((gridH - gap * (rows - 1)) / rows);
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      boxes.push({
        x: padX + c * (cellW + gap),
        y: gridTop + r * (cellH + gap),
        w: cellW,
        h: cellH,
        horizontal: true,
      });
    }
  } else if (layout === 'editorial_magazine' && n >= 3) {
    // Hero item #0 full width (portrait/square) or left 45% (landscape) + grid for remaining items
    if (aspectRatio === '16:9') {
      const leftW = Math.round(usableW * 0.42);
      boxes.push({ x: padX, y: gridTop, w: leftW, h: gridH, featured: true });
      const rightX = padX + leftW + gap;
      const rightW = usableW - leftW - gap;
      const rem = n - 1;
      const rCols = rem >= 3 ? 2 : 1;
      const rRows = Math.ceil(rem / rCols);
      const cw = Math.floor((rightW - gap * (rCols - 1)) / rCols);
      const ch = Math.floor((gridH - gap * (rRows - 1)) / rRows);
      for (let i = 0; i < rem; i++) {
        const r = Math.floor(i / rCols);
        const c = i % rCols;
        boxes.push({ x: rightX + c * (cw + gap), y: gridTop + r * (ch + gap), w: cw, h: ch });
      }
    } else {
      const heroH = Math.round(gridH * 0.42);
      boxes.push({ x: padX, y: gridTop, w: usableW, h: heroH, featured: true, horizontal: true });
      const rem = n - 1;
      const cols = 2;
      const rows = Math.ceil(rem / cols);
      const remTop = gridTop + heroH + gap;
      const remH = gridH - heroH - gap;
      const cw = Math.floor((usableW - gap * (cols - 1)) / cols);
      const ch = Math.floor((remH - gap * (rows - 1)) / rows);
      for (let i = 0; i < rem; i++) {
        const r = Math.floor(i / cols);
        const c = i % cols;
        boxes.push({ x: padX + c * (cw + gap), y: remTop + r * (ch + gap), w: cw, h: ch });
      }
    }
  } else if (layout === 'bento_modern' && n >= 4) {
    // Top row: 2 larger bento cards; bottom rows: 2 or 3 compact cards
    const topH = Math.round(gridH * 0.54);
    const botH = gridH - topH - gap;
    const topW = Math.floor((usableW - gap) / 2);
    boxes.push({ x: padX, y: gridTop, w: topW, h: topH, featured: true });
    boxes.push({ x: padX + topW + gap, y: gridTop, w: topW, h: topH, featured: true });
    const rem = n - 2;
    const cols = rem >= 3 ? 3 : 2;
    const rows = Math.ceil(rem / cols);
    const cw = Math.floor((usableW - gap * (cols - 1)) / cols);
    const ch = Math.floor((botH - gap * (rows - 1)) / rows);
    for (let i = 0; i < rem; i++) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      boxes.push({ x: padX + c * (cw + gap), y: gridTop + topH + gap + r * (ch + gap), w: cw, h: ch });
    }
  } else {
    const cols = aspectRatio === '16:9' ? (n >= 4 ? 3 : 2) : 2;
    const rows = Math.ceil(n / cols);
    const cellW = Math.floor((usableW - gap * (cols - 1)) / cols);
    const cellH = Math.floor((gridH - gap * (rows - 1)) / rows);
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / cols);
      const c = i % cols;
      boxes.push({
        x: padX + c * (cellW + gap),
        y: gridTop + r * (cellH + gap),
        w: cellW,
        h: cellH,
      });
    }
  }

  const cellRects: Array<{ x: number; y: number; w: number; h: number }> = [];
  const cardParts: string[] = [];

  items.forEach((it, idx) => {
    const box = boxes[idx];
    const { x, y, w: cellW, h: cellH } = box;
    const cardRadius = layout === 'luxe_showcase' ? 14 : layout === 'promo_mosaic' ? 16 : 22;
    const cardOpacity = params.skipBaseBackground ? (layout === 'grid_glass' ? '0.84' : '0.92') : '0.96';
    const strokeWidth = layout === 'luxe_showcase' ? '1.6' : layout === 'promo_mosaic' ? '2.0' : '1.2';

    const itemTitle = escapeXml(String(it.title || `Article ${idx + 1}`).slice(0, box.horizontal ? 32 : 22));
    const itemPrice = it.priceLabel ? escapeXml(String(it.priceLabel).slice(0, 16)) : '';
    const itemTag = it.tagLabel?.trim() ? escapeXml(it.tagLabel.trim().slice(0, 14).toUpperCase()) : '';
    const priceW = Math.max(74, itemPrice.length * 9.5 + 22);

    if (box.horizontal) {
      const thumbSize = Math.max(54, Math.min(Math.round(cellH * 0.78), Math.round(cellW * 0.34)));
      const wellX = x + 12;
      const wellY = y + Math.round((cellH - thumbSize) / 2);
      cellRects.push({ x: wellX + 4, y: wellY + 4, w: thumbSize - 8, h: thumbSize - 8 });

      const textStartX = wellX + thumbSize + 16;
      const midY = y + Math.round(cellH / 2);

      const serviceFallbackEmblem =
        it.hasPhoto === false
          ? `<circle cx="${wellX + Math.round(thumbSize / 2)}" cy="${wellY + Math.round(thumbSize / 2)}" r="${Math.round(thumbSize * 0.28)}" fill="${theme.accent}" fill-opacity="0.22" stroke="${theme.accent}" stroke-width="1.5"/>
             <text x="${wellX + Math.round(thumbSize / 2)}" y="${wellY + Math.round(thumbSize / 2) + 5}" text-anchor="middle" font-family="JetBrains Mono" font-weight="bold" font-size="16" fill="${theme.accent}">0${idx + 1}</text>`
          : '';

      cardParts.push(`
        <g filter="url(#waCardShadow)">
          <rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="${cardRadius}" fill="${theme.cardFill}" fill-opacity="${cardOpacity}" stroke="${theme.cardStroke}" stroke-opacity="${layout === 'luxe_showcase' ? '0.68' : '0.42'}" stroke-width="${strokeWidth}"/>
          <rect x="${wellX}" y="${wellY}" width="${thumbSize}" height="${thumbSize}" rx="14" fill="${theme.itemWellFill}" fill-opacity="0.92"/>
          ${serviceFallbackEmblem}
          ${
            !params.hideTextOverlay
              ? `
                ${
                  itemTag
                    ? `<text x="${textStartX}" y="${midY - 14}" font-family="Liberation Sans" font-weight="bold" font-size="10.5" letter-spacing="1.4" fill="${theme.accent}">${itemTag}</text>`
                    : ''
                }
                <text x="${textStartX}" y="${midY + (itemTag ? 7 : 5)}" font-family="${layout === 'luxe_showcase' ? 'Liberation Serif' : 'Liberation Sans'}" font-weight="bold" font-size="${box.featured ? 17 : 15}" fill="${cardTextFill}">${itemTitle}</text>
                ${
                  itemPrice
                    ? `
                      <rect x="${x + cellW - priceW - 14}" y="${midY - 15}" width="${priceW}" height="30" rx="15" fill="${theme.ctaBg}"/>
                      <text x="${x + cellW - 14 - Math.round(priceW / 2)}" y="${midY + 5}" text-anchor="middle" font-family="JetBrains Mono" font-weight="bold" font-size="12.5" fill="${theme.ctaText}">${itemPrice}</text>
                    `
                    : ''
                }
              `
              : ''
          }
        </g>
      `);
    } else {
      const wellPad = 10;
      const wellH = Math.max(72, cellH - (params.hideTextOverlay ? 20 : 54));
      cellRects.push({ x: x + wellPad + 6, y: y + wellPad + 6, w: cellW - (wellPad + 6) * 2, h: wellH - 12 });

      const serviceFallbackEmblem =
        it.hasPhoto === false
          ? `<circle cx="${x + Math.round(cellW / 2)}" cy="${y + wellPad + Math.round(wellH / 2)}" r="${Math.round(Math.min(cellW, wellH) * 0.24)}" fill="${theme.accent}" fill-opacity="0.18" stroke="${theme.accent}" stroke-width="1.6"/>
             <text x="${x + Math.round(cellW / 2)}" y="${y + wellPad + Math.round(wellH / 2) + 6}" text-anchor="middle" font-family="JetBrains Mono" font-weight="bold" font-size="20" fill="${theme.accent}">0${idx + 1}</text>`
          : '';

      const innerFrame =
        layout === 'luxe_showcase' || layout === 'editorial_magazine'
          ? `<rect x="${x + 5}" y="${y + 5}" width="${cellW - 10}" height="${cellH - 10}" rx="${Math.max(8, cardRadius - 4)}" fill="none" stroke="${theme.accent}" stroke-opacity="0.32" stroke-width="1"/>`
          : layout === 'grid_glass' || layout === 'bento_modern'
          ? `<line x1="${x + 18}" y1="${y + 2}" x2="${x + cellW - 18}" y2="${y + 2}" stroke="#ffffff" stroke-opacity="0.42" stroke-width="1.3"/>`
          : '';

      const tagPlaqueW = itemTag ? Math.min(Math.round(cellW * 0.56), Math.max(66, itemTag.length * 7.4 + 20)) : 0;
      const tagPlaque =
        !params.hideTextOverlay && itemTag
          ? `
            <polygon points="${x + 12},${y + 12} ${x + 12 + tagPlaqueW},${y + 12} ${x + 4 + tagPlaqueW},${y + 34} ${x + 12},${y + 34}" fill="${theme.accent}"/>
            <text x="${x + 18}" y="${y + 27}" font-family="Liberation Sans" font-weight="bold" font-size="9.5" letter-spacing="1.1" fill="${theme.ctaText}">${itemTag}</text>
          `
          : '';

      cardParts.push(`
        <g filter="url(#waCardShadow)">
          <rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="${cardRadius}" fill="${theme.cardFill}" fill-opacity="${cardOpacity}" stroke="${theme.cardStroke}" stroke-opacity="${layout === 'luxe_showcase' ? '0.72' : '0.45'}" stroke-width="${strokeWidth}"/>
          ${innerFrame}
          <rect x="${x + wellPad}" y="${y + wellPad}" width="${cellW - wellPad * 2}" height="${wellH}" rx="12" fill="${theme.itemWellFill}" fill-opacity="0.90"/>
          ${serviceFallbackEmblem}
          ${tagPlaque}
          ${
            !params.hideTextOverlay
              ? `<text x="${x + 14}" y="${y + cellH - 15}" font-family="${layout === 'luxe_showcase' ? 'Liberation Serif' : 'Liberation Sans'}" font-weight="bold" font-size="14.5" fill="${cardTextFill}">${itemTitle}</text>`
              : ''
          }
          ${
            !params.hideTextOverlay && itemPrice
              ? `
                <rect x="${x + cellW - priceW - 14}" y="${y + 14}" width="${priceW}" height="28" rx="8" fill="${theme.ctaBg}"/>
                <line x1="${x + cellW - priceW - 8}" y1="${y + 15.5}" x2="${x + cellW - 20}" y2="${y + 15.5}" stroke="#ffffff" stroke-opacity="0.35" stroke-width="1"/>
                <text x="${x + cellW - 14 - Math.round(priceW / 2)}" y="${y + 32}" text-anchor="middle" font-family="JetBrains Mono" font-weight="bold" font-size="12.5" fill="${theme.ctaText}">${itemPrice}</text>
              `
              : ''
          }
        </g>
      `);
    }
  });

  const ctaDx = Math.round((pos.ctaOffsetX / 100) * width);
  const ctaDy = Math.round((pos.ctaOffsetY / 100) * height);
  const qrRect = {
    x: Math.max(4, Math.min(width - params.qrSize - 4, width - padX - params.qrSize - 4 + ctaDx)),
    y: Math.max(4, Math.min(height - params.qrSize - 4, safeBottom - params.qrSize - 10 + ctaDy)),
  };

  let footerSvg = '';
  if (!params.hideTextOverlay) {
    const ctaText = params.ctaLabel?.trim() ? escapeXml(params.ctaLabel.trim().slice(0, 28)) : '';
    const ctaW = params.hasQr ? width - padX * 2 - params.qrSize - 18 : width - padX * 2;
    const catCtaBg = tStyle.ctaBgColor || theme.ctaBg;
    const catCtaTextCol = tStyle.ctaTextColor || theme.ctaText;
    if (ctaText) {
      footerSvg += `
        <g transform="translate(${ctaDx} ${ctaDy})" filter="url(#waCardShadow)">
          <rect x="${padX}" y="${safeBottom - 68}" width="${ctaW}" height="52" rx="14" fill="${catCtaBg}"/>
          <rect x="${padX + 1.5}" y="${safeBottom - 66.5}" width="${ctaW - 3}" height="49" rx="12.5" fill="none" stroke="#ffffff" stroke-opacity="0.34" stroke-width="1"/>
          <text x="${padX + Math.round(ctaW / 2)}" y="${safeBottom - 36}" text-anchor="middle" font-family="${headerFont}" font-weight="bold" font-size="16.5" fill="${catCtaTextCol}">${ctaText}</text>
        </g>
      `;
    }
    if (params.hasQr) {
      footerSvg += `
        <rect x="${qrRect.x - 4}" y="${qrRect.y - 4}" width="${params.qrSize + 8}" height="${params.qrSize + 8}" rx="12" fill="#ffffff"/>
      `;
    }
  }

  const baseLayer = params.skipBaseBackground
    ? `
      <rect x="0" y="0" width="${width}" height="${Math.min(height, safeTop + 140)}" fill="url(#waTopScrim)"/>
      <rect x="0" y="${Math.max(0, height - 220)}" width="${width}" height="220" fill="url(#waBottomScrim)"/>
    `
    : `
      <rect x="0" y="0" width="${width}" height="${height}" fill="url(#waBgGrad)"/>
      ${renderSvgDecorLayer(params.backdrop, width, height, theme, Math.round(width / 2), Math.round(height * 0.45), Math.round(height * 0.72))}
    `;

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <defs>
        <linearGradient id="waBgGrad" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stop-color="${theme.bgTop}"/>
          <stop offset="50%" stop-color="${theme.bgMid}"/>
          <stop offset="100%" stop-color="${theme.bgBottom}"/>
        </linearGradient>
        <linearGradient id="waFloorGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#e2e8f0"/>
          <stop offset="100%" stop-color="#cbd5e1"/>
        </linearGradient>
        <linearGradient id="waTopScrim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${theme.isLight ? '#ffffff' : '#020617'}" stop-opacity="${theme.isLight ? '0.62' : '0.68'}"/>
          <stop offset="100%" stop-color="${theme.isLight ? '#ffffff' : '#020617'}" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="waBottomScrim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="${theme.isLight ? '#ffffff' : '#020617'}" stop-opacity="0"/>
          <stop offset="100%" stop-color="${theme.isLight ? '#ffffff' : '#020617'}" stop-opacity="${theme.isLight ? '0.65' : '0.72'}"/>
        </linearGradient>
        <filter id="waSoftBlur" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="24"/>
        </filter>
        <filter id="waCardShadow" x="-15%" y="-15%" width="130%" height="130%">
          <feDropShadow dx="0" dy="6" stdDeviation="8" flood-color="#000000" flood-opacity="${theme.isLight ? '0.12' : '0.35'}"/>
        </filter>
        <filter id="waTextShadow" x="-10%" y="-10%" width="120%" height="120%">
          <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#000000" flood-opacity="${theme.isLight ? '0.08' : '0.45'}"/>
        </filter>
      </defs>
      ${baseLayer}
      ${headerParts.join('\n')}
      ${cardParts.join('\n')}
      ${footerSvg}
    </svg>
  `;

  const resvg = new Resvg(svg, {
    font: {
      fontFiles: FONT_FILES,
      loadSystemFonts: false,
      defaultFontFamily: 'Liberation Sans',
    },
  });

  return {
    pngBuffer: resvg.render().asPng(),
    cellRects,
    qrRect,
  };
}

/**
 * Renders advertiser Click-to-Edit custom decomposed layers (text, price badges, CTA buttons, shapes)
 * onto a transparent PNG matching exact canvas percentage geometry.
 */
export function renderDecomposedLayersOverlayPng(params: {
  width: number;
  height: number;
  layers: StudioEditableLayer[];
}): Buffer {
  const { width, height, layers } = params;
  const sorted = [...layers].sort((a, b) => (a.zIndex ?? 10) - (b.zIndex ?? 10));

  const elements: string[] = [];

  for (const layer of sorted) {
    if (
      layer.role === 'logo_slot' ||
      layer.role === 'product_slot' ||
      layer.role === 'decor_image' ||
      layer.role === 'screen_slot' ||
      layer.role === 'object_slot'
    ) {
      continue; // Raster/perspective/object assets composited cleanly by sharp / ImageMagick
    }
    const x = (layer.xPct / 100) * width;
    const y = (layer.yPct / 100) * height;
    const w = Math.max(16, (layer.wPct / 100) * width);
    const h = Math.max(12, (layer.hPct / 100) * height);
    const cx = x + w / 2;
    const cy = y + h / 2;
    const rotDeg =
      typeof layer.rotationDeg === 'number' && Number.isFinite(layer.rotationDeg)
        ? layer.rotationDeg
        : 0;
    const opacity = typeof layer.opacity === 'number' ? Math.max(0.05, Math.min(1, layer.opacity)) : 1;
    const rx =
      typeof layer.borderRadiusPct === 'number'
        ? Math.min(Math.min(w, h) / 2, (layer.borderRadiusPct / 100) * Math.min(w, h))
        : layer.role === 'cta_button' || layer.role === 'price_badge'
        ? Math.min(18, h * 0.35)
        : 6;

    const layerParts: string[] = [];

    if (layer.bgColor && /^#[0-9a-fA-F]{6}$/.test(layer.bgColor)) {
      layerParts.push(
        `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(
          1
        )}" rx="${rx.toFixed(1)}" fill="${layer.bgColor}" fill-opacity="${opacity.toFixed(2)}" ${
          layer.role === 'cta_button' || layer.role === 'price_badge' ? 'filter="url(#waLayerShadow)"' : ''
        }/>`
      );
    }

    if (layer.role !== 'accent_shape') {
      const rawText = (layer.text || '').trim();
      if (rawText) {
        const rawFontSize = Math.max(
          11,
          Math.min(height * 0.22, ((layer.fontSizePct ?? (layer.role === 'title' ? 4.5 : 2.8)) / 100) * height)
        );
        const align = layer.align === 'left' || layer.align === 'right' ? layer.align : 'center';
        const textAnchor = align === 'left' ? 'start' : align === 'right' ? 'end' : 'middle';
        const textX =
          align === 'left'
            ? x + Math.min(12, w * 0.05)
            : align === 'right'
            ? x + w - Math.min(12, w * 0.05)
            : x + w / 2;

        // Word-wrap conservatively to fit within layer width
        const approxCharW = rawFontSize * 0.56;
        const maxCharsPerLine = Math.max(6, Math.floor((w - 12) / approxCharW));
        const words = rawText.split(/\s+/);
        const lines: string[] = [];
        let current = '';
        for (const word of words) {
          if (!current) {
            current = word;
          } else if ((current + ' ' + word).length <= maxCharsPerLine) {
            current += ' ' + word;
          } else {
            lines.push(current);
            current = word;
            if (lines.length >= 3) break;
          }
        }
        if (current && lines.length < 3) lines.push(current);

        // Shrink font slightly if multi-line height exceeds container box
        let fontSize = rawFontSize;
        const lineHeight = fontSize * 1.18;
        if (lines.length * lineHeight > h * 1.05 && h > 20) {
          fontSize = Math.max(10, Math.floor((h * 0.92) / (lines.length * 1.18)));
        }
        const finalLineH = fontSize * 1.18;
        const blockH = lines.length * finalLineH;
        const startY = y + Math.max(fontSize, (h - blockH) / 2 + fontSize * 0.84);

        const fill = layer.color && /^#[0-9a-fA-F]{6}$/.test(layer.color) ? layer.color : '#ffffff';
        const fontWeight = layer.fontWeight === 'normal' ? 'normal' : 'bold';
        const filterAttr = !layer.bgColor ? 'filter="url(#waTextShadow)"' : '';

        lines.forEach((line, idx) => {
          const ly = startY + idx * finalLineH;
          layerParts.push(
            `<text x="${textX.toFixed(1)}" y="${ly.toFixed(1)}" text-anchor="${textAnchor}" font-family="Liberation Sans" font-weight="${fontWeight}" font-size="${fontSize.toFixed(
              1
            )}" fill="${fill}" fill-opacity="${opacity.toFixed(2)}" ${filterAttr}>${escapeXml(line)}</text>`
          );
        });
      }
    }

    if (layerParts.length > 0) {
      if (Math.abs(rotDeg) >= 0.5) {
        elements.push(
          `<g transform="rotate(${rotDeg.toFixed(1)} ${cx.toFixed(1)} ${cy.toFixed(1)})">${layerParts.join('\n')}</g>`
        );
      } else {
        elements.push(layerParts.join('\n'));
      }
    }
  }

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <defs>
        <filter id="waLayerShadow" x="-15%" y="-15%" width="130%" height="130%">
          <feDropShadow dx="0" dy="4" stdDeviation="6" flood-color="#000000" flood-opacity="0.32"/>
        </filter>
        <filter id="waTextShadow" x="-10%" y="-10%" width="120%" height="120%">
          <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#000000" flood-opacity="0.48"/>
        </filter>
      </defs>
      ${elements.join('\n')}
    </svg>
  `;

  const resvg = new Resvg(svg, {
    font: {
      fontFiles: FONT_FILES,
      loadSystemFonts: false,
      defaultFontFamily: 'Liberation Sans',
    },
  });
  return resvg.render().asPng();
}

/**
 * Luminance-preserving perimeter flood-fill backdrop recoloring on server HD export,
 * matching live browser preview behavior without altering foreground objects or shadows.
 */
function srgbToLabSrv(r: number, g: number, b: number): [number, number, number] {
  let sr = r / 255;
  let sg = g / 255;
  let sb = b / 255;
  sr = sr > 0.04045 ? Math.pow((sr + 0.055) / 1.055, 2.4) : sr / 12.92;
  sg = sg > 0.04045 ? Math.pow((sg + 0.055) / 1.055, 2.4) : sg / 12.92;
  sb = sb > 0.04045 ? Math.pow((sb + 0.055) / 1.055, 2.4) : sb / 12.92;

  const x = (sr * 0.4124564 + sg * 0.3575761 + sb * 0.1804375) / 0.95047;
  const y = sr * 0.2126729 + sg * 0.7151522 + sb * 0.072175;
  const z = (sr * 0.0193339 + sg * 0.119192 + sb * 0.9503041) / 1.08883;

  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

function labToSrgbSrv(L: number, a: number, b: number): [number, number, number] {
  const fy = (L + 16) / 116;
  const fx = a / 500 + fy;
  const fz = fy - b / 200;

  const inv = (t: number) => (t * t * t > 0.008856 ? t * t * t : (t - 16 / 116) / 7.787);
  const x = inv(fx) * 0.95047;
  const y = inv(fy);
  const z = inv(fz) * 1.08883;

  const sr = x * 3.2404542 + y * -1.5371385 + z * -0.4985314;
  const sg = x * -0.969266 + y * 1.8760108 + z * 0.041556;
  const sb = x * 0.0556434 + y * -0.2040259 + z * 1.0572252;

  const gamma = (c: number) => {
    const clamped = Math.max(0, Math.min(1, c));
    return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  };
  return [
    Math.round(gamma(sr) * 255),
    Math.round(gamma(sg) * 255),
    Math.round(gamma(sb) * 255),
  ];
}

function medianBandLabSrv(
  px: Buffer,
  w: number,
  h: number,
  coords: Array<[number, number]>
): [number, number, number] {
  const ls: number[] = [];
  const as: number[] = [];
  const bs: number[] = [];
  for (const [x, y] of coords) {
    const i4 = (Math.max(0, Math.min(h - 1, y)) * w + Math.max(0, Math.min(w - 1, x))) * 4;
    if (px[i4 + 3] < 200) continue;
    const [L, a, b] = srgbToLabSrv(px[i4], px[i4 + 1], px[i4 + 2]);
    ls.push(L);
    as.push(a);
    bs.push(b);
  }
  if (ls.length === 0) return [50, 0, 0];
  ls.sort((u, v) => u - v);
  as.sort((u, v) => u - v);
  bs.sort((u, v) => u - v);
  const mid = Math.floor(ls.length / 2);
  return [ls[mid], as[mid], bs[mid]];
}

export async function recolorStudioBackdropBuffer(
  buf: Buffer,
  tintHex: string,
  strengthPct = 78,
  secondaryTintHex?: string | null
): Promise<Buffer> {
  const cleanHex = sanitizeHex(tintHex, '#10b981').replace('#', '');
  const tr1 = parseInt(cleanHex.slice(0, 2), 16);
  const tg1 = parseInt(cleanHex.slice(2, 4), 16);
  const tb1 = parseInt(cleanHex.slice(4, 6), 16);
  const cleanHex2 = sanitizeHex(secondaryTintHex || tintHex, `#${cleanHex}`).replace('#', '');
  const tr2 = parseInt(cleanHex2.slice(0, 2), 16);
  const tg2 = parseInt(cleanHex2.slice(2, 4), 16);
  const tb2 = parseInt(cleanHex2.slice(4, 6), 16);
  const strength = Math.max(0.1, Math.min(1, strengthPct / 100));

  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const w = info.width;
  const h = info.height;
  const px = Buffer.from(data);
  const N = w * h;

  let transparentCount = 0;
  for (let i = 3; i < px.length; i += 4) {
    if (px[i] < 240) transparentCount++;
  }
  if (transparentCount / Math.max(1, N) >= 0.45) {
    return buf;
  }

  const labL = new Float32Array(N);
  const labA = new Float32Array(N);
  const labB = new Float32Array(N);
  for (let p = 0; p < N; p++) {
    const i4 = p * 4;
    const [L, a, b] = srgbToLabSrv(px[i4], px[i4 + 1], px[i4 + 2]);
    labL[p] = L;
    labA[p] = a;
    labB[p] = b;
  }

  const edge = new Float32Array(N);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const p = y * w + x;
      const dx =
        Math.abs(labL[p + 1] - labL[p - 1]) +
        Math.abs(labA[p + 1] - labA[p - 1]) * 0.7 +
        Math.abs(labB[p + 1] - labB[p - 1]) * 0.7;
      const dy =
        Math.abs(labL[p + w] - labL[p - w]) +
        Math.abs(labA[p + w] - labA[p - w]) * 0.7 +
        Math.abs(labB[p + w] - labB[p - w]) * 0.7;
      edge[p] = dx + dy;
    }
  }

  const clusterBorderLab = (coords: Array<[number, number]>): { lab: [number, number, number]; ratio: number } => {
    const bins = new Map<string, { sL: number; sA: number; sB: number; count: number }>();
    let valid = 0;
    for (const [bx, by] of coords) {
      const x = Math.max(0, Math.min(w - 1, bx));
      const y = Math.max(0, Math.min(h - 1, by));
      const p = y * w + x;
      if (px[p * 4 + 3] < 160) continue;
      valid++;
      const L = labL[p];
      const A = labA[p];
      const B = labB[p];
      const key = `${Math.round(L / 4) * 4}_${Math.round(A / 4) * 4}_${Math.round(B / 4) * 4}`;
      const existing = bins.get(key);
      if (existing) {
        existing.sL += L;
        existing.sA += A;
        existing.sB += B;
        existing.count++;
      } else {
        bins.set(key, { sL: L, sA: A, sB: B, count: 1 });
      }
    }
    const sorted = Array.from(bins.values()).sort((a, b) => b.count - a.count);
    const topBin = sorted[0];
    if (!topBin || valid === 0) return { lab: [50, 0, 0], ratio: 0 };
    const rL = topBin.sL / topBin.count;
    const rA = topBin.sA / topBin.count;
    const rB = topBin.sB / topBin.count;
    let cL = 0,
      cA = 0,
      cB = 0,
      cCnt = 0;
    for (const [bx, by] of coords) {
      const x = Math.max(0, Math.min(w - 1, bx));
      const y = Math.max(0, Math.min(h - 1, by));
      const p = y * w + x;
      if (px[p * 4 + 3] < 160) continue;
      const d = (labL[p] - rL) ** 2 + (labA[p] - rA) ** 2 + (labB[p] - rB) ** 2;
      if (d <= 14 * 14) {
        cL += labL[p];
        cA += labA[p];
        cB += labB[p];
        cCnt++;
      }
    }
    return {
      lab: cCnt > 0 ? [cL / cCnt, cA / cCnt, cB / cCnt] : [rL, rA, rB],
      ratio: cCnt / Math.max(1, valid),
    };
  };

  const topCoords: Array<[number, number]> = [];
  const botCoords: Array<[number, number]> = [];
  const leftCoords: Array<[number, number]> = [];
  const rightCoords: Array<[number, number]> = [];
  const allBorderCoords: Array<[number, number]> = [];
  const stepX = Math.max(2, Math.floor(w / 60));
  const stepY = Math.max(2, Math.floor(h / 60));
  for (let x = 0; x < w; x += stepX) {
    topCoords.push([x, 2], [x, 5]);
    botCoords.push([x, h - 3], [x, h - 6]);
    allBorderCoords.push([x, 2], [x, 5], [x, h - 3], [x, h - 6]);
  }
  for (let y = 0; y < h; y += stepY) {
    leftCoords.push([2, y], [5, y]);
    rightCoords.push([w - 3, y], [w - 6, y]);
    allBorderCoords.push([2, y], [5, y], [w - 3, y], [w - 6, y]);
  }
  const domBorder = clusterBorderLab(allBorderCoords);
  const topCluster = clusterBorderLab(topCoords);
  const botCluster = clusterBorderLab(botCoords);
  const leftCluster = clusterBorderLab(leftCoords);
  const rightCluster = clusterBorderLab(rightCoords);
  const sideLab = leftCluster.ratio >= rightCluster.ratio ? leftCluster.lab : rightCluster.lab;
  const topLab = topCluster.ratio >= 0.38 ? topCluster.lab : domBorder.lab;
  const botLab = botCluster.ratio >= 0.38 ? botCluster.lab : domBorder.lab;
  const domLab = domBorder.lab;

  const flatInteriorCoords: Array<[number, number]> = [];
  const intStepX = Math.max(3, Math.floor(w / 32));
  const intStepY = Math.max(3, Math.floor(h / 32));
  for (let y = intStepY; y < h - intStepY; y += intStepY) {
    for (let x = intStepX; x < w - intStepX; x += intStepX) {
      if (edge[y * w + x] < 8) {
        flatInteriorCoords.push([x, y]);
      }
    }
  }
  const flatInteriorCluster = clusterBorderLab(flatInteriorCoords);
  const hasStrongFlatInterior = flatInteriorCluster.ratio >= 0.22;
  const flatIntLab = flatInteriorCluster.lab;

  const refLabAtY = (y: number): [number, number, number] => {
    const t = h > 1 ? y / (h - 1) : 0;
    return [
      topLab[0] * (1 - t) + botLab[0] * t,
      topLab[1] * (1 - t) + botLab[1] * t,
      topLab[2] * (1 - t) + botLab[2] * t,
    ];
  };

  const visited = new Uint8Array(N);
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;

  const trySeed = (x: number, y: number) => {
    const idx = y * w + x;
    if (visited[idx] || px[idx * 4 + 3] < 160 || edge[idx] > 28) return;
    const [rL, rA, rB] = refLabAtY(y);
    const dL = labL[idx] - rL;
    const dA = labA[idx] - rA;
    const dB = labB[idx] - rB;
    const dTop =
      (labL[idx] - topLab[0]) ** 2 + (labA[idx] - topLab[1]) ** 2 + (labB[idx] - topLab[2]) ** 2;
    const dBot =
      (labL[idx] - botLab[0]) ** 2 + (labA[idx] - botLab[1]) ** 2 + (labB[idx] - botLab[2]) ** 2;
    const dSide =
      (labL[idx] - sideLab[0]) ** 2 + (labA[idx] - sideLab[1]) ** 2 + (labB[idx] - sideLab[2]) ** 2;
    const dDom =
      (labL[idx] - domLab[0]) ** 2 + (labA[idx] - domLab[1]) ** 2 + (labB[idx] - domLab[2]) ** 2;
    const dInt = hasStrongFlatInterior
      ? (labL[idx] - flatIntLab[0]) ** 2 + (labA[idx] - flatIntLab[1]) ** 2 + (labB[idx] - flatIntLab[2]) ** 2
      : 999999;
    const minRefSq = Math.min(dL * dL + dA * dA + dB * dB, dTop, dBot, dSide, dDom, dInt);
    if (minRefSq <= 26 * 26) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let x = 0; x < w; x++) {
    trySeed(x, 0);
    trySeed(x, h - 1);
  }
  for (let y = 0; y < h; y++) {
    trySeed(0, y);
    trySeed(w - 1, y);
  }

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % w;
    const cy = (cur - cx) / w;
    const cL = labL[cur];
    const cA = labA[cur];
    const cB = labB[cur];

    const neighbors = [
      cx > 0 ? cur - 1 : -1,
      cx + 1 < w ? cur + 1 : -1,
      cy > 0 ? cur - w : -1,
      cy + 1 < h ? cur + w : -1,
    ];
    for (const n of neighbors) {
      if (n < 0 || visited[n] || px[n * 4 + 3] < 160) continue;
      if (edge[n] > 32) continue;
      const stepSq = (labL[n] - cL) ** 2 + (labA[n] - cA) ** 2 + (labB[n] - cB) ** 2;
      if (stepSq <= 11.5 * 11.5) {
        visited[n] = 1;
        queue[tail++] = n;
        continue;
      }
      const ny = (n - (n % w)) / w;
      const [rL, rA, rB] = refLabAtY(ny);
      const refSq = (labL[n] - rL) ** 2 + (labA[n] - rA) ** 2 + (labB[n] - rB) ** 2;
      if (stepSq <= 18 * 18 && refSq <= 24 * 24) {
        visited[n] = 1;
        queue[tail++] = n;
      }
    }
  }

  // Robust fallback for split walls/floors, vignettes, framed borders, or studio gradients
  if (tail < N * 0.25) {
    for (let p = 0; p < N; p++) {
      if (visited[p] || px[p * 4 + 3] < 160 || edge[p] > 26) continue;
      const py = (p - (p % w)) / w;
      const [rL, rA, rB] = refLabAtY(py);
      const refSq = (labL[p] - rL) ** 2 + (labA[p] - rA) ** 2 + (labB[p] - rB) ** 2;
      const dTop = (labL[p] - topLab[0]) ** 2 + (labA[p] - topLab[1]) ** 2 + (labB[p] - topLab[2]) ** 2;
      const dBot = (labL[p] - botLab[0]) ** 2 + (labA[p] - botLab[1]) ** 2 + (labB[p] - botLab[2]) ** 2;
      const dSide = (labL[p] - sideLab[0]) ** 2 + (labA[p] - sideLab[1]) ** 2 + (labB[p] - sideLab[2]) ** 2;
      const dDom = (labL[p] - domLab[0]) ** 2 + (labA[p] - domLab[1]) ** 2 + (labB[p] - domLab[2]) ** 2;
      const dInt = hasStrongFlatInterior
        ? (labL[p] - flatIntLab[0]) ** 2 + (labA[p] - flatIntLab[1]) ** 2 + (labB[p] - flatIntLab[2]) ** 2
        : 999999;
      if (
        refSq <= 34 * 34 ||
        dTop <= 28 * 28 ||
        dBot <= 28 * 28 ||
        dSide <= 24 * 24 ||
        dDom <= 24 * 24 ||
        dInt <= 20 * 20
      ) {
        visited[p] = 1;
      }
    }
  }

  const bgWeight = new Float32Array(N);
  for (let p = 0; p < N; p++) bgWeight[p] = visited[p];
  for (let pass = 0; pass < 2; pass++) {
    const next = new Float32Array(bgWeight);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const p = y * w + x;
        if (visited[p] === 1 && edge[p] < 14) continue;
        next[p] =
          (bgWeight[p] * 2 +
            bgWeight[p - 1] +
            bgWeight[p + 1] +
            bgWeight[p - w] +
            bgWeight[p + w]) /
          6;
      }
    }
    bgWeight.set(next);
  }

  const target1 = srgbToLabSrv(tr1, tg1, tb1);
  const target2 = srgbToLabSrv(tr2, tg2, tb2);
  const effectiveStrength = strength >= 0.92 ? 1.0 : strength;

  for (let y = 0; y < h; y++) {
    const ty = h > 1 ? y / (h - 1) : 0;
    const tL = target1[0] * (1 - ty) + target2[0] * ty;
    const tA = target1[1] * (1 - ty) + target2[1] * ty;
    const tB = target1[2] * (1 - ty) + target2[2] * ty;
    const [gradRefL, gradRefA, gradRefB] = refLabAtY(y);

    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      const bw = bgWeight[idx];
      if (bw <= 0.04) continue;
      const i4 = idx * 4;
      if (px[i4 + 3] < 40) continue;

      const dGrad = (labL[idx] - gradRefL) ** 2 + (labA[idx] - gradRefA) ** 2 + (labB[idx] - gradRefB) ** 2;
      const dSide = (labL[idx] - sideLab[0]) ** 2 + (labA[idx] - sideLab[1]) ** 2 + (labB[idx] - sideLab[2]) ** 2;
      const dInt = hasStrongFlatInterior
        ? (labL[idx] - flatIntLab[0]) ** 2 + (labA[idx] - flatIntLab[1]) ** 2 + (labB[idx] - flatIntLab[2]) ** 2
        : 999999;
      const bestRefL =
        dInt < dGrad && dInt <= dSide
          ? flatIntLab[0]
          : dSide < dGrad
          ? sideLab[0]
          : gradRefL;

      const rawDevL = labL[idx] - bestRefL;
      const devL = Math.abs(rawDevL) < 2.5 ? 0 : rawDevL * 0.65;
      const newL = Math.max(0, Math.min(100, tL + devL));
      const [reR, reG, reB] = labToSrgbSrv(newL, tA, tB);
      const mix = effectiveStrength * bw;

      px[i4] = Math.round(px[i4] * (1 - mix) + reR * mix);
      px[i4 + 1] = Math.round(px[i4 + 1] * (1 - mix) + reG * mix);
      px[i4 + 2] = Math.round(px[i4 + 2] * (1 - mix) + reB * mix);
    }
  }

  return sharp(px, { raw: { width: w, height: h, channels: 4 } })
    .png()
    .toBuffer();
}

export async function recolorObjectSpriteBuffer(
  buf: Buffer,
  targetHex: string
): Promise<Buffer> {
  const cleanHex = sanitizeHex(targetHex, '#10b981').replace('#', '');
  const tr = parseInt(cleanHex.slice(0, 2), 16);
  const tg = parseInt(cleanHex.slice(2, 4), 16);
  const tb = parseInt(cleanHex.slice(4, 6), 16);

  const { data, info } = await sharp(buf).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = Buffer.from(data);

  const lumSamples: number[] = [];
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 40) continue;
    const [L] = srgbToLabSrv(px[i], px[i + 1], px[i + 2]);
    lumSamples.push(L);
  }
  if (lumSamples.length === 0) return buf;
  lumSamples.sort((a, b) => a - b);
  const medianL = lumSamples[Math.floor(lumSamples.length / 2)];
  const [tL, tA, tB] = srgbToLabSrv(tr, tg, tb);

  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 10) continue;
    const [pL] = srgbToLabSrv(px[i], px[i + 1], px[i + 2]);
    const devL = pL - medianL;
    const highlightDamp = pL > 86 ? Math.max(0.25, 1 - (pL - 86) / 14) : 1;
    const newL = Math.max(2, Math.min(98, tL + devL * 0.78));
    const [reR, reG, reB] = labToSrgbSrv(newL, tA * highlightDamp, tB * highlightDamp);
    px[i] = reR;
    px[i + 1] = reG;
    px[i + 2] = reB;
  }

  return sharp(px, { raw: { width: info.width, height: info.height, channels: 4 } })
    .png()
    .toBuffer();
}

/**
 * Applies unified global Studio Pro color grading (brightness, contrast, saturation, warmth)
 * to the composited HD output so background and added elements share cohesive studio finishing.
 */
export async function applyGlobalColorGradeBuffer(
  buf: Buffer,
  settings: StudioSceneColorSettings
): Promise<Buffer> {
  const b = Math.max(0.7, Math.min(1.3, (settings.brightnessPct ?? 100) / 100));
  const c = Math.max(0.7, Math.min(1.4, (settings.contrastPct ?? 100) / 100));
  const s = Math.max(0.4, Math.min(1.6, (settings.saturatePct ?? 100) / 100));
  const w = Math.max(-30, Math.min(30, settings.warmthPct ?? 0));

  let pipe = sharp(buf);
  if (Math.abs(b - 1) > 0.005 || Math.abs(s - 1) > 0.005) {
    pipe = pipe.modulate({ brightness: b, saturation: s });
  }
  if (Math.abs(c - 1) > 0.005) {
    pipe = pipe.linear(c, -(128 * c) + 128);
  }
  if (Math.abs(w) >= 2) {
    const meta = await sharp(buf).metadata();
    const width = meta.width || 720;
    const height = meta.height || 720;
    const tintColor = w > 0 ? { r: 245, g: 158, b: 11 } : { r: 56, g: 189, b: 248 };
    const alpha = Math.min(0.14, Math.abs(w) * 0.0042);
    const tintOverlay = await sharp({
      create: {
        width,
        height,
        channels: 4,
        background: { r: tintColor.r, g: tintColor.g, b: tintColor.b, alpha },
      },
    })
      .png()
      .toBuffer();
    const graded = await pipe.png().toBuffer();
    return sharp(graded)
      .composite([{ input: tintOverlay, blend: 'over' }])
      .png()
      .toBuffer();
  }
  return pipe.png().toBuffer();
}
