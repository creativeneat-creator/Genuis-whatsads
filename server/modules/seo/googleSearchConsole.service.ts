import crypto, { randomUUID } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { decryptSensitivePii, encryptSensitivePii } from '../security/piiCrypto.ts';
import { markSettingsAdminCustomized } from '../site/siteConfig.service.ts';

export type GscAuthMode = 'service_account' | 'oauth_refresh';

export interface GscAdminConfig {
  enabled: boolean;
  authMode: GscAuthMode;
  siteUrl: string;
  serviceAccountEmail: string;
  serviceAccountKeyConfigured: boolean;
  oauthClientId: string;
  oauthClientSecretConfigured: boolean;
  oauthRefreshTokenConfigured: boolean;
  lastSyncAt: string | null;
  lastSyncSummary: {
    ok: boolean;
    syncedRows?: number;
    countriesCount?: number;
    siteUrl?: string;
    message?: string;
  } | null;
}

const GSC_ISO3_TO_ISO2: Record<string, string> = {
  ben: 'BJ',
  tgo: 'TG',
  civ: 'CI',
  sen: 'SN',
  bfa: 'BF',
  mli: 'ML',
  ner: 'NE',
  gin: 'GN',
  nga: 'NG',
  gha: 'GH',
  cmr: 'CM',
  gab: 'GA',
  cod: 'CD',
  cog: 'CG',
  mar: 'MA',
  tun: 'TN',
  dza: 'DZ',
  zaf: 'ZA',
  fra: 'FR',
  bel: 'BE',
  che: 'CH',
  deu: 'DE',
  gbr: 'GB',
  esp: 'ES',
  ita: 'IT',
  can: 'CA',
  usa: 'US',
  bra: 'BR',
  are: 'AE',
  ind: 'IN',
  chn: 'CN',
  rwa: 'RW',
  mdg: 'MG',
  ken: 'KE',
};

const COUNTRY_NAME_OR_CODE_TO_ISO2: Record<string, string> = {
  bj: 'BJ', benin: 'BJ', bénin: 'BJ', ben: 'BJ',
  tg: 'TG', togo: 'TG', tgo: 'TG',
  ci: 'CI', "cote d'ivoire": 'CI', "côte d'ivoire": 'CI', 'cote divoire': 'CI', civ: 'CI',
  sn: 'SN', senegal: 'SN', sénégal: 'SN', sen: 'SN',
  bf: 'BF', 'burkina faso': 'BF', burkina: 'BF', bfa: 'BF',
  ml: 'ML', mali: 'ML', mli: 'ML',
  ne: 'NE', niger: 'NE', ner: 'NE',
  gn: 'GN', guinee: 'GN', guinée: 'GN', gin: 'GN',
  ng: 'NG', nigeria: 'NG', nga: 'NG',
  gh: 'GH', ghana: 'GH', gha: 'GH',
  cm: 'CM', cameroun: 'CM', cameroon: 'CM', cmr: 'CM',
  ga: 'GA', gabon: 'GA', gab: 'GA',
  cd: 'CD', 'rd congo': 'CD', rdc: 'CD', cod: 'CD',
  cg: 'CG', 'congo-brazzaville': 'CG', cog: 'CG',
  ma: 'MA', maroc: 'MA', morocco: 'MA', mar: 'MA',
  tn: 'TN', tunisie: 'TN', tunisia: 'TN', tun: 'TN',
  dz: 'DZ', algerie: 'DZ', algérie: 'DZ', algeria: 'DZ', dza: 'DZ',
  za: 'ZA', 'afrique du sud': 'ZA', 'south africa': 'ZA', zaf: 'ZA',
  fr: 'FR', france: 'FR', fra: 'FR',
  be: 'BE', belgique: 'BE', belgium: 'BE', bel: 'BE',
  ch: 'CH', suisse: 'CH', switzerland: 'CH', che: 'CH',
  ca: 'CA', canada: 'CA', can: 'CA',
  us: 'US', usa: 'US', 'etats-unis': 'US', 'états-unis': 'US', 'united states': 'US',
  gb: 'GB', uk: 'GB', 'royaume-uni': 'GB', 'united kingdom': 'GB', gbr: 'GB',
};

function loadSettingsMap(keys: string[]): Record<string, string> {
  const db = getDb();
  const placeholders = keys.map(() => '?').join(', ');
  const rows = db
    .prepare(`SELECT key, value FROM system_settings WHERE key IN (${placeholders})`)
    .all(...keys) as Array<{ key: string; value: string }>;
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}

