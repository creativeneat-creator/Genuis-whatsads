import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  BadgeCheck,
  Ban,
  BookOpen,
  Building2,
  CheckCircle2,
  Clock,
  CreditCard,
  Database,
  Eye,
  FileCheck2,
  FileText,
  Globe,
  KeyRound,
  Lock,
  Mail,
  Megaphone,
  Scale,
  Server,
  Share2,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Sparkles,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react';
import type { AppLanguage } from '../lib/i18n.ts';
import { useSiteConfig } from '../lib/siteConfig.ts';
import { LanguageSwitcher } from './LanguageSwitcher.tsx';
import { ThemeSwitcher } from './ThemeSwitcher.tsx';
import { BrandLogo } from './BrandLogo.tsx';

export type LegalDocTab = 'privacy' | 'terms';
export type LegalRoleSection = 'all' | 'publisher' | 'advertiser' | 'agency';

interface LegalPagesProps {
  activeDoc: LegalDocTab;
  initialRoleSection?: LegalRoleSection;
  language: AppLanguage;
  isAutoLanguage?: boolean;
  onLanguageChange: (lang: AppLanguage, autoMode?: boolean) => void;
  onSwitchDoc: (doc: LegalDocTab) => void;
  onBack: () => void;
  backLabel?: string;
  onOpenAuth: (mode: 'login' | 'register', role?: 'advertiser' | 'publisher' | 'agency') => void;
  onOpenContact?: () => void;
  onOpenAbout?: () => void;
}

const PRIVACY_HERO_IMG = '/src/assets/images/legal_privacy_shield_1795449607075.jpg';
const TERMS_HERO_IMG = '/src/assets/images/legal_terms_partners_1795449606394.jpg';

const PRIVACY_ARTICLES = [
  {
    id: 'responsable',
    num: '01',
    icon: Building2,
    title: 'Responsable de traitement & champ d’application',
    summary: 'WhatsAds est opéré par le Groupe Genuis Box pour les annonceurs, éditeurs et agences.',
    bullets: [
      'La présente Politique de Confidentialité décrit la manière dont WhatsAds (une plateforme du Groupe Genuis Box) collecte, utilise, protège et conserve vos données personnelles sur le site web, les tableaux de bord professionnels et les applications mobiles associées.',
      'Elle s’applique à l’ensemble des utilisateurs : Annonceurs, Éditeurs & Influenceurs, Agences partenaires, Visiteurs de liens de suivi publicitaire et destinataires de rapports clients partagés.',
      'En créant un compte ou en utilisant nos services, vous reconnaissez avoir pris connaissance des engagements décrits ci-dessous.',
    ],
  },
  {
    id: 'donnees-collectees',
    num: '02',
    icon: Database,
    title: 'Données personnelles collectées par profil',
    summary: 'Seules les informations strictement nécessaires à la diffusion, aux paiements et à la sécurité sont collectées.',
    bullets: [
      'Données d’identité et de compte : nom complet, adresse e-mail personnelle ou professionnelle, numéro de téléphone mobile, pays parmi plus de 195 États et indicatifs internationaux, devise principale et raison sociale ou nom public de canal.',
      'Données Éditeurs & Influenceurs : type de canal (Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram, Web), catégorie de contenu, langue d’audience, créneaux horaires de publication, preuves de statut ou Proof-of-Watch YouTube et coordonnées de versement.',
      'Données Annonceurs & Agences : créations publicitaires (visuels, vidéos, URL YouTube/TikTok, textes, liens de destination), budgets engagés, coordonnées des clients gérés par une agence (nom, contact, plafond budgétaire et mode de facturation).',
      'Données financières & sécurité des comptes : historique complet des mouvements du Grand Livre à double entrée (dépôts, séquestres, gains validés, récupérations anti-triche 30j, litiges ciblés, demandes de retrait), ainsi que les éléments de sécurisation de vos accès, sans jamais stocker en clair vos mots de passe, numéros complets de carte bancaire ou codes secrets Mobile Money.',
    ],
  },
  {
    id: 'repertoire-whatsapp',
    num: '03',
    icon: Smartphone,
    title: 'Protection absolue du répertoire et calibrage d’audience WhatsApp',
    summary: 'Aucun numéro de téléphone individuel de vos contacts ne quitte votre appareil ni n’est revendu.',
    highlight: true,
    bullets: [
      'Principe de confidentialité par conception : lors du calibrage d’audience WhatsApp, l’outil analyse uniquement des préfixes téléphoniques et des compteurs géographiques agrégés.',
      'Aucun nom de contact, aucune photo de profil, aucune conversation et aucun numéro de téléphone individuel de votre carnet d’adresses n’est jamais lu en clair par un annonceur, transmis à un tiers ou exposé dans la Marketplace.',
      'Seuil minimum de confidentialité : les statistiques par pays, région ou ville ne sont affichées et exploitables pour le ciblage publicitaire que lorsque les volumes atteignent le seuil minimal d’anonymisation défini par la plateforme.',
      'Preuves WhatsAds P3 & captures de vues WhatsApp : lors de la soumission de captures justificatives, WhatsAds vérifie uniquement la conformité technique du média et le compteur de vues déclaré. Aucun numéro de téléphone des spectateurs, aucune liste de contacts ayant vu le statut, aucune conversation WhatsApp privée ni géolocalisation GPS en arrière-plan ne sont jamais collectés. Les captures brutes sont stockées sous chiffrement et purgées automatiquement après 30 jours (hors dossier contentieux actif).',
    ],
  },
  {
    id: 'finalites',
    num: '04',
    icon: FileCheck2,
    title: 'Finalités du traitement & bases légales',
    summary: 'Chaque traitement repose sur l’exécution du service, la sécurité anti-fraude ou votre consentement.',
    bullets: [
      'Exécution contractuelle : création de votre espace, mise en relation entre Annonceurs, Agences et Éditeurs, suivi des campagnes, calcul des commissions et exécution des paiements multi-devises (XOF, XAF, EUR, USD, CAD, GBP, MAD, NGN, GHS).',
      'Intérêt légitime & lutte contre la fraude : détection en temps réel des clics automatisés, bots, rafales suspectes, fermes à clics et tentatives d’usurpation afin de protéger les budgets des Annonceurs et la rémunération honnête des Éditeurs.',
      'Obligations légales & comptables : conservation des écritures financières auditables (Grand Livre), prévention du blanchiment et gestion des réclamations ou litiges ciblés.',
      'Notifications temps réel : envoi d’alertes opérationnelles (validations de campagne, dépôts, retraits, modération) dans votre espace applicatif sans dépendance publicitaire intrusive.',
    ],
  },
  {
    id: 'telemetrie-tracking',
    num: '05',
    icon: Globe,
    title: 'Télémétrie publicitaire, liens de suivi & Carte Trafic Monde',
    summary: 'Mesure transparente des clics, leads et ventes sans suivi publicitaire cross-site abusif.',
    bullets: [
      'Lorsqu’un internaute clique sur un lien WhatsAds ou scanne un QR Code de campagne, le serveur de télémétrie enregistre les métadonnées techniques strictement nécessaires : horodatage, zone géographique approximative, type d’appareil, navigateur, source de diffusion et indice d’authenticité. WhatsAds lutte activement contre l’usage de VPN, de proxys et de trafic automatisé afin de préserver la fiabilité des campagnes et de la facturation locale.',
      'Les données techniques utilisées pour l’anti-fraude et la déduplication sont hachées ou tronquées dans les journaux analytiques ; elles ne servent jamais à constituer des profils commerciaux nominatifs des visiteurs.',
      'Les rapports partagés avec les clients d’agences (liens de rapport en direct) n’exposent que des indicateurs agrégés et des événements techniques anonymisés.',
    ],
  },
  {
    id: 'securite-conservation',
    num: '06',
    icon: Lock,
    title: 'Sécurité technique, authentification & durées de conservation',
    summary: 'Chiffrement, hachage sécurisé, OTP/MFA et conservation proportionnée.',
    bullets: [
      'Protection des accès & Sécurité des opérations : mots de passe chiffrés, jetons de session signés, validation sécurisée des retraits et journal d’audit des actions sensibles.',
      'Vérification des comptes & Intégrité de l’audience : afin de garantir un réseau d’utilisateurs réels, WhatsAds applique des contrôles automatisés contre les faux profils, les comptes temporaires et les abus techniques.',
      'Connexions OAuth Google, Facebook et TikTok : lorsque vous utilisez « Continuer avec Google/Facebook » ou connectez un compte TikTok via OAuth officiel (Login Kit & Display API), WhatsAds reçoit uniquement les données explicitement autorisées par vos permissions (identifiant, profil, statistiques et vidéos autorisées). Les jetons OAuth TikTok sont chiffrés AES-256-GCM exclusivement côté serveur, ne sont jamais exposés dans le navigateur et restent strictement cloisonnés par propriétaire ou client mandaté.',
      'Durées de conservation : vos données de profil sont conservées tant que votre compte est actif. Les écritures comptables et pièces de paiement sont archivées pendant la durée légale applicable (jusqu’à 5 à 10 ans selon la réglementation financière). Les journaux techniques détaillés anti-fraude sont purgés ou anonymisés périodiquement.',
    ],
  },
  {
    id: 'sous-traitants',
    num: '07',
    icon: Share2,
    title: 'Partage encadré avec les partenaires & zéro vente de données',
    summary: 'WhatsAds ne vend, ne loue et ne cède jamais vos données personnelles à des courtiers.',
    bullets: [
      'Les informations publiques de votre fiche Éditeur (nom public du canal, pays, thématiques, score de confiance et fourchette d’audience) sont visibles dans la Marketplace afin de permettre aux Annonceurs et Agences de vous sélectionner.',
      'Vos données de paiement ne sont transmises qu’aux prestataires de paiement agréés (opérateurs Mobile Money, FeexPay, FedaPay, Stripe ou partenaires bancaires selon votre pays) exclusivement pour traiter vos dépôts et retraits.',
      'Les visuels et vidéos publicitaires importés transitent par notre infrastructure média sécurisée et sont optimisés pour une diffusion rapide sur mobile.',
    ],
  },
  {
    id: 'droits',
    num: '08',
    icon: UserCheck,
    title: 'Vos droits : accès, export JSON, rectification et suppression',
    summary: 'Vous gardez le contrôle direct de vos données depuis votre espace personnel.',
    bullets: [
      'Droit d’accès et de portabilité : vous pouvez à tout moment consulter, corriger et exporter l’intégralité de vos données de compte au format JSON depuis l’onglet Profil / Sécurité.',
      'Droit à l’effacement et limitation : vous pouvez demander la clôture de votre compte et la suppression de vos données personnelles dès lors qu’aucun solde en séquestre ou litige financier en cours ne reste à apurer.',
      'Point de contact dédié : pour toute demande relative à vos données personnelles ou pour exercer vos droits (RGPD, lois UEMOA/CEDEAO et réglementations locales applicables), écrivez à privacy@whatsads.com.',
    ],
  },
  {
    id: 'cookies-maj',
    num: '09',
    icon: Clock,
    title: 'Traceurs essentiels & évolution de la politique',
    summary: 'Stockage local limité à votre session, votre langue et votre devise.',
    bullets: [
      'WhatsAds utilise uniquement des mécanismes techniques essentiels (jeton de session sécurisé, préférence de langue automatique ou manuelle, préférence de devise d’affichage et protection CSRF). Aucun cookie publicitaire tiers de pistage comportemental n’est installé.',
      'En cas de mise à jour importante de la présente Politique de Confidentialité, une notification est affichée dans votre tableau de bord avant l’entrée en vigueur des changements.',
    ],
  },
];

