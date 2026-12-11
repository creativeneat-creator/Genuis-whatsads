export type MotionInEffectId =
  | 'none'
  | 'emerge_water'
  | 'drop_bounce'
  | 'zoom_punch'
  | 'zoom_rise'
  | 'slide_left'
  | 'slide_right'
  | 'slide_up_smooth'
  | 'slide_down_curtain'
  | 'swoosh_diag'
  | 'whip_spin'
  | 'unfold_scale'
  | 'elastic_snap'
  | 'fade_glow';

export type MotionLoopEffectId =
  | 'none'
  | 'float_gentle'
  | 'float_energetic'
  | 'breathe_zoom'
  | 'pendulum_tilt'
  | 'orbit_figure8'
  | 'heartbeat_pulse'
  | 'shine_jitter'
  | 'tilt_turn_3d'
  | 'slow_ascend';

export type MotionAtmosphereEffectId =
  | 'none'
  | 'ocean_waves'
  | 'aqua_splash'
  | 'luxury_dust'
  | 'studio_beams'
  | 'specular_sweep'
  | 'mist_smoke'
  | 'neon_streaks'
  | 'promo_sparks'
  | 'sun_lens_flare'
  | 'snow_chill'
  | 'fire_embers'
  | 'film_grain_anamorphic'
  | 'turbulence_heat';

export type MotionTextEffectId =
  | 'stagger_pro'
  | 'price_punch'
  | 'slide_mask'
  | 'pop_elastic'
  | 'luxury_fade'
  | 'flash_promo'
  | 'bottom_rise'
  | 'cta_beacon'
  | 'synchronized_fade';

export type MotionOutEffectId =
  | 'hold_cta'
  | 'zoom_out_warp'
  | 'fade_black'
  | 'fade_white_flash'
  | 'exit_up'
  | 'exit_left'
  | 'shrink_drop'
  | 'iris_close';

export interface StudioProMotionConfig {
  motionIn: MotionInEffectId;
  motionLoop: MotionLoopEffectId;
  atmosphere: MotionAtmosphereEffectId;
  motionText: MotionTextEffectId;
  motionOut: MotionOutEffectId;
  cameraSpeed?: number; // 0.6 .. 1.8
  turbulenceIntensity?: number; // 0 .. 100
  recipeId?: string;
}

export const DEFAULT_PRO_MOTION_CONFIG: StudioProMotionConfig = {
  motionIn: 'slide_up_smooth',
  motionLoop: 'float_gentle',
  atmosphere: 'specular_sweep',
  motionText: 'stagger_pro',
  motionOut: 'hold_cta',
  cameraSpeed: 1,
  turbulenceIntensity: 25,
};

export const MOTION_IN_EFFECTS: Array<{ id: MotionInEffectId; label: string; tag: string; desc: string }> = [
  { id: 'emerge_water', label: 'Émergence depuis le Sol / Eau', tag: 'Cinéma', desc: 'Monte de la base avec freinage fluide' },
  { id: 'drop_bounce', label: 'Chute Élastique (Spring)', tag: 'Impact', desc: 'Tombe du haut avec rebond amorti' },
  { id: 'zoom_punch', label: 'Zoom Impact (Punch)', tag: 'Promo', desc: 'Arrive grand et claque sur le cadre' },
  { id: 'zoom_rise', label: 'Ouverture Révélation', tag: 'Pub TV', desc: 'S’agrandit progressivement depuis 25 %' },
  { id: 'slide_left', label: 'Glissement Droite → Centre', tag: 'Dynamique', desc: 'Entrée horizontale rapide et lissée' },
  { id: 'slide_right', label: 'Glissement Gauche → Centre', tag: 'Dynamique', desc: 'Entrée latérale inversée' },
  { id: 'slide_up_smooth', label: 'Montée Douce Studio', tag: 'Élégant', desc: 'Ascension fluide avec décélération cubique' },
  { id: 'slide_down_curtain', label: 'Descente Rideau', tag: 'Théâtre', desc: 'Glisse du haut vers son socle' },
  { id: 'swoosh_diag', label: 'Trajectoire Diagonale Sport', tag: 'Sport', desc: 'Entrée croisée X + Y haute vitesse' },
  { id: 'whip_spin', label: 'Rotation Pivot Cinéma', tag: 'Virale', desc: 'Pivot rapide qui se verrouille droit' },
  { id: 'unfold_scale', label: 'Déploiement Vertical', tag: 'Luxe', desc: 'Ouverture progressive en hauteur' },
  { id: 'elastic_snap', label: 'Snap Double Rebond', tag: 'Flash', desc: 'Double ressort rapide sur l’arrivée' },
  { id: 'fade_glow', label: 'Apparition Soyeuse', tag: 'Beauté', desc: 'Fondu progressif doux sans heurt' },
  { id: 'none', label: 'Présence Immédiate', tag: 'Direct', desc: 'Produit déjà en place dès 0s' },
];

