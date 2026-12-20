import { formatSmartMoney } from './formatters.ts';
import type { ResolvedPublicPricingSnapshot } from './siteConfig.ts';

export type AppLanguage = string;

export interface LanguageOption {
  code: AppLanguage;
  nativeName: string;
  short: string;
  dir: 'ltr' | 'rtl';
  locale: string;
}

export const SUPPORTED_LANGUAGES: LanguageOption[] = [
  { code: 'fr', nativeName: 'Français', short: 'FR', dir: 'ltr', locale: 'fr-FR' },
  { code: 'en', nativeName: 'English', short: 'EN', dir: 'ltr', locale: 'en-US' },
  { code: 'zh-CN', nativeName: '简体中文', short: '中文', dir: 'ltr', locale: 'zh-CN' },
  { code: 'zh-TW', nativeName: '繁體中文', short: '繁中', dir: 'ltr', locale: 'zh-TW' },
  { code: 'es', nativeName: 'Español', short: 'ES', dir: 'ltr', locale: 'es-ES' },
  { code: 'pt', nativeName: 'Português', short: 'PT', dir: 'ltr', locale: 'pt-PT' },
  { code: 'ar', nativeName: 'العربية', short: 'AR', dir: 'rtl', locale: 'ar-SA' },
  { code: 'de', nativeName: 'Deutsch', short: 'DE', dir: 'ltr', locale: 'de-DE' },
  { code: 'ja', nativeName: '日本語', short: 'JA', dir: 'ltr', locale: 'ja-JP' },
  { code: 'ko', nativeName: '한국어', short: 'KO', dir: 'ltr', locale: 'ko-KR' },
  { code: 'hi', nativeName: 'हिन्दी', short: 'HI', dir: 'ltr', locale: 'hi-IN' },
  { code: 'ru', nativeName: 'Русский', short: 'RU', dir: 'ltr', locale: 'ru-RU' },
  { code: 'it', nativeName: 'Italiano', short: 'IT', dir: 'ltr', locale: 'it-IT' },
  { code: 'nl', nativeName: 'Nederlands', short: 'NL', dir: 'ltr', locale: 'nl-NL' },
  { code: 'tr', nativeName: 'Türkçe', short: 'TR', dir: 'ltr', locale: 'tr-TR' },
  { code: 'vi', nativeName: 'Tiếng Việt', short: 'VI', dir: 'ltr', locale: 'vi-VN' },
  { code: 'id', nativeName: 'Bahasa Indonesia', short: 'ID', dir: 'ltr', locale: 'id-ID' },
  { code: 'ms', nativeName: 'Bahasa Melayu', short: 'MS', dir: 'ltr', locale: 'ms-MY' },
  { code: 'th', nativeName: 'ไทย', short: 'TH', dir: 'ltr', locale: 'th-TH' },
  { code: 'pl', nativeName: 'Polski', short: 'PL', dir: 'ltr', locale: 'pl-PL' },
  { code: 'uk', nativeName: 'Українська', short: 'UK', dir: 'ltr', locale: 'uk-UA' },
  { code: 'ro', nativeName: 'Română', short: 'RO', dir: 'ltr', locale: 'ro-RO' },
  { code: 'bn', nativeName: 'বাংলা', short: 'BN', dir: 'ltr', locale: 'bn-BD' },
  { code: 'ur', nativeName: 'اردو', short: 'UR', dir: 'rtl', locale: 'ur-PK' },
  { code: 'fa', nativeName: 'فارسی', short: 'FA', dir: 'rtl', locale: 'fa-IR' },
  { code: 'he', nativeName: 'עברית', short: 'HE', dir: 'rtl', locale: 'he-IL' },
  { code: 'sw', nativeName: 'Kiswahili', short: 'SW', dir: 'ltr', locale: 'sw-KE' },
  { code: 'am', nativeName: 'አማርኛ', short: 'AM', dir: 'ltr', locale: 'am-ET' },
  { code: 'el', nativeName: 'Ελληνικά', short: 'EL', dir: 'ltr', locale: 'el-GR' },
  { code: 'sv', nativeName: 'Svenska', short: 'SV', dir: 'ltr', locale: 'sv-SE' },
  { code: 'no', nativeName: 'Norsk', short: 'NO', dir: 'ltr', locale: 'nb-NO' },
  { code: 'da', nativeName: 'Dansk', short: 'DA', dir: 'ltr', locale: 'da-DK' },
  { code: 'fi', nativeName: 'Suomi', short: 'FI', dir: 'ltr', locale: 'fi-FI' },
  { code: 'cs', nativeName: 'Čeština', short: 'CS', dir: 'ltr', locale: 'cs-CZ' },
  { code: 'hu', nativeName: 'Magyar', short: 'HU', dir: 'ltr', locale: 'hu-HU' },
  { code: 'sr', nativeName: 'Српски', short: 'SR', dir: 'ltr', locale: 'sr-RS' },
];

export const RTL_LANGUAGES = new Set(['ar', 'he', 'fa', 'ur']);

export const COUNTRY_TO_DEFAULT_LANG: Record<string, string> = {
  FR: 'fr', BJ: 'fr', CI: 'fr', SN: 'fr', TG: 'fr', BF: 'fr', ML: 'fr', NE: 'fr',
  GN: 'fr', CM: 'fr', GA: 'fr', CG: 'fr', CD: 'fr', TD: 'fr', CF: 'fr', BI: 'fr',
  MG: 'fr', KM: 'fr', DJ: 'fr', MC: 'fr', LU: 'fr', HT: 'fr', BE: 'fr', CH: 'fr',
  CN: 'zh-CN', TW: 'zh-TW', HK: 'zh-TW', MO: 'zh-TW',
  JP: 'ja', KR: 'ko', KP: 'ko',
  IN: 'hi', BD: 'bn', PK: 'ur', NP: 'hi',
  VN: 'vi', ID: 'id', MY: 'ms', BN: 'ms', TH: 'th',
  IR: 'fa', AF: 'fa', IL: 'he', TR: 'tr', AZ: 'tr',
  SA: 'ar', AE: 'ar', EG: 'ar', MA: 'ar', DZ: 'ar', TN: 'ar', QA: 'ar', KW: 'ar',
  OM: 'ar', BH: 'ar', JO: 'ar', LB: 'ar', IQ: 'ar', SY: 'ar', YE: 'ar', LY: 'ar',
  DE: 'de', AT: 'de', LI: 'de',
  ES: 'es', MX: 'es', AR: 'es', CO: 'es', CL: 'es', PE: 'es', VE: 'es', EC: 'es',
  PT: 'pt', BR: 'pt', AO: 'pt', MZ: 'pt', CV: 'pt', GW: 'pt', ST: 'pt',
  IT: 'it', NL: 'nl', PL: 'pl', RO: 'ro', MD: 'ro',
  RU: 'ru', BY: 'ru', KZ: 'ru', UA: 'uk', RS: 'sr', GR: 'el', CY: 'el',
  SE: 'sv', NO: 'no', DK: 'da', FI: 'fi', CZ: 'cs', HU: 'hu',
  KE: 'sw', TZ: 'sw', ET: 'am',
  NG: 'en', GH: 'en', ZA: 'en', UG: 'en', RW: 'en', US: 'en', GB: 'en', CA: 'en', AU: 'en',
};

export function normalizeAppLanguageCode(raw?: string | null): AppLanguage {
  const clean = String(raw || '').trim();
  if (!clean) return 'fr';
  const lower = clean.toLowerCase().replace('_', '-');
  if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh-hans' || lower === 'zh-sg') return 'zh-CN';
  if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo' || lower === 'zh-hant') return 'zh-TW';
  if (lower === 'iw') return 'he';
  const base = lower.split('-')[0];
  const matched = SUPPORTED_LANGUAGES.find((l) => l.code.toLowerCase() === lower || l.code.toLowerCase() === base);
  return matched ? matched.code : base || 'fr';
}

export function detectBrowserLanguage(): AppLanguage {
  if (typeof navigator === 'undefined') return 'fr';
  const candidates = navigator.languages && navigator.languages.length > 0 ? navigator.languages : [navigator.language];
  const exactMap = new Map<string, AppLanguage>(
    SUPPORTED_LANGUAGES.map((l) => [l.code.toLowerCase(), l.code])
  );
  for (const raw of candidates) {
    if (!raw) continue;
    const norm = raw.trim().toLowerCase().replace('_', '-');
    if (norm === 'zh' || norm.startsWith('zh-cn') || norm.startsWith('zh-hans') || norm.startsWith('zh-sg')) {
      return 'zh-CN';
    }
    if (norm.startsWith('zh-tw') || norm.startsWith('zh-hk') || norm.startsWith('zh-hant')) {
      return 'zh-TW';
    }
    if (exactMap.has(norm)) {
      return exactMap.get(norm)!;
    }
    const base = norm.split('-')[0];
    if (exactMap.has(base)) {
      return exactMap.get(base)!;
    }
  }
  return 'fr';
}

export function detectLanguageFromCountryAndBrowser(countryCode?: string | null): AppLanguage {
  const code = String(countryCode || '').trim().toUpperCase();
  if (code && COUNTRY_TO_DEFAULT_LANG[code]) {
    return COUNTRY_TO_DEFAULT_LANG[code];
  }
  return detectBrowserLanguage();
}

export function getLanguageMeta(lang: AppLanguage): LanguageOption {
  const norm = normalizeAppLanguageCode(lang);
  const found = SUPPORTED_LANGUAGES.find((l) => l.code === norm);
  if (found) return found;
  const dir = RTL_LANGUAGES.has(norm.toLowerCase()) ? 'rtl' : 'ltr';
  return {
    code: norm,
    nativeName: norm.toUpperCase(),
    short: norm.slice(0, 2).toUpperCase(),
    dir,
    locale: norm,
  };
}

