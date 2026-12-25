import {
  DEFAULT_PRO_MOTION_CONFIG,
  MOTION_ATMOSPHERE_EFFECTS,
  MOTION_IN_EFFECTS,
  MOTION_LOOP_EFFECTS,
  MOTION_OUT_EFFECTS,
  MOTION_TEXT_EFFECTS,
  type MotionAtmosphereEffectId,
  type MotionInEffectId,
  type MotionLoopEffectId,
  type MotionOutEffectId,
  type MotionTextEffectId,
  type StudioProMotionConfig,
} from './studioMotionCatalog.ts';

export type BlueprintColorGradeId =
  | 'none'
  | 'cinema_warm'
  | 'vivid_punch'
  | 'bw_noir'
  | 'luxury_gold'
  | 'fresh_teal';

export type BlueprintAspectRatio = '9:16' | '1:1' | '16:9';

export type BlueprintAudioMood =
  | 'afrobeats_upbeat'
  | 'promo_flash'
  | 'luxury_minimal'
  | 'street_energetic'
  | 'soft_corporate'
  | 'electro_shop'
  | 'acoustic_warm'
  | 'trap_urban';

export type BlueprintDrumGroove = 'afro' | 'pop' | 'trap' | 'minimal' | 'house' | 'corporate';

export type BlueprintTargetChannel = 'whatsapp_status' | 'reel_tiktok' | 'feed_square' | 'web_banner';

export type BlueprintSegmentRole = 'hook' | 'problem' | 'demo' | 'proof' | 'cta';

export interface BlueprintTimelineSegment {
  sourceIndex: number;
  startSec: number;
  endSec: number;
  role: BlueprintSegmentRole;
  speed: number;
}

export interface StudioVideoBlueprint {
  version: '1.0';
  blueprintId: string;
  title: string;
  sourceMode: 'single_video_edit' | 'multi_clip_storyboard';
  recipeId: string;
  format: {
    aspectRatio: BlueprintAspectRatio;
    targetDurationSec: number;
    targetChannel: BlueprintTargetChannel;
    maxFileSizeMb: number;
  };
  hook: {
    durationSec: number;
    badgeText: string;
    headline: string;
    emphasisStyle: MotionTextEffectId;
  };
  timeline: {
    segments: BlueprintTimelineSegment[];
    speed: number;
    autoDetectCuts: boolean;
  };
  visual: {
    colorFilter: BlueprintColorGradeId;
    motion: StudioProMotionConfig;
    cropFocusX: number;
    cropFocusY: number;
    scale: number;
  };
  copy: {
    brandName: string;
    headline: string;
    subtitle: string;
    badgeText: string;
    priceTag: string;
    ctaLabel: string;
    hideTextOverlay: boolean;
  };
  audio: {
    catalogMood: BlueprintAudioMood;
    drumGroove: BlueprintDrumGroove;
    musicTrackId: string | null;
    musicVolume: number;
    originalVolume: number;
    autoDucking: boolean;
    beatSync: boolean;
  };
  captions: {
    enabled: boolean;
    style: 'karaoke_bold' | 'clean_pill' | 'editorial_serif' | 'minimal';
    position: 'bottom_safe' | 'center' | 'top_safe';
  };
  abVariantHint: {
    altHookHeadline: string;
    altMotionIn: MotionInEffectId;
  };
  notes: string[];
}

export interface VideoBlueprintRecipe {
  id: string;
  label: string;
  tag: string;
  desc: string;
  durationSec: number;
  aspectRatio: BlueprintAspectRatio;
  targetChannel: BlueprintTargetChannel;
  colorFilter: BlueprintColorGradeId;
  speed: number;
  motion: StudioProMotionConfig;
  audioMood: BlueprintAudioMood;
  drumGroove: BlueprintDrumGroove;
  musicVolume: number;
  originalVolume: number;
  badgeHint: string;
  ctaHint: string;
  captionStyle: StudioVideoBlueprint['captions']['style'];
  altMotionIn: MotionInEffectId;
}