export const MOTION_LOOP_EFFECTS: Array<{ id: MotionLoopEffectId; label: string; desc: string }> = [
  { id: 'float_gentle', label: 'Lévitation Studio Douce', desc: 'Flottement vertical apaisé' },
  { id: 'float_energetic', label: 'Rebond Rythmé Promo', desc: 'Pulse vertical soutenu' },
  { id: 'breathe_zoom', label: 'Respiration Optique', desc: 'Micro-zoom continu naturel' },
  { id: 'pendulum_tilt', label: 'Balancier Luxe (±3°)', desc: 'Oscillation angulaire douce' },
  { id: 'orbit_figure8', label: 'Orbite 8 Flottante', desc: 'Mouvement en huit X/Y continu' },
  { id: 'heartbeat_pulse', label: 'Double Battement', desc: 'Rythme cardiaque sur le temps' },
  { id: 'shine_jitter', label: 'Vibration Énergie', desc: 'Micro-pulsation dynamique sport' },
  { id: 'tilt_turn_3d', label: 'Oscillation Perspective', desc: 'Basculé doux type présentoir 3D' },
  { id: 'slow_ascend', label: 'Élévation Continue', desc: 'Montée majestueuse constante' },
  { id: 'none', label: 'Fixe (Caméra seule)', desc: 'Produit parfaitement immobile' },
];

export const MOTION_ATMOSPHERE_EFFECTS: Array<{
  id: MotionAtmosphereEffectId;
  label: string;
  tag: string;
  accentHint: string;
  desc: string;
}> = [
  { id: 'ocean_waves', label: 'Vagues Eau & Mer Animées', tag: 'Wow', accentHint: '#0ea5e9', desc: 'Double nappe d’eau avec crêtes mouvantes devant le produit' },
  { id: 'aqua_splash', label: 'Bulles & Fraîcheur Aqua', tag: 'Boisson', accentHint: '#38bdf8', desc: 'Bulles ascendantes et cercles d’onde lumineuse' },
  { id: 'luxury_dust', label: 'Poussière d’Or & Bokeh', tag: 'Luxe', accentHint: '#eab308', desc: 'Particules dorées flottantes multi-plans' },
  { id: 'studio_beams', label: 'Projecteurs VIP & God Rays', tag: 'Gala', accentHint: '#a855f7', desc: 'Faisceaux lumineux balayant la scène' },
  { id: 'specular_sweep', label: 'Reflet Brillant (Shine Sweep)', tag: 'Pub TV', accentHint: '#f8fafc', desc: 'Faisceau spéculaire diagonal traversant l’affiche' },
  { id: 'mist_smoke', label: 'Brume & Vapeur Parfumerie', tag: 'Parfum', accentHint: '#e2e8f0', desc: 'Voiles de fumée studio glissant au ras du sol' },
  { id: 'neon_streaks', label: 'Éclats & Lignes Néon', tag: 'Tech', accentHint: '#06b6d4', desc: 'Traits lumineux rapides cyan et magenta' },
  { id: 'promo_sparks', label: 'Étincelles & Confettis Flash', tag: 'Soldes', accentHint: '#f59e0b', desc: 'Pluie d’éclats festifs ultra dynamiques' },
  { id: 'sun_lens_flare', label: 'Halo Solaire Golden Hour', tag: 'Voyage', accentHint: '#fb923c', desc: 'Soleil optique ambré pulsant doucement' },
  { id: 'snow_chill', label: 'Cristaux Glacés & Givre', tag: 'Frais', accentHint: '#bae6fd', desc: 'Flocons lumineux légers en suspension' },
  { id: 'fire_embers', label: 'Braises & Chaleur Chef', tag: 'Food', accentHint: '#ef4444', desc: 'Braises dorées montantes ambiance grill' },
  { id: 'film_grain_anamorphic', label: 'Cinéma 35mm Anamorphique', tag: 'Film', accentHint: '#d4af37', desc: 'Bandes cinéma et lueur optique horizontale' },
  { id: 'turbulence_heat', label: 'Turbulence & Onde Fluide', tag: 'Optique', accentHint: '#10b981', desc: 'Distorsion sinusoïdale de l’arrière-plan' },
  { id: 'none', label: 'Studio Pur Sans Particules', tag: 'Clean', accentHint: '#64748b', desc: 'Fond studio net sans effet atmosphérique' },
];

