import { useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Compass,
  Headphones,
  Layers,
  Lock,
  Mail,
  MapPin,
  Phone,
  Scale,
  Search,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import type { AppLanguage } from '../lib/i18n.ts';
import {
  buildLegalTokens,
  interpolateLegalTokens,
  useSiteConfig,
  type AboutPlatformItem,
  type ArchitecturePillarItem,
  type SupportedChannelItem,
} from '../lib/siteConfig.ts';
import { BrandLogo } from './BrandLogo.tsx';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';

interface AboutPageProps {
  language: AppLanguage;
  isAutoLanguage?: boolean;
  onLanguageChange: (lang: AppLanguage, autoMode?: boolean) => void;
  onBack: () => void;
  onOpenAuth: (mode: 'login' | 'register', role?: 'advertiser' | 'publisher' | 'agency') => void;
  onOpenLegal?: (doc: 'privacy' | 'terms', roleSection?: 'all' | 'publisher' | 'advertiser' | 'agency') => void;
  onOpenContact?: (prefillQuestion?: string) => void;
}

const FALLBACK_PLATFORMS: AboutPlatformItem[] = [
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
    id: 'reach',
    index: '02',
    name: 'Genuis Reach',
    shortLabel: 'Audience & Social',
    role: 'Acquisition, Audience & Orchestration Sociale',
    audience: 'Marques, créateurs & relais d’opinion',
    synergyStep: 'Amplification sociale & distribution multi-pays',
    highlight: false,
    description:
      'Pôle dédié à l’amplification d’audience, à la structuration des relais de diffusion et à la mise en relation stratégique entre annonceurs, créateurs et communautés actives.',
    capabilities: [
      'Structuration des réseaux de diffusion et d’influence multi-pays',
      'Matching d’audience par géographie, langue et centres d’intérêts',
      'Pilotage de la portée organique et sociale des marques',
    ],
  },
  {
    id: 'geniis',
    index: '03',
    name: 'Geniis',
    shortLabel: 'Intelligence & Solutions',
    role: 'Solutions Digitales, Automatisation & Croissance Intelligente',
    audience: 'Entreprises, commerces, créateurs & marques en expansion',
    synergyStep: 'Automatisation, expérience client & produits intelligents',
    highlight: false,
    description:
      'Nouvel actif stratégique du groupe {companyLegalName}, Geniis conçoit des solutions logicielles intelligentes, des outils d’automatisation opérationnelle et des expériences numériques connectées à l’écosystème {companyLegalName}.',
    capabilities: [
      'Outils digitaux et automatisation intelligente au service des entreprises et créateurs',
      'Synergie native avec Genuis SEO, Genuis Reach et {siteName} pour convertir l’audience en croissance mesurable',
      'Architecture moderne pensée pour les marchés africains et internationaux',
    ],
  },
  {
    id: 'whatsads',
    index: '04',
    name: '{siteName}',
    shortLabel: 'Régie & Séquestre V1',
    role: 'Régie Publicitaire Multi-Canaux & Séquestre #ESC ({siteName} V1)',
    audience: 'Commerçants, agences & éditeurs vérifiés',
    synergyStep: 'Monétisation vérifiée P1–P4 & paiement sous séquestre',
    highlight: true,
    description:
      'La plateforme publicitaire opérée et détenue par {companyLegalName} (aux côtés de Genuis SEO, Genuis Reach et Geniis) pour connecter directement commerçants, marques et agences aux éditeurs vérifiés sur WhatsApp, TikTok, YouTube, Telegram, Instagram, Facebook et Sites Web.',
    capabilities: [
      '{channelsCount} canaux de diffusion (dont YouTube Power-Boost) et {billingModelsCount} modèles de facturation (CPV, CPC, CPM, CPL, CPA, Forfait, Hybride, CPD)',
      'Séquestre #ESC bloqué avant publication et Grand Livre comptable à double entrée',
      'Studio Créa intégré (Moteur Interne Zéro-Perte & IA) : retouche et détourage local ou IA FLUX, 7 couleurs, 6 décors, catalogues QR, 646+ musiques libres de droits et vidéo 2.5D / Wan 2.1',
      'Validation des preuves P1–P4 anti-fraude, verrou YouTube 30 jours et zéro export des contacts WhatsApp',
    ],
  },
];