export const VIDEO_BLUEPRINT_RECIPES: VideoBlueprintRecipe[] = [
  {
    id: 'viral_promo_flash',
    label: 'Promo Flash WhatsApp',
    tag: 'VENTE RAPIDE',
    desc: 'Ouverture choc, étincelles promo, focus prix fort et appel WhatsApp lisible.',
    durationSec: 15,
    aspectRatio: '9:16',
    targetChannel: 'whatsapp_status',
    colorFilter: 'vivid_punch',
    speed: 1.1,
    motion: {
      motionIn: 'zoom_punch',
      motionLoop: 'float_energetic',
      atmosphere: 'promo_sparks',
      motionText: 'price_punch',
      motionOut: 'hold_cta',
      cameraSpeed: 1.25,
      turbulenceIntensity: 30,
      recipeId: 'viral_promo_flash',
    },
    audioMood: 'promo_flash',
    drumGroove: 'afro',
    musicVolume: 0.65,
    originalVolume: 0.35,
    badgeHint: 'PROMO FLASH',
    ctaHint: 'Commander sur WhatsApp',
    captionStyle: 'karaoke_bold',
    altMotionIn: 'elastic_snap',
  },
  {
    id: 'luxury_beauty',
    label: 'Luxe & Beauté',
    tag: 'PRESTIGE',
    desc: 'Lumière dorée, poussière d’or, apparition soyeuse et typographie éditoriale.',
    durationSec: 15,
    aspectRatio: '9:16',
    targetChannel: 'reel_tiktok',
    colorFilter: 'luxury_gold',
    speed: 0.95,
    motion: {
      motionIn: 'fade_glow',
      motionLoop: 'pendulum_tilt',
      atmosphere: 'luxury_dust',
      motionText: 'luxury_fade',
      motionOut: 'hold_cta',
      cameraSpeed: 0.85,
      turbulenceIntensity: 18,
      recipeId: 'luxury_beauty',
    },
    audioMood: 'luxury_minimal',
    drumGroove: 'minimal',
    musicVolume: 0.55,
    originalVolume: 0.25,
    badgeHint: 'ÉDITION PRESTIGE',
    ctaHint: 'Réserver maintenant',
    captionStyle: 'editorial_serif',
    altMotionIn: 'unfold_scale',
  },
  {
    id: 'food_restaurant',
    label: 'Food & Restaurant',
    tag: 'APPÉTISSANT',
    desc: 'Couleurs chaudes éclatantes, braises légères et coupes rythmées de 12 s.',
    durationSec: 12,
    aspectRatio: '9:16',
    targetChannel: 'whatsapp_status',
    colorFilter: 'cinema_warm',
    speed: 1.05,
    motion: {
      motionIn: 'emerge_water',
      motionLoop: 'breathe_zoom',
      atmosphere: 'fire_embers',
      motionText: 'pop_elastic',
      motionOut: 'hold_cta',
      cameraSpeed: 1.15,
      turbulenceIntensity: 25,
      recipeId: 'food_restaurant',
    },
    audioMood: 'afrobeats_upbeat',
    drumGroove: 'afro',
    musicVolume: 0.6,
    originalVolume: 0.4,
    badgeHint: 'FRAIS & CHAUD',
    ctaHint: 'Commander le menu',
    captionStyle: 'karaoke_bold',
    altMotionIn: 'drop_bounce',
  },
  {
    id: 'tech_gadget_demo',
    label: 'Tech & Gadget Démo',
    tag: 'DYNAMIQUE',
    desc: 'Trajectoire diagonale, reflets néon, rythme rapide et clarté maximale.',
    durationSec: 20,
    aspectRatio: '9:16',
    targetChannel: 'reel_tiktok',
    colorFilter: 'fresh_teal',
    speed: 1.15,
    motion: {
      motionIn: 'swoosh_diag',
      motionLoop: 'shine_jitter',
      atmosphere: 'neon_streaks',
      motionText: 'slide_mask',
      motionOut: 'hold_cta',
      cameraSpeed: 1.35,
      turbulenceIntensity: 35,
      recipeId: 'tech_gadget_demo',
    },
    audioMood: 'electro_shop',
    drumGroove: 'house',
    musicVolume: 0.6,
    originalVolume: 0.5,
    badgeHint: 'NOUVEAUTÉ TECH',
    ctaHint: 'Voir l’offre',
    captionStyle: 'clean_pill',
    altMotionIn: 'whip_spin',
  },
  {
    id: 'pro_service_real_estate',
    label: 'Immobilier & Service Pro',
    tag: 'CRÉDIBLE',
    desc: 'Mouvement fluide et sobre, projecteurs studio et hiérarchie d’infos nette.',
    durationSec: 20,
    aspectRatio: '16:9',
    targetChannel: 'web_banner',
    colorFilter: 'cinema_warm',
    speed: 1.0,
    motion: {
      motionIn: 'slide_up_smooth',
      motionLoop: 'float_gentle',
      atmosphere: 'studio_beams',
      motionText: 'stagger_pro',
      motionOut: 'hold_cta',
      cameraSpeed: 0.9,
      turbulenceIntensity: 15,
      recipeId: 'pro_service_real_estate',
    },
    audioMood: 'soft_corporate',
    drumGroove: 'corporate',
    musicVolume: 0.45,
    originalVolume: 0.65,
    badgeHint: 'OFFRE PRO',
    ctaHint: 'Demander un devis',
    captionStyle: 'clean_pill',
    altMotionIn: 'fade_glow',
  },
  {
    id: 'viral_tiktok_hook',
    label: 'Hook Viral Reel / TikTok',
    tag: 'RÉTENTION MAX',
    desc: 'Double rebond dès 0s, rythme soutenu et bouton WhatsApp scintillant.',
    durationSec: 15,
    aspectRatio: '9:16',
    targetChannel: 'reel_tiktok',
    colorFilter: 'vivid_punch',
    speed: 1.15,
    motion: {
      motionIn: 'elastic_snap',
      motionLoop: 'heartbeat_pulse',
      atmosphere: 'specular_sweep',
      motionText: 'cta_beacon',
      motionOut: 'hold_cta',
      cameraSpeed: 1.3,
      turbulenceIntensity: 28,
      recipeId: 'viral_tiktok_hook',
    },
    audioMood: 'street_energetic',
    drumGroove: 'trap',
    musicVolume: 0.65,
    originalVolume: 0.45,
    badgeHint: 'À NE PAS RATER',
    ctaHint: 'Profiter maintenant',
    captionStyle: 'karaoke_bold',
    altMotionIn: 'zoom_punch',
  },
];