export const MOTION_TEXT_EFFECTS: Array<{ id: MotionTextEffectId; label: string; desc: string }> = [
  { id: 'stagger_pro', label: 'Cascade Pro (Badge → Titre → Prix → CTA)', desc: 'Apparition séquencée haute lisibilité' },
  { id: 'price_punch', label: 'Focus Prix Choc (Zoom + Flash)', desc: 'Le tarif arrive en impact visuel fort' },
  { id: 'slide_mask', label: 'Révélation Glissée Latérale', desc: 'Textes glissant depuis le bord' },
  { id: 'pop_elastic', label: 'Pop Élastique + Bouton Pulsant', desc: 'Apparition dynamique orientée conversion' },
  { id: 'luxury_fade', label: 'Fondu Éditorial Soyeux', desc: 'Enchaînement doux haut de gamme' },
  { id: 'flash_promo', label: 'Révélation Promo Flash', desc: 'Rythme serré et pulsations sur le badge' },
  { id: 'bottom_rise', label: 'Montée Cinéma depuis le bas', desc: 'Tous les éléments montent en souplesse' },
  { id: 'cta_beacon', label: 'Bouton CTA Scintillant', desc: 'Signal lumineux périodique sur le bouton WhatsApp' },
  { id: 'synchronized_fade', label: 'Apparition Simultanée Nette', desc: 'Tout apparaît ensemble en fondu rapide' },
];

export const MOTION_OUT_EFFECTS: Array<{ id: MotionOutEffectId; label: string; desc: string }> = [
  { id: 'hold_cta', label: 'Maintien CTA Final (Recommandé)', desc: 'Laisse l’offre lisible jusqu’au dernier instant' },
  { id: 'zoom_out_warp', label: 'Aspiration Zoom Rapide', desc: 'Effet d’aspiration vers l’avant' },
  { id: 'fade_black', label: 'Fondu Cinéma au Noir', desc: 'Clôture sobre de film publicitaire' },
  { id: 'fade_white_flash', label: 'Flash Blanc Prestige', desc: 'Transition lumineuse vers boucle infinie' },
  { id: 'exit_up', label: 'Sortie Rapide vers le Haut', desc: 'Le sujet s’envole hors cadre' },
  { id: 'exit_left', label: 'Balayage Latéral Rapide', desc: 'Sortie nette sur le côté' },
  { id: 'shrink_drop', label: 'Contraction Rapide', desc: 'Réduction fluide vers le centre' },
  { id: 'iris_close', label: 'Fermeture Vignette Optique', desc: 'Obscurcissement progressif des bords' },
];