export interface PublicCopyShape {
  nav: {
    solutions: string;
    simulators: string;
    marketplace: string;
    apps: string;
    about: string;
    openSpace: string;
  };
  hero: {
    eyebrow: string;
    title: string;
    subtitle: string;
    ctaPrimary: string;
    ctaSecondary: string;
    imageAlt: string;
    captionTitle: string;
    captionText: string;
  };
  metrics: {
    countries: string;
    publishers: string;
    campaigns: string;
    events: string;
  };
  solutions: {
    title: string;
    subtitle: string;
    cards: Array<{
      tag: string;
      title: string;
      text: string;
      cta: string;
      alt: string;
    }>;
  };
  comparison: {
    title: string;
    colRef: string;
    colLimit: string;
    colWhatsAds: string;
    rows: Array<{ ref: string; limit: string; advantage: string }>;
  };
  simulator: {
    title: string;
    subtitle: string;
    tabAdvertiser: string;
    tabPublisher: string;
    budgetLabel: string;
    cpcLabel: string;
    salePriceLabel: string;
    marginConvLabel: string;
    estClicks: string;
    estSales: string;
    estRoas: string;
    breakEven: string;
    salesUnit: string;
    audienceLabel: string;
    campaignsMonthLabel: string;
    unitRateLabel: string;
    grossEst: string;
    commissionEst: string;
    netEst: string;
    validationDelay: string;
    daysUnit: string;
  };
  marketplace: {
    title: string;
    subtitle: string;
    cta: string;
    emptyTitle: string;
    emptyBody: string;
    emptyCta: string;
    scoreLabel: string;
    audienceLabel: string;
    fromRate: string;
    perClick: string;
  };
  apps: {
    title: string;
    subtitle: string;
    androidDirectTitle: string;
    androidDirectDesc: string;
    googlePlayTitle: string;
    googlePlayDesc: string;
    appStoreTitle: string;
    appStoreDesc: string;
    trustTitle: string;
    trustPoints: string[];
    accessWeb: string;
  };
  footer: {
    summary: string;
    groupCredit: string;
    about: string;
    privacyPolicy: string;
    termsOfUse: string;
    login: string;
    register: string;
  };
}

const FR_PUBLIC: PublicCopyShape = {
  nav: {
    solutions: 'Solutions',
    simulators: 'Simulateur',
    marketplace: 'Éditeurs',
    apps: 'Applications',
    about: 'À propos',
    openSpace: 'Ouvrir mon espace',
  },
  hero: {
    eyebrow: 'Réseau Publicitaire International · Multi-devises · Séquestre Garanti #ESC',
    title: 'Transformez chaque conversation et chaque vitrine locale en ventes vérifiées.',
    subtitle:
      'Lancez vos campagnes dès 2,5 FCFA/vue auprès de créateurs et médias certifiés sur WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram et Web. Matching méritocratique sans enchères opaques, budget bloqué sous séquestre et paiements éditeurs ≥ 1 FCFA/vue sous 24h max.',
    ctaPrimary: 'Lancer une campagne Express',
    ctaSecondary: 'Monétiser mon audience',
    imageAlt: 'Équipe internationale multiculturelle pilotant des campagnes WhatsAds',
    captionTitle: 'Présence Afrique, Europe & Amérique du Nord',
    captionText: 'De Cotonou, Abidjan et Dakar jusqu’à Paris et Montréal, pilotez vos campagnes dans la devise de votre marché.',
  },
  metrics: {
    countries: 'Pays & devises pris en charge',
    publishers: 'Éditeurs & créateurs inscrits',
    campaigns: 'Campagnes actives en cours',
    events: 'Interactions & ventes validées',
  },
  solutions: {
    title: 'Des outils pensés pour la croissance concrète de chaque acteur',
    subtitle:
      'Du petit commerçant de quartier aux grandes marques internationales, créateurs et agences collaborent avec tarifs transparents (dès 2,5 FCFA/vue), séquestre garanti et règlements sous 24h max.',
    cards: [
      {
        tag: '01 · Commerces & Marques',
        title: 'Campagne Express en 3 minutes (dès 2,5 FCFA/vue)',
        text: 'Créez votre offre avec Reçu de Séquestre #ESC vérifiable, affiche QR en boutique et choisissez entre CPV, CPC, CPM, CPL, CPA, Forfait ou CPD (Par Jour).',
        cta: 'Créer un compte annonceur',
        alt: 'Bonne dame béninoise propriétaire de sa boutique de friperie chic à Cotonou avec des portants de vêtements et étagères',
      },
      {
        tag: '02 · Créateurs & Médias',
        title: '≥ 1 FCFA/vue net · Pioneer 100 dès 500 FCFA',
        text: 'Les 100 premiers éditeurs débloquent leur 1er retrait test dès 500 FCFA (puis 2 500 FCFA), avec suivi en temps réel et garantie de versement sous 24h.',
        cta: 'Rejoindre en tant qu’éditeur',
        alt: 'Créatrice de contenu blanche gérant ses campagnes et revenus depuis son studio',
      },
      {
        tag: '03 · Points de Vente Internationaux',
        title: 'Matching méritocratique · Zéro enchères RTB',
        text: 'La diffusion privilégie la pertinence géo/intérêts et l’Indice de Confiance (zéro guerre d’enchères inflationniste) pour protéger le ROI des PME.',
        cta: 'Découvrir les campagnes locales',
        alt: 'Commerçante noire accueillant une cliente qui scanne un QR code promotionnel au comptoir',
      },
      {
        tag: '04 · Influence & Diaspora',
        title: 'Garantie SLA 24h · 0 % frais si faute directe WhatsAds',
        text: 'Fast-Track automatique ou 3 vagues quotidiennes (10h, 15h, 20h) sur Mobile Money pour campagnes terminées et validées : si un retard au-delà de 24h ouvrées est imputable à la faute directe de WhatsAds, les frais sont annulés à 0 % (hors causes externes, pannes opérateur ou audit pour suspicion de fraude).',
        cta: 'Monétiser mon canal',
        alt: 'Influenceuse blanche en studio vérifiant un retrait et ses campagnes sur smartphone',
      },
    ],
  },
  comparison: {
    title: 'Pourquoi les annonceurs et créateurs choisissent WhatsAds',
    colRef: 'Approche classique',
    colLimit: 'Ce qui freine vos résultats',
    colWhatsAds: 'L’avantage WhatsAds',
    rows: [
      {
        ref: 'Séquestre #ESC',
        limit: 'Dépôts opaques ou créateurs impayés une fois la publication effectuée',
        advantage: 'Reçu de Séquestre Transparent (#ESC-…) vérifiable avant publication : l’argent est déjà bloqué pour l’éditeur',
      },
      {
        ref: 'Tarifs & Partage',
        limit: 'Enchères RTB imprévisibles ou marges cachées dépassant 50–70 %',
        advantage: 'Plancher clair dès 2,5 FCFA/vue pour les annonceurs et rémunération nette garantie (≥ 1 FCFA/vue net éditeur en CPV/CPM, et gains compétitifs en CPC, CPL, CPA, Forfait et CPD)',
      },
      {
        ref: 'Retraits Éditeur',
        limit: 'Seuils élevés (10 000+ FCFA) et attente floue de 7 à 30 jours',
        advantage: 'Pioneer 100 dès 500 FCFA (puis 2 500 FCFA) pour campagnes terminées et validées · Fast-Track + 3 vagues/jour & Garantie SLA 24h (0 % frais si le retard est la faute de WhatsAds)',
      },
      {
        ref: 'Modèles & Preuves',
        limit: 'Vues difficiles à vérifier et risque de payer des captures recyclées',
        advantage: '7 modèles complets (CPV P3, CPC, CPM, CPL, CPA, Forfait, CPD / Jour) et zéro frais sur trafic invalide',
      },
      {
        ref: 'Diffusion & Choix',
        limit: 'Algorithmes favorisant uniquement les gros budgets aux enchères',
        advantage: 'Matching méritocratique par pertinence géo/intérêts et Indice de Confiance sur 8 canaux (WhatsApp, TikTok, YouTube, Telegram, FB/IG, Web)',
      },
      {
        ref: 'Grand Livre & Litiges',
        limit: 'Suivi commercial dispersé et blocage complet du compte au moindre doute',
        advantage: 'Grand Livre à double entrée auditable, gel strictement ciblé par dossier et droit de recours en 1 clic',
      },
      {
        ref: 'Répertoires privés',
        limit: 'Outils intrusifs exigeant l’export ou la lecture de vos contacts personnels',
        advantage: 'Zéro export de contacts : calibrage anonyme par préfixe pays et confidentialité totale',
      },
      {
        ref: 'Couverture Mondiale',
        limit: 'Régies locales limitées à 1 ou 2 pays ou devises rigides',
        advantage: '195+ pays et indicatifs internationaux pris en charge avec normalisation E.164 universelle et conversion multi-devises',
      },
      {
        ref: 'Sécurité des Retraits',
        limit: 'Procédures lentes, incertaines ou complexes pour toucher ses fonds',
        advantage: 'Transactions protégées : retraits sécurisés et validation immédiate de vos fonds en toute sérénité',
      },
      {
        ref: 'Comptes Authentiques',
        limit: 'Faux profils et faux comptes qui faussent les statistiques d’audience',
        advantage: 'Audience 100 % réelle : vérification des utilisateurs pour garantir des profils authentiques et de vraies personnes',
      },
      {
        ref: 'Sites Web & Brand Safety',
        limit: 'Bannières lourdes qui cassent la page et aucune maîtrise éditeur sur les thèmes (+18, jeux, audio/vidéo)',
        advantage: 'Tag ultra-léger < 4 Ko (Zero-CLS), rémunération évolutive selon votre palier qualité (Standard → Certifié → Premium), filtres stricts par verticale/média et Direct Deal Express',
      },
      {
        ref: 'App SDK & Smart Links',
        limit: 'Liens dispersés sans QR dynamique, fiches locales ou attribution mobile',
        advantage: 'SDK Mobile & Événements temps réel + Smart Links, QR Codes, Landings & Vitrines Locales géolocalisées sur carte',
      },
      {
        ref: 'Agences & Marques',
        limit: 'Comptes éparpillés et envoi manuel de captures pour justifier chaque client',
        advantage: 'Portail Agence marque blanche avec liens de suivi P1–P4, plafonds clients et facturation mensuelle groupée',
      },
    ],
  },
  simulator: {
    title: 'Simulateur de Rentabilité & Revenus',
    subtitle: 'Estimez instantanément l’impact potentiel de votre budget publicitaire ou de votre audience.',
    tabAdvertiser: 'Annonceur (Rentabilité)',
    tabPublisher: 'Éditeur (Gains estimés)',
    budgetLabel: 'Budget campagne (XOF)',
    cpcLabel: 'Coût par clic cible (XOF)',
    salePriceLabel: 'Prix de vente produit (XOF)',
    marginConvLabel: 'Marge (%) / Taux de vente (%)',
    estClicks: 'Clics estimés',
    estSales: 'Ventes estimées',
    estRoas: 'Retour estimé',
    breakEven: 'Seuil d’équilibre',
    salesUnit: 'ventes',
    audienceLabel: 'Audience moyenne',
    campaignsMonthLabel: 'Campagnes / mois',
    unitRateLabel: 'Rémunération / unité (XOF)',
    grossEst: 'Montant brut estimé',
    commissionEst: 'Frais réseau inclus & part plateforme',
    netEst: 'Revenu net estimé',
    validationDelay: 'Garantie versement SLA',
    daysUnit: 'h max',
  },
  marketplace: {
    title: 'Éditeurs & Créateurs Disponibles',
    subtitle: 'Découvrez les canaux prêts à relayer vos campagnes dans le respect total de la confidentialité.',
    cta: 'Inscrire mon canal',
    emptyTitle: 'Soyez parmi les premiers éditeurs de votre zone.',
    emptyBody: 'Inscrivez votre chaîne WhatsApp, Telegram ou média social pour apparaître auprès des marques locales et internationales.',
    emptyCta: 'Devenir éditeur partenaire',
    scoreLabel: 'Indice',
    audienceLabel: 'Audience',
    fromRate: 'À partir de',
    perClick: '/ clic',
  },
  apps: {
    title: 'Emportez WhatsAds partout avec vous',
    subtitle:
      'Un écosystème fluide pensé pour chaque métier : espace Annonceur, espace Éditeur, portail Agence et pilotage global.',
    androidDirectTitle: 'Android — Téléchargement direct',
    androidDirectDesc: 'Installation rapide et vérifiée pour gérer vos campagnes en mobilité.',
    googlePlayTitle: 'Google Play Store',
    googlePlayDesc: 'Application officielle pour suivre vos annonces et vos gains en temps réel.',
    appStoreTitle: 'App Store (iOS)',
    appStoreDesc: 'Expérience native optimisée et fluide sur iPhone et iPad.',
    trustTitle: 'Engagements de confiance & garanties',
    trustPoints: [
      'Reçu de Séquestre #ESC vérifiable avant chaque publication : fonds déjà bloqués',
      'Retraits Mobile Money sous 24h max (Fast-Track + 3 vagues) pour campagnes terminées & validées : 0 % frais si le retard est la faute de WhatsAds (hors causes externes et audit fraude)',
      'Pioneer 100 dès 500 FCFA puis 2 500 FCFA, sans aucun export de contacts',
    ],
    accessWeb: 'Accéder à la plateforme web',
  },
  footer: {
    summary:
      'Ouverte à tous — du petit commerçant aux grandes marques et agences — WhatsAds connecte vos offres à des audiences engagées via des créateurs, particuliers et canaux de confiance.',
    groupCredit: 'Une plateforme du groupe Genuis Box',
    about: 'À propos',
    privacyPolicy: 'Politique de confidentialité',
    termsOfUse: 'Politique d’utilisation & Conditions',
    login: 'Connexion Espace Pro',
    register: 'Créer un compte',
  },
};

