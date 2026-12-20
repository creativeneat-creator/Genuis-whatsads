import { randomUUID } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync, deleteRemotePostgresRow } from '../../db/sync.service.ts';
import { getPublicSiteConfig } from './siteConfig.service.ts';
import {
  formatSmartCurrencyAmount,
  resolvePublicPricingSnapshot,
  type ResolvedPublicPricingSnapshot,
} from '../finance/currencyPricing.service.ts';

function propagateFaqDeletions(ids: string[]): void {
  if (ids.length === 0) return;
  for (const id of ids) {
    if (id) void deleteRemotePostgresRow('faq_items', id).catch(() => {});
  }
  schedulePostgresTablesSync(['faq_items'], 600);
}

function deleteFaqItemsWhere(db: ReturnType<typeof getDb>, whereSql: string): number {
  const rows = db.prepare(`SELECT id FROM faq_items WHERE ${whereSql}`).all() as Array<{ id: string }>;
  if (rows.length === 0) return 0;
  const ids = rows.map((r) => String(r.id));
  const res = db.prepare(`DELETE FROM faq_items WHERE ${whereSql}`).run();
  propagateFaqDeletions(ids);
  return Number(res.changes || 0);
}

function deduplicateFaqByQuestion(db: ReturnType<typeof getDb>, keep: 'MIN' | 'MAX'): number {
  const whereSql = `rowid NOT IN (SELECT ${keep}(rowid) FROM faq_items GROUP BY LOWER(TRIM(question)))`;
  return deleteFaqItemsWhere(db, whereSql);
}

export type FaqCategory = 'general' | 'advertiser' | 'publisher' | 'agency';

