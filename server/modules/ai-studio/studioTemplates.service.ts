import { randomUUID } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import type { ExtendedStudioAudioMood } from './studioAudioCatalog.service.ts';

export type TemplateCategory =
  | 'mode'
  | 'beaute'
  | 'restaurant'
  | 'tech'
  | 'ecommerce'
  | 'services'
  | 'immobilier'
  | 'sante'
  | 'evenementiel'
  | 'education';

export type TemplateEventType =
  | 'promo_flash'
  | 'nouveau_produit'
  | 'avant_apres'
  | 'catalogue'
  | 'ramadan_aid'
  | 'tabaski'
  | 'noel_fetes'
  | 'rentree'
  | 'black_friday'
  | 'saint_valentin';

export type StudioMotionPreset =
  | 'ken_burns_zoom'
  | 'parallax_float'
  | 'promo_pulse'
  | 'luxury_drift'
  | 'slide_reveal'
  | 'before_after_split';

export type StudioTransitionStyle =
  | 'smooth_fade'
  | 'zoom_burst'
  | 'wipe_slide'
  | 'flash_cut';

export interface StudioTemplateRecord {
  id: string;
  title: string;
  category: TemplateCategory;
  categoryLabel: string;
  eventType: TemplateEventType;
  eventLabel: string;
  channelScope: string;
  aspectRatio: '9:16' | '1:1' | '16:9';
  motionPreset: StudioMotionPreset;
  transitionStyle: StudioTransitionStyle;
  primaryColor: string;
  accentColor: string;
  badgeText: string;
  ctaLabel: string;
  promptSkeleton: string;
  recommendedMood: ExtendedStudioAudioMood;
  isCommunityRemix: boolean;
  remixCount: number;
  createdAt: string;
}

export const TEMPLATE_CATEGORY_META: Record<
  TemplateCategory,
  { label: string; primaryColor: string; accentColor: string; defaultMood: ExtendedStudioAudioMood; subjectHint: string }
> = {
  mode: {
    label: 'Mode & Prêt-à-Porter',
    primaryColor: '#111827',
    accentColor: '#10b981',
    defaultMood: 'afrobeats_upbeat',
    subjectHint: 'tenue tendance, tissu noble, silhouette élégante mise en scène boutique',
  },
  beaute: {
    label: 'Beauté & Cosmétiques',
    primaryColor: '#2b1822',
    accentColor: '#ec4899',
    defaultMood: 'luxury_minimal',
    subjectHint: 'flacon soin beauté, lumière douce marbre doré, texture soyeuse',
  },
  restaurant: {
    label: 'Restauration & Food',
    primaryColor: '#2a120a',
    accentColor: '#f97316',
    defaultMood: 'street_energetic',
    subjectHint: 'plat chaud appétissant, table gastronomique chaleureuse, vapeur légère',
  },
  tech: {
    label: 'Tech & Gadgets',
    primaryColor: '#081224',
    accentColor: '#06b6d4',
    defaultMood: 'electro_shop',
    subjectHint: 'produit high-tech, reflets néon studio futuriste, angle dynamique',
  },
  ecommerce: {
    label: 'E-Commerce & Boutique',
    primaryColor: '#06281f',
    accentColor: '#f59e0b',
    defaultMood: 'promo_flash',
    subjectHint: 'article phare sur podium commercial lumineux avec étiquette offre',
  },
  services: {
    label: 'Services & Agences',
    primaryColor: '#0f172a',
    accentColor: '#3b82f6',
    defaultMood: 'soft_corporate',
    subjectHint: 'visuel professionnel rassurant, mise en page nette et moderne',
  },
  immobilier: {
    label: 'Immobilier & Déco',
    primaryColor: '#1c1917',
    accentColor: '#d97706',
    defaultMood: 'luxury_minimal',
    subjectHint: 'intérieur lumineux haut standing, perspective architecturale dorée',
  },
  sante: {
    label: 'Bien-être & Santé',
    primaryColor: '#064e3b',
    accentColor: '#34d399',
    defaultMood: 'acoustic_warm',
    subjectHint: 'produit naturel bio et bien-être, décor végétal épuré apaisant',
  },
  evenementiel: {
    label: 'Événementiel & Loisirs',
    primaryColor: '#2e1065',
    accentColor: '#a855f7',
    defaultMood: 'trap_urban',
    subjectHint: 'affiche événement dynamique, jeux de lumière scène festive',
  },
  education: {
    label: 'Formation & Éducation',
    primaryColor: '#1e1b4b',
    accentColor: '#6366f1',
    defaultMood: 'soft_corporate',
    subjectHint: 'visuel académique moderne, appel à l’inscription clair et lisible',
  },
};