const PUBLISHER_RULES = [
  {
    title: '1. Éligibilité internationale (195+ pays) & création du canal Éditeur',
    body: 'Toute personne physique majeure ou média résidant dans l’un des 195+ pays pris en charge et disposant d’une audience réelle sur WhatsApp (Statuts/Chaînes), Telegram, Facebook, Instagram, TikTok, YouTube ou Web peut s’inscrire via e-mail vérifié ou numéro mobile SIM réel. Un éditeur garantit être l’administrateur légitime des canaux connectés et fournir des informations exactes sur son pays, son indicatif et ses thématiques.',
  },
  {
    title: '2. Paliers Particulier Simple (100%) vs Statut Influenceur',
    body: 'Tout nouvel éditeur démarre au palier Particulier Simple avec une tarification de base transparente (100%). L’accès au statut Influenceur ou aux paliers supérieurs nécessite une demande officielle soumise au service technique WhatsAds, accompagnée de preuves vérifiables de portée. Jusqu’à validation formelle, le palier initial demeure applicable.',
  },
  {
    title: '3. Règles de publication assistée & fidélité créative',
    body: 'Lorsque vous acceptez une proposition de campagne, vous vous engagez à publier exactement les visuels, textes et liens de suivi fournis par l’Annonceur sans les altérer ni masquer le lien WhatsAds, pendant la durée d’expiration indiquée (ex : 24h, 2j, 3j, 7j) et selon les créneaux convenus.',
  },
  {
    title: '4. Intégrité du trafic & lutte active contre VPN, proxys et fraude',
    body: 'Il est strictement interdit de générer ou d’acheter des clics artificiels, d’utiliser des bots, scripts automatisés, VPN, proxys, fermes à clics, échanges forcés de clics ou d’inciter trompeusement vos contacts à cliquer (« cliquez pour gagner de l’argent »). WhatsAds lutte activement contre les VPN, proxys et toute tentative de contournement géographique : tout trafic non authentique est automatiquement bloqué, non rémunéré et réduit votre Score de Confiance.',
  },
  {
    title: '5. Protocole WhatsAds Proof Intelligence & Validation Multi-Canaux',
    body: 'Pour les campagnes CPV, CPM, CPC, CPL, CPA, Hybride, Forfait ou CPD sur Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram ou Web, l’éditeur accepte explicitement la Politique Officielle WhatsAds (10 clauses ci-dessous) : traçage automatisé officiel, publication du visuel certifié, Proof-of-Watch ≥ 30s sur YouTube et non-rémunération en cas d’anomalie frauduleuse.',
  },
  {
    title: '6. Rémunération, sécurité des retraits, délai SLA 24h & politique de frais',
    body: 'Les paiements et le déblocage des gains vers le solde disponible s’effectuent uniquement pour les campagnes intégralement terminées et validées après vérification de conformité des preuves (CPV, CPM, CPC, CPL, CPA, Forfait ou CPD). Pour protéger vos fonds, chaque retrait fait l’objet d’une confirmation sécurisée directe. Les demandes sont traitées sous 24 heures ouvrées maximum (Fast-Track pour score ≥ 75 ou 3 vagues quotidiennes). Ce délai peut excéder 24h si un audit de sécurité approfondi est requis (suspicions de fraude, captures altérées, activité non conforme). L’annulation des frais à 0 % s’applique exclusivement lorsque le retard au-delà de 24h résulte d’une faute interne directe de WhatsAds (hors panne opérateur Mobile Money/bancaire ou coordonnées erronées).',
  },
  {
    title: '7. Respect des audiences & contenus refusés',
    body: 'Vous conservez la liberté de refuser toute campagne incompatible avec votre ligne éditoriale. En contrepartie, vous devez respecter la vie privée de vos contacts et ne jamais exporter ni divulguer de données personnelles privées.',
  },
  {
    title: '8. Gestion, modification et suppression des canaux de diffusion',
    body: 'L’éditeur peut ajouter et gérer ses canaux (WhatsApp Statut, Chaîne WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram, Site Web) en renseignant obligatoirement les spécifications exactes exigées. Tout canal actuellement en cours d’utilisation sur une annonce active ou en attente ne peut être ni modifié ni supprimé afin de préserver l’intégrité financière et contractuelle de la campagne.',
  },
  {
    title: '9. YouTube Power-Boost : CPV Vidéo YouTube (≠ Statut WA) & Pénalité de désabonnement 30j',
    body: 'Sur le canal YouTube, le CPV rémunère exclusivement les vues réelles sur la vidéo YouTube (minimum 30 secondes de lecture validée) et n’est jamais lié aux vues sur le Statut WhatsApp. Clause Anti-Triche & Pénalité de désabonnement : si un utilisateur s’abonne pour toucher une rémunération puis se désabonne dans les 30 jours, son Score de Confiance WhatsAds est automatiquement rétrogradé (-15 pts) et l’intégralité des gains correspondants est récupérée via le Grand Livre à double entrée.',
  },
  {
    title: '10. Politique Anti-Monopole, Fenêtre Adaptative & Clôture Automatique (8 canaux)',
    body: 'Sur l’ensemble des 8 canaux (Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram, Web), l’objectif d’une campagne (ex. 5 000 vues ou budget total) est collectif et sans quota individuel garanti. Lorsqu’au moins 2 éditeurs participent, un partage solidaire temporaire (65 % à 2 éditeurs ou 60 % à 3+) s’applique selon le modèle et la durée (6h–12h au clic/action, 12h–18h en CPV/CPM API/Web, 18h–24h sur Statut WhatsApp, 0h en Forfait/CPD où l’allocation est déjà dédiée), puis se lève automatiquement après ce délai ou dès leur participation. En cas de créneau de capture raté, aucune vue non documentée n’est payée (0 capture = 0 F), mais l’envoi au créneau suivant avant la clôture collective rattrape les vues cumulées dans la limite du solde restant. Dès que l’objectif collectif atteint 100 %, la campagne est automatiquement clôturée et vous percevez les gains exacts jusqu’à la clôture.',
  },
];

