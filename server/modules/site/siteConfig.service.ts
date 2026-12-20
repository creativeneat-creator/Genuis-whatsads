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
  contactPrivacyEmail: string;
  contactLegalEmail: string;
  companyLegalName: string;
  supportSlaResponseTime: string;
  directLineResponseTime: string;
  withdrawalSlaLabel: string;
  withdrawalFeeGracePct: string;
  developerCreditName: string;
  copyrightText: string;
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
  contactPrivacyEmail: 'privacy@whatsads.com',
  contactLegalEmail: 'legal@whatsads.com',
  companyLegalName: 'GROUPE GENUIS BOX SARL',
  supportSlaResponseTime: '< 2h ouvrées',
  directLineResponseTime: 'Instantané',
  withdrawalSlaLabel: '24h',
  withdrawalFeeGracePct: '0 %',
  developerCreditName: 'Genuis Box',
  copyrightText: 'Copyright {year} {siteName} / {companyLegalName}.',
  contactAddress: 'Cotonou (BÉNIN)',
  contactHours: 'Lun – Sam · 08h00 – 20h00 (WAT)',
  seoTitle: 'WhatsAds — Publicité WhatsApp, Réseaux & Sites Web',
  seoDescription:
    'Lancez vos campagnes sur WhatsApp, TikTok, YouTube et Sites Web avec Brand Safety, App SDK, Smart Links et séquestre #ESC | Genuis Box.',
  seoKeywords:
    'WhatsAds, publicité WhatsApp, statut WhatsApp, régie pub site web, Brand Safety, App Growth SDK, Smart Link QR, YouTube Power-Boost, monétisation site web, Genuis Box, Bénin, Afrique',
  seoAuthor: 'Groupe Genuis Box',
  seoRobotsMeta: 'index, follow',
  seoCanonicalUrl: '',
  ogTitle: 'WhatsAds — Publicité WhatsApp, Réseaux & Sites Web',
  ogDescription:
    'Connectez annonceurs, éditeurs web, créateurs et agences : Statuts WhatsApp, TikTok, YouTube, Sites Web Brand Safety, App SDK et Smart Links QR sous séquestre #ESC.',
  ogImageUrl: '/assets/aistudio/Ic_ne_verte_de_publicit__et_stories_032c8545.webp',
  twitterCard: 'summary_large_image',
  twitterSite: '@whatsads',
  schemaJsonLdEnabled: true,
  genuisSeoEnabled: true,
  genuisSeoFocusKeywords:
    'publicité whatsapp, monétiser site web afrique, monétiser statut whatsapp, régie publicitaire bénin, smart link qr',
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
  contactPrivacyEmail: 'site_contact_privacy_email',
  contactLegalEmail: 'site_contact_legal_email',
  companyLegalName: 'site_company_legal_name',
  supportSlaResponseTime: 'site_support_sla_response_time',
  directLineResponseTime: 'site_direct_line_response_time',
  withdrawalSlaLabel: 'site_withdrawal_sla_label',
  withdrawalFeeGracePct: 'site_withdrawal_fee_grace_pct',
  developerCreditName: 'site_developer_credit_name',
  copyrightText: 'site_copyright_text',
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
  invalidateSiteSettingsRamCache();
}

let cachedSystemSettingsMap: Record<string, string> | null = null;

export function invalidateSiteSettingsRamCache(): void {
  cachedSystemSettingsMap = null;
}

