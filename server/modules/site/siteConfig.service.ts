import nodemailer from 'nodemailer';
import { getDb } from '../../db/client.ts';
import { decryptSensitivePii, encryptSensitivePii } from '../security/piiCrypto.ts';
import { getTwilioRuntimeConfig } from '../security/disposablePhone.service.ts';

export interface PublicSiteConfig {
  siteName: string;
  siteTagline: string;
  siteDescription: string;
  siteLogoUrl: string;
  siteFaviconUrl: string;
  contactPhonePrimary: string;
  contactPhoneSecondary: string;
  contactWhatsapp: string;
  contactEmail: string;
  contactAddress: string;
  contactHours: string;
  seoTitle: string;
  seoDescription: string;
  seoKeywords: string;
  seoAuthor: string;
  seoRobotsMeta: string;
  seoCanonicalUrl: string;
  ogTitle: string;
  ogDescription: string;
  ogImageUrl: string;
  twitterCard: 'summary_large_image' | 'summary';
  twitterSite: string;
  schemaJsonLdEnabled: boolean;
  genuisSeoEnabled: boolean;
  genuisSeoFocusKeywords: string;
  googleAnalyticsId: string;
  googleTagManagerId: string;
  genuisAnalyticsEnabled: boolean;
  robotsTxt: string;
  defaultThemeMode: 'light' | 'dark' | 'auto';
  aboutHeroImageUrl: string;
  bankTransferAccountHolder: string;
  bankTransferBankName: string;
  bankTransferIban: string;
  bankTransferSwift: string;
}

export interface AdminSiteSettingsPayload extends PublicSiteConfig {
  smtpEnabled: boolean;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser: string;
  smtpPassConfigured: boolean;
  smtpFromName: string;
  smtpFromEmail: string;
  otpLength: number;
  otpExpiryMinutes: number;
  otpMaxAttempts: number;
  otpSendViaEmail: boolean;
  twilioEnabled: boolean;
  twilioAccountSid: string;
  twilioAuthTokenConfigured: boolean;
  twilioFromNumber: string;
}

export interface SmtpRuntimeConfig {
  enabled: boolean;
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  fromName: string;
  fromEmail: string;
}

export interface OtpRuntimeConfig {
  length: number;
  expiryMinutes: number;
  maxAttempts: number;
  sendViaEmail: boolean;
}

export const DEFAULT_ROBOTS_TXT = [
  'User-agent: *',
  'Allow: /',
  'Disallow: /api/',
  'Disallow: /ws/',
  'Sitemap: /sitemap.xml',
].join('\n');

export const DEFAULT_PUBLIC_SITE_CONFIG: PublicSiteConfig = {
  siteName: 'WhatsAds',
  siteTagline: 'Une plateforme du groupe Genuis Box',
  siteDescription:
    'Plateforme publicitaire internationale multi-devises : connectez marques, commerçants locaux, créateurs et agences sur WhatsApp, TikTok, Telegram, Facebook, Instagram et web avec résultats mesurés et paiements protégés.',
  siteLogoUrl: '/assets/aistudio/Ic_ne_verte_de_publicit__et_stories_032c8545.webp',
  siteFaviconUrl: '/assets/aistudio/Ic_ne_verte_de_publicit__et_stories_032c8545.webp',
  contactPhonePrimary: '+2290140355823',
  contactPhoneSecondary: '0196567436',
  contactWhatsapp: '+2290140355823',
  contactEmail: 'assistance@whatsads.com',
  contactAddress: 'Cotonou (BÉNIN)',
  contactHours: 'Lun – Sam · 08h00 – 20h00 (WAT)',
  seoTitle: 'WhatsAds — Publicité WhatsApp, Réseaux & Médias | Genuis Box',
  seoDescription:
    'Lancez vos campagnes sur WhatsApp, TikTok, YouTube et réseaux. Suivi anti-fraude en temps réel et paiements sécurisés multi-devises | Genuis Box.',
  seoKeywords:
    'WhatsAds, publicité WhatsApp, statut WhatsApp, monétisation audience, marketing Bénin, Cotonou, Afrique, agences publicitaires, Groupe Genuis Box',
  seoAuthor: 'Groupe Genuis Box',
  seoRobotsMeta: 'index, follow',
  seoCanonicalUrl: '',
  ogTitle: 'WhatsAds — Transformez chaque conversation en ventes vérifiées',
  ogDescription:
    'Connectez annonceurs, créateurs et agences sur WhatsApp, TikTok, Telegram, Facebook et Instagram avec suivi anti-fraude et Grand Livre comptable protégé.',
  ogImageUrl: '/assets/aistudio/Ic_ne_verte_de_publicit__et_stories_032c8545.webp',
  twitterCard: 'summary_large_image',
  twitterSite: '@whatsads',
  schemaJsonLdEnabled: true,
  genuisSeoEnabled: true,
  genuisSeoFocusKeywords: 'publicité whatsapp, monétiser statut whatsapp, régie publicitaire bénin',
  googleAnalyticsId: '',
  googleTagManagerId: '',
  genuisAnalyticsEnabled: true,
  robotsTxt: DEFAULT_ROBOTS_TXT,
  defaultThemeMode: 'light',
  aboutHeroImageUrl: '/src/assets/images/african_corporate_team_1795994884519.jpg',
  bankTransferAccountHolder: 'GROUPE GENUIS BOX SARL',
  bankTransferBankName: 'BOA / ECOBANK BÉNIN',
  bankTransferIban: 'BJ061 01001 001234567890 12',
  bankTransferSwift: 'ECOCBJBJ',
};

