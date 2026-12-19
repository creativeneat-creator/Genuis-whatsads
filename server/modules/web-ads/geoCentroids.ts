export interface CountryGeoPoint {
  name: string;
  lat: number;
  lng: number;
}

const COUNTRY_CENTROIDS: Record<string, CountryGeoPoint> = {
  BJ: { name: 'Bénin', lat: 9.3077, lng: 2.3158 },
  TG: { name: 'Togo', lat: 8.6195, lng: 0.8248 },
  CI: { name: 'Côte d’Ivoire', lat: 7.54, lng: -5.5471 },
  SN: { name: 'Sénégal', lat: 14.4974, lng: -14.4524 },
  CM: { name: 'Cameroun', lat: 7.3697, lng: 12.3547 },
  NG: { name: 'Nigeria', lat: 9.082, lng: 8.6753 },
  GH: { name: 'Ghana', lat: 7.9465, lng: -1.0232 },
  BF: { name: 'Burkina Faso', lat: 12.2383, lng: -1.5616 },
  ML: { name: 'Mali', lat: 17.5707, lng: -3.9962 },
  NE: { name: 'Niger', lat: 17.6078, lng: 8.0817 },
  GN: { name: 'Guinée', lat: 9.9456, lng: -9.6966 },
  GA: { name: 'Gabon', lat: -0.8037, lng: 11.6094 },
  CG: { name: 'Congo', lat: -0.228, lng: 15.8277 },
  CD: { name: 'RD Congo', lat: -4.0383, lng: 21.7587 },
  MA: { name: 'Maroc', lat: 31.7917, lng: -7.0926 },
  TN: { name: 'Tunisie', lat: 33.8869, lng: 9.5375 },
  DZ: { name: 'Algérie', lat: 28.0339, lng: 1.6596 },
  EG: { name: 'Égypte', lat: 26.8206, lng: 30.8025 },
  KE: { name: 'Kenya', lat: -0.0236, lng: 37.9062 },
  ZA: { name: 'Afrique du Sud', lat: -30.5595, lng: 22.9375 },
  RW: { name: 'Rwanda', lat: -1.9403, lng: 29.8739 },
  FR: { name: 'France', lat: 46.2276, lng: 2.2137 },
  BE: { name: 'Belgique', lat: 50.5039, lng: 4.4699 },
  CH: { name: 'Suisse', lat: 46.8182, lng: 8.2275 },
  CA: { name: 'Canada', lat: 56.1304, lng: -106.3468 },
  US: { name: 'États-Unis', lat: 37.0902, lng: -95.7129 },
  GB: { name: 'Royaume-Uni', lat: 55.3781, lng: -3.436 },
  DE: { name: 'Allemagne', lat: 51.1657, lng: 10.4515 },
  ES: { name: 'Espagne', lat: 40.4637, lng: -3.7492 },
  IT: { name: 'Italie', lat: 41.8719, lng: 12.5674 },
  ZZ: { name: 'Bénin (défaut / local)', lat: 6.3703, lng: 2.3912 },
};

export function resolveCountryGeo(code: string): CountryGeoPoint {
  const c = String(code || 'ZZ').toUpperCase().slice(0, 2);
  return COUNTRY_CENTROIDS[c] || { name: c, lat: 6.3703, lng: 2.3912 };
}