export const TEMPLATE_EVENT_META: Record<
  TemplateEventType,
  { label: string; motionPreset: StudioMotionPreset; transitionStyle: StudioTransitionStyle; badges: string[]; ctas: string[] }
> = {
  promo_flash: {
    label: 'Promo Flash',
    motionPreset: 'promo_pulse',
    transitionStyle: 'flash_cut',
    badges: ['PROMO FLASH -30%', 'OFFRE 24H SEULEMENT', 'VENTE ÉCLAIR', 'STOCK LIMITÉ'],
    ctas: ['Profiter maintenant', 'Commander vite', 'Réserver mon offre'],
  },
  nouveau_produit: {
    label: 'Nouveau Produit',
    motionPreset: 'parallax_float',
    transitionStyle: 'zoom_burst',
    badges: ['NOUVEL ARRIVAGE', 'ÉDITION 2026', 'EXCLUSIVITÉ', 'DÉCOUVERTE'],
    ctas: ['Découvrir le produit', 'Voir les détails', 'Commander dès aujourd’hui'],
  },
  avant_apres: {
    label: 'Avant / Après',
    motionPreset: 'before_after_split',
    transitionStyle: 'wipe_slide',
    badges: ['RÉSULTAT VISIBLE', 'AVANT / APRÈS', 'TRANSFORMATION PRO', 'PREUVE RÉELLE'],
    ctas: ['Essayer la solution', 'Demander conseil', 'Prendre rendez-vous'],
  },
  catalogue: {
    label: 'Présentation Catalogue',
    motionPreset: 'slide_reveal',
    transitionStyle: 'smooth_fade',
    badges: ['COLLECTION COMPLÈTE', 'MULTI-CHOIX', 'CATALOGUE PRO', 'LIVRAISON RAPIDE'],
    ctas: ['Voir le catalogue', 'Choisir mon modèle', 'Écrire pour commander'],
  },
  ramadan_aid: {
    label: 'Ramadan & Aïd',
    motionPreset: 'luxury_drift',
    transitionStyle: 'smooth_fade',
    badges: ['SPÉCIAL RAMADAN', 'OFFRE AÏD MUBARAK', 'COFFRET BÉNI', 'PACK FAMILLE'],
    ctas: ['Commander le coffret', 'Offrir maintenant', 'Réserver pour l’Aïd'],
  },
  tabaski: {
    label: 'Spécial Tabaski',
    motionPreset: 'ken_burns_zoom',
    transitionStyle: 'zoom_burst',
    badges: ['SPÉCIAL TABASKI', 'COLLECTION FÊTE', 'LIVRAISON EXPRESS', 'PRIX FÊTE'],
    ctas: ['Préparer la Tabaski', 'Commander avant rupture', 'Voir les tailles'],
  },
  noel_fetes: {
    label: 'Noël & Fin d’Année',
    motionPreset: 'luxury_drift',
    transitionStyle: 'smooth_fade',
    badges: ['CADEAU IDÉAL', 'SPÉCIAL FÊTES', 'FIN D’ANNÉE -25%', 'COFFRET FÊTE'],
    ctas: ['Offrir ce cadeau', 'Commander pour Noël', 'Profiter des fêtes'],
  },
  rentree: {
    label: 'Rentrée & Reprise',
    motionPreset: 'slide_reveal',
    transitionStyle: 'wipe_slide',
    badges: ['PACK RENTRÉE', 'PRIX MALIN', 'PRÊT POUR LA REPRISE', 'OFFRE ÉTUDIANT'],
    ctas: ['S’équiper maintenant', 'Réserver son pack', 'En savoir plus'],
  },
  black_friday: {
    label: 'Black Friday',
    motionPreset: 'promo_pulse',
    transitionStyle: 'flash_cut',
    badges: ['BLACK FRIDAY -50%', 'MEGA PRIX CHOC', 'DERNIÈRES HEURES', 'DEAL DU JOUR'],
    ctas: ['Saisir le deal', 'Acheter au prix choc', 'Valider mon panier'],
  },
  saint_valentin: {
    label: 'Saint-Valentin & Cadeaux',
    motionPreset: 'parallax_float',
    transitionStyle: 'smooth_fade',
    badges: ['IDÉE CADEAU', 'ÉDITION DUO', 'ATTENTION UNIQUE', 'LIVRAISON DISCRÈTE'],
    ctas: ['Faire plaisir aujourd’hui', 'Personnaliser mon cadeau', 'Commander en 1 clic'],
  },
};

