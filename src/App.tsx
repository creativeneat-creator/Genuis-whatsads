import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Building2,
  Globe,
  Home,
  LayoutDashboard,
  LogOut,
  MoreHorizontal,
  PlusCircle,
  Search,
  Shield,
  Store,
  User,
  UserCheck,
  Users,
  Wallet,
  X,
  ChevronDown,
  ChevronRight,
  Activity,
  TrendingUp,
  Tag,
  Smartphone,
  Lightbulb,
  Settings,
  ShieldCheck,
  Database,
  CreditCard,
  Award,
  BookOpen,
  Trophy,
  ShieldAlert,
  Landmark,
  Fingerprint,
  Trash2,
  Banknote,
  Youtube,
  Sparkles,
  Bot,
  Scale,
  Briefcase,
  Wand2,
} from 'lucide-react';
import { apiRequest, getAuthToken, setAuthToken } from './lib/api.ts';
import { formatWebAuthnError, toFrenchErrorMessage } from './lib/errorMessages.ts';
import {
  SUPPORTED_CURRENCIES,
  getUserPreferredCurrency,
  setUserPreferredCurrency,
  type CurrencyCode,
} from './lib/formatters.ts';
import {
  detectBrowserLanguage,
  detectLanguageFromCountryAndBrowser,
  normalizeAppLanguageCode,
  type AppLanguage,
} from './lib/i18n.ts';
import { applyLanguageToDocument } from './lib/autoTranslate.ts';
import { LanguageSwitcher } from './components/LanguageSwitcher.tsx';
import { ThemeSwitcher } from './components/ThemeSwitcher.tsx';
import { BrandLogo } from './components/BrandLogo.tsx';
import { PublicShowcase } from './components/PublicShowcase.tsx';
import type { AuthSessionUser } from './components/AuthPortal.tsx';
import type { LegalDocTab, LegalRoleSection } from './components/LegalPages.tsx';
import { flushTelemetryBatch, initCoreWebVitalsTracker, refreshSiteConfig, trackBehaviorEvent } from './lib/siteConfig.ts';
import type { WorldTrafficEvent } from './components/WorldTrafficMap.tsx';
import { ConfirmModal, type ConfirmModalState } from './components/ConfirmModal.tsx';
import { SmartFilterBar, matchesSmartQuery } from './components/SmartFilterBar.tsx';
import { PublisherCard, PublisherDetailModal, formatChannelTypeLabel } from './components/PublisherMarketplaceCard.tsx';
import { CONTENT_CATEGORY_CATALOG, INTEREST_CATALOG, LANGUAGE_CATALOG } from './lib/targetingCatalog.ts';
import type { AppNotificationItem } from './components/NotificationCenter.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { ExplorerSpotlight } from './components/ExplorerSpotlight.tsx';
import { WorkspaceErrorBoundary } from './components/WorkspaceErrorBoundary.tsx';
import { VisualGpsOverlay } from './components/VisualGpsOverlay.tsx';
import { copilotTelemetry } from './lib/copilotTelemetry.ts';
import { playHumanHandoffChime } from './lib/advisorAudioChime.ts';
import type {
  AiStudioCampaignContext,
  AiStudioCampaignReturnPayload,
  MarketplacePublisher,
} from './types/whatsads.ts';

const EmailVerificationGate = lazy(() =>
  import('./components/EmailVerificationGate.tsx').then((m) => ({ default: m.EmailVerificationGate }))
);
const PhoneCertificationModal = lazy(() =>
  import('./components/PhoneCertificationModal.tsx').then((m) => ({ default: m.PhoneCertificationModal }))
);
const WalletLedgerPanel = lazy(() =>
  import('./components/WalletLedgerPanel.tsx').then((m) => ({ default: m.WalletLedgerPanel }))
);
const BillingModelsGuidePage = lazy(() =>
  import('./components/BillingModelsGuidePage.tsx').then((m) => ({ default: m.BillingModelsGuidePage }))
);
const RoleGuidePanel = lazy(() =>
  import('./components/RoleGuidePanel.tsx').then((m) => ({ default: m.RoleGuidePanel }))
);
const TipsPanel = lazy(() => import('./components/TipsPanel.tsx').then((m) => ({ default: m.TipsPanel })));
const NotificationCenter = lazy(() =>
  import('./components/NotificationCenter.tsx').then((m) => ({ default: m.NotificationCenter }))
);
const OnboardingGuideModal = lazy(() =>
  import('./components/OnboardingGuideModal.tsx').then((m) => ({ default: m.OnboardingGuideModal }))
);
const AdvisorChatWidget = lazy(() =>
  import('./components/AdvisorChatWidget.tsx').then((m) => ({ default: m.AdvisorChatWidget }))
);
const ContactPage = lazy(() => import('./components/ContactPage.tsx').then((m) => ({ default: m.ContactPage })));
const AboutPage = lazy(() => import('./components/AboutPage.tsx').then((m) => ({ default: m.AboutPage })));
const AuthPortal = lazy(() => import('./components/AuthPortal.tsx').then((m) => ({ default: m.AuthPortal })));
const LegalPages = lazy(() => import('./components/LegalPages.tsx').then((m) => ({ default: m.LegalPages })));
const PublicCreatorShowcasePage = lazy(() =>
  import('./components/PublicCreatorShowcasePage.tsx').then((m) => ({ default: m.PublicCreatorShowcasePage }))
);
const CampaignBuilder = lazy(() => import('./components/CampaignBuilder.tsx').then((m) => ({ default: m.CampaignBuilder })));
const AdvertiserWorkspace = lazy(() =>
  import('./components/AdvertiserWorkspace.tsx').then((m) => ({ default: m.AdvertiserWorkspace }))
);
const PublisherWorkspace = lazy(() =>
  import('./components/PublisherWorkspace.tsx').then((m) => ({ default: m.PublisherWorkspace }))
);
const AgencyWorkspace = lazy(() => import('./components/AgencyWorkspace.tsx').then((m) => ({ default: m.AgencyWorkspace })));
const AdminBackOffice = lazy(() => import('./components/AdminBackOffice.tsx').then((m) => ({ default: m.AdminBackOffice })));
const AdminPublisherContacts = lazy(() =>
  import('./components/AdminPublisherContacts.tsx').then((m) => ({ default: m.AdminPublisherContacts }))
);
const WorldTrafficMap = lazy(() => import('./components/WorldTrafficMap.tsx').then((m) => ({ default: m.WorldTrafficMap })));
const PublicClientReportView = lazy(() =>
  import('./components/PublicClientReportView.tsx').then((m) => ({ default: m.PublicClientReportView }))
);
const CertificateVerificationView = lazy(() =>
  import('./components/CertificateVerificationView.tsx').then((m) => ({ default: m.CertificateVerificationView }))
);
function createAIStudioLazy(retryNonce: number) {
  return lazy(async () => {
    try {
      const m =
        retryNonce > 0 && import.meta.env.DEV
          ? ((await import(/* @vite-ignore */ `/src/components/AIStudioWorkspace.tsx?retry=${retryNonce}_${Date.now()}`)) as typeof import('./components/AIStudioWorkspace.tsx'))
          : await import('./components/AIStudioWorkspace.tsx');
      return { default: m.AIStudioWorkspace };
    } catch (firstErr) {
      if (!import.meta.env.DEV) {
        await new Promise((resolve) => setTimeout(resolve, 900));
        const m = await import('./components/AIStudioWorkspace.tsx');
        return { default: m.AIStudioWorkspace };
      }
      const delays = [1200, 2000, 2500, 3000];
      for (const delay of delays) {
        await new Promise((resolve) => setTimeout(resolve, delay));
        try {
          const retryUrl = `/src/components/AIStudioWorkspace.tsx?retry=${Date.now()}`;
          const m = (await import(/* @vite-ignore */ retryUrl)) as typeof import('./components/AIStudioWorkspace.tsx');
          return { default: m.AIStudioWorkspace };
        } catch {
          // Keep retrying while dev server finishes booting
        }
      }
      throw firstErr;
    }
  });
}
const BridgeAuthorizeView = lazy(() =>
  import('./components/BridgeAuthorizeView.tsx').then((m) => ({ default: m.BridgeAuthorizeView }))
);
const BridgeCheckoutView = lazy(() =>
  import('./components/BridgeCheckoutView.tsx').then((m) => ({ default: m.BridgeCheckoutView }))
);
const BridgeStorefrontView = lazy(() =>
  import('./components/BridgeStorefrontView.tsx').then((m) => ({ default: m.BridgeStorefrontView }))
);
const BridgeWorkspaceView = lazy(() =>
  import('./components/BridgeWorkspaceView.tsx').then((m) => ({ default: m.BridgeWorkspaceView }))
);

const LazyRouteFallback = (
  <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-6 text-xs text-slate-500">
    Chargement de l’espace WhatsAds…
  </div>
);

type WorkspaceTab =
  | 'overview'
  | 'traffic_map'
  | 'builder'
  | 'ai_studio'
  | 'marketplace'
  | 'wallet'
  | 'billing_guide'
  | 'role_guide'
  | 'tips'
  | 'profile'
  | 'agency'
  | 'agency_clients'
  | 'local_commerce'
  | 'admin'
  | 'admin_contacts'
  | 'security';

export type AdminSection =
  | 'guide_admin'
  | 'finance'
  | 'payout_requests'
  | 'payment_methods'
  | 'monitoring'
  | 'bi'
  | 'users'
  | 'publisher_tiers'
  | 'pricing'
  | 'apps'
  | 'tips'
  | 'youtube_config'
  | 'settings'
  | 'site_settings'
  | 'seo_war_room'
  | 'ecosystem_v2'
  | 'web_center'
  | 'moderation'
  | 'worth_control_room'
  | 'community'
  | 'compliance'
  | 'legal_forensics'
  | 'database'
  | 'roles'
  | 'advisor_supervision'
  | 'ai_studio';

const ADMIN_SUB_OPTIONS: Array<{
  id: AdminSection;
  label: string;
  icon: typeof Landmark;
}> = [
  { id: 'guide_admin', label: 'Guide Admin & Équipe', icon: BookOpen },
  { id: 'advisor_supervision', label: 'Conseiller Intégré & Support Direct', icon: Bot },
  { id: 'finance', label: 'Gestion Financière', icon: Landmark },
  { id: 'payout_requests', label: 'Demandes de Paiement', icon: Banknote },
  { id: 'payment_methods', label: 'Modes de Paiement', icon: CreditCard },
  { id: 'monitoring', label: 'Plan de Suivi & Funnel', icon: Activity },
  { id: 'bi', label: 'Statistiques & BI (30J)', icon: TrendingUp },
  { id: 'users', label: 'Utilisateurs 360°', icon: Users },
  { id: 'publisher_tiers', label: 'Statuts & Influenceurs', icon: Award },
  { id: 'pricing', label: 'Matrice des Prix', icon: Tag },
  { id: 'apps', label: 'Applications', icon: Smartphone },
  { id: 'tips', label: 'Astuces & In-Push', icon: Lightbulb },
  { id: 'youtube_config', label: 'Configuration YouTube', icon: Youtube },
  { id: 'settings', label: 'Configuration Globale', icon: Settings },
  { id: 'site_settings', label: 'Réglages Site & SEO', icon: Globe },
  { id: 'seo_war_room', label: 'Genuis SEO War Room & Audit IA', icon: Sparkles },
  { id: 'ecosystem_v2', label: 'Écosystème V2 & Local', icon: Globe },
  { id: 'web_center', label: 'Sites Web & Trafic (Admin)', icon: Globe },
  { id: 'moderation', label: 'Modération Campagnes', icon: ShieldCheck },
  { id: 'worth_control_room', label: 'WhatsAds Control Room', icon: Shield },
  { id: 'community', label: 'Community & Certifs', icon: Trophy },
  { id: 'compliance', label: 'Conformité & Sanctions', icon: ShieldAlert },
  { id: 'legal_forensics', label: 'Dossiers Juridiques & Preuves', icon: Scale },
  { id: 'database', label: 'Base & Supabase', icon: Database },
  { id: 'roles', label: 'Rôles & Capacités', icon: UserCheck },
  { id: 'ai_studio', label: 'Studio Créa (Médias & Tarifs)', icon: Wand2 },
];