const PUBLIC_SETTING_KEY_MAP: Record<keyof PublicSiteConfig, string> = {
  siteName: 'site_name',
  siteTagline: 'site_tagline',
  siteDescription: 'site_description',
  siteLogoUrl: 'site_logo_url',
  siteFaviconUrl: 'site_favicon_url',
  contactPhonePrimary: 'site_contact_phone_primary',
  contactPhoneSecondary: 'site_contact_phone_secondary',
  contactWhatsapp: 'site_contact_whatsapp',
  contactEmail: 'site_contact_email',
  contactAddress: 'site_contact_address',
  contactHours: 'site_contact_hours',
  seoTitle: 'seo_title',
  seoDescription: 'seo_description',
  seoKeywords: 'seo_keywords',
  seoAuthor: 'seo_author',
  seoRobotsMeta: 'seo_robots_meta',
  seoCanonicalUrl: 'seo_canonical_url',
  ogTitle: 'seo_og_title',
  ogDescription: 'seo_og_description',
  ogImageUrl: 'seo_og_image_url',
  twitterCard: 'seo_twitter_card',
  twitterSite: 'seo_twitter_site',
  schemaJsonLdEnabled: 'seo_schema_jsonld_enabled',
  genuisSeoEnabled: 'genuis_seo_enabled',
  genuisSeoFocusKeywords: 'genuis_seo_focus_keywords',
  googleAnalyticsId: 'analytics_ga_id',
  googleTagManagerId: 'analytics_gtm_id',
  genuisAnalyticsEnabled: 'genuis_analytics_enabled',
  robotsTxt: 'site_robots_txt',
  defaultThemeMode: 'site_default_theme_mode',
  aboutHeroImageUrl: 'site_about_hero_image_url',
  bankTransferAccountHolder: 'bank_transfer_account_holder',
  bankTransferBankName: 'bank_transfer_bank_name',
  bankTransferIban: 'bank_transfer_iban',
  bankTransferSwift: 'bank_transfer_swift',
};

export const ADMIN_CUSTOMIZED_KEYS_SETTING = 'admin_customized_setting_keys';

export function getAdminCustomizedSettingKeys(): Set<string> {
  const db = getDb();
  const row = db
    .prepare('SELECT value FROM system_settings WHERE key = ?')
    .get(ADMIN_CUSTOMIZED_KEYS_SETTING) as { value: string } | undefined;
  if (!row?.value) return new Set<string>();
  try {
    const parsed = JSON.parse(row.value);
    if (Array.isArray(parsed)) {
      return new Set(parsed.map((k) => String(k || '').trim()).filter(Boolean));
    }
  } catch {
    // ignore malformed JSON
  }
  return new Set<string>();
}