function loadSystemSettingsMap(): Record<string, string> {
  if (cachedSystemSettingsMap) {
    return cachedSystemSettingsMap;
  }
  const db = getDb();
  const rows = db.prepare('SELECT key, value FROM system_settings').all() as Array<{ key: string; value: string }>;
  const map: Record<string, string> = {};
  for (const r of rows) {
    map[r.key] = r.value;
  }
  if (map.seo_v2_web_ads_refresh !== 'true') {
    try {
      const customized = getAdminCustomizedSettingKeys();
      const now = new Date().toISOString();
      const upsert = db.prepare(`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `);
      const refreshPairs: Array<[string, string]> = [
        ['site_description', DEFAULT_PUBLIC_SITE_CONFIG.siteDescription],
        ['seo_title', DEFAULT_PUBLIC_SITE_CONFIG.seoTitle],
        ['seo_description', DEFAULT_PUBLIC_SITE_CONFIG.seoDescription],
        ['seo_keywords', DEFAULT_PUBLIC_SITE_CONFIG.seoKeywords],
        ['seo_og_title', DEFAULT_PUBLIC_SITE_CONFIG.ogTitle],
        ['seo_og_description', DEFAULT_PUBLIC_SITE_CONFIG.ogDescription],
        ['genuis_seo_focus_keywords', DEFAULT_PUBLIC_SITE_CONFIG.genuisSeoFocusKeywords],
      ];
      for (const [k, v] of refreshPairs) {
        if (!customized.has(k) && map[k] !== undefined) {
          upsert.run(k, v, now);
          map[k] = v;
        }
      }
      upsert.run('seo_v2_web_ads_refresh', 'true', now);
      map.seo_v2_web_ads_refresh = 'true';
    } catch {
      // ignore if read-only
    }
  }
  cachedSystemSettingsMap = map;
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
  const resolvedContactEmail = (map[PUBLIC_SETTING_KEY_MAP.contactEmail] ?? d.contactEmail).trim() || d.contactEmail;
  const isCustomMainEmail = resolvedContactEmail.toLowerCase() !== d.contactEmail.toLowerCase();
  const rawPrivacyEmail = (map[PUBLIC_SETTING_KEY_MAP.contactPrivacyEmail] ?? '').trim();
  const rawLegalEmail = (map[PUBLIC_SETTING_KEY_MAP.contactLegalEmail] ?? '').trim();
  const resolvedPrivacyEmail =
    !rawPrivacyEmail || (isCustomMainEmail && rawPrivacyEmail.toLowerCase() === d.contactPrivacyEmail.toLowerCase())
      ? (isCustomMainEmail ? resolvedContactEmail : d.contactPrivacyEmail)
      : rawPrivacyEmail;
  const resolvedLegalEmail =
    !rawLegalEmail || (isCustomMainEmail && rawLegalEmail.toLowerCase() === d.contactLegalEmail.toLowerCase())
      ? (isCustomMainEmail ? resolvedContactEmail : d.contactLegalEmail)
      : rawLegalEmail;
  return {
    siteName: (map[PUBLIC_SETTING_KEY_MAP.siteName] || d.siteName).trim(),
    siteTagline: (map[PUBLIC_SETTING_KEY_MAP.siteTagline] || d.siteTagline).trim(),
    siteDescription: (map[PUBLIC_SETTING_KEY_MAP.siteDescription] || d.siteDescription).trim(),
    siteLogoUrl: sanitizeSafeUrlOrPath(map[PUBLIC_SETTING_KEY_MAP.siteLogoUrl] || '', d.siteLogoUrl),
    siteFaviconUrl: sanitizeSafeUrlOrPath(map[PUBLIC_SETTING_KEY_MAP.siteFaviconUrl] || '', d.siteFaviconUrl),
    contactPhonePrimary: (map[PUBLIC_SETTING_KEY_MAP.contactPhonePrimary] || d.contactPhonePrimary).trim(),
    contactPhoneSecondary: (map[PUBLIC_SETTING_KEY_MAP.contactPhoneSecondary] ?? d.contactPhoneSecondary).trim(),
    contactWhatsapp: (map[PUBLIC_SETTING_KEY_MAP.contactWhatsapp] ?? d.contactWhatsapp).trim(),
    contactEmail: resolvedContactEmail,
    contactPrivacyEmail: resolvedPrivacyEmail,
    contactLegalEmail: resolvedLegalEmail,
    companyLegalName: (map[PUBLIC_SETTING_KEY_MAP.companyLegalName] || d.companyLegalName).trim(),
    supportSlaResponseTime: (map[PUBLIC_SETTING_KEY_MAP.supportSlaResponseTime] || d.supportSlaResponseTime).trim(),
    directLineResponseTime: (map[PUBLIC_SETTING_KEY_MAP.directLineResponseTime] || d.directLineResponseTime).trim(),
    withdrawalSlaLabel: (map[PUBLIC_SETTING_KEY_MAP.withdrawalSlaLabel] || d.withdrawalSlaLabel).trim(),
    withdrawalFeeGracePct: (map[PUBLIC_SETTING_KEY_MAP.withdrawalFeeGracePct] || d.withdrawalFeeGracePct).trim(),
    developerCreditName: (map[PUBLIC_SETTING_KEY_MAP.developerCreditName] || d.developerCreditName).trim(),
    copyrightText: (map[PUBLIC_SETTING_KEY_MAP.copyrightText] || d.copyrightText).trim(),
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
  const existingMap = loadSystemSettingsMap();
  const prevContactEmail = (existingMap[PUBLIC_SETTING_KEY_MAP.contactEmail] ?? DEFAULT_PUBLIC_SITE_CONFIG.contactEmail).trim();
  const incomingContactEmail =
    payload.contactEmail !== undefined ? String(payload.contactEmail ?? '').trim().slice(0, 180) : prevContactEmail;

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
    } else if (prop === 'contactPrivacyEmail') {
      let cleanVal = String(raw ?? '').trim().slice(0, 180);
      const isMainCustomized =
        Boolean(incomingContactEmail) &&
        incomingContactEmail.toLowerCase() !== DEFAULT_PUBLIC_SITE_CONFIG.contactEmail.toLowerCase();
      if (
        isMainCustomized &&
        (!cleanVal ||
          cleanVal.toLowerCase() === DEFAULT_PUBLIC_SITE_CONFIG.contactPrivacyEmail.toLowerCase() ||
          (prevContactEmail && cleanVal.toLowerCase() === prevContactEmail.toLowerCase()))
      ) {
        cleanVal = incomingContactEmail;
      }
      setKey(dbKey, cleanVal);
    } else if (prop === 'contactLegalEmail') {
      let cleanVal = String(raw ?? '').trim().slice(0, 180);
      const isMainCustomized =
        Boolean(incomingContactEmail) &&
        incomingContactEmail.toLowerCase() !== DEFAULT_PUBLIC_SITE_CONFIG.contactEmail.toLowerCase();
      if (
        isMainCustomized &&
        (!cleanVal ||
          cleanVal.toLowerCase() === DEFAULT_PUBLIC_SITE_CONFIG.contactLegalEmail.toLowerCase() ||
          (prevContactEmail && cleanVal.toLowerCase() === prevContactEmail.toLowerCase()))
      ) {
        cleanVal = incomingContactEmail;
      }
      setKey(dbKey, cleanVal);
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
  invalidateSiteSettingsRamCache();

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
    const bizRows = db
      .prepare(
        `SELECT slug, updated_at
         FROM businesses
         WHERE status = 'published' AND slug IS NOT NULL AND LENGTH(slug) > 0
         ORDER BY updated_at DESC
         LIMIT 500`
      )
      .all() as Array<{ slug: string }>;
    for (const b of bizRows) {
      urls.push({
        loc: `${cleanBase}/vitrine/${encodeURIComponent(b.slug)}`,
        changefreq: 'weekly',
        priority: '0.8',
      });
    }
    // Ghost SEO: index /explorer/:country/:city[/category] only when >= 3 published businesses exist (anti-empty-city)
    const slugifyGeo = (raw: string) =>
      String(raw || '')
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 60);
    const clusterRows = db
      .prepare(
        `SELECT UPPER(country_code) as country_code, city, category
         FROM businesses
         WHERE status = 'published' AND city IS NOT NULL AND LENGTH(TRIM(city)) > 0`
      )
      .all() as Array<{ country_code: string; city: string; category: string }>;
    const cityCounts = new Map<string, number>();
    const cityCatCounts = new Map<string, number>();
    for (const row of clusterRows) {
      const cc = String(row.country_code || '').toLowerCase();
      const cSlug = slugifyGeo(row.city);
      if (!cc || !cSlug) continue;
      const ck = `${cc}/${cSlug}`;
      cityCounts.set(ck, (cityCounts.get(ck) || 0) + 1);
      const catSlug = slugifyGeo(row.category);
      if (catSlug) {
        const cck = `${ck}/${catSlug}`;
        cityCatCounts.set(cck, (cityCatCounts.get(cck) || 0) + 1);
      }
    }
    for (const [key, count] of cityCounts.entries()) {
      if (count >= 3) {
        urls.push({ loc: `${cleanBase}/explorer/${key}`, changefreq: 'daily', priority: '0.82' });
      }
    }
    for (const [key, count] of cityCatCounts.entries()) {
      if (count >= 3) {
        urls.push({ loc: `${cleanBase}/explorer/${key}`, changefreq: 'daily', priority: '0.78' });
      }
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

// ============================================================
// DYNAMIC LEGAL & ABOUT CONTENT STORE
// ============================================================

export interface PrivacyArticle {
  id: string;
  num: string;
  title: string;
  summary: string;
  bullets: string[];
  highlight?: boolean;
}

export interface LegalRuleItem {
  title: string;
  body: string;
}

export interface TenClauseItem {
  num: string;
  title: string;
  body: string;
}

export interface AboutPlatformItem {
  id: string;
  index: string;
  name: string;
  shortLabel: string;
  role: string;
  audience: string;
  synergyStep: string;
  description: string;
  capabilities: string[];
  highlight?: boolean;
}

export interface ArchitecturePillarItem {
  index: string;
  title: string;
  text: string;
}

export interface SupportedChannelItem {
  name: string;
  models: string;
  detail: string;
}

export interface PrivacyStepItem {
  id: string;
  indexLabel: string;
  title: string;
  text: string;
}

export interface UniversalRuleItem {
  id: string;
  title: string;
  text: string;
}

export interface AntiMonopolyItem {
  id: string;
  title: string;
  body: string;
}

export interface AntiMonopolyContent {
  badge: string;
  title: string;
  subtitle: string;
  summaryTag: string;
  items: AntiMonopolyItem[];
  exampleTitle: string;
  exampleBody: string;
}

export interface DynamicPageCopies {
  contactHeroTitle: string;
  contactHeroSubtitle: string;
  contactPhonesSubtitle: string;
  contactHoursSubtitle: string;
  contactFormSubtitle: string;
  aboutHeroBadge: string;
  aboutHeroTitle: string;
  aboutHeroLead1: string;
  aboutHeroLead2: string;
  aboutSlaTitle: string;
  aboutSlaBody: string;
  privacyHeroTitle: string;
  privacyHeroSubtitle: string;
  privacyBadges: string[];
  termsHeroBadge: string;
  termsHeroVersionTag: string;
  termsHeroTitle: string;
  termsHeroSubtitle: string;
}

export interface DynamicLegalContent {
  privacyArticles: PrivacyArticle[];
  publisherRules: LegalRuleItem[];
  advertiserRules: LegalRuleItem[];
  agencyRules: LegalRuleItem[];
  tenClauses: TenClauseItem[];
  aboutPlatforms: AboutPlatformItem[];
  architecturePillars: ArchitecturePillarItem[];
  supportedChannels: SupportedChannelItem[];
  privacySteps: PrivacyStepItem[];
  universalRules: UniversalRuleItem[];
  antiMonopoly: AntiMonopolyContent;
  pageCopies: DynamicPageCopies;
}

export const DEFAULT_PRIVACY_ARTICLES: PrivacyArticle[] = [
  {
    id: 'responsable',
    num: '01',
    title: 'Responsable de traitement & champ d’application',
    summary: '{siteName} est opéré par {companyLegalName} (écosystème Genuis SEO, Geniis & {siteName}) pour les annonceurs, éditeurs et agences.',
    bullets: [
      'La présente Politique de Confidentialité décrit la manière dont {siteName} (une plateforme détenue par {companyLegalName}, aux côtés de Genuis SEO et Geniis) collecte, utilise, protège et conserve vos données personnelles sur le site web, les tableaux de bord professionnels et les applications mobiles associées.',
      'Elle s’applique à l’ensemble des utilisateurs : Annonceurs, Éditeurs Web & Influenceurs, Agences partenaires, Visiteurs de liens de suivi publicitaire (Smart Links / QR) et destinataires de rapports clients partagés.',
      'En créant un compte ou en utilisant nos services, vous reconnaissez avoir pris connaissance des engagements décrits ci-dessous.',
    ],
  },
  {
    id: 'donnees-collectees',
    num: '02',
    title: 'Données personnelles collectées par profil',
    summary: 'Seules les informations strictement nécessaires à la diffusion, aux paiements et à la sécurité sont collectées.',
    bullets: [
      'Données d’identité et de compte : nom complet, adresse e-mail personnelle ou professionnelle, numéro de téléphone mobile, pays parmi plus de {countriesCount} États et indicatifs internationaux, devise principale et raison sociale ou nom public de canal.',
      'Données Éditeurs & Sites Web : type de canal (Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram, Site Web ou Application via SDK), URL/domaine vérifié, préférences Brand Safety (catégories & formats image/vidéo/audio/natif acceptés), langue d’audience, preuves de statut ou Proof-of-Watch YouTube et coordonnées de versement.',
      'Données Annonceurs & Agences : créations publicitaires (visuels, vidéos, audios, URL YouTube/TikTok, textes, liens Smart Link / QR et vitrines locales), budgets engagés, coordonnées des clients gérés par une agence (nom, contact, plafond budgétaire et mode de facturation).',
      'Données financières & sécurité des comptes : historique complet des mouvements du Grand Livre à double entrée (dépôts, séquestres, gains validés, récupérations anti-triche 30j, litiges ciblés, demandes de retrait), ainsi que les éléments de sécurisation de vos accès, sans jamais stocker en clair vos mots de passe, numéros complets de carte bancaire ou codes secrets Mobile Money.',
    ],
  },
  {
    id: 'repertoire-whatsapp',
    num: '03',
    title: 'Protection absolue du répertoire et calibrage d’audience WhatsApp',
    summary: 'Aucun numéro de téléphone individuel de vos contacts ne quitte votre appareil ni n’est revendu.',
    highlight: true,
    bullets: [
      'Principe de confidentialité par conception : lors du calibrage d’audience WhatsApp, l’outil analyse uniquement des préfixes téléphoniques et des compteurs géographiques agrégés.',
      'Aucun nom de contact, aucune photo de profil, aucune conversation et aucun numéro de téléphone individuel de votre carnet d’adresses n’est jamais lu en clair par un annonceur, transmis à un tiers ou exposé dans la Marketplace.',
      'Seuil minimum de confidentialité : les statistiques par pays, région ou ville ne sont affichées et exploitables pour le ciblage publicitaire que lorsque les volumes atteignent le seuil minimal d’anonymisation défini par la plateforme.',
      'Preuves {siteName} P3 & captures de vues WhatsApp : lors de la soumission de captures justificatives, {siteName} vérifie uniquement la conformité technique du média et le compteur de vues déclaré. Aucun numéro de téléphone des spectateurs, aucune liste de contacts ayant vu le statut, aucune conversation WhatsApp privée ni géolocalisation GPS en arrière-plan ne sont jamais collectés. Les captures brutes sont stockées sous chiffrement et purgées automatiquement après 30 jours (hors dossier contentieux actif).',
    ],
  },
  {
    id: 'finalites',
    num: '04',
    title: 'Finalités du traitement & bases légales',
    summary: 'Chaque traitement repose sur l’exécution du service, la sécurité anti-fraude ou votre consentement.',
    bullets: [
      'Exécution contractuelle : création de votre espace, mise en relation entre Annonceurs, Agences et Éditeurs, suivi des campagnes, calcul des commissions et exécution des paiements multi-devises ({supportedCurrencies}).',
      'Intérêt légitime & lutte contre la fraude : détection en temps réel des clics automatisés, bots, rafales suspectes, fermes à clics et tentatives d’usurpation afin de protéger les budgets des Annonceurs et la rémunération honnête des Éditeurs.',
      'Obligations légales & comptables : conservation des écritures financières auditables (Grand Livre), prévention du blanchiment et gestion des réclamations ou litiges ciblés.',
      'Notifications temps réel : envoi d’alertes opérationnelles (validations de campagne, dépôts, retraits, modération) dans votre espace applicatif sans dépendance publicitaire intrusive.',
    ],
  },
  {
    id: 'telemetrie-tracking',
    num: '05',
    title: 'Télémétrie publicitaire, liens de suivi & Carte Trafic Monde',
    summary: 'Mesure transparente des clics, leads et ventes sans suivi publicitaire cross-site abusif.',
    bullets: [
      'Lorsqu’un internaute clique sur un lien {siteName} ou scanne un QR Code de campagne, le serveur de télémétrie enregistre les métadonnées techniques strictement nécessaires : horodatage, zone géographique approximative, type d’appareil, navigateur, source de diffusion et indice d’authenticité. {siteName} lutte activement contre l’usage de VPN, de proxys et de trafic automatisé afin de préserver la fiabilité des campagnes et de la facturation locale.',
      'Les données techniques utilisées pour l’anti-fraude et la déduplication sont hachées ou tronquées dans les journaux analytiques ; elles ne servent jamais à constituer des profils commerciaux nominatifs des visiteurs.',
      'Les rapports partagés avec les clients d’agences (liens de rapport en direct) n’exposent que des indicateurs agrégés et des événements techniques anonymisés.',
    ],
  },
  {
    id: 'securite-conservation',
    num: '06',
    title: 'Sécurité technique, authentification & durées de conservation',
    summary: 'Chiffrement, hachage sécurisé, OTP/MFA et conservation proportionnée.',
    bullets: [
      'Protection des accès & Sécurité des opérations : mots de passe chiffrés, jetons de session signés, validation sécurisée des retraits et journal d’audit des actions sensibles.',
      'Vérification des comptes & Intégrité de l’audience : afin de garantir un réseau d’utilisateurs réels, {siteName} applique des contrôles automatisés contre les faux profils, les comptes temporaires et les abus techniques.',
      'Connexions OAuth Google, Facebook et TikTok : lorsque vous utilisez « Continuer avec Google/Facebook » ou connectez un compte TikTok via OAuth officiel (Login Kit & Display API), {siteName} reçoit uniquement les données explicitement autorisées par vos permissions (identifiant, profil, statistiques et vidéos autorisées). Les jetons OAuth TikTok sont chiffrés AES-256-GCM exclusivement côté serveur, ne sont jamais exposés dans le navigateur et restent strictement cloisonnés par propriétaire ou client mandaté.',
      'Durées de conservation : vos données de profil sont conservées tant que votre compte est actif. Les écritures comptables et pièces de paiement sont archivées pendant la durée légale applicable (jusqu’à 5 à 10 ans selon la réglementation financière). Les journaux techniques détaillés anti-fraude sont purgés ou anonymisés périodiquement.',
    ],
  },
  {
    id: 'sous-traitants',
    num: '07',
    title: 'Partage encadré avec les partenaires & zéro vente de données',
    summary: '{siteName} ne vend, ne loue et ne cède jamais vos données personnelles à des courtiers.',
    bullets: [
      'Les informations publiques de votre fiche Éditeur (nom public du canal, pays, thématiques, score de confiance et fourchette d’audience) sont visibles dans la Marketplace afin de permettre aux Annonceurs et Agences de vous sélectionner.',
      'Vos données de paiement ne sont transmises qu’aux prestataires de paiement agréés (opérateurs Mobile Money, FeexPay, FedaPay, Stripe ou partenaires bancaires selon votre pays) exclusivement pour traiter vos dépôts et retraits.',
      'Les visuels et vidéos publicitaires importés transitent par notre infrastructure média sécurisée et sont optimisés pour une diffusion rapide sur mobile.',
    ],
  },
  {
    id: 'droits',
    num: '08',
    title: 'Vos droits : accès, export JSON, rectification et suppression',
    summary: 'Vous gardez le contrôle direct de vos données depuis votre espace personnel.',
    bullets: [
      'Droit d’accès et de portabilité : vous pouvez à tout moment consulter, corriger et exporter l’intégralité de vos données de compte au format JSON depuis l’onglet Profil / Sécurité.',
      'Droit à l’effacement et limitation : vous pouvez demander la clôture de votre compte et la suppression de vos données personnelles dès lors qu’aucun solde en séquestre ou litige financier en cours ne reste à apurer.',
      'Point de contact dédié : pour toute demande relative à vos données personnelles ou pour exercer vos droits (RGPD, lois UEMOA/CEDEAO et réglementations locales applicables), écrivez à {privacyEmail}.',
    ],
  },
  {
    id: 'cookies-maj',
    num: '09',
    title: 'Traceurs essentiels & évolution de la politique',
    summary: 'Stockage local limité à votre session, votre langue et votre devise.',
    bullets: [
      '{siteName} utilise uniquement des mécanismes techniques essentiels (jeton de session sécurisé, préférence de langue automatique ou manuelle, préférence de devise d’affichage et protection CSRF). Aucun cookie publicitaire tiers de pistage comportemental n’est installé.',
      'En cas de mise à jour importante de la présente Politique de Confidentialité, une notification est affichée dans votre tableau de bord avant l’entrée en vigueur des changements.',
    ],
  },
  {
    id: 'ai-studio-confidentialite',
    num: '10',
    title: 'Confidentialité des photos produits, liaison campagne & protection des médias Studio Créa',
    summary: 'Protection stricte de vos photos produits, usage exclusivement rattaché à une campagne, filigrane universel en brouillon et purge serveur après 30 jours.',
    bullets: [
      'Traitement local 100 % interne du détourage & retouche : la suppression d’arrière-plan zéro-perte, le recadrage et les pinceaux Protéger/Effacer s’exécutent en interne sur les serveurs {siteName} sans envoi vers des services payants externes (remove.bg, Photoroom, etc.).',
      'Liaison campagne obligatoire & filigrane de protection : toute action dans Studio Créa (gratuite ou payante, en mode Local ou IA) doit être rattachée à une campagne ou un brouillon de campagne {siteName}. Tous les aperçus (images, vidéos, lecteurs interactifs) restent protégés par filigrane et sans mise en cache hors-ligne tant que la campagne n’est pas validée et publiée.',
      'Téléchargement unique (1x) post-publication & protection audio : une fois la campagne validée par la modération et effectivement publiée par au moins un éditeur, l’image et la vidéo HD deviennent téléchargeables séparément une seule fois (1x) chacune. Aucune piste audio seule n’est jamais téléchargeable : la musique reste exclusivement mixée dans la vidéo finale (Vidéo + Son).',
      'Propriété intellectuelle & non-entraînement : vous conservez l’entière propriété des photos importées et des créations générées pour vos campagnes. Vos visuels produits, logos, prix et marques ne sont jamais exposés ni utilisés pour entraîner des modèles IA tiers ou publics.',
      'Rétention serveur limitée à 30 jours (1 mois) : afin de maîtriser le stockage, les fichiers sources lourds non rattachés à une campagne active sont purgés des serveurs après 30 jours. Une vignette d’aperçu reste visible dans l’historique Studio.',
    ],
  },
];

export const DEFAULT_PUBLISHER_RULES: LegalRuleItem[] = [
  {
    title: '1. Éligibilité internationale ({countriesCount}+ pays) & création du canal Éditeur',
    body: 'Toute personne physique majeure ou média résidant dans l’un des {countriesCount}+ pays pris en charge et disposant d’une audience réelle sur WhatsApp (Statuts/Chaînes), Telegram, Facebook, Instagram, TikTok, YouTube ou Web peut s’inscrire via e-mail vérifié ou numéro mobile SIM réel. Un éditeur garantit être l’administrateur légitime des canaux connectés et fournir des informations exactes sur son pays, son indicatif et ses thématiques.',
  },
  {
    title: '2. Paliers Particulier Simple (100%) vs Statut Influenceur',
    body: 'Tout nouvel éditeur démarre au palier Particulier Simple avec une tarification de base transparente (100%). L’accès au statut Influenceur ou aux paliers supérieurs nécessite une demande officielle soumise au service technique {siteName}, accompagnée de preuves vérifiables de portée. Jusqu’à validation formelle, le palier initial demeure applicable.',
  },
  {
    title: '3. Règles de publication assistée & fidélité créative',
    body: 'Lorsque vous acceptez une proposition de campagne, vous vous engagez à publier exactement les visuels, textes et liens de suivi fournis par l’Annonceur sans les altérer ni masquer le lien {siteName}, pendant la durée d’expiration indiquée (ex : 24h, 2j, 3j, 7j) et selon les créneaux convenus. Les médias maîtres issus de Studio Créa (images, vidéos et bandes sonores mixées) mis à votre disposition pour une mission assignée sont strictement destinés à la diffusion de cette campagne sur votre canal déclaré et ne doivent jamais être extraits, redistribués ou réutilisés à d’autres fins.',
  },
  {
    title: '4. Intégrité du trafic & lutte active contre VPN, proxys et fraude',
    body: 'Il est strictement interdit de générer ou d’acheter des clics artificiels, d’utiliser des bots, scripts automatisés, VPN, proxys, fermes à clics, échanges forcés de clics ou d’inciter trompeusement vos contacts à cliquer (« cliquez pour gagner de l’argent »). {siteName} lutte activement contre les VPN, proxys et toute tentative de contournement géographique : tout trafic non authentique est automatiquement bloqué, non rémunéré et réduit votre Score de Confiance.',
  },
  {
    title: '5. Protocole {siteName} Proof Intelligence & Validation Multi-Canaux',
    body: 'Pour les campagnes CPV, CPM, CPC, CPL, CPA, Hybride, Forfait ou CPD sur Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram ou Web, l’éditeur accepte explicitement la Politique Officielle {siteName} (10 clauses ci-dessous) : traçage automatisé officiel, publication du visuel certifié, Proof-of-Watch ≥ 30s sur YouTube et non-rémunération en cas d’anomalie frauduleuse.',
  },
  {
    title: '6. Rémunération, sécurité des retraits, délai SLA {withdrawalSla} & politique de frais',
    body: 'Les paiements et le déblocage des gains vers le solde disponible s’effectuent uniquement pour les campagnes intégralement terminées et validées après vérification de conformité des preuves (CPV, CPM, CPC, CPL, CPA, Forfait ou CPD). Pour protéger vos fonds, chaque retrait fait l’objet d’une confirmation sécurisée directe. Les demandes sont traitées sous {withdrawalSla} ouvrées maximum (Fast-Track pour score ≥ 75 ou 3 vagues quotidiennes). Ce délai peut excéder {withdrawalSla} si un audit de sécurité approfondi est requis (suspicions de fraude, captures altérées, activité non conforme). L’annulation des frais à {withdrawalFeeGracePct} s’applique exclusivement lorsque le retard au-delà de {withdrawalSla} résulte d’une faute interne directe de {siteName} (hors panne opérateur Mobile Money/bancaire ou coordonnées erronées).',
  },
  {
    title: '7. Respect des audiences, Brand Safety Web & choix granulaire des annonces',
    body: 'Vous conservez la liberté de refuser toute campagne incompatible avec votre ligne éditoriale. Sur le canal Web Éditeur, vous configurez avec précision vos filtres Brand Safety : formats médias autorisés (Image, Vidéo, Audio, Natif, Interstitiel), catégories thématiques acceptées ou bloquées (commerce, tech, jeux, spiritualité, finance, santé, rencontres, contenu +18 opt-in, jeux d’argent ou crypto) et fréquence maximale d’affichage. Vous devez respecter la vie privée de vos audiences et ne jamais exporter ni divulguer de données personnelles privées.',
  },
  {
    title: '8. Gestion des canaux, Sites Web (script < 4 Ko) & part de revenus adaptative',
    body: 'L’éditeur peut ajouter et gérer ses canaux (WhatsApp Statut, Chaîne WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram, Site Web ou Application SDK) en vérifiant la propriété du domaine/compte et en intégrant les scripts officiels disponibles pour tout CMS ou framework. Sur Web Ads, la part de revenus reversée à l’éditeur suit la grille dynamique confidentielle définie par {siteName} (paliers Standard, Certifié et Premium selon la qualité vérifiée du site, la vue réelle, les Direct Deals et l’intégrité du trafic, consultable uniquement dans votre espace Éditeur). Tout canal utilisé sur une annonce active ne peut être ni modifié ni supprimé avant clôture.',
  },
  {
    title: '9. YouTube Power-Boost : CPV Vidéo YouTube (≠ Statut WA) & Pénalité de désabonnement 30j',
    body: 'Sur le canal YouTube, le CPV rémunère exclusivement les vues réelles sur la vidéo YouTube (minimum 30 secondes de lecture validée) et n’est jamais lié aux vues sur le Statut WhatsApp. Clause Anti-Triche & Pénalité de désabonnement : si un utilisateur s’abonne pour toucher une rémunération puis se désabonne dans les 30 jours, son Score de Confiance {siteName} est automatiquement rétrogradé (-15 pts) et l’intégralité des gains correspondants est récupérée via le Grand Livre à double entrée.',
  },
  {
    title: '10. Politique Anti-Monopole, Fenêtre Adaptative & Clôture Automatique ({channelsCount} canaux)',
    body: 'Sur l’ensemble des {channelsCount} canaux (Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram, Web), l’objectif d’une campagne (ex. {sampleBudgetViews} vues ou budget {sampleBudget}) est collectif et sans quota individuel garanti. Lorsqu’au moins 2 éditeurs participent, un partage solidaire temporaire (65 % à 2 éditeurs ou 60 % à 3+) s’applique selon le modèle et la durée (6h–12h au clic/action, 12h–18h en CPV/CPM API/Web, 18h–24h sur Statut WhatsApp, 0h en Forfait/CPD où l’allocation est déjà dédiée), puis se lève automatiquement après ce délai ou dès leur participation. En cas de créneau de capture raté, aucune vue non documentée n’est payée (0 capture = 0 {currency}), mais l’envoi au créneau suivant avant la clôture collective rattrape les vues cumulées dans la limite du solde restant. Dès que l’objectif collectif atteint 100 %, la campagne est automatiquement clôturée et vous percevez les gains exacts jusqu’à la clôture.',
  },
];

export const DEFAULT_ADVERTISER_RULES: LegalRuleItem[] = [
  {
    title: '1. Création de campagnes Express & Avancées',
    body: 'Les Annonceurs peuvent lancer des campagnes en Mode Express (4 étapes) ou Mode Avancé (15 étapes) avec prévisualisation en direct. Vous êtes seul responsable de l’exactitude des prix, promotions, disponibilités produits et liens de redirection (WhatsApp, boutique web, formulaire ou QR Code).',
  },
  {
    title: '2. Contenus autorisés, classification Brand Safety & interdictions strictes',
    body: 'Sont formellement interdits sur {siteName} : les produits illicites ou contrefaits, les promesses financières mensongères ou schémas pyramidaux, les médicaments non autorisés, les contenus haineux, violents ou usurpant l’identité d’une marque ou d’une administration. Sur le réseau Web Ads, chaque annonceur doit déclarer avec loyauté la thématique et le niveau Brand Safety de sa campagne (y compris les verticales sensibles ou +18 opt-in qui ne sont diffusées exclusivement que sur les sites éditeurs les ayant explicitement autorisées). Toute fausse déclaration entraîne le blocage immédiat par la modération.',
  },
  {
    title: '3. Financement préalable dans votre devise (Pays X), ciblage international (Pays Y) & séquestre',
    body: 'Votre devise de facturation et vos moyens de paiement locaux (Mobile Money, virement ou carte) restent ancrés à votre pays d’établissement (Pays X), même lorsque votre campagne cible un ou plusieurs autres pays (Pays Y). Les planchers et tarifs conseillés des marchés ciblés sont convertis de manière transparente dans votre devise de paiement, tandis que chaque éditeur perçoit ses gains dans sa propre devise locale. Le budget alloué est réservé en compartiment séquestre au sein du Grand Livre à double entrée. {siteName} lutte activement contre l’usage de VPN et de proxys afin de garantir l’équité de la facturation locale.',
  },
  {
    title: '4. Modèles de facturation ({billingModelsCount} modèles) & simulation basée sur données réelles',
    body: '{siteName} prend en charge {billingModelsCount} modèles officiels sur l’ensemble des {channelsCount} canaux : CPV (Coût par Vue documentée dès {minCpv}), CPM (Coût par 1 000 vues), CPC (Coût par Clic), CPL (Coût par Prospect), CPA (Coût par Vente), HYBRIDE (Clic + Vente), FORFAIT Publication et CPD (Coût par Jour). Les simulations sur le site reposent sur les barèmes réels configurés par l’administration, la garantie de rémunération nette et les portées réelles des créateurs actifs.',
  },
  {
    title: '5. Zéro Frais sur Fraude & protection intégrale du budget',
    body: 'Vous n’êtes facturé que sur les interactions légitimes certifiées par le moteur {siteName}. Les tentatives de bots, clics automatisés, rafales frauduleuses ou faux compteurs sont immédiatement neutralisés et ne sont jamais débités de votre budget publicitaire.',
  },
  {
    title: '6. Gestion des litiges & blocage ciblé protecteur',
    body: 'En cas de contestation documentée sur une diffusion ou une conversion, {siteName} applique un principe de blocage ciblé : seul le montant précisément lié au litige est temporairement isolé pour vérification, sans jamais bloquer l’intégralité de votre portefeuille ni vos autres campagnes actives. Pour toute réclamation : {legalEmail}.',
  },
  {
    title: '7. Relation commerciale finale & SAV',
    body: '{siteName} agit en qualité d’infrastructure technologique et d’intermédiaire publicitaire de confiance. La livraison des biens, la facturation client finale et le service après-vente relèvent exclusivement de la responsabilité de l’Annonceur.',
  },
  {
    title: '8. Politique Anti-Monopole Adaptative, Durée Max & Clôture à 100 %',
    body: 'Lorsqu’au moins 2 éditeurs répondent à vos critères, {siteName} protège la diversité de diffusion grâce à une fenêtre de solidarité adaptative (65 % / 60 % pendant 6h–24h selon modèle et durée ; 0h en Forfait/CPD) qui se lève automatiquement ensuite pour ne jamais bloquer la livraison. Si un éditeur refuse l’invitation, un remplaçant éligible est sollicité (Vague 2). Pour les modèles à la performance (CPV/CPM/CPC/CPL/CPA/Hybride), la durée choisie (ex. 7 jours) est une limite maximale : dès que le total cumulé atteint 100 % de l’objectif ou du budget, la campagne se clôture automatiquement sans aucun dépassement.',
  },
  {
    title: '9. Arrêt de campagne en cours, déblocage immédiat & sécurisation stricte du séquestre engagé',
    body: 'L’Annonceur peut à tout moment stopper une campagne active d’un simple clic depuis son tableau de bord. Le protocole applique une double protection équitable : la portion du budget sous séquestre non encore engagée (propositions non acceptées par des éditeurs) est instantanément débloquée et replacée sur son solde disponible (0 frais d’annulation). Les fonds couvrant les réservations déjà acceptées par des éditeurs, les diffusions en cours de créneau ou les litiges ouverts restent temporairement réservés sous séquestre (statut « Arrêt en cours ») afin de garantir la rémunération stricte des créateurs ayant loyalement exécuté leur mission. Dès validation définitive des preuves ou à l’expiration du créneau de soumission, tout reliquat non consommé est automatiquement restitué à 100 % à l’Annonceur et la campagne passe en statut « Arrêtée ».',
  },
  {
    title: '10. WhatsAds Studio Créa : Licence Audio Commerciale Perpétuelle, Vidéo 2.5D & Rétention 30 jours',
    body: 'L’accès à Studio Créa permet la création de visuels HD (Moteur Interne Zéro-Perte ou IA FLUX), la personnalisation des 7 couleurs de templates, 6 décors immersifs photoréalistes, 6 mises en page de catalogues QR, le catalogue musical 646+ pistes + voix off et l’animation Vidéo 2.5D / Storyboard / Wan 2.1 sur l’ensemble des {channelsCount} canaux. Règles applicables :\n• Propriété & non-entraînement : vous conservez l’entière propriété commerciale des visuels, catalogues et vidéos créés ; vos photos de produits ne servent jamais à entraîner des modèles tiers.\n• Licence commerciale mondiale & perpétuelle des bandes sonores : chaque piste musicale ou instrumentale du catalogue Studio Créa (et jingle synthétisé) est concédée sous licence commerciale libre de droits pour vos campagnes sur WhatsApp, TikTok, Instagram, Facebook, YouTube, Telegram et Web, sans risque de réclamation de droits d’auteur (exclusivement en streaming dans l’outil ou mixée dans la vidéo finale).\n• Rétention serveur de 30 jours : les fichiers lourds non liés à une campagne active sont automatiquement purgés des serveurs après 30 jours ; finalisez et lancez votre campagne pour débloquer votre téléchargement unique après publication.',
  },
  {
    title: '11. Retouche Zéro-Perte (Interne) ou IA FLUX, Contenus Prohibés & Barèmes Administrateur Individuels/Groupés',
    body: 'L’éditeur photo intégré (recadrage multi-formats, détourage neuronal local zéro-perte, pinceaux Vert Protéger / Rouge Effacer, Cible Sujet, décontamination anti-halo, ombre de contact et flou bokeh) fonctionne 100 % en interne sur le serveur {siteName} sans coût d’API externe, tandis que le sélecteur IA FLUX permet d’appliquer des décors créatifs génératifs à la demande. Le déblocage HD des rendus IA s’effectue via crédits, packs, abonnements, 1er essai gratuit ou cashback campagne. Contenus strictement prohibés : il est formellement interdit d’utiliser Studio Créa pour détourer, retoucher ou générer des produits contrefaits, illicites, trompeurs, haineux ou violents. L’administration se réserve la possibilité d’ajuster à tout moment la gratuité, les crédits requis et les limites mensuelles (de manière individuelle par fonctionnalité ou groupée par famille), y compris sur les outils du système interne.',
  },
  {
    title: '12. Protection Anti-Abus Studio Créa : Liaison Campagne Obligatoire, Filigrane & Téléchargement Unique (1x)',
    body: 'Afin d’éviter toute utilisation hors plateforme, chaque action Studio Créa (gratuite ou payante : détourage, retouche locale ou IA, réécriture, visuel, catalogue, audio ou vidéo) doit obligatoirement être rattachée à une campagne existante ou à un brouillon de campagne {siteName}. Pendant toute la préparation en brouillon, le paiement et la modération, les créations restent protégées par filigrane universel (sans téléchargement ni mise en cache hors-ligne). Le téléchargement HD devient disponible exclusivement après approbation de la campagne et publication effective par au moins un éditeur, à raison d’un (1) seul téléchargement pour l’image et d’un (1) seul téléchargement pour la vidéo séparément. Le son seul n’est jamais téléchargeable : il est uniquement écoutable en streaming protégé et inclus/mixé dans la vidéo finale téléchargeable.',
  },
];

export const DEFAULT_AGENCY_RULES: LegalRuleItem[] = [
  {
    title: '1. Mandat client explicite & statut Agence Certifiée',
    body: 'Toute Agence utilisant l’Agency Center déclare détenir un mandat valable de chacun des clients qu’elle enregistre (marque, contact, pays, devise) et s’engage à fournir des justificatifs d’autorisation sur demande du service conformité {siteName}. Contact dédié litiges et mandats : {legalEmail}.',
  },
  {
    title: '2. Gestion multi-clients, ciblage international (Pays X / Pays Y) & mandats TikTok cloisonnés',
    body: 'L’Agence peut créer et piloter des comptes clients dans sa devise de facturation tout en ciblant un ou plusieurs pays étrangers (conversion transparente des barèmes ciblés et règlement local des éditeurs), et connecter uniquement les comptes TikTok pour lesquels elle détient une autorisation OAuth explicite par client. Elle ne peut jamais consulter les statistiques privées de créateurs tiers ou mélanger les données entre clients.',
  },
  {
    title: '3. Modes de facturation & honoraires transparents',
    body: 'Les relations financières avec chaque client peuvent être configurées selon trois modes : Portefeuille Agence (avance et refacturation), Direct Client ou Forfait Mensuel (Retainer). Les taux de commission ou honoraires (taux agence par défaut ou personnalisé par client) doivent être communiqués loyalement au client final.',
  },
  {
    title: '4. Rapports temps réel partagés & intégrité des métriques',
    body: 'Les liens de rapport client générés par {siteName} reflètent en direct les données certifiées du serveur, en distinguant strictement les données API TikTok, les preuves P3 et les conversions {siteName} Attribution. Il est interdit de présenter des vues P3 ou view_count comme des spectateurs humains certifiés.',
  },
  {
    title: '5. Responsabilité solidaire de modération',
    body: 'Lorsqu’une Agence soumet une campagne pour le compte d’un client, elle répond conjointement avec ce dernier du respect des règles publicitaires, de la véracité des offres et de l’approvisionnement des budgets engagés.',
  },
  {
    title: '6. Cessation de mandat & portabilité',
    body: 'En cas de fin de collaboration entre une Agence et un client, les campagnes actives doivent être clôturées proprement et les budgets non consommés restitués conformément au mode de facturation convenu et aux écritures du Grand Livre.',
  },
  {
    title: '7. Équité multi-éditeurs, remplacement Vague 2 & clôture à 100 %',
    body: 'Les campagnes pilotées par une Agence bénéficient automatiquement de la Politique Anti-Monopole {siteName} sur tous les canaux : répartition solidaire temporaire adaptative (6h à 24h selon modèle et durée ; 0h en Forfait/CPD) dès 2 éditeurs, invitation automatique d’un créateur de remplacement (Vague 2) en cas de refus, et clôture automatique à 100 % de l’objectif collectif sans dépassement budgétaire client.',
  },
  {
    title: '8. Arrêt de campagne client, déblocage immédiat & sécurisation stricte du séquestre engagé',
    body: 'L’Agence peut interrompre ou clôturer de façon anticipée une campagne client en 1 clic depuis l’Agency Center. Le budget non engagé sur des propositions non acceptées est immédiatement restitué sur le portefeuille client (ou portefeuille agence selon le mode de facturation choisi). Les missions déjà acceptées par les éditeurs demeurent garanties sous séquestre jusqu’à l’audit des preuves P3/P4. Dès achèvement des contrôles ou expiration, le reliquat exact non consommé est reversé sans frais et la campagne passe au statut « Arrêtée ».',
  },
  {
    title: '9. Utilisation de Studio Créa pour le compte des clients & respect des quotas',
    body: 'L’Agence peut exploiter WhatsAds Studio Créa (détourage zéro-perte interne ou retouche IA FLUX, personnalisation 7 couleurs à la charte de chaque client, 6 décors immersifs, catalogues QR, musiques libres de droits et animation vidéo 2.5D / Wan 2.1) dans le respect des barèmes de crédits et des limites mensuelles individuelles ou groupées configurés par l’administration, et garantit détenir les droits sur les photos produits transmises par ses mandants.',
  },
  {
    title: '10. Liaison campagne client obligatoire, filigrane & téléchargement unique (1x) post-publication',
    body: 'Toute création Studio Créa réalisée pour un client doit impérativement être associée à un brouillon ou à une campagne client active sur {siteName}. Les aperçus demeurent filigranés jusqu’à la publication effective par au moins un éditeur, moment auquel l’Agence ou le mandant accède à un (1) unique téléchargement HD séparé de l’image et de la vidéo. Les pistes audio seules ne sont jamais téléchargeables (elles restent exclusivement mixées dans la vidéo finale).',
  },
];

export const DEFAULT_TEN_CLAUSES: TenClauseItem[] = [
  {
    num: '01',
    title: 'Acceptation explicite (V1.0) & Enregistrement du numéro officiel WhatsApp {siteName}',
    body: 'L’accès aux campagnes {siteName} en CPV, CPM, CPC, CPL, CPA, Forfait, Hybride ou CPD sur l’ensemble des réseaux (Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram, Site Web) est subordonné à l’acceptation expresse de la présente Politique de Validation (V1.0) et, pour le Statut WhatsApp, à l’enregistrement préalable du numéro WhatsApp officiel {siteName} Sentinelle ({contactPhone}) dans les contacts du téléphone pour activer les liens cliquables et valider la présence 24h.',
  },
  {
    num: '02',
    title: 'Visuel officiel, filigrane {siteName} Mark & association certifiée',
    body: 'Sur Statut WhatsApp, l’éditeur diffuse le visuel officiel tatoué. Sur TikTok, YouTube, Instagram, Facebook ou Telegram, il associe la vidéo ou publication autorisée sous code {siteName} Mark sans détournement ni falsification du lien de suivi.',
  },
  {
    num: '03',
    title: 'Maintien 24h en ligne, Proof-of-Watch YouTube & captures de contrôle fraîches (< 20 min)',
    body: 'Sur Statut WhatsApp, le statut doit être maintenu actif pendant 24 heures entières sans suppression précoce. Les captures de contrôle doivent être prises et soumises dans un délai de fraîcheur maximal de 20 minutes suivant le code session éphémère, avec la barre d’état du smartphone non rognée (heure visible, tolérance zéro pénalité si l’heure est floue). Chaque justificatif bénéficie de l’analyse SHA-256, dHash, détection ELA et anti-retouche. Sur YouTube Power-Boost, le Proof-of-Watch (≥ 30s) et les métriques sont audités indépendamment.',
  },
  {
    num: '04',
    title: 'Jalons horaires cadencés (T+0h, T+18h, T+24h), verrou de créneau & verrou 30 jours',
    body: 'Les vérifications respectent des fenêtres cadencées (T+0h mise en ligne initiale, pointage intermédiaire, T+18h/T+24h clôture finale). Les créneaux de clôture restent verrouillés jusqu’à l’heure prévue pour empêcher toute tentative de clôture anticipée à T+5 minutes. Sur YouTube, un verrou anti-désabonnement de 30 jours protège les annonceurs.',
  },
  {
    num: '05',
    title: 'Facturation incrémentale, Solidarité Adaptative & Clôture Automatique',
    body: 'Seule l’augmentation nette des vues, clics ou prospects observée pendant la mission est rémunérée dans la limite de l’objectif collectif de campagne ({channelsCount} canaux). 0 capture validée = 0 {currency} ; en cas de créneau raté, le pointage suivant avant clôture rattrape les vues cumulées sur le solde restant. En présence d’au moins 2 éditeurs, une réserve solidaire temporaire (65 % à 2 éditeurs ; 60 % à 3+) adaptée au modèle et à la durée (6h–12h en CPC/CPL/CPA/Hybride, 12h–18h en CPV/CPM API/Web, 18h–24h en Statut WhatsApp, 0h en Forfait/CPD) empêche le monopole puis se lève automatiquement à expiration ou participation des confrères. Dès 100 % atteints, l’annonce se clôture automatiquement.',
  },
  {
    num: '06',
    title: 'Honnêteté sémantique & distinction CPV YouTube vs Statut WhatsApp',
    body: 'Les métriques sont libellées selon leur source vérifiée : « Vues documentées P3 » (WhatsApp Statut), « Vues vidéo YouTube ≥ 30s » (strictement indépendantes des vues Statut WhatsApp), « Vues officielles rapportées » (TikTok/Meta API), distinctes des clics et conversions {siteName} Attribution.',
  },
  {
    num: '07',
    title: 'Neutralité technique & compatibilité des supports',
    body: 'Les diffusions effectuées depuis smartphone (Android, iOS) ou navigateur Web restent toutes admissibles sous réserve de conformité aux critères d’intégrité du protocole {siteName}.',
  },
  {
    num: '08',
    title: 'Zéro Frais sur Fraude, Sentinelle anti-suppression, Sonde GPS & récupération des gains',
    body: 'Toute tentative de manipulation (suppression précoce du statut après 5 minutes, rafale suspecte de clics suivie d’un silence prolongé ≥ 10h, trafic sous VPN/proxy, retouche graphique de compteur, désabonnement YouTube < 30j) entraîne le rejet du pointage frauduleux, la rétrogradation du score de confiance (-15 pts) et le classement en Décision D ou E. Le contact officiel Sentinelle {siteName} ({contactPhone}) permet de vérifier la présence en ligne sans aucun bot automatisé (0 risque de ban WhatsApp/Meta) et protège les annonceurs sans débiter leur budget.',
  },
  {
    num: '09',
    title: 'Campagnes terminées & validées, séquestre protecteur & garantie en cas d’arrêt annonceur',
    body: 'Le déblocage et le paiement des gains s’effectuent exclusivement pour les campagnes terminées et validées. En cas d’arrêt anticipé de la campagne par l’annonceur, les créateurs ayant déjà accepté la mission ou publié sont intégralement protégés : les fonds correspondants restent verrouillés sous séquestre (#ESC) et les preuves soumises dans les délais sont rémunérées normalement au prorata des vues/actions réelles vérifiées. En cas de suspicion de fraude (Décision D), seul le montant lié à la réservation litigieuse fait l’objet d’un audit approfondi, tandis que l’éditeur conserve le libre usage de ses gains validés.',
  },
  {
    num: '10',
    title: 'Cloisonnement strict OAuth & respect absolu de la vie privée',
    body: 'Les jetons d’accès OAuth sont chiffrés AES-256-GCM côté serveur et cloisonnés par utilisateur. Aucun message privé ni répertoire WhatsApp n’est consulté, garantissant la conformité stricte aux réglementations sur les données. Contact DPO & Conformité : {privacyEmail} et {legalEmail}.',
  },
];

export const DEFAULT_ABOUT_PLATFORMS: AboutPlatformItem[] = [
  {
    id: 'seo',
    index: '01',
    name: 'Genuis SEO',
    shortLabel: 'Search & Organique',
    role: 'Référencement Naturel, Audit & Visibilité Durable',
    audience: 'Entreprises, médias & boutiques en ligne',
    synergyStep: 'Captation organique & conversion web durable',
    highlight: false,
    description:
      'Pôle spécialisé dans l’ingénierie de recherche, l’optimisation sémantique des sites web, la performance technique et le positionnement durable sur les moteurs de recherche.',
    capabilities: [
      'Audits SEO techniques, architecture de contenu et maillage sémantique',
      'Mesure du trafic organique et conversion des pages d’atterrissage',
      'Accompagnement de croissance à long terme pour entreprises et médias',
    ],
  },
  {
    id: 'geniis',
    index: '02',
    name: 'Geniis',
    shortLabel: 'Intelligence & Solutions',
    role: 'Solutions Digitales, Automatisation & Croissance Intelligente',
    audience: 'Entreprises, commerces, créateurs & marques en expansion',
    synergyStep: 'Automatisation, expérience client & produits intelligents',
    highlight: false,
    description:
      'Actif stratégique du groupe {companyLegalName}, Geniis conçoit des solutions logicielles intelligentes, des outils d’automatisation opérationnelle et des expériences numériques connectées à l’écosystème {companyLegalName}.',
    capabilities: [
      'Outils digitaux et automatisation intelligente au service des entreprises et créateurs',
      'Synergie native avec Genuis SEO et {siteName} pour convertir l’audience en croissance mesurable',
      'Architecture moderne pensée pour les marchés africains et internationaux',
    ],
  },
  {
    id: 'whatsads',
    index: '03',
    name: '{siteName}',
    shortLabel: 'Régie & Séquestre V1',
    role: 'Régie Publicitaire Multi-Canaux & Séquestre #ESC ({siteName} V1)',
    audience: 'Commerçants, agences, sites web & éditeurs vérifiés',
    synergyStep: 'Monétisation vérifiée P1–P4, Web Ads & paiement sous séquestre',
    highlight: true,
    description:
      'La plateforme publicitaire opérée et détenue par {companyLegalName} (aux côtés de Genuis SEO et Geniis) pour connecter directement commerçants, marques et agences aux éditeurs vérifiés sur WhatsApp, TikTok, YouTube, Telegram, Instagram, Facebook et Sites Web / App SDK.',
    capabilities: [
      '{channelsCount} canaux de diffusion (dont Sites Web Brand Safety & YouTube Power-Boost) et {billingModelsCount} modèles de facturation (CPV, CPC, CPM, CPL, CPA, Forfait, Hybride, CPD)',
      'Tag Web Zero-CLS (< 4 Ko), App Growth SDK (Android/iOS/Flutter/Unity/Web), Smart Links, QR Codes & Vitrines Locales avec carte trafic temps réel',
      'Studio Créa intégré (Moteur Interne Zéro-Perte & IA) : retouche et détourage local ou IA FLUX, 7 couleurs, 6 décors, catalogues QR, 646+ musiques libres de droits et vidéo 2.5D / Wan 2.1',
      'Validation des preuves P1–P4 anti-fraude, verrou YouTube 30 jours et zéro export des contacts WhatsApp',
    ],
  },
];

export const DEFAULT_ARCHITECTURE_PILLARS: ArchitecturePillarItem[] = [
  {
    index: '01.',
    title: 'Séquestre Garanti #ESC',
    text: 'Chaque budget de campagne est cantonné et identifié par un reçu #ESC vérifiable avant même la mise en ligne par l’éditeur. Les créateurs publient avec la certitude que la rémunération est réservée.',
  },
  {
    index: '02.',
    title: 'Grand Livre à Double Entrée',
    text: 'Chaque dépôt annonceur, réservation de campagne, commission, gain éditeur et retrait Mobile Money ou virement génère une écriture équilibrée (Débit = Crédit) auditable en temps réel.',
  },
  {
    index: '03.',
    title: 'Preuves P1–P4 & Comptes Réels',
    text: 'Facturation sur preuves contrôlées (P3/P4) dans {countriesCount}+ pays et filtrage des faux comptes pour garantir des créateurs et audiences authentiques.',
  },
  {
    index: '04.',
    title: 'Confidentialité & Retraits Sécurisés',
    text: 'Aucun contact WhatsApp n’est exporté. Côté trésorerie, vos retraits sont validés sous {withdrawalSla} en toute sécurité avec une protection renforcée de vos fonds.',
  },
];

export const DEFAULT_SUPPORTED_CHANNELS: SupportedChannelItem[] = [
  {
    name: 'Statuts WhatsApp',
    models: 'CPV P3 · CPC · CPM · CPL · CPA · Forfait · CPD',
    detail: 'Diffusion de proximité à forte attention, vérifiée par captures originales horodatées P3 et traçage des clics P4.',
  },
  {
    name: 'Chaînes WhatsApp',
    models: 'CPV · CPM · CPC · CPL · CPA · Forfait · CPD',
    detail: 'Publications sur des chaînes thématiques publiques avec lien direct cliquable et preuve de portée.',
  },
  {
    name: 'TikTok & Reels / Vidéo Courte',
    models: 'CPV · CPC · CPM · CPL · CPA · Forfait · CPD',
    detail: 'Relais vidéo natif avec suivi des clics bio/QR et relevés de vues contrôlés.',
  },
  {
    name: 'YouTube Power-Boost (Vidéos, Shorts & Chaînes)',
    models: 'CPV (≥ 30s vidéo YouTube) · CPA (Abonné 30j) · CPL · CPC · CPM · Forfait · CPD',
    detail:
      'Promotion de vidéos et chaînes YouTube avec Proof-of-Watch ≥ 30s (CPV exclusivement sur la vidéo YouTube, sans lien avec les Statuts WhatsApp), protection P1–P4 complète et verrou anti-désabonnement de 30 jours (rétrogradation Score de Confiance + récupération des gains).',
  },
  {
    name: 'Telegram (Canaux & Groupes)',
    models: 'CPC · CPM · CPL · CPA · Forfait · CPD',
    detail: 'Messages sponsorisés dans des communautés ciblées avec bouton d’action traçable.',
  },
  {
    name: 'Instagram & Facebook',
    models: 'CPC · CPM · CPL · CPA · Forfait · CPD',
    detail: 'Stories, publications sponsorisées et redirections directes vers WhatsApp Business ou boutique en ligne.',
  },
  {
    name: 'Sites Web, App Growth SDK & Smart Links QR',
    models: 'CPM · CPV · CPC · CPL · CPA · CPD · Direct Deal',
    detail: 'Tag universel Zero-CLS (< 4 Ko, WordPress/Shopify/React/APK), formats Image/Vidéo/Audio/Natif, filtres Brand Safety choisis par l’éditeur (+18, jeux, spiritualité, finance), partage de revenus adaptatif selon la qualité vérifiée du site, Smart Links, QR Codes et fiches produits locales avec carte trafic en direct.',
  },
];

export const DEFAULT_PRIVACY_STEPS: PrivacyStepItem[] = [
  {
    id: 'isolation',
    indexLabel: '01 · ISOLATION LOCALE',
    title: 'Calibrage sans export de numéros',
    text: 'L’analyse d’audience des éditeurs traite uniquement les préfixes pays et volumes agrégés. Aucun numéro de téléphone privé n’est extrait ni stocké sur nos serveurs.',
  },
  {
    id: 'escrow',
    indexLabel: '02 · SÉQUESTRE & AUDIT',
    title: 'Cloisonnement & Anti-Fraude',
    text: 'Les IP de télémétrie sont anonymisées pour filtrer les bots, les mots de passe sont hachés et les données des clients d’agence restent isolées par mandat.',
  },
  {
    id: 'sovereignty',
    indexLabel: '03 · SOUVERAINETÉ',
    title: 'Contrôle, export JSON & effacement',
    text: 'Téléchargez vos données à tout moment en 1 clic depuis votre profil ou demandez la clôture de votre compte via notre délégué à la protection des données ({privacyEmail}).',
  },
];

export const DEFAULT_UNIVERSAL_RULES: UniversalRuleItem[] = [
  {
    id: 'scope',
    title: '1. Objet, portée mondiale ({countriesCount}+ pays) & inscription Bi-Canal',
    text: '{siteName} fournit une infrastructure technologique de mise en relation publicitaire, d’attribution temps réel (Smart Links, QR & App SDK) et de gestion comptable multi-devises dans plus de {countriesCount} pays exploitée par {companyLegalName} (écosystème Genuis SEO, Geniis et {siteName}). L’inscription s’effectue par e-mail vérifié (protégé contre les adresses jetables) ou par numéro mobile SIM réel (vérifié par SMS OTP unique avec filtrage anti-VoIP) et est réservée aux personnes majeures ou entités légalement constituées.',
  },
  {
    id: 'ledger',
    title: '2. Portefeuille séquestre & Grand Livre double entrée',
    text: 'Chaque flux financier (dépôt, réservation de campagne, gain éditeur, commission agence, blocage de litige ou retrait) est enregistré dans un Grand Livre immuable à double entrée garantissant la traçabilité exacte des sommes en {supportedCurrencies}.',
  },
  {
    id: 'security',
    title: '3. Sécurité des opérations & protection de l’audience',
    text: 'Toutes les opérations financières et retraits sont sécurisés avec une confirmation dédiée pour protéger vos avoirs. Tout contournement technique, multi-comptes frauduleux ou tentative d’altération entraîne la suspension conservatoire immédiate.',
  },
  {
    id: 'ip',
    title: '4. Propriété intellectuelle & médiation',
    text: 'Les marques, logos, algorithmes et interfaces {siteName} demeurent la propriété exclusive de {companyLegalName}. En cas de différend entre utilisateurs, une procédure de médiation interne documentée ({legalEmail}) précède toute action devant les juridictions compétentes.',
  },
  {
    id: 'ai-studio-protection',
    title: '5. Usage exclusif en campagne Studio Créa, filigrane & téléchargement post-publication',
    text: 'Les outils Studio Créa (gratuits ou payants, en moteur interne ou IA) sont strictement réservés à la préparation de campagnes {siteName} via un brouillon ou une campagne active : tout usage récréatif ou hors plateforme est interdit. Tous les rendus en brouillon ou en attente restent filigranés. Le téléchargement HD (1 seul téléchargement pour l’image et 1 seul pour la vidéo, séparément) se débloque uniquement après validation et publication effective de la campagne par nos éditeurs ; l’audio seul n’est jamais téléchargeable (uniquement mixé dans la vidéo).',
  },
];

export const DEFAULT_ANTI_MONOPOLY: AntiMonopolyContent = {
  badge: 'Politique Anti-Monopole & Équité Multi-Éditeurs · {channelsCount} Canaux',
  title: 'Politique Anti-Monopole, Objectif Collectif & Clôture Automatique',
  subtitle: 'Comment {siteName} empêche qu’un seul gros éditeur consomme 100 % d’une campagne multi-éditeurs tout en garantissant à l’annonceur d’atteindre son objectif et à chaque éditeur d’être réglé au prorata exact jusqu’à la clôture.',
  summaryTag: '{channelsCount} Canaux · 65 % / 60 % (Adaptatif 6h–24h) · 100 % Auto-Close',
  items: [
    {
      id: 'collective-goal',
      title: '1. Objectif collectif & durée maximale',
      body: 'L’objectif porte sur l’ensemble de la campagne sans quota individuel bloquant. La durée choisie (ex. 7 jours pour {sampleBudget}) constitue une limite maximale : si 100 % du budget/objectif est atteint avant l’échéance, l’annonce se clôture automatiquement (pour répartir chaque jour, utilisez le CPD).',
    },
    {
      id: 'adaptive-solidarity',
      title: '2. Solidarité adaptative (65 % à 2 / 60 % à 3+ éditeurs)',
      body: 'Dès 2 éditeurs, le plus rapide reste temporairement plafonné à 65 % (à 2) ou 60 % (à 3+) selon le modèle et la durée : 6h–12h (CPC/CPL/CPA/Hybride), 12h–18h (CPV/CPM API/Web), 18h–24h (Statut WhatsApp T+6h/T+18h/T+24h) et 0h en Forfait/CPD (allocation déjà dédiée). Un rappel prévient les éditeurs inactifs avant la levée automatique du verrou.',
    },
    {
      id: 'wave-2',
      title: '3. Remplacement Vague 2 & Créneau de capture raté',
      body: 'Si un éditeur refuse une mission, un remplaçant compatible est invité automatiquement (Vague 2). Sur Statut WhatsApp, 0 capture = 0 {currency} : si un éditeur rate un pointage puis envoie une capture nette au créneau suivant avant clôture, ses vues cumulées sont rattrapées par différentiel dans la limite du solde restant.',
    },
    {
      id: 'auto-close',
      title: '4. Clôture automatique à 100 % sur les {channelsCount} canaux & paiement exact',
      body: 'Dès que la somme des vues documentées/API (ou actions/budget validés) des participants atteint 100 % de l’objectif sur Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram ou Web, la campagne passe automatiquement en statut Terminée : zéro surplus impayé, chacun touche exactement ses gains validés jusqu’à la clôture.',
    },
  ],
  exampleTitle: 'Exemple concret ({sampleBudgetViews} vues sur 3 éditeurs · Statut WhatsApp) :',
  exampleBody: 'L’annonce vise {sampleBudgetViews} vues collectives (budget exemple {sampleBudget}). Pendant la fenêtre solidaire adaptative (18h pour 1–3j ; 24h pour 4+j), tant que l’Éditeur B ou C n’a pas encore soumis, l’Éditeur A reste temporairement limité à 60 % de l’objectif, laissant 40 % accessibles à B et C. Dès que les preuves cumulées de A + B + C atteignent 100 % de vues validées, l’annonce se clôture automatiquement et chacun reçoit le paiement exact de ses vues validées jusqu’à cet instant.',
};

export const DEFAULT_PAGE_COPIES: DynamicPageCopies = {
  contactHeroTitle: 'Une équipe humaine à votre écoute pour chaque campagne, retrait ou partenariat.',
  contactHeroSubtitle: 'Besoin d’aide pour lancer votre première campagne, calibrer votre audience ou configurer un compte Agence ? Contactez directement nos bureaux de {contactAddress} par téléphone, email ({contactEmail}) ou via le formulaire ci-dessous.',
  contactPhonesSubtitle: 'Appels directs et support commercial ({contactAddress}) & International',
  contactHoursSubtitle: 'Surveillance anti-fraude et suivi des liens actifs 24h/24, 7j/7',
  contactFormSubtitle: 'Votre demande est enregistrée et transmise en temps réel au service d’assistance ({contactEmail}).',
  aboutHeroBadge: 'À propos · {companyLegalName} · {siteName} V1',
  aboutHeroTitle: '{siteName} est la régie publicitaire multi-canaux développée et détenue par {companyLegalName}.',
  aboutHeroLead1: '{siteName} est la propriété intégrale de {companyLegalName}, groupe technologique qui conçoit et opère un écosystème complet de croissance digitale.',
  aboutHeroLead2: 'Notre mission avec {siteName} V1 est de permettre aux commerces locaux, aux marques et aux agences de diffuser leurs offres dans un cadre transparent, tout en offrant aux créateurs et éditeurs une monétisation juste, traçable et protégée par séquestre comptable.',
  aboutSlaTitle: 'Politique claire de traitement des retraits (SLA {withdrawalSla}) & Conditions de déblocage',
  aboutSlaBody: 'Les paiements s’effectuent uniquement pour les campagnes intégralement terminées et validées. {siteName} vise le versement de chaque retrait sous {withdrawalSla} ouvrées via Fast-Track ou 3 vagues quotidiennes. Ce délai peut excéder {withdrawalSla} si des suspicions de fraude ou des constats d’activité illégale déclenchent un contrôle approfondi. La gratuité ({withdrawalFeeGracePct} frais de retrait) s’applique exclusivement si le dépassement des {withdrawalSla} est la faute directe du traitement interne {siteName} — et jamais en cas de panne opérateur Mobile Money/bancaire, coordonnées erronées ou audit anti-fraude.',
  privacyHeroTitle: 'Politique de Confidentialité & Protection de la Vie Privée {siteName}',
  privacyHeroSubtitle: 'Votre confiance est le socle de notre réseau international. Découvrez exactement quelles données sont traitées, comment votre répertoire WhatsApp reste strictement privé sur votre appareil et comment exercer vos droits d’accès, d’export et de suppression ({privacyEmail}).',
  privacyBadges: [
    'Zéro revente de données',
    '{countriesCount}+ pays & indicatifs',
    'Comptes & retraits sécurisés',
    'Export JSON instantané',
  ],
  termsHeroBadge: '{companyLegalName} · Règles d’Écosystème',
  termsHeroVersionTag: 'Conditions V1.1 ({siteName} P3) · Éditeurs, Annonceurs & Agences',
  termsHeroTitle: 'Politique d’Utilisation & Conditions Générales {siteName}',
  termsHeroSubtitle: 'Un cadre contractuel clair, équilibré et transparent régissant l’utilisation de {siteName} par les Éditeurs & Influenceurs, les Annonceurs & Marques et les Agences Partenaires.',
};

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const val = JSON.parse(raw);
    return val && typeof val === 'object' ? (val as T) : fallback;
  } catch {
    return fallback;
  }
}

