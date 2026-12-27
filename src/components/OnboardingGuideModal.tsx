import { useState } from 'react';
import {
  X,
  ChevronRight,
  ChevronLeft,
  CheckCircle2,
  Sparkles,
  Megaphone,
  Share2,
  Wallet,
  ShieldCheck,
  TrendingUp,
  Smartphone,
  Eye,
  ArrowRight,
  Layers,
} from 'lucide-react';
import { apiRequest } from '../lib/api.ts';

export interface OnboardingGuideModalProps {
  role: string;
  userId?: string;
  userName?: string;
  isOpen: boolean;
  onClose: () => void;
  onCompleted?: () => void;
}

interface StepItem {
  id: string;
  badge: string;
  title: string;
  subtitle: string;
  illustrationIcon: typeof Megaphone;
  colorClass: string;
  bgLightClass: string;
  keyPoints: Array<{ label: string; detail: string }>;
  tipBox: string;
}

export function OnboardingGuideModal({
  role,
  userId,
  userName = 'Partenaire',
  isOpen,
  onClose,
  onCompleted,
}: OnboardingGuideModalProps) {
  const [currentStep, setCurrentStep] = useState(0);

  if (!isOpen) return null;

  const isPublisher = role === 'publisher' || role === 'creator' || role === 'influencer';
  const isAgency = role === 'agency';
  const roleLabel = isPublisher ? 'Créateur / Éditeur' : isAgency ? 'Agence & Régie' : 'Annonceur';

  const advertiserSteps: StepItem[] = [
    {
      id: 'adv_step_1',
      badge: 'Étape 1 sur 4',
      title: 'Sélectionnez vos Canaux & Formats',
      subtitle: 'Diffusez sur les réseaux les plus performants en Afrique et à l’international.',
      illustrationIcon: Megaphone,
      colorClass: 'text-emerald-500 dark:text-emerald-400',
      bgLightClass: 'bg-emerald-500/10 border-emerald-500/20',
      keyPoints: [
        {
          label: '8 Réseaux Puissants',
          detail: 'WhatsApp Status, Canaux WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram & Web Partenaire.',
        },
        {
          label: 'TikTok Relais vs Brief Créateur (UGC)',
          detail: 'Importez une vidéo 9:16 prête ou confiez vos photos + consignes aux créateurs (storyboard 3 scènes, brouillon 24h optionnel, 1er commentaire épinglé & Pont WhatsApp). Sur YouTube Power-Boost, vous boostez directement votre propre vidéo YouTube (≥ 30s).',
        },
        {
          label: 'Minimum Officiel 1 000 Vues',
          detail: 'En CPV (coût par vue) et CPM (coût par mille), le volume minimum est garanti à 1 000 vues certifiées.',
        },
        {
          label: 'Modèles à la Performance',
          detail: 'Choisissez entre CPV/CPM (visibilité), CPC (clics vers votre site), CPL (leads qualifiés) ou Forfaits journaliers.',
        },
      ],
      tipBox: 'Conseil stratégie : Pour une vente rapide au Bénin, Côte d’Ivoire ou Togo, combinez Statuts WhatsApp et TikTok Brief UGC !',
    },
    {
      id: 'adv_step_2',
      badge: 'Étape 2 sur 4',
      title: 'Rechargez votre Portefeuille WhatsAds',
      subtitle: 'Alimentez votre compte en toute sécurité avec vos moyens de paiement habituels.',
      illustrationIcon: Wallet,
      colorClass: 'text-blue-500 dark:text-blue-400',
      bgLightClass: 'bg-blue-500/10 border-blue-500/20',
      keyPoints: [
        {
          label: 'Mobile Money Instantané',
          detail: 'MTN Mobile Money, Moov Money, Orange Money, Wave : crédité en temps réel sur votre solde.',
        },
        {
          label: 'Cartes Bancaires Internationales',
          detail: 'Visa et Mastercard acceptées en XOF, EUR, CAD et devises majeures sans majoration injustifiée.',
        },
        {
          label: 'Protection Totale du Dépôt',
          detail: 'Votre budget reste sous séquestre sécurisé WhatsAds et n’est débité qu’au fur et à mesure des résultats réels certifiés.',
        },
      ],
      tipBox: 'Tarif plancher : Dès 2 500 FCFA pour vos 1 000 premières vues réelles en Afrique francophone.',
    },
    {
      id: 'adv_step_3',
      badge: 'Étape 3 sur 4',
      title: 'Configurez votre Ciblage Chirurgical',
      subtitle: 'Touchez exactement les personnes susceptibles d’acheter vos produits ou services.',
      illustrationIcon: Layers,
      colorClass: 'text-purple-500 dark:text-purple-400',
      bgLightClass: 'bg-purple-500/10 border-purple-500/20',
      keyPoints: [
        {
          label: 'Géolocalisation Précise',
          detail: 'Ciblez par pays (Bénin, Sénégal, Cameroun, France, etc.) et même par ville spécifique (Cotonou, Abidjan, Douala).',
        },
        {
          label: 'Âge, Genre & Intérêts',
          detail: 'Affinez selon les centres d’intérêt réels de vos prospects (Business, Mode, Tech, Beauté, Immobilier).',
        },
        {
          label: 'Lien de Redirection & Tracking',
          detail: 'WhatsAds génère automatiquement des liens traçables pour mesurer vos clics réels et vos conversions.',
        },
      ],
      tipBox: 'Optimisation : Utilisez un visuel net au format vertical (9:16 ou 4:5) avec un texte d’accroche court.',
    },
    {
      id: 'adv_step_4',
      badge: 'Étape 4 sur 4',
      title: 'Suivez vos Preuves & Résultats Certifiés',
      subtitle: 'Aucune fausse vue, aucun bot toléré : tout est validé scientifiquement.',
      illustrationIcon: ShieldCheck,
      colorClass: 'text-amber-500 dark:text-amber-400',
      bgLightClass: 'bg-amber-500/10 border-amber-500/20',
      keyPoints: [
        {
          label: 'Audits Anti-Fraude en Temps Réel',
          detail: 'Chaque diffusion par un créateur est soumise à nos algorithmes d’inspection avant d’être comptabilisée.',
        },
        {
          label: 'Tableau de Bord Transparent',
          detail: 'Consultez le nombre exact d’impressions, de clics uniques et le détail des publications de vos diffuseurs.',
        },
        {
          label: 'Assistance & Conseiller Intégré 24/7',
          detail: 'Notre conseiller intégré WhatsAds (100 % interne, sans API externe) et notre équipe support répondent à toutes vos questions en direct.',
        },
      ],
      tipBox: 'Félicitations ! Vous êtes prêt à lancer votre première campagne et booster votre chiffre d’affaires.',
    },
  ];

  const agencySteps: StepItem[] = [
    {
      id: 'ag_step_1',
      badge: 'Étape 1 sur 4',
      title: 'Structurez votre Organisation & Vos Marques',
      subtitle: 'Centralisez plusieurs comptes annonceurs depuis un cockpit unique.',
      illustrationIcon: Layers,
      colorClass: 'text-emerald-400',
      bgLightClass: 'bg-emerald-500/10 border-emerald-500/20',
      keyPoints: [
        {
          label: 'Fiches Clients Multi-Marques',
          detail: 'Ajoutez vos clients, séparez leurs budgets et pilotez chaque marque sans mélanger leurs performances.',
        },
        {
          label: 'Grille Tarifaire Agence',
          detail: 'Profitez des tarifs préférentiels agence tout en respectant le plancher officiel de 1 000 vues minimum en CPV/CPM.',
        },
        {
          label: 'Comptes Sociaux Cloisonnés par Client',
          detail: 'Connectez les mandats OAuth YouTube, TikTok ou Meta client par client : aucun mélange ni accès aux stats privées des créateurs tiers.',
        },
      ],
      tipBox: 'Conseil Agence : Renseignez le profil de votre société (registre, site web) pour inspirer une confiance immédiate.',
    },
    {
      id: 'ag_step_2',
      badge: 'Étape 2 sur 4',
      title: 'Pilotez les Campagnes & Briefs UGC',
      subtitle: 'Optimisez la rentabilité multi-canaux et protégez la marque de chaque client.',
      illustrationIcon: Megaphone,
      colorClass: 'text-blue-400',
      bgLightClass: 'bg-blue-500/10 border-blue-500/20',
      keyPoints: [
        {
          label: 'TikTok Brief UGC & Pré-validation 24h',
          detail: 'Activez le Brief Créateur + validation brouillon 24h pour approuver les vidéos avant publication, puis suivez les codes 1er commentaire (+1 client).',
        },
        {
          label: 'Séquestre & Multi-Devises',
          detail: 'Payez par Mobile Money ou carte bancaire avec protection totale du solde non consommé et rapports clients certifiés.',
        },
      ],
      tipBox: 'Testez toujours un duo WhatsApp + TikTok dès 1 000 vues pour prouver le ROI dès la première semaine.',
    },
    {
      id: 'ag_step_3',
      badge: 'Étape 3 sur 4',
      title: 'Partagez des Rapports Clients Certifiés',
      subtitle: 'Prouvez chaque vue et chaque clic en toute transparence.',
      illustrationIcon: ShieldCheck,
      colorClass: 'text-purple-400',
      bgLightClass: 'bg-purple-500/10 border-purple-500/20',
      keyPoints: [
        {
          label: 'Lien Rapport Client Temps Réel',
          detail: 'Générez un lien de reporting partageable en un clic pour rassurer vos clients sur leurs résultats vérifiés.',
        },
        {
          label: 'Anti-Fraude Certifié',
          detail: 'Chaque preuve soumise par les créateurs est auditée afin de protéger la réputation de votre agence.',
        },
      ],
      tipBox: 'Vos clients voient les performances réelles sans avoir besoin de créer un compte administrateur.',
    },
    {
      id: 'ag_step_4',
      badge: 'Étape 4 sur 4',
      title: 'Sécurité & Conseiller Dédié',
      subtitle: 'Protégez vos transactions financières et obtenez des réponses 24/7.',
      illustrationIcon: Wallet,
      colorClass: 'text-amber-400',
      bgLightClass: 'bg-amber-500/10 border-amber-500/20',
      keyPoints: [
        {
          label: 'Code PIN & Passkey FIDO2',
          detail: 'Activez votre Code PIN financier (0 SMS requis) et votre Passkey biométrique dans l’onglet Sécurité.',
        },
        {
          label: 'Conseiller WhatsAds + Relais Humain',
          detail: 'Utilisez le chat en bas à droite pour chiffrer vos devis ou demander un responsable en direct.',
        },
      ],
      tipBox: 'Votre espace Agence est prêt ! Créez votre premier client pour démarrer.',
    },
  ];

  const publisherSteps: StepItem[] = [
    {
      id: 'pub_step_1',
      badge: 'Étape 1 sur 4',
      title: 'Connectez vos Réseaux & Canaux',
      subtitle: 'Transformez vos vues quotidiennes en revenus réels et réguliers.',
      illustrationIcon: Smartphone,
      colorClass: 'text-emerald-500 dark:text-emerald-400',
      bgLightClass: 'bg-emerald-500/10 border-emerald-500/20',
      keyPoints: [
        {
          label: 'Ajoutez vos Profils',
          detail: 'Statuts WhatsApp, Canaux WhatsApp, comptes TikTok, Instagram, pages Facebook ou chaînes YouTube.',
        },
        {
          label: 'Calibrage de votre Audience',
          detail: 'Indiquez votre moyenne réelle de vues par publication pour recevoir des campagnes adaptées à votre taille.',
        },
        {
          label: 'Statut Créateur Certifié',
          detail: 'Plus vos statistiques sont régulières et vos preuves authentiques, plus vous montez en grade et gagnez par vue.',
        },
      ],
      tipBox: 'Bonne nouvelle : Même avec 100 ou 200 vues par statut, vous pouvez déjà monétiser votre audience dès aujourd’hui !',
    },
    {
      id: 'pub_step_2',
      badge: 'Étape 2 sur 4',
      title: 'Acceptez & Publiez les Campagnes',
      subtitle: 'Des marques sérieuses vous confient leurs visuels officiels.',
      illustrationIcon: Share2,
      colorClass: 'text-blue-500 dark:text-blue-400',
      bgLightClass: 'bg-blue-500/10 border-blue-500/20',
      keyPoints: [
        {
          label: 'Guide Interactif Automatique sur Chaque Mission',
          detail: 'Dès que vous acceptez une offre, un guide interactif pas-à-pas s’affiche directement sur la carte (sans fenêtre bloquante) pour vous indiquer exactement chaque action à faire.',
        },
        {
          label: 'TikTok (Relais, Brief UGC & 1er Commentaire)',
          detail: 'Selon le mode, suivez le storyboard 3 scènes, envoyez votre brouillon 24h si demandé, placez votre lien /t/... en bio + Sticker PNG, puis postez et épinglez manuellement le 1er commentaire avec votre code.',
        },
        {
          label: 'Statuts WhatsApp (20h–24h) & YouTube (≥ 30s / 30j)',
          detail: 'Sur WhatsApp, gardez le statut actif 20h à 24h. Sur YouTube Power-Boost, regardez ≥ 30s et maintenez tout abonnement au moins 30 jours.',
        },
      ],
      tipBox: 'Règle d’or : Suivez la « Prochaine action recommandée » affichée dans le guide interactif de votre mission pour ne jamais vous tromper.',
    },
    {
      id: 'pub_step_3',
      badge: 'Étape 3 sur 4',
      title: 'Soumettez vos Captures de Preuve',
      subtitle: 'Une capture nette avec le compteur de vues bien visible suffit.',
      illustrationIcon: Eye,
      colorClass: 'text-purple-500 dark:text-purple-400',
      bgLightClass: 'bg-purple-500/10 border-purple-500/20',
      keyPoints: [
        {
          label: 'Capture d’Écran Claire',
          detail: 'Prenez la capture montrant le nombre de vues atteint sur votre publication (l’icône d’œil et le compteur).',
        },
        {
          label: 'Validation Express',
          detail: 'Téléversez la capture dans votre tableau de bord. Nos vérifications certifient automatiquement votre score.',
        },
        {
          label: 'Tolérance Zéro Triche',
          detail: 'N’utilisez aucun logiciel de retouche (Photoshop, filtres) : les images retouchées sont rejetées pour protéger le réseau.',
        },
      ],
      tipBox: 'Astuce : Faites la capture quelques heures avant l’expiration de votre statut pour capter le plus grand nombre de vues possible !',
    },
    {
      id: 'pub_step_4',
      badge: 'Étape 4 sur 4',
      title: 'Retirez vos Gains Immédiatement',
      subtitle: 'Votre argent vous appartient : retirez-le sur votre compte Mobile Money.',
      illustrationIcon: TrendingUp,
      colorClass: 'text-amber-500 dark:text-amber-400',
      bgLightClass: 'bg-amber-500/10 border-amber-500/20',
      keyPoints: [
        {
          label: 'Seuil Ultra Accessible',
          detail: 'Retrait disponible dès seulement 500 FCFA pour nos créateurs pionniers inscrits (puis 2 500 FCFA standard).',
        },
        {
          label: 'Paiement Direct Mobile Money',
          detail: 'Versement rapide sur votre numéro MTN, Moov, Orange Money ou Wave sans démarches compliquées.',
        },
        {
          label: 'Programme de Parrainage Actif',
          detail: 'Invitez d’autres créateurs ou des annonceurs avec votre lien unique pour toucher des commissions passives régulières.',
        },
      ],
      tipBox: 'Bravo ! Vous êtes prêt à commencer. Votre tableau de bord vous attend pour vos premières missions.',
    },
  ];

  const defaultSteps = isPublisher ? publisherSteps : isAgency ? agencySteps : advertiserSteps;
  const step = defaultSteps[currentStep] || defaultSteps[0];
  const isLast = currentStep === defaultSteps.length - 1;

  const markPersisted = async () => {
    try {
      window.localStorage.removeItem('whatsads_just_registered');
      if (userId) {
        window.localStorage.setItem(`whatsads_onboarding_completed_${userId}`, '1');
      } else {
        window.localStorage.setItem('whatsads_onboarding_completed', '1');
      }
    } catch {}

    if (userId) {
      try {
        await apiRequest('/api/v1/auth/onboarding-complete', { method: 'POST' });
      } catch {}
    }
    onCompleted?.();
  };

  const handleFinish = async () => {
    await markPersisted();
    onClose();
  };

  const handleSkip = () => {
    void markPersisted();
    onClose();
  };

  const StepIcon = step.illustrationIcon;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="onboarding-guide-title"
      className="fixed inset-0 z-[120] flex items-center justify-center p-3 sm:p-5 overflow-y-auto animate-in fade-in duration-200"
    >
      {/* Semi-transparent backdrop with modern blur */}
      <div
        onClick={handleSkip}
        className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm transition-opacity"
      />

      {/* Main Glassmorphic Modal Box */}
      <div className="relative w-full max-w-2xl bg-slate-900/90 dark:bg-slate-900/90 backdrop-blur-xl border border-slate-700/60 rounded-3xl shadow-2xl text-slate-100 overflow-hidden z-10 flex flex-col max-h-[92vh]">
        {/* Top Header Bar */}
        <div className="px-6 py-4 border-b border-slate-800/80 flex items-center justify-between bg-slate-900/60">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-400">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  Guide d’Accueil WhatsAds
                </span>
                <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-slate-800 text-slate-300 border border-slate-700">
                  {roleLabel}
                </span>
              </div>
              <p className="text-xs text-slate-400">
                Bienvenue {userName ? `, ${userName}` : ''} • Suivez ces étapes claires pour bien démarrer
              </p>
            </div>
          </div>

          <button
            onClick={handleSkip}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
            title="Fermer le guide"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Modal Body / Scrollable Content */}
        <div className="px-6 py-6 overflow-y-auto flex-1 space-y-6">
          {/* Progress Indicator */}
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-400">{step.badge}</span>
            <div className="flex items-center gap-1.5">
              {defaultSteps.map((s, idx) => (
                <button
                  key={s.id}
                  onClick={() => setCurrentStep(idx)}
                  className={`h-2 rounded-full transition-all duration-300 ${
                    idx === currentStep
                      ? 'w-8 bg-emerald-500'
                      : idx < currentStep
                      ? 'w-3 bg-emerald-700'
                      : 'w-2 bg-slate-700'
                  }`}
                  title={`Étape ${idx + 1}`}
                />
              ))}
            </div>
          </div>

          {/* Hero Step Presentation */}
          <div className={`p-5 rounded-2xl border ${step.bgLightClass} transition-all`}>
            <div className="flex items-start gap-4">
              <div
                className={`h-12 w-12 rounded-2xl bg-slate-900 border border-slate-700/80 flex items-center justify-center shrink-0 shadow-md ${step.colorClass}`}
              >
                <StepIcon className="h-6 w-6" />
              </div>
              <div className="flex-1">
                <h3 id="onboarding-guide-title" className="text-lg font-bold text-white tracking-tight">
                  {step.title}
                </h3>
                <p className="text-sm text-slate-300 mt-1 leading-relaxed">
                  {step.subtitle}
                </p>
              </div>
            </div>
          </div>

          {/* Key Bullet Points (No fluff, clear, informative) */}
          <div className="space-y-3">
            {step.keyPoints.map((pt, i) => (
              <div
                key={i}
                className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-800/40 border border-slate-800 hover:border-slate-700/80 transition-colors"
              >
                <div className="mt-0.5 text-emerald-400 shrink-0">
                  <CheckCircle2 className="h-4 w-4" />
                </div>
                <div className="text-xs sm:text-sm">
                  <strong className="text-white font-semibold block">{pt.label}</strong>
                  <span className="text-slate-300 leading-relaxed">{pt.detail}</span>
                </div>
              </div>
            ))}
          </div>

          {/* Pro Tip Highlight Box */}
          <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-200/90 flex items-start gap-2.5">
            <span className="font-bold text-amber-400 shrink-0 uppercase tracking-wide text-[10px] mt-0.5 px-1.5 py-0.5 bg-amber-500/20 rounded">
              Astuce
            </span>
            <p className="leading-relaxed">{step.tipBox}</p>
          </div>
        </div>

        {/* Modal Footer Controls */}
        <div className="px-6 py-4 border-t border-slate-800/80 bg-slate-900/80 flex items-center justify-between gap-3">
          <button
            onClick={handleSkip}
            className="text-xs text-slate-400 hover:text-slate-200 transition-colors px-3 py-2 rounded-lg hover:bg-slate-800"
          >
            Passer le guide
          </button>

          <div className="flex items-center gap-2">
            {currentStep > 0 && (
              <button
                onClick={() => setCurrentStep((c) => c - 1)}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold bg-slate-800 text-slate-200 hover:bg-slate-700 border border-slate-700 transition-colors"
              >
                <ChevronLeft className="h-4 w-4" />
                Précédent
              </button>
            )}

            {!isLast ? (
              <button
                onClick={() => setCurrentStep((c) => c + 1)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-semibold bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-950 transition-all active:scale-95"
              >
                Suivant
                <ChevronRight className="h-4 w-4" />
              </button>
            ) : (
              <button
                onClick={handleFinish}
                className="inline-flex items-center gap-2 px-6 py-2.5 rounded-xl text-xs font-bold bg-gradient-to-r from-emerald-600 to-teal-500 hover:from-emerald-500 hover:to-teal-400 text-white shadow-xl shadow-emerald-950 transition-all active:scale-95"
              >
                <CheckCircle2 className="h-4 w-4" />
                J’ai compris, c’est parti !
                <ArrowRight className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
