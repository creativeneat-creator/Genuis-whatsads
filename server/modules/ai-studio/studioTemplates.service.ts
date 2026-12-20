import { randomUUID } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync, deleteRemotePostgresRow } from '../../db/sync.service.ts';
import type { ExtendedStudioAudioMood } from './studioAudioCatalog.service.ts';
import type { StudioProMotionConfig } from '../../../src/lib/studioMotionCatalog.ts';

export type TemplateOfferType = 'product' | 'service' | 'both';

export type TemplateCategory =
  | 'mode'
  | 'beaute'
  | 'bijoux_luxe'
  | 'restaurant'
  | 'boissons_cafe'
  | 'agroalimentaire'
  | 'tech'
  | 'electromenager'
  | 'ecommerce'
  | 'automobile'
  | 'artisanat'
  | 'enfants_jouets'
  | 'animalerie'
  | 'agriculture'
  | 'services'
  | 'immobilier'
  | 'sante'
  | 'bien_etre_spa'
  | 'fitness_sport'
  | 'education'
  | 'finance_fintech'
  | 'voyages_hotel'
  | 'logistique'
  | 'saas_digital'
  | 'evenementiel'
  | 'energie_solaire';

export type TemplateBackdropKey =
  | 'mannequin_editorial_arch'
  | 'mannequin_boutique_counter'
  | 'studio_light'
  | 'marble_luxury'
  | 'sunset_warm'
  | 'emerald_brand'
  | 'neon_tech'
  | 'craft_table'
  | 'kitchen_food'
  | 'nature_fresh'
  | 'modern_interior'
  | 'executive_office'
  | 'clinical_clean'
  | 'showroom_auto'
  | 'cafe_bistro'
  | 'event_stage'
  | 'sport_arena'
  | 'academy_campus'
  | 'catalog_travertine'
  | 'catalog_obsidian'
  | 'catalog_culinary'
  | 'catalog_tech_glass'
  | 'catalog_botanical_linen'
  | 'catalog_executive';

export type CatalogLayoutStyle =
  | 'grid_glass'
  | 'editorial_magazine'
  | 'luxe_showcase'
  | 'bento_modern'
  | 'service_menu'
  | 'promo_mosaic';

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
  offerType: TemplateOfferType;
  backdropStyle: TemplateBackdropKey | string;
  eventType: TemplateEventType;
  eventLabel: string;
  channelScope: string;
  aspectRatio: '9:16' | '1:1' | '16:9';
  motionPreset: StudioMotionPreset;
  transitionStyle: StudioTransitionStyle;
  motionConfig?: StudioProMotionConfig | null;
  primaryColor: string;
  accentColor: string;
  badgeText: string;
  ctaLabel: string;
  promptSkeleton: string;
  recommendedMood: ExtendedStudioAudioMood;
  isCommunityRemix: boolean;
  isAdminCurated?: boolean;
  remixCount: number;
  createdAt: string;
}

export interface CategorySectorMetadata {
  label: string;
  offerType: TemplateOfferType;
  defaultBackdrop: TemplateBackdropKey;
  primaryColor: string;
  accentColor: string;
  defaultMood: ExtendedStudioAudioMood;
  subjectHint: string;
  serviceCtaHint: string;
}

