import { Resvg } from '@resvg/resvg-js';
import type { StudioAspectRatio, StudioBackdropStyle, StudioVertical } from './studioMediaEngine.service.ts';

const FONT_FILES = [
  '/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf',
  '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf',
  '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-Bold.ttf',
  '/usr/share/fonts/truetype/jetbrains-mono/JetBrainsMono-ExtraBold.ttf',
];

export interface BackdropThemePalette {
  id: StudioBackdropStyle;
  bgTop: string;
  bgMid: string;
  bgBottom: string;
  glowColor: string;
  secondaryGlow: string;
  accent: string;
  textPrimary: string;
  textMuted: string;
  cardFill: string;
  cardStroke: string;
  itemWellFill: string;
  podiumTop: string;
  podiumSide: string;
  ctaBg: string;
  ctaText: string;
  isLight: boolean;
}

export const BACKDROP_THEMES: Record<StudioBackdropStyle, BackdropThemePalette> = {
  emerald_brand: {
    id: 'emerald_brand',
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
  },
  studio_light: {
    id: 'studio_light',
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
  },
  marble_luxury: {
    id: 'marble_luxury',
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
  },
  sunset_warm: {
    id: 'sunset_warm',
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
  },
  neon_tech: {
    id: 'neon_tech',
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
  },
  craft_table: {
    id: 'craft_table',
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
  },
  nature_fresh: {
    id: 'nature_fresh',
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
  },
};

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

