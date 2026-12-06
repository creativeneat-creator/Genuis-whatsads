export interface CatalogOption {
  value: string;
  label: string;
}

export type ContinentId = 'africa' | 'europe' | 'americas' | 'asia_middle_east' | 'oceania';

export interface ContinentMeta {
  id: ContinentId;
  label: string;
  shortLabel: string;
  recommendedChannels: string[];
  marketNote: string;
}

export interface RegionalPackMeta {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  countryCodes: string[];
}

export interface CountryPrefixOption {
  countryCode: string;
  countryName: string;
  prefix: string;
  label: string;
  priority?: boolean;
  continent: ContinentId;
  subregion: string;
  recommendedLanguages: string[];
}

export const CONTINENT_CATALOG: ContinentMeta[] = [
  {
    id: 'africa',
    label: 'Afrique',
    shortLabel: 'Afrique',
    recommendedChannels: ['Statut WhatsApp', 'Chaîne WhatsApp', 'TikTok'],
    marketNote: 'Très fort engagement sur Statuts WhatsApp (P3 Escrow) et TikTok 9:16 avec Mobile Money local.',
  },
  {
    id: 'europe',
    label: 'Europe',
    shortLabel: 'Europe',
    recommendedChannels: ['TikTok', 'Instagram', 'YouTube Power-Boost'],
    marketNote: 'Forte audience diaspora et créateurs multi-réseaux ; idéal pour e-commerce, services digitaux et notoriété.',
  },
  {
    id: 'americas',
    label: 'Amériques',
    shortLabel: 'Amériques',
    recommendedChannels: ['YouTube Power-Boost', 'Instagram', 'TikTok'],
    marketNote: 'Pouvoir d’achat élevé et fort trafic vidéo/social sur les communautés francophones, anglophones et latinos.',
  },
  {
    id: 'asia_middle_east',
    label: 'Asie & Moyen-Orient',
    shortLabel: 'Asie / MO',
    recommendedChannels: ['Telegram', 'TikTok', 'Instagram'],
    marketNote: 'Canaux Telegram et formats vidéo courts très réactifs pour la tech, le commerce et les offres B2B.',
  },
  {
    id: 'oceania',
    label: 'Océanie',
    shortLabel: 'Océanie',
    recommendedChannels: ['YouTube Power-Boost', 'Instagram', 'Web & Médias'],
    marketNote: 'Marché anglophone mature adapté au trafic qualifié, au CPL et à la notoriété de marque.',
  },
];

export const REGIONAL_COUNTRY_PACKS: RegionalPackMeta[] = [
  {
    id: 'uemoa',
    label: 'Zone UEMOA (FCFA)',
    shortLabel: 'UEMOA',
    description: '8 marchés Afrique de l’Ouest partageant le FCFA XOF',
    countryCodes: ['BJ', 'CI', 'TG', 'SN', 'BF', 'ML', 'NE', 'GW'],
  },
  {
    id: 'cemac',
    label: 'Zone CEMAC (FCFA)',
    shortLabel: 'CEMAC',
    description: '6 marchés Afrique Centrale (FCFA XAF)',
    countryCodes: ['CM', 'GA', 'CG', 'TD', 'CF', 'GQ'],
  },
  {
    id: 'diaspora_fr_na',
    label: 'Diaspora FR · BE · CA · US',
    shortLabel: 'Diaspora',
    description: 'Audiences francophones & internationales à fort pouvoir d’achat',
    countryCodes: ['FR', 'BE', 'CA', 'US'],
  },
  {
    id: 'maghreb',
    label: 'Maghreb',
    shortLabel: 'Maghreb',
    description: 'Maroc, Algérie et Tunisie',
    countryCodes: ['MA', 'DZ', 'TN'],
  },
  {
    id: 'anglophone_africa',
    label: 'Afrique Anglophone',
    shortLabel: 'Afrique EN',
    description: 'Nigéria, Ghana, Kenya et Afrique du Sud',
    countryCodes: ['NG', 'GH', 'KE', 'ZA'],
  },
];

type RawCountryTuple = [
  code: string,
  name: string,
  prefix: string,
  continent: ContinentId,
  subregion: string,
  recommendedLanguages: string[],
  priority?: boolean,
];