export const HOLLYWOOD_MOTION_RECIPES: Array<{
  id: string;
  label: string;
  badge: string;
  desc: string;
  motionPreset: string;
  transitionStyle: string;
  config: StudioProMotionConfig;
}> = [
  {
    id: 'ocean_emerge',
    label: 'Émergence Océan & Fraîcheur',
    badge: 'EFFET MER',
    desc: 'Produit sortant de vagues turquoise animées + bulles + cascade pro',
    motionPreset: 'parallax_float',
    transitionStyle: 'smooth_fade',
    config: {
      motionIn: 'emerge_water',
      motionLoop: 'float_gentle',
      atmosphere: 'ocean_waves',
      motionText: 'stagger_pro',
      motionOut: 'hold_cta',
      cameraSpeed: 1,
      turbulenceIntensity: 45,
      recipeId: 'ocean_emerge',
    },
  },
  {
    id: 'luxury_elixir',
    label: 'Parfum & Luxe Noir/Or',
    badge: 'HOLLYWOOD LUXE',
    desc: 'Poussière d’or, brume légère, respiration optique et fondu éditorial',
    motionPreset: 'luxury_drift',
    transitionStyle: 'smooth_fade',
    config: {
      motionIn: 'fade_glow',
      motionLoop: 'breathe_zoom',
      atmosphere: 'luxury_dust',
      motionText: 'luxury_fade',
      motionOut: 'fade_black',
      cameraSpeed: 0.75,
      turbulenceIntensity: 15,
      recipeId: 'luxury_elixir',
    },
  },
  {
    id: 'promo_shockwave',
    label: 'Promo Flash Choc & Étincelles',
    badge: 'CONVERSION MAX',
    desc: 'Chute élastique, étincelles vives, focus prix choc et CTA pulsant',
    motionPreset: 'promo_pulse',
    transitionStyle: 'flash_cut',
    config: {
      motionIn: 'drop_bounce',
      motionLoop: 'float_energetic',
      atmosphere: 'promo_sparks',
      motionText: 'price_punch',
      motionOut: 'hold_cta',
      cameraSpeed: 1.4,
      turbulenceIntensity: 20,
      recipeId: 'promo_shockwave',
    },
  },
  {
    id: 'vip_gala_beams',
    label: 'Scène VIP & Projecteurs Concert',
    badge: 'SPOTLIGHTS',
    desc: 'Zoom punch, faisceaux scéniques rotatifs et double battement musical',
    motionPreset: 'ken_burns_zoom',
    transitionStyle: 'zoom_burst',
    config: {
      motionIn: 'zoom_punch',
      motionLoop: 'heartbeat_pulse',
      atmosphere: 'studio_beams',
      motionText: 'pop_elastic',
      motionOut: 'fade_white_flash',
      cameraSpeed: 1.25,
      turbulenceIntensity: 20,
      recipeId: 'vip_gala_beams',
    },
  },
  {
    id: 'cyber_velocity',
    label: 'Cyber Tech & Néon Futuriste',
    badge: 'HIGH TECH',
    desc: 'Pivot dynamique, rayons néon rapides et révélation latérale masquée',
    motionPreset: 'parallax_float',
    transitionStyle: 'wipe_slide',
    config: {
      motionIn: 'whip_spin',
      motionLoop: 'orbit_figure8',
      atmosphere: 'neon_streaks',
      motionText: 'slide_mask',
      motionOut: 'zoom_out_warp',
      cameraSpeed: 1.35,
      turbulenceIntensity: 30,
      recipeId: 'cyber_velocity',
    },
  },
  {
    id: 'gourmet_embers',
    label: 'Chef Gourmet & Braises Chaudes',
    badge: 'FOOD / RESTO',
    desc: 'Braises dorées montantes, apparition appétissante et halo chaleureux',
    motionPreset: 'zoom_in',
    transitionStyle: 'smooth_fade',
    config: {
      motionIn: 'slide_up_smooth',
      motionLoop: 'breathe_zoom',
      atmosphere: 'fire_embers',
      motionText: 'cta_beacon',
      motionOut: 'hold_cta',
      cameraSpeed: 0.9,
      turbulenceIntensity: 25,
      recipeId: 'gourmet_embers',
    },
  },
  {
    id: 'editorial_runway',
    label: 'Défilé Mode Cinéma 35mm',
    badge: 'MODE / LOOKBOOK',
    desc: 'Bandes anamorphiques 35mm, reflet studio balayant et balancier doux',
    motionPreset: 'luxury_drift',
    transitionStyle: 'wipe_slide',
    config: {
      motionIn: 'slide_left',
      motionLoop: 'pendulum_tilt',
      atmosphere: 'film_grain_anamorphic',
      motionText: 'slide_mask',
      motionOut: 'fade_black',
      cameraSpeed: 0.85,
      turbulenceIntensity: 10,
      recipeId: 'editorial_runway',
    },
  },
  {
    id: 'glacial_refresh',
    label: 'Givre & Boisson Ultra-Fraîche',
    badge: 'FRAÎCHEUR',
    desc: 'Cristaux glacés, brume fraîche et émergence fluide avec éclats',
    motionPreset: 'ken_burns_zoom',
    transitionStyle: 'smooth_fade',
    config: {
      motionIn: 'zoom_rise',
      motionLoop: 'float_gentle',
      atmosphere: 'snow_chill',
      motionText: 'price_punch',
      motionOut: 'hold_cta',
      cameraSpeed: 1.05,
      turbulenceIntensity: 35,
      recipeId: 'glacial_refresh',
    },
  },
  {
    id: 'heatwave_liquid',
    label: 'Mirage & Ondulation Fluide',
    badge: 'TURBULENCE',
    desc: 'Turbulence ondulante du décor + reflet brillant et entrée diagonale',
    motionPreset: 'parallax_float',
    transitionStyle: 'zoom_burst',
    config: {
      motionIn: 'swoosh_diag',
      motionLoop: 'tilt_turn_3d',
      atmosphere: 'turbulence_heat',
      motionText: 'flash_promo',
      motionOut: 'exit_up',
      cameraSpeed: 1.2,
      turbulenceIntensity: 65,
      recipeId: 'heatwave_liquid',
    },
  },
  {
    id: 'organic_botanical_mist',
    label: 'Brume Matinale Bio & Cosmétique',
    badge: 'COSMÉTIQUE',
    desc: 'Vapeur soyeuse au sol + halo solaire doré et montée apaisée',
    motionPreset: 'luxury_drift',
    transitionStyle: 'smooth_fade',
    config: {
      motionIn: 'fade_glow',
      motionLoop: 'float_gentle',
      atmosphere: 'mist_smoke',
      motionText: 'luxury_fade',
      motionOut: 'hold_cta',
      cameraSpeed: 0.8,
      turbulenceIntensity: 20,
      recipeId: 'organic_botanical_mist',
    },
  },
];

