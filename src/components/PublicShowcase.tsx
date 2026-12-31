import { useEffect, useRef, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  Download,
  EyeOff,
  Globe,
  Headphones,
  Lock,
  Mail,
  MapPin,
  Menu,
  Phone,
  QrCode,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Store,
  TrendingUp,
  Wand2,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import {
  SUPPORTED_CURRENCIES,
  formatMoney,
  formatSmartMoney,
  getMinorFactorForCurrency,
  setUserPreferredCurrency,
  type CurrencyCode,
} from '../lib/formatters.ts';
import { PUBLIC_COPY, getLanguageMeta, localizePublicCopy, type AppLanguage } from '../lib/i18n.ts';
import {
  buildLegalTokens,
  getBootSummarySnapshot,
  getBrowserGeoHints,
  interpolateLegalTokens,
  useSiteConfig,
  type ResolvedPublicPricingSnapshot,
} from '../lib/siteConfig.ts';
import type { MarketplacePublisher, YouTubeAdminPricingConfig, YouTubePackId } from '../types/whatsads.ts';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { BrandLogo } from './BrandLogo.tsx';
import { PublisherDetailModal, formatChannelTypeLabel } from './PublisherMarketplaceCard.tsx';
import { PublisherCarousel } from './PublisherCarousel.tsx';
import { SmartFilterBar, matchesSmartQuery } from './SmartFilterBar.tsx';
import { SmartFaqSection } from './SmartFaqSection.tsx';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import { SocialNetworksShowcase } from './SocialNetworksShowcase.tsx';
import { OfflineIndicator } from './OfflineIndicator.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import { GeoCountryMultiSelector, GeoMultiCountryBar, type GeoCountryAvailability } from './GeoCountryMultiSelector.tsx';
import { LanguageMultiSelector, LanguageChipsBar, type LanguageAvailabilityData } from './LanguageMultiSelector.tsx';
import {
  AGE_BRACKET_CATALOG,
  CONTENT_CATEGORY_CATALOG,
  INTEREST_CATALOG,
  LANGUAGE_CATALOG,
} from '../lib/targetingCatalog.ts';

interface PublicShowcaseProps {
  language: AppLanguage;
  isAutoLanguage?: boolean;
  onLanguageChange: (lang: AppLanguage, autoMode?: boolean) => void;
  onOpenAuth: (mode: 'login' | 'register', role?: 'advertiser' | 'publisher' | 'agency') => void;
  onOpenLegal?: (doc: 'privacy' | 'terms', roleSection?: 'all' | 'publisher' | 'advertiser' | 'agency') => void;
  onOpenContact?: (prefillQuestion?: string) => void;
  onOpenAbout?: () => void;
  onLaunchCampaign?: () => void;
  onOpenAdvisor?: () => void;
}

const SHOWCASE_IMAGES = [
  '/src/assets/images/african_friperie_natural_phone_1795546182963.jpg',
  '/src/assets/images/solutions_white_creator_monetize_1795445321389.jpg',
  '/src/assets/images/solutions_black_pos_payment_1795445321603.jpg',
  '/src/assets/images/solutions_white_influencer_payout_1795445322060.jpg',
];

interface StudioAdvantageDetail {
  id: string;
  phrase: string;
  title: string;
  summary: string;
  points: string[];
}

const STUDIO_COMPARISON_ADVANTAGES: StudioAdvantageDetail[] = [
  {
    id: 'zero_loss_cutout',
    phrase: 'Détourage et retouche studio zéro-perte sans jamais abîmer ni déformer votre produit.',
    title: 'Détourage & Retouche Studio Zéro-Perte',
    summary:
      'Enlevez facilement l’arrière-plan d’une photo prise en boutique ou en extérieur tout en gardant intactes les parties délicates de votre article (logos, étiquettes, anses, bordures).',
    points: [
      'Pinceau Vert (Protéger) pour verrouiller ce qui doit rester visible et Pinceau Rouge (Effacer) pour nettoyer les résidus.',
      'Cible Sujet pour encadrer votre article principal, correction anti-halo, ombre de contact au sol et Mode Portrait flouté.',
      'Test en direct sur damier transparent, fond blanc, fond sombre ou directement sur le décor final de votre publicité.',
    ],
  },
  {
    id: 'brand_7_colors',
    phrase: 'Personnalisation complète aux 7 couleurs exactes de votre charte graphique.',
    title: 'Personnalisation Totale à Votre Charte (7 Couleurs)',
    summary:
      'Chaque modèle publicitaire s’adapte fidèlement à l’identité visuelle de votre marque ou de votre boutique, sans effort de graphisme.',
    points: [
      'Réglez indépendamment les 7 couleurs clés : fonds supérieur/inférieur, cartes produits, boutons d’action, textes et bordures.',
      'Visualisez instantanément le rendu final avant de valider votre création.',
    ],
  },
  {
    id: 'immersion_catalogs',
    phrase: 'Décors immersifs photoréalistes et catalogues multi-produits avec QR Code.',
    title: '6 Décors Immersifs & 6 Catalogues Haute Couture',
    summary:
      'Mettez vos articles en valeur sur des supports élégants adaptés à votre métier (mode, beauté, restauration, high-tech, services).',
    points: [
      '6 décors réalistes : travertin, obsidienne luxe, comptoir culinaire, verre tech, lin botanique et bureau exécutif.',
      '6 mises en page de catalogues de 2 à 6 produits avec tarifs affichés et QR Code prêt à scanner.',
    ],
  },
  {
    id: 'royalty_free_music',
    phrase: 'Catalogue musical double volet (instrumentales et mélodies complètes) 100 % libre de droits.',
    title: 'Catalogue Musical Double Volet Libre de Droits',
    summary:
      'Accompagnez vos visuels et vidéos d’une ambiance sonore professionnelle qui donne envie d’acheter, sans jamais risquer de blocage audio.',
    points: [
      'Choisissez entre des instrumentales rythmées pour soutenir un message ou de vraies mélodies complètes.',
      'Toutes les pistes sont utilisables légalement sur WhatsApp, TikTok, Instagram, Facebook et YouTube.',
    ],
  },
  {
    id: 'video_25d_export',
    phrase: 'Animation vidéo 2.5D fluide et chargement rapide optimisé pour mobile.',
    title: 'Animation Vidéo 2.5D & Export Ultra-Fluide',
    summary:
      'Transformez une simple photo produit en petite vidéo dynamique qui capte l’attention dès la première seconde sur smartphone.',
    points: [
      'Mouvements de caméra fluides (zoom progressif, travelling panoramique, flottement doux).',
      'Fichier optimisé pour démarrer instantanément même sur connexion mobile classique.',
    ],
  },
  {
    id: 'campaign_bridge',
    phrase: 'Envoi direct en 1 clic vers vos campagnes avec aperçu en direct multi-canaux.',
    title: 'Passerelle Directe vers Vos Campagnes',
    summary:
      'Dès que votre visuel ou votre vidéo est prêt, réutilisez-le immédiatement dans votre campagne sans avoir à tout télécharger puis réimporter manuellement.',
    points: [
      'Injection en 1 clic dans le formulaire de campagne (Express, Avancé ou Web Ads).',
      'Aperçu fidèle du rendu final sur Statut WhatsApp, TikTok, Instagram, Facebook, YouTube, Sites Web et Smart Links.',
    ],
  },
];

const HERO_ENTREPRENEURS = [
  {
    id: 'whatsapp_status',
    channelId: 'whatsapp_status',
    channelLabel: 'Statut WhatsApp',
    formatBadge: 'Format 9:16 · 24h',
    name: 'Maman Alimatou',
    business: 'Restaurant « Chez Maman »',
    tagline: 'Plats traditionnels cuisinés au feu de bois',
    city: 'Cotonou, Bénin',
    avatarEmoji: '🍲',
    metric: '+140 commandes de plats reçues sur WhatsApp',
    badge: 'Restauration Africaine · Statut WhatsApp',
    statLabel: 'Commandes WhatsApp',
    statValue: '+140 repas / sem.',
    ctaLabel: 'Lancer en Statut',
    borderAccent: 'border-emerald-400/45',
    ringAccent: 'border-emerald-500 bg-emerald-950/70',
    tagAccent: 'text-emerald-300',
    pillAccent: 'bg-emerald-950/65 text-emerald-200 border-emerald-400/45',
    btnAccent: 'bg-emerald-500 hover:bg-emerald-400 text-slate-950',
    image: '/src/assets/images/african_restaurant_mama_1795442424807.jpg',
    statusCaption: 'Plats du jour chauds : Thiéboudienne, Alloco & Poulet braisé ! Commandez en direct sur mon Statut WhatsApp 🍲🍗',
  },
  {
    id: 'whatsapp_channel',
    channelId: 'whatsapp_channel',
    channelLabel: 'Chaîne WhatsApp',
    formatBadge: 'Message épinglé',
    name: 'Maître Moussa',
    business: 'L’Atelier Cuir & Style',
    tagline: 'Maroquinerie & chaussures artisanales sur mesure',
    city: 'Dakar, Sénégal',
    avatarEmoji: '👞',
    metric: '28 paires vendues via Chaîne WhatsApp certifiée',
    badge: 'Artisanat du Cuir · Chaîne WhatsApp',
    statLabel: 'Ventes Chaîne',
    statValue: '28 paires / sem.',
    ctaLabel: 'Diffuser en Chaîne',
    borderAccent: 'border-teal-400/45',
    ringAccent: 'border-teal-400 bg-teal-950/70',
    tagAccent: 'text-teal-300',
    pillAccent: 'bg-teal-950/65 text-teal-200 border-teal-400/45',
    btnAccent: 'bg-teal-400 hover:bg-teal-300 text-slate-950',
    image: '/src/assets/images/african_artisan_cordonnier_1795442424991.jpg',
    statusCaption: 'Nouvel arrivage cuir véritable épinglé sur notre Chaîne WhatsApp Dakar : mocassins cousus main & livraison express 👞✨',
  },
  {
    id: 'telegram',
    channelId: 'telegram',
    channelLabel: 'Canal Telegram',
    formatBadge: 'Post ciblé & lien',
    name: 'Mei-Lin Park',
    business: 'Studio « Atelier Séoul »',
    tagline: 'Soins botaniques & prêt-à-porter minimaliste',
    city: 'Séoul, Corée du Sud',
    avatarEmoji: '🧴',
    metric: '64 coffrets vendus en 48h sur Canal Telegram',
    badge: 'Soins Botaniques · Canal Telegram',
    statLabel: 'Clics qualifiés',
    statValue: '64 coffrets / 48h',
    ctaLabel: 'Cibler Telegram',
    borderAccent: 'border-sky-400/45',
    ringAccent: 'border-sky-400 bg-sky-950/70',
    tagAccent: 'text-sky-300',
    pillAccent: 'bg-sky-950/65 text-sky-200 border-sky-400/45',
    btnAccent: 'bg-sky-400 hover:bg-sky-300 text-slate-950',
    image: '/src/assets/images/hero_asian_entrepreneur_1795445322096.jpg',
    statusCaption: 'Lancement exclusif sur nos Canaux Telegram Beauté & Tech : -20 % avec lien tracké anti-bot en temps réel 🧴✈️',
  },
  {
    id: 'facebook',
    channelId: 'facebook',
    channelLabel: 'Page & Story Facebook',
    formatBadge: 'Portée locale',
    name: 'Lucas Moreau',
    business: 'Boulangerie « L’Épi Doré »',
    tagline: 'Pains au levain & café de spécialité',
    city: 'Lyon, France',
    avatarEmoji: '🥐',
    metric: '+95 commandes click & collect via Pages Facebook',
    badge: 'Boulangerie · Page & Story Facebook',
    statLabel: 'Portée quartier',
    statValue: '+95 paniers / sem.',
    ctaLabel: 'Booster sur Facebook',
    borderAccent: 'border-blue-400/45',
    ringAccent: 'border-blue-400 bg-blue-950/70',
    tagAccent: 'text-blue-300',
    pillAccent: 'bg-blue-950/65 text-blue-200 border-blue-400/45',
    btnAccent: 'bg-blue-500 hover:bg-blue-400 text-white',
    image: '/src/assets/images/hero_white_entrepreneur_1795445321330.jpg',
    statusCaption: 'Fournée du matin relayée sur les Pages & Groupes Facebook de proximité : réservez votre panier en 1 clic 🥐☕',
  },
  {
    id: 'instagram',
    channelId: 'instagram',
    channelLabel: 'Story Instagram',
    formatBadge: 'Swipe-up & Sticker',
    name: 'Amina K.',
    business: 'Aaliyah Beauty Hub',
    tagline: 'Salon de coiffure afro & soins naturels',
    city: 'Abidjan, Côte d’Ivoire',
    avatarEmoji: '💇🏾‍♀️',
    metric: '45 réservations bookées via Stories Instagram',
    badge: 'Beauté & Style · Story Instagram',
    statLabel: 'Swipe-ups directs',
    statValue: '45 clientes / sem.',
    ctaLabel: 'Lancer en Story IG',
    borderAccent: 'border-fuchsia-400/45',
    ringAccent: 'border-fuchsia-400 bg-fuchsia-950/70',
    tagAccent: 'text-fuchsia-300',
    pillAccent: 'bg-fuchsia-950/65 text-fuchsia-200 border-fuchsia-400/45',
    btnAccent: 'bg-gradient-to-r from-fuchsia-500 to-amber-500 hover:opacity-95 text-white',
    image: '/src/assets/images/african_hair_salon_owner_1795442425908.jpg',
    statusCaption: 'Flash Promo tresses & soins au karité en Story Instagram avec lien direct de réservation Abidjan ✨💇🏾‍♀️',
  },
  {
    id: 'tiktok',
    channelId: 'tiktok',
    channelLabel: 'Vidéo TikTok 9:16',
    formatBadge: 'Lien Bio + QR',
    name: 'Akoua Mensah',
    business: 'Akoua Digital & Lifestyle',
    tagline: 'Vidéos courtes & challenges créatrices',
    city: 'Lomé, Togo',
    avatarEmoji: '🎬',
    metric: '18 400 vues organiques + lien en bio certifié',
    badge: 'Créatrice Virale · TikTok 9:16',
    statLabel: 'Vues vidéo 9:16',
    statValue: '18,4K vues / 48h',
    ctaLabel: 'Activer TikTok',
    borderAccent: 'border-cyan-400/45',
    ringAccent: 'border-cyan-400 bg-slate-950',
    tagAccent: 'text-cyan-300',
    pillAccent: 'bg-slate-900/90 text-cyan-200 border-rose-400/50',
    btnAccent: 'bg-gradient-to-r from-cyan-400 via-white to-rose-400 text-slate-950',
    image: '/src/assets/images/african_digital_creator_1795364772698.jpg',
    statusCaption: 'Unboxing vidéo 9:16 sur TikTok avec QR Code incrusté & lien tracké en bio pour convertir chaque vue 🎬⚡',
  },
  {
    id: 'youtube',
    channelId: 'youtube',
    channelLabel: 'YouTube Power-Boost',
    formatBadge: 'Vues ≥ 30s & Abos 30j',
    name: 'Camille Laurent',
    business: 'Camille Studio & Média',
    tagline: 'Chaîne YouTube · Tests produits & création',
    city: 'Paris, France',
    avatarEmoji: '▶️',
    metric: '1 500 vues YT ≥ 30s + 100 abonnés maintenus 30j',
    badge: 'YouTube Power-Boost · Verrou 30j',
    statLabel: 'Vues YT + Actions',
    statValue: '1 500 vues ≥ 30s',
    ctaLabel: 'Booster sur YouTube',
    borderAccent: 'border-red-500/55',
    ringAccent: 'border-red-500 bg-red-950/75',
    tagAccent: 'text-red-300',
    pillAccent: 'bg-red-950/80 text-red-200 border-red-400/50',
    btnAccent: 'bg-red-600 hover:bg-red-500 text-white',
    image: '/src/assets/images/showcase_creator_publisher_1795363463413.jpg',
    statusCaption: 'Vues réelles sur vidéo YouTube (≥ 30s), likes, commentaires & abonnés protégés 30 jours anti-désabonnement ▶️🛡️',
  },
  {
    id: 'web_partner',
    channelId: 'web_partner',
    channelLabel: 'Réseau Web & Médias',
    formatBadge: 'IAB · Vidéo · Audio · Native',
    name: 'Nadia Houngbo',
    business: 'Marché Urbain & Portails',
    tagline: 'Commerce connecté & sites médias certifiés',
    city: 'Cotonou, Bénin',
    avatarEmoji: '🌐',
    metric: '+320 visites qualifiées · Brand Safety vérifié',
    badge: 'Sites Web & Médias · Brand Safety 100 %',
    statLabel: 'Trafic web',
    statValue: '+320 clics / sem.',
    ctaLabel: 'Publier sur le Web',
    borderAccent: 'border-amber-400/45',
    ringAccent: 'border-amber-400 bg-amber-950/70',
    tagAccent: 'text-amber-300',
    pillAccent: 'bg-amber-950/65 text-amber-200 border-amber-400/45',
    btnAccent: 'bg-amber-400 hover:bg-amber-300 text-slate-950',
    image: '/src/assets/images/african_shop_merchant_1795364772461.jpg',
    statusCaption: 'Annonces Image, Vidéo, Audio & Native diffusées sur sites et portails vérifiés : script ultra-léger < 4 Ko sans ralentir votre site, Brand Safety 100 % et Smart Links QR 🌐📰',
  },
];

const HERO_SOCIAL_NETWORKS = [
  {
    id: 'whatsapp',
    heroChannelId: 'whatsapp_status',
    name: 'WhatsApp',
    delay: '0s',
    accentBg: 'hover:border-emerald-300 hover:shadow-emerald-100/80',
    renderIcon: () => (
      <svg className="w-5 h-5 shrink-0" viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="#25D366" />
        <path
          fill="#FFFFFF"
          d="M22.9 19.3c-.3-.2-2-.98-2.3-1.1-.3-.1-.52-.17-.74.17-.22.33-.86 1.1-1.05 1.32-.19.22-.39.25-.72.08-.33-.17-1.4-.52-2.66-1.65-.98-.88-1.65-1.96-1.84-2.29-.19-.33-.02-.51.14-.67.15-.15.33-.39.5-.58.17-.2.22-.33.33-.56.11-.22.06-.42-.03-.58-.08-.17-.74-1.78-1.02-2.44-.27-.64-.54-.55-.74-.56h-.63c-.22 0-.58.08-.88.42-.3.33-1.16 1.13-1.16 2.76s1.19 3.21 1.35 3.43c.17.22 2.34 3.57 5.66 5 .79.34 1.41.55 1.89.7.79.25 1.52.22 2.09.13.64-.1 1.96-.8 2.24-1.57.28-.78.28-1.44.19-1.58-.08-.14-.3-.22-.63-.39Z"
        />
      </svg>
    ),
  },
  {
    id: 'telegram',
    heroChannelId: 'telegram',
    name: 'Telegram',
    delay: '0.45s',
    accentBg: 'hover:border-sky-300 hover:shadow-sky-100/80',
    renderIcon: () => (
      <svg className="w-5 h-5 shrink-0" viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="#26A5E4" />
        <path
          fill="#FFFFFF"
          d="M22.98 9.94 7.75 15.81c-1.04.42-1.03 1-.19 1.26l3.91 1.22 9.04-5.7c.43-.26.82-.12.5.17l-7.32 6.61-.28 4.11c.41 0 .59-.19.82-.41l1.97-1.91 4.1 3.03c.76.42 1.3.2 1.49-.7l2.69-12.69c.28-1.11-.42-1.61-1.5-1.16Z"
        />
      </svg>
    ),
  },
  {
    id: 'facebook',
    heroChannelId: 'facebook',
    name: 'Facebook',
    delay: '0.9s',
    accentBg: 'hover:border-blue-300 hover:shadow-blue-100/80',
    renderIcon: () => (
      <svg className="w-5 h-5 shrink-0" viewBox="0 0 32 32" aria-hidden="true">
        <circle cx="16" cy="16" r="15" fill="#1877F2" />
        <path
          fill="#FFFFFF"
          d="M17.9 26.8V17.4h3.15l.47-3.66H17.9v-2.34c0-1.06.3-1.78 1.81-1.78h1.93V6.34c-.33-.04-1.48-.14-2.82-.14-2.79 0-4.7 1.7-4.7 4.83v2.7h-3.16v3.66h3.16v9.41h3.78Z"
        />
      </svg>
    ),
  },
  {
    id: 'instagram',
    heroChannelId: 'instagram',
    name: 'Instagram',
    delay: '1.35s',
    accentBg: 'hover:border-pink-300 hover:shadow-pink-100/80',
    renderIcon: () => (
      <svg className="w-5 h-5 shrink-0" viewBox="0 0 32 32" aria-hidden="true">
        <defs>
          <radialGradient id="whatsadsIgGrad" cx="30%" cy="107%" r="150%">
            <stop offset="0%" stopColor="#FDF497" />
            <stop offset="5%" stopColor="#FDF497" />
            <stop offset="45%" stopColor="#FD5949" />
            <stop offset="60%" stopColor="#D6249F" />
            <stop offset="90%" stopColor="#285AEB" />
          </radialGradient>
        </defs>
        <rect x="2" y="2" width="28" height="28" rx="8" fill="url(#whatsadsIgGrad)" />
        <rect x="7.5" y="7.5" width="17" height="17" rx="5" fill="none" stroke="#FFFFFF" strokeWidth="2.1" />
        <circle cx="16" cy="16" r="4.1" fill="none" stroke="#FFFFFF" strokeWidth="2.1" />
        <circle cx="21.2" cy="10.8" r="1.3" fill="#FFFFFF" />
      </svg>
    ),
  },
  {
    id: 'tiktok',
    heroChannelId: 'tiktok',
    name: 'TikTok',
    delay: '1.8s',
    accentBg: 'hover:border-rose-300 hover:shadow-rose-100/80',
    renderIcon: () => (
      <svg className="w-5 h-5 shrink-0" viewBox="0 0 32 32" aria-hidden="true">
        <rect x="2" y="2" width="28" height="28" rx="8" fill="#0F172A" />
        <path
          fill="#25F4EE"
          d="M19.8 8.2c.9 1.3 2.2 2.2 3.8 2.4v3c-1.4-.1-2.8-.6-3.9-1.4v6.3a5.5 5.5 0 1 1-4.8-5.4v3a2.5 2.5 0 1 0 1.8 2.4V7.5h3.1v.7Z"
          transform="translate(-0.7 -0.4)"
        />
        <path
          fill="#FE2C55"
          d="M19.8 8.2c.9 1.3 2.2 2.2 3.8 2.4v3c-1.4-.1-2.8-.6-3.9-1.4v6.3a5.5 5.5 0 1 1-4.8-5.4v3a2.5 2.5 0 1 0 1.8 2.4V7.5h3.1v.7Z"
          transform="translate(0.7 0.5)"
        />
        <path
          fill="#FFFFFF"
          d="M19.8 8.2c.9 1.3 2.2 2.2 3.8 2.4v3c-1.4-.1-2.8-.6-3.9-1.4v6.3a5.5 5.5 0 1 1-4.8-5.4v3a2.5 2.5 0 1 0 1.8 2.4V7.5h3.1v.7Z"
        />
      </svg>
    ),
  },
  {
    id: 'youtube',
    heroChannelId: 'youtube',
    name: 'YouTube',
    delay: '2.25s',
    accentBg: 'hover:border-red-300 hover:shadow-red-100/80',
    renderIcon: () => (
      <svg className="w-5 h-5 shrink-0" viewBox="0 0 32 32" aria-hidden="true">
        <rect x="2" y="6" width="28" height="20" rx="6" fill="#FF0000" />
        <path fill="#FFFFFF" d="M13 11.4v9.2l8-4.6-8-4.6Z" />
      </svg>
    ),
  },
  {
    id: 'web',
    heroChannelId: 'web_partner',
    name: 'Web & Médias',
    delay: '2.7s',
    accentBg: 'hover:border-amber-300 hover:shadow-amber-100/80',
    renderIcon: () => (
      <span className="w-5 h-5 rounded-md bg-slate-900 text-amber-400 flex items-center justify-center shrink-0">
        <Globe className="w-3.5 h-3.5" />
      </span>
    ),
  },
];

function renderAccentedHeroSubtitle(text: string) {
  const parts = text.split(/\b(WhatsApp|TikTok|YouTube|Telegram|Facebook|Instagram|Web)\b/g);
  return parts.map((part, idx) =>
    part === 'WhatsApp' ||
    part === 'TikTok' ||
    part === 'YouTube' ||
    part === 'Telegram' ||
    part === 'Facebook' ||
    part === 'Instagram' ||
    part === 'Web' ? (
      <strong
        key={`${part}-${idx}`}
        className="font-bold text-emerald-700 bg-emerald-50 px-1.5 py-0.5 rounded-md border border-emerald-200/80"
      >
        {part}
      </strong>
    ) : (
      part
    )
  );
}

export function PublicShowcase({
  language,
  isAutoLanguage = false,
  onLanguageChange,
  onOpenAuth,
  onOpenLegal,
  onOpenContact,
  onOpenAbout,
  onLaunchCampaign,
  onOpenAdvisor,
}: PublicShowcaseProps) {
  const { config: siteConfig, trust: trustMetrics, faqs: faqItems, pricing, legalContent } = useSiteConfig();
  const footerTokens = buildLegalTokens(siteConfig, pricing, trustMetrics, legalContent);
  const t = localizePublicCopy(PUBLIC_COPY[language], pricing);
  const locale = getLanguageMeta(language).locale;
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeHeroIdx, setActiveHeroIdx] = useState(0);
  const switcherRowRef = useRef<HTMLDivElement | null>(null);
  const switcherBtnRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const [activeSolutionIdx, setActiveSolutionIdx] = useState(0);
  const solutionRowRef = useRef<HTMLDivElement | null>(null);
  const solutionCardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const solutionPauseUntilRef = useRef<number>(0);

  const [activeCompIdx, setActiveCompIdx] = useState(0);
  const [selectedStudioAdvantageId, setSelectedStudioAdvantageId] = useState<string | null>(null);
  const [activeTrustPillar, setActiveTrustPillar] = useState<
    'ledger' | 'antifraud' | 'geomatrix' | 'privacy' | 'security'
  >('ledger');
  const [contactAuditMode, setContactAuditMode] = useState<'anonymized' | 'protected'>('anonymized');

  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      setActiveHeroIdx((prev) => (prev + 1) % HERO_ENTREPRENEURS.length);
    }, 6000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const container = solutionRowRef.current;
      if (!container || container.scrollWidth <= container.clientWidth) return;
      if (Date.now() < solutionPauseUntilRef.current) return;
      setActiveSolutionIdx((prev) => (prev + 1) % 4);
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const container = solutionRowRef.current;
    const activeCard = solutionCardRefs.current[activeSolutionIdx];
    if (!container || !activeCard) return;
    if (container.scrollWidth <= container.clientWidth) return;

    const containerRect = container.getBoundingClientRect();
    const cardRect = activeCard.getBoundingClientRect();
    const delta = cardRect.left - containerRect.left - (containerRect.width - cardRect.width) / 2;
    const maxScroll = container.scrollWidth - container.clientWidth;
    const targetLeft = Math.max(0, Math.min(container.scrollLeft + delta, maxScroll));
    const reducedMotion =
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    container.scrollTo({
      left: targetLeft,
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }, [activeSolutionIdx]);

  useEffect(() => {
    const container = switcherRowRef.current;
    const activeEl = switcherBtnRefs.current[activeHeroIdx];
    if (!container || !activeEl) return;
    if (container.scrollWidth <= container.clientWidth) return;

    const containerRect = container.getBoundingClientRect();
    const elRect = activeEl.getBoundingClientRect();
    const delta = elRect.left - containerRect.left - (containerRect.width - elRect.width) / 2;
    const maxScroll = container.scrollWidth - container.clientWidth;
    const targetLeft = Math.max(0, Math.min(container.scrollLeft + delta, maxScroll));
    const reducedMotion =
      typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    container.scrollTo({
      left: targetLeft,
      behavior: reducedMotion ? 'auto' : 'smooth',
    });
  }, [activeHeroIdx]);

  const currentHero = HERO_ENTREPRENEURS[activeHeroIdx] || HERO_ENTREPRENEURS[0];
  const [appLinks, setAppLinks] = useState<{ apk_url: string; playstore_url: string; appstore_url: string }>({
    apk_url: '#',
    playstore_url: '#',
    appstore_url: '#',
  });

  useEffect(() => {
    apiRequest<typeof appLinks>('/api/v1/reference/app-links').then(setAppLinks).catch(() => {});
  }, []);

  const [summary, setSummary] = useState<{
    countriesCount?: number;
    publishersCount: number;
    activeCampaignsCount: number;
    validatedEventsCount: number;
  } | null>(() => getBootSummarySnapshot());

  const [publishers, setPublishers] = useState<MarketplacePublisher[]>([]);
  const [selectedPublisher, setSelectedPublisher] = useState<MarketplacePublisher | null>(null);
  const [mpQuery, setMpQuery] = useState('');
  const [mpCountry, setMpCountry] = useState('ALL');
  const [mpTier, setMpTier] = useState('ALL');
  const [mpChannel, setMpChannel] = useState('ALL');

  const [simTab, setSimTab] = useState<'advertiser' | 'publisher'>('advertiser');
  const [simBillingModel, setSimBillingModel] = useState<'CPV' | 'CPC' | 'CPM' | 'CPL' | 'CPA' | 'FORFAIT' | 'HYBRIDE' | 'CPD'>('CPV');
  const [simChannel, setSimChannel] = useState<'whatsapp_status' | 'whatsapp_channel' | 'tiktok' | 'youtube' | 'telegram' | 'facebook' | 'instagram' | 'web_partner'>('whatsapp_status');
  const [simCountry, setSimCountry] = useState<string>('BJ');
  const [simTargetCountries, setSimTargetCountries] = useState<string[]>(['BJ']);
  const [simCountryExplorerOpen, setSimCountryExplorerOpen] = useState(false);
  const [simCity, setSimCity] = useState<string>('');
  const [simCategory, setSimCategory] = useState<string>('ALL');
  const [simLanguage, setSimLanguage] = useState<string>('ALL');
  const [simLanguages, setSimLanguages] = useState<string[]>(['ALL']);
  const [simLanguageExplorerOpen, setSimLanguageExplorerOpen] = useState(false);
  const [simAgeBracket, setSimAgeBracket] = useState<string>('ALL');
  const [simInterests, setSimInterests] = useState<string[]>([]);
  const [simInterestMenuOpen, setSimInterestMenuOpen] = useState(false);
  const simInterestDropdownRef = useRef<HTMLDivElement>(null);

  // Real campaign launch options & channel objectives mirrored from CampaignBuilder
  const [simObjective, setSimObjective] = useState<'traffic' | 'leads' | 'sales' | 'local_awareness' | 'visibility' | 'event_promo' | 'appointment'>('sales');
  const [simCreativeFormat, setSimCreativeFormat] = useState<string>('story_status');
  const [simDurationDays, setSimDurationDays] = useState<number>(3);
  const [simAutoRenew24h, setSimAutoRenew24h] = useState<boolean>(true);
  const [simIsFlashBrief, setSimIsFlashBrief] = useState<boolean>(false);
  const [simIsLocalBusiness, setSimIsLocalBusiness] = useState<boolean>(false);
  const [simIsLiveCampaign, setSimIsLiveCampaign] = useState<boolean>(false);
  const [simRetargetingEnabled, setSimRetargetingEnabled] = useState<boolean>(false);
  const [simAbEnabled, setSimAbEnabled] = useState<boolean>(false);
  const [simWorthSchedule, setSimWorthSchedule] = useState<'standard_6h_18h_24h' | 'express_2h_12h_24h' | 'high_assurance'>('standard_6h_18h_24h');
  const [simMaxBillableViewsCap, setSimMaxBillableViewsCap] = useState<string>('');
  const [simEcomPlatform, setSimEcomPlatform] = useState<'none' | 'whatsapp_catalog' | 'shopify' | 'woocommerce'>('none');

  // Quantitative objectives for YouTube, TikTok & social channels
  const [simYtPack, setSimYtPack] = useState<YouTubePackId>('full_growth');
  const [simYtActionType, setSimYtActionType] = useState<'views_30s' | 'subscribe' | 'watch_and_sub' | 'like' | 'comment'>('watch_and_sub');
  const [simTiktokPack, setSimTiktokPack] = useState<'views_9_16' | 'followers_growth' | 'engagement' | 'viral_combo' | 'custom'>('viral_combo');
  const [simTargetViews, setSimTargetViews] = useState<number>(1500);
  const [simTargetFollowers, setSimTargetFollowers] = useState<number>(100);
  const [simTargetLikes, setSimTargetLikes] = useState<number>(250);
  const [simTargetComments, setSimTargetComments] = useState<number>(25);
  const [simTiktokBioLink, setSimTiktokBioLink] = useState<boolean>(true);
  const [simTiktokQrOverlay, setSimTiktokQrOverlay] = useState<boolean>(true);
  const [simSyncGoalsToBudget, setSimSyncGoalsToBudget] = useState<boolean>(true);
  const [simWebBrandSafety, setSimWebBrandSafety] = useState<string>('Standard (Tout Public)');
  const [simWebSmartLinkEnabled, setSimWebSmartLinkEnabled] = useState<boolean>(true);
  const [simWebSdkEnabled, setSimWebSdkEnabled] = useState<boolean>(false);
  const [simYtConfig, setSimYtConfig] = useState<YouTubeAdminPricingConfig | null>(null);

  const [benchmarks, setBenchmarks] = useState<{
    rules: Array<{ country_code: string; channel_type: string; billing_model: string; min_rate_minor: number; recommended_rate_minor: number; max_rate_minor: number; currency: string }>;
    channelStats: Array<{ channel_type: string; publisher_count: number; avg_reach: number; total_reach: number }>;
    billingModels: Array<{ id: string; label: string; description: string; unitLabel: string; defaultRate: number }>;
    countries?: Array<{ countryCode: string; countryName: string; currency: string; feexpaySupported?: boolean }>;
    youtubeConfig?: YouTubeAdminPricingConfig;
    countryAvailability?: Record<string, GeoCountryAvailability>;
    languageAvailability?: Record<string, LanguageAvailabilityData>;
    resolvedPricing?: ResolvedPublicPricingSnapshot;
    targetMarketPricing?: ResolvedPublicPricingSnapshot;
    fxMeta?: {
      billingCountryCode: string;
      billingCurrency: string;
      targetCountryCode: string;
      targetMarketCurrency: string;
      converted: boolean;
      majorRate: number;
      summaryText: string;
    };
    currencyPolicies?: Array<{
      currency: string;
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
    }>;
    withdrawalPolicySummary?: {
      promoLimitCount: number;
      pioneerSlotsUsed: number;
      pioneerSlotsRemaining: number;
      promoMinMinor: number;
      standardMinMinor: number;
      payoutFeeBps: number;
      fastTrackEnabled: boolean;
      fastTrackMaxMinor: number;
      fastTrackMinTrustScore: number;
      slaHours: number;
      batchWaves: string[];
    };
    currency: string;
  } | null>(null);

  const hasManualSimCountryRef = useRef(false);
  const lastSyncedSimCurrencyRef = useRef<string>('XOF');

  // Devise de facturation strictement ancrée au Pays X (détection IP/navigateur ou sélecteur utilisateur)
  const billingCurrency = ((pricing?.currency || 'XOF').toUpperCase()) as CurrencyCode;
  const simMinorFactor = getMinorFactorForCurrency(billingCurrency);
  const activeSimPolicy =
    (benchmarks?.resolvedPricing && benchmarks.resolvedPricing.currency === billingCurrency
      ? benchmarks.resolvedPricing
      : pricing) || pricing;
  const simMinCpvFormatted = formatSmartMoney(activeSimPolicy.minCpvMinor, billingCurrency);
  const simMinCpmFormatted = formatSmartMoney(activeSimPolicy.minCpmMinor, billingCurrency);
  const simMinPubNetCpvFormatted = formatSmartMoney(
    activeSimPolicy.minPublisherNetCpvMinor,
    billingCurrency
  );

  const [advBudget, setAdvBudget] = useState(25000);
  const [advUnitPrice, setAdvUnitPrice] = useState(2.5);
  const [advSalePrice, setAdvSalePrice] = useState(15000);
  const [advMargin, setAdvMargin] = useState(35);
  const [advConvRate, setAdvConvRate] = useState(2);
  const [showProfitabilityCalc, setShowProfitabilityCalc] = useState(false);
  const [advSimResult, setAdvSimResult] = useState<{
    billingModel: string;
    channelType: string;
    countryCode?: string;
    targetCountries?: string[];
    currency?: string;
    billingCurrency?: string;
    billingCountryCode?: string | null;
    targetMarketCurrency?: string;
    fxConversion?: {
      converted: boolean;
      fromCurrency: string;
      toCurrency: string;
      majorRate: number;
      summaryText: string;
      targetRecommendedRateInBillingMinor: number;
      targetMinRateInBillingMinor: number;
    };
    effectiveBudgetMinor?: number;
    unitPriceMinor: number;
    minViewsRequired?: number | null;
    minBudgetFor1000ViewsMinor?: number;
    minimumViewsClamped?: boolean;
    estimatedViews: number;
    estimatedClicks: number;
    estimatedLeads: number;
    estimatedConversions: number;
    estimatedDays?: number;
    estimatedFollowers?: number;
    estimatedLikes?: number;
    estimatedComments?: number;
    goalsBreakdown?: {
      packId?: string;
      packLabel?: string;
      pricePer1000ViewsMinor: number;
      followerOrSubPriceMinor: number;
      likePriceMinor: number;
      commentPriceMinor: number;
      targetViews: number;
      targetFollowers: number;
      targetLikes: number;
      targetComments: number;
      viewsCostMinor: number;
      followersCostMinor: number;
      likesCostMinor: number;
      commentsCostMinor: number;
      totalGoalsBudgetMinor: number;
      pricingSource: string;
    } | null;
    webPublisherSharePct?: number;
    appliedOptionsSummary?: string;
    flashSpeedLabel?: string;
    costPerConversionMinor: number;
    revenueMinor: number;
    totalMarginMinor: number;
    netProfitMinor: number;
    roas: number;
    roiPercent: number;
    assumedCtrPercent?: number;
    breakEvenConversions: number | null;
    disclaimer?: string;
    appliedCriteriaSummary?: string;
    matchedPricingRule?: { min_rate_minor: number; recommended_rate_minor: number; max_rate_minor: number; currency: string } | null;
    realPublisherStats?: {
      activePublishersCount: number;
      matchedPublishersCount?: number;
      avgPublisherReach: number;
      totalNetworkReach: number;
    };
  } | null>(null);

  const [pubAudience, setPubAudience] = useState(2000);
  const [pubCampaigns, setPubCampaigns] = useState(8);
  const [pubRate, setPubRate] = useState(2.5);
  const [pubSimResult, setPubSimResult] = useState<{
    billingModel: string;
    channelType: string;
    countryCode?: string;
    currency?: string;
    declaredAudience: number;
    campaignsPerMonth: number;
    unitRateMinor: number;
    estimatedUnitsPerCampaign: number;
    unitLabel: string;
    grossMinor: number;
    feeMinor: number;
    netMinor: number;
    netPerUnitMinor?: number;
    goalsNetBonusMinor?: number;
    webPublisherSharePct?: number;
    appliedOptionsSummary?: string;
    validationDelayDays: number;
    matchedPricingRule?: { min_rate_minor: number; recommended_rate_minor: number; max_rate_minor: number; currency: string } | null;
  } | null>(null);

  useEffect(() => {
    apiRequest<typeof summary>('/api/v1/reference/platform-summary').then(setSummary).catch(() => {});
    apiRequest<{ publishers: MarketplacePublisher[] }>('/api/v1/publishers/marketplace')
      .then((res) => setPublishers(res.publishers || []))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!hasManualSimCountryRef.current && pricing.countryCode && pricing.countryCode !== simCountry) {
      setSimCountry(pricing.countryCode);
      setSimTargetCountries([pricing.countryCode]);
    }
  }, [pricing.countryCode]);

  useEffect(() => {
    const { tz, locale: browserLocale } = getBrowserGeoHints();
    const qs = new URLSearchParams({
      country: simCountry,
      billingCountry: pricing.countryCode || '',
      currency: billingCurrency,
      tz,
      locale: browserLocale,
    });
    apiRequest<typeof benchmarks>(`/api/v1/reference/simulator-benchmarks?${qs.toString()}`)
      .then((res) => {
        setBenchmarks(res);
        if (res?.youtubeConfig) setSimYtConfig(res.youtubeConfig);
      })
      .catch(() => {});
  }, [simCountry, pricing.countryCode, billingCurrency]);

  useEffect(() => {
    apiRequest<{ youtubeConfig: YouTubeAdminPricingConfig }>(`/api/v1/reference/youtube-config?currency=${encodeURIComponent(billingCurrency)}`)
      .then((res) => {
        if (res.youtubeConfig) setSimYtConfig(res.youtubeConfig);
      })
      .catch(() => {});
  }, [billingCurrency]);

  // Adapt creative format & sensible goal presets automatically when channel switches
  const handleSelectSimChannel = (ch: typeof simChannel) => {
    setSimChannel(ch);
    if (ch === 'youtube') {
      setSimCreativeFormat('video');
      if (simBillingModel !== 'CPV' && simBillingModel !== 'CPM' && simBillingModel !== 'CPA') {
        setSimBillingModel('CPV');
      }
      const pack = (simYtConfig?.packs || []).find((p) => p.id === simYtPack);
      setSimTargetViews(pack?.defaultViews ?? 1500);
      setSimTargetFollowers(pack?.defaultSubscribers ?? 100);
      setSimTargetLikes(pack?.defaultLikes ?? 250);
      setSimTargetComments(pack?.defaultComments ?? 25);
    } else if (ch === 'tiktok') {
      setSimCreativeFormat('video');
      setSimTargetViews(5000);
      setSimTargetFollowers(150);
      setSimTargetLikes(500);
      setSimTargetComments(40);
    } else if (ch === 'instagram') {
      setSimCreativeFormat('story_status');
      setSimTargetViews(2500);
      setSimTargetFollowers(80);
      setSimTargetLikes(250);
      setSimTargetComments(20);
    } else if (ch === 'facebook') {
      setSimCreativeFormat('social_post');
      setSimTargetViews(3000);
      setSimTargetFollowers(60);
      setSimTargetLikes(180);
      setSimTargetComments(25);
    } else if (ch === 'telegram' || ch === 'whatsapp_channel') {
      setSimCreativeFormat(ch === 'whatsapp_channel' ? 'message_epingle' : 'social_post');
      setSimTargetViews(2000);
      setSimTargetFollowers(100);
      setSimTargetLikes(0);
      setSimTargetComments(0);
    } else if (ch === 'web_partner') {
      setSimCreativeFormat('banner');
      setSimTargetViews(0);
      setSimTargetFollowers(0);
      setSimTargetLikes(0);
      setSimTargetComments(0);
    } else {
      setSimCreativeFormat('story_status');
      setSimTargetViews(0);
      setSimTargetFollowers(0);
      setSimTargetLikes(0);
      setSimTargetComments(0);
    }
  };

  // Auto-tune budget & sale price ONLY when Pays X billing currency changes; convert target market rate into Pays X without resetting user's budget
  useEffect(() => {
    if (lastSyncedSimCurrencyRef.current !== billingCurrency) {
      lastSyncedSimCurrencyRef.current = billingCurrency;
      setAdvBudget(Math.max(10, Math.round(activeSimPolicy.sampleBudgetMinor / simMinorFactor)));
      setAdvSalePrice(simMinorFactor === 100 ? 30 : billingCurrency === 'GNF' ? 200000 : 15000);
    }

    const rulesList = benchmarks?.rules || [];
    const targetNativeRule =
      rulesList.find(
        (r) =>
          r.channel_type === simChannel &&
          r.billing_model.toUpperCase() === simBillingModel &&
          r.country_code.toUpperCase() === simCountry
      ) ||
      rulesList.find(
        (r) =>
          r.channel_type === simChannel &&
          r.billing_model.toUpperCase() === simBillingModel &&
          r.country_code.toUpperCase() === 'ALL' &&
          r.currency.toUpperCase() === billingCurrency.toUpperCase()
      ) ||
      rulesList.find(
        (r) =>
          r.channel_type === simChannel &&
          r.billing_model.toUpperCase() === simBillingModel &&
          r.currency.toUpperCase() === billingCurrency.toUpperCase()
      );

    const policyMinorRate =
      simBillingModel === 'CPV'
        ? activeSimPolicy.minCpvMinor
        : simBillingModel === 'CPM'
        ? activeSimPolicy.minCpmMinor
        : simBillingModel === 'CPD'
        ? activeSimPolicy.minCpdMinor
        : simBillingModel === 'FORFAIT'
        ? activeSimPolicy.minCpdMinor * 2
        : simBillingModel === 'CPL'
        ? activeSimPolicy.minCpcMinor * 6
        : simBillingModel === 'CPA'
        ? Math.round(activeSimPolicy.minCpdMinor * 0.8)
        : activeSimPolicy.minCpcMinor;

    let chosenMinor = policyMinorRate;
    if (targetNativeRule) {
      const ruleCurrency = targetNativeRule.currency.toUpperCase();
      if (ruleCurrency === billingCurrency.toUpperCase()) {
        chosenMinor = targetNativeRule.recommended_rate_minor;
      } else if (
        benchmarks?.fxMeta?.converted &&
        benchmarks.fxMeta.billingCurrency.toUpperCase() === billingCurrency.toUpperCase() &&
        benchmarks.fxMeta.targetMarketCurrency.toUpperCase() === ruleCurrency
      ) {
        const ruleFactor = getMinorFactorForCurrency(ruleCurrency);
        chosenMinor = Number(
          ((targetNativeRule.recommended_rate_minor / ruleFactor) * benchmarks.fxMeta.majorRate * simMinorFactor).toFixed(2)
        );
      } else {
        const bmConverted = benchmarks?.billingModels?.find((m) => m.id === simBillingModel)?.defaultRate;
        if (bmConverted && bmConverted > 0) {
          chosenMinor = bmConverted;
        }
      }
    } else if (benchmarks?.fxMeta?.converted) {
      const bmConverted = benchmarks?.billingModels?.find((m) => m.id === simBillingModel)?.defaultRate;
      if (bmConverted && bmConverted > 0) {
        chosenMinor = bmConverted;
      }
    }

    const majorRate = Number((chosenMinor / simMinorFactor).toFixed(simMinorFactor === 100 ? 2 : 1));
    setAdvUnitPrice(majorRate);
    setPubRate(majorRate);
  }, [simBillingModel, simChannel, simCountry, billingCurrency, simMinorFactor, activeSimPolicy, benchmarks]);

  const simHasSocialGoalsChannel = ['youtube', 'tiktok', 'instagram', 'facebook', 'telegram', 'whatsapp_channel'].includes(simChannel);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      apiRequest<typeof advSimResult>('/api/v1/campaigns/simulate/advertiser', {
        method: 'POST',
        signal: controller.signal,
        body: {
          budgetMinor: Math.round(advBudget * simMinorFactor),
          unitPriceMinor: Number((advUnitPrice * simMinorFactor).toFixed(4)),
          productSalePriceMinor: Math.round(advSalePrice * simMinorFactor),
          marginPercent: advMargin,
          conversionRatePercent: advConvRate,
          leadRatePercent: 8,
          billingModel: simBillingModel,
          channelType: simChannel,
          countryCode: simCountry,
          targetCountries: simTargetCountries,
          billingCurrency,
          billingCountryCode: pricing.countryCode || 'BJ',
          interests: simInterests,
          category: simCategory,
          language: simLanguage,
          languages: simLanguages,
          ageBracket: simAgeBracket,
          city: simCity,
          objective: simObjective,
          creativeFormat: simCreativeFormat,
          durationDays: simDurationDays,
          autoRenew24h: simDurationDays > 1 ? simAutoRenew24h : false,
          isFlashBrief: simIsFlashBrief,
          isLocalBusiness: simIsLocalBusiness,
          isLiveCampaign: simIsLiveCampaign,
          retargetingEnabled: simRetargetingEnabled,
          abEnabled: simAbEnabled,
          worthSchedulePreset: simWorthSchedule,
          maxBillableViewsCap: simMaxBillableViewsCap ? Number(simMaxBillableViewsCap) : undefined,
          ecomPlatform: simEcomPlatform,
          youtubePack: simChannel === 'youtube' ? simYtPack : undefined,
          youtubeActionType: simChannel === 'youtube' ? simYtActionType : undefined,
          targetViews: simHasSocialGoalsChannel ? simTargetViews : 0,
          targetSubscribers: simChannel === 'youtube' ? simTargetFollowers : undefined,
          targetFollowers: simHasSocialGoalsChannel ? simTargetFollowers : 0,
          targetLikes: ['youtube', 'tiktok', 'instagram', 'facebook'].includes(simChannel) ? simTargetLikes : 0,
          targetComments: ['youtube', 'tiktok', 'instagram', 'facebook'].includes(simChannel) ? simTargetComments : 0,
          tiktokBioLink: simChannel === 'tiktok' ? simTiktokBioLink : undefined,
          tiktokQrOverlay: simChannel === 'tiktok' ? simTiktokQrOverlay : undefined,
          webBrandSafety: simChannel === 'web_partner' ? simWebBrandSafety : undefined,
          webSmartLinkEnabled: simChannel === 'web_partner' ? simWebSmartLinkEnabled : undefined,
          webSdkEnabled: simChannel === 'web_partner' ? simWebSdkEnabled : undefined,
          syncGoalsToBudget: simHasSocialGoalsChannel ? simSyncGoalsToBudget : false,
        },
      })
        .then(setAdvSimResult)
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          console.warn('[PublicShowcase] Advertiser simulation error:', err);
        });
    }, 280);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    advBudget,
    advUnitPrice,
    advSalePrice,
    advMargin,
    advConvRate,
    simBillingModel,
    simChannel,
    simCountry,
    simTargetCountries,
    billingCurrency,
    pricing.countryCode,
    simMinorFactor,
    simInterests,
    simCategory,
    simLanguage,
    simLanguages,
    simAgeBracket,
    simCity,
    simObjective,
    simCreativeFormat,
    simDurationDays,
    simAutoRenew24h,
    simIsFlashBrief,
    simIsLocalBusiness,
    simIsLiveCampaign,
    simRetargetingEnabled,
    simAbEnabled,
    simWorthSchedule,
    simMaxBillableViewsCap,
    simEcomPlatform,
    simYtPack,
    simYtActionType,
    simTargetViews,
    simTargetFollowers,
    simTargetLikes,
    simTargetComments,
    simTiktokBioLink,
    simTiktokQrOverlay,
    simWebBrandSafety,
    simWebSmartLinkEnabled,
    simWebSdkEnabled,
    simSyncGoalsToBudget,
    simHasSocialGoalsChannel,
  ]);

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      apiRequest<typeof pubSimResult>('/api/v1/campaigns/simulate/publisher', {
        method: 'POST',
        signal: controller.signal,
        body: {
          declaredAudience: pubAudience,
          campaignsPerMonth: pubCampaigns,
          unitRateMinor: Number((pubRate * simMinorFactor).toFixed(4)),
          billingModel: simBillingModel,
          channelType: simChannel,
          countryCode: pricing.countryCode || simCountry,
          interests: simInterests,
          category: simCategory,
          language: simLanguage,
          ageBracket: simAgeBracket,
          city: simCity,
          objective: simObjective,
          creativeFormat: simCreativeFormat,
          durationDays: simDurationDays,
          autoRenew24h: simDurationDays > 1 ? simAutoRenew24h : false,
          isFlashBrief: simIsFlashBrief,
          isLocalBusiness: simIsLocalBusiness,
          isLiveCampaign: simIsLiveCampaign,
          retargetingEnabled: simRetargetingEnabled,
          abEnabled: simAbEnabled,
          worthSchedulePreset: simWorthSchedule,
          maxBillableViewsCap: simMaxBillableViewsCap ? Number(simMaxBillableViewsCap) : undefined,
          ecomPlatform: simEcomPlatform,
          youtubePack: simChannel === 'youtube' ? simYtPack : undefined,
          youtubeActionType: simChannel === 'youtube' ? simYtActionType : undefined,
          targetViews: simHasSocialGoalsChannel ? simTargetViews : 0,
          targetSubscribers: simChannel === 'youtube' ? simTargetFollowers : undefined,
          targetFollowers: simHasSocialGoalsChannel ? simTargetFollowers : 0,
          targetLikes: ['youtube', 'tiktok', 'instagram', 'facebook'].includes(simChannel) ? simTargetLikes : 0,
          targetComments: ['youtube', 'tiktok', 'instagram', 'facebook'].includes(simChannel) ? simTargetComments : 0,
          tiktokBioLink: simChannel === 'tiktok' ? simTiktokBioLink : undefined,
          tiktokQrOverlay: simChannel === 'tiktok' ? simTiktokQrOverlay : undefined,
          webBrandSafety: simChannel === 'web_partner' ? simWebBrandSafety : undefined,
          webSmartLinkEnabled: simChannel === 'web_partner' ? simWebSmartLinkEnabled : undefined,
          webSdkEnabled: simChannel === 'web_partner' ? simWebSdkEnabled : undefined,
        },
      })
        .then(setPubSimResult)
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          console.warn('[PublicShowcase] Publisher simulation error:', err);
        });
    }, 280);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [
    pubAudience,
    pubCampaigns,
    pubRate,
    simBillingModel,
    simChannel,
    simCountry,
    pricing.countryCode,
    simMinorFactor,
    simInterests,
    simCategory,
    simLanguage,
    simAgeBracket,
    simCity,
    simObjective,
    simCreativeFormat,
    simDurationDays,
    simAutoRenew24h,
    simIsFlashBrief,
    simIsLocalBusiness,
    simIsLiveCampaign,
    simRetargetingEnabled,
    simAbEnabled,
    simWorthSchedule,
    simMaxBillableViewsCap,
    simEcomPlatform,
    simYtPack,
    simYtActionType,
    simTargetViews,
    simTargetFollowers,
    simTargetLikes,
    simTargetComments,
    simTiktokBioLink,
    simTiktokQrOverlay,
    simWebBrandSafety,
    simWebSmartLinkEnabled,
    simWebSdkEnabled,
    simHasSocialGoalsChannel,
  ]);

  useEffect(() => {
    if (!simInterestMenuOpen) return;
    const handleOutside = (event: MouseEvent) => {
      if (simInterestDropdownRef.current && !simInterestDropdownRef.current.contains(event.target as Node)) {
        setSimInterestMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSimInterestMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [simInterestMenuOpen]);

  const toggleSimInterest = (value: string) => {
    setSimInterests((prev) => (prev.includes(value) ? prev.filter((item) => item !== value) : [...prev, value].slice(0, 6)));
  };

  const handleSimCountriesChange = (nextCountries: string[], nextPrimary: string) => {
    hasManualSimCountryRef.current = true;
    const cleaned = nextCountries.length > 0 ? nextCountries : [pricing.countryCode || 'BJ'];
    const primary = cleaned.includes(nextPrimary) ? nextPrimary : cleaned[0];
    setSimTargetCountries(cleaned);
    setSimCountry(primary);
  };

  const handleSimLanguagesChange = (nextLangs: string[], nextPrimary: string) => {
    const isAll = nextLangs.length === 0 || nextLangs.includes('ALL');
    if (isAll) {
      setSimLanguages(['ALL']);
      setSimLanguage('ALL');
    } else {
      setSimLanguages(nextLangs);
      setSimLanguage(nextPrimary || nextLangs[0]);
    }
  };

  const simActiveCurrency =
    simTab === 'advertiser'
      ? advSimResult?.billingCurrency || advSimResult?.currency || billingCurrency
      : billingCurrency;

  const handleHeaderCurrencyChange = (nextCurr: CurrencyCode) => {
    setUserPreferredCurrency(nextCurr);
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 overflow-x-hidden">
      {/* Strict 3-Zone Top Bar + Native Mobile Drawer */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-14 sm:h-16 flex items-center justify-between gap-2 sm:gap-3">
          <a
            href="#top"
            className="whitespace-nowrap shrink-0 flex items-center min-w-0"
          >
            <BrandLogo size="md" labelClassName="text-base sm:text-xl" />
          </a>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600">
            <a href="#solutions" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              {t.nav.solutions}
            </a>
            <a href="#simulateurs" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              {t.nav.simulators}
            </a>
            <a href="#confiance" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Confiance
            </a>
            <a href="#marketplace" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              {t.nav.marketplace}
            </a>
            <a href="#applications" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              {t.nav.apps}
            </a>
          </nav>

          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            <div className="hidden sm:block">
              <PWAInstallButton compact />
            </div>
            <ThemeSwitcher className="hidden md:inline-flex" />
            <select
              aria-label="Devise d’affichage"
              value={pricing.currency}
              onChange={(e) => handleHeaderCurrencyChange(e.target.value as CurrencyCode)}
              className="hidden sm:inline-block h-[38px] sm:h-[40px] px-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px] font-mono font-bold text-slate-700 dark:text-slate-200 cursor-pointer focus:outline-none focus:border-emerald-500"
              title="Devise détectée selon votre pays (modifiable)"
            >
              {SUPPORTED_CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.symbol})
                </option>
              ))}
            </select>
            <LanguageSwitcher language={language} isAutoMode={isAutoLanguage} onChange={onLanguageChange} compact />
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="px-2.5 sm:px-4 min-h-[38px] sm:min-h-[40px] text-[11px] sm:text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {t.nav.openSpace}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Menu"
              className="md:hidden min-w-[38px] min-h-[38px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Native Slide-Down Mobile Menu Sheet */}
        {mobileMenuOpen && (
          <div className="md:hidden border-t border-slate-200 bg-white px-4 py-4 space-y-2 shadow-lg">
            <a
              href="#solutions"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center justify-between min-h-[44px] px-3 rounded-xl text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              {t.nav.solutions}
              <ArrowRight className="w-4 h-4 text-slate-400" />
            </a>
            <a
              href="#simulateurs"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center justify-between min-h-[44px] px-3 rounded-xl text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              {t.nav.simulators}
              <ArrowRight className="w-4 h-4 text-slate-400" />
            </a>
            <a
              href="#marketplace"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center justify-between min-h-[44px] px-3 rounded-xl text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              {t.nav.marketplace}
              <ArrowRight className="w-4 h-4 text-slate-400" />
            </a>
            <a
              href="#applications"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center justify-between min-h-[44px] px-3 rounded-xl text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              {t.nav.apps}
              <ArrowRight className="w-4 h-4 text-slate-400" />
            </a>
            <a
              href="#confiance"
              onClick={() => setMobileMenuOpen(false)}
              className="flex items-center justify-between min-h-[44px] px-3 rounded-xl text-sm font-semibold text-slate-800 hover:bg-slate-50"
            >
              Centre de Confiance
              <ArrowRight className="w-4 h-4 text-slate-400" />
            </a>
            {onOpenAdvisor && (
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAdvisor();
                }}
                className="w-full flex items-center justify-between min-h-[44px] px-3 rounded-xl text-sm font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80"
              >
                <span className="flex items-center gap-2">
                  <Bot className="w-4 h-4 text-emerald-600" />
                  <span>Conseiller WhatsAds (24/7)</span>
                </span>
                <ArrowRight className="w-4 h-4 text-emerald-600" />
              </button>
            )}
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
              <ThemeSwitcher variant="drawer" />
              <PWAInstallButton compact />
              <select
                aria-label="Devise"
                value={pricing.currency}
                onChange={(e) => handleHeaderCurrencyChange(e.target.value as CurrencyCode)}
                className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-mono font-bold text-slate-700 dark:text-slate-200"
              >
                {SUPPORTED_CURRENCIES.map((c) => (
                  <option key={`mob-${c.code}`} value={c.code}>
                    {c.code} ({c.symbol})
                  </option>
                ))}
              </select>
            </div>
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('register', 'advertiser');
                }}
                className="min-h-[44px] px-3 rounded-xl bg-slate-900 hover:bg-slate-800 dark:bg-emerald-500 dark:hover:bg-emerald-400 text-white dark:text-slate-950 text-xs font-bold shadow-xs transition-colors"
              >
                {t.hero.ctaPrimary}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenAuth('register', 'publisher');
                }}
                className="min-h-[44px] px-3 rounded-xl border border-slate-300 dark:border-emerald-500/60 bg-white dark:bg-transparent hover:bg-slate-50 dark:hover:bg-emerald-950/40 text-slate-900 dark:text-emerald-300 text-xs font-semibold transition-colors"
              >
                {t.hero.ctaSecondary}
              </button>
            </div>
          </div>
        )}
      </header>

      {/* Hero Split */}
      <section id="top" className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 lg:py-16">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between gap-6">
            <div className="space-y-4 sm:space-y-5">
              <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                {t.hero.eyebrow}
              </p>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 leading-[1.1] [text-wrap:balance]">
                {t.hero.title}
              </h1>
              <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-xl">
                {renderAccentedHeroSubtitle(t.hero.subtitle)}
              </p>
            </div>

            <div className="space-y-3.5">
              {/* Official animated social networks logo strip directly above hero CTAs */}
              <div className="grid grid-cols-4 gap-1.5 sm:flex sm:items-center sm:gap-2.5 sm:flex-wrap">
                {HERO_SOCIAL_NETWORKS.map((net) => {
                  const targetIdx = HERO_ENTREPRENEURS.findIndex((h) => h.channelId === net.heroChannelId);
                  const isHeroMatched =
                    currentHero.channelId === net.heroChannelId ||
                    (net.id === 'whatsapp' && currentHero.channelId === 'whatsapp_channel');
                  return (
                    <button
                      key={net.id}
                      type="button"
                      onClick={() => {
                        if (targetIdx >= 0) setActiveHeroIdx(targetIdx);
                      }}
                      style={{ animationDelay: net.delay }}
                      className={`whatsads-social-float inline-flex items-center justify-center gap-1 sm:gap-2 px-1.5 py-1.5 sm:px-3 sm:py-2 rounded-xl bg-white border shadow-2xs transition-all duration-300 cursor-pointer min-w-0 [&>svg]:w-3.5 [&>svg]:h-3.5 [&>span:first-child]:w-3.5 [&>span:first-child]:h-3.5 sm:[&>svg]:w-5 sm:[&>svg]:h-5 sm:[&>span:first-child]:w-5 sm:[&>span:first-child]:h-5 ${
                        net.id === 'web' ? 'col-span-2 sm:col-span-1' : ''
                      } ${
                        isHeroMatched ? 'border-emerald-400 ring-1 ring-emerald-200' : 'border-slate-200/90'
                      } ${net.accentBg}`}
                    >
                      {net.renderIcon()}
                      <span className="text-[10px] min-[390px]:text-[11px] sm:text-xs font-bold text-slate-800 tracking-tight sm:tracking-normal whitespace-nowrap truncate">
                        {net.name}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-row sm:flex-wrap sm:items-center sm:gap-3 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => onOpenAuth('register', 'advertiser')}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1 sm:gap-2 px-2.5 sm:px-5 min-h-[44px] sm:min-h-[48px] bg-slate-900 hover:bg-slate-800 dark:bg-emerald-600 dark:hover:bg-emerald-500 text-white text-[11px] min-[390px]:text-xs sm:text-sm font-extrabold rounded-xl transition-all whitespace-nowrap shrink-0 shadow-xs dark:shadow-xl dark:shadow-emerald-600/40 text-center"
                >
                  <span className="hidden sm:inline">{t.hero.ctaPrimary}</span>
                  <span className="sm:hidden text-center truncate">
                    {language === 'fr' ? 'Lancer campagne' : t.hero.ctaPrimary}
                  </span>
                  <ArrowRight className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenAuth('register', 'publisher')}
                  className="w-full sm:w-auto inline-flex items-center justify-center gap-1 sm:gap-2 px-2.5 sm:px-5 min-h-[44px] sm:min-h-[48px] bg-white dark:bg-slate-900 border border-slate-300 dark:border-2 dark:border-teal-400 hover:border-slate-400 dark:hover:border-teal-300 hover:bg-slate-50 dark:hover:bg-teal-950/60 text-slate-900 dark:text-teal-300 text-[11px] min-[390px]:text-xs sm:text-sm font-bold rounded-xl transition-all whitespace-nowrap shrink-0 shadow-sm dark:shadow-lg dark:shadow-teal-500/15 text-center"
                >
                  <Sparkles className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-emerald-600 dark:text-teal-400 shrink-0" />
                  <span className="hidden sm:inline">{t.hero.ctaSecondary}</span>
                  <span className="sm:hidden text-center truncate">
                    {language === 'fr' ? 'Monétiser' : t.hero.ctaSecondary}
                  </span>
                </button>
              </div>

              {/* Clean Scannable Guarantees Strip */}
              {/* Mobile Auto-Scrolling Horizontal Ticker (< sm) */}
              <div className="sm:hidden relative w-full overflow-hidden pt-2 border-t border-slate-200/80 dark:border-slate-800">
                {/* Edge fade gradients for seamless reading experience */}
                <div className="pointer-events-none absolute left-0 top-0 bottom-0 w-8 bg-gradient-to-r from-slate-50 via-slate-50/80 dark:from-slate-950 dark:via-slate-950/80 to-transparent z-10" />
                <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-8 bg-gradient-to-l from-slate-50 via-slate-50/80 dark:from-slate-950 dark:via-slate-950/80 to-transparent z-10" />

                <div className="whatsads-ticker-track flex items-center gap-2.5 py-1 select-none">
                  {[
                    {
                      id: 'rate',
                      icon: '⚡',
                      title: `Dès ${pricing.formatted.minCpv}/vue`,
                      subtitle: `≥ ${pricing.formatted.minPublisherNetCpv}/vue net éditeur`,
                      highlight: false,
                    },
                    {
                      id: 'pioneer',
                      icon: '🚀',
                      title: `Pioneer 100 (${benchmarks?.withdrawalPolicySummary?.pioneerSlotsRemaining ?? 100}/100)`,
                      subtitle: `1er retrait dès ${pricing.formatted.promoMinPayout}`,
                      highlight: true,
                    },
                    {
                      id: 'escrow',
                      icon: '🔒',
                      title: 'Séquestre #ESC',
                      subtitle: 'Fonds bloqués avant post',
                      highlight: false,
                    },
                    {
                      id: 'sla',
                      icon: '⏱️',
                      title: 'SLA 24h max',
                      subtitle: '0 % frais si faute WhatsAds · validé',
                      highlight: false,
                    },
                    // Duplicated items for seamless infinite marquee loop
                    {
                      id: 'rate-dup',
                      icon: '⚡',
                      title: `Dès ${pricing.formatted.minCpv}/vue`,
                      subtitle: `≥ ${pricing.formatted.minPublisherNetCpv}/vue net éditeur`,
                      highlight: false,
                    },
                    {
                      id: 'pioneer-dup',
                      icon: '🚀',
                      title: `Pioneer 100 (${benchmarks?.withdrawalPolicySummary?.pioneerSlotsRemaining ?? 100}/100)`,
                      subtitle: `1er retrait dès ${pricing.formatted.promoMinPayout}`,
                      highlight: true,
                    },
                    {
                      id: 'escrow-dup',
                      icon: '🔒',
                      title: 'Séquestre #ESC',
                      subtitle: 'Fonds bloqués avant post',
                      highlight: false,
                    },
                    {
                      id: 'sla-dup',
                      icon: '⏱️',
                      title: 'SLA 24h max',
                      subtitle: '0 % frais si faute WhatsAds · validé',
                      highlight: false,
                    },
                  ].map((metric) => (
                    <div
                      key={metric.id}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full border shadow-2xs whitespace-nowrap shrink-0 transition-transform active:scale-95 ${
                        metric.highlight
                          ? 'bg-emerald-50/95 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700/80 text-emerald-900 dark:text-emerald-200'
                          : 'bg-white/95 dark:bg-slate-800/90 border-slate-200/90 dark:border-slate-700/80 text-slate-800 dark:text-slate-200'
                      }`}
                    >
                      <span className="text-xs shrink-0" aria-hidden="true">{metric.icon}</span>
                      <span className="font-mono font-bold text-[11px] leading-none">
                        {metric.title}
                      </span>
                      <span className="text-[10px] opacity-75 leading-none">
                        · {metric.subtitle}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Desktop 4-column Scannable Grid (>= sm) */}
              <div className="hidden sm:grid sm:grid-cols-4 gap-2 text-[11px] text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                <div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white">Dès {pricing.formatted.minCpv}/vue</div>
                  <div>≥ {pricing.formatted.minPublisherNetCpv}/vue net éditeur</div>
                </div>
                <div>
                  <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    Pioneer 100 ({benchmarks?.withdrawalPolicySummary?.pioneerSlotsRemaining ?? 100}/100)
                  </div>
                  <div>1er retrait dès {pricing.formatted.promoMinPayout}</div>
                </div>
                <div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white">Séquestre #ESC</div>
                  <div>Fonds bloqués avant post</div>
                </div>
                <div>
                  <div className="font-mono font-bold text-slate-900 dark:text-white">SLA 24h max</div>
                  <div>0 % frais si retard interne (campagnes validées)</div>
                </div>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 flex flex-col justify-center">
            {/* Interactive 8-Network Entrepreneurs & Creators Hero Showcase */}
            <div className="bg-slate-900 border border-slate-800 rounded-3xl p-4 sm:p-5 shadow-2xl text-white space-y-4">
              {/* Network / Entrepreneur Switcher Header */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-400">
                  <Globe className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  <span>8 Réseaux · Entrepreneurs &amp; Créateurs</span>
                </div>
                <div className="flex flex-wrap items-center gap-1">
                  {HERO_ENTREPRENEURS.map((hero, idx) => (
                    <button
                      key={hero.id}
                      type="button"
                      onClick={() => setActiveHeroIdx(idx)}
                      title={`${hero.channelLabel} — ${hero.business}`}
                      className={`px-2 py-1 rounded-xl text-[11px] font-bold transition-all flex items-center gap-1 whitespace-nowrap shrink-0 ${
                        activeHeroIdx === idx
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                      }`}
                    >
                      <span>{hero.avatarEmoji}</span>
                      <span className="hidden xl:inline">{hero.channelLabel.split(' ')[0]}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Main Photo & Network-Adapted Ad Card Overlay */}
              <div className="relative h-[320px] sm:h-[380px] rounded-2xl overflow-hidden border border-slate-700/80 bg-slate-950">
                <img
                  src={currentHero.image}
                  alt={`${currentHero.name} — ${currentHero.channelLabel}`}
                  width={800}
                  height={533}
                  referrerPolicy="no-referrer"
                  fetchPriority="high"
                  decoding="sync"
                  className="w-full h-full object-cover object-[center_20%] transition-all duration-700"
                />

                {/* Top Badges: Channel & Format + City */}
                <div className="absolute top-3 inset-x-3 flex items-center justify-between gap-2 pointer-events-none">
                  <div className="bg-slate-950/80 backdrop-blur-xs border border-white/15 px-3 py-1 rounded-xl text-xs font-bold text-white flex items-center gap-1.5 shadow-md truncate">
                    <span>{currentHero.avatarEmoji}</span>
                    <span className="truncate">{currentHero.channelLabel}</span>
                    <span className="hidden sm:inline text-[10px] font-mono text-slate-300">· {currentHero.formatBadge}</span>
                  </div>
                  <div className="bg-slate-950/80 backdrop-blur-xs border border-emerald-400/30 px-2.5 py-1 rounded-xl text-[11px] font-mono font-bold text-emerald-400 shadow-md whitespace-nowrap shrink-0">
                    {currentHero.city}
                  </div>
                </div>

                {/* Network-Specific Ad Preview Card Overlay */}
                <div className={`absolute inset-x-3 bottom-3 bg-slate-950/55 backdrop-blur-[3px] border ${currentHero.borderAccent} rounded-2xl p-3.5 space-y-2.5 shadow-2xl transition-colors duration-500`}>
                  <div className="flex items-center justify-between gap-2 border-b border-white/15 pb-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <div className={`w-8 h-8 rounded-full border-2 ${currentHero.ringAccent} p-0.5 shrink-0 flex items-center justify-center text-xs font-bold`}>
                        {currentHero.avatarEmoji}
                      </div>
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-white truncate flex items-center gap-1.5 [text-shadow:0_1px_2px_rgba(0,0,0,0.85)]">
                          <span className="truncate">{currentHero.business}</span>
                          <span className={`text-[10px] font-semibold shrink-0 ${currentHero.tagAccent}`}>
                            · {currentHero.channelLabel}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-200 truncate [text-shadow:0_1px_2px_rgba(0,0,0,0.85)]">
                          {currentHero.name} · {currentHero.city}
                        </div>
                      </div>
                    </div>
                    <div className={`border px-2 py-0.5 rounded-lg text-[10px] font-mono tabular-nums font-bold whitespace-nowrap shrink-0 ${currentHero.pillAccent}`}>
                      {currentHero.statValue}
                    </div>
                  </div>

                  <p className="text-xs text-white font-medium leading-snug line-clamp-2 [text-shadow:0_1px_3px_rgba(0,0,0,0.9)]">
                    « {currentHero.statusCaption} »
                  </p>

                  <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                    <span className={`font-semibold flex items-center gap-1 truncate [text-shadow:0_1px_2px_rgba(0,0,0,0.9)] ${currentHero.tagAccent}`}>
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{currentHero.metric}</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenAuth('register', 'advertiser')}
                      className={`px-3 py-1 font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-xs ${currentHero.btnAccent}`}
                    >
                      {currentHero.ctaLabel} ➔
                    </button>
                  </div>
                </div>
              </div>

              {/* Bottom Quick Switcher — horizontal auto-scrolling row on mobile, 4x2 grid (8 networks) on desktop */}
              <div
                ref={switcherRowRef}
                className="flex flex-nowrap overflow-x-auto snap-x snap-mandatory gap-2 sm:grid sm:grid-cols-4 sm:overflow-visible text-center text-xs [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
              >
                {HERO_ENTREPRENEURS.map((hero, idx) => (
                  <button
                    key={hero.id}
                    ref={(el) => {
                      switcherBtnRefs.current[idx] = el;
                    }}
                    type="button"
                    onClick={() => setActiveHeroIdx(idx)}
                    className={`min-w-[152px] shrink-0 snap-center sm:min-w-0 sm:shrink p-2 rounded-xl border text-left transition-all ${
                      activeHeroIdx === idx
                        ? 'border-emerald-500 bg-emerald-500/15'
                        : 'border-slate-800 bg-slate-800/40 hover:bg-slate-800 text-slate-400'
                    }`}
                  >
                    <div className="text-[11px] font-bold text-white truncate flex items-center gap-1">
                      <span>{hero.avatarEmoji}</span>
                      <span className="truncate">{hero.channelLabel}</span>
                    </div>
                    <div className="text-[10px] text-slate-400 truncate mt-0.5">{hero.statValue}</div>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Real Platform Metrics Strip */}
        <div className="mt-10 grid grid-cols-2 lg:grid-cols-4 gap-4 border-t border-b border-slate-200 py-5">
          <div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              Mondial · 7 modèles
            </div>
            <div className="text-xs text-slate-500 mt-0.5">{t.metrics.countries} (CPV dès {pricing.formatted.minCpv} · CPD)</div>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {summary?.publishersCount ?? 0}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">{t.metrics.publishers} (≥ {pricing.formatted.minPublisherNetCpv}/vue net)</div>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {summary?.activeCampaignsCount ?? 0}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">{t.metrics.campaigns} (Séquestre #ESC)</div>
          </div>
          <div>
            <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
              {summary?.validatedEventsCount ?? 0}
            </div>
            <div className="text-xs text-slate-500 mt-0.5">{t.metrics.events} · SLA 24h</div>
          </div>
        </div>
      </section>

      {/* Multicultural Showcase Grid (Horizontal auto/manual carousel on mobile, 2x2 grid on desktop) */}
      <section id="solutions" className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-6 sm:space-y-10">
        <div className="max-w-2xl space-y-2 border-l-4 border-emerald-600 pl-3.5 sm:pl-4">
          <h2 className="font-display text-2xl lg:text-3xl font-extrabold tracking-tight bg-gradient-to-r from-slate-950 via-emerald-950 to-emerald-700 bg-clip-text text-transparent [text-wrap:balance]">
            {t.solutions.title}
          </h2>
          <p className="text-sm text-slate-600 leading-relaxed">{t.solutions.subtitle}</p>
        </div>

        <div className="space-y-3">
          <div
            ref={solutionRowRef}
            onPointerDown={() => {
              solutionPauseUntilRef.current = Date.now() + 10_000;
            }}
            onTouchStart={() => {
              solutionPauseUntilRef.current = Date.now() + 10_000;
            }}
            className="flex flex-nowrap overflow-x-auto snap-x snap-mandatory gap-4 pb-1 md:grid md:grid-cols-2 md:gap-6 md:overflow-visible md:pb-0 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
          >
            {t.solutions.cards.map((card, idx) => {
              const targetRole = idx === 1 || idx === 3 ? 'publisher' : 'advertiser';
              return (
                <div
                  key={card.tag}
                  ref={(el) => {
                    solutionCardRefs.current[idx] = el;
                  }}
                  className="w-[86%] sm:w-[70%] shrink-0 snap-center md:w-auto md:shrink bg-white border border-slate-200 rounded-2xl overflow-hidden grid grid-cols-1 sm:grid-cols-12 hover:border-slate-300 transition-colors"
                >
                  <div className="sm:col-span-5 h-[190px] sm:h-auto sm:min-h-[210px] bg-slate-100">
                    <img
                      src={SHOWCASE_IMAGES[idx]}
                      alt={card.alt}
                      width={480}
                      height={360}
                      loading="lazy"
                      decoding="async"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover object-top"
                    />
                  </div>
                  <div className="sm:col-span-7 p-4 sm:p-6 flex flex-col justify-between gap-3 sm:gap-4">
                    <div className="space-y-1.5 sm:space-y-2">
                      <p className="text-xs font-bold text-emerald-700">{card.tag}</p>
                      <h3 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">{card.title}</h3>
                      <p className="text-xs text-slate-600 leading-relaxed">{card.text}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenAuth('register', targetRole)}
                      className="self-start min-h-[40px] text-xs font-semibold text-emerald-700 hover:text-emerald-800 inline-flex items-center gap-1"
                    >
                      {card.cta} <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Mobile Carousel Step Controls */}
          <div className="flex md:hidden items-center justify-center gap-1.5 pt-1">
            {t.solutions.cards.map((card, idx) => (
              <button
                key={card.tag}
                type="button"
                aria-label={card.title}
                onClick={() => {
                  solutionPauseUntilRef.current = Date.now() + 10_000;
                  setActiveSolutionIdx(idx);
                }}
                className={`h-2 rounded-full transition-all ${
                  activeSolutionIdx === idx ? 'w-6 bg-emerald-600' : 'w-2 bg-slate-300 hover:bg-slate-400'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Modern Interactive Comparison Deck on Mobile + Clean Matrix Table on Desktop */}
        <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
          <div className="px-4 sm:px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <h3 className="border-l-4 border-emerald-600 pl-3 font-display text-sm sm:text-base font-extrabold tracking-tight bg-gradient-to-r from-slate-950 to-emerald-700 bg-clip-text text-transparent">
              {t.comparison.title}
            </h3>
          </div>

          {/* Mobile Interactive Segmented Comparison (zero vertical stacking) */}
          {(() => {
            const safeIdx = Math.min(activeCompIdx, Math.max(0, t.comparison.rows.length - 1));
            const selectedRow = t.comparison.rows[safeIdx] || t.comparison.rows[0];
            if (!selectedRow) return null;
            return (
              <div className="md:hidden p-4 space-y-3.5">
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1 [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden">
                  {t.comparison.rows.map((row, idx) => (
                    <button
                      key={row.ref}
                      type="button"
                      onClick={() => setActiveCompIdx(idx)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
                        safeIdx === idx
                          ? 'bg-slate-900 dark:bg-emerald-600 text-white shadow-xs'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {row.ref}
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-2.5 text-xs">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-500 tracking-wide">{selectedRow.ref}</span>
                      <span className="text-[11px] font-medium text-slate-500">{t.comparison.colLimit}</span>
                    </div>
                    <p className="text-slate-600 leading-relaxed">{selectedRow.limit}</p>
                  </div>

                  <div className="rounded-xl border border-emerald-200 bg-emerald-50/75 p-3.5 space-y-1">
                    <div className="flex items-center gap-1.5 font-bold text-emerald-900">
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>{t.comparison.colWhatsAds}</span>
                    </div>
                    <p className="text-emerald-900 font-medium leading-relaxed">{selectedRow.advantage}</p>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Desktop Comparison Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-3 px-4 font-semibold">{t.comparison.colRef}</th>
                  <th className="py-3 px-4 font-semibold">{t.comparison.colLimit}</th>
                  <th className="py-3 px-4 font-bold text-emerald-900 bg-emerald-50/80 border-l border-emerald-200 border-t-2 border-t-emerald-500">
                    <span className="inline-flex items-center gap-1.5">
                      <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                      <span>{t.comparison.colWhatsAds}</span>
                    </span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {t.comparison.rows.map((row) => (
                  <tr key={row.ref}>
                    <td className="py-3 px-4 font-medium text-slate-500 whitespace-nowrap tracking-wide">{row.ref}</td>
                    <td className="py-3 px-4 text-slate-600">{row.limit}</td>
                    <td className="py-3 px-4 bg-emerald-50/35 border-l border-emerald-200 text-slate-900 font-medium">
                      <div className="flex items-start gap-2">
                        <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                        <span>{row.advantage}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* 6 Avantages AI Studio intégrés en phrases cliquables (modal d'explication simple) */}
          <div className="border-t border-slate-200 bg-slate-50/75 px-4 sm:px-6 py-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-bold text-slate-900">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>Avantages WhatsAds Studio Créa intégrés</span>
              </span>
              <span className="text-[11px] text-slate-500">
                Cliquez sur une phrase pour ouvrir l’explication simple
              </span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {STUDIO_COMPARISON_ADVANTAGES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setSelectedStudioAdvantageId(item.id)}
                  className="group text-left px-3 py-2 rounded-xl bg-white hover:bg-emerald-50/70 border border-slate-200 hover:border-emerald-300 transition-colors flex items-center justify-between gap-2 text-xs text-slate-700 hover:text-emerald-950"
                >
                  <span className="flex items-start gap-2 min-w-0">
                    <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0 mt-0.5" />
                    <span className="font-medium leading-snug">{item.phrase}</span>
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-700 shrink-0 underline underline-offset-2 group-hover:text-emerald-800">
                    Détails
                  </span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Avantages Exclusifs Geo-Matrix Pro, AI Product Studio & Traçabilité Juridique */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-white border border-emerald-200/80 rounded-2xl p-5 space-y-2 shadow-2xs">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 text-[11px] font-bold">
              <Wand2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>Studio Créa Multi-Canaux (Interne &amp; IA)</span>
            </div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Détourage Zéro-Perte &amp; Vidéo 2.5D
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Détourez et recadrez vos produits avec précision (Pinceaux Vert/Rouge, Cible Sujet, anti-halo), personnalisez 7 couleurs, 6 décors immersifs, catalogues QR et musiques libres de droits.
            </p>
          </div>
          <div className="bg-white border border-emerald-200/80 rounded-2xl p-5 space-y-2 shadow-2xs">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-800 text-[11px] font-bold">
              <MapPin className="w-3.5 h-3.5 text-emerald-600" />
              <span>WhatsAds Geo-Matrix Pro</span>
            </div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Cartographie Temps Réel &amp; Loupe HD Quartiers
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Basculez de la vue mondiale vers une carte tuilée haute résolution (OpenStreetMap) avec polygones de chaleur par quartier, anneaux isochrones Drive-to-Store (5–30 min) pour boutiques et carrefours d’influence.
            </p>
          </div>
          <div className="bg-white border border-sky-200/80 rounded-2xl p-5 space-y-2 shadow-2xs">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-sky-50 text-sky-800 text-[11px] font-bold">
              <Globe className="w-3.5 h-3.5 text-sky-600" />
              <span>Passeport d’Audience Vivant</span>
            </div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Quartiers Certifiés par Sonde Consentie
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Chaque créateur calibre son audience réelle par ville et quartier grâce aux interactions authentiques, avec badges certifiés visibles par les annonceurs sous protection stricte du K-anonymat.
            </p>
          </div>
          <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-2 shadow-2xs">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 text-emerald-300 text-[11px] font-bold">
              <Scale className="w-3.5 h-3.5 text-emerald-400" />
              <span>Service Juridique &amp; Audit SHA-256</span>
            </div>
            <h3 className="text-sm font-extrabold text-slate-900">
              Chaque Spectateur &amp; Événement Tracé
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              Chaque clic, vue, scan QR ou sonde est horodaté et scellé cryptographiquement (ville, quartier, appareil, latence, anti-VPN/WebRTC) afin de prouver la qualité du trafic ou d’écarter toute fraude à 0 {pricing.currencySymbol}.
            </p>
          </div>
        </div>

        {/* Local Commerce Conversion Hub Spotlight */}
        <div className="rounded-3xl bg-slate-900 text-white p-6 sm:p-8 border border-emerald-500/30 space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <div className="inline-flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-emerald-300">
                <Store className="w-4 h-4" />
                Hub de Conversion · Vitrines &amp; Commerce Local
              </div>
              <h3 className="text-xl sm:text-2xl font-extrabold leading-tight">
                Pas de site e-commerce ? Transformez chaque clic Social &amp; Web en vente WhatsApp vérifiée
              </h3>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                <strong>Vitrines &amp; Local</strong> ne remplace pas vos campagnes Social ou Sites Web : c’est la page d’atterrissage ultra-rapide qui convertit leur trafic en commandes réelles suivies automatiquement, booste votre référencement local Google et mesure la vraie rentabilité de vos ventes.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onOpenAuth('register', 'advertiser')}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs sm:text-sm font-extrabold shrink-0 cursor-pointer transition-colors"
            >
              Créer ma vitrine locale
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl bg-slate-800/80 border border-slate-700/80 p-4 space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-emerald-300 text-xs font-bold">
                <TrendingUp className="w-4 h-4" />
                Rentabilité vérifiée
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Comparez en temps réel ce que chaque campagne Social ou Site Web rapporte en ventes confirmées grâce au suivi automatique.
              </p>
            </div>
            <div className="rounded-2xl bg-slate-800/80 border border-slate-700/80 p-4 space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-sky-300 text-xs font-bold">
                <QrCode className="w-4 h-4" />
                Pack Affiche QR Comptoir (A5 / A4)
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Imprimez votre affiche boutique en 1 clic, reliez vos clients physiques à votre catalogue relié au Studio Créa et boostez chaque article en 1 clic sur Social ou Web.
              </p>
            </div>
            <div className="rounded-2xl bg-slate-800/80 border border-slate-700/80 p-4 space-y-1.5">
              <div className="inline-flex items-center gap-1.5 text-amber-300 text-xs font-bold">
                <Globe className="w-4 h-4" />
                Fallback Web &amp; Affiliation Locale
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Profitez d’affichages gratuits sur les emplacements Web partenaires disponibles de votre pays et, si vous le souhaitez, ouvrez une commission aux apporteurs WhatsApp à la vente confirmée.
              </p>
            </div>
          </div>
        </div>
      </section>

      {/* Public Interactive Profitability Simulator */}
      <section id="simulateurs" className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="bg-white border border-slate-200 rounded-3xl p-4 sm:p-6 lg:p-8 space-y-6 shadow-sm">
          {/* Header & Role Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 pb-4">
            <div className="border-l-4 border-emerald-600 pl-3.5">
              <div className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 text-[11px] font-bold uppercase tracking-wider mb-1">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                Données Réelles Réseau &amp; Barèmes Admin
              </div>
              <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight bg-gradient-to-r from-slate-950 via-emerald-950 to-emerald-700 bg-clip-text text-transparent">
                Simulateur de Rentabilité &amp; Tarification par Modèle
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Calculez vos prévisions exactes selon le modèle de facturation et le réseau de diffusion choisi.
              </p>
            </div>

            <div className="w-full sm:w-auto grid grid-cols-2 sm:flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800/90 dark:border dark:border-slate-700 rounded-xl">
              <button
                type="button"
                onClick={() => setSimTab('advertiser')}
                className={`px-3 sm:px-4 py-2 text-xs font-bold rounded-lg transition-all truncate ${
                  simTab === 'advertiser'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                🏢 Espace Annonceur
              </button>
              <button
                type="button"
                onClick={() => setSimTab('publisher')}
                className={`px-3 sm:px-4 py-2 text-xs font-bold rounded-lg transition-all truncate ${
                  simTab === 'publisher'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                📱 Espace Éditeur / Créateur
              </button>
            </div>
          </div>

          {/* 1. Billing Model Selector (All 8 official models including HYBRIDE & CPD) */}
          <div className="space-y-2">
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
              1. Choisissez le Modèle de Facturation (8 modèles officiels) :
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2">
              {[
                { id: 'CPV', label: 'CPV · Vue', desc: `Dès ${simMinCpvFormatted}/vue · ≥ ${simMinPubNetCpvFormatted} net` },
                { id: 'CPC', label: 'CPC · Clic', desc: 'Trafic qualifié · anti-bot' },
                { id: 'CPM', label: 'CPM · 1 000', desc: `Dès ${simMinCpmFormatted} / 1k vues` },
                { id: 'CPL', label: 'CPL · Prospect', desc: 'Leads & contacts vérifiés' },
                { id: 'CPA', label: 'CPA · Vente', desc: 'Vente ou Abonné 30j' },
                { id: 'FORFAIT', label: 'FORFAIT', desc: 'Diffusion encadrée' },
                { id: 'HYBRIDE', label: 'HYBRIDE', desc: 'Clic + Bonus vente' },
                { id: 'CPD', label: 'CPD · Jour', desc: 'Présence 24h vérifiée' },
              ].map((m) => {
                const active = simBillingModel === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setSimBillingModel(m.id as typeof simBillingModel)}
                    className={`p-2.5 rounded-2xl border text-left transition-all ${
                      active
                        ? 'border-emerald-600 bg-emerald-50 text-emerald-950 shadow-xs ring-1 ring-emerald-500'
                        : 'border-slate-200 bg-white hover:border-slate-300 text-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-extrabold text-xs">{m.label}</span>
                      {active && <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />}
                    </div>
                    <div className="text-[10px] text-slate-500 mt-1 line-clamp-1">{m.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Channel Selector + Per-Channel Campaign Launch Options & Objectives */}
          <div className="space-y-3">
            <label className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
              2. Canal de diffusion cible &amp; Objectifs / Options de lancement :
            </label>
            <div className="flex flex-wrap gap-1.5 sm:gap-2">
              {[
                { id: 'whatsapp_status', label: 'Statut WhatsApp', icon: '🟢' },
                { id: 'whatsapp_channel', label: 'Chaîne WhatsApp', icon: '📢' },
                { id: 'tiktok', label: 'TikTok (9:16)', icon: '🎵' },
                { id: 'youtube', label: 'YouTube (Vidéos & Actions)', icon: '▶️' },
                { id: 'telegram', label: 'Telegram', icon: '✈️' },
                { id: 'instagram', label: 'Instagram', icon: '📸' },
                { id: 'facebook', label: 'Facebook', icon: '👥' },
                { id: 'web_partner', label: 'Site Web / Blog', icon: '🌐' },
              ].map((ch) => {
                const active = simChannel === ch.id;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    onClick={() => handleSelectSimChannel(ch.id as typeof simChannel)}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 ${
                      active
                        ? 'bg-slate-900 text-white shadow-xs'
                        : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                    }`}
                  >
                    <span>{ch.icon}</span>
                    <span>{ch.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Universal Campaign Launch Options Bar (matching CampaignBuilder options per channel) */}
            <div className="rounded-2xl border border-slate-200 bg-slate-50/90 p-3.5 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-slate-900">
                  Options réelles de lancement sur ce canal ({simChannel})
                </span>
                <span className="text-[11px] text-slate-500 font-mono">
                  Incluses dans le calcul des résultats et gains
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Objectif principal</label>
                  <select
                    value={simObjective}
                    onChange={(e) => setSimObjective(e.target.value as typeof simObjective)}
                    className="w-full h-9 border border-slate-300 rounded-xl px-2.5 bg-white text-xs text-slate-900"
                  >
                    <option value="traffic">Visites site ou WhatsApp</option>
                    <option value="leads">Contacts &amp; prospects qualifiés</option>
                    <option value="sales">Ventes &amp; commandes mesurées</option>
                    <option value="local_awareness">Notoriété boutique locale</option>
                    <option value="visibility">Visibilité / Vues vidéo</option>
                    <option value="event_promo">Promotion d’événement</option>
                    <option value="appointment">Prise de rendez-vous</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Format créatif</label>
                  <select
                    value={simCreativeFormat}
                    onChange={(e) => setSimCreativeFormat(e.target.value)}
                    className="w-full h-9 border border-slate-300 rounded-xl px-2.5 bg-white text-xs text-slate-900"
                  >
                    {simChannel === 'whatsapp_status' && (
                      <>
                        <option value="story_status">Story / Statut (9:16)</option>
                        <option value="text_image">Texte + Image</option>
                        <option value="video">Vidéo courte Statut</option>
                        <option value="qr_code">QR Code Boutique</option>
                      </>
                    )}
                    {simChannel === 'whatsapp_channel' && (
                      <>
                        <option value="message_epingle">Message épinglé 24h</option>
                        <option value="text_image">Texte + Visuel Chaîne</option>
                        <option value="video">Vidéo courte Chaîne</option>
                      </>
                    )}
                    {simChannel === 'tiktok' && (
                      <>
                        <option value="video">Vidéo 9:16 + Lien en bio</option>
                        <option value="qr_code">Vidéo 9:16 + QR Code incrusté</option>
                        <option value="social_post">Placement Créateur TikTok</option>
                      </>
                    )}
                    {simChannel === 'youtube' && (
                      <>
                        <option value="video">Vidéo YouTube (≥ 30s Proof-of-Watch)</option>
                        <option value="story_status">YouTube Shorts (9:16)</option>
                        <option value="social_post">Placement Chaîne &amp; Description</option>
                      </>
                    )}
                    {simChannel === 'instagram' && (
                      <>
                        <option value="story_status">Story Instagram + Swipe-Up</option>
                        <option value="video">Reel Instagram (9:16)</option>
                        <option value="image">Post / Carrousel (1:1)</option>
                      </>
                    )}
                    {simChannel === 'facebook' && (
                      <>
                        <option value="social_post">Publication Page / Groupe local</option>
                        <option value="story_status">Story Facebook</option>
                        <option value="video">Reels / Vidéo Facebook</option>
                      </>
                    )}
                    {simChannel === 'telegram' && (
                      <>
                        <option value="social_post">Publication Canal Telegram</option>
                        <option value="text_image">Texte + Visuel &amp; Bouton URL</option>
                        <option value="video">Vidéo Canal Telegram</option>
                      </>
                    )}
                    {simChannel === 'web_partner' && (
                      <>
                        <option value="banner">Bannière Display IAB (Image / HTML)</option>
                        <option value="video">Vidéo Web (Pre-roll / Outstream)</option>
                        <option value="audio">Spot Audio &amp; Podcast Web</option>
                        <option value="native">Carte Native &amp; Article Sponsorisé</option>
                        <option value="local_offer">Offre Locale + Smart Link &amp; QR</option>
                        <option value="interstitial">Interstitiel Mobile / Plein Écran</option>
                        <option value="direct_deal">Direct Deal Express Site Éditeur</option>
                      </>
                    )}
                  </select>
                </div>

              </div>
            </div>

            {/* Channel-Specific Quantitative Objectives Panel: YouTube, TikTok & Social Networks */}
            {simChannel === 'youtube' && (
              <div className="rounded-2xl border border-rose-500/40 bg-slate-950 text-white p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-extrabold text-rose-300 block">
                      YouTube Power-Boost — Sélection du Pack, Objectifs &amp; Prorata Réel
                    </span>
                    <span className="text-[11px] text-slate-300">
                      Barème Admin : <strong className="font-mono text-white">{formatMoney(simYtConfig?.pricePer1000ViewsMinor ?? 5000, simActiveCurrency)} / 1 000 vues</strong> · Le CPV concerne uniquement la vidéo YouTube (≥ 30s), hors Statut WhatsApp, avec Verrou Anti-Désabonnement 30j.
                    </span>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={simSyncGoalsToBudget}
                      onChange={(e) => setSimSyncGoalsToBudget(e.target.checked)}
                      className="rounded border-emerald-400 text-emerald-500"
                    />
                    <span>Calculer le budget exact au prorata</span>
                  </label>
                </div>

                {/* YouTube Pack Buttons */}
                <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
                  {(simYtConfig?.packs || [
                    { id: 'views_only' as const, label: 'Vues Vidéo ≥ 30s', badge: 'Vues P3', defaultActionType: 'views_30s' as const, defaultViews: 1000, defaultSubscribers: 0, defaultLikes: 0, defaultComments: 0, description: '' },
                    { id: 'views_likes' as const, label: 'Vues + Likes', badge: 'Engagement', defaultActionType: 'like' as const, defaultViews: 1200, defaultSubscribers: 0, defaultLikes: 100, defaultComments: 0, description: '' },
                    { id: 'subscribers_30d' as const, label: 'Abonnés Verrou 30j', badge: 'Abonnés 30j', defaultActionType: 'subscribe' as const, defaultViews: 1000, defaultSubscribers: 50, defaultLikes: 50, defaultComments: 0, description: '' },
                    { id: 'full_growth' as const, label: 'Pack Croissance Complète', badge: 'Tout-en-un', defaultActionType: 'watch_and_sub' as const, defaultViews: 1500, defaultSubscribers: 100, defaultLikes: 250, defaultComments: 25, description: '' },
                    { id: 'custom' as const, label: 'Pack Sur-Mesure', badge: 'Libre', defaultActionType: 'watch_and_sub' as const, defaultViews: 1200, defaultSubscribers: 25, defaultLikes: 100, defaultComments: 10, description: '' },
                  ]).map((pack) => {
                    const active = simYtPack === pack.id;
                    return (
                      <button
                        key={`sim-yt-${pack.id}`}
                        type="button"
                        onClick={() => {
                          setSimYtPack(pack.id);
                          setSimYtActionType(pack.defaultActionType);
                          setSimTargetViews(pack.defaultViews);
                          setSimTargetFollowers(pack.defaultSubscribers);
                          setSimTargetLikes(pack.defaultLikes);
                          setSimTargetComments(pack.defaultComments);
                        }}
                        className={`p-2 rounded-xl border text-left transition-all ${
                          active
                            ? 'border-rose-400 bg-rose-500/20 text-white'
                            : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="font-bold text-[11px] truncate">{pack.label}</div>
                        <div className="text-[10px] text-rose-300 font-mono mt-0.5">{pack.badge}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Action Prioritaire + 4 Quantitative Goals */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-300 mb-1">Action prioritaire</label>
                    <select
                      value={simYtActionType}
                      onChange={(e) => setSimYtActionType(e.target.value as typeof simYtActionType)}
                      className="w-full h-9 rounded-lg border border-slate-700 bg-slate-900 px-2 text-[11px] text-white"
                    >
                      <option value="views_30s">Vues ≥ 30s</option>
                      <option value="subscribe">Abonnement 30j</option>
                      <option value="watch_and_sub">Pack complet</option>
                      <option value="like">Likes vidéo</option>
                      <option value="comment">Commentaires</option>
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[10.5px] mb-1">
                      <label className="font-bold text-white">Vues souhaitées</label>
                      <span className="font-mono text-emerald-300">
                        {advSimResult?.goalsBreakdown ? formatMoney(advSimResult.goalsBreakdown.viewsCostMinor, simActiveCurrency) : '—'}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={simBillingModel === 'CPV' || simBillingModel === 'CPM' ? 1000 : 0}
                      step={50}
                      value={simTargetViews}
                      onChange={(e) => setSimTargetViews(Math.max(0, Math.round(Number(e.target.value))))}
                      onBlur={() => {
                        if ((simBillingModel === 'CPV' || simBillingModel === 'CPM') && simTargetViews > 0 && simTargetViews < 1000) {
                          setSimTargetViews(1000);
                        }
                      }}
                      className="w-full h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-mono text-white"
                    />
                    <div className="flex flex-wrap gap-1 mt-1">
                      {(simYtConfig?.defaultViewQuantities || [1000, 1200, 1500, 2500, 5000]).slice(0, 5).map((q) => (
                        <button
                          key={`syv-${q}`}
                          type="button"
                          onClick={() => setSimTargetViews(q)}
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono ${simTargetViews === q ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300'}`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[10.5px] mb-1">
                      <label className="font-bold text-white">Abonnés (30j)</label>
                      <span className="font-mono text-emerald-300">
                        {advSimResult?.goalsBreakdown ? formatMoney(advSimResult.goalsBreakdown.followersCostMinor, simActiveCurrency) : '—'}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step={5}
                      value={simTargetFollowers}
                      onChange={(e) => setSimTargetFollowers(Math.max(0, Math.round(Number(e.target.value))))}
                      className="w-full h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-mono text-white"
                    />
                    <div className="flex flex-wrap gap-1 mt-1">
                      {(simYtConfig?.defaultSubQuantities || [25, 50, 100, 250]).slice(0, 4).map((q) => (
                        <button
                          key={`sys-${q}`}
                          type="button"
                          onClick={() => setSimTargetFollowers(q)}
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono ${simTargetFollowers === q ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300'}`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[10.5px] mb-1">
                      <label className="font-bold text-white">Likes souhaités</label>
                      <span className="font-mono text-emerald-300">
                        {advSimResult?.goalsBreakdown ? formatMoney(advSimResult.goalsBreakdown.likesCostMinor, simActiveCurrency) : '—'}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step={10}
                      value={simTargetLikes}
                      onChange={(e) => setSimTargetLikes(Math.max(0, Math.round(Number(e.target.value))))}
                      className="w-full h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-mono text-white"
                    />
                    <div className="flex flex-wrap gap-1 mt-1">
                      {(simYtConfig?.defaultLikeQuantities || [50, 100, 250, 500]).slice(0, 4).map((q) => (
                        <button
                          key={`syl-${q}`}
                          type="button"
                          onClick={() => setSimTargetLikes(q)}
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono ${simTargetLikes === q ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300'}`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[10.5px] mb-1">
                      <label className="font-bold text-white">Commentaires</label>
                      <span className="font-mono text-emerald-300">
                        {advSimResult?.goalsBreakdown ? formatMoney(advSimResult.goalsBreakdown.commentsCostMinor, simActiveCurrency) : '—'}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step={5}
                      value={simTargetComments}
                      onChange={(e) => setSimTargetComments(Math.max(0, Math.round(Number(e.target.value))))}
                      className="w-full h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-mono text-white"
                    />
                    <div className="flex flex-wrap gap-1 mt-1">
                      {(simYtConfig?.defaultCommentQuantities || [10, 25, 50, 100]).slice(0, 4).map((q) => (
                        <button
                          key={`syc-${q}`}
                          type="button"
                          onClick={() => setSimTargetComments(q)}
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono ${simTargetComments === q ? 'bg-rose-600 text-white' : 'bg-slate-800 text-slate-300'}`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {simChannel === 'tiktok' && (
              <div className="rounded-2xl border border-cyan-500/40 bg-slate-950 text-white p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-extrabold text-cyan-300 block">
                      TikTok Créateurs 9:16 — Objectifs (Vues, Followers, Likes, Commentaires) &amp; Options Réelles
                    </span>
                    <span className="text-[11px] text-slate-300">
                      Calculé sur les barèmes TikTok actifs ({simCountry}) : API Display + TikTok Mark P3 + Lien en bio &amp; QR incrusté.
                    </span>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={simSyncGoalsToBudget}
                      onChange={(e) => setSimSyncGoalsToBudget(e.target.checked)}
                      className="rounded border-emerald-400 text-emerald-500"
                    />
                    <span>Synchroniser le coût des objectifs au budget</span>
                  </label>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  {[
                    { id: 'views_9_16' as const, label: 'Vues 9:16 P3', views: 5000, followers: 0, likes: 150, comments: 0 },
                    { id: 'followers_growth' as const, label: 'Croissance Followers', views: 2500, followers: 200, likes: 250, comments: 20 },
                    { id: 'engagement' as const, label: 'Likes & Commentaires', views: 3000, followers: 50, likes: 500, comments: 50 },
                    { id: 'viral_combo' as const, label: 'Combo Viral TikTok', views: 10000, followers: 250, likes: 1000, comments: 80 },
                    { id: 'custom' as const, label: 'Sur-mesure', views: 1500, followers: 100, likes: 250, comments: 25 },
                  ].map((tp) => (
                    <button
                      key={tp.id}
                      type="button"
                      onClick={() => {
                        setSimTiktokPack(tp.id);
                        setSimTargetViews(tp.views);
                        setSimTargetFollowers(tp.followers);
                        setSimTargetLikes(tp.likes);
                        setSimTargetComments(tp.comments);
                      }}
                      className={`p-2 rounded-xl border text-left transition-all ${
                        simTiktokPack === tp.id
                          ? 'border-cyan-400 bg-cyan-500/15 text-white'
                          : 'border-slate-800 bg-slate-900 text-slate-300 hover:border-slate-700'
                      }`}
                    >
                      <div className="font-bold text-[11px] truncate">{tp.label}</div>
                      <div className="text-[10px] text-cyan-300 font-mono mt-0.5">
                        {tp.views.toLocaleString('fr-FR')} vues · {tp.followers} abos
                      </div>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <div>
                    <div className="flex items-center justify-between text-[10.5px] mb-1">
                      <label className="font-bold text-white">Vues vidéo 9:16</label>
                      <span className="font-mono text-cyan-300">
                        {advSimResult?.goalsBreakdown ? formatMoney(advSimResult.goalsBreakdown.viewsCostMinor, simActiveCurrency) : '—'}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={simBillingModel === 'CPV' || simBillingModel === 'CPM' ? 1000 : 0}
                      step={250}
                      value={simTargetViews}
                      onChange={(e) => setSimTargetViews(Math.max(0, Math.round(Number(e.target.value))))}
                      onBlur={() => {
                        if ((simBillingModel === 'CPV' || simBillingModel === 'CPM') && simTargetViews > 0 && simTargetViews < 1000) {
                          setSimTargetViews(1000);
                        }
                      }}
                      className="w-full h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-mono text-white"
                    />
                    <div className="flex flex-wrap gap-1 mt-1">
                      {[1000, 2500, 5000, 10000].map((q) => (
                        <button
                          key={`tkv-${q}`}
                          type="button"
                          onClick={() => setSimTargetViews(q)}
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono ${simTargetViews === q ? 'bg-cyan-500 text-slate-950 font-bold' : 'bg-slate-800 text-slate-300'}`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[10.5px] mb-1">
                      <label className="font-bold text-white">Followers / Abonnés</label>
                      <span className="font-mono text-cyan-300">
                        {advSimResult?.goalsBreakdown ? formatMoney(advSimResult.goalsBreakdown.followersCostMinor, simActiveCurrency) : '—'}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step={10}
                      value={simTargetFollowers}
                      onChange={(e) => setSimTargetFollowers(Math.max(0, Math.round(Number(e.target.value))))}
                      className="w-full h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-mono text-white"
                    />
                    <div className="flex flex-wrap gap-1 mt-1">
                      {[50, 100, 250, 500].map((q) => (
                        <button
                          key={`tkf-${q}`}
                          type="button"
                          onClick={() => setSimTargetFollowers(q)}
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono ${simTargetFollowers === q ? 'bg-cyan-500 text-slate-950 font-bold' : 'bg-slate-800 text-slate-300'}`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[10.5px] mb-1">
                      <label className="font-bold text-white">Likes vidéo</label>
                      <span className="font-mono text-cyan-300">
                        {advSimResult?.goalsBreakdown ? formatMoney(advSimResult.goalsBreakdown.likesCostMinor, simActiveCurrency) : '—'}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step={25}
                      value={simTargetLikes}
                      onChange={(e) => setSimTargetLikes(Math.max(0, Math.round(Number(e.target.value))))}
                      className="w-full h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-mono text-white"
                    />
                    <div className="flex flex-wrap gap-1 mt-1">
                      {[100, 250, 500, 1000].map((q) => (
                        <button
                          key={`tkl-${q}`}
                          type="button"
                          onClick={() => setSimTargetLikes(q)}
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono ${simTargetLikes === q ? 'bg-cyan-500 text-slate-950 font-bold' : 'bg-slate-800 text-slate-300'}`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <div className="flex items-center justify-between text-[10.5px] mb-1">
                      <label className="font-bold text-white">Commentaires / Partages</label>
                      <span className="font-mono text-cyan-300">
                        {advSimResult?.goalsBreakdown ? formatMoney(advSimResult.goalsBreakdown.commentsCostMinor, simActiveCurrency) : '—'}
                      </span>
                    </div>
                    <input
                      type="number"
                      min={0}
                      step={5}
                      value={simTargetComments}
                      onChange={(e) => setSimTargetComments(Math.max(0, Math.round(Number(e.target.value))))}
                      className="w-full h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-xs font-mono text-white"
                    />
                    <div className="flex flex-wrap gap-1 mt-1">
                      {[15, 40, 80, 150].map((q) => (
                        <button
                          key={`tkc-${q}`}
                          type="button"
                          onClick={() => setSimTargetComments(q)}
                          className={`px-1.5 py-0.5 rounded text-[9.5px] font-mono ${simTargetComments === q ? 'bg-cyan-500 text-slate-950 font-bold' : 'bg-slate-800 text-slate-300'}`}
                        >
                          {q}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-1 border-t border-slate-800 text-[11px]">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-cyan-200">
                    <input
                      type="checkbox"
                      checked={simTiktokBioLink}
                      onChange={(e) => setSimTiktokBioLink(e.target.checked)}
                      className="rounded border-cyan-400 text-cyan-500"
                    />
                    <span>Lien personnel tracké en bio TikTok</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer text-rose-200">
                    <input
                      type="checkbox"
                      checked={simTiktokQrOverlay}
                      onChange={(e) => setSimTiktokQrOverlay(e.target.checked)}
                      className="rounded border-rose-400 text-rose-500"
                    />
                    <span>QR Code incrusté sur la vidéo 9:16</span>
                  </label>
                </div>
              </div>
            )}

            {['instagram', 'facebook', 'telegram', 'whatsapp_channel'].includes(simChannel) && (
              <div className="rounded-2xl border border-slate-200 bg-white p-3.5 space-y-2.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900">
                    Objectifs d’engagement {simChannel === 'instagram' ? 'Instagram' : simChannel === 'facebook' ? 'Facebook' : simChannel === 'telegram' ? 'Canal Telegram' : 'Chaîne WhatsApp'}
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={simSyncGoalsToBudget}
                      onChange={(e) => setSimSyncGoalsToBudget(e.target.checked)}
                      className="rounded border-emerald-400 text-emerald-600"
                    />
                    <span>Synchroniser au budget</span>
                  </label>
                </div>
                <div className={`grid grid-cols-2 ${['instagram', 'facebook'].includes(simChannel) ? 'sm:grid-cols-4' : 'sm:grid-cols-2'} gap-2.5`}>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      {simChannel === 'telegram' || simChannel === 'whatsapp_channel' ? 'Vues / Lectures post' : 'Vues / Portée souhaitées'}
                    </label>
                    <input
                      type="number"
                      min={simBillingModel === 'CPV' || simBillingModel === 'CPM' ? 1000 : 0}
                      step={250}
                      value={simTargetViews}
                      onChange={(e) => setSimTargetViews(Math.max(0, Math.round(Number(e.target.value))))}
                      onBlur={() => {
                        if ((simBillingModel === 'CPV' || simBillingModel === 'CPM') && simTargetViews > 0 && simTargetViews < 1000) {
                          setSimTargetViews(1000);
                        }
                      }}
                      className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                      {simChannel === 'telegram' ? 'Abonnés Canal Telegram' : simChannel === 'whatsapp_channel' ? 'Abonnés Chaîne WA' : 'Followers / Abonnés'}
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={10}
                      value={simTargetFollowers}
                      onChange={(e) => setSimTargetFollowers(Math.max(0, Math.round(Number(e.target.value))))}
                      className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs font-mono"
                    />
                  </div>
                  {['instagram', 'facebook'].includes(simChannel) && (
                    <>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Likes / Réactions</label>
                        <input
                          type="number"
                          min={0}
                          step={20}
                          value={simTargetLikes}
                          onChange={(e) => setSimTargetLikes(Math.max(0, Math.round(Number(e.target.value))))}
                          className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-slate-700 mb-1">Commentaires / Partages</label>
                        <input
                          type="number"
                          min={0}
                          step={5}
                          value={simTargetComments}
                          onChange={(e) => setSimTargetComments(Math.max(0, Math.round(Number(e.target.value))))}
                          className="w-full h-9 rounded-lg border border-slate-300 px-2.5 text-xs font-mono"
                        />
                      </div>
                    </>
                  )}
                </div>
                {advSimResult?.goalsBreakdown && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 text-[11px] text-slate-600 font-mono">
                    <span>
                      Coût estimé objectifs : <strong className="text-emerald-700">{formatMoney(advSimResult.goalsBreakdown.totalGoalsBudgetMinor, simActiveCurrency)}</strong>
                    </span>
                    <span>
                      Base : {formatMoney(advSimResult.goalsBreakdown.pricePer1000ViewsMinor, simActiveCurrency)}/1k vues · {formatMoney(advSimResult.goalsBreakdown.followerOrSubPriceMinor, simActiveCurrency)}/abonné
                    </span>
                  </div>
                )}
              </div>
            )}

            {simChannel === 'whatsapp_status' && (
              <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 text-[11px] text-slate-600 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Statut WhatsApp : Protocole P3 Escrow (delta incrémental des vues 24h), visuel officiel avec watermark invisible &amp; lien tracking WhatsApp.
                </span>
                <span className="font-mono font-semibold text-emerald-700">
                  {simDurationDays > 1 && simAutoRenew24h ? `Renouvellement 24h × ${simDurationDays}j` : `${simDurationDays}j actif`}
                </span>
              </div>
            )}

            {simChannel === 'web_partner' && (
              <div className="rounded-2xl border border-amber-500/40 bg-slate-950 text-white p-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-extrabold text-amber-300 block">
                      Sites Web, App SDK &amp; Smart Links — Geo-Matrix Pro &amp; Brand Safety
                    </span>
                    <span className="text-[11px] text-slate-300">
                      Script universel ultra-léger (&lt; 4 Ko, WordPress/Shopify/React/APK), filtres par catégorie, protection anti-bot / anti-VPN et mesure HD par quartiers.
                    </span>
                  </div>
                  <span className="font-mono text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-500/15 border border-emerald-400/40 text-emerald-200">
                    Certifié &amp; Sécurisé
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10.5px] font-bold text-slate-300 mb-1">
                      Filtre Brand Safety &amp; Catégories Web
                    </label>
                    <select
                      value={simWebBrandSafety}
                      onChange={(e) => setSimWebBrandSafety(e.target.value)}
                      className="w-full h-9 rounded-lg border border-slate-700 bg-slate-900 px-2.5 text-[11px] text-white"
                    >
                      <option value="Standard (Tout Public)">Standard · Tous médias conformes</option>
                      <option value="Strict (Hors +18 / Sensible)">Strict · Hors +18, jeux d’argent &amp; crypto</option>
                      <option value="Adulte (+18 Autorisé)">Adulte · Sites +18 opt-in uniquement</option>
                    </select>
                  </div>

                  <div className="flex flex-col justify-center gap-2 bg-slate-900/90 border border-slate-800 rounded-xl px-3 py-2">
                    <label className="inline-flex items-center gap-2 cursor-pointer text-[11px] text-emerald-200">
                      <input
                        type="checkbox"
                        checked={simWebSmartLinkEnabled}
                        onChange={(e) => setSimWebSmartLinkEnabled(e.target.checked)}
                        className="rounded border-emerald-400 text-emerald-500"
                      />
                      <span>Smart Link, QR Code &amp; Fiche Locale</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer text-[11px] text-sky-200">
                      <input
                        type="checkbox"
                        checked={simWebSdkEnabled}
                        onChange={(e) => setSimWebSdkEnabled(e.target.checked)}
                        className="rounded border-sky-400 text-sky-500"
                      />
                      <span>App Growth SDK &amp; suivi boutique serveur</span>
                    </label>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 3. Multi-Criteria Audience & Geographic Targeting */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  3. Pays ciblé (Y), Profil d’audience &amp; Centres d’intérêts :
                </label>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-900 text-white text-[10px] font-bold">
                  Paiement (Pays X) : {billingCurrency}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                {advSimResult?.appliedCriteriaSummary && (
                  <span className="font-mono text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-md">
                    {advSimResult.appliedCriteriaSummary}
                  </span>
                )}
                {(simCountry !== (pricing.countryCode || 'BJ') ||
                  simTargetCountries.length > 1 ||
                  simCity.trim() !== '' ||
                  simCategory !== 'ALL' ||
                  simLanguage !== 'ALL' ||
                  simAgeBracket !== 'ALL' ||
                  simInterests.length > 0) && (
                  <button
                    type="button"
                    onClick={() => {
                      const resetCc = pricing.countryCode || 'BJ';
                      hasManualSimCountryRef.current = false;
                      setSimCountry(resetCc);
                      setSimTargetCountries([resetCc]);
                      setSimCity('');
                      setSimCategory('ALL');
                      setSimLanguage('ALL');
                      setSimLanguages(['ALL']);
                      setSimAgeBracket('ALL');
                      setSimInterests([]);
                    }}
                    className="text-slate-600 hover:text-slate-900 font-semibold underline underline-offset-2"
                  >
                    Réinitialiser critères
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              <GeoCountryMultiSelector
                label="Pays ciblé(s) (Y) · Continent & Monde"
                selectedCountries={simTargetCountries}
                primaryCountry={simCountry}
                onChangeCountries={handleSimCountriesChange}
                billingCurrency={billingCurrency}
                billingCountryCode={pricing.countryCode || 'BJ'}
                channelType={simChannel}
                countryAvailability={benchmarks?.countryAvailability}
                fxSummaryText={benchmarks?.fxMeta?.summaryText}
                open={simCountryExplorerOpen}
                onOpenChange={setSimCountryExplorerOpen}
              />

              <div className="min-w-0">
                <label className="block text-[11px] font-bold text-slate-700 mb-1 truncate">Ville / Zone</label>
                <input
                  type="text"
                  value={simCity}
                  onChange={(e) => setSimCity(e.target.value)}
                  placeholder="Cotonou, Abidjan..."
                  className="w-full h-10 border border-slate-300 rounded-xl px-2.5 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                />
              </div>

              <div className="min-w-0">
                <label className="block text-[11px] font-bold text-slate-700 mb-1 truncate">Catégorie</label>
                <select
                  value={simCategory}
                  onChange={(e) => setSimCategory(e.target.value)}
                  className="w-full h-10 border border-slate-300 rounded-xl px-2 sm:px-2.5 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 truncate"
                >
                  <option value="ALL">Toutes catégories</option>
                  {CONTENT_CATEGORY_CATALOG.map((cat) => (
                    <option key={cat.value} value={cat.value}>
                      {cat.label}
                    </option>
                  ))}
                </select>
              </div>

              <LanguageMultiSelector
                label="Langue(s) · Véhiculaires & Locales"
                selectedLanguages={simLanguages}
                primaryLanguage={simLanguage}
                onChangeLanguages={handleSimLanguagesChange}
                targetCountries={simTargetCountries}
                languageAvailability={benchmarks?.languageAvailability}
                open={simLanguageExplorerOpen}
                onOpenChange={setSimLanguageExplorerOpen}
              />

              <div className="min-w-0">
                <label className="block text-[11px] font-bold text-slate-700 mb-1 truncate">Tranche d’âge</label>
                <select
                  value={simAgeBracket}
                  onChange={(e) => setSimAgeBracket(e.target.value)}
                  className="w-full h-10 border border-slate-300 rounded-xl px-2 sm:px-2.5 bg-white text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600 truncate"
                >
                  <option value="ALL">Tous âges</option>
                  {AGE_BRACKET_CATALOG.map((age) => (
                    <option key={age.value} value={age.value}>
                      {age.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-0 relative" ref={simInterestDropdownRef}>
                <label className="block text-[11px] font-bold text-slate-700 mb-1 truncate">
                  Centres d’intérêts ({simInterests.length}/6)
                </label>
                <button
                  type="button"
                  onClick={() => setSimInterestMenuOpen((prev) => !prev)}
                  aria-expanded={simInterestMenuOpen}
                  aria-haspopup="listbox"
                  className={`w-full h-10 px-2.5 border rounded-xl bg-white flex items-center justify-between gap-1.5 text-left transition-colors ${
                    simInterestMenuOpen
                      ? 'border-emerald-600 ring-2 ring-emerald-600/20'
                      : 'border-slate-300 hover:border-slate-400'
                  }`}
                >
                  <span className="truncate text-xs font-medium text-slate-900">
                    {simInterests.length === 0
                      ? 'Tous intérêts'
                      : simInterests.length === 1
                        ? INTEREST_CATALOG.find((i) => i.value === simInterests[0])?.label || simInterests[0]
                        : `${simInterests.length} sélectionnés`}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-150 ${
                      simInterestMenuOpen ? 'rotate-180 text-emerald-600' : ''
                    }`}
                  />
                </button>

                {simInterestMenuOpen && (
                  <div
                    role="listbox"
                    aria-multiselectable="true"
                    className="absolute right-0 mt-1.5 w-[min(calc(100vw-3rem),20rem)] sm:w-72 z-30 bg-white border border-slate-200 rounded-2xl shadow-xl p-2 space-y-1.5"
                  >
                    <div className="flex items-center justify-between px-2 py-1 border-b border-slate-100">
                      <span className="text-[11px] font-bold text-slate-700">
                        Multi-sélection ({simInterests.length}/6 max)
                      </span>
                      <div className="flex items-center gap-2">
                        {simInterests.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setSimInterests([])}
                            className="text-[11px] font-semibold text-rose-600 hover:text-rose-700"
                          >
                            Effacer
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setSimInterestMenuOpen(false)}
                          className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 px-1.5 py-0.5 rounded bg-emerald-50"
                        >
                          OK
                        </button>
                      </div>
                    </div>

                    <div className="max-h-56 overflow-y-auto space-y-0.5 pr-0.5">
                      {INTEREST_CATALOG.slice(0, 12).map((interest) => {
                        const selected = simInterests.includes(interest.value);
                        const limitReached = !selected && simInterests.length >= 6;
                        return (
                          <button
                            key={interest.value}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            disabled={limitReached}
                            onClick={() => toggleSimInterest(interest.value)}
                            className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-left text-xs transition-colors ${
                              selected
                                ? 'bg-emerald-50 text-emerald-900 font-semibold'
                                : limitReached
                                  ? 'text-slate-400 cursor-not-allowed'
                                  : 'text-slate-700 hover:bg-slate-50 font-medium'
                            }`}
                          >
                            <span className="truncate">{interest.label}</span>
                            <span
                              className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                                selected
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'bg-white border-slate-300'
                              }`}
                            >
                              {selected && <Check className="w-3 h-3" />}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {simInterests.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {simInterests.map((val) => {
                  const label = INTEREST_CATALOG.find((i) => i.value === val)?.label || val;
                  return (
                    <button
                      key={val}
                      type="button"
                      onClick={() => toggleSimInterest(val)}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-semibold hover:bg-emerald-100 transition-colors"
                    >
                      <span>{label}</span>
                      <X className="w-3 h-3" />
                    </button>
                  );
                })}
              </div>
            )}

            {/* Active Language Chips Bar when specific languages are chosen */}
            {!simLanguages.includes('ALL') && simLanguages.length > 0 && (
              <LanguageChipsBar
                selectedLanguages={simLanguages}
                onChangeLanguages={handleSimLanguagesChange}
                onOpenSelector={() => setSimLanguageExplorerOpen(true)}
              />
            )}

            {/* Multi-country diffusion selector (Payez chez vous [Pays X], diffusez partout [Pays Y]) */}
            <GeoMultiCountryBar
              selectedCountries={simTargetCountries}
              primaryCountry={simCountry}
              onChangeCountries={handleSimCountriesChange}
              onOpenExplorer={() => setSimCountryExplorerOpen(true)}
              billingCurrency={billingCurrency}
              billingCountryCode={pricing.countryCode || 'BJ'}
              variant="compact"
            />
          </div>

          {/* Real Admin Benchmark & Pioneer 100 Reality Strip */}
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 sm:p-4 text-xs space-y-1.5 text-slate-700">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 font-semibold">
                <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  Barème marché ciblé ({simBillingModel} / {simChannel} · {simTargetCountries.join('+')}) :
                </span>
                <span className="font-mono font-bold text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded-md">
                  {advSimResult?.fxConversion?.converted
                    ? `${formatSmartMoney(advSimResult.fxConversion.targetRecommendedRateInBillingMinor, billingCurrency)} conseillé`
                    : advSimResult?.matchedPricingRule
                    ? `${formatSmartMoney(advSimResult.matchedPricingRule.recommended_rate_minor, advSimResult.matchedPricingRule.currency)} conseillé`
                    : `${formatSmartMoney(Math.round(advUnitPrice * simMinorFactor), simActiveCurrency)} recommandé`}
                </span>
                {advSimResult?.matchedPricingRule && (
                  <span className="text-slate-500 text-[11px]">
                    ({advSimResult.fxConversion?.converted
                      ? `Marché ${simCountry} : ${formatSmartMoney(advSimResult.matchedPricingRule.recommended_rate_minor, advSimResult.matchedPricingRule.currency)} · ${advSimResult.fxConversion.summaryText}`
                      : `Fourchette : ${formatSmartMoney(advSimResult.matchedPricingRule.min_rate_minor, advSimResult.matchedPricingRule.currency)} – ${formatSmartMoney(advSimResult.matchedPricingRule.max_rate_minor, advSimResult.matchedPricingRule.currency)}`})
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 font-mono">
                <span>🎯 Matching méritocratique ({advSimResult?.realPublisherStats?.activePublishersCount ?? 0} éditeurs actifs)</span>
                <span>
                  🚀 Pioneer 100 : {benchmarks?.withdrawalPolicySummary?.pioneerSlotsRemaining ?? 100}/
                  {benchmarks?.withdrawalPolicySummary?.promoLimitCount ?? 100} places dès {formatSmartMoney(benchmarks?.withdrawalPolicySummary?.promoMinMinor ?? activeSimPolicy.promoMinPayoutMinor, billingCurrency)}
                </span>
              </div>
            </div>
            <p className="text-[10px] text-slate-500">
              Facturation ancrée à votre zone ({pricing.countryCode || 'local'} · {billingCurrency}) même si vous ciblez l’international. WhatsAds lutte activement contre les VPN et proxys pour protéger la tarification locale.
            </p>
          </div>

          {/* SIMULATOR TAB CONTENT */}
          {simTab === 'advertiser' ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
              {/* Inputs Column */}
              <div className="lg:col-span-5 space-y-4">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Budget alloué ({simActiveCurrency})
                    </label>
                    <input
                      type="number"
                      min={
                        simBillingModel === 'CPV'
                          ? Number(((advUnitPrice * 1000)).toFixed(simMinorFactor === 100 ? 2 : 0))
                          : simBillingModel === 'CPM'
                          ? advUnitPrice
                          : simMinorFactor === 100
                          ? 5
                          : 500
                      }
                      step={simMinorFactor === 100 ? 10 : 1000}
                      value={
                        simHasSocialGoalsChannel && simSyncGoalsToBudget && advSimResult?.effectiveBudgetMinor
                          ? Number((advSimResult.effectiveBudgetMinor / simMinorFactor).toFixed(simMinorFactor === 100 ? 2 : 0))
                          : advBudget
                      }
                      onChange={(e) => {
                        setSimSyncGoalsToBudget(false);
                        setAdvBudget(Math.max(0, Number(e.target.value)));
                      }}
                      onBlur={() => {
                        if (simBillingModel === 'CPV' || simBillingModel === 'CPM') {
                          const minMajor =
                            simBillingModel === 'CPV'
                              ? Math.ceil(advUnitPrice * 1000 * simMinorFactor) / simMinorFactor
                              : advUnitPrice;
                          if (advBudget < minMajor) {
                            setAdvBudget(minMajor);
                          }
                        }
                      }}
                      className="w-full text-xs sm:text-sm font-mono border border-slate-300 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                    {(simBillingModel === 'CPV' || simBillingModel === 'CPM') && (
                      <div className="text-[10px] text-slate-500 mt-1 space-y-0.5">
                        <div>
                          Plancher campagne (min. 1 000 vues) :{' '}
                          <span className="font-mono font-semibold text-slate-700">
                            {formatSmartMoney(
                              advSimResult?.minBudgetFor1000ViewsMinor ??
                                Math.ceil((simBillingModel === 'CPV' ? advUnitPrice * 1000 : advUnitPrice) * simMinorFactor),
                              simActiveCurrency
                            )}
                          </span>
                        </div>
                        {advSimResult?.minimumViewsClamped && (
                          <div className="text-amber-700 font-semibold">
                            Simulation relevée au minimum officiel de 1 000 vues.
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 truncate">
                      {simBillingModel === 'CPV'
                        ? `Coût / Vue (CPV ≥ ${simMinCpvFormatted})`
                        : simBillingModel === 'CPM'
                        ? 'Coût / 1 000 Vues (CPM)'
                        : simBillingModel === 'CPL'
                        ? 'Coût / Prospect (CPL)'
                        : simBillingModel === 'CPA'
                        ? 'Coût / Vente ou Abonné (CPA)'
                        : simBillingModel === 'FORFAIT'
                        ? 'Prix / Publication'
                        : simBillingModel === 'HYBRIDE'
                        ? 'Base Clic Hybride'
                        : simBillingModel === 'CPD'
                        ? 'Coût / Jour (CPD)'
                        : 'Coût / Clic (CPC)'}
                    </label>
                    <input
                      type="number"
                      min={simMinorFactor === 100 ? 0.01 : 0.5}
                      step={simMinorFactor === 100 ? (simBillingModel === 'CPV' ? 0.01 : 0.05) : (simBillingModel === 'CPV' ? 0.5 : 1)}
                      value={advUnitPrice}
                      onChange={(e) => setAdvUnitPrice(Math.max(simMinorFactor === 100 ? 0.01 : 0.5, Number(e.target.value)))}
                      className="w-full text-xs sm:text-sm font-mono border border-slate-300 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                  </div>
                </div>

                {/* Optional Profitability / ROAS Calculator Toggle */}
                <div className="rounded-2xl border border-slate-200 bg-slate-50/70 overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setShowProfitabilityCalc((prev) => !prev)}
                    aria-expanded={showProfitabilityCalc}
                    className="w-full px-3.5 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-100/70 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-slate-800 flex flex-wrap items-center gap-1.5">
                        <span>Calculer mon potentiel de ventes &amp; rentabilité (Optionnel)</span>
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800 text-[10px] font-semibold">
                          0 % pris sur vos ventes
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        {showProfitabilityCalc
                          ? 'Calculette personnelle uniquement : WhatsAds facture uniquement votre budget pub.'
                          : 'Utile si vous vendez un produit ou service et voulez estimer votre rentabilité.'}
                      </p>
                    </div>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-500 shrink-0 transition-transform duration-150 ${
                        showProfitabilityCalc ? 'rotate-180 text-emerald-600' : ''
                      }`}
                    />
                  </button>

                  {showProfitabilityCalc && (
                    <div className="px-3.5 pb-3.5 pt-2 border-t border-slate-200 space-y-2.5 bg-white">
                      <div className="grid grid-cols-3 gap-2 sm:gap-3">
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 mb-1 truncate" title="Prix auquel vous vendez votre propre article">
                            Prix de votre article ({simActiveCurrency})
                          </label>
                          <input
                            type="number"
                            min={simMinorFactor === 100 ? 1 : 100}
                            step={simMinorFactor === 100 ? 5 : 500}
                            value={advSalePrice}
                            onChange={(e) => setAdvSalePrice(Math.max(0, Number(e.target.value)))}
                            className="w-full text-xs sm:text-sm font-mono border border-slate-300 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 mb-1 truncate" title="Votre bénéfice brut sur chaque article vendu">
                            Gain / vente (%)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={95}
                            value={advMargin}
                            onChange={(e) => setAdvMargin(Math.max(1, Math.min(95, Number(e.target.value))))}
                            className="w-full text-xs sm:text-sm font-mono border border-slate-300 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-bold text-slate-700 mb-1 truncate" title="Part des visiteurs qui achètent">
                            Conversion (%)
                          </label>
                          <input
                            type="number"
                            min={0.5}
                            step={0.5}
                            max={50}
                            value={advConvRate}
                            onChange={(e) => setAdvConvRate(Math.max(0.1, Number(e.target.value)))}
                            className="w-full text-xs sm:text-sm font-mono border border-slate-300 rounded-xl px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                          />
                        </div>
                      </div>
                      <p className="text-[10px] text-slate-500">
                        Vous conservez <strong>100 % de votre chiffre d’affaires</strong> : ces données restent strictement dans votre simulation.
                      </p>
                    </div>
                  )}
                </div>

                <div className="p-3 rounded-2xl bg-emerald-50/80 border border-emerald-200 text-[11px] text-emerald-900 space-y-1">
                  <div className="font-bold flex items-center gap-1.5">
                    <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                    <span>{advSimResult?.flashSpeedLabel || 'Reçu de Séquestre #ESC & Matching Méritocratique'}</span>
                  </div>
                  <p className="text-emerald-800 leading-relaxed">
                    {advSimResult?.appliedOptionsSummary
                      ? `Options actives : ${advSimResult.appliedOptionsSummary}. Budget bloqué sous séquestre #ESC avant diffusion.`
                      : 'Votre budget est bloqué sous certificat vérifiable #ESC avant diffusion.'}
                  </p>
                </div>
              </div>

              {/* Output Columns */}
              <div className="lg:col-span-7 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                    <div className="text-xs text-slate-500 font-medium">
                      {simBillingModel === 'CPD'
                        ? 'Jours de diffusion'
                        : simBillingModel === 'CPV' || simBillingModel === 'CPM' || simBillingModel === 'FORFAIT' || simHasSocialGoalsChannel
                        ? 'Vues estimées'
                        : 'Clics qualifiés'}
                    </div>
                    <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1">
                      {simBillingModel === 'CPD'
                        ? `${advSimResult?.estimatedDays ?? 0} j`
                        : simBillingModel === 'CPV' || simBillingModel === 'CPM' || simBillingModel === 'FORFAIT' || simHasSocialGoalsChannel
                        ? (advSimResult?.estimatedViews?.toLocaleString(locale) ?? '—')
                        : (advSimResult?.estimatedClicks?.toLocaleString(locale) ?? '—')}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-0.5">
                      {simChannel === 'youtube'
                        ? 'Vidéo YT ≥ 30s (vérifiée)'
                        : simChannel === 'tiktok'
                        ? 'Vues 9:16 (API + preuves vérifiées)'
                        : simChannel === 'web_partner'
                        ? 'Ultra-léger < 4 Ko · Trafic vérifié'
                        : simBillingModel === 'CPD'
                        ? `~${advSimResult?.estimatedViews?.toLocaleString(locale) ?? 0} vues est.`
                        : 'Preuves vérifiées'}
                    </div>
                  </div>

                  {showProfitabilityCalc ? (
                    <>
                      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                        <div className="text-xs text-slate-500 font-medium">Ventes prévues</div>
                        <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                          {advSimResult?.estimatedConversions.toLocaleString(locale) ?? '—'}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          soit ~{advSimResult ? formatSmartMoney(advSimResult.costPerConversionMinor, simActiveCurrency) : '—'} / client
                        </div>
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                        <div className="text-xs text-slate-500 font-medium">Rentabilité prévue</div>
                        <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1">
                          {advSimResult ? `${advSimResult.roas}x` : '—'}
                        </div>
                        <div className={`text-[10px] font-medium mt-0.5 ${(advSimResult?.roiPercent ?? 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                          ROI : {advSimResult && advSimResult.roiPercent > 0 ? '+' : ''}
                          {advSimResult?.roiPercent ?? 0}%
                        </div>
                        <div className="text-[10px] text-slate-400 mt-1 leading-tight">
                          Estimation indicative selon vos paramètres
                        </div>
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                        <div className="text-xs text-slate-500 font-medium">Seuil rentabilité</div>
                        <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                          {advSimResult?.breakEvenConversions ?? '—'}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">ventes pour amortir la pub</div>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                        <div className="text-xs text-slate-500 font-medium">Clics &amp; Trafic est.</div>
                        <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                          ~{advSimResult?.estimatedClicks?.toLocaleString(locale) ?? '—'}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          CTR canal ~{advSimResult?.assumedCtrPercent ?? 3.5}%
                        </div>
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                        <div className="text-xs text-slate-500 font-medium">Coût / Clic effectif</div>
                        <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1">
                          {advSimResult && advSimResult.estimatedClicks > 0
                            ? formatSmartMoney(
                                Math.round((advSimResult.effectiveBudgetMinor ?? Math.round(advBudget * simMinorFactor)) / advSimResult.estimatedClicks),
                                simActiveCurrency
                              )
                            : '—'}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">
                          {simBillingModel} · clôture auto 100 %
                        </div>
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4">
                        <div className="text-xs text-slate-500 font-medium">Prospects / Leads est.</div>
                        <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                          ~{advSimResult?.estimatedLeads?.toLocaleString(locale) ?? '—'}
                        </div>
                        <div className="text-[10px] text-slate-400 mt-0.5">contacts qualifiés estimés</div>
                      </div>
                    </>
                  )}
                </div>

                {/* Channel Quantitative Goals Projection Strip */}
                {simHasSocialGoalsChannel && advSimResult && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3 text-xs">
                    <div>
                      <div className="text-[10px] text-slate-600 font-semibold">Vues projetées</div>
                      <div className="font-mono tabular-nums font-extrabold text-slate-900">
                        {(advSimResult.estimatedViews ?? 0).toLocaleString(locale)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-600 font-semibold">
                        {simChannel === 'youtube' ? 'Abonnés (30j)' : simChannel === 'telegram' ? 'Abonnés canal' : 'Followers / Abonnés'}
                      </div>
                      <div className="font-mono tabular-nums font-extrabold text-emerald-800">
                        {(advSimResult.estimatedFollowers ?? 0).toLocaleString(locale)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-600 font-semibold">Likes / Réactions</div>
                      <div className="font-mono tabular-nums font-extrabold text-slate-900">
                        {(advSimResult.estimatedLikes ?? 0).toLocaleString(locale)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-600 font-semibold">Commentaires</div>
                      <div className="font-mono tabular-nums font-extrabold text-slate-900">
                        {(advSimResult.estimatedComments ?? 0).toLocaleString(locale)}
                      </div>
                    </div>
                  </div>
                )}

                {/* Secondary Summary Strip */}
                {showProfitabilityCalc ? (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-slate-900 text-white rounded-2xl p-4 text-xs font-mono">
                      <div>
                        <div className="text-[10px] text-slate-400 uppercase">Chiffre d’affaires</div>
                        <div className="text-sm font-bold text-white mt-0.5">
                          {advSimResult ? formatMoney(advSimResult.revenueMinor, simActiveCurrency) : '—'}
                        </div>
                        <div className="text-[10px] text-slate-400 font-sans">100 % pour vous</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400 uppercase">Bénéfice net (après coût)</div>
                        <div className={`text-sm font-bold mt-0.5 ${(advSimResult?.netProfitMinor ?? 0) >= 0 ? 'text-emerald-400' : 'text-amber-300'}`}>
                          {advSimResult ? formatMoney(advSimResult.netProfitMinor, simActiveCurrency) : '—'}
                        </div>
                        <div className="text-[10px] text-slate-400 font-sans">Marge − budget pub</div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400 uppercase">Clics &amp; Trafic</div>
                        <div className="text-sm font-bold text-white mt-0.5">
                          ~{advSimResult?.estimatedClicks.toLocaleString(locale) ?? 0} clics
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] text-slate-400 uppercase">Réseau actif (instantané)</div>
                        <div className="text-sm font-bold text-white mt-0.5">
                          {(advSimResult?.realPublisherStats?.totalNetworkReach ?? 0).toLocaleString(locale)} pers.
                        </div>
                        {(advSimResult?.realPublisherStats?.totalNetworkReach ?? 0) > 0 &&
                          (advSimResult?.estimatedViews ?? 0) > (advSimResult?.realPublisherStats?.totalNetworkReach ?? 0) && (
                            <div className="text-[10px] text-emerald-300 font-sans">Multi-vagues &amp; Vague 2</div>
                          )}
                      </div>
                    </div>
                    {advSimResult &&
                      advSimResult.breakEvenConversions !== null &&
                      advSimResult.netProfitMinor <=
                        (advSimResult.effectiveBudgetMinor ?? Math.round(advBudget * simMinorFactor)) * 0.15 && (
                      <p className="text-[11px] text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2">
                        💡 À ce budget test, vous amortissez votre publicité dès <strong>{advSimResult.breakEvenConversions} vente(s)</strong> (pour{' '}
                        <strong>{formatMoney(advSimResult.revenueMinor, simActiveCurrency)}</strong> de ventes encaissées), puis vos clients fidélisés augmentent votre gain réel.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-slate-900 text-white rounded-2xl p-4 text-xs font-mono">
                    <div>
                      <div className="text-[10px] text-slate-400 uppercase">Budget protégé</div>
                      <div className="text-sm font-bold text-emerald-400 mt-0.5">100 % #ESC</div>
                      <div className="text-[10px] text-slate-400 font-sans">Clôture auto à 100 %</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 uppercase">Commission ventes</div>
                      <div className="text-sm font-bold text-white mt-0.5">0 %</div>
                      <div className="text-[10px] text-slate-400 font-sans">Vous gardez 100 % du CA</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 uppercase">Politique diffusion</div>
                      <div className="text-sm font-bold text-white mt-0.5">Anti-Monopole</div>
                      <div className="text-[10px] text-slate-400 font-sans">Répartition multi-éditeurs</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-400 uppercase">Réseau actif (instantané)</div>
                      <div className="text-sm font-bold text-white mt-0.5">
                        {(advSimResult?.realPublisherStats?.totalNetworkReach ?? 0).toLocaleString(locale)} pers.
                      </div>
                      {(advSimResult?.realPublisherStats?.totalNetworkReach ?? 0) > 0 &&
                        (advSimResult?.estimatedViews ?? 0) > (advSimResult?.realPublisherStats?.totalNetworkReach ?? 0) && (
                          <div className="text-[10px] text-emerald-300 font-sans">Multi-vagues &amp; Vague 2</div>
                        )}
                    </div>
                  </div>
                )}

                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <p className="text-[11px] text-slate-500 leading-relaxed max-w-xl">
                    ℹ️{' '}
                    {advSimResult?.disclaimer ||
                      'Estimation indicative selon vos paramètres (barèmes actifs, CTR moyen du canal et taux de conversion saisi). Les résultats réels dépendent de votre offre et de votre créatif.'}
                    {advSimResult?.assumedCtrPercent ? ` (CTR moyen modélisé : ${advSimResult.assumedCtrPercent} %)` : ''}
                  </p>
                  <button
                    type="button"
                    onClick={() => (onLaunchCampaign ? onLaunchCampaign() : onOpenAuth('register', 'advertiser'))}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0 self-end sm:self-auto"
                  >
                    Lancer cette campagne ({simChannel})
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8">
              {/* Publisher Inputs */}
              <div className="lg:col-span-5 space-y-4">
                <div className="grid grid-cols-3 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 truncate">
                      Audience / Vues
                    </label>
                    <input
                      type="number"
                      min={100}
                      step={100}
                      value={pubAudience}
                      onChange={(e) => setPubAudience(Math.max(50, Number(e.target.value)))}
                      className="w-full text-xs sm:text-sm font-mono border border-slate-300 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 truncate">
                      Missions / mois
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={pubCampaigns}
                      onChange={(e) => setPubCampaigns(Math.max(1, Math.min(60, Number(e.target.value))))}
                      className="w-full text-xs sm:text-sm font-mono border border-slate-300 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1 truncate">
                      Tarif / unité ({simActiveCurrency})
                    </label>
                    <input
                      type="number"
                      min={simMinorFactor === 100 ? 0.01 : 0.5}
                      step={simMinorFactor === 100 ? (simBillingModel === 'CPV' ? 0.01 : 0.05) : (simBillingModel === 'CPV' ? 0.5 : 1)}
                      value={pubRate}
                      onChange={(e) => setPubRate(Math.max(simMinorFactor === 100 ? 0.01 : 0.5, Number(e.target.value)))}
                      className="w-full text-xs sm:text-sm font-mono border border-slate-300 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 focus:border-emerald-600"
                    />
                  </div>
                </div>

                <div className="p-3 rounded-2xl bg-emerald-50/70 border border-emerald-200 text-xs text-slate-700 space-y-1.5">
                  <div className="font-bold text-slate-900">
                    Rythme estimé : ~{pubSimResult?.estimatedUnitsPerCampaign} {pubSimResult?.unitLabel} par mission ·{' '}
                    <span className="text-emerald-700">
                      ~{formatSmartMoney(pubSimResult?.netPerUnitMinor ?? activeSimPolicy.minPublisherNetCpvMinor, simActiveCurrency)} net / unité
                    </span>
                  </div>
                  {pubSimResult?.appliedOptionsSummary && (
                    <div className="text-[11px] font-mono text-emerald-800 bg-white/80 border border-emerald-200 rounded-lg px-2.5 py-1">
                      Options simulées : {pubSimResult.appliedOptionsSummary}
                    </div>
                  )}
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    Rémunération nette garantie selon le barème {simCountry}. Pioneer 100 : 1er retrait dès {formatSmartMoney(benchmarks?.withdrawalPolicySummary?.promoMinMinor ?? activeSimPolicy.promoMinPayoutMinor, simActiveCurrency)} (puis {formatSmartMoney(benchmarks?.withdrawalPolicySummary?.standardMinMinor ?? activeSimPolicy.standardMinPayoutMinor, simActiveCurrency)}), Fast-Track ou 3 vagues/jour sur votre opérateur Mobile Money.
                  </p>
                </div>
              </div>

              {/* Publisher Output KPI Cards */}
              <div className="lg:col-span-7 space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 items-stretch">
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col justify-between">
                    <div className="text-xs text-slate-500 font-medium">Gains bruts</div>
                    <div className="text-lg font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                      {pubSimResult ? formatMoney(pubSimResult.grossMinor, simActiveCurrency) : '—'}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1">budget annonceur</div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col justify-between">
                    <div className="text-xs text-slate-500 font-medium">Frais réseau &amp; gestion</div>
                    <div className="text-lg font-extrabold font-mono tabular-nums text-slate-600 mt-1">
                      {pubSimResult ? formatMoney(Math.max(0, pubSimResult.grossMinor - pubSimResult.netMinor), simActiveCurrency) : '—'}
                    </div>
                    <div className="text-[10px] text-slate-400 mt-1">
                      frais réseau &amp; transfert inclus
                    </div>
                  </div>

                  <div className="bg-emerald-50/80 border border-emerald-200 rounded-2xl p-4 flex flex-col justify-between">
                    <div className="text-xs text-emerald-800 font-bold">
                      Gains nets garantis
                    </div>
                    <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 mt-1">
                      {pubSimResult ? formatMoney(pubSimResult.netMinor, simActiveCurrency) : '—'}
                    </div>
                    <div className="text-[10px] text-emerald-700 font-semibold mt-1">
                      {pubSimResult?.webPublisherSharePct
                        ? 'Revenus nets calculés selon le palier éditeur actif'
                        : pubSimResult?.goalsNetBonusMinor && pubSimResult.goalsNetBonusMinor > 0
                        ? `Dont ~${formatMoney(pubSimResult.goalsNetBonusMinor, simActiveCurrency)} sur objectifs`
                        : simBillingModel === 'CPV'
                        ? `Soit ~${formatSmartMoney(pubSimResult?.netPerUnitMinor ?? activeSimPolicy.minPublisherNetCpvMinor, simActiveCurrency)}/vue`
                        : 'Mobile Money / Virement'}
                    </div>
                  </div>

                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 flex flex-col justify-between">
                    <div className="text-xs text-slate-500 font-medium">Garantie SLA retrait</div>
                    <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 mt-1">
                      {benchmarks?.withdrawalPolicySummary?.slaHours ?? 24}h max
                    </div>
                    <div className="text-[10px] text-emerald-700 font-semibold mt-1">
                      0 % frais si retard interne
                    </div>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register', 'publisher')}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors whitespace-nowrap shrink-0"
                  >
                    Créer mon compte créateur ({simChannel})
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Innovative Live Trust & Transparency Proof Center */}
      <section id="confiance" className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="bg-slate-950 text-white rounded-3xl p-5 sm:p-8 lg:p-10 space-y-6 border border-slate-800 shadow-xl">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-800 pb-5">
            <div className="max-w-2xl space-y-2 border-l-4 border-emerald-400 pl-3.5 sm:pl-4">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                <Sparkles className="w-3.5 h-3.5" />
                Preuves d’Architecture &amp; Transparence Temps Réel
              </div>
              <h2 className="font-display text-xl sm:text-2xl lg:text-3xl font-extrabold tracking-tight bg-gradient-to-r from-white via-emerald-100 to-emerald-400 bg-clip-text text-transparent">
                Pourquoi Annonceurs, Créateurs et Agences nous font confiance
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
                Pas de promesses vagues : inspectez en direct les mécanismes techniques qui protègent votre budget, vos gains et vos données personnelles.
              </p>
            </div>

            {/* Live Database Ledger Seal */}
            <div className="bg-slate-900 border border-emerald-500/40 rounded-2xl px-4 py-3 flex items-center gap-3 shrink-0">
              <div className="w-9 h-9 rounded-xl bg-emerald-500/20 text-emerald-400 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="text-xs">
                <div className="font-bold text-emerald-300 flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  {trustMetrics.ledgerBalanced ? 'Grand Livre Équilibré (DEBIT = CREDIT)' : 'Audit Comptable Actif'}
                </div>
                <div className="text-[11px] text-slate-400 font-mono">
                  {trustMetrics.ledgerTransactionsCount} écritures vérifiées · {trustMetrics.fraudBlockedCount} clics bots bloqués
                </div>
              </div>
            </div>
          </div>

          {/* Interactive 3-Pillar Selector + Inspector */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
            <div className="lg:col-span-5 space-y-2.5">
              {[
                {
                  id: 'ledger' as const,
                  icon: Lock,
                  badge: 'Séquestre #ESC & SLA 24h',
                  title: `Reçu #ESC vérifié · Pioneer 100 dès ${pricing.formatted.promoMinPayout}`,
                  desc: 'Fonds consignés avant publication et retraits sous 24h max (Fast-Track + 3 vagues) pour campagnes terminées et validées. 0 % frais si le retard est de la faute directe de WhatsAds (hors audit fraude).',
                },
                {
                  id: 'antifraud' as const,
                  icon: ShieldAlert,
                  badge: 'Matching Méritocratique & Anti-Fraude',
                  title: '0 Enchères RTB · Preuves P1–P4',
                  desc: `Matching par pertinence géo/intérêts et Trust Score (dès ${pricing.formatted.minCpv}/vue) et zéro frais sur trafic invalide.`,
                },
                {
                  id: 'geomatrix' as const,
                  icon: MapPin,
                  badge: 'Geo-Matrix Pro & Traçabilité Spectateurs',
                  title: 'Carte Temps Réel Quartiers & Service Juridique',
                  desc: 'Loupe HD OpenStreetMap, polygones de chaleur par quartier, isochrones 5–30 min, Passeport d’Audience certifié et archive forensique SHA-256 de chaque événement.',
                },
                {
                  id: 'privacy' as const,
                  icon: EyeOff,
                  badge: 'Confidentialité WhatsApp',
                  title: 'Zéro Export de Votre Répertoire',
                  desc: 'Le calibrage analyse uniquement des statistiques par préfixe pays. Aucun numéro privé ni message ne quitte votre téléphone.',
                },
                {
                  id: 'security' as const,
                  icon: ShieldCheck,
                  badge: '195+ Pays · Sécurité Maximale',
                  title: 'Comptes Vérifiés & Retraits Protégés',
                  desc: 'Comptes authentiques certifiés et validation sécurisée de chaque retrait pour protéger vos fonds en toute sérénité.',
                },
              ].map((pillar) => {
                const Icon = pillar.icon;
                const active = activeTrustPillar === pillar.id;
                return (
                  <button
                    key={pillar.id}
                    type="button"
                    onClick={() => setActiveTrustPillar(pillar.id)}
                    className={`w-full text-left p-4 rounded-2xl border transition-all flex items-start gap-3 ${
                      active
                        ? 'bg-emerald-500/15 border-emerald-400 shadow-lg'
                        : 'bg-slate-900/70 border-slate-800 hover:border-slate-700'
                    }`}
                  >
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                        active ? 'bg-emerald-500 text-slate-950' : 'bg-slate-800 text-emerald-400'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                    </div>
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                        {pillar.badge}
                      </div>
                      <div className="text-sm font-bold text-white">{pillar.title}</div>
                      <p className="text-xs text-slate-300 leading-relaxed">{pillar.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Interactive Live Proof Panel */}
            <div className="lg:col-span-7 bg-slate-900 border border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5">
              {activeTrustPillar === 'ledger' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
                    <span className="text-xs font-bold text-emerald-300 flex items-center gap-2">
                      <Scale className="w-4 h-4" />
                      Reçu de Séquestre #ESC &amp; Paiement Garanti SLA 24h
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-bold">
                      {trustMetrics.ledgerBalanced ? 'CONFORME · #ESC ACTIF' : 'ACTIF'}
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                    <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                      <div className="text-[10px] font-mono text-emerald-400">ÉTAPE 01 · REÇU #ESC-…</div>
                      <div className="font-bold text-white">Budget bloqué avant post</div>
                      <p className="text-slate-400 leading-relaxed">
                        Chaque campagne génère un Reçu de Séquestre vérifiable : l’éditeur voit que les fonds sont déjà consignés pour lui avant de publier.
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                      <div className="text-[10px] font-mono text-emerald-400">ÉTAPE 02 · PARTAGE CLAIR</div>
                      <div className="font-bold text-white">Rémunération Nette</div>
                      <p className="text-slate-400 leading-relaxed">
                        Rémunération garantie dès {pricing.formatted.minPublisherNetCpv}/vue net en CPV/CPM, et gains compétitifs en CPC, CPL, CPA, Forfait et CPD, crédités sur preuves valides.
                      </p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1">
                      <div className="text-[10px] font-mono text-emerald-400">ÉTAPE 03 · SLA 24H MAX</div>
                      <div className="font-bold text-white">Fast-Track &amp; 3 vagues</div>
                      <p className="text-slate-400 leading-relaxed">
                        Pioneer 100 dès {pricing.formatted.promoMinPayout} puis {pricing.formatted.standardMinPayout}, virement 24h ouvrées max pour campagnes terminées et validées : 0 % frais si le retard est la faute directe de WhatsAds (délai prolongé en cas d'audit pour suspicion de fraude ou enquête de conformité).
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {activeTrustPillar === 'antifraud' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
                    <span className="text-xs font-bold text-emerald-300 flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4" />
                      Matching Méritocratique &amp; Zéro Frais sur Fraude
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-bold">
                      {trustMetrics.fraudBlockedCount} REJETS TRACÉS
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-4 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-2">
                      <div className="font-bold text-emerald-300">Nos engagements de protection</div>
                      <ul className="space-y-1.5 text-slate-300">
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          Matching méritocratique par pertinence &amp; Trust Score (aucune enchère RTB opaque)
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          Preuves modifiées, captures recyclées, clics VPN/Proxy/WebRTC, bots et retouches IA écartés silencieusement à 0 {pricing.currencySymbol} (WhatsApp, TikTok &amp; YouTube)
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          Tarification multi-pays certifiée : vous payez le tarif d’un pays uniquement sur son audience réelle ; les vues hors cible sont un bonus gratuit (0 {pricing.currencySymbol})
                        </li>
                        <li className="flex items-center gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          Bouclier YouTube 30j &amp; dossiers forensiques SHA-256 pour le suivi juridique de chaque incident
                        </li>
                      </ul>
                    </div>
                    <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <div className="font-bold text-white">Transparence &amp; Contrôle · YouTube Proof-of-Watch</div>
                      <p className="text-slate-400 leading-relaxed">
                        Un trafic non valide (VPN, datacenter, bot ou hors-cible) coûte <strong className="text-emerald-300">0 {pricing.currencySymbol}</strong> à l’annonceur. Les vues WhatsApp Statut (dès {pricing.formatted.minCpv}/vue) et les vues YouTube (≥ 30s sur la vidéo YouTube, distinctes du Statut) sont contrôlées par <strong className="text-emerald-300">preuves vérifiées</strong> avec analyse réseau et anti-retouche.
                      </p>
                      <div className="font-mono text-[11px] text-emerald-400 pt-1">
                        Canaux éditeurs actifs surveillés : {trustMetrics.activeChannelsCount}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTrustPillar === 'geomatrix' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                    <span className="text-xs font-bold text-emerald-300 flex items-center gap-2">
                      <MapPin className="w-4 h-4" />
                      WhatsAds Geo-Matrix Pro · Carte Temps Réel &amp; Audit Spectateurs
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-bold">
                      4 MODES MÉTIER · K-ANONYMAT · SHA-256
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-4 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-2">
                      <div className="font-bold text-emerald-300">Précision Quartier &amp; 4 Modes Adaptatifs</div>
                      <ul className="space-y-1.5 text-slate-300">
                        <li className="flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                          <span><strong>Loupe HD OpenStreetMap :</strong> zoomez sur chaque ville et avenue avec contours polygonaux de chaleur des quartiers.</span>
                        </li>
                        <li className="flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                          <span><strong>Boutiques &amp; Restaurants :</strong> anneaux d’isochrones (5, 15, 30 min) et carrefours d’influence autour du point de vente.</span>
                        </li>
                        <li className="flex items-start gap-2">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                          <span><strong>Passeport d’Audience Vivant :</strong> badges quartiers certifiés par sonde consentie <code>/c/...</code> sans exposer de données personnelles (K-anonymat).</span>
                        </li>
                      </ul>
                    </div>
                    <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <div className="font-bold text-white">Preuve Juridique de Chaque Spectateur</div>
                      <p className="text-slate-400 leading-relaxed">
                        Contrairement aux régies opaques, chaque événement spectateur (clic <code>/t/...</code>, scan QR, sonde <code>/c/...</code> ou tentative bloquée) est enregistré avec sa ville, son quartier, son appareil, son FAI et une empreinte <strong className="text-emerald-300">SHA-256</strong> pour le Service Juridique.
                      </p>
                      <div className="font-mono text-[11px] text-emerald-400 pt-1">
                        Trafic VPN/Proxy/Replay = 0 {pricing.currencySymbol} facturé &amp; dossier traçable
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {activeTrustPillar === 'privacy' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                    <span className="text-xs font-bold text-emerald-300 flex items-center gap-2">
                      <EyeOff className="w-4 h-4" />
                      Inspecteur « Zéro Fuite de Contacts WhatsApp »
                    </span>
                    <div className="inline-flex p-0.5 rounded-lg bg-slate-800 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setContactAuditMode('anonymized')}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                          contactAuditMode === 'anonymized' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300'
                        }`}
                      >
                        Statistique calibrée
                      </button>
                      <button
                        type="button"
                        onClick={() => setContactAuditMode('protected')}
                        className={`px-2.5 py-1 rounded-md font-semibold transition-colors ${
                          contactAuditMode === 'protected' ? 'bg-emerald-500 text-slate-950' : 'text-slate-300'
                        }`}
                      >
                        Données jamais lues
                      </button>
                    </div>
                  </div>

                  {contactAuditMode === 'anonymized' ? (
                    <div className="p-4 rounded-xl bg-slate-950 border border-emerald-500/30 text-xs space-y-2">
                      <div className="font-bold text-emerald-300">Ce que l’annonceur voit pour le ciblage :</div>
                      <div className="font-mono text-slate-200 bg-slate-900 rounded-lg p-3 border border-slate-800">
                        {`{ "pays": "BJ 68% · CI 21% · FR 11%", "audience_verifiee": true, "contacts_individuels": "INACCESSIBLE" }`}
                      </div>
                      <p className="text-slate-400">
                        Seuls les poids géographiques agrégés par indicatif et les clics de calibrage réels servent au ciblage.
                      </p>
                    </div>
                  ) : (
                    <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-2">
                      <div className="font-bold text-white">Ce qui reste strictement sur votre appareil :</div>
                      <ul className="space-y-1.5 text-slate-300">
                        <li className="flex items-center gap-2">
                          <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          Aucun numéro de téléphone individuel n’est enregistré ni vendu
                        </li>
                        <li className="flex items-center gap-2">
                          <Lock className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          Aucun nom de contact ni aucune conversation WhatsApp n’est accessible
                        </li>
                      </ul>
                    </div>
                  )}
                </div>
              )}

              {activeTrustPillar === 'security' && (
                <div className="space-y-4">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-3">
                    <span className="text-xs font-bold text-emerald-300 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4" />
                      Sécurité Avancée · 195+ Pays · Retraits Protégés
                    </span>
                    <span className="px-2 py-0.5 rounded-md bg-emerald-500/20 text-emerald-300 font-mono text-[10px] font-bold">
                      100 % SÉCURISÉ
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-4 rounded-xl bg-slate-950 border border-emerald-500/30 space-y-2">
                      <div className="font-bold text-emerald-300">Retraits Protégés &amp; Immédiats</div>
                      <p className="text-slate-300 leading-relaxed">
                        Chaque demande de retrait fait l'objet d'une validation sécurisée pour garantir que seuls les titulaires légitimes peuvent débloquer et transférer leurs gains.
                      </p>
                    </div>
                    <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
                      <div className="font-bold text-white">Comptes Authentiques &amp; Audience Réelle</div>
                      <p className="text-slate-400 leading-relaxed">
                        Notre système filtre les faux profils et les comptes frauduleux dans plus de <strong className="text-emerald-300">195 pays</strong> pour garantir aux annonceurs comme aux créateurs une communauté fiable et humaine.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Direct Human Presence Bar inside Trust Box */}
              <div className="pt-4 border-t border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <MapPin className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    <strong className="text-white">{siteConfig.contactAddress}</strong>
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono">
                    <Phone className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    {siteConfig.contactPhonePrimary}
                    {siteConfig.contactPhoneSecondary ? ` / ${siteConfig.contactPhoneSecondary}` : ''}
                  </span>
                  <span className="inline-flex items-center gap-1.5 font-mono">
                    <Mail className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    {siteConfig.contactEmail}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {onOpenContact && (
                    <button
                      type="button"
                      onClick={() => onOpenContact()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold transition-colors"
                    >
                      <Headphones className="w-3.5 h-3.5" />
                      Contacter le support
                    </button>
                  )}
                  {onOpenLegal && (
                    <button
                      type="button"
                      onClick={() => onOpenLegal('privacy', 'all')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-700 hover:border-slate-500 text-slate-200 font-semibold transition-colors"
                    >
                      Chartes V1
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Public Marketplace Preview */}
      <section id="marketplace" className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div className="border-l-4 border-emerald-600 pl-3.5">
            <h2 className="font-display text-xl sm:text-2xl font-extrabold tracking-tight bg-gradient-to-r from-slate-950 via-emerald-950 to-emerald-700 bg-clip-text text-transparent">
              {t.marketplace.title}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">{t.marketplace.subtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => onOpenAuth('register', 'publisher')}
            className="min-h-[40px] text-xs font-semibold text-emerald-700 hover:text-emerald-800 whitespace-nowrap"
          >
            {t.marketplace.cta}
          </button>
        </div>

        {publishers.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-900">{t.marketplace.emptyTitle}</p>
            <p className="text-xs text-slate-500 max-w-md mx-auto">{t.marketplace.emptyBody}</p>
            <button
              type="button"
              onClick={() => onOpenAuth('register', 'publisher')}
              className="px-4 min-h-[44px] bg-slate-900 text-white text-xs font-semibold rounded-lg hover:bg-slate-800 transition-colors"
            >
              {t.marketplace.emptyCta}
            </button>
          </div>
        ) : (
          (() => {
            const mpCountries = Array.from(new Set(publishers.map((p) => p.countryCode).filter(Boolean))).sort();
            const mpChannels = Array.from(
              new Set(publishers.flatMap((p) => p.channels.map((c) => c.channel_type)).filter(Boolean))
            ).sort();
            const filteredPubs = publishers.filter((p) => {
              if (mpCountry !== 'ALL' && p.countryCode !== mpCountry) return false;
              if (mpTier !== 'ALL' && p.publisherTier !== mpTier) return false;
              if (mpChannel !== 'ALL' && !p.channels.some((c) => c.channel_type === mpChannel)) return false;
              return matchesSmartQuery(
                mpQuery,
                p.publicName,
                p.bio,
                p.city,
                p.district,
                p.countryCode,
                p.publisherTierLabel,
                ...p.categories,
                ...p.interests,
                ...p.languages,
                ...p.channels.map((c) => `${c.channel_type} ${c.handle_or_name}`)
              );
            });
            const hasMpFilter = Boolean(mpQuery.trim()) || mpCountry !== 'ALL' || mpTier !== 'ALL' || mpChannel !== 'ALL';

            return (
              <div className="space-y-4">
                <SmartFilterBar
                  query={mpQuery}
                  onQueryChange={setMpQuery}
                  placeholder="Filtrer les éditeurs par nom, ville, catégorie, intérêt, canal..."
                  facets={[
                    {
                      id: 'tier',
                      label: 'Statut',
                      value: mpTier,
                      onChange: setMpTier,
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
                      value: mpCountry,
                      onChange: setMpCountry,
                      options: [{ value: 'ALL', label: 'Tous pays' }, ...mpCountries.map((c) => ({ value: c, label: c }))],
                    },
                    ...(mpChannels.length > 0
                      ? [
                          {
                            id: 'channel',
                            label: 'Canal',
                            value: mpChannel,
                            onChange: setMpChannel,
                            options: [
                              { value: 'ALL', label: 'Tous canaux' },
                              ...mpChannels.map((c) => ({ value: c, label: formatChannelTypeLabel(c) })),
                            ],
                          },
                        ]
                      : []),
                  ]}
                  totalCount={publishers.length}
                  filteredCount={filteredPubs.length}
                  unitLabel="éditeur(s)"
                  onReset={
                    hasMpFilter
                      ? () => {
                          setMpQuery('');
                          setMpCountry('ALL');
                          setMpTier('ALL');
                          setMpChannel('ALL');
                        }
                      : undefined
                  }
                />

                {filteredPubs.length === 0 ? (
                  <div className="bg-white border border-slate-200 rounded-2xl p-6 text-center text-xs text-slate-500">
                    Aucun éditeur ne correspond à ces critères pour le moment.
                  </div>
                ) : (
                  <PublisherCarousel
                    publishers={filteredPubs.slice(0, 18)}
                    locale={locale}
                    onSelect={setSelectedPublisher}
                    onJoinCreator={() => onOpenAuth('register', 'publisher')}
                  />
                )}
              </div>
            );
          })()
        )}
      </section>

      {/* Social Networks Receiving Ads on Status */}
      <SocialNetworksShowcase
        rules={benchmarks?.rules}
        defaultCurrency={pricing.currency}
      />

      {/* Smart Dynamic Compact FAQ (Option 1) */}
      <SmartFaqSection faqs={faqItems} onOpenContact={onOpenContact} />

      {/* Dedicated Mobile & Web Apps (Zero technical terms or file extensions) */}
      <section id="applications" className="max-w-7xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
        <div className="bg-slate-900 text-white rounded-2xl p-5 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-center">
          <div className="lg:col-span-7 space-y-3">
            <h2 className="border-l-4 border-emerald-400 pl-3.5 font-display text-xl sm:text-2xl font-extrabold tracking-tight bg-gradient-to-r from-white via-emerald-100 to-emerald-300 bg-clip-text text-transparent">
              {t.apps.title}
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">{t.apps.subtitle}</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 text-xs text-slate-200">
              {[
                {
                  url: appLinks.apk_url,
                  title: t.apps.androidDirectTitle,
                  desc: t.apps.androidDirectDesc,
                  icon: Download,
                },
                {
                  url: appLinks.playstore_url,
                  title: t.apps.googlePlayTitle,
                  desc: t.apps.googlePlayDesc,
                  icon: Smartphone,
                },
                {
                  url: appLinks.appstore_url,
                  title: t.apps.appStoreTitle,
                  desc: t.apps.appStoreDesc,
                  icon: Globe,
                },
              ].map((appItem) => {
                const Icon = appItem.icon;
                const isReady = Boolean(appItem.url && appItem.url !== '#');
                return isReady ? (
                  <a
                    key={appItem.title}
                    href={appItem.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block border border-slate-700 hover:border-emerald-500 rounded-xl p-3.5 space-y-1.5 bg-slate-800/40 transition-all group"
                  >
                    <div className="flex items-center justify-between gap-1.5 font-semibold group-hover:text-emerald-400">
                      <span className="flex items-center gap-1.5">
                        <Icon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>{appItem.title}</span>
                      </span>
                      <span className="text-[10px] font-bold text-emerald-400">Disponible</span>
                    </div>
                    <p className="text-slate-400 leading-relaxed">{appItem.desc}</p>
                  </a>
                ) : (
                  <button
                    key={appItem.title}
                    type="button"
                    onClick={() => onOpenAuth('register')}
                    className="block w-full text-left border border-slate-700 hover:border-emerald-500 rounded-xl p-3.5 space-y-1.5 bg-slate-800/40 transition-all group cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-1.5 font-semibold text-slate-100 group-hover:text-emerald-400">
                      <span className="flex items-center gap-1.5">
                        <Icon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span>{appItem.title}</span>
                      </span>
                      <span className="text-[10px] font-bold text-emerald-400">Version Web prête</span>
                    </div>
                    <p className="text-slate-400 leading-relaxed">{appItem.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col gap-3.5 bg-slate-800/80 border border-slate-700 rounded-2xl p-5 sm:p-6">
            <div className="flex items-center gap-2 text-xs text-emerald-400 font-semibold">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>{t.apps.trustTitle}</span>
            </div>
            <ul className="space-y-2.5 text-xs text-slate-200">
              {t.apps.trustPoints.map((point) => (
                <li key={point} className="flex items-start gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="flex-1 min-h-[46px] px-4 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-xl transition-colors"
              >
                {t.apps.accessWeb}
              </button>
              <PWAInstallButton className="min-h-[46px] px-4 bg-slate-700 hover:bg-slate-600 text-white text-xs font-semibold rounded-xl inline-flex items-center justify-center gap-2 border border-slate-600 transition-colors whitespace-nowrap" />
            </div>
          </div>
        </div>
      </section>

      <footer className="border-t border-slate-200 bg-white py-5 sm:py-7 lg:py-8 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4 lg:gap-8 text-xs text-slate-500">
          <div className="w-full lg:w-auto lg:max-w-md xl:max-w-xl space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <BrandLogo size="sm" labelClassName="text-sm" />
              <span className="text-slate-300 font-normal">·</span>
              <span className="text-xs font-medium text-emerald-700">{t.footer.groupCredit}</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{t.footer.summary}</p>
          </div>
          <div className="w-full lg:w-auto flex flex-col sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-end xl:flex-row xl:items-center gap-2 sm:gap-4 lg:gap-2 xl:gap-4 border-t border-slate-100 pt-3 lg:border-t-0 lg:pt-0 shrink-0">
            <div className="w-full sm:w-auto flex flex-wrap items-center justify-center text-center gap-x-3.5 gap-y-1 sm:gap-x-4">
              {onOpenAbout && (
                <button
                  type="button"
                  onClick={onOpenAbout}
                  className="py-1 font-semibold text-slate-700 hover:text-emerald-700 underline underline-offset-4 transition-colors whitespace-nowrap"
                >
                  {t.footer.about}
                </button>
              )}
              <a
                href="#faq"
                className="py-1 font-semibold text-slate-700 hover:text-emerald-700 underline underline-offset-4 transition-colors whitespace-nowrap"
              >
                FAQ
              </a>
              {onOpenContact && (
                <button
                  type="button"
                  onClick={() => onOpenContact()}
                  title={siteConfig.contactAddress}
                  className="py-1 font-semibold text-emerald-700 hover:text-emerald-800 underline underline-offset-4 transition-colors whitespace-nowrap"
                >
                  Contact
                </button>
              )}
              <button
                type="button"
                onClick={() => onOpenLegal?.('privacy')}
                className="py-1 font-medium text-slate-600 hover:text-emerald-700 underline underline-offset-4 transition-colors whitespace-nowrap"
              >
                {t.footer.privacyPolicy}
              </button>
              <button
                type="button"
                onClick={() => onOpenLegal?.('terms', 'all')}
                className="py-1 font-medium text-slate-600 hover:text-emerald-700 underline underline-offset-4 transition-colors whitespace-nowrap"
              >
                {t.footer.termsOfUse}
              </button>
            </div>
            <div className="w-full sm:w-auto flex items-center justify-center sm:justify-end gap-4 border-t border-slate-100 pt-2 sm:border-t-0 sm:pt-0 xl:border-l xl:border-slate-200 xl:pl-4 shrink-0">
              <button
                type="button"
                onClick={() => onOpenAuth('register', 'advertiser')}
                className="py-1 hover:text-slate-900 transition-colors whitespace-nowrap"
              >
                {t.footer.register}
              </button>
              <button
                type="button"
                onClick={() => onOpenAuth('login')}
                className="py-1 font-semibold text-slate-800 hover:text-slate-900 transition-colors whitespace-nowrap"
              >
                {t.footer.login}
              </button>
            </div>
          </div>
        </div>
        <div className="max-w-7xl mx-auto mt-5 pt-4 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="truncate">
            {siteConfig.copyrightText
              ? interpolateLegalTokens(siteConfig.copyrightText, footerTokens)
              : `Copyright ${footerTokens.year} ${siteConfig.siteName} / ${footerTokens.companyLegalName}.`}
          </span>
          <span className="shrink-0 font-medium text-slate-600 dark:text-slate-300">
            Développé par <strong className="font-bold text-emerald-700 dark:text-emerald-400">{footerTokens.developerCreditName}</strong>.
          </span>
        </div>
      </footer>

      <PublisherDetailModal
        publisher={selectedPublisher}
        onClose={() => setSelectedPublisher(null)}
        ctaLabel="Créer un compte annonceur pour diffuser"
        onAction={() => {
          setSelectedPublisher(null);
          onOpenAuth('register', 'advertiser');
        }}
      />

      {(() => {
        const activeAdv = STUDIO_COMPARISON_ADVANTAGES.find(
          (item) => item.id === selectedStudioAdvantageId
        );
        if (!activeAdv) return null;
        return (
          <div
            className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-labelledby="studio-adv-modal-title"
            onClick={() => setSelectedStudioAdvantageId(null)}
          >
            <div
              className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-5 sm:p-6 shadow-xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-lg bg-emerald-50 text-emerald-800 text-[11px] font-bold">
                    <Sparkles className="w-3.5 h-3.5 text-emerald-600" />
                    <span>WhatsAds Studio Créa</span>
                  </div>
                  <h4 id="studio-adv-modal-title" className="text-base sm:text-lg font-extrabold text-slate-900">
                    {activeAdv.title}
                  </h4>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedStudioAdvantageId(null)}
                  aria-label="Fermer l’explication"
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                {activeAdv.summary}
              </p>

              <ul className="space-y-2 rounded-xl bg-slate-50 border border-slate-200/80 p-3.5 text-xs text-slate-700">
                {activeAdv.points.map((pt) => (
                  <li key={pt} className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{pt}</span>
                  </li>
                ))}
              </ul>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setSelectedStudioAdvantageId(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
                >
                  Fermer
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedStudioAdvantageId(null);
                    onOpenAuth('register', 'advertiser');
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                >
                  <span>Essayer dans mon espace</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      <OfflineIndicator />
    </div>
  );
}