const RAW_COUNTRIES: RawCountryTuple[] = [
  // Marchés prioritaires WhatsAds (Afrique de l'Ouest, Centrale & Diaspora)
  ['BJ', 'Bénin', '+229', 'africa', 'Afrique de l’Ouest (UEMOA)', ['fr', 'fon', 'yoruba'], true],
  ['CI', "Côte d'Ivoire", '+225', 'africa', 'Afrique de l’Ouest (UEMOA)', ['fr', 'dioula'], true],
  ['TG', 'Togo', '+228', 'africa', 'Afrique de l’Ouest (UEMOA)', ['fr', 'ewe', 'mina'], true],
  ['SN', 'Sénégal', '+221', 'africa', 'Afrique de l’Ouest (UEMOA)', ['fr', 'wolof'], true],
  ['BF', 'Burkina Faso', '+226', 'africa', 'Afrique de l’Ouest (UEMOA)', ['fr', 'dioula'], true],
  ['ML', 'Mali', '+223', 'africa', 'Afrique de l’Ouest (UEMOA)', ['fr'], true],
  ['NE', 'Niger', '+227', 'africa', 'Afrique de l’Ouest (UEMOA)', ['fr'], true],
  ['CM', 'Cameroun', '+237', 'africa', 'Afrique Centrale (CEMAC)', ['fr', 'en'], true],
  ['GA', 'Gabon', '+241', 'africa', 'Afrique Centrale (CEMAC)', ['fr'], true],
  ['CD', 'RD Congo', '+243', 'africa', 'Afrique Centrale', ['fr'], true],
  ['FR', 'France', '+33', 'europe', 'Europe de l’Ouest', ['fr'], true],
  ['CA', 'Canada', '+1', 'americas', 'Amérique du Nord', ['fr', 'en'], true],
  ['US', 'États-Unis', '+1', 'americas', 'Amérique du Nord', ['en', 'es'], true],
  ['GN', 'Guinée', '+224', 'africa', 'Afrique de l’Ouest', ['fr'], true],
  ['NG', 'Nigéria', '+234', 'africa', 'Afrique de l’Ouest', ['en', 'yoruba'], true],
  ['GH', 'Ghana', '+233', 'africa', 'Afrique de l’Ouest', ['en', 'ewe'], true],
  ['MA', 'Maroc', '+212', 'africa', 'Afrique du Nord', ['ar', 'fr'], true],

  // Catalogue international complet (A–Z)
  ['AF', 'Afghanistan', '+93', 'asia_middle_east', 'Asie du Sud & Centrale', ['en']],
  ['ZA', 'Afrique du Sud', '+27', 'africa', 'Afrique Australe', ['en']],
  ['AL', 'Albanie', '+355', 'europe', 'Europe du Sud', ['en']],
  ['DZ', 'Algérie', '+213', 'africa', 'Afrique du Nord', ['ar', 'fr']],
  ['DE', 'Allemagne', '+49', 'europe', 'Europe de l’Ouest', ['en', 'fr']],
  ['AD', 'Andorre', '+376', 'europe', 'Europe du Sud', ['fr', 'es']],
  ['AO', 'Angola', '+244', 'africa', 'Afrique Australe', ['fr', 'en']],
  ['AG', 'Antigua-et-Barbuda', '+1268', 'americas', 'Caraïbes', ['en']],
  ['SA', 'Arabie saoudite', '+966', 'asia_middle_east', 'Moyen-Orient', ['ar', 'en']],
  ['AR', 'Argentine', '+54', 'americas', 'Amérique du Sud', ['es']],
  ['AM', 'Arménie', '+374', 'asia_middle_east', 'Caucase & Asie Occidentale', ['en']],
  ['AU', 'Australie', '+61', 'oceania', 'Océanie', ['en']],
  ['AT', 'Autriche', '+43', 'europe', 'Europe Centrale', ['en']],
  ['AZ', 'Azerbaïdjan', '+994', 'asia_middle_east', 'Caucase & Asie Occidentale', ['en']],
  ['BS', 'Bahamas', '+1242', 'americas', 'Caraïbes', ['en']],
  ['BH', 'Bahreïn', '+973', 'asia_middle_east', 'Moyen-Orient', ['ar', 'en']],
  ['BD', 'Bangladesh', '+880', 'asia_middle_east', 'Asie du Sud', ['en']],
  ['BB', 'Barbade', '+1246', 'americas', 'Caraïbes', ['en']],
  ['BE', 'Belgique', '+32', 'europe', 'Europe de l’Ouest', ['fr', 'en']],
  ['BZ', 'Belize', '+501', 'americas', 'Amérique Centrale', ['en', 'es']],
  ['BT', 'Bhoutan', '+975', 'asia_middle_east', 'Asie du Sud', ['en']],
  ['BY', 'Biélorussie', '+375', 'europe', 'Europe de l’Est', ['en']],
  ['BO', 'Bolivie', '+591', 'americas', 'Amérique du Sud', ['es']],
  ['BA', 'Bosnie-Herzégovine', '+387', 'europe', 'Europe du Sud', ['en']],
  ['BW', 'Botswana', '+267', 'africa', 'Afrique Australe', ['en']],
  ['BR', 'Brésil', '+55', 'americas', 'Amérique du Sud', ['es', 'en']],
  ['BN', 'Brunei', '+673', 'asia_middle_east', 'Asie du Sud-Est', ['en']],
  ['BG', 'Bulgarie', '+359', 'europe', 'Europe de l’Est', ['en']],
  ['BI', 'Burundi', '+257', 'africa', 'Afrique de l’Est', ['fr']],
  ['KH', 'Cambodge', '+855', 'asia_middle_east', 'Asie du Sud-Est', ['en', 'fr']],
  ['CV', 'Cap-Vert', '+238', 'africa', 'Afrique de l’Ouest', ['fr', 'en']],
  ['CL', 'Chili', '+56', 'americas', 'Amérique du Sud', ['es']],
  ['CN', 'Chine', '+86', 'asia_middle_east', 'Asie de l’Est', ['en']],
  ['CY', 'Chypre', '+357', 'europe', 'Europe du Sud', ['en']],
  ['CO', 'Colombie', '+57', 'americas', 'Amérique du Sud', ['es']],
  ['KM', 'Comores', '+269', 'africa', 'Afrique de l’Est', ['fr', 'ar']],
  ['CG', 'Congo-Brazzaville', '+242', 'africa', 'Afrique Centrale (CEMAC)', ['fr']],
  ['KP', 'Corée du Nord', '+850', 'asia_middle_east', 'Asie de l’Est', ['en']],
  ['KR', 'Corée du Sud', '+82', 'asia_middle_east', 'Asie de l’Est', ['en']],
  ['CR', 'Costa Rica', '+506', 'americas', 'Amérique Centrale', ['es']],
  ['HR', 'Croatie', '+385', 'europe', 'Europe du Sud', ['en']],
  ['CU', 'Cuba', '+53', 'americas', 'Caraïbes', ['es']],
  ['DK', 'Danemark', '+45', 'europe', 'Europe du Nord', ['en']],
  ['DJ', 'Djibouti', '+253', 'africa', 'Afrique de l’Est', ['fr', 'ar']],
  ['DM', 'Dominique', '+1767', 'americas', 'Caraïbes', ['en']],
  ['EG', 'Égypte', '+20', 'africa', 'Afrique du Nord', ['ar', 'en']],
  ['AE', 'Émirats arabes unis', '+971', 'asia_middle_east', 'Moyen-Orient', ['ar', 'en']],
  ['EC', 'Équateur', '+593', 'americas', 'Amérique du Sud', ['es']],
  ['ER', 'Érythrée', '+291', 'africa', 'Afrique de l’Est', ['en', 'ar']],
  ['ES', 'Espagne', '+34', 'europe', 'Europe du Sud', ['es', 'fr']],
  ['EE', 'Estonie', '+372', 'europe', 'Europe du Nord', ['en']],
  ['SZ', 'Eswatini', '+268', 'africa', 'Afrique Australe', ['en']],
  ['ET', 'Éthiopie', '+251', 'africa', 'Afrique de l’Est', ['en']],
  ['FJ', 'Fidji', '+679', 'oceania', 'Océanie', ['en']],
  ['FI', 'Finlande', '+358', 'europe', 'Europe du Nord', ['en']],
  ['GM', 'Gambie', '+220', 'africa', 'Afrique de l’Ouest', ['en', 'wolof']],
  ['GE', 'Géorgie', '+995', 'asia_middle_east', 'Caucase & Asie Occidentale', ['en']],
  ['GR', 'Grèce', '+30', 'europe', 'Europe du Sud', ['en']],
  ['GD', 'Grenade', '+1473', 'americas', 'Caraïbes', ['en']],
  ['GT', 'Guatemala', '+502', 'americas', 'Amérique Centrale', ['es']],
  ['GQ', 'Guinée équatoriale', '+240', 'africa', 'Afrique Centrale (CEMAC)', ['es', 'fr']],
  ['GW', 'Guinée-Bissau', '+245', 'africa', 'Afrique de l’Ouest (UEMOA)', ['fr', 'en']],
  ['GY', 'Guyana', '+592', 'americas', 'Amérique du Sud', ['en']],
  ['HT', 'Haïti', '+509', 'americas', 'Caraïbes', ['fr']],
  ['HN', 'Honduras', '+504', 'americas', 'Amérique Centrale', ['es']],
  ['HK', 'Hong Kong', '+852', 'asia_middle_east', 'Asie de l’Est', ['en']],
  ['HU', 'Hongrie', '+36', 'europe', 'Europe Centrale', ['en']],
  ['IN', 'Inde', '+91', 'asia_middle_east', 'Asie du Sud', ['en']],
  ['ID', 'Indonésie', '+62', 'asia_middle_east', 'Asie du Sud-Est', ['en']],
  ['IQ', 'Irak', '+964', 'asia_middle_east', 'Moyen-Orient', ['ar']],
  ['IR', 'Iran', '+98', 'asia_middle_east', 'Moyen-Orient', ['en']],
  ['IE', 'Irlande', '+353', 'europe', 'Europe du Nord', ['en']],
  ['IS', 'Islande', '+354', 'europe', 'Europe du Nord', ['en']],
  ['IL', 'Israël', '+972', 'asia_middle_east', 'Moyen-Orient', ['en']],
  ['IT', 'Italie', '+39', 'europe', 'Europe du Sud', ['en', 'fr']],
  ['JM', 'Jamaïque', '+1876', 'americas', 'Caraïbes', ['en']],
  ['JP', 'Japon', '+81', 'asia_middle_east', 'Asie de l’Est', ['en']],
  ['JO', 'Jordanie', '+962', 'asia_middle_east', 'Moyen-Orient', ['ar', 'en']],
  ['KZ', 'Kazakhstan', '+7', 'asia_middle_east', 'Asie Centrale', ['en']],
  ['KE', 'Kenya', '+254', 'africa', 'Afrique de l’Est', ['en']],
  ['KG', 'Kirghizistan', '+996', 'asia_middle_east', 'Asie Centrale', ['en']],
  ['KI', 'Kiribati', '+686', 'oceania', 'Océanie', ['en']],
  ['XK', 'Kosovo', '+383', 'europe', 'Europe du Sud', ['en']],
  ['KW', 'Koweït', '+965', 'asia_middle_east', 'Moyen-Orient', ['ar', 'en']],
  ['LA', 'Laos', '+856', 'asia_middle_east', 'Asie du Sud-Est', ['en', 'fr']],
  ['LS', 'Lesotho', '+266', 'africa', 'Afrique Australe', ['en']],
  ['LV', 'Lettonie', '+371', 'europe', 'Europe du Nord', ['en']],
  ['LB', 'Liban', '+961', 'asia_middle_east', 'Moyen-Orient', ['ar', 'fr', 'en']],
  ['LR', 'Libéria', '+231', 'africa', 'Afrique de l’Ouest', ['en']],
  ['LY', 'Libye', '+218', 'africa', 'Afrique du Nord', ['ar']],
  ['LI', 'Liechtenstein', '+423', 'europe', 'Europe Centrale', ['fr', 'en']],
  ['LT', 'Lituanie', '+370', 'europe', 'Europe du Nord', ['en']],
  ['LU', 'Luxembourg', '+352', 'europe', 'Europe de l’Ouest', ['fr', 'en']],
  ['MO', 'Macao', '+853', 'asia_middle_east', 'Asie de l’Est', ['en']],
  ['MK', 'Macédoine du Nord', '+389', 'europe', 'Europe du Sud', ['en']],
  ['MG', 'Madagascar', '+261', 'africa', 'Afrique de l’Est', ['fr']],
  ['MY', 'Malaisie', '+60', 'asia_middle_east', 'Asie du Sud-Est', ['en']],
  ['MW', 'Malawi', '+265', 'africa', 'Afrique Australe', ['en']],
  ['MV', 'Maldives', '+960', 'asia_middle_east', 'Asie du Sud', ['en']],
  ['MT', 'Malte', '+356', 'europe', 'Europe du Sud', ['en']],
  ['MH', 'Îles Marshall', '+692', 'oceania', 'Océanie', ['en']],
  ['MU', 'Maurice', '+230', 'africa', 'Afrique de l’Est', ['fr', 'en']],
  ['MR', 'Mauritanie', '+222', 'africa', 'Afrique de l’Ouest', ['ar', 'fr']],
  ['MX', 'Mexique', '+52', 'americas', 'Amérique du Nord', ['es', 'en']],
  ['FM', 'Micronésie', '+691', 'oceania', 'Océanie', ['en']],
  ['MD', 'Moldavie', '+373', 'europe', 'Europe de l’Est', ['fr', 'en']],
  ['MC', 'Monaco', '+377', 'europe', 'Europe de l’Ouest', ['fr']],
  ['MN', 'Mongolie', '+976', 'asia_middle_east', 'Asie de l’Est', ['en']],
  ['ME', 'Monténégro', '+382', 'europe', 'Europe du Sud', ['en']],
  ['MZ', 'Mozambique', '+258', 'africa', 'Afrique Australe', ['en']],
  ['MM', 'Myanmar', '+95', 'asia_middle_east', 'Asie du Sud-Est', ['en']],
  ['NA', 'Namibie', '+264', 'africa', 'Afrique Australe', ['en']],
  ['NR', 'Nauru', '+674', 'oceania', 'Océanie', ['en']],
  ['NP', 'Népal', '+977', 'asia_middle_east', 'Asie du Sud', ['en']],
  ['NI', 'Nicaragua', '+505', 'americas', 'Amérique Centrale', ['es']],
  ['NO', 'Norvège', '+47', 'europe', 'Europe du Nord', ['en']],
  ['NZ', 'Nouvelle-Zélande', '+64', 'oceania', 'Océanie', ['en']],
  ['OM', 'Oman', '+968', 'asia_middle_east', 'Moyen-Orient', ['ar', 'en']],
  ['UG', 'Ouganda', '+256', 'africa', 'Afrique de l’Est', ['en']],
  ['UZ', 'Ouzbékistan', '+998', 'asia_middle_east', 'Asie Centrale', ['en']],
  ['PK', 'Pakistan', '+92', 'asia_middle_east', 'Asie du Sud', ['en']],
  ['PW', 'Palaos', '+680', 'oceania', 'Océanie', ['en']],
  ['PS', 'Palestine', '+970', 'asia_middle_east', 'Moyen-Orient', ['ar']],
  ['PA', 'Panama', '+507', 'americas', 'Amérique Centrale', ['es']],
  ['PG', 'Papouasie-Nouvelle-Guinée', '+675', 'oceania', 'Océanie', ['en']],
  ['PY', 'Paraguay', '+595', 'americas', 'Amérique du Sud', ['es']],
  ['NL', 'Pays-Bas', '+31', 'europe', 'Europe de l’Ouest', ['en']],
  ['PE', 'Pérou', '+51', 'americas', 'Amérique du Sud', ['es']],
  ['PH', 'Philippines', '+63', 'asia_middle_east', 'Asie du Sud-Est', ['en']],
  ['PL', 'Pologne', '+48', 'europe', 'Europe Centrale', ['en']],
  ['PT', 'Portugal', '+351', 'europe', 'Europe du Sud', ['en', 'es']],
  ['QA', 'Qatar', '+974', 'asia_middle_east', 'Moyen-Orient', ['ar', 'en']],
  ['CF', 'République centrafricaine', '+236', 'africa', 'Afrique Centrale (CEMAC)', ['fr']],
  ['DO', 'République dominicaine', '+1809', 'americas', 'Caraïbes', ['es']],
  ['CZ', 'Tchéquie', '+420', 'europe', 'Europe Centrale', ['en']],
  ['RO', 'Roumanie', '+40', 'europe', 'Europe de l’Est', ['fr', 'en']],
  ['GB', 'Royaume-Uni', '+44', 'europe', 'Europe du Nord', ['en']],
  ['RU', 'Russie', '+7', 'europe', 'Europe de l’Est', ['en']],
  ['RW', 'Rwanda', '+250', 'africa', 'Afrique de l’Est', ['fr', 'en']],
  ['KN', 'Saint-Kitts-et-Nevis', '+1869', 'americas', 'Caraïbes', ['en']],
  ['VC', 'Saint-Vincent-et-les-Grenadines', '+1784', 'americas', 'Caraïbes', ['en']],
  ['LC', 'Sainte-Lucie', '+1758', 'americas', 'Caraïbes', ['en', 'fr']],
  ['SM', 'Saint-Marin', '+378', 'europe', 'Europe du Sud', ['en']],
  ['SB', 'Îles Salomon', '+677', 'oceania', 'Océanie', ['en']],
  ['SV', 'Salvador', '+503', 'americas', 'Amérique Centrale', ['es']],
  ['WS', 'Samoa', '+685', 'oceania', 'Océanie', ['en']],
  ['ST', 'Sao Tomé-et-Principe', '+239', 'africa', 'Afrique Centrale', ['fr']],
  ['RS', 'Serbie', '+381', 'europe', 'Europe du Sud', ['en']],
  ['SC', 'Seychelles', '+248', 'africa', 'Afrique de l’Est', ['fr', 'en']],
  ['SL', 'Sierra Leone', '+232', 'africa', 'Afrique de l’Ouest', ['en']],
  ['SG', 'Singapour', '+65', 'asia_middle_east', 'Asie du Sud-Est', ['en']],
  ['SK', 'Slovaquie', '+421', 'europe', 'Europe Centrale', ['en']],
  ['SI', 'Slovénie', '+386', 'europe', 'Europe Centrale', ['en']],
  ['SO', 'Somalie', '+252', 'africa', 'Afrique de l’Est', ['ar', 'en']],
  ['SD', 'Soudan', '+249', 'africa', 'Afrique du Nord', ['ar', 'en']],
  ['SS', 'Soudan du Sud', '+211', 'africa', 'Afrique de l’Est', ['en']],
  ['LK', 'Sri Lanka', '+94', 'asia_middle_east', 'Asie du Sud', ['en']],
  ['SE', 'Suède', '+46', 'europe', 'Europe du Nord', ['en']],
  ['CH', 'Suisse', '+41', 'europe', 'Europe de l’Ouest', ['fr', 'en']],
  ['SR', 'Suriname', '+597', 'americas', 'Amérique du Sud', ['en']],
  ['SY', 'Syrie', '+963', 'asia_middle_east', 'Moyen-Orient', ['ar']],
  ['TJ', 'Tadjikistan', '+992', 'asia_middle_east', 'Asie Centrale', ['en']],
  ['TW', 'Taïwan', '+886', 'asia_middle_east', 'Asie de l’Est', ['en']],
  ['TZ', 'Tanzanie', '+255', 'africa', 'Afrique de l’Est', ['en']],
  ['TD', 'Tchad', '+235', 'africa', 'Afrique Centrale (CEMAC)', ['fr', 'ar']],
  ['TH', 'Thaïlande', '+66', 'asia_middle_east', 'Asie du Sud-Est', ['en']],
  ['TL', 'Timor oriental', '+670', 'asia_middle_east', 'Asie du Sud-Est', ['en']],
  ['TO', 'Tonga', '+676', 'oceania', 'Océanie', ['en']],
  ['TT', 'Trinité-et-Tobago', '+1868', 'americas', 'Caraïbes', ['en']],
  ['TN', 'Tunisie', '+216', 'africa', 'Afrique du Nord', ['ar', 'fr']],
  ['TM', 'Turkménistan', '+993', 'asia_middle_east', 'Asie Centrale', ['en']],
  ['TR', 'Turquie', '+90', 'asia_middle_east', 'Moyen-Orient & Anatolie', ['en']],
  ['TV', 'Tuvalu', '+688', 'oceania', 'Océanie', ['en']],
  ['UA', 'Ukraine', '+380', 'europe', 'Europe de l’Est', ['en']],
  ['UY', 'Uruguay', '+598', 'americas', 'Amérique du Sud', ['es']],
  ['VU', 'Vanuatu', '+678', 'oceania', 'Océanie', ['fr', 'en']],
  ['VA', 'Vatican', '+379', 'europe', 'Europe du Sud', ['fr', 'en']],
  ['VE', 'Venezuela', '+58', 'americas', 'Amérique du Sud', ['es']],
  ['VN', 'Viêt Nam', '+84', 'asia_middle_east', 'Asie du Sud-Est', ['en', 'fr']],
  ['YE', 'Yémen', '+967', 'asia_middle_east', 'Moyen-Orient', ['ar']],
  ['ZM', 'Zambie', '+260', 'africa', 'Afrique Australe', ['en']],
  ['ZW', 'Zimbabwe', '+263', 'africa', 'Afrique Australe', ['en']],
];

