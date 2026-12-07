import { COUNTRY_PREFIX_CATALOG, type ContinentId } from './targetingCatalog.ts';

export interface CulturalPersonaMeta {
  countryCode: string;
  countryName: string;
  localCreatorName: string;
  flagshipCity: string;
  channelTitleExample: string;
}

const CULTURAL_PERSONAS: Record<string, Omit<CulturalPersonaMeta, 'countryCode'>> = {
  // Afrique Centrale
  GA: { countryName: 'Gabon', localCreatorName: 'Kévin Ondo', flagshipCity: 'Libreville', channelTitleExample: 'Kévin Ondo · Libreville Pro' },
  CM: { countryName: 'Cameroun', localCreatorName: 'Samuel Mbarga', flagshipCity: 'Douala', channelTitleExample: 'Samuel Mbarga · Douala Vitrine' },
  CD: { countryName: 'RD Congo', localCreatorName: 'Patrick Kabongo', flagshipCity: 'Kinshasa', channelTitleExample: 'Patrick Kabongo · Kinshasa Actu' },
  CG: { countryName: 'Congo-Brazzaville', localCreatorName: 'Yannick Moukoko', flagshipCity: 'Brazzaville', channelTitleExample: 'Yannick Moukoko · Brazzaville Pro' },
  TD: { countryName: 'Tchad', localCreatorName: 'Mahamat Idriss', flagshipCity: 'N’Djamena', channelTitleExample: 'Mahamat Idriss · N’Djamena Actu' },
  CF: { countryName: 'Centrafrique', localCreatorName: 'Brice Koyambounou', flagshipCity: 'Bangui', channelTitleExample: 'Brice Koyambounou · Bangui Pro' },
  GQ: { countryName: 'Guinée Équatoriale', localCreatorName: 'Mateo Obiang', flagshipCity: 'Malabo', channelTitleExample: 'Mateo Obiang · Malabo Vitrine' },

  // Afrique de l'Ouest
  BJ: { countryName: 'Bénin', localCreatorName: 'Nadia Koudjo', flagshipCity: 'Cotonou', channelTitleExample: 'Nadia Koudjo · Cotonou Sélection' },
  TG: { countryName: 'Togo', localCreatorName: 'Koffi Mensah', flagshipCity: 'Lomé', channelTitleExample: 'Koffi Mensah · Lomé Sélection' },
  CI: { countryName: 'Côte d’Ivoire', localCreatorName: 'Awa Koné', flagshipCity: 'Abidjan', channelTitleExample: 'Awa Koné · Abidjan Vitrine' },
  SN: { countryName: 'Sénégal', localCreatorName: 'Moussa Diop', flagshipCity: 'Dakar', channelTitleExample: 'Moussa Diop · Dakar Sélection' },
  BF: { countryName: 'Burkina Faso', localCreatorName: 'Idrissa Ouédraogo', flagshipCity: 'Ouagadougou', channelTitleExample: 'Idrissa Ouédraogo · Ouaga Pro' },
  ML: { countryName: 'Mali', localCreatorName: 'Amadou Traoré', flagshipCity: 'Bamako', channelTitleExample: 'Amadou Traoré · Bamako Actu' },
  NE: { countryName: 'Niger', localCreatorName: 'Ibrahim Maïga', flagshipCity: 'Niamey', channelTitleExample: 'Ibrahim Maïga · Niamey Vitrine' },
  GN: { countryName: 'Guinée', localCreatorName: 'Mamadou Diallo', flagshipCity: 'Conakry', channelTitleExample: 'Mamadou Diallo · Conakry Pro' },
  NG: { countryName: 'Nigeria', localCreatorName: 'Chinedu Okafor', flagshipCity: 'Lagos', channelTitleExample: 'Chinedu Okafor · Lagos Spotlight' },
  GH: { countryName: 'Ghana', localCreatorName: 'Kwame Boateng', flagshipCity: 'Accra', channelTitleExample: 'Kwame Boateng · Accra Spotlight' },

  // Afrique du Nord, Est & Australe
  MA: { countryName: 'Maroc', localCreatorName: 'Youssef El Amrani', flagshipCity: 'Casablanca', channelTitleExample: 'Youssef El Amrani · Casablanca Pro' },
  DZ: { countryName: 'Algérie', localCreatorName: 'Karim Benali', flagshipCity: 'Alger', channelTitleExample: 'Karim Benali · Alger Sélection' },
  TN: { countryName: 'Tunisie', localCreatorName: 'Amine Trabelsi', flagshipCity: 'Tunis', channelTitleExample: 'Amine Trabelsi · Tunis Actu' },
  KE: { countryName: 'Kenya', localCreatorName: 'Brian Kamau', flagshipCity: 'Nairobi', channelTitleExample: 'Brian Kamau · Nairobi Showcase' },
  ZA: { countryName: 'Afrique du Sud', localCreatorName: 'Thabo Mokoena', flagshipCity: 'Johannesburg', channelTitleExample: 'Thabo Mokoena · Joburg Pro' },
  RW: { countryName: 'Rwanda', localCreatorName: 'Jean-Paul Habimana', flagshipCity: 'Kigali', channelTitleExample: 'Jean-Paul Habimana · Kigali Pro' },
  MG: { countryName: 'Madagascar', localCreatorName: 'Hery Rakoto', flagshipCity: 'Antananarivo', channelTitleExample: 'Hery Rakoto · Tana Vitrine' },

  // Europe
  FR: { countryName: 'France', localCreatorName: 'Lucas Moreau', flagshipCity: 'Paris', channelTitleExample: 'Lucas Moreau · Paris Sélection' },
  BE: { countryName: 'Belgique', localCreatorName: 'Thomas Peeters', flagshipCity: 'Bruxelles', channelTitleExample: 'Thomas Peeters · Bruxelles Pro' },
  CH: { countryName: 'Suisse', localCreatorName: 'Marc Rochat', flagshipCity: 'Genève', channelTitleExample: 'Marc Rochat · Genève Vitrine' },
  DE: { countryName: 'Allemagne', localCreatorName: 'Lukas Weber', flagshipCity: 'Berlin', channelTitleExample: 'Lukas Weber · Berlin Spotlight' },
  GB: { countryName: 'Royaume-Uni', localCreatorName: 'Oliver Bennett', flagshipCity: 'Londres', channelTitleExample: 'Oliver Bennett · London Showcase' },
  ES: { countryName: 'Espagne', localCreatorName: 'Carlos García', flagshipCity: 'Madrid', channelTitleExample: 'Carlos García · Madrid Actu' },
  IT: { countryName: 'Italie', localCreatorName: 'Marco Rossi', flagshipCity: 'Milan', channelTitleExample: 'Marco Rossi · Milano Showcase' },
  PT: { countryName: 'Portugal', localCreatorName: 'Tiago Silva', flagshipCity: 'Lisbonne', channelTitleExample: 'Tiago Silva · Lisboa Pro' },
  NL: { countryName: 'Pays-Bas', localCreatorName: 'Bram Van Dijk', flagshipCity: 'Amsterdam', channelTitleExample: 'Bram Van Dijk · Amsterdam Pro' },

  // Asie & Moyen-Orient
  CN: { countryName: 'Chine', localCreatorName: 'Wei Chen', flagshipCity: 'Shanghai', channelTitleExample: 'Wei Chen · Shanghai Sélection' },
  JP: { countryName: 'Japon', localCreatorName: 'Kenji Sato', flagshipCity: 'Tokyo', channelTitleExample: 'Kenji Sato · Tokyo Showcase' },
  KR: { countryName: 'Corée du Sud', localCreatorName: 'Min-jun Park', flagshipCity: 'Séoul', channelTitleExample: 'Min-jun Park · Séoul Spotlight' },
  IN: { countryName: 'Inde', localCreatorName: 'Aarav Sharma', flagshipCity: 'Mumbai', channelTitleExample: 'Aarav Sharma · Mumbai Spotlight' },
  AE: { countryName: 'Émirats Arabes Unis', localCreatorName: 'Tariq Al Mansoor', flagshipCity: 'Dubaï', channelTitleExample: 'Tariq Al Mansoor · Dubaï Business' },
  SA: { countryName: 'Arabie Saoudite', localCreatorName: 'Faisal Al Harbi', flagshipCity: 'Riyad', channelTitleExample: 'Faisal Al Harbi · Riyad Business' },
  TR: { countryName: 'Turquie', localCreatorName: 'Emre Yılmaz', flagshipCity: 'Istanbul', channelTitleExample: 'Emre Yılmaz · Istanbul Pro' },

  // Amériques & Océanie
  CA: { countryName: 'Canada', localCreatorName: 'Sarah Tremblay', flagshipCity: 'Montréal', channelTitleExample: 'Sarah Tremblay · Montréal Pro' },
  US: { countryName: 'États-Unis', localCreatorName: 'Daniel Carter', flagshipCity: 'New York', channelTitleExample: 'Daniel Carter · New York Showcase' },
  BR: { countryName: 'Brésil', localCreatorName: 'Rafael Souza', flagshipCity: 'São Paulo', channelTitleExample: 'Rafael Souza · São Paulo Pro' },
  MX: { countryName: 'Mexique', localCreatorName: 'Mateo Hernández', flagshipCity: 'Mexico', channelTitleExample: 'Mateo Hernández · CDMX Showcase' },
  HT: { countryName: 'Haïti', localCreatorName: 'Jean-Baptiste Pierre', flagshipCity: 'Port-au-Prince', channelTitleExample: 'Jean-Baptiste Pierre · Haïti Pro' },
  AU: { countryName: 'Australie', localCreatorName: 'Liam Mitchell', flagshipCity: 'Sydney', channelTitleExample: 'Liam Mitchell · Sydney Showcase' },
};