export interface FaqItemRecord {
  id: string;
  category: FaqCategory;
  question: string;
  answer: string;
  tags: string;
  sortOrder: number;
  active: boolean;
  helpfulYes: number;
  helpfulNo: number;
  viewsCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PublicFaqItem {
  id: string;
  category: FaqCategory;
  question: string;
  answer: string;
  tags: string;
  sortOrder: number;
}

const VALID_CATEGORIES: readonly FaqCategory[] = ['general', 'advertiser', 'publisher', 'agency'];

function normalizeFaqQuestionKey(raw: string): string {
  return String(raw || '')
    .replace(/\{\{site_name\}\}/gi, 'whatsads')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function normalizeFaqCategory(raw: unknown): FaqCategory {
  const val = String(raw || '').trim().toLowerCase();
  return (VALID_CATEGORIES as readonly string[]).includes(val) ? (val as FaqCategory) : 'general';
}

const DEFAULT_FAQ_SEEDS: Array<{
  category: FaqCategory;
  question: string;
  answer: string;
  tags: string;
  sortOrder: number;
}> = [
  // GENERAL
  {
    category: 'general',
    question: 'Comment fonctionne {{site_name}} concrètement ?',
    answer:
      '{{site_name}} met en relation directe les annonceurs (commerces, marques, particuliers) avec des éditeurs, créateurs et agences certifiés sur WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram et web. Vous lancez une annonce, choisissez votre budget et ne financez que les interactions vérifiées.',
    tags: 'fonctionnement principe demarrer inscription canaux whatsapp tiktok youtube telegram facebook instagram',
    sortOrder: 1,
  },
  {
    category: 'general',
    question: 'Quels réseaux sociaux et canaux sont pris en charge (WhatsApp, TikTok, YouTube, Telegram, Instagram, Facebook, Web) ?',
    answer:
      '{{site_name}} couvre 8 canaux complémentaires : Statuts WhatsApp (CPV/CPM/CPC/CPL/CPA/Forfait/CPD), Chaînes WhatsApp (flux abonnés), TikTok (OAuth officiel & attribution), YouTube Power-Boost (vues vidéo ≥ 30s Proof-of-Watch & actions certifiées abonnés/likes/commentaires), Canaux Telegram (vérification Bot API), Instagram (Stories & Reels), Pages & Groupes Facebook, ainsi que Sites Web & Kit QR Boutique O2O. Tous les canaux bénéficient de la protection anti-fraude et de la validation des preuves WhatsAds Proof Intelligence.',
    tags: 'whatsapp statut chaine tiktok youtube telegram instagram facebook site web qr boutique canaux reseaux 8 canaux',
    sortOrder: 2,
  },
  {
    category: 'general',
    question: 'Dans quels pays WhatsAds est-il disponible et quels indicatifs téléphoniques sont pris en charge ?',
    answer:
      '{{site_name}} est disponible à l’international dans plus de 195 pays. Tous les indicatifs téléphoniques internationaux (+229, +225, +228, +221, +237, +33, +1, +44…) sont acceptés pour la création de profil. La plateforme s’adapte automatiquement à votre zone : devises locales (FCFA XOF/XAF, EUR, USD, CAD), passerelles Mobile Money régionales (MTN, Moov, Orange, Wave, Celtiis) et cartes bancaires internationales.',
    tags: '195 pays international indicatifs telephone devises multi devises xof xaf eur usd mondial',
    sortOrder: 3,
  },
  {
    category: 'general',
    question: 'Comment mes retraits financiers sont-ils sécurisés et pourquoi aucun SMS n’est envoyé à chaque retrait ?',
    answer:
      'Pour protéger vos fonds sans ralentissement ni risque de panne de réseau SMS chez les opérateurs, chaque retrait financier est validé instantanément et en toute sécurité par votre Code PIN personnel (4 à 6 chiffres) configuré dans votre profil. La confirmation par SMS n’est utilisée qu’une seule fois lors de la création initiale de votre compte mobile pour certifier votre numéro.',
    tags: 'securite retraits code pin validation immediate fonds virement protection zero sms',
    sortOrder: 4,
  },
  {
    category: 'general',
    question: 'Comment {{site_name}} garantit-il des comptes authentiques et une audience 100 % réelle aux annonceurs ?',
    answer:
      'Pour éradiquer les fermes de clics et faux profils, notre système vérifie chaque compte dès l’inscription : blocage strict des numéros virtuels VoIP, filtrage des adresses e-mails temporaires ou jetables et validation des interactions réelles. Vous investissez exclusivement sur de véritables personnes et des audiences humaines certifiées.',
    tags: 'comptes authentiques audience reelle anti robot voip faux comptes securite annonceur verifie',
    sortOrder: 5,
  },
  {
    category: 'general',
    question: 'Mes contacts WhatsApp ou mes données personnelles sont-ils partagés ?',
    answer:
      'Jamais. Aucun carnet d’adresses n’est collecté, exporté ou vendu. Chaque éditeur publie librement ses annonces sur ses propres statuts ou chaînes et seul le lien de suivi publicitaire est mesuré de manière anonyme.',
    tags: 'confidentialite contacts vie privee securite rgpd whatsapp donnees',
    sortOrder: 6,
  },
  {
    category: 'general',
    question: 'Quels moyens de paiement et devises sont pris en charge ?',
    answer:
      'La plateforme est multi-devises (FCFA XOF, XAF, EUR, USD, CAD…) et compatible avec les paiements Mobile Money (MTN, Moov, Orange, Wave, Celtiis selon les pays), le virement bancaire, les cartes bancaires internationales (Visa, Mastercard) et les passerelles partenaires sécurisées.',
    tags: 'paiement mobile money mtn moov orange wave virement bancaire feexpay devise xof xaf eur usd carte',
    sortOrder: 7,
  },
  {
    category: 'general',
    question: 'Comment contacter l’assistance humaine en cas de blocage ?',
    answer:
      'Notre équipe basée à {{support_address}} est joignable directement par téléphone au {{support_phone}}, sur WhatsApp ou par email à {{support_email}}.',
    tags: 'support contact aide telephone email adresse cotonou benin whatsapp assistance',
    sortOrder: 8,
  },

  // ADVERTISER
  {
    category: 'advertiser',
    question: 'Suis-je facturé si des robots ou des clics suspects touchent mon lien ?',
    answer:
      'Non. Notre bouclier anti-fraude analyse chaque clic (fréquence, empreinte technique, incohérences) et bloque automatiquement les interactions anormales : vous ne payez jamais pour le trafic filtré.',
    tags: 'anti-fraude fraude robot bot clic invalide facturation protection budget',
    sortOrder: 1,
  },
  {
    category: 'advertiser',
    question: 'Comment créer et visualiser ma campagne avant de payer ?',
    answer:
      'Le mode Express 3 minutes vous guide en 4 étapes : objectif, visuel avec aperçu immédiat (optimisé automatiquement), zone géographique (pays, ville, quartier) et budget libre. Vous voyez votre estimation avant validation.',
    tags: 'creer campagne express apercu visuel ciblage ville pays budget estimation',
    sortOrder: 2,
  },
  {
    category: 'advertiser',
    question: 'Comment mes fonds sont-ils protégés en cas de litige ?',
    answer:
      'Chaque opération est inscrite dans un Grand Livre comptable équilibré. En cas de contestation ciblée sur une campagne, seul le montant concerné est mis en attente d’arbitrage sans bloquer le reste de votre portefeuille.',
    tags: 'litige sequestre portefeuille remboursement grand livre protection fonds',
    sortOrder: 3,
  },
  {
    category: 'advertiser',
    question: 'Puis-je suivre les clics, contacts et ventes en temps réel ?',
    answer:
      'Oui. Dès la mise en ligne, votre tableau de bord affiche en direct les clics valides, les prospects générés, les ventes confirmées et la répartition géographique de votre trafic.',
    tags: 'statistiques temps reel clics leads ventes carte trafic tableau de bord',
    sortOrder: 4,
  },

  // PUBLISHER
  {
    category: 'publisher',
    question: 'Combien puis-je gagner en publiant des campagnes sur mes canaux ?',
    answer:
      'Votre rémunération dépend du modèle de la campagne (coût par clic valide ou forfait), de la taille de votre audience et de votre statut (Particulier Simple, Micro-Créateur ou Influenceur Certifié).',
    tags: 'gains revenus tarif cpc forfait remuneration statut createur influenceur',
    sortOrder: 1,
  },
  {
    category: 'publisher',
    question: 'Quand et comment puis-je retirer mes gains ?',
    answer:
      'Une fois le contrôle qualité automatique validé, vos revenus deviennent immédiatement disponibles au retrait vers votre numéro Mobile Money ou votre compte enregistré dans l’onglet Profil.',
    tags: 'retrait retirer gains delai paiement mobile money portefeuille solde',
    sortOrder: 2,
  },
  {
    category: 'publisher',
    question: 'Comment augmenter mon score de confiance et devenir Influenceur Certifié ?',
    answer:
      'Complétez votre profil d’audience, calibrez vos canaux actifs via votre lien de test et publiez sérieusement les campagnes acceptées. Les profils vérifiés accèdent à des campagnes et tarifs supérieurs.',
    tags: 'score confiance badge verifie calibrage influenceur certifie palier',
    sortOrder: 3,
  },
  {
    category: 'publisher',
    question: 'Suis-je obligé d’accepter toutes les publicités proposées ?',
    answer:
      'Non. Vous gardez un contrôle total sur votre audience : vous consultez l’aperçu exact de chaque annonce et acceptez uniquement celles qui correspondent à vos abonnés.',
    tags: 'refuser accepter proposition annonce controle audience liberte',
    sortOrder: 4,
  },

  // AGENCY
  {
    category: 'agency',
    question: 'Comment gérer plusieurs clients depuis un même compte Agence ?',
    answer:
      'L’espace Agence centralise toutes vos fiches clients, leurs budgets alloués, vos commissions personnalisées et leurs campagnes respectives sans avoir à changer de compte.',
    tags: 'agence clients multi-comptes gestion portefeuille commission honoraires',
    sortOrder: 1,
  },
  {
    category: 'agency',
    question: 'Puis-je envoyer un lien de suivi en direct à mon client ?',
    answer:
      'Oui. Chaque fiche client génère un lien de rapport dédié consultable en un clic, qui présente les performances de ses campagnes tout en gardant vos marges et paramètres internes confidentiels.',
    tags: 'lien client rapport partage performance transparence marge confidentiel',
    sortOrder: 2,
  },
  {
    category: 'agency',
    question: 'Comment sont calculés et facturés les honoraires d’agence ?',
    answer:
      'Vous définissez un taux d’honoraires global ou personnalisé par client et choisissez entre facturation via le portefeuille Agence ou règlement direct par le client.',
    tags: 'honoraires commission facturation bps client portefeuille agence',
    sortOrder: 3,
  },
  {
    category: 'agency',
    question: 'Peut-on cibler plusieurs pays et quartiers pour différents clients ?',
    answer:
      'Oui. Chaque campagne créée pour un client peut cibler avec précision le pays, la ville, le quartier, la langue et les centres d’intérêt adaptés à sa zone commerciale.',
    tags: 'ciblage geographique international multi-pays villes quartiers clients',
    sortOrder: 4,
  },
];

const WORTH_FAQ_V2_SEEDS: Array<{
  category: FaqCategory;
  question: string;
  answer: string;
  tags: string;
  sortOrder: number;
}> = [
  {
    category: 'advertiser',
    question: 'Comment fonctionne la facturation à la vue (CPV / CPM) sur Statut WhatsApp avec WhatsAds ?',
    answer:
      'Le protocole WhatsAds Proof Intelligence distingue quatre niveaux de preuve (P1 publication déclarée, P2 authenticité média, P3 affichage documenté par capture originale horodatée sur visuel officiel WhatsAds, P4 clics et conversions Tracking WhatsAds). En mode CPV ou CPM sur Statut WhatsApp, le budget est protégé sous séquestre et réglé uniquement par incrément validé : les compteurs observés sont qualifiés de « vues documentées P3 ».',
    tags: 'cpv cpm vues statut whatsapp whatsads p1 p2 p3 p4 preuve sequestre',
    sortOrder: 5,
  },
  {
    category: 'publisher',
    question: 'Quelles sont les règles pour faire valider mes vues Statut WhatsApp sur WhatsAds ?',
    answer:
      'Téléchargez le visuel officiel généré pour votre mission, publiez-le tel quel sur votre Statut WhatsApp, puis ouvrez votre créneau T+6h / T+18h / T+24h pour obtenir votre code session éphémère et téléverser la capture d’écran originale (ou vidéo native) immédiatement, sans recadrage ni modification. En cas de mise en examen ou de refus, vous disposez d’un droit de recours direct vers l’équipe conformité.',
    tags: 'capture originale preuve vues whatsads session recours retouche',
    sortOrder: 5,
  },
  {
    category: 'general',
    question: 'WhatsAds collecte-t-il les numéros des personnes qui regardent mes statuts WhatsApp ?',
    answer:
      'Non, strictement jamais. {{site_name}} interdit toute collecte du carnet d’adresses, des numéros de spectateurs, des discussions privées ou de la géolocalisation GPS en arrière-plan. Seule la capture du compteur global de vues et la vérification de conformité du média sont traitées avec purge programmée.',
    tags: 'confidentialite spectateurs numeros whatsapp vie privee rgpd purge whatsads',
    sortOrder: 5,
  },
  {
    category: 'advertiser',
    question: 'Comment fonctionne la facturation à la vue (CPV / CPM) et le suivi TikTok sur WhatsAds ?',
    answer:
      'Sur TikTok, WhatsAds Proof Intelligence sépare strictement trois familles de données : les compteurs officiels TikTok (vues, likes, commentaires, partages, abonnés), les preuves complémentaires (marquage média, empreinte, capture consentie) et les interactions WhatsAds Attribution (clics, leads, conversions). En CPV/CPM TikTok, seuls les incréments validés par le moteur antifraude sont facturés, sans jamais présenter le view_count TikTok comme une certification de spectateurs humains uniques ni attribuer automatiquement toute variation d’abonnés à la campagne.',
    tags: 'tiktok cpv cpm oauth vues abonnes likes commentaires partages attribution whatsads',
    sortOrder: 6,
  },
];

function ensureDefaultFaqsSeeded(): void {
  const db = getDb();
  const now = new Date().toISOString();
  const seededFlag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_seeded_v1'")
    .get() as { value: string } | undefined;

  if (seededFlag?.value !== 'true') {
    const existingCount = (db.prepare('SELECT COUNT(*) as cnt FROM faq_items').get() as { cnt: number }).cnt;
    if (existingCount === 0) {
      const insertStmt = db.prepare(`
        INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
      `);
      for (const item of DEFAULT_FAQ_SEEDS) {
        insertStmt.run(randomUUID(), item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
      }
    }
    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_seeded_v1', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const worthFaqV4Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'worth_faq_seeded_v4'")
    .get() as { value: string } | undefined;

  if (worthFaqV4Flag?.value !== 'true') {
    // Nettoyer d'éventuelles anciennes entrées FAQ contenant WORTH ou des noms d'outils techniques exposés
    deleteFaqItemsWhere(
      db,
      `UPPER(question) LIKE '%WORTH%' OR UPPER(answer) LIKE '%WORTH%' OR LOWER(answer) LIKE '%canva%' OR LOWER(answer) LIKE '%photoshop%'`
    );

    const checkExists = db.prepare('SELECT id FROM faq_items WHERE question = ? LIMIT 1');
    const insertStmt = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);
    for (const item of WORTH_FAQ_V2_SEEDS) {
      if (!checkExists.get(item.question)) {
        insertStmt.run(randomUUID(), item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
      }
    }
    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('worth_faq_seeded_v4', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV7Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v7_multichannel_sla_clean'")
    .get() as { value: string } | undefined;

  if (faqV7Flag?.value !== 'true') {
    // 1. Supprimer les anciennes entrées mentionnant WORTH ou outils tiers internes et dédupliquer par question normalisée
    deleteFaqItemsWhere(
      db,
      `UPPER(question) LIKE '%WORTH%' OR UPPER(answer) LIKE '%WORTH%' OR LOWER(answer) LIKE '%canva%' OR LOWER(answer) LIKE '%photoshop%'`
    );
    deduplicateFaqByQuestion(db, 'MIN');

    // Désactiver les anciennes formulations obsolètes / ambiguës
    db.prepare(`
      UPDATE faq_items
      SET active = 0, updated_at = ?
      WHERE question IN (
        'Combien puis-je gagner en publiant des campagnes sur mes canaux ?',
        'Quand et comment puis-je retirer mes gains ?',
        'Combien je touche par vue (dès 1 FCFA/vue minimum) et comment est partagé le revenu ?'
      )
    `).run(now);

    const v7Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      {
        category: 'publisher',
        question: 'Quel est le seuil minimum de retrait et combien de temps prend le paiement ?',
        answer:
          'Dans le cadre du programme Pioneer 100, les 100 premiers éditeurs peuvent retirer leur tout premier paiement dès 500 FCFA, puis le seuil passe à 2 500 FCFA. Les éditeurs fiables (score >= 75) bénéficient du Fast-Track instantané sur Mobile Money (MTN, Moov, Wave, Orange, Celtiis) ; les autres demandes suivent 3 vagues quotidiennes (10h, 15h, 20h) avec garantie SLA 24h : si un retrait dépasse 24h par la faute interne de WhatsAds, les frais sont annulés à 0 %. En revanche, si le dépassement est dû à une cause externe indépendante de WhatsAds (panne ou maintenance opérateur Mobile Money/banque, numéro ou coordonnées erronés, contrôle KYC/anti-fraude ou force majeure), les frais standards restent applicables.',
        tags: 'retrait minimum 500 2500 pioneer 100 fast-track vague sla 24h mobile money gratuit interne externe',
        sortOrder: 2,
      },
      {
        category: 'publisher',
        question: 'Comment être sûr que l’annonceur a déjà payé avant que je publie ?',
        answer:
          'Chaque mission acceptée affiche un badge « Budget garanti & bloqué sous séquestre » accompagné d’un Reçu de Séquestre Transparent (#ESC-...) téléchargeable. Cela certifie que l’annonceur a pré-déposé 100 % du budget sur le Grand Livre WhatsAds avant votre publication.',
        tags: 'recu sequestre transparent escrow garanti budget bloque paiement assure',
        sortOrder: 4,
      },
      {
        category: 'advertiser',
        question: 'Comment tournent les annonces sur WhatsAds : est-ce un système d’enchères ?',
        answer:
          'Non : WhatsAds remplace les enchères RTB opaques par un matching méritocratique transparent. Vous fixez un prix fixe encadré (dès 2,5 FCFA/vue ou CPM 2 500 FCFA, CPC, CPL, CPA, Forfait ou Coût par Jour CPD) ; les éditeurs dont le pays, la langue, les centres d’intérêt et le score de confiance correspondent reçoivent la mission en priorité.',
        tags: 'encheres algorithme diffusion matching prix fixe 2.5 fcfa cpm cpd',
        sortOrder: 2,
      },
      {
        category: 'publisher',
        question: 'Combien je touche par vue (dès 1 FCFA/vue minimum) et comment est calculé le gain net ?',
        answer:
          'Les annonceurs paient au minimum 2,5 FCFA par vue (CPM 2 500 FCFA, modulé selon le pays et le secteur). WhatsAds garantit aux éditeurs une rémunération nette dès 1 FCFA/vue minimum en CPV/CPM, ainsi que des revenus compétitifs sur clics (CPC), prospects (CPL), ventes (CPA), forfaits de diffusion et présence quotidienne (CPD). Les frais techniques de réseau sont directement intégrés sans surprise.',
        tags: '1 fcfa vue remuneration cpm cpv cpc cpd revenu net',
        sortOrder: 1,
      },
      {
        category: 'general',
        question: 'Quels réseaux sociaux et canaux sont pris en charge (WhatsApp, TikTok, Telegram, Instagram, Facebook, Web) ?',
        answer:
          '{{site_name}} couvre 7 canaux complémentaires : Statuts WhatsApp (CPV/CPM/CPC/CPL/CPA/Forfait/CPD), Chaînes WhatsApp (annonces sponsorisées dans les flux abonnés), TikTok (API OAuth officielle & attribution clics/ventes), Canaux Telegram (vérification Bot API + liens suivis), Instagram (Stories & Bio avec mesure P3/P4), Pages & Groupes Facebook, ainsi que Sites Web & Boutiques locales via le Kit QR Boutique O2O.',
        tags: 'whatsapp statut chaine tiktok telegram instagram facebook site web qr boutique canaux reseaux',
        sortOrder: 2,
      },
      {
        category: 'advertiser',
        question: 'Comment fonctionnent les campagnes sur Chaîne WhatsApp et Telegram sur WhatsAds ?',
        answer:
          'Les Chaînes WhatsApp et Canaux Telegram permettent de toucher des communautés thématiques à forte rétention (actualité, tech, emploi, mode, sport). Sur Telegram, la vérification via Bot API atteste l’existence du canal et son nombre d’abonnés ; sur les deux canaux, chaque publication intègre votre lien Tracked WhatsAds et/ou un visuel avec capture P3 pour mesurer précisément vues, clics, leads et conversions.',
        tags: 'chaine whatsapp telegram canal bot api abonnes publication cpc cpl cpm cpv',
        sortOrder: 7,
      },
      {
        category: 'advertiser',
        question: 'Comment diffuser et mesurer une campagne sur Instagram, Facebook et Sites Web / Kit QR ?',
        answer:
          'Sur Instagram (Stories/Reels/Bio) et Facebook (Pages/Groupes/Stories), les créateurs publient votre visuel officiel accompagné de votre lien WhatsAds Attribution (et/ou capture de portée P3). Sur les Sites Web partenaires et en boutique physique via le Kit QR Boutique O2O, chaque scan QR ou clic web est tracé en temps réel dans votre tableau de bord avec protection anti-fraude P4.',
        tags: 'instagram facebook story page groupe site web kit qr o2o boutique clics conversions',
        sortOrder: 8,
      },
      {
        category: 'publisher',
        question: 'Puis-je monétiser plusieurs réseaux à la fois (WhatsApp, TikTok, Telegram, Facebook, Instagram) ?',
        answer:
          'Oui. Depuis votre Espace Éditeur (onglet Canaux), vous pouvez déclarer et calibrer autant de canaux actifs que vous possédez : Statut WhatsApp, Chaîne WhatsApp, compte TikTok (OAuth), Canal Telegram (Bot API), compte Instagram, Page Facebook ou Site Web. Chaque canal reçoit des missions adaptées à son audience et à ses modèles (CPV, CPM, CPC, CPL, CPA, Forfait ou CPD).',
        tags: 'multi-canaux monetiser whatsapp tiktok telegram facebook instagram site web editeur',
        sortOrder: 7,
      },
    ];

    const checkQ = db.prepare('SELECT id FROM faq_items WHERE LOWER(TRIM(question)) = LOWER(TRIM(?)) LIMIT 1');
    const updateQ = db.prepare('UPDATE faq_items SET category = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?');
    const insertQ = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);

    for (const item of v7Seeds) {
      const existing = checkQ.get(item.question) as { id: string } | undefined;
      if (existing) {
        updateQ.run(item.category, item.answer, item.tags, item.sortOrder, now, existing.id);
      } else {
        insertQ.run(randomUUID(), item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
      }
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v7_multichannel_sla_clean', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV8Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v8_rich_roles_payout_terms'")
    .get() as { value: string } | undefined;

  if (faqV8Flag?.value !== 'true') {
    const v8Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      // PUBLISHER: Conditions précises de retrait Mobile Money
      {
        category: 'publisher',
        question: 'Quelles sont les conditions exactes de retrait Mobile Money (délai 24h, 0 % frais si retard interne WhatsAds et motifs de prolongation) ?',
        answer:
          'Les retraits Mobile Money (MTN, Moov, Wave, Orange, Celtiis) respectent 4 règles strictes de transparence :\n1. **Campagnes terminées et validées uniquement** : Les gains ne deviennent disponibles pour un retrait que lorsque la campagne publicitaire associée est intégralement terminée et que la validité des preuves (captures horodatées P3, clics et interactions réelles) a été formellement validée.\n2. **Délai standard sous 24h ouvrées max** : Les créateurs fiables (score ≥ 75) bénéficient du Fast-Track instantané, tandis que les autres demandes sont exécutées lors de 3 vagues quotidiennes (10h, 15h, 20h UTC+1) avec un délai garanti de 24h ouvrées max.\n3. **0 % de frais si faute WhatsAds** : Les frais de retrait sont intégralement annulés à 0 % exclusivement si le dépassement du délai de 24h relève d’une faute ou d’un retard interne direct imputable à WhatsAds. En revanche, si le retard est dû à une cause externe indépendante (panne ou maintenance opérateur Mobile Money/banque, numéro bénéficiaire erroné, force majeure), les frais standards s’appliquent.\n4. **Prolongation pour audit anti-fraude** : Les demandes de paiement peuvent dépasser 24h si un examen de sécurité approfondi est requis en raison de suspicions de fraude (clics robots, faux comptes, captures retouchées) ou de constats d’activité illégale ou non conforme.',
        tags: 'retrait conditions delai 24h 0 pourcent frais retard interne faute whatsads fraude kyc mobile money termine valide',
        sortOrder: 1,
      },
      {
        category: 'publisher',
        question: 'Quand mes gains passent-ils de « En séquestre » à « Solde disponible pour retrait » ?',
        answer:
          'Pendant la durée de diffusion d’une campagne, votre rémunération prévisionnelle est consignée sous séquestre sécurisé (#ESC). Les gains sont débloqués et transférés vers votre solde disponible uniquement après la fin effective de la campagne et la validation définitive des preuves de diffusion par le protocole WhatsAds (sous 24h après la fin du créneau). Une campagne interrompue pour non-publication ou rejetée pour triche ne génère aucun versement.',
        tags: 'sequestre solde disponible deblocage campagne terminee validee fin preuve',
        sortOrder: 3,
      },
      {
        category: 'publisher',
        question: 'Comment profiter du premier retrait dès 500 FCFA avec le programme Pioneer 100 ?',
        answer:
          'Le programme Pioneer 100 est une opportunité exclusive réservée aux 100 premiers éditeurs certifiés de WhatsAds : il vous permet d’effectuer votre tout premier retrait Mobile Money dès seulement 500 FCFA de gains validés (au lieu du seuil standard de 2 500 FCFA). Dès que votre premier retrait test est complété, le seuil standard de 2 500 FCFA s’applique pour vos demandes suivantes.',
        tags: 'pioneer 100 seuil 500 fcfa premier retrait test 2500 mobile money',
        sortOrder: 4,
      },

      // ADVERTISER: Déblocage sur campagnes terminées, ciblage géo/intérêts, budget non consommé
      {
        category: 'advertiser',
        question: 'Quand mon budget publicitaire est-il débité et que devient la partie non consommée ?',
        answer:
          'Votre budget de campagne est consigné sous séquestre (#ESC) dans le Grand Livre comptable au lancement. Il n’est définitivement débité et versé aux créateurs qu’une fois la campagne totalement terminée et ses résultats (vues P3, clics qualifiés, conversions) contrôlés et validés. Si votre objectif est atteint avant d’épuiser le budget, ou si vous arrêtez la campagne, tout reliquat non consommé est automatiquement recrédité sur votre solde disponible.',
        tags: 'budget sequestre debit campagne terminee validee reliquat solde disponible remboursement',
        sortOrder: 2,
      },
      {
        category: 'advertiser',
        question: 'Comment cibler mes publicités par pays, ville, langue, âge et centres d’intérêt ?',
        answer:
          'En Mode Express ou Mode Avancé, vous paramétrez votre audience sur mesure : sélectionnez le pays et la devise (Bénin, Côte d’Ivoire, Sénégal, Togo, Cameroun, France, etc.), spécifiez la ville ou zone (ex: Cotonou, Abidjan, Dakar), la langue de diffusion, la tranche d’âge cible et jusqu’à 6 centres d’intérêt thématiques (E-commerce, Tech, Mode & Beauté, Restauration, Immobilier, etc.). WhatsAds sélectionne automatiquement les créateurs dont l’audience certifiée correspond exactement à vos critères.',
        tags: 'ciblage pays ville zone langue age centres interet audience matching',
        sortOrder: 4,
      },
      {
        category: 'advertiser',
        question: 'Puis-je stopper une campagne en cours et récupérer mon budget ?',
        answer:
          'Oui, à tout moment et en 1 clic. Depuis votre tableau de bord Annonceur (ou Agency Center), le bouton « Arrêter » stoppe immédiatement la diffusion et applique un protocole de protection en 2 temps :\n\n1. **Déblocage immédiat du budget non engagé** : La portion de budget sous séquestre non encore acceptée par des éditeurs est instantanément débloquée et replacée sur votre solde disponible. Aucune nouvelle proposition n’est envoyée.\n2. **Sécurisation stricte des missions en cours (statut « Arrêt en cours »)** : Les fonds couvrant les éditeurs ayant déjà accepté la mission, publié votre visuel ou soumis des preuves restent temporairement réservés sous séquestre. Les créateurs ayant travaillé sont assurés d’être rémunérés pour leurs diffusions valides, et vous ne payez que les résultats réels et vérifiés (Proof Intelligence P3/P4).\n3. **Restitution automatique du reliquat final** : Dès validation des preuves ou expiration du délai de soumission, tout reliquat budgétaire non consommé est automatiquement restitué à 100 % sur votre solde disponible, et la campagne passe en statut « Arrêtée ». WhatsAds ne prélève aucun frais d’annulation.',
        tags: 'stopper campagne pause arreter recuperer budget solde instantane sequestre reliquat restitution',
        sortOrder: 6,
      },

      // AGENCY: Cloisonnement multi-clients, marges confidentielles, modes de facturation
      {
        category: 'agency',
        question: 'Comment l’Agency Center protège-t-il la confidentialité de mes marges vis-à-vis de mes clients ?',
        answer:
          'L’Agency Center offre un cloisonnement étanche : vous définissez votre taux d’honoraires (marge personnalisée par client ou en BPS). Lorsque vous partagez le lien de rapport en direct à votre client, celui-ci accède à une interface en marque blanche affichant la portée et les conversions réelles sans jamais révéler vos marges brutes ni les tarifs de reversement aux éditeurs.',
        tags: 'agence marges confidentiel marque blanche rapport client honoraires bps',
        sortOrder: 2,
      },
      {
        category: 'agency',
        question: 'Quels sont les 3 modes de facturation disponibles pour les comptes clients gérés ?',
        answer:
          'WhatsAds propose trois options adaptées aux pratiques d’agence : 1. **Portefeuille Agence** (l’agence finance les campagnes depuis son solde global et refacture son client) ; 2. **Direct Client** (le client approvisionne directement son propre sous-compte) ; 3. **Forfait Mensuel (Retainer)** pour la gestion continue multi-canaux avec reporting unifié.',
        tags: 'agence facturation modes portefeuille direct client retainer forfait',
        sortOrder: 3,
      },

      // GENERAL: Propriété exclusive de Genuis Box & Écosystème
      {
        category: 'general',
        question: 'Qui est le propriétaire et éditeur de WhatsAds ?',
        answer:
          'WhatsAds est une régie publicitaire multi-canaux développée et détenue à 100 % par le groupe technologique **Genuis Box**. Le groupe Genuis Box réunit 3 plateformes complémentaires : **Genuis SEO** (optimisation du positionnement et visibilité durable sur les moteurs de recherche), **Geniis** (solutions digitales et automatisation intelligente) et **WhatsAds** (régie publicitaire multi-canaux & séquestre #ESC). Le siège et les équipes opérationnelles sont basés à Cotonou (Bénin).',
        tags: 'genuis box proprietaire editeur genuis seo geniis whatsads cotonou benin holding',
        sortOrder: 1,
      },
      {
        category: 'general',
        question: 'Pourquoi la publicité sur les statuts WhatsApp et réseaux sociaux est-elle si performante ?',
        answer:
          'La diffusion sur les statuts WhatsApp, chaînes et comptes de créateurs locaux capte une attention humaine intime et authentique (taux d’ouverture > 35 %), bien supérieure aux bannières web classiques. WhatsAds y apporte la sécurité institutionnelle : budget sous séquestre #ESC, matching méritocratique sans enchères et bouclier anti-fraude certifié.',
        tags: 'performance statut whatsapp attention taux ouverture sequestre retour sur investissement',
        sortOrder: 3,
      },
    ];

    const checkQ = db.prepare('SELECT id FROM faq_items WHERE LOWER(TRIM(question)) = LOWER(TRIM(?)) LIMIT 1');
    const updateQ = db.prepare('UPDATE faq_items SET category = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?');
    const insertQ = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);

    for (const item of v8Seeds) {
      const existing = checkQ.get(item.question) as { id: string } | undefined;
      if (existing) {
        updateQ.run(item.category, item.answer, item.tags, item.sortOrder, now, existing.id);
      } else {
        insertQ.run(randomUUID(), item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
      }
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v8_rich_roles_payout_terms', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV9Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v9_youtube_power_boost'")
    .get() as { value: string } | undefined;

  if (faqV9Flag?.value !== 'true') {
    // Update the general networks FAQ to include YouTube (8 channels)
    db.prepare(`
      UPDATE faq_items
      SET question = 'Quels réseaux sociaux et canaux sont pris en charge (WhatsApp, TikTok, YouTube, Telegram, Instagram, Facebook, Web) ?',
          answer = '{{site_name}} couvre 8 canaux complémentaires : Statuts WhatsApp, Chaînes WhatsApp, TikTok, YouTube Power-Boost (vues vidéo ≥ 30s & actions certifiées), Canaux Telegram, Instagram (Stories & Reels), Pages & Groupes Facebook, ainsi que Sites Web & Kit QR Boutique O2O. Tous les canaux bénéficient du contrôle anti-fraude et de la vérification des captures WhatsAds Proof Intelligence.',
          tags = 'whatsapp statut chaine tiktok youtube telegram instagram facebook site web qr boutique canaux reseaux',
          updated_at = ?
      WHERE question LIKE 'Quels réseaux sociaux et canaux sont pris en charge%'
    `).run(now);

    const v9Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      {
        category: 'advertiser',
        question: 'Comment promouvoir une vidéo YouTube et obtenir des vues ou actions (abonnements, likes, commentaires) ?',
        answer:
          'Avec **WhatsAds YouTube Power-Boost**, vous sélectionnez le canal **YouTube** pour booster une vidéo, un Short ou une chaîne. Vous choisissez entre le **CPV Vidéo (≥ 30s de lecture réelle sur YouTube)**, le **CPA Action certifiée** (Abonnés YouTube, Likes, Commentaires), le **CPC**, **CPM**, **CPL**, **Forfait** ou **CPD**. Important : le CPV YouTube est strictement lié aux vues obtenues sur la vidéo YouTube elle-même, et **n’est pas lié aux vues sur le Statut WhatsApp**.',
        tags: 'youtube video vues cpv 30s abonnement like commentaire cpa promotion chaine shorts',
        sortOrder: 3,
      },
      {
        category: 'publisher',
        question: 'Comment fonctionne le CPV YouTube et quelle est la pénalité en cas de désabonnement dans les 30 jours ?',
        answer:
          '1. **CPV YouTube = Vues sur la vidéo YouTube (≥ 30s)** : contrairement aux campagnes Statut WhatsApp, le CPV YouTube rémunère exclusivement les vues qualifiées mesurées sur la vidéo YouTube (Proof-of-Watch ≥ 30 secondes) et soumises au moteur de vérification des captures WhatsAds Proof Intelligence (OCR, empreinte dHash, anti-retouche).\n2. **Anti-Triche & Pénalité de désabonnement (30 jours)** : Si un utilisateur ou éditeur s’abonne à une chaîne ou effectue une action rémunérée puis **se désabonne dans les 30 jours**, son **Score de Confiance WhatsAds est automatiquement rétrogradé** (-15 points et alerte conformité) et **ses gains correspondants sont intégralement récupérés (clawback)** au profit de la campagne protégée.',
        tags: 'youtube cpv anti-triche penalite desabonnement 30 jours score confiance clawback recuperation gains',
        sortOrder: 5,
      },
      {
        category: 'general',
        question: 'Les campagnes YouTube bénéficient-elles des mêmes contrôles et vérifications de captures que WhatsApp et TikTok ?',
        answer:
          'Oui, à 100 %. Chaque preuve YouTube (capture YouTube Studio, Proof-of-Watch ≥ 30s ou preuve d’action) passe par l’intégralité des moteurs WhatsAds Proof Intelligence : empreinte binaire SHA-256 et perceptuelle dHash anti-doublon, détection de retouche ou synthèse IA, contrôle de monotonie des compteurs, analyse graphe fraude et verrou de rétention 30 jours.',
        tags: 'youtube controle verification capture proof intelligence anti-fraude dhash ocr',
        sortOrder: 4,
      },
    ];

    const checkQ = db.prepare('SELECT id FROM faq_items WHERE LOWER(TRIM(question)) = LOWER(TRIM(?)) LIMIT 1');
    const updateQ = db.prepare('UPDATE faq_items SET category = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?');
    const insertQ = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);

    for (const item of v9Seeds) {
      const existing = checkQ.get(item.question) as { id: string } | undefined;
      if (existing) {
        updateQ.run(item.category, item.answer, item.tags, item.sortOrder, now, existing.id);
      } else {
        insertQ.run(randomUUID(), item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
      }
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v9_youtube_power_boost', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV10Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v10_youtube_global_security_dedup'")
    .get() as { value: string } | undefined;

  if (faqV10Flag?.value !== 'true') {
    // 1. Purger définitivement tout vestige de WORTH ou anciens outils internes
    deleteFaqItemsWhere(
      db,
      `UPPER(question) LIKE '%WORTH%' OR UPPER(answer) LIKE '%WORTH%' OR LOWER(answer) LIKE '%canva%' OR LOWER(answer) LIKE '%photoshop%'`
    );

    // 2. Dédupliquer les questions existantes en ne conservant que l'entrée la plus récente
    deduplicateFaqByQuestion(db, 'MAX');

    // 3. Mettre à jour formellement les questions et réponses des 8 canaux incluant YouTube
    db.prepare(`
      UPDATE faq_items
      SET question = 'Quels réseaux sociaux et canaux sont pris en charge (WhatsApp, TikTok, YouTube, Telegram, Instagram, Facebook, Web) ?',
          answer = '{{site_name}} couvre 8 canaux complémentaires : Statuts WhatsApp (CPV/CPM/CPC/CPL/CPA/Forfait/CPD), Chaînes WhatsApp (flux abonnés), TikTok (OAuth officiel & attribution), YouTube Power-Boost (vues vidéo ≥ 30s Proof-of-Watch & actions certifiées abonnés/likes/commentaires), Canaux Telegram (vérification Bot API), Instagram (Stories & Reels), Pages & Groupes Facebook, ainsi que Sites Web & Kit QR Boutique O2O. Tous les canaux bénéficient de la protection anti-fraude et de la validation des preuves WhatsAds Proof Intelligence.',
          tags = 'whatsapp statut chaine tiktok youtube telegram instagram facebook site web qr boutique canaux reseaux 8 canaux',
          sort_order = 2,
          active = 1,
          updated_at = ?
      WHERE question LIKE 'Quels réseaux sociaux et canaux sont pris en charge%'
    `).run(now);

    db.prepare(`
      UPDATE faq_items
      SET question = 'Puis-je monétiser plusieurs réseaux à la fois (WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram, Web) ?',
          answer = 'Oui. Depuis votre Espace Éditeur (onglet Canaux), vous pouvez déclarer et calibrer autant de canaux que vous possédez : Statuts WhatsApp, Chaînes WhatsApp, compte TikTok (OAuth), chaîne YouTube (Power-Boost), canal Telegram (Bot API), compte Instagram, page Facebook ou site web. Chaque canal reçoit des opportunités monétisables adaptées à son audience et à ses modèles.',
          tags = 'multi-canaux monetiser whatsapp tiktok youtube telegram facebook instagram site web editeur',
          sort_order = 2,
          active = 1,
          updated_at = ?
      WHERE question LIKE 'Puis-je monétiser plusieurs réseaux à la fois%'
    `).run(now);

    db.prepare(`
      UPDATE faq_items
      SET answer = '{{site_name}} met en relation directe les annonceurs (commerces, marques, particuliers) avec des éditeurs, créateurs et agences certifiés sur WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram et web. Vous lancez une annonce, choisissez votre budget et ne financez que les interactions vérifiées.',
          tags = 'fonctionnement principe demarrer inscription canaux whatsapp tiktok youtube telegram facebook instagram',
          sort_order = 1,
          active = 1,
          updated_at = ?
      WHERE question LIKE 'Comment fonctionne {{site_name}} concrètement ?' OR question LIKE 'Comment fonctionne WhatsAds concrètement ?'
    `).run(now);

    // 4. Enrichir avec les nouvelles fonctionnalités (YouTube Power-Boost, 195+ Pays, Retraits sécurisés PIN, Comptes authentiques, etc.)
    const v10Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      // ESSENTIEL / GENERAL
      {
        category: 'general',
        question: 'Dans quels pays WhatsAds est-il disponible et quels indicatifs téléphoniques sont pris en charge ?',
        answer:
          '{{site_name}} est disponible à l’international dans plus de 195 pays. Tous les indicatifs téléphoniques internationaux (+229, +225, +228, +221, +237, +33, +1, +44…) sont acceptés pour la création de profil. La plateforme s’adapte automatiquement à votre zone : devises locales (FCFA XOF/XAF, EUR, USD, CAD), passerelles Mobile Money régionales (MTN, Moov, Orange, Wave, Celtiis) et cartes bancaires internationales.',
        tags: '195 pays international indicatifs telephone devises multi devises xof xaf eur usd mondial',
        sortOrder: 3,
      },
      {
        category: 'general',
        question: 'Comment mes retraits financiers sont-ils sécurisés et pourquoi aucun SMS n’est envoyé à chaque retrait ?',
        answer:
          'Pour protéger vos fonds sans ralentissement ni risque de panne de réseau SMS chez les opérateurs, chaque retrait financier est validé instantanément et en toute sécurité par votre Code PIN personnel (4 à 6 chiffres) configuré dans votre profil. La confirmation par SMS n’est utilisée qu’une seule fois lors de la création initiale de votre compte mobile pour certifier votre numéro.',
        tags: 'securite retraits code pin validation immediate fonds virement protection zero sms',
        sortOrder: 4,
      },
      {
        category: 'general',
        question: 'Comment {{site_name}} garantit-il des comptes authentiques et une audience 100 % réelle aux annonceurs ?',
        answer:
          'Pour éradiquer les fermes de clics et faux profils, notre système vérifie chaque compte dès l’inscription : blocage strict des numéros virtuels VoIP, filtrage des adresses e-mails temporaires ou jetables et validation des interactions réelles. Vous investissez exclusivement sur de véritables personnes et des audiences humaines certifiées.',
        tags: 'comptes authentiques audience reelle anti robot voip faux comptes securite annonceur verifie',
        sortOrder: 5,
      },
      {
        category: 'general',
        question: 'Les campagnes YouTube bénéficient-elles des mêmes contrôles et vérifications de captures que WhatsApp et TikTok ?',
        answer:
          'Oui, à 100 %. Chaque preuve YouTube (capture d’écran originale Studio horodatée, visionnage Proof-of-Watch ≥ 30 secondes ou attestation d’action) est analysée par les algorithmes de détection de retouche, de non-répétition et de rétention d’audience sous verrou de 30 jours.',
        tags: 'youtube controle verification capture proof intelligence anti-fraude dhash ocr',
        sortOrder: 6,
      },

      // ANNONCEURS
      {
        category: 'advertiser',
        question: 'Comment promouvoir une vidéo YouTube et obtenir des vues ou actions (abonnements, likes, commentaires) ?',
        answer:
          'Avec **WhatsAds YouTube Power-Boost**, vous sélectionnez le canal **YouTube** pour booster une vidéo, un format Short ou une chaîne. Vous choisissez entre le **CPV Vidéo (≥ 30s de lecture réelle sur YouTube attestée par Proof-of-Watch)**, le **CPA Action certifiée** (nouveaux abonnés pérennes, likes, commentaires vérifiés) ou le **CPC** vers votre lien. Important : le CPV YouTube est mesuré directement sur la vidéo YouTube elle-même et n’est pas lié aux vues Statut WhatsApp.',
        tags: 'youtube power boost video vues cpv 30s shorts abonnements likes cpa cpc annonceur',
        sortOrder: 1,
      },
      {
        category: 'advertiser',
        question: 'Que devient mon budget si ma campagne s’arrête ou si tous les objectifs ne sont pas consommés ?',
        answer:
          'Votre budget de campagne est consigné sous séquestre transparent (#ESC) dans le Grand Livre comptable au lancement. Il n’est définitivement débité et versé aux créateurs qu’une fois les résultats réels vérifiés (vues P3, clics, conversions). Si vous arrêtez la campagne en cours, la portion non engagée est immédiatement recréditée sur votre solde disponible, tandis que les missions déjà acceptées restent garanties sous séquestre jusqu’à vérification des preuves. Dès validation ou expiration, tout reliquat non consommé est automatiquement restitué à 100 %.',
        tags: 'budget sequestre debit campagne terminee validee reliquat solde disponible remboursement',
        sortOrder: 3,
      },

      // CREATEURS & EDITEURS
      {
        category: 'publisher',
        question: 'Comment fonctionne le CPV YouTube et quelle est la pénalité en cas de désabonnement dans les 30 jours ?',
        answer:
          '1. **CPV YouTube = Visionnage effectif (≥ 30s)** : la rémunération est basée sur des lectures réelles sur YouTube avec capture ou Proof-of-Watch validé.\n2. **Verrou anti-triche 30 jours** : Si un créateur ou utilisateur effectue une action rémunérée (abonnement, like) puis se désabonne dans un délai de 30 jours, une pénalité automatique de -15 points est appliquée sur son score de confiance et ses gains sont intégralement récupérés (clawback) au profit de l’annonceur.',
        tags: 'youtube cpv 30s abonnements penalite 30 jours anti triche clawback score confiance',
        sortOrder: 3,
      },

      // AGENCES
      {
        category: 'agency',
        question: 'Puis-je orchestrer des campagnes cross-canaux (WhatsApp, TikTok, YouTube, Instagram) pour mes clients en marque blanche ?',
        answer:
          'Absolument. L’Agency Center vous permet de déployer des stratégies multi-canaux combinant Statuts WhatsApp, TikTok, YouTube Power-Boost, Telegram et Instagram pour chaque compte client. Vous fixez vos marges d’honoraires en toute confidentialité et partagez des liens de rapports en direct sans afficher les coûts de reversement aux créateurs.',
        tags: 'agence marque blanche multi canaux cross canal youtube whatsapp tiktok rapports marges',
        sortOrder: 4,
      },
    ];

    const checkQ = db.prepare('SELECT id FROM faq_items WHERE LOWER(TRIM(question)) = LOWER(TRIM(?)) LIMIT 1');
    const updateQ = db.prepare('UPDATE faq_items SET category = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?');
    const insertQ = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);

    for (const item of v10Seeds) {
      const existing = checkQ.get(item.question) as { id: string } | undefined;
      if (existing) {
        updateQ.run(item.category, item.answer, item.tags, item.sortOrder, now, existing.id);
      } else {
        insertQ.run(randomUUID(), item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
      }
    }

    // Déduplication finale pour garantir zéro doublon
    deduplicateFaqByQuestion(db, 'MAX');

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v10_youtube_global_security_dedup', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV11Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v11_tiktok_ugc_guides'")
    .get() as { value: string } | undefined;

  if (faqV11Flag?.value !== 'true') {
    const v11Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      {
        category: 'advertiser',
        question: 'Comment fonctionnent les annonces TikTok (Vidéo prête vs Brief Créateur UGC) sur {{site_name}} ?',
        answer:
          'Sur TikTok, vous choisissez entre 2 modes dès la création :\n1. **Vidéo prête (Relais)** : vous fournissez votre vidéo verticale 9:16 déjà montée et le créateur la publie avec votre lien /t/... en bio.\n2. **Brief Créateur (UGC)** : vous envoyez jusqu’à 4 photos produit, votre message, la langue et vos conditions de tournage. {{site_name}} génère un storyboard en 3 scènes pour le créateur, avec option de **Pré-validation brouillon (24h)** avant mise en ligne publique.\nCôté attribution, vous combinez le lien en bio /t/..., le Sticker QR PNG transparent, le **1er commentaire épinglé** (code unique créateur ex. AMIN-4F9A avec bouton « +1 client ») et le **Pont WhatsApp pré-rempli**. Modèles disponibles : Forfait, CPC, Hybride, CPL, CPA ou CPV/CPM P3 (1 000 vues min.).',
        tags: 'tiktok video prete relais brief createur ugc storyboard brouillon 24h sticker qr 1er commentaire pont whatsapp 1000 vues',
        sortOrder: 1,
      },
      {
        category: 'publisher',
        question: 'Comment l’éditeur publie une campagne TikTok et pourquoi doit-il épingler le 1er commentaire lui-même ?',
        answer:
          'Dès que vous acceptez une mission TikTok, un **guide interactif pas-à-pas (sans fenêtre bloquante)** s’affiche automatiquement sur votre carte mission :\n1. Lisez le **Storyboard (3 scènes)** ou téléchargez la vidéo fournie.\n2. Si la **Pré-validation 24h** est activée, déposez votre montage privé avant de poster sur TikTok (s’il n’y a pas de réponse après 24h, il est approuvé automatiquement).\n3. Mettez votre lien `/t/...` dans votre **bio TikTok** (car les liens en description TikTok ne sont pas cliquables) et posez le **Sticker QR PNG transparent** fourni sur votre vidéo (CapCut / TikTok).\n4. Juste après publication, postez le commentaire prêt contenant votre code unique et **épinglez-le manuellement en 1er commentaire** (l’API TikTok interdit aux applications tierces de poster ou d’épingler un commentaire automatiquement). Chaque client citant ce code ou cliquant votre lien bio vous est attribué.',
        tags: 'editeur createur tiktok commentaire epingle manuellement api bio sticker png brouillon 24h guide interactif',
        sortOrder: 1,
      },
      {
        category: 'general',
        question: 'Peut-on utiliser le même système Brief UGC, Bio et 1er commentaire épinglé sur YouTube ?',
        answer:
          'Non, ce n’est ni nécessaire ni identique, car **YouTube Power-Boost** fonctionne différemment de TikTok :\n• **Sur TikTok**, des créateurs externes publient sur leurs propres comptes et les liens en description ne sont pas cliquables — d’où le besoin du mode Relais / Brief UGC, du lien en bio, du Sticker QR PNG et du 1er commentaire épinglé.\n• **Sur YouTube Power-Boost**, l’annonceur promeut **sa propre vidéo YouTube existante** pour obtenir des vues qualifiées (≥ 30s Proof-of-Watch, min. 1 000 vues en CPV/CPM) et des actions vérifiées (abonnés sous verrou 30 jours, likes, commentaires). De plus, les liens en description ou commentaire YouTube sont déjà nativement cliquables.',
        tags: 'youtube difference tiktok ugc power boost 30s verrou 30 jours commentaire epingle lien cliquable',
        sortOrder: 4,
      },
      {
        category: 'agency',
        question: 'Comment une agence gère-t-elle les campagnes TikTok UGC, les brouillons 24h et ses clients ?',
        answer:
          'Pour chaque marque cliente, l’agence peut choisir **Vidéo prête** ou **Brief Créateur (UGC)** et activer la **Pré-validation brouillon 24h** afin de garantir le respect strict de l’image de marque (brand-safety) avant toute mise en ligne. Depuis l’espace Agence, les mandats **OAuth TikTok** sont strictement cloisonnés client par client (sans accès aux stats privées des créateurs tiers). L’agence attribue les clients citant les codes commentaire (`+1 client`) dans le détail de campagne et partage des rapports certifiés séparant vues documentées P3 et clics/ventes P4 sans exposer ses marges.',
        tags: 'agence tiktok ugc brouillon 24h brand safety oauth cloisonnement client rapports marges code commentaire',
        sortOrder: 2,
      },
      {
        category: 'publisher',
        question: 'Comment fonctionne le guide interactif automatique lorsque j’accepte une mission ?',
        answer:
          'Pour que vous ne soyez jamais perdu ou fatigué, chaque mission acceptée affiche directement sur sa carte (sans modal gênante) un **Guide interactif pas-à-pas** adapté au réseau (TikTok Relais/UGC, Statut WhatsApp, YouTube Power-Boost, Facebook, Instagram, Telegram, Web). Il vous montre votre **Prochaine action recommandée**, une barre de progression et coche automatiquement vos étapes dès que vous copiez votre lien/commentaire, téléchargez le Sticker PNG, envoyez votre brouillon ou confirmez votre diffusion.',
        tags: 'guide interactif automatique sans modal editeur mission acceptee etapes prochaine action',
        sortOrder: 2,
      },
      {
        category: 'general',
        question: 'Comment fonctionne le Conseiller WhatsAds dans le chat (utilise-t-il une API externe) ?',
        answer:
          'Non : le **Conseiller WhatsAds** fonctionne à **100 % sur notre moteur intégré interne**, sans aucune API externe tierce. Vos échanges restent confidentiels sur nos serveurs. Le chat croise la base de connaissances officielle mise à jour par l’administration, vos paramètres tarifaires en direct (planchers CPV/CPM 1 000 vues, paiements locaux), le diagnostic temps réel de votre propre compte et peut alerter instantanément un responsable humain en cas de besoin spécifique.',
        tags: 'conseiller chat interne sans api externe moteur local confidentialite support humain',
        sortOrder: 5,
      },
    ];

    const checkQ = db.prepare('SELECT id FROM faq_items WHERE LOWER(TRIM(question)) = LOWER(TRIM(?)) LIMIT 1');
    const updateQ = db.prepare('UPDATE faq_items SET category = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?');
    const insertQ = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);

    for (const item of v11Seeds) {
      const existing = checkQ.get(item.question) as { id: string } | undefined;
      if (existing) {
        updateQ.run(item.category, item.answer, item.tags, item.sortOrder, now, existing.id);
      } else {
        insertQ.run(randomUUID(), item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
      }
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v11_tiktok_ugc_guides', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV12Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v12_anti_monopoly_collective'")
    .get() as { value: string } | undefined;

  if (faqV12Flag?.value !== 'true') {
    const v12Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      {
        category: 'general',
        question: 'Comment fonctionne la Politique Anti-Monopole, l’objectif collectif et la clôture automatique sur {{site_name}} ?',
        answer:
          'Sur l’ensemble des 8 canaux (Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram et Web) et pour tous les modèles de facturation (CPV, CPM, CPC, CPL, CPA, Hybride, Forfait, CPD), l’objectif d’une campagne est collectif et sans quota individuel bloquant. Dès qu’au moins 2 éditeurs participent, une réserve solidaire temporaire de 12 heures (65 % à 2 éditeurs ; 60 % à 3+ éditeurs) empêche qu’un seul gros compte consomme toute l’annonce avant les autres, puis se lève automatiquement après 12h ou dès leur participation. Dès que le total cumulé atteint 100 %, la campagne se clôture automatiquement : chaque éditeur perçoit exactement ses gains validés jusqu’à la clôture et l’annonceur ne subit aucun dépassement.',
        tags: 'politique anti-monopole objectif collectif cloture automatique 8 canaux solidarite 12h 60% 65% vague 2',
        sortOrder: 3,
      },
      {
        category: 'advertiser',
        question: 'Un seul gros éditeur peut-il consommer 100 % de mon budget ou de mes 5 000 vues si plusieurs éditeurs sont éligibles ?',
        answer:
          'Non. Grâce à la Politique Anti-Monopole {{site_name}}, si au moins 2 éditeurs répondent à vos critères, le plus rapide ne peut valider temporairement que 65 % (à 2) ou 60 % (à 3+ éditeurs, soit 3 000 vues sur 5 000) pendant les 12 premières heures tant que les autres éditeurs n’ont pas encore publié/soumis. Si un éditeur refuse, le moteur invite automatiquement un remplaçant (Vague 2). Passé 12h, le verrou se lève pour ne jamais bloquer la livraison de votre campagne, puis l’annonce se clôture automatiquement à 100 % sans aucun surplus facturé.',
        tags: 'gros editeur monopole 5000 vues partage vague 2 budget protege cloture 100%',
        sortOrder: 3,
      },
      {
        category: 'publisher',
        question: 'Que se passe-t-il si l’objectif collectif (ex. 5 000 vues) est atteint avant que j’aie atteint mon maximum habituel ?',
        answer:
          'Aucune limite rigide ne vous pénalise, mais comme l’objectif est collectif sur la campagne, dès que la somme des vues ou actions validées de tous les éditeurs participants atteint 100 %, l’annonce est automatiquement clôturée afin d’éviter tout surplus impayé. Vous recevez exactement 100 % des gains correspondant à vos vues ou actions validées jusqu’à la clôture, en toute transparence dans votre portefeuille.',
        tags: 'objectif collectif cloture avant maximum vues validees paiement exact surplus bonus',
        sortOrder: 3,
      },
      {
        category: 'agency',
        question: 'La Politique Anti-Monopole et la clôture automatique s’appliquent-elles aussi aux campagnes gérées par une Agence ?',
        answer:
          'Oui, automatiquement sur chacun des 8 canaux et quel que soit le mode de facturation. Vos clients bénéficient d’une portée répartie sur plusieurs créateurs (plafond solidaire temporaire 12h à 65 %/60 %, remplacement Vague 2 sur refus) et d’une protection budgétaire stricte grâce à la clôture automatique dès 100 % d’objectif atteint.',
        tags: 'agence anti-monopole clients multi-createurs vague 2 cloture automatique budget',
        sortOrder: 3,
      },
    ];

    const checkQ = db.prepare('SELECT id FROM faq_items WHERE LOWER(TRIM(question)) = LOWER(TRIM(?)) LIMIT 1');
    const updateQ = db.prepare('UPDATE faq_items SET category = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?');
    const insertQ = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);

    for (const item of v12Seeds) {
      const existing = checkQ.get(item.question) as { id: string } | undefined;
      if (existing) {
        updateQ.run(item.category, item.answer, item.tags, item.sortOrder, now, existing.id);
      } else {
        insertQ.run(randomUUID(), item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
      }
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v12_anti_monopoly_collective', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV13Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v13_strict_dedup_no_worth'")
    .get() as { value: string } | undefined;

  if (faqV13Flag?.value !== 'true') {
    // 1. Supprimer toute ancienne entrée FAQ mentionnant WORTH ou outils de retouche tiers
    const allFaqRows = db
      .prepare('SELECT rowid, id, category, question, answer, tags, active, updated_at, created_at FROM faq_items ORDER BY updated_at DESC, rowid DESC')
      .all() as Array<{
      rowid: number;
      id: string;
      category: string;
      question: string;
      answer: string;
      tags: string;
      active: number;
      updated_at: string;
      created_at: string;
    }>;

    const deleteByIdStmt = db.prepare('DELETE FROM faq_items WHERE id = ?');

    // Legacy superseded / overlapping questions to remove cleanly
    const legacySupersededKeys = new Set<string>([
      normalizeFaqQuestionKey('Combien je touche par vue (dès 1 FCFA/vue minimum) et comment est partagé le revenu ?'),
      normalizeFaqQuestionKey('Combien puis-je gagner en publiant des campagnes sur mes canaux ?'),
      normalizeFaqQuestionKey('Quand et comment puis-je retirer mes gains ?'),
      normalizeFaqQuestionKey('Quand mon budget publicitaire est-il débité et que devient la partie non consommée ?'),
    ]);

    const deletedV13Ids: string[] = [];
    for (const r of allFaqRows) {
      const q = String(r.question || '');
      const a = String(r.answer || '');
      const hasWorthWord = /\bworth\b/i.test(q) || /\bworth\b/i.test(a);
      const hasEditorTools = /\b(canva|photoshop|snapseed)\b/i.test(a);
      if (hasWorthWord || hasEditorTools || legacySupersededKeys.has(normalizeFaqQuestionKey(q))) {
        deleteByIdStmt.run(r.id);
        deletedV13Ids.push(r.id);
      }
    }
    propagateFaqDeletions(deletedV13Ids);

    // 2. Harmoniser les intitulés multi-canaux (8 canaux incluant YouTube & Web) et consolider la réponse budget séquestre
    db.prepare(`
      UPDATE faq_items
      SET question = 'Quels réseaux sociaux et canaux sont pris en charge (WhatsApp, TikTok, YouTube, Telegram, Instagram, Facebook, Web) ?',
          answer = '{{site_name}} couvre 8 canaux complémentaires : Statuts WhatsApp (CPV/CPM/CPC/CPL/CPA/Hybride/Forfait/CPD), Chaînes WhatsApp (flux abonnés), TikTok (OAuth officiel, UGC & attribution), YouTube Power-Boost (vues vidéo ≥ 30s Proof-of-Watch & actions certifiées), Canaux Telegram (vérification Bot API), Instagram (Stories & Reels), Pages & Groupes Facebook, ainsi que Sites Web & Kit QR Boutique O2O. Tous les canaux bénéficient de la protection anti-fraude et de la clôture collective automatique à 100 %.',
          tags = 'whatsapp statut chaine tiktok youtube telegram instagram facebook site web qr boutique canaux reseaux 8 canaux',
          updated_at = ?
      WHERE question LIKE 'Quels réseaux sociaux et canaux sont pris en charge%'
    `).run(now);

    db.prepare(`
      UPDATE faq_items
      SET question = 'Puis-je monétiser plusieurs réseaux à la fois (WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram, Web) ?',
          answer = 'Oui. Depuis votre Espace Éditeur (onglet Canaux), vous pouvez déclarer et calibrer autant de canaux actifs que vous possédez : Statut WhatsApp, Chaîne WhatsApp, compte TikTok (OAuth), chaîne YouTube (Power-Boost), canal Telegram (Bot API), compte Instagram, Page Facebook ou Site Web. Chaque canal reçoit uniquement les campagnes correspondant aux réseaux que vous avez ajoutés.',
          tags = 'multi-canaux monetiser whatsapp tiktok youtube telegram facebook instagram site web editeur',
          updated_at = ?
      WHERE question LIKE 'Puis-je monétiser plusieurs réseaux à la fois%'
    `).run(now);

    db.prepare(`
      UPDATE faq_items
      SET answer = 'Votre budget de campagne est consigné sous séquestre transparent (#ESC) dans le Grand Livre comptable au lancement. Il n’est définitivement débité et versé aux éditeurs qu’une fois la campagne terminée et ses résultats validés. Si vous arrêtez la campagne ou si l’objectif collectif (100 %) est atteint sans épuiser tout le budget, tout reliquat non consommé est automatiquement recrédité sur votre solde disponible.',
          updated_at = ?
      WHERE question = 'Que devient mon budget si ma campagne s’arrête ou si tous les objectifs ne sont pas consommés ?'
    `).run(now);

    // 3. Déduplication stricte Unicode-aware en conservant uniquement l'entrée active la plus récente
    const postUpdateRows = db
      .prepare('SELECT rowid, id, question, active, updated_at FROM faq_items ORDER BY active DESC, updated_at DESC, rowid DESC')
      .all() as Array<{ rowid: number; id: string; question: string; active: number; updated_at: string }>;

    const seenKeys = new Set<string>();
    for (const r of postUpdateRows) {
      const key = normalizeFaqQuestionKey(r.question);
      if (!key || seenKeys.has(key)) {
        deleteByIdStmt.run(r.id);
      } else {
        seenKeys.add(key);
      }
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v13_strict_dedup_no_worth', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV14Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v14_channels_bank_and_adaptive_rules'")
    .get() as { value: string } | undefined;

  if (faqV14Flag?.value !== 'true') {
    const v14Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      {
        category: 'general',
        question: 'Comment fonctionne {{site_name}} concrètement ?',
        answer:
          '{{site_name}} met en relation directe les annonceurs (commerces, marques, particuliers) avec des éditeurs, créateurs et agences certifiés sur WhatsApp, TikTok, YouTube, Telegram, Facebook, Instagram et web. Vous lancez une annonce, choisissez votre budget et ne financez que les interactions vérifiées.',
        tags: 'fonctionnement principe demarrer inscription canaux whatsapp tiktok youtube telegram facebook instagram web',
        sortOrder: 1,
      },
      {
        category: 'general',
        question: 'Quels moyens de paiement et devises sont pris en charge ?',
        answer:
          'La plateforme est multi-devises (XOF, XAF, EUR, USD…) et compatible avec les paiements Mobile Money (MTN, Moov, Orange, Wave, Celtiis selon les pays), le virement bancaire, les cartes bancaires internationales et les règlements partenaires.',
        tags: 'paiement mobile money mtn moov orange wave virement bancaire devise xof xaf eur usd carte',
        sortOrder: 7,
      },
      {
        category: 'general',
        question: 'Comment fonctionne la Politique Anti-Monopole, l’objectif collectif et la clôture automatique sur WhatsAds ?',
        answer:
          'Sur l’ensemble des 8 canaux (Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram et Web), l’objectif d’une campagne est collectif et sans quota individuel bloquant. Dès qu’au moins 2 éditeurs participent, une réserve solidaire temporaire et adaptative selon le modèle et la durée (6h–12h en CPC/CPL/CPA/Hybride, 12h–18h en CPV/CPM API/Web, 18h–24h en CPV/CPM Statut WhatsApp, et 0h en Forfait/CPD où chaque éditeur a son allocation dédiée) empêche qu’un seul gros compte consomme toute l’annonce avant les autres, puis se lève automatiquement à l’expiration ou dès leur participation. Dès que le total cumulé atteint 100 %, la campagne se clôture automatiquement.',
        tags: 'anti-monopole objectif collectif cloture automatique 65% 60% fenetre adaptative vague 2 8 canaux',
        sortOrder: 4,
      },
      {
        category: 'advertiser',
        question: 'Un seul gros éditeur peut-il consommer 100 % de mon budget ou de mes 5 000 vues si plusieurs éditeurs sont éligibles ?',
        answer:
          'Non. Grâce à la Politique Anti-Monopole {{site_name}}, si au moins 2 éditeurs répondent à vos critères, le plus rapide est temporairement plafonné à 65 % (à 2) ou 60 % (à 3+ éditeurs, soit 3 000 vues sur 5 000) pendant une fenêtre adaptative (6h–12h au clic/action, 12h–18h en CPV/CPM API/Web, 18h–24h en Statut WhatsApp, 0h en Forfait/CPD) tant que les autres éditeurs n’ont pas encore soumis. Si un éditeur refuse, le moteur invite automatiquement un remplaçant (Vague 2). Passé le délai, le verrou se lève pour ne jamais bloquer la livraison, puis l’annonce se clôture automatiquement à 100 % sans aucun surplus facturé.',
        tags: 'gros editeur monopole 5000 vues partage vague 2 budget protege cloture 100%',
        sortOrder: 3,
      },
      {
        category: 'advertiser',
        question: 'Si je choisis 7 jours pour un budget de 10 000 F, que se passe-t-il si le budget est atteint avant les 7 jours ?',
        answer:
          'En CPV, CPM, CPC, CPL, CPA et Hybride, la durée de 7 jours correspond à une date limite maximale de validité : si vos 10 000 F (ou votre objectif collectif de vues/actions) sont atteints dès le Jour 2 ou le Jour 3, l’annonce se clôture automatiquement à 100 % sans aucun dépassement. Si le budget n’est pas entièrement consommé au bout des 7 jours, tout reliquat reste protégé et recrédité sur votre solde. Pour répartir obligatoirement une présence sur chacun des 7 jours, choisissez le modèle **CPD (Coût par Jour)** ou **Forfait**.',
        tags: '7 jours duree budget 10000 cloture anticipee cpd forfait reliquat expiration',
        sortOrder: 4,
      },
      {
        category: 'publisher',
        question: 'Que se passe-t-il si je rate un créneau de capture sur Statut WhatsApp et que j’envoie au créneau suivant ?',
        answer:
          'Vous ne perdez pas les vues cumulées déjà affichées sur votre Statut WhatsApp : le compteur étant cumulatif, notre moteur calcule la différence nette entre la nouvelle capture valide et vos vues déjà payées (0 capture validée = 0 FCFA). Toutefois, vous prenez deux risques : 1) que la campagne atteigne 100 % collectivement et se clôture automatiquement avant votre envoi (0 FCFA après clôture), ou 2) de n’être payé que sur le reliquat restant avant 100 %. Un rappel automatique vous est envoyé avant l’expiration de votre fenêtre de solidarité.',
        tags: 'creneau rate capture manquee statut whatsapp rattrapage differentiel rappel solidarite',
        sortOrder: 4,
      },
      {
        category: 'agency',
        question: 'La Politique Anti-Monopole et la clôture automatique s’appliquent-elles aussi aux campagnes gérées par une Agence ?',
        answer:
          'Oui, automatiquement sur chacun des 8 canaux et quel que soit le mode de facturation. Vos clients bénéficient d’une portée répartie sur plusieurs créateurs (fenêtre solidaire adaptative de 6h à 24h à 65 %/60 %, 0h en Forfait/CPD, remplacement Vague 2 sur refus) et d’une protection budgétaire stricte grâce à la clôture automatique dès 100 % d’objectif ou de budget atteint.',
        tags: 'agence anti-monopole clients multi-createurs vague 2 cloture automatique budget',
        sortOrder: 3,
      },
    ];

    const existingRows = db
      .prepare('SELECT id, question FROM faq_items')
      .all() as Array<{ id: string; question: string }>;
    const existingByKey = new Map<string, string>();
    for (const er of existingRows) {
      const k = normalizeFaqQuestionKey(er.question);
      if (k && !existingByKey.has(k)) {
        existingByKey.set(k, er.id);
      }
    }

    const updateById = db.prepare(
      'UPDATE faq_items SET category = ?, question = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?'
    );
    const insertNew = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);

    for (const item of v14Seeds) {
      const targetKey = normalizeFaqQuestionKey(item.question);
      const existingId = existingByKey.get(targetKey);
      if (existingId) {
        updateById.run(item.category, item.question, item.answer, item.tags, item.sortOrder, now, existingId);
      } else {
        const newId = randomUUID();
        insertNew.run(newId, item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
        existingByKey.set(targetKey, newId);
      }
    }

    // Re-run Unicode-safe deduplication to ensure zero duplicates
    const postV14Rows = db
      .prepare('SELECT rowid, id, question, active, updated_at FROM faq_items ORDER BY active DESC, updated_at DESC, rowid DESC')
      .all() as Array<{ rowid: number; id: string; question: string; active: number; updated_at: string }>;
    const delStmt = db.prepare('DELETE FROM faq_items WHERE id = ?');
    const seenV14 = new Set<string>();
    const deletedV14Ids: string[] = [];
    for (const r of postV14Rows) {
      const k = normalizeFaqQuestionKey(r.question);
      if (!k || seenV14.has(k)) {
        delStmt.run(r.id);
        deletedV14Ids.push(r.id);
      } else {
        seenV14.add(k);
      }
    }
    propagateFaqDeletions(deletedV14Ids);

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v14_channels_bank_and_adaptive_rules', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV15Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v15_crossborder_currency_and_vpn_policy'")
    .get() as { value: string } | undefined;

  if (faqV15Flag?.value !== 'true') {
    const v15Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      {
        category: 'advertiser',
        question: 'Quelle devise et quels moyens de paiement sont utilisés si je cible un autre pays (Pays X vs Pays Y) ?',
        answer:
          'Vous payez toujours chez vous dans votre devise de facturation (Pays X) avec vos moyens de paiement locaux, même lorsque vous ciblez un ou plusieurs pays étrangers (Pays Y). Les planchers tarifaires des marchés ciblés sont convertis de façon transparente dans votre devise de facturation au taux officiel en vigueur, et chaque éditeur perçoit ses gains dans sa propre devise locale.',
        tags: 'devise paiement pays x pays y ciblage multi-pays etranger facturation locale taux conversion',
        sortOrder: 5,
      },
      {
        category: 'general',
        question: 'Puis-je utiliser un VPN ou un proxy pour changer ma devise ou générer des vues/clics ?',
        answer:
          'Non. {{site_name}} lutte activement contre l’usage de VPN, proxys et de tout trafic non authentique afin de protéger l’équité de la facturation locale et les budgets des annonceurs. Toute tentative de contournement géographique ou de trafic suspect est automatiquement rejetée et ne génère aucune validation ni aucun gain.',
        tags: 'vpn proxy anonymiseur trafic non authentique securite facturation locale blocage',
        sortOrder: 8,
      },
      {
        category: 'publisher',
        question: 'Dans quelle devise suis-je payé si je diffuse la campagne d’un annonceur d’un autre pays ?',
        answer:
          'Vous êtes toujours crédité et payé dans la devise locale de votre portefeuille éditeur : même si l’annonceur ou l’agence règle sa campagne depuis un autre pays, la conversion est effectuée automatiquement au taux de change officiel {{site_name}}, et vous retirez vos gains directement via votre Mobile Money ou compte bancaire local.',
        tags: 'editeur devise paiement international conversion automatique portefeuille retrait local',
        sortOrder: 5,
      },
    ];

    const existingRowsV15 = db
      .prepare('SELECT id, question FROM faq_items')
      .all() as Array<{ id: string; question: string }>;
    const existingByKeyV15 = new Map<string, string>();
    for (const er of existingRowsV15) {
      const k = normalizeFaqQuestionKey(er.question);
      if (k && !existingByKeyV15.has(k)) {
        existingByKeyV15.set(k, er.id);
      }
    }

    const updateV15 = db.prepare(
      'UPDATE faq_items SET category = ?, question = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?'
    );
    const insertV15 = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);

    for (const item of v15Seeds) {
      const targetKey = normalizeFaqQuestionKey(item.question);
      const existingId = existingByKeyV15.get(targetKey);
      if (existingId) {
        updateV15.run(item.category, item.question, item.answer, item.tags, item.sortOrder, now, existingId);
      } else {
        const newId = randomUUID();
        insertV15.run(newId, item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
        existingByKeyV15.set(targetKey, newId);
      }
    }

    const postV15Rows = db
      .prepare('SELECT rowid, id, question, active, updated_at FROM faq_items ORDER BY active DESC, updated_at DESC, rowid DESC')
      .all() as Array<{ rowid: number; id: string; question: string; active: number; updated_at: string }>;
    const delStmtV15 = db.prepare('DELETE FROM faq_items WHERE id = ?');
    const seenV15 = new Set<string>();
    const deletedV15Ids: string[] = [];
    for (const r of postV15Rows) {
      const k = normalizeFaqQuestionKey(r.question);
      if (!k || seenV15.has(k)) {
        delStmtV15.run(r.id);
        deletedV15Ids.push(r.id);
      } else {
        seenV15.add(k);
      }
    }
    propagateFaqDeletions(deletedV15Ids);

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v15_crossborder_currency_and_vpn_policy', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV16Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v16_campaign_stop_and_escrow_protection'")
    .get() as { value: string } | undefined;

  if (faqV16Flag?.value !== 'true') {
    db.prepare(`
      UPDATE faq_items
      SET answer = 'Oui, à tout moment et en 1 clic. Depuis votre tableau de bord Annonceur (ou Agency Center), le bouton « Arrêter » stoppe immédiatement la diffusion et applique un protocole de protection en 2 temps :\\n\\n1. **Déblocage immédiat du budget non engagé** : La portion de budget sous séquestre non encore acceptée par des éditeurs est instantanément débloquée et replacée sur votre solde disponible. Aucune nouvelle proposition n’est envoyée.\\n2. **Sécurisation stricte des missions en cours (statut « Arrêt en cours »)** : Les fonds couvrant les éditeurs ayant déjà accepté la mission, publié votre visuel ou soumis des preuves restent temporairement réservés sous séquestre. Les créateurs ayant travaillé sont assurés d’être rémunérés pour leurs diffusions valides, et vous ne payez que les résultats réels et vérifiés (Proof Intelligence P3/P4).\\n3. **Restitution automatique du reliquat final** : Dès validation des preuves ou expiration du délai de soumission, tout reliquat budgétaire non consommé est automatiquement restitué à 100 % sur votre solde disponible, et la campagne passe en statut « Arrêtée ». WhatsAds ne prélève aucun frais d’annulation.',
          tags = 'stopper campagne pause arreter recuperer budget solde instantane sequestre reliquat restitution',
          updated_at = ?
      WHERE question LIKE 'Puis-je stopper une campagne en cours et récupérer mon budget%'
    `).run(now);

    db.prepare(`
      UPDATE faq_items
      SET answer = 'Votre budget de campagne est consigné sous séquestre transparent (#ESC) dans le Grand Livre comptable au lancement. Il n’est définitivement débité et versé aux créateurs qu’une fois les résultats réels vérifiés (vues P3, clics, conversions). Si vous arrêtez la campagne en cours, la portion non engagée est immédiatement recréditée sur votre solde disponible, tandis que les missions déjà acceptées restent garanties sous séquestre jusqu’à vérification des preuves. Dès validation ou expiration, tout reliquat non consommé est automatiquement restitué à 100 %.',
          tags = 'budget sequestre debit campagne terminee validee reliquat solde disponible remboursement',
          updated_at = ?
      WHERE question LIKE 'Que devient mon budget si ma campagne s’arrête%'
    `).run(now);

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v16_campaign_stop_and_escrow_protection', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV17Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v17_geo_matrix_and_legal_telemetry'")
    .get() as { value: string } | undefined;

  if (faqV17Flag?.value !== 'true') {
    const v17Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      {
        category: 'general',
        question: 'Comment fonctionne la Carte des Visites en Direct et la Loupe HD Quartiers (WhatsAds Geo-Matrix Pro) ?',
        answer:
          'La Carte des Visites en Direct utilise le moteur adaptatif **WhatsAds Geo-Matrix Pro** : elle affiche en temps réel les interactions mondiales par continent et pays sur une carte vectorielle rapide, puis permet d’ouvrir en 1 clic une **Loupe HD OpenStreetMap / CARTO** pour zoomer jusqu’aux rues, carrefours d’influence et polygones de chaleur des quartiers (Haie Vive, Cocody, Almadies, Deido, etc.).\n\nSelon le profil de la campagne (Boutique Locale, Restaurant, Micro-Créateur Local ou E-Commerce), la carte active automatiquement la combinaison la plus utile : anneaux d’isochrones (5, 15, 30 min autour d’une boutique), heatmap polygonale de quartiers ou répartition internationale multi-pays.',
        tags: 'carte visites direct geo-matrix pro loupe hd openstreetmap quartiers isochrones carrefours temps reel map',
        sortOrder: 4,
      },
      {
        category: 'advertiser',
        question: 'Comment la carte garantit-elle la précision géographique et comment le Service Juridique trace-t-il chaque spectateur ?',
        answer:
          'Chaque clic sur vos liens `/t/...`, scan QR Code ou interaction Pont WhatsApp est géolocalisé et contrôlé en temps réel (IP, ville, quartier, appareil, fuseau, latence et détection VPN/WebRTC/bot). Pour protéger la vie privée tout en restant ultra-précis, vos graphiques appliquent le **K-anonymat** (aucun numéro ou donnée personnelle exposée).\n\nEn parallèle, **chaque événement spectateur** (validé ou bloqué pour fraude/doublon/VPN) est enregistré avec ville, quartier, coordonnées techniques et scellé en **SHA-256** dans le Service Juridique {{site_name}} : aucun clic frauduleux n’est facturé et chaque rejet est techniquement prouvé.',
        tags: 'carte geo precision k-anonymat service juridique spectateur fraude sha-256 anti-vpn quartier localisation',
        sortOrder: 6,
      },
      {
        category: 'publisher',
        question: 'À quoi sert le Passeport d’Audience Vivant et la Sonde Quartier /c/... sur la carte ?',
        answer:
          'Votre **Passeport d’Audience Vivant** permet de prouver concrètement à quels quartiers et villes appartiennent vos abonnés WhatsApp, TikTok ou Telegram. En partageant votre lien de Sonde Quartier (`/c/...`) à votre audience consentante ou lors de vos campagnes, {{site_name}} mesure de façon anonyme les zones réelles de votre communauté et débloque des **badges de quartiers certifiés** visibles sur votre profil éditeur — ce qui augmente vos sélections sur les campagnes locales et commerces de proximité.',
        tags: 'passeport audience vivant sonde quartier lien c calibrage editeur badges certifies carte visites',
        sortOrder: 6,
      },
      {
        category: 'agency',
        question: 'Comment les agences suivent-elles la carte géographique par client et la traçabilité anti-fraude ?',
        answer:
          'Depuis la **Carte des Visites en Direct**, votre espace Agence peut filtrer instantanément les visites en temps réel par **client annonceur** et par **campagne** (sur l’ensemble des campagnes du portefeuille, sans limitation). Vous visualisez les quartiers les plus réactifs en mode Loupe HD ou Isochrones Drive-to-Store pour vos clients physiques, et vos rapports partagés intègrent des métriques certifiées garanties zéro fraude grâce au journal cryptographique du Service Juridique.',
        tags: 'agence client carte visites filtrage campagne rapport geographique geo-matrix pro anti-fraude',
        sortOrder: 5,
      },
    ];

    const existingRowsV17 = db
      .prepare('SELECT id, question FROM faq_items')
      .all() as Array<{ id: string; question: string }>;
    const existingByKeyV17 = new Map<string, string>();
    for (const er of existingRowsV17) {
      const k = normalizeFaqQuestionKey(er.question);
      if (k && !existingByKeyV17.has(k)) {
        existingByKeyV17.set(k, er.id);
      }
    }

    const updateV17 = db.prepare(
      'UPDATE faq_items SET category = ?, question = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?'
    );
    const insertV17 = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);

    for (const item of v17Seeds) {
      const targetKey = normalizeFaqQuestionKey(item.question);
      const existingId = existingByKeyV17.get(targetKey);
      if (existingId) {
        updateV17.run(item.category, item.question, item.answer, item.tags, item.sortOrder, now, existingId);
      } else {
        const newId = randomUUID();
        insertV17.run(newId, item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
        existingByKeyV17.set(targetKey, newId);
      }
    }

    const postV17Rows = db
      .prepare('SELECT rowid, id, question, active, updated_at FROM faq_items ORDER BY active DESC, updated_at DESC, rowid DESC')
      .all() as Array<{ rowid: number; id: string; question: string; active: number; updated_at: string }>;
    const delStmtV17 = db.prepare('DELETE FROM faq_items WHERE id = ?');
    const seenV17 = new Set<string>();
    const deletedV17Ids: string[] = [];
    for (const r of postV17Rows) {
      const k = normalizeFaqQuestionKey(r.question);
      if (!k || seenV17.has(k)) {
        delStmtV17.run(r.id);
        deletedV17Ids.push(r.id);
      } else {
        seenV17.add(k);
      }
    }
    propagateFaqDeletions(deletedV17Ids);

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v17_geo_matrix_and_legal_telemetry', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV18Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v18_ai_product_studio'")
    .get() as { value: string } | undefined;

  if (faqV18Flag?.value !== 'true') {
    const v18Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      {
        category: 'advertiser',
        question: 'Comment fonctionne le module WhatsAds Studio Créa et comment garantit-il la fidélité absolue à mon produit réel ?',
        answer:
          'WhatsAds Studio Créa permet aux annonceurs de transformer des photos réelles de leurs produits en visuels publicitaires professionnels haute conversion (via le Moteur Interne Local à 0 coût externe ou le Moteur IA FLUX), d’éditer les décors d’arrière-plan, de mettre en scène des mannequins, de générer des catalogues 2 à 6 articles avec QR codes et d’associer une piste audio ou voix off sur mesure. Contrairement aux outils qui déforment logos ou emballages, notre moteur préserve strictement la forme, les couleurs, le packaging et les inscriptions d’origine du produit réel.',
        tags: 'studio crea ai product studio fidelite produit reel pixel logo emballage retouche decor mannequin accroche cta',
        sortOrder: 1,
      },
      {
        category: 'general',
        question: 'Quels sont les formats et canaux publicitaires supportés par Studio Créa (WhatsApp, TikTok, Instagram, Facebook, YouTube, Telegram, Web) ?',
        answer:
          'WhatsAds Studio Créa est 100 % multi-canaux. Il permet d’adapter vos créations en un clic selon le canal publicitaire ciblé : format vertical 9:16 pour Statuts WhatsApp, TikTok et YouTube Shorts ; format carré 1:1 ou 4:5 pour Chaînes WhatsApp, Instagram Feed, Facebook et Telegram ; format paysage 16:9 pour vidéos YouTube et bannières Web partenaires. Les appels à l’action et les codes QR interactifs s’adaptent automatiquement à chaque destination.',
        tags: 'studio crea ai studio multi canaux formats 9 16 1 1 16 9 whatsapp statut tiktok instagram facebook youtube telegram web',
        sortOrder: 2,
      },
      {
        category: 'advertiser',
        question: 'Quels sont les tarifs de Studio Créa, les règles d’essai gratuit et les fonctionnalités 100 % gratuites ?',
        answer:
          'WhatsAds Studio Créa propose une politique tarifaire transparente à coût minimal :\n1. **Essai gratuit :** 1 visuel HD débloqué est offert sans carte bancaire à tout compte annonceur vérifié (OTP téléphone / email actif).\n2. **Outils internes gratuits ou à bas coût :** le détourage Zéro-Perte (pinceaux Vert/Rouge), l’enregistreur Voix Off Micro (0 crédit), l’optimiseur de prompt interne et les aperçus restent accessibles selon les barèmes Admin.\n3. **Paliers ultra-compétitifs :** Pack Solo (150 FCFA / 0.23 €), Pack 10 (1 000 FCFA / 1.52 €), Pack 50 (4 000 FCFA / 6.10 €) et formules mensuelles Starter ou Pro (avec report de 50 % des crédits mensuels + Audio & Vidéo 2.5D illimités).\n4. **Cashback Campagne :** tout lancement de campagne sponsorisée au seuil configuré crédite automatiquement des crédits offerts sur votre solde Studio Créa.',
        tags: 'tarifs studio crea ai studio essai gratuit 150 fcfa packs credits catalogues gratuits 0 credit jingles audio cashback',
        sortOrder: 2,
      },
      {
        category: 'general',
        question: 'Ai-je la pleine propriété commerciale des visuels, catalogues et vidéos créés dans Studio Créa ?',
        answer:
          'Oui, absolument. Dès qu’un visuel, un catalogue ou une vidéo est validé et débloqué dans votre compte, vous disposez d’une licence d’exploitation commerciale exclusive, mondiale et illimitée dans le temps. WhatsAds ne revendique aucun droit de propriété sur vos photos de produits ni sur les créations générées, et ne réutilise jamais vos visuels privés pour l’entraînement public de modèles tiers.',
        tags: 'propriete commerciale droits visuels licence exploitation illimitee confidentialite protection donnees studio crea',
        sortOrder: 3,
      },
    ];

    const existingRowsV18 = db
      .prepare('SELECT id, question FROM faq_items')
      .all() as Array<{ id: string; question: string }>;
    const existingByKeyV18 = new Map<string, string>();
    for (const er of existingRowsV18) {
      const k = normalizeFaqQuestionKey(er.question);
      if (k && !existingByKeyV18.has(k)) {
        existingByKeyV18.set(k, er.id);
      }
    }

    const updateV18 = db.prepare(
      'UPDATE faq_items SET category = ?, question = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?'
    );
    const insertV18 = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);

    for (const item of v18Seeds) {
      const targetKey = normalizeFaqQuestionKey(item.question);
      const existingId = existingByKeyV18.get(targetKey);
      if (existingId) {
        updateV18.run(item.category, item.question, item.answer, item.tags, item.sortOrder, now, existingId);
      } else {
        const newId = randomUUID();
        insertV18.run(newId, item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
        existingByKeyV18.set(targetKey, newId);
      }
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v18_ai_product_studio', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV19Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v19_ai_studio_30d_templates_audio'")
    .get() as { value: string } | undefined;

  if (faqV19Flag?.value !== 'true') {
    const v19Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      {
        category: 'advertiser',
        question: 'Comment fonctionne le Studio Vidéo 2.5D (photo produit ou prompt texte) et la bibliothèque de 530+ musiques libres de droits ?',
        answer:
          'Le Studio Vidéo WhatsAds offre trois approches intelligentes :\n1. **Depuis la photo réelle de votre produit :** notre moteur fige votre produit au pixel près (logo, couleurs et packaging conservés) et l’anime en parallaxe 2.5D fluide avec badges promotionnels, CTA dynamique et piste musicale HD optimisée pour mobile.\n2. **Depuis un prompt texte en 2 étapes :** une image studio fixe économique est générée puis animée en vidéo commerciale MP4 HD, sans exploser vos coûts.\n3. **Vidéo IA Pure (option crédits avancée) :** disponible à la carte pour des scènes animées complexes.\nCôté audio, plus de **530 instrumentaux, beats Afrobeats, jingles promo et ambiances musicales 100 % libres de droits d’auteur** (catégorisés et encodés en MP3 léger 15s–30s) sont utilisables gratuitement à vie, sans aucun risque juridique ni frais de licence.',
        tags: 'video 2.5d animation produit prompt 2 etapes video ia pure 530 musiques libre de droit mp3 statut',
        sortOrder: 3,
      },
      {
        category: 'general',
        question: 'Que deviennent mes vidéos et images Studio Créa après 30 jours sur le serveur ? Sont-elles perdues après téléchargement ?',
        answer:
          'Pour garantir des tarifs ultra-accessibles et préserver des performances serveur optimales, les fichiers lourds (vidéos MP4 et visuels haute définition non rattachés à une campagne active) sont automatiquement purgés des serveurs WhatsAds après **30 jours (1 mois)**.\n• **Aperçu toujours visible :** la vignette légère d’aperçu et l’historique de vos créations restent consultables dans votre bibliothèque Studio Créa.\n• **Téléchargement unique post-publication :** après approbation de votre campagne et publication par au moins un éditeur, vous disposez d’un (1) téléchargement HD pour l’image et d’un (1) téléchargement HD pour la vidéo séparément (hors audio seul, jamais téléchargeable isolément).',
        tags: 'retention 30 jours purge serveur suppression cache appareil telephone apercu vignette telechargement studio crea',
        sortOrder: 4,
      },
      {
        category: 'advertiser',
        question: 'Comment fonctionnent les 600+ Templates personnalisables et la transformation automatique des nouvelles créations en sources d’idées ?',
        answer:
          'L’onglet **Templates (600+)** propose plus de 600 modèles classés par secteur (Mode, Beauté, Restaurant, Tech, Services, etc.) et par événement commercial (Promo Flash, Nouvel Arrivage, Avant/Après, Catalogue, Ramadan/Aïd, Tabaski, Noël, Rentrée, Black Friday, Saint-Valentin).\nDe plus, chaque nouvelle création vidéo générée alimente la communauté sous forme d’un **remix structurel automatiquement muté et 100 % anonymisé** : la palette de couleurs, le mouvement caméra et la transition sont automatiquement modifiés pour rester uniques, tandis que vos photos produits réelles, marques, logos, prix et contacts ne sont **jamais** copiés ni exposés.',
        tags: '600 templates personnalisables tabaski ramadan promo flash remix communaute anonymise mutation',
        sortOrder: 5,
      },
    ];

    const existingRowsV19 = db
      .prepare('SELECT id, question FROM faq_items')
      .all() as Array<{ id: string; question: string }>;
    const existingByKeyV19 = new Map<string, string>();
    for (const er of existingRowsV19) {
      const k = normalizeFaqQuestionKey(er.question);
      if (k && !existingByKeyV19.has(k)) {
        existingByKeyV19.set(k, er.id);
      }
    }

    const updateV19 = db.prepare(
      'UPDATE faq_items SET category = ?, question = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?'
    );
    const insertV19 = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);

    for (const item of v19Seeds) {
      const targetKey = normalizeFaqQuestionKey(item.question);
      const existingId = existingByKeyV19.get(targetKey);
      if (existingId) {
        updateV19.run(item.category, item.question, item.answer, item.tags, item.sortOrder, now, existingId);
      } else {
        const newId = randomUUID();
        insertV19.run(newId, item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
        existingByKeyV19.set(targetKey, newId);
      }
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v19_ai_studio_30d_templates_audio', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV20Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v20_ai_studio_zero_loss_and_admin_limits'")
    .get() as { value: string } | undefined;

  if (faqV20Flag?.value !== 'true') {
    const v20Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      {
        category: 'advertiser',
        question: 'La suppression d’arrière-plan, le détourage et le recadrage photo coûtent-ils des crédits ou des frais d’API ?',
        answer:
          'Non, absolument zéro coût d’API et 0 crédit facturé par défaut. Le détourage studio et les retouches photo (netteté, recadrage multi-ratios, anti-halo, ombre de contact, flou portrait Bokeh) sont propulsés par notre moteur d’IA neuronale 100 % local et interne hébergé sur notre propre infrastructure WhatsAds. Vous pouvez tester et retoucher autant d’images que souhaité gratuitement, sans aucune facture d’API externe. L’administrateur conserve la possibilité d’ajuster les quotas ou barèmes au besoin.',
        tags: 'ai studio detourage arriere-plan gratuit 0 credit api interne local recadrage retouche photo',
        sortOrder: 6,
      },
      {
        category: 'advertiser',
        question: 'Que faire si le détourage automatique supprime une partie fragile de mon produit (pattes, plumes, étiquette) ?',
        answer:
          'Grâce à notre technologie interne Zéro-Perte, vous gardez un contrôle tactile total dans l’éditeur : activez le Pinceau Vert (Protéger) pour repeindre la zone à préserver (pattes fines, plumes, étiquettes, anses) afin qu’elle ne soit jamais effacée, ou le Pinceau Rouge (Effacer) avec propagation intelligente pour éliminer les résidus tenaces. L’outil Cible Sujet vous permet également d’encadrer votre produit avant de lancer le détourage.',
        tags: 'detourage zero-perte pinceau vert proteger effacer rouge cible sujet contours anti-halo',
        sortOrder: 7,
      },
      {
        category: 'advertiser',
        question: 'Comment personnaliser l’ensemble des 7 couleurs et les décors d’un template ou d’un catalogue ?',
        answer:
          'Dans l’onglet Personnalisation, vous contrôlez directement les 7 couleurs maîtresses (fond supérieur/inférieur, cartes produits, boutons CTA, textes et bordures) avec aperçu réactif en temps réel. Pour les catalogues, vous disposez de 6 décors immersifs photoréalistes de pointe (travertin, obsidienne luxe, comptoir culinaire, verre tech, lin botanique, bureau exécutif) combinés à 6 mises en page éditoriales (grille verre, magazine, showcase luxe, bento moderne, menu gourmet, mosaïque promotionnelle).',
        tags: 'personnalisation template couleurs 7 couleurs catalogue decors immersifs travertin obsidienne',
        sortOrder: 8,
      },
      {
        category: 'general',
        question: 'Les musiques de Studio Créa (646+ instrumentales et mélodies) sont-elles 100 % libres de droits commerciaux ?',
        answer:
          'Oui, à 100 %. Chaque piste sonore disponible dans la bibliothèque Studio Créa (qu’il s’agisse d’instrumentales rythmées ou de compositions mélodiques complètes) est certifiée libre de droits commerciaux pour une diffusion publicitaire sereine sur WhatsApp, TikTok, Facebook, Instagram et YouTube, sans risque de blocage audio ni de litige de droits d’auteur (en streaming protégé ou mixée dans votre vidéo finale).',
        tags: 'musique instru audio libre de droits commercial sans droits d auteur jingle diffusion publicite studio crea',
        sortOrder: 7,
      },
      {
        category: 'agency',
        question: 'L’administrateur peut-il attribuer des limites, des quotas et des coûts pour chaque fonctionnalité individuellement et en groupe ?',
        answer:
          'Oui, absolument. La console d’administration WhatsAds Studio Créa offre un contrôle granulaire complet : l’administrateur peut activer ou désactiver chaque fonctionnalité individuellement (détourage zéro-perte, retouche locale vs IA FLUX, mannequinat, catalogues, composition vidéo 2.5D/Wan 2.1, musique/voix off, réécriture prompt), fixer son coût unitaire en crédits (gratuit ou payant), définir un plafond mensuel de sécurité par utilisateur et composer des packs ou forfaits mensuels groupés multi-devises adaptés aux besoins des marques et des agences.',
        tags: 'admin limites couts tarification individuelle groupee quotas packs abonnements gestion securite studio crea',
        sortOrder: 5,
      },
    ];

    const existingRowsV20 = db
      .prepare('SELECT id, question FROM faq_items')
      .all() as Array<{ id: string; question: string }>;
    const existingByKeyV20 = new Map<string, string>();
    for (const er of existingRowsV20) {
      const k = normalizeFaqQuestionKey(er.question);
      if (k && !existingByKeyV20.has(k)) {
        existingByKeyV20.set(k, er.id);
      }
    }

    const updateV20 = db.prepare(
      'UPDATE faq_items SET category = ?, question = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?'
    );
    const insertV20 = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);

    for (const item of v20Seeds) {
      const targetKey = normalizeFaqQuestionKey(item.question);
      const existingId = existingByKeyV20.get(targetKey);
      if (existingId) {
        updateV20.run(item.category, item.question, item.answer, item.tags, item.sortOrder, now, existingId);
      } else {
        const newId = randomUUID();
        insertV20.run(newId, item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
        existingByKeyV20.set(targetKey, newId);
      }
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v20_ai_studio_zero_loss_and_admin_limits', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV21Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v21_ai_studio_live_preview_and_limits'")
    .get() as { value: string } | undefined;

  if (faqV21Flag?.value !== 'true') {
    const v21Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      {
        category: 'advertiser',
        question: 'Mon image détourée peut-elle être testée sur le décor final avant validation ?',
        answer:
          'Oui, directement dans la fenêtre d’édition Studio Créa. Le sélecteur d’ambiance en direct vous permet de prévisualiser votre produit détouré sur damier transparent (contrôle des contours et anti-halo), sur fond blanc pur, sur fond sombre ou immédiatement posé sur le décor réel et les couleurs finales de votre publicité avant de valider.',
        tags: 'detourage apercu direct damier fond blanc sombre decor reel validation studio crea ai studio',
        sortOrder: 9,
      },
      {
        category: 'agency',
        question: 'L’administrateur peut-il attribuer des limites, des quotas et des coûts pour chaque fonctionnalité individuellement et en groupe ?',
        answer:
          'Oui, à 100 % — même pour notre système interne (comme le détourage zéro-perte). Depuis la console Admin Studio Créa, l’administrateur règle individuellement pour chacune des 18 options : l’activation, le coût unitaire (0 cr. gratuit ou N crédits) et la limite mensuelle par utilisateur (0 = illimité). Il dispose en plus de contrôles groupés par 4 familles (Système Interne, Visuels IA, Catalogues & Audio, Vidéo) permettant de fixer un plafond mensuel partagé, d’appliquer un tarif en lot et de proposer des packs ou abonnements groupés multi-devises.',
        tags: 'admin limites couts tarification individuelle groupee quotas famille interne packs abonnements studio crea',
        sortOrder: 5,
      },
    ];

    const existingRowsV21 = db
      .prepare('SELECT id, question FROM faq_items')
      .all() as Array<{ id: string; question: string }>;
    const existingByKeyV21 = new Map<string, string>();
    for (const er of existingRowsV21) {
      const k = normalizeFaqQuestionKey(er.question);
      if (k && !existingByKeyV21.has(k)) {
        existingByKeyV21.set(k, er.id);
      }
    }

    const updateV21 = db.prepare(
      'UPDATE faq_items SET category = ?, question = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?'
    );
    const insertV21 = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
    `);

    for (const item of v21Seeds) {
      const targetKey = normalizeFaqQuestionKey(item.question);
      const existingId = existingByKeyV21.get(targetKey);
      if (existingId) {
        updateV21.run(item.category, item.question, item.answer, item.tags, item.sortOrder, now, existingId);
      } else {
        const newId = randomUUID();
        insertV21.run(newId, item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
        existingByKeyV21.set(targetKey, newId);
      }
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v21_ai_studio_live_preview_and_limits', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV22Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v22_studio_crea_rebrand_and_local_vs_flux'")
    .get() as { value: string } | undefined;

  if (faqV22Flag?.value !== 'true') {
    const rowsToRebrand = db
      .prepare('SELECT id, question, answer, tags FROM faq_items')
      .all() as Array<{ id: string; question: string; answer: string; tags: string }>;

    const rebrandString = (txt: string): string =>
      txt
        .replace(/\bWhatsAds AI Product Studio\b/gi, 'WhatsAds Studio Créa')
        .replace(/\bWhatsAds AI Studio\b/gi, 'WhatsAds Studio Créa')
        .replace(/\bL['’]AI Product Studio\b/gi, 'Studio Créa')
        .replace(/\bd['’]AI Product Studio\b/gi, 'de Studio Créa')
        .replace(/\bd['’]AI Studio\b/gi, 'de Studio Créa')
        .replace(/\bl['’]AI Studio\b/gi, 'Studio Créa')
        .replace(/\bAI Product Studio\b/gi, 'Studio Créa')
        .replace(/\bAI Studio\b/gi, 'Studio Créa');

    const updateRebrand = db.prepare(
      'UPDATE faq_items SET question = ?, answer = ?, tags = ?, updated_at = ? WHERE id = ?'
    );
    for (const r of rowsToRebrand) {
      const nextQ = rebrandString(r.question);
      const nextA = rebrandString(r.answer);
      const nextTags = r.tags && !r.tags.includes('studio crea') ? `${r.tags} studio crea`.slice(0, 300) : r.tags;
      if (nextQ !== r.question || nextA !== r.answer || nextTags !== r.tags) {
        updateRebrand.run(nextQ, nextA, nextTags, now, r.id);
      }
    }

    const v22NewQuestion =
      'Quelle est la différence entre le mode Local (Système Interne) et le moteur IA FLUX dans Studio Créa ?';
    const v22Key = normalizeFaqQuestionKey(v22NewQuestion);
    const existingRowsV22 = db
      .prepare('SELECT id, question FROM faq_items')
      .all() as Array<{ id: string; question: string }>;
    const alreadyExistsV22 = existingRowsV22.some((er) => normalizeFaqQuestionKey(er.question) === v22Key);

    if (!alreadyExistsV22) {
      db.prepare(`
        INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
        VALUES (?, 'advertiser', ?, ?, ?, 4, 1, 0, 0, 0, ?, ?)
      `).run(
        randomUUID(),
        v22NewQuestion,
        'Dans Studio Créa (onglets Prompt, Retouche & Décor, Mannequinat et Catalogue QR), vous choisissez librement entre deux moteurs complémentaires :\n• **Système Interne (Local WhatsAds) :** propulsé par nos modèles ONNX/FFmpeg internes (0 coût d’API externe), idéal pour un détourage Zéro-Perte rapide, un ajustement HD et une mise sur décor studio sans modifier un seul pixel de votre produit.\n• **Moteur IA FLUX :** génère un rééclairage et des décors créatifs photoréalistes autour de votre produit réel détouré (ombres portées et reflets naturels), selon le barème en crédits configuré par l’administrateur.',
        'studio crea local interne flux ia retouche decor mannequinat catalogue difference moteur',
        now,
        now
      );
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v22_studio_crea_rebrand_and_local_vs_flux', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV23Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v23_genuis_box_add_geniis'")
    .get() as { value: string } | undefined;

  if (faqV23Flag?.value !== 'true') {
    const genuisAnswer =
      '{{site_name}} est une régie publicitaire multi-canaux développée et détenue à 100 % par le groupe technologique **Genuis Box**. Le groupe Genuis Box réunit 3 plateformes complémentaires : **Genuis SEO** (optimisation du positionnement et visibilité sur les moteurs de recherche), **Geniis** (solutions digitales et automatisation intelligente) et **{{site_name}}** (régie publicitaire multi-canaux & séquestre #ESC). Le siège et les équipes opérationnelles sont basés à Cotonou (Bénin).';
    const genuisTags = 'genuis box proprietaire editeur genuis seo geniis whatsads cotonou benin holding';

    const existingOwnerFaq = db
      .prepare("SELECT id FROM faq_items WHERE LOWER(TRIM(question)) LIKE LOWER(TRIM('Qui est le propriétaire et éditeur de %')) LIMIT 1")
      .get() as { id: string } | undefined;

    if (existingOwnerFaq) {
      db.prepare('UPDATE faq_items SET answer = ?, tags = ?, active = 1, updated_at = ? WHERE id = ?').run(
        genuisAnswer,
        genuisTags,
        now,
        existingOwnerFaq.id
      );
    } else {
      db.prepare(`
        INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
        VALUES (?, 'general', 'Qui est le propriétaire et éditeur de {{site_name}} ?', ?, ?, 1, 1, 0, 0, 0, ?, ?)
      `).run(randomUUID(), genuisAnswer, genuisTags, now, now);
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v23_genuis_box_add_geniis', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  const faqV24Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v24_web_ads_brand_safety_no_reach'")
    .get() as { value: string } | undefined;

  if (faqV24Flag?.value !== 'true') {
    const cleanGenuisAnswer =
      '{{site_name}} est une régie publicitaire multi-canaux développée et détenue à 100 % par le groupe technologique **Genuis Box**. Le groupe Genuis Box réunit 3 plateformes complémentaires : **Genuis SEO** (optimisation du positionnement et visibilité sur les moteurs de recherche), **Geniis** (solutions digitales et automatisation intelligente) et **{{site_name}}** (régie publicitaire multi-canaux & séquestre #ESC). Le siège et les équipes opérationnelles sont basés à Cotonou (Bénin).';
    const cleanGenuisTags = 'genuis box proprietaire editeur genuis seo geniis whatsads cotonou benin holding';

    // 1. Clean any seeded FAQ row mentioning Genuis Reach or 4 platforms
    const reachRows = db
      .prepare("SELECT id, question, answer, tags FROM faq_items WHERE LOWER(answer) LIKE '%genuis reach%' OR LOWER(tags) LIKE '%genuis reach%'")
      .all() as Array<{ id: string; question: string; answer: string; tags: string }>;
    const updReach = db.prepare('UPDATE faq_items SET answer = ?, tags = ?, updated_at = ? WHERE id = ?');
    for (const r of reachRows) {
      if (r.question.toLowerCase().includes('propriétaire')) {
        updReach.run(cleanGenuisAnswer, cleanGenuisTags, now, r.id);
      } else {
        const nextA = r.answer
          .replace(/,\s*\*\*Genuis Reach\*\*\s*\([^)]+\)/gi, '')
          .replace(/\*\*Genuis Reach\*\*\s*\([^)]+\)\s*,\s*/gi, '')
          .replace(/,\s*Genuis Reach/gi, '')
          .replace(/Genuis Reach/gi, '')
          .replace(/4 plateformes complémentaires/gi, '3 plateformes complémentaires');
        const nextT = (r.tags || '').replace(/genuis reach/gi, '').replace(/\s+/g, ' ').trim();
        updReach.run(nextA, nextT, now, r.id);
      }
    }

    // 2. Refresh supported channels FAQ with complete Web Ads, App SDK & Smart Links scope
    db.prepare(`
      UPDATE faq_items
      SET answer = ?,
          tags = ?,
          updated_at = ?
      WHERE question LIKE 'Quels réseaux sociaux et canaux sont pris en charge%'
    `).run(
      '{{site_name}} couvre 8 canaux complémentaires : Statuts WhatsApp, Chaînes WhatsApp, TikTok, YouTube Power-Boost (vues vidéo ≥ 30s & actions certifiées), Canaux Telegram, Instagram (Stories & Reels), Pages & Groupes Facebook, ainsi que **Sites Web Partenaires (Zero-CLS < 4 Ko), App Growth SDK et Smart Links / QR Boutique**. Tous bénéficient du contrôle anti-fraude et du séquestre #ESC.',
      'whatsapp statut chaine tiktok youtube telegram instagram facebook site web sdk smart link qr boutique canaux reseaux',
      now
    );

    // 3. Upsert new FAQs for Website Brand Safety, Adaptive 65-85% Share, App Growth SDK & Smart Links / Local Commerce
    const v24Seeds: Array<{
      category: FaqCategory;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      {
        category: 'publisher',
        question: 'Comment un éditeur web choisit-il les catégories (+18, jeux, spiritualité...) et formats d’annonces sur son site ?',
        answer:
          'Dans l’espace **Mes Sites Web & Scripts**, chaque éditeur configure ses **Filtres Brand Safety & Formats acceptés** : vous cochez librement les formats autorisés (**Image/Bannière, Vidéo, Audio, Natif, Interstitiel**) ainsi que vos thématiques autorisées ou bloquées (commerce, tech, finance, jeux vidéo, spiritualité, rencontres, contenu **+18 opt-in**, jeux d’argent ou crypto). Une campagne sensible ne s’affichera jamais sur un site qui ne l’a pas explicitement activée.',
        tags: 'site web brand safety categories +18 jeux spiritualite audio video image editeur filtres',
        sortOrder: 4,
      },
      {
        category: 'publisher',
        question: 'Comment évolue la rémunération d’un éditeur Web et comment intégrer le script sur mon site ?',
        answer:
          '{{site_name}} applique une **rémunération évolutive selon votre palier qualité** (**Standard → Certifié → Premium**) basée sur la vérification du domaine, le trafic humain, le taux de vue réelle (vCPM), l’absence de fraude et les offres **Direct Deal Express**. Votre grille exacte est consultable à tout moment dans votre espace **Éditeur → Mes Sites Web & Scripts**. Copiez en 1 clic le tag universel **Zero-CLS (< 4 Ko)** prêt pour HTML/JS, WordPress, Shopify, React/Next.js, Blogger ou WebView, et suivez impressions, clics, vues et carte trafic en temps réel.',
        tags: 'remuneration palier standard certifie premium site web script zero-cls wordpress shopify react map trafic',
        sortOrder: 5,
      },
      {
        category: 'advertiser',
        question: 'Comment fonctionnent App Growth SDK, Smart Links, QR Codes et Fiches Produits Locales ?',
        answer:
          '{{site_name}} inclut deux accélérateurs de conversion natifs :\n• **App Growth SDK :** trace les installations, inscriptions et achats in-app sur Android, iOS, Flutter, React Native, Unity et Web dans le respect du consentement RGPD/TTD.\n• **Smart Links, QR Codes & Vitrines Locales :** créez des liens intelligents multi-redirections, QR Codes traçables (boutiques, flyers, affiches) et fiches produits locales avec bouton de commande WhatsApp direct et statistiques complètes sur carte.',
        tags: 'app growth sdk android ios flutter unity smart link qr code fiche produit locale analytics map',
        sortOrder: 5,
      },
    ];

    const existingRowsV24 = db
      .prepare('SELECT id, question FROM faq_items')
      .all() as Array<{ id: string; question: string }>;
    const existingByKey = new Map<string, string>();
    for (const er of existingRowsV24) {
      existingByKey.set(normalizeFaqQuestionKey(er.question), er.id);
    }

    for (const item of v24Seeds) {
      const k = normalizeFaqQuestionKey(item.question);
      const existingId = existingByKey.get(k);
      if (existingId) {
        db.prepare(
          'UPDATE faq_items SET category = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?'
        ).run(item.category, item.answer, item.tags, item.sortOrder, now, existingId);
      } else {
        db.prepare(`
          INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
        `).run(randomUUID(), item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
      }
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v24_web_ads_brand_safety_no_reach', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  // V25 Migration: Sites Web Geo-Matrix Pro, Visibilité IP stricte & Sanctions Anti-Bot
  const v25Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v25_web_geomatrix_ip_bots_sanctions'")
    .get() as { value?: string } | undefined;
  if (!v25Flag || v25Flag.value !== 'true') {
    const now = new Date().toISOString();
    const v25Seeds = [
      {
        category: 'general',
        question: 'Les Sites Web, App SDK et Smart Links sont-ils intégrés à la Carte Geo-Matrix Pro HD ?',
        answer:
          'Oui. Les Sites Web, les emplacements SDK et les Smart Links utilisent désormais le même moteur unifié **{{site_name}} Geo-Matrix Pro** que les réseaux sociaux : vue mondiale par pays, **Loupe HD OpenStreetMap / CARTO** jusqu’aux quartiers, anneaux isochrones (5–30 min), ventilation par campagne, visites réelles vs revisites, appareils/OS/navigateurs/langue et objectifs de chaque visite.',
        tags: 'site web smart links geo-matrix pro loupe hd quartiers isochrones revisites metriques',
        sortOrder: 8,
      },
      {
        category: 'advertiser',
        question: 'Qui peut voir l’adresse IP des visiteurs et comment fonctionnent les preuves SHA-256 + anti-VPN/WebRTC ?',
        answer:
          'Pour protéger la confidentialité tout en garantissant un audit complet, **l’adresse IP brute n’est jamais exposée à l’Éditeur**. Elle est consultable exclusivement par l’**Annonceur** (sur ses campagnes), l’**Agence** (sur son portefeuille) et l’**Admin**.\n\nChaque événement Web ou Smart Link (impressions, clics, conversions, blocages) passe par le contrôle anti-VPN / datacenter / fuite WebRTC et est scellé par une empreinte cryptographique **SHA-256** dans le journal forensique.',
        tags: 'ip visibilite annonceur agence admin editeur sha-256 anti-vpn webrtc confidentialite',
        sortOrder: 9,
      },
      {
        category: 'publisher',
        question: 'Que se passe-t-il si un site Web reçoit des bots, du boost artificiel ou du trafic VPN ?',
        answer:
          'Le **Bouclier Anti-Bot {{site_name}}** traite les Sites Web exactement comme les réseaux sociaux :\n- **0 FCFA payé** : tout clic, impression ou conversion détecté comme bot, ferme de clics (`≥ 5 clics/10 min` ou `≥ 30 imps/10 min`), datacenter ou fuite WebRTC est neutralisé et non rémunéré.\n- **Avertissements & sanctions progressives** : chaque incident incrémente le compteur de strikes du site et déclenche automatiquement un **avertissement**, puis le **gel des paiements (0 FCFA)** et enfin la **suspension automatique** du site si la fraude persiste.\n- Toutes les alertes et empreintes **SHA-256** sont visibles dans votre tableau de bord Web.',
        tags: 'bots boost vpn sanction avertissement gel gains suspension zero paiement site web editeur',
        sortOrder: 10,
      },
    ];

    for (const item of v25Seeds) {
      const existing = db
        .prepare('SELECT id FROM faq_items WHERE question = ?')
        .get(item.question) as { id?: string } | undefined;
      if (existing?.id) {
        db.prepare(
          'UPDATE faq_items SET category = ?, answer = ?, tags = ?, sort_order = ?, active = 1, updated_at = ? WHERE id = ?'
        ).run(item.category, item.answer, item.tags, item.sortOrder, now, existing.id);
      } else {
        db.prepare(`
          INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, 1, 0, 0, 0, ?, ?)
        `).run(randomUUID(), item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
      }
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v25_web_geomatrix_ip_bots_sanctions', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  // V26 Migration (Option A): confidentiality of exact publisher revenue-share percentages on public FAQ
  const v26Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v26_confidential_revshare_option_a'")
    .get() as { value?: string } | undefined;
  if (!v26Flag || v26Flag.value !== 'true') {
    const now = new Date().toISOString();
    const newQuestion = 'Comment évolue la rémunération d’un éditeur Web et comment intégrer le script sur mon site ?';
    const newAnswer =
      '{{site_name}} applique une **rémunération évolutive selon votre palier qualité** (**Standard → Certifié → Premium**) basée sur la vérification du domaine, le trafic humain, le taux de vue réelle (vCPM), l’absence de fraude et les offres **Direct Deal Express**. Votre grille exacte est consultable à tout moment dans votre espace **Éditeur → Mes Sites Web & Scripts**. Copiez en 1 clic le tag universel **Zero-CLS (< 4 Ko)** prêt pour HTML/JS, WordPress, Shopify, React/Next.js, Blogger ou WebView, et suivez impressions, clics, vues et carte trafic en temps réel.';
    const newTags = 'remuneration palier standard certifie premium site web script zero-cls wordpress shopify react map trafic';
    db.prepare(
      `UPDATE faq_items
       SET question = ?, answer = ?, tags = ?, updated_at = ?
       WHERE question LIKE '%65 % à 85 %' OR question LIKE '%65–85%' OR answer LIKE '%65 % à 85 %' OR answer LIKE '%65–85%'`
    ).run(newQuestion, newAnswer, newTags, now);
    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v26_confidential_revshare_option_a', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }

  // V27 Migration: Local Commerce (« Vitrines & Commerce Local ») Hub de Conversion, ROAS, Agency & Local Affiliation
  const v27Flag = db
    .prepare("SELECT value FROM system_settings WHERE key = 'faq_v27_local_commerce_hub'")
    .get() as { value?: string } | undefined;
  if (!v27Flag || v27Flag.value !== 'true') {
    const now = new Date().toISOString();
    const insertFaq = db.prepare(`
      INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        category = excluded.category,
        question = excluded.question,
        answer = excluded.answer,
        tags = excluded.tags,
        sort_order = excluded.sort_order,
        active = 1,
        updated_at = excluded.updated_at
    `);

    const v27Items: Array<{
      id: string;
      category: string;
      question: string;
      answer: string;
      tags: string;
      sortOrder: number;
    }> = [
      {
        id: 'faq_v27_lc_role_synergy',
        category: 'annonceurs',
        question: 'Quel est le rôle de Local Commerce (Vitrines & Local) et est-ce en concurrence avec les campagnes Social ou Web ?',
        answer:
          'Non, pas du tout ! Les **campagnes Social** (WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram) et les **campagnes Sites Web** (`/whatsads.js`) servent à l’**Acquisition** (attirer des vues et des clics). **Vitrines & Local** (`/vitrine/:slug`) est votre **Hub de Conversion** : une mini-boutique SEO ultra-rapide qui transforme ces clics en commandes WhatsApp vérifiées, sans avoir besoin de créer un site e-commerce coûteux.',
        tags: 'local commerce vitrine concurrence social web acquisition conversion boutique whatsapp',
        sortOrder: 840,
      },
      {
        id: 'faq_v27_lc_roas_wa_code',
        category: 'annonceurs',
        question: 'Comment fonctionne le calcul du ROAS et des ventes vérifiées [WA-XXXX] sur ma vitrine locale ?',
        answer:
          'Chaque clic « Commander sur WhatsApp » ou demande de devis depuis votre vitrine génère un **code unique `[WA-XXXX]`** lié à la campagne d’origine (Social, Web ou QR). Un clic n’est compté en vente qu’après votre **validation en 1 clic**. {{site_name}} calcule alors automatiquement votre **ROAS exact** (chiffre d’affaires confirmé ÷ dépense attribuée) par campagne.',
        tags: 'roas vente verifiee wa-xxxx commande whatsapp retour investissement conversion',
        sortOrder: 845,
      },
      {
        id: 'faq_v27_lc_boost_qr_poster',
        category: 'annonceurs',
        question: 'Comment booster un produit précis ou imprimer une affiche QR code pour mon commerce ?',
        answer:
          'Dans **Vitrines & Local**, chaque article de votre catalogue relié au **Studio Créa** dispose des boutons **+ Social** et **+ Web** pour lancer une campagne ciblée pointant directement vers la fiche produit (`?product=...`). Vous pouvez aussi ouvrir le **Pack Vitrine Express** pour imprimer une affiche comptoir **A5** ou vitrine **A4** avec QR code traqué.',
        tags: 'booster produit qr code affiche comptoir a5 a4 studio crea catalogue',
        sortOrder: 850,
      },
      {
        id: 'faq_v27_lc_agency_clients',
        category: 'agences',
        question: 'Une agence peut-elle créer et gérer des vitrines Local Commerce pour ses clients ?',
        answer:
          'Oui ! Dans l’espace **Agence → Vitrines & Local**, vous pouvez créer une vitrine `/vitrine/:slug` dédiée pour chacun de vos clients locaux (rattachée au sélecteur **Client**), imprimer leur affiche QR comptoir et prouver vos performances avec de vraies ventes WhatsApp confirmées et un ROAS fermé comparant Social vs Sites Web.',
        tags: 'agence client vitrine locale local commerce roas qr code devis',
        sortOrder: 855,
      },
      {
        id: 'faq_v27_lc_fallback_affiliate',
        category: 'editeurs',
        question: 'Comment fonctionnent le Fallback Web « Commerce Local » et l’Affiliation Locale pour les éditeurs ?',
        answer:
          'Sur les sites éditeurs équipés de `/whatsads.js`, l’option par défaut **Commerce Local** remplit les emplacements vides avec des vitrines vérifiées du même pays (zéro trou vide, non facturé). De plus, dans **Mes Canaux → Affiliation Locale**, les éditeurs peuvent relayer les vitrines participantes avec leur lien `?ref=CODE` : les commissions sont calculées uniquement sur les ventes confirmées par code `[WA-XXXX]`.',
        tags: 'editeur fallback web commerce local affiliation locale commission ref whatsapp',
        sortOrder: 860,
      },
    ];

    for (const item of v27Items) {
      insertFaq.run(item.id, item.category, item.question, item.answer, item.tags, item.sortOrder, now, now);
    }

    db.prepare(`
      INSERT INTO system_settings (key, value, updated_at)
      VALUES ('faq_v27_local_commerce_hub', 'true', ?)
      ON CONFLICT(key) DO UPDATE SET value = 'true', updated_at = excluded.updated_at
    `).run(now);
  }
}

export function stripMarkdownForSchema(text: string): string {
  return String(text || '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/__(.*?)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function applyDynamicSiteTokens(
  text: string,
  cfg: ReturnType<typeof getPublicSiteConfig>,
  pricing?: ResolvedPublicPricingSnapshot
): string {
  const phoneDisplay = cfg.contactPhoneSecondary
    ? `${cfg.contactPhonePrimary} / ${cfg.contactPhoneSecondary}`
    : cfg.contactPhonePrimary;
  let result = text
    .replace(/\{\{site_name\}\}/gi, cfg.siteName || 'WhatsAds')
    .replace(/\{\{support_email\}\}/gi, cfg.contactEmail || 'assistance@whatsads.com')
    .replace(/\{\{support_phone\}\}/gi, phoneDisplay || '+2290140355823')
    .replace(/\{\{support_address\}\}/gi, cfg.contactAddress || 'Cotonou (BÉNIN)');

  if (pricing) {
    result = result
      .replace(/\{\{min_cpv\}\}/gi, pricing.formatted.minCpv)
      .replace(/\{\{min_cpm\}\}/gi, pricing.formatted.minCpm)
      .replace(/\{\{min_publisher_net\}\}/gi, pricing.formatted.minPublisherNetCpv)
      .replace(/\{\{pioneer_min\}\}/gi, pricing.formatted.promoMinPayout)
      .replace(/\{\{standard_min\}\}/gi, pricing.formatted.standardMinPayout)
      .replace(/\{\{currency\}\}/gi, pricing.currencySymbol);

    // Replace legacy hardcoded XOF/FCFA amounts in already-seeded FAQ texts so every country/currency sees live Admin rates
    const estNetAfterFeeMinor = Math.max(
      pricing.minPublisherNetCpvMinor,
      pricing.minCpvMinor * 0.97 * (pricing.publisherNetBps / 10000)
    );
    const formattedEstNet = formatSmartCurrencyAmount(estNetAfterFeeMinor, pricing.currency);
    result = result
      .replace(/2[.,]5\s*(?:FCFA|XOF|F)(?=\s*\/?\s*vue|\s+par\s+vue)/gi, pricing.formatted.minCpv)
      .replace(/1[.,]21\s*(?:FCFA|XOF|F)/gi, formattedEstNet)
      .replace(/(?:dès|≥|>=)\s*1\s*(?:FCFA|XOF|F)(?=\s*\/?\s*vue)/gi, (m) =>
        m.replace(/1\s*(?:FCFA|XOF|F)/i, pricing.formatted.minPublisherNetCpv)
      )
      .replace(/CPM\s+2\s*500\s*(?:FCFA|XOF)/gi, `CPM ${pricing.formatted.minCpm}`)
      .replace(/500\s*(?:FCFA|XOF)/gi, pricing.formatted.promoMinPayout)
      .replace(/2\s*500\s*(?:FCFA|XOF)/gi, pricing.formatted.standardMinPayout)
      .replace(/25\s*000\s*(?:FCFA|XOF)/gi, pricing.formatted.sampleBudget);
  }

  return result;
}

function mapFaqRow(row: Record<string, unknown>): FaqItemRecord {
  return {
    id: String(row.id),
    category: normalizeFaqCategory(row.category),
    question: String(row.question || ''),
    answer: String(row.answer || ''),
    tags: String(row.tags || ''),
    sortOrder: Number(row.sort_order ?? 0),
    active: Number(row.active ?? 1) === 1,
    helpfulYes: Number(row.helpful_yes ?? 0),
    helpfulNo: Number(row.helpful_no ?? 0),
    viewsCount: Number(row.views_count ?? 0),
    createdAt: String(row.created_at || ''),
    updatedAt: String(row.updated_at || ''),
  };
}

export function getPublicFaqItems(pricing?: ResolvedPublicPricingSnapshot): PublicFaqItem[] {
  ensureDefaultFaqsSeeded();
  const db = getDb();
  const cfg = getPublicSiteConfig();
  const effectivePricing = pricing ?? resolvePublicPricingSnapshot();
  const rows = db
    .prepare(`
      SELECT id, category, question, answer, tags, sort_order
      FROM faq_items
      WHERE active = 1
      ORDER BY sort_order ASC, updated_at DESC, created_at ASC
    `)
    .all() as Array<Record<string, unknown>>;

  const seenQuestions = new Set<string>();
  const deduped: PublicFaqItem[] = [];
  for (const row of rows) {
    const question = applyDynamicSiteTokens(String(row.question || ''), cfg, effectivePricing);
    const answer = applyDynamicSiteTokens(String(row.answer || ''), cfg, effectivePricing);
    if (/\bworth\b/i.test(question) || /\bworth\b/i.test(answer)) continue;
    const key = normalizeFaqQuestionKey(question);
    if (!key || seenQuestions.has(key)) continue;
    seenQuestions.add(key);
    deduped.push({
      id: String(row.id),
      category: normalizeFaqCategory(row.category),
      question,
      answer,
      tags: String(row.tags || ''),
      sortOrder: Number(row.sort_order ?? 0),
    });
  }
  return deduped;
}

export function getAdminFaqItems(): FaqItemRecord[] {
  ensureDefaultFaqsSeeded();
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT *
      FROM faq_items
      ORDER BY category ASC, sort_order ASC, created_at ASC
    `)
    .all() as Array<Record<string, unknown>>;

  return rows.map(mapFaqRow);
}

export function createFaqItem(input: {
  category?: unknown;
  question?: unknown;
  answer?: unknown;
  tags?: unknown;
  sortOrder?: unknown;
  active?: unknown;
}): FaqItemRecord {
  ensureDefaultFaqsSeeded();
  const question = String(input.question || '').trim().slice(0, 320);
  const answer = String(input.answer || '').trim().slice(0, 3000);
  if (question.length < 4 || answer.length < 6) {
    throw new Error('Question (min. 4 car.) et réponse (min. 6 car.) requises.');
  }
  const category = normalizeFaqCategory(input.category);
  const tags = String(input.tags || '').trim().slice(0, 300);
  const sortOrder = Math.max(0, Math.min(9999, Math.round(Number(input.sortOrder ?? 0) || 0)));
  const active = input.active === false || input.active === 0 ? 0 : 1;
  const id = randomUUID();
  const now = new Date().toISOString();

  const db = getDb();
  db.prepare(`
    INSERT INTO faq_items (id, category, question, answer, tags, sort_order, active, helpful_yes, helpful_no, views_count, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?)
  `).run(id, category, question, answer, tags, sortOrder, active, now, now);

  const row = db.prepare('SELECT * FROM faq_items WHERE id = ?').get(id) as Record<string, unknown>;
  return mapFaqRow(row);
}

export function updateFaqItem(
  id: string,
  input: {
    category?: unknown;
    question?: unknown;
    answer?: unknown;
    tags?: unknown;
    sortOrder?: unknown;
    active?: unknown;
  }
): FaqItemRecord {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM faq_items WHERE id = ?').get(id) as Record<string, unknown> | undefined;
  if (!existing) {
    throw new Error('Question FAQ introuvable.');
  }

  const category = input.category !== undefined ? normalizeFaqCategory(input.category) : normalizeFaqCategory(existing.category);
  const question =
    input.question !== undefined ? String(input.question).trim().slice(0, 320) : String(existing.question || '');
  const answer =
    input.answer !== undefined ? String(input.answer).trim().slice(0, 3000) : String(existing.answer || '');

  if (question.length < 4 || answer.length < 6) {
    throw new Error('Question et réponse invalides.');
  }

  const tags = input.tags !== undefined ? String(input.tags).trim().slice(0, 300) : String(existing.tags || '');
  const sortOrder =
    input.sortOrder !== undefined
      ? Math.max(0, Math.min(9999, Math.round(Number(input.sortOrder) || 0)))
      : Number(existing.sort_order ?? 0);
  const active =
    input.active !== undefined ? (Boolean(input.active) ? 1 : 0) : Number(existing.active ?? 1);
  const now = new Date().toISOString();

  db.prepare(`
    UPDATE faq_items
    SET category = ?, question = ?, answer = ?, tags = ?, sort_order = ?, active = ?, updated_at = ?
    WHERE id = ?
  `).run(category, question, answer, tags, sortOrder, active, now, id);

  const row = db.prepare('SELECT * FROM faq_items WHERE id = ?').get(id) as Record<string, unknown>;
  schedulePostgresTablesSync(['faq_items'], 400);
  return mapFaqRow(row);
}

export function deleteFaqItem(id: string): boolean {
  const db = getDb();
  const result = db.prepare('DELETE FROM faq_items WHERE id = ?').run(id);
  if (Number(result.changes || 0) > 0) {
    void deleteRemotePostgresRow('faq_items', id).catch(() => {});
    schedulePostgresTablesSync(['faq_items'], 400);
    return true;
  }
  return false;
}

export function recordFaqInteraction(id: string, action: 'view' | 'yes' | 'no'): boolean {
  const db = getDb();
  const col =
    action === 'yes' ? 'helpful_yes' : action === 'no' ? 'helpful_no' : 'views_count';
  const result = db.prepare(`UPDATE faq_items SET ${col} = ${col} + 1 WHERE id = ?`).run(id);
  return Number(result.changes || 0) > 0;
}
