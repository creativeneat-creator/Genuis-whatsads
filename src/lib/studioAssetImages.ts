/**
 * Studio Asset Images Resolver & Resilient Fallbacks
 * 
 * Provides build-safe, zero-crash resolution for studio backdrop and mannequin photos.
 * Uses Vite's import.meta.glob so that missing/uncommitted image files in git (e.g. Render deployments)
 * NEVER cause [UNRESOLVED_IMPORT] build failures. When an image file is absent from disk,
 * an ultra-high-fidelity SVG studio stage data-URI is rendered transparently.
 */

// Vite exposes the exact list of existing files in src/assets/images as object keys at build time
// without issuing eager ?import ES module requests for every image when Studio Créa opens.
const availableImageAssets = import.meta.glob(
  '../assets/images/*.{jpg,jpeg,png,webp,svg}',
  { eager: false }
);
const availableImageKeys = new Set(Object.keys(availableImageAssets));

interface StudioFallbackConfig {
  label: string;
  badge?: string;
  topColor: string;
  midColor: string;
  bottomColor: string;
  accentColor: string;
  podiumColor?: string;
  podiumTopColor?: string;
  lightBeam?: boolean;
  arch?: boolean;
  counter?: boolean;
  grid?: boolean;
}

/**
 * Generates an elegant SVG studio stage data-URI for resilient offline or uncommitted asset fallbacks.
 */
