import type { IncomingHttpHeaders } from 'node:http';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import {
  detectCountryFromHeaders,
  parseCertifiedDistrictBadges,
  parseCountryWeights,
  parseMeasuredDistricts,
  parseMeasuredGeo,
} from '../targeting/audienceLearning.service.ts';
import { getEffectiveCountryWeights } from '../targeting/targeting.service.ts';
import { COUNTRY_PREFIX_CATALOG, getDefaultPrefixForCountry, prefixToCountryCode } from '../../../src/lib/targetingCatalog.ts';
import {
  applyKAnonymityJitter,
  findDistrictInAtlas,
  formatDistrictCertificationBadge,
  GEO_MATRIX_PROFILES,
  resolveCityAtlas,
  type GeoMatrixProfileMode,
  type GeoMatrixUserPrefs,
  type StoreAnchorConfig,
} from '../../../src/lib/geoMatrixCatalog.ts';

export interface TelemetryGeoSeed {
  countryCode: string;
  countryName: string;
  continent: string;
  defaultRegion: string;
  defaultCity: string;
  lat: number;
  lng: number;
}

export const WORLD_COUNTRY_META: Record<string, TelemetryGeoSeed> = {
  BJ: { countryCode: 'BJ', countryName: 'Bénin', continent: "Afrique de l'Ouest", defaultRegion: 'Littoral', defaultCity: 'Cotonou', lat: 6.3703, lng: 2.3912 },
  TG: { countryCode: 'TG', countryName: 'Togo', continent: "Afrique de l'Ouest", defaultRegion: 'Maritime', defaultCity: 'Lomé', lat: 6.1375, lng: 1.2123 },
  CI: { countryCode: 'CI', countryName: "Côte d'Ivoire", continent: "Afrique de l'Ouest", defaultRegion: 'Lagunes', defaultCity: 'Abidjan', lat: 5.36, lng: -4.0083 },
  SN: { countryCode: 'SN', countryName: 'Sénégal', continent: "Afrique de l'Ouest", defaultRegion: 'Dakar', defaultCity: 'Dakar', lat: 14.7167, lng: -17.4677 },
  BF: { countryCode: 'BF', countryName: 'Burkina Faso', continent: "Afrique de l'Ouest", defaultRegion: 'Centre', defaultCity: 'Ouagadougou', lat: 12.3714, lng: -1.5197 },
  ML: { countryCode: 'ML', countryName: 'Mali', continent: "Afrique de l'Ouest", defaultRegion: 'Bamako', defaultCity: 'Bamako', lat: 12.6392, lng: -8.0029 },
  NE: { countryCode: 'NE', countryName: 'Niger', continent: "Afrique de l'Ouest", defaultRegion: 'Niamey', defaultCity: 'Niamey', lat: 13.5116, lng: 2.1254 },
  GN: { countryCode: 'GN', countryName: 'Guinée', continent: "Afrique de l'Ouest", defaultRegion: 'Conakry', defaultCity: 'Conakry', lat: 9.6412, lng: -13.5784 },
  NG: { countryCode: 'NG', countryName: 'Nigeria', continent: "Afrique de l'Ouest", defaultRegion: 'Lagos', defaultCity: 'Lagos', lat: 6.5244, lng: 3.3792 },
  GH: { countryCode: 'GH', countryName: 'Ghana', continent: "Afrique de l'Ouest", defaultRegion: 'Greater Accra', defaultCity: 'Accra', lat: 5.6037, lng: -0.187 },
  CM: { countryCode: 'CM', countryName: 'Cameroun', continent: 'Afrique Centrale', defaultRegion: 'Littoral', defaultCity: 'Douala', lat: 4.0511, lng: 9.7679 },
  GA: { countryCode: 'GA', countryName: 'Gabon', continent: 'Afrique Centrale', defaultRegion: 'Estuaire', defaultCity: 'Libreville', lat: 0.4162, lng: 9.4673 },
  CD: { countryCode: 'CD', countryName: 'RD Congo', continent: 'Afrique Centrale', defaultRegion: 'Kinshasa', defaultCity: 'Kinshasa', lat: -4.4419, lng: 15.2663 },
  CG: { countryCode: 'CG', countryName: 'Congo-Brazzaville', continent: 'Afrique Centrale', defaultRegion: 'Brazzaville', defaultCity: 'Brazzaville', lat: -4.2634, lng: 15.2429 },
  MA: { countryCode: 'MA', countryName: 'Maroc', continent: 'Afrique du Nord', defaultRegion: 'Casablanca-Settat', defaultCity: 'Casablanca', lat: 33.5731, lng: -7.5898 },
  TN: { countryCode: 'TN', countryName: 'Tunisie', continent: 'Afrique du Nord', defaultRegion: 'Tunis', defaultCity: 'Tunis', lat: 36.8065, lng: 10.1815 },
  DZ: { countryCode: 'DZ', countryName: 'Algérie', continent: 'Afrique du Nord', defaultRegion: 'Alger', defaultCity: 'Alger', lat: 36.7538, lng: 3.0588 },
  ZA: { countryCode: 'ZA', countryName: 'Afrique du Sud', continent: 'Afrique Australe', defaultRegion: 'Gauteng', defaultCity: 'Johannesburg', lat: -26.2041, lng: 28.0473 },
  FR: { countryCode: 'FR', countryName: 'France', continent: 'Europe', defaultRegion: 'Île-de-France', defaultCity: 'Paris', lat: 48.8566, lng: 2.3522 },
  BE: { countryCode: 'BE', countryName: 'Belgique', continent: 'Europe', defaultRegion: 'Bruxelles', defaultCity: 'Bruxelles', lat: 50.8503, lng: 4.3517 },
  CH: { countryCode: 'CH', countryName: 'Suisse', continent: 'Europe', defaultRegion: 'Genève', defaultCity: 'Genève', lat: 46.2044, lng: 6.1432 },
  DE: { countryCode: 'DE', countryName: 'Allemagne', continent: 'Europe', defaultRegion: 'Berlin', defaultCity: 'Berlin', lat: 52.52, lng: 13.405 },
  GB: { countryCode: 'GB', countryName: 'Royaume-Uni', continent: 'Europe', defaultRegion: 'London', defaultCity: 'Londres', lat: 51.5072, lng: -0.1276 },
  ES: { countryCode: 'ES', countryName: 'Espagne', continent: 'Europe', defaultRegion: 'Madrid', defaultCity: 'Madrid', lat: 40.4168, lng: -3.7038 },
  IT: { countryCode: 'IT', countryName: 'Italie', continent: 'Europe', defaultRegion: 'Lazio', defaultCity: 'Rome', lat: 41.9028, lng: 12.4964 },
  CA: { countryCode: 'CA', countryName: 'Canada', continent: 'Amérique du Nord', defaultRegion: 'Québec', defaultCity: 'Montréal', lat: 45.5017, lng: -73.5673 },
  US: { countryCode: 'US', countryName: 'États-Unis', continent: 'Amérique du Nord', defaultRegion: 'New York', defaultCity: 'New York', lat: 40.7128, lng: -74.006 },
  BR: { countryCode: 'BR', countryName: 'Brésil', continent: 'Amérique du Sud', defaultRegion: 'São Paulo', defaultCity: 'São Paulo', lat: -23.5505, lng: -46.6333 },
  AE: { countryCode: 'AE', countryName: 'Émirats Arabes Unis', continent: 'Asie', defaultRegion: 'Dubaï', defaultCity: 'Dubaï', lat: 25.2048, lng: 55.2708 },
  IN: { countryCode: 'IN', countryName: 'Inde', continent: 'Asie', defaultRegion: 'Maharashtra', defaultCity: 'Mumbai', lat: 19.076, lng: 72.8777 },
  CN: { countryCode: 'CN', countryName: 'Chine', continent: 'Asie', defaultRegion: 'Guangdong', defaultCity: 'Shenzhen', lat: 22.5431, lng: 114.0579 },
};

const CITY_COORDS: Record<string, { lat: number; lng: number }> = {
  cotonou: { lat: 6.3703, lng: 2.3912 },
  'porto-novo': { lat: 6.4969, lng: 2.6289 },
  parakou: { lat: 9.3372, lng: 2.6303 },
  abomey: { lat: 7.1829, lng: 1.9912 },
  calavi: { lat: 6.4485, lng: 2.3557 },
  lome: { lat: 6.1375, lng: 1.2123 },
  lomé: { lat: 6.1375, lng: 1.2123 },
  abidjan: { lat: 5.36, lng: -4.0083 },
  bouake: { lat: 7.6939, lng: -5.0303 },
  dakar: { lat: 14.7167, lng: -17.4677 },
  douala: { lat: 4.0511, lng: 9.7679 },
  yaounde: { lat: 3.848, lng: 11.5021 },
  yaoundé: { lat: 3.848, lng: 11.5021 },
  ouagadougou: { lat: 12.3714, lng: -1.5197 },
  bamako: { lat: 12.6392, lng: -8.0029 },
  niamey: { lat: 13.5116, lng: 2.1254 },
  libreville: { lat: 0.4162, lng: 9.4673 },
  kinshasa: { lat: -4.4419, lng: 15.2663 },
  paris: { lat: 48.8566, lng: 2.3522 },
  lyon: { lat: 45.764, lng: 4.8357 },
  marseille: { lat: 43.2965, lng: 5.3698 },
  montreal: { lat: 45.5017, lng: -73.5673 },
  montréal: { lat: 45.5017, lng: -73.5673 },
  'new york': { lat: 40.7128, lng: -74.006 },
  lagos: { lat: 6.5244, lng: 3.3792 },
  accra: { lat: 5.6037, lng: -0.187 },
  casablanca: { lat: 33.5731, lng: -7.5898 },
  dubai: { lat: 25.2048, lng: 55.2708 },
};

export interface ParsedTelemetry {
  continent: string;
  countryCode: string;
  region: string | null;
  city: string | null;
  district: string | null;
  latitude: number;
  longitude: number;
  deviceType: string;
  osName: string;
  browserName: string;
  connectionType: string;
  trafficSource: string;
  referrerHost: string | null;
}

function readHeader(headers: IncomingHttpHeaders | undefined, key: string): string | null {
  if (!headers) return null;
  const val = headers[key];
  const s = Array.isArray(val) ? val[0] : val;
  return s && s.trim() ? decodeHeaderVal(s.trim()) : null;
}

function decodeHeaderVal(v: string): string {
  try {
    return decodeURIComponent(v);
  } catch {
    return v;
  }
}