export const TEMPLATE_CATEGORY_META: Record<TemplateCategory, CategorySectorMetadata> = {
  mode: {
    label: 'Mode & Prêt-à-Porter',
    offerType: 'product',
    defaultBackdrop: 'modern_interior',
    primaryColor: '#111827',
    accentColor: '#10b981',
    defaultMood: 'afrobeats_upbeat',
    subjectHint: 'tenue tendance, textile noble, silhouette élégante mise en scène boutique',
    serviceCtaHint: 'Voir la collection',
  },
  beaute: {
    label: 'Beauté & Cosmétiques',
    offerType: 'product',
    defaultBackdrop: 'marble_luxury',
    primaryColor: '#2b1822',
    accentColor: '#ec4899',
    defaultMood: 'luxury_minimal',
    subjectHint: 'flacon soin beauté, lumière douce marbre doré, texture soyeuse',
    serviceCtaHint: 'Commander le soin',
  },
  bijoux_luxe: {
    label: 'Bijouterie, Montres & Luxe',
    offerType: 'product',
    defaultBackdrop: 'marble_luxury',
    primaryColor: '#110f0d',
    accentColor: '#eab308',
    defaultMood: 'luxury_minimal',
    subjectHint: 'bijou précieux ou montre sur marbre noir veiné or avec reflets satinés',
    serviceCtaHint: 'Découvrir la pièce',
  },
  restaurant: {
    label: 'Restauration & Traiteur',
    offerType: 'both',
    defaultBackdrop: 'kitchen_food',
    primaryColor: '#2a120a',
    accentColor: '#f97316',
    defaultMood: 'street_energetic',
    subjectHint: 'plat chaud appétissant sur comptoir ardoise & bois, lumière bistrot chaleureuse',
    serviceCtaHint: 'Commander le menu',
  },
  boissons_cafe: {
    label: 'Café, Pâtisserie & Boissons',
    offerType: 'product',
    defaultBackdrop: 'cafe_bistro',
    primaryColor: '#29150b',
    accentColor: '#f59e0b',
    defaultMood: 'acoustic_warm',
    subjectHint: 'boisson fraîche ou pâtisserie artisanale sur comptoir café doré',
    serviceCtaHint: 'Déguster aujourd’hui',
  },
  agroalimentaire: {
    label: 'Agroalimentaire & Épicerie Bio',
    offerType: 'product',
    defaultBackdrop: 'nature_fresh',
    primaryColor: '#062013',
    accentColor: '#22c55e',
    defaultMood: 'acoustic_warm',
    subjectHint: 'produit alimentaire du terroir sur pierre naturelle et feuillage frais matinal',
    serviceCtaHint: 'Commander frais',
  },
  tech: {
    label: 'Tech, Smartphones & Gadgets',
    offerType: 'product',
    defaultBackdrop: 'neon_tech',
    primaryColor: '#081224',
    accentColor: '#06b6d4',
    defaultMood: 'electro_shop',
    subjectHint: 'appareil high-tech sur socle cyber néon avec liseré cyan et violet',
    serviceCtaHint: 'Voir les specs',
  },
  electromenager: {
    label: 'Électroménager & Maison',
    offerType: 'product',
    defaultBackdrop: 'studio_light',
    primaryColor: '#0f172a',
    accentColor: '#38bdf8',
    defaultMood: 'soft_corporate',
    subjectHint: 'équipement maison moderne dans studio blanc pur ultra lumineux',
    serviceCtaHint: 'Équiper ma maison',
  },
  ecommerce: {
    label: 'E-Commerce & Boutique Multi-Produits',
    offerType: 'product',
    defaultBackdrop: 'emerald_brand',
    primaryColor: '#06281f',
    accentColor: '#f59e0b',
    defaultMood: 'promo_flash',
    subjectHint: 'article phare sur comptoir boutique émeraude avec étiquette offre',
    serviceCtaHint: 'Acheter maintenant',
  },
  automobile: {
    label: 'Automobile, Moto & Accessoires',
    offerType: 'both',
    defaultBackdrop: 'showroom_auto',
    primaryColor: '#090d16',
    accentColor: '#ef4444',
    defaultMood: 'trap_urban',
    subjectHint: 'véhicule ou équipement auto dans showroom sombre à reflets métalliques',
    serviceCtaHint: 'Réserver un essai',
  },
  artisanat: {
    label: 'Artisanat, Déco & Cadeaux',
    offerType: 'product',
    defaultBackdrop: 'craft_table',
    primaryColor: '#241811',
    accentColor: '#d97706',
    defaultMood: 'acoustic_warm',
    subjectHint: 'création artisanale posée sur table en chêne massif sous soleil d’atelier',
    serviceCtaHint: 'Soutenir l’artisan',
  },
  enfants_jouets: {
    label: 'Enfants, Bébé & Jouets',
    offerType: 'product',
    defaultBackdrop: 'studio_light',
    primaryColor: '#1e293b',
    accentColor: '#f43f5e',
    defaultMood: 'afrobeats_upbeat',
    subjectHint: 'produit enfant sûr et coloré sur studio clair doux et rassurant',
    serviceCtaHint: 'Offrir ce coffret',
  },
  animalerie: {
    label: 'Animalerie & Soins Animaux',
    offerType: 'both',
    defaultBackdrop: 'nature_fresh',
    primaryColor: '#06331e',
    accentColor: '#10b981',
    defaultMood: 'acoustic_warm',
    subjectHint: 'accessoire ou nutrition animale dans un cadre naturel vert lumineux',
    serviceCtaHint: 'Prendre soin de lui',
  },
  agriculture: {
    label: 'Agriculture, Terroir & Intrants',
    offerType: 'both',
    defaultBackdrop: 'nature_fresh',
    primaryColor: '#082c15',
    accentColor: '#84cc16',
    defaultMood: 'acoustic_warm',
    subjectHint: 'récolte, semence ou matériel agricole en plein jour naturel',
    serviceCtaHint: 'Demander un devis',
  },
  services: {
    label: 'Services Pro, Agences & Conseil',
    offerType: 'service',
    defaultBackdrop: 'executive_office',
    primaryColor: '#041f18',
    accentColor: '#10b981',
    defaultMood: 'soft_corporate',
    subjectHint: 'présentation cabinet conseil & agence sur fond architectural émeraude et laiton',
    serviceCtaHint: 'Prendre rendez-vous',
  },
  immobilier: {
    label: 'Immobilier, Architecture & BTP',
    offerType: 'both',
    defaultBackdrop: 'modern_interior',
    primaryColor: '#1c1917',
    accentColor: '#d97706',
    defaultMood: 'luxury_minimal',
    subjectHint: 'architecture intérieure lumineuse avec arches travertin et lumière dorée',
    serviceCtaHint: 'Planifier une visite',
  },
  sante: {
    label: 'Santé, Pharmacie & Cliniques',
    offerType: 'both',
    defaultBackdrop: 'clinical_clean',
    primaryColor: '#082f49',
    accentColor: '#14b8a6',
    defaultMood: 'soft_corporate',
    subjectHint: 'soin médical ou pharmacie dans environnement clinique pur, net et apaisant',
    serviceCtaHint: 'Prendre consultation',
  },
  bien_etre_spa: {
    label: 'Bien-être, Spa & Coiffure',
    offerType: 'service',
    defaultBackdrop: 'nature_fresh',
    primaryColor: '#064e3b',
    accentColor: '#34d399',
    defaultMood: 'luxury_minimal',
    subjectHint: 'rituel spa et beauté naturelle au bord d’une pierre zen et feuillage doux',
    serviceCtaHint: 'Réserver ma séance',
  },
  fitness_sport: {
    label: 'Fitness, Coaching & Sport',
    offerType: 'both',
    defaultBackdrop: 'sport_arena',
    primaryColor: '#090d16',
    accentColor: '#84cc16',
    defaultMood: 'trap_urban',
    subjectHint: 'équipement sportif ou coaching dynamique avec éclairage stade contrasté',
    serviceCtaHint: 'Démarrer le programme',
  },
  education: {
    label: 'Formation, Écoles & Coaching',
    offerType: 'service',
    defaultBackdrop: 'academy_campus',
    primaryColor: '#1e1b4b',
    accentColor: '#6366f1',
    defaultMood: 'soft_corporate',
    subjectHint: 'offre académique et certification professionnelle lisible et inspirante',
    serviceCtaHint: 'S’inscrire maintenant',
  },
  finance_fintech: {
    label: 'Finance, Assurance & Fintech',
    offerType: 'service',
    defaultBackdrop: 'executive_office',
    primaryColor: '#022c22',
    accentColor: '#fbbf24',
    defaultMood: 'soft_corporate',
    subjectHint: 'service financier, épargne ou mobile money dans bureau exécutif prestige',
    serviceCtaHint: 'Ouvrir mon compte',
  },
  voyages_hotel: {
    label: 'Voyages, Hôtellerie & Tourisme',
    offerType: 'service',
    defaultBackdrop: 'sunset_warm',
    primaryColor: '#331209',
    accentColor: '#fb923c',
    defaultMood: 'afrobeats_upbeat',
    subjectHint: 'séjour hôtelier ou billet d’évasion sous arches méditerranéennes dorées',
    serviceCtaHint: 'Réserver mon séjour',
  },
  logistique: {
    label: 'Transport, Livraison & Logistique',
    offerType: 'service',
    defaultBackdrop: 'showroom_auto',
    primaryColor: '#0f172a',
    accentColor: '#f59e0b',
    defaultMood: 'promo_flash',
    subjectHint: 'service de livraison express et fret international fiable et rapide',
    serviceCtaHint: 'Expédier un colis',
  },
  saas_digital: {
    label: 'SaaS, Logiciels & Services IT',
    offerType: 'service',
    defaultBackdrop: 'neon_tech',
    primaryColor: '#050b18',
    accentColor: '#22d3ee',
    defaultMood: 'electro_shop',
    subjectHint: 'application ou plateforme cloud sur scène cyber technologique épurée',
    serviceCtaHint: 'Tester gratuitement',
  },
  evenementiel: {
    label: 'Événementiel, Spectacles & Loisirs',
    offerType: 'service',
    defaultBackdrop: 'event_stage',
    primaryColor: '#2e1065',
    accentColor: '#a855f7',
    defaultMood: 'trap_urban',
    subjectHint: 'affiche concert, gala ou conférence sous projecteurs scène VIP',
    serviceCtaHint: 'Prendre ma place',
  },
  energie_solaire: {
    label: 'Énergie, Solaire & Industrie',
    offerType: 'both',
    defaultBackdrop: 'emerald_brand',
    primaryColor: '#042f2e',
    accentColor: '#facc15',
    defaultMood: 'soft_corporate',
    subjectHint: 'kit solaire, autonomie énergétique et installation pro durable',
    serviceCtaHint: 'Demander une étude',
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
    label: 'Nouveauté & Lancement',
    motionPreset: 'parallax_float',
    transitionStyle: 'zoom_burst',
    badges: ['NOUVEL ARRIVAGE', 'ÉDITION 2026', 'EXCLUSIVITÉ', 'NOUVEAU SERVICE'],
    ctas: ['Découvrir maintenant', 'Voir les détails', 'Réserver dès aujourd’hui'],
  },
  avant_apres: {
    label: 'Avant / Après & Preuve',
    motionPreset: 'before_after_split',
    transitionStyle: 'wipe_slide',
    badges: ['RÉSULTAT VISIBLE', 'AVANT / APRÈS', 'TRANSFORMATION PRO', 'PREUVE RÉELLE'],
    ctas: ['Essayer la solution', 'Demander conseil', 'Prendre rendez-vous'],
  },
  catalogue: {
    label: 'Présentation Offres',
    motionPreset: 'slide_reveal',
    transitionStyle: 'smooth_fade',
    badges: ['COLLECTION COMPLÈTE', 'MULTI-CHOIX', 'CATALOGUE PRO', 'LIVRAISON RAPIDE'],
    ctas: ['Voir le catalogue', 'Choisir mon option', 'Écrire sur WhatsApp'],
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
    ctas: ['Préparer la Tabaski', 'Commander avant rupture', 'Voir les offres'],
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
    badges: ['PACK RENTRÉE', 'PRIX MALIN', 'PRÊT POUR LA REPRISE', 'OFFRE SPÉCIALE'],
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

  // 26 global product & service sectors * 10 events * 4 channel/layout variations = 1,040 official templates
  let seq = 1;
  for (const cat of categories) {
    const catMeta = TEMPLATE_CATEGORY_META[cat];
    for (const evt of events) {
      const evtMeta = TEMPLATE_EVENT_META[evt];
      for (let v = 0; v < 4; v++) {
        const ch = CHANNELS_ROTATION[(seq + v) % CHANNELS_ROTATION.length];
        const motion = v === 0 ? evtMeta.motionPreset : MOTION_ROTATION[(seq + v) % MOTION_ROTATION.length];
        const transition = v === 0 ? evtMeta.transitionStyle : TRANSITION_ROTATION[(seq + v) % TRANSITION_ROTATION.length];
        const badge = evtMeta.badges[(v + seq) % evtMeta.badges.length];
        const cta = v === 0 && catMeta.offerType === 'service'
          ? catMeta.serviceCtaHint
          : evtMeta.ctas[(v + seq) % evtMeta.ctas.length];
        const hueShift = (v * 20) % 80;
        const primary = v % 2 === 0 ? catMeta.primaryColor : shiftHexColor(catMeta.primaryColor, hueShift);
        const accent = v === 0 ? catMeta.accentColor : shiftHexColor(catMeta.accentColor, hueShift + 15);
        const id = `wa_tpl_${String(seq).padStart(4, '0')}`;
        const offerLabel = catMeta.offerType === 'service' ? 'Service' : catMeta.offerType === 'both' ? 'Produit & Service' : 'Produit';

        templates.push({
          id,
          title: `${evtMeta.label} · ${catMeta.label.split('&')[0].trim()} (${ch.ratio})`,
          category: cat,
          categoryLabel: catMeta.label,
          offerType: catMeta.offerType,
          backdropStyle: catMeta.defaultBackdrop,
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
          promptSkeleton: `Décor immersif (${offerLabel}) pour ${catMeta.label} (${evtMeta.label.toLowerCase()}) : ${catMeta.subjectHint}. Mise en scène lumineuse, lisibilité instantanée, badge "${badge}", CTA "${cta}".`,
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

export function mapCategoryFromVertical(vertical?: string): TemplateCategory {
  if (vertical && TEMPLATE_CATEGORY_META[vertical as TemplateCategory]) {
    return vertical as TemplateCategory;
  }
  switch (vertical) {
    case 'promo':
      return 'ecommerce';
    case 'general':
      return 'ecommerce';
    default:
      return 'ecommerce';
  }
}

function scrubPrivateDetailsForTemplate(rawText: string, category: TemplateCategory): string {
  let clean = String(rawText || '').trim();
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

export function mutateAndPublishCommunityTemplate(params: {
  sourceAssetId: string;
  vertical?: string;
  backdropStyle?: TemplateBackdropKey;
  eventType?: TemplateEventType;
  channelScope?: string;
  aspectRatio?: '9:16' | '4:5' | '1:1' | '16:9';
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

    const sourceMotion = params.motionPreset || evtMeta.motionPreset;
    const altMotions = MOTION_ROTATION.filter((m) => m !== sourceMotion);
    const mutatedMotion = altMotions[Math.floor(Math.random() * altMotions.length)] || 'parallax_float';

    const sourceTrans = params.transitionStyle || evtMeta.transitionStyle;
    const altTrans = TRANSITION_ROTATION.filter((t) => t !== sourceTrans);
    const mutatedTransition = altTrans[Math.floor(Math.random() * altTrans.length)] || 'zoom_burst';

    const hueJump = 48 + Math.floor(Math.random() * 64);
    const mutatedPrimary = shiftHexColor(params.primaryColor || catMeta.primaryColor, hueJump);
    const mutatedAccent = shiftHexColor(params.accentColor || catMeta.accentColor, hueJump + 24);

    const badge = evtMeta.badges[Math.floor(Math.random() * evtMeta.badges.length)];
    const cta = catMeta.offerType === 'service'
      ? catMeta.serviceCtaHint
      : evtMeta.ctas[Math.floor(Math.random() * evtMeta.ctas.length)];
    const ratio: '9:16' | '1:1' | '16:9' =
      params.aspectRatio === '1:1' || params.aspectRatio === '16:9' ? params.aspectRatio : '9:16';
    const channelScope = params.channelScope || (ratio === '16:9' ? 'youtube' : ratio === '1:1' ? 'instagram' : 'whatsapp_status');
    const backdropStyle = params.backdropStyle || catMeta.defaultBackdrop;

    const tplId = `wa_remix_${randomUUID().slice(0, 10)}`;
    const now = new Date().toISOString();
    const title = `Remix IA · ${evtMeta.label} ${catMeta.label.split('&')[0].trim()} (${mutatedMotion.replace(/_/g, ' ')})`;
    const promptSkeleton = scrubPrivateDetailsForTemplate(params.promptText || '', category);

    db.prepare(`
      INSERT INTO ai_studio_templates (
        id, title, category, offer_type, backdrop_style, event_type, channel_scope, aspect_ratio, motion_preset,
        transition_style, primary_color, accent_color, badge_text, cta_label,
        prompt_skeleton, recommended_mood, is_community_remix, parent_mutation_seed, remix_count, active, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, 0, 1, ?)
    `).run(
      tplId,
      title.slice(0, 96),
      category,
      catMeta.offerType,
      backdropStyle,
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

    const prunedRemixRows = db
      .prepare(`
        SELECT id FROM ai_studio_templates
        WHERE is_community_remix = 1
          AND id NOT IN (
            SELECT id FROM ai_studio_templates WHERE is_community_remix = 1 ORDER BY created_at DESC LIMIT 200
          )
      `)
      .all() as Array<{ id: string }>;
    if (prunedRemixRows.length > 0) {
      db.exec(`
        DELETE FROM ai_studio_templates
        WHERE is_community_remix = 1
          AND id NOT IN (
            SELECT id FROM ai_studio_templates WHERE is_community_remix = 1 ORDER BY created_at DESC LIMIT 200
          )
      `);
      for (const r of prunedRemixRows) {
        void deleteRemotePostgresRow('ai_studio_templates', r.id).catch(() => {});
      }
    }

    schedulePostgresTablesSync(['ai_studio_templates'], 400);

    return {
      id: tplId,
      title,
      category,
      categoryLabel: catMeta.label,
      offerType: catMeta.offerType,
      backdropStyle,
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

function parseMotionConfigJson(raw: unknown): StudioProMotionConfig | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw) as Partial<StudioProMotionConfig>;
    if (!parsed || typeof parsed !== 'object') return null;
    return {
      motionIn: parsed.motionIn || 'slide_up_smooth',
      motionLoop: parsed.motionLoop || 'float_gentle',
      atmosphere: parsed.atmosphere || 'specular_sweep',
      motionText: parsed.motionText || 'stagger_pro',
      motionOut: parsed.motionOut || 'hold_cta',
      cameraSpeed: typeof parsed.cameraSpeed === 'number' ? parsed.cameraSpeed : 1,
      turbulenceIntensity: typeof parsed.turbulenceIntensity === 'number' ? parsed.turbulenceIntensity : 25,
      recipeId: parsed.recipeId,
    };
  } catch {
    return null;
  }
}

function mapDbRowToTemplateRecord(row: Record<string, unknown>): StudioTemplateRecord {
  const cat = (TEMPLATE_CATEGORY_META[row.category as TemplateCategory] ? row.category : 'ecommerce') as TemplateCategory;
  const evt = (TEMPLATE_EVENT_META[row.event_type as TemplateEventType] ? row.event_type : 'promo_flash') as TemplateEventType;
  const catMeta = TEMPLATE_CATEGORY_META[cat];
  return {
    id: String(row.id),
    title: String(row.title),
    category: cat,
    categoryLabel: catMeta.label,
    offerType: (row.offer_type as TemplateOfferType) || catMeta.offerType,
    backdropStyle: String(row.backdrop_style || catMeta.defaultBackdrop),
    eventType: evt,
    eventLabel: TEMPLATE_EVENT_META[evt].label,
    channelScope: String(row.channel_scope || 'all'),
    aspectRatio: (row.aspect_ratio === '1:1' || row.aspect_ratio === '16:9' ? row.aspect_ratio : '9:16') as
      | '9:16'
      | '1:1'
      | '16:9',
    motionPreset: (row.motion_preset || 'ken_burns_zoom') as StudioMotionPreset,
    transitionStyle: (row.transition_style || 'smooth_fade') as StudioTransitionStyle,
    motionConfig: parseMotionConfigJson(row.motion_config_json),
    primaryColor: String(row.primary_color || '#10b981'),
    accentColor: String(row.accent_color || '#f59e0b'),
    badgeText: String(row.badge_text || 'OFFRE SPÉCIALE'),
    ctaLabel: String(row.cta_label || 'Commander'),
    promptSkeleton: String(row.prompt_skeleton || ''),
    recommendedMood: (row.recommended_mood || 'afrobeats_upbeat') as ExtendedStudioAudioMood,
    isCommunityRemix: Boolean(row.is_community_remix),
    isAdminCurated: Boolean(row.is_admin_curated),
    remixCount: Number(row.remix_count || 0),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export function createAdminStudioTemplate(params: {
  id?: string;
  title: string;
  category?: TemplateCategory;
  eventType?: TemplateEventType;
  backdropStyle: string;
  aspectRatio?: '9:16' | '1:1' | '16:9';
  motionPreset?: StudioMotionPreset;
  transitionStyle?: StudioTransitionStyle;
  motionConfig?: StudioProMotionConfig | null;
  primaryColor?: string;
  accentColor?: string;
  badgeText?: string;
  ctaLabel?: string;
  promptSkeleton?: string;
  recommendedMood?: ExtendedStudioAudioMood;
}): StudioTemplateRecord {
  const db = getDb();
  const tplId = params.id || `wa_curated_${randomUUID().slice(0, 10)}`;
  const category =
    params.category && TEMPLATE_CATEGORY_META[params.category] ? params.category : 'ecommerce';
  const catMeta = TEMPLATE_CATEGORY_META[category];
  const eventType =
    params.eventType && TEMPLATE_EVENT_META[params.eventType] ? params.eventType : 'nouveau_produit';
  const ratio: '9:16' | '1:1' | '16:9' =
    params.aspectRatio === '1:1' || params.aspectRatio === '16:9' ? params.aspectRatio : '9:16';
  const channelScope = ratio === '16:9' ? 'youtube' : ratio === '1:1' ? 'instagram' : 'whatsapp_status';
  const now = new Date().toISOString();

  const title = String(params.title || 'Template Officiel Studio').trim().slice(0, 80);
  const badgeText = String(params.badgeText || 'NOUVEAUTÉ STUDIO').trim().slice(0, 32);
  const ctaLabel = String(params.ctaLabel || catMeta.serviceCtaHint || 'Commander').trim().slice(0, 32);
  const primaryColor = /^#[0-9a-fA-F]{6}$/.test(String(params.primaryColor || ''))
    ? String(params.primaryColor)
    : catMeta.primaryColor;
  const accentColor = /^#[0-9a-fA-F]{6}$/.test(String(params.accentColor || ''))
    ? String(params.accentColor)
    : catMeta.accentColor;

  const motionConfigJson = params.motionConfig ? JSON.stringify(params.motionConfig) : null;

  db.prepare(`
    INSERT INTO ai_studio_templates (
      id, title, category, offer_type, backdrop_style, event_type, channel_scope, aspect_ratio, motion_preset,
      transition_style, motion_config_json, primary_color, accent_color, badge_text, cta_label,
      prompt_skeleton, recommended_mood, is_community_remix, is_admin_curated, parent_mutation_seed, remix_count, active, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 'admin_factory', 0, 1, ?)
  `).run(
    tplId,
    title,
    category,
    catMeta.offerType,
    String(params.backdropStyle || catMeta.defaultBackdrop).slice(0, 80),
    eventType,
    channelScope,
    ratio,
    params.motionPreset || 'parallax_float',
    params.transitionStyle || 'smooth_fade',
    motionConfigJson,
    primaryColor,
    accentColor,
    badgeText,
    ctaLabel,
    String(params.promptSkeleton || catMeta.subjectHint).slice(0, 260),
    params.recommendedMood || catMeta.defaultMood,
    now
  );

  schedulePostgresTablesSync(['ai_studio_templates'], 250);
  return getStudioTemplateById(tplId)!;
}

export function listAdminCustomTemplates(): StudioTemplateRecord[] {
  try {
    const db = getDb();
    const raw = db
      .prepare('SELECT * FROM ai_studio_templates WHERE active = 1 AND is_admin_curated = 1 ORDER BY created_at DESC LIMIT 120')
      .all() as Array<Record<string, unknown>>;
    return raw.map(mapDbRowToTemplateRecord);
  } catch {
    return [];
  }
}

export function deleteAdminStudioTemplate(templateId: string): boolean {
  try {
    const db = getDb();
    const res = db
      .prepare('DELETE FROM ai_studio_templates WHERE id = ? AND is_admin_curated = 1')
      .run(templateId);
    if (res.changes > 0) {
      void deleteRemotePostgresRow('ai_studio_templates', templateId).catch(() => {});
      schedulePostgresTablesSync(['ai_studio_templates'], 250);
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export function getStudioTemplatesSummary(): {
  officialCount: number;
  communityRemixCount: number;
  adminCuratedCount: number;
  totalCount: number;
  sectorCount: number;
} {
  const officialCount = getOfficialTemplatesCount();
  let communityRemixCount = 0;
  let adminCuratedCount = 0;
  try {
    const db = getDb();
    const row = db
      .prepare('SELECT COUNT(*) as cnt FROM ai_studio_templates WHERE active = 1 AND is_community_remix = 1')
      .get() as { cnt: number } | undefined;
    communityRemixCount = Number(row?.cnt || 0);
    const curatedRow = db
      .prepare('SELECT COUNT(*) as cnt FROM ai_studio_templates WHERE active = 1 AND is_admin_curated = 1')
      .get() as { cnt: number } | undefined;
    adminCuratedCount = Number(curatedRow?.cnt || 0);
  } catch {}
  return {
    officialCount,
    communityRemixCount,
    adminCuratedCount,
    totalCount: officialCount + communityRemixCount + adminCuratedCount,
    sectorCount: Object.keys(TEMPLATE_CATEGORY_META).length,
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
    return mapDbRowToTemplateRecord(row);
  } catch {
    return null;
  }
}

export function searchStudioTemplates(params: {
  category?: string;
  offerType?: string;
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
  adminCuratedTotal: number;
  page: number;
  totalPages: number;
  categories: Array<{ id: TemplateCategory; label: string; offerType: TemplateOfferType; defaultBackdrop: TemplateBackdropKey }>;
  events: Array<{ id: TemplateEventType; label: string }>;
} {
  const db = getDb();
  let adminCuratedRows: StudioTemplateRecord[] = [];
  let communityRows: StudioTemplateRecord[] = [];
  try {
    const rawCurated = db
      .prepare('SELECT * FROM ai_studio_templates WHERE active = 1 AND is_admin_curated = 1 ORDER BY created_at DESC LIMIT 120')
      .all() as Array<Record<string, unknown>>;
    adminCuratedRows = rawCurated.map(mapDbRowToTemplateRecord);

    const raw = db
      .prepare('SELECT * FROM ai_studio_templates WHERE active = 1 AND is_community_remix = 1 ORDER BY created_at DESC LIMIT 120')
      .all() as Array<Record<string, unknown>>;
    communityRows = raw.map(mapDbRowToTemplateRecord);
  } catch {}

  const official = buildOfficialTemplateCatalog();
  const pool = params.onlyCommunity
    ? communityRows
    : [...adminCuratedRows, ...communityRows, ...official];

  const catFilter = String(params.category || '').trim();
  const offerFilter = String(params.offerType || '').trim();
  const evtFilter = String(params.eventType || '').trim();
  const chFilter = String(params.channel || '').trim();
  const qLower = String(params.q || '').trim().toLowerCase();

  const filtered = pool.filter((tpl) => {
    if (catFilter && catFilter !== 'all' && tpl.category !== catFilter) return false;
    if (offerFilter && offerFilter !== 'all') {
      if (offerFilter === 'product' && tpl.offerType === 'service') return false;
      if (offerFilter === 'service' && tpl.offerType === 'product') return false;
    }
    if (evtFilter && evtFilter !== 'all' && tpl.eventType !== evtFilter) return false;
    if (chFilter && chFilter !== 'all' && tpl.channelScope !== 'all' && tpl.channelScope !== chFilter) return false;
    if (qLower) {
      const hay = `${tpl.title} ${tpl.categoryLabel} ${tpl.eventLabel} ${tpl.badgeText} ${tpl.promptSkeleton} ${tpl.motionPreset} ${tpl.backdropStyle}`.toLowerCase();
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
    adminCuratedTotal: adminCuratedRows.length,
    page,
    totalPages,
    categories: (Object.keys(TEMPLATE_CATEGORY_META) as TemplateCategory[]).map((id) => ({
      id,
      label: TEMPLATE_CATEGORY_META[id].label,
      offerType: TEMPLATE_CATEGORY_META[id].offerType,
      defaultBackdrop: TEMPLATE_CATEGORY_META[id].defaultBackdrop,
    })),
    events: (Object.keys(TEMPLATE_EVENT_META) as TemplateEventType[]).map((id) => ({
      id,
      label: TEMPLATE_EVENT_META[id].label,
    })),
  };
}