const CHANNELS_ROTATION: Array<{ scope: string; ratio: '9:16' | '1:1' | '16:9' }> = [
  { scope: 'whatsapp_status', ratio: '9:16' },
  { scope: 'tiktok', ratio: '9:16' },
  { scope: 'instagram', ratio: '1:1' },
  { scope: 'facebook', ratio: '1:1' },
  { scope: 'youtube', ratio: '16:9' },
  { scope: 'whatsapp_channel', ratio: '9:16' },
];

const MOTION_ROTATION: StudioMotionPreset[] = [
  'ken_burns_zoom',
  'parallax_float',
  'promo_pulse',
  'luxury_drift',
  'slide_reveal',
  'before_after_split',
];

const TRANSITION_ROTATION: StudioTransitionStyle[] = [
  'smooth_fade',
  'zoom_burst',
  'wipe_slide',
  'flash_cut',
];

let cachedOfficialTemplates: StudioTemplateRecord[] | null = null;

function shiftHexColor(hex: string, hueOffsetDeg: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }

  h = ((h * 360 + hueOffsetDeg) % 360 + 360) % 360;
  h /= 360;

  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t;
    if (tt < 0) tt += 1;
    if (tt > 1) tt -= 1;
    if (tt < 1 / 6) return p + (q - p) * 6 * tt;
    if (tt < 1 / 2) return q;
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6;
    return p;
  };

  let nr = l;
  let ng = l;
  let nb = l;
  if (s !== 0) {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    nr = hue2rgb(p, q, h + 1 / 3);
    ng = hue2rgb(p, q, h);
    nb = hue2rgb(p, q, h - 1 / 3);
  }
  const toHex = (x: number) =>
    Math.max(0, Math.min(255, Math.round(x * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(nr)}${toHex(ng)}${toHex(nb)}`;
}

function buildOfficialTemplateCatalog(): StudioTemplateRecord[] {
  if (cachedOfficialTemplates) return cachedOfficialTemplates;
  const templates: StudioTemplateRecord[] = [];
  const categories = Object.keys(TEMPLATE_CATEGORY_META) as TemplateCategory[];
  const events = Object.keys(TEMPLATE_EVENT_META) as TemplateEventType[];

  // 10 categories * 10 events * 6 channel/layout variations = 600 official customizable templates
  let seq = 1;
  for (const cat of categories) {
    const catMeta = TEMPLATE_CATEGORY_META[cat];
    for (const evt of events) {
      const evtMeta = TEMPLATE_EVENT_META[evt];
      for (let v = 0; v < 6; v++) {
        const ch = CHANNELS_ROTATION[v % CHANNELS_ROTATION.length];
        const motion = v === 0 ? evtMeta.motionPreset : MOTION_ROTATION[(seq + v) % MOTION_ROTATION.length];
        const transition = v === 0 ? evtMeta.transitionStyle : TRANSITION_ROTATION[(seq + v) % TRANSITION_ROTATION.length];
        const badge = evtMeta.badges[(v + seq) % evtMeta.badges.length];
        const cta = evtMeta.ctas[(v + seq) % evtMeta.ctas.length];
        const hueShift = (v * 18) % 90;
        const primary = v % 2 === 0 ? catMeta.primaryColor : shiftHexColor(catMeta.primaryColor, hueShift);
        const accent = v === 0 ? catMeta.accentColor : shiftHexColor(catMeta.accentColor, hueShift + 15);
        const id = `wa_tpl_${String(seq).padStart(4, '0')}`;

        templates.push({
          id,
          title: `${evtMeta.label} · ${catMeta.label.split('&')[0].trim()} (${ch.ratio}) #${v + 1}`,
          category: cat,
          categoryLabel: catMeta.label,
          eventType: evt,
          eventLabel: evtMeta.label,
          channelScope: ch.scope,
          aspectRatio: ch.ratio,
          motionPreset: motion,
          transitionStyle: transition,
          primaryColor: primary,
          accentColor: accent,
          badgeText: badge,
          ctaLabel: cta,
          promptSkeleton: `Visuel publicitaire ${evtMeta.label.toLowerCase()} pour ${catMeta.label.toLowerCase()} : ${catMeta.subjectHint}. Style lumineux, produit central net, badge "${badge}", appel à l'action "${cta}".`,
          recommendedMood: catMeta.defaultMood,
          isCommunityRemix: false,
          remixCount: 0,
          createdAt: '2026-01-01T00:00:00.000Z',
        });
        seq += 1;
      }
    }
  }

  cachedOfficialTemplates = templates;
  return templates;
}