const EN_PUBLIC: PublicCopyShape = {
  nav: {
    solutions: 'Solutions',
    simulators: 'Simulator',
    marketplace: 'Publishers',
    apps: 'Apps',
    about: 'About',
    openSpace: 'Open Workspace',
  },
  hero: {
    eyebrow: 'Global Advertising Network · Multi-Currency · Escrow #ESC Guaranteed',
    title: 'Turn every social conversation and local storefront into measurable sales.',
    subtitle:
      'Launch campaigns from 2.5 XOF/view with verified creators across WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram, and Web. Meritocratic matching with zero opaque auctions, escrow-locked budgets, and ≥ 1 XOF/view net creator payouts within 24h max.',
    ctaPrimary: 'Launch an Express Campaign',
    ctaSecondary: 'Monetize My Audience',
    imageAlt: 'Multicultural international team collaborating on WhatsAds campaigns',
    captionTitle: 'Active across Africa, Europe & North America',
    captionText: 'From Cotonou, Abidjan, and Dakar to Paris and Montreal, run campaigns in your local market currency.',
  },
  metrics: {
    countries: 'Supported countries & currencies',
    publishers: 'Registered publishers & creators',
    campaigns: 'Live active campaigns',
    events: 'Verified clicks & sales',
  },
  solutions: {
    title: 'Built for real growth across every market',
    subtitle:
      'From neighborhood shops to global brands, creators and agencies collaborate with transparent rates (from 2.5 XOF/view), escrow protection, and 24h max payouts.',
    cards: [
      {
        tag: '01 · Local Shops & Brands',
        title: '3-Minute Express Campaigns (from 2.5 XOF/view)',
        text: 'Create an offer with a verifiable #ESC Escrow Receipt, in-store QR standee, and CPV, CPC, CPM, CPL, CPA, Flat, or CPD (Daily) billing.',
        cta: 'Create an advertiser account',
        alt: 'African boutique owner showcasing a promotion on her smartphone',
      },
      {
        tag: '02 · Creators & Media',
        title: '≥ 1 XOF/view net · Pioneer 100 from 500 XOF',
        text: 'The first 100 publishers unlock a 500 XOF test payout (then 2,500 XOF), with live tracking and guaranteed 24h SLA payouts.',
        cta: 'Join as a publisher',
        alt: 'European digital creator managing brand offers on a smartphone',
      },
      {
        tag: '03 · International Retail',
        title: 'Meritocratic Matching · Zero RTB Auctions',
        text: 'Delivery prioritizes geo/interest relevance and Trust Score instead of inflated auction wars, keeping ROI predictable for local businesses.',
        cta: 'Explore local campaigns',
        alt: 'European store owner engaging customers with an in-store QR display',
      },
      {
        tag: '04 · Influence & Diaspora',
        title: '24h SLA Guarantee · 0% Fee on Internal Delay',
        text: 'Automated Fast-Track or 3 daily Mobile Money waves (10:00, 15:00, 20:00): if processing exceeds 24 business hours due to an internal WhatsAds delay, the withdrawal fee is waived (external operator/bank outages excluded).',
        cta: 'Monetize my channel',
        alt: 'African digital creator preparing a sponsored campaign at a bright desk',
      },
    ],
  },
  comparison: {
    title: 'Why brands and creators switch to WhatsAds',
    colRef: 'Traditional Option',
    colLimit: 'Common Limitation',
    colWhatsAds: 'The WhatsAds Difference',
    rows: [
      {
        ref: 'Escrow #ESC',
        limit: 'Opaque deposits or creators left unpaid after publishing',
        advantage: 'Verifiable Transparent Escrow Receipt (#ESC-…) before publishing: funds are already locked for creators',
      },
      {
        ref: 'Rates & Split',
        limit: 'Unpredictable RTB auctions or hidden 50–70% middleman fees',
        advantage: 'Clear floor from 2.5 XOF/view for advertisers and guaranteed net payouts (≥ 1 XOF/view net in CPV/CPM, and competitive earnings in CPC, CPL, CPA, Flat, and CPD)',
      },
      {
        ref: 'Creator Payouts',
        limit: 'High thresholds (10,000+ XOF) and vague 7–30 day delays',
        advantage: 'Pioneer 100 from 500 XOF (then 2,500 XOF) · Fast-Track + 3 daily waves & 24h SLA Guarantee (0% fee on internal WhatsAds delay)',
      },
      {
        ref: 'Models & Proofs',
        limit: 'Hard-to-verify views and risk of paying for recycled screenshots',
        advantage: '7 billing models (CPV P3, CPC, CPM, CPL, CPA, Flat, CPD / Daily) with zero charge on invalid traffic',
      },
      {
        ref: 'Delivery & Matching',
        limit: 'Opaque ad auctions favoring only massive corporate budgets',
        advantage: 'Meritocratic matching by geo/interest fit and Trust Score across 8 channels (WhatsApp, TikTok, YouTube, Telegram, FB/IG, Web)',
      },
      {
        ref: 'Ledger & Disputes',
        limit: 'Disconnected campaign tracking and full-wallet freezes during reviews',
        advantage: 'Double-entry auditable ledger, targeted case-only holds, and 1-click creator appeals',
      },
      {
        ref: 'Contact Scraping',
        limit: 'Intrusive tools demanding address book exports or private chat access',
        advantage: 'Zero contact export: anonymous country-prefix calibration with strict privacy by design',
      },
      {
        ref: 'Global Reach',
        limit: 'Local ad networks restricted to 1–2 countries or rigid currencies',
        advantage: '195+ countries and international dialing prefixes supported with universal E.164 normalization and multi-currency wallets',
      },
      {
        ref: 'Payout Security',
        limit: 'Slow, uncertain, or complicated withdrawal processes',
        advantage: 'Protected transactions: secure payouts and immediate authorization of your funds with peace of mind',
      },
      {
        ref: 'Authentic Accounts',
        limit: 'Fake profiles and bot accounts distorting audience metrics',
        advantage: '100% real audience: verified users ensuring authentic profiles and genuine engagement',
      },
      {
        ref: 'Websites & Brand Safety',
        limit: 'Heavy scripts causing layout shift and zero publisher control over sensitive categories or media types',
        advantage: 'Ultra-light < 4 KB Zero-CLS tag, adaptive publisher tiers (Standard → Certified → Premium), granular category/media filters, and Direct Deal Express',
      },
      {
        ref: 'App SDK & Smart Links',
        limit: 'Disconnected tracking links with no built-in QR, landing pages, or mobile attribution',
        advantage: 'App Growth SDK & real-time events + Smart Links, QR Codes, Landings & Storefronts mapped geographically',
      },
      {
        ref: 'Agencies & Brands',
        limit: 'Fragmented ad accounts and manual client reporting spreadsheets',
        advantage: 'White-label Agency Portal with shareable P1–P4 client links, budget caps, and consolidated monthly billing',
      },
    ],
  },
  simulator: {
    title: 'Profitability & Earnings Simulator',
    subtitle: 'Instantly estimate the potential impact of your ad budget or creator audience.',
    tabAdvertiser: 'Advertiser (ROI)',
    tabPublisher: 'Publisher (Net Earnings)',
    budgetLabel: 'Campaign budget (XOF)',
    cpcLabel: 'Target cost per click (XOF)',
    salePriceLabel: 'Product price (XOF)',
    marginConvLabel: 'Margin (%) / Conversion (%)',
    estClicks: 'Estimated clicks',
    estSales: 'Estimated sales',
    estRoas: 'Estimated ROAS',
    breakEven: 'Break-even point',
    salesUnit: 'sales',
    audienceLabel: 'Average audience',
    campaignsMonthLabel: 'Campaigns / month',
    unitRateLabel: 'Rate per unit (XOF)',
    grossEst: 'Estimated gross',
    commissionEst: 'Network fees included & platform split',
    netEst: 'Estimated net payout',
    validationDelay: 'SLA Payout Guarantee',
    daysUnit: 'h max',
  },
  marketplace: {
    title: 'Available Publishers & Creators',
    subtitle: 'Discover verified channels ready to amplify your campaigns with full privacy protection.',
    cta: 'List my channel',
    emptyTitle: 'Be among the first featured creators in your region.',
    emptyBody: 'Register your WhatsApp, Telegram, or social channel to connect with local and international brands.',
    emptyCta: 'Become a partner publisher',
    scoreLabel: 'Trust',
    audienceLabel: 'Audience',
    fromRate: 'From',
    perClick: '/ click',
  },
  apps: {
    title: 'Take WhatsAds everywhere you grow',
    subtitle:
      'Dedicated experiences tailored to every role: Advertiser Suite, Publisher Studio, Agency Center, and Executive Control.',
    androidDirectTitle: 'Android — Direct Download',
    androidDirectDesc: 'Fast, verified mobile installation to manage campaigns on the move.',
    googlePlayTitle: 'Google Play Store',
    googlePlayDesc: 'Official mobile app to track campaigns, alerts, and payouts anytime.',
    appStoreTitle: 'App Store (iOS)',
    appStoreDesc: 'Smooth native experience crafted for iPhone and iPad.',
    trustTitle: 'Built-in Guarantees',
    trustPoints: [
      'Verifiable #ESC Escrow Receipt before publishing: funds are locked in advance',
      'Mobile Money payouts within 24h max (Fast-Track + 3 waves) with 0% fee on internal WhatsAds delay',
      'Pioneer 100 test cashout from 500 XOF (then 2,500 XOF), with zero contact exports',
    ],
    accessWeb: 'Open Web Platform',
  },
  footer: {
    summary:
      'Built for everyone — from neighborhood merchants to major brands and agencies — WhatsAds connects your offers with engaged audiences through trusted creators, individuals, and channels.',
    groupCredit: 'A Genuis Box Group platform',
    about: 'About',
    privacyPolicy: 'Privacy Policy',
    termsOfUse: 'Terms & Usage Policy',
    login: 'Pro Sign In',
    register: 'Create Account',
  },
};

