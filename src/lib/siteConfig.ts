import { useEffect, useState } from 'react';
import { apiRequest } from './api.ts';
import { initDefaultThemeIfUnset } from './theme.ts';
import { COUNTRY_PREFIX_CATALOG } from './targetingCatalog.ts';
import { SUPPORTED_CURRENCIES } from './formatters.ts';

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
  privacySteps?: PrivacyStepItem[];
  universalRules?: UniversalRuleItem[];
  antiMonopoly?: AntiMonopolyContent;
  pageCopies?: DynamicPageCopies;
}

export interface PublicTrustMetrics {
  ledgerBalanced: boolean;
  ledgerTransactionsCount: number;
  fraudBlockedCount: number;
  activeChannelsCount: number;
  campaignsTotal: number;
  zeroContactExport: boolean;
  supportedCountriesCount?: number;
  supportedCurrenciesList?: string;
  billingModelsCount?: number;
  supportedChannelsCount?: number;
}

export type FaqCategory = 'general' | 'advertiser' | 'publisher' | 'agency';

export interface PublicFaqItem {
  id: string;
  category: FaqCategory;
  question: string;
  answer: string;
  tags: string;
  sortOrder: number;
}

export interface ResolvedPublicPricingSnapshot {
  countryCode: string;
  countryName: string;
  currency: string;
  currencySymbol: string;
  minorFactor: 1 | 100;
  minCpvMinor: number;
  minCpmMinor: number;
  minPublisherNetCpvMinor: number;
  minCpcMinor: number;
  minCpdMinor: number;
  promoMinPayoutMinor: number;
  standardMinPayoutMinor: number;
  fastTrackMaxMinor: number;
  sampleBudgetMinor: number;
  sampleBudgetViews: number;
  formatted: {
    minCpv: string;
    minCpm: string;
    minPublisherNetCpv: string;
    minCpc: string;
    minCpd: string;
    promoMinPayout: string;
    standardMinPayout: string;
    fastTrackMax: string;
    sampleBudget: string;
  };
  pricingSource: 'country_rule' | 'currency_policy';
  publisherNetBps: number;
}

export const DEFAULT_SITE_CONFIG: PublicSiteConfig = {
  siteName: 'WhatsAds',
  siteTagline: 'Une plateforme du groupe Genuis Box',
  siteDescription:
    'Plateforme publicitaire internationale multi-devises : connectez marques, commerçants locaux, créateurs et agences sur WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram et web avec résultats mesurés et paiements protégés.',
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
  robotsTxt: 'User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /ws/\nSitemap: /sitemap.xml',
  defaultThemeMode: 'light',
  aboutHeroImageUrl: '/src/assets/images/african_corporate_team_1795994884519.jpg',
  bankTransferAccountHolder: 'GROUPE GENUIS BOX SARL',
  bankTransferBankName: 'BOA / ECOBANK BÉNIN',
  bankTransferIban: 'BJ061 01001 001234567890 12',
  bankTransferSwift: 'ECOCBJBJ',
};

const DEFAULT_TRUST_METRICS: PublicTrustMetrics = {
  ledgerBalanced: true,
  ledgerTransactionsCount: 0,
  fraudBlockedCount: 0,
  activeChannelsCount: 0,
  campaignsTotal: 0,
  zeroContactExport: true,
  supportedCountriesCount: COUNTRY_PREFIX_CATALOG.length,
  supportedCurrenciesList: SUPPORTED_CURRENCIES.map((c) => c.code).join(', '),
  billingModelsCount: 8,
  supportedChannelsCount: 8,
};

const DEFAULT_PRICING_SNAPSHOT: ResolvedPublicPricingSnapshot = {
  countryCode: 'BJ',
  countryName: 'Bénin',
  currency: 'XOF',
  currencySymbol: 'FCFA',
  minorFactor: 1,
  minCpvMinor: 2.5,
  minCpmMinor: 2500,
  minPublisherNetCpvMinor: 1,
  minCpcMinor: 25,
  minCpdMinor: 2500,
  promoMinPayoutMinor: 500,
  standardMinPayoutMinor: 2500,
  fastTrackMaxMinor: 50000,
  sampleBudgetMinor: 25000,
  sampleBudgetViews: 10000,
  formatted: {
    minCpv: '2,5 FCFA',
    minCpm: '2 500 FCFA',
    minPublisherNetCpv: '1 FCFA',
    minCpc: '25 FCFA',
    minCpd: '2 500 FCFA',
    promoMinPayout: '500 FCFA',
    standardMinPayout: '2 500 FCFA',
    fastTrackMax: '50 000 FCFA',
    sampleBudget: '25 000 FCFA',
  },
  pricingSource: 'currency_policy',
  publisherNetBps: 4850,
};