export function isSettingAdminCustomized(dbKey: string): boolean {
  return getAdminCustomizedSettingKeys().has(dbKey);
}

export function markSettingsAdminCustomized(dbKeys: string[]): void {
  const cleanKeys = dbKeys.map((k) => String(k || '').trim()).filter(Boolean);
  if (cleanKeys.length === 0) return;
  const db = getDb();
  const existing = getAdminCustomizedSettingKeys();
  let changed = false;
  for (const k of cleanKeys) {
    if (!existing.has(k)) {
      existing.add(k);
      changed = true;
    }
  }
  if (!changed) return;
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(ADMIN_CUSTOMIZED_KEYS_SETTING, JSON.stringify(Array.from(existing).sort()), now);
}

function loadSystemSettingsMap(): Record<string, string> {
  const db = getDb();
  const rows = db.prepare('SELECT key, value FROM system_settings').all() as Array<{ key: string; value: string }>;
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  return map;
}

export function sanitizeGaId(raw: string): string {
  const clean = raw.trim().toUpperCase();
  if (!clean) return '';
  return /^G-[A-Z0-9]{4,20}$/.test(clean) ? clean : '';
}

export function sanitizeGtmId(raw: string): string {
  const clean = raw.trim().toUpperCase();
  if (!clean) return '';
  return /^GTM-[A-Z0-9]{4,20}$/.test(clean) ? clean : '';
}

function sanitizeSafeUrlOrPath(raw: string, fallback: string): string {
  const clean = raw.trim();
  if (!clean) return fallback;
  if (clean.startsWith('/')) return clean;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString();
    }
  } catch {
    // ignore invalid URL
  }
  return fallback;
}

function parseBool(val: string | undefined, fallback: boolean): boolean {
  if (val === undefined || val === '') return fallback;
  return val === 'true' || val === '1' || val === 'yes';
}

export function isLocalOrDevPreviewUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '0.0.0.0' ||
      /^ais-dev-[a-z0-9-]+\.run\.app$/i.test(host)
    );
  } catch {
    return true;
  }
}

function isValidHttpBaseUrl(raw?: string | null): string | null {
  const clean = String(raw || '').trim();
  if (!clean || clean === 'MY_APP_URL') return null;
  try {
    const parsed = new URL(clean);
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
      return `${parsed.protocol}//${parsed.host}`;
    }
  } catch {
    // ignore invalid URL
  }
  return null;
}

export function resolveRequestOrigin(req?: {
  headers?: Record<string, string | string[] | undefined>;
  protocol?: string;
  get?: (name: string) => string | undefined;
} | null): string | null {
  if (!req) return null;
  const fwdHostRaw = req.headers?.['x-forwarded-host'];
  const fwdHost = Array.isArray(fwdHostRaw) ? fwdHostRaw[0] : fwdHostRaw;
  const host =
    (fwdHost ? String(fwdHost).split(',')[0].trim() : '') ||
    (typeof req.get === 'function' ? req.get('host') : '') ||
    '';
  if (!host) return null;

  const fwdProtoRaw = req.headers?.['x-forwarded-proto'];
  const fwdProto = Array.isArray(fwdProtoRaw) ? fwdProtoRaw[0] : fwdProtoRaw;
  const proto = (fwdProto ? String(fwdProto).split(',')[0].trim() : '') || req.protocol || 'https';
  const safeProto = proto === 'http' || proto === 'https' ? proto : 'https';
  return isValidHttpBaseUrl(`${safeProto}://${host}`);
}

export function resolvePublicBaseUrl(req?: {
  headers?: Record<string, string | string[] | undefined>;
  protocol?: string;
  get?: (name: string) => string | undefined;
} | null): string {
  let canonical: string | null = null;
  try {
    const cfg = getPublicSiteConfig();
    canonical = isValidHttpBaseUrl(cfg.seoCanonicalUrl);
  } catch {
    canonical = null;
  }

  const reqOrigin = resolveRequestOrigin(req);
  const envOrigin = isValidHttpBaseUrl(process.env.APP_URL);

  if (canonical && !isLocalOrDevPreviewUrl(canonical)) return canonical;
  if (reqOrigin && !isLocalOrDevPreviewUrl(reqOrigin)) return reqOrigin;
  if (envOrigin && !isLocalOrDevPreviewUrl(envOrigin)) return envOrigin;

  if (canonical) return canonical;
  if (reqOrigin) return reqOrigin;
  if (envOrigin) return envOrigin;
  return `http://localhost:${process.env.PORT || 3000}`;
}