const ES_PUBLIC: PublicCopyShape = {
  ...EN_PUBLIC,
  nav: {
    solutions: 'Soluciones',
    simulators: 'Simulador',
    marketplace: 'Editores',
    apps: 'Aplicaciones',
    about: 'Acerca de',
    openSpace: 'Abrir mi espacio',
  },
  hero: {
    ...EN_PUBLIC.hero,
    eyebrow: 'Red Publicitaria Internacional · Multidivisa · Resultados Medidos',
    title: 'Convierte cada conversación y tienda local en ventas reales verificadas.',
    subtitle:
      'Lanza tus campañas en minutos con creadores y canales certificados en WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram y Web. Previsualiza tus anuncios y paga solo por resultados validados.',
    ctaPrimary: 'Lanzar campaña Express',
    ctaSecondary: 'Monetizar mi audiencia',
    captionTitle: 'Presencia en África, Europa y Norteamérica',
    captionText: 'De Cotonú, Abiyán y Dakar a París y Montreal, gestiona campañas en tu moneda local.',
  },
  metrics: {
    countries: 'Países y divisas compatibles',
    publishers: 'Editores y creadores registrados',
    campaigns: 'Campañas activas ahora',
    events: 'Interacciones y ventas validadas',
  },
  solutions: {
    ...EN_PUBLIC.solutions,
    title: 'Herramientas diseñadas para impulsar a cada negocio',
    subtitle:
      'Desde pequeños comercios locales hasta grandes marcas y agencias, todos colaboran en un entorno claro, justo y transparente.',
    cards: [
      {
        tag: '01 · Comercios y Marcas',
        title: 'Campaña Express en 3 minutos',
        text: 'Crea tu oferta con cartel y código QR en tienda para atraer clientes cercanos desde hoy mismo.',
        cta: 'Crear cuenta de anunciante',
        alt: EN_PUBLIC.solutions.cards[0].alt,
      },
      {
        tag: '02 · Creadores y Medios',
        title: 'Monetización simple y justa',
        text: 'Elige marcas afines a tu comunidad, comparte fácilmente y sigue tus ingresos en tiempo real.',
        cta: 'Unirme como editor',
        alt: EN_PUBLIC.solutions.cards[1].alt,
      },
      {
        tag: '03 · Puntos de Venta Internacionales',
        title: 'Del tráfico local hasta la compra',
        text: 'Conecta tus tiendas físicas con audiencias sociales mediante ofertas segmentadas por barrio, ciudad o país.',
        cta: 'Explorar campañas locales',
        alt: EN_PUBLIC.solutions.cards[2].alt,
      },
      {
        tag: '04 · Influencia y Diáspora',
        title: 'Confianza premiada, retiros rápidos',
        text: 'Tu índice de confianza recompensa la calidad de tu audiencia y desbloquea mejores presupuestos.',
        cta: 'Monetizar mi canal',
        alt: EN_PUBLIC.solutions.cards[3].alt,
      },
    ],
  },
  simulator: {
    ...EN_PUBLIC.simulator,
    title: 'Simulador de Rentabilidad e Ingresos',
    subtitle: 'Calcula al instante el impacto potencial de tu presupuesto o tu audiencia.',
    tabAdvertiser: 'Anunciante (ROI)',
    tabPublisher: 'Editor (Ingresos netos)',
    budgetLabel: 'Presupuesto (XOF)',
    cpcLabel: 'Coste por clic objetivo (XOF)',
    salePriceLabel: 'Precio del producto (XOF)',
    estClicks: 'Clics estimados',
    estSales: 'Ventas estimadas',
    estRoas: 'Retorno estimado',
    breakEven: 'Punto de equilibrio',
    salesUnit: 'ventas',
    audienceLabel: 'Audiencia media',
    campaignsMonthLabel: 'Campañas / mes',
    grossEst: 'Bruto estimado',
    commissionEst: 'Gastos de red incluidos y reparto',
    netEst: 'Ingreso neto estimado',
    validationDelay: 'Garantía SLA pago',
    daysUnit: 'h máx',
  },
  marketplace: {
    ...EN_PUBLIC.marketplace,
    title: 'Editores y Creadores Disponibles',
    subtitle: 'Descubre canales verificados listos para difundir tus campañas con total privacidad.',
    cta: 'Registrar mi canal',
    emptyTitle: 'Sé uno de los primeros editores destacados en tu región.',
    emptyBody: 'Registra tu canal de WhatsApp, Telegram o red social para conectar con marcas locales e internacionales.',
    emptyCta: 'Ser editor asociado',
  },
  apps: {
    ...EN_PUBLIC.apps,
    title: 'Lleva WhatsAds contigo a todas partes',
    subtitle: 'Espacios dedicados para Anunciantes, Editores, Agencias y Administración global.',
    androidDirectTitle: 'Android — Descarga directa',
    androidDirectDesc: 'Instalación rápida y verificada para gestionar campañas desde tu móvil.',
    googlePlayTitle: 'Google Play Store',
    googlePlayDesc: 'Aplicación oficial para seguir tus anuncios e ingresos en tiempo real.',
    appStoreTitle: 'App Store (iOS)',
    appStoreDesc: 'Experiencia nativa fluida para iPhone y iPad.',
    trustTitle: 'Compromisos de confianza',
    accessWeb: 'Acceder a la plataforma web',
  },
  footer: {
    summary:
      'Para todos — desde el pequeño comercio hasta grandes marcas y agencias — WhatsAds conecta tus productos con audiencias reales a través de creadores, particulares y canales de confianza.',
    groupCredit: 'Una plataforma del grupo Genuis Box',
    about: 'Acerca de',
    privacyPolicy: 'Política de privacidad',
    termsOfUse: 'Política de uso y Condiciones',
    login: 'Iniciar sesión Pro',
    register: 'Crear cuenta',
  },
};