export default function App() {
  const [isAutoLanguage, setIsAutoLanguage] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('whatsads_lang_mode') !== 'manual';
    } catch {
      return true;
    }
  });
  const [language, setLanguage] = useState<AppLanguage>(() => {
    try {
      const mode = window.localStorage.getItem('whatsads_lang_mode');
      const saved = window.localStorage.getItem('whatsads_lang');
      if (mode === 'manual' && saved && saved.trim()) {
        return normalizeAppLanguageCode(saved);
      }
      const detectedLang = window.localStorage.getItem('whatsads_detected_lang');
      if (detectedLang && detectedLang.trim()) {
        return normalizeAppLanguageCode(detectedLang);
      }
      const detectedCountry = window.localStorage.getItem('whatsads_detected_country');
      if (detectedCountry && detectedCountry.trim()) {
        return detectLanguageFromCountryAndBrowser(detectedCountry);
      }
    } catch {
      // ignore storage errors
    }
    return detectBrowserLanguage();
  });
  const [view, setView] = useState<'public' | 'auth' | 'workspace' | 'legal' | 'contact' | 'about'>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const p = sp.get('page');
      if (p === 'privacy' || p === 'terms') return 'legal';
      if (p === 'contact') return 'contact';
      if (p === 'about') return 'about';
      if (sp.get('intent') === 'launch_campaign') return 'auth';
    } catch {
      // ignore URL parsing errors
    }
    return 'public';
  });
  const [legalDoc, setLegalDoc] = useState<LegalDocTab>(() => {
    try {
      const p = new URLSearchParams(window.location.search).get('page');
      if (p === 'terms') return 'terms';
    } catch {}
    return 'privacy';
  });
  const [legalRoleSection, setLegalRoleSection] = useState<LegalRoleSection>('all');
  const [legalReturnView, setLegalReturnView] = useState<'public' | 'auth' | 'contact' | 'about'>('public');
  const [contactReturnView, setContactReturnView] = useState<'public' | 'auth' | 'legal' | 'about'>('public');
  const [aboutReturnView, setAboutReturnView] = useState<'public' | 'auth' | 'contact' | 'legal'>('public');
  const [contactPrefillQuestion, setContactPrefillQuestion] = useState<string>('');
  const [authIntent, setAuthIntent] = useState<{ mode: 'login' | 'register'; role?: 'advertiser' | 'publisher' | 'agency' }>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('intent') === 'launch_campaign') {
        return { mode: 'register', role: 'advertiser' };
      }
    } catch {}
    return { mode: 'login' };
  });
  const [showOnboardingGuide, setShowOnboardingGuide] = useState<boolean>(false);
  const [advisorOpen, setAdvisorOpen] = useState<boolean>(false);
  const [advisorUnread, setAdvisorUnread] = useState<boolean>(false);
  const [explorerSpotlightOpen, setExplorerSpotlightOpen] = useState<boolean>(false);

  const openLegalPage = (
    doc: LegalDocTab,
    roleSection: LegalRoleSection = 'all',
    returnTo: 'public' | 'auth' | 'contact' | 'about' = 'public'
  ) => {
    setLegalDoc(doc);
    setLegalRoleSection(roleSection);
    setLegalReturnView(returnTo);
    setView('legal');
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('page', doc);
      window.history.replaceState({}, '', u.pathname + u.search);
    } catch {}
  };

  const closeLegalPage = () => {
    try {
      const u = new URL(window.location.href);
      if (legalReturnView === 'contact') u.searchParams.set('page', 'contact');
      else if (legalReturnView === 'about') u.searchParams.set('page', 'about');
      else u.searchParams.delete('page');
      window.history.replaceState({}, '', u.pathname + (u.search ? u.search : ''));
    } catch {}
    setView(legalReturnView);
  };

  const openContactPage = (returnTo: 'public' | 'auth' | 'legal' | 'about' = 'public', prefillQuestion = '') => {
    setContactReturnView(returnTo);
    setContactPrefillQuestion(prefillQuestion);
    setView('contact');
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('page', 'contact');
      window.history.replaceState({}, '', u.pathname + u.search);
    } catch {}
  };

  const closeContactPage = () => {
    setContactPrefillQuestion('');
    try {
      const u = new URL(window.location.href);
      if (contactReturnView === 'about') u.searchParams.set('page', 'about');
      else u.searchParams.delete('page');
      window.history.replaceState({}, '', u.pathname + (u.search ? u.search : ''));
    } catch {}
    setView(contactReturnView === 'legal' ? 'public' : contactReturnView);
  };

  const openAboutPage = (returnTo: 'public' | 'auth' | 'contact' | 'legal' = 'public') => {
    setAboutReturnView(returnTo);
    setView('about');
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('page', 'about');
      window.history.replaceState({}, '', u.pathname + u.search);
    } catch {}
  };

  const closeAboutPage = () => {
    try {
      const u = new URL(window.location.href);
      if (aboutReturnView === 'contact') u.searchParams.set('page', 'contact');
      else if (aboutReturnView === 'legal') u.searchParams.set('page', legalDoc);
      else u.searchParams.delete('page');
      window.history.replaceState({}, '', u.pathname + (u.search ? u.search : ''));
    } catch {}
    setView(aboutReturnView);
  };
  const [clientReportToken, setClientReportToken] = useState<string | null>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      return sp.get('clientReport') || null;
    } catch {
      return null;
    }
  });
  const [certificateCode, setCertificateCode] = useState<string | null>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      return sp.get('cert') || null;
    } catch {
      return null;
    }
  });
  const [creatorSlug, setCreatorSlug] = useState<string | null>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const qSlug = sp.get('creator');
      if (qSlug) return qSlug.trim();
      const m = window.location.pathname.match(/^\/createur\/([^/]+)\/?$/i);
      if (m && m[1]) return decodeURIComponent(m[1]).trim();
    } catch {}
    return null;
  });
  const [adminSection, setAdminSection] = useState<AdminSection>(() => {
    try {
      const saved = window.sessionStorage.getItem('whatsads_admin_section') as AdminSection | null;
      if (saved && ADMIN_SUB_OPTIONS.some((o) => o.id === saved)) return saved;
    } catch {}
    return 'finance';
  });
  const [adminSubMenuOpen, setAdminSubMenuOpen] = useState(true);
  const [user, setUser] = useState<AuthSessionUser | null>(null);

  useEffect(() => {
    if (!user) return;
    try {
      const justRegistered = window.localStorage.getItem('whatsads_just_registered') === '1';
      const completed =
        window.localStorage.getItem(`whatsads_onboarding_completed_${user.id}`) === '1';
      const userIsAdmin =
        user.role?.includes('admin') ||
        ['moderator', 'support', 'analyst', 'compliance_officer', 'financier', 'superviseur'].includes(user.role || '');
      if (justRegistered || (!user.hasSeenOnboarding && !completed && !userIsAdmin)) {
        setShowOnboardingGuide(true);
      }
    } catch {}
  }, [user]);
  const [bridgeAuthorizeRoute, setBridgeAuthorizeRoute] = useState<boolean>(() => {
    try {
      return /^\/bridge\/authorize\/?$/i.test(window.location.pathname);
    } catch {
      return false;
    }
  });
  const [bridgeCheckoutIntentId, setBridgeCheckoutIntentId] = useState<string | null>(() => {
    try {
      if (/^\/bridge\/checkout\/?$/i.test(window.location.pathname)) {
        const sp = new URLSearchParams(window.location.search);
        return sp.get('intent') || null;
      }
    } catch {}
    return null;
  });
  const [bridgeStorefrontRoute, setBridgeStorefrontRoute] = useState<{
    isRoute: boolean;
    intentId: string;
  }>(() => {
    try {
      if (/^\/bridge\/storefront(?:\/new)?\/?$/i.test(window.location.pathname)) {
        const sp = new URLSearchParams(window.location.search);
        return { isRoute: true, intentId: sp.get('intent') || '' };
      }
    } catch {}
    return { isRoute: false, intentId: '' };
  });
  const [bridgeWorkspaceRoute, setBridgeWorkspaceRoute] = useState<boolean>(() => {
    try {
      return /^\/bridge\/workspace\/?$/i.test(window.location.pathname);
    } catch {
      return false;
    }
  });
  const [ssoNotice, setSsoNotice] = useState<{ title: string; message: string } | null>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const sso = (sp.get('sso') || '').trim().toLowerCase();
      if (!sso) return null;
      const u = new URL(window.location.href);
      u.searchParams.delete('sso');
      window.history.replaceState({}, '', u.pathname + (u.search ? u.search : '') + u.hash);
      if (sso === 'expired') {
        return {
          title: 'Connexion rapide expirée',
          message:
            'Le lien de connexion rapide depuis Genuis SEO a expiré (validité 60 secondes). Relancez l’ouverture depuis Genuis SEO.',
        };
      }
      if (sso === 'rate_limited') {
        return {
          title: 'Trop de tentatives',
          message: 'Trop de tentatives de connexion rapide. Veuillez réessayer dans une minute.',
        };
      }
      return {
        title: 'Lien de connexion invalide',
        message: 'Lien de connexion rapide invalide ou déjà utilisé. Relancez l’ouverture depuis Genuis SEO.',
      };
    } catch {
      return null;
    }
  });
  const [authHydrating, setAuthHydrating] = useState<boolean>(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      if (sp.get('cert') || sp.get('clientReport') || sp.get('page') || sp.get('creator')) return false;
      if (/^\/createur\/[^/]+/i.test(window.location.pathname)) return false;
      if (/^\/bridge\/(authorize|checkout|storefront|workspace)/i.test(window.location.pathname)) return false;
      // Never block public landing LCP unless a real returning-session hint exists
      const hasSessionHint = window.localStorage.getItem('whatsads_session_hint') === '1' || Boolean(getAuthToken());
      return hasSessionHint;
    } catch {}
    return false;
  });
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [aiStudioRetryNonce, setAiStudioRetryNonce] = useState(0);
  const AIStudioWorkspace = useMemo(() => createAIStudioLazy(aiStudioRetryNonce), [aiStudioRetryNonce]);
  const [agencyClientsNonce, setAgencyClientsNonce] = useState(0);
  const [agencyTabIntent, setAgencyTabIntent] = useState<
    'clients' | 'overview' | 'web_ads' | 'local_commerce' | 'spectators' | 'invoices' | 'map' | 'profile' | 'community' | 'tips' | undefined
  >(undefined);
  const [advertiserTipsNonce, setAdvertiserTipsNonce] = useState(0);
  const [advertiserLocalNonce, setAdvertiserLocalNonce] = useState(0);
  const [advertiserWebAdsNonce, setAdvertiserWebAdsNonce] = useState(0);
  const [advertiserSmartLinksNonce, setAdvertiserSmartLinksNonce] = useState(0);
  const [activeGpsTourId, setActiveGpsTourId] = useState<string | null>(null);
  const [webAdsBuilderPrefill, setWebAdsBuilderPrefill] = useState<{
    url?: string;
    name?: string;
    imageUrl?: string;
    clientId?: string;
    nonce?: number;
  } | null>(null);
  const [storefrontCampaignPrefill, setStorefrontCampaignPrefill] = useState<{
    url?: string;
    name?: string;
    imageUrl?: string;
    clientId?: string;
    nonce: number;
  } | null>(null);
  const [publisherTabIntent, setPublisherTabIntent] = useState<
    'home' | 'traffic_map' | 'campaigns' | 'guide' | 'contacts' | 'channels' | 'web_monetization' | 'wallet' | 'community' | 'tips' | 'billing_guide' | 'profile' | undefined
  >(undefined);
  const [publisherTabNonce, setPublisherTabNonce] = useState(0);
  const [notifications, setNotifications] = useState<AppNotificationItem[]>([]);
  const [liveTrackingEvent, setLiveTrackingEvent] = useState<WorldTrafficEvent | null>(null);
  const [mapPreset, setMapPreset] = useState<{
    clientId?: string;
    campaignId?: string;
    domainScope?: 'all' | 'social' | 'web_ads' | 'smart_links' | 'local_commerce';
  }>({});
  const [showNotifs, setShowNotifs] = useState(false);
  const [showMobileMenuDrawer, setShowMobileMenuDrawer] = useState(false);
  const [showLandingPageWhileLoggedIn, setShowLandingPageWhileLoggedIn] = useState(false);

  useEffect(() => {
    copilotTelemetry.updateContext({
      view,
      activeTab,
      adminSection,
      subTab:
        user?.role === 'publisher'
          ? publisherTabIntent || ''
          : user?.role === 'agency'
          ? agencyTabIntent || ''
          : '',
      modal: showOnboardingGuide ? 'onboarding' : explorerSpotlightOpen ? 'explorer' : null,
    });
  }, [view, activeTab, adminSection, user?.role, publisherTabIntent, agencyTabIntent, showOnboardingGuide, explorerSpotlightOpen]);

  useEffect(() => {
    if (!user || showLandingPageWhileLoggedIn || view !== 'workspace') return;
    const onShortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setExplorerSpotlightOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onShortcut);
    return () => window.removeEventListener('keydown', onShortcut);
  }, [user, showLandingPageWhileLoggedIn, view]);
  const [showExitChoiceModal, setShowExitChoiceModal] = useState(false);
  const [highlightCampaignBuilder, setHighlightCampaignBuilder] = useState(false);
  const [showPhoneCertModal, setShowPhoneCertModal] = useState(false);
  const [phoneCertReason, setPhoneCertReason] = useState<string | null>(null);
  const [studioCampaignContext, setStudioCampaignContext] = useState<AiStudioCampaignContext | null>(null);
  const [pendingStudioReturn, setPendingStudioReturn] = useState<AiStudioCampaignReturnPayload | null>(null);
  const [editingDraftCampaignId, setEditingDraftCampaignId] = useState<string | null>(null);

  const handleLanguageChange = (nextLang: AppLanguage, autoMode = false) => {
    const resolved = normalizeAppLanguageCode(autoMode ? nextLang || detectBrowserLanguage() : nextLang);
    setIsAutoLanguage(autoMode);
    setLanguage(resolved);
    try {
      window.localStorage.setItem('whatsads_lang_mode', autoMode ? 'auto' : 'manual');
      window.localStorage.setItem('whatsads_lang', resolved);
    } catch {
      // ignore storage restrictions
    }
  };

  useEffect(() => {
    if (!isAutoLanguage) return;
    const onGeoDetected = (e: Event) => {
      const detail = (e as CustomEvent<{ detectedLanguage?: string; countryCode?: string }>)?.detail;
      const next = detail?.detectedLanguage
        ? normalizeAppLanguageCode(detail.detectedLanguage)
        : detail?.countryCode
        ? detectLanguageFromCountryAndBrowser(detail.countryCode)
        : null;
      if (next && next !== language) {
        setLanguage(next);
      }
    };
    window.addEventListener('whatsads:geo_detected', onGeoDetected);
    return () => window.removeEventListener('whatsads:geo_detected', onGeoDetected);
  }, [isAutoLanguage, language]);

  useEffect(() => {
    return applyLanguageToDocument(language);
  }, [language, view, activeTab]);

  const currentRouteRef = useRef<{
    path: string;
    enteredAt: number;
    visibleSince: number;
    lastActionAt: number;
    maxScroll: number;
    prevPath: string;
    serviceTag: string;
    userRole: string | undefined;
  }>({
    path: '/',
    enteredAt: Date.now(),
    visibleSince: Date.now(),
    lastActionAt: Date.now(),
    maxScroll: 0,
    prevPath: '',
    serviceTag: 'landing',
    userRole: undefined,
  });

  useEffect(() => {
    const flushPageDwell = (useBeacon: boolean) => {
      const ref = currentRouteRef.current;
      if (!ref.path || ref.visibleSince <= 0) return;
      const now = Date.now();
      const dwell = Math.max(0, Math.min(1_800_000, now - ref.visibleSince));
      ref.visibleSince = document.visibilityState === 'hidden' ? 0 : now;
      if (dwell >= 800) {
        trackBehaviorEvent({
          eventType: 'page_leave',
          pagePath: ref.path,
          serviceTag: ref.serviceTag,
          durationMs: dwell,
          scrollDepth: ref.maxScroll,
          userRole: ref.userRole,
          useBeacon,
        });
      }
    };

    const onScroll = () => {
      const docEl = document.documentElement;
      const scrollTop = window.scrollY || docEl.scrollTop || 0;
      const total = Math.max(1, docEl.scrollHeight - window.innerHeight);
      const pct = Math.min(100, Math.max(0, Math.round((scrollTop / total) * 100)));
      if (pct > currentRouteRef.current.maxScroll) {
        currentRouteRef.current.maxScroll = pct;
      }
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushPageDwell(true);
        flushTelemetryBatch(true);
      } else {
        currentRouteRef.current.visibleSince = Date.now();
        currentRouteRef.current.lastActionAt = Date.now();
      }
    };

    const onPageHide = () => {
      flushPageDwell(true);
      flushTelemetryBatch(true);
    };

    let lastClickKey = '';
    let lastClickTs = 0;
    const onGlobalClick = (e: MouseEvent) => {
      const rawTarget = e.target as HTMLElement | null;
      if (!rawTarget || typeof rawTarget.closest !== 'function') return;
      const el = rawTarget.closest('button, a, [role="tab"], [data-track-action]') as HTMLElement | null;
      if (!el) return;

      const explicitLabel = el.getAttribute('data-track-action')?.trim();
      const ariaLabel = el.getAttribute('aria-label')?.trim();
      const titleLabel = el.getAttribute('title')?.trim();
      const textContent = (el.textContent || '').replace(/\s+/g, ' ').trim();
      const rawLabel = explicitLabel || ariaLabel || titleLabel || textContent;
      if (!rawLabel || rawLabel.length < 2 || rawLabel.length > 90) return;

      const label = rawLabel.slice(0, 80);
      const now = Date.now();
      const dedupKey = `${currentRouteRef.current.path}:${label}`;
      if (dedupKey === lastClickKey && now - lastClickTs < 1200) return;
      lastClickKey = dedupKey;
      lastClickTs = now;

      const lower = label.toLowerCase();
      const href = el.getAttribute('href') || '';
      const actionTarget = (el.id || href || el.getAttribute('data-track-action') || el.tagName.toLowerCase()).slice(0, 100);
      let actionCategory = 'cta';
      if (/studio|détour|décor|vidéo|audio|catalogue|fond|recadr/i.test(lower)) actionCategory = 'studio';
      else if (/faq|question/i.test(lower)) actionCategory = 'faq';
      else if (/campagne|mission|publier|lancer|booster|annonce/i.test(lower)) actionCategory = 'campaign';
      else if (/simul|budget|tarif|cpv|cpc|cpm|cpa|devise|fcfa|xof/i.test(lower)) actionCategory = 'simulator';
      else if (/connex|inscri|compte|espace|déconnex/i.test(lower)) actionCategory = 'auth';
      else if (/contact|assist|support|chat|message/i.test(lower)) actionCategory = 'contact';
      else if (/annonceur|éditeur|influenceur|agence|creator|publisher|advertiser/i.test(lower)) actionCategory = 'role_tab';
      else if (el.tagName === 'A' || el.getAttribute('role') === 'tab' || /accueil|à propos|confidentialit|conditions/i.test(lower)) actionCategory = 'navigation';

      const elapsedMs = Math.max(0, Math.min(300_000, now - (currentRouteRef.current.lastActionAt || currentRouteRef.current.enteredAt)));
      currentRouteRef.current.lastActionAt = now;

      trackBehaviorEvent({
        eventType: 'action',
        pagePath: currentRouteRef.current.path || '/',
        serviceTag: currentRouteRef.current.serviceTag,
        durationMs: elapsedMs,
        scrollDepth: currentRouteRef.current.maxScroll,
        userRole: currentRouteRef.current.userRole,
        actionLabel: label,
        actionCategory,
        actionTarget,
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    document.addEventListener('click', onGlobalClick, true);
    const stopCwv = initCoreWebVitalsTracker(() => currentRouteRef.current.path);
    return () => {
      window.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      document.removeEventListener('click', onGlobalClick, true);
      stopCwv();
    };
  }, []);

  useEffect(() => {
    const pagePath = creatorSlug
      ? `/createur/${creatorSlug}`
      : view === 'contact'
      ? '/?page=contact'
      : view === 'about'
      ? '/?page=about'
      : view === 'legal'
      ? `/?page=${legalDoc}`
      : view === 'auth'
      ? '/auth'
      : view === 'workspace'
      ? `/app/${activeTab}`
      : '/';

    const serviceTag = creatorSlug
      ? 'creator_showcase'
      : view === 'workspace'
      ? activeTab
      : view === 'contact'
      ? 'contact'
      : view === 'about'
      ? 'about'
      : view === 'legal'
      ? legalDoc
      : view === 'auth'
      ? 'auth'
      : 'landing';

    const prev = currentRouteRef.current;
    if (prev.path && prev.path !== pagePath && prev.visibleSince > 0) {
      const dwell = Math.max(0, Math.min(1_800_000, Date.now() - prev.visibleSince));
      if (dwell >= 800) {
        trackBehaviorEvent({
          eventType: 'page_leave',
          pagePath: prev.path,
          serviceTag: prev.serviceTag,
          durationMs: dwell,
          scrollDepth: prev.maxScroll,
          userRole: user?.role,
        });
      }
    }

    const now = Date.now();
    const previousPath = prev.path !== pagePath ? prev.path : prev.prevPath;
    currentRouteRef.current = {
      path: pagePath,
      enteredAt: now,
      visibleSince: now,
      lastActionAt: now,
      maxScroll: 0,
      prevPath: previousPath,
      serviceTag,
      userRole: user?.role,
    };

    trackBehaviorEvent({
      eventType: view === 'workspace' ? 'service_view' : 'pageview',
      pagePath,
      serviceTag,
      previousPath: previousPath || undefined,
      userRole: user?.role,
      useBeacon: true,
    });
    void refreshSiteConfig();
  }, [view, legalDoc, activeTab, creatorSlug, user?.role]);

  // Preferred display currency state
  const [currentCurrency, setCurrentCurrency] = useState<CurrencyCode>(() => getUserPreferredCurrency());

  useEffect(() => {
    const handler = (e: Event) => {
      const custom = e as CustomEvent<{ currency: CurrencyCode }>;
      if (custom.detail?.currency) {
        setCurrentCurrency(custom.detail.currency);
      }
    };
    window.addEventListener('whatsads:currency_changed', handler);
    return () => window.removeEventListener('whatsads:currency_changed', handler);
  }, []);

  const handleCurrencyChange = (curr: CurrencyCode) => {
    setCurrentCurrency(curr);
    setUserPreferredCurrency(curr);
    apiRequest('/api/v1/auth/preferred-currency', {
      method: 'PUT',
      body: { currency: curr },
    }).catch(() => {});
  };

  // Account security & confirmation state
  const [otpInput, setOtpInput] = useState('');
  const [mfaSetup, setMfaSetup] = useState<{ secret: string; currentVerificationHint: string } | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [secMsg, setSecMsg] = useState<string | null>(null);
  const [passkeys, setPasskeys] = useState<
    Array<{ id: string; credential_id: string; device_label: string; last_used_at: string | null; created_at: string }>
  >([]);
  const [passkeyLabel, setPasskeyLabel] = useState('');
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [financialStatus, setFinancialStatus] = useState<{
    hasPin: boolean;
    pinLockedUntil: string | null;
    mfaEnabled: boolean;
    passkeyCount: number;
    canUseEmailOtp: boolean;
  } | null>(null);
  const [pinDraft, setPinDraft] = useState('');
  const [pinConfirmDraft, setPinConfirmDraft] = useState('');
  const [currentPinOrPass, setCurrentPinOrPass] = useState('');
  const [usePasswordForPinChange, setUsePasswordForPinChange] = useState(false);
  const [pinBusy, setPinBusy] = useState(false);
  const [confirmModal, setConfirmModal] = useState<ConfirmModalState>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {},
  });
  const askConfirm = (opts: Omit<ConfirmModalState, 'isOpen'>) => {
    setConfirmModal({ ...opts, isOpen: true });
  };

  const loadNotifications = useCallback(() => {
    apiRequest<{ notifications: AppNotificationItem[] }>('/api/v1/notifications')
      .then((res) => setNotifications(res.notifications || []))
      .catch(() => {});
  }, []);

  const markNotificationRead = useCallback((id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id && !n.read_at ? { ...n, read_at: new Date().toISOString() } : n))
    );
    if (!id.startsWith('flash-ws-')) {
      apiRequest(`/api/v1/notifications/${id}/read`, { method: 'POST' })
        .then(loadNotifications)
        .catch(() => {});
    }
  }, [loadNotifications]);

  const markAllNotificationsRead = useCallback(() => {
    const now = new Date().toISOString();
    setNotifications((prev) => prev.map((n) => (n.read_at ? n : { ...n, read_at: now })));
    apiRequest('/api/v1/notifications/read-all', { method: 'POST' })
      .then(loadNotifications)
      .catch(() => {});
  }, [loadNotifications]);

  // Real-time WebSocket connection for In-App Notifications (Zero Firebase)
  useEffect(() => {
    if (!user) return;
    const token = getAuthToken();

    loadNotifications();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = token
      ? `${proto}//${window.location.host}/ws/notifications?token=${encodeURIComponent(token)}`
      : `${proto}//${window.location.host}/ws/notifications`;
    const ws = new WebSocket(wsUrl);

    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg.type === 'notification:new' && msg.data) {
          setNotifications((prev) => [
            {
              id: msg.data.id,
              title: msg.data.title,
              body: msg.data.body,
              channel: msg.data.channel,
              link_view: msg.data.linkView ?? null,
              read_at: null,
              created_at: msg.data.createdAt,
            },
            ...prev,
          ]);
        } else if (msg.type === 'campaign:flash_brief' && msg.data) {
          setNotifications((prev) => {
            const flashId = `flash-ws-${msg.data.campaignId || Date.now()}`;
            if (prev.some((n) => n.id === flashId)) return prev;
            return [
              {
                id: flashId,
                title: `⚡ Flash Brief : ${msg.data.title || 'Nouvelle campagne urgente'}`,
                body: `Campagne urgente disponible en zone ${msg.data.countryCode || ''} (${msg.data.billingModel || 'CPC'}).`,
                link_view: 'campaigns',
                read_at: null,
                created_at: msg.data.createdAt || new Date().toISOString(),
              },
              ...prev,
            ];
          });
        } else if (msg.type === 'tracking:live_event' && msg.data) {
          setLiveTrackingEvent(msg.data as WorldTrafficEvent);
        } else if (msg.type === 'system:config_updated') {
          void refreshSiteConfig(true);
        } else if (typeof msg.type === 'string' && msg.type.startsWith('advisor:')) {
          window.dispatchEvent(new CustomEvent('whatsads:advisor_event', { detail: msg }));
          if (msg.type === 'advisor:human_requested') {
            playHumanHandoffChime();
            loadNotifications();
          }
        }
      } catch {
        // ignore parse errors
      }
    };

    return () => {
      ws.close();
    };
  }, [user, loadNotifications]);

  const handleAuthenticated = useCallback((authedUser: AuthSessionUser, opts?: { restoreTab?: boolean }) => {
    try {
      window.localStorage.setItem('whatsads_session_hint', '1');
    } catch {}
    setUser(authedUser);
    setView('workspace');

    const isRoleAdmin =
      authedUser.role.includes('admin') ||
      authedUser.role === 'moderator' ||
      authedUser.role === 'support' ||
      authedUser.role === 'analyst' ||
      authedUser.role === 'compliance_officer' ||
      authedUser.role === 'financier' ||
      authedUser.role === 'superviseur';

    const validTabs: WorkspaceTab[] = [
      'overview',
      'traffic_map',
      'builder',
      'ai_studio',
      'marketplace',
      'local_commerce',
      'wallet',
      'billing_guide',
      'role_guide',
      'tips',
      'profile',
      'agency',
      'agency_clients',
      'admin',
      'admin_contacts',
      'security',
    ];
    let restoredTab: WorkspaceTab | null = null;
    if (opts?.restoreTab) {
      try {
        const saved = window.sessionStorage.getItem('whatsads_ui_tab') as WorkspaceTab | null;
        if (saved && validTabs.includes(saved)) {
          if ((saved === 'admin' || saved === 'admin_contacts') && !isRoleAdmin) {
            restoredTab = null;
          } else if ((saved === 'agency' || saved === 'agency_clients') && authedUser.role !== 'agency') {
            restoredTab = null;
          } else {
            restoredTab = saved;
          }
        }
      } catch {}
    }

    let hasLaunchIntent = false;
    let queryTab: WorkspaceTab | null = null;
    let queryCampaignId: string | null = null;
    let queryWebUrl: string | null = null;
    try {
      const sp = new URLSearchParams(window.location.search);
      hasLaunchIntent = sp.get('intent') === 'launch_campaign';
      const rawTab = (sp.get('tab') || '').trim() as WorkspaceTab;
      if (rawTab && validTabs.includes(rawTab)) {
        if (
          !((rawTab === 'admin' || rawTab === 'admin_contacts') && !isRoleAdmin) &&
          !((rawTab === 'agency' || rawTab === 'agency_clients') && authedUser.role !== 'agency')
        ) {
          queryTab = rawTab;
        }
      }
      const rawCampaignId = (sp.get('campaignId') || '').trim();
      if (rawCampaignId && rawCampaignId.length <= 120) {
        queryCampaignId = rawCampaignId;
      }
      const rawWebUrl = (sp.get('webUrl') || '').trim();
      if (rawWebUrl) {
        try {
          const parsedWeb = new URL(rawWebUrl);
          if (parsedWeb.protocol === 'https:' || parsedWeb.protocol === 'http:') {
            queryWebUrl = parsedWeb.toString();
          }
        } catch {}
      }
      if (queryTab || queryCampaignId || queryWebUrl || hasLaunchIntent) {
        const u = new URL(window.location.href);
        u.searchParams.delete('tab');
        u.searchParams.delete('campaignId');
        u.searchParams.delete('webUrl');
        u.searchParams.delete('intent');
        window.history.replaceState({}, '', u.pathname + (u.search ? u.search : '') + u.hash);
      }
    } catch {}

    if (queryCampaignId) {
      setMapPreset({ campaignId: queryCampaignId });
    }
    if (queryWebUrl) {
      setWebAdsBuilderPrefill({ url: queryWebUrl, nonce: Date.now() });
      setAdvertiserWebAdsNonce((n) => Math.max(Date.now(), n + 1));
    }

    if (hasLaunchIntent && (authedUser.role === 'advertiser' || authedUser.role === 'agency')) {
      setActiveTab('builder');
    } else if (queryCampaignId && (!queryTab || queryTab === 'overview' || queryTab === 'traffic_map')) {
      setActiveTab('traffic_map');
    } else if (queryTab) {
      setActiveTab(queryTab);
    } else if (restoredTab) {
      setActiveTab(restoredTab);
    } else if (isRoleAdmin) {
      setActiveTab('admin');
      if (authedUser.role === 'financier') setAdminSection('finance');
      else if (authedUser.role === 'superviseur') setAdminSection('moderation');
    } else if (authedUser.role === 'agency') {
      setActiveTab('agency');
    } else {
      setActiveTab('overview');
    }

    apiRequest<{ currency: CurrencyCode }>('/api/v1/auth/preferred-currency')
      .then((res) => {
        if (res.currency) {
          setCurrentCurrency(res.currency);
          setUserPreferredCurrency(res.currency);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let active = true;
    if (
      user ||
      bridgeAuthorizeRoute ||
      bridgeCheckoutIntentId ||
      bridgeStorefrontRoute.isRoute ||
      bridgeWorkspaceRoute
    ) {
      if (authHydrating) setAuthHydrating(false);
      return;
    }
    apiRequest<{ user?: AuthSessionUser }>('/api/v1/auth/me')
      .then((res) => {
        if (!active) return;
        if (res?.user) {
          handleAuthenticated(res.user, { restoreTab: true });
        } else {
          try {
            window.localStorage.removeItem('whatsads_session_hint');
          } catch {}
        }
      })
      .catch(() => {
        try {
          window.localStorage.removeItem('whatsads_session_hint');
        } catch {}
      })
      .finally(() => {
        if (active) setAuthHydrating(false);
      });
    return () => {
      active = false;
    };
  }, [
    authHydrating,
    bridgeAuthorizeRoute,
    bridgeCheckoutIntentId,
    bridgeStorefrontRoute.isRoute,
    bridgeWorkspaceRoute,
    handleAuthenticated,
    user,
  ]);

  useEffect(() => {
    if (!user) return;
    try {
      window.sessionStorage.setItem('whatsads_ui_tab', activeTab);
      window.sessionStorage.setItem('whatsads_admin_section', adminSection);
    } catch {}
  }, [user, activeTab, adminSection]);

  const performLogout = async () => {
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    try {
      window.localStorage.removeItem('whatsads_session_hint');
      window.sessionStorage.removeItem('whatsads_ui_tab');
      window.sessionStorage.removeItem('whatsads_admin_section');
      window.sessionStorage.removeItem('whatsads_pub_tab');
    } catch {}
    setAuthToken(null);
    setUser(null);
    setNotifications([]);
    setView('public');
  };

  const handleLogout = () => {
    askConfirm({
      title: 'Confirmer la déconnexion',
      message: 'Voulez-vous fermer votre session WhatsAds sur cet appareil ?',
      confirmLabel: 'Se déconnecter',
      danger: true,
      onConfirm: performLogout,
    });
  };

  const handleVerifyOtp = () => {
    askConfirm({
      title: 'Valider le code par e-mail',
      message: 'Confirmer la vérification de votre adresse e-mail avec ce code ?',
      confirmLabel: 'Valider le code',
      onConfirm: async () => {
        setSecMsg(null);
        try {
          const res = await apiRequest<{ emailVerified?: boolean; phoneVerified?: boolean }>('/api/v1/auth/verify-otp', {
            method: 'POST',
            body: { code: otpInput },
          });
          setUser((prev) =>
            prev
              ? {
                  ...prev,
                  emailVerified: Boolean(res?.emailVerified ?? prev.emailVerified),
                  phoneVerified: Boolean(res?.phoneVerified ?? prev.phoneVerified),
                }
              : prev
          );
          setSecMsg('Code OTP vérifié avec succès.');
        } catch (e: unknown) {
          setSecMsg(toFrenchErrorMessage(e, 'Code OTP invalide.'));
        }
      },
    });
  };

  const handleSetupMfa = () => {
    askConfirm({
      title: 'Activer la double protection',
      message: 'Générer une clé secrète pour ajouter une deuxième protection à votre compte ?',
      confirmLabel: 'Générer la clé',
      onConfirm: async () => {
        const res = await apiRequest<{ secret: string; currentVerificationHint: string }>('/api/v1/auth/mfa/setup', {
          method: 'POST',
        });
        setMfaSetup(res);
      },
    });
  };

  const handleEnableMfa = () => {
    askConfirm({
      title: 'Confirmer la double protection',
      message: 'Confirmer l’activation de la double protection sur votre compte ?',
      confirmLabel: 'Activer la protection',
      onConfirm: async () => {
        try {
          await apiRequest('/api/v1/auth/mfa/enable', { method: 'POST', body: { code: mfaCode } });
          setUser((prev) => (prev ? { ...prev, mfaEnabled: true } : prev));
          setMfaSetup(null);
          setSecMsg('Double protection activée sur votre compte.');
        } catch (e: unknown) {
          setSecMsg(toFrenchErrorMessage(e, 'Code temporaire invalide.'));
        }
      },
    });
  };

  const loadPasskeys = useCallback(() => {
    apiRequest<{
      credentials: Array<{
        id: string;
        credential_id: string;
        device_label: string;
        last_used_at: string | null;
        created_at: string;
      }>;
    }>('/api/v1/auth/webauthn/credentials')
      .then((res) => setPasskeys(res.credentials || []))
      .catch(() => {});
  }, []);

  const loadFinancialSecurity = useCallback(() => {
    apiRequest<{
      hasPin: boolean;
      pinLockedUntil: string | null;
      mfaEnabled: boolean;
      passkeyCount: number;
      canUseEmailOtp: boolean;
    }>('/api/v1/auth/financial-security')
      .then((res) => setFinancialStatus(res))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (user && activeTab === 'security') {
      loadPasskeys();
      loadFinancialSecurity();
    }
  }, [user, activeTab, loadPasskeys, loadFinancialSecurity]);

  const handleSavePayoutPin = async () => {
    setSecMsg(null);
    const cleanPin = pinDraft.trim();
    if (!/^\d{4,6}$/.test(cleanPin)) {
      setSecMsg('Le Code PIN financier doit comporter entre 4 et 6 chiffres.');
      return;
    }
    if (cleanPin !== pinConfirmDraft.trim()) {
      setSecMsg('Les deux saisies du Code PIN financier ne correspondent pas.');
      return;
    }
    if (financialStatus?.hasPin && !currentPinOrPass.trim()) {
      setSecMsg(
        usePasswordForPinChange
          ? 'Saisissez votre mot de passe actuel pour modifier le Code PIN.'
          : 'Saisissez votre Code PIN actuel pour le modifier.'
      );
      return;
    }
    setPinBusy(true);
    try {
      const body: Record<string, string> = { payoutPin: cleanPin };
      if (financialStatus?.hasPin) {
        if (usePasswordForPinChange) body.currentPassword = currentPinOrPass.trim();
        else body.currentPin = currentPinOrPass.trim();
      }
      const res = await apiRequest<{ message?: string }>('/api/v1/auth/payout-pin', {
        method: 'POST',
        body,
      });
      setPinDraft('');
      setPinConfirmDraft('');
      setCurrentPinOrPass('');
      setSecMsg(res.message || 'Code PIN financier enregistré avec succès (protection 0 SMS).');
      loadFinancialSecurity();
    } catch (e: unknown) {
      setSecMsg(toFrenchErrorMessage(e, 'Impossible d’enregistrer le Code PIN financier.'));
    } finally {
      setPinBusy(false);
    }
  };

  const handleRegisterPasskey = async () => {
    setSecMsg(null);
    setPasskeyBusy(true);
    try {
      const regOpts = await apiRequest<{ challengeToken: string; options: Record<string, unknown> }>(
        '/api/v1/auth/webauthn/register/options',
        { method: 'POST', body: {} }
      );
      const { startRegistration } = await import('@simplewebauthn/browser');
      const attestation = await startRegistration({ optionsJSON: regOpts.options as any });
      await apiRequest('/api/v1/auth/webauthn/register/verify', {
        method: 'POST',
        body: {
          challengeToken: regOpts.challengeToken,
          response: attestation,
          deviceLabel: passkeyLabel.trim() || 'Appareil Biométrique / FIDO2',
        },
      });
      setPasskeyLabel('');
      setSecMsg('Passkey / clé biométrique FIDO2 enregistrée avec succès.');
      loadPasskeys();
    } catch (e: unknown) {
      setSecMsg(formatWebAuthnError(e, 'register'));
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleDeletePasskey = async (id: string) => {
    setSecMsg(null);
    try {
      await apiRequest(`/api/v1/auth/webauthn/credentials/${id}`, { method: 'DELETE' });
      setSecMsg('Clé de sécurité supprimée.');
      loadPasskeys();
    } catch (e: unknown) {
      setSecMsg(toFrenchErrorMessage(e, 'Erreur lors de la suppression de la clé.'));
    }
  };

  const handleExportData = () => {
    askConfirm({
      title: 'Télécharger mes données',
      message: 'Télécharger une copie complète des données de votre compte WhatsAds ?',
      confirmLabel: 'Télécharger',
      onConfirm: async () => {
        const data = await apiRequest('/api/v1/auth/export-data');
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `whatsads-export-${user?.id || 'user'}.json`;
        a.click();
        URL.revokeObjectURL(url);
      },
    });
  };

  if (bridgeAuthorizeRoute) {
    return (
      <WorkspaceErrorBoundary label="l’autorisation Bridge" resetKey="bridge_authorize">
        <Suspense fallback={LazyRouteFallback}>
          <BridgeAuthorizeView
            language={language}
            onLanguageChange={handleLanguageChange}
            onAuthenticated={(signedUser) => {
              setUser(signedUser);
            }}
            onExitToHome={() => {
              try {
                window.history.replaceState({}, '', '/');
              } catch {}
              setBridgeAuthorizeRoute(false);
              setView('public');
            }}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
    );
  }

  if (bridgeCheckoutIntentId) {
    return (
      <WorkspaceErrorBoundary label="le paiement Bridge" resetKey={`bridge_checkout:${bridgeCheckoutIntentId}`}>
        <Suspense fallback={LazyRouteFallback}>
          <BridgeCheckoutView
            intentId={bridgeCheckoutIntentId}
            language={language}
            onLanguageChange={handleLanguageChange}
            onAuthenticated={(signedUser) => {
              setUser(signedUser);
            }}
            onOpenDashboard={() => {
              try {
                window.history.replaceState({}, '', '/');
              } catch {}
              setBridgeCheckoutIntentId(null);
              setView(user ? 'workspace' : 'public');
            }}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
    );
  }

  if (bridgeStorefrontRoute.isRoute) {
    return (
      <WorkspaceErrorBoundary label="la boutique Bridge" resetKey={`bridge_storefront:${bridgeStorefrontRoute.intentId}`}>
        <Suspense fallback={LazyRouteFallback}>
          <BridgeStorefrontView
            intentId={bridgeStorefrontRoute.intentId}
            language={language}
            onLanguageChange={handleLanguageChange}
            onAuthenticated={(signedUser) => {
              setUser(signedUser);
            }}
            onOpenDashboard={() => {
              try {
                window.history.replaceState({}, '', '/');
              } catch {}
              setBridgeStorefrontRoute({ isRoute: false, intentId: '' });
              if (user) {
                setActiveTab('local_commerce');
                setView('workspace');
              } else {
                setView('public');
              }
            }}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
    );
  }

  if (bridgeWorkspaceRoute) {
    return (
      <WorkspaceErrorBoundary label="le cockpit campagnes Bridge" resetKey="bridge_workspace">
        <Suspense fallback={LazyRouteFallback}>
          <BridgeWorkspaceView
            language={language}
            onLanguageChange={handleLanguageChange}
            onAuthenticated={(signedUser) => {
              try {
                window.localStorage.setItem('whatsads_session_hint', '1');
              } catch {}
              setUser(signedUser);
            }}
            onExitToHome={() => {
              try {
                window.history.replaceState({}, '', '/');
              } catch {}
              setBridgeWorkspaceRoute(false);
              setView(user ? 'workspace' : 'public');
            }}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
    );
  }

  if (ssoNotice && !bridgeAuthorizeRoute && !bridgeCheckoutIntentId && !bridgeStorefrontRoute.isRoute && !bridgeWorkspaceRoute) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800 rounded-2xl p-6 space-y-4 text-center">
          <div className="text-base font-extrabold text-slate-900 dark:text-white">
            {ssoNotice.title}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {ssoNotice.message}
          </p>
          <button
            type="button"
            onClick={() => setSsoNotice(null)}
            className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold"
          >
            Continuer vers WhatsAds
          </button>
        </div>
      </div>
    );
  }

  if (creatorSlug) {
    const clearCreatorRoute = () => {
      try {
        const u = new URL(window.location.href);
        u.searchParams.delete('creator');
        const nextPath = u.pathname.replace(/^\/createur\/[^/]+\/?$/i, '') || '/';
        window.history.replaceState({}, '', nextPath + (u.search ? u.search : ''));
      } catch {}
      setCreatorSlug(null);
    };

    return (
      <WorkspaceErrorBoundary label="la vitrine créateur" resetKey={`creator:${creatorSlug}`}>
        <Suspense fallback={LazyRouteFallback}>
          <PublicCreatorShowcasePage
            slug={creatorSlug}
            onExitToHome={clearCreatorRoute}
            onLaunchCampaign={() => {
              clearCreatorRoute();
              if (user) {
                setShowLandingPageWhileLoggedIn(false);
                setActiveTab('builder');
                setHighlightCampaignBuilder(true);
              } else {
                setAuthIntent({ mode: 'register', role: 'advertiser' });
                setView('auth');
              }
            }}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
    );
  }

  if (certificateCode) {
    return (
      <WorkspaceErrorBoundary label="la vérification de certificat" resetKey={`cert:${certificateCode}`}>
        <Suspense fallback={LazyRouteFallback}>
          <CertificateVerificationView
            certificateCode={certificateCode}
            onExitToHome={() => {
              try {
                const u = new URL(window.location.href);
                u.searchParams.delete('cert');
                window.history.replaceState({}, '', u.pathname + (u.search ? u.search : ''));
              } catch {}
              setCertificateCode(null);
            }}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
    );
  }

  if (clientReportToken) {
    return (
      <WorkspaceErrorBoundary label="le rapport client" resetKey={`client_report:${clientReportToken}`}>
        <Suspense fallback={LazyRouteFallback}>
          <PublicClientReportView
            shareToken={clientReportToken}
            onExitToHome={() => {
              try {
                const u = new URL(window.location.href);
                u.searchParams.delete('clientReport');
                window.history.replaceState({}, '', u.pathname + (u.search ? u.search : ''));
              } catch {}
              setClientReportToken(null);
            }}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
    );
  }

  if (view === 'about') {
    return (
      <WorkspaceErrorBoundary label="la page À propos" resetKey="about">
        <Suspense fallback={LazyRouteFallback}>
          <AboutPage
            language={language}
            isAutoLanguage={isAutoLanguage}
            onLanguageChange={handleLanguageChange}
            onBack={closeAboutPage}
            onOpenAuth={(mode, role) => {
              try {
                const u = new URL(window.location.href);
                u.searchParams.delete('page');
                window.history.replaceState({}, '', u.pathname + (u.search ? u.search : ''));
              } catch {}
              setShowLandingPageWhileLoggedIn(false);
              setAuthIntent({ mode, role });
              setView('auth');
            }}
            onOpenLegal={(doc, roleSection) => openLegalPage(doc, roleSection, 'about')}
            onOpenContact={(prefillQuestion) => openContactPage('about', prefillQuestion || '')}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
    );
  }

  if (view === 'contact') {
    return (
      <WorkspaceErrorBoundary label="la page Contact" resetKey="contact">
        <Suspense fallback={LazyRouteFallback}>
          <ContactPage
            language={language}
            isAutoLanguage={isAutoLanguage}
            onLanguageChange={handleLanguageChange}
            onBack={closeContactPage}
            onOpenAuth={(mode, role) => {
              try {
                const u = new URL(window.location.href);
                u.searchParams.delete('page');
                window.history.replaceState({}, '', u.pathname + (u.search ? u.search : ''));
              } catch {}
              setShowLandingPageWhileLoggedIn(false);
              setAuthIntent({ mode, role });
              setView('auth');
            }}
            onOpenLegal={(doc, roleSection) => openLegalPage(doc, roleSection, 'contact')}
            onOpenAbout={() => openAboutPage('contact')}
            initialQuestion={contactPrefillQuestion}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
    );
  }

  if (view === 'legal') {
    return (
      <WorkspaceErrorBoundary label="les pages légales" resetKey={`legal:${legalDoc}`}>
        <Suspense fallback={LazyRouteFallback}>
          <LegalPages
            activeDoc={legalDoc}
            initialRoleSection={legalRoleSection}
            language={language}
            isAutoLanguage={isAutoLanguage}
            onLanguageChange={handleLanguageChange}
            onSwitchDoc={(nextDoc) => {
              setLegalDoc(nextDoc);
              try {
                const u = new URL(window.location.href);
                u.searchParams.set('page', nextDoc);
                window.history.replaceState({}, '', u.pathname + u.search);
              } catch {}
            }}
            onBack={closeLegalPage}
            backLabel={
              legalReturnView === 'auth'
                ? 'Retour à l’authentification'
                : legalReturnView === 'contact'
                ? 'Retour au Contact'
                : legalReturnView === 'about'
                ? 'Retour à À propos'
                : 'Retour à l’accueil'
            }
            onOpenAuth={(mode, role) => {
              try {
                const u = new URL(window.location.href);
                u.searchParams.delete('page');
                window.history.replaceState({}, '', u.pathname + (u.search ? u.search : ''));
              } catch {}
              setShowLandingPageWhileLoggedIn(false);
              setAuthIntent({ mode, role });
              setView('auth');
            }}
            onOpenContact={() => openContactPage('legal')}
            onOpenAbout={() => openAboutPage('legal')}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
    );
  }

  if (authHydrating && view === 'public') {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-4 px-4 text-center text-slate-600">
        <BrandLogo size="lg" animated subtitle="Groupe Genuis Box" labelClassName="text-xl sm:text-2xl" />
        <div className="text-xs sm:text-sm font-semibold text-emerald-700 dark:text-emerald-400 tracking-tight animate-pulse">
          L’audience qui rapporte, simplement
        </div>
      </div>
    );
  }

  const handleAdvisorNavigateAction = (action: string) => {
    if (action === 'open_guide') {
      setShowOnboardingGuide(true);
      return;
    }
    if (action === 'view_legal') {
      const legalRole: LegalRoleSection =
        user?.role === 'publisher' || user?.role === 'agency' || user?.role === 'advertiser'
          ? user.role
          : 'all';
      openLegalPage('terms', legalRole, view === 'auth' ? 'auth' : 'public');
      return;
    }

    if (!user) {
      setAuthIntent({ mode: 'register', role: action.includes('agency') ? 'agency' : 'advertiser' });
      setView('auth');
      return;
    }

    setShowLandingPageWhileLoggedIn(false);
    setView('workspace');

    const userIsAdmin =
      user.role.includes('admin') ||
      ['moderator', 'support', 'analyst', 'compliance_officer', 'financier', 'superviseur'].includes(user.role);

    if (user.role === 'publisher') {
      const pubTarget =
        action === 'open_tips'
          ? 'tips'
          : action === 'open_role_guide'
          ? 'guide'
          : action === 'open_publisher_contacts'
          ? 'contacts'
          : action === 'open_channels' || action === 'open_local_commerce'
          ? 'channels'
          : action === 'open_web_monetization' || action === 'open_web_ads'
          ? 'web_monetization'
          : action === 'open_traffic_map'
          ? 'traffic_map'
          : action === 'open_wallet'
          ? 'wallet'
          : action === 'open_community'
          ? 'community'
          : action === 'open_billing_guide'
          ? 'billing_guide'
          : action === 'open_security' || action === 'open_profile'
          ? 'profile'
          : 'campaigns';
      setPublisherTabIntent(pubTarget);
      setPublisherTabNonce((n) => n + 1);
      return;
    }

    if (userIsAdmin) {
      if (action === 'open_admin_tips' || action === 'open_tips') {
        setActiveTab('admin');
        setAdminSection('tips');
      } else if (action === 'open_role_guide') {
        setActiveTab('admin');
        setAdminSection('guide_admin');
      } else if (action === 'open_admin_ai_studio') {
        setActiveTab('admin');
        setAdminSection('ai_studio');
      } else if (action === 'open_ai_studio') {
        setActiveTab('ai_studio');
      } else if (action === 'open_admin_settings') {
        setActiveTab('admin');
        setAdminSection('settings');
      } else if (action === 'open_admin_advisor') {
        setActiveTab('admin');
        setAdminSection('advisor_supervision');
      } else if (action === 'open_admin_web_center' || action === 'open_web_ads' || action === 'open_web_monetization') {
        setActiveTab('admin');
        setAdminSection('web_center');
      } else if (action === 'open_admin_ecosystem' || action === 'open_local_commerce' || action === 'open_smart_links') {
        setActiveTab('admin');
        setAdminSection('ecosystem_v2');
      } else if (action === 'open_admin_seo') {
        setActiveTab('admin');
        setAdminSection('seo_war_room');
      } else if (action === 'open_admin_sanctions') {
        setActiveTab('admin');
        setAdminSection('compliance');
      } else if (action === 'open_admin_forensics') {
        setActiveTab('admin');
        setAdminSection('legal_forensics');
      } else if (action === 'open_admin_payouts') {
        setActiveTab('admin');
        setAdminSection('payout_requests');
      } else if (action === 'open_admin_finance' || action === 'open_wallet') {
        setActiveTab('admin');
        setAdminSection('finance');
      } else if (action === 'open_admin_moderation') {
        setActiveTab('admin');
        setAdminSection('moderation');
      } else if (action === 'open_admin_worth') {
        setActiveTab('admin');
        setAdminSection('worth_control_room');
      } else if (action === 'open_admin_users') {
        setActiveTab('admin');
        setAdminSection('users');
      } else if (action === 'open_admin_database') {
        setActiveTab('admin');
        setAdminSection('database');
      } else if (action === 'open_admin_apps') {
        setActiveTab('admin');
        setAdminSection('apps');
      } else if (action === 'open_community') {
        setActiveTab('admin');
        setAdminSection('community');
      } else if (action === 'open_traffic_map') {
        setActiveTab('traffic_map');
      } else if (action === 'open_marketplace') {
        setActiveTab('marketplace');
      } else if (action === 'open_billing_guide') {
        setActiveTab('billing_guide');
      } else if (action === 'open_builder') {
        setActiveTab('builder');
      } else if (action === 'open_security' || action === 'open_profile') {
        setActiveTab('security');
      } else if (action === 'view_stats' || action === 'open_dashboard') {
        setActiveTab('admin');
        setAdminSection('bi');
      } else {
        setActiveTab('admin');
      }
      return;
    }

    if (action === 'open_tips') {
      setActiveTab('tips');
    } else if (action === 'open_role_guide') {
      setActiveTab('role_guide');
    } else if (action === 'open_ai_studio') {
      setActiveTab('ai_studio');
    } else if (action === 'open_billing_guide') {
      setActiveTab('billing_guide');
    } else if (action === 'open_traffic_map') {
      setMapPreset({});
      setActiveTab('traffic_map');
    } else if (action === 'open_marketplace') {
      setActiveTab('marketplace');
    } else if (action === 'open_profile') {
      if (user.role === 'agency') {
        setAgencyTabIntent('profile');
        setAgencyClientsNonce((n) => n + 1);
        setActiveTab('agency');
      } else {
        setActiveTab('profile');
      }
    } else if (action === 'open_community') {
      if (user.role === 'agency') {
        setAgencyTabIntent('community');
        setAgencyClientsNonce((n) => n + 1);
        setActiveTab('agency');
      } else {
        setActiveTab('overview');
      }
    } else if (action === 'open_web_ads' || action === 'open_web_monetization') {
      if (user.role === 'agency') {
        setAgencyTabIntent('web_ads');
        setAgencyClientsNonce((n) => n + 1);
        setActiveTab('agency');
      } else {
        setAdvertiserWebAdsNonce((n) => Math.max(Date.now(), n + 1));
        setActiveTab('overview');
      }
    } else if (action === 'open_smart_links') {
      setAdvertiserSmartLinksNonce((n) => Math.max(Date.now(), n + 1));
      setActiveTab('overview');
    } else if (action === 'open_local_commerce') {
      if (user.role === 'agency') {
        setAgencyTabIntent('local_commerce');
        setAgencyClientsNonce((n) => n + 1);
        setActiveTab('agency');
      } else {
        setAdvertiserLocalNonce((n) => Math.max(Date.now(), n + 1));
        setActiveTab('overview');
      }
    } else if (action === 'open_builder') {
      setActiveTab('builder');
      setHighlightCampaignBuilder(true);
    } else if (action === 'open_wallet') {
      setActiveTab('wallet');
    } else if (action === 'open_security') {
      setActiveTab('security');
    } else if (action === 'open_agency_clients') {
      setAgencyTabIntent('clients');
      setAgencyClientsNonce((n) => n + 1);
      setActiveTab('agency_clients');
    } else if (action === 'open_agency_spectators') {
      setAgencyTabIntent('spectators');
      setAgencyClientsNonce((n) => n + 1);
      setActiveTab('agency');
    } else if (action === 'open_agency_invoices') {
      setAgencyTabIntent('invoices');
      setAgencyClientsNonce((n) => n + 1);
      setActiveTab('agency');
    } else if (action === 'open_dashboard' || action === 'view_stats') {
      setActiveTab(user.role === 'agency' ? 'agency' : 'overview');
    }
  };

  const renderWithGlobalOverlays = (content: React.ReactNode) => (
    <>
      {content}
      {showOnboardingGuide && (
        <WorkspaceErrorBoundary label="le guide de démarrage" resetKey={`onboarding:${showOnboardingGuide}`}>
          <Suspense fallback={null}>
            <OnboardingGuideModal
              isOpen={showOnboardingGuide}
              role={user?.role || authIntent.role || 'advertiser'}
              userId={user?.id}
              userName={user?.fullName}
              onClose={() => setShowOnboardingGuide(false)}
              onCompleted={() =>
                setUser((prev) => (prev ? { ...prev, hasSeenOnboarding: true } : prev))
              }
            />
          </Suspense>
        </WorkspaceErrorBoundary>
      )}
      <WorkspaceErrorBoundary label="le Conseiller" resetKey={`advisor:${user?.id || 'guest'}`} silent>
        <Suspense fallback={null}>
          <AdvisorChatWidget
            userRole={user?.role || 'visitor'}
            userName={user?.fullName || 'Partenaire'}
            userId={user?.id}
            language={language}
            onOpenGuide={() => setShowOnboardingGuide(true)}
            onNavigateAction={handleAdvisorNavigateAction}
            onStartGpsTour={(tourId) => setActiveGpsTourId(tourId)}
            isOpen={advisorOpen}
            onOpenChange={setAdvisorOpen}
            onUnreadChange={setAdvisorUnread}
            hideMobileFloating={false}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
      {Boolean(user) && !showLandingPageWhileLoggedIn && view === 'workspace' && (
        <ExplorerSpotlight
          open={explorerSpotlightOpen}
          onClose={() => setExplorerSpotlightOpen(false)}
          defaultCountry={user?.countryCode}
        />
      )}
      <VisualGpsOverlay
        tourId={activeGpsTourId}
        onClose={() => setActiveGpsTourId(null)}
        onNavigateAction={handleAdvisorNavigateAction}
        userRole={user?.role || 'visitor'}
        language={language}
      />
    </>
  );

  if (showLandingPageWhileLoggedIn && user && view !== 'auth') {
    return renderWithGlobalOverlays(
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
        <div className="bg-slate-900 text-white px-3 sm:px-4 py-2.5 sm:py-3 text-xs flex flex-wrap sm:flex-nowrap items-center justify-between gap-2 sm:gap-3 sticky top-0 z-50 shadow-md">
          <span className="font-medium leading-snug">
            ✨ Page d’accueil WhatsAds (Connecté : <strong className="text-emerald-300">{user.fullName}</strong>).
          </span>
          <button
            type="button"
            onClick={() => {
              setShowLandingPageWhileLoggedIn(false);
              setView('workspace');
            }}
            className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold text-xs transition-colors shrink-0 shadow-xs"
          >
            Mon tableau de bord ➔
          </button>
        </div>
        <div className="flex-1">
          <PublicShowcase
            language={language}
            isAutoLanguage={isAutoLanguage}
            onLanguageChange={handleLanguageChange}
            onOpenAuth={(mode, role) => {
              setShowLandingPageWhileLoggedIn(false);
              if (mode === 'login' || (role && user.role === role)) {
                setView('workspace');
                return;
              }
              setAuthIntent({ mode, role });
              setView('auth');
            }}
            onOpenLegal={(doc, roleSection) => openLegalPage(doc, roleSection, 'public')}
            onOpenContact={(prefillQuestion) => openContactPage('public', prefillQuestion || '')}
            onOpenAbout={() => openAboutPage('public')}
            onLaunchCampaign={() => {
              setShowLandingPageWhileLoggedIn(false);
              if (user.role === 'publisher') {
                setPublisherTabIntent('campaigns');
                setPublisherTabNonce((n) => n + 1);
              } else {
                setActiveTab('builder');
                setHighlightCampaignBuilder(true);
              }
              setView('workspace');
            }}
            onOpenAdvisor={() => setAdvisorOpen(true)}
          />
        </div>
      </div>
    );
  }

  if (view === 'public') {
    return renderWithGlobalOverlays(
      <PublicShowcase
        language={language}
        isAutoLanguage={isAutoLanguage}
        onLanguageChange={handleLanguageChange}
        onOpenAuth={(mode, role) => {
          setAuthIntent({ mode, role });
          setView('auth');
        }}
        onOpenLegal={(doc, roleSection) => openLegalPage(doc, roleSection, 'public')}
        onOpenContact={(prefillQuestion) => openContactPage('public', prefillQuestion || '')}
        onOpenAbout={() => openAboutPage('public')}
        onLaunchCampaign={() => {
          if (user) {
            setShowLandingPageWhileLoggedIn(false);
            setActiveTab('builder');
            setHighlightCampaignBuilder(true);
          } else {
            setAuthIntent({ mode: 'register', role: 'advertiser' });
            setView('auth');
          }
        }}
        onOpenAdvisor={() => setAdvisorOpen(true)}
      />
    );
  }

  if (view === 'auth' || !user) {
    return renderWithGlobalOverlays(
      <WorkspaceErrorBoundary label="l’authentification" resetKey={`auth:${authIntent.mode}:${authIntent.role}`}>
        <Suspense fallback={LazyRouteFallback}>
          <AuthPortal
            language={language}
            isAutoLanguage={isAutoLanguage}
            onLanguageChange={handleLanguageChange}
            initialMode={authIntent.mode}
            initialRole={authIntent.role}
            onAuthenticated={handleAuthenticated}
            onBackPublic={() => setView('public')}
            onOpenLegal={(doc, roleSection, currentMode) => {
              setAuthIntent((prev) => ({
                mode: currentMode ?? prev.mode,
                role: roleSection && roleSection !== 'all' ? roleSection : prev.role,
              }));
              openLegalPage(doc, roleSection, 'auth');
            }}
            onOpenContact={() => openContactPage('auth')}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
    );
  }

  const isFinancier = user.role === 'financier';
  const isSuperviseur = user.role === 'superviseur';
  const isAdmin =
    user.role.includes('admin') ||
    ['moderator', 'support', 'analyst', 'compliance_officer', 'financier', 'superviseur'].includes(user.role);

  // Mandatory Primary Channel Verification Gate (Email OR Mobile SMS 5-min OTP)
  if (!user.emailVerified && !user.phoneVerified && !isAdmin) {
    return renderWithGlobalOverlays(
      <WorkspaceErrorBoundary label="la vérification du compte" resetKey={`verify:${user.id}`}>
        <Suspense fallback={LazyRouteFallback}>
          <EmailVerificationGate
            user={user}
            onVerified={(res) =>
              setUser((prev) =>
                prev
                  ? {
                      ...prev,
                      emailVerified: Boolean(res?.emailVerified ?? prev.emailVerified),
                      phoneVerified: Boolean(res?.phoneVerified ?? prev.phoneVerified),
                    }
                  : prev
              )
            }
            onLogout={performLogout}
            language={language}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
    );
  }

  if (user.role === 'publisher') {
    return renderWithGlobalOverlays(
      <WorkspaceErrorBoundary label="l’espace éditeur" resetKey={`publisher:${publisherTabIntent || 'home'}:${publisherTabNonce}`}>
        <Suspense fallback={LazyRouteFallback}>
          <PublisherWorkspace
            user={user}
            language={language}
            isAutoLanguage={isAutoLanguage}
            onLanguageChange={handleLanguageChange}
            notifications={notifications}
            onMarkNotificationRead={markNotificationRead}
            onMarkAllNotificationsRead={markAllNotificationsRead}
            onRefreshNotifications={loadNotifications}
            onLogout={performLogout}
            onReturnToHome={() => setShowLandingPageWhileLoggedIn(true)}
            onUserUpdated={setUser}
            liveTrackingEvent={liveTrackingEvent}
            onOpenAdvisor={() => setAdvisorOpen(true)}
            advisorUnread={advisorUnread}
            requestedTab={publisherTabIntent}
            requestedTabNonce={publisherTabNonce}
          />
        </Suspense>
      </WorkspaceErrorBoundary>
    );
  }

  const unreadCount = notifications.filter((n) => !n.read_at).length;

  const caps = user.capabilities;
  const filteredAdminSubOptions = ADMIN_SUB_OPTIONS.filter((sub) => {
    if (user.role === 'super_admin') return true;
    if (caps) {
      switch (sub.id) {
        case 'guide_admin':
          return true;
        case 'finance':
          return Boolean(caps.view_treasury || caps.approve_payouts || caps.resolve_disputes);
        case 'payout_requests':
          return Boolean(caps.approve_payouts || caps.view_treasury);
        case 'payment_methods':
          return Boolean(caps.manage_payment_methods);
        case 'pricing':
          return Boolean(caps.manage_pricing_matrix);
        case 'moderation':
          return Boolean(caps.moderate_campaigns);
        case 'users':
          return Boolean(caps.inspect_users || caps.manage_user_roles);
        case 'publisher_tiers':
          return Boolean(caps.verify_influencers);
        case 'monitoring':
          return Boolean(caps.view_telemetry_traffic || caps.moderate_campaigns || caps.inspect_users);
        case 'bi':
          return Boolean(caps.view_telemetry_traffic || caps.view_treasury);
        case 'worth_control_room':
          return Boolean(caps.moderate_campaigns || caps.inspect_users || caps.view_telemetry_traffic);
        case 'youtube_config':
        case 'ai_studio':
        case 'settings':
        case 'site_settings':
          return Boolean(caps.system_settings_oauth || user.role === 'ops_admin' || user.role === 'finance_admin');
        case 'seo_war_room':
        case 'ecosystem_v2':
          return Boolean(
            caps.view_telemetry_traffic ||
              caps.system_settings_oauth ||
              caps.moderate_campaigns ||
              ['super_admin', 'ops_admin', 'superviseur'].includes(user.role)
          );
        case 'web_center':
          return Boolean(
            caps.view_telemetry_traffic ||
              caps.moderate_campaigns ||
              caps.verify_influencers ||
              caps.inspect_users ||
              ['super_admin', 'ops_admin', 'superviseur', 'moderator'].includes(user.role)
          );
        case 'community':
        case 'apps':
        case 'tips':
          return Boolean(caps.moderate_campaigns || caps.verify_influencers || caps.inspect_users || user.role === 'ops_admin');
        case 'database':
          return Boolean(caps.system_settings_oauth || user.role === 'ops_admin');
        case 'roles':
          return Boolean(caps.manage_user_roles || user.role === 'ops_admin');
        case 'compliance':
          return Boolean(caps.inspect_users || caps.verify_influencers || caps.resolve_disputes);
        case 'legal_forensics':
          return Boolean(
            caps.inspect_users ||
              caps.resolve_disputes ||
              caps.moderate_campaigns ||
              ['super_admin', 'ops_admin', 'superviseur', 'moderator', 'support'].includes(user.role)
          );
        case 'advisor_supervision':
          return Boolean(
            caps.moderate_campaigns ||
              caps.inspect_users ||
              ['super_admin', 'ops_admin', 'support', 'moderator', 'superviseur'].includes(user.role)
          );
        default:
          return user.role === 'ops_admin' || user.role === 'finance_admin';
      }
    }
    if (isFinancier) {
      return ['guide_admin', 'finance', 'payout_requests', 'payment_methods', 'pricing'].includes(sub.id);
    }
    if (isSuperviseur) {
      return ['guide_admin', 'moderation', 'web_center', 'ecosystem_v2', 'worth_control_room', 'advisor_supervision', 'monitoring', 'users', 'publisher_tiers', 'legal_forensics', 'bi'].includes(sub.id);
    }
    return true;
  });

  const handleNotificationNavigate = (item: AppNotificationItem) => {
    const viewHint = (item.link_view || '').toLowerCase();
    const textHint = `${item.title} ${item.body}`.toLowerCase();
    if (isAdmin) {
      setActiveTab('admin');
      if (textHint.includes('conseiller') || textHint.includes('relais humain')) {
        setAdminSection('advisor_supervision');
      } else if (textHint.includes('juridique') || textHint.includes('contentieux') || textHint.includes('forensic')) {
        setAdminSection('legal_forensics');
      } else if (textHint.includes('retrait') || textHint.includes('payout') || textHint.includes('demande de paiement')) {
        setAdminSection('payout_requests');
      } else if (textHint.includes('litige') || textHint.includes('trésorerie')) {
        setAdminSection('finance');
      } else if (textHint.includes('influenceur') || textHint.includes('créateur')) {
        setAdminSection('publisher_tiers');
      } else if (textHint.includes('campagne') || textHint.includes('modération')) {
        setAdminSection('moderation');
      } else if (textHint.includes('fraude') || textHint.includes('sanction') || textHint.includes('kyc')) {
        setAdminSection('compliance');
      } else if (viewHint === 'tips' || textHint.includes('astuce')) {
        setAdminSection('tips');
      } else if (viewHint === 'wallet') {
        setActiveTab(isFinancier ? 'admin' : 'wallet');
      }
      return;
    }

    if (viewHint === 'tips' || textHint.includes('astuce')) {
      setActiveTab('tips');
    } else if (viewHint === 'local_commerce') {
      if (user.role === 'agency') {
        setAgencyTabIntent('local_commerce');
        setAgencyClientsNonce((n) => n + 1);
      } else {
        setAdvertiserLocalNonce((n) => Math.max(Date.now(), n + 1));
      }
      setActiveTab('local_commerce');
    } else if (viewHint === 'wallet' || textHint.includes('paiement') || textHint.includes('solde') || textHint.includes('dépôt')) {
      setActiveTab('wallet');
    } else if (viewHint === 'agency' || (user.role === 'agency' && textHint.includes('agence'))) {
      setAgencyTabIntent(undefined);
      setActiveTab('agency');
    } else if (viewHint === 'traffic_map') {
      setActiveTab('traffic_map');
    } else if (viewHint === 'security') {
      setActiveTab('security');
    } else if (viewHint === 'profile') {
      setActiveTab('profile');
    } else {
      setActiveTab(user.role === 'agency' ? 'agency' : 'overview');
    }
  };

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    mobileLabel: string;
    group: 'Pilotage' | 'Croissance & Réseau' | 'Finances & Sécurité';
    icon: typeof LayoutDashboard;
    show: boolean;
    mobilePriority?: number;
  }> = [
    { id: 'overview', label: 'Mes Campagnes', mobileLabel: 'Campagnes', group: 'Pilotage', icon: LayoutDashboard, show: !isAdmin, mobilePriority: 1 },
    {
      id: 'admin',
      label: isFinancier ? 'Gestion Trésorerie' : isSuperviseur ? 'Supervision Opérations' : 'Back-Office Admin',
      mobileLabel: isFinancier ? 'Finance' : isSuperviseur ? 'Supervision' : 'Admin',
      group: 'Pilotage',
      icon: Shield,
      show: isAdmin,
      mobilePriority: 1,
    },
    { id: 'admin_contacts', label: 'Contacts Éditeurs', mobileLabel: 'Contacts', group: 'Croissance & Réseau', icon: Users, show: isAdmin && !isFinancier, mobilePriority: 2 },
    { id: 'traffic_map', label: 'Carte des Visites', mobileLabel: 'Visites', group: 'Pilotage', icon: Globe, show: !isFinancier, mobilePriority: 6 },
    { id: 'agency', label: 'Agency Center', mobileLabel: 'Agence', group: 'Pilotage', icon: Building2, show: user.role === 'agency', mobilePriority: 2 },
    { id: 'builder', label: 'Créer une campagne', mobileLabel: 'Créer', group: 'Croissance & Réseau', icon: PlusCircle, show: user.role === 'advertiser' || user.role === 'agency' || (isAdmin && !isFinancier && !isSuperviseur), mobilePriority: 3 },
    { id: 'ai_studio', label: 'Studio Créa', mobileLabel: 'Studio Créa', group: 'Croissance & Réseau', icon: Wand2, show: user.role === 'advertiser' || user.role === 'agency' || (isAdmin && !isFinancier && !isSuperviseur), mobilePriority: 4 },
    { id: 'agency_clients', label: 'Gestion des Clients', mobileLabel: 'Client', group: 'Pilotage', icon: Briefcase, show: user.role === 'agency', mobilePriority: 3 },
    { id: 'local_commerce', label: 'Vitrines & Local', mobileLabel: 'Vitrines', group: 'Pilotage', icon: Store, show: user.role === 'agency' || user.role === 'advertiser', mobilePriority: 5 },
    { id: 'marketplace', label: 'Catalogue Éditeurs', mobileLabel: 'Éditeurs', group: 'Croissance & Réseau', icon: Store, show: !isFinancier, mobilePriority: 7 },
    { id: 'wallet', label: 'Portefeuille & Historique', mobileLabel: 'Solde', group: 'Finances & Sécurité', icon: Wallet, show: !isAdmin || isFinancier, mobilePriority: 4 },
    {
      id: 'role_guide',
      label: isAdmin ? 'Guide Admin & Équipe' : user.role === 'agency' ? 'Guide Agence' : 'Guide Annonceur',
      mobileLabel: 'Guide',
      group: 'Pilotage',
      icon: BookOpen,
      show: true,
      mobilePriority: 8,
    },
    {
      id: 'tips',
      label: 'Astuces & Bonnes Pratiques',
      mobileLabel: 'Astuces',
      group: 'Pilotage',
      icon: Lightbulb,
      show: user.role === 'advertiser' || user.role === 'agency',
      mobilePriority: 7,
    },
    { id: 'billing_guide', label: 'Modèles de facturation', mobileLabel: 'Facturation', group: 'Finances & Sécurité', icon: BookOpen, show: true, mobilePriority: 8 },
    { id: 'profile', label: 'Mon Profil & Exports', mobileLabel: 'Profil', group: 'Finances & Sécurité', icon: User, show: user.role === 'advertiser', mobilePriority: 5 },
    { id: 'security', label: 'Sécurité & Vérification', mobileLabel: 'Sécurité', group: 'Finances & Sécurité', icon: UserCheck, show: true, mobilePriority: 9 },
  ];

  const visibleNavItems = navItems.filter((n) => n.show);
  const mobileSorted = [...visibleNavItems].sort((a, b) => (a.mobilePriority ?? 99) - (b.mobilePriority ?? 99));
  const mobilePrimaryTabs = mobileSorted.slice(0, 5);
  const mobileDrawerTabs = mobileSorted.slice(5);

  const workspaceBadge = user.role === 'super_admin'
    ? 'Super Admin'
    : isFinancier
    ? 'Espace Financier'
    : isSuperviseur
    ? 'Espace Superviseur'
    : isAdmin
    ? 'Administration'
    : user.role === 'agency'
    ? 'Espace Agence'
    : 'Espace Annonceur';

  const initials = user.fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'WA';

  return renderWithGlobalOverlays(
    <div className="min-h-screen bg-slate-50 flex">
      {/* Persistent Left Sidebar (264px PC & Web) */}
      <aside className="hidden md:flex w-[264px] bg-white border-r border-slate-200 flex-col justify-between p-4 shrink-0 sticky top-0 h-screen">
        <div className="space-y-6 overflow-y-auto">
          <div className="px-2 pt-1 pb-3 border-b border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <BrandLogo size="sm" subtitle="Groupe Genuis Box" labelClassName="text-base" />
              <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-md shrink-0">
                {workspaceBadge}
              </span>
            </div>
          </div>

          <nav className="space-y-5">
            {(['Pilotage', 'Croissance & Réseau', 'Finances & Sécurité'] as const).map((groupName) => {
              const items = navItems.filter((n) => n.show && n.group === groupName);
              if (items.length === 0) return null;
              return (
                <div key={groupName} className="space-y-1">
                  <div className="px-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                    {groupName}
                  </div>
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;

                    if (item.id === 'admin') {
                      return (
                        <div key="admin" className="space-y-1">
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTab('admin');
                              setAdminSubMenuOpen((v) => !v);
                            }}
                            className={`w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-semibold transition-colors ${
                              active
                                ? 'bg-emerald-50 text-emerald-900 border-l-2 border-emerald-600'
                                : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 truncate">
                              <Shield className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
                              <span className="truncate">{item.label}</span>
                            </span>
                            {adminSubMenuOpen ? (
                              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            ) : (
                              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            )}
                          </button>

                          {adminSubMenuOpen && (
                            <div className="pl-4 pr-1 py-1 space-y-0.5 border-l-2 border-emerald-100/80 ml-3.5">
                              {filteredAdminSubOptions.map((sub) => {
                                const SubIcon = sub.icon;
                                const isSubActive = activeTab === 'admin' && adminSection === sub.id;
                                return (
                                  <button
                                    key={sub.id}
                                    type="button"
                                    data-guide-target={`admin-${sub.id}`}
                                    onClick={() => {
                                      setActiveTab('admin');
                                      setAdminSection(sub.id);
                                    }}
                                    className={`w-full flex items-center gap-2 px-2.5 py-1.5 rounded-md text-[11px] transition-colors text-left ${
                                      isSubActive
                                        ? 'bg-emerald-600 text-white font-bold shadow-xs'
                                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 font-medium'
                                    }`}
                                  >
                                    <SubIcon className={`w-3.5 h-3.5 shrink-0 ${isSubActive ? 'text-white' : 'text-slate-400'}`} />
                                    <span className="truncate">{sub.label}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      );
                    }

                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-guide-target={`nav-${item.id}`}
                        onClick={() => {
                          if (item.id === 'traffic_map') setMapPreset({});
                          if (item.id === 'agency_clients') setAgencyClientsNonce((n) => n + 1);
                          if (item.id === 'agency') setAgencyTabIntent(undefined);
                          if (item.id === 'overview') setAdvertiserTipsNonce(0);
                          setActiveTab(item.id);
                        }}
                        className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-emerald-50 text-emerald-900 font-semibold border-l-2 border-emerald-600'
                            : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
                        <span className="truncate">{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>
        </div>

        <div className="pt-3 border-t border-slate-100 space-y-2">
          <div className="flex items-center gap-2.5 px-2 py-1.5" data-no-translate="true">
            <div className="w-8 h-8 rounded-lg bg-slate-900 text-white text-xs font-bold flex items-center justify-center shrink-0">
              {initials}
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 truncate">{user.fullName}</div>
              <div className="text-[11px] text-slate-500 truncate">{user.email} · {user.countryCode}</div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowLandingPageWhileLoggedIn(true)}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50 rounded-lg transition-colors mb-1"
          >
            <Home className="w-4 h-4" />
            Accueil WhatsAds
          </button>
          <button
            type="button"
            onClick={handleLogout}
            className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-600 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
          >
            <LogOut className="w-4 h-4" />
            Déconnexion
          </button>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Sticky Mobile & Desktop Workspace Header (56px mobile, overflow-safe) */}
        <header className="sticky top-0 z-30 h-14 max-w-full overflow-x-clip bg-white/95 backdrop-blur-md border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1 overflow-hidden pr-1">
            <BrandLogo size="xs" iconOnly className="md:hidden shrink-0" />
            <div className="text-xs sm:text-sm text-slate-500 min-w-0 truncate">
              <span className="hidden sm:inline">WhatsAds / </span>
              <span className="font-bold text-slate-900 truncate">
                {activeTab === 'admin'
                  ? `${isFinancier ? 'Finance' : isSuperviseur ? 'Supervision' : 'Admin'} · ${filteredAdminSubOptions.find((s) => s.id === adminSection)?.label || 'Back-Office'}`
                  : navItems.find((i) => i.id === activeTab)?.label}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 sm:gap-2 relative shrink-0">
            <OfflineIndicator />
            <button
              type="button"
              onClick={() => setExplorerSpotlightOpen(true)}
              className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl border border-slate-200 hover:bg-emerald-50 hover:border-emerald-200 text-slate-600 hover:text-emerald-700 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              aria-label="Rechercher des vitrines et services locaux (Ctrl+K)"
              title="Rechercher des services locaux (Ctrl+K)"
            >
              <Search className="w-4 h-4" />
            </button>
            <div className="hidden sm:block">
              <PWAInstallButton compact />
            </div>
            <button
              type="button"
              onClick={() => setShowLandingPageWhileLoggedIn(true)}
              className="hidden sm:flex md:hidden w-9 h-9 rounded-xl border border-slate-200 hover:bg-emerald-50 text-emerald-700 items-center justify-center transition-colors shrink-0"
              aria-label="Page d'accueil WhatsAds"
              title="Page d'accueil WhatsAds (sans se déconnecter)"
            >
              <Home className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('traffic_map')}
              className={`hidden sm:flex md:hidden w-9 h-9 rounded-xl border items-center justify-center transition-colors shrink-0 ${
                activeTab === 'traffic_map'
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-700'
                  : 'border-slate-200 hover:bg-slate-50 text-slate-700'
              }`}
              aria-label="Carte des Visites"
              title="Carte des Visites"
            >
              <Globe className="w-4 h-4" />
            </button>
            <div className="relative shrink-0">
              <select
                value={currentCurrency}
                onChange={(e) => handleCurrencyChange(e.target.value as CurrencyCode)}
                className="h-9 sm:h-10 max-w-[74px] sm:max-w-none px-1.5 sm:px-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-[11px] sm:text-xs font-bold text-slate-800 transition-colors cursor-pointer outline-none"
                title="Devise d'affichage des tarifs & soldes"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.flag} {c.code}
                  </option>
                ))}
              </select>
            </div>
            <ThemeSwitcher className="hidden md:inline-flex" />
            <LanguageSwitcher language={language} isAutoMode={isAutoLanguage} onChange={handleLanguageChange} compact />
            <button
              type="button"
              onClick={() => setAdvisorOpen(true)}
              aria-label="Conseiller WhatsAds"
              title="Ouvrir le Conseiller WhatsAds"
              className="md:hidden relative w-9 h-9 rounded-xl border border-emerald-200 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
            >
              <Bot className="w-4 h-4" />
              {advisorUnread && (
                <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-500 border-2 border-white pointer-events-none" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                loadNotifications();
                setShowNotifs((v) => !v);
              }}
              data-testid="notification-bell-btn"
              className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-700 flex items-center justify-center transition-colors shrink-0 cursor-pointer"
              aria-label="Notifications"
              aria-expanded={showNotifs}
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-emerald-600 text-white text-[10px] font-mono font-bold tabular-nums flex items-center justify-center pointer-events-none">
                  {unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setShowExitChoiceModal(true)}
              className="md:hidden w-9 h-9 rounded-xl border border-slate-200 hover:bg-rose-50 text-slate-600 hover:text-rose-700 flex items-center justify-center transition-colors shrink-0"
              aria-label="Sortie"
              title="Sortie (Accueil ou Déconnexion)"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </header>

        {/* Viewport Body */}
        <main className="flex-1 px-4 sm:px-6 pt-4 pb-24 md:py-6 max-w-7xl w-full mx-auto">
          <WorkspaceErrorBoundary
            resetKey={`${activeTab}:${aiStudioRetryNonce}`}
            label={activeTab === 'ai_studio' ? 'Studio Créa' : 'ce module'}
            onRetry={activeTab === 'ai_studio' ? () => setAiStudioRetryNonce((n) => n + 1) : undefined}
          >
            <Suspense fallback={<div className="py-16 text-center text-xs text-slate-500">Chargement du module…</div>}>
            {activeTab === 'overview' && (
              <AdvertiserWorkspace
                requestedTab={
                  advertiserSmartLinksNonce > advertiserWebAdsNonce &&
                  advertiserSmartLinksNonce > advertiserLocalNonce &&
                  advertiserSmartLinksNonce > advertiserTipsNonce
                    ? 'smart_links'
                    : advertiserWebAdsNonce > advertiserLocalNonce && advertiserWebAdsNonce > advertiserTipsNonce
                    ? 'web_ads'
                    : advertiserLocalNonce > advertiserTipsNonce
                      ? 'local_commerce'
                      : advertiserTipsNonce > 0
                        ? 'tips'
                        : undefined
                }
                requestedTabNonce={Math.max(
                  advertiserTipsNonce,
                  advertiserLocalNonce,
                  advertiserWebAdsNonce,
                  advertiserSmartLinksNonce
                )}
                initialWebPrefill={webAdsBuilderPrefill}
                onCreateCampaign={(prefill) => {
                  setEditingDraftCampaignId(null);
                  if (prefill && (prefill.url || prefill.name)) {
                    setStorefrontCampaignPrefill({ ...prefill, nonce: Date.now() });
                  }
                  setActiveTab('builder');
                }}
                onEditDraftCampaign={(campaignId) => {
                  setEditingDraftCampaignId(campaignId);
                  setActiveTab('builder');
                }}
                onOpenStudio={() => setActiveTab('ai_studio')}
                onOpenTrafficMap={(opts) => {
                  setMapPreset(opts);
                  setActiveTab('traffic_map');
                }}
                onUserFullNameChange={(fn) => setUser((prev) => (prev ? { ...prev, fullName: fn } : prev))}
              />
            )}
            {activeTab === 'profile' && (
              <AdvertiserWorkspace
                initialTab="profile"
                onCreateCampaign={(prefill) => {
                  setEditingDraftCampaignId(null);
                  if (prefill && (prefill.url || prefill.name)) {
                    setStorefrontCampaignPrefill({ ...prefill, nonce: Date.now() });
                  }
                  setActiveTab('builder');
                }}
                onEditDraftCampaign={(campaignId) => {
                  setEditingDraftCampaignId(campaignId);
                  setActiveTab('builder');
                }}
                onUserFullNameChange={(fn) => setUser((prev) => (prev ? { ...prev, fullName: fn } : prev))}
              />
            )}
            {activeTab === 'builder' && (
              <CampaignBuilder
                defaultCountry={user.countryCode}
                userRole={user.role}
                highlightRemaining={highlightCampaignBuilder}
                editingDraftCampaignId={editingDraftCampaignId}
                onClearEditingDraft={() => setEditingDraftCampaignId(null)}
                initialStorefrontPrefill={storefrontCampaignPrefill}
                onConsumedStorefrontPrefill={() => setStorefrontCampaignPrefill(null)}
                onCampaignCreated={() => {
                  setEditingDraftCampaignId(null);
                  setHighlightCampaignBuilder(false);
                  setStudioCampaignContext(null);
                  setPendingStudioReturn(null);
                  setStorefrontCampaignPrefill(null);
                  setActiveTab('overview');
                }}
                onOpenAiStudio={(ctx) => {
                  setStudioCampaignContext(ctx);
                  setActiveTab('ai_studio');
                }}
                onOpenWebCampaignStudio={(prefill) => {
                  setWebAdsBuilderPrefill({ ...prefill, nonce: Date.now() });
                  setAdvertiserWebAdsNonce((n) => Math.max(Date.now(), n + 1));
                  setActiveTab('overview');
                }}
                pendingStudioReturn={pendingStudioReturn}
                onConsumedStudioReturn={() => setPendingStudioReturn(null)}
              />
            )}
            {activeTab === 'ai_studio' && (
              <AIStudioWorkspace
                userRole={user.role}
                preferredCurrency={studioCampaignContext?.currency || currentCurrency}
                campaignContext={studioCampaignContext}
                onClearCampaignContext={() => {
                  setStudioCampaignContext(null);
                  setActiveTab('builder');
                }}
                onOpenLocalCommerce={() => {
                  if (user.role === 'agency') {
                    setAgencyTabIntent('local_commerce');
                    setAgencyClientsNonce((n) => Math.max(Date.now(), n + 1));
                    setActiveTab('agency');
                  } else {
                    setAdvertiserLocalNonce((n) => Math.max(Date.now(), n + 1));
                    setActiveTab('overview');
                  }
                }}
                onReturnToCampaign={(payload) => {
                  setPendingStudioReturn(payload);
                  setStudioCampaignContext(null);
                  setActiveTab('builder');
                }}
                onNavigateToWallet={() => setActiveTab('wallet')}
              />
            )}
            {(activeTab === 'agency' || activeTab === 'agency_clients' || (activeTab === 'local_commerce' && user.role === 'agency')) && (
              <AgencyWorkspace
                requestedTab={activeTab === 'agency_clients' ? 'clients' : activeTab === 'local_commerce' ? 'local_commerce' : agencyTabIntent}
                requestedTabNonce={agencyClientsNonce}
                liveIncomingEvent={liveTrackingEvent}
                onCreateCampaign={(prefill) => {
                  if (prefill && (prefill.url || prefill.name)) {
                    setStorefrontCampaignPrefill({ ...prefill, nonce: Date.now() });
                  }
                  setActiveTab('builder');
                }}
                onOpenStudio={() => setActiveTab('ai_studio')}
                onInspectMap={(opts) => {
                  setMapPreset(opts);
                  setActiveTab('traffic_map');
                }}
              />
            )}
            {activeTab === 'local_commerce' && user.role === 'advertiser' && (
              <AdvertiserWorkspace
                initialTab="local_commerce"
                onCreateCampaign={(prefill) => {
                  if (prefill && (prefill.url || prefill.name)) {
                    setStorefrontCampaignPrefill({ ...prefill, nonce: Date.now() });
                  }
                  setActiveTab('builder');
                }}
                onOpenStudio={() => setActiveTab('ai_studio')}
                onOpenTrafficMap={(opts) => {
                  setMapPreset(opts);
                  setActiveTab('traffic_map');
                }}
                onUserFullNameChange={(fn) => setUser((prev) => (prev ? { ...prev, fullName: fn } : prev))}
              />
            )}
            {activeTab === 'wallet' && (
              <WalletLedgerPanel
                userRole={user.role}
                countryCode={user.countryCode}
              />
            )}
            {activeTab === 'billing_guide' && <BillingModelsGuidePage userRole={user.role} />}
            {activeTab === 'role_guide' && (
              <RoleGuidePanel
                role={isAdmin ? 'admin' : user.role === 'agency' ? 'agency' : 'advertiser'}
                onCreateCampaign={
                  user.role === 'advertiser' || user.role === 'agency'
                    ? () => setActiveTab('builder')
                    : undefined
                }
                onOpenBillingGuide={() => setActiveTab('billing_guide')}
                onOpenAdvisor={() => setAdvisorOpen(true)}
              />
            )}
            {activeTab === 'tips' && (
              <TipsPanel
                onCreateCampaign={
                  user.role === 'advertiser' || user.role === 'agency'
                    ? () => setActiveTab('builder')
                    : undefined
                }
                onNavigateAgencyTab={
                  user.role === 'agency'
                    ? (nextTab) => {
                        setAgencyTabIntent(nextTab);
                        setAgencyClientsNonce((n) => n + 1);
                        setActiveTab(nextTab === 'clients' ? 'agency_clients' : 'agency');
                      }
                    : undefined
                }
              />
            )}
            {activeTab === 'admin' && (
              <AdminBackOffice activeSection={adminSection} onNavigateSection={setAdminSection} />
            )}
            {activeTab === 'admin_contacts' && isAdmin && <AdminPublisherContacts />}
            {activeTab === 'traffic_map' && (
              <WorldTrafficMap
                liveIncomingEvent={liveTrackingEvent}
                compactMobile
                initialClientId={mapPreset.clientId}
                initialCampaignId={mapPreset.campaignId}
                initialDomainScope={mapPreset.domainScope}
              />
            )}
            </Suspense>
          </WorkspaceErrorBoundary>
          {activeTab === 'marketplace' && (
            <MarketplaceView
              canCreateCampaign={user.role === 'advertiser' || user.role === 'agency' || isAdmin}
              onCreateCampaign={() => setActiveTab('builder')}
            />
          )}
          {activeTab === 'security' && (
            <div className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 max-w-2xl space-y-5">
              <h3 className="text-base font-bold text-slate-900">Sécurité du compte &amp; Certification Bi-Canal</h3>
              {secMsg && <div className="bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs rounded-xl p-3">{secMsg}</div>}

              <div className="space-y-2 border-b border-slate-100 pb-4 text-xs">
                <div className="font-semibold text-slate-800">
                  Vérification de votre e-mail :{' '}
                  {user.email.endsWith('@mobile.whatsads.com')
                    ? 'Compte inscrit par téléphone (pas d’e-mail personnel associé)'
                    : user.emailVerified
                    ? `Vérifié (${user.email})`
                    : 'En attente'}
                </div>
                {!user.emailVerified && !user.email.endsWith('@mobile.whatsads.com') && (
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value)}
                      placeholder="Code à 6 chiffres (validité 5 min)"
                      className="text-xs font-mono border border-slate-300 rounded-xl px-3 py-2.5 w-full sm:w-64 min-h-[44px]"
                    />
                    <button
                      type="button"
                      onClick={handleVerifyOtp}
                      className="px-4 py-2.5 min-h-[44px] bg-emerald-600 text-white font-semibold rounded-xl"
                    >
                      Valider le code
                    </button>
                  </div>
                )}
              </div>

              <div className="space-y-3 border-b border-slate-100 pb-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-800">
                      Code PIN de Retrait Financier :{' '}
                      {financialStatus?.hasPin ? (
                        <span className="text-emerald-700 font-bold">Configuré</span>
                      ) : (
                        <span className="text-amber-700 font-bold">À définir</span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      Protège vos retraits et virements avec une confirmation immédiate et sécurisée.
                    </p>
                  </div>
                </div>
                <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2.5">
                  {financialStatus?.hasPin && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <label className="text-[11px] font-semibold text-slate-700">
                          {usePasswordForPinChange ? 'Mot de passe actuel' : 'Code PIN actuel'}
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            setUsePasswordForPinChange((p) => !p);
                            setCurrentPinOrPass('');
                          }}
                          className="text-[11px] font-semibold text-emerald-700 hover:underline"
                        >
                          {usePasswordForPinChange ? 'Utiliser mon PIN actuel' : 'PIN oublié ? Utiliser mon mot de passe'}
                        </button>
                      </div>
                      <input
                        type="password"
                        value={currentPinOrPass}
                        onChange={(e) => setCurrentPinOrPass(e.target.value)}
                        placeholder={usePasswordForPinChange ? 'Mot de passe de votre compte' : 'Code PIN actuel (4–6 chiffres)'}
                        className="w-full sm:w-72 text-xs font-mono border border-slate-300 rounded-xl px-3 py-2 bg-white"
                      />
                    </div>
                  )}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={pinDraft}
                      onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, ''))}
                      placeholder={financialStatus?.hasPin ? 'Nouveau PIN (4–6 chiffres)' : 'Créer PIN (4–6 chiffres)'}
                      className="text-xs font-mono border border-slate-300 rounded-xl px-3 py-2 bg-white"
                    />
                    <input
                      type="password"
                      inputMode="numeric"
                      maxLength={6}
                      value={pinConfirmDraft}
                      onChange={(e) => setPinConfirmDraft(e.target.value.replace(/\D/g, ''))}
                      placeholder="Confirmer le Code PIN"
                      className="text-xs font-mono border border-slate-300 rounded-xl px-3 py-2 bg-white"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={pinBusy}
                    onClick={() => void handleSavePayoutPin()}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold"
                  >
                    {pinBusy
                      ? 'Enregistrement...'
                      : financialStatus?.hasPin
                      ? 'Mettre à jour le Code PIN financier'
                      : 'Activer mon Code PIN financier'}
                  </button>
                </div>
              </div>

              <div className="space-y-2 border-b border-slate-100 pb-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-800">
                      Téléphone mobile réel (Inscription mobile &amp; badge SIM optionnel) :{' '}
                      {user.phoneVerified ? (
                        <span className="text-emerald-700 font-bold">Certifié ({user.phone || 'Mobile SIM'})</span>
                      ) : (
                        <span className="text-slate-600 font-semibold">Optionnel</span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 mt-0.5">
                      La vérification par téléphone permet d’obtenir le badge de profil vérifié. Vos campagnes et vos retraits ne nécessitent aucun SMS.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setPhoneCertReason(
                        user.phoneVerified
                          ? 'Mettez à jour votre numéro mobile SIM WhatsAds (vérification unique par SMS).'
                          : 'Certifiez votre numéro mobile réel par SMS OTP unique (5 min) pour obtenir le badge SIM vérifiée.'
                      );
                      setShowPhoneCertModal(true);
                    }}
                    className="px-4 py-2 min-h-[40px] rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-semibold"
                  >
                    {user.phoneVerified ? 'Mettre à jour le mobile' : 'Certifier mon mobile'}
                  </button>
                </div>
              </div>

              <div className="space-y-2 border-b border-slate-100 pb-4 text-xs">
                <div className="font-semibold text-slate-800">
                  Double protection du compte : {user.mfaEnabled ? 'Activée' : 'Désactivée'}
                </div>
                {!user.mfaEnabled && !mfaSetup && (
                  <button
                    type="button"
                    onClick={handleSetupMfa}
                    className="px-4 py-2.5 min-h-[44px] bg-slate-900 text-white font-semibold rounded-xl"
                  >
                    Activer la double protection
                  </button>
                )}
                {mfaSetup && (
                  <div className="space-y-2 bg-slate-50 border border-slate-200 rounded-xl p-3">
                    <div>Clé de sécurité : <span className="font-mono font-bold">{mfaSetup.secret}</span></div>
                    <div className="text-slate-500">Code temporaire actuel : <span className="font-mono">{mfaSetup.currentVerificationHint}</span></div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <input
                        type="text"
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value)}
                        placeholder="Code 6 chiffres"
                        className="font-mono border border-slate-300 rounded-xl px-3 py-2 min-h-[44px]"
                      />
                      <button
                        type="button"
                        onClick={handleEnableMfa}
                        className="px-4 py-2 min-h-[44px] bg-emerald-600 text-white font-semibold rounded-xl"
                      >
                        Confirmer l’activation
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="space-y-3 border-b border-slate-100 pb-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-800 flex items-center gap-1.5">
                      <Fingerprint className="w-4 h-4 text-emerald-700" />
                      Clés de sécurité FIDO2 / Passkeys ({passkeys.length})
                    </div>
                    <p className="text-[11px] text-slate-500">
                      Authentification biométrique sans mot de passe (recommandée pour les comptes Admin &amp; Trésorerie).
                    </p>
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={passkeyLabel}
                    onChange={(e) => setPasskeyLabel(e.target.value)}
                    placeholder="Nom de l'appareil (ex: MacBook Pro / YubiKey)"
                    className="text-xs border border-slate-300 rounded-xl px-3 py-2 w-full sm:w-72"
                  />
                  <button
                    type="button"
                    disabled={passkeyBusy}
                    onClick={() => void handleRegisterPasskey()}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <Fingerprint className="w-3.5 h-3.5" />
                    {passkeyBusy ? 'Enregistrement...' : 'Ajouter une Passkey / Biométrie'}
                  </button>
                </div>
                {passkeys.length > 0 && (
                  <div className="space-y-1.5">
                    {passkeys.map((pk) => (
                      <div
                        key={pk.id}
                        className="flex items-center justify-between gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200"
                      >
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">{pk.device_label}</div>
                          <div className="text-[10px] font-mono text-slate-500">
                            Ajoutée le {new Date(pk.created_at).toLocaleDateString('fr-FR')}
                            {pk.last_used_at ? ` · Dernière utilisation ${new Date(pk.last_used_at).toLocaleDateString('fr-FR')}` : ''}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => void handleDeletePasskey(pk.id)}
                          className="p-2 rounded-lg text-rose-600 hover:bg-rose-50 transition-colors"
                          title="Supprimer cette clé"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="space-y-2 border-b border-slate-100 pb-4 text-xs">
                <div className="font-semibold text-slate-800">
                  Devise d'affichage préférée : <span className="font-mono font-bold text-emerald-800">{currentCurrency}</span>
                </div>
                <p className="text-slate-500">
                  Sélectionnez votre devise de référence. Tous les montants, budgets et rapports seront convertis automatiquement.
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {SUPPORTED_CURRENCIES.map((c) => (
                    <button
                      key={c.code}
                      type="button"
                      onClick={() => handleCurrencyChange(c.code)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                        currentCurrency === c.code
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200'
                      }`}
                    >
                      <span>{c.flag}</span>
                      <span>{c.code}</span>
                      <span className="text-[10px] font-normal opacity-80 hidden sm:inline">({c.symbol})</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-3 text-xs">
                <button
                  type="button"
                  onClick={handleExportData}
                  className="px-4 py-2.5 min-h-[44px] border border-slate-300 rounded-xl font-medium hover:bg-slate-50"
                >
                  Télécharger mes données
                </button>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Fixed Native Bottom Tab Bar (Mobile < md, 64px, max 5 items for thumb clarity) */}
      <nav
        aria-label="Navigation mobile espace"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-white/95 backdrop-blur-md border-t border-slate-200 px-1 flex items-center justify-around"
      >
        {mobilePrimaryTabs.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id === 'agency_clients') setAgencyClientsNonce((n) => n + 1);
                if (item.id === 'agency') setAgencyTabIntent(undefined);
                if (item.id === 'overview') setAdvertiserTipsNonce(0);
                setActiveTab(item.id);
                setShowMobileMenuDrawer(false);
              }}
              className={`flex-1 h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 transition-colors ${
                active ? 'text-emerald-700' : 'text-slate-500'
              }`}
            >
              <Icon className={`w-5 h-5 ${active ? 'stroke-[2.4]' : ''}`} />
              <span className={`text-[10px] leading-none truncate max-w-full ${active ? 'font-bold' : 'font-medium'}`}>
                {item.mobileLabel}
              </span>
            </button>
          );
        })}

        <button
          type="button"
          onClick={() => setShowMobileMenuDrawer(true)}
          aria-expanded={showMobileMenuDrawer}
          aria-label="Plus de menus"
          className={`flex-1 h-12 flex flex-col items-center justify-center gap-0.5 rounded-xl px-1 transition-colors ${
            showMobileMenuDrawer || mobileDrawerTabs.some((t) => t.id === activeTab)
              ? 'text-emerald-700'
              : 'text-slate-500'
          }`}
        >
          <MoreHorizontal className="w-5 h-5" />
          <span className="text-[10px] leading-none font-medium">Plus</span>
        </button>
      </nav>

      {/* Mobile Native Bottom-Sheet Menu Drawer */}
      {showMobileMenuDrawer && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-end"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowMobileMenuDrawer(false);
          }}
        >
          <div className="bg-white dark:bg-slate-900 w-full max-h-[86vh] overflow-y-auto rounded-t-3xl p-5 pb-8 space-y-3 shadow-2xl border-t border-slate-200 dark:border-slate-800">
            <div className="w-10 h-1.5 bg-slate-300 dark:bg-slate-700 rounded-full mx-auto" />
            <div className="flex items-center justify-between">
              <span className="text-sm font-extrabold text-slate-900 dark:text-white">Navigation WhatsAds</span>
              <button
                type="button"
                onClick={() => setShowMobileMenuDrawer(false)}
                className="w-10 h-10 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                aria-label="Fermer menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <ThemeSwitcher variant="drawer" />
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      if (item.id === 'agency_clients') setAgencyClientsNonce((n) => n + 1);
                      if (item.id === 'agency') setAgencyTabIntent(undefined);
                      if (item.id === 'overview') setAdvertiserTipsNonce(0);
                      setActiveTab(item.id);
                      setShowMobileMenuDrawer(false);
                    }}
                    className={`w-full min-h-[52px] px-4 flex items-center justify-between text-xs font-semibold ${
                      active ? 'bg-emerald-50 text-emerald-900' : 'bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className={`w-4 h-4 ${active ? 'text-emerald-600' : 'text-slate-400'}`} />
                      {item.label}
                    </span>
                    {active && <span className="text-[10px] font-bold text-emerald-700">Actif</span>}
                  </button>
                );
              })}
            </div>

            {isAdmin && (
              <div className="pt-2 border-t border-slate-100 space-y-1.5">
                <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  Sous-menus Back-Office Admin
                </div>
                <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto">
                  {filteredAdminSubOptions.map((sub) => {
                    const SubIcon = sub.icon;
                    const isSubActive = activeTab === 'admin' && adminSection === sub.id;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          setActiveTab('admin');
                          setAdminSection(sub.id);
                          setShowMobileMenuDrawer(false);
                        }}
                        className={`flex items-center gap-2 p-2.5 rounded-xl text-[11px] font-semibold text-left transition-colors ${
                          isSubActive
                            ? 'bg-emerald-600 text-white font-bold'
                            : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                        }`}
                      >
                        <SubIcon className={`w-3.5 h-3.5 shrink-0 ${isSubActive ? 'text-white' : 'text-slate-500'}`} />
                        <span className="truncate">{sub.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
              <button
                type="button"
                onClick={() => {
                  setShowMobileMenuDrawer(false);
                  setAdvisorOpen(true);
                }}
                className="w-full flex items-center justify-between gap-2 px-3.5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors shadow-xs"
              >
                <span className="flex items-center gap-2">
                  <Bot className="w-4 h-4 shrink-0" />
                  <span>Conseiller WhatsAds (24/7)</span>
                </span>
                {advisorUnread && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-extrabold">
                    Nouveau
                  </span>
                )}
              </button>
              <div className="flex items-center justify-center">
                <PWAInstallButton compact />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileMenuDrawer(false);
                    setShowLandingPageWhileLoggedIn(true);
                  }}
                  className="flex items-center justify-center gap-2 px-3 py-3 rounded-2xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 text-xs font-bold transition-colors"
                >
                  <Home className="w-4 h-4 shrink-0" />
                  Accueil WhatsAds
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowMobileMenuDrawer(false);
                    setShowExitChoiceModal(true);
                  }}
                  className="flex items-center justify-center gap-2 px-3 py-3 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold transition-colors"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  Sortie
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showExitChoiceModal && (
        <div
          className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-slate-950/60 backdrop-blur-xs p-3 sm:p-4 animate-in fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowExitChoiceModal(false);
          }}
        >
          <div className="bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl max-w-md w-full p-5 sm:p-6 shadow-2xl border border-slate-200 dark:border-slate-800 space-y-4">
            <div className="w-10 h-1 bg-slate-200 dark:bg-slate-700 rounded-full mx-auto sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
                  <LogOut className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                    Que souhaitez-vous faire ?
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    Connecté en tant que {user.fullName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowExitChoiceModal(false)}
                aria-label="Fermer"
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-500 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Vous pouvez revenir à la page d’accueil WhatsAds tout en gardant votre session ouverte, ou vous déconnecter complètement.
            </p>

            <div className="space-y-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  setShowExitChoiceModal(false);
                  setShowLandingPageWhileLoggedIn(true);
                }}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold transition-all shadow-xs"
              >
                <span className="flex items-center gap-2.5">
                  <Home className="w-4 h-4 shrink-0" />
                  Retourner à la page d’accueil
                </span>
                <span className="text-[10px] font-semibold bg-white/20 px-2 py-0.5 rounded-lg">
                  Rester connecté
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setShowExitChoiceModal(false);
                  void performLogout();
                }}
                className="w-full flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs sm:text-sm font-bold transition-all"
              >
                <span className="flex items-center gap-2.5">
                  <LogOut className="w-4 h-4 shrink-0" />
                  Se déconnecter
                </span>
                <span className="text-[10px] font-medium text-rose-600">
                  Fermer la session
                </span>
              </button>

              <button
                type="button"
                onClick={() => setShowExitChoiceModal(false)}
                className="w-full px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-all"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {showNotifs && (
        <WorkspaceErrorBoundary label="le centre de notifications" resetKey={`notifs:${showNotifs}`} silent>
          <Suspense fallback={null}>
            <NotificationCenter
              isOpen={showNotifs}
              onClose={() => setShowNotifs(false)}
              notifications={notifications}
              onMarkRead={markNotificationRead}
              onMarkAllRead={markAllNotificationsRead}
              onRefresh={loadNotifications}
              onNavigate={handleNotificationNavigate}
              userRole={user.role}
            />
          </Suspense>
        </WorkspaceErrorBoundary>
      )}

      {showPhoneCertModal && (
        <WorkspaceErrorBoundary label="la certification mobile" resetKey={`phonecert:${showPhoneCertModal}`} silent>
          <Suspense fallback={null}>
            <PhoneCertificationModal
              isOpen={showPhoneCertModal}
              defaultCountryCode={user.countryCode}
              defaultPhone={user.phone || ''}
              reasonMessage={phoneCertReason}
              onClose={() => setShowPhoneCertModal(false)}
              onCertified={(phone) => {
                setShowPhoneCertModal(false);
                setUser((prev) => (prev ? { ...prev, phone, phoneVerified: true } : prev));
                setSecMsg(`Numéro mobile certifié avec succès : ${phone}.`);
              }}
            />
          </Suspense>
        </WorkspaceErrorBoundary>
      )}

      <ConfirmModal
        {...confirmModal}
        onClose={() => setConfirmModal((c) => ({ ...c, isOpen: false }))}
      />
    </div>
  );
}

function MarketplaceView({
  canCreateCampaign,
  onCreateCampaign,
}: {
  canCreateCampaign: boolean;
  onCreateCampaign: () => void;
}) {
  const [list, setList] = useState<MarketplacePublisher[]>([]);
  const [selectedPublisher, setSelectedPublisher] = useState<MarketplacePublisher | null>(null);
  const [query, setQuery] = useState('');
  const [countryFilter, setCountryFilter] = useState('ALL');
  const [cityFilter, setCityFilter] = useState('ALL');
  const [channelFilter, setChannelFilter] = useState('ALL');
  const [topicFilter, setTopicFilter] = useState('ALL');
  const [languageFilter, setLanguageFilter] = useState('ALL');
  const [tierFilter, setTierFilter] = useState('ALL');
  const [minTrustFilter, setMinTrustFilter] = useState('ALL');
  const [webOnlyFilter, setWebOnlyFilter] = useState('ALL');

  useEffect(() => {
    apiRequest<{ publishers: MarketplacePublisher[] }>('/api/v1/publishers/marketplace')
      .then((res) => setList(res.publishers || []))
      .catch(() => {});
  }, []);

  const countries = Array.from(new Set(list.map((p) => p.countryCode).filter(Boolean))).sort();
  const cities = Array.from(new Set(list.map((p) => p.city).filter((c): c is string => Boolean(c)))).sort();
  const channels = Array.from(
    new Set(list.flatMap((p) => p.channels.map((c) => c.channel_type)).filter(Boolean))
  ).sort();
  const languages = Array.from(new Set(list.flatMap((p) => p.languages).filter(Boolean))).sort();
  const topics = Array.from(
    new Set(list.flatMap((p) => [...p.categories, ...p.interests]).filter(Boolean))
  ).sort();

  const resolveTopicLabel = (val: string) =>
    CONTENT_CATEGORY_CATALOG.find((c) => c.value === val)?.label ||
    INTEREST_CATALOG.find((i) => i.value === val)?.label ||
    val;
  const resolveLangLabel = (val: string) => LANGUAGE_CATALOG.find((l) => l.value === val)?.label || val;

  const filtered = list.filter((p) => {
    if (countryFilter !== 'ALL' && p.countryCode !== countryFilter) return false;
    if (cityFilter !== 'ALL' && (p.city || '') !== cityFilter) return false;
    if (channelFilter !== 'ALL' && !p.channels.some((c) => c.channel_type === channelFilter)) return false;
    if (topicFilter !== 'ALL' && !p.categories.includes(topicFilter) && !p.interests.includes(topicFilter)) return false;
    if (languageFilter !== 'ALL' && !p.languages.includes(languageFilter)) return false;
    if (tierFilter !== 'ALL' && p.publisherTier !== tierFilter) return false;
    if (minTrustFilter !== 'ALL' && p.trustScore < Number(minTrustFilter)) return false;
    if (webOnlyFilter === 'verified' && !p.hasVerifiedWebsite) return false;
    if (webOnlyFilter === 'direct_deal' && (!p.hasVerifiedWebsite || !p.webDirectDealAvailable)) return false;
    return matchesSmartQuery(
      query,
      p.publicName,
      p.bio,
      p.city,
      p.district,
      p.region,
      p.countryCode,
      p.publisherTierLabel,
      ...p.languages.map(resolveLangLabel),
      ...p.categories.map(resolveTopicLabel),
      ...p.interests.map(resolveTopicLabel),
      ...p.channels.map((c) => `${c.channel_type} ${c.handle_or_name}`),
      ...(p.verifiedWebsiteDomains || []),
      ...(p.certifiedDistrictBadges || []).map((b) => `${b.badgeLabel} ${b.district} ${b.city}`)
    );
  });

  const hasActiveFilters =
    Boolean(query.trim()) ||
    countryFilter !== 'ALL' ||
    cityFilter !== 'ALL' ||
    channelFilter !== 'ALL' ||
    topicFilter !== 'ALL' ||
    languageFilter !== 'ALL' ||
    tierFilter !== 'ALL' ||
    minTrustFilter !== 'ALL' ||
    webOnlyFilter !== 'ALL';

  return (
    <div className="space-y-4">
      <div className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-base font-extrabold text-slate-900">Catalogue des Éditeurs &amp; Créateurs</h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Explorez les éditeurs vérifiés, leur public, leurs réseaux et leurs tarifs. Cliquez sur une carte pour ouvrir la fiche complète.
          </p>
        </div>
        <div className="flex items-center gap-2 text-[11px] font-semibold">
          <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700">
            Particuliers : {list.filter((p) => p.publisherTier === 'standard').length}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200">
            Créateurs : {list.filter((p) => p.publisherTier === 'creator').length}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 border border-emerald-200">
            Influenceurs : {list.filter((p) => p.publisherTier === 'influencer').length}
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-sky-50 text-sky-800 border border-sky-200">
            Sites Web vérifiés : {list.filter((p) => p.hasVerifiedWebsite).length}
          </span>
        </div>
      </div>

      <SmartFilterBar
        query={query}
        onQueryChange={setQuery}
        placeholder="Rechercher : nom, présentation, ville, quartier, thème, langue, réseau..."
        facets={[
          {
            id: 'tier',
            label: 'Statut Éditeur',
            value: tierFilter,
            onChange: setTierFilter,
            options: [
              { value: 'ALL', label: 'Tous statuts' },
              { value: 'standard', label: 'Particulier Simple' },
              { value: 'creator', label: 'Micro-Créateur' },
              { value: 'influencer', label: 'Influenceur Certifié' },
            ],
          },
          {
            id: 'country',
            label: 'Pays',
            value: countryFilter,
            onChange: setCountryFilter,
            options: [{ value: 'ALL', label: 'Tous pays' }, ...countries.map((c) => ({ value: c, label: c }))],
          },
          ...(cities.length > 0
            ? [
                {
                  id: 'city',
                  label: 'Ville',
                  value: cityFilter,
                  onChange: setCityFilter,
                  options: [{ value: 'ALL', label: 'Toutes villes' }, ...cities.map((c) => ({ value: c, label: c }))],
                },
              ]
            : []),
          {
            id: 'channel',
            label: 'Canal',
            value: channelFilter,
            onChange: setChannelFilter,
            options: [
              { value: 'ALL', label: 'Tous canaux' },
              ...channels.map((c) => ({ value: c, label: formatChannelTypeLabel(c) })),
            ],
          },
          ...(topics.length > 0
            ? [
                {
                  id: 'topic',
                  label: 'Catégorie / Intérêt',
                  value: topicFilter,
                  onChange: setTopicFilter,
                  options: [
                    { value: 'ALL', label: 'Tous thèmes' },
                    ...topics.map((t) => ({ value: t, label: resolveTopicLabel(t) })),
                  ],
                },
              ]
            : []),
          ...(languages.length > 0
            ? [
                {
                  id: 'language',
                  label: 'Langue',
                  value: languageFilter,
                  onChange: setLanguageFilter,
                  options: [
                    { value: 'ALL', label: 'Toutes langues' },
                    ...languages.map((l) => ({ value: l, label: resolveLangLabel(l) })),
                  ],
                },
              ]
            : []),
          {
            id: 'trust',
            label: 'Confiance min.',
            value: minTrustFilter,
            onChange: setMinTrustFilter,
            options: [
              { value: 'ALL', label: 'Tous scores' },
              { value: '50', label: '50+ / 100' },
              { value: '70', label: '70+ / 100' },
              { value: '85', label: '85+ / 100' },
            ],
          },
          {
            id: 'webVerified',
            label: 'Site Web',
            value: webOnlyFilter,
            onChange: setWebOnlyFilter,
            options: [
              { value: 'ALL', label: 'Tous profils' },
              { value: 'verified', label: 'Possède un Site Web vérifié' },
              { value: 'direct_deal', label: 'Direct Deal Express ouvert' },
            ],
          },
        ]}
        totalCount={list.length}
        filteredCount={filtered.length}
        unitLabel="éditeur(s)"
        onReset={
          hasActiveFilters
            ? () => {
                setQuery('');
                setCountryFilter('ALL');
                setCityFilter('ALL');
                setChannelFilter('ALL');
                setTopicFilter('ALL');
                setLanguageFilter('ALL');
                setTierFilter('ALL');
                setMinTrustFilter('ALL');
                setWebOnlyFilter('ALL');
              }
            : undefined
        }
      />

      {filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
          Aucun éditeur trouvé pour ces critères.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {filtered.map((p) => (
            <PublisherCard key={p.id} publisher={p} onSelect={setSelectedPublisher} />
          ))}
        </div>
      )}

      <PublisherDetailModal
        publisher={selectedPublisher}
        onClose={() => setSelectedPublisher(null)}
        directDealLabel={canCreateCampaign ? 'Réserver un Direct Deal' : undefined}
        onDirectDealAction={
          canCreateCampaign
            ? () => {
                setSelectedPublisher(null);
                onCreateCampaign();
              }
            : undefined
        }
        ctaLabel={canCreateCampaign ? 'Lancer une campagne ciblant ce profil' : undefined}
        onAction={
          canCreateCampaign
            ? () => {
                setSelectedPublisher(null);
                onCreateCampaign();
              }
            : undefined
        }
      />
    </div>
  );
}