export function normalizeTrackingOrAppUrl(rawUrl: string, targetBaseUrl: string): string {
  const cleanTarget = targetBaseUrl.replace(/\/+$/, '');
  try {
    const parsed = new URL(rawUrl);
    const isAppRoute = /^\/(t|i|c)\//.test(parsed.pathname);
    if (isLocalOrDevPreviewUrl(rawUrl) || (isAppRoute && !isLocalOrDevPreviewUrl(cleanTarget))) {
      return `${cleanTarget}${parsed.pathname}${parsed.search}${parsed.hash}`;
    }
    return rawUrl;
  } catch {
    return rawUrl;
  }
}

export function rewriteAssistedSharePayloadBaseUrl(
  payload: Record<string, unknown> | null,
  targetBaseUrl: string
): { payload: Record<string, unknown> | null; shortUrlChanged: boolean } {
  if (!payload || typeof payload !== 'object') {
    return { payload, shortUrlChanged: false };
  }

  const oldShortUrl = typeof payload.trackingShortUrl === 'string' ? payload.trackingShortUrl : '';
  const newShortUrl = oldShortUrl ? normalizeTrackingOrAppUrl(oldShortUrl, targetBaseUrl) : '';
  const shortUrlChanged = Boolean(oldShortUrl && newShortUrl && oldShortUrl !== newShortUrl);

  const oldPixelUrl = typeof payload.impressionPixelUrl === 'string' ? payload.impressionPixelUrl : '';
  const newPixelUrl = oldPixelUrl ? normalizeTrackingOrAppUrl(oldPixelUrl, targetBaseUrl) : '';

  let nextShareText = typeof payload.shareText === 'string' ? payload.shareText : undefined;
  if (nextShareText && shortUrlChanged) {
    nextShareText = nextShareText.split(oldShortUrl).join(newShortUrl);
  }

  let nextPixelHtml = typeof payload.impressionPixelHtml === 'string' ? payload.impressionPixelHtml : undefined;
  if (nextPixelHtml && oldPixelUrl && newPixelUrl && oldPixelUrl !== newPixelUrl) {
    nextPixelHtml = nextPixelHtml.split(oldPixelUrl).join(newPixelUrl);
  }

  const nextWhatsappUrl =
    nextShareText && typeof payload.whatsappNativeShareUrl === 'string'
      ? `https://wa.me/?text=${encodeURIComponent(nextShareText)}`
      : payload.whatsappNativeShareUrl;

  return {
    payload: {
      ...payload,
      ...(newShortUrl ? { trackingShortUrl: newShortUrl } : {}),
      ...(newPixelUrl ? { impressionPixelUrl: newPixelUrl } : {}),
      ...(nextPixelHtml !== undefined ? { impressionPixelHtml: nextPixelHtml } : {}),
      ...(nextShareText !== undefined ? { shareText: nextShareText } : {}),
      ...(nextWhatsappUrl !== undefined ? { whatsappNativeShareUrl: nextWhatsappUrl } : {}),
    },
    shortUrlChanged,
  };
}