export const COUNTRY_PREFIX_CATALOG: CountryPrefixOption[] = RAW_COUNTRIES.map(
  ([countryCode, countryName, prefix, continent, subregion, recommendedLanguages, priority]) => ({
    countryCode,
    countryName,
    prefix,
    label: `${prefix} (${countryName})`,
    priority: Boolean(priority),
    continent,
    subregion,
    recommendedLanguages,
  })
);

export const PRIORITY_COUNTRIES = COUNTRY_PREFIX_CATALOG.filter((c) => c.priority);
export const OTHER_COUNTRIES = COUNTRY_PREFIX_CATALOG.filter((c) => !c.priority);

export function getCountryMeta(countryCode?: string | null): CountryPrefixOption | undefined {
  const code = String(countryCode || '').toUpperCase().trim();
  return COUNTRY_PREFIX_CATALOG.find((c) => c.countryCode === code);
}

export function getContinentMeta(continentId: ContinentId): ContinentMeta {
  return CONTINENT_CATALOG.find((c) => c.id === continentId) || CONTINENT_CATALOG[0];
}

export function getDefaultPrefixForCountry(countryCode?: string | null): string {
  const code = String(countryCode || 'BJ').toUpperCase();
  return COUNTRY_PREFIX_CATALOG.find((c) => c.countryCode === code)?.prefix ?? '+229';
}