const PT_PUBLIC: PublicCopyShape = {
  ...EN_PUBLIC,
  nav: {
    solutions: 'Soluções',
    simulators: 'Simulador',
    marketplace: 'Editores',
    apps: 'Aplicações',
    about: 'Sobre',
    openSpace: 'Abrir meu espaço',
  },
  hero: {
    ...EN_PUBLIC.hero,
    eyebrow: 'Rede Publicitária Internacional · Multimoeda · Resultados Medidos',
    title: 'Transforme cada conversa e loja local em vendas reais verificadas.',
    subtitle:
      'Lance campanhas em minutos com criadores e canais certificados no WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram e Web. Pré-visualize os anúncios e pague apenas por resultados validados.',
    ctaPrimary: 'Lançar campanha Express',
    ctaSecondary: 'Monetizar minha audiência',
    captionTitle: 'Atuação em África, Europa e América do Norte',
    captionText: 'De Cotonou, Abidjan e Dakar até Paris e Montreal, gira campanhas na moeda do seu mercado.',
  },
  metrics: {
    countries: 'Países e moedas suportados',
    publishers: 'Editores e criadores inscritos',
    campaigns: 'Campanhas ativas no momento',
    events: 'Interações e vendas validadas',
  },
  solutions: {
    ...EN_PUBLIC.solutions,
    title: 'Ferramentas criadas para o crescimento de cada negócio',
    subtitle:
      'Do pequeno comerciante de bairro às grandes marcas e agências, todos colaboram com clareza, justiça e transparência.',
    cards: [
      {
        tag: '01 · Comércio & Marcas',
        title: 'Campanha Express em 3 minutos',
        text: 'Crie sua oferta com cartaz e QR code na loja para atrair clientes próximos hoje mesmo.',
        cta: 'Criar conta de anunciante',
        alt: EN_PUBLIC.solutions.cards[0].alt,
      },
      {
        tag: '02 · Criadores & Mídia',
        title: 'Monetização simples e justa',
        text: 'Escolha marcas alinhadas à sua comunidade, partilhe com facilidade e acompanhe seus ganhos em tempo real.',
        cta: 'Entrar como editor',
        alt: EN_PUBLIC.solutions.cards[1].alt,
      },
      {
        tag: '03 · Lojas Internacionais',
        title: 'Do tráfego local até à compra',
        text: 'Conecte lojas físicas e audiências sociais com ofertas direcionadas por bairro, cidade ou país.',
        cta: 'Explorar campanhas locais',
        alt: EN_PUBLIC.solutions.cards[2].alt,
      },
      {
        tag: '04 · Influência & Diáspora',
        title: 'Confiança valorizada, levantamentos rápidos',
        text: 'O seu índice de confiança recompensa audiências autênticas e abre acesso às melhores campanhas.',
        cta: 'Monetizar meu canal',
        alt: EN_PUBLIC.solutions.cards[3].alt,
      },
    ],
  },
  simulator: {
    ...EN_PUBLIC.simulator,
    title: 'Simulador de Rentabilidade e Ganhos',
    subtitle: 'Estime instantaneamente o impacto do seu orçamento ou da sua audiência.',
    tabAdvertiser: 'Anunciante (Retorno)',
    tabPublisher: 'Editor (Ganhos líquidos)',
    budgetLabel: 'Orçamento (XOF)',
    cpcLabel: 'Custo por clique alvo (XOF)',
    salePriceLabel: 'Preço do produto (XOF)',
    estClicks: 'Cliques estimados',
    estSales: 'Vendas estimadas',
    estRoas: 'Retorno estimado',
    breakEven: 'Ponto de equilíbrio',
    salesUnit: 'vendas',
    audienceLabel: 'Audiência média',
    campaignsMonthLabel: 'Campanhas / mês',
    grossEst: 'Valor bruto estimado',
    commissionEst: 'Custos de rede incluídos e divisão',
    netEst: 'Ganho líquido estimado',
    validationDelay: 'Garantia SLA pagamento',
    daysUnit: 'h máx',
  },
  marketplace: {
    ...EN_PUBLIC.marketplace,
    title: 'Editores e Criadores Disponíveis',
    subtitle: 'Descubra canais verificados prontos para divulgar suas campanhas com privacidade total.',
    cta: 'Inscrever meu canal',
    emptyTitle: 'Seja um dos primeiros editores em destaque na sua região.',
    emptyBody: 'Registe o seu canal do WhatsApp, Telegram ou rede social para se ligar a marcas locais e internacionais.',
    emptyCta: 'Tornar-se editor parceiro',
  },
  apps: {
    ...EN_PUBLIC.apps,
    title: 'Leve o WhatsAds para todo o lado',
    subtitle: 'Espaços dedicados para Anunciantes, Editores, Agências e Gestão global.',
    androidDirectTitle: 'Android — Download direto',
    androidDirectDesc: 'Instalação rápida e verificada para gerir campanhas em mobilidade.',
    googlePlayTitle: 'Google Play Store',
    googlePlayDesc: 'Aplicação oficial para acompanhar anúncios e ganhos em tempo real.',
    appStoreTitle: 'App Store (iOS)',
    appStoreDesc: 'Experiência nativa fluida para iPhone e iPad.',
    trustTitle: 'Compromissos de confiança',
    accessWeb: 'Aceder à plataforma web',
  },
  footer: {
    summary:
      'Para todos — do pequeno comerciante às grandes marcas e agências — o WhatsAds liga os seus produtos e serviços a audiências reais através de criadores, particulares e canais de confiança.',
    groupCredit: 'Uma plataforma do grupo Genuis Box',
    about: 'Sobre',
    privacyPolicy: 'Política de privacidade',
    termsOfUse: 'Política de utilização e Condições',
    login: 'Entrar no Espaço Pro',
    register: 'Criar conta',
  },
};

