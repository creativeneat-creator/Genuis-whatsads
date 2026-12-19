export type WebAdMediaType =
  | 'image'
  | 'video'
  | 'audio'
  | 'text_native'
  | 'rich_media'
  | 'interstitial_pop'
  | 'local_offer';

export type AdSensitivityLevel = 'standard' | 'sensitive' | 'adult_18_plus';
export type SiteAgeRating = 'general' | '16+' | '18+';
export type AudioAutoplayPolicy = 'muted_autoplay' | 'click_to_play' | 'sound_allowed';
export type FallbackBehavior = 'local_commerce' | 'house_ad' | 'collapse';
export type CategoryFilterMode = 'blocklist' | 'allowlist';

export interface TaxonomyOption {
  id: string;
  label: string;
  group?: 'standard' | 'sensitive';
  defaultBlocked?: boolean;
  description?: string;
}

export const SITE_CATEGORIES: TaxonomyOption[] = [
  { id: 'Média & Actualités', label: 'Média & Actualités' },
  { id: 'Tech, Logiciels & IA', label: 'Tech, Logiciels & IA' },
  { id: 'Divertissement & Culture', label: 'Divertissement, Musique & Culture' },
  { id: 'Business & Finance', label: 'Business, Économie & Finance' },
  { id: 'E-commerce & Bons Plans', label: 'E-commerce & Bons Plans' },
  { id: 'Mode, Beauté & Lifestyle', label: 'Mode, Beauté & Lifestyle' },
  { id: 'Sport & Fitness', label: 'Sport & Fitness' },
  { id: 'Éducation & Formation', label: 'Éducation & Formation' },
  { id: 'Jeux Vidéo & E-sport', label: 'Jeux Vidéo & E-sport' },
  { id: 'Spiritualité & Religion', label: 'Spiritualité, Bien-être & Religion' },
  { id: 'Santé & Bien-être', label: 'Santé & Médecine' },
  { id: 'Blog & Communauté', label: 'Blog Personnel & Communauté' },
  { id: 'Téléchargements & Utilitaires', label: 'Téléchargements & Outils Web' },
  { id: 'Contenu Adulte +18', label: 'Contenu Adulte +18' },
  { id: 'Autre', label: 'Autre / Généraliste' },
];

export const AD_MEDIA_TYPES: Array<{ id: WebAdMediaType; label: string; hint: string }> = [
  { id: 'image', label: 'Image / Bannière', hint: 'Visuels JPEG, PNG, WebP' },
  { id: 'video', label: 'Vidéo (Outstream / Pre-roll)', hint: 'Clips MP4 / WebM' },
  { id: 'audio', label: 'Audio / Spot sonore', hint: 'Annonces audio MP3 / Podcast' },
  { id: 'text_native', label: 'Texte / Natif', hint: 'Annonces intégrées sans image' },
  { id: 'rich_media', label: 'Rich Media / HTML5', hint: 'Carrousels & formats interactifs' },
  { id: 'interstitial_pop', label: 'Interstitiel / Pop-under', hint: 'Plein écran ou transition' },
  { id: 'local_offer', label: 'Offre Locale / Vitrine', hint: 'Commerces locaux & WhatsApp' },
];

export const AD_CONTENT_CATEGORIES: TaxonomyOption[] = [
  // Standard / Safe verticals
  { id: 'ecommerce', label: 'E-commerce & Shopping', group: 'standard' },
  { id: 'tech_saas', label: 'Tech, Apps & SaaS', group: 'standard' },
  { id: 'local_commerce', label: 'Commerce Local, Resto & Services', group: 'standard' },
  { id: 'education', label: 'Éducation & Formation', group: 'standard' },
  { id: 'entertainment', label: 'Divertissement, Musique & Cinéma', group: 'standard' },
  { id: 'fashion_beauty', label: 'Mode, Beauté & Cosmétiques', group: 'standard' },
  { id: 'real_estate_auto', label: 'Immobilier & Automobile', group: 'standard' },
  { id: 'b2b_services', label: 'Services Pro & B2B', group: 'standard' },
  { id: 'travel', label: 'Voyage & Tourisme', group: 'standard' },

  // Sensitive / Opt-in / Blockable verticals
  { id: 'gaming', label: 'Jeux Vidéo & E-sport', group: 'sensitive', defaultBlocked: false },
  { id: 'spirituality', label: 'Spiritualité, Ésotérisme & Religion', group: 'sensitive', defaultBlocked: false },
  { id: 'health_supplements', label: 'Santé, Bien-être & Compléments', group: 'sensitive', defaultBlocked: false },
  { id: 'finance_credit', label: 'Finance, Crédit & Assurance', group: 'sensitive', defaultBlocked: false },
  { id: 'downloads_software', label: 'Téléchargements & Logiciels', group: 'sensitive', defaultBlocked: false },
  { id: 'politics_news', label: 'Politique & Sujets sensibles', group: 'sensitive', defaultBlocked: false },
  { id: 'crypto_trading', label: 'Crypto, Forex & Trading', group: 'sensitive', defaultBlocked: true },
  { id: 'dating', label: 'Rencontres (Dating)', group: 'sensitive', defaultBlocked: true },
  { id: 'gambling', label: 'Jeux d’argent, Casino & Paris', group: 'sensitive', defaultBlocked: true },
  { id: 'alcohol_tobacco', label: 'Alcool, Tabac & Vapotage', group: 'sensitive', defaultBlocked: true },
  { id: 'adult_18', label: 'Contenu Adulte +18 / Porno', group: 'sensitive', defaultBlocked: true },
];