export function prefixToCountryCode(prefixOrCode: string): string | null {
  const clean = String(prefixOrCode || '').trim();
  const byPrefix = COUNTRY_PREFIX_CATALOG.find((c) => c.prefix === clean);
  if (byPrefix) return byPrefix.countryCode;
  const byCode = COUNTRY_PREFIX_CATALOG.find((c) => c.countryCode.toLowerCase() === clean.toLowerCase());
  return byCode ? byCode.countryCode : null;
}

export type LanguageGroupId =
  | 'global'
  | 'africa_west_central'
  | 'africa_east_south'
  | 'mena'
  | 'americas_diaspora'
  | 'asia_oceania';

export interface LanguageGroupMeta {
  id: LanguageGroupId;
  label: string;
  shortLabel: string;
  description: string;
}

export interface LanguageOption extends CatalogOption {
  value: string;
  label: string;
  nativeName: string;
  groupId: LanguageGroupId;
  commonInCountries: string[];
  strategicAdvice: string;
  priority?: boolean;
}

export const LANGUAGE_GROUPS: LanguageGroupMeta[] = [
  {
    id: 'global',
    label: 'Langues Véhiculaires & Internationales',
    shortLabel: 'Mondiales',
    description: 'Grandes langues de diffusion internationale pour portée large et B2B',
  },
  {
    id: 'africa_west_central',
    label: 'Afrique de l’Ouest & Centrale',
    shortLabel: 'Ouest & Centrale',
    description: 'Langues locales à fort ancrage émotionnel et taux de conversion élevé sur WhatsApp',
  },
  {
    id: 'africa_east_south',
    label: 'Afrique de l’Est, Australe & Océan Indien',
    shortLabel: 'Est & Australe',
    description: 'Swahili, Amharique, Zoulou et langues d’Afrique orientale et australe',
  },
  {
    id: 'mena',
    label: 'Afrique du Nord & Moyen-Orient',
    shortLabel: 'Maghreb / MO',
    description: 'Dialectes maghrébins, Tamazight, Turc et langues du Moyen-Orient',
  },
  {
    id: 'americas_diaspora',
    label: 'Amériques, Caraïbes & Créoles',
    shortLabel: 'Caraïbes / Diaspora',
    description: 'Créoles antillais, haïtien et langues régionales des Amériques',
  },
  {
    id: 'asia_oceania',
    label: 'Asie & Océanie',
    shortLabel: 'Asie / Océanie',
    description: 'Marchés asiatiques dynamiques pour e-commerce et tech',
  },
];