const AR_PUBLIC: PublicCopyShape = {
  ...EN_PUBLIC,
  nav: {
    solutions: 'الحلول',
    simulators: 'المحاكي',
    marketplace: 'الناشرون',
    apps: 'التطبيقات',
    about: 'حول المنصة',
    openSpace: 'فتح مساحتي',
  },
  hero: {
    ...EN_PUBLIC.hero,
    eyebrow: 'شبكة إعلانية دولية · متعددة العملات · نتائج موثقة',
    title: 'حوّل كل محادثة ومتجر محلي إلى مبيعات حقيقية قابلة للقياس.',
    subtitle:
      'أطلق حملاتك خلال دقائق مع منشئي محتوى وقنوات موثقة عبر واتساب وتيك توك وتيليغرام وفيسبوك وإنستغرام والويب. عاين إعلاناتك مباشرة ولا تدفع إلا مقابل النتائج المعتمدة.',
    ctaPrimary: 'أطلق حملة سريعة',
    ctaSecondary: 'استثمر جمهورك',
    captionTitle: 'حضور في إفريقيا وأوروبا وأمريكا الشمالية',
    captionText: 'من كوتونو وأبيدجان وداكار إلى باريس ومونتريال، أدر حملاتك بعملة سوقك المحلية.',
  },
  metrics: {
    countries: 'الدول والعملات المدعومة',
    publishers: 'الناشرون وصناع المحتوى المسجلون',
    campaigns: 'الحملات النشطة حالياً',
    events: 'التفاعلات والمبيعات المعتمدة',
  },
  solutions: {
    ...EN_PUBLIC.solutions,
    title: 'أدوات مصممة لنمو كل نشاط تجاري',
    subtitle: 'من المتاجر الصغيرة المحلية إلى العلامات الكبرى والوكالات، يعمل الجميع في بيئة واضحة وعادلة وشفافة.',
    cards: [
      {
        tag: '01 · المتاجر والعلامات',
        title: 'حملة سريعة في 3 دقائق',
        text: 'أنشئ عرضك مع ملصق ورمز استجابة سريعة لجذب العملاء القريبين من متجرك اليوم.',
        cta: 'إنشاء حساب معلن',
        alt: EN_PUBLIC.solutions.cards[0].alt,
      },
      {
        tag: '02 · صناع المحتوى والإعلام',
        title: 'تحقيق دخل بسيط وعادل',
        text: 'اختر العلامات المناسبة لجمهورك، وشاركها بسهولة عبر قنواتك، وتابع أرباحك بشفافية تامة.',
        cta: 'انضم كناشر',
        alt: EN_PUBLIC.solutions.cards[1].alt,
      },
      {
        tag: '03 · المتاجر الدولية',
        title: 'من الزوار المحليين إلى المبيعات',
        text: 'اربط متاجرك الفعلية بجماهير الشبكات الاجتماعية عبر عروض دقيقة حسب الحي أو المدينة أو البلد.',
        cta: 'استكشف الحملات المحلية',
        alt: EN_PUBLIC.solutions.cards[2].alt,
      },
      {
        tag: '04 · التأثير والانتشار',
        title: 'ثقة مُكافأة وسحب سريع',
        text: 'يكافئ مؤشر الثقة جودة جمهورك ويفتح لك الباب أمام أفضل الحملات الدولية.',
        cta: 'استثمر قناتي',
        alt: EN_PUBLIC.solutions.cards[3].alt,
      },
    ],
  },
  simulator: {
    ...EN_PUBLIC.simulator,
    title: 'محاكي العائد والأرباح',
    subtitle: 'قدّر فوراً الأثر المتوقع لميزانيتك الإعلانية أو جمهورك.',
    tabAdvertiser: 'المعلن (العائد)',
    tabPublisher: 'الناشر (صافي الربح)',
    budgetLabel: 'ميزانية الحملة (XOF)',
    cpcLabel: 'تكلفة النقرة المستهدفة (XOF)',
    salePriceLabel: 'سعر المنتج (XOF)',
    estClicks: 'النقرات المقدرة',
    estSales: 'المبيعات المقدرة',
    estRoas: 'العائد المقدر',
    breakEven: 'نقطة التعادل',
    salesUnit: 'مبيعات',
    audienceLabel: 'متوسط الجمهور',
    campaignsMonthLabel: 'الحملات / شهرياً',
    grossEst: 'الإجمالي المقدر',
    commissionEst: 'رسوم الشبكة والحصة',
    netEst: 'صافي الدخل المقدر',
    validationDelay: 'ضمان الدفع SLA',
    daysUnit: 'ساعة كحد أقصى',
  },
  marketplace: {
    ...EN_PUBLIC.marketplace,
    title: 'الناشرون وصناع المحتوى المتاحون',
    subtitle: 'اكتشف قنوات موثقة جاهزة لنشر حملاتك مع احترام كامل للخصوصية.',
    cta: 'سجل قناتي',
    emptyTitle: 'كن من أوائل الناشرين المميزين في منطقتك.',
    emptyBody: 'سجل قناتك على واتساب أو تيليغرام أو وسائل التواصل للتواصل مع العلامات المحلية والدولية.',
    emptyCta: 'انضم كناشر شريك',
  },
  apps: {
    ...EN_PUBLIC.apps,
    title: 'اصطحب WhatsAds معك أينما تنمو',
    subtitle: 'تجارب مخصصة لكل دور: مساحة المعلن، استوديو الناشر، مركز الوكالة والإدارة الشاملة.',
    androidDirectTitle: 'أندرويد — تنزيل مباشر',
    androidDirectDesc: 'تثبيت سريع وموثوق لإدارة حملاتك أثناء التنقل.',
    googlePlayTitle: 'متجر Google Play',
    googlePlayDesc: 'التطبيق الرسمي لمتابعة إعلاناتك وأرباحك لحظة بلحظة.',
    appStoreTitle: 'متجر App Store (iOS)',
    appStoreDesc: 'تجربة سلسة ومصممة لأجهزة آيفون وآيباد.',
    trustTitle: 'التزامات الثقة',
    accessWeb: 'الدخول إلى منصة الويب',
  },
  footer: {
    summary:
      'منصة متاحة للجميع — من التاجر الصغير إلى العلامات الكبرى والوكالات — تربط عروضك بجماهير متفاعلة عبر صناع محتوى وأفراد وقنوات موثوقة.',
    groupCredit: 'إحدى منصات مجموعة Genuis Box',
    about: 'حول المنصة',
    privacyPolicy: 'سياسة الخصوصية',
    termsOfUse: 'سياسة الاستخدام والشروط',
    login: 'تسجيل الدخول',
    register: 'إنشاء حساب',
  },
};

const DE_PUBLIC: PublicCopyShape = {
  ...EN_PUBLIC,
  nav: {
    solutions: 'Lösungen',
    simulators: 'Simulator',
    marketplace: 'Publisher',
    apps: 'Apps',
    about: 'Über uns',
    openSpace: 'Mein Bereich',
  },
  hero: {
    ...EN_PUBLIC.hero,
    eyebrow: 'Internationales Werbenetzwerk · Mehrwährungsfähig · Messbare Ergebnisse',
    title: 'Verwandeln Sie jedes Gespräch und jedes lokale Geschäft in messbare Verkäufe.',
    subtitle:
      'Starten Sie in wenigen Minuten Kampagnen mit geprüften Creatorn auf WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram und Web. Sehen Sie Ihre Anzeigen live vorab und zahlen Sie nur für echte Ergebnisse.',
    ctaPrimary: 'Express-Kampagne starten',
    ctaSecondary: 'Reichweite monetarisieren',
    captionTitle: 'Aktiv in Afrika, Europa & Nordamerika',
    captionText: 'Von Cotonou, Abidjan und Dakar bis Paris und Montreal — steuern Sie Kampagnen in Ihrer lokalen Währung.',
  },
  metrics: {
    countries: 'Unterstützte Länder & Währungen',
    publishers: 'Registrierte Publisher & Creator',
    campaigns: 'Aktive Kampagnen',
    events: 'Bestätigte Klicks & Verkäufe',
  },
  solutions: {
    ...EN_PUBLIC.solutions,
    title: 'Für echtes Wachstum in jedem Markt entwickelt',
    subtitle:
      'Vom kleinen lokalen Laden bis zu großen Marken und Agenturen arbeiten alle in einem klaren, fairen und transparenten Umfeld zusammen.',
    cards: [
      {
        tag: '01 · Geschäfte & Marken',
        title: '3-Minuten-Express-Kampagne',
        text: 'Erstellen Sie Ihr Angebot mit Plakat und QR-Code im Geschäft, um noch heute Kunden vor Ort zu gewinnen.',
        cta: 'Werbekonto erstellen',
        alt: EN_PUBLIC.solutions.cards[0].alt,
      },
      {
        tag: '02 · Creator & Medien',
        title: 'Einfache & faire Monetarisierung',
        text: 'Wählen Sie passende Markenangebote für Ihre Community, teilen Sie unkompliziert und verfolgen Sie Einnahmen transparent.',
        cta: 'Als Publisher beitreten',
        alt: EN_PUBLIC.solutions.cards[1].alt,
      },
      {
        tag: '03 · Internationaler Handel',
        title: 'Von lokaler Laufkundschaft zum Kauf',
        text: 'Verbinden Sie Ladengeschäfte und soziale Zielgruppen präzise nach Stadtteil, Stadt oder Land.',
        cta: 'Lokale Kampagnen entdecken',
        alt: EN_PUBLIC.solutions.cards[2].alt,
      },
      {
        tag: '04 · Reichweite & Diaspora',
        title: 'Belohntes Vertrauen, schnelle Auszahlungen',
        text: 'Ihr Vertrauenswert belohnt authentische Reichweite und öffnet den Zugang zu internationalen Budgets.',
        cta: 'Kanal monetarisieren',
        alt: EN_PUBLIC.solutions.cards[3].alt,
      },
    ],
  },
  simulator: {
    ...EN_PUBLIC.simulator,
    title: 'Rentabilitäts- & Einnahmensimulator',
    subtitle: 'Schätzen Sie sofort die potenzielle Wirkung Ihres Budgets oder Ihrer Reichweite.',
    tabAdvertiser: 'Werbetreibender (ROI)',
    tabPublisher: 'Publisher (Nettoertrag)',
    budgetLabel: 'Kampagnenbudget (XOF)',
    cpcLabel: 'Ziel-Klickpreis (XOF)',
    salePriceLabel: 'Produktpreis (XOF)',
    estClicks: 'Geschätzte Klicks',
    estSales: 'Geschätzte Verkäufe',
    estRoas: 'Geschätzter ROAS',
    breakEven: 'Gewinnschwelle',
    salesUnit: 'Verkäufe',
    audienceLabel: 'Durchschnittliche Reichweite',
    campaignsMonthLabel: 'Kampagnen / Monat',
    grossEst: 'Geschätzter Bruttobetrag',
    commissionEst: 'Netzwerkgebühren inkl. & Anteil',
    netEst: 'Geschätzter Nettobetrag',
    validationDelay: 'SLA-Auszahlungsgarantie',
    daysUnit: 'Std. max',
  },
  marketplace: {
    ...EN_PUBLIC.marketplace,
    title: 'Verfügbare Publisher & Creator',
    subtitle: 'Entdecken Sie geprüfte Kanäle für Ihre Kampagnen bei vollem Datenschutz.',
    cta: 'Meinen Kanal eintragen',
    emptyTitle: 'Gehören Sie zu den ersten vorgestellten Creatorn in Ihrer Region.',
    emptyBody: 'Registrieren Sie Ihren WhatsApp-, Telegram- oder Social-Kanal für lokale und internationale Marken.',
    emptyCta: 'Partner-Publisher werden',
  },
  apps: {
    ...EN_PUBLIC.apps,
    title: 'WhatsAds überall dabei',
    subtitle: 'Dedizierte Bereiche für Werbetreibende, Publisher, Agenturen und Gesamtsteuerung.',
    androidDirectTitle: 'Android — Direkt-Download',
    androidDirectDesc: 'Schnelle und geprüfte mobile Installation für unterwegs.',
    googlePlayTitle: 'Google Play Store',
    googlePlayDesc: 'Offizielle App zur Verfolgung von Kampagnen und Einnahmen in Echtzeit.',
    appStoreTitle: 'App Store (iOS)',
    appStoreDesc: 'Optimiertes natives Erlebnis für iPhone und iPad.',
    trustTitle: 'Vertrauensversprechen',
    accessWeb: 'Web-Plattform öffnen',
  },
  footer: {
    summary:
      'Für alle gemacht — vom kleinen Einzelhändler bis zu großen Marken und Agenturen — verbindet WhatsAds Ihre Angebote mit aktiven Zielgruppen über vertrauenswürdige Creator, Privatpersonen und Kanäle.',
    groupCredit: 'Eine Plattform der Genuis Box Gruppe',
    about: 'Über uns',
    privacyPolicy: 'Datenschutzrichtlinie',
    termsOfUse: 'Nutzungsbedingungen',
    login: 'Pro-Anmeldung',
    register: 'Konto erstellen',
  },
};