const PUBLIC_SNAPSHOT_STORAGE_KEY = 'whatsads_public_snapshot_v1';

let cachedSummaryBoot: { publishersCount: number; activeCampaignsCount: number; validatedEventsCount: number } | null = null;
let cachedConfig: PublicSiteConfig = DEFAULT_SITE_CONFIG;
let cachedTrust: PublicTrustMetrics = DEFAULT_TRUST_METRICS;
let cachedFaqs: PublicFaqItem[] = [];
let cachedPricing: ResolvedPublicPricingSnapshot = DEFAULT_PRICING_SNAPSHOT;
let cachedLegalContent: DynamicLegalContent | null = null;
let hasLoadedOnce = false;
let lastConfigFetchedAt = 0;
const SITE_CONFIG_COOLDOWN_MS = 3 * 60_000;
let inFlightFetch: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function getBootSummarySnapshot() {
  return cachedSummaryBoot;
}

// Hydrate instant SSR boot payload or offline snapshot when available
if (typeof window !== 'undefined') {
  try {
    const boot = (window as unknown as {
      __WHATSADS_BOOT__?: {
        config?: Partial<PublicSiteConfig>;
        faqs?: PublicFaqItem[];
        summary?: { publishersCount: number; activeCampaignsCount: number; validatedEventsCount: number };
      };
    }).__WHATSADS_BOOT__;
    if (boot?.config) {
      cachedConfig = { ...DEFAULT_SITE_CONFIG, ...boot.config };
    }
    if (Array.isArray(boot?.faqs) && boot.faqs.length > 0) {
      cachedFaqs = boot.faqs;
    }
    if (boot?.summary) {
      cachedSummaryBoot = boot.summary;
    }

    const rawSnapshot = window.localStorage.getItem(PUBLIC_SNAPSHOT_STORAGE_KEY);
    if (rawSnapshot) {
      const parsed = JSON.parse(rawSnapshot) as {
        config?: Partial<PublicSiteConfig>;
        trust?: Partial<PublicTrustMetrics>;
        faqs?: PublicFaqItem[];
        pricing?: ResolvedPublicPricingSnapshot;
        legalContent?: DynamicLegalContent;
      };
      if (!boot?.config && parsed.config) {
        cachedConfig = { ...DEFAULT_SITE_CONFIG, ...parsed.config };
      }
      if (parsed.trust) {
        cachedTrust = { ...DEFAULT_TRUST_METRICS, ...parsed.trust };
      }
      if (!boot?.faqs?.length && Array.isArray(parsed.faqs)) {
        cachedFaqs = parsed.faqs;
      }
      if (parsed.pricing?.formatted?.minCpv) {
        cachedPricing = parsed.pricing;
      }
      if (parsed.legalContent) {
        cachedLegalContent = parsed.legalContent;
      }
    }
  } catch {
    // Ignore corrupted storage
  }
}