export const LANGUAGE_CATALOG: LanguageOption[] = [
  // 1. Langues globales & internationales
  {
    value: 'fr',
    label: 'Français',
    nativeName: 'Français',
    groupId: 'global',
    commonInCountries: ['BJ', 'CI', 'SN', 'TG', 'BF', 'ML', 'NE', 'CM', 'GA', 'CD', 'FR', 'CA', 'BE', 'CH', 'GN', 'CG'],
    strategicAdvice: 'Langue officielle majeure. Idéal pour bannières écrites, catalogues e-commerce et audiences polyglottes.',
    priority: true,
  },
  {
    value: 'en',
    label: 'Anglais',
    nativeName: 'English',
    groupId: 'global',
    commonInCountries: ['US', 'GB', 'CA', 'NG', 'GH', 'KE', 'ZA', 'RW', 'UG', 'AU', 'IN'],
    strategicAdvice: 'Portée internationale maximale. Recommandé pour offres tech, finance, e-commerce transfrontalier et B2B.',
    priority: true,
  },
  {
    value: 'ar',
    label: 'Arabe standard',
    nativeName: 'العربية',
    groupId: 'global',
    commonInCountries: ['MA', 'DZ', 'TN', 'EG', 'AE', 'SA', 'QA', 'LB', 'JO', 'TD', 'MR'],
    strategicAdvice: 'Idéal pour l’Afrique du Nord et le Moyen-Orient. Fort engagement sur Stories et messages directs.',
    priority: true,
  },
  {
    value: 'es',
    label: 'Espagnol',
    nativeName: 'Español',
    groupId: 'global',
    commonInCountries: ['ES', 'MX', 'AR', 'CO', 'CL', 'PE', 'GQ', 'US'],
    strategicAdvice: 'Grande portée latino-américaine et ibérique. Très fort taux d’interaction sur TikTok et WhatsApp.',
    priority: true,
  },
  {
    value: 'pt',
    label: 'Portugais',
    nativeName: 'Português',
    groupId: 'global',
    commonInCountries: ['BR', 'PT', 'AO', 'MZ', 'CV', 'GW', 'ST'],
    strategicAdvice: 'Essentiel pour le Brésil, l’Angola et le Mozambique. Privilégier les visuels dynamiques et vidéos courtes.',
    priority: true,
  },
  {
    value: 'de',
    label: 'Allemand',
    nativeName: 'Deutsch',
    groupId: 'global',
    commonInCountries: ['DE', 'AT', 'CH', 'LU'],
    strategicAdvice: 'Marché européen à fort pouvoir d’achat. Idéal pour bannières, CPL et services qualifiés.',
  },
  {
    value: 'it',
    label: 'Italien',
    nativeName: 'Italiano',
    groupId: 'global',
    commonInCountries: ['IT', 'CH'],
    strategicAdvice: 'Idéal pour le commerce de proximité, la mode et la diaspora en Europe.',
  },
  {
    value: 'zh',
    label: 'Mandarin (Chinois)',
    nativeName: '中文',
    groupId: 'global',
    commonInCountries: ['CN', 'TW', 'HK', 'SG', 'MY'],
    strategicAdvice: 'Recommandé pour les flux import/export, e-commerce grossiste et partenariats Asie-Afrique.',
  },
  {
    value: 'ru',
    label: 'Russe',
    nativeName: 'Русский',
    groupId: 'global',
    commonInCountries: ['RU', 'BY', 'KZ', 'KG', 'UA'],
    strategicAdvice: 'Recommandé pour les réseaux Telegram et campagnes transfrontalières.',
  },
  {
    value: 'hi',
    label: 'Hindi',
    nativeName: 'हिन्दी',
    groupId: 'global',
    commonInCountries: ['IN', 'MU', 'AE'],
    strategicAdvice: 'Idéal pour la communauté sud-asiatique et le commerce digital à fort volume.',
  },

  // 2. Afrique de l'Ouest & Centrale
  {
    value: 'fon',
    label: 'Fon',
    nativeName: 'Fɔngbe',
    groupId: 'africa_west_central',
    commonInCountries: ['BJ', 'TG'],
    strategicAdvice: 'Excellente conversion au Bénin (+45% en audio WhatsApp & vidéo TikTok). Recommandé face caméra ou vocal.',
    priority: true,
  },
  {
    value: 'yoruba',
    label: 'Yoruba',
    nativeName: 'Èdè Yorùbá',
    groupId: 'africa_west_central',
    commonInCountries: ['NG', 'BJ', 'TG'],
    strategicAdvice: 'Très puissant au Nigéria et Sud-Bénin. Fort impact commercial pour boutiques et produits grand public.',
    priority: true,
  },
  {
    value: 'mina',
    label: 'Mina / Gengbe',
    nativeName: 'Gɛ̀ngbè',
    groupId: 'africa_west_central',
    commonInCountries: ['TG', 'BJ'],
    strategicAdvice: 'Langue commerciale clé de Lomé et de la côte bénino-togolaise. Idéal pour promotions instantanées.',
    priority: true,
  },
  {
    value: 'wolof',
    label: 'Wolof',
    nativeName: 'Wolof',
    groupId: 'africa_west_central',
    commonInCountries: ['SN', 'GM'],
    strategicAdvice: 'Langue de référence au Sénégal. Taux de clics et mémorisation record en Statuts WhatsApp audio/vidéo.',
    priority: true,
  },
  {
    value: 'dioula',
    label: 'Dioula / Bambara',
    nativeName: 'Julakan / Bamanankan',
    groupId: 'africa_west_central',
    commonInCountries: ['CI', 'BF', 'ML', 'GN'],
    strategicAdvice: 'Langue véhiculaire majeure en Côte d’Ivoire, Burkina et Mali. Incontournable pour le commerce populaire.',
    priority: true,
  },
  {
    value: 'ewe',
    label: 'Éwé',
    nativeName: 'Èʋegbe',
    groupId: 'africa_west_central',
    commonInCountries: ['TG', 'GH', 'BJ'],
    strategicAdvice: 'Très fort engagement au Togo et Sud-Ghana. Privilégier les formats vidéo dynamiques.',
    priority: true,
  },
  {
    value: 'baoule',
    label: 'Baoulé',
    nativeName: 'Baule',
    groupId: 'africa_west_central',
    commonInCountries: ['CI'],
    strategicAdvice: 'Très fort ancrage en Côte d’Ivoire centrale. Excellent pour les offres de proximité et agroalimentaire.',
  },
  {
    value: 'hausa',
    label: 'Haoussa',
    nativeName: 'Harshen Hausa',
    groupId: 'africa_west_central',
    commonInCountries: ['NG', 'NE', 'GH', 'CM', 'TD'],
    strategicAdvice: 'Plus de 70 millions de locuteurs. Exceptionnel pour le commerce au Nigéria du Nord et Niger.',
    priority: true,
  },
  {
    value: 'fulfulde',
    label: 'Peul / Fulfulde',
    nativeName: 'Fulfulde / Pulaar',
    groupId: 'africa_west_central',
    commonInCountries: ['GN', 'SN', 'ML', 'BF', 'NE', 'CM', 'NG'],
    strategicAdvice: 'Communauté transfrontalière très fidèle. Recommandé en audio WhatsApp et témoignages authentiques.',
  },
  {
    value: 'lingala',
    label: 'Lingala',
    nativeName: 'Lingála',
    groupId: 'africa_west_central',
    commonInCountries: ['CD', 'CG', 'AO'],
    strategicAdvice: 'Langue culturelle et virale par excellence à Kinshasa et Brazzaville. Impact maximal sur TikTok et Stories.',
    priority: true,
  },
  {
    value: 'sango',
    label: 'Sango',
    nativeName: 'Sängö',
    groupId: 'africa_west_central',
    commonInCountries: ['CF', 'CD'],
    strategicAdvice: 'Langue nationale de Centrafrique. Essentiel pour toute communication de masse locale.',
  },
  {
    value: 'bamileke',
    label: 'Bamiléké (Ghomala, Medumba...)',
    nativeName: 'Ghomálá’ / Bamiléké',
    groupId: 'africa_west_central',
    commonInCountries: ['CM'],
    strategicAdvice: 'Fort réseau entrepreneurial et commercial au Cameroun. Idéal pour B2B, négoce et distribution.',
  },
  {
    value: 'duala',
    label: 'Duala',
    nativeName: 'Doo-álá',
    groupId: 'africa_west_central',
    commonInCountries: ['CM'],
    strategicAdvice: 'Langue côtière de Douala. Très efficace pour les événements, services urbains et loisirs.',
  },
  {
    value: 'moore',
    label: 'Mooré',
    nativeName: 'Mooré',
    groupId: 'africa_west_central',
    commonInCountries: ['BF'],
    strategicAdvice: 'Langue majoritaire au Burkina Faso. Incontournable pour toucher Ouagadougou et le plateau central.',
  },
  {
    value: 'djerma',
    label: 'Djerma / Zarma',
    nativeName: 'Zarmaciine',
    groupId: 'africa_west_central',
    commonInCountries: ['NE'],
    strategicAdvice: 'Langue principale de Niamey et de l’ouest du Niger. Privilégier les messages audio clairs.',
  },
  {
    value: 'mandinka',
    label: 'Mandingue / Mandinka',
    nativeName: 'Mandi’nka',
    groupId: 'africa_west_central',
    commonInCountries: ['GM', 'SN', 'GN', 'GW'],
    strategicAdvice: 'Très efficace en Gambie, Casamance et Guinée. Idéal en Statuts WhatsApp visuels et vocaux.',
  },

  // 3. Afrique de l'Est, Australe & Océan Indien
  {
    value: 'sw',
    label: 'Swahili',
    nativeName: 'Kiswahili',
    groupId: 'africa_east_south',
    commonInCountries: ['KE', 'TZ', 'CD', 'UG', 'RW', 'BI', 'MZ'],
    strategicAdvice: 'Plus de 100 millions de locuteurs en Afrique de l’Est. Taux d’engagement exceptionnel sur mobile.',
    priority: true,
  },
  {
    value: 'am',
    label: 'Amharique',
    nativeName: 'አማርኛ',
    groupId: 'africa_east_south',
    commonInCountries: ['ET'],
    strategicAdvice: 'Langue officielle de l’Éthiopie. Fort potentiel de viralité sur Telegram et TikTok.',
  },
  {
    value: 'so',
    label: 'Somali',
    nativeName: 'Af-Soomaali',
    groupId: 'africa_east_south',
    commonInCountries: ['SO', 'DJ', 'KE', 'ET'],
    strategicAdvice: 'Diaspora somalienne très active et connectée sur les applications de messagerie.',
  },
  {
    value: 'mg',
    label: 'Malgache',
    nativeName: 'Fiteny Malagasy',
    groupId: 'africa_east_south',
    commonInCountries: ['MU', 'SC'],
    strategicAdvice: 'Incontournable pour Madagascar et l’océan Indien. Privilégier le visuel + texte explicatif.',
  },
  {
    value: 'rw',
    label: 'Kinyarwanda / Kirundi',
    nativeName: 'Ikinyarwanda / Ikirundi',
    groupId: 'africa_east_south',
    commonInCountries: ['RW', 'BI', 'CD'],
    strategicAdvice: 'Marchés très numérisés à Kigali et Bujumbura. Idéal pour apps, e-commerce et événements.',
  },
  {
    value: 'zu',
    label: 'Zoulou / Xhosa',
    nativeName: 'isiZulu / isiXhosa',
    groupId: 'africa_east_south',
    commonInCountries: ['ZA', 'SZ', 'LS', 'ZW'],
    strategicAdvice: 'Marché sud-africain dynamique. Très fort impact sur TikTok et WhatsApp Status auprès des jeunes.',
  },

  // 4. Maghreb & Moyen-Orient
  {
    value: 'ary',
    label: 'Darija marocain',
    nativeName: 'الدارجة المغربية',
    groupId: 'mena',
    commonInCountries: ['MA'],
    strategicAdvice: 'Langue parlée par excellence au Maroc (+55% d’engagement vs arabe classique pour le retail et l’e-commerce).',
    priority: true,
  },
  {
    value: 'arq',
    label: 'Arabe maghrébin (Algérie / Tunisie)',
    nativeName: 'الدارجة الجزائرية / التونسية',
    groupId: 'mena',
    commonInCountries: ['DZ', 'TN'],
    strategicAdvice: 'Idéal pour le commerce direct, la livraison à domicile et le shopping sur Instagram et WhatsApp.',
  },
  {
    value: 'ber',
    label: 'Tamazight (Berbère)',
    nativeName: 'Tamaziɣt (ⵜⴰⵎⴰⵣⵉⵖⵜ)',
    groupId: 'mena',
    commonInCountries: ['MA', 'DZ', 'TN', 'LY', 'ML', 'NE'],
    strategicAdvice: 'Très apprécié pour la proximité culturelle et l’authenticité des créateurs locaux.',
  },
  {
    value: 'tr',
    label: 'Turc',
    nativeName: 'Türkçe',
    groupId: 'mena',
    commonInCountries: ['TR', 'DE', 'FR', 'NL'],
    strategicAdvice: 'Très actif en e-commerce transfrontalier et import textile / équipement.',
  },

  // 5. Amériques, Caraïbes & Créoles
  {
    value: 'ht',
    label: 'Créole haïtien',
    nativeName: 'Kreyòl ayisyen',
    groupId: 'americas_diaspora',
    commonInCountries: ['HT', 'US', 'CA', 'FR'],
    strategicAdvice: 'Forte communauté active sur WhatsApp en Haïti et dans la diaspora nord-américaine/française.',
  },
  {
    value: 'gcf',
    label: 'Créole antillais (Guadeloupe / Martinique)',
    nativeName: 'Kréyòl',
    groupId: 'americas_diaspora',
    commonInCountries: ['FR', 'DM', 'LC'],
    strategicAdvice: 'Indispensable pour toucher les Antilles françaises et la diaspora ultra-marine.',
  },

  // 6. Asie & Océanie
  {
    value: 'ja',
    label: 'Japonais',
    nativeName: '日本語',
    groupId: 'asia_oceania',
    commonInCountries: ['JP'],
    strategicAdvice: 'Privilégier la clarté visuelle, les spécifications précises et la qualité produit.',
  },
  {
    value: 'ko',
    label: 'Coréen',
    nativeName: '한국어',
    groupId: 'asia_oceania',
    commonInCountries: ['KR'],
    strategicAdvice: 'Excellente conversion sur les produits beauté, tech et formats vidéos courts immersifs.',
  },
  {
    value: 'vi',
    label: 'Vietnamien',
    nativeName: 'Tiếng Việt',
    groupId: 'asia_oceania',
    commonInCountries: ['VN'],
    strategicAdvice: 'Très fort engagement e-commerce et messagerie mobile en Asie du Sud-Est.',
  },
  {
    value: 'id',
    label: 'Indonésien',
    nativeName: 'Bahasa Indonesia',
    groupId: 'asia_oceania',
    commonInCountries: ['ID'],
    strategicAdvice: 'Marché social commerce gigantesque sur TikTok et WhatsApp.',
  },
];