export function getPublicSiteConfig(): PublicSiteConfig {
  const map = loadSystemSettingsMap();
  const d = DEFAULT_PUBLIC_SITE_CONFIG;
  return {
    siteName: (map[PUBLIC_SETTING_KEY_MAP.siteName] || d.siteName).trim(),
    siteTagline: (map[PUBLIC_SETTING_KEY_MAP.siteTagline] || d.siteTagline).trim(),
    siteDescription: (map[PUBLIC_SETTING_KEY_MAP.siteDescription] || d.siteDescription).trim(),
    siteLogoUrl: sanitizeSafeUrlOrPath(map[PUBLIC_SETTING_KEY_MAP.siteLogoUrl] || '', d.siteLogoUrl),
    siteFaviconUrl: sanitizeSafeUrlOrPath(map[PUBLIC_SETTING_KEY_MAP.siteFaviconUrl] || '', d.siteFaviconUrl),
    contactPhonePrimary: (map[PUBLIC_SETTING_KEY_MAP.contactPhonePrimary] || d.contactPhonePrimary).trim(),
    contactPhoneSecondary: (map[PUBLIC_SETTING_KEY_MAP.contactPhoneSecondary] ?? d.contactPhoneSecondary).trim(),
    contactWhatsapp: (map[PUBLIC_SETTING_KEY_MAP.contactWhatsapp] || d.contactWhatsapp).trim(),
    contactEmail: (map[PUBLIC_SETTING_KEY_MAP.contactEmail] || d.contactEmail).trim(),
    contactAddress: (map[PUBLIC_SETTING_KEY_MAP.contactAddress] || d.contactAddress).trim(),
    contactHours: (map[PUBLIC_SETTING_KEY_MAP.contactHours] || d.contactHours).trim(),
    seoTitle: (map[PUBLIC_SETTING_KEY_MAP.seoTitle] || d.seoTitle).trim(),
    seoDescription: (map[PUBLIC_SETTING_KEY_MAP.seoDescription] || d.seoDescription).trim(),
    seoKeywords: (map[PUBLIC_SETTING_KEY_MAP.seoKeywords] ?? d.seoKeywords).trim(),
    seoAuthor: (map[PUBLIC_SETTING_KEY_MAP.seoAuthor] || d.seoAuthor).trim(),
    seoRobotsMeta: (map[PUBLIC_SETTING_KEY_MAP.seoRobotsMeta] || d.seoRobotsMeta).trim(),
    seoCanonicalUrl: (map[PUBLIC_SETTING_KEY_MAP.seoCanonicalUrl] || d.seoCanonicalUrl).trim(),
    ogTitle: (map[PUBLIC_SETTING_KEY_MAP.ogTitle] || d.ogTitle).trim(),
    ogDescription: (map[PUBLIC_SETTING_KEY_MAP.ogDescription] || d.ogDescription).trim(),
    ogImageUrl: sanitizeSafeUrlOrPath(map[PUBLIC_SETTING_KEY_MAP.ogImageUrl] || '', d.ogImageUrl),
    twitterCard: map[PUBLIC_SETTING_KEY_MAP.twitterCard] === 'summary' ? 'summary' : 'summary_large_image',
    twitterSite: (map[PUBLIC_SETTING_KEY_MAP.twitterSite] ?? d.twitterSite).trim(),
    schemaJsonLdEnabled: parseBool(map[PUBLIC_SETTING_KEY_MAP.schemaJsonLdEnabled], d.schemaJsonLdEnabled),
    genuisSeoEnabled: parseBool(map[PUBLIC_SETTING_KEY_MAP.genuisSeoEnabled], d.genuisSeoEnabled),
    genuisSeoFocusKeywords: (map[PUBLIC_SETTING_KEY_MAP.genuisSeoFocusKeywords] ?? d.genuisSeoFocusKeywords).trim(),
    googleAnalyticsId: sanitizeGaId(map[PUBLIC_SETTING_KEY_MAP.googleAnalyticsId] || ''),
    googleTagManagerId: sanitizeGtmId(map[PUBLIC_SETTING_KEY_MAP.googleTagManagerId] || ''),
    genuisAnalyticsEnabled: parseBool(map[PUBLIC_SETTING_KEY_MAP.genuisAnalyticsEnabled], d.genuisAnalyticsEnabled),
    robotsTxt: (map[PUBLIC_SETTING_KEY_MAP.robotsTxt] || d.robotsTxt).trim(),
    defaultThemeMode: (map[PUBLIC_SETTING_KEY_MAP.defaultThemeMode] === 'dark' || map[PUBLIC_SETTING_KEY_MAP.defaultThemeMode] === 'auto')
      ? (map[PUBLIC_SETTING_KEY_MAP.defaultThemeMode] as 'dark' | 'auto')
      : 'light',
    aboutHeroImageUrl: sanitizeSafeUrlOrPath(map[PUBLIC_SETTING_KEY_MAP.aboutHeroImageUrl] || '', d.aboutHeroImageUrl),
    bankTransferAccountHolder: (map[PUBLIC_SETTING_KEY_MAP.bankTransferAccountHolder] || d.bankTransferAccountHolder).trim(),
    bankTransferBankName: (map[PUBLIC_SETTING_KEY_MAP.bankTransferBankName] || d.bankTransferBankName).trim(),
    bankTransferIban: (map[PUBLIC_SETTING_KEY_MAP.bankTransferIban] || d.bankTransferIban).trim(),
    bankTransferSwift: (map[PUBLIC_SETTING_KEY_MAP.bankTransferSwift] || d.bankTransferSwift).trim(),
  };
}