const ADVERTISER_RULES = [
  {
    title: '1. Création de campagnes Express & Avancées',
    body: 'Les Annonceurs peuvent lancer des campagnes en Mode Express (4 étapes) ou Mode Avancé (15 étapes) avec prévisualisation en direct. Vous êtes seul responsable de l’exactitude des prix, promotions, disponibilités produits et liens de redirection (WhatsApp, boutique web, formulaire ou QR Code).',
  },
  {
    title: '2. Contenus autorisés & interdictions strictes',
    body: 'Sont formellement interdits sur WhatsAds : les produits illicites ou contrefaits, les promesses financières mensongères ou schémas pyramidaux, les médicaments non autorisés, les contenus haineux, violents, sexuellement explicites ou usurpant l’identité d’une marque ou d’une administration. Toute campagne non conforme est bloquée par la modération.',
  },
  {
    title: '3. Financement préalable dans votre devise (Pays X), ciblage international (Pays Y) & séquestre',
    body: 'Votre devise de facturation et vos moyens de paiement locaux (Mobile Money, virement ou carte) restent ancrés à votre pays d’établissement (Pays X), même lorsque votre campagne cible un ou plusieurs autres pays (Pays Y). Les planchers et tarifs conseillés des marchés ciblés sont convertis de manière transparente dans votre devise de paiement, tandis que chaque éditeur perçoit ses gains dans sa propre devise locale. Le budget alloué est réservé en compartiment séquestre au sein du Grand Livre à double entrée. WhatsAds lutte activement contre l’usage de VPN et de proxys afin de garantir l’équité de la facturation locale.',
  },
  {
    title: '4. Modèles de facturation (8 modèles) & simulation basée sur données réelles',
    body: 'WhatsAds prend en charge 8 modèles officiels sur l’ensemble des 8 canaux : CPV (Coût par Vue documentée dès 2,5 FCFA), CPM (Coût par 1 000 vues), CPC (Coût par Clic), CPL (Coût par Prospect), CPA (Coût par Vente), HYBRIDE (Clic + Vente), FORFAIT Publication et CPD (Coût par Jour). Les simulations sur le site reposent sur les barèmes réels configurés par l’administration, la garantie de rémunération nette et les portées réelles des créateurs actifs.',
  },
  {
    title: '5. Zéro Frais sur Fraude & protection intégrale du budget',
    body: 'Vous n’êtes facturé que sur les interactions légitimes certifiées par le moteur WhatsAds. Les tentatives de bots, clics automatisés, rafales frauduleuses ou faux compteurs sont immédiatement neutralisés et ne sont jamais débités de votre budget publicitaire.',
  },
  {
    title: '6. Gestion des litiges & blocage ciblé protecteur',
    body: 'En cas de contestation documentée sur une diffusion ou une conversion, WhatsAds applique un principe de blocage ciblé : seul le montant précisément lié au litige est temporairement isolé pour vérification, sans jamais bloquer l’intégralité de votre portefeuille ni vos autres campagnes actives.',
  },
  {
    title: '7. Relation commerciale finale & SAV',
    body: 'WhatsAds agit en qualité d’infrastructure technologique et d’intermédiaire publicitaire de confiance. La livraison des biens, la facturation client finale et le service après-vente relèvent exclusivement de la responsabilité de l’Annonceur.',
  },
  {
    title: '8. Politique Anti-Monopole Adaptative, Durée Max & Clôture à 100 %',
    body: 'Lorsqu’au moins 2 éditeurs répondent à vos critères, WhatsAds protège la diversité de diffusion grâce à une fenêtre de solidarité adaptative (65 % / 60 % pendant 6h–24h selon modèle et durée ; 0h en Forfait/CPD) qui se lève automatiquement ensuite pour ne jamais bloquer la livraison. Si un éditeur refuse l’invitation, un remplaçant éligible est sollicité (Vague 2). Pour les modèles à la performance (CPV/CPM/CPC/CPL/CPA/Hybride), la durée choisie (ex. 7 jours) est une limite maximale : dès que le total cumulé atteint 100 % de l’objectif ou du budget, la campagne se clôture automatiquement sans aucun dépassement.',
  },
  {
    title: '9. Arrêt de campagne en cours, déblocage immédiat & sécurisation stricte du séquestre engagé',
    body: 'L’Annonceur peut à tout moment stopper une campagne active d’un simple clic depuis son tableau de bord. Le protocole applique une double protection équitable : la portion du budget sous séquestre non encore engagée (propositions non acceptées par des éditeurs) est instantanément débloquée et replacée sur son solde disponible (0 frais d’annulation). Les fonds couvrant les réservations déjà acceptées par des éditeurs, les diffusions en cours de créneau ou les litiges ouverts restent temporairement réservés sous séquestre (statut « Arrêt en cours ») afin de garantir la rémunération stricte des créateurs ayant loyalement exécuté leur mission. Dès validation définitive des preuves ou à l’expiration du créneau de soumission, tout reliquat non consommé est automatiquement restitué à 100 % à l’Annonceur et la campagne passe en statut « Arrêtée ».',
  },
];