const ALL_GSC_KEYS = [
  'gsc_enabled',
  'gsc_auth_mode',
  'gsc_site_url',
  'gsc_service_account_email',
  'gsc_service_account_key',
  'gsc_oauth_client_id',
  'gsc_oauth_client_secret',
  'gsc_oauth_refresh_token',
  'gsc_last_sync_at',
  'gsc_last_sync_summary_json',
];

function sanitizeGscSiteUrl(raw: string): string {
  const clean = raw.trim();
  if (!clean) return '';
  if (clean.startsWith('sc-domain:')) {
    return clean.slice(0, 220);
  }
  try {
    const u = new URL(clean);
    if (u.protocol === 'https:' || u.protocol === 'http:') {
      return clean.slice(0, 300);
    }
  } catch {
    // Allow plain domain shortcut by converting to sc-domain: or https
    if (/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(clean)) {
      return `sc-domain:${clean.toLowerCase()}`;
    }
  }
  return '';
}

export function getGscAdminConfig(): GscAdminConfig {
  const map = loadSettingsMap(ALL_GSC_KEYS);
  const serviceKey = decryptSensitivePii(map.gsc_service_account_key);
  const clientSecret = decryptSensitivePii(map.gsc_oauth_client_secret);
  const refreshToken = decryptSensitivePii(map.gsc_oauth_refresh_token);

  let lastSyncSummary: GscAdminConfig['lastSyncSummary'] = null;
  if (map.gsc_last_sync_summary_json) {
    try {
      lastSyncSummary = JSON.parse(map.gsc_last_sync_summary_json) as GscAdminConfig['lastSyncSummary'];
    } catch {
      lastSyncSummary = null;
    }
  }

  return {
    enabled: map.gsc_enabled === 'true' || map.gsc_enabled === '1',
    authMode: map.gsc_auth_mode === 'oauth_refresh' ? 'oauth_refresh' : 'service_account',
    siteUrl: (map.gsc_site_url || '').trim(),
    serviceAccountEmail: (map.gsc_service_account_email || '').trim(),
    serviceAccountKeyConfigured: Boolean(serviceKey && serviceKey.includes('PRIVATE KEY')),
    oauthClientId: (map.gsc_oauth_client_id || '').trim(),
    oauthClientSecretConfigured: Boolean(clientSecret && clientSecret.length > 0),
    oauthRefreshTokenConfigured: Boolean(refreshToken && refreshToken.length > 0),
    lastSyncAt: map.gsc_last_sync_at || null,
    lastSyncSummary,
  };
}