export function getOtpConfig(): OtpRuntimeConfig {
  const map = loadSystemSettingsMap();
  const rawLen = Number(map.otp_length || 6);
  const length = rawLen === 4 || rawLen === 8 ? rawLen : 6;
  const expiryMinutes = Math.max(1, Math.min(60, Math.round(Number(map.otp_expiry_minutes || 5))));
  const maxAttempts = Math.max(2, Math.min(15, Math.round(Number(map.otp_max_attempts || 5))));
  const sendViaEmail = parseBool(map.otp_send_via_email, true);
  return { length, expiryMinutes, maxAttempts, sendViaEmail };
}

export function getSmtpRuntimeConfig(): SmtpRuntimeConfig {
  const map = loadSystemSettingsMap();
  const publicCfg = getPublicSiteConfig();
  return {
    enabled: parseBool(map.smtp_enabled, false),
    host: (map.smtp_host || '').trim(),
    port: Math.max(1, Math.min(65535, Math.round(Number(map.smtp_port || 587)))),
    secure: parseBool(map.smtp_secure, false),
    user: (map.smtp_user || '').trim(),
    pass: decryptSensitivePii(map.smtp_pass),
    fromName: (map.smtp_from_name || publicCfg.siteName || 'WhatsAds Support').trim(),
    fromEmail: (map.smtp_from_email || publicCfg.contactEmail || 'assistance@whatsads.com').trim(),
  };
}

export function getAdminSiteSettings(): AdminSiteSettingsPayload {
  const publicCfg = getPublicSiteConfig();
  const smtp = getSmtpRuntimeConfig();
  const otp = getOtpConfig();
  const twilio = getTwilioRuntimeConfig();
  return {
    ...publicCfg,
    smtpEnabled: smtp.enabled,
    smtpHost: smtp.host,
    smtpPort: smtp.port,
    smtpSecure: smtp.secure,
    smtpUser: smtp.user,
    smtpPassConfigured: Boolean(smtp.pass && smtp.pass.length > 0),
    smtpFromName: smtp.fromName,
    smtpFromEmail: smtp.fromEmail,
    otpLength: otp.length,
    otpExpiryMinutes: otp.expiryMinutes,
    otpMaxAttempts: otp.maxAttempts,
    otpSendViaEmail: otp.sendViaEmail,
    twilioEnabled: twilio.enabled,
    twilioAccountSid: twilio.accountSid,
    twilioAuthTokenConfigured: twilio.authTokenConfigured,
    twilioFromNumber: twilio.fromNumber,
  };
}