const CONTINENT_FALLBACK_NAMES: Record<ContinentId, string> = {
  africa: 'David Kaboré',
  europe: 'Claire Laurent',
  americas: 'Alex Rivera',
  asia_middle_east: 'Ray Lin',
  oceania: 'Ethan Parker',
};

const LEGACY_AMBIGUOUS_PATTERN = /bons\s*plans/i;

export function getCulturalPersonaForCountry(countryCode?: string | null): CulturalPersonaMeta {
  const cc = String(countryCode || 'BJ').trim().toUpperCase();
  const exact = CULTURAL_PERSONAS[cc];
  if (exact) {
    return { countryCode: cc, ...exact };
  }

  const catalogRow = COUNTRY_PREFIX_CATALOG.find((c) => c.countryCode === cc);
  const countryName = catalogRow?.countryName || cc || 'International';
  const continent: ContinentId = catalogRow?.continent || 'africa';
  const localCreatorName = CONTINENT_FALLBACK_NAMES[continent];
  return {
    countryCode: cc,
    countryName,
    localCreatorName,
    flagshipCity: countryName,
    channelTitleExample: `${localCreatorName} · ${countryName} Pro`,
  };
}

export function resolveCulturalContext(opts: {
  countryCode?: string | null;
  city?: string | null;
  publicName?: string | null;
}): {
  countryCode: string;
  countryName: string;
  flagshipCity: string;
  activeCity: string;
  localCreatorName: string;
  displayCreatorName: string;
  headerBadgeName: string;
} {
  const persona = getCulturalPersonaForCountry(opts.countryCode);
  const cleanCity = String(opts.city || '').trim();
  const activeCity = cleanCity || persona.flagshipCity;

  const rawName = String(opts.publicName || '').trim();
  const isGenericOrLegacy =
    !rawName ||
    rawName === 'Mon Audience' ||
    rawName === 'Créateur WhatsAds' ||
    LEGACY_AMBIGUOUS_PATTERN.test(rawName);

  const displayCreatorName = isGenericOrLegacy
    ? `${persona.localCreatorName} · ${activeCity}`
    : rawName;

  const hasCityAlready = displayCreatorName.toLowerCase().includes(activeCity.toLowerCase());
  const headerBadgeName = hasCityAlready
    ? displayCreatorName
    : `${displayCreatorName} · ${activeCity}`;

  return {
    countryCode: persona.countryCode,
    countryName: persona.countryName,
    flagshipCity: persona.flagshipCity,
    activeCity,
    localCreatorName: persona.localCreatorName,
    displayCreatorName,
    headerBadgeName,
  };
}