const VALID_MOTION_IN = new Set<string>(MOTION_IN_EFFECTS.map((m) => m.id));
const VALID_MOTION_LOOP = new Set<string>(MOTION_LOOP_EFFECTS.map((m) => m.id));
const VALID_MOTION_ATMO = new Set<string>(MOTION_ATMOSPHERE_EFFECTS.map((m) => m.id));
const VALID_MOTION_TEXT = new Set<string>(MOTION_TEXT_EFFECTS.map((m) => m.id));
const VALID_MOTION_OUT = new Set<string>(MOTION_OUT_EFFECTS.map((m) => m.id));
const VALID_GRADES = new Set<string>(['none', 'cinema_warm', 'vivid_punch', 'bw_noir', 'luxury_gold', 'fresh_teal']);
const VALID_RATIOS = new Set<string>(['9:16', '1:1', '16:9']);
const VALID_CHANNELS = new Set<string>(['whatsapp_status', 'reel_tiktok', 'feed_square', 'web_banner']);
const VALID_MOODS = new Set<string>([
  'afrobeats_upbeat',
  'promo_flash',
  'luxury_minimal',
  'street_energetic',
  'soft_corporate',
  'electro_shop',
  'acoustic_warm',
  'trap_urban',
]);
const VALID_GROOVES = new Set<string>(['afro', 'pop', 'trap', 'minimal', 'house', 'corporate']);
const VALID_ROLES = new Set<string>(['hook', 'problem', 'demo', 'proof', 'cta']);
const VALID_CAPTION_STYLES = new Set<string>(['karaoke_bold', 'clean_pill', 'editorial_serif', 'minimal']);
const VALID_CAPTION_POS = new Set<string>(['bottom_safe', 'center', 'top_safe']);