export function saveGscAdminConfig(payload: Record<string, unknown>): GscAdminConfig {
  const db = getDb();
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);

  const modifiedKeys: string[] = [];
  const setKey = (key: string, value: string) => {
    stmt.run(key, value, now);
    modifiedKeys.push(key);
  };

  if (payload.enabled !== undefined) {
    setKey('gsc_enabled', Boolean(payload.enabled) ? 'true' : 'false');
  }
  if (payload.authMode !== undefined) {
    setKey('gsc_auth_mode', payload.authMode === 'oauth_refresh' ? 'oauth_refresh' : 'service_account');
  }
  if (payload.siteUrl !== undefined) {
    setKey('gsc_site_url', sanitizeGscSiteUrl(String(payload.siteUrl ?? '')));
  }

  // Optional direct paste of full Google Cloud Service Account JSON file
  if (typeof payload.serviceAccountJson === 'string' && payload.serviceAccountJson.trim().length > 0) {
    let parsed: { client_email?: string; private_key?: string; type?: string };
    try {
      parsed = JSON.parse(payload.serviceAccountJson.trim()) as {
        client_email?: string;
        private_key?: string;
        type?: string;
      };
    } catch {
      throw new Error('Le JSON du compte de service Google Cloud est invalide.');
    }
    if (!parsed.client_email || !parsed.private_key || !parsed.private_key.includes('PRIVATE KEY')) {
      throw new Error('Le JSON doit contenir client_email et private_key (compte de service Google Cloud).');
    }
    setKey('gsc_auth_mode', 'service_account');
    setKey('gsc_service_account_email', parsed.client_email.trim().slice(0, 220));
    setKey('gsc_service_account_key', encryptSensitivePii(parsed.private_key.trim()));
    if (payload.enabled === undefined) {
      setKey('gsc_enabled', 'true');
    }
  } else {
    if (payload.serviceAccountEmail !== undefined) {
      setKey('gsc_service_account_email', String(payload.serviceAccountEmail ?? '').trim().slice(0, 220));
    }
    if (typeof payload.serviceAccountPrivateKey === 'string') {
      const candidate = payload.serviceAccountPrivateKey.trim();
      if (candidate.length > 0 && !/^[•*]+$/.test(candidate)) {
        if (!candidate.includes('PRIVATE KEY')) {
          throw new Error('La clé privée du compte de service doit être au format PEM (BEGIN PRIVATE KEY).');
        }
        setKey('gsc_service_account_key', encryptSensitivePii(candidate));
      }
    }
  }

  if (payload.oauthClientId !== undefined) {
    setKey('gsc_oauth_client_id', String(payload.oauthClientId ?? '').trim().slice(0, 220));
  }
  if (typeof payload.oauthClientSecret === 'string') {
    const candidate = payload.oauthClientSecret.trim();
    if (candidate.length > 0 && !/^[•*]+$/.test(candidate)) {
      setKey('gsc_oauth_client_secret', encryptSensitivePii(candidate));
    }
  }
  if (typeof payload.oauthRefreshToken === 'string') {
    const candidate = payload.oauthRefreshToken.trim();
    if (candidate.length > 0 && !/^[•*]+$/.test(candidate)) {
      setKey('gsc_oauth_refresh_token', encryptSensitivePii(candidate));
    }
  }

  if (payload.clearCredentials === true) {
    setKey('gsc_service_account_key', '');
    setKey('gsc_oauth_client_secret', '');
    setKey('gsc_oauth_refresh_token', '');
    setKey('gsc_enabled', 'false');
  }

  if (modifiedKeys.length > 0) {
    markSettingsAdminCustomized(modifiedKeys);
  }

  return getGscAdminConfig();
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