export function getDynamicLegalContent(): DynamicLegalContent {
  const map = loadSystemSettingsMap();
  const rawAntiMonopoly = safeParseJson<Partial<AntiMonopolyContent>>(map.legal_anti_monopoly, {});
  const rawPageCopies = safeParseJson<Partial<DynamicPageCopies>>(map.legal_page_copies, {});

  let privacyArticles = safeParseJson<PrivacyArticle[]>(map.legal_privacy_articles, DEFAULT_PRIVACY_ARTICLES);
  if (Array.isArray(privacyArticles) && !privacyArticles.some((a) => a.id === 'ai-studio-confidentialite')) {
    const studioArticle = DEFAULT_PRIVACY_ARTICLES.find((a) => a.id === 'ai-studio-confidentialite');
    if (studioArticle) privacyArticles = [...privacyArticles, studioArticle];
  }

  let advertiserRules = safeParseJson<LegalRuleItem[]>(map.legal_advertiser_rules, DEFAULT_ADVERTISER_RULES);
  if (Array.isArray(advertiserRules) && advertiserRules.length < DEFAULT_ADVERTISER_RULES.length) {
    const existingTitles = new Set(advertiserRules.map((r) => r.title.slice(0, 4)));
    const missing = DEFAULT_ADVERTISER_RULES.filter((r) => !existingTitles.has(r.title.slice(0, 4)));
    if (missing.length > 0) advertiserRules = [...advertiserRules, ...missing];
  }

  let agencyRules = safeParseJson<LegalRuleItem[]>(map.legal_agency_rules, DEFAULT_AGENCY_RULES);
  if (Array.isArray(agencyRules) && agencyRules.length < DEFAULT_AGENCY_RULES.length) {
    const existingTitles = new Set(agencyRules.map((r) => r.title.slice(0, 3)));
    const missing = DEFAULT_AGENCY_RULES.filter((r) => !existingTitles.has(r.title.slice(0, 3)));
    if (missing.length > 0) agencyRules = [...agencyRules, ...missing];
  }

  let universalRules = safeParseJson<UniversalRuleItem[]>(map.legal_universal_rules, DEFAULT_UNIVERSAL_RULES);
  if (Array.isArray(universalRules) && !universalRules.some((r) => r.id === 'ai-studio-protection')) {
    const studioRule = DEFAULT_UNIVERSAL_RULES.find((r) => r.id === 'ai-studio-protection');
    if (studioRule) universalRules = [...universalRules, studioRule];
  }

  let aboutPlatforms = safeParseJson<AboutPlatformItem[]>(map.about_platforms, DEFAULT_ABOUT_PLATFORMS);
  if (
    map.about_platforms &&
    map.about_platforms_v2_geniis_added !== 'true' &&
    Array.isArray(aboutPlatforms)
  ) {
    const hasGeniis = aboutPlatforms.some(
      (p) => p.id === 'geniis' || String(p.name || '').trim().toLowerCase() === 'geniis'
    );
    const geniisDefault = DEFAULT_ABOUT_PLATFORMS.find((p) => p.id === 'geniis');
    let nextPlatforms = [...aboutPlatforms];
    if (!hasGeniis && geniisDefault) {
      const whatsadsIdx = nextPlatforms.findIndex((p) => p.id === 'whatsads');
      if (whatsadsIdx >= 0) {
        nextPlatforms.splice(whatsadsIdx, 0, geniisDefault);
      } else {
        nextPlatforms.push(geniisDefault);
      }
      nextPlatforms = nextPlatforms.map((p, idx) => ({
        ...p,
        index: String(idx + 1).padStart(2, '0'),
      }));
    }
    aboutPlatforms = nextPlatforms;
    try {
      const db = getDb();
      const now = new Date().toISOString();
      const upsert = db.prepare(`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `);
      upsert.run('about_platforms', JSON.stringify(nextPlatforms), now);
      upsert.run('about_platforms_v2_geniis_added', 'true', now);
      invalidateSiteSettingsRamCache();
    } catch {
      // fallback safely in memory
    }
  }

  if (map.legal_docs_v2_geniis_group !== 'true') {
    let changedDocs = false;
    if (Array.isArray(privacyArticles)) {
      const respIdx = privacyArticles.findIndex((a) => a.id === 'responsable');
      const defResp = DEFAULT_PRIVACY_ARTICLES.find((a) => a.id === 'responsable');
      if (respIdx >= 0 && defResp && !JSON.stringify(privacyArticles[respIdx]).includes('Geniis')) {
        privacyArticles = privacyArticles.map((a, i) => (i === respIdx ? defResp : a));
        changedDocs = true;
      }
    }
    if (Array.isArray(universalRules)) {
      const scopeIdx = universalRules.findIndex((r) => r.id === 'scope');
      const defScope = DEFAULT_UNIVERSAL_RULES.find((r) => r.id === 'scope');
      if (scopeIdx >= 0 && defScope && !JSON.stringify(universalRules[scopeIdx]).includes('Geniis')) {
        universalRules = universalRules.map((r, i) => (i === scopeIdx ? defScope : r));
        changedDocs = true;
      }
    }
    try {
      const db = getDb();
      const now = new Date().toISOString();
      const upsert = db.prepare(`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `);
      if (changedDocs && map.legal_privacy_articles) {
        upsert.run('legal_privacy_articles', JSON.stringify(privacyArticles), now);
      }
      if (changedDocs && map.legal_universal_rules) {
        upsert.run('legal_universal_rules', JSON.stringify(universalRules), now);
      }
      upsert.run('legal_docs_v2_geniis_group', 'true', now);
      invalidateSiteSettingsRamCache();
    } catch {
      // ignore if DB read-only
    }
  }

  let publisherRules = safeParseJson<LegalRuleItem[]>(map.legal_publisher_rules, DEFAULT_PUBLISHER_RULES);
  let supportedChannels = safeParseJson<SupportedChannelItem[]>(map.about_supported_channels, DEFAULT_SUPPORTED_CHANNELS);

  if (map.legal_v3_no_genuis_reach_web_ads !== 'true') {
    const stripReach = (txt: string) =>
      txt
        .replace(/,\s*Genuis\s*Reach/gi, '')
        .replace(/Genuis\s*Reach\s*,\s*/gi, '')
        .replace(/\s*et\s*Genuis\s*Reach/gi, '')
        .replace(/Genuis\s*Reach/gi, '');

    if (Array.isArray(aboutPlatforms)) {
      aboutPlatforms = aboutPlatforms
        .filter((p) => p.id !== 'reach' && !/genuis\s*reach/i.test(String(p.name || '')))
        .map((p, idx) => {
          const defMatch = DEFAULT_ABOUT_PLATFORMS.find((d) => d.id === p.id);
          return defMatch
            ? { ...defMatch, index: String(idx + 1).padStart(2, '0') }
            : {
                ...p,
                index: String(idx + 1).padStart(2, '0'),
                description: stripReach(p.description),
                capabilities: Array.isArray(p.capabilities) ? p.capabilities.map(stripReach) : p.capabilities,
              };
        });
    }
    if (Array.isArray(privacyArticles)) {
      privacyArticles = privacyArticles.map((a) => ({
        ...a,
        summary: stripReach(a.summary),
        bullets: Array.isArray(a.bullets) ? a.bullets.map(stripReach) : a.bullets,
      }));
    }
    if (Array.isArray(universalRules)) {
      universalRules = universalRules.map((u) => ({
        ...u,
        text: stripReach(u.text),
      }));
    }
    if (Array.isArray(supportedChannels)) {
      const webIdx = supportedChannels.findIndex((c) => /sites web/i.test(c.name));
      const defWeb = DEFAULT_SUPPORTED_CHANNELS[DEFAULT_SUPPORTED_CHANNELS.length - 1];
      if (webIdx >= 0 && defWeb) {
        supportedChannels = supportedChannels.map((c, idx) => (idx === webIdx ? defWeb : c));
      }
    }
    if (Array.isArray(publisherRules) && !JSON.stringify(publisherRules).includes('Brand Safety')) {
      publisherRules = DEFAULT_PUBLISHER_RULES;
    }
    if (Array.isArray(advertiserRules) && !JSON.stringify(advertiserRules).includes('Brand Safety')) {
      advertiserRules = DEFAULT_ADVERTISER_RULES;
    }

    try {
      const db = getDb();
      const now = new Date().toISOString();
      const upsert = db.prepare(`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `);
      if (map.about_platforms) upsert.run('about_platforms', JSON.stringify(aboutPlatforms), now);
      if (map.legal_privacy_articles) upsert.run('legal_privacy_articles', JSON.stringify(privacyArticles), now);
      if (map.legal_universal_rules) upsert.run('legal_universal_rules', JSON.stringify(universalRules), now);
      if (map.about_supported_channels) upsert.run('about_supported_channels', JSON.stringify(supportedChannels), now);
      if (map.legal_publisher_rules) upsert.run('legal_publisher_rules', JSON.stringify(publisherRules), now);
      if (map.legal_advertiser_rules) upsert.run('legal_advertiser_rules', JSON.stringify(advertiserRules), now);
      upsert.run('legal_v3_no_genuis_reach_web_ads', 'true', now);
      invalidateSiteSettingsRamCache();
    } catch {
      // ignore if DB read-only
    }
  }

  return {
    privacyArticles,
    publisherRules,
    advertiserRules,
    agencyRules,
    tenClauses: safeParseJson<TenClauseItem[]>(map.legal_ten_clauses, DEFAULT_TEN_CLAUSES),
    aboutPlatforms,
    architecturePillars: safeParseJson<ArchitecturePillarItem[]>(map.about_architecture_pillars, DEFAULT_ARCHITECTURE_PILLARS),
    supportedChannels,
    privacySteps: safeParseJson<PrivacyStepItem[]>(map.legal_privacy_steps, DEFAULT_PRIVACY_STEPS),
    universalRules,
    antiMonopoly: {
      ...DEFAULT_ANTI_MONOPOLY,
      ...rawAntiMonopoly,
      items: Array.isArray(rawAntiMonopoly.items) && rawAntiMonopoly.items.length > 0
        ? rawAntiMonopoly.items
        : DEFAULT_ANTI_MONOPOLY.items,
    },
    pageCopies: {
      ...DEFAULT_PAGE_COPIES,
      ...rawPageCopies,
      privacyBadges: Array.isArray(rawPageCopies.privacyBadges) && rawPageCopies.privacyBadges.length > 0
        ? rawPageCopies.privacyBadges
        : DEFAULT_PAGE_COPIES.privacyBadges,
    },
  };
}

