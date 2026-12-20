import { useState } from 'react';
import {
  BookOpen,
  MousePointerClick,
  UserPlus,
  ShoppingBag,
  ShieldCheck,
  Sparkles,
  Eye,
  MessageCircle,
  Radio,
  Globe,
  CheckCircle2,
  Ban,
  ArrowRight,
  Layers,
  Scale,
  Users,
  Clock,
  RefreshCw,
  MapPin,
} from 'lucide-react';
import { useTheme } from '../lib/theme.ts';
import { useSiteConfig } from '../lib/siteConfig.ts';
import { formatSmartMoney } from '../lib/formatters.ts';
import type { BillingModel, ChannelType, UserRole } from '../types/whatsads.ts';

type GuidePerspective = 'advertiser' | 'publisher' | 'agency' | 'admin';

interface BillingModelsGuidePageProps {
  userRole?: UserRole | string;
}

interface ChannelDetail {
  id: ChannelType;
  label: string;
  shortLabel: string;
  formatSummary: string;
  viewsMechanism: string;
  clicksMechanism: string;
  cpmAllowed: boolean;
  cpmPolicyNote: string;
  recommendedModels: BillingModel[];
  concreteExample: {
    scenario: string;
    budget: string;
    outcome: string;
  };
  advantagesByRole: Record<GuidePerspective, string[]>;
}