export function getLanguageMeta(langCode?: string | null): LanguageOption | undefined {
  const code = String(langCode || '').toLowerCase().trim();
  return LANGUAGE_CATALOG.find((l) => l.value === code);
}

export function getLanguagesForCountries(countryCodes: string[]): LanguageOption[] {
  if (!countryCodes || countryCodes.length === 0) return [];
  const upperCodes = countryCodes.map((c) => c.toUpperCase());
  return LANGUAGE_CATALOG.filter((l) =>
    l.commonInCountries.some((cc) => upperCodes.includes(cc))
  );
}


export const CONTENT_CATEGORY_CATALOG: CatalogOption[] = [
  { value: 'commerce', label: 'Commerce & Boutiques' },
  { value: 'mode', label: 'Mode & Beauté' },
  { value: 'tech', label: 'Tech & Digital' },
  { value: 'lifestyle', label: 'Lifestyle & Quotidien' },
  { value: 'restauration', label: 'Restauration & Food' },
  { value: 'immobilier', label: 'Immobilier & BTP' },
  { value: 'education', label: 'Éducation & Formations' },
  { value: 'finance', label: 'Finance & Business' },
  { value: 'sante', label: 'Santé & Bien-être' },
  { value: 'divertissement', label: 'Divertissement & Culture' },
  { value: 'sport', label: 'Sport & Fitness' },
  { value: 'services', label: 'Services locaux' },
  { value: 'automobile', label: 'Auto & Moto' },
  { value: 'agriculture', label: 'Agroalimentaire' },
];