export function saveAdminSiteSettings(
  payload: Record<string, unknown>,
  options?: { markAdminCustomized?: boolean }
): AdminSiteSettingsPayload {
  const db = getDb();
  const now = new Date().toISOString();
  const shouldLock = options?.markAdminCustomized !== false;
  const modifiedKeys: string[] = [];
  const stmt = db.prepare(`
    INSERT INTO system_settings (key, value, updated_at)
    VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `);

  const setKey = (key: string, val: string) => {
    stmt.run(key, val, now);
    if (shouldLock) {
      modifiedKeys.push(key);
    }
  };

  for (const [prop, dbKey] of Object.entries(PUBLIC_SETTING_KEY_MAP)) {
    if (payload[prop] === undefined) continue;
    const raw = payload[prop];
    if (prop === 'googleAnalyticsId') {
      setKey(dbKey, sanitizeGaId(String(raw ?? '')));
    } else if (prop === 'googleTagManagerId') {
      setKey(dbKey, sanitizeGtmId(String(raw ?? '')));
    } else if (prop === 'siteLogoUrl' || prop === 'siteFaviconUrl' || prop === 'ogImageUrl' || prop === 'aboutHeroImageUrl') {
      const defVal = DEFAULT_PUBLIC_SITE_CONFIG[prop];
      setKey(dbKey, sanitizeSafeUrlOrPath(String(raw ?? ''), defVal));
    } else if (typeof raw === 'boolean') {
      setKey(dbKey, raw ? 'true' : 'false');
    } else {
      setKey(dbKey, String(raw ?? '').trim().slice(0, 8000));
    }
  }

  if (payload.smtpEnabled !== undefined) setKey('smtp_enabled', Boolean(payload.smtpEnabled) ? 'true' : 'false');
  if (payload.smtpHost !== undefined) setKey('smtp_host', String(payload.smtpHost ?? '').trim().slice(0, 255));
  if (payload.smtpPort !== undefined) {
    const port = Math.max(1, Math.min(65535, Math.round(Number(payload.smtpPort) || 587)));
    setKey('smtp_port', String(port));
  }
  if (payload.smtpSecure !== undefined) setKey('smtp_secure', Boolean(payload.smtpSecure) ? 'true' : 'false');
  if (payload.smtpUser !== undefined) setKey('smtp_user', String(payload.smtpUser ?? '').trim().slice(0, 255));

  // Password is write-only: only overwrite if non-empty and not a mask, encrypted at rest
  if (typeof payload.smtpPass === 'string') {
    const candidate = payload.smtpPass.trim();
    if (candidate.length > 0 && !/^[•*]+$/.test(candidate)) {
      setKey('smtp_pass', encryptSensitivePii(candidate));
    }
  }
  if (payload.clearSmtpPass === true) {
    setKey('smtp_pass', '');
  }

  if (payload.smtpFromName !== undefined) setKey('smtp_from_name', String(payload.smtpFromName ?? '').trim().slice(0, 120));
  if (payload.smtpFromEmail !== undefined) setKey('smtp_from_email', String(payload.smtpFromEmail ?? '').trim().slice(0, 180));

  if (payload.otpLength !== undefined) {
    const n = Number(payload.otpLength);
    setKey('otp_length', String(n === 4 || n === 8 ? n : 6));
  }
  if (payload.otpExpiryMinutes !== undefined) {
    const m = Math.max(2, Math.min(60, Math.round(Number(payload.otpExpiryMinutes) || 5)));
    setKey('otp_expiry_minutes', String(m));
  }
  if (payload.otpMaxAttempts !== undefined) {
    const a = Math.max(2, Math.min(15, Math.round(Number(payload.otpMaxAttempts) || 5)));
    setKey('otp_max_attempts', String(a));
  }
  if (payload.otpSendViaEmail !== undefined) {
    setKey('otp_send_via_email', Boolean(payload.otpSendViaEmail) ? 'true' : 'false');
  }

  if (payload.twilioEnabled !== undefined) {
    setKey('twilio_enabled', Boolean(payload.twilioEnabled) ? 'true' : 'false');
  }
  if (payload.twilioAccountSid !== undefined) {
    setKey('twilio_account_sid', String(payload.twilioAccountSid ?? '').trim().slice(0, 120));
  }
  if (typeof payload.twilioAuthToken === 'string') {
    const candidate = payload.twilioAuthToken.trim();
    if (candidate.length > 0 && !/^[•*]+$/.test(candidate)) {
      setKey('twilio_auth_token', encryptSensitivePii(candidate));
    }
  }
  if (payload.clearTwilioAuthToken === true) {
    setKey('twilio_auth_token', '');
  }
  if (payload.twilioFromNumber !== undefined) {
    setKey('twilio_from_number', String(payload.twilioFromNumber ?? '').trim().slice(0, 40));
  }

  if (shouldLock && modifiedKeys.length > 0) {
    markSettingsAdminCustomized(modifiedKeys);
  }

  return getAdminSiteSettings();
}