function savePublicSnapshot(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      PUBLIC_SNAPSHOT_STORAGE_KEY,
      JSON.stringify({
        config: cachedConfig,
        trust: cachedTrust,
        faqs: cachedFaqs,
        pricing: cachedPricing,
        legalContent: cachedLegalContent,
        savedAt: Date.now(),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

function notifyListeners() {
  for (const fn of listeners) fn();
}

function upsertMeta(attr: 'name' | 'property', key: string, content: string) {
  if (typeof document === 'undefined' || !content) return;
  let el = document.head.querySelector(`meta[${attr}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel: string, href: string) {
  if (typeof document === 'undefined' || !href) return;
  let el = document.head.querySelector(`link[rel="${rel}"]`) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function applySiteConfigToDocument(cfg: PublicSiteConfig, faqs: PublicFaqItem[] = cachedFaqs): void {
  if (typeof document === 'undefined') return;

  if (cfg.seoTitle) {
    document.title = cfg.seoTitle;
  }

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const canonical = cfg.seoCanonicalUrl || (typeof window !== 'undefined' ? window.location.origin + window.location.pathname : '');
  const resolveUrl = (u: string) => (u.startsWith('/') && origin ? `${origin}${u}` : u);

  upsertMeta('name', 'description', cfg.seoDescription || cfg.siteDescription);
  upsertMeta('name', 'keywords', cfg.seoKeywords);
  upsertMeta('name', 'author', cfg.seoAuthor || cfg.companyLegalName || cfg.siteName);
  upsertMeta('name', 'robots', cfg.seoRobotsMeta || 'index, follow');

  if (canonical) {
    upsertLink('canonical', canonical);
    upsertMeta('property', 'og:url', canonical);
  }

  if (cfg.siteFaviconUrl) {
    upsertLink('icon', cfg.siteFaviconUrl);
    upsertLink('apple-touch-icon', cfg.siteFaviconUrl);
  }

  upsertMeta('property', 'og:site_name', cfg.siteName || 'WhatsAds');
  upsertMeta('property', 'og:title', cfg.ogTitle || cfg.seoTitle);
  upsertMeta('property', 'og:description', cfg.ogDescription || cfg.seoDescription);
  upsertMeta('property', 'og:image', resolveUrl(cfg.ogImageUrl || cfg.siteLogoUrl));

  upsertMeta('name', 'twitter:card', cfg.twitterCard || 'summary_large_image');
  upsertMeta('name', 'twitter:title', cfg.ogTitle || cfg.seoTitle);
  upsertMeta('name', 'twitter:description', cfg.ogDescription || cfg.seoDescription);
  upsertMeta('name', 'twitter:image', resolveUrl(cfg.ogImageUrl || cfg.siteLogoUrl));
  if (cfg.twitterSite) {
    upsertMeta('name', 'twitter:site', cfg.twitterSite);
  }

  // Safe Schema.org JSON-LD via textContent (never raw HTML injection)
  const existingLd = document.getElementById('whatsads-jsonld');
  if (cfg.schemaJsonLdEnabled) {
    const ldScript = existingLd || document.createElement('script');
    ldScript.id = 'whatsads-jsonld';
    ldScript.setAttribute('type', 'application/ld+json');
    ldScript.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'Organization',
          name: cfg.siteName || 'WhatsAds',
          description: cfg.seoDescription || cfg.siteDescription,
          url: canonical || undefined,
          logo: resolveUrl(cfg.siteLogoUrl),
          email: cfg.contactEmail,
          telephone: cfg.contactPhonePrimary,
          address: {
            '@type': 'PostalAddress',
            addressLocality: cfg.contactAddress || 'Cotonou',
            addressCountry: 'BJ',
          },
          parentOrganization: {
            '@type': 'Organization',
            name: cfg.companyLegalName || cfg.siteName,
          },
        },
        {
          '@type': 'WebApplication',
          name: cfg.siteName || 'WhatsAds',
          applicationCategory: 'BusinessApplication',
          operatingSystem: 'Web, Android, iOS',
          description: cfg.seoDescription || cfg.siteDescription,
          url: canonical || undefined,
          inLanguage: ['fr', 'en', 'es', 'pt'],
          publisher: {
            '@type': 'Organization',
            name: cfg.companyLegalName || 'GROUPE GENUIS BOX SARL',
          },
        },
      ],
    });
    if (!existingLd) {
      document.head.appendChild(ldScript);
    }
  } else if (existingLd) {
    existingLd.remove();
  }

  // Safe FAQPage Schema.org JSON-LD via textContent
  const existingFaqLd = document.getElementById('whatsads-faq-jsonld');
  if (cfg.schemaJsonLdEnabled && faqs.length > 0) {
    const faqScript = existingFaqLd || document.createElement('script');
    faqScript.id = 'whatsads-faq-jsonld';
    faqScript.setAttribute('type', 'application/ld+json');
    faqScript.textContent = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: faqs.slice(0, 20).map((f) => ({
        '@type': 'Question',
        name: f.question,
        acceptedAnswer: {
          '@type': 'Answer',
          text: f.answer,
        },
      })),
    });
    if (!existingFaqLd) {
      document.head.appendChild(faqScript);
    }
  } else if (existingFaqLd) {
    existingFaqLd.remove();
  }

  // Strictly validated Google Analytics 4 injection (once per measurement ID)
  if (cfg.googleAnalyticsId && /^G-[A-Z0-9]{4,20}$/i.test(cfg.googleAnalyticsId)) {
    const gaId = cfg.googleAnalyticsId.toUpperCase();
    const scriptId = `whatsads-ga4-${gaId}`;
    if (!document.getElementById(scriptId)) {
      const s = document.createElement('script');
      s.id = scriptId;
      s.async = true;
      s.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(gaId)}`;
      document.head.appendChild(s);

      const w = window as unknown as { dataLayer?: unknown[]; gtag?: (...args: unknown[]) => void };
      w.dataLayer = w.dataLayer || [];
      if (!w.gtag) {
        w.gtag = function gtag(...args: unknown[]) {
          w.dataLayer?.push(args);
        };
      }
      w.gtag('js', new Date());
      w.gtag('config', gaId, { anonymize_ip: true });
    }
  }

  // Strictly validated Google Tag Manager injection (once per container ID)
  if (cfg.googleTagManagerId && /^GTM-[A-Z0-9]{4,16}$/i.test(cfg.googleTagManagerId)) {
    const gtmId = cfg.googleTagManagerId.toUpperCase();
    const gtmScriptId = `whatsads-gtm-${gtmId}`;
    if (!document.getElementById(gtmScriptId)) {
      const w = window as unknown as { dataLayer?: Array<Record<string, unknown>> };
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({ 'gtm.start': Date.now(), event: 'gtm.js' });
      const gtmScript = document.createElement('script');
      gtmScript.id = gtmScriptId;
      gtmScript.async = true;
      gtmScript.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(gtmId)}`;
      document.head.appendChild(gtmScript);
    }
  }
}

export function getBrowserGeoHints(): { tz: string; locale: string } {
  if (typeof window === 'undefined') return { tz: '', locale: '' };
  let tz = '';
  try {
    tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    tz = '';
  }
  const locale = typeof navigator !== 'undefined' ? navigator.language || '' : '';
  return { tz, locale };
}

export async function refreshSiteConfig(
  force = false,
  opts?: { country?: string; currency?: string }
): Promise<void> {
  if (inFlightFetch && !force) return inFlightFetch;
  if (
    !force &&
    !opts?.country &&
    !opts?.currency &&
    hasLoadedOnce &&
    Date.now() - lastConfigFetchedAt < SITE_CONFIG_COOLDOWN_MS
  ) {
    return;
  }
  const params = new URLSearchParams();
  if (opts?.country) {
    params.set('country', opts.country.toUpperCase());
  }
  const { tz, locale } = getBrowserGeoHints();
  if (tz) params.set('tz', tz);
  if (locale) params.set('locale', locale);
  const explicitCurrency =
    opts?.currency ||
    (typeof window !== 'undefined' ? window.localStorage.getItem('whatsads_user_preferred_currency') || '' : '');
  if (explicitCurrency) {
    params.set('currency', explicitCurrency.toUpperCase());
  }
  const alreadyDetectedCountry =
    typeof window !== 'undefined' ? window.localStorage.getItem('whatsads_detected_country') : null;
  if (!force && !opts?.country && (hasLoadedOnce || Boolean(alreadyDetectedCountry))) {
    params.set('skipExternal', '1');
  }
  const qs = params.toString();
  const url = qs ? `/api/v1/public/site-config?${qs}` : '/api/v1/public/site-config';
  inFlightFetch = apiRequest<{
    config: PublicSiteConfig;
    trust?: PublicTrustMetrics;
    faqs?: PublicFaqItem[];
    pricing?: ResolvedPublicPricingSnapshot;
    legalContent?: DynamicLegalContent;
    detectedLanguage?: string;
    billingGeo?: { countryCode?: string; detectedLanguage?: string };
  }>(url)
    .then((res) => {
      if (Array.isArray(res?.faqs)) {
        cachedFaqs = res.faqs;
      }
      if (res?.pricing?.formatted?.minCpv) {
        cachedPricing = res.pricing;
      }
      if (res?.legalContent) {
        cachedLegalContent = res.legalContent;
      }
      if (res?.config) {
        cachedConfig = { ...DEFAULT_SITE_CONFIG, ...res.config };
        if (cachedConfig.defaultThemeMode) {
          initDefaultThemeIfUnset(cachedConfig.defaultThemeMode);
        }
        applySiteConfigToDocument(cachedConfig, cachedFaqs);
      }
      if (res?.trust) {
        cachedTrust = { ...DEFAULT_TRUST_METRICS, ...res.trust };
      }
      const detectedLang = res?.detectedLanguage || res?.billingGeo?.detectedLanguage;
      const detectedCountry = res?.billingGeo?.countryCode || res?.pricing?.countryCode;
      if (typeof window !== 'undefined' && (detectedLang || detectedCountry)) {
        try {
          if (detectedLang) window.localStorage.setItem('whatsads_detected_lang', detectedLang);
          if (detectedCountry) window.localStorage.setItem('whatsads_detected_country', detectedCountry);
        } catch {}
        window.dispatchEvent(
          new CustomEvent('whatsads:geo_detected', {
            detail: { detectedLanguage: detectedLang, countryCode: detectedCountry },
          })
        );
      }
      hasLoadedOnce = true;
      lastConfigFetchedAt = Date.now();
      savePublicSnapshot();
      notifyListeners();
    })
    .catch(() => {
      hasLoadedOnce = true;
    })
    .finally(() => {
      inFlightFetch = null;
    });
  return inFlightFetch;
}

export function setSiteConfigSnapshot(next: Partial<PublicSiteConfig>): void {
  cachedConfig = { ...cachedConfig, ...next };
  applySiteConfigToDocument(cachedConfig, cachedFaqs);
  savePublicSnapshot();
  notifyListeners();
}

export async function refreshLegalContent(): Promise<DynamicLegalContent | null> {
  try {
    const res = await apiRequest<{ content: DynamicLegalContent }>('/api/v1/public/legal-content');
    if (res?.content) {
      cachedLegalContent = res.content;
      savePublicSnapshot();
      notifyListeners();
      return cachedLegalContent;
    }
  } catch {
    // non-blocking
  }
  return cachedLegalContent;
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

export function buildLegalTokens(
  config: PublicSiteConfig,
  pricing: ResolvedPublicPricingSnapshot,
  trust?: PublicTrustMetrics | null,
  legalContent?: DynamicLegalContent | null
): Record<string, string | number> {
  const siteName = config.siteName;
  const companyLegalName = config.companyLegalName || config.siteName;
  const contactEmail = config.contactEmail;
  const privacyEmail = config.contactPrivacyEmail || config.contactEmail;
  const legalEmail = config.contactLegalEmail || config.contactEmail;
  const countriesCount = trust?.supportedCountriesCount || COUNTRY_PREFIX_CATALOG.length;
  const supportedCurrencies =
    trust?.supportedCurrenciesList || SUPPORTED_CURRENCIES.map((c) => c.code).join(', ');
  const channelsCount =
    trust?.supportedChannelsCount || legalContent?.supportedChannels?.length || 8;
  const billingModelsCount = trust?.billingModelsCount || 8;

  return {
    siteName,
    companyLegalName,
    developerCreditName: config.developerCreditName || companyLegalName,
    contactAddress: config.contactAddress,
    contactEmail,
    contactPhone: config.contactPhonePrimary,
    contactPhoneSecondary: config.contactPhoneSecondary,
    contactWhatsapp: config.contactWhatsapp || config.contactPhonePrimary,
    contactHours: config.contactHours,
    privacyEmail,
    legalEmail,
    slaResponseTime: config.supportSlaResponseTime,
    directLineResponseTime: config.directLineResponseTime,
    withdrawalSla: config.withdrawalSlaLabel || '24h',
    withdrawalFeeGracePct: config.withdrawalFeeGracePct || '0 %',
    minCpv: pricing.formatted.minCpv,
    minCpm: pricing.formatted.minCpm,
    minCpc: pricing.formatted.minCpc,
    minCpd: pricing.formatted.minCpd,
    sampleBudget: pricing.formatted.sampleBudget,
    sampleBudgetViews: Number(pricing.sampleBudgetViews || 10000).toLocaleString('fr-FR'),
    currency: pricing.currencySymbol || pricing.currency,
    countriesCount,
    supportedCurrencies,
    channelsCount,
    billingModelsCount,
    year: new Date().getFullYear(),
  };
}

export function useSiteConfig(): {
  config: PublicSiteConfig;
  trust: PublicTrustMetrics;
  faqs: PublicFaqItem[];
  pricing: ResolvedPublicPricingSnapshot;
  legalContent: DynamicLegalContent | null;
} {
  const [, setTick] = useState(0);

  useEffect(() => {
    const onUpdate = () => setTick((v) => v + 1);
    const onCurrencyChanged = (e: Event) => {
      const curr = (e as CustomEvent<{ currency?: string }>)?.detail?.currency;
      void refreshSiteConfig(true, curr ? { currency: curr } : undefined);
    };
    listeners.add(onUpdate);
    if (typeof window !== 'undefined') {
      window.addEventListener('whatsads:currency_changed', onCurrencyChanged);
    }
    if (!hasLoadedOnce) {
      void refreshSiteConfig();
    }
    return () => {
      listeners.delete(onUpdate);
      if (typeof window !== 'undefined') {
        window.removeEventListener('whatsads:currency_changed', onCurrencyChanged);
      }
    };
  }, []);

  return { config: cachedConfig, trust: cachedTrust, faqs: cachedFaqs, pricing: cachedPricing, legalContent: cachedLegalContent };
}

export type BehavioralEventType =
  | 'pageview'
  | 'page_leave'
  | 'web_vitals'
  | 'service_view'
  | 'creator_showcase_view'
  | 'badge_embed'
  | 'funnel_step'
  | 'contact_submit'
  | 'auth_view'
  | 'cta_click'
  | 'faq_open'
  | 'faq_miss'
  | 'action';

export interface BehavioralTrackParams {
  eventType: BehavioralEventType;
  pagePath: string;
  serviceTag?: string;
  previousPath?: string;
  durationMs?: number;
  scrollDepth?: number;
  lcpMs?: number;
  inpMs?: number;
  clsScore?: number;
  ttfbMs?: number;
  userRole?: string;
  actionLabel?: string;
  actionCategory?: string;
  actionTarget?: string;
  metadata?: Record<string, unknown>;
  useBeacon?: boolean;
}

const VISITOR_ID_STORAGE_KEY = 'whatsads_visitor_id';
const VISITOR_FIRST_SEEN_KEY = 'whatsads_visitor_first_seen';
const VISITOR_COUNT_STORAGE_KEY = 'whatsads_visitor_visits_count';
const VISITOR_LAST_ACTIVITY_KEY = 'whatsads_visitor_last_activity';
const VISIT_SESSION_STORAGE_KEY = 'whatsads_visit_session_id';

function generateLocalClientId(prefix: string): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `${prefix}_${crypto.randomUUID().replace(/-/g, '')}`;
    }
  } catch {
    // ignore
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

export function getOrCreateVisitorIdentity(): {
  visitorId: string;
  visitSessionId: string;
  isReturning: boolean;
  visitCount: number;
} {
  if (typeof window === 'undefined') {
    return { visitorId: 'ssr_visitor', visitSessionId: 'ssr_session', isReturning: false, visitCount: 1 };
  }
  try {
    const now = Date.now();
    let visitorId = window.localStorage.getItem(VISITOR_ID_STORAGE_KEY) || '';
    let firstSeen = window.localStorage.getItem(VISITOR_FIRST_SEEN_KEY) || '';
    let visitCount = Number(window.localStorage.getItem(VISITOR_COUNT_STORAGE_KEY) || '0') || 0;
    const lastActivityMs = Number(window.localStorage.getItem(VISITOR_LAST_ACTIVITY_KEY) || '0') || 0;

    let visitSessionId = window.sessionStorage.getItem(VISIT_SESSION_STORAGE_KEY) || '';
    const sessionTimedOut = lastActivityMs > 0 && now - lastActivityMs > 30 * 60 * 1000;

    if (!visitorId) {
      visitorId = generateLocalClientId('vis');
      firstSeen = new Date(now).toISOString();
      visitCount = 1;
      visitSessionId = generateLocalClientId('sess');
      window.localStorage.setItem(VISITOR_ID_STORAGE_KEY, visitorId);
      window.localStorage.setItem(VISITOR_FIRST_SEEN_KEY, firstSeen);
      window.localStorage.setItem(VISITOR_COUNT_STORAGE_KEY, '1');
      window.sessionStorage.setItem(VISIT_SESSION_STORAGE_KEY, visitSessionId);
    } else if (!visitSessionId || sessionTimedOut) {
      visitSessionId = generateLocalClientId('sess');
      visitCount = Math.max(1, visitCount + 1);
      window.localStorage.setItem(VISITOR_COUNT_STORAGE_KEY, String(visitCount));
      window.sessionStorage.setItem(VISIT_SESSION_STORAGE_KEY, visitSessionId);
    } else if (visitCount <= 0) {
      visitCount = 1;
      window.localStorage.setItem(VISITOR_COUNT_STORAGE_KEY, '1');
    }

    window.localStorage.setItem(VISITOR_LAST_ACTIVITY_KEY, String(now));
    const ageHours = firstSeen ? (now - new Date(firstSeen).getTime()) / 3_600_000 : 0;
    const isReturning = visitCount > 1 || ageHours >= 1;
    return { visitorId, visitSessionId, isReturning, visitCount };
  } catch {
    return {
      visitorId: generateLocalClientId('vis'),
      visitSessionId: generateLocalClientId('sess'),
      isReturning: false,
      visitCount: 1,
    };
  }
}

const GENIIS_SESSION_ORIGIN_KEY = 'whatsads_geniis_origin_session';

function readUtmParams(): { utmSource?: string; utmMedium?: string; utmCampaign?: string } {
  if (typeof window === 'undefined') return {};
  try {
    const sp = new URLSearchParams(window.location.search);
    let utmSource = sp.get('utm_source')?.trim() || undefined;
    const utmMedium = sp.get('utm_medium')?.trim() || undefined;
    const utmCampaign = sp.get('utm_campaign')?.trim() || undefined;
    const refLower = String(typeof document !== 'undefined' ? document.referrer || '' : '').toLowerCase();
    const pathLower = String(window.location.pathname || '').toLowerCase();

    if (
      (utmSource && utmSource.toLowerCase().includes('geniis')) ||
      refLower.includes('geniis') ||
      pathLower.startsWith('/bridge/')
    ) {
      window.sessionStorage.setItem(GENIIS_SESSION_ORIGIN_KEY, utmSource || 'geniis');
      if (!utmSource) utmSource = 'geniis';
    } else if (!utmSource) {
      const remembered = window.sessionStorage.getItem(GENIIS_SESSION_ORIGIN_KEY);
      if (remembered) utmSource = remembered;
    }

    return { utmSource, utmMedium, utmCampaign };
  } catch {
    return {};
  }
}

function forwardSafeEventToGtag(params: BehavioralTrackParams): void {
  if (typeof window === 'undefined') return;
  const w = window as unknown as { gtag?: (...args: unknown[]) => void };
  if (typeof w.gtag !== 'function') return;

  try {
    if (params.eventType === 'pageview') {
      w.gtag('event', 'page_view', {
        page_path: params.pagePath,
        page_location: window.location.href,
      });
    } else if (params.eventType === 'page_leave') {
      w.gtag('event', 'whatsads_engagement', {
        page_path: params.pagePath,
        engagement_time_msec: params.durationMs ?? 0,
        scroll_depth_pct: params.scrollDepth ?? 0,
      });
    } else if (params.eventType === 'web_vitals') {
      w.gtag('event', 'whatsads_cwv', {
        page_path: params.pagePath,
        lcp_ms: params.lcpMs,
        inp_ms: params.inpMs,
        cls_score: params.clsScore,
        ttfb_ms: params.ttfbMs,
      });
    } else if (params.eventType === 'contact_submit') {
      w.gtag('event', 'generate_lead', { page_path: params.pagePath });
    } else if (params.eventType === 'cta_click' || params.eventType === 'faq_open' || params.eventType === 'service_view' || params.eventType === 'action') {
      w.gtag('event', params.eventType, {
        page_path: params.pagePath,
        service_tag: params.serviceTag,
        action_label: params.actionLabel,
      });
    }
  } catch {
    // Non-blocking gtag forwarding
  }
}

const pendingTelemetryBatch: Array<Record<string, unknown>> = [];
let telemetryFlushTimer: number | null = null;

export function flushTelemetryBatch(useKeepalive = false): void {
  if (telemetryFlushTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(telemetryFlushTimer);
    telemetryFlushTimer = null;
  }
  if (pendingTelemetryBatch.length === 0) return;
  const events = pendingTelemetryBatch.splice(0, 25);
  const body = events.length === 1 ? events[0] : { events };

  if (useKeepalive && typeof window !== 'undefined') {
    try {
      const jsonBody = JSON.stringify(body);
      if (typeof fetch === 'function') {
        fetch('/api/v1/public/analytics/track', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: jsonBody,
          keepalive: true,
          credentials: 'same-origin',
        }).catch(() => {});
        return;
      }
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        navigator.sendBeacon(
          '/api/v1/public/analytics/track',
          new Blob([jsonBody], { type: 'application/json' })
        );
        return;
      }
    } catch {
      // fall through
    }
  }

  apiRequest('/api/v1/public/analytics/track', {
    method: 'POST',
    offlineQueueable: !useKeepalive,
    offlineLabel: 'Mesure analytique',
    body,
  }).catch(() => {});
}

export function trackBehaviorEvent(params: BehavioralTrackParams): void {
  forwardSafeEventToGtag(params);
  if (!cachedConfig.genuisAnalyticsEnabled) return;

  let timezone: string | undefined;
  try {
    timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    timezone = undefined;
  }
  const utm = readUtmParams();
  const identity = getOrCreateVisitorIdentity();

  const payload: Record<string, unknown> = {
    eventType: params.eventType,
    pagePath: params.pagePath,
    referrer: typeof document !== 'undefined' ? document.referrer : '',
    timezone,
    serviceTag: params.serviceTag,
    previousPath: params.previousPath,
    durationMs: params.durationMs,
    scrollDepth: params.scrollDepth,
    lcpMs: params.lcpMs,
    inpMs: params.inpMs,
    clsScore: params.clsScore,
    ttfbMs: params.ttfbMs,
    userRole: params.userRole,
    visitorId: identity.visitorId,
    visitSessionId: identity.visitSessionId,
    isReturning: identity.isReturning,
    visitCount: identity.visitCount,
    actionLabel: params.actionLabel,
    actionCategory: params.actionCategory,
    actionTarget: params.actionTarget,
    metadata: params.metadata,
    ...utm,
  };

  pendingTelemetryBatch.push(payload);
  if (pendingTelemetryBatch.length > 60) {
    pendingTelemetryBatch.splice(0, pendingTelemetryBatch.length - 60);
  }

  if (params.useBeacon) {
    flushTelemetryBatch(true);
    return;
  }

  const urgent = params.eventType === 'contact_submit' || params.eventType === 'auth_view';
  if (urgent || pendingTelemetryBatch.length >= 12) {
    flushTelemetryBatch(false);
    return;
  }

  if (typeof window !== 'undefined' && telemetryFlushTimer === null) {
    telemetryFlushTimer = window.setTimeout(() => {
      telemetryFlushTimer = null;
      flushTelemetryBatch(false);
    }, 8_000);
  }
}

export function trackUserAction(
  actionLabel: string,
  actionCategory: string,
  pagePath: string,
  extra?: {
    serviceTag?: string;
    actionTarget?: string;
    durationMs?: number;
    scrollDepth?: number;
    userRole?: string;
    metadata?: Record<string, unknown>;
  }
): void {
  trackBehaviorEvent({
    eventType: 'action',
    pagePath,
    actionLabel,
    actionCategory,
    serviceTag: extra?.serviceTag,
    actionTarget: extra?.actionTarget,
    durationMs: extra?.durationMs,
    scrollDepth: extra?.scrollDepth,
    userRole: extra?.userRole,
    metadata: extra?.metadata,
  });
}

export function trackGenuisEvent(
  eventType: 'pageview' | 'contact_submit' | 'auth_view' | 'cta_click' | 'faq_open' | 'faq_miss',
  pagePath: string
): void {
  trackBehaviorEvent({ eventType, pagePath });
}

export function initCoreWebVitalsTracker(getCurrentPath: () => string): () => void {
  if (typeof window === 'undefined' || typeof PerformanceObserver === 'undefined') {
    return () => {};
  }

  let lcpMs = 0;
  let inpMs = 0;
  let clsScore = 0;
  let ttfbMs = 0;
  let sent = false;
  const observers: PerformanceObserver[] = [];

  try {
    const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    if (navEntries && navEntries.length > 0 && navEntries[0].responseStart > 0) {
      ttfbMs = Math.round(navEntries[0].responseStart);
    }
  } catch {
    // ignore navigation timing error
  }

  try {
    const lcpObs = new PerformanceObserver((list) => {
      const entries = list.getEntries();
      const last = entries[entries.length - 1];
      if (last && last.startTime > 0) {
        lcpMs = Math.round(last.startTime);
      }
    });
    lcpObs.observe({ type: 'largest-contentful-paint', buffered: true });
    observers.push(lcpObs);
  } catch {
    // unsupported entryType
  }

  try {
    const clsObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { hadRecentInput?: boolean; value?: number }>) {
        if (!entry.hadRecentInput && typeof entry.value === 'number') {
          clsScore = Number((clsScore + entry.value).toFixed(4));
        }
      }
    });
    clsObs.observe({ type: 'layout-shift', buffered: true });
    observers.push(clsObs);
  } catch {
    // unsupported entryType
  }

  try {
    const inpObs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as Array<PerformanceEntry & { duration?: number }>) {
        if (typeof entry.duration === 'number' && entry.duration > inpMs) {
          inpMs = Math.round(entry.duration);
        }
      }
    });
    inpObs.observe({ type: 'event', buffered: true });
    observers.push(inpObs);
  } catch {
    // unsupported entryType
  }

  const initialPath = (() => {
    try {
      return `${window.location.pathname || '/'}${window.location.search || ''}`.slice(0, 180) || '/';
    } catch {
      return getCurrentPath() || '/';
    }
  })();
  const isDevRuntime = Boolean((import.meta as unknown as { env?: { DEV?: boolean } })?.env?.DEV);

  const flushVitals = () => {
    if (sent) return;
    if (lcpMs <= 0 && ttfbMs <= 0) return;
    sent = true;
    const measuredPath = initialPath || getCurrentPath() || '/';
    const isWorkspacePath = measuredPath.startsWith('/app/') || measuredPath.startsWith('/auth');
    trackBehaviorEvent({
      eventType: 'web_vitals',
      pagePath: measuredPath,
      serviceTag: 'core_web_vitals',
      lcpMs: lcpMs > 0 ? lcpMs : undefined,
      inpMs: inpMs > 0 ? inpMs : undefined,
      clsScore,
      ttfbMs: ttfbMs > 0 ? ttfbMs : undefined,
      metadata: {
        appEnv: isDevRuntime ? 'development' : 'production',
        pageGroup: isWorkspacePath ? 'workspace_app' : 'public_seo',
      },
      useBeacon: true,
    });
  };

  const timer = window.setTimeout(flushVitals, 4500);
  const onVisChange = () => {
    if (document.visibilityState === 'hidden') {
      flushVitals();
    }
  };
  document.addEventListener('visibilitychange', onVisChange);
  window.addEventListener('pagehide', flushVitals);

  return () => {
    window.clearTimeout(timer);
    document.removeEventListener('visibilitychange', onVisChange);
    window.removeEventListener('pagehide', flushVitals);
    for (const obs of observers) {
      try {
        obs.disconnect();
      } catch {
        // ignore
      }
    }
  };
}