const WHATSADS_POLICY_TEN_CLAUSES = [
  {
    num: '01',
    title: 'Acceptation explicite (V1.0) & Enregistrement du numéro officiel WhatsApp WhatsAds',
    body: 'L’accès aux campagnes WhatsAds en CPV, CPM, CPC, CPL, CPA, Forfait, Hybride ou CPD sur l’ensemble des réseaux (Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram, Site Web) est subordonné à l’acceptation expresse de la présente Politique de Validation (V1.0) et, pour le Statut WhatsApp, à l’enregistrement préalable du numéro WhatsApp officiel WhatsAds Sentinelle dans les contacts du téléphone pour activer les liens cliquables et valider la présence 24h.',
  },
  {
    num: '02',
    title: 'Visuel officiel, filigrane WhatsAds Mark & association certifiée',
    body: 'Sur Statut WhatsApp, l’éditeur diffuse le visuel officiel tatoué. Sur TikTok, YouTube, Instagram, Facebook ou Telegram, il associe la vidéo ou publication autorisée sous code WhatsAds Mark sans détournement ni falsification du lien de suivi.',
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
    body: 'Seule l’augmentation nette des vues, clics ou prospects observée pendant la mission est rémunérée dans la limite de l’objectif collectif de campagne (8 canaux). 0 capture validée = 0 FCFA ; en cas de créneau raté, le pointage suivant avant clôture rattrape les vues cumulées sur le solde restant. En présence d’au moins 2 éditeurs, une réserve solidaire temporaire (65 % à 2 éditeurs ; 60 % à 3+) adaptée au modèle et à la durée (6h–12h en CPC/CPL/CPA/Hybride, 12h–18h en CPV/CPM API/Web, 18h–24h en Statut WhatsApp, 0h en Forfait/CPD) empêche le monopole puis se lève automatiquement à expiration ou participation des confrères. Dès 100 % atteints, l’annonce se clôture automatiquement.',
  },
  {
    num: '06',
    title: 'Honnêteté sémantique & distinction CPV YouTube vs Statut WhatsApp',
    body: 'Les métriques sont libellées selon leur source vérifiée : « Vues documentées P3 » (WhatsApp Statut), « Vues vidéo YouTube ≥ 30s » (strictement indépendantes des vues Statut WhatsApp), « Vues officielles rapportées » (TikTok/Meta API), distinctes des clics et conversions WhatsAds Attribution.',
  },
  {
    num: '07',
    title: 'Neutralité technique & compatibilité des supports',
    body: 'Les diffusions effectuées depuis smartphone (Android, iOS) ou navigateur Web restent toutes admissibles sous réserve de conformité aux critères d’intégrité du protocole WhatsAds.',
  },
  {
    num: '08',
    title: 'Zéro Frais sur Fraude, Sentinelle anti-suppression, Sonde GPS & récupération des gains',
    body: 'Toute tentative de manipulation (suppression précoce du statut après 5 minutes, rafale suspecte de clics suivie d’un silence prolongé ≥ 10h, trafic sous VPN/proxy, retouche graphique de compteur, désabonnement YouTube < 30j) entraîne le rejet du pointage frauduleux, la rétrogradation du score de confiance (-15 pts) et le classement en Décision D ou E. Le contact officiel Sentinelle WhatsAds permet de vérifier la présence en ligne sans aucun bot automatisé (0 risque de ban WhatsApp/Meta) et protège les annonceurs sans débiter leur budget.',
  },
  {
    num: '09',
    title: 'Campagnes terminées & validées, séquestre protecteur & garantie en cas d’arrêt annonceur',
    body: 'Le déblocage et le paiement des gains s’effectuent exclusivement pour les campagnes terminées et validées. En cas d’arrêt anticipé de la campagne par l’annonceur, les créateurs ayant déjà accepté la mission ou publié sont intégralement protégés : les fonds correspondants restent verrouillés sous séquestre (#ESC) et les preuves soumises dans les délais sont rémunérées normalement au prorata des vues/actions réelles vérifiées. En cas de suspicion de fraude (Décision D), seul le montant lié à la réservation litigieuse fait l’objet d’un audit approfondi, tandis que l’éditeur conserve le libre usage de ses gains validés.',
  },
  {
    num: '10',
    title: 'Cloisonnement strict OAuth & respect absolu de la vie privée',
    body: 'Les jetons d’accès OAuth sont chiffrés AES-256-GCM côté serveur et cloisonnés par utilisateur. Aucun message privé ni répertoire WhatsApp n’est consulté, garantissant la conformité stricte aux réglementations sur les données.',
  },
];

const AGENCY_RULES = [
  {
    title: '1. Mandat client explicite & statut Agence Certifiée',
    body: 'Toute Agence utilisant l’Agency Center déclare détenir un mandat valable de chacun des clients qu’elle enregistre (marque, contact, pays, devise) et s’engage à fournir des justificatifs d’autorisation sur demande du service conformité WhatsAds.',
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
    body: 'Les liens de rapport client générés par WhatsAds reflètent en direct les données certifiées du serveur, en distinguant strictement les données API TikTok, les preuves P3 et les conversions WhatsAds Attribution. Il est interdit de présenter des vues P3 ou view_count comme des spectateurs humains certifiés.',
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
    body: 'Les campagnes pilotées par une Agence bénéficient automatiquement de la Politique Anti-Monopole WhatsAds sur tous les canaux : répartition solidaire temporaire adaptative (6h à 24h selon modèle et durée ; 0h en Forfait/CPD) dès 2 éditeurs, invitation automatique d’un créateur de remplacement (Vague 2) en cas de refus, et clôture automatique à 100 % de l’objectif collectif sans dépassement budgétaire client.',
  },
  {
    title: '8. Arrêt de campagne client, déblocage immédiat & sécurisation stricte du séquestre engagé',
    body: 'L’Agence peut interrompre ou clôturer de façon anticipée une campagne client en 1 clic depuis l’Agency Center. Le budget non engagé sur des propositions non acceptées est immédiatement restitué sur le portefeuille client (ou portefeuille agence selon le mode de facturation choisi). Les missions déjà acceptées par les éditeurs demeurent garanties sous séquestre jusqu’à l’audit des preuves P3/P4. Dès achèvement des contrôles ou expiration, le reliquat exact non consommé est reversé sans frais et la campagne passe au statut « Arrêtée ».',
  },
];