const CHANNEL_DETAILS: ChannelDetail[] = [
  {
    id: 'whatsapp_status',
    label: 'Statut WhatsApp (Publication assistée & Protocole WhatsAds P3)',
    shortLabel: 'Statut WhatsApp',
    formatSummary: 'Visuel officiel attribué par WhatsAds ou vidéo courte (24h, renouvelable) accompagné d’un texte d’accroche et d’un lien d’action personnel.',
    viewsMechanism:
      'WhatsApp ne fournit aucune API publique permettant de lire automatiquement les vues d’un statut privé. Grâce au protocole WhatsAds Proof Intelligence, l’éditeur télécharge son visuel officiel et soumet aux jalons (T+6h, T+18h, T+24h) une capture originale associée à un code session éphémère. Les vues validées sont classées strictement en « Vues documentées (Niveau P3) » — jamais « vues certifiées » — afin de sécuriser le CPV ou le CPM encadré.',
    clicksMechanism:
      'Chaque contact qui appuie sur le lien tracké ou scanne le QR code du statut passe par notre redirection sécurisée (/t/...). Ces clics, contacts (CPL) et ventes (CPA) constituent la preuve d’interaction vérifiée de Niveau P4 après filtrage du trafic invalide.',
    cpmAllowed: true,
    cpmPolicyNote:
      'Sur Statut WhatsApp, le CPV (Coût par Vue Documentée) et le CPM encadré fonctionnent exclusivement sous séquestre WhatsAds P3 Escrow : seules les preuves originales validées (Décisions A/B) déclenchent la facturation incrémentale.',
    recommendedModels: ['CPC', 'CPV', 'CPD', 'FORFAIT', 'HYBRIDE', 'CPL', 'CPA'],
    concreteExample: {
      scenario: 'Campagne boutique e-commerce au Bénin en CPV WhatsAds P3 (plancher 2,5 XOF / vue documentée) avec budget de 25 000 XOF',
      budget: '25 000 XOF bloqués sous Reçu de Séquestre #ESC-…',
      outcome:
        '10 éditeurs publient le visuel officiel WhatsAds attribué et soumettent 3 captures originales horodatées : 10 000 vues documentées P3 validées (≥ 1 XOF net / vue reversé à l’éditeur) + clics P4 gratuits.',
    },
    advantagesByRole: {
      advertiser: [
        'Taux d’attention très élevé : vos publicités s’affichent dans le cercle de confiance des contacts de l’éditeur.',
        'En CPV ou CPM WhatsAds P3, vous ne payez que l’incrément de vues documentées ayant passé nos contrôles automatisés d’authenticité et de cohérence.',
        'Séparation honnête P1–P4 : vous visualisez séparément les publications déclarées (P1), preuves authentiques (P2), vues documentées (P3) et clics/ventes (P4).',
      ],
      publisher: [
        'Monétisez vos vues WhatsApp en CPV/CPM WhatsAds P3 ou vos clics/ventes en CPC/CPL/CPA sans aucune API complexe.',
        'Rémunération incrémentale directe dès validation automatique (Décisions A/B) et droit de recours en 1 clic si une preuve est mise en revue.',
        'Plus vos captures originales sont nettes, ponctuelles et cohérentes avec vos clics, plus votre indice de fiabilité ouvre l’accès aux campagnes premium.',
      ],
      agency: [
        'Déploiement local massif par ville, langue et tranche d’âge pour vos clients PME et grandes marques avec synthèse P1–P4 transparente.',
        'Protection contractuelle : aucun procédé interne de vérification ni capture privée n’est exposé hors conformité ; seul le niveau P1–P4 et les motifs généraux sont partagés.',
      ],
      admin: [
        'WhatsAds Control Room à coût API quasi nul ($0.00 local-first) : forensics binaire, vérification WhatsAds Mark et détection de collusion réservées aux administrateurs.',
        'Gel ciblé automatique par dossier (Décision D) sans bloquer le reste du portefeuille éditeur ou annonceur.',
      ],
    },
  },
  {
    id: 'whatsapp_channel',
    label: 'Chaîne WhatsApp',
    shortLabel: 'Chaîne WhatsApp',
    formatSummary: 'Diffusion de masse auprès d’abonnés opt-in d’une chaîne thématique avec lien cliquable intégré et aperçu riche.',
    viewsMechanism:
      'Les chaînes WhatsApp affichent publiquement le compteur de vues sous chaque message. L’éditeur rapporte ce compteur exact avec capture, et le modèle CPM (1 000 vues) est autorisé pour les campagnes de notoriété.',
    clicksMechanism:
      'Le lien d’action WhatsAds placé directement dans le message de la chaîne enregistre chaque clic unique, contact reçu ou commande confirmée en temps réel.',
    cpmAllowed: true,
    cpmPolicyNote:
      'Tous les modèles (CPC, CPL, CPA, FORFAIT, HYBRIDE et CPM aux 1 000 vues) sont autorisés sur les Chaînes WhatsApp.',
    recommendedModels: ['CPC', 'FORFAIT', 'CPM', 'HYBRIDE'],
    concreteExample: {
      scenario: 'Lancement d’application mobile via 5 Chaînes Tech/Emploi en mode Hybride ou Forfait',
      budget: '75 000 XOF réservés',
      outcome:
        '42 000 abonnés exposés, 1 400 clics qualifiés et suivi exact du coût par installation ou inscription.',
    },
    advantagesByRole: {
      advertiser: [
        'Audience thématique déjà abonnée (actualités, bons plans, emploi, sport, mode) avec fort volume de portée.',
        'Possibilité de choisir entre la performance pure (CPC/CPL/CPA) ou la visibilité de masse (Forfait/CPM).',
      ],
      publisher: [
        'Monétisation directe de vos abonnés sans perturber votre vie privée ni votre répertoire personnel.',
        'Éligible aux forfaits encadrés et aux bonus Hybrides grâce aux volumes élevés générés par les chaînes.',
      ],
      agency: [
        'Idéal pour les campagnes nationales de notoriété et les lancements produits à forte portée instantanée.',
      ],
      admin: [
        'Compteur de vues facilement vérifiable sur les captures de chaîne publique et filtrage anti-bot des clics.',
      ],
    },
  },
  {
    id: 'facebook',
    label: 'Facebook (Pages, Groupes & Stories)',
    shortLabel: 'Facebook',
    formatSummary: 'Publication sponsorisée sur Page créateur, Groupe local actif ou Story Facebook avec bouton d’action tracké.',
    viewsMechanism:
      'Les statistiques intégrées de la Page/Story permettent à l’éditeur de fournir la portée exacte (vues/impressions). Les modèles CPM et Forfait cohabitent avec CPC, CPL, CPA et Hybride.',
    clicksMechanism:
      'Le lien court WhatsAds placé en légende, commentaire épinglé ou sticker lien mesure les clics réels et filtre les clics automatisés.',
    cpmAllowed: true,
    cpmPolicyNote: 'Tous les modèles (CPC, CPL, CPA, FORFAIT, CPD, HYBRIDE, CPM) sont disponibles sur Facebook.',
    recommendedModels: ['CPC', 'CPD', 'CPL', 'CPA', 'FORFAIT'],
    concreteExample: {
      scenario: 'Campagne de génération de prospects immobiliers en CPL (Paiement par contact reçu)',
      budget: '100 000 XOF réservés',
      outcome:
        'L’annonceur paie uniquement les formulaires/contacts qualifiés reçus ; l’exposition sur les pages locales reste gratuite.',
    },
    advantagesByRole: {
      advertiser: [
        'Format idéal pour les descriptions détaillées, témoignages et formulaires de prise de contact (CPL/CPA).',
        'Suivi unifié dans WhatsAds sans avoir à gérer des comptes publicitaires complexes.',
      ],
      publisher: [
        'Rentabilisez vos pages communautaires et groupes locaux même avec des liens d’affiliation CPA ou CPL.',
      ],
      agency: [
        'Complément parfait au Statut WhatsApp pour élargir la couverture multi-canal sur un même budget client.',
      ],
      admin: [
        'Traçabilité complète du trafic provenant de Facebook dans la Carte des Visites et le funnel BI.',
      ],
    },
  },
  {
    id: 'instagram',
    label: 'Instagram (Stories & Bio / Reels)',
    shortLabel: 'Instagram',
    formatSummary: 'Story interactive avec sticker lien WhatsAds, Reel sponsorisé ou mise en avant produit visuelle.',
    viewsMechanism:
      'Instagram fournit le nombre exact de vues de Story ou de lectures Reel que l’éditeur peut joindre en capture justificative pour valider la portée et calculer le CTR.',
    clicksMechanism:
      'Le sticker lien ou lien en bio pointe vers votre lien court WhatsAds (/t/...), mesurant clics, prises de contact et ventes réalisées.',
    cpmAllowed: true,
    cpmPolicyNote: 'Tous les modèles (CPC, CPL, CPA, FORFAIT, HYBRIDE, CPM) sont pris en charge sur Instagram.',
    recommendedModels: ['HYBRIDE', 'FORFAIT', 'CPA', 'CPC'],
    concreteExample: {
      scenario: 'Marque de cosmétiques avec Micro-Créateurs en mode Hybride (Clic + Vente)',
      budget: '120 000 XOF réservés',
      outcome:
        'Les créateurs touchent un fixe par clic envoyé et une prime motivante sur chaque commande validée.',
    },
    advantagesByRole: {
      advertiser: [
        'Fort impact visuel pour la mode, la beauté, la restauration, le tourisme et le lifestyle.',
        'Le mode Hybride ou Forfait valorise la création de contenu tout en récompensant la conversion.',
      ],
      publisher: [
        'Valorisez votre statut Micro-Créateur ou Influenceur Certifié avec des tarifs majorés jusqu’à +30/+60 %.',
      ],
      agency: [
        'Combinaison fluide entre créateurs Instagram et relais WhatsApp pour maximiser le réachat.',
      ],
      admin: [
        'Vérification facilitée via captures d’Insights Instagram et suivi des conversions attribuées.',
      ],
    },
  },
  {
    id: 'tiktok',
    label: 'TikTok (Relais Vidéo, Brief Créateur UGC, Bio/QR & 1er Commentaire Épinglé)',
    shortLabel: 'TikTok',
    formatSummary:
      'Double mode au choix dès la création : « Vidéo prête (Relais) » ou « Brief Créateur (UGC) » (photos produit + consignes transformées en storyboard 3 scènes, avec sas Brouillon 24h optionnel), lien /t/... en bio, Sticker QR PNG transparent pour CapCut, 1er commentaire épinglé avec code unique et Pont WhatsApp pré-rempli.',
    viewsMechanism:
      'Via connexion OAuth autorisée (Display API v2) et relevés périodiques, WhatsAds collecte les compteurs TikTok rapportés (view_count, like_count, comment_count, share_count, follower_count) complétés par WhatsAds TikTok Mark et captures Analytics R2. Ces compteurs restent strictement libellés « Vues TikTok rapportées » (jamais certifiées comme spectateurs humains uniques).',
    clicksMechanism:
      'TikTok ne rendant pas les liens cliquables en description et bloquant l’épinglage automatique par API tierce, l’éditeur place son lien /t/... en bio, pose le Sticker QR PNG transparent et épingle manuellement son 1er commentaire avec son code unique (ex. AMIN-4F9A). Les clics bio/QR passent par WhatsAds Attribution (/t/...), le Pont WhatsApp pré-remplit le code créateur, et l’annonceur peut attribuer +1 client sur les acheteurs citant ce code en DM.',
    cpmAllowed: true,
    cpmPolicyNote:
      'Les campagnes CPV et CPM sur TikTok sont encadrées par le protocole WhatsAds TikTok Proof P3 : règlement strictement incrémental (delta entre deux relevés validés), contrôle antifraude local et plafonnement par le budget séquestre.',
    recommendedModels: ['FORFAIT', 'CPC', 'CPV', 'CPM', 'HYBRIDE', 'CPL', 'CPA'],
    concreteExample: {
      scenario: 'Campagne Brief Créateur (UGC) 20s avec pré-validation brouillon 24h, Sticker QR et code épinglé en 1er commentaire',
      budget: '90 000 XOF réservés sous Séquestre #ESC',
      outcome:
        'Les créateurs soumettent leurs brouillons vidéo avant publication (validés sous 24h), épinglent leur code en 1er commentaire et génèrent 45 000 vues documentées P3 + 820 clics/clients attribués.',
    },
    advantagesByRole: {
      advertiser: [
        'Deux façons de lancer : importez votre vidéo 9:16 prête, ou activez le Brief Créateur (UGC) avec photos produit, consignes et validation brouillon 24h avant mise en ligne.',
        'Double attribution des ventes : lien /t/... en bio + Pont WhatsApp pré-rempli + attribution manuelle (+1 client) lorsqu’un prospect cite le code du 1er commentaire.',
        'Séparation honnête des 3 couches : vues TikTok API rapportées, preuves R2/Mark et interactions WhatsAds Attribution (jamais fusionnées ni gonflées).',
      ],
      publisher: [
        'Un guide interactif automatique pas-à-pas (sans modal) s’affiche dès l’acceptation : Storyboard 3 scènes → Brouillon 24h (si requis) → Bio & Sticker PNG transparent → 1er commentaire prêt à copier & épingler.',
        'Protection créateur 24h : si l’annonceur ne répond pas dans les 24h après dépôt du brouillon, celui-ci est approuvé automatiquement.',
        'Monétisez vos vues documentées (CPV/CPM P3), vos vidéos au Forfait ou vos clics/clients code commentaire en Hybride.',
      ],
      agency: [
        'En Brief Créateur (UGC), la pré-validation 24h garantit une maîtrise totale de l’image de marque (brand-safety) avant publication sur TikTok.',
        'Cloisonnement strict des mandats OAuth client par client et rapports publics certifiés sans jamais exposer vos marges ni les stats privées de créateurs tiers.',
      ],
      admin: [
        'Supervision complète dans la WhatsAds Control Room (onglet Supervision TikTok) avec référentiel opérationnel équipe & partenaires.',
        'Contrôle unifié des comptes OAuth chiffrés AES-256-GCM, snapshots API delta P3, signaux TikTok Fraud AI, brouillons UGC et différence structurelle avec YouTube Power-Boost.',
      ],
    },
  },
  {
    id: 'youtube',
    label: 'YouTube Power-Boost (Vues ≥ 30s, Abonnés 30j & Actions Certifiées)',
    shortLabel: 'YouTube',
    formatSummary:
      'Promotion ciblée de vidéos YouTube, Shorts ou chaînes pour générer des vues qualifiées (≥ 30 secondes de lecture réelle) et des actions certifiées (Abonnements, Likes, Commentaires).',
    viewsMechanism:
      'Distinction stricte obligatoire : le CPV YouTube mesure exclusivement les vues sur la vidéo YouTube (Proof-of-Watch ≥ 30s) et n’est jamais lié aux vues sur le Statut WhatsApp. Chaque capture ou relevé passe par l’intégralité du moteur WhatsAds Proof P3 (SHA-256, dHash, anti-retouche IA et Control Room).',
    clicksMechanism:
      'Les clics vers votre offre en description YouTube ou QR Code sont suivis par WhatsAds Attribution (/t/...). Les actions d’abonnement (CPA) activent un verrou anti-triche de 30 jours : tout désabonnement dans les 30 jours entraîne une rétrogradation du Score de Confiance (-15 pts) et la récupération intégrale des gains.',
    cpmAllowed: true,
    cpmPolicyNote:
      'YouTube Power-Boost supporte CPV (≥ 30s sur vidéo YouTube uniquement), CPM P3, CPA (Abonnés verrouillés 30j / Ventes), CPL (Likes/Commentaires/Contacts), CPC, FORFAIT, HYBRIDE et CPD.',
    recommendedModels: ['CPV', 'CPA', 'HYBRIDE', 'CPC', 'FORFAIT'],
    concreteExample: {
      scenario: 'Lancement chaîne & vidéo produit en CPV YouTube P3 (≥ 30s) + Pack Abonnement verrouillé 30 jours',
      budget: '150 000 XOF bloqués sous Séquestre #ESC',
      outcome:
        'Vues vidéo YouTube ≥ 30s documentées P3 (indépendantes du Statut WhatsApp) + abonnements vérifiés sous verrou 30j avec récupération automatique en cas de désabonnement.',
    },
    advantagesByRole: {
      advertiser: [
        'Vues réelles sur YouTube ≥ 30s (le CPV YouTube ne compte jamais de vues Statut WhatsApp) et protection complète P1–P4.',
        'Garantie Anti-Triche 30 jours : si un utilisateur se désabonne avant 30 jours, ses gains sont automatiquement récupérés et son Score de Confiance est sanctionné.',
      ],
      publisher: [
        'Rémunération claire sur les campagnes YouTube terminées et validées (vues ≥ 30s, abonnements maintenus 30j, likes, clics).',
        'Suivi transparent de la date de déblocage du verrou 30 jours et des preuves P3 validées dans votre espace.',
      ],
      agency: [
        'Déploiement multi-pays pour vos clients créateurs, artistes, e-commerçants et marques lançant des vidéos ou chaînes YouTube.',
      ],
      admin: [
        'Supervision dédiée dans la Control Room (onglet YouTube Protection 30j) : contrôle Proof-of-Watch ≥ 30s, audits captures P3 et clawback comptable équilibré en 1 clic.',
      ],
    },
  },
  {
    id: 'telegram',
    label: 'Telegram (Canaux & Communautés)',
    shortLabel: 'Telegram',
    formatSummary: 'Message formaté avec bouton d’action cliquable directement sous le visuel dans les canaux Telegram.',
    viewsMechanism:
      'Telegram affiche automatiquement le compteur de vues en bas de chaque message publié. Ce volume sert d’indicateur de portée et de preuve transparente, et permet le CPM.',
    clicksMechanism:
      'Taux de clic élevé grâce aux boutons natifs sans friction ; chaque appui sur le bouton passe par le tracking WhatsAds.',
    cpmAllowed: true,
    cpmPolicyNote: 'Tous les modèles de facturation sont supportés sur les canaux Telegram.',
    recommendedModels: ['CPC', 'CPA', 'CPM', 'FORFAIT'],
    concreteExample: {
      scenario: 'Formation en ligne ou service SaaS promu sur des canaux Business/Tech en CPA ou CPC',
      budget: '60 000 XOF réservés',
      outcome: 'Audience tech réactive, fort CTR (4 % à 9 %) et mesure instantanée des inscriptions.',
    },
    advantagesByRole: {
      advertiser: [
        'Trafic très réactif pour les services numériques, formations, offres B2B et e-commerce.',
        'Compteur de vues public natif facilement vérifiable.',
      ],
      publisher: [
        'Intégration instantanée du lien tracké sur vos canaux existants et gains rapides en CPC/CPA/Forfait.',
      ],
      agency: [
        'Excellent levier pour cibler des niches précises (finance, tech, études, opportunités professionnelles).',
      ],
      admin: [
        'Filtrage rigoureux des bots automatisés souvent présents sur les réseaux messagerie.',
      ],
    },
  },
  {
    id: 'web_partner',
    label: 'Sites Web (/whatsads.js) & App SDK',
    shortLabel: 'Sites Web & SDK',
    formatSummary:
      'Tag universel Zero-CLS (< 4 Ko), bannières Image/Vidéo/Audio/Natif/Interstitiel, filtres Brand Safety choisis par l’éditeur et Direct Deals exclusifs.',
    viewsMechanism:
      'Mesure serveur en temps réel avec distinction entre impressions brutes, impressions réellement visibles (vCPM), visites uniques et revisites, scellées par empreinte SHA-256 dans Geo-Matrix Pro.',
    clicksMechanism:
      'Protection anti-bot, anti-VPN/datacenter, anti-fuite WebRTC et anti-usurpation de domaine : tout trafic artificiel est neutralisé et strictement facturé 0.',
    cpmAllowed: true,
    cpmPolicyNote: 'Compatible CPM, vCPM (vue réelle), CPC, CPV, CPL, CPA, Direct Deal Express, Sponsoring / Forfait et CPD.',
    recommendedModels: ['CPM', 'CPC', 'CPD', 'CPL', 'CPA'],
    concreteExample: {
      scenario: 'Test vCPM sur 5 sites médias vérifiés suivi d’un Direct Deal Express 30 jours sur le meilleur domaine',
      budget: '250 000 XOF réservés sous séquestre #ESC',
      outcome: 'Visibilité garantie sur des pages à forte lecture réelle, rapport Geo-Matrix Pro quartier par quartier et restitution du solde non dépensé à la clôture.',
    },
    advantagesByRole: {
      advertiser: [
        'Filtrez les sites vérifiés par catégorie Brand Safety, réservez en Direct Deal Express et ne payez jamais les bots (0 facturé).',
      ],
      publisher: [
        'Tag < 4 Ko sans ralentir votre SEO (Zero-CLS), contrôle total des thématiques acceptées et rémunération évolutive par palier qualité (Standard → Certifié → Premium).',
      ],
      agency: [
        'Pilotage unifié Réseaux Sociaux + Sites Web + Smart Links QR, avec rapports clients séparant chaque canal sans exposer vos marges.',
      ],
      admin: [
        'Bouclier Anti-Bot synchronisé avec le Service Juridique : strikes automatiques, gel des paiements, usurpations de domaine consignées et réhabilitation 1 clic.',
      ],
    },
  },
];