export function parseUserAgentInfo(uaRaw?: string | null): {
  deviceType: string;
  osName: string;
  browserName: string;
} {
  const ua = uaRaw || '';
  const lower = ua.toLowerCase();

  let deviceType = 'desktop';
  if (/ipad|tablet|playbook|silk/i.test(ua) || (/android/i.test(ua) && !/mobile/i.test(ua))) {
    deviceType = 'tablet';
  } else if (/mobi|iphone|ipod|android|blackberry|opera mini|iemobile|whatsapp/i.test(ua)) {
    deviceType = 'mobile';
  } else if (!ua || lower.includes('postback')) {
    deviceType = 'serveur';
  }

  let osName = 'Autre OS';
  if (/android/i.test(ua)) osName = 'Android';
  else if (/iphone|ipad|ipod/i.test(ua)) osName = 'iOS';
  else if (/windows/i.test(ua)) osName = 'Windows';
  else if (/mac os x|macintosh/i.test(ua)) osName = 'macOS';
  else if (/linux/i.test(ua)) osName = 'Linux';

  let browserName = 'Navigateur Web';
  if (/whatsapp/i.test(ua)) browserName = 'WhatsApp In-App';
  else if (/fbav|fban|facebook/i.test(ua)) browserName = 'Facebook Browser';
  else if (/instagram/i.test(ua)) browserName = 'Instagram WebView';
  else if (/telegram|tgweb/i.test(ua)) browserName = 'Telegram WebView';
  else if (/tiktok|musical_ly|bytedance/i.test(ua)) browserName = 'TikTok WebView';
  else if (/edg\//i.test(ua)) browserName = 'Edge';
  else if (/chrome|crios/i.test(ua) && !/edg/i.test(ua)) browserName = 'Chrome';
  else if (/safari/i.test(ua) && !/chrome|crios/i.test(ua)) browserName = 'Safari';
  else if (/firefox|fxios/i.test(ua)) browserName = 'Firefox';
  else if (/s2s-postback/i.test(ua)) browserName = 'API Postback S2S';

  return { deviceType, osName, browserName };
}

export function extractRequestTelemetry(params: {
  headers?: IncomingHttpHeaders;
  userAgent?: string;
  fallbackCountryCode?: string | null;
  fallbackRegion?: string | null;
  fallbackCity?: string | null;
  fallbackDistrict?: string | null;
  campaignChannelType?: string | null;
  explicitSource?: string | null;
  metadata?: Record<string, unknown>;
}): ParsedTelemetry {
  const headers = params.headers;
  const meta = params.metadata || {};

  const detectedCountry =
    (typeof meta.countryCode === 'string' && meta.countryCode.trim().length === 2
      ? meta.countryCode.trim().toUpperCase()
      : null) ||
    (headers ? detectCountryFromHeaders(headers, params.fallbackCountryCode || 'BJ') : null) ||
    (params.fallbackCountryCode ? params.fallbackCountryCode.toUpperCase() : 'BJ');

  const metaCountry = WORLD_COUNTRY_META[detectedCountry] || WORLD_COUNTRY_META.BJ;
  const isFallbackCountry =
    !params.fallbackCountryCode || detectedCountry === params.fallbackCountryCode.toUpperCase();

  const headerRegion =
    readHeader(headers, 'x-appengine-region') ||
    readHeader(headers, 'x-vercel-ip-country-region') ||
    readHeader(headers, 'cf-region') ||
    (typeof meta.region === 'string' ? meta.region : null);

  const headerCity =
    readHeader(headers, 'x-appengine-city') ||
    readHeader(headers, 'x-vercel-ip-city') ||
    readHeader(headers, 'cf-ipcity') ||
    (typeof meta.city === 'string' ? meta.city : null);

  const headerDistrict =
    readHeader(headers, 'x-geo-district') ||
    (typeof meta.district === 'string' ? meta.district : null);

  const region = headerRegion || (isFallbackCountry ? params.fallbackRegion : null) || metaCountry.defaultRegion;
  const city = headerCity || (isFallbackCountry ? params.fallbackCity : null) || metaCountry.defaultCity;
  const district = headerDistrict || (isFallbackCountry ? params.fallbackDistrict : null) || null;

  let latitude = metaCountry.lat;
  let longitude = metaCountry.lng;

  const latHeader = readHeader(headers, 'x-vercel-ip-latitude') || readHeader(headers, 'cf-iplatitude');
  const lngHeader = readHeader(headers, 'x-vercel-ip-longitude') || readHeader(headers, 'cf-iplongitude');
  const appEngineLatLng = readHeader(headers, 'x-appengine-citylatlong');

  if (latHeader && lngHeader && !Number.isNaN(Number(latHeader)) && !Number.isNaN(Number(lngHeader))) {
    latitude = Number(latHeader);
    longitude = Number(lngHeader);
  } else if (appEngineLatLng && appEngineLatLng.includes(',')) {
    const [la, ln] = appEngineLatLng.split(',').map(Number);
    if (Number.isFinite(la) && Number.isFinite(ln)) {
      latitude = la;
      longitude = ln;
    }
  } else {
    const atlas = resolveCityAtlas(city, detectedCountry);
    const districtMatch = atlas && district ? findDistrictInAtlas(atlas, district) : null;
    if (districtMatch) {
      const jittered = applyKAnonymityJitter(
        districtMatch.center[0],
        districtMatch.center[1],
        `${detectedCountry}|${city}|${district}|${Date.now()}`
      );
      latitude = jittered.lat;
      longitude = jittered.lng;
    } else if (city && CITY_COORDS[city.toLowerCase()]) {
      latitude = CITY_COORDS[city.toLowerCase()].lat;
      longitude = CITY_COORDS[city.toLowerCase()].lng;
    } else if (atlas) {
      latitude = atlas.center[0];
      longitude = atlas.center[1];
    }
  }

  const ua = params.userAgent || readHeader(headers, 'user-agent') || '';
  const uaInfo = parseUserAgentInfo(ua);

  const ect = readHeader(headers, 'ect') || readHeader(headers, 'x-network-type') || (typeof meta.connectionType === 'string' ? meta.connectionType : null);
  let connectionType = 'Wi-Fi / Haut Débit';
  if (ect) {
    const cleanEct = ect.toLowerCase();
    if (cleanEct.includes('5g')) connectionType = '5G Mobile';
    else if (cleanEct.includes('4g')) connectionType = '4G Mobile';
    else if (cleanEct.includes('3g')) connectionType = '3G Mobile';
    else if (cleanEct.includes('2g')) connectionType = '2G Mobile';
    else if (cleanEct.includes('wifi') || cleanEct.includes('wi-fi')) connectionType = 'Wi-Fi';
    else connectionType = ect.slice(0, 32);
  } else if (uaInfo.deviceType === 'mobile') {
    connectionType = '4G / 5G Mobile';
  }

  const refHeader = readHeader(headers, 'referer') || readHeader(headers, 'referrer');
  let referrerHost: string | null = null;
  if (refHeader) {
    try {
      referrerHost = new URL(refHeader).hostname;
    } catch {
      referrerHost = refHeader.slice(0, 80);
    }
  }

  let trafficSource = params.explicitSource || (typeof meta.source === 'string' ? meta.source : '') || '';
  if (!trafficSource && referrerHost) {
    const rh = referrerHost.toLowerCase();
    if (rh.includes('whatsapp') || rh.includes('wa.me')) {
      trafficSource = params.campaignChannelType === 'whatsapp_channel' ? 'whatsapp_channel' : 'whatsapp_status';
    } else if (rh.includes('tiktok') || rh.includes('musical.ly')) {
      trafficSource = 'tiktok';
    } else if (rh.includes('facebook') || rh.includes('fb.com')) {
      trafficSource = 'facebook';
    } else if (rh.includes('instagram')) {
      trafficSource = 'instagram';
    } else if (rh.includes('t.me') || rh.includes('telegram')) {
      trafficSource = 'telegram';
    } else if (rh.includes('.') && !rh.includes('localhost') && !rh.includes('whatsads')) {
      trafficSource = 'web_partner';
    }
  }
  if (!trafficSource && ua) {
    if (/whatsapp/i.test(ua)) {
      trafficSource = params.campaignChannelType === 'whatsapp_channel' ? 'whatsapp_channel' : 'whatsapp_status';
    } else if (/tiktok|musical_ly|bytedance/i.test(ua)) {
      trafficSource = 'tiktok';
    } else if (/fbav|fban|facebook/i.test(ua)) {
      trafficSource = 'facebook';
    } else if (/instagram/i.test(ua)) {
      trafficSource = 'instagram';
    } else if (/telegram|tgweb/i.test(ua)) {
      trafficSource = 'telegram';
    }
  }
  if (!trafficSource) {
    trafficSource = params.campaignChannelType || 'whatsapp_status';
  }

  return {
    continent: metaCountry.continent,
    countryCode: detectedCountry,
    region,
    city,
    district,
    latitude,
    longitude,
    deviceType: uaInfo.deviceType,
    osName: uaInfo.osName,
    browserName: uaInfo.browserName,
    connectionType,
    trafficSource,
    referrerHost,
  };
}

function detectDefaultModeFromSectorAndRole(role: string, sector?: string | null, hasAddress?: boolean): GeoMatrixProfileMode {
  const s = String(sector || '').toLowerCase();
  if (role === 'publisher') return 'local_creator';
  if (/restaur|food|traiteur|fast|caf[eé]|pizz|livraison|boulanger/i.test(s)) return 'restaurant_delivery';
  if (/boutique|magasin|mode|cosmet|pr[eê]t|salon|coiff|commerce|friperie|artisan/i.test(s) || hasAddress) {
    return 'retail_store';
  }
  return 'ecommerce_brand';
}

export function getUserGeoMatrixPrefs(userId: string, role: string): GeoMatrixUserPrefs {
  const db = getDb();
  const userRow = db
    .prepare('SELECT country_code, geo_matrix_prefs_json FROM users WHERE id = ?')
    .get(userId) as { country_code: string; geo_matrix_prefs_json?: string | null } | undefined;

  let saved: Partial<GeoMatrixUserPrefs> | null = null;
  if (userRow?.geo_matrix_prefs_json) {
    try {
      const parsed = JSON.parse(userRow.geo_matrix_prefs_json) as Partial<GeoMatrixUserPrefs>;
      if (parsed && typeof parsed === 'object' && parsed.preferredMode) {
        saved = parsed;
      }
    } catch {}
  }

  let defaultAnchor: StoreAnchorConfig | null = null;
  let inferredSector: string | null = null;
  let hasPhysicalAddr = false;

  if (role === 'publisher') {
    const pub = db
      .prepare('SELECT public_name, country_code, city, district FROM publisher_profiles WHERE user_id = ?')
      .get(userId) as { public_name: string; country_code: string; city: string | null; district: string | null } | undefined;
    const atlas = resolveCityAtlas(pub?.city, pub?.country_code || userRow?.country_code || 'BJ');
    const dist = atlas && pub?.district ? findDistrictInAtlas(atlas, pub.district) : null;
    if (atlas) {
      defaultAnchor = {
        name: pub?.public_name || 'Ma Zone Influence',
        address: pub?.district ? `${pub.district}, ${atlas.cityName}` : atlas.cityName,
        city: atlas.cityName,
        countryCode: atlas.countryCode,
        lat: dist ? dist.center[0] : atlas.center[0],
        lng: dist ? dist.center[1] : atlas.center[1],
        radiusMinutes: 15,
      };
    }
  } else {
    const adv = db
      .prepare('SELECT company_name, sector, country_code, city, billing_address FROM advertiser_profiles WHERE user_id = ?')
      .get(userId) as
      | { company_name: string; sector: string; country_code: string; city: string | null; billing_address: string | null }
      | undefined;
    inferredSector = adv?.sector || null;
    hasPhysicalAddr = Boolean(adv?.billing_address && adv.billing_address.trim().length > 3);
    const atlas = resolveCityAtlas(adv?.city, adv?.country_code || userRow?.country_code || 'BJ');
    if (atlas) {
      defaultAnchor = {
        name: adv?.company_name || 'Ma Boutique',
        address: adv?.billing_address || atlas.cityName,
        city: atlas.cityName,
        countryCode: atlas.countryCode,
        lat: atlas.center[0],
        lng: atlas.center[1],
        radiusMinutes: 15,
      };
    }
  }

  const mode: GeoMatrixProfileMode =
    saved?.preferredMode && GEO_MATRIX_PROFILES[saved.preferredMode]
      ? saved.preferredMode
      : detectDefaultModeFromSectorAndRole(role, inferredSector, hasPhysicalAddr);

  const pack = GEO_MATRIX_PROFILES[mode];
  return {
    preferredMode: mode,
    layers: {
      isochrones: saved?.layers?.isochrones ?? pack.defaultLayers.isochrones,
      districtPolygons: saved?.layers?.districtPolygons ?? pack.defaultLayers.districtPolygons,
      influenceHubs: saved?.layers?.influenceHubs ?? pack.defaultLayers.influenceHubs,
      streetHdZoom: saved?.layers?.streetHdZoom ?? pack.defaultLayers.streetHdZoom,
    },
    storeAnchor: saved?.storeAnchor ?? defaultAnchor,
    selectedChannels: Array.isArray(saved?.selectedChannels) ? saved.selectedChannels : undefined,
    updatedAt: saved?.updatedAt,
  };
}

export function saveUserGeoMatrixPrefs(userId: string, role: string, incoming: Partial<GeoMatrixUserPrefs>): GeoMatrixUserPrefs {
  const current = getUserGeoMatrixPrefs(userId, role);
  const nextMode: GeoMatrixProfileMode =
    incoming.preferredMode && GEO_MATRIX_PROFILES[incoming.preferredMode]
      ? incoming.preferredMode
      : current.preferredMode;

  const nextAnchor =
    incoming.storeAnchor !== undefined
      ? incoming.storeAnchor
      : current.storeAnchor;

  const merged: GeoMatrixUserPrefs = {
    preferredMode: nextMode,
    layers: {
      isochrones: incoming.layers?.isochrones ?? current.layers.isochrones,
      districtPolygons: incoming.layers?.districtPolygons ?? current.layers.districtPolygons,
      influenceHubs: incoming.layers?.influenceHubs ?? current.layers.influenceHubs,
      streetHdZoom: incoming.layers?.streetHdZoom ?? current.layers.streetHdZoom,
    },
    storeAnchor: nextAnchor,
    selectedChannels: Array.isArray(incoming.selectedChannels) ? incoming.selectedChannels : current.selectedChannels,
    updatedAt: new Date().toISOString(),
  };

  const db = getDb();
  db.prepare('UPDATE users SET geo_matrix_prefs_json = ?, updated_at = ? WHERE id = ?').run(
    JSON.stringify(merged),
    merged.updatedAt!,
    userId
  );
  schedulePostgresTablesSync(['users'], 400);

  return merged;
}

export function getWorldTrafficAnalytics(params: {
  userId: string;
  role: string;
  domainScope?: 'all' | 'social' | 'web_ads' | 'smart_links' | 'local_commerce';
  windowMinutes?: number;
  eventType?: string;
  status?: string;
  countryCode?: string;
  campaignId?: string;
  clientId?: string;
  trafficSource?: string;
  publisherId?: string;
  websiteId?: string;
}) {
  const db = getDb();
  const isAdmin =
    params.role.includes('admin') ||
    ['moderator', 'support', 'analyst', 'compliance_officer'].includes(params.role);
  const isAgency = params.role === 'agency';
  const includeRawIp = params.role !== 'publisher';
  const domainScope = params.domainScope || 'all';

  let pubId: string | null = null;
  if (params.role === 'publisher') {
    const pubRow = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(params.userId) as
      | { id: string }
      | undefined;
    pubId = pubRow?.id || '__none__';
  }

  let filterPublisherUserId: string | null = null;
  if (params.publisherId && params.publisherId !== 'ALL' && params.role !== 'publisher') {
    const pubUserRow = db
      .prepare('SELECT user_id FROM publisher_profiles WHERE id = ?')
      .get(params.publisherId) as { user_id?: string } | undefined;
    filterPublisherUserId = pubUserRow?.user_id || '__none__';
  }

  const windowMin = Number(params.windowMinutes || 0);
  const cutoffIso = windowMin > 0 ? new Date(Date.now() - windowMin * 60_000).toISOString() : null;

  const hasWebsiteFilter = Boolean(params.websiteId && params.websiteId !== 'ALL');
  const includeSocial = !hasWebsiteFilter && (domainScope === 'all' || domainScope === 'social');
  const includeWebAds = domainScope === 'all' || domainScope === 'web_ads' || hasWebsiteFilter;
  const includeSmartLinks = !hasWebsiteFilter && (domainScope === 'all' || domainScope === 'smart_links');
  const includeLocalCommerce = !hasWebsiteFilter && (domainScope === 'all' || domainScope === 'local_commerce');
  const isPublisherViewer = params.role === 'publisher' || params.role === 'creator' || params.role === 'influencer';
  const publisherAffRef = `PUB-${String(params.userId || '').slice(0, 6).toUpperCase()}`;

  let rows: Array<Record<string, unknown>> = [];

  if (includeSocial && (!params.trafficSource || (params.trafficSource !== 'web_ads' && params.trafficSource !== 'smart_links' && params.trafficSource !== 'local_commerce'))) {
    let sql = `
      SELECT te.id, te.campaign_id, te.publisher_id, te.event_type, te.status, te.rejection_reason,
             te.ip_hash, te.ua_hash, te.metadata_json,
             te.is_bot_flagged, te.continent, te.country_code, te.region, te.city, te.district,
             te.latitude, te.longitude, te.device_type, te.os_name, te.browser_name,
             te.connection_type, te.traffic_source, te.referrer_host, te.created_at,
             c.title as campaign_title, c.channel_type as campaign_channel, c.country_code as campaign_country,
             COALESCE(c.client_id, ac_name.id) as campaign_client_id,
             COALESCE(ac.name, ac_name.name, c.client_name) as campaign_client_name,
             pp.public_name as publisher_name, pp.city as publisher_city, pp.region as publisher_region, pp.district as publisher_district,
             NULL as ip_address, NULL as evidence_sha256, NULL as language, 0 as is_repeat_visit, NULL as visit_objective,
             NULL as age_bracket, NULL as gender, 'social' as event_domain
      FROM tracking_events te
      JOIN campaigns c ON c.id = te.campaign_id
      LEFT JOIN agency_clients ac ON ac.id = c.client_id
      LEFT JOIN agency_clients ac_name ON c.client_id IS NULL AND c.client_name IS NOT NULL AND LOWER(ac_name.name) = LOWER(c.client_name) AND ac_name.owner_user_id = c.advertiser_user_id
      LEFT JOIN publisher_profiles pp ON pp.id = te.publisher_id
      WHERE 1=1
    `;
    const sqlParams: Array<string | number> = [];

    if (!isAdmin) {
      if (params.role === 'publisher') {
        sql += ' AND te.publisher_id = ?';
        sqlParams.push(pubId!);
      } else if (isAgency) {
        sql += ' AND (c.advertiser_user_id = ? OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))';
        sqlParams.push(params.userId, params.userId);
      } else {
        sql += ' AND c.advertiser_user_id = ?';
        sqlParams.push(params.userId);
      }
    }

    if (cutoffIso) {
      sql += ' AND te.created_at >= ?';
      sqlParams.push(cutoffIso);
    }
    if (params.eventType && params.eventType !== 'all') {
      sql += ' AND te.event_type = ?';
      sqlParams.push(params.eventType);
    }
    if (params.status && params.status !== 'all') {
      sql += ' AND te.status = ?';
      sqlParams.push(params.status);
    }
    if (params.countryCode && params.countryCode !== 'ALL') {
      sql += ' AND UPPER(COALESCE(te.country_code, c.country_code)) = UPPER(?)';
      sqlParams.push(params.countryCode);
    }
    if (params.campaignId && params.campaignId !== 'ALL') {
      sql += ' AND te.campaign_id = ?';
      sqlParams.push(params.campaignId);
    }
    if (params.clientId && params.clientId !== 'ALL') {
      const matchedClient = db
        .prepare('SELECT id, name FROM agency_clients WHERE id = ?')
        .get(params.clientId) as { id: string; name: string } | undefined;
      if (matchedClient) {
        sql += " AND (c.client_id = ? OR (c.client_id IS NULL AND LOWER(COALESCE(c.client_name, '')) = LOWER(?)))";
        sqlParams.push(matchedClient.id, matchedClient.name);
      } else {
        sql += " AND (c.client_id = ? OR LOWER(COALESCE(c.client_name, '')) = LOWER(?))";
        sqlParams.push(params.clientId, params.clientId);
      }
    }
    if (params.trafficSource && params.trafficSource !== 'ALL') {
      sql += ' AND LOWER(COALESCE(te.traffic_source, c.channel_type)) = LOWER(?)';
      sqlParams.push(params.trafficSource);
    }
    if (params.publisherId && params.publisherId !== 'ALL' && params.role !== 'publisher') {
      sql += ' AND te.publisher_id = ?';
      sqlParams.push(params.publisherId);
    }

    sql += ' ORDER BY te.created_at DESC LIMIT 2000';
    rows = rows.concat(db.prepare(sql).all(...sqlParams) as Array<Record<string, unknown>>);
  }

  if (includeWebAds && (!params.trafficSource || params.trafficSource === 'ALL' || params.trafficSource === 'web_ads')) {
    let wSql = `
      SELECT
        e.id,
        COALESCE(e.web_campaign_id, 'web_direct') as campaign_id,
        w.id as publisher_id,
        CASE
          WHEN e.event_type IN ('web_ad_impression', 'web_ad_viewable_impression') THEN 'impression'
          WHEN e.event_type IN ('web_ad_click', 'web_whatsapp_click', 'web_phone_click') THEN 'click'
          WHEN e.event_type IN ('web_lead', 'web_signup') THEN 'lead'
          ELSE 'conversion'
        END as event_type,
        CASE WHEN e.quality_status = 'green' THEN 'validated' ELSE 'rejected' END as status,
        e.quality_reason as rejection_reason,
        e.ip_hash, e.ua_hash,
        NULL as metadata_json,
        COALESCE(e.is_bot_flagged, 0) as is_bot_flagged,
        e.continent,
        COALESCE(e.country_code, w.country_code, 'BJ') as country_code,
        e.region,
        e.city,
        e.district,
        e.latitude,
        e.longitude,
        e.device_type,
        e.os_name,
        e.browser_name,
        e.connection_type,
        'web_ads' as traffic_source,
        e.referrer_host,
        e.created_at,
        COALESCE(wc.title, 'Diffusion Web · ' || w.domain) as campaign_title,
        'web_ads' as campaign_channel,
        w.country_code as campaign_country,
        COALESCE(wc.client_id, sc.client_id, ac.id) as campaign_client_id,
        COALESCE(ac.name, sc.client_name) as campaign_client_name,
        w.domain as publisher_name,
        NULL as publisher_city, NULL as publisher_region, NULL as publisher_district,
        e.ip_address,
        e.evidence_sha256,
        e.language,
        COALESCE(e.is_repeat_visit, 0) as is_repeat_visit,
        e.visit_objective,
        e.age_bracket,
        e.gender,
        e.isp_or_asn as w_isp_or_asn,
        e.latency_ms as w_latency_ms,
        COALESCE(e.webrtc_leak, 0) as w_webrtc_leak,
        e.browser_timezone as w_browser_timezone,
        e.browser_locale as w_browser_locale,
        e.vpn_risk_score as w_vpn_risk_score,
        'web_ads' as event_domain
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_campaigns wc ON wc.id = e.web_campaign_id
      LEFT JOIN campaigns sc ON sc.id = wc.campaign_id
      LEFT JOIN agency_clients ac ON ac.id = COALESCE(wc.client_id, sc.client_id)
      WHERE 1=1
    `;
    const wArgs: Array<string | number> = [];
    if (!isAdmin) {
      if (params.role === 'publisher') {
        wSql += ' AND w.publisher_user_id = ?';
        wArgs.push(params.userId);
      } else if (isAgency) {
        wSql += ` AND (wc.advertiser_user_id = ? OR sc.advertiser_user_id = ? OR wc.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?) OR sc.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))`;
        wArgs.push(params.userId, params.userId, params.userId, params.userId);
      } else {
        wSql += ' AND wc.advertiser_user_id = ?';
        wArgs.push(params.userId);
      }
    }
    if (cutoffIso) {
      wSql += ' AND e.created_at >= ?';
      wArgs.push(cutoffIso);
    }
    if (params.websiteId && params.websiteId !== 'ALL') {
      wSql += ' AND w.id = ?';
      wArgs.push(params.websiteId);
    }
    if (params.campaignId && params.campaignId !== 'ALL') {
      wSql += ' AND e.web_campaign_id = ?';
      wArgs.push(params.campaignId);
    }
    if (params.clientId && params.clientId !== 'ALL') {
      const matchedClient = db
        .prepare('SELECT id, name FROM agency_clients WHERE id = ?')
        .get(params.clientId) as { id: string; name: string } | undefined;
      if (matchedClient) {
        wSql += " AND (COALESCE(wc.client_id, sc.client_id) = ? OR (COALESCE(wc.client_id, sc.client_id) IS NULL AND LOWER(COALESCE(sc.client_name, '')) = LOWER(?)))";
        wArgs.push(matchedClient.id, matchedClient.name);
      } else {
        wSql += " AND (COALESCE(wc.client_id, sc.client_id) = ? OR LOWER(COALESCE(sc.client_name, '')) = LOWER(?))";
        wArgs.push(params.clientId, params.clientId);
      }
    }
    if (filterPublisherUserId) {
      wSql += ' AND w.publisher_user_id = ?';
      wArgs.push(filterPublisherUserId);
    }
    if (params.countryCode && params.countryCode !== 'ALL') {
      wSql += ' AND UPPER(COALESCE(e.country_code, w.country_code)) = UPPER(?)';
      wArgs.push(params.countryCode);
    }
    wSql += ' ORDER BY e.created_at DESC LIMIT 1500';
    const webRows = db.prepare(wSql).all(...wArgs) as Array<Record<string, unknown>>;
    for (const wr of webRows) {
      if (params.eventType && params.eventType !== 'all' && String(wr.event_type) !== params.eventType) continue;
      if (params.status && params.status !== 'all' && String(wr.status) !== params.status) continue;
      wr.metadata_json = JSON.stringify({
        ispOrAsn: wr.w_isp_or_asn || null,
        latencyMs: wr.w_latency_ms != null ? Number(wr.w_latency_ms) : null,
        webrtcLeak: Number(wr.w_webrtc_leak || 0) === 1,
        browserTimezone: wr.w_browser_timezone || null,
        browserLocale: wr.w_browser_locale || null,
        vpnRiskScore: wr.w_vpn_risk_score != null ? Number(wr.w_vpn_risk_score) : null,
        evidenceSha256: wr.evidence_sha256 || null,
      });
      rows.push(wr);
    }
  }

  if (includeSmartLinks && (!params.trafficSource || params.trafficSource === 'ALL' || params.trafficSource === 'smart_links')) {
    let sSql = `
      SELECT
        e.id,
        l.id as campaign_id,
        l.owner_user_id as publisher_id,
        'click' as event_type,
        CASE WHEN COALESCE(e.is_bot, 0) = 1 THEN 'rejected' ELSE 'validated' END as status,
        CASE WHEN COALESCE(e.is_bot, 0) = 1 THEN 'bot_or_vpn_blocked' ELSE NULL END as rejection_reason,
        e.ip_hash, NULL as ua_hash, NULL as metadata_json,
        COALESCE(e.is_bot, 0) as is_bot_flagged,
        e.continent, e.country_code, e.region, e.city, e.district,
        e.latitude, e.longitude, e.device_type, e.device_os as os_name, e.browser_name,
        'Direct / Web' as connection_type, 'smart_links' as traffic_source, e.referrer_host, e.created_at,
        'Smart Link · ' || l.title as campaign_title,
        'smart_links' as campaign_channel,
        e.country_code as campaign_country,
        NULL as campaign_client_id, NULL as campaign_client_name,
        '/s/' || l.short_code as publisher_name,
        NULL as publisher_city, NULL as publisher_region, NULL as publisher_district,
        e.ip_address,
        e.evidence_sha256,
        e.language,
        COALESCE(e.is_repeat_visit, 0) as is_repeat_visit,
        e.visit_objective,
        NULL as age_bracket, NULL as gender,
        NULL as s_isp_or_asn,
        e.latency_ms as s_latency_ms,
        COALESCE(e.webrtc_leak, 0) as s_webrtc_leak,
        e.vpn_risk_score as s_vpn_risk_score,
        'smart_links' as event_domain
      FROM smart_link_events e
      INNER JOIN smart_links l ON l.id = e.smart_link_id
      WHERE 1=1
    `;
    const sArgs: Array<string | number> = [];
    if (params.clientId && params.clientId !== 'ALL' && params.clientId !== 'DIRECT') {
      sSql += ' AND 1=0';
    }
    if (!isAdmin) {
      sSql += ' AND l.owner_user_id = ?';
      sArgs.push(params.userId);
    }
    if (filterPublisherUserId) {
      sSql += ' AND l.owner_user_id = ?';
      sArgs.push(filterPublisherUserId);
    }
    if (params.campaignId && params.campaignId !== 'ALL') {
      sSql += ' AND l.id = ?';
      sArgs.push(params.campaignId);
    }
    if (cutoffIso) {
      sSql += ' AND e.created_at >= ?';
      sArgs.push(cutoffIso);
    }
    if (params.countryCode && params.countryCode !== 'ALL') {
      sSql += ' AND UPPER(e.country_code) = UPPER(?)';
      sArgs.push(params.countryCode);
    }
    sSql += ' ORDER BY e.created_at DESC LIMIT 1000';
    const slRows = db.prepare(sSql).all(...sArgs) as Array<Record<string, unknown>>;
    for (const sr of slRows) {
      if (params.eventType && params.eventType !== 'all' && String(sr.event_type) !== params.eventType) continue;
      if (params.status && params.status !== 'all' && String(sr.status) !== params.status) continue;
      sr.metadata_json = JSON.stringify({
        ispOrAsn: sr.s_isp_or_asn || null,
        latencyMs: sr.s_latency_ms != null ? Number(sr.s_latency_ms) : null,
        webrtcLeak: Number(sr.s_webrtc_leak || 0) === 1,
        vpnRiskScore: sr.s_vpn_risk_score != null ? Number(sr.s_vpn_risk_score) : null,
        evidenceSha256: sr.evidence_sha256 || null,
      });
      rows.push(sr);
    }
  }

  if (includeLocalCommerce && (!params.trafficSource || params.trafficSource === 'ALL' || params.trafficSource === 'local_commerce')) {
    const lcCoords: Record<string, [number, number, string]> = {
      BJ: [6.3703, 2.3912, 'Africa'],
      TG: [6.1319, 1.2228, 'Africa'],
      CI: [5.3599, -4.0083, 'Africa'],
      SN: [14.7167, -17.4677, 'Africa'],
      CM: [4.0511, 9.7679, 'Africa'],
      BF: [12.3714, -1.5197, 'Africa'],
      ML: [12.6392, -8.0029, 'Africa'],
      GN: [9.6412, -13.5784, 'Africa'],
      NE: [13.5116, 2.1254, 'Africa'],
      GA: [0.4162, 9.4673, 'Africa'],
      CD: [-4.4419, 15.2663, 'Africa'],
      NG: [6.5244, 3.3792, 'Africa'],
      GH: [5.6037, -0.187, 'Africa'],
      MA: [33.5731, -7.5898, 'Africa'],
      DZ: [36.7538, 3.0588, 'Africa'],
      TN: [36.8065, 10.1815, 'Africa'],
      FR: [48.8566, 2.3522, 'Europe'],
      BE: [50.8503, 4.3517, 'Europe'],
      CA: [45.5017, -73.5673, 'North America'],
      US: [40.7128, -74.006, 'North America'],
    };

    let lcSql = `
      SELECT
        e.id,
        b.id as campaign_id,
        b.owner_user_id as publisher_id,
        CASE
          WHEN e.event_type IN ('local_store_view', 'local_product_view') THEN 'impression'
          WHEN e.event_type IN ('local_whatsapp_click', 'local_phone_click') THEN 'click'
          WHEN e.event_type IN ('local_quote_request', 'local_order_created') THEN 'lead'
          WHEN e.event_type = 'local_order_confirmed' THEN 'conversion'
          ELSE 'click'
        END as event_type,
        'validated' as status,
        NULL as rejection_reason,
        NULL as ip_hash, NULL as ua_hash, NULL as metadata_json,
        0 as is_bot_flagged,
        'Africa' as continent,
        COALESCE(NULLIF(UPPER(e.country_code), ''), UPPER(b.country_code), 'BJ') as country_code,
        e.region,
        COALESCE(NULLIF(e.city, ''), b.city) as city,
        NULL as district,
        e.latitude, e.longitude,
        COALESCE(e.device_type, 'mobile') as device_type,
        NULL as os_name, NULL as browser_name,
        'Vitrine Locale' as connection_type,
        'local_commerce' as traffic_source,
        e.affiliate_ref as referrer_host,
        e.created_at,
        'Vitrine · ' || b.business_name as campaign_title,
        'local_commerce' as campaign_channel,
        b.country_code as campaign_country,
        b.client_id as campaign_client_id,
        ac.name as campaign_client_name,
        '/vitrine/' || b.slug as publisher_name,
        b.city as publisher_city, NULL as publisher_region, NULL as publisher_district,
        NULL as ip_address,
        NULL as evidence_sha256,
        'fr' as language,
        0 as is_repeat_visit,
        e.event_type as visit_objective,
        NULL as age_bracket, NULL as gender,
        NULL as s_isp_or_asn,
        NULL as s_latency_ms,
        0 as s_webrtc_leak,
        NULL as s_vpn_risk_score,
        'local_commerce' as event_domain
      FROM business_events e
      INNER JOIN businesses b ON b.id = e.business_id
      LEFT JOIN agency_clients ac ON ac.id = b.client_id
      WHERE 1=1
    `;
    const lcArgs: Array<string | number> = [];
    if (!isAdmin) {
      if (isPublisherViewer) {
        lcSql += " AND UPPER(COALESCE(e.affiliate_ref, '')) = UPPER(?)";
        lcArgs.push(publisherAffRef);
      } else {
        lcSql += ' AND b.owner_user_id = ?';
        lcArgs.push(params.userId);
      }
    }
    if (filterPublisherUserId) {
      const fRef = `PUB-${String(filterPublisherUserId).slice(0, 6).toUpperCase()}`;
      lcSql += " AND UPPER(COALESCE(e.affiliate_ref, '')) = UPPER(?)";
      lcArgs.push(fRef);
    }
    if (params.clientId && params.clientId !== 'ALL') {
      if (params.clientId === 'DIRECT') {
        lcSql += ' AND b.client_id IS NULL';
      } else {
        lcSql += ' AND b.client_id = ?';
        lcArgs.push(params.clientId);
      }
    }
    if (params.campaignId && params.campaignId !== 'ALL') {
      lcSql += ' AND (b.id = ? OR e.source_campaign_id = ?)';
      lcArgs.push(params.campaignId, params.campaignId);
    }
    if (cutoffIso) {
      lcSql += ' AND e.created_at >= ?';
      lcArgs.push(cutoffIso);
    }
    if (params.countryCode && params.countryCode !== 'ALL') {
      lcSql += ' AND UPPER(COALESCE(e.country_code, b.country_code)) = UPPER(?)';
      lcArgs.push(params.countryCode);
    }
    lcSql += ' ORDER BY e.created_at DESC LIMIT 1000';
    try {
      const lcRows = db.prepare(lcSql).all(...lcArgs) as Array<Record<string, unknown>>;
      for (const lr of lcRows) {
        if (params.eventType && params.eventType !== 'all' && String(lr.event_type) !== params.eventType) continue;
        if (params.status && params.status !== 'all' && String(lr.status) !== params.status) continue;
        const cc = String(lr.country_code || 'BJ').toUpperCase();
        const fallback = lcCoords[cc] || [6.3703, 2.3912, 'Africa'];
        if (lr.latitude == null || lr.longitude == null) {
          lr.latitude = fallback[0];
          lr.longitude = fallback[1];
        }
        lr.continent = fallback[2];
        lr.metadata_json = JSON.stringify({
          affiliateRef: lr.referrer_host || null,
          rawLocalEvent: lr.visit_objective || null,
        });
        rows.push(lr);
      }
    } catch {
      // safe fallback if columns missing prior to migration
    }
  }

  rows.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  rows = rows.slice(0, 3000);

  const nowMs = Date.now();
  const fiveMinAgoMs = nowMs - 5 * 60_000;
  const sixtySecAgoMs = nowMs - 60_000;

  let activeLast5Min = 0;
  let activeLast60Sec = 0;
  let validatedImpressions = 0;
  let validatedClicks = 0;
  let validatedLeads = 0;
  let validatedConversions = 0;
  let blockedEvents = 0;

  const hotspotMap = new Map<
    string,
    {
      key: string;
      continent: string;
      countryCode: string;
      countryName: string;
      region: string;
      city: string;
      district: string | null;
      lat: number;
      lng: number;
      totalCount: number;
      recentCount: number;
      validatedCount: number;
      blockedCount: number;
      lastSeenAt: string;
      sources: Record<string, number>;
      devices: Record<string, number>;
    }
  >();

  const incBucket = (map: Map<string, number>, key: string) => {
    const k = key || 'Non précisé';
    map.set(k, (map.get(k) || 0) + 1);
  };

  const byContinent = new Map<string, number>();
  const byCountry = new Map<string, number>();
  const byCity = new Map<string, number>();
  const byDistrict = new Map<string, number>();
  const byDevice = new Map<string, number>();
  const byOs = new Map<string, number>();
  const byBrowser = new Map<string, number>();
  const byConnection = new Map<string, number>();
  const bySource = new Map<string, number>();
  const minuteSeries = new Map<string, number>();

  const byClientMap = new Map<
    string,
    {
      clientId: string;
      clientName: string;
      totalEvents: number;
      spectators: Set<string>;
      validatedImpressions: number;
      validatedClicks: number;
      validatedLeads: number;
      validatedConversions: number;
      blockedEvents: number;
      cityCounts: Map<string, number>;
      lastSeenAt: string;
    }
  >();

  const spectatorMap = new Map<
    string,
    {
      spectatorId: string;
      subscriberRef: string;
      ipHash: string | null;
      countryCode: string;
      countryName: string;
      region: string;
      city: string;
      district: string | null;
      lat: number;
      lng: number;
      deviceType: string;
      osName: string;
      browserName: string;
      connectionType: string;
      ispOrAsn: string | null;
      browserTimezone: string | null;
      browserLocale: string | null;
      latencyMs: number | null;
      webrtcLeak: boolean;
      totalEvents: number;
      validatedImpressions: number;
      validatedClicks: number;
      validatedLeads: number;
      validatedConversions: number;
      blockedEvents: number;
      clientsMap: Map<string, { clientId: string | null; clientName: string; count: number }>;
      campaignsMap: Map<string, { campaignId: string; campaignTitle: string; count: number }>;
      publishersMap: Map<string, { publisherId: string; publisherName: string; count: number }>;
      firstSeenAt: string;
      lastSeenAt: string;
      recentActions: Array<{
        id: string;
        eventType: string;
        status: string;
        rejectionReason: string | null;
        campaignTitle: string;
        clientName: string | null;
        publisherName: string | null;
        city: string;
        district: string | null;
        createdAt: string;
      }>;
    }
  >();

  const districtZoneMap = new Map<
    string,
    {
      key: string;
      countryCode: string;
      city: string;
      district: string;
      totalCount: number;
      validatedCount: number;
      blockedCount: number;
      recentCount: number;
      lat: number;
      lng: number;
      channels: Record<string, number>;
    }
  >();

  let spectatorCounter = 0;

  const liveEvents = rows.map((r) => {
    const cc = String(r.country_code || r.campaign_country || 'BJ').toUpperCase();
    const meta = WORLD_COUNTRY_META[cc] || WORLD_COUNTRY_META.BJ;
    const continent = String(r.continent || meta.continent);
    const region = String(r.region || r.publisher_region || meta.defaultRegion);
    const city = String(r.city || r.publisher_city || meta.defaultCity);
    const district = r.district ? String(r.district) : r.publisher_district ? String(r.publisher_district) : null;
    const atlas = resolveCityAtlas(city, cc);
    const districtDef = atlas && district ? findDistrictInAtlas(atlas, district) : null;
    let lat = Number.isFinite(Number(r.latitude)) && Number(r.latitude) !== 0 ? Number(r.latitude) : meta.lat;
    let lng = Number.isFinite(Number(r.longitude)) && Number(r.longitude) !== 0 ? Number(r.longitude) : meta.lng;
    // If stored coordinates are identical to the generic city/country centroid, project inside the neighborhood polygon with K-anonymity
    if (districtDef && Math.abs(lat - meta.lat) < 0.01 && Math.abs(lng - meta.lng) < 0.01) {
      const kJitter = applyKAnonymityJitter(districtDef.center[0], districtDef.center[1], String(r.id));
      lat = kJitter.lat;
      lng = kJitter.lng;
    }
    const deviceType = String(r.device_type || 'mobile');
    const osName = String(r.os_name || 'Android');
    const browserName = String(r.browser_name || 'WhatsApp In-App');
    const connectionType = String(r.connection_type || '4G / 5G Mobile');
    const trafficSource = String(r.traffic_source || r.campaign_channel || 'whatsapp_status');
    const createdAt = String(r.created_at);
    const ts = new Date(createdAt).getTime();
    const isRecent5m = Number.isFinite(ts) && ts >= fiveMinAgoMs;
    const isRecent60s = Number.isFinite(ts) && ts >= sixtySecAgoMs;
    const status = String(r.status);
    const eventType = String(r.event_type);
    const isBotFlagged = Number(r.is_bot_flagged || 0) === 1;

    if (isRecent5m) activeLast5Min += 1;
    if (isRecent60s) activeLast60Sec += 1;
    if (status === 'validated') {
      if (eventType === 'impression') validatedImpressions += 1;
      if (eventType === 'click') validatedClicks += 1;
      if (eventType === 'lead') validatedLeads += 1;
      if (eventType === 'conversion') validatedConversions += 1;
    } else if (status === 'rejected' || isBotFlagged) {
      blockedEvents += 1;
    }

    incBucket(byContinent, continent);
    incBucket(byCountry, `${meta.countryName} (${cc})`);
    incBucket(byCity, `${city}, ${cc}`);
    if (district) incBucket(byDistrict, `${district} (${city})`);
    incBucket(byDevice, deviceType);
    incBucket(byOs, osName);
    incBucket(byBrowser, browserName);
    incBucket(byConnection, connectionType);
    incBucket(bySource, trafficSource);
    const minKey = createdAt.slice(11, 16); // HH:MM
    incBucket(minuteSeries, minKey);

    if (district) {
      const dzKey = `${cc}|${city.toLowerCase()}|${district.toLowerCase()}`;
      const prevDz = districtZoneMap.get(dzKey);
      if (prevDz) {
        prevDz.totalCount += 1;
        if (isRecent5m) prevDz.recentCount += 1;
        if (status === 'validated') prevDz.validatedCount += 1;
        if (status === 'rejected' || isBotFlagged) prevDz.blockedCount += 1;
        prevDz.channels[trafficSource] = (prevDz.channels[trafficSource] || 0) + 1;
      } else {
        districtZoneMap.set(dzKey, {
          key: dzKey,
          countryCode: cc,
          city,
          district,
          totalCount: 1,
          recentCount: isRecent5m ? 1 : 0,
          validatedCount: status === 'validated' ? 1 : 0,
          blockedCount: status === 'rejected' || isBotFlagged ? 1 : 0,
          lat: districtDef ? districtDef.center[0] : lat,
          lng: districtDef ? districtDef.center[1] : lng,
          channels: { [trafficSource]: 1 },
        });
      }
    }

    const hotspotKey = `${cc}|${city.toLowerCase()}`;
    const existing = hotspotMap.get(hotspotKey);
    if (existing) {
      existing.totalCount += 1;
      if (isRecent5m) existing.recentCount += 1;
      if (status === 'validated') existing.validatedCount += 1;
      if (status === 'rejected' || isBotFlagged) existing.blockedCount += 1;
      existing.sources[trafficSource] = (existing.sources[trafficSource] || 0) + 1;
      existing.devices[deviceType] = (existing.devices[deviceType] || 0) + 1;
    } else {
      hotspotMap.set(hotspotKey, {
        key: hotspotKey,
        continent,
        countryCode: cc,
        countryName: meta.countryName,
        region,
        city,
        district,
        lat: atlas ? atlas.center[0] : lat,
        lng: atlas ? atlas.center[1] : lng,
        totalCount: 1,
        recentCount: isRecent5m ? 1 : 0,
        validatedCount: status === 'validated' ? 1 : 0,
        blockedCount: status === 'rejected' || isBotFlagged ? 1 : 0,
        lastSeenAt: createdAt,
        sources: { [trafficSource]: 1 },
        devices: { [deviceType]: 1 },
      });
    }

    let metaObj: Record<string, unknown> = {};
    if (typeof r.metadata_json === 'string' && r.metadata_json.trim().startsWith('{')) {
      try {
        metaObj = JSON.parse(r.metadata_json) as Record<string, unknown>;
      } catch {
        metaObj = {};
      }
    }
    const ipHashStr = r.ip_hash ? String(r.ip_hash) : '';
    const uaHashStr = r.ua_hash ? String(r.ua_hash) : '';
    const subscriberRef =
      typeof metaObj.subscriberRef === 'string' && metaObj.subscriberRef
        ? metaObj.subscriberRef
        : ipHashStr
        ? `SUB-${ipHashStr.slice(0, 10)}`
        : `SUB-${String(r.id).slice(0, 8)}`;

    const ispOrAsn = typeof metaObj.ispOrAsn === 'string' && metaObj.ispOrAsn ? metaObj.ispOrAsn : null;
    const latencyMs = typeof metaObj.latencyMs === 'number' && Number.isFinite(metaObj.latencyMs) ? metaObj.latencyMs : null;
    const webrtcLeak = Boolean(metaObj.webrtcLeak);
    const browserTimezone =
      typeof metaObj.browserTimezone === 'string' && metaObj.browserTimezone ? metaObj.browserTimezone : null;
    const browserLocale =
      typeof metaObj.browserLocale === 'string' && metaObj.browserLocale ? metaObj.browserLocale : null;
    const vpnRiskScore = typeof metaObj.vpnRiskScore === 'number' ? metaObj.vpnRiskScore : null;

    const clientIdVal = r.campaign_client_id ? String(r.campaign_client_id) : null;
    const clientNameVal = r.campaign_client_name ? String(r.campaign_client_name) : null;
    const campaignTitleVal = String(r.campaign_title || 'Campagne');
    const publisherIdVal = r.publisher_id ? String(r.publisher_id) : null;
    const publisherNameVal = r.publisher_name ? String(r.publisher_name) : null;
    const rejectionReasonVal = r.rejection_reason ? String(r.rejection_reason) : null;

    // Client-level summary aggregation (for Agencies & Admin)
    const clientBucketKey = clientIdVal || (clientNameVal ? `name:${clientNameVal.toLowerCase()}` : 'DIRECT');
    const clientBucketLabel = clientNameVal || 'Compte propre';
    const prevClient = byClientMap.get(clientBucketKey) || {
      clientId: clientIdVal || 'DIRECT',
      clientName: clientBucketLabel,
      totalEvents: 0,
      spectators: new Set<string>(),
      validatedImpressions: 0,
      validatedClicks: 0,
      validatedLeads: 0,
      validatedConversions: 0,
      blockedEvents: 0,
      cityCounts: new Map<string, number>(),
      lastSeenAt: createdAt,
    };
    prevClient.totalEvents += 1;
    prevClient.spectators.add(`${subscriberRef}|${uaHashStr}`);
    if (createdAt > prevClient.lastSeenAt) prevClient.lastSeenAt = createdAt;
    if (status === 'validated') {
      if (eventType === 'impression') prevClient.validatedImpressions += 1;
      else if (eventType === 'click') prevClient.validatedClicks += 1;
      else if (eventType === 'lead') prevClient.validatedLeads += 1;
      else if (eventType === 'conversion') prevClient.validatedConversions += 1;
    } else if (status === 'rejected' || isBotFlagged) {
      prevClient.blockedEvents += 1;
    }
    prevClient.cityCounts.set(`${city}, ${cc}`, (prevClient.cityCounts.get(`${city}, ${cc}`) || 0) + 1);
    byClientMap.set(clientBucketKey, prevClient);

    // Individual spectator profile aggregation
    const specKey = `${subscriberRef}|${uaHashStr || deviceType}|${cc}`;
    let spec = spectatorMap.get(specKey);
    if (!spec) {
      spectatorCounter += 1;
      spec = {
        spectatorId: `SPEC-${String(spectatorCounter).padStart(3, '0')}`,
        subscriberRef,
        ipHash: ipHashStr || null,
        countryCode: cc,
        countryName: meta.countryName,
        region,
        city,
        district,
        lat,
        lng,
        deviceType,
        osName,
        browserName,
        connectionType,
        ispOrAsn,
        browserTimezone,
        browserLocale,
        latencyMs,
        webrtcLeak,
        totalEvents: 0,
        validatedImpressions: 0,
        validatedClicks: 0,
        validatedLeads: 0,
        validatedConversions: 0,
        blockedEvents: 0,
        clientsMap: new Map(),
        campaignsMap: new Map(),
        publishersMap: new Map(),
        firstSeenAt: createdAt,
        lastSeenAt: createdAt,
        recentActions: [],
      };
      spectatorMap.set(specKey, spec);
    }
    spec.totalEvents += 1;
    if (!spec.ispOrAsn && ispOrAsn) spec.ispOrAsn = ispOrAsn;
    if (spec.latencyMs === null && latencyMs !== null) spec.latencyMs = latencyMs;
    if (webrtcLeak) spec.webrtcLeak = true;
    if (!spec.browserTimezone && browserTimezone) spec.browserTimezone = browserTimezone;
    if (!spec.browserLocale && browserLocale) spec.browserLocale = browserLocale;
    if (createdAt < spec.firstSeenAt) spec.firstSeenAt = createdAt;
    if (createdAt > spec.lastSeenAt) spec.lastSeenAt = createdAt;
    if (status === 'validated') {
      if (eventType === 'impression') spec.validatedImpressions += 1;
      else if (eventType === 'click') spec.validatedClicks += 1;
      else if (eventType === 'lead') spec.validatedLeads += 1;
      else if (eventType === 'conversion') spec.validatedConversions += 1;
    } else {
      spec.blockedEvents += 1;
    }
    if (clientNameVal || clientIdVal) {
      const cKey = clientIdVal || clientNameVal!;
      const cPrev = spec.clientsMap.get(cKey) || { clientId: clientIdVal, clientName: clientBucketLabel, count: 0 };
      cPrev.count += 1;
      spec.clientsMap.set(cKey, cPrev);
    }
    const campKey = String(r.campaign_id);
    const campPrev = spec.campaignsMap.get(campKey) || {
      campaignId: campKey,
      campaignTitle: campaignTitleVal,
      count: 0,
    };
    campPrev.count += 1;
    spec.campaignsMap.set(campKey, campPrev);
    if (publisherIdVal) {
      const pubPrev = spec.publishersMap.get(publisherIdVal) || {
        publisherId: publisherIdVal,
        publisherName: publisherNameVal || 'Éditeur',
        count: 0,
      };
      pubPrev.count += 1;
      spec.publishersMap.set(publisherIdVal, pubPrev);
    }
    if (spec.recentActions.length < 10) {
      spec.recentActions.push({
        id: String(r.id),
        eventType,
        status,
        rejectionReason: rejectionReasonVal,
        campaignTitle: campaignTitleVal,
        clientName: clientNameVal,
        publisherName: publisherNameVal,
        city,
        district,
        createdAt,
      });
    }

    return {
      id: String(r.id),
      subscriberRef,
      ipHash: ipHashStr || null,
      ipAddress: includeRawIp && r.ip_address ? String(r.ip_address) : null,
      evidenceSha256: r.evidence_sha256 ? String(r.evidence_sha256) : null,
      language: r.language ? String(r.language) : null,
      isRepeatVisit: Number(r.is_repeat_visit || 0) === 1,
      visitObjective: r.visit_objective ? String(r.visit_objective) : null,
      ageBracket: r.age_bracket ? String(r.age_bracket) : null,
      gender: r.gender ? String(r.gender) : null,
      eventDomain: String(r.event_domain || 'social'),
      campaignId: String(r.campaign_id),
      campaignTitle: campaignTitleVal,
      clientId: clientIdVal,
      clientName: clientNameVal,
      publisherId: publisherIdVal,
      publisherName: publisherNameVal,
      eventType,
      status,
      rejectionReason: rejectionReasonVal,
      isBotFlagged,
      continent,
      countryCode: cc,
      countryName: meta.countryName,
      region,
      city,
      district,
      lat,
      lng,
      deviceType,
      osName,
      browserName,
      connectionType,
      trafficSource,
      referrerHost: r.referrer_host ? String(r.referrer_host) : null,
      ispOrAsn,
      latencyMs,
      webrtcLeak,
      browserTimezone,
      browserLocale,
      vpnRiskScore,
      createdAt,
    };
  });

  const toSortedList = (m: Map<string, number>) =>
    Array.from(m.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);

  // Available scoped campaigns, agency clients & publishers (no arbitrary cap so every campaign is selectable)
  const scopedCampaigns = (
    isAdmin
      ? (db
          .prepare(
            `SELECT c.id, c.title,
                    COALESCE(c.client_id, ac.id, c.client_name) as client_id,
                    COALESCE(ac.name, c.client_name) as client_name,
                    c.status, c.channel_type
             FROM campaigns c
             LEFT JOIN agency_clients ac ON ac.id = c.client_id OR (c.client_id IS NULL AND c.client_name IS NOT NULL AND LOWER(ac.name) = LOWER(c.client_name))
             ORDER BY c.created_at DESC`
          )
          .all() as Array<{ id: string; title: string; client_id: string | null; client_name: string | null; status: string; channel_type?: string }>)
      : params.role === 'publisher'
      ? (db
          .prepare(
            `SELECT DISTINCT c.id, c.title, c.client_id, c.client_name, c.status, c.channel_type
             FROM campaigns c
             JOIN reservations r ON r.campaign_id = c.id
             WHERE r.publisher_id = ? ORDER BY c.created_at DESC`
          )
          .all(pubId!) as Array<{ id: string; title: string; client_id: string | null; client_name: string | null; status: string; channel_type?: string }>)
      : isAgency
      ? (db
          .prepare(
            `SELECT c.id, c.title,
                    COALESCE(c.client_id, ac.id, ac_name.id, c.client_name) as client_id,
                    COALESCE(ac.name, ac_name.name, c.client_name) as client_name,
                    c.status, c.channel_type
             FROM campaigns c
             LEFT JOIN agency_clients ac ON ac.id = c.client_id
             LEFT JOIN agency_clients ac_name ON c.client_id IS NULL AND c.client_name IS NOT NULL AND LOWER(ac_name.name) = LOWER(c.client_name) AND ac_name.owner_user_id = ?
             WHERE c.advertiser_user_id = ?
                OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
                OR c.client_name IN (SELECT name FROM agency_clients WHERE owner_user_id = ?)
             ORDER BY c.created_at DESC`
          )
          .all(params.userId, params.userId, params.userId, params.userId) as Array<{ id: string; title: string; client_id: string | null; client_name: string | null; status: string; channel_type?: string }>)
      : (db
          .prepare('SELECT id, title, client_id, client_name, status, channel_type FROM campaigns WHERE advertiser_user_id = ? ORDER BY created_at DESC')
          .all(params.userId) as Array<{ id: string; title: string; client_id: string | null; client_name: string | null; status: string; channel_type?: string }>)
  ).map((c) => ({
    ...c,
    campaign_domain: 'social' as const,
  }));

  const scopedClients = isAdmin
    ? (db.prepare(`
        SELECT DISTINCT id, name, company_name FROM (
          SELECT id, name, company_name FROM agency_clients
          UNION
          SELECT client_name as id, client_name as name, NULL as company_name
          FROM campaigns
          WHERE client_name IS NOT NULL AND TRIM(client_name) != ''
        )
        ORDER BY name ASC
      `).all() as Array<{ id: string; name: string; company_name: string | null }>)
    : isAgency
    ? (db.prepare(`
        SELECT DISTINCT id, name, company_name FROM (
          SELECT id, name, company_name FROM agency_clients WHERE owner_user_id = ?
          UNION
          SELECT client_name as id, client_name as name, NULL as company_name
          FROM campaigns
          WHERE advertiser_user_id = ? AND client_name IS NOT NULL AND TRIM(client_name) != ''
        )
        ORDER BY name ASC
      `).all(params.userId, params.userId) as Array<{ id: string; name: string; company_name: string | null }>)
    : [];

  const scopedPublishers = isAdmin
    ? (
        db
          .prepare(`
            SELECT pp.id, pp.public_name, pp.country_code, pp.city, pp.district, pp.verification_status,
                   pp.declared_audience_size, pp.calibration_clicks,
                   (SELECT COUNT(*) FROM tracking_events te WHERE te.publisher_id = pp.id) as events_count
            FROM publisher_profiles pp
            ORDER BY events_count DESC, pp.calibration_clicks DESC, pp.public_name ASC
          `)
          .all() as Array<Record<string, unknown>>
      ).map((p) => ({
        id: String(p.id),
        publicName: String(p.public_name),
        countryCode: String(p.country_code || 'BJ').toUpperCase(),
        city: p.city ? String(p.city) : null,
        district: p.district ? String(p.district) : null,
        verificationStatus: String(p.verification_status || 'pending'),
        declaredAudienceSize: Number(p.declared_audience_size || 0),
        calibrationClicks: Number(p.calibration_clicks || 0),
        eventsCount: Number(p.events_count || 0),
      }))
    : params.role !== 'publisher'
    ? (
        db
          .prepare(`
            SELECT pp.id, pp.public_name, pp.country_code, pp.city, pp.district, pp.verification_status,
                   pp.declared_audience_size, pp.calibration_clicks,
                   (
                     SELECT COUNT(*)
                     FROM tracking_events te
                     JOIN campaigns c ON c.id = te.campaign_id
                     WHERE te.publisher_id = pp.id
                       AND (c.advertiser_user_id = ? OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))
                   ) as events_count
            FROM publisher_profiles pp
            WHERE pp.id IN (
              SELECT DISTINCT te.publisher_id
              FROM tracking_events te
              JOIN campaigns c ON c.id = te.campaign_id
              WHERE te.publisher_id IS NOT NULL
                AND (c.advertiser_user_id = ? OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))
              UNION
              SELECT DISTINCT r.publisher_id
              FROM reservations r
              JOIN campaigns c ON c.id = r.campaign_id
              WHERE r.publisher_id IS NOT NULL
                AND (c.advertiser_user_id = ? OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))
            ) OR pp.user_id IN (
              SELECT DISTINCT w.publisher_user_id
              FROM web_ad_events e
              JOIN websites w ON w.id = e.website_id
              LEFT JOIN web_campaigns wc ON wc.id = e.web_campaign_id
              LEFT JOIN campaigns sc ON sc.id = wc.campaign_id
              WHERE w.publisher_user_id IS NOT NULL
                AND (wc.advertiser_user_id = ? OR sc.advertiser_user_id = ? OR wc.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?) OR sc.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))
            )
            ORDER BY events_count DESC, pp.public_name ASC
          `)
          .all(
            params.userId,
            params.userId,
            params.userId,
            params.userId,
            params.userId,
            params.userId,
            params.userId,
            params.userId,
            params.userId,
            params.userId
          ) as Array<
          Record<string, unknown>
        >
      ).map((p) => ({
        id: String(p.id),
        publicName: String(p.public_name),
        countryCode: String(p.country_code || 'BJ').toUpperCase(),
        city: p.city ? String(p.city) : null,
        district: p.district ? String(p.district) : null,
        verificationStatus: String(p.verification_status || 'pending'),
        declaredAudienceSize: Number(p.declared_audience_size || 0),
        calibrationClicks: Number(p.calibration_clicks || 0),
        eventsCount: Number(p.events_count || 0),
      }))
    : [];

  // Build Live Multi-Channel Audience Passport ("Passeport d'Audience Vivant")
  const geoMatrixPrefs = getUserGeoMatrixPrefs(params.userId, params.role);
  const districtZones = Array.from(districtZoneMap.values()).sort((a, b) => b.totalCount - a.totalCount);

  const channelSummaryMap = new Map<
    string,
    {
      channel: string;
      validatedCount: number;
      blockedCount: number;
      countries: Set<string>;
      districts: Map<string, number>;
    }
  >();
  for (const ev of liveEvents) {
    const ch = ev.trafficSource || 'whatsapp_status';
    const entry = channelSummaryMap.get(ch) || {
      channel: ch,
      validatedCount: 0,
      blockedCount: 0,
      countries: new Set<string>(),
      districts: new Map<string, number>(),
    };
    if (ev.status === 'validated') {
      entry.validatedCount += 1;
      entry.countries.add(ev.countryCode);
      const dLabel = ev.district ? `${ev.district} · ${ev.city || ev.countryCode}` : ev.city || ev.countryCode;
      entry.districts.set(dLabel, (entry.districts.get(dLabel) || 0) + 1);
    } else {
      entry.blockedCount += 1;
    }
    channelSummaryMap.set(ch, entry);
  }

  const channelSummary = Array.from(channelSummaryMap.values())
    .map((c) => {
      const topDistricts = Array.from(c.districts.entries()).sort((a, b) => b[1] - a[1]);
      const topSharePct =
        c.validatedCount > 0 && topDistricts.length > 0
          ? Math.round((topDistricts[0][1] / c.validatedCount) * 100)
          : 0;
      const footprintType =
        c.countries.size <= 1 && topSharePct >= 50 ? 'Hyper-Local Quartier' : c.countries.size > 1 ? 'Multi-Pays / Diaspora' : 'Urbain Multi-Quartiers';
      return {
        channel: c.channel,
        validatedCount: c.validatedCount,
        blockedCount: c.blockedCount,
        countriesCount: c.countries.size,
        topZoneLabel: topDistricts[0]?.[0] || '-',
        topZoneSharePct: topSharePct,
        footprintType,
      };
    })
    .sort((a, b) => b.validatedCount - a.validatedCount);

  let passportBadges: Array<{
    badgeLabel: string;
    district: string;
    city: string;
    countryCode: string;
    sharePct: number;
    interactionsCount: number;
    certifiedAt: string;
  }> = [];
  let passportDistrictShares: Array<{
    key: string;
    countryCode: string;
    city: string;
    district: string;
    count: number;
    pct: number;
    channels: Record<string, number>;
  }> = [];
  let calibrationUrl: string | null = null;

  const passportPubId =
    params.publisherId && params.publisherId !== 'ALL' && params.role !== 'publisher'
      ? params.publisherId
      : pubId && pubId !== '__none__'
      ? pubId
      : null;

  if (domainScope === 'web_ads') {
    const webSiteQuery = isAdmin
      ? db.prepare('SELECT id, country_code, domain, calibration_token, measured_districts_json, certified_district_badges_json FROM websites ORDER BY calibration_clicks DESC LIMIT 1').get()
      : params.role === 'publisher'
      ? db.prepare('SELECT id, country_code, domain, calibration_token, measured_districts_json, certified_district_badges_json FROM websites WHERE publisher_user_id = ? ORDER BY calibration_clicks DESC LIMIT 1').get(params.userId)
      : undefined;
    const siteCal = webSiteQuery as
      | {
          id: string;
          country_code: string;
          domain: string;
          calibration_token: string | null;
          measured_districts_json: string | null;
          certified_district_badges_json: string | null;
        }
      | undefined;
    if (siteCal) {
      if (siteCal.calibration_token) {
        calibrationUrl = `/cw/${siteCal.calibration_token}`;
      }
      const storedD = parseMeasuredDistricts(siteCal.measured_districts_json);
      const storedB = parseCertifiedDistrictBadges(siteCal.certified_district_badges_json);
      if (Object.keys(storedD).length > 0) {
        passportDistrictShares = Object.values(storedD).sort((a, b) => b.pct - a.pct || b.count - a.count);
        passportBadges = storedB;
      }
    }
  } else if (passportPubId) {
    const pubRow = db
      .prepare('SELECT id, country_code, city, district, calibration_token, measured_districts_json, certified_district_badges_json FROM publisher_profiles WHERE id = ?')
      .get(passportPubId) as
      | {
          id: string;
          country_code: string;
          city: string | null;
          district: string | null;
          calibration_token: string | null;
          measured_districts_json: string | null;
          certified_district_badges_json: string | null;
        }
      | undefined;
    if (pubRow) {
      if (pubRow.calibration_token) {
        calibrationUrl = `/c/${pubRow.calibration_token}`;
      }
      const storedDistricts = parseMeasuredDistricts(pubRow.measured_districts_json);
      const storedBadges = parseCertifiedDistrictBadges(pubRow.certified_district_badges_json);
      if (Object.keys(storedDistricts).length > 0) {
        passportDistrictShares = Object.values(storedDistricts).sort((a, b) => b.pct - a.pct || b.count - a.count);
        passportBadges = storedBadges;
      }
    }
  }

  // Fallback or live computation from validated districtZones if stored passport is empty
  if (passportDistrictShares.length === 0 && districtZones.length > 0) {
    const totalDz = districtZones.reduce((s, d) => s + Math.max(1, d.validatedCount), 0);
    passportDistrictShares = districtZones.map((d) => ({
      key: d.key,
      countryCode: d.countryCode,
      city: d.city,
      district: d.district,
      count: d.validatedCount || d.totalCount,
      pct: Math.round(((d.validatedCount || d.totalCount) / Math.max(1, totalDz)) * 100),
      channels: d.channels,
    }));
    passportBadges = passportDistrictShares
      .filter((d) => (d.pct >= 60 && d.count >= 2) || (d.pct >= 45 && d.count >= 4))
      .map((d) => ({
        badgeLabel: formatDistrictCertificationBadge(d.district, d.city),
        district: d.district,
        city: d.city,
        countryCode: d.countryCode,
        sharePct: d.pct,
        interactionsCount: d.count,
        certifiedAt: new Date().toISOString(),
      }));
  }

  // Top certified local creators matching active country/city for Advertisers & Agencies
  const localCertifiedCreatorsRows = db
    .prepare(`
      SELECT id, public_name, avatar_url, country_code, city, district, trust_score,
             COALESCE(publisher_tier, 'standard') as publisher_tier,
             declared_audience_size, calibration_clicks, certified_district_badges_json
      FROM publisher_profiles
      WHERE verification_status = 'verified'
      ORDER BY calibration_clicks DESC, trust_score DESC
      LIMIT 18
    `)
    .all() as Array<Record<string, unknown>>;

  const localCertifiedCreators = localCertifiedCreatorsRows
    .map((p) => {
      const badges = parseCertifiedDistrictBadges(
        p.certified_district_badges_json ? String(p.certified_district_badges_json) : '[]'
      );
      const cityStr = p.city ? String(p.city) : null;
      const distStr = p.district ? String(p.district) : null;
      const ccStr = String(p.country_code || 'BJ').toUpperCase();
      return {
        publisherId: String(p.id),
        publicName: String(p.public_name),
        avatarUrl: p.avatar_url ? String(p.avatar_url) : null,
        countryCode: ccStr,
        city: cityStr,
        district: distStr,
        trustScore: Number(p.trust_score || 50),
        publisherTier: String(p.publisher_tier || 'standard'),
        declaredAudienceSize: Number(p.declared_audience_size || 0),
        calibrationClicks: Number(p.calibration_clicks || 0),
        badges:
          badges.length > 0
            ? badges
            : distStr && cityStr
            ? [
                {
                  badgeLabel: formatDistrictCertificationBadge(distStr, cityStr),
                  district: distStr,
                  city: cityStr,
                  countryCode: ccStr,
                  sharePct: 100,
                  interactionsCount: Number(p.calibration_clicks || 0),
                  certifiedAt: new Date().toISOString(),
                },
              ]
            : [],
      };
    })
    .filter((c) => {
      if (params.countryCode && params.countryCode !== 'ALL') {
        return c.countryCode === params.countryCode.toUpperCase();
      }
      return true;
    })
    .slice(0, 8);

  const totalVerifiedInteractions = validatedClicks + validatedLeads + validatedConversions + validatedImpressions;
  const dominantZone = passportDistrictShares[0]
    ? `${passportDistrictShares[0].district} · ${passportDistrictShares[0].city}`
    : hotspotMap.size > 0
    ? `${Array.from(hotspotMap.values())[0].city} (${Array.from(hotspotMap.values())[0].countryCode})`
    : null;
  const localAnchorScorePct = passportDistrictShares[0]?.pct ?? (hotspotMap.size > 0 ? 100 : 0);

  const byClient = Array.from(byClientMap.values())
    .map((c) => {
      const topCityEntry = Array.from(c.cityCounts.entries()).sort((a, b) => b[1] - a[1])[0];
      return {
        clientId: c.clientId,
        clientName: c.clientName,
        totalEvents: c.totalEvents,
        uniqueSpectators: c.spectators.size,
        validatedImpressions: c.validatedImpressions,
        validatedClicks: c.validatedClicks,
        validatedLeads: c.validatedLeads,
        validatedConversions: c.validatedConversions,
        blockedEvents: c.blockedEvents,
        topCity: topCityEntry ? topCityEntry[0] : '-',
        lastSeenAt: c.lastSeenAt,
      };
    })
    .sort((a, b) => b.totalEvents - a.totalEvents);

  const spectatorProfiles = Array.from(spectatorMap.values())
    .map(({ clientsMap, campaignsMap, publishersMap, ...rest }) => ({
      ...rest,
      clients: Array.from(clientsMap.values()).sort((a, b) => b.count - a.count),
      campaigns: Array.from(campaignsMap.values()).sort((a, b) => b.count - a.count),
      publishers: Array.from(publishersMap.values()).sort((a, b) => b.count - a.count),
    }))
    .sort((a, b) => b.lastSeenAt.localeCompare(a.lastSeenAt) || b.totalEvents - a.totalEvents)
    .slice(0, 150);

  // Include web_campaigns (always scoped with client_id + campaign_domain) across roles
  const scopedWebCampaigns = (
    isAdmin
      ? (db
          .prepare(`
            SELECT wc.id, wc.title,
                   COALESCE(wc.client_id, sc.client_id, ac.id, sc.client_name) as client_id,
                   COALESCE(ac.name, sc.client_name) as client_name,
                   wc.status, 'web_ads' as channel_type
            FROM web_campaigns wc
            LEFT JOIN campaigns sc ON sc.id = wc.campaign_id
            LEFT JOIN agency_clients ac ON ac.id = COALESCE(wc.client_id, sc.client_id)
            ORDER BY wc.created_at DESC
            LIMIT 120
          `)
          .all() as Array<{ id: string; title: string; client_id: string | null; client_name: string | null; status: string; channel_type: string }>)
      : params.role === 'publisher'
      ? (db
          .prepare(`
            SELECT DISTINCT wc.id, wc.title,
                   NULL as client_id, NULL as client_name,
                   wc.status, 'web_ads' as channel_type
            FROM web_campaigns wc
            WHERE wc.id IN (
              SELECT DISTINCT e.web_campaign_id
              FROM web_ad_events e
              JOIN websites w ON w.id = e.website_id
              WHERE w.publisher_user_id = ? AND e.web_campaign_id IS NOT NULL
              UNION
              SELECT DISTINCT wd.web_campaign_id
              FROM web_deals wd
              WHERE wd.publisher_user_id = ? AND wd.web_campaign_id IS NOT NULL
            )
            ORDER BY wc.created_at DESC
            LIMIT 80
          `)
          .all(params.userId, params.userId) as Array<{ id: string; title: string; client_id: string | null; client_name: string | null; status: string; channel_type: string }>)
      : isAgency
      ? (db
          .prepare(`
            SELECT wc.id, wc.title,
                   COALESCE(wc.client_id, sc.client_id, ac.id, sc.client_name) as client_id,
                   COALESCE(ac.name, sc.client_name) as client_name,
                   wc.status, 'web_ads' as channel_type
            FROM web_campaigns wc
            LEFT JOIN campaigns sc ON sc.id = wc.campaign_id
            LEFT JOIN agency_clients ac ON ac.id = COALESCE(wc.client_id, sc.client_id)
            WHERE wc.advertiser_user_id = ?
               OR sc.advertiser_user_id = ?
               OR wc.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
               OR sc.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
            ORDER BY wc.created_at DESC
            LIMIT 120
          `)
          .all(params.userId, params.userId, params.userId, params.userId) as Array<{ id: string; title: string; client_id: string | null; client_name: string | null; status: string; channel_type: string }>)
      : (db
          .prepare("SELECT id, title, NULL as client_id, NULL as client_name, status, 'web_ads' as channel_type FROM web_campaigns WHERE advertiser_user_id = ? ORDER BY created_at DESC LIMIT 80")
          .all(params.userId) as Array<{ id: string; title: string; client_id: string | null; client_name: string | null; status: string; channel_type: string }>)
  ).map((c) => ({
    ...c,
    campaign_domain: 'web_ads' as const,
  }));

  const scopedSmartLinks = (
    isAdmin
      ? (db
          .prepare("SELECT id, ('Smart Link · ' || title) as title, NULL as client_id, NULL as client_name, CASE WHEN active = 1 THEN 'active' ELSE 'paused' END as status, 'smart_links' as channel_type FROM smart_links ORDER BY created_at DESC LIMIT 80")
          .all() as Array<{ id: string; title: string; client_id: string | null; client_name: string | null; status: string; channel_type: string }>)
      : (db
          .prepare("SELECT id, ('Smart Link · ' || title) as title, NULL as client_id, NULL as client_name, CASE WHEN active = 1 THEN 'active' ELSE 'paused' END as status, 'smart_links' as channel_type FROM smart_links WHERE owner_user_id = ? ORDER BY created_at DESC LIMIT 80")
          .all(params.userId) as Array<{ id: string; title: string; client_id: string | null; client_name: string | null; status: string; channel_type: string }>)
  ).map((c) => ({
    ...c,
    campaign_domain: 'smart_links' as const,
  }));

  let scopedBusinesses: Array<{
    id: string;
    title: string;
    client_id: string | null;
    client_name: string | null;
    status: string;
    channel_type: string;
    campaign_domain: 'local_commerce';
  }> = [];
  try {
    const bizRows = (
      isAdmin
        ? db
            .prepare(
              `SELECT b.id, ('Vitrine · ' || b.business_name) as title, b.client_id, ac.name as client_name, b.status, 'local_commerce' as channel_type
               FROM businesses b LEFT JOIN agency_clients ac ON ac.id = b.client_id
               ORDER BY b.updated_at DESC LIMIT 80`
            )
            .all()
        : isPublisherViewer
          ? db
              .prepare(
                `SELECT b.id, ('Vitrine · ' || b.business_name) as title, NULL as client_id, NULL as client_name, b.status, 'local_commerce' as channel_type
                 FROM businesses b
                 WHERE b.status = 'published' AND b.affiliate_enabled = 1
                 ORDER BY b.updated_at DESC LIMIT 80`
              )
              .all()
          : db
              .prepare(
                `SELECT b.id, ('Vitrine · ' || b.business_name) as title, b.client_id, ac.name as client_name, b.status, 'local_commerce' as channel_type
                 FROM businesses b LEFT JOIN agency_clients ac ON ac.id = b.client_id
                 WHERE b.owner_user_id = ?
                 ORDER BY b.updated_at DESC LIMIT 80`
              )
              .all(params.userId)
    ) as Array<{ id: string; title: string; client_id: string | null; client_name: string | null; status: string; channel_type: string }>;
    scopedBusinesses = bizRows.map((b) => ({ ...b, campaign_domain: 'local_commerce' as const }));
  } catch {}

  const scopedWebsites = isAdmin
    ? (db
        .prepare(`
          SELECT w.id, w.domain, w.site_name, w.country_code, w.status,
                 (SELECT COUNT(*) FROM web_ad_events e WHERE e.website_id = w.id) as events_count
          FROM websites w
          ORDER BY events_count DESC, w.created_at DESC
          LIMIT 120
        `)
        .all() as Array<{ id: string; domain: string; site_name: string | null; country_code: string; status: string; events_count: number }>)
    : params.role === 'publisher'
    ? (db
        .prepare(`
          SELECT w.id, w.domain, w.site_name, w.country_code, w.status,
                 (SELECT COUNT(*) FROM web_ad_events e WHERE e.website_id = w.id) as events_count
          FROM websites w
          WHERE w.publisher_user_id = ?
          ORDER BY events_count DESC, w.created_at DESC
        `)
        .all(params.userId) as Array<{ id: string; domain: string; site_name: string | null; country_code: string; status: string; events_count: number }>)
    : (db
        .prepare(`
          SELECT w.id, w.domain, w.site_name, w.country_code, w.status,
                 COUNT(e.id) as events_count
          FROM websites w
          JOIN web_ad_events e ON e.website_id = w.id
          LEFT JOIN web_campaigns wc ON wc.id = e.web_campaign_id
          LEFT JOIN campaigns sc ON sc.id = wc.campaign_id
          WHERE wc.advertiser_user_id = ?
             OR sc.advertiser_user_id = ?
             OR wc.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
             OR sc.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?)
          GROUP BY w.id, w.domain, w.site_name, w.country_code, w.status
          ORDER BY events_count DESC, w.domain ASC
          LIMIT 80
        `)
        .all(params.userId, params.userId, params.userId, params.userId) as Array<{ id: string; domain: string; site_name: string | null; country_code: string; status: string; events_count: number }>);

  // Domain & Channel live counters (computed across current role/period/country/client/publisher BEFORE domainScope/trafficSource filtering)
  const domainBySource: Record<string, number> = {};
  let socialTotalCount = 0;
  {
    let scSql = `
      SELECT LOWER(COALESCE(te.traffic_source, c.channel_type, 'whatsapp_status')) as src, COUNT(*) as cnt
      FROM tracking_events te
      JOIN campaigns c ON c.id = te.campaign_id
      WHERE 1=1
    `;
    const scArgs: Array<string | number> = [];
    if (!isAdmin) {
      if (params.role === 'publisher') {
        scSql += ' AND te.publisher_id = ?';
        scArgs.push(pubId!);
      } else if (isAgency) {
        scSql += ' AND (c.advertiser_user_id = ? OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))';
        scArgs.push(params.userId, params.userId);
      } else {
        scSql += ' AND c.advertiser_user_id = ?';
        scArgs.push(params.userId);
      }
    }
    if (cutoffIso) {
      scSql += ' AND te.created_at >= ?';
      scArgs.push(cutoffIso);
    }
    if (params.countryCode && params.countryCode !== 'ALL') {
      scSql += ' AND UPPER(COALESCE(te.country_code, c.country_code)) = UPPER(?)';
      scArgs.push(params.countryCode);
    }
    if (params.clientId && params.clientId !== 'ALL') {
      const matchedClient = db
        .prepare('SELECT id, name FROM agency_clients WHERE id = ?')
        .get(params.clientId) as { id: string; name: string } | undefined;
      if (matchedClient) {
        scSql += " AND (c.client_id = ? OR (c.client_id IS NULL AND LOWER(COALESCE(c.client_name, '')) = LOWER(?)))";
        scArgs.push(matchedClient.id, matchedClient.name);
      } else {
        scSql += " AND (c.client_id = ? OR LOWER(COALESCE(c.client_name, '')) = LOWER(?))";
        scArgs.push(params.clientId, params.clientId);
      }
    }
    if (params.publisherId && params.publisherId !== 'ALL' && params.role !== 'publisher') {
      scSql += ' AND te.publisher_id = ?';
      scArgs.push(params.publisherId);
    }
    scSql += ' GROUP BY src';
    const scCounts = db.prepare(scSql).all(...scArgs) as Array<{ src: string; cnt: number }>;
    for (const r of scCounts) {
      const cnt = Number(r.cnt || 0);
      const src = String(r.src || 'whatsapp_status');
      domainBySource[src] = (domainBySource[src] || 0) + cnt;
      socialTotalCount += cnt;
    }
  }

  let webTotalCount = 0;
  {
    let wcSql = `
      SELECT COUNT(*) as cnt
      FROM web_ad_events e
      INNER JOIN websites w ON w.id = e.website_id
      LEFT JOIN web_campaigns wc ON wc.id = e.web_campaign_id
      LEFT JOIN campaigns sc ON sc.id = wc.campaign_id
      WHERE 1=1
    `;
    const wcArgs: Array<string | number> = [];
    if (!isAdmin) {
      if (params.role === 'publisher') {
        wcSql += ' AND w.publisher_user_id = ?';
        wcArgs.push(params.userId);
      } else if (isAgency) {
        wcSql += ` AND (wc.advertiser_user_id = ? OR sc.advertiser_user_id = ? OR wc.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?) OR sc.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))`;
        wcArgs.push(params.userId, params.userId, params.userId, params.userId);
      } else {
        wcSql += ' AND wc.advertiser_user_id = ?';
        wcArgs.push(params.userId);
      }
    }
    if (cutoffIso) {
      wcSql += ' AND e.created_at >= ?';
      wcArgs.push(cutoffIso);
    }
    if (params.countryCode && params.countryCode !== 'ALL') {
      wcSql += ' AND UPPER(COALESCE(e.country_code, w.country_code)) = UPPER(?)';
      wcArgs.push(params.countryCode);
    }
    if (params.clientId && params.clientId !== 'ALL') {
      const matchedClient = db
        .prepare('SELECT id, name FROM agency_clients WHERE id = ?')
        .get(params.clientId) as { id: string; name: string } | undefined;
      if (matchedClient) {
        wcSql += " AND (COALESCE(wc.client_id, sc.client_id) = ? OR (COALESCE(wc.client_id, sc.client_id) IS NULL AND LOWER(COALESCE(sc.client_name, '')) = LOWER(?)))";
        wcArgs.push(matchedClient.id, matchedClient.name);
      } else {
        wcSql += " AND (COALESCE(wc.client_id, sc.client_id) = ? OR LOWER(COALESCE(sc.client_name, '')) = LOWER(?))";
        wcArgs.push(params.clientId, params.clientId);
      }
    }
    if (filterPublisherUserId) {
      wcSql += ' AND w.publisher_user_id = ?';
      wcArgs.push(filterPublisherUserId);
    }
    const wcRow = db.prepare(wcSql).get(...wcArgs) as { cnt?: number } | undefined;
    webTotalCount = Number(wcRow?.cnt || 0);
    if (webTotalCount > 0) domainBySource.web_ads = webTotalCount;
  }

  let smartLinksTotalCount = 0;
  {
    let slSql = `
      SELECT COUNT(*) as cnt
      FROM smart_link_events e
      INNER JOIN smart_links l ON l.id = e.smart_link_id
      WHERE 1=1
    `;
    const slArgs: Array<string | number> = [];
    if (params.clientId && params.clientId !== 'ALL' && params.clientId !== 'DIRECT') {
      slSql += ' AND 1=0';
    }
    if (!isAdmin) {
      slSql += ' AND l.owner_user_id = ?';
      slArgs.push(params.userId);
    }
    if (filterPublisherUserId) {
      slSql += ' AND l.owner_user_id = ?';
      slArgs.push(filterPublisherUserId);
    }
    if (cutoffIso) {
      slSql += ' AND e.created_at >= ?';
      slArgs.push(cutoffIso);
    }
    if (params.countryCode && params.countryCode !== 'ALL') {
      slSql += ' AND UPPER(e.country_code) = UPPER(?)';
      slArgs.push(params.countryCode);
    }
    const slRow = db.prepare(slSql).get(...slArgs) as { cnt?: number } | undefined;
    smartLinksTotalCount = Number(slRow?.cnt || 0);
    if (smartLinksTotalCount > 0) domainBySource.smart_links = smartLinksTotalCount;
  }

  let localCommerceTotalCount = 0;
  try {
    let lcCntSql = `
      SELECT COUNT(*) as cnt
      FROM business_events e
      INNER JOIN businesses b ON b.id = e.business_id
      WHERE 1=1
    `;
    const lcCntArgs: Array<string | number> = [];
    if (!isAdmin) {
      if (isPublisherViewer) {
        lcCntSql += " AND UPPER(COALESCE(e.affiliate_ref, '')) = UPPER(?)";
        lcCntArgs.push(publisherAffRef);
      } else {
        lcCntSql += ' AND b.owner_user_id = ?';
        lcCntArgs.push(params.userId);
      }
    }
    if (params.clientId && params.clientId !== 'ALL') {
      if (params.clientId === 'DIRECT') lcCntSql += ' AND b.client_id IS NULL';
      else {
        lcCntSql += ' AND b.client_id = ?';
        lcCntArgs.push(params.clientId);
      }
    }
    if (cutoffIso) {
      lcCntSql += ' AND e.created_at >= ?';
      lcCntArgs.push(cutoffIso);
    }
    if (params.countryCode && params.countryCode !== 'ALL') {
      lcCntSql += ' AND UPPER(COALESCE(e.country_code, b.country_code)) = UPPER(?)';
      lcCntArgs.push(params.countryCode);
    }
    const lcCntRow = db.prepare(lcCntSql).get(...lcCntArgs) as { cnt?: number } | undefined;
    localCommerceTotalCount = Number(lcCntRow?.cnt || 0);
    if (localCommerceTotalCount > 0) domainBySource.local_commerce = localCommerceTotalCount;
  } catch {}

  const allScopedCampaigns =
    domainScope === 'web_ads'
      ? scopedWebCampaigns
      : domainScope === 'smart_links'
        ? scopedSmartLinks
        : domainScope === 'local_commerce'
          ? scopedBusinesses
          : domainScope === 'social'
            ? scopedCampaigns
            : [...scopedCampaigns, ...scopedWebCampaigns, ...scopedSmartLinks, ...scopedBusinesses];

  return {
    scope: isAdmin ? 'global_admin' : params.role,
    domainScope,
    ipVisibleToViewer: includeRawIp,
    generatedAt: new Date().toISOString(),
    geoMatrixPrefs,
    domainSummary: {
      all: socialTotalCount + webTotalCount + smartLinksTotalCount + localCommerceTotalCount,
      social: socialTotalCount,
      web_ads: webTotalCount,
      smart_links: smartLinksTotalCount,
      local_commerce: localCommerceTotalCount,
      bySource: domainBySource,
    },
    summary: {
      totalEvents: rows.length,
      uniqueSpectators: spectatorMap.size,
      activeLast5Min,
      activeLast60Sec,
      validatedImpressions,
      validatedClicks,
      validatedLeads,
      validatedConversions,
      blockedEvents,
      uniqueCountries: byCountry.size,
      uniqueCities: byCity.size,
    },
    points: Array.from(hotspotMap.values()).sort((a, b) => b.totalCount - a.totalCount),
    districtZones,
    audiencePassport: {
      totalVerifiedInteractions,
      totalBlockedSpoofs: blockedEvents,
      localAnchorScorePct,
      dominantZoneLabel: dominantZone,
      calibrationUrl,
      certifiedBadges: passportBadges,
      districtBreakdown: passportDistrictShares,
      channelSummary,
      localCertifiedCreators,
    },
    liveEvents: liveEvents.slice(0, 300),
    byClient,
    spectatorProfiles,
    campaigns: allScopedCampaigns,
    websites: scopedWebsites,
    clients: scopedClients,
    publishers: scopedPublishers,
    breakdowns: {
      byContinent: toSortedList(byContinent),
      byCountry: toSortedList(byCountry),
      byCity: toSortedList(byCity),
      byDistrict: toSortedList(byDistrict),
      byDevice: toSortedList(byDevice),
      byOs: toSortedList(byOs),
      byBrowser: toSortedList(byBrowser),
      byConnection: toSortedList(byConnection),
      bySource: toSortedList(bySource),
      byMinute: Array.from(minuteSeries.entries())
        .map(([minute, count]) => ({ minute, count }))
        .slice(0, 24)
        .reverse(),
    },
  };
}

export function getAdminPublishersContacts() {
  const db = getDb();
  const publishers = db
    .prepare(`
      SELECT pp.*, u.full_name, u.email, u.phone as user_phone, u.kyc_status, u.status as user_status, u.created_at as user_created_at
      FROM publisher_profiles pp
      JOIN users u ON u.id = pp.user_id
      ORDER BY pp.declared_audience_size DESC, pp.trust_score DESC
    `)
    .all() as Array<Record<string, unknown>>;

  const channels = db
    .prepare('SELECT * FROM publisher_channels WHERE active = 1 ORDER BY declared_reach DESC')
    .all() as Array<Record<string, unknown>>;
  const channelsByPub = new Map<string, Array<Record<string, unknown>>>();
  for (const ch of channels) {
    const pid = String(ch.publisher_id);
    const list = channelsByPub.get(pid) || [];
    list.push(ch);
    channelsByPub.set(pid, list);
  }

  const clickStats = db
    .prepare(`
      SELECT publisher_id,
             SUM(CASE WHEN status = 'validated' AND event_type = 'click' THEN 1 ELSE 0 END) as validated_clicks
      FROM tracking_events
      WHERE publisher_id IS NOT NULL
      GROUP BY publisher_id
    `)
    .all() as Array<{ publisher_id: string; validated_clicks: number }>;
  const clicksByPub = new Map<string, number>();
  for (const cs of clickStats) {
    clicksByPub.set(cs.publisher_id, Number(cs.validated_clicks || 0));
  }

  const enriched = publishers.map((p) => {
    const pubId = String(p.id);
    const pubChannels = channelsByPub.get(pubId) || [];
    const whatsappChannels = pubChannels.filter((c) =>
      String(c.channel_type).toLowerCase().includes('whatsapp')
    );
    const whatsappChannelReach = whatsappChannels.reduce(
      (sum, c) => sum + Math.max(0, Number(c.verified_reach ?? c.declared_reach ?? 0)),
      0
    );
    const allChannelsReach = pubChannels.reduce(
      (sum, c) => sum + Math.max(0, Number(c.verified_reach ?? c.declared_reach ?? 0)),
      0
    );
    const declaredAud = Math.max(0, Number(p.declared_audience_size || 0));
    const totalContactsGlobal = Math.max(declaredAud, allChannelsReach);
    const whatsappContactsCount = whatsappChannelReach > 0 ? whatsappChannelReach : declaredAud;

    const effWeights = getEffectiveCountryWeights({
      country_code: String(p.country_code || 'BJ'),
      contact_country_prefixes_json: String(p.contact_country_prefixes_json || '[]'),
      audience_country_weights_json: String(p.audience_country_weights_json || '{}'),
      measured_geo_json: String(p.measured_geo_json || '{}'),
      calibrated_at: p.calibrated_at ? String(p.calibrated_at) : null,
    });

    const measuredGeo = parseMeasuredGeo(String(p.measured_geo_json || '{}'));
    const declaredWeights = parseCountryWeights(String(p.audience_country_weights_json || '{}'));
    const prefixes = JSON.parse(String(p.contact_country_prefixes_json || '[]')) as string[];

    // Ensure every declared prefix has an entry if weights were empty
    const weightEntries: Array<[string, number]> = Object.entries(effWeights.weights).map(([k, v]) => [k, Number(v || 0)]);
    if (weightEntries.length === 0) {
      const cc = String(p.country_code || 'BJ').toUpperCase();
      weightEntries.push([cc, 100]);
    }

    const byContinentMap = new Map<string, { continent: string; pct: number; estimatedContacts: number; countries: string[] }>();

    const contactsByCountry = weightEntries
      .map(([code, pctRaw]) => {
        const pct = Number(pctRaw || 0);
        const upper = code.toUpperCase();
        const meta = WORLD_COUNTRY_META[upper] || {
          countryCode: upper,
          countryName: COUNTRY_PREFIX_CATALOG.find((c) => c.countryCode === upper)?.countryName || upper,
          continent: 'Afrique / International',
          defaultRegion: '-',
          defaultCity: '-',
          lat: 0,
          lng: 0,
        };
        const prefix = getDefaultPrefixForCountry(upper);
        const estimatedContacts = Math.round((whatsappContactsCount * pct) / 100);
        const measuredClicks = measuredGeo[upper]?.count || 0;

        const contPrev = byContinentMap.get(meta.continent);
        if (contPrev) {
          contPrev.pct += pct;
          contPrev.estimatedContacts += estimatedContacts;
          if (!contPrev.countries.includes(upper)) contPrev.countries.push(upper);
        } else {
          byContinentMap.set(meta.continent, {
            continent: meta.continent,
            pct,
            estimatedContacts,
            countries: [upper],
          });
        }

        return {
          countryCode: upper,
          countryName: meta.countryName,
          continent: meta.continent,
          prefix,
          pct,
          estimatedContacts,
          measuredClicks,
        };
      })
      .sort((a, b) => b.pct - a.pct);

    const contactsByContinent = Array.from(byContinentMap.values()).sort((a, b) => b.pct - a.pct);

    return {
      publisherId: pubId,
      userId: String(p.user_id),
      publicName: String(p.public_name),
      fullName: String(p.full_name || p.public_name),
      avatarUrl: p.avatar_url ? String(p.avatar_url) : null,
      email: String(p.email),
      phone: p.user_phone ? String(p.user_phone) : null,
      countryCode: String(p.country_code || 'BJ').toUpperCase(),
      countryName: (WORLD_COUNTRY_META[String(p.country_code || 'BJ').toUpperCase()]?.countryName) || String(p.country_code || 'BJ'),
      continent: (WORLD_COUNTRY_META[String(p.country_code || 'BJ').toUpperCase()]?.continent) || "Afrique de l'Ouest",
      region: p.region ? String(p.region) : null,
      city: p.city ? String(p.city) : null,
      district: p.district ? String(p.district) : null,
      trustScore: Number(p.trust_score || 50),
      verificationStatus: String(p.verification_status || 'pending'),
      kycStatus: String(p.kyc_status || 'unverified'),
      audienceSource: effWeights.source,
      calibrationClicks: Number(p.calibration_clicks || 0),
      calibratedAt: p.calibrated_at ? String(p.calibrated_at) : null,
      validatedClicks: clicksByPub.get(pubId) || 0,
      totalContactsGlobal,
      whatsappContactsCount,
      contactPrefixes: Array.from(
        new Set([...prefixes, ...contactsByCountry.map((c) => c.prefix), ...(prefixToCountryCode(String(p.country_code)) ? [getDefaultPrefixForCountry(String(p.country_code))] : [])])
      ),
      declaredWeights,
      measuredGeo,
      contactsByCountry,
      contactsByContinent,
      languages: JSON.parse(String(p.languages_json || '[]')) as string[],
      categories: JSON.parse(String(p.categories_json || '[]')) as string[],
      interests: JSON.parse(String(p.interests_json || '[]')) as string[],
      channels: pubChannels.map((c) => ({
        id: String(c.id),
        channelType: String(c.channel_type),
        handleOrName: String(c.handle_or_name),
        declaredReach: Number(c.declared_reach || 0),
        verifiedReach: c.verified_reach !== null && c.verified_reach !== undefined ? Number(c.verified_reach) : null,
        reachSource: String(c.reach_source || 'DECLARED_BY_PUBLISHER'),
      })),
    };
  });

  const totals = {
    totalPublishers: enriched.length,
    totalWhatsappContacts: enriched.reduce((s, e) => s + e.whatsappContactsCount, 0),
    totalGlobalContacts: enriched.reduce((s, e) => s + e.totalContactsGlobal, 0),
    calibratedPublishers: enriched.filter((e) => Boolean(e.calibratedAt)).length,
  };

  return { publishers: enriched, totals };
}

export function getPublisherContactsAnalytics(publisherUserId: string) {
  const db = getDb();
  const profile = db
    .prepare('SELECT * FROM publisher_profiles WHERE user_id = ?')
    .get(publisherUserId) as Record<string, unknown> | undefined;

  if (!profile) {
    return null;
  }

  const pubId = String(profile.id);
  const channels = db
    .prepare('SELECT * FROM publisher_channels WHERE publisher_id = ? AND active = 1 ORDER BY declared_reach DESC')
    .all(pubId) as Array<Record<string, unknown>>;

  const whatsappChannels = channels.filter((c) => String(c.channel_type).toLowerCase().includes('whatsapp'));
  const whatsappChannelReach = whatsappChannels.reduce(
    (sum, c) => sum + Math.max(0, Number(c.verified_reach ?? c.declared_reach ?? 0)),
    0
  );
  const allChannelsReach = channels.reduce(
    (sum, c) => sum + Math.max(0, Number(c.verified_reach ?? c.declared_reach ?? 0)),
    0
  );
  const declaredAud = Math.max(0, Number(profile.declared_audience_size || 0));
  const totalContactsGlobal = Math.max(declaredAud, allChannelsReach);
  const whatsappContactsCount = whatsappChannelReach > 0 ? whatsappChannelReach : declaredAud;
  const activeWhatsappRatioPct =
    totalContactsGlobal > 0 ? Math.min(100, Math.round((whatsappContactsCount / totalContactsGlobal) * 100)) : 100;

  const effWeights = getEffectiveCountryWeights({
    country_code: String(profile.country_code || 'BJ'),
    contact_country_prefixes_json: String(profile.contact_country_prefixes_json || '[]'),
    audience_country_weights_json: String(profile.audience_country_weights_json || '{}'),
    measured_geo_json: String(profile.measured_geo_json || '{}'),
    calibrated_at: profile.calibrated_at ? String(profile.calibrated_at) : null,
  });

  const measuredGeo = parseMeasuredGeo(String(profile.measured_geo_json || '{}'));
  const prefixes = JSON.parse(String(profile.contact_country_prefixes_json || '[]')) as string[];

  // Approved/Active/Completed reservations & campaigns for this publisher
  const approvedReservations = db
    .prepare(`
      SELECT r.id as reservation_id, r.campaign_id, r.channel_type, r.allocated_budget_minor, r.status as reservation_status,
             r.published_declared_at, r.auto_renew, r.last_renewed_at, r.created_at as reservation_created_at,
             r.reported_views, r.verified_views, r.views_proof_url, r.views_reported_at, r.views_verification_status,
             c.title as campaign_title, c.objective, c.billing_model, c.unit_price_minor, c.currency,
             COALESCE(c.duration_days, 3) as duration_days, c.end_date
      FROM reservations r
      JOIN campaigns c ON c.id = r.campaign_id
      WHERE r.publisher_id = ? AND r.status IN ('accepted', 'published_declared', 'completed')
      ORDER BY r.created_at DESC
    `)
    .all(pubId) as Array<Record<string, unknown>>;

  const trackingRows = db
    .prepare(`
      SELECT te.*, c.title as campaign_title, c.billing_model, c.unit_price_minor, c.currency
      FROM tracking_events te
      JOIN campaigns c ON c.id = te.campaign_id
      WHERE te.publisher_id = ?
      ORDER BY te.created_at DESC
      LIMIT 800
    `)
    .all(pubId) as Array<Record<string, unknown>>;

  // Publisher wallet earnings total
  const wallet = db
    .prepare("SELECT * FROM wallets WHERE owner_type = 'publisher' AND owner_id = ?")
    .get(publisherUserId) as { available_minor?: number; pending_minor?: number; paid_minor?: number; currency?: string } | undefined;

  const totalEarningsMinor = Number(wallet?.available_minor || 0) + Number(wallet?.pending_minor || 0) + Number(wallet?.paid_minor || 0);

  let validatedImpressions = 0;
  let validatedClicks = 0;
  let validatedLeads = 0;
  let validatedConversions = 0;
  let rejectedEvents = 0;

  const countryPerf = new Map<string, { impressions: number; clicks: number; leads: number; conversions: number; rejected: number }>();
  const hourBuckets = new Array<number>(24).fill(0);
  const eventsByCampaign = new Map<string, Array<Record<string, unknown>>>();

  for (const ev of trackingRows) {
    const cid = String(ev.campaign_id);
    const arr = eventsByCampaign.get(cid) || [];
    arr.push(ev);
    eventsByCampaign.set(cid, arr);

    const status = String(ev.status);
    const et = String(ev.event_type);
    const cc = String(ev.country_code || profile.country_code || 'BJ').toUpperCase();
    const perf = countryPerf.get(cc) || { impressions: 0, clicks: 0, leads: 0, conversions: 0, rejected: 0 };

    if (status === 'validated') {
      if (et === 'impression') {
        validatedImpressions += 1;
        perf.impressions += 1;
      } else if (et === 'click') {
        validatedClicks += 1;
        perf.clicks += 1;
      } else if (et === 'lead') {
        validatedLeads += 1;
        perf.leads += 1;
      } else if (et === 'conversion') {
        validatedConversions += 1;
        perf.conversions += 1;
      }
      const d = new Date(String(ev.created_at));
      if (!Number.isNaN(d.getTime())) {
        hourBuckets[d.getHours()] += 1;
      }
    } else {
      rejectedEvents += 1;
      perf.rejected += 1;
    }
    countryPerf.set(cc, perf);
  }

  const weightEntries: Array<[string, number]> = Object.entries(effWeights.weights).map(([k, v]) => [k, Number(v || 0)]);
  if (weightEntries.length === 0) {
    weightEntries.push([String(profile.country_code || 'BJ').toUpperCase(), 100]);
  }

  const byContinentMap = new Map<string, { continent: string; pct: number; estimatedContacts: number; validatedActions: number }>();
  const contactsByCountry = weightEntries
    .map(([code, pctRaw]) => {
      const pct = Number(pctRaw || 0);
      const upper = code.toUpperCase();
      const meta = WORLD_COUNTRY_META[upper] || {
        countryCode: upper,
        countryName: COUNTRY_PREFIX_CATALOG.find((c) => c.countryCode === upper)?.countryName || upper,
        continent: 'Afrique / International',
        defaultRegion: '-',
        defaultCity: '-',
        lat: 0,
        lng: 0,
      };
      const estimatedContacts = Math.round((whatsappContactsCount * pct) / 100);
      const perf = countryPerf.get(upper) || { clicks: 0, leads: 0, conversions: 0, rejected: 0 };
      const actionsCount = perf.clicks + perf.leads + perf.conversions;
      const measuredClicks = Math.max(measuredGeo[upper]?.count || 0, perf.clicks);
      const engagementRatePct = estimatedContacts > 0 ? Number(((actionsCount / estimatedContacts) * 100).toFixed(2)) : 0;

      const contPrev = byContinentMap.get(meta.continent);
      if (contPrev) {
        contPrev.pct += pct;
        contPrev.estimatedContacts += estimatedContacts;
        contPrev.validatedActions += actionsCount;
      } else {
        byContinentMap.set(meta.continent, {
          continent: meta.continent,
          pct,
          estimatedContacts,
          validatedActions: actionsCount,
        });
      }

      return {
        countryCode: upper,
        countryName: meta.countryName,
        continent: meta.continent,
        prefix: getDefaultPrefixForCountry(upper),
        pct,
        estimatedContacts,
        measuredClicks,
        validatedLeads: perf.leads,
        validatedConversions: perf.conversions,
        engagementRatePct,
      };
    })
    .sort((a, b) => b.pct - a.pct);

  const approvedCampaignActions = approvedReservations.map((res) => {
    const cid = String(res.campaign_id);
    const evs = eventsByCampaign.get(cid) || [];
    const unitMinor = Number(res.unit_price_minor || 0);
    const billingModel = String(res.billing_model || 'CPC').toUpperCase();

    let impressions = 0;
    let clicks = 0;
    let leads = 0;
    let conversions = 0;
    let blockedBots = 0;
    let settledNetMinor = 0;
    const cMap = new Map<string, number>();
    const cityMap = new Map<string, number>();
    const devMap = new Map<string, number>();
    const srcMap = new Map<string, number>();
    const hrMap = new Map<string, number>();
    const contactInteractionsMap = new Map<
      string,
      {
        contactKey: string;
        contactChannel: 'WhatsApp' | 'Global';
        countryCode: string;
        countryName: string;
        prefix: string;
        city: string;
        district: string | null;
        deviceType: string;
        osName: string;
        connectionType: string;
        trafficSource: string;
        clicks: number;
        leads: number;
        conversions: number;
        blocked: number;
        earningsMinor: number;
        lastActionAt: string;
      }
    >();

    for (const ev of evs) {
      const st = String(ev.status);
      const et = String(ev.event_type);
      const cc = String(ev.country_code || profile.country_code || 'BJ').toUpperCase();
      const meta = WORLD_COUNTRY_META[cc] || WORLD_COUNTRY_META.BJ;
      const cityVal = String(ev.city || meta?.defaultCity || 'Non précisée');
      const devVal = String(ev.device_type || 'mobile');
      const srcVal = String(ev.traffic_source || res.channel_type || 'whatsapp_status');
      const isWa = srcVal.toLowerCase().includes('whatsapp');
      const sigKey = `${String(ev.ip_hash || ev.id)}|${String(ev.ua_hash || '')}|${cc}|${cityVal}|${devVal}`;
      const ts = String(ev.created_at);
      const evReward = st === 'validated' ? Number(ev.payout_minor || 0) : 0;

      const existingContact = contactInteractionsMap.get(sigKey) || {
        contactKey: sigKey,
        contactChannel: isWa ? 'WhatsApp' : 'Global',
        countryCode: cc,
        countryName: meta?.countryName || cc,
        prefix: getDefaultPrefixForCountry(cc),
        city: cityVal,
        district: ev.district ? String(ev.district) : null,
        deviceType: devVal,
        osName: String(ev.os_name || 'Android'),
        connectionType: String(ev.connection_type || '4G / 5G Mobile'),
        trafficSource: srcVal,
        clicks: 0,
        leads: 0,
        conversions: 0,
        blocked: 0,
        earningsMinor: 0,
        lastActionAt: ts,
      };
      if (isWa) existingContact.contactChannel = 'WhatsApp';
      if (ts > existingContact.lastActionAt) existingContact.lastActionAt = ts;

      if (st === 'validated') {
        if (et === 'impression') {
          impressions += 1;
        } else if (et === 'click') {
          clicks += 1;
          existingContact.clicks += 1;
        } else if (et === 'lead') {
          leads += 1;
          existingContact.leads += 1;
        } else if (et === 'conversion') {
          conversions += 1;
          existingContact.conversions += 1;
        }
        settledNetMinor += evReward;
        existingContact.earningsMinor += evReward;
        if (et !== 'impression') {
          cMap.set(cc, (cMap.get(cc) || 0) + 1);
          cityMap.set(cityVal, (cityMap.get(cityVal) || 0) + 1);
          devMap.set(devVal, (devMap.get(devVal) || 0) + 1);
          srcMap.set(srcVal, (srcMap.get(srcVal) || 0) + 1);
          const hr = `${String(new Date(ts).getHours()).padStart(2, '0')}h`;
          hrMap.set(hr, (hrMap.get(hr) || 0) + 1);
        }
      } else {
        blockedBots += 1;
        existingContact.blocked += 1;
      }

      if (et !== 'impression' || existingContact.clicks + existingContact.leads + existingContact.conversions > 0) {
        contactInteractionsMap.set(sigKey, existingContact);
      }
    }

    const totalValidActions = clicks + leads + conversions;
    const paidUnits =
      billingModel === 'CPA'
        ? conversions
        : billingModel === 'CPL'
        ? leads
        : billingModel === 'CPM'
        ? Math.floor(impressions / 1000)
        : billingModel === 'FORFAIT'
        ? (res.reservation_status === 'completed' ? 1 : 0)
        : clicks;
    const earningsGeneratedMinor =
      billingModel === 'FORFAIT'
        ? (res.reservation_status === 'completed' ? Math.round(Number(res.allocated_budget_minor || unitMinor) * 0.85) : 0)
        : settledNetMinor > 0
        ? settledNetMinor
        : Math.round(paidUnits * unitMinor * 0.85);

    const effectiveViewsForCtr = Math.max(
      Number(res.verified_views || 0),
      Number(res.reported_views || 0),
      impressions,
      whatsappContactsCount
    );
    const ctrEstimatePct = effectiveViewsForCtr > 0 ? Number(((clicks / effectiveViewsForCtr) * 100).toFixed(2)) : 0;
    const conversionRatePct = clicks > 0 ? Number((((leads + conversions) / clicks) * 100).toFixed(1)) : 0;

    const topSort = (m: Map<string, number>) =>
      Array.from(m.entries())
        .map(([label, count]) => ({ label, count }))
        .sort((a, b) => b.count - a.count)
        .slice(0, 4);

    return {
      reservationId: String(res.reservation_id),
      campaignId: cid,
      campaignTitle: String(res.campaign_title),
      objective: String(res.objective || 'traffic'),
      billingModel,
      channelType: String(res.channel_type || 'whatsapp_status'),
      unitPriceMinor: unitMinor,
      allocatedBudgetMinor: Number(res.allocated_budget_minor || 0),
      currency: String(res.currency || 'XOF'),
      status: String(res.reservation_status),
      publishedAt: res.published_declared_at ? String(res.published_declared_at) : null,
      durationDays: Number(res.duration_days || 3),
      endDate: res.end_date ? String(res.end_date) : null,
      autoRenew: Boolean(res.auto_renew),
      impressions,
      clicks,
      leads,
      conversions,
      blockedBots,
      totalValidActions,
      reportedViews: Number(res.reported_views || 0),
      verifiedViews: Number(res.verified_views || 0) + impressions,
      viewsProofUrl: res.views_proof_url ? String(res.views_proof_url) : null,
      viewsVerificationStatus: String(res.views_verification_status || 'none'),
      viewsReportedAt: res.views_reported_at ? String(res.views_reported_at) : null,
      ctrEstimatePct,
      conversionRatePct,
      earningsGeneratedMinor,
      topCountries: topSort(cMap),
      topCities: topSort(cityMap),
      topDevices: topSort(devMap),
      topSources: topSort(srcMap),
      peakHours: topSort(hrMap),
      contactInteractions: Array.from(contactInteractionsMap.values())
        .sort((a, b) => b.lastActionAt.localeCompare(a.lastActionAt))
        .slice(0, 25),
    };
  });

  // Build global per-contact anonymized profiles across all approved ads
  const approvedCampIds = new Set(approvedReservations.map((r) => String(r.campaign_id)));
  const contactProfilesMap = new Map<
    string,
    {
      contactId: string;
      contactLabel: string;
      contactChannel: 'WhatsApp' | 'Global';
      countryCode: string;
      countryName: string;
      prefix: string;
      region: string;
      city: string;
      district: string | null;
      deviceType: string;
      osName: string;
      browserName: string;
      connectionType: string;
      trafficSource: string;
      totalActions: number;
      clicks: number;
      leads: number;
      conversions: number;
      blocked: number;
      earningsGeneratedMinor: number;
      currency: string;
      firstActionAt: string;
      lastActionAt: string;
      approvedAdsMap: Map<
        string,
        {
          campaignId: string;
          campaignTitle: string;
          billingModel: string;
          channelType: string;
          clicks: number;
          leads: number;
          conversions: number;
          blocked: number;
          rewardMinor: number;
          lastActionAt: string;
        }
      >;
    }
  >();

  let contactIndexCounter = 0;
  for (const ev of trackingRows) {
    const cid = String(ev.campaign_id);
    const cc = String(ev.country_code || profile.country_code || 'BJ').toUpperCase();
    const meta = WORLD_COUNTRY_META[cc] || WORLD_COUNTRY_META.BJ;
    const cityVal = String(ev.city || meta?.defaultCity || 'Non précisée');
    const devVal = String(ev.device_type || 'mobile');
    const srcVal = String(ev.traffic_source || 'whatsapp_status');
    const sigKey = `${String(ev.ip_hash || ev.id)}|${String(ev.ua_hash || '')}|${cc}|${cityVal}|${devVal}`;
    const ts = String(ev.created_at);
    const isWa = srcVal.toLowerCase().includes('whatsapp');
    const st = String(ev.status);
    const et = String(ev.event_type);
    const reward = st === 'validated' ? Math.round(Number(ev.unit_price_minor || 0) * 0.85) : 0;

    let cp = contactProfilesMap.get(sigKey);
    if (!cp) {
      contactIndexCounter += 1;
      const prefix = getDefaultPrefixForCountry(cc);
      cp = {
        contactId: `CT-${String(contactIndexCounter).padStart(3, '0')}`,
        contactLabel: `Contact #${contactIndexCounter} · ${cityVal} (${prefix})`,
        contactChannel: isWa ? 'WhatsApp' : 'Global',
        countryCode: cc,
        countryName: meta?.countryName || cc,
        prefix,
        region: String(ev.region || meta?.defaultRegion || '-'),
        city: cityVal,
        district: ev.district ? String(ev.district) : null,
        deviceType: devVal,
        osName: String(ev.os_name || 'Android'),
        browserName: String(ev.browser_name || 'WhatsApp In-App'),
        connectionType: String(ev.connection_type || '4G / 5G Mobile'),
        trafficSource: srcVal,
        totalActions: 0,
        clicks: 0,
        leads: 0,
        conversions: 0,
        blocked: 0,
        earningsGeneratedMinor: 0,
        currency: String(ev.currency || wallet?.currency || profile.currency || 'XOF'),
        firstActionAt: ts,
        lastActionAt: ts,
        approvedAdsMap: new Map(),
      };
      contactProfilesMap.set(sigKey, cp);
    }

    if (isWa) cp.contactChannel = 'WhatsApp';
    if (ts < cp.firstActionAt) cp.firstActionAt = ts;
    if (ts > cp.lastActionAt) cp.lastActionAt = ts;

    if (st === 'validated') {
      cp.totalActions += 1;
      if (et === 'click') cp.clicks += 1;
      else if (et === 'lead') cp.leads += 1;
      else if (et === 'conversion') cp.conversions += 1;
      cp.earningsGeneratedMinor += reward;
    } else {
      cp.blocked += 1;
    }

    if (approvedCampIds.has(cid) || approvedReservations.length === 0) {
      const adEntry = cp.approvedAdsMap.get(cid) || {
        campaignId: cid,
        campaignTitle: String(ev.campaign_title || 'Annonce'),
        billingModel: String(ev.billing_model || 'CPC').toUpperCase(),
        channelType: srcVal,
        clicks: 0,
        leads: 0,
        conversions: 0,
        blocked: 0,
        rewardMinor: 0,
        lastActionAt: ts,
      };
      if (ts > adEntry.lastActionAt) adEntry.lastActionAt = ts;
      if (st === 'validated') {
        if (et === 'click') adEntry.clicks += 1;
        else if (et === 'lead') adEntry.leads += 1;
        else if (et === 'conversion') adEntry.conversions += 1;
        adEntry.rewardMinor += reward;
      } else {
        adEntry.blocked += 1;
      }
      cp.approvedAdsMap.set(cid, adEntry);
    }
  }

  const contactProfiles = Array.from(contactProfilesMap.values())
    .map(({ approvedAdsMap, ...rest }) => ({
      ...rest,
      approvedAdsCount: approvedAdsMap.size,
      approvedAdsActions: Array.from(approvedAdsMap.values()).sort((a, b) =>
        b.lastActionAt.localeCompare(a.lastActionAt)
      ),
    }))
    .sort((a, b) => b.totalActions - a.totalActions || b.lastActionAt.localeCompare(a.lastActionAt))
    .slice(0, 60);

  const liveContactActions = trackingRows.slice(0, 50).map((ev) => {
    const cc = String(ev.country_code || profile.country_code || 'BJ').toUpperCase();
    const meta = WORLD_COUNTRY_META[cc] || WORLD_COUNTRY_META.BJ;
    return {
      id: String(ev.id),
      campaignId: String(ev.campaign_id),
      campaignTitle: String(ev.campaign_title || 'Annonce'),
      eventType: String(ev.event_type),
      status: String(ev.status),
      rejectionReason: ev.rejection_reason ? String(ev.rejection_reason) : null,
      countryCode: cc,
      countryName: meta.countryName,
      region: ev.region ? String(ev.region) : meta.defaultRegion,
      city: ev.city ? String(ev.city) : meta.defaultCity,
      district: ev.district ? String(ev.district) : null,
      deviceType: String(ev.device_type || 'mobile'),
      osName: String(ev.os_name || 'Android'),
      browserName: String(ev.browser_name || 'WhatsApp In-App'),
      connectionType: String(ev.connection_type || '4G / 5G Mobile'),
      trafficSource: String(ev.traffic_source || 'whatsapp_status'),
      createdAt: String(ev.created_at),
      rewardMinor: ev.status === 'validated' ? Math.round(Number(ev.unit_price_minor || 0) * 0.85) : 0,
      currency: String(ev.currency || 'XOF'),
    };
  });

  return {
    profile: {
      publicName: String(profile.public_name),
      countryCode: String(profile.country_code || 'BJ').toUpperCase(),
      city: profile.city ? String(profile.city) : null,
      region: profile.region ? String(profile.region) : null,
      audienceSource: effWeights.source,
      calibrationClicks: Number(profile.calibration_clicks || 0),
      calibratedAt: profile.calibrated_at ? String(profile.calibrated_at) : null,
      contactPrefixes: prefixes,
    },
    summary: {
      totalContactsGlobal,
      whatsappContactsCount,
      activeWhatsappRatioPct,
      validatedImpressions,
      validatedClicks,
      validatedLeads,
      validatedConversions,
      rejectedEvents,
      totalReportedViews: approvedCampaignActions.reduce((s, a) => s + Number(a.reportedViews || 0), 0),
      totalVerifiedViews: approvedCampaignActions.reduce((s, a) => s + Number(a.verifiedViews || 0), 0),
      approvedCampaignsCount: approvedCampaignActions.length,
      totalEarningsMinor,
      currency: String(wallet?.currency || profile.currency || 'XOF'),
    },
    contactsByCountry,
    contactsByContinent: Array.from(byContinentMap.values()).sort((a, b) => b.pct - a.pct),
    approvedCampaignActions,
    contactProfiles,
    liveContactActions,
    peakHoursDistribution: hourBuckets.map((count, hour) => ({
      hour: `${String(hour).padStart(2, '0')}h`,
      count,
    })),
    channels: channels.map((c) => ({
      id: String(c.id),
      channelType: String(c.channel_type),
      handleOrName: String(c.handle_or_name),
      declaredReach: Number(c.declared_reach || 0),
      verifiedReach: c.verified_reach !== null && c.verified_reach !== undefined ? Number(c.verified_reach) : null,
      reachSource: String(c.reach_source || 'DECLARED_BY_PUBLISHER'),
    })),
  };
}

export function getAgencySpectatorsAnalytics(params: {
  agencyUserId: string;
  isAdmin?: boolean;
  clientId?: string;
  campaignId?: string;
  publisherId?: string;
  countryCode?: string;
  status?: string;
  windowMinutes?: number;
}) {
  const db = getDb();

  const clientRows = (
    params.isAdmin
      ? db.prepare('SELECT * FROM agency_clients ORDER BY name ASC').all()
      : db.prepare('SELECT * FROM agency_clients WHERE owner_user_id = ? ORDER BY name ASC').all(params.agencyUserId)
  ) as Array<Record<string, unknown>>;

  const clientById = new Map<string, Record<string, unknown>>();
  const clientByNameLower = new Map<string, Record<string, unknown>>();
  for (const cl of clientRows) {
    clientById.set(String(cl.id), cl);
    clientByNameLower.set(String(cl.name).toLowerCase(), cl);
  }

  let matchedFilterClient: { id: string; name: string } | null = null;
  if (params.clientId && params.clientId !== 'ALL') {
    const found = clientById.get(params.clientId);
    if (found) {
      matchedFilterClient = { id: String(found.id), name: String(found.name) };
    }
  }

  let campSql = `
    SELECT c.id, c.title, c.advertiser_user_id, c.client_id, c.client_name, c.objective,
           c.billing_model, c.channel_type, c.country_code, c.currency, c.budget_total_minor,
           c.budget_spent_minor, c.status, c.created_at,
           COALESCE((SELECT SUM(r.reported_views) FROM reservations r WHERE r.campaign_id = c.id AND r.status IN ('accepted', 'published_declared', 'completed')), 0) as reported_views,
           COALESCE((SELECT SUM(r.verified_views) FROM reservations r WHERE r.campaign_id = c.id AND r.status IN ('accepted', 'published_declared', 'completed')), 0) as verified_views
    FROM campaigns c
    WHERE 1=1
  `;
  const campParams: Array<string> = [];
  if (!params.isAdmin) {
    campSql += ' AND (c.advertiser_user_id = ? OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))';
    campParams.push(params.agencyUserId, params.agencyUserId);
  }
  campSql += ' ORDER BY c.created_at DESC';
  const allScopedCampaigns = db.prepare(campSql).all(...campParams) as Array<Record<string, unknown>>;

  const filteredCampaignRows = allScopedCampaigns.filter((c) => {
    if (params.campaignId && params.campaignId !== 'ALL' && String(c.id) !== params.campaignId) return false;
    if (params.clientId && params.clientId !== 'ALL') {
      if (params.clientId === 'DIRECT') {
        if (c.client_id || c.client_name) return false;
      } else if (matchedFilterClient) {
        const matchId = String(c.client_id || '') === matchedFilterClient.id;
        const matchName = !c.client_id && String(c.client_name || '').toLowerCase() === matchedFilterClient.name.toLowerCase();
        if (!matchId && !matchName) return false;
      } else if (String(c.client_id || '') !== params.clientId) {
        return false;
      }
    }
    return true;
  });

  const windowMin = Number(params.windowMinutes || 0);
  const cutoffIso = windowMin > 0 ? new Date(Date.now() - windowMin * 60_000).toISOString() : null;

  let evSql = `
    SELECT te.*, c.title as campaign_title, c.billing_model, c.channel_type as campaign_channel,
           c.country_code as campaign_country, c.currency, c.client_id as campaign_client_id,
           c.client_name as campaign_client_name_raw,
           pp.public_name as publisher_name, pp.city as publisher_city, pp.district as publisher_district
    FROM tracking_events te
    JOIN campaigns c ON c.id = te.campaign_id
    LEFT JOIN publisher_profiles pp ON pp.id = te.publisher_id
    WHERE 1=1
  `;
  const evParams: Array<string> = [];
  if (!params.isAdmin) {
    evSql += ' AND (c.advertiser_user_id = ? OR c.client_id IN (SELECT id FROM agency_clients WHERE owner_user_id = ?))';
    evParams.push(params.agencyUserId, params.agencyUserId);
  }
  if (cutoffIso) {
    evSql += ' AND te.created_at >= ?';
    evParams.push(cutoffIso);
  }
  if (params.campaignId && params.campaignId !== 'ALL') {
    evSql += ' AND te.campaign_id = ?';
    evParams.push(params.campaignId);
  }
  if (params.clientId && params.clientId !== 'ALL') {
    if (params.clientId === 'DIRECT') {
      evSql += " AND c.client_id IS NULL AND (c.client_name IS NULL OR c.client_name = '')";
    } else if (matchedFilterClient) {
      evSql += " AND (c.client_id = ? OR (c.client_id IS NULL AND LOWER(COALESCE(c.client_name, '')) = LOWER(?)))";
      evParams.push(matchedFilterClient.id, matchedFilterClient.name);
    } else {
      evSql += " AND (c.client_id = ? OR LOWER(COALESCE(c.client_name, '')) = LOWER(?))";
      evParams.push(params.clientId, params.clientId);
    }
  }
  if (params.publisherId && params.publisherId !== 'ALL') {
    evSql += ' AND te.publisher_id = ?';
    evParams.push(params.publisherId);
  }
  if (params.countryCode && params.countryCode !== 'ALL') {
    evSql += ' AND UPPER(COALESCE(te.country_code, c.country_code)) = UPPER(?)';
    evParams.push(params.countryCode);
  }
  if (params.status && params.status !== 'all') {
    evSql += ' AND te.status = ?';
    evParams.push(params.status);
  }
  evSql += ' ORDER BY te.created_at DESC LIMIT 3000';

  const eventRows = db.prepare(evSql).all(...evParams) as Array<Record<string, unknown>>;

  const resolveClientForRow = (cidRaw: unknown, cnameRaw: unknown): { clientId: string; clientName: string } => {
    const cid = cidRaw ? String(cidRaw) : '';
    const cname = cnameRaw ? String(cnameRaw) : '';
    if (cid && clientById.has(cid)) {
      return { clientId: cid, clientName: String(clientById.get(cid)!.name) };
    }
    if (cname && clientByNameLower.has(cname.toLowerCase())) {
      const cl = clientByNameLower.get(cname.toLowerCase())!;
      return { clientId: String(cl.id), clientName: String(cl.name) };
    }
    if (cid) return { clientId: cid, clientName: cname || 'Client Agence' };
    if (cname) return { clientId: `name:${cname.toLowerCase()}`, clientName: cname };
    return { clientId: 'DIRECT', clientName: 'Compte propre Agence' };
  };

  let validatedImpressions = 0;
  let validatedClicks = 0;
  let validatedLeads = 0;
  let validatedConversions = 0;
  let blockedEvents = 0;
  const hourBuckets = new Array<number>(24).fill(0);
  const countrySet = new Set<string>();
  const citySet = new Set<string>();

  const countryBuckets = new Map<
    string,
    {
      countryCode: string;
      countryName: string;
      continent: string;
      prefix: string;
      totalEvents: number;
      validatedImpressions: number;
      validatedClicks: number;
      validatedLeads: number;
      validatedConversions: number;
      blockedEvents: number;
      spectators: Set<string>;
    }
  >();
  const continentBuckets = new Map<
    string,
    { continent: string; totalEvents: number; validatedActions: number; spectators: Set<string> }
  >();

  type ClientAcc = {
    id: string;
    name: string;
    companyName: string | null;
    countryCode: string;
    city: string | null;
    currency: string;
    campaignsCount: number;
    spectators: Set<string>;
    totalEvents: number;
    impressions: number;
    clicks: number;
    leads: number;
    conversions: number;
    blockedEvents: number;
    reportedViews: number;
    verifiedViews: number;
    cities: Map<string, number>;
    districts: Map<string, number>;
    devices: Map<string, number>;
    sources: Map<string, number>;
    lastSeenAt: string | null;
  };
  const clientsAccMap = new Map<string, ClientAcc>();
  for (const cl of clientRows) {
    clientsAccMap.set(String(cl.id), {
      id: String(cl.id),
      name: String(cl.name),
      companyName: cl.company_name ? String(cl.company_name) : null,
      countryCode: String(cl.country_code || 'BJ').toUpperCase(),
      city: cl.city ? String(cl.city) : null,
      currency: String(cl.currency || 'XOF'),
      campaignsCount: 0,
      spectators: new Set(),
      totalEvents: 0,
      impressions: 0,
      clicks: 0,
      leads: 0,
      conversions: 0,
      blockedEvents: 0,
      reportedViews: 0,
      verifiedViews: 0,
      cities: new Map(),
      districts: new Map(),
      devices: new Map(),
      sources: new Map(),
      lastSeenAt: null,
    });
  }

  for (const c of allScopedCampaigns) {
    const resolved = resolveClientForRow(c.client_id, c.client_name);
    let acc = clientsAccMap.get(resolved.clientId);
    if (!acc) {
      acc = {
        id: resolved.clientId,
        name: resolved.clientName,
        companyName: null,
        countryCode: String(c.country_code || 'BJ').toUpperCase(),
        city: null,
        currency: String(c.currency || 'XOF'),
        campaignsCount: 0,
        spectators: new Set(),
        totalEvents: 0,
        impressions: 0,
        clicks: 0,
        leads: 0,
        conversions: 0,
        blockedEvents: 0,
        reportedViews: 0,
        verifiedViews: 0,
        cities: new Map(),
        districts: new Map(),
        devices: new Map(),
        sources: new Map(),
        lastSeenAt: null,
      };
      clientsAccMap.set(resolved.clientId, acc);
    }
    acc.campaignsCount += 1;
    acc.reportedViews += Number(c.reported_views || 0);
    acc.verifiedViews += Number(c.verified_views || 0);
  }

  type CampaignSpectatorInteraction = {
    spectatorKey: string;
    subscriberRef: string;
    contactChannel: 'WhatsApp' | 'Global';
    countryCode: string;
    countryName: string;
    prefix: string;
    city: string;
    district: string | null;
    deviceType: string;
    osName: string;
    browserName: string;
    connectionType: string;
    ispOrAsn: string | null;
    trafficSource: string;
    publisherName: string | null;
    impressions: number;
    clicks: number;
    leads: number;
    conversions: number;
    blocked: number;
    lastActionAt: string;
  };
  type CampaignAcc = {
    campaignId: string;
    campaignTitle: string;
    clientId: string;
    clientName: string;
    billingModel: string;
    channelType: string;
    countryCode: string;
    status: string;
    impressions: number;
    clicks: number;
    leads: number;
    conversions: number;
    blockedEvents: number;
    reportedViews: number;
    verifiedViews: number;
    cities: Map<string, number>;
    districts: Map<string, number>;
    devices: Map<string, number>;
    sources: Map<string, number>;
    hours: Map<string, number>;
    spectatorsMap: Map<string, CampaignSpectatorInteraction>;
  };
  const campaignsAccMap = new Map<string, CampaignAcc>();
  for (const c of filteredCampaignRows) {
    const resolved = resolveClientForRow(c.client_id, c.client_name);
    campaignsAccMap.set(String(c.id), {
      campaignId: String(c.id),
      campaignTitle: String(c.title),
      clientId: resolved.clientId,
      clientName: resolved.clientName,
      billingModel: String(c.billing_model || 'CPC').toUpperCase(),
      channelType: String(c.channel_type || 'whatsapp_status'),
      countryCode: String(c.country_code || 'BJ').toUpperCase(),
      status: String(c.status || 'active'),
      impressions: 0,
      clicks: 0,
      leads: 0,
      conversions: 0,
      blockedEvents: 0,
      reportedViews: Number(c.reported_views || 0),
      verifiedViews: Number(c.verified_views || 0),
      cities: new Map(),
      districts: new Map(),
      devices: new Map(),
      sources: new Map(),
      hours: new Map(),
      spectatorsMap: new Map(),
    });
  }

  const spectatorProfilesMap = new Map<
    string,
    {
      spectatorId: string;
      subscriberRef: string;
      ipHash: string | null;
      contactChannel: 'WhatsApp' | 'Global';
      countryCode: string;
      countryName: string;
      prefix: string;
      region: string;
      city: string;
      district: string | null;
      lat: number;
      lng: number;
      deviceType: string;
      osName: string;
      browserName: string;
      connectionType: string;
      ispOrAsn: string | null;
      browserTimezone: string | null;
      browserLocale: string | null;
      latencyMs: number | null;
      webrtcLeak: boolean;
      trafficSource: string;
      totalActions: number;
      impressions: number;
      clicks: number;
      leads: number;
      conversions: number;
      blocked: number;
      firstActionAt: string;
      lastActionAt: string;
      clientsActionsMap: Map<
        string,
        {
          clientId: string;
          clientName: string;
          campaignId: string;
          campaignTitle: string;
          billingModel: string;
          channelType: string;
          publisherName: string | null;
          impressions: number;
          clicks: number;
          leads: number;
          conversions: number;
          blocked: number;
          lastActionAt: string;
        }
      >;
      publishersSet: Set<string>;
    }
  >();

  const publishersSetMap = new Map<string, { id: string; publicName: string; eventsCount: number }>();
  let specIdx = 0;

  const liveSpectatorFeed = eventRows.map((ev) => {
    const cid = String(ev.campaign_id);
    const resolvedClient = resolveClientForRow(ev.campaign_client_id, ev.campaign_client_name_raw);
    const cc = String(ev.country_code || ev.campaign_country || 'BJ').toUpperCase();
    const meta = WORLD_COUNTRY_META[cc] || {
      countryCode: cc,
      countryName: COUNTRY_PREFIX_CATALOG.find((c) => c.countryCode === cc)?.countryName || cc,
      continent: 'Afrique / International',
      defaultRegion: '-',
      defaultCity: 'Non précisée',
      lat: 0,
      lng: 0,
    };
    const region = String(ev.region || meta.defaultRegion || '-');
    const city = String(ev.city || ev.publisher_city || meta.defaultCity || 'Non précisée');
    const district = ev.district ? String(ev.district) : ev.publisher_district ? String(ev.publisher_district) : null;
    const atlas = resolveCityAtlas(city, cc);
    const districtDef = atlas && district ? findDistrictInAtlas(atlas, district) : null;
    let lat = Number.isFinite(Number(ev.latitude)) && Number(ev.latitude) !== 0 ? Number(ev.latitude) : meta.lat;
    let lng = Number.isFinite(Number(ev.longitude)) && Number(ev.longitude) !== 0 ? Number(ev.longitude) : meta.lng;
    if (districtDef && Math.abs(lat - meta.lat) < 0.01 && Math.abs(lng - meta.lng) < 0.01) {
      const kJitter = applyKAnonymityJitter(districtDef.center[0], districtDef.center[1], String(ev.id));
      lat = kJitter.lat;
      lng = kJitter.lng;
    }

    const dev = String(ev.device_type || 'mobile');
    const osName = String(ev.os_name || 'Android');
    const browserName = String(ev.browser_name || 'WhatsApp In-App');
    const connectionType = String(ev.connection_type || '4G / 5G Mobile');
    const src = String(ev.traffic_source || ev.campaign_channel || 'whatsapp_status');
    const isWa = src.toLowerCase().includes('whatsapp');
    const st = String(ev.status);
    const et = String(ev.event_type);
    const isBot = Number(ev.is_bot_flagged || 0) === 1;
    const ts = String(ev.created_at);
    const prefix = getDefaultPrefixForCountry(cc);

    let metaObj: Record<string, unknown> = {};
    if (typeof ev.metadata_json === 'string' && ev.metadata_json.trim().startsWith('{')) {
      try {
        metaObj = JSON.parse(ev.metadata_json) as Record<string, unknown>;
      } catch {
        metaObj = {};
      }
    }
    const ipHash = ev.ip_hash ? String(ev.ip_hash) : null;
    const uaHash = ev.ua_hash ? String(ev.ua_hash) : '';
    const subscriberRef =
      typeof metaObj.subscriberRef === 'string' && metaObj.subscriberRef
        ? metaObj.subscriberRef
        : ipHash
        ? `SUB-${ipHash.slice(0, 10)}`
        : `SUB-${String(ev.id).slice(0, 8)}`;
    const ispOrAsn = typeof metaObj.ispOrAsn === 'string' && metaObj.ispOrAsn ? metaObj.ispOrAsn : null;
    const latencyMs = typeof metaObj.latencyMs === 'number' && Number.isFinite(metaObj.latencyMs) ? metaObj.latencyMs : null;
    const webrtcLeak = Boolean(metaObj.webrtcLeak);
    const browserTimezone = typeof metaObj.browserTimezone === 'string' && metaObj.browserTimezone ? metaObj.browserTimezone : null;
    const browserLocale = typeof metaObj.browserLocale === 'string' && metaObj.browserLocale ? metaObj.browserLocale : null;

    const pubIdVal = ev.publisher_id ? String(ev.publisher_id) : null;
    const pubNameVal = ev.publisher_name ? String(ev.publisher_name) : null;
    if (pubIdVal) {
      const pEntry = publishersSetMap.get(pubIdVal) || {
        id: pubIdVal,
        publicName: pubNameVal || 'Éditeur',
        eventsCount: 0,
      };
      pEntry.eventsCount += 1;
      publishersSetMap.set(pubIdVal, pEntry);
    }

    countrySet.add(cc);
    citySet.add(`${city}, ${cc}`);

    if (st === 'validated') {
      if (et === 'impression') validatedImpressions += 1;
      else if (et === 'click') validatedClicks += 1;
      else if (et === 'lead') validatedLeads += 1;
      else if (et === 'conversion') validatedConversions += 1;
      const d = new Date(ts);
      if (!Number.isNaN(d.getTime())) hourBuckets[d.getHours()] += 1;
    } else if (st === 'rejected' || isBot) {
      blockedEvents += 1;
    }

    const sigKey = `${subscriberRef}|${uaHash || dev}|${cc}`;

    // Country & Continent aggregates
    const cb = countryBuckets.get(cc) || {
      countryCode: cc,
      countryName: meta.countryName,
      continent: meta.continent,
      prefix,
      totalEvents: 0,
      validatedImpressions: 0,
      validatedClicks: 0,
      validatedLeads: 0,
      validatedConversions: 0,
      blockedEvents: 0,
      spectators: new Set<string>(),
    };
    cb.totalEvents += 1;
    cb.spectators.add(sigKey);
    if (st === 'validated') {
      if (et === 'impression') cb.validatedImpressions += 1;
      else if (et === 'click') cb.validatedClicks += 1;
      else if (et === 'lead') cb.validatedLeads += 1;
      else if (et === 'conversion') cb.validatedConversions += 1;
    } else {
      cb.blockedEvents += 1;
    }
    countryBuckets.set(cc, cb);

    const cont = continentBuckets.get(meta.continent) || {
      continent: meta.continent,
      totalEvents: 0,
      validatedActions: 0,
      spectators: new Set<string>(),
    };
    cont.totalEvents += 1;
    cont.spectators.add(sigKey);
    if (st === 'validated') cont.validatedActions += 1;
    continentBuckets.set(meta.continent, cont);

    // Client aggregate
    const clAcc = clientsAccMap.get(resolvedClient.clientId);
    if (clAcc) {
      clAcc.totalEvents += 1;
      clAcc.spectators.add(sigKey);
      if (!clAcc.lastSeenAt || ts > clAcc.lastSeenAt) clAcc.lastSeenAt = ts;
      if (st === 'validated') {
        if (et === 'impression') {
          clAcc.impressions += 1;
          clAcc.verifiedViews += 1;
        } else if (et === 'click') clAcc.clicks += 1;
        else if (et === 'lead') clAcc.leads += 1;
        else if (et === 'conversion') clAcc.conversions += 1;
      } else {
        clAcc.blockedEvents += 1;
      }
      clAcc.cities.set(city, (clAcc.cities.get(city) || 0) + 1);
      if (district) clAcc.districts.set(`${district} (${city})`, (clAcc.districts.get(`${district} (${city})`) || 0) + 1);
      clAcc.devices.set(dev, (clAcc.devices.get(dev) || 0) + 1);
      clAcc.sources.set(src, (clAcc.sources.get(src) || 0) + 1);
    }

    // Campaign aggregate
    const campAcc = campaignsAccMap.get(cid);
    if (campAcc) {
      if (st === 'validated') {
        if (et === 'impression') {
          campAcc.impressions += 1;
          campAcc.verifiedViews += 1;
        } else if (et === 'click') campAcc.clicks += 1;
        else if (et === 'lead') campAcc.leads += 1;
        else if (et === 'conversion') campAcc.conversions += 1;
        const hr = `${String(new Date(ts).getHours()).padStart(2, '0')}h`;
        campAcc.hours.set(hr, (campAcc.hours.get(hr) || 0) + 1);
      } else {
        campAcc.blockedEvents += 1;
      }
      campAcc.cities.set(`${city}, ${cc}`, (campAcc.cities.get(`${city}, ${cc}`) || 0) + 1);
      if (district) campAcc.districts.set(district, (campAcc.districts.get(district) || 0) + 1);
      campAcc.devices.set(dev, (campAcc.devices.get(dev) || 0) + 1);
      campAcc.sources.set(src, (campAcc.sources.get(src) || 0) + 1);

      const csInt = campAcc.spectatorsMap.get(sigKey) || {
        spectatorKey: sigKey,
        subscriberRef,
        contactChannel: isWa ? 'WhatsApp' : 'Global',
        countryCode: cc,
        countryName: meta.countryName,
        prefix,
        city,
        district,
        deviceType: dev,
        osName,
        browserName,
        connectionType,
        ispOrAsn,
        trafficSource: src,
        publisherName: pubNameVal,
        impressions: 0,
        clicks: 0,
        leads: 0,
        conversions: 0,
        blocked: 0,
        lastActionAt: ts,
      };
      if (ts > csInt.lastActionAt) csInt.lastActionAt = ts;
      if (st === 'validated') {
        if (et === 'impression') csInt.impressions += 1;
        else if (et === 'click') csInt.clicks += 1;
        else if (et === 'lead') csInt.leads += 1;
        else if (et === 'conversion') csInt.conversions += 1;
      } else {
        csInt.blocked += 1;
      }
      campAcc.spectatorsMap.set(sigKey, csInt);
    }

    // Individual Spectator Profile
    let sp = spectatorProfilesMap.get(sigKey);
    if (!sp) {
      specIdx += 1;
      sp = {
        spectatorId: `SPEC-${String(specIdx).padStart(3, '0')}`,
        subscriberRef,
        ipHash,
        contactChannel: isWa ? 'WhatsApp' : 'Global',
        countryCode: cc,
        countryName: meta.countryName,
        prefix,
        region,
        city,
        district,
        lat,
        lng,
        deviceType: dev,
        osName,
        browserName,
        connectionType,
        ispOrAsn,
        browserTimezone,
        browserLocale,
        latencyMs,
        webrtcLeak,
        trafficSource: src,
        totalActions: 0,
        impressions: 0,
        clicks: 0,
        leads: 0,
        conversions: 0,
        blocked: 0,
        firstActionAt: ts,
        lastActionAt: ts,
        clientsActionsMap: new Map(),
        publishersSet: new Set(),
      };
      spectatorProfilesMap.set(sigKey, sp);
    }
    if (isWa) sp.contactChannel = 'WhatsApp';
    if (!sp.ispOrAsn && ispOrAsn) sp.ispOrAsn = ispOrAsn;
    if (sp.latencyMs === null && latencyMs !== null) sp.latencyMs = latencyMs;
    if (webrtcLeak) sp.webrtcLeak = true;
    if (!sp.browserTimezone && browserTimezone) sp.browserTimezone = browserTimezone;
    if (!sp.browserLocale && browserLocale) sp.browserLocale = browserLocale;
    if (ts < sp.firstActionAt) sp.firstActionAt = ts;
    if (ts > sp.lastActionAt) sp.lastActionAt = ts;
    if (pubNameVal) sp.publishersSet.add(pubNameVal);

    if (st === 'validated') {
      sp.totalActions += 1;
      if (et === 'impression') sp.impressions += 1;
      else if (et === 'click') sp.clicks += 1;
      else if (et === 'lead') sp.leads += 1;
      else if (et === 'conversion') sp.conversions += 1;
    } else {
      sp.blocked += 1;
    }

    const caKey = `${resolvedClient.clientId}|${cid}`;
    const caPrev = sp.clientsActionsMap.get(caKey) || {
      clientId: resolvedClient.clientId,
      clientName: resolvedClient.clientName,
      campaignId: cid,
      campaignTitle: String(ev.campaign_title || 'Campagne'),
      billingModel: String(ev.billing_model || 'CPC').toUpperCase(),
      channelType: src,
      publisherName: pubNameVal,
      impressions: 0,
      clicks: 0,
      leads: 0,
      conversions: 0,
      blocked: 0,
      lastActionAt: ts,
    };
    if (ts > caPrev.lastActionAt) caPrev.lastActionAt = ts;
    if (st === 'validated') {
      if (et === 'impression') caPrev.impressions += 1;
      else if (et === 'click') caPrev.clicks += 1;
      else if (et === 'lead') caPrev.leads += 1;
      else if (et === 'conversion') caPrev.conversions += 1;
    } else {
      caPrev.blocked += 1;
    }
    sp.clientsActionsMap.set(caKey, caPrev);

    return {
      id: String(ev.id),
      subscriberRef,
      ipHash,
      clientId: resolvedClient.clientId,
      clientName: resolvedClient.clientName,
      campaignId: cid,
      campaignTitle: String(ev.campaign_title || 'Campagne'),
      publisherId: pubIdVal,
      publisherName: pubNameVal,
      eventType: et,
      status: st,
      rejectionReason: ev.rejection_reason ? String(ev.rejection_reason) : null,
      isBotFlagged: isBot,
      continent: meta.continent,
      countryCode: cc,
      countryName: meta.countryName,
      prefix,
      region,
      city,
      district,
      lat,
      lng,
      deviceType: dev,
      osName,
      browserName,
      connectionType,
      ispOrAsn,
      latencyMs,
      webrtcLeak,
      browserTimezone,
      browserLocale,
      trafficSource: src,
      referrerHost: ev.referrer_host ? String(ev.referrer_host) : null,
      createdAt: ts,
    };
  });

  const topSort = (m: Map<string, number>, limit = 5) =>
    Array.from(m.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, limit);

  const totalEventsCount = eventRows.length;
  const contactsByCountry = Array.from(countryBuckets.values())
    .map((c) => ({
      countryCode: c.countryCode,
      countryName: c.countryName,
      continent: c.continent,
      prefix: c.prefix,
      pct: totalEventsCount > 0 ? Math.round((c.totalEvents / totalEventsCount) * 100) : 0,
      uniqueSpectators: c.spectators.size,
      validatedImpressions: c.validatedImpressions,
      measuredClicks: c.validatedClicks,
      validatedLeads: c.validatedLeads,
      validatedConversions: c.validatedConversions,
      blockedEvents: c.blockedEvents,
    }))
    .sort((a, b) => b.uniqueSpectators - a.uniqueSpectators || b.measuredClicks - a.measuredClicks);

  const contactsByContinent = Array.from(continentBuckets.values())
    .map((c) => ({
      continent: c.continent,
      pct: totalEventsCount > 0 ? Math.round((c.totalEvents / totalEventsCount) * 100) : 0,
      uniqueSpectators: c.spectators.size,
      validatedActions: c.validatedActions,
    }))
    .sort((a, b) => b.pct - a.pct);

  const clientsBreakdown = Array.from(clientsAccMap.values())
    .filter((cl) => !params.clientId || params.clientId === 'ALL' || cl.id === params.clientId)
    .map((cl) => ({
      id: cl.id,
      name: cl.name,
      companyName: cl.companyName,
      countryCode: cl.countryCode,
      city: cl.city,
      currency: cl.currency,
      campaignsCount: cl.campaignsCount,
      totalSpectators: cl.spectators.size,
      totalEvents: cl.totalEvents,
      impressions: cl.impressions,
      clicks: cl.clicks,
      leads: cl.leads,
      conversions: cl.conversions,
      blockedEvents: cl.blockedEvents,
      reportedViews: cl.reportedViews,
      verifiedViews: cl.verifiedViews,
      topCities: topSort(cl.cities, 4),
      topDistricts: topSort(cl.districts, 4),
      topDevices: topSort(cl.devices, 4),
      topSources: topSort(cl.sources, 4),
      lastSeenAt: cl.lastSeenAt,
    }))
    .sort((a, b) => b.totalEvents - a.totalEvents || b.campaignsCount - a.campaignsCount);

  const campaignsBreakdown = Array.from(campaignsAccMap.values()).map((cp) => ({
    campaignId: cp.campaignId,
    campaignTitle: cp.campaignTitle,
    clientId: cp.clientId,
    clientName: cp.clientName,
    billingModel: cp.billingModel,
    channelType: cp.channelType,
    countryCode: cp.countryCode,
    status: cp.status,
    impressions: cp.impressions,
    clicks: cp.clicks,
    leads: cp.leads,
    conversions: cp.conversions,
    blockedEvents: cp.blockedEvents,
    reportedViews: cp.reportedViews,
    verifiedViews: cp.verifiedViews,
    spectatorsCount: cp.spectatorsMap.size,
    topCities: topSort(cp.cities, 4),
    topDistricts: topSort(cp.districts, 4),
    topDevices: topSort(cp.devices, 4),
    topSources: topSort(cp.sources, 4),
    peakHours: topSort(cp.hours, 4),
    spectatorInteractions: Array.from(cp.spectatorsMap.values())
      .sort((a, b) => b.lastActionAt.localeCompare(a.lastActionAt))
      .slice(0, 40),
  }));

  const spectatorProfiles = Array.from(spectatorProfilesMap.values())
    .map(({ clientsActionsMap, publishersSet, ...rest }) => {
      const actionsList = Array.from(clientsActionsMap.values()).sort((a, b) =>
        b.lastActionAt.localeCompare(a.lastActionAt)
      );
      const uniqueClients = new Set(actionsList.map((a) => a.clientId));
      return {
        ...rest,
        clientsCount: uniqueClients.size,
        campaignsCount: actionsList.length,
        publishers: Array.from(publishersSet),
        clientsActions: actionsList,
      };
    })
    .sort((a, b) => b.lastActionAt.localeCompare(a.lastActionAt) || b.totalActions - a.totalActions)
    .slice(0, 200);

  return {
    generatedAt: new Date().toISOString(),
    summary: {
      clientsCount: clientRows.length,
      campaignsCount: filteredCampaignRows.length,
      totalSpectators: spectatorProfilesMap.size,
      totalEvents: totalEventsCount,
      validatedImpressions,
      validatedClicks,
      validatedLeads,
      validatedConversions,
      blockedEvents,
      reportedViews: filteredCampaignRows.reduce((s, c) => s + Number(c.reported_views || 0), 0),
      verifiedViews: filteredCampaignRows.reduce((s, c) => s + Number(c.verified_views || 0), 0) + validatedImpressions,
      uniqueCountries: countrySet.size,
      uniqueCities: citySet.size,
    },
    clientsBreakdown,
    campaignsBreakdown,
    spectatorProfiles,
    contactsByCountry,
    contactsByContinent,
    peakHoursDistribution: hourBuckets.map((count, hour) => ({
      hour: `${String(hour).padStart(2, '0')}h`,
      count,
    })),
    liveSpectatorFeed: liveSpectatorFeed.slice(0, 300),
    filterOptions: {
      clients: clientRows.map((c) => ({
        id: String(c.id),
        name: String(c.name),
        companyName: c.company_name ? String(c.company_name) : null,
      })),
      campaigns: allScopedCampaigns.map((c) => ({
        id: String(c.id),
        title: String(c.title),
        clientId: c.client_id ? String(c.client_id) : null,
        clientName: c.client_name ? String(c.client_name) : null,
      })),
      publishers: Array.from(publishersSetMap.values()).sort((a, b) => b.eventsCount - a.eventsCount),
      countries: contactsByCountry.map((c) => ({
        countryCode: c.countryCode,
        countryName: c.countryName,
        prefix: c.prefix,
      })),
    },
  };
}

