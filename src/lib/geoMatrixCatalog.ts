export type GeoMatrixProfileMode =
  | 'retail_store'
  | 'restaurant_delivery'
  | 'local_creator'
  | 'ecommerce_brand';

export interface GeoMatrixLayerConfig {
  isochrones: boolean;
  districtPolygons: boolean;
  influenceHubs: boolean;
  streetHdZoom: boolean;
}

export interface StoreAnchorConfig {
  name: string;
  address: string;
  city: string;
  countryCode: string;
  lat: number;
  lng: number;
  radiusMinutes: 5 | 15 | 30;
  deliveryZones?: Array<{
    zoneLabel: string;
    feeMinor: number;
    currency: string;
    maxMinutes: number;
  }>;
}

export interface GeoMatrixUserPrefs {
  preferredMode: GeoMatrixProfileMode;
  layers: GeoMatrixLayerConfig;
  storeAnchor: StoreAnchorConfig | null;
  selectedChannels?: string[];
  updatedAt?: string;
}

export interface GeoMatrixProfilePack {
  id: GeoMatrixProfileMode;
  shortLabel: string;
  packTitle: string;
  subtitle: string;
  kpiHighlightLabel: string;
  defaultLayers: GeoMatrixLayerConfig;
}

export const GEO_MATRIX_PROFILES: Record<GeoMatrixProfileMode, GeoMatrixProfilePack> = {
  retail_store: {
    id: 'retail_store',
    shortLabel: 'Boutique / Magasin',
    packTitle: 'Pack Drive-to-Store',
    subtitle: 'Anneaux de proximité 5/15/30 min + Zoom HD rues & carrefours autour de votre boutique.',
    kpiHighlightLabel: 'Prospects à moins de 15 min de votre boutique',
    defaultLayers: {
      isochrones: true,
      districtPolygons: false,
      influenceHubs: true,
      streetHdZoom: true,
    },
  },
  restaurant_delivery: {
    id: 'restaurant_delivery',
    shortLabel: 'Livraison / Restaurant',
    packTitle: 'Pack Zones Tarifaires',
    subtitle: 'Heatmap polygonale des quartiers chauds + rayons de livraison express (500 / 1 000 F).',
    kpiHighlightLabel: 'Quartier le plus chaud & zone de livraison active',
    defaultLayers: {
      isochrones: true,
      districtPolygons: true,
      influenceHubs: false,
      streetHdZoom: true,
    },
  },
  local_creator: {
    id: 'local_creator',
    shortLabel: 'Créateur Local',
    packTitle: 'Pack Passeport d’Audience',
    subtitle: 'Carrefours d’influence + contours de quartiers + empreinte multi-réseaux en temps réel.',
    kpiHighlightLabel: 'Ancrage local certifié & carrefours dominants',
    defaultLayers: {
      isochrones: false,
      districtPolygons: true,
      influenceHubs: true,
      streetHdZoom: true,
    },
  },
  ecommerce_brand: {
    id: 'ecommerce_brand',
    shortLabel: 'E-commerce & Marque',
    packTitle: 'Pack Arbitrage Macro-Micro',
    subtitle: 'Planisphère mondial des flux + bascule rapide vers les métropoles & quartiers porteurs.',
    kpiHighlightLabel: 'Arbitrage multi-villes & diaspora active',
    defaultLayers: {
      isochrones: false,
      districtPolygons: true,
      influenceHubs: false,
      streetHdZoom: false,
    },
  },
};

export interface CityDistrictDefinition {
  name: string;
  slug: string;
  center: [number, number];
  polygon: Array<[number, number]>;
  deliveryZone: 1 | 2 | 3;
  deliveryFeeXof: number;
  landmarkHint: string;
}

export interface CityHubDefinition {
  id: string;
  name: string;
  type: 'market' | 'crossroad' | 'campus' | 'business' | 'transit';
  lat: number;
  lng: number;
  radiusMeters: number;
}

export interface CityGeoAtlasEntry {
  cityKey: string;
  aliases: string[];
  cityName: string;
  countryCode: string;
  countryName: string;
  center: [number, number];
  defaultZoom: number;
  districts: CityDistrictDefinition[];
  hubs: CityHubDefinition[];
}