interface BillingModelDetail {
  code: BillingModel;
  title: string;
  subtitle: string;
  icon: typeof MousePointerClick;
  trigger: string;
  viewsRole: string;
  howItWorks: string;
  advertiserPros: string[];
  publisherPros: string[];
  agencyAdminNote: string;
  bestFor: string;
  whatsappStatusAllowed: boolean;
}

const BILLING_MODEL_DETAILS: BillingModelDetail[] = [
  {
    code: 'CPC',
    title: 'Paiement par clic (CPC)',
    subtitle: 'Facturation exacte à chaque visiteur réel envoyé vers votre offre',
    icon: MousePointerClick,
    trigger: '1 clic humain unique validé sur le lien/bouton d’action de la campagne (après filtrage anti-bot et dédoublonnage horaire).',
    viewsRole: 'Les vues obtenues (déclarées ou estimées) sont 100 % gratuites pour l’annonceur et servent à mesurer la notoriété et le CTR (Clics ÷ Vues).',
    howItWorks:
      'Le budget total est réservé dans le portefeuille de l’annonceur au lancement. Chaque fois qu’un spectateur clique sur le lien personnel de l’éditeur, le serveur vérifie que ce n’est ni un robot ni un clic répété abusif, puis débite le tarif CPC du budget réservé et crédite instantanément la part nette de l’éditeur.',
    advertiserPros: [
      'Vous ne payez jamais pour des contacts passifs qui regardent sans cliquer : la visibilité est gratuite.',
      'Maîtrise totale du budget : vous connaissez exactement le coût de chaque visiteur envoyé sur votre site ou WhatsApp.',
      'Protection anti-fraude intégrée : les rafales de clics et robots sont bloqués et jamais facturés.',
    ],
    publisherPros: [
      'Modèle simple et transparent : chaque clic réel généré est rémunéré immédiatement dans votre portefeuille.',
      'Fonctionne très bien dès que vous avez une audience réactive, même de taille moyenne.',
      'Aucun risque de dépendre du tunnel de vente final de l’annonceur.',
    ],
    agencyAdminNote:
      'Modèle recommandé par défaut sur Statut WhatsApp. Offre le meilleur équilibre entre volume d’éditeurs disponibles et coût maîtrisé pour les clients.',
    bestFor: 'Générer du trafic vers un site, un catalogue, un profil ou une discussion WhatsApp.',
    whatsappStatusAllowed: true,
  },
  {
    code: 'CPL',
    title: 'Paiement par contact reçu (CPL)',
    subtitle: 'Facturation uniquement lorsqu’un prospect laisse ses coordonnées',
    icon: UserPlus,
    trigger: '1 événement « lead » validé (formulaire rempli, prise de rendez-vous, inscription confirmée).',
    viewsRole: 'Les vues ET même les simples clics de curieux qui ne laissent pas leurs coordonnées ne sont pas facturés à l’annonceur.',
    howItWorks:
      'L’éditeur diffuse l’annonce avec son lien de suivi. Quand un visiteur clique puis soumet ses coordonnées sur la page de destination (remonté via le suivi de conversion / postback WhatsAds), le lead est validé et déclenche le paiement unitaire du CPL.',
    advertiserPros: [
      'Budget concentré à 100 % sur l’acquisition de vrais prospects exploitables (nom, téléphone, e-mail).',
      'Zéro dépense sur les clics non qualifiés ou les visiteurs qui quittent la page sans agir.',
      'Coût d’acquisition prospect connu et plafonné à l’avance.',
    ],
    publisherPros: [
      'Tarif par contact nettement supérieur à celui d’un simple clic.',
      'Valorise les créateurs et communautés de confiance dont l’audience passe facilement à l’action.',
    ],
    agencyAdminNote:
      'Idéal pour l’immobilier, l’éducation, les services B2B et la prise de rendez-vous. Nécessite un formulaire ou suivi de lead connecté côté client.',
    bestFor: 'Collecter des demandes de devis, inscriptions ou contacts qualifiés.',
    whatsappStatusAllowed: true,
  },
  {
    code: 'CPA',
    title: 'Paiement par vente réalisée (CPA)',
    subtitle: 'Facturation à la performance pure sur commande ou achat confirmé',
    icon: ShoppingBag,
    trigger: '1 événement « conversion / achat » validé via retour sécurisé (postback HMAC) de la boutique ou du système vendeur.',
    viewsRole: 'Toutes les vues, tous les clics et même les prospects indécis restent gratuits tant qu’aucune vente n’est finalisée.',
    howItWorks:
      'Le lien tracké associe la commande finale à l’éditeur d’origine. Dès que l’annonceur ou sa boutique confirme la transaction (paiement/commande validée), la plateforme prélève le montant CPA réservé pour rémunérer l’éditeur.',
    advertiserPros: [
      'Risque financier minimal : vous ne payez qu’après avoir généré une véritable vente.',
      'Retour sur investissement (ROI) mathématiquement garanti tant que votre marge couvre le CPA.',
      'Visibilité et trafic gratuits en bonus sur tout le réseau d’éditeurs.',
    ],
    publisherPros: [
      'La prime unitaire la plus élevée de tous les modèles WhatsAds.',
      'Très rentable pour les éditeurs influents capables de prescrire et convaincre leur audience d’acheter.',
    ],
    agencyAdminNote:
      'Exige une remontée fiable des ventes (postback API ou validation e-commerce) pour garantir l’équité envers les éditeurs.',
    bestFor: 'Boutiques e-commerce, produits à forte marge, abonnements et offres digitales.',
    whatsappStatusAllowed: true,
  },
  {
    code: 'FORFAIT',
    title: 'Forfait diffusion encadrée (FORFAIT)',
    subtitle: 'Prix fixe garanti pour une diffusion complète sur la durée prévue',
    icon: ShieldCheck,
    trigger: 'Acceptation de la mission + diffusion maintenue sur la durée convenue (avec preuve et complétion de campagne).',
    viewsRole: 'Les vues et clics sont mesurés et affichés dans les rapports pour contrôler l’impact réel de chaque diffuseur, sans modifier le prix fixé.',
    howItWorks:
      'L’annonceur alloue un montant fixe par créneau/éditeur. Le budget est bloqué en sécurité. L’éditeur publie le visuel pendant toute la durée prévue (avec renouvellement auto 24h si campagne multi-jours), déclare sa diffusion et ses vues. À la complétion, le montant forfaitaire réservé est versé à l’éditeur (net de commission).',
    advertiserPros: [
      'Coût fixe connu au franc près dès la création : aucune variation de budget possible.',
      'Parfait pour la notoriété, les événements locaux, ouvertures de boutique ou lancements de marque.',
      'Visibilité transparente sur les vues déclarées et clics obtenus pour évaluer chaque éditeur.',
    ],
    publisherPros: [
      'Revenu garanti dès lors que la diffusion encadrée est bien effectuée et justifiée.',
      'Valorise votre audience et votre temps de présence sur statut/chaîne, indépendamment du taux d’achat.',
    ],
    agencyAdminNote:
      'Très apprécié des agences pour vendre des packs de visibilité mensuels ou événementiels à prix prévisible pour leurs clients.',
    bestFor: 'Notoriété de marque, lancement produit, promotion d’événement local.',
    whatsappStatusAllowed: true,
  },
  {
    code: 'HYBRIDE',
    title: 'Modèle Hybride : Clic + Vente (HYBRIDE)',
    subtitle: 'Combine une base sécurisée au clic et un bonus à la vente réalisée',
    icon: Sparkles,
    trigger: '1 petit paiement à chaque clic validé + 1 prime complémentaire lorsqu’une vente est confirmée.',
    viewsRole: 'Les vues restent gratuites en visibilité et permettent de calculer l’efficacité de la création (CTR) et de la transformation.',
    howItWorks:
      'À chaque clic réel, une fraction modérée du budget récompense immédiatement l’éditeur pour le trafic envoyé. Lorsqu’un visiteur finalise un achat, une seconde écriture déclenche la prime de conversion.',
    advertiserPros: [
      'Attire beaucoup plus rapidement des éditeurs de qualité qu’un CPA pur, car leur effort au clic est reconnu.',
      'La majeure partie du budget reste orientée vers le chiffre d’affaires réel (ventes).',
    ],
    publisherPros: [
      'Double sécurité : vous gagnez déjà sur chaque clic envoyé et vous encaissez un gros bonus dès qu’une vente aboutit.',
      'Modèle le plus équilibré pour maximiser vos revenus sur des produits attractifs.',
    ],
    agencyAdminNote:
      'Idéal pour lancer de nouvelles offres e-commerce où les éditeurs veulent une garantie minimale tout en étant motivés par la vente.',
    bestFor: 'Lancements e-commerce, offres promotionnelles limitées et réseaux d’influenceurs.',
    whatsappStatusAllowed: true,
  },
  {
    code: 'CPV',
    title: 'Paiement par Vue Documentée & Vérifiée (CPV · 8 Canaux)',
    subtitle: 'Facturation à la vue sur les 8 canaux avec objectif collectif et clôture automatique à 100 %',
    icon: Eye,
    trigger: '1 vue documentée ou vérifiée incrémentale validée (Statut WA P3, TikTok API/Mark, YouTube ≥ 30s, Chaîne WA, Telegram, Meta ou Web). Volume minimum officiel : 1 000 vues.',
    viewsRole: 'Sur YouTube, le CPV porte exclusivement sur les vues de la vidéo YouTube (≥ 30s), sans aucun lien avec les vues du Statut WhatsApp. Sur tous les canaux, les vues cumulées alimentent l’objectif collectif jusqu’à la clôture automatique à 100 %.',
    howItWorks:
      'Sur Statut WhatsApp, l’éditeur publie le visuel officiel et soumet des captures originales aux jalons programmés. Sur TikTok, Telegram, Meta, Chaîne WA, YouTube (≥ 30s) et Web, les vues sont relevées via API, Proof-of-Watch ou suivi vérifié. Lorsqu’au moins 2 éditeurs participent, une réserve solidaire temporaire adaptative (65 % à 2 / 60 % à 3+, fenêtre de 12h–18h sur canaux API/Web et 18h–24h sur Statut WhatsApp selon la durée) évite qu’un seul compte consomme tout l’objectif ; dès 100 % atteints, la campagne se clôture automatiquement et chacun perçoit exactement ses vues validées jusqu’à la clôture.',
    advertiserPros: [
      'Vous payez strictement les vues validées incrémentalement : zéro double facturation et zéro dépassement après clôture auto à 100 %.',
      'Sur YouTube, le CPV finance uniquement des vues sur votre vidéo YouTube (≥ 30s), jamais des vues Statut WhatsApp.',
      'Transparence P1–P4 et diffusion diversifiée multi-éditeurs grâce à la Politique Anti-Monopole adaptative + Vague 2.',
    ],
    publisherPros: [
      'Monétisez directement votre audience sur chacun des 8 canaux (≥ 1 XOF net / vue selon palier) même sans clic.',
      'Rémunération exacte de toutes vos vues validées jusqu’à la clôture collective automatique à 100 %, sans faux espoir de surplus.',
    ],
    agencyAdminNote:
      'Protocole WhatsAds V1 unifié sur 8 canaux : contrôle P3/API + Politique Anti-Monopole adaptative (12h–24h en CPV/CPM) et clôture automatique atomique dès 100 % atteints.',
    bestFor: 'Notoriété mesurée, lancements de produits, campagnes multi-créateurs sur tous les canaux dès 1 000 vues.',
    whatsappStatusAllowed: true,
  },
  {
    code: 'CPM',
    title: 'Paiement pour 1 000 vues (CPM · 8 Canaux & Séquestre WhatsAds)',
    subtitle: 'Facturation par tranche de 1 000 vues sur les 8 canaux avec partage solidaire et clôture auto',
    icon: Eye,
    trigger: 'Impressions mesurées (Chaînes/Web/FB/IG/Telegram) ou vues documentées P3 / API sous séquestre WhatsAds (Statut WA, TikTok & YouTube). Volume minimum officiel : 1 000 vues.',
    viewsRole: 'La vue est ici l’unité facturée principale, complétée par le suivi des clics P4 et le compteur collectif temps réel vers la clôture automatique.',
    howItWorks:
      'Disponible sur les 8 canaux (sous protocole WhatsAds P3 Escrow sur Statut WhatsApp, TikTok et YouTube, et par suivi d’impressions/API sur Chaîne WhatsApp, Facebook, Instagram, Telegram et Sites Web via /whatsads.js), avec un minimum officiel de 1 000 vues et clôture automatique dès que les participants atteignent 100 % de l’objectif collectif. Côté Sites Web, les formats vCPM (visible ≥ 50 % pendant 1s), Direct Deals et Sponsoring suivent la grille de partage dynamique confidentielle (Standard / Certifié / Premium) avec remboursement automatique du séquestre non dépensé à la clôture.',
    advertiserPros: [
      'Notoriété massive à faible coût unitaire avec garantie de répartition multi-éditeurs (Anti-Monopole adaptatif 12h–24h + Vague 2).',
      'Arrêt automatique à 100 % de l’objectif : aucun centime ni vue supplémentaire n’est facturé au-delà du budget réservé.',
      'Sur Sites Web, seuls les événements validés (anti-bot, anti-VPN/WebRTC, SHA-256) sont facturés.',
    ],
    publisherPros: [
      'Monétise efficacement vos audiences Statut WhatsApp, TikTok, YouTube, Chaînes et sites Web (/whatsads.js < 4 Ko, zéro CLS), avec paiement consolidé directement dans Gains.',
    ],
    agencyAdminNote:
      'Pilotage homogène sur 8 canaux : protocole WhatsAds P3 Escrow là où l’API manque, suivi temps réel Geo-Matrix Pro & SHA-256 ailleurs, avec clôture automatique à 100 % et restitution de séquestre.',
    bestFor: 'Campagnes branding grand public à fort volume sur l’ensemble des 8 canaux WhatsAds.',
    whatsappStatusAllowed: true,
  },
  {
    code: 'CPD',
    title: 'Paiement par Jour de diffusion (CPD · Coût par Jour)',
    subtitle: 'Forfait journalier 24h déclenché automatiquement sur preuve de diffusion valide',
    icon: ShieldCheck,
    trigger: '1 journée complète de présence active (24h écoulées) validée par preuve de diffusion conforme (Statut WA ou API sociale).',
    viewsRole: 'Les vues documentées et clics générés durant la journée servent à valider la présence réelle sans plafonner les interactions bonus.',
    howItWorks:
      'L’annonceur réserve un budget multi-jours au tarif journalier CPD fixé par pays et canal (ex. dès 2 500 XOF/jour). Chaque tranche de 24 heures confirmée par une preuve valide libère automatiquement la rémunération nette garantie de l’éditeur.',
    advertiserPros: [
      'Visibilité continue multi-jours à coût journalier fixe connu d’avance, sans surprise d’enchères.',
      'Sécurité séquestre #ESC : une journée n’est réglée à l’éditeur que si sa preuve de diffusion est validée.',
    ],
    publisherPros: [
      'Rémunération journalière nette garantie pour chaque tranche de 24 heures complète validée.',
      'Idéal pour les campagnes hebdomadaires ou mensuelles récurrentes avec revenu quotidien prévisible.',
    ],
    agencyAdminNote:
      'Géré automatiquement par le moteur quotidien (processCampaignAutoRenewals) : aucune journée sans preuve conforme n’est débitée.',
    bestFor: 'Campagnes multi-jours, lancements commerciaux, promotions week-end et présence continue locale.',
    whatsappStatusAllowed: true,
  },
];