export const INTEREST_CATALOG: CatalogOption[] = [
  { value: 'e-commerce', label: 'E-commerce & Shopping' },
  { value: 'tech', label: 'Tech & Smartphones' },
  { value: 'mode', label: 'Mode & Beauté' },
  { value: 'restauration', label: 'Restauration & Cuisine' },
  { value: 'immobilier', label: 'Immobilier & BTP' },
  { value: 'education', label: 'Éducation & Formations' },
  { value: 'emploi', label: 'Emploi & Carrière' },
  { value: 'sante', label: 'Santé & Bien-être' },
  { value: 'sport', label: 'Sport & Fitness' },
  { value: 'divertissement', label: 'Musique & Divertissement' },
  { value: 'voyage', label: 'Voyages & Tourisme' },
  { value: 'finance', label: 'Finance & Mobile Money' },
  { value: 'automobile', label: 'Automobile & Moto' },
  { value: 'maison', label: 'Famille & Maison' },
  { value: 'agroalimentaire', label: 'Agroalimentaire' },
  { value: 'entrepreneuriat', label: 'Entrepreneuriat & B2B' },
];

export const AGE_BRACKET_CATALOG: CatalogOption[] = [
  { value: '18-24', label: '18 – 24 ans' },
  { value: '25-34', label: '25 – 34 ans' },
  { value: '35-44', label: '35 – 44 ans' },
  { value: '45-54', label: '45 – 54 ans' },
  { value: '55+', label: '55 ans et +' },
];