export function saveDynamicLegalContent(
  payload: Partial<DynamicLegalContent>,
  options?: { markAdminCustomized?: boolean }
): DynamicLegalContent {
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

  if (Array.isArray(payload.privacyArticles)) {
    setKey('legal_privacy_articles', JSON.stringify(payload.privacyArticles));
  }
  if (Array.isArray(payload.publisherRules)) {
    setKey('legal_publisher_rules', JSON.stringify(payload.publisherRules));
  }
  if (Array.isArray(payload.advertiserRules)) {
    setKey('legal_advertiser_rules', JSON.stringify(payload.advertiserRules));
  }
  if (Array.isArray(payload.agencyRules)) {
    setKey('legal_agency_rules', JSON.stringify(payload.agencyRules));
  }
  if (Array.isArray(payload.tenClauses)) {
    setKey('legal_ten_clauses', JSON.stringify(payload.tenClauses));
  }
  if (Array.isArray(payload.aboutPlatforms)) {
    setKey('about_platforms', JSON.stringify(payload.aboutPlatforms));
  }
  if (Array.isArray(payload.architecturePillars)) {
    setKey('about_architecture_pillars', JSON.stringify(payload.architecturePillars));
  }
  if (Array.isArray(payload.supportedChannels)) {
    setKey('about_supported_channels', JSON.stringify(payload.supportedChannels));
  }
  if (Array.isArray(payload.privacySteps)) {
    setKey('legal_privacy_steps', JSON.stringify(payload.privacySteps));
  }
  if (Array.isArray(payload.universalRules)) {
    setKey('legal_universal_rules', JSON.stringify(payload.universalRules));
  }
  if (payload.antiMonopoly && typeof payload.antiMonopoly === 'object') {
    setKey('legal_anti_monopoly', JSON.stringify(payload.antiMonopoly));
  }
  if (payload.pageCopies && typeof payload.pageCopies === 'object') {
    setKey('legal_page_copies', JSON.stringify(payload.pageCopies));
  }

  if (shouldLock && modifiedKeys.length > 0) {
    markSettingsAdminCustomized(modifiedKeys);
  }
  invalidateSiteSettingsRamCache();

  return getDynamicLegalContent();
}

export function interpolateLegalTokens(
  text: string,
  tokens: Record<string, string | number | undefined | null>
): string {
  if (!text) return '';
  let result = text;
  for (const [key, val] of Object.entries(tokens)) {
    if (val !== undefined && val !== null) {
      result = result.split(`{${key}}`).join(String(val));
    }
  }
  return result;
}