export const DEFAULT_ALLOWED_MEDIA_TYPES: WebAdMediaType[] = [
  'image',
  'text_native',
  'video',
  'local_offer',
  'rich_media',
];

export const DEFAULT_BLOCKED_AD_CATEGORIES: string[] = AD_CONTENT_CATEGORIES
  .filter((c) => c.defaultBlocked)
  .map((c) => c.id);

export const SENSITIVE_KEYWORD_PATTERNS: Array<{ category: string; sensitivity: AdSensitivityLevel; regex: RegExp }> = [
  {
    category: 'adult_18',
    sensitivity: 'adult_18_plus',
    regex: /\b(porn|porno|xxx|nsfw|sex|erotic|escort|onlyfans|adulte\s*18|18\+|webcam\s*sexy|hentai)\b/i,
  },
  {
    category: 'gambling',
    sensitivity: 'sensitive',
    regex: /\b(casino|paris\s*sportif|betting|1xbet|betclic|poker|roulette|jackpot|loterie|slot)\b/i,
  },
  {
    category: 'crypto_trading',
    sensitivity: 'sensitive',
    regex: /\b(crypto|bitcoin|usdt|forex|trading\s*signal|binance|leverage|airdrop\s*token)\b/i,
  },
  {
    category: 'dating',
    sensitivity: 'sensitive',
    regex: /\b(rencontre|dating|tinder|celibataire|trouver\s*l'amour)\b/i,
  },
  {
    category: 'alcohol_tobacco',
    sensitivity: 'sensitive',
    regex: /\b(vodka|whisky|biere|cigarette|tabac|vapotage|chicha|cbd)\b/i,
  },
];

export const IAB_PLACEMENT_PRESETS: Array<{
  id: string;
  label: string;
  width: number;
  height: number;
  recommendedFormat: 'banner' | 'native' | 'in_feed' | 'local_offer' | 'video' | 'interstitial';
  isResponsive?: boolean;
}> = [
  { id: '728x90', label: '728×90 — Leaderboard Desktop', width: 728, height: 90, recommendedFormat: 'banner' },
  { id: '300x250', label: '300×250 — Pavé Medium Rectangle', width: 300, height: 250, recommendedFormat: 'banner' },
  { id: '336x280', label: '336×280 — Grand Rectangle', width: 336, height: 280, recommendedFormat: 'banner' },
  { id: '160x600', label: '160×600 — Skyscraper Barre latérale', width: 160, height: 600, recommendedFormat: 'banner' },
  { id: '320x50', label: '320×50 — Bannière Mobile Standard', width: 320, height: 50, recommendedFormat: 'banner' },
  { id: '320x100', label: '320×100 — Grande Bannière Mobile', width: 320, height: 100, recommendedFormat: 'banner' },
  { id: '360x220', label: '360×220 — Carte Native / In-Feed', width: 360, height: 220, recommendedFormat: 'native' },
  { id: '640x360', label: '640×360 — Lecteur Vidéo 16:9', width: 640, height: 360, recommendedFormat: 'video' },
  { id: '400x520', label: '400×520 — Interstitiel', width: 400, height: 520, recommendedFormat: 'interstitial' },
  { id: 'responsive', label: 'Fluide / Responsive 100%', width: 728, height: 90, recommendedFormat: 'native', isResponsive: true },
];

export const SITE_LANGUAGES = [
  { id: 'fr', label: 'Français' },
  { id: 'en', label: 'English' },
  { id: 'es', label: 'Español' },
  { id: 'pt', label: 'Português' },
  { id: 'ar', label: 'العربية' },
  { id: 'yo', label: 'Yorùbá' },
  { id: 'wo', label: 'Wolof' },
];

export const MONTHLY_VISITOR_TIERS = [
  { id: '<1k', label: 'Moins de 1 000 visites / mois' },
  { id: '1k_10k', label: '1 000 – 10 000 visites / mois' },
  { id: '10k_100k', label: '10 000 – 100 000 visites / mois' },
  { id: '100k_1m', label: '100 000 – 1M visites / mois' },
  { id: '1m+', label: 'Plus de 1M visites / mois' },
];

export const TARGET_OS_OPTIONS = [
  { id: 'ALL', label: 'Tous OS' },
  { id: 'android', label: 'Android' },
  { id: 'ios', label: 'iOS (iPhone/iPad)' },
  { id: 'windows', label: 'Windows' },
  { id: 'macos', label: 'macOS' },
  { id: 'linux', label: 'Linux' },
];

export function getAdCategoryLabel(id: string): string {
  return AD_CONTENT_CATEGORIES.find((c) => c.id === id)?.label || id;
}

export function getMediaTypeLabel(id: string): string {
  return AD_MEDIA_TYPES.find((m) => m.id === id)?.label || id;
}