export const MOTION_PRO_LABELS = {
  in: Object.fromEntries(MOTION_IN_EFFECTS.map((x) => [x.id, x.label])) as Record<MotionInEffectId, string>,
  loop: Object.fromEntries(MOTION_LOOP_EFFECTS.map((x) => [x.id, x.label])) as Record<MotionLoopEffectId, string>,
  atmosphere: Object.fromEntries(MOTION_ATMOSPHERE_EFFECTS.map((x) => [x.id, x.label])) as Record<MotionAtmosphereEffectId, string>,
  text: Object.fromEntries(MOTION_TEXT_EFFECTS.map((x) => [x.id, x.label])) as Record<MotionTextEffectId, string>,
  out: Object.fromEntries(MOTION_OUT_EFFECTS.map((x) => [x.id, x.label])) as Record<MotionOutEffectId, string>,
};

export type StudioTextFontFamily = 'sans' | 'serif' | 'display' | 'mono';

export const TEXT_FONT_OPTIONS: Array<{
  id: StudioTextFontFamily;
  label: string;
  cssFont: string;
  svgFont: string;
}> = [
  { id: 'sans', label: 'Moderne Sans', cssFont: 'var(--font-sans), system-ui, sans-serif', svgFont: 'Liberation Sans' },
  { id: 'display', label: 'Impact Studio', cssFont: 'var(--font-display), Impact, system-ui, sans-serif', svgFont: 'DejaVu Sans' },
  { id: 'serif', label: 'Éditorial Luxe', cssFont: 'Georgia, "Times New Roman", serif', svgFont: 'Liberation Serif' },
  { id: 'mono', label: 'Promo Tech Mono', cssFont: 'var(--font-mono), ui-monospace, monospace', svgFont: 'JetBrains Mono' },
];

export interface StudioTextStyleConfig {
  fontFamily: StudioTextFontFamily;
  titleSizeScale: number; // 0.7 .. 1.6
  textAlign: 'left' | 'center' | 'right';
  uppercaseHeadline: boolean;
  headlineColor?: string;
  subtitleColor?: string;
  brandColor?: string;
  strokeColor: string;
  strokeWidth: number; // 0 .. 6
  shadowEnabled: boolean;
  shadowColor: string;
  titleBgColor: string;
  titleBgOpacity: number; // 0 .. 95
  badgeBgColor?: string;
  badgeTextColor?: string;
  priceBgColor?: string;
  priceTextColor?: string;
  ctaBgColor?: string;
  ctaTextColor?: string;
}