const BASE_PUBLIC_COPY: Record<string, PublicCopyShape> = {
  fr: FR_PUBLIC,
  en: EN_PUBLIC,
  es: ES_PUBLIC,
  pt: PT_PUBLIC,
  ar: AR_PUBLIC,
  de: DE_PUBLIC,
};

export const PUBLIC_COPY: Record<AppLanguage, PublicCopyShape> = new Proxy(BASE_PUBLIC_COPY, {
  get(target, prop: string | symbol) {
    if (typeof prop === 'string') {
      return target[prop] ?? target.fr;
    }
    return undefined;
  },
});

export function localizeTextWithPricing(
  text: string,
  pricing: ResolvedPublicPricingSnapshot
): string {
  if (!text) return text;
  const highThreshold = `${formatSmartMoney(pricing.standardMinPayoutMinor * 4, pricing.currency)}+`;
  return text
    .replace(/\b10[\s\u00A0,]000\+\s*(?:FCFA|XOF)\b/gi, highThreshold)
    .replace(/\b2[\s\u00A0,]500\s*(?:FCFA|XOF)\b/gi, pricing.formatted.standardMinPayout)
    .replace(/\b500\s*(?:FCFA|XOF)\b/gi, pricing.formatted.promoMinPayout)
    .replace(/\b2[,.]5\s*(?:FCFA|XOF)\b/gi, pricing.formatted.minCpv)
    .replace(/\b1\s*(?:FCFA|XOF)\b/gi, pricing.formatted.minPublisherNetCpv)
    .replace(/\(XOF\)/g, `(${pricing.currency})`);
}

export function localizePublicCopy(
  copy: PublicCopyShape,
  pricing: ResolvedPublicPricingSnapshot
): PublicCopyShape {
  const loc = (s: string) => localizeTextWithPricing(s, pricing);
  return {
    ...copy,
    hero: {
      ...copy.hero,
      subtitle: loc(copy.hero.subtitle),
    },
    solutions: {
      ...copy.solutions,
      subtitle: loc(copy.solutions.subtitle),
      cards: copy.solutions.cards.map((c) => ({
        ...c,
        title: loc(c.title),
        text: loc(c.text),
      })),
    },
    comparison: {
      ...copy.comparison,
      rows: copy.comparison.rows.map((r) => ({
        ...r,
        limit: loc(r.limit),
        advantage: loc(r.advantage),
      })),
    },
    simulator: {
      ...copy.simulator,
      budgetLabel: loc(copy.simulator.budgetLabel),
      cpcLabel: loc(copy.simulator.cpcLabel),
      salePriceLabel: loc(copy.simulator.salePriceLabel),
      unitRateLabel: loc(copy.simulator.unitRateLabel),
    },
    apps: {
      ...copy.apps,
      trustPoints: copy.apps.trustPoints.map((p) => loc(p)),
    },
  };
}

export interface AuthCopyShape {
  backPublic: string;
  loginTitle: string;
  registerTitle: string;
  adminTitle: string;
  loginSub: string;
  registerSub: string;
  adminSub: string;
  tabLogin: string;
  tabRegister: string;
  tabAdmin: string;
  continueGoogle: string;
  continueFacebook: string;
  orEmail: string;
  rolePrompt: string;
  roles: {
    advertiser: { label: string; desc: string };
    publisher: { label: string; desc: string };
    agency: { label: string; desc: string };
  };
  fullName: string;
  fullNamePlaceholder: string;
  country: string;
  companyLabelAdv: string;
  companyLabelPub: string;
  companyPlaceholderAdv: string;
  companyPlaceholderPub: string;
  phone: string;
  phonePlaceholder: string;
  email: string;
  emailPlaceholder: string;
  password: string;
  passwordPlaceholder: string;
  mfaCode: string;
  adminPasscode: string;
  adminNotice: string;
  terms: string;
  termsPrefix: string;
  termsLinkLabel: string;
  termsMiddle: string;
  privacyLinkLabel: string;
  termsSuffix: string;
  termsRequiredError: string;
  submitLogin: string;
  submitRegister: string;
  submitAdmin: string;
  submitting: string;
  switchToRegister: string;
  switchToRegisterLink: string;
  switchToLogin: string;
  switchToLoginLink: string;
  heroPanel: {
    badge: string;
    advertiserHeadline: string;
    publisherHeadline: string;
    agencyHeadline: string;
    loginHeadline: string;
    bullets: string[];
    footerBrand: string;
  };
}

const FR_AUTH: AuthCopyShape = {
  backPublic: 'Retour à l’accueil',
  loginTitle: 'Bon retour sur WhatsAds',
  registerTitle: 'Rejoignez le réseau WhatsAds',
  adminTitle: 'Activation Administrateur Principal',
  loginSub: 'Accédez à vos campagnes, vos statistiques en direct et votre portefeuille sécurisé.',
  registerSub: 'Créez votre compte en moins d’une minute pour lancer ou monétiser dès aujourd’hui.',
  adminSub: 'Configuration initiale réservée au premier responsable de la plateforme.',
  tabLogin: 'Connexion',
  tabRegister: 'Inscription',
  tabAdmin: 'Admin',
  continueGoogle: 'Continuer avec Google',
  continueFacebook: 'Continuer avec Facebook',
  orEmail: 'ou avec votre adresse email',
  rolePrompt: 'Choisissez votre profil',
  roles: {
    advertiser: { label: 'Annonceur', desc: 'Promouvoir mes offres' },
    publisher: { label: 'Éditeur', desc: 'Monétiser mon audience' },
    agency: { label: 'Agence', desc: 'Gérer des clients' },
  },
  fullName: 'Nom complet',
  fullNamePlaceholder: 'Ex: Aïcha Mensah ou Marc Lefèvre',
  country: 'Pays & devise principale',
  companyLabelAdv: 'Entreprise ou marque',
  companyLabelPub: 'Nom public de votre canal',
  companyPlaceholderAdv: 'Ex: Maison Kora',
  companyPlaceholderPub: 'Ex: Nadia Koudjo · Cotonou Sélection',
  phone: 'Téléphone (optionnel)',
  phonePlaceholder: '+229 01 90 00 00',
  email: 'Adresse e-mail (personnelle ou professionnelle)',
  emailPlaceholder: 'ex : koffi@gmail.com ou nom@entreprise.com',
  password: 'Mot de passe (8 caractères min.)',
  passwordPlaceholder: '••••••••••••',
  mfaCode: 'Code d’authentification à 6 chiffres',
  adminPasscode: 'Code d’autorisation administrateur',
  adminNotice: 'Cet espace se verrouille automatiquement dès que le premier administrateur est activé.',
  terms: 'J’accepte les Conditions Générales d’Utilisation et la Politique de Confidentialité WhatsAds.',
  termsPrefix: 'J’accepte les ',
  termsLinkLabel: 'Conditions Générales d’Utilisation',
  termsMiddle: ' et la ',
  privacyLinkLabel: 'Politique de Confidentialité',
  termsSuffix: ' WhatsAds.',
  termsRequiredError: 'Veuillez accepter les Conditions d’Utilisation et la Politique de Confidentialité pour continuer.',
  submitLogin: 'Accéder à mon espace',
  submitRegister: 'Créer mon compte gratuitement',
  submitAdmin: 'Activer l’espace Administrateur',
  submitting: 'Connexion en cours...',
  switchToRegister: 'Nouveau sur WhatsAds ?',
  switchToRegisterLink: 'Créer un compte',
  switchToLogin: 'Déjà inscrit ?',
  switchToLoginLink: 'Se connecter',
  heroPanel: {
    badge: 'Groupe Genuis Box · Réseau International',
    advertiserHeadline: 'Attirez des clients vérifiés dès aujourd’hui, en boutique comme en ligne.',
    publisherHeadline: 'Valorisez votre audience auprès de marques fiables, sans effort superflu.',
    agencyHeadline: 'Pilotez les budgets de vos clients multi-pays depuis un cockpit unifié.',
    loginHeadline: 'Votre centre de croissance publicitaire international vous attend.',
    bullets: [
      'Diffusion multicanale : WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram & Web',
      'Suivi transparent de chaque clic, prospect et vente générée',
      'Paiements multi-devises protégés en Afrique, Europe et Amérique du Nord',
    ],
    footerBrand: 'Une plateforme du groupe Genuis Box',
  },
};