const ROLE_LABELS: Record<GuidePerspective, string> = {
  advertiser: 'Vue Annonceur',
  publisher: 'Vue Éditeur',
  agency: 'Vue Agence',
  admin: 'Vue Administrateur',
};

function normalizePerspective(role?: UserRole | string): GuidePerspective {
  if (role === 'publisher') return 'publisher';
  if (role === 'agency') return 'agency';
  if (role && (role.includes('admin') || ['financier', 'superviseur', 'moderator', 'analyst', 'support', 'compliance_officer'].includes(role))) {
    return 'admin';
  }
  return 'advertiser';
}

export function BillingModelsGuidePage({ userRole }: BillingModelsGuidePageProps) {
  const { isDark } = useTheme();
  const { pricing } = useSiteConfig();
  const [perspective, setPerspective] = useState<GuidePerspective>(() => normalizePerspective(userRole));
  const [selectedChannel, setSelectedChannel] = useState<ChannelType>('whatsapp_status');

  const formatGuideText = (raw: string): string => {
    const scaleXofAmount = (xof: number) =>
      formatSmartMoney(Math.round((xof / 25000) * pricing.sampleBudgetMinor), pricing.currency);
    return raw
      .replace(/au Bénin/g, `(${pricing.countryName})`)
      .replace(/2,5 XOF/g, pricing.formatted.minCpv)
      .replace(/1 XOF/g, pricing.formatted.minPublisherNetCpv)
      .replace(/2 500 XOF/g, pricing.formatted.minCpd)
      .replace(/25 000 XOF/g, pricing.formatted.sampleBudget)
      .replace(/(\d[\d\s\u00A0]*)\s*XOF/g, (_m, numStr) => {
        const parsed = Number(String(numStr).replace(/[\s\u00A0]/g, ''));
        return Number.isFinite(parsed) && parsed > 0 ? scaleXofAmount(parsed) : _m;
      });
  };

  const activeChannel = CHANNEL_DETAILS.find((c) => c.id === selectedChannel) || CHANNEL_DETAILS[0];

  const cardClass = `rounded-2xl border transition-colors ${
    isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
  }`;

  const mutedText = isDark ? 'text-slate-400' : 'text-slate-600';

  return (
    <div className="space-y-6 pb-8">
      {/* Top Editorial Header + Role Perspective Switcher */}
      <div className={`${cardClass} p-5 sm:p-6 space-y-5`}>
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex items-center gap-2 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
              <BookOpen className="w-4 h-4 shrink-0" />
              <span>Référentiel Officiel WhatsAds</span>
              <span aria-hidden="true">·</span>
              <span>Vues, Clics &amp; Facturation</span>
            </div>
            <h2 className="text-xl sm:text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white">
              Explication des modèles de facturation par canal de diffusion
            </h2>
            <p className={`text-xs sm:text-sm leading-relaxed ${mutedText}`}>
              Comprenez précisément comment les vues et les clics sont mesurés sur chaque canal, ce qui déclenche la
              rémunération de l’éditeur, ce que l’annonceur reçoit gratuitement en visibilité et les avantages de chaque
              modèle.
            </p>
          </div>

          <div
            className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-xl border shrink-0 ${
              isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-100 border-slate-200'
            }`}
            role="tablist"
            aria-label="Adapter l’explication selon le profil"
          >
            {(Object.keys(ROLE_LABELS) as GuidePerspective[]).map((roleKey) => {
              const active = perspective === roleKey;
              return (
                <button
                  key={roleKey}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setPerspective(roleKey)}
                  className={`px-3 py-2 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? isDark
                        ? 'bg-emerald-600 text-white shadow-xs'
                        : 'bg-white text-slate-900 shadow-xs'
                      : isDark
                      ? 'text-slate-400 hover:text-white'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {ROLE_LABELS[roleKey]}
                </button>
              );
            })}
          </div>
        </div>

        {/* Core Principle: Views vs Clicks & Escrow Budget */}
        <div
          className={`grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 border-t ${
            isDark ? 'border-slate-800' : 'border-slate-100'
          }`}
        >
          <div className="space-y-1">
            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Eye className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>1. Vues &amp; Preuves WhatsAds P1–P4</span>
            </div>
            <p className={`text-xs leading-relaxed ${mutedText}`}>
              WhatsAds distingue strictement P1 (déclaratif), P2 (authenticité média), P3 (vues documentées sur Statut
              WhatsApp, jamais qualifiées de « certifiées ») et P4 (clics, leads, ventes mesurés).
            </p>
          </div>

          <div className="space-y-1">
            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <MousePointerClick className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>2. Clics &amp; Actions (Mesure objective)</span>
            </div>
            <p className={`text-xs leading-relaxed ${mutedText}`}>
              Chaque éditeur dispose d’un lien court personnel et d’un QR code. Les clics sur le bouton d’action, contacts
              (CPL) et ventes (CPA) sont mesurés en temps réel après blocage des robots et clics répétés.
            </p>
          </div>

          <div className="space-y-1">
            <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>3. Objectif collectif &amp; Clôture auto à 100 %</span>
            </div>
            <p className={`text-xs leading-relaxed ${mutedText}`}>
              Le budget est bloqué en sécurité au lancement. Sur les 8 canaux, la Politique Anti-Monopole partage
              équitablement l’objectif entre éditeurs puis clôture l’annonce dès que 100 % est atteint, avec paiement exact
              jusqu’à la clôture.
            </p>
          </div>
        </div>
      </div>

      {/* Dedicated Anti-Monopoly, Collective Goal & Auto-Close Policy Section */}
      <section
        id="anti-monopoly-policy"
        className={`${cardClass} p-5 sm:p-6 space-y-5 border-amber-200/80 dark:border-amber-500/30`}
      >
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div className="space-y-1 max-w-3xl">
            <div className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-amber-400">
              <Scale className="w-4 h-4 shrink-0" />
              <span>Politique Anti-Monopole &amp; Équité Multi-Éditeurs · Active sur les 8 canaux</span>
            </div>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              Comment WhatsAds empêche un seul éditeur de tout consommer &amp; clôture à 100 %
            </h3>
            <p className={`text-xs leading-relaxed ${mutedText}`}>
              Que votre campagne soit en CPV, CPM, CPC, CPL, CPA, Hybride, Forfait ou CPD sur l’un des 8 canaux
              (Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram, Web), WhatsAds combine
              objectif collectif, fenêtre solidaire adaptative (6h–24h ; 0h en Forfait/CPD) et clôture automatique.
            </p>
          </div>
          <span className="font-mono text-[11px] font-bold px-3 py-1.5 rounded-xl bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:border-amber-500/30 shrink-0 self-start">
            65 % (2 éd.) · 60 % (3+ éd.) · Adaptatif 6h–24h · 100 % Auto-Close
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5 text-xs">
          <div
            className={`rounded-xl border p-4 space-y-1.5 ${
              isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50/80 border-slate-200'
            }`}
          >
            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Users className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>1. Objectif collectif &amp; Durée max</span>
            </div>
            <p className={`leading-relaxed ${mutedText}`}>
              Aucun quota individuel rigide. En CPV/CPM/CPC/CPL/CPA/Hybride, la durée (ex. 7j) est une date limite
              maximale : si 100 % du budget est atteint avant, l’annonce ferme automatiquement ; sinon le reliquat est
              protégé. (Utilisez CPD/Forfait pour répartir chaque jour.)
            </p>
          </div>

          <div
            className={`rounded-xl border p-4 space-y-1.5 ${
              isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50/80 border-slate-200'
            }`}
          >
            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Clock className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>2. Réserve solidaire adaptative</span>
            </div>
            <p className={`leading-relaxed ${mutedText}`}>
              Dès 2 éditeurs, le plus rapide plafonne temporairement à <strong>65 %</strong> (à 2) ou{' '}
              <strong>60 %</strong> (à 3+) : <strong>6h–12h</strong> en CPC/CPL/CPA/Hybride, <strong>12h–18h</strong>{' '}
              en CPV/CPM API/Web, <strong>18h–24h</strong> sur Statut WhatsApp, et <strong>0h</strong> en Forfait/CPD
              (allocation déjà dédiée). Un rappel prévient les confrères inactifs avant levée.
            </p>
          </div>

          <div
            className={`rounded-xl border p-4 space-y-1.5 ${
              isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50/80 border-slate-200'
            }`}
          >
            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <RefreshCw className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>3. Vague 2 &amp; Créneau raté</span>
            </div>
            <p className={`leading-relaxed ${mutedText}`}>
              Tout refus déclenche une invitation Vague 2. Sur Statut WhatsApp, <strong>0 capture = 0 F</strong> : un
              créneau raté peut être rattrapé par différentiel net au pointage suivant uniquement s’il est envoyé avant
              la clôture collective à 100 %.
            </p>
          </div>

          <div
            className={`rounded-xl border p-4 space-y-1.5 ${
              isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50/80 border-slate-200'
            }`}
          >
            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>4. Clôture auto à 100 %</span>
            </div>
            <p className={`leading-relaxed ${mutedText}`}>
              Dès que le cumul des participants atteint 100 % de l’objectif ou du budget, l’annonce se ferme
              automatiquement sur tous les canaux et chacun reçoit ses gains exacts jusqu’à la clôture.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
          <div
            className={`lg:col-span-7 rounded-xl border p-4 space-y-2 ${
              isDark ? 'bg-emerald-950/25 border-emerald-800/60' : 'bg-emerald-50/70 border-emerald-200'
            }`}
          >
            <div className="font-bold text-emerald-900 dark:text-emerald-300">
              Exemple concret : Campagne de 5 000 vues partagée entre 3 éditeurs (A, B, C)
            </div>
            <p className={`leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
              Même si l’Éditeur A réalise souvent 5 000 vues à lui seul, la présence de B et C active la fenêtre
              solidaire adaptative (ex. 18h sur Statut WhatsApp ≤ 3j, 24h sur ≥ 4j) : A peut d’abord valider jusqu’à{' '}
              <strong>60 % (3 000 vues)</strong>, laissant <strong>2 000 vues</strong> pour B et C. Dès que les preuves
              cumulées de A + B + C atteignent <strong>5 000 vues</strong>, la campagne se clôture automatiquement à
              100 % : pas de surplus non payé, pas de rumeur de bonus perdu. Et si B et C restent muets à l’issue de la
              fenêtre, le verrou se lève afin que l’annonceur obtienne bien ses 5 000 vues !
            </p>
          </div>

          <div
            className={`lg:col-span-5 rounded-xl border p-4 space-y-2 ${
              isDark ? 'bg-slate-950 border-slate-800' : 'bg-slate-50 border-slate-200'
            }`}
          >
            <div className="font-bold text-slate-900 dark:text-white">
              Ce que cela garantit pour votre profil ({ROLE_LABELS[perspective]})
            </div>
            <p className={`leading-relaxed ${mutedText}`}>
              {perspective === 'publisher'
                ? 'Vous gardez une part équitable face aux très gros comptes dès que ≥ 2 éditeurs participent. 0 capture validée = 0 F, mais si vous ratez un créneau, vous rattrapez vos vues cumulées au pointage suivant tant que la campagne n’est pas clôturée à 100 %.'
                : perspective === 'agency'
                ? 'Vos clients obtiennent une portée diversifiée sur plusieurs créateurs au lieu d’un seul point de diffusion, avec remplacement automatique Vague 2 en cas de refus et zéro risque de dépassement budgétaire grâce à la clôture à 100 %.'
                : perspective === 'admin'
                ? 'Moteur unifié sur 8 canaux (collectiveGoal.service, evidenceEngine, tiktok.proof, tracking.service, renewal.service) : matrice adaptative 0h–24h basée sur anti_monopoly_grace_hours (12h réf.), rappel inactivité mi-fenêtre, relance Vague 2 et clôture atomique.'
                : 'Votre annonce est diffusée par plusieurs éditeurs complémentaires au lieu d’être monopolisée par un seul compte, avec clôture anticipée dès 100 % du budget/objectif atteint sans jamais bloquer la livraison finale.'}
            </p>
          </div>
        </div>
      </section>

      {/* Section 1: Detailed Explanation by Diffusion Channel */}
      <div className={`${cardClass} p-5 sm:p-6 space-y-5`}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Radio className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Fonctionnement détaillé par canal de diffusion</span>
            </h3>
            <p className={`text-xs mt-0.5 ${mutedText}`}>
              Sélectionnez un canal pour voir comment se mesurent les vues, les clics et les avantages pour votre profil.
            </p>
          </div>
        </div>

        {/* Channel Selector Buttons */}
        <div className="flex flex-wrap gap-2">
          {CHANNEL_DETAILS.map((ch) => {
            const isSelected = ch.id === selectedChannel;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => setSelectedChannel(ch.id)}
                className={`px-3.5 py-2 rounded-xl border text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  isSelected
                    ? 'bg-emerald-600 border-emerald-600 text-white shadow-xs'
                    : isDark
                    ? 'bg-slate-950 border-slate-800 text-slate-300 hover:border-slate-700 hover:text-white'
                    : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                {ch.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Active Channel Deep-Dive Panel */}
        <div
          className={`rounded-2xl border p-4 sm:p-5 space-y-5 ${
            isDark ? 'bg-slate-950/70 border-slate-800' : 'bg-slate-50/70 border-slate-200'
          }`}
        >
          <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-3">
            <div className="space-y-1">
              <h4 className="text-base font-extrabold text-slate-900 dark:text-white">{activeChannel.label}</h4>
              <p className={`text-xs leading-relaxed ${mutedText}`}>{activeChannel.formatSummary}</p>
            </div>
            <div className="text-xs font-semibold shrink-0 flex items-center gap-1.5">
              {activeChannel.cpmAllowed ? (
                <span className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>Tous les modèles compatibles (CPD &amp; CPM inclus)</span>
                </span>
              ) : (
                <span className="text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                  <Ban className="w-4 h-4 shrink-0" />
                  <span>CPM bloqué par sécurité (5 modèles actifs)</span>
                </span>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
            <div
              className={`rounded-xl border p-4 space-y-1.5 ${
                isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Comment sont suivies les vues sur ce canal</span>
              </div>
              <p className={`leading-relaxed ${mutedText}`}>{activeChannel.viewsMechanism}</p>
            </div>

            <div
              className={`rounded-xl border p-4 space-y-1.5 ${
                isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                <MousePointerClick className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Comment sont mesurés les clics &amp; actions</span>
              </div>
              <p className={`leading-relaxed ${mutedText}`}>{activeChannel.clicksMechanism}</p>
            </div>
          </div>

          {/* Role-Specific Highlights & Concrete Example */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 text-xs">
            <div
              className={`lg:col-span-7 rounded-xl border p-4 space-y-2.5 ${
                isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-slate-200'
              }`}
            >
              <div className="font-bold text-slate-900 dark:text-white">
                Avantages clés sur {activeChannel.shortLabel} · {ROLE_LABELS[perspective]}
              </div>
              <ul className={`space-y-2 ${mutedText}`}>
                {activeChannel.advantagesByRole[perspective].map((adv, idx) => (
                  <li key={idx} className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{adv}</span>
                  </li>
                ))}
              </ul>
              <div
                className={`pt-2 border-t text-[11px] flex flex-wrap items-center gap-2 ${
                  isDark ? 'border-slate-800 text-slate-400' : 'border-slate-100 text-slate-500'
                }`}
              >
                <span className="font-semibold text-slate-800 dark:text-slate-200">Modèles recommandés :</span>
                <span>{activeChannel.recommendedModels.join(' · ')}</span>
              </div>
            </div>

            <div
              className={`lg:col-span-5 rounded-xl border p-4 space-y-2 ${
                isDark ? 'bg-emerald-950/30 border-emerald-800/60' : 'bg-emerald-50/60 border-emerald-200'
              }`}
            >
              <div className="font-bold text-emerald-900 dark:text-emerald-300 flex items-center gap-1.5">
                <MessageCircle className="w-4 h-4 shrink-0" />
                <span>Cas concret · {activeChannel.shortLabel}</span>
              </div>
              <div className="font-semibold text-slate-900 dark:text-white leading-snug">
                {formatGuideText(activeChannel.concreteExample.scenario)}
              </div>
              <div className="font-mono tabular-nums text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                {formatGuideText(activeChannel.concreteExample.budget)}
              </div>
              <p className={`leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                {formatGuideText(activeChannel.concreteExample.outcome)}
              </p>
              <p className={`text-[11px] pt-1 ${mutedText}`}>{activeChannel.cpmPolicyNote}</p>
            </div>
          </div>
        </div>
      </div>

      {/* Section 2: Detailed Breakdown of Each Billing Model & Advantages */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Layers className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Détail complet des 8 formats &amp; modèles de facturation (CPD inclus)</span>
            </h3>
            <p className={`text-xs mt-0.5 ${mutedText}`}>
              Chaque modèle précise l’événement qui déclenche le paiement, le niveau de preuve P1–P4 associé et ce qu’y
              gagnent l’Annonceur et l’Éditeur.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {BILLING_MODEL_DETAILS.map((model) => {
            const Icon = model.icon;
            return (
              <article key={model.code} className={`${cardClass} p-5 space-y-4 flex flex-col justify-between`}>
                <div className="space-y-3">
                  {/* Model Header */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <div
                        className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                          isDark
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                            : 'bg-emerald-50 border-emerald-200 text-emerald-700'
                        }`}
                      >
                        <Icon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug">
                          {model.title}
                        </h4>
                        <p className={`text-xs mt-0.5 ${mutedText}`}>{model.subtitle}</p>
                      </div>
                    </div>
                  </div>

                  {/* Metadata line (No pill clutter) */}
                  <div
                    className={`flex flex-wrap items-center gap-2 text-[11px] font-medium pb-3 border-b ${
                      isDark ? 'border-slate-800 text-slate-400' : 'border-slate-100 text-slate-500'
                    }`}
                  >
                    <span className="font-mono font-bold text-slate-800 dark:text-slate-200">{model.code}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {model.code === 'CPM'
                        ? 'Actif sur les 8 canaux (WhatsAds P3 Escrow sur WA/TikTok/YT · suivi auto sur Chaînes/Social/Web)'
                        : model.code === 'CPV'
                        ? 'Actif sur les 8 canaux · objectif collectif + clôture auto à 100 % (min. 1 000 vues)'
                        : 'Actif sur les 8 canaux · objectif collectif partagé + clôture auto à 100 %'}
                    </span>
                  </div>

                  {/* Trigger & Views */}
                  <div className="space-y-2 text-xs">
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">Déclencheur du paiement : </span>
                      <span className={mutedText}>{model.trigger}</span>
                    </div>
                    <div>
                      <span className="font-bold text-slate-900 dark:text-white">Place des vues : </span>
                      <span className={mutedText}>{model.viewsRole}</span>
                    </div>
                    <p className={`leading-relaxed pt-1 ${mutedText}`}>{formatGuideText(model.howItWorks)}</p>
                  </div>

                  {/* Highlighted Advantages: Advertiser vs Publisher */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 text-xs">
                    <div
                      className={`rounded-xl border p-3.5 space-y-2 ${
                        perspective === 'advertiser' || perspective === 'agency'
                          ? isDark
                            ? 'bg-emerald-950/30 border-emerald-700/60'
                            : 'bg-emerald-50/70 border-emerald-300'
                          : isDark
                          ? 'bg-slate-950/70 border-slate-800'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="font-bold text-slate-900 dark:text-white">Avantages Annonceur &amp; Agence</div>
                      <ul className={`space-y-1.5 ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                        {model.advertiserPros.map((pro, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <ArrowRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                            <span className="leading-snug">{pro}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    <div
                      className={`rounded-xl border p-3.5 space-y-2 ${
                        perspective === 'publisher'
                          ? isDark
                            ? 'bg-emerald-950/30 border-emerald-700/60'
                            : 'bg-emerald-50/70 border-emerald-300'
                          : isDark
                          ? 'bg-slate-950/70 border-slate-800'
                          : 'bg-slate-50 border-slate-200'
                      }`}
                    >
                      <div className="font-bold text-slate-900 dark:text-white">Avantages Éditeur</div>
                      <ul className={`space-y-1.5 ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>
                        {model.publisherPros.map((pro, i) => (
                          <li key={i} className="flex items-start gap-1.5">
                            <ArrowRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                            <span className="leading-snug">{pro}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>

                {/* Footer Guidance */}
                <div
                  className={`pt-3 border-t text-[11px] space-y-1 ${
                    isDark ? 'border-slate-800 text-slate-400' : 'border-slate-100 text-slate-600'
                  }`}
                >
                  <div>
                    <strong className="text-slate-900 dark:text-slate-200">Idéal pour :</strong> {model.bestFor}
                  </div>
                  {(perspective === 'agency' || perspective === 'admin') && (
                    <div>
                      <strong className="text-slate-900 dark:text-slate-200">Note pilotage :</strong>{' '}
                      {model.agencyAdminNote}
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>

        {/* Dedicated Web Ads Offers: vCPM, Direct Deal Express & Sponsoring */}
        <div
          className={`mt-5 rounded-2xl border p-5 space-y-4 ${
            isDark ? 'bg-slate-950/70 border-sky-800/60' : 'bg-sky-50/40 border-sky-200'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="text-[11px] font-extrabold uppercase tracking-wider text-sky-700 dark:text-sky-400">
                Offres &amp; Formats Spécifiques Sites Web (/whatsads.js)
              </div>
              <h4 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                vCPM (Vue réelle), Direct Deal Express &amp; Sponsoring Exclusif
              </h4>
            </div>
            <span className="px-2.5 py-1 rounded-lg bg-sky-600 text-white text-[10px] font-bold font-mono">
              Zero-CLS &lt; 4 Ko · SHA-256
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <div
              className={`rounded-xl border p-4 space-y-1.5 ${
                isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-sky-200/80'
              }`}
            >
              <div className="font-extrabold text-slate-900 dark:text-white">vCPM · Coût pour 1 000 vues visibles</div>
              <p className={`leading-relaxed ${mutedText}`}>
                Déclenché uniquement lorsque l’annonce est réellement affichée à l’écran chez un visiteur humain vérifié (anti-bot, anti-VPN, anti-fuite WebRTC). Idéal pour tester plusieurs sites médias en toute sécurité.
              </p>
            </div>
            <div
              className={`rounded-xl border p-4 space-y-1.5 ${
                isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-sky-200/80'
              }`}
            >
              <div className="font-extrabold text-slate-900 dark:text-white">Direct Deal Express · Emplacement réservé</div>
              <p className={`leading-relaxed ${mutedText}`}>
                Réservez en direct un emplacement précis (header, milieu d’article, mobile) sur un site vérifié du Catalogue Éditeurs pour 7 ou 30 jours, sous séquestre #ESC et suivi Geo-Matrix Pro dédié.
              </p>
            </div>
            <div
              className={`rounded-xl border p-4 space-y-1.5 ${
                isDark ? 'bg-slate-900 border-slate-800' : 'bg-white border-sky-200/80'
              }`}
            >
              <div className="font-extrabold text-slate-900 dark:text-white">Sponsoring &amp; Habillage exclusif</div>
              <p className={`leading-relaxed ${mutedText}`}>
                Associez votre marque à un média local ou thématique via un forfait exclusif. La rémunération éditeur évolue selon son palier qualité (Standard → Certifié → Premium) visible dans son espace authentifié.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Section 3: Cross-Channel Comparison Matrix */}
      <div className={`${cardClass} p-5 sm:p-6 space-y-4`}>
        <div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Globe className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Tableau récapitulatif : Disponibilité &amp; Bénéfices par canal</span>
          </h3>
          <p className={`text-xs mt-0.5 ${mutedText}`}>
            Comparez d’un coup d’œil ce qui déclenche la facturation et comment les vues complètent les clics sur tous
            les canaux.
          </p>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr
                className={`border-b ${
                  isDark ? 'border-slate-800 bg-slate-950/60 text-slate-300' : 'border-slate-200 bg-slate-50 text-slate-700'
                }`}
              >
                <th className="py-3 px-3 font-bold">Modèle</th>
                <th className="py-3 px-3 font-bold">Statut WA, TikTok &amp; YouTube</th>
                <th className="py-3 px-3 font-bold">Chaîne / Telegram / FB / IG / Web</th>
                <th className="py-3 px-3 font-bold">Vues obtenues</th>
                <th className="py-3 px-3 font-bold">Gain principal Annonceur</th>
                <th className="py-3 px-3 font-bold">Gain principal Éditeur</th>
              </tr>
            </thead>
            <tbody className={`divide-y ${isDark ? 'divide-slate-800' : 'divide-slate-100'}`}>
              <tr className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                <td className="py-3 px-3 font-mono font-bold text-slate-900 dark:text-white">CPC</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé</td>
                <td className={`py-3 px-3 ${mutedText}`}>100 % gratuites (preuve + CTR)</td>
                <td className={`py-3 px-3 ${mutedText}`}>Paie uniquement le trafic réel</td>
                <td className={`py-3 px-3 ${mutedText}`}>Payé à chaque clic validé</td>
              </tr>
              <tr className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                <td className="py-3 px-3 font-mono font-bold text-slate-900 dark:text-white">CPL</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé</td>
                <td className={`py-3 px-3 ${mutedText}`}>Vues &amp; clics curieux gratuits</td>
                <td className={`py-3 px-3 ${mutedText}`}>Paie uniquement les contacts reçus</td>
                <td className={`py-3 px-3 ${mutedText}`}>Tarif plus élevé par prospect</td>
              </tr>
              <tr className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                <td className="py-3 px-3 font-mono font-bold text-slate-900 dark:text-white">CPA</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé (Abonné YT 30j inclus)</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé</td>
                <td className={`py-3 px-3 ${mutedText}`}>Vues, clics &amp; leads gratuits</td>
                <td className={`py-3 px-3 ${mutedText}`}>Paie uniquement sur vente / abonné 30j</td>
                <td className={`py-3 px-3 ${mutedText}`}>Prime la plus forte par action</td>
              </tr>
              <tr className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                <td className="py-3 px-3 font-mono font-bold text-slate-900 dark:text-white">FORFAIT</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé</td>
                <td className={`py-3 px-3 ${mutedText}`}>Suivies pour contrôle d’impact</td>
                <td className={`py-3 px-3 ${mutedText}`}>Coût fixe &amp; visibilité garantie</td>
                <td className={`py-3 px-3 ${mutedText}`}>Montant garanti après diffusion</td>
              </tr>
              <tr className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                <td className="py-3 px-3 font-mono font-bold text-slate-900 dark:text-white">HYBRIDE</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé</td>
                <td className={`py-3 px-3 ${mutedText}`}>100 % gratuites (suivi CTR)</td>
                <td className={`py-3 px-3 ${mutedText}`}>Attire plus d’éditeurs + ROI vente</td>
                <td className={`py-3 px-3 ${mutedText}`}>Base au clic + bonus par vente</td>
              </tr>
              <tr className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                <td className="py-3 px-3 font-mono font-bold text-slate-900 dark:text-white">CPV (WhatsAds P3 / API)</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé WA, TikTok &amp; YT (≥ 30s vidéo)</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé (objectif collectif &amp; clôture 100 %)</td>
                <td className={`py-3 px-3 ${mutedText}`}>Vues P3 / API (min. 1 000 vues · YT ≠ Statut WA)</td>
                <td className={`py-3 px-3 ${mutedText}`}>Paie uniquement les vues prouvées · arrêt auto 100 %</td>
                <td className={`py-3 px-3 ${mutedText}`}>Monétise l’audience jusqu’à clôture collective</td>
              </tr>
              <tr className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                <td className="py-3 px-3 font-mono font-bold text-slate-900 dark:text-white">CPM</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">WhatsAds P3 sur WA, TikTok &amp; YT</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé (partage anti-monopole &amp; clôture 100 %)</td>
                <td className={`py-3 px-3 ${mutedText}`}>Tranche de 1 000 vues min. (plancher {pricing.formatted.minCpm})</td>
                <td className={`py-3 px-3 ${mutedText}`}>Notoriété massive multi-éditeurs à faible coût</td>
                <td className={`py-3 px-3 ${mutedText}`}>Rémunération nette dès {pricing.formatted.minPublisherNetCpv}/vue</td>
              </tr>
              <tr className={isDark ? 'hover:bg-slate-800/40' : 'hover:bg-slate-50'}>
                <td className="py-3 px-3 font-mono font-bold text-slate-900 dark:text-white">CPD (Par Jour)</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé (preuve 24h)</td>
                <td className="py-3 px-3 text-emerald-700 dark:text-emerald-400 font-semibold">Autorisé</td>
                <td className={`py-3 px-3 ${mutedText}`}>Vues &amp; clics mesurés sur 24h</td>
                <td className={`py-3 px-3 ${mutedText}`}>Présence journalière garantie sans enchère</td>
                <td className={`py-3 px-3 ${mutedText}`}>Tarif net journalier garanti</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      {/* Section 4: Cross-Border Currencies (Pays X / Pays Y) & Traffic Integrity */}
      <div className={`${cardClass} p-5 sm:p-6 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Facturation Pays X vs Ciblage International Pays Y &amp; Intégrité Anti-VPN</span>
          </h3>
          <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
            Payez chez vous · Diffusez partout
          </span>
        </div>
        <div className={`grid grid-cols-1 md:grid-cols-2 gap-4 text-xs ${mutedText}`}>
          <div className="space-y-1.5 leading-relaxed">
            <div className="font-bold text-slate-900 dark:text-white">
              Devise ancrée à votre pays (Pays X), diffusion dans tout pays (Pays Y)
            </div>
            <p>
              Votre devise de facturation et vos moyens de paiement locaux (Mobile Money, virement ou carte) restent toujours ceux de votre zone d’établissement (Pays X), même si vous ciblez un ou plusieurs marchés étrangers (Pays Y). Les tarifs planchers du marché ciblé sont convertis automatiquement dans votre devise de paiement, et les créateurs reçoivent leurs gains dans leur propre devise locale.
            </p>
          </div>
          <div className="space-y-1.5 leading-relaxed">
            <div className="font-bold text-slate-900 dark:text-white">
              Protection active contre les VPN, proxys et contournements
            </div>
            <p>
              {perspective === 'admin'
                ? 'Administration : La triangulation Geo-Truth et le verrouillage de facturation Pays X protègent la cohérence tarifaire tout en rejetant les clics/vues VPN/proxy avant crédit. Le règlement cross-border utilise une compensation à 2 jambes équilibrée dans le Grand Livre.'
                : 'WhatsAds lutte activement contre l’usage de VPN, de proxys et de trafic artificiel afin de protéger la tarification locale, les budgets annonceurs et les paiements des créateurs légitimes. Tout trafic non authentique est automatiquement rejeté.'}
            </p>
          </div>
        </div>
      </div>

      {/* Section 5: Geo-Matrix Pro Real-Time Cartography & Legal Spectator Traceability */}
      <div className={`${cardClass} p-5 sm:p-6 space-y-3`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <MapPin className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Cartographie Temps Réel (Geo-Matrix Pro) &amp; Traçabilité Juridique par Spectateur</span>
          </h3>
          <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
            Loupe HD · K-Anonymat · Preuve SHA-256
          </span>
        </div>
        <div className={`grid grid-cols-1 md:grid-cols-2 gap-4 text-xs ${mutedText}`}>
          <div className="space-y-1.5 leading-relaxed">
            <div className="font-bold text-slate-900 dark:text-white">
              Suivi hyper-local en direct sur tous les modèles (CPC, CPL, CPA, CPV, CPM, CPD, Forfait)
            </div>
            <p>
              Quel que soit le modèle choisi, la <strong>Carte des Visites en Direct</strong> suit chaque clic, vue ou scan QR en temps réel grâce au moteur adaptatif <strong>Geo-Matrix Pro</strong> : zoom haute résolution jusqu’aux avenues et quartiers phares, polygones de chaleur, anneaux d’isochrones (5–30 min) pour les commerces locaux et Passeport d’Audience certifié des éditeurs.
            </p>
          </div>
          <div className="space-y-1.5 leading-relaxed">
            <div className="font-bold text-slate-900 dark:text-white">
              Confidentialité K-anonymat &amp; journal forensique du Service Juridique
            </div>
            <p>
              {perspective === 'admin'
                ? 'Administration : La Carte des Visites permet de filtrer n’importe quel éditeur ou n’importe quelle campagne sans limite de liste. Chaque spectateur (validé ou rejeté) est automatiquement consigné avec ville, quartier, GPS, appareil et empreinte SHA-256 dans le Service Juridique pour justifier toute fraude.'
                : 'Les tableaux de bord protègent la vie privée des spectateurs par K-anonymat, tandis que le Service Juridique interne archive cryptographiquement (SHA-256) chaque événement et chaque tentative bloquée (VPN, proxy, bot, doublon) pour garantir une facturation à 0 F sur tout trafic invalide.'}
            </p>
          </div>
        </div>
      </div>

      {/* Section 6: Guide Officiel Complet — WhatsAds Studio Créa (8 Modules Hybrides : Moteur Interne & IA + Contrôles Admin) */}
      <div className={`${cardClass} p-5 sm:p-6 space-y-5`}>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3 border-slate-100 dark:border-slate-800">
          <div className="space-y-0.5">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Guide Officiel Complet — WhatsAds Studio Créa (Moteur Interne &amp; IA)</span>
            </h3>
            <p className={`text-xs ${mutedText}`}>
              Documentation détaillée des 8 modules opérationnels : outils 100 % internes (Zéro-Perte, 0 coût d’API externe), moteurs IA génératifs (FLUX, Gemini, Wan 2.1) et matrice de coûts &amp; limites Admin.
            </p>
          </div>
          <span className="font-mono text-[11px] font-bold px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
            8 Modules · Moteur Interne &amp; IA · Limites &amp; Coûts Admin
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 text-xs">
          {/* Module 1 */}
          <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-800/60 bg-emerald-50/30 dark:bg-emerald-950/20 p-4 space-y-2">
            <div className="font-extrabold text-slate-900 dark:text-white flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>Module 1 · Éditeur Photo &amp; Détourage Zéro-Perte</span>
              </span>
              <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-emerald-600 text-white">Moteur Interne</span>
            </div>
            <p className={`text-[11px] leading-relaxed ${mutedText}`}>
              En onglet <strong>Retouche &amp; Décor</strong>, choisissez librement entre notre moteur neuronal ONNX local + Sharp/Canvas (0 coût d’API externe) et le moteur <strong>IA FLUX</strong> (inpainting/décor créatif photoréaliste).
            </p>
            <ul className={`text-[11px] space-y-1 pl-3.5 list-disc leading-relaxed ${mutedText}`}>
              <li><strong>Recadrage Multi-Formats :</strong> ratios exacts <code>9:16</code> (Statut/TikTok), <code>1:1</code>, <code>4:3</code>, <code>4:5</code> (Insta/FB), <code>16:9</code> (YouTube) avec cadre glisser-déposer.</li>
              <li><strong>Cible Sujet (Focus Box) :</strong> encadrez l’article exact pour isoler le produit dans les décors chargés.</li>
              <li><strong>Pinceau Vert (Protéger) :</strong> verrouille au pixel près les zones fragiles (pattes, anses, étiquettes, bijoux).</li>
              <li><strong>Pinceau Rouge (Effacer) :</strong> supprime les zones parasites avec propagation intelligente selon la couleur locale.</li>
              <li><strong>Serrage &amp; Anti-Halo :</strong> affine la bordure (<code>-3</code> à <code>+3 px</code>) et neutralise la dominante couleur de l’ancien fond.</li>
              <li><strong>Ombre de contact &amp; Portrait Bokeh :</strong> ancre l’objet au sol ou floute élégamment le décor sans détourer.</li>
              <li><strong>Sélecteur d’ambiance en direct :</strong> testez instantanément sur damier transparent, blanc pur, noir ou sur le décor final réel.</li>
            </ul>
          </div>

          {/* Module 2 */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
            <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Layers className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Module 2 · Templates &amp; 7 Couleurs de Marque</span>
            </div>
            <p className={`text-[11px] leading-relaxed ${mutedText}`}>
              Adaptez chaque modèle ou annonce exactement à la charte graphique de votre entreprise ou de vos clients d’agence.
            </p>
            <ul className={`text-[11px] space-y-1 pl-3.5 list-disc leading-relaxed ${mutedText}`}>
              <li><strong>Contrôle intégral des 7 couleurs :</strong> Fond supérieur, Fond inférieur / dégradé, Cartes produits, Bouton d’action (CTA), Texte CTA, Titres principaux et Bordures/Badges.</li>
              <li><strong>Textes &amp; Accroches :</strong> nom de marque, slogan promotionnel, étiquette tarifaire formatée dans votre devise, appel à l’action et QR Code de redirection automatique.</li>
              <li><strong>Fidélité produit verrouillée :</strong> en modes Retouche HD, Shoot Studio, Nouveau Décor et Mannequin, l’image source de votre article est préservée sans hallucination de logo.</li>
              <li><strong>Optimiseur de Prompt Interne vs Coach Gemini :</strong> obtenez des briefs visuels structurés via le moteur interne ou via le coach IA avancé.</li>
            </ul>
          </div>

          {/* Module 3 */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
            <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Module 3 · 6 Décors Immersifs &amp; 6 Catalogues QR</span>
            </div>
            <p className={`text-[11px] leading-relaxed ${mutedText}`}>
              Composez des planches multi-produits (2 à 6 articles) dignes d’un studio haute couture en quelques secondes.
            </p>
            <ul className={`text-[11px] space-y-1 pl-3.5 list-disc leading-relaxed ${mutedText}`}>
              <li><strong>6 Décors Photoréalistes :</strong> Travertin &amp; Marbre doux, Obsidienne Luxe, Comptoir Culinaire, Verre Tech Néon, Lin Botanique Naturel et Bureau Exécutif.</li>
              <li><strong>6 Mises en page Catalogues :</strong> Grille Verre Moderne, Magazine Éditorial, Showcase Prestige, Bento Modulaire, Menu Gourmet et Mosaïque Promo.</li>
              <li><strong>QR Code intégré :</strong> liez votre catalogue directement à votre boutique, numéro WhatsApp ou lien de tracking <code>/t/...</code>.</li>
            </ul>
          </div>

          {/* Module 4 */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
            <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Radio className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Module 4 · Catalogue Musical Double Volet</span>
            </div>
            <p className={`text-[11px] leading-relaxed ${mutedText}`}>
              Sonorisez vos statuts WhatsApp, Reels et TikTok sans jamais subir de suppression audio ou de réclamation copyright.
            </p>
            <ul className={`text-[11px] space-y-1 pl-3.5 list-disc leading-relaxed ${mutedText}`}>
              <li><strong>Volet Instrumentales (Instru) :</strong> boucles rythmées afrobeat, trap, acoustique ou électro idéales en fond de voix off ou d’offre flash.</li>
              <li><strong>Volet Mélodies Complètes :</strong> compositions musicales riches et dynamiques calibrées pour capter l’attention sur mobile.</li>
              <li><strong>Filtres &amp; Synthèse :</strong> recherche par ambiance, tempo (BPM) et durée (8s à 30s) + ajout de pistes MP3 sur mesure par l’administrateur.</li>
              <li><strong>Licence Commerciale Perpétuelle :</strong> 100 % libre de droits sur WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram et Web.</li>
            </ul>
          </div>

          {/* Module 5 */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-2">
            <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Eye className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>Module 5 · Vidéo 2.5D &amp; Passerelle Campagnes</span>
            </div>
            <p className={`text-[11px] leading-relaxed ${mutedText}`}>
              Transformez n’importe quel visuel validé ou photo produit en spot vidéo MP4 prêt pour la diffusion mobile.
            </p>
            <ul className={`text-[11px] space-y-1 pl-3.5 list-disc leading-relaxed ${mutedText}`}>
              <li><strong>Mouvements Caméra 2.5D :</strong> zoom cinématique Ken Burns, travelling panoramique, flottement doux et transitions rythmées avec bande-son synchronisée.</li>
              <li><strong>Export MP4 &amp; Streaming HTTP Range :</strong> lecture instantanée sans attente sur connexion mobile 3G/4G.</li>
              <li><strong>Passerelle Directe 1 Clic :</strong> injecte immédiatement votre image ou vidéo dans le créateur de campagne avec aperçu en direct Statut WhatsApp, TikTok et YouTube.</li>
              <li><strong>Rétention 30 jours &amp; Cache Local :</strong> fichiers lourds stockés 30j sur Cloudflare R2/serveur avec vignette persistante dans votre bibliothèque Studio.</li>
            </ul>
          </div>

          {/* Contrôles Admin & Règles */}
          <div className="rounded-xl border border-indigo-200 dark:border-indigo-800/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-4 space-y-2">
            <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Scale className="w-4 h-4 text-indigo-600 shrink-0" />
              <span>Contrôles Admin : Limites &amp; Coûts Individuels et Groupés</span>
            </div>
            <p className={`text-[11px] leading-relaxed ${mutedText}`}>
              Même pour les moteurs 100 % internes (comme le détourage zéro-perte), l’administrateur dispose d’un pilotage complet :
            </p>
            <ul className={`text-[11px] space-y-1 pl-3.5 list-disc leading-relaxed ${mutedText}`}>
              <li><strong>Par fonctionnalité (individuel) :</strong> activation/désactivation, tarif unitaire (Gratuit 0 cr. ou N crédits) et <strong>limite mensuelle individuelle</strong> (<code>0 = illimité</code>, ex: max 30 détourages/mois).</li>
              <li><strong>Par groupe / famille :</strong> quota mensuel partagé sur toute une famille (Système Interne, Visuels IA, Catalogues &amp; Audio, Vidéo) + application de coût/limite en lot sur tout un groupe.</li>
              <li><strong>Packs &amp; Abonnements groupés :</strong> Packs 1, 10, 50 crédits et plans Starter/Pro (crédits mensuels + audio/vidéo 2.5D illimités) + cashback crédits dès lancement de campagne.</li>
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}