export const EDUCATION_LEVEL_CATALOG: CatalogOption[] = [
  { value: 'secondaire', label: 'Secondaire / Collège' },
  { value: 'lycee', label: 'Lycée / Baccalauréat' },
  { value: 'universitaire', label: 'Universitaire (Licence / BTS)' },
  { value: 'master_doctorat', label: 'Master / Doctorat' },
  { value: 'formation_pro', label: 'Formation professionnelle' },
];

export const PROFESSION_CATALOG: CatalogOption[] = [
  { value: 'commercant', label: 'Commerçant / Vendeur' },
  { value: 'etudiant', label: 'Étudiant' },
  { value: 'entrepreneur', label: 'Entrepreneur / Dirigeant' },
  { value: 'salarie', label: 'Salarié / Employé' },
  { value: 'artisan', label: 'Artisan / Technicien' },
  { value: 'cadre', label: 'Cadre / Profession libérale' },
  { value: 'fonctionnaire', label: 'Fonctionnaire' },
  { value: 'freelance', label: 'Freelance / Créateur' },
];

export const AD_FORMAT_CATALOG: CatalogOption[] = [
  { value: 'story_status', label: 'Statut / Story' },
  { value: 'image', label: 'Image / Visuel' },
  { value: 'video', label: 'Vidéo courte' },
  { value: 'text_image', label: 'Texte + Image' },
  { value: 'text_video', label: 'Texte + Vidéo' },
  { value: 'social_post', label: 'Post Réseau Social' },
  { value: 'sponsored_link', label: 'Lien sponsorisé' },
  { value: 'qr_code', label: 'QR Code' },
];

export const REFUSED_CATEGORY_CATALOG: CatalogOption[] = [
  { value: 'paris_jeux', label: 'Paris & Jeux d’argent' },
  { value: 'alcool', label: 'Alcool & Boissons alcoolisées' },
  { value: 'tabac', label: 'Tabac & Vapotage' },
  { value: 'politique', label: 'Contenu politique' },
  { value: 'crypto_risque', label: 'Crypto / Trading non régulé' },
  { value: 'rencontres', label: 'Rencontres' },
  { value: 'sante_non_verifiee', label: 'Produits médicaux non agréés' },
];

export const AVAILABILITY_HOURS_CATALOG: CatalogOption[] = [
  { value: '08:00-21:00', label: 'Journée complète (08h – 21h)' },
  { value: '07:00-12:00', label: 'Matin (07h – 12h)' },
  { value: '12:00-18:00', label: 'Après-midi (12h – 18h)' },
  { value: '18:00-23:00', label: 'Soirée / Prime time (18h – 23h)' },
  { value: '00:00-23:59', label: 'Flexible 24h/24' },
];

export const CHANNEL_TYPE_CATALOG: CatalogOption[] = [
  { value: 'whatsapp_status', label: 'Statut WhatsApp' },
  { value: 'whatsapp_channel', label: 'Chaîne WhatsApp' },
  { value: 'tiktok', label: 'TikTok (Vidéos & Bio)' },
  { value: 'youtube', label: 'YouTube (Vidéos, Shorts & Chaînes)' },
  { value: 'facebook', label: 'Facebook' },
  { value: 'instagram', label: 'Instagram' },
  { value: 'telegram', label: 'Telegram' },
  { value: 'web_partner', label: 'Site / Blog Web Partenaire' },
];