export function LegalPages({
  activeDoc,
  initialRoleSection = 'all',
  language,
  isAutoLanguage = false,
  onLanguageChange,
  onSwitchDoc,
  onBack,
  backLabel = 'Retour à l’accueil',
  onOpenAuth,
  onOpenContact,
  onOpenAbout,
}: LegalPagesProps) {
  const { pricing } = useSiteConfig();
  const [roleFilter, setRoleFilter] = useState<LegalRoleSection>(initialRoleSection);

  useEffect(() => {
    setRoleFilter(initialRoleSection);
  }, [initialRoleSection]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [activeDoc]);

  const showPublisher = roleFilter === 'all' || roleFilter === 'publisher';
  const showAdvertiser = roleFilter === 'all' || roleFilter === 'advertiser';
  const showAgency = roleFilter === 'all' || roleFilter === 'agency';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-2 sm:gap-4">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-xs font-semibold text-slate-700 transition-colors shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
              <span className="hidden sm:inline">{backLabel}</span>
              <span className="sm:hidden">Retour</span>
            </button>

            <div className="hidden md:flex items-center gap-2">
              <BrandLogo size="sm" labelClassName="text-base" />
              <span className="text-slate-300 font-normal">|</span>
              <span className="text-xs font-semibold text-emerald-700">Centre Légal & Conformité</span>
            </div>
            <div className="md:hidden">
              <BrandLogo size="xs" iconOnly />
            </div>
          </div>

          {/* Segmented Page Switcher */}
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => onSwitchDoc('privacy')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                activeDoc === 'privacy'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Shield className="w-3.5 h-3.5" />
              <span>Confidentialité</span>
            </button>
            <button
              type="button"
              onClick={() => onSwitchDoc('terms')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                activeDoc === 'terms'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Scale className="w-3.5 h-3.5" />
              <span>Conditions d’utilisation</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <ThemeSwitcher className="hidden md:inline-flex" />
            <LanguageSwitcher language={language} isAutoMode={isAutoLanguage} onChange={onLanguageChange} variant="subtle" compact />
            <button
              type="button"
              onClick={() => onOpenAuth('login')}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-xl transition-colors"
            >
              <span>Espace Pro</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-10 space-y-8 sm:space-y-10">
        {activeDoc === 'privacy' ? (
          <>
            {/* PRIVACY HERO */}
            <section className="relative rounded-3xl overflow-hidden bg-slate-950 text-white border border-slate-800 shadow-xl min-h-[330px] sm:min-h-[370px] flex">
              <img
                src={PRIVACY_HERO_IMG}
                alt="Protection des données et confidentialité WhatsAds"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-center opacity-50"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-slate-950/95 via-slate-950/80 to-slate-950/50" />
              <div className="relative z-10 w-full p-5 sm:p-10 flex flex-col justify-between gap-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-[11px] font-semibold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Groupe Genuis Box · Protection des Données
                  </span>
                  <span className="text-[11px] font-mono text-slate-300 bg-slate-900/75 px-3 py-1 rounded-full border border-white/10">
                    WhatsAds V1 (Protocole P3) · Mise à jour Nov. 2026
                  </span>
                </div>

                <div className="max-w-3xl space-y-3">
                  <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight">
                    Politique de Confidentialité & Protection de la Vie Privée WhatsAds
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed max-w-2xl">
                    Votre confiance est le socle de notre réseau international. Découvrez exactement quelles données sont
                    traitées, comment votre répertoire WhatsApp reste strictement privé sur votre appareil et comment
                    exercer vos droits d’accès, d’export et de suppression.
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2">
                  {[
                    { icon: Ban, text: 'Zéro revente de données' },
                    { icon: Globe, text: '195+ pays & indicatifs' },
                    { icon: KeyRound, text: 'Comptes & retraits sécurisés' },
                    { icon: FileCheck2, text: 'Export JSON instantané' },
                  ].map((item) => {
                    const Icon = item.icon;
                    return (
                      <div
                        key={item.text}
                        className="flex items-center gap-2 bg-white/10 backdrop-blur-xs border border-white/15 rounded-xl px-2.5 py-2 text-[11px] font-medium text-white"
                      >
                        <Icon className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                        <span className="truncate">{item.text}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* VISUAL PRIVACY ARCHITECTURE DIAGRAM */}
            <section className="space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
                <div>
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    Architecture Privacy-by-Design
                  </span>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
                    Comment WhatsAds protège vos informations en 3 étapes
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onSwitchDoc('terms')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 hover:text-emerald-800"
                >
                  <span>Consulter aussi les Conditions d’Utilisation</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-2xs">
                  <div className="w-10 h-10 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-700 flex items-center justify-center">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-[11px] font-mono font-bold text-emerald-700">01 · ISOLATION LOCALE</div>
                    <h3 className="font-display text-base font-bold text-slate-900">
                      Calibrage sans export de numéros
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      L’analyse d’audience des éditeurs traite uniquement les préfixes pays et volumes agrégés. Aucun
                      numéro de téléphone privé n’est extrait ni stocké sur nos serveurs.
                    </p>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-2xs">
                  <div className="w-10 h-10 rounded-xl bg-slate-900 text-emerald-400 flex items-center justify-center">
                    <Server className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-[11px] font-mono font-bold text-emerald-700">02 · SÉQUESTRE & AUDIT</div>
                    <h3 className="font-display text-base font-bold text-slate-900">
                      Cloisonnement & Anti-Fraude
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Les IP de télémétrie sont anonymisées pour filtrer les bots, les mots de passe sont hachés et les
                      données des clients d’agence restent isolées par mandat.
                    </p>
                  </div>
                </div>

                <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 shadow-2xs">
                  <div className="w-10 h-10 rounded-xl bg-emerald-600 text-white flex items-center justify-center">
                    <Eye className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <div className="text-[11px] font-mono font-bold text-emerald-700">03 · SOUVERAINETÉ</div>
                    <h3 className="font-display text-base font-bold text-slate-900">
                      Contrôle, export JSON & effacement
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Téléchargez vos données à tout moment en 1 clic depuis votre profil ou demandez la clôture de
                      votre compte via notre délégué à la protection des données.
                    </p>
                  </div>
                </div>
              </div>
            </section>

            {/* DETAILED PRIVACY ARTICLES */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Quick Navigation Rail (Desktop) */}
              <aside className="hidden lg:block lg:col-span-4 sticky top-24 bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-500">
                  <BookOpen className="w-4 h-4 text-emerald-600" />
                  <span>Sommaire détaillé</span>
                </div>
                <nav className="space-y-1.5">
                  {PRIVACY_ARTICLES.map((art) => (
                    <a
                      key={art.id}
                      href={`#privacy-${art.id}`}
                      className="flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-medium text-slate-700 hover:bg-emerald-50 hover:text-emerald-800 transition-colors"
                    >
                      <span className="font-mono text-[11px] font-bold text-emerald-600">{art.num}</span>
                      <span className="truncate">{art.title}</span>
                    </a>
                  ))}
                </nav>

                <div className="pt-4 border-t border-slate-100 space-y-2 text-xs">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <Mail className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Contact Protection des Données</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Délégué à la Protection des Données (DPO) · Groupe Genuis Box
                  </p>
                  <div className="font-mono text-[11px] text-emerald-700 font-semibold">privacy@whatsads.com</div>
                </div>
              </aside>

              {/* Articles List */}
              <div className="lg:col-span-8 space-y-4">
                {PRIVACY_ARTICLES.map((art) => {
                  const Icon = art.icon;
                  return (
                    <article
                      id={`privacy-${art.id}`}
                      key={art.id}
                      className={`rounded-2xl border p-5 sm:p-6 space-y-3.5 scroll-mt-24 ${
                        art.highlight
                          ? 'bg-emerald-50/70 border-emerald-200 shadow-xs'
                          : 'bg-white border-slate-200 shadow-2xs'
                      }`}
                    >
                      <div className="flex items-start gap-3">
                        <div
                          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                            art.highlight
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-100 text-slate-800 border border-slate-200'
                          }`}
                        >
                          <Icon className="w-5 h-5" />
                        </div>
                        <div className="space-y-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-[11px] font-mono font-bold text-emerald-700">ARTICLE {art.num}</span>
                            {art.highlight && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white text-[10px] font-bold">
                                Engagement clé WhatsAds
                              </span>
                            )}
                          </div>
                          <h3 className="font-display text-base sm:text-lg font-bold text-slate-900">{art.title}</h3>
                          <p className="text-xs font-medium text-slate-600">{art.summary}</p>
                        </div>
                      </div>

                      <ul className="space-y-2.5 pt-1 text-xs sm:text-[13px] text-slate-700 leading-relaxed">
                        {art.bullets.map((bullet) => (
                          <li key={bullet} className="flex items-start gap-2.5">
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                            <span>{bullet}</span>
                          </li>
                        ))}
                      </ul>
                    </article>
                  );
                })}
              </div>
            </section>
          </>
        ) : (
          <>
            {/* TERMS HERO */}
            <section className="relative rounded-3xl overflow-hidden bg-slate-950 text-white border border-slate-800 shadow-xl min-h-[340px] sm:min-h-[370px] flex">
              <img
                src={TERMS_HERO_IMG}
                alt="Annonceurs, éditeurs et agences partenaires sur WhatsAds"
                referrerPolicy="no-referrer"
                className="absolute inset-0 w-full h-full object-cover object-center opacity-50"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-slate-950/95 via-slate-950/80 to-slate-950/50" />
              <div className="relative z-10 w-full p-5 sm:p-10 flex flex-col justify-between gap-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/35 text-emerald-200 text-[11px] font-semibold">
                    <Scale className="w-3.5 h-3.5" />
                    Groupe Genuis Box · Règles d’Écosystème
                  </span>
                  <span className="text-[11px] font-mono text-slate-300 bg-slate-900/75 px-3 py-1 rounded-full border border-white/10">
                    Conditions V1.1 (WhatsAds P3) · Éditeurs, Annonceurs & Agences
                  </span>
                </div>

                <div className="max-w-3xl space-y-3">
                  <h1 className="font-display text-2xl sm:text-4xl font-extrabold tracking-tight leading-tight">
                    Politique d’Utilisation & Conditions Générales WhatsAds
                  </h1>
                  <p className="text-xs sm:text-sm text-slate-200 leading-relaxed max-w-2xl">
                    Un cadre contractuel clair, équilibré et transparent régissant l’utilisation de WhatsAds par les
                    Éditeurs & Influenceurs, les Annonceurs & Marques et les Agences Partenaires.
                  </p>
                </div>

                {/* Role Quick Filter Bar inside Hero */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {[
                    { id: 'all' as const, label: 'Toutes les conditions', icon: FileText },
                    { id: 'publisher' as const, label: 'Éditeurs & Influenceurs', icon: Users },
                    { id: 'advertiser' as const, label: 'Annonceurs & Marques', icon: Megaphone },
                    { id: 'agency' as const, label: 'Agences Partenaires', icon: Building2 },
                  ].map((tab) => {
                    const Icon = tab.icon;
                    const active = roleFilter === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setRoleFilter(tab.id)}
                        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold transition-all ${
                          active
                            ? 'bg-emerald-500 text-slate-950 shadow-sm'
                            : 'bg-white/10 hover:bg-white/20 text-white border border-white/15'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        <span>{tab.label}</span>
                      </button>
                    );
                  })}
                  <a
                    href="#terms-anti-monopoly"
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-amber-400/20 hover:bg-amber-400/30 text-amber-200 border border-amber-300/30 transition-all"
                  >
                    <Scale className="w-3.5 h-3.5" />
                    <span>Politique Anti-Monopole</span>
                  </a>
                </div>
              </div>
            </section>

            {/* VISUAL ECOSYSTEM EQUILIBRIUM CARDS */}
            <section className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <button
                type="button"
                onClick={() => setRoleFilter('publisher')}
                className={`text-left rounded-2xl border p-5 space-y-2.5 transition-all ${
                  roleFilter === 'publisher'
                    ? 'bg-emerald-50/80 border-emerald-500 ring-1 ring-emerald-500 shadow-sm'
                    : 'bg-white border-slate-200 hover:border-emerald-300 shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
                    <Users className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-bold text-emerald-700">Charte Éditeur →</span>
                </div>
                <h2 className="font-display text-base font-bold text-slate-900">Éditeurs & Influenceurs</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Monétisation honnête des statuts et canaux, paliers Particulier & Influenceur vérifié, retraits rapides
                  et tolérance zéro sur les faux clics.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setRoleFilter('advertiser')}
                className={`text-left rounded-2xl border p-5 space-y-2.5 transition-all ${
                  roleFilter === 'advertiser'
                    ? 'bg-emerald-50/80 border-emerald-500 ring-1 ring-emerald-500 shadow-sm'
                    : 'bg-white border-slate-200 hover:border-emerald-300 shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-xl bg-slate-900 text-emerald-400 flex items-center justify-center">
                    <Megaphone className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-bold text-emerald-700">Charte Annonceur →</span>
                </div>
                <h2 className="font-display text-base font-bold text-slate-900">Annonceurs & Marques</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Budgets protégés en séquestre, facturation uniquement sur trafic validé, conformité des offres et
                  blocage ciblé sans gel global en cas de litige.
                </p>
              </button>

              <button
                type="button"
                onClick={() => setRoleFilter('agency')}
                className={`text-left rounded-2xl border p-5 space-y-2.5 transition-all ${
                  roleFilter === 'agency'
                    ? 'bg-emerald-50/80 border-emerald-500 ring-1 ring-emerald-500 shadow-sm'
                    : 'bg-white border-slate-200 hover:border-emerald-300 shadow-2xs'
                }`}
              >
                <div className="flex items-center justify-between">
                  <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
                    <Building2 className="w-5 h-5" />
                  </div>
                  <span className="text-[11px] font-bold text-emerald-700">Charte Agence →</span>
                </div>
                <h2 className="font-display text-base font-bold text-slate-900">Agences Partenaires</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  Mandat client vérifié, gestion multi-devises, transparence des commissions, modes de facturation
                  encadrés et rapports en direct.
                </p>
              </button>
            </section>

            {/* UNIVERSAL BASE RULES */}
            <section className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-8 space-y-6 shadow-2xs">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div className="space-y-1">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
                    Socle Universel WhatsAds
                  </span>
                  <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900">
                    Dispositions communes à tous les utilisateurs
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onSwitchDoc('privacy')}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 hover:text-emerald-700"
                >
                  <Shield className="w-4 h-4 text-emerald-600" />
                  <span>Voir la Politique de Confidentialité</span>
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs sm:text-[13px] text-slate-700 leading-relaxed">
                {[
                  {
                    icon: BadgeCheck,
                    title: '1. Objet, portée mondiale (195+ pays) & inscription Bi-Canal',
                    text: 'WhatsAds fournit une infrastructure technologique de mise en relation publicitaire, d’attribution temps réel et de gestion comptable multi-devises dans plus de 195 pays exploitée par le Groupe Genuis Box. L’inscription s’effectue par e-mail vérifié (protégé contre les adresses jetables) ou par numéro mobile SIM réel (vérifié par SMS OTP unique avec filtrage anti-VoIP) et est réservée aux personnes majeures ou entités légalement constituées.',
                  },
                  {
                    icon: Wallet,
                    title: '2. Portefeuille séquestre & Grand Livre double entrée',
                    text: 'Chaque flux financier (dépôt, réservation de campagne, gain éditeur, commission agence, blocage de litige ou retrait) est enregistré dans un Grand Livre immuable à double entrée garantissant la traçabilité exacte des sommes en XOF, XAF, EUR, USD, CAD, GBP, MAD, NGN, GHS ou GNF.',
                  },
                  {
                    icon: ShieldAlert,
                    title: '3. Sécurité des opérations & protection de l’audience',
                    text: 'Toutes les opérations financières et retraits sont sécurisés avec une confirmation dédiée pour protéger vos avoirs. Tout contournement technique, multi-comptes frauduleux ou tentative d’altération entraîne la suspension conservatoire immédiate.',
                  },
                  {
                    icon: Sparkles,
                    title: '4. Propriété intellectuelle & médiation',
                    text: 'Les marques, logos, algorithmes et interfaces WhatsAds demeurent la propriété exclusive du Groupe Genuis Box. En cas de différend entre utilisateurs, une procédure de médiation interne documentée précède toute action devant les juridictions compétentes.',
                  },
                ].map((item) => {
                  const Icon = item.icon;
                  return (
                    <div key={item.title} className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                      <div className="flex items-center gap-2 font-bold text-slate-900">
                        <Icon className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{item.title}</span>
                      </div>
                      <p className="text-slate-600">{item.text}</p>
                    </div>
                  );
                })}
              </div>
            </section>

            {/* DEDICATED ANTI-MONOPOLY, COLLECTIVE GOAL & AUTO-CLOSE SECTION */}
            <section
              id="terms-anti-monopoly"
              className="bg-white border border-amber-200 rounded-3xl overflow-hidden shadow-2xs scroll-mt-24"
            >
              <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-emerald-950 text-white p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-400/20 border border-amber-300/35 text-amber-200 text-[11px] font-bold">
                    <Scale className="w-3.5 h-3.5" />
                    Politique Anti-Monopole &amp; Équité Multi-Éditeurs · 8 Canaux
                  </div>
                  <h2 className="font-display text-xl sm:text-2xl font-bold">
                    Politique Anti-Monopole, Objectif Collectif &amp; Clôture Automatique
                  </h2>
                  <p className="text-xs text-slate-300 max-w-3xl">
                    Comment WhatsAds empêche qu’un seul gros éditeur consomme 100 % d’une campagne multi-éditeurs tout en
                    garantissant à l’annonceur d’atteindre son objectif et à chaque éditeur d’être réglé au prorata exact
                    jusqu’à la clôture.
                  </p>
                </div>
                <span className="font-mono text-[11px] text-amber-200 bg-amber-500/15 border border-amber-400/30 px-3 py-1.5 rounded-xl shrink-0">
                  8 Canaux · 65 % / 60 % (Adaptatif 6h–24h) · 100 % Auto-Close
                </span>
              </div>

              <div className="p-5 sm:p-7 space-y-5">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/80 space-y-1.5">
                    <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Users className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>1. Objectif collectif &amp; durée maximale</span>
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      L’objectif porte sur l’ensemble de la campagne sans quota individuel bloquant. La durée choisie
                      (ex. 7 jours pour 10 000 F) constitue une limite maximale : si 100 % du budget/objectif est atteint
                      avant l’échéance, l’annonce se clôture automatiquement (pour répartir chaque jour, utilisez le CPD).
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/80 space-y-1.5">
                    <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Clock className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>2. Solidarité adaptative (65 % à 2 / 60 % à 3+ éditeurs)</span>
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Dès 2 éditeurs, le plus rapide reste temporairement plafonné à <strong>65 %</strong> (à 2) ou{' '}
                      <strong>60 %</strong> (à 3+) selon le modèle et la durée : <strong>6h–12h</strong> (CPC/CPL/CPA/Hybride),{' '}
                      <strong>12h–18h</strong> (CPV/CPM API/Web), <strong>18h–24h</strong> (Statut WhatsApp T+6h/T+18h/T+24h)
                      et <strong>0h</strong> en Forfait/CPD (allocation déjà dédiée). Un rappel prévient les éditeurs
                      inactifs avant la levée automatique du verrou.
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/80 space-y-1.5">
                    <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                      <Share2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>3. Remplacement Vague 2 &amp; Créneau de capture raté</span>
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Si un éditeur refuse une mission, un remplaçant compatible est invité automatiquement (Vague 2).
                      Sur Statut WhatsApp, <strong>0 capture = 0 F</strong> : si un éditeur rate un pointage puis envoie
                      une capture nette au créneau suivant <em>avant clôture</em>, ses vues cumulées sont rattrapées par
                      différentiel dans la limite du solde restant.
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/80 space-y-1.5">
                    <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                      <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      <span>4. Clôture automatique à 100 % sur les 8 canaux &amp; paiement exact</span>
                    </h3>
                    <p className="text-xs text-slate-600 leading-relaxed">
                      Dès que la somme des vues documentées/API (ou actions/budget validés) des participants atteint
                      100 % de l’objectif sur Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Instagram, Facebook,
                      Telegram ou Web, la campagne passe automatiquement en statut <strong>Terminée</strong> : zéro
                      surplus impayé, chacun touche exactement ses gains validés jusqu’à la clôture.
                    </p>
                  </div>
                </div>

                <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs text-slate-700 leading-relaxed">
                  <strong className="text-emerald-900">Exemple concret (5 000 vues sur 3 éditeurs · Statut WhatsApp) :</strong>{' '}
                  L’annonce vise 5 000 vues collectives. Pendant la fenêtre solidaire adaptative (18h pour 1–3j ; 24h pour 4+j),
                  tant que l’Éditeur B ou C n’a pas encore soumis, l’Éditeur A (même avec 5 000 vues habituelles) est
                  temporairement limité à 60 % (3 000 vues), laissant 2 000 vues accessibles à B et C. Dès que les preuves
                  cumulées de A + B + C atteignent 5 000 vues validées, l’annonce se clôture automatiquement à 100 % et
                  chacun reçoit le paiement exact de ses vues validées jusqu’à cet instant.
                </div>
              </div>
            </section>

            {/* 1. PUBLISHER TERMS */}
            {showPublisher && (
              <section id="terms-publisher" className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-2xs">
                <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-slate-900 text-white p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-200 text-[11px] font-bold">
                      <Award className="w-3.5 h-3.5" />
                      Charte Spécifique Éditeurs & Créateurs
                    </div>
                    <h2 className="font-display text-xl sm:text-2xl font-bold">
                      Politique & Conditions d’Édition sur WhatsAds
                    </h2>
                    <p className="text-xs text-emerald-100/90 max-w-2xl">
                      Règles encadrant la connexion des canaux WhatsApp, Telegram et sociaux, la publication assistée,
                      l’audit Influenceur et le versement des gains.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register', 'publisher')}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold shrink-0 transition-colors"
                  >
                    <span>Devenir Éditeur</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="p-5 sm:p-7 grid grid-cols-1 md:grid-cols-2 gap-4">
                  {PUBLISHER_RULES.map((rule) => (
                    <div key={rule.title} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-1.5">
                      <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{rule.title}</span>
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">{rule.body}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 1B. WHATSADS VIEWS VALIDATION POLICY (10 CLAUSES CONTRACTUELLES) */}
            <section id="terms-whatsads-policy" className="bg-white border border-emerald-200 rounded-3xl overflow-hidden shadow-2xs">
              <div className="bg-slate-950 text-white p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800">
                <div className="space-y-1.5">
                  <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/20 border border-emerald-400/30 text-emerald-300 text-[11px] font-bold">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Politique Officielle de Validation des Vues · Protocole WhatsAds Multi-Canaux (V1.0)
                  </div>
                  <h2 className="font-display text-xl sm:text-2xl font-bold">
                    Les 10 clauses de preuve multi-canaux &amp; modèles de facturation WhatsAds
                  </h2>
                  <p className="text-xs text-slate-300 max-w-2xl">
                    Cadre technique et contractuel régissant la monétisation multi-canaux (WhatsApp, TikTok, YouTube, Telegram, Meta, Web) en CPV, CPM, CPC, CPL, CPA, Hybride, Forfait et CPD, l’audit automatisé, le verrou 30 jours et le respect de la vie privée.
                  </p>
                </div>
                <span className="font-mono text-[11px] text-emerald-300 bg-emerald-950/70 border border-emerald-500/30 px-3 py-1.5 rounded-xl shrink-0">
                  P1 · P2 · P3 · P4
                </span>
              </div>

              <div className="p-5 sm:p-7 grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {WHATSADS_POLICY_TEN_CLAUSES.map((cl) => (
                  <div key={cl.num} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/80 space-y-1.5">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[11px] font-bold text-emerald-700 bg-emerald-100 px-2 py-0.5 rounded-md">
                        CLAUSE {cl.num}
                      </span>
                      <h3 className="font-display text-sm font-bold text-slate-900">{cl.title}</h3>
                    </div>
                    <p className="text-xs text-slate-600 leading-relaxed">{cl.body}</p>
                  </div>
                ))}
              </div>
            </section>

            {/* 2. ADVERTISER TERMS */}
            {showAdvertiser && (
              <section id="terms-advertiser" className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-2xs">
                <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-950 text-white p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/10 border border-white/20 text-emerald-300 text-[11px] font-bold">
                      <Megaphone className="w-3.5 h-3.5" />
                      Charte Spécifique Annonceurs & Marques
                    </div>
                    <h2 className="font-display text-xl sm:text-2xl font-bold">
                      Politique & Conditions Annonceurs sur WhatsAds
                    </h2>
                    <p className="text-xs text-slate-300 max-w-2xl">
                      Règles relatives à la conformité des campagnes, à la protection des budgets en séquestre, à la
                      facturation certifiée et au traitement ciblé des litiges.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register', 'advertiser')}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold shrink-0 transition-colors"
                  >
                    <span>Créer un compte Annonceur</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="p-5 sm:p-7 grid grid-cols-1 md:grid-cols-2 gap-4">
                  {ADVERTISER_RULES.map((rule) => (
                    <div key={rule.title} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-1.5">
                      <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{rule.title}</span>
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {rule.body.replace(/2,5 FCFA/g, pricing.formatted.minCpv)}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* 3. AGENCY TERMS */}
            {showAgency && (
              <section id="terms-agency" className="bg-white border border-slate-200 rounded-3xl overflow-hidden shadow-2xs">
                <div className="bg-gradient-to-r from-slate-950 via-emerald-950 to-slate-900 text-white p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-amber-400/20 border border-amber-300/30 text-amber-200 text-[11px] font-bold">
                      <Building2 className="w-3.5 h-3.5" />
                      Charte Spécifique Agences Certifiées
                    </div>
                    <h2 className="font-display text-xl sm:text-2xl font-bold">
                      Politique & Conditions Agences sur WhatsAds
                    </h2>
                    <p className="text-xs text-slate-200 max-w-2xl">
                      Cadre de mandat multi-clients, modes de facturation, commissions personnalisées et transparence des
                      liens de rapports en direct.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onOpenAuth('register', 'agency')}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-white hover:bg-slate-100 text-slate-900 text-xs font-bold shrink-0 transition-colors"
                  >
                    <span>Ouvrir un compte Agence</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="p-5 sm:p-7 grid grid-cols-1 md:grid-cols-2 gap-4">
                  {AGENCY_RULES.map((rule) => (
                    <div key={rule.title} className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 space-y-1.5">
                      <h3 className="font-display text-sm font-bold text-slate-900 flex items-center gap-2">
                        <CreditCard className="w-4 h-4 text-emerald-600 shrink-0" />
                        <span>{rule.title}</span>
                      </h3>
                      <p className="text-xs text-slate-600 leading-relaxed">{rule.body}</p>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </>
        )}

        {/* Bottom Cross-Navigation & Acceptance CTA */}
        <section className="bg-slate-900 text-white rounded-3xl p-5 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-5">
          <div className="space-y-1.5 max-w-2xl">
            <div className="text-xs font-semibold text-emerald-400">Groupe Genuis Box · WhatsAds V1</div>
            <h2 className="font-display text-lg sm:text-xl font-bold">
              Prêt à démarrer dans un cadre clair, transparent et sécurisé ?
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              Une question juridique ou relative à la confidentialité ? Contactez nos équipes à{' '}
              <span className="font-mono text-emerald-300">legal@whatsads.com</span> ou{' '}
              <span className="font-mono text-emerald-300">privacy@whatsads.com</span>.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {onOpenContact && (
              <button
                type="button"
                onClick={onOpenContact}
                className="px-4 py-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs font-semibold text-emerald-300 transition-colors"
              >
                Contacter l’assistance
              </button>
            )}
            <button
              type="button"
              onClick={onBack}
              className="px-4 py-2.5 rounded-xl border border-slate-700 hover:border-slate-500 text-xs font-semibold text-white transition-colors"
            >
              {backLabel}
            </button>
            <button
              type="button"
              onClick={() => onOpenAuth('register', 'advertiser')}
              className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-bold transition-colors"
            >
              Créer mon compte WhatsAds
            </button>
          </div>
        </section>

        <div className="md:hidden">
          <ThemeSwitcher variant="drawer" />
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white py-6 px-4 sm:px-6">
        <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-2">
            <BrandLogo size="xs" labelClassName="text-sm" />
            <span>·</span>
            <span className="text-emerald-700 font-medium">Une plateforme du groupe Genuis Box</span>
          </div>
          <div className="w-full sm:w-auto flex flex-wrap items-center justify-center sm:justify-end gap-4">
            {onOpenAbout && (
              <button
                type="button"
                onClick={onOpenAbout}
                className="hover:text-emerald-700 font-semibold transition-colors text-center sm:text-left"
              >
                À propos
              </button>
            )}
            {onOpenContact && (
              <button
                type="button"
                onClick={onOpenContact}
                className="hover:text-emerald-700 font-semibold transition-colors text-center sm:text-left"
              >
                Contact
              </button>
            )}
            <button
              type="button"
              onClick={() => onSwitchDoc('privacy')}
              className={`hover:text-slate-900 transition-colors text-center sm:text-left ${
                activeDoc === 'privacy' ? 'font-bold text-emerald-700 underline underline-offset-4' : ''
              }`}
            >
              Politique de confidentialité
            </button>
            <button
              type="button"
              onClick={() => onSwitchDoc('terms')}
              className={`hover:text-slate-900 transition-colors text-center sm:text-left ${
                activeDoc === 'terms' ? 'font-bold text-emerald-700 underline underline-offset-4' : ''
              }`}
            >
              Politique d’utilisation & Conditions
            </button>
          </div>
        </div>
        <div className="max-w-7xl mx-auto mt-4 pt-3.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-row flex-nowrap items-center justify-between gap-2 text-[9.5px] min-[390px]:text-[10.5px] sm:text-xs text-slate-500 dark:text-slate-400">
          <span className="whitespace-nowrap truncate">Copyright 2026 WhatsAds/Genuis Box.</span>
          <span className="whitespace-nowrap shrink-0 font-medium text-slate-600 dark:text-slate-300">
            Développé par <strong className="font-bold text-emerald-700 dark:text-emerald-400">Genuis Box</strong>.
          </span>
        </div>
      </footer>
    </div>
  );
}