async function fetchGoogleAccessTokenFromCredentials(): Promise<string> {
  const map = loadSettingsMap(ALL_GSC_KEYS);
  const authMode: GscAuthMode = map.gsc_auth_mode === 'oauth_refresh' ? 'oauth_refresh' : 'service_account';

  if (authMode === 'oauth_refresh') {
    const clientId = (map.gsc_oauth_client_id || '').trim();
    const clientSecret = decryptSensitivePii(map.gsc_oauth_client_secret).trim();
    const refreshToken = decryptSensitivePii(map.gsc_oauth_refresh_token).trim();
    if (!clientId || !clientSecret || !refreshToken) {
      throw new Error('Identifiants OAuth 2.0 Search Console incomplets (Client ID, Secret et Refresh Token requis).');
    }
    const body = new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: 'refresh_token',
    });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    clearTimeout(timer);
    const json = (await res.json()) as { access_token?: string; error_description?: string; error?: string };
    if (!res.ok || !json.access_token) {
      throw new Error(json.error_description || json.error || 'Échec d’authentification OAuth2 Google Search Console.');
    }
    return json.access_token;
  }

  const email = (map.gsc_service_account_email || '').trim();
  const privateKeyRaw = decryptSensitivePii(map.gsc_service_account_key).trim();
  if (!email || !privateKeyRaw) {
    throw new Error('Compte de service Google Search Console non configuré (email + clé privée JSON requis).');
  }

  const privateKey = privateKeyRaw.replace(/\\n/g, '\n');
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(
    JSON.stringify({
      iss: email,
      scope: 'https://www.googleapis.com/auth/webmasters.readonly',
      aud: 'https://oauth2.googleapis.com/token',
      exp: nowSec + 3600,
      iat: nowSec,
    })
  );
  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  const assertion = `${unsignedJwt}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    signal: controller.signal,
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  clearTimeout(timer);
  const json = (await res.json()) as { access_token?: string; error_description?: string; error?: string };
  if (!res.ok || !json.access_token) {
    throw new Error(json.error_description || json.error || 'Échec du jeton JWT Google Search Console.');
  }
  return json.access_token;
}

export async function testGoogleSearchConsoleConnection(): Promise<{
  ok: boolean;
  sites: Array<{ siteUrl: string; permissionLevel: string }>;
  configuredSiteUrl: string;
}> {
  const token = await fetchGoogleAccessTokenFromCredentials();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  const res = await fetch('https://www.googleapis.com/webmasters/v3/sites', {
    signal: controller.signal,
    headers: { Authorization: `Bearer ${token}` },
  });
  clearTimeout(timer);
  const json = (await res.json()) as {
    siteEntry?: Array<{ siteUrl?: string; permissionLevel?: string }>;
    error?: { message?: string };
  };
  if (!res.ok) {
    throw new Error(json.error?.message || `Erreur Google Search Console API (${res.status}).`);
  }

  const sites = (json.siteEntry || [])
    .filter((s) => Boolean(s.siteUrl))
    .map((s) => ({
      siteUrl: String(s.siteUrl),
      permissionLevel: String(s.permissionLevel || 'siteRestrictedUser'),
    }));

  const cfg = getGscAdminConfig();
  return {
    ok: true,
    sites,
    configuredSiteUrl: cfg.siteUrl || sites[0]?.siteUrl || '',
  };
}

export function inferChannelFromKeyword(keyword: string): string {
  const lower = keyword.toLowerCase();
  if (lower.includes('chaine whatsapp') || lower.includes('chaîne whatsapp')) return 'whatsapp_channel';
  if (lower.includes('whatsapp') || lower.includes('statut')) return 'whatsapp_status';
  if (lower.includes('youtube')) return 'youtube';
  if (lower.includes('tiktok')) return 'tiktok';
  if (lower.includes('instagram') || lower.includes('reel')) return 'instagram';
  if (lower.includes('facebook')) return 'facebook';
  if (lower.includes('telegram')) return 'telegram';
  return 'web';
}

function saveLastSyncStatus(summary: NonNullable<GscAdminConfig['lastSyncSummary']>): void {
  const db = getDb();
  const now = new Date().toISOString();
  const stmt = db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);
  stmt.run('gsc_last_sync_at', now, now);
  stmt.run('gsc_last_sync_summary_json', JSON.stringify(summary), now);
}

function computeGscOpportunityScore(impressions: number, clicks: number, position: number, difficulty: number): {
  volumeScore: number;
  opportunityScore: number;
} {
  const volumeScore = Math.min(99, Math.max(15, Math.round(Math.log10(Math.max(1, impressions) + 1) * 29)));
  // Position 4..22 with impressions has highest SEO upside; top 3 is already well ranked
  const positionBonus = position >= 4 && position <= 22 ? 18 : position > 22 ? 10 : 5;
  const ctrGapBonus = impressions >= 50 && clicks / Math.max(1, impressions) < 0.03 ? 8 : 0;
  const opportunityScore = Math.min(
    99,
    Math.max(25, Math.round(volumeScore * 0.65 + (100 - difficulty) * 0.22 + positionBonus + ctrGapBonus))
  );
  return { volumeScore, opportunityScore };
}

export async function syncGoogleSearchConsoleData(opts?: {
  days?: number;
  siteUrl?: string;
}): Promise<{
  ok: boolean;
  siteUrl: string;
  syncedRows: number;
  countriesCount: number;
  topCountries: Array<{ countryCode: string; impressions: number; clicks: number }>;
}> {
  const cfg = getGscAdminConfig();
  const targetSite = sanitizeGscSiteUrl(opts?.siteUrl || '') || cfg.siteUrl;
  if (!targetSite) {
    throw new Error('Veuillez renseigner l’URL de propriété Search Console (ex: sc-domain:votresite.com ou https://votresite.com/).');
  }

  const token = await fetchGoogleAccessTokenFromCredentials();
  const days = Math.max(7, Math.min(90, Math.round(Number(opts?.days || 30))));
  const endDate = new Date();
  const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);

  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(targetSite)}/searchAnalytics/query`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  const res = await fetch(endpoint, {
    method: 'POST',
    signal: controller.signal,
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      startDate: fmt(startDate),
      endDate: fmt(endDate),
      dimensions: ['query', 'country'],
      rowLimit: 1000,
    }),
  });
  clearTimeout(timer);

  const json = (await res.json()) as {
    rows?: Array<{
      keys?: string[];
      clicks?: number;
      impressions?: number;
      ctr?: number;
      position?: number;
    }>;
    error?: { message?: string };
  };

  if (!res.ok) {
    const errMsg = json.error?.message || `Erreur API Search Console (${res.status}).`;
    saveLastSyncStatus({ ok: false, siteUrl: targetSite, message: errMsg });
    throw new Error(errMsg);
  }

  const db = getDb();
  const now = new Date().toISOString();
  const activeFaqs = db.prepare('SELECT id, question, tags FROM faq_items WHERE active = 1').all() as Array<{
    id: string;
    question: string;
    tags: string;
  }>;
  const competitors = db.prepare('SELECT target_keywords_json, last_title FROM seo_competitors').all() as Array<{
    target_keywords_json: string;
    last_title: string | null;
  }>;
  const compBlob = competitors.map((c) => `${c.last_title || ''} ${c.target_keywords_json}`).join(' ').toLowerCase();

  const upsertStmt = db.prepare(`
    INSERT INTO seo_keywords_radar (
      id, keyword, country_code, language, channel_type, source,
      search_volume_score, difficulty_score, opportunity_score,
      current_rank, previous_rank, competitor_presence, recommended_action,
      status, linked_faq_id, monthly_search_volume, gsc_impressions_30d, gsc_clicks_30d,
      gsc_ctr, gsc_position, volume_source, last_checked_at, created_at
    ) VALUES (?, ?, ?, ?, ?, 'google_search_console', ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'search_console', ?, ?)
    ON CONFLICT(keyword, country_code, channel_type) DO UPDATE SET
      search_volume_score = excluded.search_volume_score,
      difficulty_score = excluded.difficulty_score,
      opportunity_score = excluded.opportunity_score,
      previous_rank = seo_keywords_radar.current_rank,
      current_rank = excluded.current_rank,
      competitor_presence = excluded.competitor_presence,
      monthly_search_volume = excluded.monthly_search_volume,
      gsc_impressions_30d = excluded.gsc_impressions_30d,
      gsc_clicks_30d = excluded.gsc_clicks_30d,
      gsc_ctr = excluded.gsc_ctr,
      gsc_position = excluded.gsc_position,
      volume_source = 'search_console',
      last_checked_at = excluded.last_checked_at
  `);

  let syncedRows = 0;
  const countryStats = new Map<string, { impressions: number; clicks: number }>();

  for (const row of json.rows || []) {
    const query = String(row.keys?.[0] || '').trim().toLowerCase();
    const iso3 = String(row.keys?.[1] || 'ben').trim().toLowerCase();
    if (query.length < 3) continue;

    const countryCode = GSC_ISO3_TO_ISO2[iso3] || iso3.slice(0, 2).toUpperCase() || 'BJ';
    const impressions = Math.max(0, Math.round(Number(row.impressions || 0)));
    const clicks = Math.max(0, Math.round(Number(row.clicks || 0)));
    const ctr = Math.round(Number(row.ctr || 0) * 1000) / 10; // percentage e.g. 4.2
    const position = Math.round(Number(row.position || 0) * 10) / 10;
    const channelType = inferChannelFromKeyword(query);
    const language = ['NG', 'GH', 'US', 'GB'].includes(countryCode) ? 'en' : 'fr';

    const words = query.split(/\s+/).filter((w) => w.length >= 4);
    const compMatches = words.filter((w) => compBlob.includes(w)).length;
    const difficulty = Math.min(85, Math.max(15, 22 + compMatches * 14 + (words.length <= 2 ? 24 : 0)));
    const { volumeScore, opportunityScore } = computeGscOpportunityScore(impressions, clicks, position, difficulty);

    const matchingFaq = activeFaqs.find((f) => {
      const hay = `${f.question} ${f.tags}`.toLowerCase();
      return words.length > 0 && words.filter((w) => hay.includes(w)).length >= Math.min(2, words.length);
    });
    const status = matchingFaq ? 'covered' : position > 6 && impressions >= 30 ? 'gap_urgent' : 'opportunity';
    const recommendedAction = matchingFaq
      ? `GSC Pos. ${position} (${impressions} imp.) — optimiser le maillage FAQ`
      : `GSC réel : ${impressions} imp. · ${clicks} clics · Pos. ${position} — cibler sur /pub/${countryCode.toLowerCase()}/${channelType.replace('_', '-')}`;

    upsertStmt.run(
      randomUUID(),
      query.slice(0, 180),
      countryCode,
      language,
      channelType,
      volumeScore,
      difficulty,
      opportunityScore,
      position > 0 ? Math.round(position) : null,
      compMatches,
      recommendedAction,
      status,
      matchingFaq?.id || null,
      impressions,
      impressions,
      clicks,
      ctr,
      position > 0 ? position : null,
      now,
      now
    );

    const prevStat = countryStats.get(countryCode) || { impressions: 0, clicks: 0 };
    countryStats.set(countryCode, {
      impressions: prevStat.impressions + impressions,
      clicks: prevStat.clicks + clicks,
    });
    syncedRows += 1;
  }

  const topCountries = Array.from(countryStats.entries())
    .map(([countryCode, st]) => ({ countryCode, ...st }))
    .sort((a, b) => b.impressions - a.impressions)
    .slice(0, 10);

  saveLastSyncStatus({
    ok: true,
    siteUrl: targetSite,
    syncedRows,
    countriesCount: countryStats.size,
    message: `${syncedRows} requête(s) réelle(s) synchronisée(s) sur ${countryStats.size} pays.`,
  });

  return {
    ok: true,
    siteUrl: targetSite,
    syncedRows,
    countriesCount: countryStats.size,
    topCountries,
  };
}