export function createStudioStageSvg(cfg: StudioFallbackConfig): string {
  const top = cfg.topColor;
  const mid = cfg.midColor;
  const bot = cfg.bottomColor;
  const accent = cfg.accentColor;
  const podium = cfg.podiumColor || '#d6c6b3';
  const podiumTop = cfg.podiumTopColor || '#ffffff';

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 1000" width="800" height="1000">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${top}" />
      <stop offset="50%" stop-color="${mid}" />
      <stop offset="100%" stop-color="${bot}" />
    </linearGradient>
    <radialGradient id="spotlight" cx="50%" cy="30%" r="55%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.32" />
      <stop offset="60%" stop-color="${accent}" stop-opacity="0.08" />
      <stop offset="100%" stop-color="${accent}" stop-opacity="0" />
    </radialGradient>
    <linearGradient id="podiumGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="${podiumTop}" />
      <stop offset="100%" stop-color="${podium}" />
    </linearGradient>
    <radialGradient id="floorShadow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#000000" stop-opacity="0.55" />
      <stop offset="70%" stop-color="#000000" stop-opacity="0.18" />
      <stop offset="100%" stop-color="#000000" stop-opacity="0" />
    </radialGradient>
  </defs>

  <!-- Background wall & atmosphere -->
  <rect width="800" height="1000" fill="url(#bgGrad)" />
  <rect width="800" height="1000" fill="url(#spotlight)" />

  ${cfg.grid ? `
  <!-- Grid overlay -->
  <g stroke="${accent}" stroke-width="1" stroke-opacity="0.12">
    <line x1="100" y1="0" x2="100" y2="1000" />
    <line x1="300" y1="0" x2="300" y2="1000" />
    <line x1="500" y1="0" x2="500" y2="1000" />
    <line x1="700" y1="0" x2="700" y2="1000" />
    <line x1="0" y1="200" x2="800" y2="200" />
    <line x1="0" y1="400" x2="800" y2="400" />
    <line x1="0" y1="600" x2="800" y2="600" />
  </g>
  ` : ''}

  ${cfg.arch ? `
  <!-- Architectural Studio Arch -->
  <path d="M 220 720 L 220 400 C 220 220 580 220 580 400 L 580 720" fill="none" stroke="${accent}" stroke-width="14" stroke-opacity="0.3" />
  <path d="M 240 720 L 240 410 C 240 250 560 250 560 410 L 560 720" fill="none" stroke="${accent}" stroke-width="2" stroke-opacity="0.5" stroke-dasharray="6 6" />
  ` : ''}

  ${cfg.counter ? `
  <!-- Luxury Display Counter -->
  <ellipse cx="400" cy="740" rx="340" ry="60" fill="url(#floorShadow)" />
  <path d="M 140 700 L 660 700 L 630 840 L 170 840 Z" fill="${podium}" fill-opacity="0.85" />
  <ellipse cx="400" cy="700" rx="260" ry="42" fill="url(#podiumGrad)" />
  ` : `
  <!-- Standard Studio 3D Podium Stage -->
  <ellipse cx="400" cy="760" rx="280" ry="50" fill="url(#floorShadow)" />
  <path d="M 180 720 L 620 720 L 620 770 L 180 770 Z" fill="${podium}" />
  <ellipse cx="400" cy="720" rx="220" ry="38" fill="url(#podiumGrad)" />
  <ellipse cx="400" cy="720" rx="220" ry="38" fill="none" stroke="${accent}" stroke-width="3" stroke-opacity="0.4" />
  `}

  <!-- Lighting & Accent glow -->
  <circle cx="400" cy="220" r="160" fill="${accent}" fill-opacity="0.12" filter="blur(40px)" />

  <!-- Badge & Typography -->
  <g transform="translate(400, 930)" text-anchor="middle">
    <rect x="-180" y="-34" width="360" height="42" rx="21" fill="#000000" fill-opacity="0.55" stroke="${accent}" stroke-width="1.5" stroke-opacity="0.5" />
    <text y="-8" font-family="system-ui, -apple-system, sans-serif" font-size="14" font-weight="700" fill="#ffffff" letter-spacing="1">
      ${cfg.label.toUpperCase()}
    </text>
  </g>
</svg>
`.trim();

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// Built-in presets with guaranteed graceful fallback
const FALLBACK_CONFIGS: Record<string, StudioFallbackConfig> = {
  // Mannequins
  mannequin_arch: {
    label: 'Arche Mannequin Studio',
    topColor: '#eee6db',
    midColor: '#dfd2c0',
    bottomColor: '#cfbfaa',
    accentColor: '#c59b27',
    podiumColor: '#c4b39d',
    podiumTopColor: '#ffffff',
    arch: true,
  },
  mannequin_counter: {
    label: 'Présentoir Boutique',
    topColor: '#f7f1e7',
    midColor: '#ece1d1',
    bottomColor: '#e0d1bc',
    accentColor: '#b45309',
    podiumColor: '#c9b49a',
    podiumTopColor: '#fffaf2',
    counter: true,
  },
  // Studio & Backdrops
  cyclorama: {
    label: 'Studio Cyclorama Blanc',
    topColor: '#f8fafc',
    midColor: '#e2e8f0',
    bottomColor: '#cbd5e1',
    accentColor: '#0f172a',
    podiumColor: '#cbd5e1',
    podiumTopColor: '#ffffff',
  },
  clinical: {
    label: 'Clinique & Santé Spa',
    topColor: '#082f49',
    midColor: '#0c4a6e',
    bottomColor: '#041b2b',
    accentColor: '#2dd4bf',
    podiumColor: '#0e7490',
    podiumTopColor: '#155e75',
  },
  showroom: {
    label: 'Showroom Automobile',
    topColor: '#090d16',
    midColor: '#131b2c',
    bottomColor: '#030508',
    accentColor: '#ef4444',
    podiumColor: '#1e293b',
    podiumTopColor: '#0f172a',
    grid: true,
  },
  stage: {
    label: 'Scène VIP Concert',
    topColor: '#1d0b3b',
    midColor: '#3b0764',
    bottomColor: '#0d041c',
    accentColor: '#e879f9',
    podiumColor: '#581c87',
    podiumTopColor: '#3b0764',
  },
  marble: {
    label: 'Marbre Noir & Or',
    topColor: '#110f0d',
    midColor: '#1f1a16',
    bottomColor: '#090807',
    accentColor: '#eab308',
    podiumColor: '#292524',
    podiumTopColor: '#44403c',
  },
  dining: {
    label: 'Cuisine Gourmet Bistro',
    topColor: '#1a0c06',
    midColor: '#2c150c',
    bottomColor: '#120804',
    accentColor: '#f59e0b',
    podiumColor: '#451a03',
    podiumTopColor: '#78350f',
  },
  cyber: {
    label: 'Cyber Néon Futuriste',
    topColor: '#050b18',
    midColor: '#0e1a38',
    bottomColor: '#03060f',
    accentColor: '#06b6d4',
    podiumColor: '#1e1b4b',
    podiumTopColor: '#312e81',
    grid: true,
  },
  interior: {
    label: 'Villa & Architecture',
    topColor: '#241d17',
    midColor: '#382e25',
    bottomColor: '#16110d',
    accentColor: '#d97706',
    podiumColor: '#44403c',
    podiumTopColor: '#78716c',
  },
  botanical: {
    label: 'Botanique & Nature Bio',
    topColor: '#062013',
    midColor: '#0d3822',
    bottomColor: '#03120a',
    accentColor: '#22c55e',
    podiumColor: '#14532d',
    podiumTopColor: '#166534',
  },
  corporate: {
    label: 'Corporate & Finance VIP',
    topColor: '#071426',
    midColor: '#0f2747',
    bottomColor: '#040a14',
    accentColor: '#fbbf24',
    podiumColor: '#1e293b',
    podiumTopColor: '#334155',
  },
  // Catalogs
  travertine: {
    label: 'Boutique Travertin',
    topColor: '#f5efe6',
    midColor: '#ede4d3',
    bottomColor: '#dfd2bc',
    accentColor: '#9a7137',
    podiumColor: '#cbbca4',
    podiumTopColor: '#ede5d8',
  },
  obsidian: {
    label: 'Obsidienne Minimaliste',
    topColor: '#0b0a09',
    midColor: '#181512',
    bottomColor: '#050404',
    accentColor: '#e2be52',
    podiumColor: '#1c1917',
    podiumTopColor: '#292524',
  },
  culinary: {
    label: 'Table Ardoise Gastronomie',
    topColor: '#160d08',
    midColor: '#2a180f',
    bottomColor: '#0d0704',
    accentColor: '#f59e0b',
    podiumColor: '#292524',
    podiumTopColor: '#44403c',
  },
  tech_glass: {
    label: 'Verre Fumé & Aluminium',
    topColor: '#090f17',
    midColor: '#121d2b',
    bottomColor: '#05080d',
    accentColor: '#38bdf8',
    podiumColor: '#1e293b',
    podiumTopColor: '#334155',
  },
  linen: {
    label: 'Lin Naturel & Bambou',
    topColor: '#f3efe8',
    midColor: '#e5decf',
    bottomColor: '#d0c9ba',
    accentColor: '#15803d',
    podiumColor: '#d6cebd',
    podiumTopColor: '#f5efe6',
  },
  executive_lounge: {
    label: 'Béton Brut & Noyer',
    topColor: '#18181b',
    midColor: '#27272a',
    bottomColor: '#0f0e0d',
    accentColor: '#10b981',
    podiumColor: '#27272a',
    podiumTopColor: '#3f3f46',
  },
};

/**
 * Resolves a studio asset safely.
 * If the file exists in the bundle (e.g. src/assets/images/<filename>), returns the bundled URL.
 * Otherwise, falls back smoothly to an SVG data-URI.
 */
export function resolveStudioImage(filename: string, fallbackKey: keyof typeof FALLBACK_CONFIGS): string {
  // Check exact key
  const directKey = `../assets/images/${filename}`;
  if (availableImageKeys.has(directKey)) {
    return `/src/assets/images/${filename}`;
  }

  // Check matching basename across availableImageKeys
  for (const key of availableImageKeys) {
    if (key.endsWith('/' + filename) || key === filename) {
      return `/src/assets/images/${filename}`;
    }
  }

  // Render SVG fallback
  const fallback = FALLBACK_CONFIGS[fallbackKey] || FALLBACK_CONFIGS.marble;
  return createStudioStageSvg(fallback);
}

// -------------------------------------------------------------
// Named exports matching AIStudioWorkspace.tsx preset swatches:
// -------------------------------------------------------------

export const backdropLuxuryMarble = resolveStudioImage(
  'backdrop_luxury_marble_1796811644881.jpg',
  'marble'
);

export const backdropGourmetDining = resolveStudioImage(
  'backdrop_gourmet_dining_1796811644847.jpg',
  'dining'
);

export const backdropTechCyber = resolveStudioImage(
  'backdrop_tech_cyber_1796811645210.jpg',
  'cyber'
);

export const backdropModernInterior = resolveStudioImage(
  'backdrop_modern_interior_1796811645559.jpg',
  'interior'
);

export const backdropBotanicalFresh = resolveStudioImage(
  'backdrop_botanical_fresh_1796811646605.jpg',
  'botanical'
);

export const backdropExecutiveCorporate = resolveStudioImage(
  'backdrop_executive_corporate_1796811648935.jpg',
  'corporate'
);

export const mannequinArchImg = resolveStudioImage(
  'mannequin_editorial_arch_1796971286261.jpg',
  'mannequin_arch'
);

export const mannequinCounterImg = resolveStudioImage(
  'mannequin_boutique_counter_1796971286675.jpg',
  'mannequin_counter'
);

export const backdropCycloramaImg = resolveStudioImage(
  'backdrop_studio_cyclorama_1796971286495.jpg',
  'cyclorama'
);

export const backdropClinicalImg = resolveStudioImage(
  'backdrop_clinical_spa_1796971287916.jpg',
  'clinical'
);

export const backdropShowroomImg = resolveStudioImage(
  'backdrop_showroom_stage_1796971287525.jpg',
  'showroom'
);

export const backdropEventStageImg = resolveStudioImage(
  'backdrop_event_vip_stage_1796971287470.jpg',
  'stage'
);

export const catalogTravertineImg = resolveStudioImage(
  'catalog_boutique_travertine_1796813124494.jpg',
  'travertine'
);

export const catalogObsidianImg = resolveStudioImage(
  'catalog_luxury_obsidian_1796813123609.jpg',
  'obsidian'
);

export const catalogCulinaryImg = resolveStudioImage(
  'catalog_culinary_slate_1796813124126.jpg',
  'culinary'
);

export const catalogTechGlassImg = resolveStudioImage(
  'catalog_tech_glass_1796813124472.jpg',
  'tech_glass'
);

export const catalogBotanicalLinenImg = resolveStudioImage(
  'catalog_botanical_linen_1796813124355.jpg',
  'linen'
);

export const catalogExecutiveImg = resolveStudioImage(
  'catalog_executive_lounge_1796813125969.jpg',
  'executive_lounge'
);