export const CITY_GEO_ATLAS: CityGeoAtlasEntry[] = [
  {
    cityKey: 'cotonou',
    aliases: ['cotonou', 'littoral', 'benin'],
    cityName: 'Cotonou',
    countryCode: 'BJ',
    countryName: 'Bénin',
    center: [6.3654, 2.4085],
    defaultZoom: 13,
    districts: [
      {
        name: 'Haie Vive',
        slug: 'haie-vive',
        center: [6.3532, 2.3985],
        polygon: [
          [6.3595, 2.3915],
          [6.3595, 2.4065],
          [6.3468, 2.4065],
          [6.3468, 2.3915],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 500,
        landmarkHint: 'Zone résidentielle & restaurants / boutiques',
      },
      {
        name: 'Cadjehoun',
        slug: 'cadjehoun',
        center: [6.3578, 2.3845],
        polygon: [
          [6.3655, 2.376],
          [6.3655, 2.3915],
          [6.3495, 2.3915],
          [6.3495, 2.376],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 500,
        landmarkHint: 'Aéroport, ministères & bureaux',
      },
      {
        name: 'Sainte-Rita',
        slug: 'sainte-rita',
        center: [6.3702, 2.4015],
        polygon: [
          [6.3765, 2.3935],
          [6.3765, 2.411],
          [6.3635, 2.411],
          [6.3635, 2.3935],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 500,
        landmarkHint: 'Étoile Rouge, commerces & axes centraux',
      },
      {
        name: 'Zongo / Dantokpa',
        slug: 'dantokpa',
        center: [6.3712, 2.4285],
        polygon: [
          [6.3785, 2.418],
          [6.3785, 2.4385],
          [6.3625, 2.4385],
          [6.3625, 2.418],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 500,
        landmarkHint: 'Grand marché Dantokpa & pôle commercial',
      },
      {
        name: 'Akpakpa',
        slug: 'akpakpa',
        center: [6.3655, 2.454],
        polygon: [
          [6.3775, 2.441],
          [6.3775, 2.473],
          [6.353, 2.473],
          [6.353, 2.441],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1000,
        landmarkHint: 'Rive Est, Ciné Concorde & PK3-PK6',
      },
      {
        name: 'Fidjrossè',
        slug: 'fidjrosse',
        center: [6.3545, 2.3615],
        polygon: [
          [6.364, 2.347],
          [6.364, 2.375],
          [6.3455, 2.375],
          [6.3455, 2.347],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1000,
        landmarkHint: 'Route des Pêches, Club des Rois & plage',
      },
      {
        name: 'Mènontin',
        slug: 'menontin',
        center: [6.3865, 2.3855],
        polygon: [
          [6.394, 2.3755],
          [6.394, 2.3965],
          [6.3785, 2.3965],
          [6.3785, 2.3755],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1000,
        landmarkHint: 'Axe Stade de l’Amitié / Kindonou',
      },
      {
        name: 'Agla',
        slug: 'agla',
        center: [6.3835, 2.3625],
        polygon: [
          [6.3925, 2.3505],
          [6.3925, 2.3745],
          [6.374, 2.3745],
          [6.374, 2.3505],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1000,
        landmarkHint: 'Quartier dense & jeunes actifs',
      },
    ],
    hubs: [
      { id: 'bj-etoile-rouge', name: 'Carrefour Étoile Rouge', type: 'crossroad', lat: 6.3688, lng: 2.4079, radiusMeters: 750 },
      { id: 'bj-dantokpa', name: 'Marché Dantokpa', type: 'market', lat: 6.3714, lng: 2.4292, radiusMeters: 900 },
      { id: 'bj-club-rois', name: 'Carrefour Club des Rois (Fidjrossè)', type: 'crossroad', lat: 6.357, lng: 2.3645, radiusMeters: 700 },
      { id: 'bj-vedoko', name: 'Carrefour Vèdoko', type: 'crossroad', lat: 6.3742, lng: 2.3855, radiusMeters: 700 },
      { id: 'bj-concorde', name: 'Carrefour Ciné Concorde (Akpakpa)', type: 'crossroad', lat: 6.3638, lng: 2.4488, radiusMeters: 800 },
    ],
  },
  {
    cityKey: 'calavi',
    aliases: ['calavi', 'abomey-calavi', 'godomey', 'tankpe'],
    cityName: 'Abomey-Calavi',
    countryCode: 'BJ',
    countryName: 'Bénin',
    center: [6.4385, 2.3505],
    defaultZoom: 13,
    districts: [
      {
        name: 'Calavi Centre / UAC',
        slug: 'calavi-uac',
        center: [6.4285, 2.3475],
        polygon: [
          [6.442, 2.334],
          [6.442, 2.361],
          [6.416, 2.361],
          [6.416, 2.334],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 500,
        landmarkHint: 'Campus UAC & forte audience étudiante',
      },
      {
        name: 'Godomey',
        slug: 'godomey',
        center: [6.3965, 2.3455],
        polygon: [
          [6.408, 2.33],
          [6.408, 2.362],
          [6.386, 2.362],
          [6.386, 2.33],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 500,
        landmarkHint: 'Échangeur Godomey & commerce',
      },
      {
        name: 'Tankpè',
        slug: 'tankpe',
        center: [6.449, 2.332],
        polygon: [
          [6.462, 2.318],
          [6.462, 2.345],
          [6.438, 2.345],
          [6.438, 2.318],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1000,
        landmarkHint: 'Carrefour Tankpè & résidences',
      },
      {
        name: 'Zopah / Arconville',
        slug: 'zopah',
        center: [6.4535, 2.356],
        polygon: [
          [6.465, 2.345],
          [6.465, 2.368],
          [6.442, 2.368],
          [6.442, 2.345],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1000,
        landmarkHint: 'Zopah & Cité Arconville',
      },
    ],
    hubs: [
      { id: 'bj-uac', name: 'Campus Universitaire UAC', type: 'campus', lat: 6.419, lng: 2.342, radiusMeters: 900 },
      { id: 'bj-godomey', name: 'Échangeur de Godomey', type: 'crossroad', lat: 6.3955, lng: 2.3455, radiusMeters: 850 },
      { id: 'bj-tankpe', name: 'Carrefour Tankpè', type: 'crossroad', lat: 6.4492, lng: 2.3325, radiusMeters: 700 },
    ],
  },
  {
    cityKey: 'porto-novo',
    aliases: ['porto-novo', 'porto novo', 'oueme'],
    cityName: 'Porto-Novo',
    countryCode: 'BJ',
    countryName: 'Bénin',
    center: [6.4969, 2.6289],
    defaultZoom: 13,
    districts: [
      {
        name: 'Ouando',
        slug: 'ouando',
        center: [6.5095, 2.6165],
        polygon: [
          [6.518, 2.605],
          [6.518, 2.628],
          [6.501, 2.628],
          [6.501, 2.605],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 500,
        landmarkHint: 'Marché Ouando & pôle Nord',
      },
      {
        name: 'Centre / Djassin',
        slug: 'djassin',
        center: [6.489, 2.625],
        polygon: [
          [6.498, 2.612],
          [6.498, 2.639],
          [6.479, 2.639],
          [6.479, 2.612],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 500,
        landmarkHint: 'Centre administratif & Catchi',
      },
    ],
    hubs: [
      { id: 'bj-ouando', name: 'Carrefour & Marché Ouando', type: 'market', lat: 6.5088, lng: 2.6175, radiusMeters: 800 },
      { id: 'bj-bayol', name: 'Place Bayol / Centre', type: 'crossroad', lat: 6.4765, lng: 2.6255, radiusMeters: 700 },
    ],
  },
  {
    cityKey: 'abidjan',
    aliases: ['abidjan', 'lagunes', 'cocody', 'yopougon', 'marcory'],
    cityName: 'Abidjan',
    countryCode: 'CI',
    countryName: "Côte d'Ivoire",
    center: [5.348, -3.996],
    defaultZoom: 12,
    districts: [
      {
        name: 'Cocody',
        slug: 'cocody',
        center: [5.354, -3.978],
        polygon: [
          [5.374, -4.002],
          [5.374, -3.95],
          [5.338, -3.95],
          [5.338, -4.002],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 1000,
        landmarkHint: 'Cocody Centre, Riviera & Deux Plateaux',
      },
      {
        name: 'Angré',
        slug: 'angre',
        center: [5.394, -3.987],
        polygon: [
          [5.41, -4.006],
          [5.41, -3.966],
          [5.376, -3.966],
          [5.376, -4.006],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1500,
        landmarkHint: 'Angré 7e/8e Tranche & boutiques',
      },
      {
        name: 'Plateau',
        slug: 'plateau',
        center: [5.323, -4.02],
        polygon: [
          [5.337, -4.034],
          [5.337, -4.008],
          [5.312, -4.008],
          [5.312, -4.034],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 1000,
        landmarkHint: 'Quartier des affaires',
      },
      {
        name: 'Marcory',
        slug: 'marcory',
        center: [5.302, -3.988],
        polygon: [
          [5.316, -4.006],
          [5.316, -3.968],
          [5.286, -3.968],
          [5.286, -4.006],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 1000,
        landmarkHint: 'Zone 4, Cap Sud & Marcory Résidentiel',
      },
      {
        name: 'Treichville',
        slug: 'treichville',
        center: [5.298, -4.011],
        polygon: [
          [5.312, -4.028],
          [5.312, -3.998],
          [5.285, -3.998],
          [5.285, -4.028],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 1000,
        landmarkHint: 'Grand marché & Pont Houphouët',
      },
      {
        name: 'Yopougon',
        slug: 'yopougon',
        center: [5.344, -4.075],
        polygon: [
          [5.375, -4.105],
          [5.375, -4.045],
          [5.316, -4.045],
          [5.316, -4.105],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1500,
        landmarkHint: 'Forte densité populaire & Rue Princesse',
      },
    ],
    hubs: [
      { id: 'ci-duncan', name: 'Carrefour Duncan', type: 'crossroad', lat: 5.3675, lng: -3.9985, radiusMeters: 850 },
      { id: 'ci-solibra', name: 'Carrefour Solibra (Marcory)', type: 'crossroad', lat: 5.3065, lng: -3.9952, radiusMeters: 900 },
      { id: 'ci-lavie', name: 'Carrefour La Vie (Cocody)', type: 'crossroad', lat: 5.3578, lng: -3.9845, radiusMeters: 750 },
      { id: 'ci-cosmos', name: 'Cosmos Yopougon', type: 'market', lat: 5.3412, lng: -4.0725, radiusMeters: 900 },
    ],
  },
  {
    cityKey: 'dakar',
    aliases: ['dakar', 'almadies', 'mermoz', 'ouakam'],
    cityName: 'Dakar',
    countryCode: 'SN',
    countryName: 'Sénégal',
    center: [14.7167, -17.4677],
    defaultZoom: 13,
    districts: [
      {
        name: 'Almadies',
        slug: 'almadies',
        center: [14.745, -17.509],
        polygon: [
          [14.756, -17.526],
          [14.756, -17.492],
          [14.734, -17.492],
          [14.734, -17.526],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1500,
        landmarkHint: 'Pôle premium, restaurants & bureaux',
      },
      {
        name: 'Mermoz / Sacré-Cœur',
        slug: 'mermoz',
        center: [14.711, -17.472],
        polygon: [
          [14.725, -17.486],
          [14.725, -17.456],
          [14.699, -17.456],
          [14.699, -17.486],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 1000,
        landmarkHint: 'VDN, boutiques & créateurs digitaux',
      },
      {
        name: 'Plateau',
        slug: 'plateau-dakar',
        center: [14.671, -17.438],
        polygon: [
          [14.684, -17.452],
          [14.684, -17.425],
          [14.656, -17.425],
          [14.656, -17.452],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 1000,
        landmarkHint: 'Centre-ville & Place de l’Indépendance',
      },
      {
        name: 'Médina',
        slug: 'medina',
        center: [14.683, -17.452],
        polygon: [
          [14.694, -17.464],
          [14.694, -17.441],
          [14.673, -17.441],
          [14.673, -17.464],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 1000,
        landmarkHint: 'Commerce populaire & marché Sandaga',
      },
      {
        name: 'Ouakam',
        slug: 'ouakam',
        center: [14.725, -17.491],
        polygon: [
          [14.737, -17.503],
          [14.737, -17.479],
          [14.714, -17.479],
          [14.714, -17.503],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1500,
        landmarkHint: 'Monument de la Renaissance & Corniche',
      },
    ],
    hubs: [
      { id: 'sn-liberte6', name: 'Rond-Point Liberté 6', type: 'crossroad', lat: 14.7255, lng: -17.4615, radiusMeters: 800 },
      { id: 'sn-independance', name: "Place de l'Indépendance", type: 'business', lat: 14.6708, lng: -17.4342, radiusMeters: 750 },
      { id: 'sn-sandaga', name: 'Marché Sandaga / Médina', type: 'market', lat: 14.6745, lng: -17.4418, radiusMeters: 700 },
    ],
  },
  {
    cityKey: 'douala',
    aliases: ['douala', 'akwa', 'bonapriso', 'deido'],
    cityName: 'Douala',
    countryCode: 'CM',
    countryName: 'Cameroun',
    center: [4.0511, 9.738],
    defaultZoom: 13,
    districts: [
      {
        name: 'Akwa',
        slug: 'akwa',
        center: [4.0505, 9.698],
        polygon: [
          [4.061, 9.687],
          [4.061, 9.711],
          [4.04, 9.711],
          [4.04, 9.687],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 1000,
        landmarkHint: 'Boulevard de la Liberté & commerces',
      },
      {
        name: 'Bonapriso',
        slug: 'bonapriso',
        center: [4.028, 9.701],
        polygon: [
          [4.039, 9.688],
          [4.039, 9.715],
          [4.017, 9.715],
          [4.017, 9.688],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 1000,
        landmarkHint: 'Quartier résidentiel & boutiques',
      },
      {
        name: 'Deido',
        slug: 'deido',
        center: [4.063, 9.715],
        polygon: [
          [4.074, 9.704],
          [4.074, 9.727],
          [4.054, 9.727],
          [4.054, 9.704],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 1000,
        landmarkHint: 'Rond-Point Deido & carrefour majeur',
      },
      {
        name: 'Makepe / Bonamoussadi',
        slug: 'makepe',
        center: [4.082, 9.748],
        polygon: [
          [4.095, 9.73],
          [4.095, 9.766],
          [4.069, 9.766],
          [4.069, 9.73],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1500,
        landmarkHint: 'Jeunes actifs & e-commerce',
      },
    ],
    hubs: [
      { id: 'cm-deido', name: 'Rond-Point Deido', type: 'crossroad', lat: 4.0608, lng: 9.7128, radiusMeters: 850 },
      { id: 'cm-ndokoti', name: 'Carrefour Ndokoti', type: 'crossroad', lat: 4.0485, lng: 9.7425, radiusMeters: 900 },
      { id: 'cm-akwa', name: 'Boulevard de la Liberté (Akwa)', type: 'business', lat: 4.0498, lng: 9.6968, radiusMeters: 700 },
    ],
  },
  {
    cityKey: 'lome',
    aliases: ['lome', 'lomé', 'maritime', 'tokoin'],
    cityName: 'Lomé',
    countryCode: 'TG',
    countryName: 'Togo',
    center: [6.145, 1.221],
    defaultZoom: 13,
    districts: [
      {
        name: 'Tokoin',
        slug: 'tokoin',
        center: [6.153, 1.211],
        polygon: [
          [6.165, 1.198],
          [6.165, 1.224],
          [6.141, 1.224],
          [6.141, 1.198],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 500,
        landmarkHint: 'CHU, commerces & grand axe central',
      },
      {
        name: 'Centre / Assigamé',
        slug: 'assigame',
        center: [6.127, 1.217],
        polygon: [
          [6.138, 1.205],
          [6.138, 1.229],
          [6.118, 1.229],
          [6.118, 1.205],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 500,
        landmarkHint: 'Grand Marché Assigamé & Deckon',
      },
      {
        name: 'Bè',
        slug: 'be',
        center: [6.14, 1.246],
        polygon: [
          [6.153, 1.231],
          [6.153, 1.262],
          [6.128, 1.262],
          [6.128, 1.231],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 700,
        landmarkHint: 'Bè-Kpota & zone Est',
      },
      {
        name: 'Adidogomé',
        slug: 'adidogome',
        center: [6.188, 1.158],
        polygon: [
          [6.202, 1.142],
          [6.202, 1.174],
          [6.174, 1.174],
          [6.174, 1.142],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1000,
        landmarkHint: 'Carrefour Adidogomé & Ouest',
      },
      {
        name: 'Agoè',
        slug: 'agoe',
        center: [6.224, 1.21],
        polygon: [
          [6.24, 1.192],
          [6.24, 1.228],
          [6.208, 1.228],
          [6.208, 1.192],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1000,
        landmarkHint: 'Grand pôle Nord Agoè-Nyivé',
      },
    ],
    hubs: [
      { id: 'tg-assigame', name: 'Grand Marché Assigamé', type: 'market', lat: 6.1268, lng: 1.2165, radiusMeters: 750 },
      { id: 'tg-deckon', name: 'Carrefour Deckon', type: 'crossroad', lat: 6.1355, lng: 1.2185, radiusMeters: 700 },
      { id: 'tg-gta', name: 'Rond-Point GTA / Agoè', type: 'crossroad', lat: 6.2025, lng: 1.2015, radiusMeters: 850 },
    ],
  },
  {
    cityKey: 'ouagadougou',
    aliases: ['ouagadougou', 'ouaga'],
    cityName: 'Ouagadougou',
    countryCode: 'BF',
    countryName: 'Burkina Faso',
    center: [12.3714, -1.5197],
    defaultZoom: 13,
    districts: [
      {
        name: 'Centre / Koulouba',
        slug: 'koulouba',
        center: [12.368, -1.518],
        polygon: [
          [12.38, -1.532],
          [12.38, -1.503],
          [12.356, -1.503],
          [12.356, -1.532],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 500,
        landmarkHint: 'Avenue Kwame Nkrumah & Grand Marché',
      },
      {
        name: 'Ouaga 2000',
        slug: 'ouaga-2000',
        center: [12.318, -1.505],
        polygon: [
          [12.333, -1.525],
          [12.333, -1.485],
          [12.304, -1.485],
          [12.304, -1.525],
        ],
        deliveryZone: 2,
        deliveryFeeXof: 1000,
        landmarkHint: 'Zone résidentielle & hôtelière',
      },
      {
        name: "Patte d'Oie",
        slug: 'patte-doie',
        center: [12.342, -1.522],
        polygon: [
          [12.354, -1.536],
          [12.354, -1.508],
          [12.332, -1.508],
          [12.332, -1.536],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 500,
        landmarkHint: 'Échangeur Ouaga Sud & commerces',
      },
    ],
    hubs: [
      { id: 'bf-nations', name: 'Place des Nations Unies', type: 'crossroad', lat: 12.369, lng: -1.5205, radiusMeters: 750 },
      { id: 'bf-patte', name: "Échangeur Patte d'Oie", type: 'crossroad', lat: 12.3425, lng: -1.5208, radiusMeters: 800 },
    ],
  },
  {
    cityKey: 'paris',
    aliases: ['paris', 'ile-de-france', 'île-de-france'],
    cityName: 'Paris',
    countryCode: 'FR',
    countryName: 'France',
    center: [48.8566, 2.3522],
    defaultZoom: 12,
    districts: [
      {
        name: 'Châtelet / Centre',
        slug: 'chatelet',
        center: [48.858, 2.347],
        polygon: [
          [48.868, 2.333],
          [48.868, 2.362],
          [48.848, 2.362],
          [48.848, 2.333],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 2000,
        landmarkHint: 'Hyper-centre & flux métro',
      },
      {
        name: 'Château Rouge / 18e',
        slug: 'chateau-rouge',
        center: [48.887, 2.349],
        polygon: [
          [48.898, 2.336],
          [48.898, 2.364],
          [48.878, 2.364],
          [48.878, 2.336],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 2000,
        landmarkHint: 'Pôle diaspora & commerces afro-caribéens',
      },
      {
        name: 'République / 11e',
        slug: 'republique',
        center: [48.867, 2.364],
        polygon: [
          [48.876, 2.354],
          [48.876, 2.38],
          [48.856, 2.38],
          [48.856, 2.354],
        ],
        deliveryZone: 1,
        deliveryFeeXof: 2000,
        landmarkHint: 'Quartier créatif & e-commerce',
      },
    ],
    hubs: [
      { id: 'fr-chatelet', name: 'Châtelet - Les Halles', type: 'transit', lat: 48.8619, lng: 2.3469, radiusMeters: 700 },
      { id: 'fr-chateau-rouge', name: 'Métro Château Rouge', type: 'market', lat: 48.8872, lng: 2.3494, radiusMeters: 650 },
      { id: 'fr-republique', name: 'Place de la République', type: 'crossroad', lat: 48.8675, lng: 2.3638, radiusMeters: 650 },
    ],
  },
];

export function resolveCityAtlas(city?: string | null, countryCode?: string | null): CityGeoAtlasEntry | null {
  const cleanCity = String(city || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  const upperCc = String(countryCode || '').trim().toUpperCase();

  if (cleanCity) {
    const exact = CITY_GEO_ATLAS.find((entry) => {
      const normalizedCity = entry.cityName
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      if (normalizedCity === cleanCity) return true;
      return entry.aliases.some((a) => cleanCity.includes(a) || a.includes(cleanCity));
    });
    if (exact) return exact;
  }

  if (upperCc) {
    const byCountry = CITY_GEO_ATLAS.find((entry) => entry.countryCode === upperCc);
    if (byCountry) return byCountry;
  }

  return null;
}

export function findDistrictInAtlas(
  atlas: CityGeoAtlasEntry,
  districtName?: string | null
): CityDistrictDefinition | null {
  const clean = String(districtName || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (!clean) return null;

  return (
    atlas.districts.find((d) => {
      const norm = d.name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '');
      return norm === clean || norm.includes(clean) || clean.includes(norm);
    }) || null
  );
}

/**
 * Deterministic K-anonymity jitter (keeps coordinates snapped to a ~280m neighborhood halo,
 * never revealing private home addresses).
 */
export function applyKAnonymityJitter(
  lat: number,
  lng: number,
  seedKey: string,
  radiusMeters = 280
): { lat: number; lng: number } {
  let hash = 2166136261;
  for (let i = 0; i < seedKey.length; i += 1) {
    hash ^= seedKey.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const angle = ((hash >>> 0) % 360) * (Math.PI / 180);
  const distFactor = (((hash >>> 8) % 85) + 15) / 100;
  const distKm = (radiusMeters / 1000) * distFactor;
  const dLat = (distKm / 111.32) * Math.cos(angle);
  const dLng = (distKm / (111.32 * Math.max(0.25, Math.cos((lat * Math.PI) / 180)))) * Math.sin(angle);
  return {
    lat: Number((lat + dLat).toFixed(5)),
    lng: Number((lng + dLng).toFixed(5)),
  };
}

export function haversineDistanceKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function estimateTravelMinutes(distanceKm: number): { walkMin: number; motoMin: number } {
  // Realistic urban speed: ~4.5 km/h walking, ~22 km/h moto-taxi (Zémidjan) in West Africa
  return {
    walkMin: Math.max(1, Math.round((distanceKm / 4.5) * 60)),
    motoMin: Math.max(1, Math.round((distanceKm / 22) * 60)),
  };
}

export function formatDistrictCertificationBadge(districtName: string, cityName?: string | null): string {
  const cleanDistrict = districtName.trim();
  const cleanCity = cityName ? cityName.trim() : '';
  return cleanCity ? `Créateur Certifié ${cleanDistrict} · ${cleanCity}` : `Créateur Certifié ${cleanDistrict}`;
}