export function buildStatusTestCopy(opts: {
  countryCode?: string | null;
  city?: string | null;
  publicName?: string | null;
  calibrationUrl?: string | null;
}) {
  const ctx = resolveCulturalContext(opts);
  const shortUrl = opts.calibrationUrl ? opts.calibrationUrl.replace(/^https?:\/\//i, '') : '';

  return {
    ...ctx,
    badgeLabel: 'WHATSADS · SONDAGE RÉSEAU',
    headline: `Depuis quelle ville voyez-vous mon statut aujourd’hui ?`,
    subtitle: `Confirmez votre pays en 1 clic anonyme (2 sec) pour recevoir nos meilleures offres vérifiées à ${ctx.activeCity} et à l’international.`,
    ctaButtonLabel: 'CONFIRMER MA VILLE EN 1 CLIC  ↓',
    ctaButtonPreviewLabel: 'Confirmer ma ville en 1 clic ↓',
    shareText: opts.calibrationUrl
      ? `👋 Salut la communauté ${ctx.activeCity} (${ctx.countryName}) et diaspora !\nDites-moi en 1 clic (100% anonyme, 2 sec) depuis quelle ville ou pays vous suivez mes statuts pour que je vous partage des opportunités fiables et adaptées :\n${opts.calibrationUrl}`
      : '',
    shortUrl,
  };
}