export const DEFAULT_STUDIO_TEXT_STYLE: StudioTextStyleConfig = {
  fontFamily: 'sans',
  titleSizeScale: 1,
  textAlign: 'center',
  uppercaseHeadline: false,
  strokeColor: '#000000',
  strokeWidth: 0,
  shadowEnabled: true,
  shadowColor: '#000000',
  titleBgColor: '#020617',
  titleBgOpacity: 0,
};

export interface StudioLayerPositions {
  headerOffsetX: number; // -45 .. 45 (% of stage)
  headerOffsetY: number;
  headerScale: number; // 0.6 .. 1.6
  titleOffsetX: number;
  titleOffsetY: number;
  titleScale: number;
  priceOffsetX: number;
  priceOffsetY: number;
  priceScale: number;
  ctaOffsetX: number;
  ctaOffsetY: number;
  ctaScale: number;
}

export const DEFAULT_STUDIO_LAYER_POSITIONS: StudioLayerPositions = {
  headerOffsetX: 0,
  headerOffsetY: 0,
  headerScale: 1,
  titleOffsetX: 0,
  titleOffsetY: 0,
  titleScale: 1,
  priceOffsetX: 0,
  priceOffsetY: 0,
  priceScale: 1,
  ctaOffsetX: 0,
  ctaOffsetY: 0,
  ctaScale: 1,
};

export type VideoFitMode = 'auto_blur' | 'contain' | 'cover';

export interface VideoEditorTransform {
  fitMode: VideoFitMode;
  scale: number; // 0.4 .. 2.5
  offsetX: number; // -60 .. 60 (%)
  offsetY: number; // -60 .. 60 (%)
  cropTopPct: number; // 0 .. 40
  cropBottomPct: number; // 0 .. 40
  cropLeftPct: number; // 0 .. 40
  cropRightPct: number; // 0 .. 40
  backdropColor?: string;
}

export const DEFAULT_VIDEO_EDITOR_TRANSFORM: VideoEditorTransform = {
  fitMode: 'auto_blur',
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  cropTopPct: 0,
  cropBottomPct: 0,
  cropLeftPct: 0,
  cropRightPct: 0,
  backdropColor: '#090d16',
};

function sanitizeHexStrict(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const clean = raw.trim();
  return /^#[0-9a-fA-F]{6}$/.test(clean) ? clean : undefined;
}

export function clampStudioTextStyle(raw?: Partial<StudioTextStyleConfig> | null): StudioTextStyleConfig {
  const s = raw || {};
  const validFonts = new Set<StudioTextFontFamily>(['sans', 'serif', 'display', 'mono']);
  return {
    fontFamily: validFonts.has(s.fontFamily as StudioTextFontFamily)
      ? (s.fontFamily as StudioTextFontFamily)
      : 'sans',
    titleSizeScale: Math.max(0.7, Math.min(1.6, Math.round((Number(s.titleSizeScale ?? 1) || 1) * 100) / 100)),
    textAlign: s.textAlign === 'left' || s.textAlign === 'right' ? s.textAlign : 'center',
    uppercaseHeadline: Boolean(s.uppercaseHeadline),
    headlineColor: sanitizeHexStrict(s.headlineColor),
    subtitleColor: sanitizeHexStrict(s.subtitleColor),
    brandColor: sanitizeHexStrict(s.brandColor),
    strokeColor: sanitizeHexStrict(s.strokeColor) || '#000000',
    strokeWidth: Math.max(0, Math.min(6, Math.round((Number(s.strokeWidth ?? 0) || 0) * 2) / 2)),
    shadowEnabled: s.shadowEnabled !== false,
    shadowColor: sanitizeHexStrict(s.shadowColor) || '#000000',
    titleBgColor: sanitizeHexStrict(s.titleBgColor) || '#020617',
    titleBgOpacity: Math.max(0, Math.min(95, Math.round(Number(s.titleBgOpacity ?? 0) || 0))),
    badgeBgColor: sanitizeHexStrict(s.badgeBgColor),
    badgeTextColor: sanitizeHexStrict(s.badgeTextColor),
    priceBgColor: sanitizeHexStrict(s.priceBgColor),
    priceTextColor: sanitizeHexStrict(s.priceTextColor),
    ctaBgColor: sanitizeHexStrict(s.ctaBgColor),
    ctaTextColor: sanitizeHexStrict(s.ctaTextColor),
  };
}