const FALLBACK_PILLARS: ArchitecturePillarItem[] = [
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

const FALLBACK_CHANNELS: SupportedChannelItem[] = [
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
    name: 'Sites Web Partenaires & Kit QR Boutique',
    models: 'CPC · CPM · CPL · CPA · CPD',
    detail: 'Bannières éditoriales web et affichage QR en point de vente physique pour relier trafic local et ventes.',
  },
];

function getPlatformIcon(id: string) {
  if (id === 'reach') return Compass;
  if (id === 'seo') return Search;
  if (id === 'geniis') return Sparkles;
  return TrendingUp;
}

function getPillarIcon(indexStr: string) {
  if (indexStr.startsWith('01')) return Lock;
  if (indexStr.startsWith('02')) return Scale;
  if (indexStr.startsWith('03')) return ShieldCheck;
  return Layers;
}

export function AboutPage({
  language,
  isAutoLanguage = false,
  onLanguageChange,
  onBack,
  onOpenAuth,
  onOpenLegal,
  onOpenContact,
}: AboutPageProps) {
  const { config, pricing, trust, legalContent } = useSiteConfig();
  const platforms = (legalContent?.aboutPlatforms && legalContent.aboutPlatforms.length > 0)
    ? legalContent.aboutPlatforms
    : FALLBACK_PLATFORMS;
  const pillars = (legalContent?.architecturePillars && legalContent.architecturePillars.length > 0)
    ? legalContent.architecturePillars
    : FALLBACK_PILLARS;
  const channels = (legalContent?.supportedChannels && legalContent.supportedChannels.length > 0)
    ? legalContent.supportedChannels
    : FALLBACK_CHANNELS;

  const [activePlatformId, setActivePlatformId] = useState<string>('whatsads');
  const activePlatform = platforms.find((p) => p.id === activePlatformId) || platforms[platforms.length - 1] || platforms[0];
  const ActivePlatformIcon = getPlatformIcon(activePlatform.id);

  const tokens = buildLegalTokens(config, pricing, trust, legalContent);
  const t = (str: string) => interpolateLegalTokens(str, tokens);
  const pageCopies = legalContent?.pageCopies;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#090d16] text-slate-900 dark:text-slate-100 flex flex-col overflow-x-hidden">
      {/* 3-Zone Top Bar */}
      <header className="sticky top-0 z-30 bg-white/95 dark:bg-[#0e1525]/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-8">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              aria-label="Retour à l'accueil"
              title="Retour à l'accueil"
              className="w-9 h-9 sm:w-auto sm:px-3 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">Accueil</span>
            </button>
            <BrandLogo size="sm" labelClassName="text-sm sm:text-base whitespace-nowrap" />
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
            <a href="#ecosysteme" className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              {tokens.companyLegalName}
            </a>
            <a href="#plateformes" className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Plateformes
            </a>
            <a href="#architecture" className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Architecture V1
            </a>
            <a href="#reseaux" className="hover:text-slate-900 dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0">
              Réseaux &amp; SLA
            </a>
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ThemeSwitcher className="hidden md:inline-flex" />
            <LanguageSwitcher language={language} isAutoMode={isAutoLanguage} onChange={onLanguageChange} compact />
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="px-2.5 sm:px-4 py-2 min-h-[38px] sm:min-h-[40px] text-[11px] sm:text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              <span className="hidden min-[380px]:inline">Ouvrir mon espace</span>
              <span className="min-[380px]:hidden">Mon espace</span>
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-12 sm:space-y-16">
        {/* Hero Section */}
        <section id="ecosysteme" className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch">
          <div className="lg:col-span-7 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                {t(pageCopies?.aboutHeroBadge || 'À propos · {companyLegalName} · {siteName} V1')}
              </div>
              <h1 className="font-display text-3xl sm:text-4xl lg:text-5xl font-bold tracking-tight text-slate-900 dark:text-white leading-[1.12] [text-wrap:balance]">
                {t(pageCopies?.aboutHeroTitle || '{siteName} est la régie publicitaire multi-canaux développée et détenue par {companyLegalName}.')}
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                {t(
                  pageCopies?.aboutHeroLead1 ||
                    '{siteName} est la propriété intégrale de {companyLegalName}, groupe technologique qui conçoit et opère un écosystème complet de croissance digitale.'
                )}{' '}
                ({platforms.map((p) => t(p.name)).join(', ')}).
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                {t(
                  pageCopies?.aboutHeroLead2 ||
                    'Notre mission avec {siteName} V1 est de permettre aux commerces locaux, aux marques et aux agences de diffuser leurs offres dans un cadre transparent, tout en offrant aux créateurs et éditeurs une monétisation juste, traçable et protégée par séquestre comptable.'
                )}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => onOpenAuth('register', 'advertiser')}
                className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 text-white text-xs sm:text-sm font-bold transition-colors whitespace-nowrap"
              >
                <span>Lancer une campagne</span>
                <ArrowRight className="w-4 h-4" />
              </button>
              {onOpenContact && (
                <button
                  type="button"
                  onClick={() => onOpenContact()}
                  className="inline-flex items-center gap-2 px-5 py-2.5 min-h-[44px] rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap"
                >
                  <Headphones className="w-4 h-4 text-emerald-600" />
                  <span>Contacter {tokens.companyLegalName}</span>
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-5 flex flex-col">
            <div className="relative flex-1 aspect-[4/3] lg:aspect-auto lg:min-h-full rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-gradient-to-br from-slate-900 via-emerald-950 to-slate-900">
              <img
                src={config.aboutHeroImageUrl?.trim() || '/src/assets/images/african_corporate_team_1795994884519.jpg'}
                alt={`Siège de ${tokens.companyLegalName} et équipe ${config.siteName}`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-transparent" />
              <div className="absolute bottom-0 inset-x-0 p-4 sm:p-6 text-white space-y-1">
                <div className="text-xs font-mono text-emerald-300">
                  {tokens.companyLegalName} · {config.contactAddress}
                </div>
                <div className="text-base sm:text-lg font-display font-bold leading-snug">
                  {platforms.map((p) => t(p.name)).join(' · ')}
                </div>
                <p className="text-xs text-slate-200 leading-relaxed">
                  Un même socle d’ingénierie pour relier acquisition sociale, visibilité organique sur les moteurs de
                  recherche et campagnes multi-réseaux vérifiées.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Corporate Identity Summary Strip (2x2 on mobile, 4-col on desktop) */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5 border-y border-slate-200 dark:border-slate-800 py-5 sm:py-6">
          <div className="space-y-1">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">Société mère</div>
            <div className="text-sm sm:text-base font-display font-bold text-slate-900 dark:text-white truncate">{tokens.companyLegalName}</div>
            <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300">Propriétaire de {config.siteName}</div>
          </div>
          <div className="space-y-1">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">Actifs du groupe</div>
            <div className="text-sm sm:text-base font-display font-bold text-slate-900 dark:text-white">{platforms.length} Plateformes</div>
            <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 truncate">
              {platforms.map((p) => t(p.name)).join(' · ')}
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">Couverture mondiale</div>
            <div className="text-sm sm:text-base font-display font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              {tokens.countriesCount}+ Pays · {channels.length} Réseaux
            </div>
            <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 truncate">
              {channels.map((c) => t(c.name)).slice(0, 5).join(', ')}
            </div>
          </div>
          <div className="space-y-1">
            <div className="text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400">Production active</div>
            <div className="text-sm sm:text-base font-display font-bold font-mono text-emerald-700 dark:text-emerald-400">
              {config.siteName} V1
            </div>
            <div className="text-[11px] sm:text-xs text-slate-600 dark:text-slate-300">Séquestre #ESC · SLA {tokens.withdrawalSla}</div>
          </div>
        </section>

        {/* Section 1: Ecosystem Hub */}
        <section id="plateformes" className="space-y-5 sm:space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="max-w-3xl space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Propriété &amp; Architecture Groupe
              </div>
              <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                {tokens.companyLegalName} : un groupe, {platforms.length} actifs complémentaires
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {tokens.companyLegalName} détient et orchestre {platforms.length} plateformes spécialisées qui unissent acquisition sociale,
                visibilité organique sur les moteurs de recherche et diffusion publicitaire vérifiée.
              </p>
            </div>
            <div className="text-xs font-mono text-slate-500 dark:text-slate-400 shrink-0">
              Sélectionnez un actif du groupe
            </div>
          </div>

          {/* Interactive Horizontal Asset Selector Strip */}
          <div
            role="tablist"
            aria-label={`Actifs du groupe ${tokens.companyLegalName}`}
            className={`grid ${platforms.length >= 4 ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-3'} gap-1.5 sm:gap-3 p-1.5 bg-slate-200/70 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl`}
          >
            {platforms.map((platform) => {
              const Icon = getPlatformIcon(platform.id);
              const isSelected = platform.id === activePlatform.id;
              return (
                <button
                  key={platform.id}
                  type="button"
                  role="tab"
                  aria-selected={isSelected}
                  onClick={() => setActivePlatformId(platform.id)}
                  className={`flex flex-col sm:flex-row items-start sm:items-center justify-between gap-1 sm:gap-2 px-2.5 sm:px-4 py-2.5 sm:py-3 rounded-xl text-left transition-all ${
                    isSelected
                      ? 'bg-slate-950 dark:bg-emerald-600 text-white shadow-sm'
                      : 'bg-white/80 dark:bg-[#101726] text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800'
                  }`}
                >
                  <div className="min-w-0 w-full">
                    <div className="flex items-center justify-between gap-1">
                      <span
                        className={`text-[10px] font-mono font-bold ${
                          isSelected ? 'text-emerald-300 dark:text-emerald-100' : 'text-slate-400 dark:text-slate-500'
                        }`}
                      >
                        {platform.index}
                      </span>
                      <Icon
                        className={`w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0 ${
                          isSelected ? 'text-emerald-400 dark:text-white' : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      />
                    </div>
                    <div className="font-display text-xs sm:text-sm font-bold truncate mt-0.5">{t(platform.name)}</div>
                    <div
                      className={`hidden sm:block text-[11px] truncate ${
                        isSelected ? 'text-slate-300 dark:text-emerald-50' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {t(platform.shortLabel)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Interactive Architecture Hub + Active Asset Deep-Dive */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left: Visual Group Constellation Hub */}
            <div className="lg:col-span-5 bg-slate-950 text-white border border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-mono uppercase tracking-wider text-emerald-400">
                    Holding Technologique
                  </div>
                  <div className="font-display text-xl font-bold text-white mt-0.5">{tokens.companyLegalName}</div>
                </div>
                <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <Building2 className="w-5 h-5" />
                </div>
              </div>

              {/* Clean Architectural Tree / Constellation SVG+HTML */}
              <div className="relative py-2 space-y-3">
                <div className="text-[11px] text-slate-400 leading-relaxed">
                  Chaîne de valeur intégrée : chaque actif intervient à une étape précise de la croissance digitale.
                </div>
                <div className={`grid ${platforms.length >= 4 ? 'grid-cols-2' : 'grid-cols-3'} gap-2`}>
                  {platforms.map((p, idx) => {
                    const PIcon = getPlatformIcon(p.id);
                    const active = p.id === activePlatform.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => setActivePlatformId(p.id)}
                        className={`rounded-xl p-2.5 sm:p-3 border text-left transition-all ${
                          active
                            ? 'bg-emerald-500/15 border-emerald-400 text-white'
                            : 'bg-slate-900/90 border-slate-800 text-slate-300 hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1 mb-1.5">
                          <span className="text-[10px] font-mono text-emerald-400">Étape {idx + 1}</span>
                          <PIcon className={`w-3.5 h-3.5 ${active ? 'text-emerald-300' : 'text-slate-400'}`} />
                        </div>
                        <div className="font-display text-xs font-bold truncate">{t(p.name)}</div>
                        <div className="text-[10px] text-slate-400 truncate mt-0.5">{t(p.shortLabel)}</div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-800 flex items-center justify-between gap-3 text-[11px] text-slate-300">
                <span className="truncate">Synergie : {t(activePlatform.synergyStep)}</span>
                <span className="font-mono text-emerald-400 shrink-0">100 % {tokens.companyLegalName}</span>
              </div>
            </div>

            {/* Right: Selected Asset Specification Panel */}
            <article className="lg:col-span-7 bg-white dark:bg-[#101726] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-7 flex flex-col justify-between gap-5">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                      {activePlatform.index} · Actif détenu par {tokens.companyLegalName}
                    </div>
                    <h3 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
                      {t(activePlatform.name)}
                    </h3>
                    <p className="text-xs sm:text-sm font-medium text-slate-500 dark:text-slate-400">
                      {t(activePlatform.role)}
                    </p>
                  </div>
                  <div className="w-11 h-11 rounded-2xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 flex items-center justify-center shrink-0">
                    <ActivePlatformIcon className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                  </div>
                </div>

                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {t(activePlatform.description)}
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Public cible principal</div>
                    <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{t(activePlatform.audience)}</div>
                  </div>
                  <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200/80 dark:border-slate-800 px-3.5 py-2.5">
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">Contribution écosystème</div>
                    <div className="font-semibold text-slate-900 dark:text-white mt-0.5">{t(activePlatform.synergyStep)}</div>
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
                <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                  {activePlatform.capabilities.map((cap) => (
                    <li key={cap} className="flex items-start gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" />
                      <span>{t(cap)}</span>
                    </li>
                  ))}
                </ul>

                {activePlatform.id === 'whatsads' && (
                  <div className="pt-1 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onOpenAuth('register', 'advertiser')}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:bg-slate-800 dark:hover:bg-emerald-500 text-white text-xs font-semibold transition-colors"
                    >
                      <span>Ouvrir {config.siteName} V1</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                    {onOpenContact && (
                      <button
                        type="button"
                        onClick={() => onOpenContact(`Demande de renseignements sur les synergies ${tokens.companyLegalName}`)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold transition-colors"
                      >
                        <span>Parler à l’équipe</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </article>
          </div>
        </section>

        {/* Section 2: WhatsAds V1 Financial & Anti-Fraud Governance */}
        <section id="architecture" className="space-y-6">
          <div className="max-w-3xl space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Mécanismes Fondamentaux
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              Séquestre, Grand Livre et équité pour chaque acteur
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {config.siteName} V1 remplace les promesses verbales et les enchères opaques par une infrastructure financière et
              technique vérifiable par l’annonceur, l’éditeur et l’agence.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {pillars.map((pillar) => {
              const Icon = getPillarIcon(pillar.index);
              return (
                <div
                  key={pillar.title}
                  className="bg-white dark:bg-[#101726] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-mono text-slate-500 dark:text-slate-400">
                    <span>{pillar.index} Garantie Opérationnelle</span>
                    <Icon className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  </div>
                  <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">{t(pillar.title)}</h3>
                  <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{t(pillar.text)}</p>
                </div>
              );
            })}
          </div>
        </section>

        {/* Section 3: Multi-Network Coverage + Clear SLA Attribution */}
        <section id="reseaux" className="space-y-6">
          <div className="max-w-3xl space-y-2">
            <div className="text-xs font-semibold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
              Diffusion Multi-Réseaux &amp; Règlements
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
              Une régie conçue pour tous les canaux et un SLA équitable
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              Au-delà des Statuts WhatsApp, {config.siteName} V1 orchestre les campagnes sur l’ensemble des canaux sociaux et web
              utilisés par les audiences locales et internationales.
            </p>
          </div>

          <div className="bg-white dark:bg-[#101726] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
            <div className="divide-y divide-slate-200 dark:divide-slate-800">
              {channels.map((channel) => (
                <div
                  key={channel.name}
                  className="p-5 sm:px-6 grid grid-cols-1 md:grid-cols-12 gap-2 md:gap-6 items-start"
                >
                  <div className="md:col-span-4 space-y-0.5">
                    <div className="font-display text-sm font-bold text-slate-900 dark:text-white">{t(channel.name)}</div>
                    <div className="text-xs font-mono text-emerald-700 dark:text-emerald-400">{t(channel.models)}</div>
                  </div>
                  <p className="md:col-span-8 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                    {t(channel.detail)}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* Fair SLA Responsibility Box */}
          <div className="bg-white dark:bg-[#101726] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-3">
            <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
              {t(
                pageCopies?.aboutSlaTitle ||
                  'Politique claire de traitement des retraits (SLA {withdrawalSla}) & Conditions de déblocage'
              )}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {t(
                pageCopies?.aboutSlaBody ||
                  'Les paiements s’effectuent uniquement pour les campagnes intégralement terminées et validées. {siteName} vise le versement de chaque retrait sous {withdrawalSla} ouvrées via Fast-Track ou 3 vagues quotidiennes. Ce délai peut excéder {withdrawalSla} si des suspicions de fraude ou des constats d’activité illégale déclenchent un contrôle approfondi. La gratuité ({withdrawalFeeGracePct} frais de retrait) s’applique exclusivement si le dépassement des {withdrawalSla} est la faute directe du traitement interne {siteName} — et jamais en cas de panne opérateur Mobile Money/bancaire, coordonnées erronées ou audit anti-fraude.'
              )}
            </p>
          </div>
        </section>

        {/* Section 4: Corporate Contact & Genuis Box CTA */}
        <section className="bg-slate-950 text-white rounded-2xl p-6 sm:p-8 border border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
              {tokens.companyLegalName} · Présence Humaine
            </div>
            <h2 className="font-display text-xl sm:text-2xl font-bold leading-snug">
              Besoin d’échanger avec l’équipe {tokens.companyLegalName} ou de lancer une campagne ?
            </h2>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-300 pt-1">
              <span className="inline-flex items-center gap-1.5">
                <Building2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>Propriétaire : {tokens.companyLegalName}</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{config.contactAddress}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono">
                <Phone className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{config.contactPhonePrimary}</span>
              </span>
              <span className="inline-flex items-center gap-1.5 font-mono">
                <Mail className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>{config.contactEmail}</span>
              </span>
            </div>
          </div>

          <div
            className={`lg:col-span-5 grid ${
              onOpenContact ? 'grid-cols-3' : 'grid-cols-2'
            } gap-1.5 sm:flex sm:flex-nowrap lg:justify-end sm:gap-2.5`}
          >
            {onOpenContact && (
              <button
                type="button"
                onClick={() => onOpenContact()}
                className="px-1.5 sm:px-4 py-2.5 min-h-[42px] rounded-xl border border-slate-700 hover:border-slate-500 text-[10.5px] sm:text-xs font-semibold text-white transition-colors whitespace-nowrap inline-flex items-center justify-center"
              >
                Nous contacter
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenAuth('register', 'publisher')}
              className="px-1.5 sm:px-4 py-2.5 min-h-[42px] rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-[10.5px] sm:text-xs font-semibold text-emerald-300 transition-colors whitespace-nowrap inline-flex items-center justify-center"
            >
              Devenir éditeur
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="px-1.5 sm:px-4 py-2.5 min-h-[42px] rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-[10.5px] sm:text-xs font-bold transition-colors whitespace-nowrap inline-flex items-center justify-center"
            >
              <span className="hidden min-[410px]:inline">Ouvrir mon espace</span>
              <span className="min-[410px]:hidden">Mon espace</span>
            </button>
          </div>
        </section>

        <div className="md:hidden">
          <ThemeSwitcher variant="drawer" />
        </div>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0e1525] py-6 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500 dark:text-slate-400">
          <div className="flex flex-wrap items-center gap-2">
            <BrandLogo size="xs" labelClassName="text-sm" />
            <span aria-hidden="true">·</span>
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              {config.siteTagline} ({platforms.map((p) => t(p.name)).join(' · ')})
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={onBack}
              className="hover:text-slate-900 dark:hover:text-white underline underline-offset-4 transition-colors"
            >
              Accueil
            </button>
            {onOpenContact && (
              <button
                type="button"
                onClick={() => onOpenContact()}
                className="hover:text-emerald-700 dark:hover:text-emerald-400 underline underline-offset-4 transition-colors"
              >
                Contact
              </button>
            )}
            <button
              type="button"
              onClick={() => onOpenLegal?.('privacy', 'all')}
              className="hover:text-emerald-700 dark:hover:text-emerald-400 underline underline-offset-4 transition-colors"
            >
              Politique de confidentialité
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal?.('terms', 'all')}
              className="hover:text-emerald-700 dark:hover:text-emerald-400 underline underline-offset-4 transition-colors"
            >
              Conditions d’utilisation
            </button>
          </div>
        </div>
        <div className="max-w-7xl mx-auto mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="truncate">
            {config.copyrightText
              ? t(config.copyrightText)
              : `Copyright ${tokens.year} ${config.siteName} / ${tokens.companyLegalName}.`}
          </span>
          <span className="shrink-0 font-medium text-slate-600 dark:text-slate-300">
            Développé par <strong className="font-bold text-emerald-700 dark:text-emerald-400">{tokens.developerCreditName}</strong>.
          </span>
        </div>
      </footer>
    </div>
  );
}