export function resolveBackdropTheme(
  backdrop: StudioBackdropStyle,
  _vertical: StudioVertical,
  customAccent?: string,
  customPrimary?: string
): BackdropThemePalette {
  const base = BACKDROP_THEMES[backdrop] || BACKDROP_THEMES.emerald_brand;
  const resolvedAccent = customAccent ? sanitizeHex(customAccent, base.accent) : base.accent;
  const resolvedPrimary = customPrimary ? sanitizeHex(customPrimary, base.bgTop) : base.bgTop;
  return {
    ...base,
    bgTop: resolvedPrimary,
    accent: resolvedAccent,
    ctaBg: resolvedAccent,
    ctaText: base.isLight && resolvedAccent === base.accent ? '#ffffff' : isDarkColor(resolvedAccent) ? '#ffffff' : '#0f172a',
  };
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
        <!-- Cyclorama Studio Softbox Reflections & Floor -->
        <ellipse cx="${Math.round(w * 0.22)}" cy="${Math.round(h * 0.14)}" rx="${Math.round(w * 0.38)}" ry="${Math.round(h * 0.22)}" fill="#ffffff" opacity="0.95" filter="url(#waSoftBlur)"/>
        <ellipse cx="${Math.round(w * 0.85)}" cy="${Math.round(h * 0.28)}" rx="${Math.round(w * 0.28)}" ry="${Math.round(h * 0.18)}" fill="#e0f2fe" opacity="0.55" filter="url(#waSoftBlur)"/>
        <path d="M 0 ${horizonY} Q ${Math.round(w * 0.5)} ${horizonY - 26} ${w} ${horizonY} L ${w} ${h} L 0 ${h} Z" fill="url(#waFloorGrad)" />
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="#ffffff" stroke-opacity="0.7" stroke-width="2" />
      `;

    case 'marble_luxury':
      return `
        <!-- Luxury Black & Gold Marble Veins + Warm Rim Halo -->
        <ellipse cx="${stageCenterX}" cy="${stageCenterY}" rx="${Math.round(w * 0.42)}" ry="${Math.round(h * 0.28)}" fill="${theme.glowColor}" opacity="0.16" filter="url(#waSoftBlur)"/>
        <path d="M -40 ${Math.round(h * 0.18)} C ${Math.round(w * 0.28)} ${Math.round(h * 0.25)}, ${Math.round(w * 0.62)} ${Math.round(h * 0.08)}, ${w + 40} ${Math.round(h * 0.34)}" fill="none" stroke="#eab308" stroke-opacity="0.22" stroke-width="2.2"/>
        <path d="M -40 ${Math.round(h * 0.20)} C ${Math.round(w * 0.32)} ${Math.round(h * 0.29)}, ${Math.round(w * 0.58)} ${Math.round(h * 0.12)}, ${w + 40} ${Math.round(h * 0.38)}" fill="none" stroke="#fef3c7" stroke-opacity="0.12" stroke-width="1"/>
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
        <!-- Neon Cyber Tech Grid + Dual Halo Rings -->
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
      return `
        <!-- Mediterranean Sunset Arches & Diagonal Sunbeam -->
        <circle cx="${Math.round(w * 0.78)}" cy="${Math.round(h * 0.18)}" r="${Math.round(w * 0.28)}" fill="#fb923c" opacity="0.28" filter="url(#waSoftBlur)"/>
        <path d="M ${Math.round(w * 0.12)} ${horizonY} L ${Math.round(w * 0.12)} ${Math.round(h * 0.36)} A ${Math.round(w * 0.38)} ${Math.round(w * 0.38)} 0 0 1 ${Math.round(w * 0.88)} ${Math.round(h * 0.36)} L ${Math.round(w * 0.88)} ${horizonY} Z" fill="#f97316" fill-opacity="0.11" stroke="#fed7aa" stroke-opacity="0.18" stroke-width="1.5"/>
        <path d="M ${Math.round(w * 0.24)} ${horizonY} L ${Math.round(w * 0.24)} ${Math.round(h * 0.42)} A ${Math.round(w * 0.26)} ${Math.round(w * 0.26)} 0 0 1 ${Math.round(w * 0.76)} ${Math.round(h * 0.42)} L ${Math.round(w * 0.76)} ${horizonY} Z" fill="#fde047" fill-opacity="0.07"/>
        <polygon points="0,0 ${Math.round(w * 0.52)},0 ${w},${Math.round(h * 0.78)} ${Math.round(w * 0.25)},${Math.round(h * 0.78)}" fill="#fff7ed" fill-opacity="0.06"/>
        <rect x="0" y="${horizonY}" width="${w}" height="${h - horizonY}" fill="#2b0e06" fill-opacity="0.58"/>
      `;

    case 'craft_table': {
      const woodWaves: string[] = [];
      for (let i = 0; i < 6; i++) {
        const yOff = horizonY + 18 + i * Math.round((h - horizonY) / 6);
        woodWaves.push(`<path d="M 0 ${yOff} Q ${Math.round(w * 0.35)} ${yOff - 8} ${Math.round(w * 0.65)} ${yOff + 6} T ${w} ${yOff}" fill="none" stroke="#fbbf24" stroke-opacity="0.11" stroke-width="1.4"/>`);
      }
      return `
        <!-- Artisan Atelier Warm Sunlight + Oak Table Grain -->
        <ellipse cx="${Math.round(w * 0.25)}" cy="${Math.round(h * 0.22)}" rx="${Math.round(w * 0.38)}" ry="${Math.round(h * 0.24)}" fill="#fde68a" opacity="0.16" filter="url(#waSoftBlur)"/>
        <polygon points="${Math.round(w * 0.05)},0 ${Math.round(w * 0.42)},0 ${Math.round(w * 0.85)},${horizonY} ${Math.round(w * 0.32)},${horizonY}" fill="#fef3c7" fill-opacity="0.07"/>
        <rect x="0" y="${horizonY}" width="${w}" height="${h - horizonY}" fill="#3b2314"/>
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="#b45309" stroke-opacity="0.55" stroke-width="2"/>
        ${woodWaves.join('')}
      `;
    }

    case 'kitchen_food': {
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
        <!-- Gourmet Kitchen Atmosphere & Warm Ambient Bokeh -->
        ${bokeh.join('')}
        <ellipse cx="${stageCenterX}" cy="${horizonY - 30}" rx="${Math.round(w * 0.44)}" ry="${Math.round(h * 0.22)}" fill="#ea580c" opacity="0.16" filter="url(#waSoftBlur)"/>
        <!-- Kitchen Worktop / Slate Serving Platter Background -->
        <rect x="0" y="${horizonY}" width="${w}" height="${h - horizonY}" fill="#160803"/>
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="#ea580c" stroke-opacity="0.55" stroke-width="2"/>
        <!-- Fine Wood / Slate Texture Lines -->
        <path d="M 0 ${horizonY + 24} Q ${Math.round(w * 0.4)} ${horizonY + 16} ${w} ${horizonY + 28}" fill="none" stroke="#f59e0b" stroke-opacity="0.12" stroke-width="1.5"/>
        <path d="M 0 ${horizonY + 54} Q ${Math.round(w * 0.6)} ${horizonY + 44} ${w} ${horizonY + 58}" fill="none" stroke="#f59e0b" stroke-opacity="0.10" stroke-width="1.2"/>
      `;
    }

    case 'nature_fresh':
      return `
        <!-- Fresh Botanical Sunlight & Dappled Canopy Shadow -->
        <circle cx="${Math.round(w * 0.78)}" cy="${Math.round(h * 0.14)}" r="${Math.round(w * 0.32)}" fill="#86efac" opacity="0.22" filter="url(#waSoftBlur)"/>
        <ellipse cx="${stageCenterX}" cy="${stageCenterY}" rx="${Math.round(w * 0.40)}" ry="${Math.round(h * 0.25)}" fill="#22c55e" opacity="0.18" filter="url(#waSoftBlur)"/>
        <polygon points="${Math.round(w * 0.1)},0 ${Math.round(w * 0.45)},0 ${Math.round(w * 0.88)},${horizonY} ${Math.round(w * 0.35)},${horizonY}" fill="#f0fdf4" fill-opacity="0.08"/>
        <!-- Organic Ground Floor -->
        <rect x="0" y="${horizonY}" width="${w}" height="${h - horizonY}" fill="#051c10"/>
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="#4ade80" stroke-opacity="0.35" stroke-width="2"/>
      `;

    case 'emerald_brand':
    default:
      return `
        <!-- Emerald Jewel Showcase + Art-Deco Gold Accents -->
        <ellipse cx="${stageCenterX}" cy="${stageCenterY}" rx="${Math.round(w * 0.44)}" ry="${Math.round(h * 0.28)}" fill="${theme.glowColor}" opacity="0.22" filter="url(#waSoftBlur)"/>
        <ellipse cx="${Math.round(w * 0.82)}" cy="${Math.round(h * 0.16)}" rx="${Math.round(w * 0.26)}" ry="${Math.round(h * 0.16)}" fill="${theme.secondaryGlow}" opacity="0.12" filter="url(#waSoftBlur)"/>
        <rect x="26" y="26" width="${w - 52}" height="${h - 52}" rx="22" fill="none" stroke="${theme.accent}" stroke-opacity="0.28" stroke-width="1.2"/>
        <path d="M 0 ${horizonY} L ${w} ${horizonY} L ${w} ${h} L 0 ${h} Z" fill="#02140f" fill-opacity="0.62"/>
        <line x1="0" y1="${horizonY}" x2="${w}" y2="${horizonY}" stroke="${theme.accent}" stroke-opacity="0.40" stroke-width="1.5"/>
      `;
  }
}

export function renderEditorialSceneSvgToPng(params: {
  width: number;
  height: number;
  aspectRatio: StudioAspectRatio;
  backdrop: StudioBackdropStyle;
  vertical: StudioVertical;
  customAccent?: string;
  customPrimary?: string;
  brandName?: string;
  headlineLines: string[];
  subtitleLines: string[];
  priceTag?: string;
  ctaLabel?: string;
  hasProductPhoto: boolean;
  hideTextOverlay?: boolean;
  showCenterEmblemWhenNoPhoto?: boolean;
  skipBaseBackground?: boolean;
  applyScrims?: boolean;
}): Buffer {
  const { width, height, aspectRatio } = params;
  const theme = resolveBackdropTheme(params.backdrop, params.vertical, params.customAccent, params.customPrimary);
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

  const isLuxurySerif = params.backdrop === 'marble_luxury' || params.vertical === 'beaute' || params.vertical === 'mode';
  const titleFont = isLuxurySerif ? 'Liberation Serif' : 'Liberation Sans';

  const brandClean = params.brandName?.trim() ? params.brandName.trim().toUpperCase().slice(0, 28) : '';
  const priceClean = params.priceTag?.trim() ? params.priceTag.trim().slice(0, 22) : '';
  const ctaClean = params.ctaLabel?.trim() ? params.ctaLabel.trim().slice(0, 28) : '';

  const textAnchor = isLandscape ? 'start' : 'middle';
  const textX = isLandscape ? Math.round(width * 0.065) : cx;
  let cursorY = safeTop + (isLandscape ? 54 : 26);

  const overlayParts: string[] = [];

  if (!params.hideTextOverlay) {
    if (brandClean) {
      const bw = Math.min(width - 80, brandClean.length * 11 + 44);
      const bx = isLandscape ? textX : cx - Math.round(bw / 2);
      overlayParts.push(`
        <g filter="url(#waCardShadow)">
          <rect x="${bx}" y="${cursorY - 18}" width="${bw}" height="32" rx="16" fill="#090d16" fill-opacity="0.80" stroke="${theme.accent}" stroke-opacity="0.85" stroke-width="1.4"/>
          <text x="${isLandscape ? bx + 22 : cx}" y="${cursorY + 3}" text-anchor="${textAnchor}" font-family="Liberation Sans" font-weight="bold" font-size="13" letter-spacing="2.6" fill="#ffffff">${escapeXml(brandClean)}</text>
        </g>
      `);
      cursorY += 46;
    }

    if (params.headlineLines.length > 0) {
      const fSize = isLandscape ? 38 : 34;
      const lineStep = isLandscape ? 46 : 42;
      params.headlineLines.forEach((line, idx) => {
        overlayParts.push(`
          <text x="${textX}" y="${cursorY + idx * lineStep}" text-anchor="${textAnchor}" font-family="${titleFont}" font-weight="bold" font-size="${fSize}" fill="${theme.isLight ? '#0f172a' : '#ffffff'}" filter="url(#waTextShadow)">${escapeXml(line)}</text>
        `);
      });
      cursorY += params.headlineLines.length * lineStep + 6;
    }

    if (params.subtitleLines.length > 0) {
      params.subtitleLines.forEach((line, idx) => {
        overlayParts.push(`
          <text x="${textX}" y="${cursorY + idx * 24}" text-anchor="${textAnchor}" font-family="Liberation Sans" font-size="15.5" fill="${theme.textMuted}" filter="url(#waTextShadow)">${escapeXml(line)}</text>
        `);
      });
      cursorY += params.subtitleLines.length * 24 + 8;
    }

    if (priceClean) {
      const pw = Math.max(136, priceClean.length * 13 + 42);
      const px = isLandscape ? textX : Math.min(width - pw - 28, stageCenterX + Math.round(podiumRx * 0.42));
      const py = isLandscape ? Math.max(cursorY + 12, height - 208) : Math.max(safeTop + 145, stageCenterY - Math.round(safeHeight * 0.30));
      overlayParts.push(`
        <g filter="url(#waCardShadow)">
          <rect x="${px}" y="${py}" width="${pw}" height="46" rx="23" fill="#090d16" fill-opacity="0.88" stroke="${theme.accent}" stroke-width="2"/>
          <text x="${px + Math.round(pw / 2)}" y="${py + 29}" text-anchor="middle" font-family="JetBrains Mono" font-weight="bold" font-size="18" fill="#ffffff">${escapeXml(priceClean)}</text>
        </g>
      `);
    }

    if (ctaClean) {
      const isWhatsApp = /whatsapp|commander|chat|message/i.test(ctaClean);
      const ctaW = isLandscape ? Math.min(360, Math.max(220, ctaClean.length * 12 + 64)) : Math.min(440, width - 96);
      const ctaX = isLandscape ? textX : cx - Math.round(ctaW / 2);
      const ctaY = isLandscape ? height - 134 : safeBottom - 68;
      const ctaFill = isWhatsApp ? 'url(#waCtaGrad)' : theme.ctaBg;
      const ctaTextColor = isWhatsApp ? '#ffffff' : theme.ctaText;
      overlayParts.push(`
        <g filter="url(#waCardShadow)">
          <rect x="${ctaX}" y="${ctaY}" width="${ctaW}" height="54" rx="27" fill="${ctaFill}"/>
          <rect x="${ctaX + 1.5}" y="${ctaY + 1.5}" width="${ctaW - 3}" height="51" rx="25.5" fill="none" stroke="#ffffff" stroke-opacity="0.32" stroke-width="1.2"/>
          <text x="${ctaX + Math.round(ctaW / 2)}" y="${ctaY + 34}" text-anchor="middle" font-family="Liberation Sans" font-weight="bold" font-size="17" fill="${ctaTextColor}" filter="url(#waTextShadow)">${escapeXml(ctaClean)}</text>
        </g>
      `);
    }
  }

  const noPhotoCardW = Math.round(Math.min(width, height) * 0.44);
  const noPhotoCardH = Math.round(noPhotoCardW * 1.12);
  const noPhotoEmblem =
    !params.hasProductPhoto && params.showCenterEmblemWhenNoPhoto
      ? `
        <g filter="url(#waCardShadow)">
          <rect x="${stageCenterX - Math.round(noPhotoCardW / 2)}" y="${stageCenterY - Math.round(noPhotoCardH / 2)}" width="${noPhotoCardW}" height="${noPhotoCardH}" rx="28" fill="${theme.cardFill}" fill-opacity="0.78" stroke="${theme.accent}" stroke-opacity="0.6" stroke-width="2"/>
          <circle cx="${stageCenterX}" cy="${stageCenterY - 20}" r="${Math.round(noPhotoCardW * 0.24)}" fill="${theme.accent}" fill-opacity="0.18" stroke="${theme.accent}" stroke-width="1.5"/>
          <polygon points="${stageCenterX},${stageCenterY - 48} ${stageCenterX + 26},${stageCenterY - 20} ${stageCenterX},${stageCenterY + 8} ${stageCenterX - 26},${stageCenterY - 20}" fill="${theme.accent}" fill-opacity="0.85"/>
        </g>
      `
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
      <!-- Sculpted 3D Podium & Contact Shadow -->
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
          <stop offset="0%" stop-color="#020617" stop-opacity="0.58"/>
          <stop offset="100%" stop-color="#020617" stop-opacity="0"/>
        </linearGradient>
        <linearGradient id="waBottomScrim" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#020617" stop-opacity="0"/>
          <stop offset="100%" stop-color="#020617" stop-opacity="0.64"/>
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
          <feDropShadow dx="0" dy="2" stdDeviation="3" flood-color="#000000" flood-opacity="${theme.isLight ? '0.08' : '0.45'}"/>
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
  brandName?: string;
  headline?: string;
  ctaLabel?: string;
  hasQr: boolean;
  qrSize: number;
  items: Array<{ title: string; priceLabel?: string }>;
  hideTextOverlay?: boolean;
}): {
  pngBuffer: Buffer;
  cellRects: Array<{ x: number; y: number; w: number; h: number }>;
  qrRect: { x: number; y: number };
} {
  const { width, height, aspectRatio, items } = params;
  const theme = resolveBackdropTheme(params.backdrop, params.vertical, params.customAccent, params.customPrimary);
  const safeTop = aspectRatio === '9:16' ? Math.round(height * 0.08) : Math.round(height * 0.065);
  const safeBottom = aspectRatio === '9:16' ? Math.round(height * 0.74) : Math.round(height * 0.93);
  const safeHeight = safeBottom - safeTop;
  const padX = Math.round(width * 0.055);

  const brandClean = params.brandName?.trim() ? params.brandName.trim().toUpperCase().slice(0, 26) : '';
  const headlineClean = params.headline?.trim() ? params.headline.trim().slice(0, 36) : '';
  const hasHeaderCopy = !params.hideTextOverlay && Boolean(brandClean || headlineClean);
  const headerH = hasHeaderCopy ? (aspectRatio === '9:16' ? 96 : 78) : 14;
  const footerH = !params.hideTextOverlay ? (aspectRatio === '9:16' ? 94 : 80) : 16;

  const cols = aspectRatio === '16:9' ? (items.length >= 4 ? 3 : 2) : 2;
  const rows = Math.ceil(items.length / cols);
  const gridTop = safeTop + headerH;
  const gridH = Math.max(240, safeHeight - headerH - footerH);
  const gap = 16;
  const cellW = Math.floor((width - padX * 2 - gap * (cols - 1)) / cols);
  const cellH = Math.floor((gridH - gap * (rows - 1)) / rows);

  const headerParts: string[] = [];
  if (hasHeaderCopy) {
    let hy = safeTop + 20;
    if (brandClean) {
      headerParts.push(`
        <text x="${padX}" y="${hy}" font-family="Liberation Sans" font-weight="bold" font-size="13" letter-spacing="2.2" fill="${theme.accent}">${escapeXml(brandClean)}</text>
      `);
      hy += 30;
    }
    if (headlineClean) {
      const titleFont = params.backdrop === 'marble_luxury' ? 'Liberation Serif' : 'Liberation Sans';
      headerParts.push(`
        <text x="${padX}" y="${hy}" font-family="${titleFont}" font-weight="bold" font-size="26" fill="${theme.textPrimary}">${escapeXml(headlineClean)}</text>
      `);
    }
  }

  const cellRects: Array<{ x: number; y: number; w: number; h: number }> = [];
  const cardParts: string[] = [];

  items.forEach((it, idx) => {
    const r = Math.floor(idx / cols);
    const c = idx % cols;
    const x = padX + c * (cellW + gap);
    const y = gridTop + r * (cellH + gap);
    const wellPad = 10;
    const wellH = Math.max(80, cellH - (params.hideTextOverlay ? 20 : 54));

    cellRects.push({ x: x + wellPad + 6, y: y + wellPad + 6, w: cellW - (wellPad + 6) * 2, h: wellH - 12 });

    const itemTitle = escapeXml(String(it.title || `Article ${idx + 1}`).slice(0, 22));
    const itemPrice = it.priceLabel ? escapeXml(String(it.priceLabel).slice(0, 16)) : '';
    const priceW = Math.max(76, itemPrice.length * 9.5 + 24);

    cardParts.push(`
      <g filter="url(#waCardShadow)">
        <rect x="${x}" y="${y}" width="${cellW}" height="${cellH}" rx="20" fill="${theme.cardFill}" stroke="${theme.cardStroke}" stroke-opacity="0.45" stroke-width="1.3"/>
        <rect x="${x + wellPad}" y="${y + wellPad}" width="${cellW - wellPad * 2}" height="${wellH}" rx="14" fill="${theme.itemWellFill}" fill-opacity="0.88"/>
        ${
          !params.hideTextOverlay
            ? `<text x="${x + 14}" y="${y + cellH - 18}" font-family="Liberation Sans" font-weight="bold" font-size="14" fill="${theme.textPrimary}">${itemTitle}</text>`
            : ''
        }
        ${
          !params.hideTextOverlay && itemPrice
            ? `
              <rect x="${x + cellW - priceW - 14}" y="${y + 16}" width="${priceW}" height="28" rx="14" fill="${theme.ctaBg}"/>
              <text x="${x + cellW - 14 - Math.round(priceW / 2)}" y="${y + 34}" text-anchor="middle" font-family="JetBrains Mono" font-weight="bold" font-size="12.5" fill="${theme.ctaText}">${itemPrice}</text>
            `
            : ''
        }
      </g>
    `);
  });

  const qrRect = {
    x: width - padX - params.qrSize - 4,
    y: safeBottom - params.qrSize - 10,
  };

  let footerSvg = '';
  if (!params.hideTextOverlay) {
    const ctaText = params.ctaLabel?.trim() ? escapeXml(params.ctaLabel.trim().slice(0, 28)) : '';
    const ctaW = params.hasQr ? width - padX * 2 - params.qrSize - 18 : width - padX * 2;
    if (ctaText) {
      footerSvg += `
        <g filter="url(#waCardShadow)">
          <rect x="${padX}" y="${safeBottom - 70}" width="${ctaW}" height="52" rx="26" fill="${theme.ctaBg}"/>
          <text x="${padX + Math.round(ctaW / 2)}" y="${safeBottom - 38}" text-anchor="middle" font-family="Liberation Sans" font-weight="bold" font-size="16.5" fill="${theme.ctaText}">${ctaText}</text>
        </g>
      `;
    }
    if (params.hasQr) {
      footerSvg += `
        <rect x="${qrRect.x - 4}" y="${qrRect.y - 4}" width="${params.qrSize + 8}" height="${params.qrSize + 8}" rx="12" fill="#ffffff"/>
      `;
    }
  }

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      <defs>
        <linearGradient id="waBgGrad" x1="0" y1="0" x2="0.4" y2="1">
          <stop offset="0%" stop-color="${theme.bgTop}"/>
          <stop offset="50%" stop-color="${theme.bgMid}"/>
          <stop offset="100%" stop-color="${theme.bgBottom}"/>
        </linearGradient>
        <filter id="waSoftBlur" x="-30%" y="-30%" width="160%" height="160%">
          <feGaussianBlur stdDeviation="24"/>
        </filter>
        <filter id="waCardShadow" x="-15%" y="-15%" width="130%" height="130%">
          <feDropShadow dx="0" dy="6" stdDeviation="8" flood-color="#000000" flood-opacity="${theme.isLight ? '0.12' : '0.35'}"/>
        </filter>
      </defs>
      <rect x="0" y="0" width="${width}" height="${height}" fill="url(#waBgGrad)"/>
      ${renderSvgDecorLayer(params.backdrop, width, height, theme, Math.round(width / 2), Math.round(height * 0.45), Math.round(height * 0.72))}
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
