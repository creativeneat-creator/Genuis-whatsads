import type { IncomingHttpHeaders } from 'node:http';
import { getDb } from '../../db/client.ts';
import { detectCountryFromHeaders, parseCountryWeights, parseMeasuredGeo } from '../targeting/audienceLearning.service.ts';
import { getEffectiveCountryWeights } from '../targeting/targeting.service.ts';
import { COUNTRY_PREFIX_CATALOG, getDefaultPrefixForCountry, prefixToCountryCode } from '../../../src/lib/targetingCatalog.ts';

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
  } else if (city && CITY_COORDS[city.toLowerCase()]) {
    latitude = CITY_COORDS[city.toLowerCase()].lat;
    longitude = CITY_COORDS[city.toLowerCase()].lng;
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

export function getWorldTrafficAnalytics(params: {
  userId: string;
  role: string;
  windowMinutes?: number;
  eventType?: string;
  status?: string;
  countryCode?: string;
  campaignId?: string;
  clientId?: string;
}) {
  const db = getDb();
  const isAdmin =
    params.role.includes('admin') ||
    ['moderator', 'support', 'analyst', 'compliance_officer'].includes(params.role);

  let pubId: string | null = null;
  if (params.role === 'publisher') {
    const pubRow = db.prepare('SELECT id FROM publisher_profiles WHERE user_id = ?').get(params.userId) as
      | { id: string }
      | undefined;
    pubId = pubRow?.id || '__none__';
  }

  const windowMin = Number(params.windowMinutes || 0);
  const cutoffIso = windowMin > 0 ? new Date(Date.now() - windowMin * 60_000).toISOString() : null;

  let sql = `
    SELECT te.id, te.campaign_id, te.publisher_id, te.event_type, te.status, te.rejection_reason,
           te.is_bot_flagged, te.continent, te.country_code, te.region, te.city, te.district,
           te.latitude, te.longitude, te.device_type, te.os_name, te.browser_name,
           te.connection_type, te.traffic_source, te.referrer_host, te.created_at,
           c.title as campaign_title, c.channel_type as campaign_channel, c.country_code as campaign_country,
           c.client_id as campaign_client_id, COALESCE(ac.name, c.client_name) as campaign_client_name,
           pp.public_name as publisher_name, pp.city as publisher_city, pp.region as publisher_region, pp.district as publisher_district
    FROM tracking_events te
    JOIN campaigns c ON c.id = te.campaign_id
    LEFT JOIN agency_clients ac ON ac.id = c.client_id
    LEFT JOIN publisher_profiles pp ON pp.id = te.publisher_id
    WHERE 1=1
  `;
  const sqlParams: Array<string | number> = [];

  if (!isAdmin) {
    if (params.role === 'publisher') {
      sql += ' AND te.publisher_id = ?';
      sqlParams.push(pubId!);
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
    sql += ' AND (c.client_id = ? OR LOWER(COALESCE(c.client_name, \'\')) = LOWER(?))';
    sqlParams.push(params.clientId, params.clientId);
  }

  sql += ' ORDER BY te.created_at DESC LIMIT 600';

  const rows = db.prepare(sql).all(...sqlParams) as Array<Record<string, unknown>>;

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

  const liveEvents = rows.map((r) => {
    const cc = String(r.country_code || r.campaign_country || 'BJ').toUpperCase();
    const meta = WORLD_COUNTRY_META[cc] || WORLD_COUNTRY_META.BJ;
    const continent = String(r.continent || meta.continent);
    const region = String(r.region || r.publisher_region || meta.defaultRegion);
    const city = String(r.city || r.publisher_city || meta.defaultCity);
    const district = r.district ? String(r.district) : r.publisher_district ? String(r.publisher_district) : null;
    const lat = Number.isFinite(Number(r.latitude)) && Number(r.latitude) !== 0 ? Number(r.latitude) : meta.lat;
    const lng = Number.isFinite(Number(r.longitude)) && Number(r.longitude) !== 0 ? Number(r.longitude) : meta.lng;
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

    if (isRecent5m) activeLast5Min += 1;
    if (isRecent60s) activeLast60Sec += 1;
    if (status === 'validated') {
      if (eventType === 'impression') validatedImpressions += 1;
      if (eventType === 'click') validatedClicks += 1;
      if (eventType === 'lead') validatedLeads += 1;
      if (eventType === 'conversion') validatedConversions += 1;
    } else if (status === 'rejected' || Number(r.is_bot_flagged) === 1) {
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

    const hotspotKey = `${cc}|${city.toLowerCase()}`;
    const existing = hotspotMap.get(hotspotKey);
    if (existing) {
      existing.totalCount += 1;
      if (isRecent5m) existing.recentCount += 1;
      if (status === 'validated') existing.validatedCount += 1;
      if (status === 'rejected' || Number(r.is_bot_flagged) === 1) existing.blockedCount += 1;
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
        lat,
        lng,
        totalCount: 1,
        recentCount: isRecent5m ? 1 : 0,
        validatedCount: status === 'validated' ? 1 : 0,
        blockedCount: status === 'rejected' || Number(r.is_bot_flagged) === 1 ? 1 : 0,
        lastSeenAt: createdAt,
        sources: { [trafficSource]: 1 },
        devices: { [deviceType]: 1 },
      });
    }

    return {
      id: String(r.id),
      campaignId: String(r.campaign_id),
      campaignTitle: String(r.campaign_title || 'Campagne'),
      clientId: r.campaign_client_id ? String(r.campaign_client_id) : null,
      clientName: r.campaign_client_name ? String(r.campaign_client_name) : null,
      publisherName: r.publisher_name ? String(r.publisher_name) : null,
      eventType,
      status,
      rejectionReason: r.rejection_reason ? String(r.rejection_reason) : null,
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
      createdAt,
    };
  });

  const toSortedList = (m: Map<string, number>) =>
    Array.from(m.entries())
      .map(([label, count]) => ({ label, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 12);

  // Available scoped campaigns & agency clients for cascade filtering
  const scopedCampaigns = isAdmin
    ? db.prepare('SELECT id, title, client_id, client_name FROM campaigns ORDER BY created_at DESC LIMIT 80').all()
    : params.role === 'publisher'
    ? db
        .prepare(
          `SELECT DISTINCT c.id, c.title, c.client_id, c.client_name FROM campaigns c
           JOIN reservations r ON r.campaign_id = c.id
           WHERE r.publisher_id = ? ORDER BY c.created_at DESC LIMIT 50`
        )
        .all(pubId!)
    : db
        .prepare('SELECT id, title, client_id, client_name FROM campaigns WHERE advertiser_user_id = ? ORDER BY created_at DESC LIMIT 50')
        .all(params.userId);

  const scopedClients = isAdmin
    ? db.prepare('SELECT id, name, company_name FROM agency_clients ORDER BY name ASC LIMIT 100').all()
    : params.role === 'agency'
    ? db
        .prepare('SELECT id, name, company_name FROM agency_clients WHERE owner_user_id = ? ORDER BY name ASC LIMIT 100')
        .all(params.userId)
    : [];

  return {
    scope: isAdmin ? 'global_admin' : params.role,
    generatedAt: new Date().toISOString(),
    summary: {
      totalEvents: rows.length,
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
    liveEvents: liveEvents.slice(0, 80),
    campaigns: scopedCampaigns,
    clients: scopedClients,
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
