import { useState } from 'react';
import {
  BookOpen,
  Bot,
  Briefcase,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Eye,
  Film,
  Layers,
  Link2,
  Lock,
  MessageCircle,
  MessageSquarePlus,
  QrCode,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Video,
  Wallet,
  Youtube,
  AlertTriangle,
  ArrowRight,
  Users,
  StopCircle,
  RotateCcw,
  MapPin,
  Scale,
  Radio,
  Globe,
  Store,
} from 'lucide-react';

export type GuideRole = 'advertiser' | 'agency' | 'publisher' | 'admin';

interface RoleGuidePanelProps {
  role: GuideRole;
  onCreateCampaign?: () => void;
  onOpenBillingGuide?: () => void;
  onOpenAdvisor?: () => void;
  onNavigateTab?: (tab: string) => void;
}

type ChapterFilter = 'all' | 'overview' | 'tiktok' | 'youtube_others' | 'tracking_finance' | 'ai_studio' | 'web_ads' | 'local_commerce';

export function RoleGuidePanel({
  role,
  onCreateCampaign,
  onOpenBillingGuide,
  onOpenAdvisor,
  onNavigateTab,
}: RoleGuidePanelProps) {
  const [chapter, setChapter] = useState<ChapterFilter>('all');

  const roleHeader: Record<
    GuideRole,
    { badge: string; title: string; subtitle: string; highlight: string }
  > = {
    advertiser: {
      badge: 'Guide Annonceur',
      title: 'Guide Complet Annonceur — Canaux, TikTok UGC, YouTube & Tracking',
      subtitle:
        'Comprenez exactement comment vos campagnes sont diffusées, comment choisir entre Vidéo prête et Brief Créateur (UGC), comment suivre les codes en commentaire et comment votre budget est protégé sous séquestre.',
      highlight:
        'Toutes vos campagnes disposent du tracking traçable /t/..., du séquestre #ESC et du Conseiller Intégré 24/7 (100 % interne, zéro API externe).',
    },
    agency: {
      badge: 'Guide Agence',
      title: 'Guide Complet Agence — Multi-Clients, Briefs UGC, OAuth Cloisonné & Rapports',
      subtitle:
        'Pilotez plusieurs clients annonceurs sans mélange de budgets ni d’accès OAuth, commandez des vidéos UGC sur-mesure avec pré-validation 24h et partagez des rapports publics certifiés sans exposer vos honoraires.',
      highlight:
        'Chaque client possède son plafond budgétaire mensuel, son mandat OAuth isolé et ses propres codes d’attribution commentaire.',
    },
    publisher: {
      badge: 'Guide Éditeur & Créateur',
      title: 'Guide Complet Éditeur — Guide Pas-à-Pas, TikTok Relais/UGC, Commentaires & Gains',
      subtitle:
        'Tout ce que vous devez faire mission par mission pour être validé au premier coup : Guide interactif automatique sans fenêtre bloquante, mise en ligne TikTok, épinglage du 1er commentaire, WhatsApp 20–24h, YouTube 30j et retraits Mobile Money.',
      highlight:
        'Dès que vous acceptez une mission, un Guide Interactif pas-à-pas s’ouvre automatiquement dans la carte de votre campagne pour vous éviter tout oubli.',
    },
    admin: {
      badge: 'Manuel Opérationnel Admin',
      title: 'Guide Complet Admin — Architecture Expliquée pour Équipes & Partenaires',
      subtitle:
        'Référentiel officiel prêt à être présenté à votre équipe (Support, Modération, Finance, Superviseurs) et à vos partenaires : fonctionnement réel de TikTok, contraintes API, YouTube Power-Boost, cloisonnement Agence, Control Room et Conseiller Intégré.',
      highlight:
        'Séparation stricte P1–P4 garantie : aucune vue estimée n’est mélangée aux données certifiées API ou aux clics traçables.',
    },
  };

  const meta = roleHeader[role];

  const showSection = (key: Exclude<ChapterFilter, 'all'>) =>
    chapter === 'all' || chapter === key;

  return (
    <div className="space-y-5">
      {/* Header Banner */}
      <div className="bg-slate-900 dark:bg-slate-950 text-white rounded-3xl p-5 sm:p-7 border border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-xs font-bold">
            <BookOpen className="w-3.5 h-3.5" />
            <span>{meta.badge}</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onCreateCampaign && (
              <button
                type="button"
                onClick={onCreateCampaign}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold transition-colors"
              >
                <span>Créer une campagne</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            )}
            {onOpenBillingGuide && (
              <button
                type="button"
                onClick={onOpenBillingGuide}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white text-xs font-semibold transition-colors"
              >
                <Wallet className="w-3.5 h-3.5" />
                <span>Modèles de facturation</span>
              </button>
            )}
            {onOpenAdvisor && (
              <button
                type="button"
                onClick={onOpenAdvisor}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-emerald-200 text-xs font-semibold transition-colors"
              >
                <Bot className="w-3.5 h-3.5" />
                <span>Conseiller Intégré</span>
              </button>
            )}
          </div>
        </div>

        <div className="space-y-1.5">
          <h2 className="text-lg sm:text-xl font-extrabold tracking-tight">{meta.title}</h2>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed max-w-4xl">
            {meta.subtitle}
          </p>
        </div>

        <div className="rounded-2xl bg-emerald-950/60 border border-emerald-700/50 px-3.5 py-2.5 text-xs text-emerald-200 flex items-start gap-2">
          <Sparkles className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
          <span>{meta.highlight}</span>
        </div>

        {/* Chapter Filter Bar */}
        <div className="flex flex-wrap items-center gap-1.5 pt-1">
          {(
            [
              { id: 'all', label: 'Tout afficher' },
              { id: 'overview', label: '1. Vue globale & Rôle' },
              { id: 'tiktok', label: '2. TikTok (Relais vs UGC & Commentaires)' },
              { id: 'youtube_others', label: '3. YouTube, WhatsApp & Autres Canaux' },
              { id: 'tracking_finance', label: '4. Tracking, Paiements & Conseiller Intégré' },
              { id: 'ai_studio', label: '5. Studio Créa (Moteur Interne & IA)' },
              { id: 'web_ads', label: '6. Sites Web, Brand Safety & /whatsads.js' },
              { id: 'local_commerce', label: '7. Vitrines & Commerce Local (ROAS)' },
            ] as Array<{ id: ChapterFilter; label: string }>
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setChapter(item.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                chapter === item.id
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {/* SECTION 1: ROLE-SPECIFIC OVERVIEW */}
      {showSection('overview') && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 space-y-4 shadow-xs">
          <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                1. Ce que fait WhatsAds pour votre rôle
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Vue d’ensemble du parcours et des protections selon votre espace
              </p>
            </div>
          </div>

          {role === 'advertiser' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Video className="w-4 h-4 text-emerald-600" />
                  <span>1. Création guidée</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Choisissez votre canal (WhatsApp Statut/Chaîne, TikTok, YouTube Power-Boost, Facebook, Instagram, Telegram ou Web), créez ou retouchez vos médias dans <strong>Studio Créa</strong> (Moteur Interne Zéro-Perte ou IA FLUX + Vidéo 2.5D/Wan 2.1), ou rédigez un Brief Créateur UGC.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-emerald-600" />
                  <span>2. Séquestre #ESC &amp; Arrêt 1 Clic</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Votre budget est consigné sous séquestre. Vous pouvez stopper votre campagne à tout instant en 1 clic : le budget non engagé est restitué immédiatement, tandis que les missions déjà acceptées restent protégées jusqu’à vérification des preuves.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <TrendingUp className="w-4 h-4 text-emerald-600" />
                  <span>3. Suivi &amp; Attribution claire</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Suivez en direct les clics sur vos liens <code>/t/...</code>, les QR Codes scannés, les prospects arrivés via le Pont WhatsApp et attribuez les ventes issues des commentaires TikTok via <strong>+1 client</strong>.
                </p>
              </div>
            </div>
          )}

          {role === 'agency' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Briefcase className="w-4 h-4 text-emerald-600" />
                  <span>1. Portefeuille Multi-Clients isolé</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Créez un dossier par client avec son propre plafond mensuel (alerte automatique à l’approche du seuil), ses campagnes dédiées et sa facturation proforma ou mensuelle groupée.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>2. Mandats OAuth strictement cloisonnés</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Connectez les comptes TikTok, YouTube ou Instagram de chaque client individuellement. Les statistiques et jetons d’un client ne se mélangent jamais à ceux d’un autre, ni aux stats privées des créateurs tiers.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Eye className="w-4 h-4 text-emerald-600" />
                  <span>3. Rapports Certifiés sans exposer vos marges</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Générez un lien de rapport public par client : il affiche les preuves réelles (P1–P4 séparés) sans jamais révéler vos honoraires ou votre marge agence.
                </p>
              </div>
            </div>
          )}

          {role === 'publisher' && (
            <div className="space-y-3">
              <div className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/30 p-4 text-xs text-slate-800 dark:text-slate-200 space-y-1.5">
                <div className="font-extrabold text-amber-950 dark:text-amber-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>Règle stricte des canaux : 0 canal ajouté = 0 annonce reçue</span>
                </div>
                <p className="leading-relaxed">
                  Vous ne recevez que les campagnes des canaux que vous avez explicitement ajoutés et activés dans <strong>Canaux</strong> (par exemple, sans canal <strong>TikTok</strong>, vous ne recevrez aucune annonce TikTok). Votre tableau de bord affiche en temps réel le <strong>nombre d’annonces disponibles par canal</strong> pour vous indiquer quels canaux ajouter et vous encourager à inviter vos amis à vous suivre.
                </p>
              </div>
              <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/70 dark:bg-emerald-950/40 p-4 text-xs text-slate-800 dark:text-slate-200 space-y-2">
                <div className="font-extrabold text-emerald-900 dark:text-emerald-300 flex items-center gap-2">
                  <ClipboardCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Guide Interactif Automatique (sans fenêtre bloquante)</span>
                </div>
                <p className="leading-relaxed">
                  Dès que vous acceptez une campagne dans l’onglet <strong>Campagnes</strong>, une checklist interactive adaptée au canal exact (TikTok Relais, TikTok Brief UGC, Statut WhatsApp, YouTube Power-Boost, Facebook/IG/Telegram/Web) s’ouvre automatiquement dans la carte de la mission. Cochez chaque étape au fur et à mesure : votre progression est sauvegardée localement même si vous fermez la page.
                </p>
                {onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('campaigns')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition-colors"
                  >
                    <span>Voir mes campagnes &amp; guides interactifs</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {role === 'admin' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-emerald-600" />
                  <span>1. Discours équipe &amp; partenaires</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Ce guide synthétise l’architecture réelle de WhatsAds (séquestre <code>#ESC</code>, séparation des mesures P1–P4, workflow TikTok vs YouTube, cloisonnement agences) pour former vos modérateurs, financiers, support et partenaires commerciaux.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600" />
                  <span>2. Control Room, Carte Temps Réel &amp; Juridique</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Supervisez les captures WhatsApp, filtrez la <strong>Carte des Visites en Direct</strong> par éditeur ou campagne sans plafond pour localiser chaque abonné en temps réel, et exploitez les preuves SHA-256 dans le <strong>Service Juridique</strong>.
                </p>
              </div>
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-1.5">
                <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Bot className="w-4 h-4 text-emerald-600" />
                  <span>3. Conseiller Intégré (0 API externe)</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  Notre conseiller chat repose à 100 % sur le moteur interne WhatsAds (FAQ, règles métier, documents PDF/Word/Excel/Audio uploadés). Vous gardez la main via <strong>Conseiller Intégré &amp; Support Direct</strong>.
                </p>
              </div>
            </div>
          )}
        </section>
      )}

      {/* SECTION 2: TIKTOK DEEP DIVE (RELAIS vs UGC + COMMENTS + STICKER + TRACKING) */}
      {showSection('tiktok') && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="w-8 h-8 rounded-xl bg-slate-900 dark:bg-slate-800 text-white flex items-center justify-center">
              <Film className="w-4 h-4 text-emerald-400" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                2. Fonctionnement complet de TikTok sur WhatsAds (Cas par Cas &amp; Commentaires)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Relais Vidéo vs Brief Créateur (UGC), pré-validation brouillon 24h, bio /t/..., Sticker PNG et épinglage du 1er commentaire
              </p>
            </div>
          </div>

          {/* Relais vs Brief Créateur UGC */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-2.5">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-200/80 dark:bg-slate-800 text-slate-900 dark:text-white font-extrabold">
                <span>Cas A — Mode « Relais Vidéo » (Vidéo déjà prête)</span>
              </div>
              {role === 'publisher' ? (
                <ol className="list-decimal list-inside space-y-1.5 text-slate-700 dark:text-slate-300 leading-relaxed">
                  <li>Téléchargez la vidéo verticale 9:16 déjà préparée par l’annonceur.</li>
                  <li>Téléchargez le <strong>Sticker PNG transparent</strong> généré par WhatsAds et ajoutez-le si demandé en fin de vidéo dans CapCut/TikTok.</li>
                  <li>Placez le lien court traçable <code>/t/...</code> dans votre <strong>Bio TikTok</strong>.</li>
                  <li>Publiez la vidéo, collez le <strong>code unique</strong> en commentaire et <strong>épinglez-le manuellement</strong> en 1er commentaire.</li>
                  <li>Renseignez l’URL publique de la vidéo dans WhatsAds pour valider la mise en ligne.</li>
                </ol>
              ) : (
                <ul className="space-y-1.5 text-slate-700 dark:text-slate-300 leading-relaxed">
                  <li>• Vous importez votre propre vidéo verticale 9:16 déjà montée.</li>
                  <li>• Le créateur vérifié la publie telle quelle avec le texte d’accompagnement, votre lien <code>/t/...</code> en bio TikTok et le Sticker QR PNG si activé.</li>
                  <li>• Idéal si vous avez déjà un spot finalisé prêt à diffuser rapidement chez plusieurs créateurs.</li>
                </ul>
              )}
            </div>

            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/30 p-4 space-y-2.5">
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-extrabold">
                <span>Cas B — Mode « Brief Créateur (UGC) » (Le créateur tourne la vidéo)</span>
              </div>
              {role === 'publisher' ? (
                <ol className="list-decimal list-inside space-y-1.5 text-slate-700 dark:text-slate-200 leading-relaxed">
                  <li>Récupérez les photos produit / logo et lisez les consignes strictes : <strong>format</strong> (face caméra, démo, voix-off, micro-trottoir), <strong>langue</strong> (FR, EN, Fon, Wolof, Bambara, Nouchi, Pidgin…), <strong>durée min</strong> et <strong>Do’s / Don’ts</strong>.</li>
                  <li>Suivez le <strong>Storyboard en 3 scènes</strong> : Scène 1 Accroche (0–3s), Scène 2 Démonstration / Preuve, Scène 3 Appel à l’action vers bio &amp; commentaire.</li>
                  <li><strong>Sas Pré-validation Brouillon (si activé)</strong> : Déposez d’abord votre montage privé dans WhatsAds avant de publier sur TikTok. L’annonceur a <strong>24h</strong> pour approuver ou demander une retouche (auto-approuvé passé 24h).</li>
                  <li>Une fois approuvé, publiez sur TikTok, mettez <code>/t/...</code> en bio, épinglez le 1er commentaire avec le code et collez l’URL de la vidéo dans WhatsAds.</li>
                </ol>
              ) : (
                <ul className="space-y-1.5 text-slate-700 dark:text-slate-200 leading-relaxed">
                  <li>• Vous envoyez vos photos produit / captures + votre message clé, sans avoir besoin de monter une vidéo publicitaire.</li>
                  <li>• Vous cochez les conditions : format imposé (face caméra, démo, voix-off…), langue locale ou internationale, durée minimale, règles « à faire / à éviter » et <strong>Storyboard 3 scènes</strong>.</li>
                  <li>• Activez l’option <strong>Pré-validation Brouillon 24h</strong> : vous vérifiez la vidéo privée du créateur avant publication (auto-approbation à 24h si vous ne répondez pas).</li>
                  <li>• Parfait pour l’authenticité et la <em>brand safety</em> {role === 'agency' ? 'de vos clients agence' : 'de votre marque'}.</li>
                </ul>
              )}
            </div>
          </div>

          {/* Pourquoi Bio + Sticker + 1er commentaire épinglé + Comment le système traque */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 bg-slate-50/50 dark:bg-slate-950/50">
            <h4 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <MessageSquarePlus className="w-4 h-4 text-emerald-600" />
              <span>Pourquoi le lien est en Bio + Commentaire épinglé, et qui fait quoi ?</span>
            </h4>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
                <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Link2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>1. Lien /t/... en Bio TikTok</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  TikTok ne rend pas les liens cliquables dans les descriptions vidéo. Le lien court WhatsAds <code>/t/...</code> est donc placé en <strong>Bio TikTok</strong> : chaque clic est mesuré en temps réel (IP, pays, appareil, anti-bot) avec redirection vers votre site ou le <strong>Pont WhatsApp pré-rempli</strong>.
                </p>
              </div>

              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-1.5">
                <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <QrCode className="w-3.5 h-3.5 text-emerald-600" />
                  <span>2. Sticker PNG &amp; Outro CapCut</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  WhatsAds génère un sticker PNG à fond transparent prêt pour CapCut/TikTok contenant le QR Code traçable de l’annonceur et le code campagne lisible à l’écran sur les 3 dernières secondes.
                </p>
              </div>

              <div className="rounded-xl bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/60 p-3.5 space-y-1.5">
                <div className="font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                  <MessageCircle className="w-3.5 h-3.5 text-amber-600" />
                  <span>3. Épinglage manuel du 1er commentaire</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  <strong>Oui, c’est à l’éditeur de poster et d’épingler le 1er commentaire.</strong> L’API officielle TikTok n’autorise pas une plateforme externe à publier ou épingler un commentaire automatiquement. L’éditeur copie le commentaire avec le code unique (ex. <code>WA-7K2M</code>), le poste sous sa vidéo puis fait <em>Appui long → Épingler</em>.
                </p>
              </div>

              <div className="rounded-xl bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-800/60 p-3.5 space-y-1.5">
                <div className="font-bold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>4. Tracking &amp; Bouton « +1 client »</span>
                </div>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                  {role === 'publisher'
                    ? 'Quand un spectateur utilise votre code épinglé pour écrire à l’annonceur ou commander, l’annonceur clique sur « +1 client » sur votre code et votre attribution + prime est enregistrée.'
                    : role === 'agency'
                    ? 'Quand votre client vous signale un prospect ou une vente mentionnant le code commentaire (ex. WA-7K2M), cliquez sur « +1 client » dans sa campagne pour créditer l’éditeur et logger la conversion dans le rapport client.'
                    : role === 'admin'
                    ? 'Le système suit séparément : (a) TikTok API P3 (vues/likes/partages), (b) liens /t/... & QR + Pont WhatsApp P4, et (c) les conversions comment-code validées par « +1 client » côté Annonceur/Agence.'
                    : 'Quand un client vous contacte sur WhatsApp ou passe commande en citant le code du commentaire (ex. WA-7K2M), cliquez sur « +1 client » dans votre fiche campagne pour l’attribuer au bon créateur.'}
                </p>
              </div>
            </div>

            {role === 'agency' && (
              <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/40 p-3.5 text-xs text-indigo-950 dark:text-indigo-200 space-y-1">
                <div className="font-extrabold">Cas spécifique Agence : gestion de la boucle Client ↔ Créateurs</div>
                <p className="leading-relaxed">
                  1) Créez la campagne TikTok au nom du client sélectionné (Brief UGC + Pré-validation 24h recommandée pour éviter tout aller-retour public).
                  2) Transmettez au client les codes commentaire générés (ou laissez le Pont WhatsApp pré-remplir automatiquement le code dans son WhatsApp Business).
                  3) Validez les conversions <strong>+1 client</strong> et partagez le lien de rapport certifié qui sépare stats TikTok API (P3) et clics/conversions WhatsAds (P4), sans jamais exposer vos honoraires.
                </p>
              </div>
            )}

            {role === 'admin' && (
              <div className="rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-3.5 text-xs text-slate-700 dark:text-slate-300 space-y-1">
                <div className="font-extrabold text-slate-900 dark:text-white">Point clé à expliquer aux partenaires sur le tracking TikTok</div>
                <p className="leading-relaxed">
                  WhatsAds n’invente jamais de vues ni d’achats TikTok hors API. Les vues vidéo proviennent soit de l’API TikTok officielle connectée (<strong>P3</strong>), soit des captures Analytics vérifiées (<strong>R2/Mark</strong>). Les clics bio/QR et le Pont WhatsApp sont mesurés directement par nos serveurs (<strong>P4</strong>), et les ventes citées via le code commentaire sont confirmées humainement via <strong>+1 client</strong>. De plus, en CPV/CPM, aucune facturation vue n’est déclenchée sous <strong>1 000 vues documentées</strong>.
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      {/* SECTION 3: YOUTUBE POWER-BOOST vs TIKTOK + WHATSAPP & AUTRES CANAUX */}
      {showSection('youtube_others') && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 space-y-4 shadow-xs">
          <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="w-8 h-8 rounded-xl bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-400 flex items-center justify-center">
              <Youtube className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                3. YouTube Power-Boost (pourquoi c’est différent de TikTok) &amp; Autres Canaux
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Fonctionnement natif de YouTube, Statut WhatsApp 20–24h, Facebook, Instagram, Telegram &amp; Web
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 text-xs">
            <div className="rounded-2xl border border-rose-200 dark:border-rose-800/60 bg-rose-50/50 dark:bg-rose-950/30 p-4 space-y-2">
              <div className="font-extrabold text-rose-900 dark:text-rose-300 flex items-center gap-2">
                <Youtube className="w-4 h-4 text-rose-600" />
                <span>YouTube Power-Boost — Pas besoin du même dispositif que TikTok</span>
              </div>
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                Contrairement à TikTok, <strong>YouTube rend déjà les liens cliquables</strong> dans la description et les commentaires, et n’est pas basé sur le partage de courtes vidéos ré-uploadées par des tiers.
              </p>
              <ul className="space-y-1 text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>• <strong>Principe</strong> : L’annonceur (ou l’agence) soumet <strong>sa propre vidéo YouTube</strong>. Les éditeurs la regardent, la likent ou s’abonnent directement sur la chaîne cible.</li>
                <li>• <strong>Règle ≥ 30 secondes</strong> : Chaque vue YouTube exige au moins 30 secondes de visionnage réel pour être comptabilisée.</li>
                <li>• <strong>Verrou anti-désabonnement 30 jours</strong> : Un éditeur qui se désabonne ou retire son like avant 30 jours subit automatiquement un malus réputation (<code>-15 pts</code>) et une reprise du gain (<em>clawback</em>).</li>
                <li>• Pas de Sticker CapCut ni de code commentaire à épingler requis sur YouTube.</li>
              </ul>
            </div>

            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/30 p-4 space-y-2">
              <div className="font-extrabold text-emerald-900 dark:text-emerald-300 flex items-center gap-2">
                <MessageCircle className="w-4 h-4 text-emerald-600" />
                <span>WhatsApp (Statut &amp; Chaîne) + Facebook, Instagram, Telegram &amp; Web</span>
              </div>
              <ul className="space-y-1.5 text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>
                  • <strong>Statut WhatsApp (20h–24h)</strong> : L’éditeur publie le visuel ou la courte vidéo + le lien court <code>/t/...</code>. Il doit maintenir le statut visible 20h à 24h et déposer des <strong>captures originales non recadrées et non retouchées</strong> (contrôle anti-fraude &amp; OCR automatique).
                </li>
                <li>
                  • <strong>Chaîne WhatsApp / Telegram</strong> : Publication directe avec lien cliquable <code>/t/...</code> et preuve URL / capture d’écran des vues réelles.
                </li>
                <li>
                  • <strong>Facebook, Instagram &amp; Réseaux Sociaux</strong> : Publication du post, Reel/Story avec lien traçable <code>/t/...</code> ou QR Code WhatsAds et validation sur preuve vérifiable.
                </li>
                <li>
                  • <strong>Sites Web, App Growth SDK &amp; Smart Links QR</strong> : Intégrez le script asynchrone <code>/whatsads.js</code> (&lt; 4 Ko, zéro CLS) et <code>/whatsads-consent.js</code> sur tout CMS/framework, configurez le Brand Safety granulaire (formats Image/Vidéo/Audio/Natif, catégories, +18, domaines bloqués) et monetisez via CPM, vCPM, CPV, CPC, CPL, CPA ou Direct Deals. Les <strong>Smart Links &amp; QR</strong> centralisent vos redirections multi-appareils sur la même carte Geo-Matrix Pro HD.
                </li>
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* SECTION 4: TRACKING P1-P4, PAIEMENTS & CONSEILLER INTERNE */}
      {showSection('tracking_finance') && (
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 sm:p-6 space-y-4 shadow-xs">
          <div className="flex items-center gap-2.5 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div className="w-8 h-8 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                4. Mesure P1–P4, Finances &amp; Conseiller Intégré (Sans API Externe)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Transparence des niveaux de preuve, retraits / séquestre et assistance intégrée 24/7
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-2">
              <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-emerald-600" />
                <span>Les 4 niveaux de preuve honnêtes (P1 à P4)</span>
              </div>
              <ul className="space-y-1 text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>• <strong>P1 — Estimé / Déclaré</strong> : Portée théorique ou déclaration initiale (jamais facturée seule).</li>
                <li>• <strong>P2 — Preuve visuelle / OCR</strong> : Captures originales horodatées vérifiées (WhatsApp Statut, Analytics).</li>
                <li>• <strong>P3 — API Officielle Plateforme</strong> : Données récupérées via connexion officielle (TikTok API, YouTube Data API v3, Meta).</li>
                <li>• <strong>P4 — Attribution WhatsAds</strong> : Clics uniques <code>/t/...</code>, scans QR Code, Pont WhatsApp pré-rempli et conversions <code>+1 client</code>.</li>
              </ul>
              <div className="mt-2 rounded-xl bg-sky-50 dark:bg-sky-950/40 border border-sky-200 dark:border-sky-800/60 p-2.5 text-sky-950 dark:text-sky-200 leading-relaxed">
                <strong>Objectif Collectif &amp; Clôture Automatique (8 canaux) :</strong> Dès qu’au moins 2 éditeurs participent à une campagne, un partage temporaire équitable empêche un seul gros éditeur d’absorber toute l’annonce seul, tout en laissant la campagne atteindre 100 % de son objectif (sans blocage rigide). Dès que la somme des vues/actions ou du budget atteint 100 %, l’annonce est <strong>automatiquement clôturée</strong> et chaque éditeur perçoit ses gains exacts jusqu’à la clôture.
              </div>
              {role === 'publisher' && (
                <div className="mt-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 p-2.5 text-emerald-900 dark:text-emerald-200">
                  <strong>Paiements Éditeurs :</strong> Code PIN financier à 4 chiffres (zéro SMS payant) et retraits Mobile Money dès <strong>500 FCFA</strong> (compte Pioneer) ou <strong>2 500 FCFA</strong> (Standard).
                </div>
              )}
              {(role === 'advertiser' || role === 'agency') && (
                <div className="mt-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 p-2.5 text-amber-950 dark:text-amber-200 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    <strong>Protection budget :</strong> En TikTok CPV/CPM, aucune facturation aux vues ne se déclenche sous 1 000 vues documentées. Votre solde bloqué non consommé vous revient.
                  </span>
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/60 dark:bg-emerald-950/30 p-4 space-y-2.5">
              <div className="font-extrabold text-emerald-900 dark:text-emerald-300 flex items-center gap-2">
                <Bot className="w-4 h-4 text-emerald-600" />
                <span>Conseiller WhatsAds Intégré (100 % Interne — Zéro API Externe)</span>
              </div>
              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                Le chat en bas à droite n’utilise <strong>aucune API d’intelligence artificielle externe</strong>. C’est un moteur conversationnel propriétaire intégré à WhatsAds qui maîtrise en temps réel :
              </p>
              <ul className="space-y-1 text-slate-700 dark:text-slate-200 leading-relaxed">
                <li>• Le fonctionnement de TikTok (Relais vs UGC, brouillon 24h, bio <code>/t/...</code>, sticker, épinglage du 1er commentaire, Pont WhatsApp, <code>+1 client</code>) ;</li>
                <li>• La différence avec YouTube Power-Boost (≥ 30s, verrou 30j) ;</li>
                <li>• Les règles spécifiques à votre rôle (Annonceur, Agence, Éditeur, Admin), votre solde et vos campagnes en cours ;</li>
                <li>• Le transfert immédiat vers un <strong>agent humain WhatsAds</strong> si votre demande nécessite une action manuelle.</li>
              </ul>
              {onOpenAdvisor && (
                <button
                  type="button"
                  onClick={onOpenAdvisor}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold transition-colors"
                >
                  <Bot className="w-3.5 h-3.5" />
                  <span>Tester le Conseiller Intégré maintenant</span>
                </button>
              )}
            </div>
          </div>

          {/* Arrêt de Campagne en cours & Restitution Séquestre Sécurisée */}
          <div className="rounded-2xl border border-sky-200 dark:border-sky-800/60 bg-sky-50/70 dark:bg-sky-950/40 p-4 space-y-2 text-xs">
            <div className="font-extrabold text-sky-950 dark:text-sky-200 flex items-center gap-2">
              <StopCircle className="w-4 h-4 text-sky-600 shrink-0" />
              <span>
                {role === 'publisher'
                  ? 'Garantie de Paiement des Créateurs en cas d’Arrêt Anticipé par l’Annonceur'
                  : 'Arrêt de Campagne en Cours & Déblocage Immédiat du Séquestre (1 Clic)'}
              </span>
            </div>
            {role === 'publisher' ? (
              <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
                Si un annonceur décide d’arrêter sa campagne avant son terme, <strong>les créateurs ayant déjà accepté la mission ou publié sont 100 % protégés</strong> : les fonds nécessaires restent strictement verrouillés sous séquestre (#ESC). Vos preuves soumises dans les délais sont auditées et payées normalement sur le travail réellement accompli. Aucun travail légitime n’est perdu.
              </p>
            ) : (
              <div className="text-slate-700 dark:text-slate-200 leading-relaxed space-y-1.5">
                <p>
                  Vous pouvez stopper toute campagne active à tout moment d’un simple clic depuis votre tableau de bord Annonceur ou Agency Center. Le protocole applique une double protection équitable :
                </p>
                <ul className="space-y-1.5 pl-1">
                  <li>
                    • <strong>1. Déblocage instantané du non-engagé :</strong> Toute la portion de budget sous séquestre correspondant à des propositions non encore acceptées par des éditeurs est immédiatement débloquée et replacée sur votre solde disponible. Aucune nouvelle invitation n’est envoyée.
                  </li>
                  <li>
                    • <strong>2. Verrouillage protecteur des missions en cours (statut « Arrêt en cours ») :</strong> Les montants couvrant les éditeurs ayant déjà accepté, mis en ligne le visuel ou soumis des preuves restent temporairement réservés sous séquestre. Les créateurs engagés sont ainsi assurés d’être rémunérés pour leurs diffusions valides, tandis que vous êtes garanti de ne payer que pour des résultats réels et vérifiés (Proof Intelligence P3/P4).
                  </li>
                  <li>
                    • <strong>3. Restitution automatique du reliquat final :</strong> Dès que les preuves en cours sont vérifiées ou à expiration du créneau de soumission, tout reliquat non consommé est automatiquement reversé sur votre solde disponible et la campagne passe définitivement en « Arrêtée ». WhatsAds ne prélève aucuns frais d’annulation.
                  </li>
                </ul>
              </div>
            )}
          </div>

          {/* Multi-Devises (Pays X / Pays Y) & Protection Anti-VPN */}
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 space-y-2 text-xs">
            <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>
                {role === 'admin'
                  ? 'Architecture Multi-Devises (Pays X / Pays Y), FX 2 Jambes & Bouclier Geo-Truth (Admin)'
                  : 'Facturation Locale (Pays X), Diffusion Internationale (Pays Y) & Lutte Anti-VPN'}
              </span>
            </div>
            {role === 'admin' ? (
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                <strong>Interne Admin uniquement :</strong> L’utilisateur paie dans la devise de son Pays X (détecté silencieusement en visite publique via IP + fuseau horaire <code>Intl</code> + locale navigateur, avec déclassement IP à <code>weight = 0</code> en cas de VPN/Tor/Datacenter, puis verrouillé sur son compte connecté). S’il cible un Pays Y ou plusieurs pays, les barèmes du marché Y sont convertis via la table FX admin (<code>Paramètres Globaux</code>). Le règlement des éditeurs situés dans une autre devise passe par une compensation à <strong>2 jambes équilibrées</strong> dans le Grand Livre (0 écart), tandis que les événements de tracking sous VPN/proxy sont bloqués en amont (0 gain) et remontés dans le monitoring.
              </p>
            ) : role === 'publisher' ? (
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                <strong>Règlement dans votre devise locale &amp; trafic authentique :</strong> Même si vous diffusez une campagne lancée par un annonceur depuis un autre pays, vos gains sont automatiquement convertis et versés dans votre devise locale sur Mobile Money ou virement. WhatsAds lutte activement contre les VPN, proxys et trafics artificiels : veillez à diffuser uniquement auprès d’une audience réelle et authentique.
              </p>
            ) : (
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
                <strong>Payez chez vous (Pays X), diffusez partout (Pays Y) :</strong> Votre devise de paiement et vos moyens de rechargement locaux restent inchangés même lorsque vous ciblez un ou plusieurs autres pays. Les planchers du marché ciblé sont convertis de façon transparente dans votre devise, et WhatsAds lutte activement contre les VPN et proxys pour protéger votre budget et garantir la justesse des diffusions.
              </p>
            )}
          </div>

          {/* Carte des Visites Temps Réel & WhatsAds Geo-Matrix Pro */}
          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/40 dark:bg-emerald-950/30 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-extrabold text-emerald-950 dark:text-emerald-200 flex items-center gap-2">
                <MapPin className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Carte des Visites en Direct &amp; Moteur WhatsAds Geo-Matrix Pro</span>
              </div>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-600 text-white font-mono text-[10px] font-bold">
                <Radio className="w-3 h-3" />
                TEMPS RÉEL · LOUPE HD QUARTIERS
              </span>
            </div>
            <p className="text-slate-700 dark:text-slate-200 leading-relaxed">
              La <strong>Carte des Visites en Direct</strong> associe un planisphère interactif en temps réel et une <strong>Loupe Hyper-Locale OpenStreetMap/CARTO</strong> pour zoomer jusqu’aux rues, carrefours et polygones de quartiers phares selon 4 combinaisons métier :
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-slate-700 dark:text-slate-300">
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                <div className="font-bold text-slate-900 dark:text-white">4 Modes Geo-Matrix Pro selon l’activité</div>
                <ul className="space-y-1 leading-relaxed">
                  <li>• <strong>Boutique Locale :</strong> Loupe HD + Anneaux Isochrones Drive-to-Store (5, 15, 30 min) + Carrefours d’influence.</li>
                  <li>• <strong>Restaurant &amp; Livraison :</strong> Zones de chalandise et pics horaires autour des quartiers couverts.</li>
                  <li>• <strong>Micro-Créateur Local :</strong> Polygones de chaleur des quartiers + Passeport d’Audience Vivant certifié par sonde <code>/c/...</code>.</li>
                  <li>• <strong>E-Commerce &amp; International :</strong> Répartition multi-pays en direct + K-anonymat protecteur.</li>
                </ul>
              </div>
              <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5 text-emerald-600" />
                  <span>
                    {role === 'admin'
                      ? 'Supervision Admin & Service Juridique (Tous Spectateurs)'
                      : role === 'agency'
                      ? 'Supervision Agence Multi-Clients & Cockpit Spectateurs Dédié'
                      : 'Passeport d’Audience, K-Anonymat & Service Juridique'}
                  </span>
                </div>
                <p className="leading-relaxed">
                  {role === 'admin'
                    ? 'En Admin, vous sélectionnez n’importe quel éditeur ou n’importe quelle campagne (sans plafond) pour voir en direct où se trouve chaque abonné/spectateur. Chaque interaction (validée ou bloquée pour VPN/bot/replay) est enregistrée avec ville, quartier, coordonnées GPS, appareil, FAI et scellée en SHA-256 dans le Service Juridique afin de justifier toute fraude.'
                    : role === 'agency'
                    ? 'En tant qu’Agence, vous disposez d’une parité d’analyse totale avec le Cockpit « Spectateurs & Trafic » et la Carte des Visites. Vous suivez chaque spectateur individuel (SUB-...) pour chacun de vos clients : ville, quartier, GPS, appareil, FAI, latence et historique des actions. Vous prouvez à vos clients que 100 % des fraudes sont bloquées à 0 F tout en préservant vos marges et le secret d’affaires.'
                    : role === 'publisher'
                    ? 'Activez votre Sonde Quartier /c/... dans « Mes Audiences » pour bâtir votre Passeport d’Audience Vivant et afficher vos badges quartiers certifiés. Seuls des agrégats anonymisés (K-anonymat) sont montrés aux annonceurs, tandis que chaque clic douteux/VPN est filtré avant paiement et consigné pour protéger votre Trust Score.'
                    : 'Visualisez en direct la provenance réelle de vos vues et clics jusqu’au niveau quartier sous K-anonymat (zéro donnée personnelle exposée). En parallèle, chaque événement spectateur est archivé en SHA-256 par le Service Juridique WhatsAds pour garantir qu’aucun clic VPN, bot ou doublon ne vous est facturé.'}
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2 text-slate-700 dark:text-slate-300">
              <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>Sites Web, Bouclier Anti-Bot, Confidentialité IP &amp; Partage Dynamique</span>
              </div>
              <ul className="space-y-1 leading-relaxed">
                <li>• <strong>Carte Unifiée Geo-Matrix Pro (Web &amp; Smart Links)</strong> : Même moteur haute définition par pays, villes, quartiers et isochrones que les réseaux sociaux, avec métriques complètes (impressions valides, visites réelles vs revisites, objectifs, appareils, OS, navigateur, langue, latence, SHA-256).</li>
                <li>• <strong>Règle stricte de visibilité IP (RBAC)</strong> : L’adresse IP visiteur est sécurisée en base et consultable <strong>exclusivement</strong> par l’Annonceur, l’Agence et l’Admin. Elle est <strong>toujours masquée</strong> côté Éditeur pour protéger la vie privée.</li>
                <li>• <strong>Anti-VPN / WebRTC &amp; Sanctions Bots</strong> : Détection temps réel des bots, proxys, VPN, fuites WebRTC et boosts artificiels. Tout événement frauduleux est payé <strong>0</strong> et incrémente les strikes automatiques (avertissement → gel des gains → suspension).</li>
                {role === 'publisher' ? (
                  <li>• <strong>Partage Éditeur Confidentiel &amp; Gains Unifiés</strong> : Votre grille dynamique (<em>Standard / Certifié / Premium</em>) est consultable uniquement dans votre onglet <em>Sites Web → Trafic, Map &amp; Validations</em>. Vos revenus Web sont réglés en double entrée et consolidés directement dans votre onglet <strong>Gains</strong> (par canal, campagne et courbe quotidienne).</li>
                ) : role === 'agency' ? (
                  <li>• <strong>Pilotage Multi-Clients Web &amp; Smart Links</strong> : Retrouvez l’IP, le hash SHA-256, les alertes anti-bot et la performance Web/Smart Links de vos clients dans l’onglet <em>Carte des Visites</em> et prouvez en 1 clic que 100 % des fraudes sont neutralisées à 0.</li>
                ) : (
                  <li>• <strong>Protection Budget Web &amp; Libération de Séquestre</strong> : Vos campagnes Web réservent leur budget via le Grand Livre. En cas de clôture, tout budget non dépensé est restitué automatiquement dans votre solde disponible avec notification in-app.</li>
                )}
              </ul>
            </div>

            {role === 'agency' && (
              <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/70 dark:bg-indigo-950/40 p-3.5 text-xs text-indigo-950 dark:text-indigo-200 space-y-1.5">
                <div className="font-extrabold flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Cockpit Agence : Comment utiliser le suivi des Spectateurs pour fidéliser vos clients</span>
                </div>
                <p className="leading-relaxed">
                  1) <strong>Onglet « Spectateurs &amp; Trafic » &amp; « Carte en direct » :</strong> Basculez d’un client à l’autre et d’une campagne à l’autre en un clic grâce aux sélecteurs et pilules interactives. Isolez les données cartographiques d’un client ou d’une campagne précise pour analyser sa pénétration quartier par quartier.
                  <br />
                  2) <strong>Transparence Anti-Fraude opposable :</strong> Affichez le nombre exact d’interactions frauduleuses (bots, VPN, clics doublons) écartées par l’algorithme avec le macaron certifié « Facturé 0 F CFA ». C’est l’argument de crédibilité suprême lors des bilans de vos campagnes.
                  <br />
                  3) <strong>Rapports Publics &amp; Exports PDF :</strong> Générez en 1 clic un rapport client sécurisé (sans mention de vos commissions ni de vos marges) que votre client peut consulter en direct pour suivre la progression de ses campagnes.
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      {/* SECTION 5: WHATSADS STUDIO CRÉA (MOTEUR INTERNE + IA + CONTRÔLES ADMIN) */}
      {showSection('ai_studio') && (
        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                Chapitre 5 · Service Créatif Hybride Intégré
              </div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                <span>WhatsAds Studio Créa — Guide Complet des 8 Onglets (Moteur Interne &amp; IA)</span>
              </h3>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-mono text-[10px] font-bold">
              Double Moteur : Interne Zéro-Perte &amp; IA FLUX · Liaison Campagne Obligatoire
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/30 dark:bg-emerald-950/20 p-4 space-y-1.5">
              <div className="font-extrabold text-slate-900 dark:text-white">
                1. Retouche &amp; Décor (Local ou IA FLUX)
              </div>
              <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>• <strong>3 sous-modes flexibles :</strong> Shoot Studio, Détourage &amp; Nouveau Décor, et Retouche HD — chacun avec le sélecteur <strong>Système Interne (Local)</strong> vs <strong>Moteur IA FLUX</strong>.</li>
                <li>• <strong>Éditeur Zéro-Perte (0 cr. Pinceaux) :</strong> segmentation ONNX locale, <strong>Pinceau Vert</strong> (protéger bijoux/anses/logos), <strong>Pinceau Rouge</strong> (effacer), Cible Sujet &amp; Anti-Halo.</li>
                <li>• <strong>Multi-Formats &amp; Aperçu direct :</strong> 9:16, 1:1, 4:3, 4:5, 16:9, Flou Bokeh, ombre de contact et test immédiat sur damier, blanc, noir ou décor final.</li>
                <li>• <strong>Fidélité produit verrouillée :</strong> même en mode IA FLUX, l’article réel reste intact.</li>
              </ul>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-1.5">
              <div className="font-extrabold text-slate-900 dark:text-white">
                2. Prompt, Mannequinat &amp; Templates
              </div>
              <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>• <strong>Créer (Prompt) :</strong> brief texte transformé en affiche 9:16/16:9 avec Optimiseur interne gratuit ou Coach Gemini Flash Lite.</li>
                <li>• <strong>Mannequinat :</strong> présentez vêtements et accessoires portés/utilisés en mode <strong>Local</strong> (ONNX + décor) ou <strong>IA FLUX</strong>.</li>
                <li>• <strong>Templates &amp; Remix (7 Couleurs + 6 Décors) :</strong> personnalisez toute la charte (fond haut/bas, cartes, CTA, textes, bordures) et créez 2 variantes pour l’A/B Testing 80/20.</li>
              </ul>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-1.5">
              <div className="font-extrabold text-slate-900 dark:text-white">
                3. Catalogues QR &amp; Musiques / Voix Off
              </div>
              <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>• <strong>Catalogues QR (2 à 6 produits) :</strong> 6 mises en page éditoriales (Grille Verre, Bento, Menu Gourmet…) en Local ou IA FLUX avec QR Code vers votre WhatsApp ou lien <code>/t/...</code>.</li>
                <li>• <strong>646+ Musiques Libres de Droits :</strong> double volet <em>Instrumentales</em> &amp; <em>Mélodies</em>, streaming protégé HTTP 206.</li>
                <li>• <strong>Voix Off Micro (0 cr.) vs TTS IA :</strong> enregistrez votre voix gratuitement au micro ou générez une voix synthétique multilingue.</li>
              </ul>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-1.5">
              <div className="font-extrabold text-slate-900 dark:text-white">
                4. Vidéo (3 Vitesses), Coffre-Fort &amp; 1×
              </div>
              <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>• <strong>Vidéo 2.5D HD :</strong> animation fluide Ken Burns + bande son (illimitée en abonnement Pro).</li>
                <li>• <strong>Storyboard 3 plans :</strong> montage dynamique 3 séquences avec transitions FFmpeg.</li>
                <li>• <strong>Wan 2.1 (3s–15s) :</strong> vidéo IA pure (360p à 1080p) avec pré-débit atomique et remboursement auto si échec.</li>
                <li>• <strong>Règle Audio &amp; Coffre-Fort :</strong> l’audio seul ne se télécharge jamais ; téléchargement HD 1× image &amp; 1× vidéo après approbation et 1re publication (purge 30j hors campagnes actives).</li>
              </ul>
            </div>
          </div>

          <div className="rounded-2xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/50 dark:bg-indigo-950/30 p-4 text-xs space-y-1.5">
            <div className="font-extrabold text-indigo-950 dark:text-indigo-200 flex items-center gap-1.5">
              <Scale className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>
                {role === 'admin'
                  ? 'Règles de Gouvernance Admin — Tarifs & Limites Individuels + Groupés (Local vs IA)'
                  : role === 'agency'
                  ? 'Atouts Agence — Charte Multi-Clients & Gestion des Quotas Studio Créa'
                  : role === 'publisher'
                  ? 'Pourquoi Studio Créa valorise vos missions Éditeur'
                  : 'Crédits, Packs, Pro (Report 50 %), Cashback & Téléchargement 1×'}
              </span>
            </div>
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
              {role === 'admin'
                ? 'Dans « Admin → Studio Créa », vous pilotez chacune des 19 options (y compris Prompt Local vs Prompt IA FLUX, détourage local cutout_zero_loss, Retouche Locale vs Retouche IA FLUX enhance_ai, Décor Local vs FLUX, Vidéo 2.5D/Storyboard/Wan 2.1) de façon individuelle (kill-switch actif/inactif, coût 0 cr. ou N crédits, limite mensuelle 0=illimité) ET de façon groupée par 4 familles (Système Interne, Visuels IA, Catalogues & Audio, Vidéo), en plus du routage global, des Packs 1/10/50, Abonnements Starter/Pro et cashback campagnes.'
                : role === 'agency'
                ? 'Adaptez en 1 clic les 7 couleurs et décors de chaque template à la charte visuelle de chacun de vos clients, détourez gratuitement leurs produits bruts grâce au moteur interne zéro-perte ou sublimez-les via IA FLUX, et injectez les rendus HD dans vos campagnes mandataires (liaison campagne obligatoire, filigrane jusqu’à publication, téléchargement 1× image/vidéo).'
                : role === 'publisher'
                ? 'Grâce à Studio Créa, les annonceurs vous fournissent des visuels nets aux dimensions exactes (9:16 WhatsApp/TikTok, 16:9 YouTube), déjà accompagnés de bandes sonores libres de droits — zéro risque de blocage audio ou de rejet de capture P3 pour format coupé.'
                : 'Chaque session Studio Créa est rattachée à une campagne ou un brouillon pour garantir l’injection directe en 1 clic. Les outils internes démarrent à 0 crédit ; pour les moteurs IA, vous profitez du 1er essai gratuit (compte vérifié OTP), des Packs 1/10/50 sans expiration, des abonnements Starter/Pro (avec Vidéo 2.5D + Audio illimités et report de 50 % des crédits non utilisés) et du cashback automatique dès lancement de campagne.'}
            </p>
          </div>
        </section>
      )}

      {/* SECTION 6: CAMPAGNES SITES WEB, BRAND SAFETY, DIRECT DEALS & /whatsads.js */}
      {showSection('web_ads') && (
        <section className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700 dark:text-sky-400">
                Chapitre 6 · Écosystème Web Ads &amp; Sécurité Anti-Fraude
              </div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Globe className="w-4 h-4 text-sky-600" />
                <span>Campagnes Sites Web, Brand Safety, Direct Deals &amp; Tag /whatsads.js</span>
              </h3>
            </div>
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 border border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-300 font-mono text-[10px] font-bold">
              Zero-CLS &lt; 4 Ko · Preuves SHA-256 · Geo-Matrix Pro
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="rounded-2xl border border-sky-200/80 dark:border-sky-800/60 bg-sky-50/40 dark:bg-sky-950/20 p-4 space-y-1.5">
              <div className="font-extrabold text-slate-900 dark:text-white">
                1. Tag Zero-CLS &amp; Consentement
              </div>
              <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>• <strong>Script asynchrone &lt; 4 Ko :</strong> compatible HTML, WordPress, Shopify, React/Next.js, Blogger et WebView.</li>
                <li>• <strong>Zéro saut de page (Zero-CLS) :</strong> dimensions réservées pour protéger votre score SEO / Core Web Vitals.</li>
                <li>• <strong>Bandeau /whatsads-consent.js :</strong> respect des préférences cookies et confidentialité visiteurs.</li>
              </ul>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-1.5">
              <div className="font-extrabold text-slate-900 dark:text-white">
                2. Brand Safety &amp; Catégories
              </div>
              <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>• <strong>Formats au choix :</strong> Image/Bannière, Vidéo, Audio, Natif, Interstitiel.</li>
                <li>• <strong>Verticales strictes :</strong> blocage ou autorisation explicite de la finance, crypto, jeux d’argent, spiritualité ou contenu +18 opt-in.</li>
                <li>• <strong>Anti-usurpation domaine :</strong> tout événement hors du domaine vérifié est bloqué à 0 et consigné au Service Juridique.</li>
              </ul>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-1.5">
              <div className="font-extrabold text-slate-900 dark:text-white">
                3. Modèles vCPM, Direct Deal &amp; Sponsoring
              </div>
              <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>• <strong>vCPM (Vue réelle) :</strong> facturation uniquement lorsque la bannière est réellement visible à l’écran.</li>
                <li>• <strong>Direct Deal Express :</strong> réservez un emplacement précis (7 ou 30 jours) directement chez un site vérifié du Catalogue.</li>
                <li>• <strong>Sponsoring &amp; Forfait :</strong> visibilité exclusive sur un média local avec séquestre #ESC et libération du solde non dépensé.</li>
              </ul>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/50 p-4 space-y-1.5">
              <div className="font-extrabold text-slate-900 dark:text-white">
                4. Bouclier Anti-Bot &amp; Service Juridique
              </div>
              <ul className="space-y-1 text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                <li>• <strong>Trafic artificiel = 0 payé :</strong> bots headless, rafales (≥ 5 clics/10 min), VPN/datacenter et fuites WebRTC sont neutralisés.</li>
                <li>• <strong>Preuves SHA-256 :</strong> chaque impression/clic Web est traçable dans la Carte des Visites et le Registre Juridique.</li>
                <li>• <strong>Sanctions synchronisées :</strong> avertissement → gel gains → suspension (synchronisée compte + sites Web).</li>
              </ul>
            </div>
          </div>

          <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800/60 bg-emerald-50/50 dark:bg-emerald-950/30 p-4 text-xs space-y-2">
            <div className="font-extrabold text-emerald-950 dark:text-emerald-200 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                {role === 'publisher'
                  ? 'Parcours Éditeur — Ajouter depuis « Mes Canaux », configurer & augmenter votre palier'
                  : role === 'advertiser'
                  ? 'Parcours Annonceur — Lancer, filtrer par site Web sur la Carte & signer un Direct Deal'
                  : role === 'agency'
                  ? 'Parcours Agence — Acheter en Direct Deal, isoler la Carte par site & prouver le 0 bot'
                  : 'Manuel Admin — Modération Web, Sanctions synchronisées & Suivi Juridique'}
              </span>
            </div>
            <p className="text-slate-700 dark:text-slate-300 leading-relaxed">
              {role === 'publisher'
                ? 'Depuis « Mes Canaux → Ajouter un canal → Site Web / Blog », vous êtes guidé automatiquement vers l’espace Sites Web en 3 étapes (Domaine & Brand Safety → Vérification & Emplacement → Script /whatsads.js), puis vous revenez en 1 clic dans Mes Canaux où votre site vérifié apparaît synchronisé. Votre rémunération évolue selon votre palier qualité (Standard → Certifié → Premium) affiché exclusivement dans votre tableau de bord Sites Web. Les bonus XP Communauté et réductions de commission s’appliquent aussi sur vos revenus Web vérifiés !'
                : role === 'advertiser'
                ? 'Ouvrez le Catalogue Éditeurs et cochez le filtre « Site Web vérifié » pour repérer instantanément les médias compatibles avec votre thématique et ouverts aux Direct Deals Express. Sur votre Carte des Visites, utilisez les nouveaux filtres cliquables « Campagnes Sites Web » puis sélectionnez un site précis pour contrôler les visites uniques, les revisites, la ville/quartier et la colonne Bots bloqués (0 facturé). Un budget non consommé est intégralement restitué dès la clôture de campagne.'
                : role === 'agency'
                ? 'Combinez Statuts WhatsApp, TikTok et Sites Web vérifiés dans vos propositions clients 360°. Depuis la Carte des Visites Agence, filtrez par client, par type de campagne (« Réseaux Sociaux », « Campagnes Sites Web », « Smart Links & QR ») puis par site Web précis. Vous disposez d’une visibilité exclusive (avec Annonceurs et Admins) sur les preuves anti-VPN/WebRTC et les empreintes SHA-256 pour justifier chaque franc dépensé auprès de vos clients.'
                : 'Dans « Admin → Conformité & Sanctions → 6. Sites Web Sanctionnés », surveillez tous les domaines ayant déclenché des strikes anti-bot ou un gel de paiement et agissez en 1 clic (Avertir, Geler gains, Suspendre, Réhabiliter). Dans « Admin → Service Juridique & Forensique », les événements Web (/whatsads.js), les usurpations de domaine, les rafales de clics et les refus de modération sont désormais intégralement consignés : suspendre, bannir ou réactiver un compte synchronise automatiquement tous ses sites Web.'}
            </p>
            {onNavigateTab && (
              <div className="pt-1 flex flex-wrap gap-2">
                {role === 'publisher' && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('web_monetization')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold transition-colors"
                  >
                    <span>Ouvrir Mes Sites Web &amp; Scripts</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
                {(role === 'advertiser' || role === 'agency') && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab('marketplace')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-xs font-bold transition-colors"
                  >
                    <span>Voir les Sites Web vérifiés au Catalogue</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* CHAPTER 7: VITRINES & COMMERCE LOCAL (HUB DE CONVERSION & ROAS) */}
      {showSection('local_commerce') && (
        <section className="rounded-3xl border border-emerald-200 dark:border-emerald-800/60 bg-white dark:bg-slate-900 p-5 sm:p-6 space-y-5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="inline-flex items-center gap-1.5 text-xs font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                <Store className="w-4 h-4" />
                7. Hub de Conversion · Vitrines &amp; Commerce Local
              </div>
              <h3 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
                Aucunement concurrent du Social ou du Web : c’est votre moteur de vente &amp; de ROAS
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-3xl">
                Les campagnes <strong>Social</strong> et <strong>Sites Web</strong> apportent le trafic qualifié (<em>Acquisition</em>). Votre vitrine <strong>/vitrine/...</strong> transforme ces clics en commandes WhatsApp vérifiées avec code unique <span className="font-mono font-bold">[WA-XXXX]</span> (<em>Conversion &amp; Preuve de ROI</em>).
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/50 p-4 space-y-1.5">
              <div className="text-[11px] font-extrabold uppercase text-emerald-700 dark:text-emerald-400">1. Acquisition</div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">Campagnes Social &amp; Sites Web</div>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram ou bannières <span className="font-mono">/whatsads.js</span> attirent des prospects ciblés par ville et pays.
              </p>
            </div>
            <div className="rounded-2xl border border-emerald-300 dark:border-emerald-700/60 bg-emerald-50 dark:bg-emerald-950/30 p-4 space-y-1.5">
              <div className="text-[11px] font-extrabold uppercase text-emerald-700 dark:text-emerald-400">2. Conversion</div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">Vitrine /vitrine/:slug + Affiche QR</div>
              <p className="text-xs text-slate-700 dark:text-slate-200">
                Page SSR ultra-rapide (SEO Google prêt), catalogue relié au Studio Créa, commandes WhatsApp / devis et Pack Affiche Comptoir A5/A4 imprimable.
              </p>
            </div>
            <div className="rounded-2xl border border-sky-200 dark:border-sky-800/60 bg-sky-50 dark:bg-sky-950/30 p-4 space-y-1.5">
              <div className="text-[11px] font-extrabold uppercase text-sky-700 dark:text-sky-300">3. Preuve &amp; Croissance</div>
              <div className="text-sm font-bold text-slate-900 dark:text-white">Boucle Rentabilité &amp; Diffusion gratuite</div>
              <p className="text-xs text-slate-700 dark:text-slate-200">
                Chaque vente confirmée met à jour votre rentabilité réelle (chiffre d’affaires / dépense) par campagne. Votre vitrine profite aussi d’affichages gratuits sur les sites partenaires.
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/40 p-4 space-y-2">
            <div className="text-xs font-extrabold text-slate-900 dark:text-white">
              Ce que cela change concrètement pour votre rôle ({role === 'advertiser' ? 'Annonceur' : role === 'agency' ? 'Agence' : role === 'publisher' ? 'Éditeur' : 'Admin'})
            </div>
            <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
              {role === 'advertiser'
                ? 'Pas besoin de site e-commerce coûteux : créez votre vitrine en 2 minutes depuis le menu « Vitrines & Local » avec aperçu en direct Mobile/PC, ajoutez vos premiers produits, options (Taille, Couleur...) et règles de Livraison/Retrait dès le formulaire, puis importez vos visuels via le bouton « Média » (Upload ou Studio Créa). Vos clients commandent à l’unité ou via le Mini-Panier WhatsApp, vous validez les ventes par code commande client en 1 clic, suivez tout dans « Carte des Visites → Vitrines Locales », et activez l’Affiliation Locale en mode manuel ou automatique (taux affiché uniquement chez l’éditeur).'
                : role === 'agency'
                ? 'Accédez en 1 clic au menu « Vitrines & Local » de la barre latérale pour créer avec aperçu en direct Mobile/PC une vitrine SEO dédiée à chacun de vos clients (rattachée au sélecteur Client), avec produits rapides + options dès la création, paramètres Livraison/Retrait, bouton « Média » (Upload ou Studio Créa), Pack Affiche QR A5/A4, rentabilité réelle mesurée et suivi sur « Carte des Visites → Vitrines Locales ». Configurez l’affiliation locale (manuel ou auto portefeuille) en toute confidentialité.'
                : role === 'publisher'
                ? 'Dans « Mes Canaux → Affiliation Locale — Mes Vitrines & Commissions », retrouvez votre espace complet : code partenaire ?ref=PUB-XXXXXX, cartes des vitrines avec le taux de commission global et par produit (affiché uniquement dans votre espace Éditeur), consignes marchand, mode de paiement (manuel validé ou auto portefeuille), suivi de vos vues/clics/ventes/commissions et bouton « Carte de mon trafic » filtré sur votre lien.'
                : 'Supervisez l’ensemble des vitrines dans « Écosystème V2 → Vitrines Locales & Affiliation » : vérifiez les ventes confirmées par code commande, les vues bonus Fallback Web, activez/désactivez l’affiliation locale, ajustez le taux et choisissez pour chaque vitrine le mode de paiement des commissions (manuel validé ou automatique via portefeuille). Consultez également tout le trafic dans « Carte des Visites → Vitrines Locales ».'}
            </p>
            {onNavigateTab && (role === 'advertiser' || role === 'agency') && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onNavigateTab('local_commerce')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors cursor-pointer"
                >
                  <span>Ouvrir Vitrines &amp; Local maintenant</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