export function clampStudioLayerPositions(raw?: Partial<StudioLayerPositions> | null): StudioLayerPositions {
  const p = raw || {};
  const off = (v: unknown) => Math.max(-45, Math.min(45, Math.round(Number(v ?? 0) || 0)));
  const scl = (v: unknown) => Math.max(0.6, Math.min(1.6, Math.round((Number(v ?? 1) || 1) * 100) / 100));
  return {
    headerOffsetX: off(p.headerOffsetX),
    headerOffsetY: off(p.headerOffsetY),
    headerScale: scl(p.headerScale),
    titleOffsetX: off(p.titleOffsetX),
    titleOffsetY: off(p.titleOffsetY),
    titleScale: scl(p.titleScale),
    priceOffsetX: off(p.priceOffsetX),
    priceOffsetY: off(p.priceOffsetY),
    priceScale: scl(p.priceScale),
    ctaOffsetX: off(p.ctaOffsetX),
    ctaOffsetY: off(p.ctaOffsetY),
    ctaScale: scl(p.ctaScale),
  };
}

export function clampVideoEditorTransform(raw?: Partial<VideoEditorTransform> | null): VideoEditorTransform {
  const v = raw || {};
  let cropTopPct = Math.max(0, Math.min(40, Math.round(Number(v.cropTopPct ?? 0) || 0)));
  let cropBottomPct = Math.max(0, Math.min(40, Math.round(Number(v.cropBottomPct ?? 0) || 0)));
  let cropLeftPct = Math.max(0, Math.min(40, Math.round(Number(v.cropLeftPct ?? 0) || 0)));
  let cropRightPct = Math.max(0, Math.min(40, Math.round(Number(v.cropRightPct ?? 0) || 0)));
  if (cropTopPct + cropBottomPct > 75) {
    cropBottomPct = Math.max(0, 75 - cropTopPct);
  }
  if (cropLeftPct + cropRightPct > 75) {
    cropRightPct = Math.max(0, 75 - cropLeftPct);
  }
  return {
    fitMode: v.fitMode === 'contain' || v.fitMode === 'cover' ? v.fitMode : 'auto_blur',
    scale: Math.max(0.4, Math.min(2.5, Math.round((Number(v.scale ?? 1) || 1) * 100) / 100)),
    offsetX: Math.max(-60, Math.min(60, Math.round(Number(v.offsetX ?? 0) || 0))),
    offsetY: Math.max(-60, Math.min(60, Math.round(Number(v.offsetY ?? 0) || 0))),
    cropTopPct,
    cropBottomPct,
    cropLeftPct,
    cropRightPct,
    backdropColor: sanitizeHexStrict(v.backdropColor) || '#090d16',
  };
}

export function getTextFontCss(fontFamily?: StudioTextFontFamily): string {
  const match = TEXT_FONT_OPTIONS.find((f) => f.id === fontFamily);
  return match?.cssFont || TEXT_FONT_OPTIONS[0].cssFont;
}

export function buildTextContourShadow(
  strokeColor: string,
  strokeWidth: number,
  shadowEnabled: boolean,
  shadowColor: string
): string | undefined {
  const parts: string[] = [];
  const w = Math.max(0, Math.min(6, Number(strokeWidth || 0)));
  if (w > 0) {
    const r = w.toFixed(1);
    const neg = (-w).toFixed(1);
    parts.push(
      `${neg}px ${neg}px 0 ${strokeColor}`,
      `${r}px ${neg}px 0 ${strokeColor}`,
      `${neg}px ${r}px 0 ${strokeColor}`,
      `${r}px ${r}px 0 ${strokeColor}`,
      `0px ${neg}px 0 ${strokeColor}`,
      `0px ${r}px 0 ${strokeColor}`,
      `${neg}px 0px 0 ${strokeColor}`,
      `${r}px 0px 0 ${strokeColor}`
    );
  }
  if (shadowEnabled) {
    parts.push(`0 2px 8px ${shadowColor}b3`);
  }
  return parts.length > 0 ? parts.join(', ') : undefined;
}