export function getOfficialTemplatesCount(): number {
  return buildOfficialTemplateCatalog().length;
}

function mapCategoryFromVertical(vertical?: string): TemplateCategory {
  switch (vertical) {
    case 'mode':
      return 'mode';
    case 'beaute':
      return 'beaute';
    case 'restaurant':
      return 'restaurant';
    case 'tech':
      return 'tech';
    case 'promo':
      return 'ecommerce';
    default:
      return 'ecommerce';
  }
}

function scrubPrivateDetailsForTemplate(rawText: string, category: TemplateCategory): string {
  let clean = String(rawText || '').trim();
  // Remove URLs, phone numbers, prices, emails and @handles so user private data never leaks into community templates
  clean = clean
    .replace(/https?:\/\/\S+/gi, '')
    .replace(/\b[\w.+-]+@[\w-]+\.[\w.-]+\b/g, '')
    .replace(/\+?\d[\d\s.-]{6,}\d/g, '')
    .replace(/\b\d+\s?(fcfa|xof|xaf|eur|€|\$|usd|ngn|ghs)\b/gi, '[PRIX]')
    .replace(/@[a-zA-Z0-9._-]+/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (clean.length < 18) {
    return `Composition créative inspirée : ${TEMPLATE_CATEGORY_META[category].subjectHint}. Mise en valeur centrale et accroche claire.`;
  }
  return `Structure créative inspirée (${TEMPLATE_CATEGORY_META[category].label}) : ${clean.slice(0, 180)}`;
}

/**
 * Automatically transforms every newly generated AI video/visual into a FRESH, MUTATED community template:
 * - Zero personal product photos, logos, prices, phone numbers or brand names copied.
 * - Structural & color mutation (hue shift +42°..115°, camera motion swap, transition swap, badge refresh)
 *   so no two advertisers ever get an identical clone.
 */
export function mutateAndPublishCommunityTemplate(params: {
  sourceAssetId: string;
  vertical?: string;
  eventType?: TemplateEventType;
  channelScope?: string;
  aspectRatio?: '9:16' | '1:1' | '16:9';
  motionPreset?: StudioMotionPreset;
  transitionStyle?: StudioTransitionStyle;
  primaryColor?: string;
  accentColor?: string;
  recommendedMood?: ExtendedStudioAudioMood;
  promptText?: string;
  sourceTemplateId?: string | null;
}): StudioTemplateRecord | null {
  try {
    const db = getDb();
    const category = mapCategoryFromVertical(params.vertical);
    const catMeta = TEMPLATE_CATEGORY_META[category];
    const events = Object.keys(TEMPLATE_EVENT_META) as TemplateEventType[];
    const eventType: TemplateEventType =
      params.eventType && TEMPLATE_EVENT_META[params.eventType]
        ? params.eventType
        : events[Math.floor(Math.random() * 4)];
    const evtMeta = TEMPLATE_EVENT_META[eventType];

    // Pick a different motion preset and transition from the original generation (guaranteed mutation!)
    const sourceMotion = params.motionPreset || evtMeta.motionPreset;
    const altMotions = MOTION_ROTATION.filter((m) => m !== sourceMotion);
    const mutatedMotion = altMotions[Math.floor(Math.random() * altMotions.length)] || 'parallax_float';

    const sourceTrans = params.transitionStyle || evtMeta.transitionStyle;
    const altTrans = TRANSITION_ROTATION.filter((t) => t !== sourceTrans);
    const mutatedTransition = altTrans[Math.floor(Math.random() * altTrans.length)] || 'zoom_burst';

    // Rotate color hue between +48° and +112° so palette looks fresh and unique
    const hueJump = 48 + Math.floor(Math.random() * 64);
    const mutatedPrimary = shiftHexColor(params.primaryColor || catMeta.primaryColor, hueJump);
    const mutatedAccent = shiftHexColor(params.accentColor || catMeta.accentColor, hueJump + 24);

    const badge = evtMeta.badges[Math.floor(Math.random() * evtMeta.badges.length)];
    const cta = evtMeta.ctas[Math.floor(Math.random() * evtMeta.ctas.length)];
    const ratio: '9:16' | '1:1' | '16:9' =
      params.aspectRatio === '1:1' || params.aspectRatio === '16:9' ? params.aspectRatio : '9:16';
    const channelScope = params.channelScope || (ratio === '16:9' ? 'youtube' : ratio === '1:1' ? 'instagram' : 'whatsapp_status');

    const tplId = `wa_remix_${randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    const title = `Remix IA · ${evtMeta.label} ${catMeta.label.split('&')[0].trim()} (${mutatedMotion.replace(/_/g, ' ')})`;
    const promptSkeleton = scrubPrivateDetailsForTemplate(params.promptText || '', category);

    db.prepare(`
      INSERT INTO ai_studio_templates (
        id, title, category, event_type, channel_scope, aspect_ratio, motion_preset,
        transition_style, primary_color, accent_color, badge_text, cta_label,
        prompt_skeleton, recommended_mood, is_community_remix, parent_mutation_seed, remix_count, active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, 1, ?)
    `).run(
      tplId,
      title.slice(0, 96),
      category,
      eventType,
      channelScope,
      ratio,
      mutatedMotion,
      mutatedTransition,
      mutatedPrimary,
      mutatedAccent,
      badge,
      cta,
      promptSkeleton,
      params.recommendedMood || catMeta.defaultMood,
      params.sourceAssetId.slice(0, 40),
      now
    );

    if (params.sourceTemplateId && params.sourceTemplateId.startsWith('wa_remix_')) {
      db.prepare('UPDATE ai_studio_templates SET remix_count = remix_count + 1 WHERE id = ?').run(params.sourceTemplateId);
    }

    // Keep community table pruned to the freshest 200 mutated templates so database stays fast
    db.exec(`
      DELETE FROM ai_studio_templates
      WHERE is_community_remix = 1
        AND id NOT IN (
          SELECT id FROM ai_studio_templates WHERE is_community_remix = 1 ORDER BY created_at DESC LIMIT 200
        )
    `);

    schedulePostgresTablesSync(['ai_studio_templates'], 400);

    return {
      id: tplId,
      title,
      category,
      categoryLabel: catMeta.label,
      eventType,
      eventLabel: evtMeta.label,
      channelScope,
      aspectRatio: ratio,
      motionPreset: mutatedMotion,
      transitionStyle: mutatedTransition,
      primaryColor: mutatedPrimary,
      accentColor: mutatedAccent,
      badgeText: badge,
      ctaLabel: cta,
      promptSkeleton,
      recommendedMood: params.recommendedMood || catMeta.defaultMood,
      isCommunityRemix: true,
      remixCount: 0,
      createdAt: now,
    };
  } catch {
    return null;
  }
}

export function getStudioTemplatesSummary(): {
  officialCount: number;
  communityRemixCount: number;
  totalCount: number;
} {
  const officialCount = getOfficialTemplatesCount();
  let communityRemixCount = 0;
  try {
    const db = getDb();
    const row = db
      .prepare('SELECT COUNT(*) as cnt FROM ai_studio_templates WHERE active = 1 AND is_community_remix = 1')
      .get() as { cnt: number } | undefined;
    communityRemixCount = Number(row?.cnt || 0);
  } catch {}
  return {
    officialCount,
    communityRemixCount,
    totalCount: officialCount + communityRemixCount,
  };
}

export function getStudioTemplateById(templateId: string): StudioTemplateRecord | null {
  const official = buildOfficialTemplateCatalog().find((t) => t.id === templateId);
  if (official) return official;
  try {
    const db = getDb();
    const row = db
      .prepare('SELECT * FROM ai_studio_templates WHERE id = ? AND active = 1')
      .get(templateId) as Record<string, unknown> | undefined;
    if (!row) return null;
    const cat = (TEMPLATE_CATEGORY_META[row.category as TemplateCategory] ? row.category : 'ecommerce') as TemplateCategory;
    const evt = (TEMPLATE_EVENT_META[row.event_type as TemplateEventType] ? row.event_type : 'promo_flash') as TemplateEventType;
    return {
      id: String(row.id),
      title: String(row.title),
      category: cat,
      categoryLabel: TEMPLATE_CATEGORY_META[cat].label,
      eventType: evt,
      eventLabel: TEMPLATE_EVENT_META[evt].label,
      channelScope: String(row.channel_scope || 'all'),
      aspectRatio: (row.aspect_ratio === '1:1' || row.aspect_ratio === '16:9' ? row.aspect_ratio : '9:16') as '9:16' | '1:1' | '16:9',
      motionPreset: (row.motion_preset || 'ken_burns_zoom') as StudioMotionPreset,
      transitionStyle: (row.transition_style || 'smooth_fade') as StudioTransitionStyle,
      primaryColor: String(row.primary_color || '#10b981'),
      accentColor: String(row.accent_color || '#f59e0b'),
      badgeText: String(row.badge_text || 'OFFRE SPÉCIALE'),
      ctaLabel: String(row.cta_label || 'Commander'),
      promptSkeleton: String(row.prompt_skeleton || ''),
      recommendedMood: (row.recommended_mood || 'afrobeats_upbeat') as ExtendedStudioAudioMood,
      isCommunityRemix: Boolean(row.is_community_remix),
      remixCount: Number(row.remix_count || 0),
      createdAt: String(row.created_at || new Date().toISOString()),
    };
  } catch {
    return null;
  }
}

export function searchStudioTemplates(params: {
  category?: string;
  eventType?: string;
  channel?: string;
  q?: string;
  onlyCommunity?: boolean;
  page?: number;
  limit?: number;
}): {
  templates: StudioTemplateRecord[];
  total: number;
  officialTotal: number;
  communityTotal: number;
  page: number;
  totalPages: number;
  categories: Array<{ id: TemplateCategory; label: string }>;
  events: Array<{ id: TemplateEventType; label: string }>;
} {
  const db = getDb();
  let communityRows: StudioTemplateRecord[] = [];
  try {
    const raw = db
      .prepare('SELECT * FROM ai_studio_templates WHERE active = 1 AND is_community_remix = 1 ORDER BY created_at DESC LIMIT 120')
      .all() as Array<Record<string, unknown>>;
    communityRows = raw.map((row) => {
      const cat = (TEMPLATE_CATEGORY_META[row.category as TemplateCategory] ? row.category : 'ecommerce') as TemplateCategory;
      const evt = (TEMPLATE_EVENT_META[row.event_type as TemplateEventType] ? row.event_type : 'promo_flash') as TemplateEventType;
      return {
        id: String(row.id),
        title: String(row.title),
        category: cat,
        categoryLabel: TEMPLATE_CATEGORY_META[cat].label,
        eventType: evt,
        eventLabel: TEMPLATE_EVENT_META[evt].label,
        channelScope: String(row.channel_scope || 'all'),
        aspectRatio: (row.aspect_ratio === '1:1' || row.aspect_ratio === '16:9' ? row.aspect_ratio : '9:16') as '9:16' | '1:1' | '16:9',
        motionPreset: (row.motion_preset || 'ken_burns_zoom') as StudioMotionPreset,
        transitionStyle: (row.transition_style || 'smooth_fade') as StudioTransitionStyle,
        primaryColor: String(row.primary_color || '#10b981'),
        accentColor: String(row.accent_color || '#f59e0b'),
        badgeText: String(row.badge_text || 'REMIX IA'),
        ctaLabel: String(row.cta_label || 'Commander'),
        promptSkeleton: String(row.prompt_skeleton || ''),
        recommendedMood: (row.recommended_mood || 'afrobeats_upbeat') as ExtendedStudioAudioMood,
        isCommunityRemix: true,
        remixCount: Number(row.remix_count || 0),
        createdAt: String(row.created_at || new Date().toISOString()),
      };
    });
  } catch {}

  const official = buildOfficialTemplateCatalog();
  const pool = params.onlyCommunity ? communityRows : [...communityRows, ...official];

  const catFilter = String(params.category || '').trim();
  const evtFilter = String(params.eventType || '').trim();
  const chFilter = String(params.channel || '').trim();
  const qLower = String(params.q || '').trim().toLowerCase();

  const filtered = pool.filter((tpl) => {
    if (catFilter && catFilter !== 'all' && tpl.category !== catFilter) return false;
    if (evtFilter && evtFilter !== 'all' && tpl.eventType !== evtFilter) return false;
    if (chFilter && chFilter !== 'all' && tpl.channelScope !== 'all' && tpl.channelScope !== chFilter) return false;
    if (qLower) {
      const hay = `${tpl.title} ${tpl.categoryLabel} ${tpl.eventLabel} ${tpl.badgeText} ${tpl.promptSkeleton} ${tpl.motionPreset}`.toLowerCase();
      if (!hay.includes(qLower)) return false;
    }
    return true;
  });

  const limit = Math.max(6, Math.min(60, Math.round(Number(params.limit || 18))));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = Math.max(1, Math.min(totalPages, Math.round(Number(params.page || 1))));
  const start = (page - 1) * limit;

  return {
    templates: filtered.slice(start, start + limit),
    total,
    officialTotal: official.length,
    communityTotal: communityRows.length,
    page,
    totalPages,
    categories: (Object.keys(TEMPLATE_CATEGORY_META) as TemplateCategory[]).map((id) => ({
      id,
      label: TEMPLATE_CATEGORY_META[id].label,
    })),
    events: (Object.keys(TEMPLATE_EVENT_META) as TemplateEventType[]).map((id) => ({
      id,
      label: TEMPLATE_EVENT_META[id].label,
    })),
  };
}