export async function sendSmtpEmail(opts: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  forceEvenIfDisabled?: boolean;
}): Promise<{ sent: boolean; skipped?: boolean; reason?: string; messageId?: string }> {
  const smtp = getSmtpRuntimeConfig();
  if (!smtp.enabled && !opts.forceEvenIfDisabled) {
    return { sent: false, skipped: true, reason: 'SMTP désactivé dans les réglages site.' };
  }
  if (!smtp.host || !smtp.fromEmail) {
    return { sent: false, skipped: true, reason: 'Hôte SMTP ou email expéditeur non configuré.' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.secure,
      auth: smtp.user ? { user: smtp.user, pass: smtp.pass } : undefined,
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 12000,
    });

    const info = await transporter.sendMail({
      from: `"${smtp.fromName.replace(/"/g, '')}" <${smtp.fromEmail}>`,
      to: opts.to,
      subject: opts.subject,
      text: opts.text,
      html: opts.html,
    });

    return { sent: true, messageId: info.messageId };
  } catch (err: unknown) {
    const raw = err instanceof Error ? err.message : '';
    const msg = /[àâäéèêëîïôöùûüç’]/i.test(raw)
      ? raw
      : 'Échec de connexion ou d’authentification avec le serveur e-mail (SMTP).';
    return {
      sent: false,
      reason: msg,
    };
  }
}

export function renderRobotsTxt(baseUrl: string): string {
  const cfg = getPublicSiteConfig();
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const lines = (cfg.robotsTxt || DEFAULT_ROBOTS_TXT).split(/\r?\n/).map((line) => {
    if (line.toLowerCase().startsWith('sitemap:')) {
      const target = line.slice('sitemap:'.length).trim();
      if (target.startsWith('/')) {
        return `Sitemap: ${cleanBase}${target}`;
      }
    }
    return line;
  });
  return `${lines.join('\n')}\n`;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function renderSitemapXml(baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    { loc: `${cleanBase}/`, changefreq: 'daily', priority: '1.0' },
    { loc: `${cleanBase}/?page=about`, changefreq: 'weekly', priority: '0.85' },
    { loc: `${cleanBase}/?page=contact`, changefreq: 'weekly', priority: '0.8' },
    { loc: `${cleanBase}/?page=privacy`, changefreq: 'monthly', priority: '0.5' },
    { loc: `${cleanBase}/?page=terms`, changefreq: 'monthly', priority: '0.5' },
  ];

  const priorityCountries = ['bj', 'ci', 'sn', 'tg', 'bf', 'ml', 'cm', 'fr', 'ma', 'cd', 'ga', 'ng', 'gh', 'ca', 'be'];
  const channels = ['whatsapp-status', 'tiktok', 'youtube', 'telegram', 'instagram', 'facebook', 'web'];
  for (const cc of priorityCountries) {
    for (const ch of channels) {
      urls.push({
        loc: `${cleanBase}/pub/${cc}/${ch}`,
        changefreq: 'weekly',
        priority: cc === 'bj' || cc === 'ci' || cc === 'sn' || cc === 'fr' ? '0.85' : '0.75',
      });
    }
  }

  try {
    const db = getDb();
    const creatorRows = db
      .prepare(
        `SELECT public_slug
         FROM publisher_profiles
         WHERE public_slug IS NOT NULL AND LENGTH(public_slug) > 0
           AND COALESCE(public_showcase_enabled, 1) = 1
         ORDER BY trust_score DESC
         LIMIT 200`
      )
      .all() as Array<{ public_slug: string }>;
    for (const c of creatorRows) {
      urls.push({
        loc: `${cleanBase}/createur/${encodeURIComponent(c.public_slug)}`,
        changefreq: 'weekly',
        priority: '0.7',
      });
    }
  } catch {
    // non-blocking if DB not migrated yet
  }

  const entries = urls
    .map(
      (u) =>
        `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <lastmod>${today}</lastmod>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries}\n</urlset>\n`;
}