function splitDelimitedLine(line: string, delimiter: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

function parseNumberLoose(raw: string | undefined): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/\s+/g, '').replace(/,/g, '.').replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

export function importExternalKeywordMetrics(params: {
  sourceType: 'search_console' | 'google_ads';
  defaultCountryCode?: string;
  defaultChannelType?: string;
  csvText?: string;
}): { importedCount: number; sourceType: 'search_console' | 'google_ads' } {
  const csvText = String(params.csvText || '').replace(/^\uFEFF/, '').trim();
  if (!csvText) {
    throw new Error('Veuillez coller le contenu CSV/TSV exporté depuis Google Search Console ou Google Ads.');
  }

  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));
  if (lines.length < 2) {
    throw new Error('Le fichier CSV doit contenir une ligne d’en-tête et au moins une ligne de données.');
  }

  // Google Ads Keyword Planner exports often have 2 metadata lines before the actual header
  let headerIdx = 0;
  for (let i = 0; i < Math.min(4, lines.length); i += 1) {
    const low = lines[i].toLowerCase();
    if (
      low.includes('keyword') ||
      low.includes('mot') ||
      low.includes('requ') ||
      low.includes('query') ||
      low.includes('impressions')
    ) {
      headerIdx = i;
      break;
    }
  }

  const headerLine = lines[headerIdx];
  const delimiter = headerLine.includes('\t')
    ? '\t'
    : headerLine.includes(';')
    ? ';'
    : ',';
  const headers = splitDelimitedLine(headerLine, delimiter).map((h) => h.toLowerCase());

  const findCol = (patterns: string[]) =>
    headers.findIndex((h) => patterns.some((p) => h.includes(p)));

  const colKeyword = findCol(['keyword', 'mot', 'requ', 'query']);
  const colCountry = findCol(['country', 'pays']);
  const colMonthlyVol = findCol(['avg. monthly', 'monthly searches', 'recherches mensuelles', 'volume']);
  const colImpressions = findCol(['impressions']);
  const colClicks = findCol(['clicks', 'clics']);
  const colCtr = findCol(['ctr']);
  const colPosition = findCol(['position']);
  const colDifficulty = findCol(['competition', 'concurrence', 'diff']);

  if (colKeyword < 0) {
    throw new Error('Colonne mot-clé / requête introuvable (attendu : Keyword, Query, Mot-clé ou Requête).');
  }

  const db = getDb();
  const now = new Date().toISOString();
  const defaultCc = String(params.defaultCountryCode || 'BJ').toUpperCase().slice(0, 4);

  const upsertStmt = db.prepare(`
    INSERT INTO seo_keywords_radar (
      id, keyword, country_code, language, channel_type, source,
      search_volume_score, difficulty_score, opportunity_score,
      current_rank, previous_rank, competitor_presence, recommended_action,
      status, linked_faq_id, monthly_search_volume, gsc_impressions_30d, gsc_clicks_30d,
      gsc_ctr, gsc_position, volume_source, last_checked_at, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, 'opportunity', NULL, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(keyword, country_code, channel_type) DO UPDATE SET
      search_volume_score = excluded.search_volume_score,
      difficulty_score = excluded.difficulty_score,
      opportunity_score = excluded.opportunity_score,
      current_rank = COALESCE(excluded.current_rank, seo_keywords_radar.current_rank),
      recommended_action = excluded.recommended_action,
      monthly_search_volume = excluded.monthly_search_volume,
      gsc_impressions_30d = CASE WHEN excluded.gsc_impressions_30d > 0 THEN excluded.gsc_impressions_30d ELSE seo_keywords_radar.gsc_impressions_30d END,
      gsc_clicks_30d = CASE WHEN excluded.gsc_clicks_30d > 0 THEN excluded.gsc_clicks_30d ELSE seo_keywords_radar.gsc_clicks_30d END,
      gsc_ctr = CASE WHEN excluded.gsc_ctr > 0 THEN excluded.gsc_ctr ELSE seo_keywords_radar.gsc_ctr END,
      gsc_position = COALESCE(excluded.gsc_position, seo_keywords_radar.gsc_position),
      volume_source = excluded.volume_source,
      last_checked_at = excluded.last_checked_at
  `);

  let importedCount = 0;
  for (let i = headerIdx + 1; i < lines.length; i += 1) {
    const cells = splitDelimitedLine(lines[i], delimiter);
    const keyword = String(cells[colKeyword] || '').trim().toLowerCase();
    if (keyword.length < 3) continue;

    const rawCountry = colCountry >= 0 ? String(cells[colCountry] || '').trim().toLowerCase() : '';
    const countryCode = COUNTRY_NAME_OR_CODE_TO_ISO2[rawCountry] || defaultCc;
    const channelType = params.defaultChannelType || inferChannelFromKeyword(keyword);
    const language = ['NG', 'GH', 'US', 'GB'].includes(countryCode) ? 'en' : 'fr';

    const impressions = colImpressions >= 0 ? Math.max(0, Math.round(parseNumberLoose(cells[colImpressions]))) : 0;
    const clicks = colClicks >= 0 ? Math.max(0, Math.round(parseNumberLoose(cells[colClicks]))) : 0;
    const monthlyVolRaw = colMonthlyVol >= 0 ? Math.max(0, Math.round(parseNumberLoose(cells[colMonthlyVol]))) : 0;
    const monthlyVolume = params.sourceType === 'google_ads' ? (monthlyVolRaw || impressions) : (impressions || monthlyVolRaw);
    const ctr = colCtr >= 0 ? Math.round(parseNumberLoose(cells[colCtr]) * 10) / 10 : impressions > 0 ? Math.round((clicks / impressions) * 1000) / 10 : 0;
    const position = colPosition >= 0 ? Math.round(parseNumberLoose(cells[colPosition]) * 10) / 10 : 0;

    let difficulty = 35;
    if (colDifficulty >= 0) {
      const diffRaw = String(cells[colDifficulty] || '').toLowerCase();
      if (diffRaw.includes('high') || diffRaw.includes('élev') || diffRaw.includes('fort')) difficulty = 72;
      else if (diffRaw.includes('medium') || diffRaw.includes('moy')) difficulty = 48;
      else if (diffRaw.includes('low') || diffRaw.includes('faible')) difficulty = 24;
      else {
        const numDiff = parseNumberLoose(diffRaw);
        if (numDiff > 0) difficulty = Math.min(95, Math.max(10, Math.round(numDiff)));
      }
    }

    const volForScore = Math.max(monthlyVolume, impressions, 1);
    const volumeScore = Math.min(99, Math.max(20, Math.round(Math.log10(volForScore + 1) * 26)));
    const opportunityScore = Math.min(99, Math.max(25, Math.round(volumeScore * 0.68 + (100 - difficulty) * 0.32)));
    const recLabel =
      params.sourceType === 'google_ads'
        ? `Google Ads réel : ${monthlyVolume.toLocaleString('fr-FR')} rech./mois · Diff. ${difficulty}/100`
        : `Search Console CSV : ${impressions} imp. · ${clicks} clics${position > 0 ? ` · Pos. ${position}` : ''}`;

    upsertStmt.run(
      randomUUID(),
      keyword.slice(0, 180),
      countryCode,
      language,
      channelType,
      params.sourceType === 'google_ads' ? 'google_ads_import' : 'gsc_csv_import',
      volumeScore,
      difficulty,
      opportunityScore,
      position > 0 ? Math.round(position) : null,
      recLabel,
      monthlyVolume,
      impressions,
      clicks,
      ctr,
      position > 0 ? position : null,
      params.sourceType,
      now,
      now
    );
    importedCount += 1;
  }

  if (importedCount === 0) {
    throw new Error('Aucune ligne valide trouvée dans le CSV importé.');
  }

  return { importedCount, sourceType: params.sourceType };
}