const EN_AUTH: AuthCopyShape = {
  backPublic: 'Back to home',
  loginTitle: 'Welcome back to WhatsAds',
  registerTitle: 'Join the WhatsAds Network',
  adminTitle: 'Primary Administrator Setup',
  loginSub: 'Access your live campaigns, performance insights, and protected wallet.',
  registerSub: 'Create your account in under a minute to launch campaigns or monetize your audience.',
  adminSub: 'Initial setup reserved for the primary platform administrator.',
  tabLogin: 'Sign In',
  tabRegister: 'Sign Up',
  tabAdmin: 'Admin',
  continueGoogle: 'Continue with Google',
  continueFacebook: 'Continue with Facebook',
  orEmail: 'or with your email address',
  rolePrompt: 'Select your profile',
  roles: {
    advertiser: { label: 'Advertiser', desc: 'Promote my offers' },
    publisher: { label: 'Publisher', desc: 'Monetize audience' },
    agency: { label: 'Agency', desc: 'Manage clients' },
  },
  fullName: 'Full name',
  fullNamePlaceholder: 'e.g. Aïcha Mensah or Marc Lefèvre',
  country: 'Primary country & currency',
  companyLabelAdv: 'Company or brand name',
  companyLabelPub: 'Public channel name',
  companyPlaceholderAdv: 'e.g. Maison Kora',
  companyPlaceholderPub: 'e.g. Nadia Koudjo · Cotonou Pro',
  phone: 'Phone number (optional)',
  phonePlaceholder: '+229 01 90 00 00',
  email: 'Email address (personal or work)',
  emailPlaceholder: 'e.g. alex@gmail.com or name@company.com',
  password: 'Password (min. 8 characters)',
  passwordPlaceholder: '••••••••••••',
  mfaCode: '6-digit verification code',
  adminPasscode: 'Administrator authorization code',
  adminNotice: 'This setup automatically locks once the first administrator account is activated.',
  terms: 'I accept the WhatsAds Terms of Service and Privacy Policy.',
  termsPrefix: 'I accept the WhatsAds ',
  termsLinkLabel: 'Terms & Usage Policy',
  termsMiddle: ' and ',
  privacyLinkLabel: 'Privacy Policy',
  termsSuffix: '.',
  termsRequiredError: 'Please accept the Terms of Service and Privacy Policy to continue.',
  submitLogin: 'Sign in to my workspace',
  submitRegister: 'Create my free account',
  submitAdmin: 'Activate Administrator',
  submitting: 'Processing...',
  switchToRegister: 'New to WhatsAds?',
  switchToRegisterLink: 'Create an account',
  switchToLogin: 'Already have an account?',
  switchToLoginLink: 'Sign in',
  heroPanel: {
    badge: 'Genuis Box Group · International Network',
    advertiserHeadline: 'Bring verified buyers to your brand, both online and in-store.',
    publisherHeadline: 'Monetize your audience with trusted brands and transparent payouts.',
    agencyHeadline: 'Orchestrate multi-country client budgets from one unified cockpit.',
    loginHeadline: 'Your international advertising growth hub is ready.',
    bullets: [
      'Multi-channel reach: WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram & Web',
      'Verified tracking for every click, lead, and completed sale',
      'Protected multi-currency payouts across Africa, Europe & North America',
    ],
    footerBrand: 'A Genuis Box Group platform',
  },
};

const ES_AUTH: AuthCopyShape = {
  ...EN_AUTH,
  backPublic: 'Volver al inicio',
  loginTitle: 'Bienvenido de nuevo a WhatsAds',
  registerTitle: 'Únete a la red WhatsAds',
  loginSub: 'Accede a tus campañas, estadísticas en tiempo real y cartera protegida.',
  registerSub: 'Crea tu cuenta en menos de un minuto para promocionar o monetizar hoy.',
  tabLogin: 'Iniciar sesión',
  tabRegister: 'Registrarse',
  continueGoogle: 'Continuar con Google',
  continueFacebook: 'Continuar con Facebook',
  orEmail: 'o con tu correo electrónico',
  rolePrompt: 'Elige tu perfil',
  roles: {
    advertiser: { label: 'Anunciante', desc: 'Promocionar ofertas' },
    publisher: { label: 'Editor', desc: 'Monetizar audiencia' },
    agency: { label: 'Agencia', desc: 'Gestionar clientes' },
  },
  fullName: 'Nombre completo',
  country: 'País y moneda principal',
  email: 'Correo electrónico profesional',
  password: 'Contraseña (mín. 8 caracteres)',
  submitLogin: 'Acceder a mi espacio',
  submitRegister: 'Crear mi cuenta gratis',
  switchToRegister: '¿Nuevo en WhatsAds?',
  switchToRegisterLink: 'Crear cuenta',
  switchToLogin: '¿Ya tienes cuenta?',
  switchToLoginLink: 'Iniciar sesión',
};

const PT_AUTH: AuthCopyShape = {
  ...EN_AUTH,
  backPublic: 'Voltar ao início',
  loginTitle: 'Bem-vindo de volta ao WhatsAds',
  registerTitle: 'Junte-se à rede WhatsAds',
  loginSub: 'Aceda às suas campanhas, estatísticas ao vivo e carteira protegida.',
  registerSub: 'Crie a sua conta em menos de um minuto para anunciar ou monetizar hoje.',
  tabLogin: 'Entrar',
  tabRegister: 'Registar',
  continueGoogle: 'Continuar com Google',
  continueFacebook: 'Continuar com Facebook',
  orEmail: 'ou com o seu e-mail',
  rolePrompt: 'Escolha o seu perfil',
  roles: {
    advertiser: { label: 'Anunciante', desc: 'Promover ofertas' },
    publisher: { label: 'Editor', desc: 'Monetizar audiência' },
    agency: { label: 'Agência', desc: 'Gerir clientes' },
  },
  fullName: 'Nome completo',
  country: 'País e moeda principal',
  email: 'E-mail profissional',
  password: 'Palavra-passe (mín. 8 caracteres)',
  submitLogin: 'Aceder ao meu espaço',
  submitRegister: 'Criar conta gratuita',
  switchToRegister: 'Novo no WhatsAds?',
  switchToRegisterLink: 'Criar conta',
  switchToLogin: 'Já tem conta?',
  switchToLoginLink: 'Entrar',
};

const AR_AUTH: AuthCopyShape = {
  ...EN_AUTH,
  backPublic: 'العودة إلى الرئيسية',
  loginTitle: 'مرحباً بعودتك إلى WhatsAds',
  registerTitle: 'انضم إلى شبكة WhatsAds',
  loginSub: 'تصفح حملاتك وإحصائياتك المباشرة ومحفظتك الآمنة.',
  registerSub: 'أنشئ حسابك في أقل من دقيقة لإطلاق الحملات أو تحقيق الدخل اليوم.',
  tabLogin: 'تسجيل الدخول',
  tabRegister: 'إنشاء حساب',
  continueGoogle: 'المتابعة باستخدام Google',
  continueFacebook: 'المتابعة باستخدام Facebook',
  orEmail: 'أو عبر بريدك الإلكتروني',
  rolePrompt: 'اختر نوع حسابك',
  roles: {
    advertiser: { label: 'معلن', desc: 'ترويج عروضي' },
    publisher: { label: 'ناشر', desc: 'استثمار جمهوري' },
    agency: { label: 'وكالة', desc: 'إدارة العملاء' },
  },
  fullName: 'الاسم الكامل',
  country: 'البلد والعملة الرئيسية',
  email: 'البريد الإلكتروني',
  password: 'كلمة المرور (8 أحرف على الأقل)',
  submitLogin: 'الدخول إلى مساحتي',
  submitRegister: 'إنشاء حساب مجاني',
  switchToRegister: 'جديد في WhatsAds؟',
  switchToRegisterLink: 'إنشاء حساب',
  switchToLogin: 'لديك حساب بالفعل؟',
  switchToLoginLink: 'تسجيل الدخول',
};

const DE_AUTH: AuthCopyShape = {
  ...EN_AUTH,
  backPublic: 'Zurück zur Startseite',
  loginTitle: 'Willkommen zurück bei WhatsAds',
  registerTitle: 'Werden Sie Teil von WhatsAds',
  loginSub: 'Greifen Sie auf Live-Kampagnen, Statistiken und Ihre sichere Wallet zu.',
  registerSub: 'Erstellen Sie Ihr Konto in weniger als einer Minute.',
  tabLogin: 'Anmelden',
  tabRegister: 'Registrieren',
  continueGoogle: 'Mit Google fortfahren',
  continueFacebook: 'Mit Facebook fortfahren',
  orEmail: 'oder mit Ihrer E-Mail-Adresse',
  rolePrompt: 'Profil auswählen',
  roles: {
    advertiser: { label: 'Werbetreibender', desc: 'Angebote bewerben' },
    publisher: { label: 'Publisher', desc: 'Reichweite monetarisieren' },
    agency: { label: 'Agentur', desc: 'Kunden verwalten' },
  },
  fullName: 'Vollständiger Name',
  country: 'Hauptland & Währung',
  email: 'Geschäftliche E-Mail',
  password: 'Passwort (mind. 8 Zeichen)',
  submitLogin: 'Zum Arbeitsbereich',
  submitRegister: 'Kostenloses Konto erstellen',
  switchToRegister: 'Neu bei WhatsAds?',
  switchToRegisterLink: 'Konto erstellen',
  switchToLogin: 'Bereits registriert?',
  switchToLoginLink: 'Anmelden',
};

const BASE_AUTH_COPY: Record<string, AuthCopyShape> = {
  fr: FR_AUTH,
  en: EN_AUTH,
  es: ES_AUTH,
  pt: PT_AUTH,
  ar: AR_AUTH,
  de: DE_AUTH,
};

export const AUTH_COPY: Record<AppLanguage, AuthCopyShape> = new Proxy(BASE_AUTH_COPY, {
  get(target, prop: string | symbol) {
    if (typeof prop === 'string') {
      return target[prop] ?? target.fr;
    }
    return undefined;
  },
});