function clampNum(v: unknown, fallback: number, min: number, max: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function cleanText(v: unknown, maxLen: number, fallback = ''): string {
  return String(v ?? fallback).replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function getVideoBlueprintRecipe(recipeId?: string | null): VideoBlueprintRecipe {
  return (
    VIDEO_BLUEPRINT_RECIPES.find((r) => r.id === recipeId) ||
    VIDEO_BLUEPRINT_RECIPES[0]
  );
}

export function buildAutoTimelineSegments(
  sourceDurationSec: number,
  targetDurationSec: number,
  speed: number
): BlueprintTimelineSegment[] {
  const safeSrc = Math.max(1, Math.min(600, Number(sourceDurationSec || 15)));
  const rawNeeded = Math.max(2, Math.min(safeSrc, targetDurationSec * Math.max(0.5, speed)));
  if (safeSrc <= rawNeeded + 0.8 || safeSrc <= 5) {
    return [
      {
        sourceIndex: 0,
        startSec: 0,
        endSec: Number(Math.min(safeSrc, rawNeeded).toFixed(2)),
        role: 'hook',
        speed: Number(speed.toFixed(2)),
      },
    ];
  }
  // Balanced 3-beat viral structure sampled evenly across the uploaded video
  const hookLen = Math.max(1.5, Math.min(rawNeeded * 0.28, safeSrc * 0.28));
  const ctaLen = Math.max(1.5, Math.min(rawNeeded * 0.24, safeSrc * 0.24));
  const demoLen = Math.max(1.5, Math.min(rawNeeded - hookLen - ctaLen, safeSrc * 0.35));

  const midStart = Math.max(hookLen + 0.2, Math.min(safeSrc - demoLen - ctaLen - 0.2, (safeSrc - demoLen) / 2));
  const ctaStart = Math.max(midStart + demoLen + 0.2, safeSrc - ctaLen);

  const segments: BlueprintTimelineSegment[] = [
    { sourceIndex: 0, startSec: 0, endSec: Number(hookLen.toFixed(2)), role: 'hook', speed: Number(Math.min(2, speed * 1.05).toFixed(2)) },
    { sourceIndex: 0, startSec: Number(midStart.toFixed(2)), endSec: Number(Math.min(safeSrc, midStart + demoLen).toFixed(2)), role: 'demo', speed: Number(speed.toFixed(2)) },
    { sourceIndex: 0, startSec: Number(ctaStart.toFixed(2)), endSec: Number(Math.min(safeSrc, ctaStart + ctaLen).toFixed(2)), role: 'cta', speed: Number(Math.max(0.5, speed * 0.95).toFixed(2)) },
  ];

  return segments.filter((s) => s.endSec - s.startSec >= 0.4);
}

export function estimateBlueprintFileSizeMb(durationSec: number, ratio: BlueprintAspectRatio, channel: BlueprintTargetChannel): number {
  const baseMbps = channel === 'whatsapp_status' ? 1.5 : ratio === '16:9' ? 2.6 : 2.1;
  return Number(Math.max(0.6, (durationSec * baseMbps) / 8).toFixed(1));
}

export function sanitizeVideoBlueprint(
  raw: unknown,
  context?: {
    sourceDurationSec?: number;
    fallbackRecipeId?: string;
  }
): StudioVideoBlueprint {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const recipe = getVideoBlueprintRecipe(
    typeof r.recipeId === 'string' ? r.recipeId : context?.fallbackRecipeId
  );
  const srcDur = clampNum(context?.sourceDurationSec, recipe.durationSec, 1, 600);

  const fmtRaw = (r.format && typeof r.format === 'object' ? r.format : {}) as Record<string, unknown>;
  const aspectRatio = (
    VALID_RATIOS.has(String(fmtRaw.aspectRatio)) ? String(fmtRaw.aspectRatio) : recipe.aspectRatio
  ) as BlueprintAspectRatio;
  const targetChannel = (
    VALID_CHANNELS.has(String(fmtRaw.targetChannel)) ? String(fmtRaw.targetChannel) : recipe.targetChannel
  ) as BlueprintTargetChannel;
  const targetDurationSec = Math.round(clampNum(fmtRaw.targetDurationSec, recipe.durationSec, 5, 60));

  const timelineRaw = (r.timeline && typeof r.timeline === 'object' ? r.timeline : {}) as Record<string, unknown>;
  const speed = Number(clampNum(timelineRaw.speed, recipe.speed, 0.5, 2.0).toFixed(2));
  const rawSegs = Array.isArray(timelineRaw.segments) ? timelineRaw.segments : [];
  const validSegs: BlueprintTimelineSegment[] = rawSegs
    .slice(0, 16)
    .map((s) => {
      const seg = (s && typeof s === 'object' ? s : {}) as Record<string, unknown>;
      const startSec = Number(clampNum(seg.startSec, 0, 0, Math.max(0, srcDur - 0.3)).toFixed(2));
      const endSec = Number(clampNum(seg.endSec, srcDur, startSec + 0.3, srcDur).toFixed(2));
      const role = (VALID_ROLES.has(String(seg.role)) ? String(seg.role) : 'demo') as BlueprintSegmentRole;
      return {
        sourceIndex: Math.round(clampNum(seg.sourceIndex, 0, 0, 12)),
        startSec,
        endSec,
        role,
        speed: Number(clampNum(seg.speed, speed, 0.5, 2.0).toFixed(2)),
      };
    })
    .filter((s) => s.endSec - s.startSec >= 0.3)
    .sort((a, b) => a.startSec - b.startSec);

  const segments =
    validSegs.length > 0 ? validSegs : buildAutoTimelineSegments(srcDur, targetDurationSec, speed);

  const visualRaw = (r.visual && typeof r.visual === 'object' ? r.visual : {}) as Record<string, unknown>;
  const motionRaw = (visualRaw.motion && typeof visualRaw.motion === 'object' ? visualRaw.motion : {}) as Record<string, unknown>;
  const motion: StudioProMotionConfig = {
    motionIn: (VALID_MOTION_IN.has(String(motionRaw.motionIn))
      ? String(motionRaw.motionIn)
      : recipe.motion.motionIn) as MotionInEffectId,
    motionLoop: (VALID_MOTION_LOOP.has(String(motionRaw.motionLoop))
      ? String(motionRaw.motionLoop)
      : recipe.motion.motionLoop) as MotionLoopEffectId,
    atmosphere: (VALID_MOTION_ATMO.has(String(motionRaw.atmosphere))
      ? String(motionRaw.atmosphere)
      : recipe.motion.atmosphere) as MotionAtmosphereEffectId,
    motionText: (VALID_MOTION_TEXT.has(String(motionRaw.motionText))
      ? String(motionRaw.motionText)
      : recipe.motion.motionText) as MotionTextEffectId,
    motionOut: (VALID_MOTION_OUT.has(String(motionRaw.motionOut))
      ? String(motionRaw.motionOut)
      : recipe.motion.motionOut) as MotionOutEffectId,
    cameraSpeed: Number(clampNum(motionRaw.cameraSpeed, recipe.motion.cameraSpeed ?? 1, 0.6, 1.8).toFixed(2)),
    turbulenceIntensity: Math.round(clampNum(motionRaw.turbulenceIntensity, recipe.motion.turbulenceIntensity ?? 25, 0, 100)),
    recipeId: recipe.id,
  };

  const colorFilter = (
    VALID_GRADES.has(String(visualRaw.colorFilter)) ? String(visualRaw.colorFilter) : recipe.colorFilter
  ) as BlueprintColorGradeId;

  const copyRaw = (r.copy && typeof r.copy === 'object' ? r.copy : {}) as Record<string, unknown>;
  const hookRaw = (r.hook && typeof r.hook === 'object' ? r.hook : {}) as Record<string, unknown>;
  const audioRaw = (r.audio && typeof r.audio === 'object' ? r.audio : {}) as Record<string, unknown>;
  const capRaw = (r.captions && typeof r.captions === 'object' ? r.captions : {}) as Record<string, unknown>;
  const abRaw = (r.abVariantHint && typeof r.abVariantHint === 'object' ? r.abVariantHint : {}) as Record<string, unknown>;

  const copyHeadline = cleanText(copyRaw.headline, 90);
  const copyBadge = cleanText(copyRaw.badgeText, 36, recipe.badgeHint);

  return {
    version: '1.0',
    blueprintId: cleanText(r.blueprintId, 48, `bp_${recipe.id}`),
    title: cleanText(r.title, 80, recipe.label),
    sourceMode: r.sourceMode === 'multi_clip_storyboard' ? 'multi_clip_storyboard' : 'single_video_edit',
    recipeId: recipe.id,
    format: {
      aspectRatio,
      targetDurationSec,
      targetChannel,
      maxFileSizeMb: Number(
        clampNum(
          fmtRaw.maxFileSizeMb,
          estimateBlueprintFileSizeMb(targetDurationSec, aspectRatio, targetChannel),
          1,
          25
        ).toFixed(1)
      ),
    },
    hook: {
      durationSec: Number(clampNum(hookRaw.durationSec, 2.2, 1.0, 5.0).toFixed(1)),
      badgeText: cleanText(hookRaw.badgeText, 36, copyBadge),
      headline: cleanText(hookRaw.headline, 90, copyHeadline),
      emphasisStyle: (VALID_MOTION_TEXT.has(String(hookRaw.emphasisStyle))
        ? String(hookRaw.emphasisStyle)
        : motion.motionText) as MotionTextEffectId,
    },
    timeline: {
      segments,
      speed,
      autoDetectCuts: timelineRaw.autoDetectCuts !== false,
    },
    visual: {
      colorFilter,
      motion,
      cropFocusX: Number(clampNum(visualRaw.cropFocusX, 0.5, 0, 1).toFixed(2)),
      cropFocusY: Number(clampNum(visualRaw.cropFocusY, 0.5, 0, 1).toFixed(2)),
      scale: Number(clampNum(visualRaw.scale, 1.0, 0.7, 1.6).toFixed(2)),
    },
    copy: {
      brandName: cleanText(copyRaw.brandName, 50),
      headline: copyHeadline,
      subtitle: cleanText(copyRaw.subtitle, 120),
      badgeText: copyBadge,
      priceTag: cleanText(copyRaw.priceTag, 32),
      ctaLabel: cleanText(copyRaw.ctaLabel, 40, recipe.ctaHint),
      hideTextOverlay: Boolean(copyRaw.hideTextOverlay),
    },
    audio: {
      catalogMood: (VALID_MOODS.has(String(audioRaw.catalogMood))
        ? String(audioRaw.catalogMood)
        : recipe.audioMood) as BlueprintAudioMood,
      drumGroove: (VALID_GROOVES.has(String(audioRaw.drumGroove))
        ? String(audioRaw.drumGroove)
        : recipe.drumGroove) as BlueprintDrumGroove,
      musicTrackId: typeof audioRaw.musicTrackId === 'string' && audioRaw.musicTrackId.trim()
        ? audioRaw.musicTrackId.trim().slice(0, 80)
        : null,
      musicVolume: Number(clampNum(audioRaw.musicVolume, recipe.musicVolume, 0, 1).toFixed(2)),
      originalVolume: Number(clampNum(audioRaw.originalVolume, recipe.originalVolume, 0, 1).toFixed(2)),
      autoDucking: audioRaw.autoDucking !== false,
      beatSync: audioRaw.beatSync !== false,
    },
    captions: {
      enabled: capRaw.enabled !== false,
      style: (VALID_CAPTION_STYLES.has(String(capRaw.style))
        ? String(capRaw.style)
        : recipe.captionStyle) as StudioVideoBlueprint['captions']['style'],
      position: (VALID_CAPTION_POS.has(String(capRaw.position))
        ? String(capRaw.position)
        : 'bottom_safe') as StudioVideoBlueprint['captions']['position'],
    },
    abVariantHint: {
      altHookHeadline: cleanText(
        abRaw.altHookHeadline,
        90,
        copyHeadline ? `${copyHeadline} — Offre limitée !` : 'Dernières pièces disponibles !'
      ),
      altMotionIn: (VALID_MOTION_IN.has(String(abRaw.altMotionIn))
        ? String(abRaw.altMotionIn)
        : recipe.altMotionIn) as MotionInEffectId,
    },
    notes: Array.isArray(r.notes)
      ? r.notes.map((n) => cleanText(n, 160)).filter(Boolean).slice(0, 5)
      : [],
  };
}

/**
 * Deterministic natural-language Video Director (zero external LLM cost, instant execution).
 * Converts a French/English creative brief into a strictly validated StudioVideoBlueprint.
 */
export function buildVideoBlueprintFromPrompt(input: {
  prompt?: string;
  recipeId?: string;
  sourceDurationSec?: number;
  aspectRatio?: BlueprintAspectRatio;
  brandName?: string;
  headline?: string;
  subtitle?: string;
  badgeText?: string;
  priceTag?: string;
  ctaLabel?: string;
}): { blueprint: StudioVideoBlueprint; summary: string } {
  const promptRaw = String(input.prompt || '').trim();
  const norm = promptRaw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  // Pick best recipe from explicit choice or intent keywords
  let chosenRecipeId = input.recipeId || 'viral_promo_flash';
  if (!input.recipeId && norm) {
    if (/(luxe|parfum|beaute|bijou|or|dore|prestige|cosmetique|elegante?)/.test(norm)) {
      chosenRecipeId = 'luxury_beauty';
    } else if (/(restaurant|plat|food|burger|pizza|cuisine|boisson|repas|menu|snack|grill)/.test(norm)) {
      chosenRecipeId = 'food_restaurant';
    } else if (/(tech|telephone|iphone|gadget|app|logiciel|saas|electronique|ecouteur)/.test(norm)) {
      chosenRecipeId = 'tech_gadget_demo';
    } else if (/(immo|maison|villa|appartement|cabinet|b2b|service|formation|agence|bureau|corporate)/.test(norm)) {
      chosenRecipeId = 'pro_service_real_estate';
    } else if (/(tiktok|reel|viral|hook|tendance|rapide|buzz)/.test(norm)) {
      chosenRecipeId = 'viral_tiktok_hook';
    } else {
      chosenRecipeId = 'viral_promo_flash';
    }
  }

  const recipe = getVideoBlueprintRecipe(chosenRecipeId);
  const notes: string[] = [`Recette appliquée : ${recipe.label}`];

  // Aspect ratio & channel intent
  let aspectRatio: BlueprintAspectRatio = input.aspectRatio || recipe.aspectRatio;
  let targetChannel: BlueprintTargetChannel = recipe.targetChannel;
  if (/(carre|1:1|instagram post|facebook post)/.test(norm)) {
    aspectRatio = '1:1';
    targetChannel = 'feed_square';
    notes.push('Format carré 1:1 adapté aux fils Facebook/Instagram.');
  } else if (/(horizontal|16:9|youtube|banniere|desktop|site web)/.test(norm)) {
    aspectRatio = '16:9';
    targetChannel = 'web_banner';
    notes.push('Format large 16:9 idéal pour bannière Web et YouTube.');
  } else if (/(whatsapp|statut|status)/.test(norm)) {
    aspectRatio = '9:16';
    targetChannel = 'whatsapp_status';
    notes.push('Format vertical 9:16 optimisé pour Statut WhatsApp léger.');
  } else if (/(reel|tiktok|short|story)/.test(norm)) {
    aspectRatio = '9:16';
    targetChannel = 'reel_tiktok';
  }

  // Target duration extraction (e.g. "12s", "10 secondes", "25 sec")
  let targetDurationSec = recipe.durationSec;
  const durMatch = /\b(\d{1,2})\s*(s|sec|secondes?)\b/.exec(norm);
  if (durMatch) {
    targetDurationSec = Math.max(5, Math.min(60, Number(durMatch[1])));
    notes.push(`Durée cible ajustée à ${targetDurationSec} s.`);
  }

  // Speed & energy overrides
  let speed = recipe.speed;
  const motion: StudioProMotionConfig = { ...recipe.motion };
  if (/(tres dynamique|ultra rapide|energi|nerveux|boost|punch)/.test(norm)) {
    speed = Math.min(1.4, Number((speed + 0.15).toFixed(2)));
    motion.cameraSpeed = Math.min(1.6, Number(((motion.cameraSpeed || 1) + 0.2).toFixed(2)));
    motion.motionIn = 'zoom_punch';
    notes.push('Rythme accéléré pour maximiser la rétention dès les 2 premières secondes.');
  } else if (/(sobre|calme|doux|lent|epure|elegant|minimal)/.test(norm)) {
    speed = 0.95;
    motion.motionIn = 'fade_glow';
    motion.motionLoop = 'float_gentle';
    motion.atmosphere = 'specular_sweep';
    motion.cameraSpeed = 0.85;
    notes.push('Rendu adouci et épuré.');
  }

  // Color grade hints
  let colorFilter: BlueprintColorGradeId = recipe.colorFilter;
  if (/(noir et blanc|n&b|monochrome|bw)/.test(norm)) colorFilter = 'bw_noir';
  else if (/(or|dore|gold|luxe)/.test(norm)) colorFilter = 'luxury_gold';
  else if (/(frais|bleu|ocean|eau|mer|teal)/.test(norm)) {
    colorFilter = 'fresh_teal';
    if (/(ocean|mer|eau)/.test(norm)) motion.atmosphere = 'ocean_waves';
  } else if (/(chaud|soleil|cinema|warm)/.test(norm)) colorFilter = 'cinema_warm';

  // Price focus
  if (/(prix|promo|soldes|remise|reduction|-\d+\s*%)/.test(norm)) {
    motion.motionText = 'price_punch';
    notes.push('Mise en avant visuelle du prix activée.');
  }

  // Groove hints
  let drumGroove: BlueprintDrumGroove = recipe.drumGroove;
  let audioMood: BlueprintAudioMood = recipe.audioMood;
  if (/(afro|amapiano|coupe|benin|afrique|danse)/.test(norm)) {
    drumGroove = 'afro';
    audioMood = 'afrobeats_upbeat';
    notes.push('Ambiance musicale Afro sélectionnée.');
  } else if (/(trap|rap|urbain|street)/.test(norm)) {
    drumGroove = 'trap';
    audioMood = 'trap_urban';
  } else if (/(corporate|pro|serieux|business)/.test(norm)) {
    drumGroove = 'corporate';
    audioMood = 'soft_corporate';
  }

  const blueprint = sanitizeVideoBlueprint(
    {
      blueprintId: `bp_${recipe.id}_${targetDurationSec}s`,
      title: recipe.label,
      sourceMode: 'single_video_edit',
      recipeId: recipe.id,
      format: {
        aspectRatio,
        targetDurationSec,
        targetChannel,
        maxFileSizeMb: estimateBlueprintFileSizeMb(targetDurationSec, aspectRatio, targetChannel),
      },
      timeline: {
        speed,
        autoDetectCuts: true,
        segments: buildAutoTimelineSegments(input.sourceDurationSec || targetDurationSec, targetDurationSec, speed),
      },
      visual: {
        colorFilter,
        motion,
        cropFocusX: 0.5,
        cropFocusY: 0.5,
        scale: 1,
      },
      copy: {
        brandName: input.brandName || '',
        headline: input.headline || '',
        subtitle: input.subtitle || '',
        badgeText: input.badgeText || recipe.badgeHint,
        priceTag: input.priceTag || '',
        ctaLabel: input.ctaLabel || recipe.ctaHint,
        hideTextOverlay: false,
      },
      audio: {
        catalogMood: audioMood,
        drumGroove,
        musicTrackId: null,
        musicVolume: recipe.musicVolume,
        originalVolume: recipe.originalVolume,
        autoDucking: true,
        beatSync: true,
      },
      captions: {
        enabled: true,
        style: recipe.captionStyle,
        position: 'bottom_safe',
      },
      abVariantHint: {
        altHookHeadline: input.headline
          ? `${input.headline} — Stock limité !`
          : 'Offre spéciale disponible maintenant !',
        altMotionIn: recipe.altMotionIn,
      },
      notes,
    },
    { sourceDurationSec: input.sourceDurationSec, fallbackRecipeId: recipe.id }
  );

  const summary = `${blueprint.title} · ${blueprint.format.aspectRatio} · ${blueprint.format.targetDurationSec}s · ${blueprint.visual.colorFilter} · rythme ${blueprint.timeline.speed}x · audio ${blueprint.audio.drumGroove}`;
  return { blueprint, summary };
}

export type BlueprintQuickTweakId =
  | 'faster'
  | 'calmer'
  | 'focus_price'
  | 'trim_12s'
  | 'afro_vibe'
  | 'swap_ab_hook';

export function applyBlueprintQuickTweak(
  current: StudioVideoBlueprint,
  tweak: BlueprintQuickTweakId,
  sourceDurationSec?: number
): StudioVideoBlueprint {
  const next: StudioVideoBlueprint = JSON.parse(JSON.stringify(current)) as StudioVideoBlueprint;
  if (tweak === 'faster') {
    next.timeline.speed = Number(Math.min(1.6, next.timeline.speed + 0.15).toFixed(2));
    next.visual.motion.cameraSpeed = Number(Math.min(1.7, (next.visual.motion.cameraSpeed || 1) + 0.2).toFixed(2));
    next.visual.motion.motionIn = 'zoom_punch';
    next.visual.motion.motionLoop = 'float_energetic';
    next.notes = ['Rythme accéléré (+0,15x) et entrée Zoom Impact.'];
  } else if (tweak === 'calmer') {
    next.timeline.speed = 0.95;
    next.visual.motion.cameraSpeed = 0.85;
    next.visual.motion.motionIn = 'fade_glow';
    next.visual.motion.motionLoop = 'float_gentle';
    next.visual.motion.atmosphere = 'specular_sweep';
    next.notes = ['Montage adouci pour un rendu plus sobre et lisible.'];
  } else if (tweak === 'focus_price') {
    next.visual.motion.motionText = 'price_punch';
    next.hook.emphasisStyle = 'price_punch';
    if (!next.copy.badgeText) next.copy.badgeText = 'OFFRE SPÉCIALE';
    next.notes = ['Animation Focus Prix activée.'];
  } else if (tweak === 'trim_12s') {
    next.format.targetDurationSec = 12;
    next.format.maxFileSizeMb = estimateBlueprintFileSizeMb(12, next.format.aspectRatio, next.format.targetChannel);
    next.timeline.segments = buildAutoTimelineSegments(
      sourceDurationSec || 12,
      12,
      next.timeline.speed
    );
    next.notes = ['Timeline resserrée sur 12 secondes (idéal Statut WhatsApp).'];
  } else if (tweak === 'afro_vibe') {
    next.audio.drumGroove = 'afro';
    next.audio.catalogMood = 'afrobeats_upbeat';
    next.visual.colorFilter = 'cinema_warm';
    next.notes = ['Style musical Afro et couleurs chaudes appliqués.'];
  } else if (tweak === 'swap_ab_hook') {
    const prevHeadline = next.copy.headline;
    const prevMotion = next.visual.motion.motionIn;
    next.copy.headline = next.abVariantHint.altHookHeadline || prevHeadline;
    next.hook.headline = next.copy.headline;
    next.visual.motion.motionIn = next.abVariantHint.altMotionIn;
    next.abVariantHint = {
      altHookHeadline: prevHeadline || next.copy.headline,
      altMotionIn: prevMotion,
    };
    next.notes = ['Variante A/B inversée (nouveau hook + animation d’entrée).'];
  }
  return sanitizeVideoBlueprint(next, { sourceDurationSec, fallbackRecipeId: current.recipeId });
}

export const DEFAULT_VIDEO_BLUEPRINT_MOTION = DEFAULT_PRO_MOTION_CONFIG;
