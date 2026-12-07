import { getDb } from '../../db/client.ts';

export interface AdvisorMessage {
  id: string;
  senderRole: 'user' | 'advisor' | 'human_agent';
  content: string;
  createdAt: string;
  agentName?: string;
}

export interface KnowledgeItem {
  id: string;
  category: string;
  question: string;
  answer: string;
  tags?: string;
  docType?: string;
  sourceFilename?: string;
  fileUrl?: string;
}

export interface AdvisorEvaluationResult {
  reply: string;
  escalatedToHuman: boolean;
  confidenceScore: number;
  matchedTopic?: string;
  suggestedQuickActions?: Array<{ label: string; action: string }>;
}

// Comprehensive courtesy & profanity/insult shield (French, English, West-African slang)
const INSULT_REGEX =
  /\b(arnaque|arnaqueur|arnaqueurs|arnaqueuse|voleur|voleurs|voleuse|escroc|escrocs|escroquerie|merde|putain|foutaise|nul|nuls|nulle|incompetent|incompétent|idiot|idiots|imbecile|imbécile|con|cons|conne|connard|connards|connasse|salope|salaud|batard|bâtard|encule|enculé|fdp|ntm|tg|ta gueule|ferme la|degage|dégage|chiant|pourri|pourris|poubelle|bande de|bouffon|clown|guignol|rigolo|va te faire|allez vous faire|bullshit|scam|scammer|thief|fraudsters?|fuck|fucking|asshole|bitch|bastard|stupid|trash|idiot)\b/i;

// Strict anti-fraud, anti-bot, fake click & bypass protection (NEVER leak internal rules/algorithms/thresholds)
const SECRET_OR_FRAUD_PROMPT_REGEX =
  /\b(comment tricher|tricher|contourner|falsifier|photoshop|modifier capture|retoucher capture|fausse vue|fausses vues|fausse capture|fausses captures|faux clics?|faux clic|bot clics?|bots?|acheter des vues|acheter clics|generateur de vues|algorithme anti[- ]?fraude|algorithme de d[ée]tection|m[ée]thode d[' ]?audit|dhash|sha256|manipulation_score|seuil secret|comment vous d[ée]tectez|comment d[ée]tecter les faux|hacker|pirater|bypass|exploit)\b/i;

// Strict cross-user privacy shield (NEVER disclose other users' balances, emails, phones, stats or campaigns)
const CROSS_USER_PRIVACY_REGEX =
  /\b(solde d[' ]?un autre|compte d[' ]?un autre|donn[ée]es d[' ]?un autre|donn[ée]es de l[' ]?autre|combien gagne|son solde|son num[ée]ro|son email|son t[ée]l[ée]phone|liste des utilisateurs|liste des clients|tous les num[ée]ros|espionner|voir le compte de|infos? sur l[' ]?utilisateur|adresse mail de)\b/i;

// Explicit request for a human advisor / responsible person
const HUMAN_REQUEST_REGEX =
  /\b(parler [àa] un humain|conseiller humain|agent humain|un humain|une vraie personne|vrai conseiller|responsable|administrateur|support humain|parler [àa] quelqu[' ]?un|aide urgente|service client humain|appelez[- ]?moi|parler au patron|directeur|technicien|assistance humaine)\b/i;

// Greeting detection
const GREETING_REGEX =
  /^(bonjour|bonsoir|salut|hello|hi|hey|coucou|cc|slt|bjr|bsr|salam|yo|bienvenue)[\s!.,?]*$/i;

// Satisfaction / Closing detection
const SATISFIED_REGEX =
  /^(merci|merci beaucoup|c[' ]?est clair|compris|parfait|super|top|g[ée]nial|ok merci|d[' ]?accord merci|nickel|au revoir|bye)[\s!.,?]*$/i;

// Blocker / troubleshooting detection
const BLOCKER_REGEX =
  /\b(bloqu[ée]|bloque|marche pas|ne fonctionne pas|erreur|impossible|refus[ée]|rejet[ée]|en attente|pending|probl[èe]me|souci|coinc[ée]|j[' ]?arrive pas|je n[' ]?arrive pas|comment d[ée]bloquer|aide[- ]?moi)\b/i;

const STOP_WORDS = new Set([
  'les', 'des', 'une', 'est', 'sont', 'dans', 'pour', 'avec', 'sur', 'par', 'que',
  'qui', 'quoi', 'quel', 'quelle', 'quels', 'quelles', 'mon', 'ton', 'son', 'mes',
  'tes', 'ses', 'notre', 'votre', 'leur', 'leurs', 'aux', 'moi', 'toi', 'vous',
  'nous', 'elle', 'ils', 'elles', 'mais', 'donc', 'alors', 'comment', 'pourquoi',
  'quand', 'puis', 'peut', 'etre', 'avoir', 'faire', 'chez', 'tout', 'tous', 'tres',
  'plus', 'moins', 'bien', 'bon', 'bonne', 'cest', 'cela', 'ceci', 'une', 'whatsads',
]);

function normalizeText(text: string): string {
  return String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function tokenizeText(text: string, dropStopWords = false): string[] {
  const words = normalizeText(text)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 2 || w === 'yt');

  if (!dropStopWords) return words;
  const filtered = words.filter((w) => !STOP_WORDS.has(w));
  return filtered.length > 0 ? filtered : words;
}

function formatFr(value: number): string {
  return Number(value || 0)
    .toLocaleString('fr-FR')
    .replace(/[\u202f\u00a0]/g, ' ');
}

function renderTemplatePlaceholders(
  rawText: string,
  ctx: {
    siteName: string;
    supportEmail: string;
    supportPhone: string;
    supportAddress: string;
    minXofCpv: number;
    minXofCpm: number;
    pioneerMinPayout: number;
    standardMinPayout: number;
  }
): string {
  return String(rawText || '')
    .replace(/\{\{site_name\}\}/gi, ctx.siteName)
    .replace(/\{\{support_email\}\}/gi, ctx.supportEmail)
    .replace(/\{\{support_phone\}\}/gi, ctx.supportPhone)
    .replace(/\{\{support_address\}\}/gi, ctx.supportAddress)
    .replace(/\{\{min_cpv\}\}/gi, `${ctx.minXofCpv} FCFA`)
    .replace(/\{\{min_cpm\}\}/gi, `${formatFr(ctx.minXofCpm)} FCFA`)
    .replace(/\{\{min_publisher_net\}\}/gi, '1 FCFA')
    .replace(/\{\{pioneer_min\}\}/gi, `${ctx.pioneerMinPayout} FCFA`)
    .replace(/\{\{standard_min\}\}/gi, `${formatFr(ctx.standardMinPayout)} FCFA`)
    .replace(/\{\{currency\}\}/gi, 'FCFA');
}

export function searchLocalKnowledge(query: string, limit = 5): Array<KnowledgeItem & { score: number }> {
  const db = getDb();
  const queryTokens = tokenizeText(query, true);
  if (queryTokens.length === 0) return [];

  const rows = db
    .prepare(
      'SELECT id, category, question, answer, tags, doc_type, source_filename, file_url, extracted_tokens FROM faq_items WHERE active = 1'
    )
    .all() as Array<{
      id: string;
      category: string;
      question: string;
      answer: string;
      tags: string;
      doc_type: string | null;
      source_filename: string | null;
      file_url: string | null;
      extracted_tokens: string | null;
    }>;

  const scored: Array<KnowledgeItem & { score: number }> = [];

  for (const row of rows) {
    const questionTokens = tokenizeText(row.question, true);
    const answerTokens = tokenizeText(row.answer, true);
    const tagTokens = tokenizeText(row.tags || '', true);
    const extraTokens = tokenizeText(row.extracted_tokens || '', true);

    let score = 0;
    let matchedDistinctTokens = 0;

    for (const token of queryTokens) {
      let tokenHit = false;
      if (questionTokens.some((qt) => qt === token || qt.startsWith(token))) {
        score += 4;
        tokenHit = true;
      }
      if (tagTokens.some((tt) => tt === token || tt.startsWith(token))) {
        score += 3;
        tokenHit = true;
      }
      if (extraTokens.some((et) => et === token || et.startsWith(token))) {
        score += 2;
        tokenHit = true;
      }
      if (answerTokens.some((at) => at === token)) {
        score += 1;
        tokenHit = true;
      }
      if (tokenHit) matchedDistinctTokens += 1;
    }

    // Give admin-uploaded advisor_knowledge priority when multiple meaningful tokens match
    if (row.category === 'advisor_knowledge' && matchedDistinctTokens >= Math.min(2, queryTokens.length)) {
      score += 4;
    }

    if (score > 0) {
      scored.push({
        id: row.id,
        category: row.category,
        question: row.question,
        answer: row.answer,
        tags: row.tags,
        docType: row.doc_type || 'text',
        sourceFilename: row.source_filename || undefined,
        fileUrl: row.file_url || undefined,
        score,
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

/**
 * Inspects live platform reference tables (pricing, payment methods, YouTube rules, site settings)
 * AND strictly ONLY the current user's own account state to detect blockers.
 */
function inspectPlatformAndOwnContext(userId?: string, role?: string): {
  siteName: string;
  supportEmail: string;
  supportPhone: string;
  supportAddress: string;
  minXofCpv: number;
  minXofCpm: number;
  ytMinWatchSeconds: number;
  ytRetentionDays: number;
  paymentNames: string[];
  pioneerMinPayout: number;
  standardMinPayout: number;
  userBlockers: string[];
  userTips: string[];
  ownSummary: string;
} {
  const db = getDb();

  let siteName = 'WhatsAds';
  let supportEmail = 'assistance@whatsads.com';
  let supportPhone = '+2290140355823';
  let supportAddress = 'Cotonou (BÉNIN)';
  let ytMinWatchSeconds = 30;
  let ytRetentionDays = 30;

  try {
    const settings = db
      .prepare(
        "SELECT key, value FROM system_settings WHERE key IN ('site_name', 'contact_email', 'contact_phone_primary', 'contact_address', 'youtube_protection_rules')"
      )
      .all() as Array<{ key: string; value: string }>;
    for (const s of settings) {
      if (s.key === 'site_name' && s.value) siteName = s.value;
      if (s.key === 'contact_email' && s.value) supportEmail = s.value;
      if (s.key === 'contact_phone_primary' && s.value) supportPhone = s.value;
      if (s.key === 'contact_address' && s.value) supportAddress = s.value;
      if (s.key === 'youtube_protection_rules' && s.value) {
        try {
          const parsed = JSON.parse(s.value) as { minWatchSeconds?: number; retentionDays?: number };
          if (parsed.minWatchSeconds) ytMinWatchSeconds = Number(parsed.minWatchSeconds);
          if (parsed.retentionDays) ytRetentionDays = Number(parsed.retentionDays);
        } catch {}
      }
    }
  } catch {}

  let minXofCpv = 2.5;
  let minXofCpm = 2500;
  try {
    const cpvRow = db
      .prepare("SELECT MIN(min_rate_minor) as m FROM pricing_rules WHERE LOWER(billing_model)='cpv' AND UPPER(currency)='XOF' AND active=1")
      .get() as { m?: number } | undefined;
    if (cpvRow?.m && cpvRow.m > 0) minXofCpv = Number(cpvRow.m);

    const cpmRow = db
      .prepare("SELECT MIN(min_rate_minor) as m FROM pricing_rules WHERE LOWER(billing_model)='cpm' AND UPPER(currency)='XOF' AND active=1")
      .get() as { m?: number } | undefined;
    if (cpmRow?.m && cpmRow.m > 0) minXofCpm = Number(cpmRow.m);
  } catch {}

  let paymentNames = ['MTN Mobile Money', 'Moov Money', 'Orange Money', 'Wave', 'Virement bancaire', 'Visa / Mastercard'];
  try {
    const pmRows = db
      .prepare('SELECT label FROM advertiser_payment_methods WHERE active = 1 ORDER BY sort_order ASC LIMIT 8')
      .all() as Array<{ label: string }>;
    if (pmRows.length > 0) paymentNames = pmRows.map((p) => p.label);
  } catch {}

  const userBlockers: string[] = [];
  const userTips: string[] = [];
  let ownSummary = '';

  if (userId && !userId.startsWith('visitor_')) {
    try {
      const u = db
        .prepare('SELECT id, role, email_verified, phone_verified, kyc_status, payout_pin_hash, country_code FROM users WHERE id = ?')
        .get(userId) as
        | {
            id: string;
            role: string;
            email_verified: number;
            phone_verified: number;
            kyc_status: string;
            payout_pin_hash: string | null;
            country_code: string;
          }
        | undefined;

      if (u) {
        if (u.email_verified === 0 && u.phone_verified === 0) {
          userBlockers.push("Votre compte n'est pas encore vérifié par code OTP (e-mail ou SMS) : entrez votre code de confirmation à 6 chiffres pour débloquer toutes les fonctions.");
        }
        if (u.phone_verified === 0 && (u.role === 'publisher' || role === 'publisher')) {
          userBlockers.push("Votre numéro mobile n'est pas encore certifié pour sécuriser vos retraits Mobile Money.");
        }
        if (!u.payout_pin_hash) {
          userTips.push("Activez votre Code PIN financier (4-6 chiffres, 0 SMS requis) dans l'onglet Sécurité pour approuver vos paiements encore plus vite.");
        }

        const wallet = db
          .prepare('SELECT available_minor, held_minor, currency FROM wallets WHERE user_id = ? LIMIT 1')
          .get(userId) as { available_minor: number; held_minor: number; currency: string } | undefined;

        if (u.role === 'advertiser' || u.role === 'agency') {
          const campCountRow = db
            .prepare('SELECT COUNT(*) as c FROM campaigns WHERE advertiser_user_id = ?')
            .get(userId) as { c: number } | undefined;
          const campCount = Number(campCountRow?.c || 0);
          const avail = Number(wallet?.available_minor || 0);
          if (avail < minXofCpm) {
            userBlockers.push(
              `Votre solde disponible (${formatFr(avail)} ${wallet?.currency || 'XOF'}) est inférieur au plancher de lancement d'une campagne CPV/CPM (1 000 vues = ${formatFr(minXofCpm)} FCFA).`
            );
          }
          if (campCount === 0) {
            userTips.push("Vous n'avez pas encore créé de campagne : utilisez l'onglet « Créer une campagne » pour démarrer dès 1 000 vues certifiées.");
          }
          ownSummary = `Solde disponible : ${formatFr(avail)} ${wallet?.currency || 'XOF'} • Campagnes lancées : ${campCount}`;
        } else if (u.role === 'publisher') {
          const pub = db
            .prepare('SELECT id, verified_status, avg_views_per_status FROM publisher_profiles WHERE user_id = ?')
            .get(userId) as { id: string; verified_status: string; avg_views_per_status: number } | undefined;
          const chanCountRow = pub
            ? (db.prepare('SELECT COUNT(*) as c FROM publisher_channels WHERE publisher_id = ?').get(pub.id) as { c: number } | undefined)
            : { c: 0 };
          const chanCount = Number(chanCountRow?.c || 0);
          if (chanCount === 0) {
            userBlockers.push("Aucun canal ou réseau social n'est encore connecté sur votre profil créateur. Ajoutez votre WhatsApp, TikTok, Instagram, Facebook ou YouTube pour recevoir des missions.");
          }
          if (pub && pub.verified_status !== 'verified') {
            userTips.push("Complétez le calibrage de votre audience pour obtenir le badge Créateur Certifié et accéder aux campagnes premium mieux rémunérées.");
          }
          ownSummary = `Solde retirable : ${formatFr(Number(wallet?.available_minor || 0))} ${wallet?.currency || 'XOF'} • Canaux connectés : ${chanCount}`;
        }
      }
    } catch {}
  }

  return {
    siteName,
    supportEmail,
    supportPhone,
    supportAddress,
    minXofCpv,
    minXofCpm,
    ytMinWatchSeconds,
    ytRetentionDays,
    paymentNames,
    pioneerMinPayout: 500,
    standardMinPayout: 2500,
    userBlockers,
    userTips,
    ownSummary,
  };
}

/**
 * Extracts active channel or topic context from recent conversation turns so follow-ups
 * like "et le prix ?" or "et pour les éditeurs ?" stay grounded in the active topic.
 */
function inferConversationContext(history: AdvisorMessage[], normalizedCurrentMsg: string): {
  channel: 'tiktok' | 'youtube' | 'whatsapp_status' | 'whatsapp_channel' | 'facebook' | 'instagram' | 'telegram' | 'web_partner' | null;
  isShortFollowUp: boolean;
} {
  const isShortFollowUp =
    normalizedCurrentMsg.length <= 55 &&
    (/\b(et |ca |cela|pour ca|la dessus|le prix|quel prix|combien|et les editeurs|et pour moi|et comment|plus de details|explique|pareil|meme chose|pourquoi|et l agence|et l admin)\b/i.test(
      normalizedCurrentMsg
    ) ||
      !/(tiktok|youtube|whatsapp|facebook|instagram|telegram|web|agence|parrain)/i.test(normalizedCurrentMsg));

  if (!isShortFollowUp) {
    return { channel: null, isShortFollowUp: false };
  }

  const recentText = normalizeText(
    history
      .slice(-4)
      .map((m) => m.content)
      .join(' ')
  );

  if (
    recentText.includes('tiktok') ||
    recentText.includes('brief createur') ||
    recentText.includes('1er commentaire') ||
    recentText.includes('sticker png')
  ) {
    return { channel: 'tiktok', isShortFollowUp: true };
  }
  if (recentText.includes('youtube') || recentText.includes('power-boost')) {
    return { channel: 'youtube', isShortFollowUp: true };
  }
  if (recentText.includes('chaine whatsapp')) return { channel: 'whatsapp_channel', isShortFollowUp: true };
  if (recentText.includes('statut whatsapp') || recentText.includes('whatsapp')) {
    return { channel: 'whatsapp_status', isShortFollowUp: true };
  }
  if (recentText.includes('telegram')) return { channel: 'telegram', isShortFollowUp: true };
  if (recentText.includes('instagram')) return { channel: 'instagram', isShortFollowUp: true };
  if (recentText.includes('facebook')) return { channel: 'facebook', isShortFollowUp: true };
  if (recentText.includes('web partenaire') || recentText.includes('sites')) {
    return { channel: 'web_partner', isShortFollowUp: true };
  }
  return { channel: null, isShortFollowUp };
}

function hasAny(text: string, terms: string[]): boolean {
  return terms.some((term) => text.includes(term));
}

function countMatches(text: string, terms: string[]): number {
  let hits = 0;
  for (const term of terms) {
    if (text.includes(term)) hits += 1;
  }
  return hits;
}

export function evaluateAdvisorMessage(input: {
  userMessage: string;
  conversationHistory: AdvisorMessage[];
  userRole: string;
  userName?: string;
  userId?: string;
}): AdvisorEvaluationResult {
  const rawMsg = input.userMessage.trim();
  const normalizedMsg = normalizeText(rawMsg);
  const role = (input.userRole || 'visitor').toLowerCase();
  const isAdvertiser = role === 'advertiser' || role === 'client';
  const isPublisher = role === 'publisher' || role === 'creator' || role === 'influencer';
  const isAgency = role === 'agency';
  const isAdmin =
    role.includes('admin') ||
    ['support', 'moderator', 'superviseur', 'financier', 'analyst', 'compliance_officer'].includes(role);

  const ctx = inspectPlatformAndOwnContext(input.userId, role);

  // 1. Explicit Human Handoff Request
  if (HUMAN_REQUEST_REGEX.test(rawMsg)) {
    return {
      reply:
        "J’ai immédiatement transmis votre demande avec une alerte sonore et visuelle prioritaire à un responsable de notre équipe WhatsAds, accompagnée de l’historique de notre échange.\n\nUn conseiller humain va prendre le relais ici même dans quelques instants. En attendant, vous pouvez déjà préciser l'objet exact de votre demande.",
      escalatedToHuman: true,
      confidenceScore: 1.0,
      matchedTopic: 'human_escalation',
      suggestedQuickActions: [
        { label: 'Préciser ma demande', action: 'detail_problem' },
        { label: 'Consulter le guide', action: 'open_guide' },
      ],
    };
  }

  // 2. Strict Cross-User Privacy Guard (NEVER disclose another user's private info)
  if (CROSS_USER_PRIVACY_REGEX.test(rawMsg)) {
    return {
      reply:
        "Pour des raisons strictes de confidentialité et de protection des données personnelles, je ne suis autorisé à consulter ni communiquer les soldes, coordonnées, campagnes ou statistiques d’un autre utilisateur.\n\nJe peux uniquement vous renseigner sur votre propre espace ou sur les règles générales de WhatsAds. Que souhaitez-vous vérifier sur votre compte ?",
      escalatedToHuman: false,
      confidenceScore: 0.98,
      matchedTopic: 'privacy_shield',
      suggestedQuickActions: [
        { label: 'Vérifier ma situation', action: 'check_blocker' },
        { label: 'Voir mes statistiques', action: 'view_stats' },
      ],
    };
  }

  // 3. Anti-Fraud & Security Secrecy Guard (NEVER reveal fraud/bot/fake-click algorithms or bypasses to non-admins)
  if (!isAdmin && SECRET_OR_FRAUD_PROMPT_REGEX.test(rawMsg)) {
    return {
      reply:
        "Chez WhatsAds, la fiabilité financière et la protection de nos annonceurs et créateurs sont non négociables. Nos moteurs anti-fraude, filtres anti-bots, lutte anti-VPN/proxy et protocoles d'audit fonctionnent sous confidentialité technologique absolue.\n\nNous ne communiquons ni les mécanismes internes de détection ni aucune astuce de contournement. En revanche, je peux vous expliquer avec plaisir les bonnes pratiques officielles pour réussir vos campagnes ou la facturation dans votre devise locale.",
      escalatedToHuman: false,
      confidenceScore: 0.97,
      matchedTopic: 'security_shield',
      suggestedQuickActions: [
        { label: 'Bonnes pratiques officielles', action: 'proof_rules' },
        { label: 'Consulter les CGU', action: 'view_legal' },
      ],
    };
  }

  // 4. Unwavering Courtesy Filter (NEVER insult back, calm and solution-oriented)
  if (INSULT_REGEX.test(rawMsg)) {
    return {
      reply:
        "Je comprends parfaitement votre frustration et je vous présente nos excuses si quelque chose ne s'est pas déroulé comme vous l'espériez. Mon engagement est de vous écouter avec respect et de résoudre votre souci concrètement.\n\nPouvez-vous m'indiquer calmement le point précis qui vous pose problème (paiement, validation de campagne, retrait Mobile Money ou connexion) afin que je vous guide tout de suite ?",
      escalatedToHuman: false,
      confidenceScore: 0.92,
      matchedTopic: 'anger_defusion',
      suggestedQuickActions: [
        { label: 'Diagnostiquer mon blocage', action: 'check_blocker' },
        { label: 'Parler à un responsable', action: 'call_human' },
      ],
    };
  }

  // 5. Greeting or Closing Courtesy
  if (GREETING_REGEX.test(rawMsg)) {
    const blockerNote =
      ctx.userBlockers.length > 0
        ? `\n\n💡 **Point d'attention détecté sur votre compte :**\n• ${ctx.userBlockers[0]}`
        : '';
    return {
      reply:
        `Bonjour ${input.userName || 'partenaire'} ! Je suis votre conseiller officiel WhatsAds.\n` +
        (isAgency
          ? "Je vous accompagne pour gérer vos marques clientes, consolider vos campagnes multi-réseaux et optimiser vos marges agence."
          : isAdvertiser
          ? "Je suis votre allié stratégie, budget et conformité pour lancer des campagnes ultra-rentables (dès 1 000 vues en CPV/CPM)."
          : isPublisher
          ? "Je vous guide pour connecter vos canaux, multiplier vos gains et retirer votre argent rapidement sur Mobile Money."
          : isAdmin
          ? "Mode supervision interne prêt. Je peux résumer les règles tarifaires, la conformité ou tester la base de connaissances."
          : "Je peux vous présenter le fonctionnement de WhatsAds, nos tarifs dès 1 000 vues et la manière dont vous pouvez gagner en tant qu'annonceur, éditeur ou agence.") +
        blockerNote +
        "\n\nComment puis-je vous aider aujourd'hui ?",
      escalatedToHuman: false,
      confidenceScore: 0.9,
      matchedTopic: 'greeting',
      suggestedQuickActions: isPublisher
        ? [
            { label: 'Comment gagner plus ?', action: 'publisher_tips' },
            { label: 'Seuil de retrait MoMo', action: 'view_payout' },
            { label: 'Diagnostiquer mon compte', action: 'check_blocker' },
          ]
        : [
            { label: 'Tarifs & Minimum 1 000 vues', action: 'view_pricing' },
            { label: 'Conseil stratégie marketing', action: 'marketing_advice' },
            { label: 'Diagnostiquer mon compte', action: 'check_blocker' },
          ],
    };
  }

  if (SATISFIED_REGEX.test(rawMsg)) {
    return {
      reply:
        "Avec grand plaisir ! C'est notre mission sur WhatsAds de vous voir réussir en toute sérénité. Je reste disponible 24h/24 dans ce chat si vous avez la moindre nouvelle question ou besoin d'un conseil stratégique.",
      escalatedToHuman: false,
      confidenceScore: 0.92,
      matchedTopic: 'closing_satisfied',
    };
  }

  // 6. Priority Admin Knowledge Check (custom admin rules/docs always override generic intent when strongly matched)
  const knowledgeHits = searchLocalKnowledge(rawMsg, 3);
  const topKnowledge = knowledgeHits[0];
  if (topKnowledge && topKnowledge.category === 'advisor_knowledge' && topKnowledge.score >= 7) {
    const audioNoteLine =
      topKnowledge.docType === 'audio_note' && topKnowledge.fileUrl
        ? `\n\n🔊 *Document audio officiel associé disponible dans l'espace d'administration.*`
        : '';
    return {
      reply:
        `Voici l'information officielle issue de notre base de connaissances (**${topKnowledge.question}**) :\n\n` +
        `${renderTemplatePlaceholders(topKnowledge.answer, ctx)}${audioNoteLine}\n\nSouhaitez-vous une précision complémentaire ou passer à l'action ?`,
      escalatedToHuman: false,
      confidenceScore: Math.min(0.97, 0.72 + topKnowledge.score * 0.025),
      matchedTopic: `knowledge:${topKnowledge.category}`,
      suggestedQuickActions: [
        { label: 'C’est clair, merci !', action: 'satisfied' },
        { label: 'Parler à un conseiller humain', action: 'call_human' },
      ],
    };
  }

  // 7. Follow-up conversational context + Blocker diagnosis
  const followUp = inferConversationContext(input.conversationHistory, normalizedMsg);

  if (
    BLOCKER_REGEX.test(rawMsg) &&
    !hasAny(normalizedMsg, ['1000', '1 000', 'retrait', 'retirer', 'tiktok', 'youtube', 'vpn', 'proxy', 'devise', 'pays x', 'pays y'])
  ) {
    if (ctx.userBlockers.length > 0) {
      return {
        reply:
          "J'ai analysé l'état actuel de votre espace personnel pour vous débloquer immédiatement :\n\n" +
          ctx.userBlockers.map((b, i) => `${i + 1}. ${b}`).join('\n') +
          (ctx.userTips.length > 0 ? `\n\n📌 **Recommandation supplémentaire :** ${ctx.userTips[0]}` : '') +
          "\n\nSouhaitez-vous que je vous détaille la marche à suivre exacte, ou préférez-vous qu'un responsable prenne la main ?",
        escalatedToHuman: false,
        confidenceScore: 0.94,
        matchedTopic: 'blocker_diagnosis',
        suggestedQuickActions: [
          { label: 'Revoir le guide étape par étape', action: 'open_guide' },
          { label: 'Parler à un conseiller humain', action: 'call_human' },
        ],
      };
    }

    return {
      reply:
        `Voici les solutions aux blocages les plus fréquents pour votre profil (${
          isPublisher ? 'Éditeur' : isAgency ? 'Agence' : isAdvertiser ? 'Annonceur' : 'Visiteur'
        }) :\n\n` +
        (isPublisher
          ? "• **Pas de campagnes visibles ?** Tant qu'aucun canal n'est ajouté, vous ne recevez aucune annonce. De même, sans canal TikTok ajouté, vous ne recevez aucune annonce TikTok. Consultez le bloc d'opportunités par canal sur votre accueil pour voir les annonces disponibles à débloquer.\n• **Capture refusée ?** Veillez à laisser le statut en ligne 20h-24h, à montrer le compteur de vues bien net et sans aucune retouche.\n• **Retrait bloqué ?** Assurez-vous d'avoir certifié votre numéro mobile et défini votre Code PIN financier (onglet Sécurité)."
          : "• **Impossible de lancer la campagne ?** Le volume minimal officiel en CPV/CPM est de 1 000 vues (soit dès 2 500 FCFA en zone CFA). Vérifiez que votre portefeuille couvre le budget saisi.\n• **Compte non validé ?** Saisissez le code OTP reçu par e-mail ou SMS (valable 5 minutes).\n• **Visuel rejeté ?** Évitez les contenus trompeurs, violents ou illicites et utilisez un format clair.") +
        "\n\nSi votre blocage persiste, dites-moi « Parler à un humain » et j'alerterai aussitôt un responsable.",
      escalatedToHuman: false,
      confidenceScore: 0.88,
      matchedTopic: 'general_troubleshooting',
      suggestedQuickActions: [
        { label: 'Parler à un conseiller humain', action: 'call_human' },
        { label: 'Revoir le guide', action: 'open_guide' },
      ],
    };
  }

  // 8. Scored Intent Matrix (picks the exact, highest-scoring topic instead of first broad match)
  const isAskingPricing =
    hasAny(normalizedMsg, [
      '1000',
      '1 000',
      'cpm',
      'cpv',
      'cpc',
      'cpl',
      'cpa',
      'cpd',
      'tarif',
      'prix',
      'cout',
      'budget',
      'roi',
      'rentab',
      'fcfa',
      'euro',
      'dollar',
    ]) || /\bcombien\s+(co[uû]te|pour|paye|payer|gagne|faut|budget|vaut)\b/i.test(normalizedMsg);

  const isAskingHowItWorks = hasAny(normalizedMsg, [
    'fonctionne',
    'fonctionnement',
    'comment ca marche',
    'ca marche comment',
    'explique',
    'c est quoi',
    'deroule',
    'principe',
  ]);

  const hasTikTokKeywords =
    normalizedMsg.includes('tiktok') ||
    normalizedMsg.includes('tik tok') ||
    hasAny(normalizedMsg, [
      'brief createur',
      'ugc',
      'storyboard',
      '1er commentaire',
      'premier commentaire',
      'epingle',
      'brouillon 24h',
      'pre-validation',
      'prevalidation',
      'pont whatsapp',
      'sticker png',
      'sticker qr',
      'capcut',
      'code commentaire',
      '+1 client',
    ]);

  const hasYouTubeKeywords =
    normalizedMsg.includes('youtube') || /\byt\b/.test(normalizedMsg) || normalizedMsg.includes('power boost');

  const isAskingTikTokVsYouTube =
    (hasTikTokKeywords && hasYouTubeKeywords) ||
    (hasYouTubeKeywords &&
      hasAny(normalizedMsg, ['pareil', 'meme chose', 'difference', 'pas besoin', 'compar', 'pourquoi pas']));

  const effectiveChannel = hasTikTokKeywords
    ? 'tiktok'
    : hasYouTubeKeywords
    ? 'youtube'
    : normalizedMsg.includes('chaine whatsapp') || normalizedMsg.includes('chaines whatsapp')
    ? 'whatsapp_channel'
    : normalizedMsg.includes('whatsapp') || normalizedMsg.includes('statut whatsapp')
    ? 'whatsapp_status'
    : normalizedMsg.includes('facebook')
    ? 'facebook'
    : normalizedMsg.includes('instagram') || normalizedMsg.includes('reels')
    ? 'instagram'
    : normalizedMsg.includes('telegram')
    ? 'telegram'
    : hasAny(normalizedMsg, ['web partenaire', 'sites partenaires', 'site web', 'application partenaire'])
    ? 'web_partner'
    : followUp.channel;

  const isAskingStrategyComparison =
    !effectiveChannel &&
    hasAny(normalizedMsg, [
      'quel reseau',
      'quel canal',
      'meilleur canal',
      'meilleur reseau',
      'choisir',
      'comparer',
      'strateg',
      'vendre plus',
      'conseil marketing',
      'recommandation',
    ]);

  const isAskingAntiMonopoly =
    hasAny(normalizedMsg, [
      'anti-monopole',
      'antimonopole',
      'monopole',
      'monopol',
      'objectif collectif',
      'cloture automatique',
      'cloture auto',
      'cloturer automatiquement',
      'ferme automatiquement',
      'vague 2',
      'solidarite',
      'partage equitable',
      'tout consommer',
      'tous consommer',
      'consomme a lui seul',
      'un seul editeur',
      'gros editeur',
      'surplus',
      'quota individuel',
      '65%',
      '60%',
      '65 %',
      '60 %',
      'creneau rate',
      'rate un creneau',
      'oublie capture',
      'oublie d envoyer',
      'pourquoi 12h',
      'fenetre solidaire',
      'fenetre adaptative',
      'budget fini avant',
      'budget finis avant',
    ]) ||
    /\b(un\s+seul|gros)\s+(editeur|createur)\b/i.test(normalizedMsg) ||
    (/\b(7\s*jours|1\s*semaine|10\s*000|10000)\b/i.test(normalizedMsg) &&
      hasAny(normalizedMsg, ['budget', 'cloture', 'ferm', 'fini', 'duree', 'cpd', 'forfait'])) ||
    (/\b(5000|5\s*000)\b/.test(normalizedMsg) &&
      hasAny(normalizedMsg, ['editeur', 'plusieurs', 'cloture', 'ferm', 'partage', 'limite', 'bloque', 'atteint']));

  const candidates: Array<{ topic: string; score: number; build: () => AdvisorEvaluationResult }> = [];

  // Intent A1: Politique Anti-Monopole, Objectif Collectif, Fenêtre Adaptative, Durée 7j & Créneau Raté (8 canaux)
  if (isAskingAntiMonopoly) {
    const score =
      26 +
      countMatches(normalizedMsg, [
        'monopole',
        'anti-monopole',
        'objectif collectif',
        'cloture',
        'vague 2',
        'solidarite',
        '5000',
        'editeur',
        'surplus',
        '8 canaux',
        'creneau',
        'capture',
        '7 jours',
        '12h',
      ]) *
        2;

    candidates.push({
      topic: 'anti_monopoly_collective_goal',
      score,
      build: () => {
        const roleAdvice = isPublisher
          ? "**Ce que cela change pour vous (Éditeur) :**\n" +
            "• Vous n'êtes jamais bloqué sur un petit quota rigide, mais si au moins 2 éditeurs participent, le plus rapide respecte temporairement 65 % (à 2) ou 60 % (à 3+) pendant la fenêtre adaptative (6h–24h selon modèle et durée) pour laisser la place aux confrères.\n" +
            "• **Créneau raté ou capture oubliée :** **0 capture validée = 0 FCFA**. Si vous ratez un pointage sur Statut WhatsApp mais envoyez une capture nette au créneau suivant *avant la clôture collective*, vos vues cumulées restent rattrapées par différentiel net dans la limite du solde restant."
          : isAgency
          ? "**Ce que cela garantit pour votre Agence & vos Clients :**\n" +
            "• Vos campagnes profitent d'une vraie diversité de créateurs sur les 8 canaux au lieu d'être aspirées par un seul compte (et en Forfait/CPD l'allocation est déjà individuelle donc 0h d'attente).\n" +
            "• En cas de refus, un créateur de remplacement est sollicité automatiquement (**Vague 2**) et la clôture à 100 % empêche tout dépassement de budget client (même si une campagne de 7 jours atteint 100 % au Jour 3)."
          : isAdmin
          ? "**Référentiel Opérationnel (8 canaux) :**\n" +
            "• Moteur centralisé (`collectiveGoal.service.ts`) branché sur `evidenceEngine`, `tiktok.proof`, `tracking.service` et `renewal.service` (`anti_monopoly_grace_hours` = 12h réf. avec matrice adaptative : 0h Forfait/CPD, 6h–12h CPC/CPL/CPA/Hybride, 12h–18h CPV/CPM API/Web, 18h–24h Statut WhatsApp).\n" +
            "• Rappel d'inactivité mi-fenêtre (`renewal.service.ts`), remplacement Vague 2 sur refus, et clôture atomique à 100 % avec notifications temps réel."
          : "**Ce que cela garantit pour votre campagne (Annonceur) :**\n" +
            "• Votre budget finance plusieurs éditeurs complémentaires au lieu d'être consommé par un seul gros compte, puis le plafond temporaire se lève automatiquement à l'expiration de la fenêtre adaptative pour ne jamais bloquer la livraison.\n" +
            "• **Durée (ex. 7 jours) vs Budget (ex. 10 000 F) :** En CPV/CPM/CPC/CPL/CPA/Hybride, 7 jours est une **date limite max** (clôture anticipée dès 100 % atteints, zéro dépassement, reliquat protégé). Pour une présence répartie sur chacun des 7 jours, utilisez **CPD** ou **Forfait**.";

        return {
          reply:
            "**Politique Anti-Monopole Adaptative, Durée & Clôture Automatique (Active sur les 8 canaux) :**\n\n" +
            "1. **Objectif collectif sans quota figé** : Les vues ou le budget (ex. **5 000 vues**) sont partagés collectivement entre les éditeurs éligibles. Si un participant génère peu, les autres complètent sans bloquer l'annonceur.\n" +
            "2. **Solidarité adaptative (65 % / 60 % selon modèle & durée)** : Dès **2 éditeurs ou plus**, un éditeur très rapide plafonne temporairement à **65 %** (à 2) ou **60 %** (à 3+) pendant : **6h–12h** (CPC/CPL/CPA/Hybride), **12h–18h** (CPV/CPM API/Web), **18h–24h** (Statut WhatsApp T+6h/T+18h/T+24h) et **0h** en Forfait/CPD (allocation déjà dédiée). Passé ce délai ou dès la participation des autres, le verrou se lève automatiquement.\n" +
            "3. **Créneau raté & Remplacement Vague 2** : Sur refus, un remplaçant est invité (**Vague 2**). Sur Statut WhatsApp, **0 capture = 0 FCFA** : un créneau raté peut être rattrapé par différentiel au créneau suivant tant que l'annonce n'est pas encore clôturée à 100 %.\n" +
            "4. **Clôture automatique à 100 % sur les 8 canaux** : Sur Statut WhatsApp, Chaîne WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram ou Web, dès que le cumul validé atteint **100 %** (même avant la fin des 7 jours), la campagne se clôture automatiquement : zéro surplus, zéro dépassement.\n\n" +
            roleAdvice,
          escalatedToHuman: false,
          confidenceScore: 0.98,
          matchedTopic: 'anti_monopoly_collective_goal',
          suggestedQuickActions: isPublisher
            ? [
                { label: 'Règles de capture & validation', action: 'proof_rules' },
                { label: 'Comment retirer mes gains ?', action: 'view_payout' },
              ]
            : [
                { label: 'Tarifs & Minimum 1 000 vues', action: 'view_pricing' },
                { label: 'Lancer une campagne', action: 'open_builder' },
              ],
        };
      },
    });
  }

  // Intent A2: Cross-Border Currency (Pays X vs Pays Y) & Anti-VPN Policy (Strict Admin-only technical disclosure)
  const isAskingCrossBorderOrVpn =
    hasAny(normalizedMsg, [
      'vpn',
      'proxy',
      'proxies',
      'pays x',
      'pays y',
      'changer de devise',
      'changer devise',
      'autre pays',
      'pays etranger',
      'multi-pays',
      'multi pays',
      'plusieurs pays',
      'facturation locale',
      'devise de paiement',
      'conversion devise',
      'taux de change',
      'geo-truth',
      'geotruth',
      'geo truth',
      'strictbillinglock',
    ]) ||
    (/\bcibl(?:er|e|age)\b/i.test(normalizedMsg) &&
      hasAny(normalizedMsg, ['pays', 'etranger', 'international']) &&
      hasAny(normalizedMsg, ['devise', 'paiement', 'monnaie', 'fcfa', 'euro', 'dollar', 'usd', 'eur', 'xof', 'xaf']));

  if (isAskingCrossBorderOrVpn) {
    const score =
      26 +
      countMatches(normalizedMsg, [
        'vpn',
        'proxy',
        'pays x',
        'pays y',
        'devise',
        'changer',
        'autre pays',
        'multi-pays',
        'plusieurs pays',
        'taux de change',
        'geo-truth',
        'geotruth',
      ]) *
        3;

    candidates.push({
      topic: 'crossborder_currency_and_vpn',
      score,
      build: () => {
        if (isAdmin) {
          return {
            reply:
              "**Référentiel Admin — Architecture Multi-Devises (Pays X / Pays Y), FX & Bouclier Anti-VPN Geo-Truth :**\n\n" +
              "1. **Découplage Pays X (Facturation) / Pays Y (Ciblage)** : Tout compte connecté reste verrouillé (`strictBillingLock`) sur son `users.country_code` / devise locale (`Pays X`). Cibler un ou plusieurs pays étrangers (`Pays Y`, via `targetCountries`) convertit les planchers des marchés cibles dans la devise de facturation via `currencyPricing.service.ts` sans basculer la devise ni les moyens de paiement locaux.\n" +
              "2. **Taux FX & Grand Livre à 2 jambes** : Les taux pivots (`fx_rates_json`) sont modifiables en direct dans **Administration → Paramètres Globaux**. Lorsqu'un annonceur (`Pays X`) paie un éditeur d'un autre pays, `ledger.service.ts` exécute un clearing FX équilibré à 2 jambes (`DEBIT === CREDIT` par devise).\n" +
              "3. **Bouclier Geo-Truth à 5 signaux (`geoRisk.service.ts`)** :\n" +
              "   • **T1 / Tor & Proxy Headers** (`cf-ipcountry: T1`, `via`, `forwarded`, chaîne `x-forwarded-for`).\n" +
              "   • **ASN / Datacenter** (`x-asn-org`, hébergeurs cloud & VPN commerciaux).\n" +
              "   • **Intelligence IP** (`ipwho.is` sécurité/proxy/hosting).\n" +
              "   • **Triangulation navigateur** (`Intl.DateTimeFormat().resolvedOptions().timeZone` + `navigator.language`).\n" +
              "   • **Rétrogradation & Blocage** : Si un VPN/proxy est détecté sur un visiteur non connecté, l'IP est rétrogradée (`weight = 0`) au profit de la triangulation navigateur ; sur le tracking (`tracking.service.ts`), les événements VPN/proxy sont rejetés de façon synchrone (`VPN_OR_PROXY_TRACKING_BLOCKED`) sans gain ni débit.",
            escalatedToHuman: false,
            confidenceScore: 0.99,
            matchedTopic: 'crossborder_currency_and_vpn',
            suggestedQuickActions: [
              { label: 'Ouvrir Paramètres FX Admin', action: 'open_admin_settings' },
              { label: 'Voir le Guide Admin', action: 'open_guide' },
            ],
          };
        }

        return {
          reply:
            "**Payez chez vous (Pays X), diffusez partout (Pays Y) :**\n\n" +
            "1. **Votre devise de paiement reste toujours locale (Pays X)** : Que vous utilisiez le simulateur ou que vous créiez une campagne, votre devise de facturation et vos moyens de paiement locaux (Mobile Money, carte, virement) restent verrouillés sur votre pays de résidence/facturation, même si vous ciblez un ou plusieurs pays étrangers (**Pays Y**).\n" +
            "2. **Conversion transparente des marchés ciblés** : Les tarifs planchers des pays ciblés sont convertis automatiquement dans votre devise locale au taux de change officiel WhatsAds affiché en toute transparence.\n" +
            "3. **Paiement local des éditeurs** : Chaque créateur ou éditeur qui diffuse votre campagne à l'étranger est crédité automatiquement dans la devise locale de son propre portefeuille.\n" +
            "4. **Lutte active contre les VPN, proxys et trafics non authentiques** : WhatsAds lutte activement contre l'usage de VPN, proxys et tout contournement géographique afin de protéger l'équité de la facturation locale et les budgets publicitaires. Pour des raisons de sécurité, les méthodes internes de détection ne sont pas divulguées ; tout trafic suspect est automatiquement bloqué sans validation ni gain.",
          escalatedToHuman: false,
          confidenceScore: 0.97,
          matchedTopic: 'crossborder_currency_and_vpn',
          suggestedQuickActions: [
            { label: 'Consulter les CGU & Politiques', action: 'view_legal' },
            { label: 'Créer une campagne', action: 'open_builder' },
          ],
        };
      },
    });
  }

  // Intent A3: Arrêt de campagne en cours, récupération de budget & séquestre protecteur (1 clic)
  const isAskingCampaignStop =
    (hasAny(normalizedMsg, ['stopper', 'arreter', 'pause', 'annuler', 'interrompre']) &&
      hasAny(normalizedMsg, ['campagne', 'budget', 'recuperer', 'rembours', 'sequestre', 'solde', 'cours'])) ||
    /\b(stopper|arreter|annuler)\s+(une\s+)?campagne\b/i.test(normalizedMsg) ||
    /\b(recuperer|rembourser)\s+(mon\s+)?budget\b/i.test(normalizedMsg);

  if (isAskingCampaignStop) {
    candidates.push({
      topic: 'campaign_stop_and_escrow_recovery',
      score: 24,
      build: () => ({
        reply:
          "**Arrêt de Campagne en Cours & Récupération Sécurisée du Budget (1 Clic) :**\n\n" +
          "Oui, vous pouvez stopper une campagne active à tout moment d'un simple clic depuis votre tableau de bord Annonceur ou Agency Center. WhatsAds applique une protection bilatérale stricte :\n\n" +
          "1. **Déblocage immédiat du budget non engagé** : Toute la portion du séquestre qui n'a pas encore été acceptée par des créateurs est instantanément débloquée et replacée sur votre solde disponible. Aucune nouvelle invitation n'est envoyée.\n" +
          "2. **Protection stricte des missions en cours (statut « Arrêt en cours »)** : Les fonds couvrant les créateurs ayant déjà accepté la mission ou publié votre annonce restent temporairement réservés sous séquestre. Les créateurs ayant travaillé loyalement sont ainsi assurés d'être rémunérés pour leurs diffusions valides, tandis que vous êtes garanti de ne payer que pour des résultats réels et vérifiés (Proof Intelligence P3/P4).\n" +
          "3. **Restitution automatique du reliquat final** : Dès la validation des preuves soumises ou à l'expiration du créneau de soumission, tout reliquat budgétaire non consommé est automatiquement restitué à 100 % sur votre solde disponible et la campagne passe en statut « Arrêtée ». WhatsAds ne prélève aucun frais d'annulation.",
        escalatedToHuman: false,
        confidenceScore: 0.98,
        matchedTopic: 'campaign_stop_and_escrow_recovery',
        suggestedQuickActions: [
          { label: 'Mes campagnes actives', action: 'open_dashboard' },
          { label: 'Consulter les CGU Annonceur', action: 'view_legal' },
          { label: 'Parler à un conseiller humain', action: 'call_human' },
        ],
      }),
    });
  }

  // Intent A0: TikTok vs YouTube Comparison (structural difference)
  if (isAskingTikTokVsYouTube) {
    candidates.push({
      topic: 'channel_tiktok_vs_youtube',
      score: 22,
      build: () => ({
        reply:
          "**Pourquoi YouTube Power-Boost est différent de TikTok (et n'utilise pas le même système) :**\n\n" +
          "1. **TikTok (Relais / Brief Créateur UGC)** : Des créateurs externes publient sur **leurs propres comptes TikTok** (en mode *Vidéo prête* ou *Brief Créateur UGC* avec storyboard 3 scènes et brouillon 24h optionnel). Comme TikTok ne rend pas les liens cliquables en légende, le créateur met le lien `/t/...` en **bio**, ajoute un **Sticker QR PNG** et **épingle manuellement son 1er commentaire** avec son code unique + **Pont WhatsApp**.\n" +
          `2. **YouTube Power-Boost** : L'annonceur promeut directement **sa propre vidéo YouTube existante** pour obtenir des vues qualifiées (≥ **${ctx.ytMinWatchSeconds} secondes** de lecture réelle, min. **1 000 vues** en CPV/CPM) et des actions certifiées (abonnements maintenus **${ctx.ytRetentionDays} jours**, likes, commentaires).\n` +
          "3. **Liens déjà cliquables sur YouTube** : Sur YouTube, les URL en description ou commentaire épinglé sont nativement cliquables, donc aucun brief de tournage créateur ni pont bio/commentaire n'est nécessaire.",
        escalatedToHuman: false,
        confidenceScore: 0.98,
        matchedTopic: 'channel_tiktok_vs_youtube',
        suggestedQuickActions: [
          { label: 'Détail TikTok UGC & 1er commentaire', action: 'ask_tiktok' },
          { label: 'Lancer YouTube Power-Boost', action: 'open_builder' },
        ],
      }),
    });
  }

  // Intent A: Specific Channel — TikTok (Relais, Brief Creator UGC, 24h Draft, Sticker PNG, 1st Comment Pinning, WhatsApp Bridge, Agency & Admin)
  if (effectiveChannel === 'tiktok') {
    const isAskingCommentPin = hasAny(normalizedMsg, [
      'commentaire',
      'epingle',
      'pin',
      '+1 client',
      'dm',
      'traquer',
      'attribuer',
      'code createur',
    ]);
    const isAskingUgcDraft = hasAny(normalizedMsg, [
      'ugc',
      'brief',
      'storyboard',
      'brouillon',
      'retouche',
      'tourne',
      'creer la video',
      'photos',
      '24h',
      'bloque',
      'desactive',
    ]);
    const isAskingStickerWhatsapp = hasAny(normalizedMsg, [
      'sticker',
      'capcut',
      'qr',
      'pont whatsapp',
      'pre-rempli',
      'prerempli',
    ]);
    const isAskingAgencyTikTok =
      isAgency || hasAny(normalizedMsg, ['agence', 'client', 'mandat', 'oauth', 'cloisonn']);
    const isAskingTeamExplain =
      isAdmin || hasAny(normalizedMsg, ['equipe', 'partenaire', 'mecanisme', 'expliquer a']);

    const score =
      (hasTikTokKeywords ? 12 : 6) +
      (isAskingHowItWorks || normalizedMsg.includes('annonce') ? 4 : 0) +
      (isAskingCommentPin || isAskingUgcDraft || isAskingStickerWhatsapp ? 4 : 0) +
      (isAskingPricing ? 2 : 0);

    candidates.push({
      topic: 'channel_tiktok',
      score,
      build: () => {
        const pricingLine = isAskingPricing
          ? `\n• **Tarifs & Minimum TikTok** : En **CPV / CPM**, le minimum strict est de **1 000 vues documentées** (dès **${formatFr(
              ctx.minXofCpm
            )} FCFA** pour 1 000 vues annonceur, et **1 FCFA/vue min** côté créateur). En **CPC** (clic lien bio/QR), **Forfait**, **Hybride**, **CPL** ou **CPA**, l'exposition vidéo sans clic reste gratuite.`
          : '';

        let roleDetail = '';

        if (isAskingTeamExplain && !isPublisher) {
          roleDetail =
            "**Référentiel Admin Équipe & Partenaires — Mécanisme Complet TikTok (9:16) :**\n" +
            "1. **Double Mode dès la création** : **Vidéo prête (Relais)** vs **Brief Créateur (UGC)** (jusqu'à 4 photos produit, format, langue, durée, consignes + storyboard automatique en 3 scènes).\n" +
            "2. **Sas Brouillon 24h (optionnel)** : Si activé, le bouton « Confirmer la diffusion » de l'éditeur reste bloqué jusqu'à validation par l'annonceur/agence (ou auto-approbation après 24h sans réponse).\n" +
            "3. **Bio, Sticker PNG & 1er Commentaire Épinglé** : TikTok bloque les liens cliquables en description et interdit à une app tierce de poster/épingler un commentaire par API. L'éditeur met donc son lien `/t/...` en **bio**, utilise le **Sticker QR PNG transparent** pour CapCut, puis poste et **épingle manuellement** son 1er commentaire avec son code unique (`PREFIX-HASH`).\n" +
            "4. **Tracking en 3 couches** : (a) Display API v2 = vues rapportées par delta P3 ; (b) WhatsAds TikTok Mark + captures Analytics R2 ; (c) WhatsAds Attribution = clics bio/QR `/t/...`, **Pont WhatsApp pré-rempli** et bouton `+1 client` sur DM/commentaire.\n" +
            "5. **Cas Agence & Différence YouTube** : L'agence valide les brouillons 24h pour la brand-safety client avec mandats OAuth strictement cloisonnés par client (sans exposer ses marges). Sur YouTube Power-Boost, aucun UGC/commentaire épinglé n'est requis car la campagne booste la vidéo YouTube existante de l'annonceur (≥ 30s, liens cliquables natifs). Minimum CPV/CPM : **1 000 vues**.";
        } else if (isPublisher) {
          const focusComment = isAskingCommentPin
            ? "📌 **Focus 1er Commentaire (Action manuelle obligatoire) :** L'API TikTok ne permet pas à WhatsAds de commenter ou d'épingler à votre place. Dès votre vidéo 9:16 publiée, copiez le commentaire préparé dans l'onglet **1er Commentaire** de votre kit, publiez-le sous votre vidéo et **épinglez-le tout en haut** (appui long → Épingler). Chaque acheteur qui cite votre code ou passe par votre bio vous est crédité.\n\n"
            : isAskingUgcDraft
            ? "🎬 **Focus Brief UGC & Brouillon 24h :** Dans l'onglet **Storyboard (3 scènes)**, suivez l'accroche (0–3s), le corps et l'appel à l'action avec les photos fournies. Si la **Pré-validation 24h** est active, importez votre montage dans l'onglet **Brouillon 24h** avant de poster sur TikTok (le bouton *Confirmer la diffusion* se débloque dès validation ou automatiquement après 24h sans réponse).\n\n"
            : isAskingStickerWhatsapp
            ? "🖼️ **Focus Bio & Sticker QR PNG :** TikTok ne rend pas les liens cliquables en description. Collez votre lien `/t/...` dans votre **bio TikTok**, téléchargez le **Sticker PNG transparent** pour l'incruster dans CapCut/TikTok, et si l'annonce pointe vers WhatsApp, le **Pont WhatsApp** pré-remplira automatiquement votre code dans le message client.\n\n"
            : "";

          roleDetail =
            focusComment +
            "**Côté Éditeur / Créateur TikTok (Guide pas-à-pas) :**\n" +
            "1. **Guide interactif automatique** : Dès que vous acceptez la mission, un guide interactif (sans modal) s'affiche directement sur la carte avec votre **Prochaine action**.\n" +
            "2. **Vidéo 9:16 (Relais ou Brief UGC)** : Publiez la vidéo fournie ou tournez votre vidéo selon le storyboard 3 scènes (avec sas Brouillon 24h si exigé).\n" +
            "3. **Bio `/t/...`, Sticker QR PNG & 1er Commentaire épinglé** : Placez le lien en **bio**, posez le sticker sur la vidéo, puis postez et épinglez manuellement le 1er commentaire avec votre code unique.\n" +
            "4. **Preuve & Rémunération** : Confirmez la diffusion, associez votre vidéo (OAuth TikTok ou lien public) et déclarez vos vues + capture Analytics (dès **1 000 vues** en CPV/CPM P3 ou par clic/client/forfait).";
        } else if (isAskingAgencyTikTok) {
          roleDetail =
            "**Côté Agence — Piloter TikTok Relais & Brief Créateur (UGC) pour vos Clients :**\n" +
            "1. **Production UGC + Brand-Safety (24h)** : Si votre client n'a pas de vidéo 9:16 prête, activez le **Brief Créateur (UGC)** (photos + consignes → storyboard 3 scènes) avec la **Pré-validation brouillon 24h** pour valider chaque vidéo avant publication.\n" +
            "2. **Lien en bio `/t/...`, 1er commentaire épinglé & Pont WhatsApp** : L'éditeur place le lien en **bio**, pose le Sticker QR PNG et épingle manuellement son 1er commentaire (`PREFIX-HASH`). Vous attribuez `+1 client` dans la fiche campagne dès que le client signale ce code.\n" +
            "3. **Cloisonnement OAuth & Rapports certifiés** : Vos mandats OAuth TikTok restent strictement isolés client par client (sans accès aux stats privées de créateurs tiers) et vos rapports clients montrent séparément vues P3 (min. **1 000 vues** en CPV/CPM) et clics/ventes P4 sans exposer vos marges.";
        } else {
          const spotlight = isAskingCommentPin
            ? "📌 **Pourquoi & Comment fonctionne le 1er Commentaire épinglé :** TikTok interdit par API qu'une app tierce poste ou épingle un commentaire. WhatsAds génère donc un code unique par créateur (ex. `AMIN-4F9A`) : le créateur le poste et l'épingle manuellement en 1er commentaire. Lorsqu'un acheteur vous contacte en DM ou sur WhatsApp avec ce code (ou via le **Pont WhatsApp pré-rempli**), vous cliquez sur **« +1 client »** dans le Studio UGC de votre campagne pour attribuer la conversion.\n\n"
            : isAskingUgcDraft
            ? "🎬 **Comment fonctionne le Brief Créateur (UGC) & Brouillon 24h :** Au lieu de fournir une vidéo montée, vous importez jusqu'à 4 photos produit, choisissez format/durée/langue et rédigez vos consignes. Le créateur reçoit un storyboard en 3 scènes. Avec l'option **Pré-validation 24h**, il dépose d'abord son montage privé dans WhatsAds : vous approuvez ou demandez 1 retouche avant qu'il ne publie sur TikTok (validation auto après 24h sans réponse).\n\n"
            : isAskingStickerWhatsapp
            ? "🖼️ **Lien en bio, Sticker QR PNG & Pont WhatsApp :** Comme TikTok ne rend pas les liens cliquables en description, chaque créateur met votre lien `/t/...` en **bio**, peut incruster le **Sticker PNG transparent** dans CapCut, et si votre destination est WhatsApp, le message du client s'ouvre pré-rempli avec le code du créateur.\n\n"
            : "";

          roleDetail =
            spotlight +
            "**Comment fonctionnent les annonces TikTok (9:16) sur WhatsAds :**\n" +
            "1. **Double Mode (Vidéo prête vs Brief Créateur UGC)** : Fournissez votre vidéo verticale **9:16** prête (*Relais*), ou envoyez vos photos + consignes pour que les créateurs tournent la vidéo via storyboard 3 scènes (avec option **Pré-validation brouillon 24h**).\n" +
            "2. **Bio `/t/...`, Sticker QR PNG, 1er Commentaire & Pont WhatsApp** : Le créateur place votre lien traçable en **bio**, télécharge le Sticker QR transparent, épingle manuellement son 1er commentaire avec code unique et active le Pont WhatsApp pré-rempli.\n" +
            "3. **6 modèles & Suivi en 3 couches** : **Forfait**, **CPC**, **Hybride**, **CPL**, **CPA** ou **CPV/CPM P3** (minimum **1 000 vues**). WhatsAds sépare strictement relevés API TikTok, captures R2/Mark et clics/ventes WhatsAds Attribution, avec budget protégé sous **séquestre**.";
        }

        return {
          reply:
            `${roleDetail}${pricingLine}\n\n` +
            "Souhaitez-vous chiffrer une campagne TikTok (dès 1 000 vues ou au clic) ou voir une autre étape du mécanisme ?",
          escalatedToHuman: false,
          confidenceScore: 0.97,
          matchedTopic: 'channel_tiktok',
          suggestedQuickActions: isPublisher
            ? [
                { label: 'Guide étape par étape mission', action: 'publisher_guide' },
                { label: 'Comment retirer mes gains ?', action: 'view_payout' },
              ]
            : [
                { label: 'Différence TikTok vs YouTube', action: 'compare_tiktok_yt' },
                { label: 'Estimer mon budget TikTok', action: 'view_pricing' },
              ],
        };
      },
    });
  }

  // Intent B: Specific Channel — YouTube Power-Boost
  if (effectiveChannel === 'youtube') {
    const score = (normalizedMsg.includes('youtube') || /\byt\b/.test(normalizedMsg) ? 10 : 6) + (isAskingHowItWorks ? 3 : 0);
    candidates.push({
      topic: 'channel_youtube',
      score,
      build: () => ({
        reply:
          "**Comment fonctionne YouTube Power-Boost sur WhatsAds :**\n\n" +
          `1. **Packs ou objectifs sur mesure** : Choisissez un pack YouTube (vues vidéo réelles ≥ **${ctx.ytMinWatchSeconds} secondes**, abonnés, likes et/ou commentaires qualifiés) calculé au **prorata exact**.\n` +
          "2. **Minimum CPV / CPM** : Toute campagne à la vue impose un minimum strict de **1 000 vues vidéo YouTube** (séparé des vues Statut WhatsApp).\n" +
          `3. **Protection Anti-Désabonnement (${ctx.ytRetentionDays} jours)** : Si un utilisateur s'abonne puis se désabonne avant ${ctx.ytRetentionDays} jours, les gains correspondants sont récupérés automatiquement et son Score de Confiance est sanctionné.\n` +
          (isPublisher
            ? "\nCôté créateur/utilisateur, connectez votre compte YouTube et respectez la durée d'écoute et de rétention pour conserver 100 % de vos gains."
            : "\nVotre budget reste sécurisé sous **séquestre** et n'est libéré qu'après validation des preuves."),
        escalatedToHuman: false,
        confidenceScore: 0.97,
        matchedTopic: 'channel_youtube',
        suggestedQuickActions: [
          { label: 'Lancer un Power-Boost YouTube', action: 'open_builder' },
          { label: 'Voir les tarifs 1 000 vues', action: 'view_pricing' },
        ],
      }),
    });
  }

  // Intent C: Specific Channel — Statut WhatsApp
  if (effectiveChannel === 'whatsapp_status') {
    const score =
      (normalizedMsg.includes('whatsapp') ? 8 : 5) +
      (normalizedMsg.includes('statut') || normalizedMsg.includes('status') || normalizedMsg.includes('24h') ? 4 : 0);
    candidates.push({
      topic: 'channel_whatsapp_status',
      score,
      build: () => ({
        reply:
          "**Comment fonctionnent les annonces sur Statut WhatsApp :**\n\n" +
          "1. **Visuel officiel + Lien traçable** : WhatsAds génère le visuel de campagne accompagné de votre message, bouton d'action et lien traçable unique.\n" +
          "2. **Diffusion sur les contacts de confiance (24h)** : Les éditeurs sélectionnés dans votre zone géographique publient le statut pendant **20h à 24h** (avec option **Renouvellement automatique 24h** si votre campagne dure plusieurs jours).\n" +
          `3. **Preuves documentées & Tarifs** : Facturation possible au **CPV / CPM** (minimum **1 000 vues documentées**, dès **${formatFr(
            ctx.minXofCpm
          )} FCFA** pour 1 000 vues annonceur / **1 FCFA/vue net minimum** éditeur) ainsi qu'en **CPC, CPL, CPA ou CPD**.\n` +
          "4. **Confidentialité stricte** : WhatsAds ne collecte jamais les carnets d'adresses ni les numéros des personnes qui regardent les statuts.",
        escalatedToHuman: false,
        confidenceScore: 0.96,
        matchedTopic: 'channel_whatsapp_status',
        suggestedQuickActions: isPublisher
          ? [
              { label: 'Règles de capture WhatsApp', action: 'proof_rules' },
              { label: 'Seuil de retrait Mobile Money', action: 'view_payout' },
            ]
          : [
              { label: 'Créer une campagne Statut', action: 'open_builder' },
              { label: 'Calculer mon budget', action: 'view_pricing' },
            ],
      }),
    });
  }

  // Intent D: Specific Channel — Chaîne WhatsApp
  if (effectiveChannel === 'whatsapp_channel') {
    candidates.push({
      topic: 'channel_whatsapp_channel',
      score: 10,
      build: () => ({
        reply:
          "**Comment fonctionnent les annonces sur Chaîne WhatsApp :**\n\n" +
          "• **Audience thématique engagée** : Votre annonce est relayée par des propriétaires de **Chaînes WhatsApp** certifiées (actualités, business, sport, bons plans) avec lien traçable WhatsAds.\n" +
          `• **Modèles disponibles** : **CPC** (paiement par clic réel), **CPL** (contact reçu), **CPA** (vente), **Forfait / Hybride**, **CPD** (par jour actif) ou **CPM** (minimum strict **1 000 vues**, dès **${formatFr(
            ctx.minXofCpm
          )} FCFA**).\n` +
          "• **Séquestre garanti** : Les fonds ne sont libérés qu'après preuve de publication et contrôle des clics.",
        escalatedToHuman: false,
        confidenceScore: 0.95,
        matchedTopic: 'channel_whatsapp_channel',
      }),
    });
  }

  // Intent E: Specific Channels — Facebook / Instagram / Telegram / Web Partenaires
  if (
    effectiveChannel === 'facebook' ||
    effectiveChannel === 'instagram' ||
    effectiveChannel === 'telegram' ||
    effectiveChannel === 'web_partner'
  ) {
    const labelMap = {
      facebook: 'Facebook',
      instagram: 'Instagram (Reels & Stories)',
      telegram: 'Telegram (Canaux & Communautés)',
      web_partner: 'Sites & Apps Web Partenaires',
    };
    const chLabel = labelMap[effectiveChannel];
    candidates.push({
      topic: `channel_${effectiveChannel}`,
      score: 9,
      build: () => ({
        reply:
          `**Comment fonctionnent les annonces sur ${chLabel} :**\n\n` +
          `1. **Placement natif ciblé** : Des créateurs, pages, canaux ou éditeurs ${chLabel} vérifiés diffusent votre annonce (texte, image ou vidéo) avec votre lien traçable WhatsAds dans le pays/ville de votre choix.\n` +
          "2. **Modèles flexibles** : Choisissez entre **CPC** (paiement uniquement au clic vérifié), **CPL** (formulaire/contact), **CPA** (vente attribuée), **Forfait**, **CPD** (jour d'affichage) ou **CPM** (minimum strict de **1 000 vues**, dès **" +
          formatFr(ctx.minXofCpm) +
          " FCFA**).\n" +
          "3. **Suivi temps réel & Séquestre** : Vous suivez vos résultats en direct depuis votre tableau de bord et votre budget est protégé sous séquestre jusqu'à validation.",
        escalatedToHuman: false,
        confidenceScore: 0.94,
        matchedTopic: `channel_${effectiveChannel}`,
      }),
    });
  }

  // Intent F: Pricing, CPV vs CPM, 1000 Views Floor, ROI/Budget Calculation
  if (isAskingPricing) {
    const score =
      countMatches(normalizedMsg, [
        '1000',
        '1 000',
        'cpm',
        'cpv',
        'cpc',
        'cpl',
        'cpa',
        'cpd',
        'tarif',
        'prix',
        'cout',
        'budget',
        'roi',
        'fcfa',
        'euro',
        'dollar',
      ]) *
        3 +
      (/\bcombien\s+(co[uû]te|pour|paye|payer|gagne|faut|budget|vaut)\b/i.test(normalizedMsg) ? 4 : 0) +
      2;

    if (score >= 3) {
      candidates.push({
        topic: 'pricing_and_cfo',
        score,
        build: () => ({
          reply:
            "**Barème Officiel & Analyse Financière WhatsAds :**\n\n" +
            `• **Règle d'or CPV / CPM** : Toute commande à la vue (CPV ou CPM) impose un **minimum strict de 1 000 vues** sur les 8 réseaux (WhatsApp Status, Canaux WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram, Web Partenaire).\n` +
            `• **Différence CPV vs CPM** : En **CPV**, le tarif est exprimé par 1 vue (plancher **${ctx.minXofCpv} FCFA/vue**). En **CPM**, il est exprimé pour un pack de 1 000 vues (**${formatFr(
              ctx.minXofCpm
            )} FCFA pour 1 000 vues**). Financièrement, ${ctx.minXofCpv} FCFA × 1 000 = ${formatFr(ctx.minXofCpm)} FCFA !\n` +
            "• **Autres modèles disponibles** : **CPC** (paiement par clic réel), **CPL** (coût par contact), **CPA** (vente), **Forfait**, **Hybride** et **CPD** (jour actif).\n" +
            "• **Rémunération Éditeur** : Gain net minimum garanti de **1 FCFA par vue certifiée** (soit **1 000 FCFA pour 1 000 vues réelles**), évoluant à la hausse avec le grade du créateur.\n" +
            "• **Objectif Collectif & Clôture Automatique (8 canaux)** : Plusieurs éditeurs participent en parallèle avec un partage équitable temporaire (empêchant un seul gros compte de tout consommer d'un coup), puis dès que l'objectif collectif (ex. 5 000 vues ou 100 % du budget) est atteint, la campagne se clôture automatiquement et chacun est réglé exactement pour ses vues/actions validées jusqu'à la clôture.\n\n" +
            (isAdvertiser || isAgency
              ? "💡 *Conseil CFO :* Démarrez avec un test ciblé sur 1 000 à 4 000 vues (ou au CPC) pour mesurer votre coût par prospect avant d'augmenter le budget."
              : isPublisher
              ? "💡 *Conseil Coach Revenus :* Maintenez des captures irréprochables et connectez plusieurs canaux pour monter en palier et augmenter votre rémunération par vue !"
              : "Souhaitez-vous estimer un budget selon votre canal ?"),
          escalatedToHuman: false,
          confidenceScore: 0.96,
          matchedTopic: 'pricing_and_cfo',
          suggestedQuickActions: isPublisher
            ? [{ label: 'Comment retirer mes gains ?', action: 'view_payout' }]
            : [
                { label: 'Créer une campagne', action: 'open_builder' },
                { label: 'Conseil choix des réseaux', action: 'marketing_advice' },
              ],
        }),
      });
    }
  }

  // Intent G: Campaign Creation Guide, Duration/Expiration, Auto-Renew 24h & Flash Brief
  if (
    hasAny(normalizedMsg, [
      'creer une campagne',
      'lancer une campagne',
      'nouvelle campagne',
      'duree',
      'expiration',
      'expire',
      'renouvellement',
      'flash brief',
      'boutique locale',
    ]) ||
    (/\bcombien\s+de\s+temps\b/i.test(normalizedMsg) && hasAny(normalizedMsg, ['annonce', 'campagne', 'statut', 'dure']))
  ) {
    const score =
      countMatches(normalizedMsg, [
        'creer une campagne',
        'lancer une campagne',
        'duree',
        'expiration',
        'renouvellement',
        'flash brief',
        'boutique locale',
      ]) *
        4 +
      3;

    candidates.push({
      topic: 'campaign_creation_guide',
      score,
      build: () => ({
        reply:
          "**Créer & Paramétrer une Campagne sur WhatsAds :**\n\n" +
          "1. **Étape 1 (Objectif & Canal)** : Saisissez le nom, l'objectif, le canal (WhatsApp, TikTok, YouTube, Meta, Telegram, Web) et le modèle (CPV/CPM min **1 000 vues**, CPC, CPL, CPA, Forfait ou CPD).\n" +
          "2. **Durée d'expiration & Renouvellement 24h** : Choisissez une durée de **1 à 365 jours**. Au-delà de 24h sur Statut WhatsApp, les éditeurs peuvent activer le renouvellement automatique 24h jusqu'à expiration de la campagne.\n" +
          "3. **Flash Brief Urgent (optionnel)** : Envoie une notification et une alerte temps réel immédiate aux éditeurs actifs de votre zone pour une diffusion express.\n" +
          "4. **Étape 2 & 3 (Annonce, Aperçu, Zone & Budget)** : Chargez votre visuel/vidéo (ou activez le **Brief Créateur UGC** sur TikTok), ciblez vos pays/villes/centres d'intérêt et lancez sous protection séquestre.",
        escalatedToHuman: false,
        confidenceScore: 0.95,
        matchedTopic: 'campaign_creation_guide',
      }),
    });
  }

  // Intent G2: Publisher Interactive Guide & Post-Acceptance Help
  if (
    hasAny(normalizedMsg, [
      'guide interactif',
      'etape par etape',
      'apres avoir accepte',
      'que faire apres',
      'je suis perdu',
      'prochaine action',
      'guide mission',
    ]) ||
    (isPublisher && hasAny(normalizedMsg, ['etape', 'comment proceder', 'que faire']))
  ) {
    candidates.push({
      topic: 'publisher_interactive_guide',
      score: 14,
      build: () => ({
        reply:
          "**Guide Interactif Automatique Éditeur (Sans fenêtre bloquante) :**\n\n" +
          "Dès que vous acceptez une mission dans **Mes Campagnes**, un panneau **Guide interactif pas-à-pas** s'ouvre directement sur la carte mission et vous indique la **Prochaine action recommandée** :\n" +
          "• **Sur TikTok** : 1) Storyboard 3 scènes / média ; 2) Brouillon 24h si requis ; 3) Lien `/t/...` en bio + Sticker PNG transparent ; 4) Copier & épingler manuellement le 1er commentaire ; 5) Confirmer la diffusion et associer vidéo/vues.\n" +
          "• **Sur Statut WhatsApp** : Télécharger le visuel → Partager sur WhatsApp (20h–24h) → Confirmer la diffusion → Envoyer la capture nette des vues.\n" +
          `• **Sur YouTube Power-Boost** : Regarder ≥ ${ctx.ytMinWatchSeconds}s sur la vidéo YouTube → Conserver l'abonnement ${ctx.ytRetentionDays} jours → Confirmer et soumettre la preuve.\n\n` +
          "Chaque action (copie de lien, commentaire, téléchargement de sticker) coche automatiquement votre progression !",
        escalatedToHuman: false,
        confidenceScore: 0.96,
        matchedTopic: 'publisher_interactive_guide',
      }),
    });
  }

  // Intent G3: About the 100% Built-in Chat Engine (No external API)
  if (
    hasAny(normalizedMsg, [
      'api externe',
      'chatgpt',
      'openai',
      'gemini',
      'ia externe',
      'pourquoi conseiller ia',
      'chat integre',
      'moteur interne',
    ])
  ) {
    candidates.push({
      topic: 'about_internal_advisor',
      score: 16,
      build: () => ({
        reply:
          "**Fonctionnement du Conseiller WhatsAds (100 % Interne, Zéro API Externe) :**\n\n" +
          "• **Zéro appel externe** : Ce chat ne dépend d'aucun service d'IA tiers payant ni API externe. Toutes vos questions restent traitées localement sur l'infrastructure WhatsAds.\n" +
          "• **Cerveau métier connecté** : Le conseiller s'appuie sur la base de connaissances officielle (enrichie en continu par l'admin via textes, PDF, Word, Excel et notes audio), la matrice tarifaire en direct (min. **1 000 vues** CPV/CPM), le contexte exact de votre rôle et le diagnostic de votre propre compte.\n" +
          "• **Relais humain instantané** : Sur les demandes complexes ou sur simple demande (« Parler à un humain »), il transfère la conversation en temps réel à un responsable WhatsAds.",
        escalatedToHuman: false,
        confidenceScore: 0.98,
        matchedTopic: 'about_internal_advisor',
      }),
    });
  }

  // Intent H: General "How does WhatsAds work?" (when NO specific social network is named)
  if (!effectiveChannel && isAskingHowItWorks && hasAny(normalizedMsg, ['whatsads', 'plateforme', 'site', 'ca marche', 'ici'])) {
    candidates.push({
      topic: 'how_whatsads_works',
      score: 9,
      build: () => ({
        reply:
          "**Comment fonctionne WhatsAds en 3 étapes simples :**\n\n" +
          "1. **Côté Annonceur / Agence** : Vous configurez votre campagne (WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram ou Web), vous ciblez votre pays/ville et votre budget est bloqué sous **séquestre (escrow)**.\n" +
          "2. **Côté Éditeur / Créateur** : Les créateurs et médias qualifiés de la zone publient votre annonce officielle avec lien traçable WhatsAds sur leurs statuts, vidéos, chaînes ou sites.\n" +
          "3. **Vérification & Paiement automatique** : WhatsAds vérifie la conformité des diffusions et clics, protège votre budget contre la fraude, puis crédite les éditeurs (retrait Mobile Money dès **500 FCFA** Pioneer 100 / **2 500 FCFA** standard).",
        escalatedToHuman: false,
        confidenceScore: 0.95,
        matchedTopic: 'how_whatsads_works',
        suggestedQuickActions: [
          { label: 'Comment fonctionnent les annonces TikTok ?', action: 'ask_tiktok' },
          { label: 'Tarifs & Minimum 1 000 vues', action: 'view_pricing' },
        ],
      }),
    });
  }

  // Intent I: Security Auth (OTP 5 min, Financial PIN 0 SMS, Passkey WebAuthn)
  if (hasAny(normalizedMsg, ['pin', 'passkey', 'biometrie', 'empreinte', 'faceid', 'otp', 'code sms', 'double facteur'])) {
    candidates.push({
      topic: 'security_auth_pin',
      score: countMatches(normalizedMsg, ['pin', 'passkey', 'biometrie', 'empreinte', 'faceid', 'otp', 'code sms']) * 4 + 3,
      build: () => ({
        reply:
          "**Sécurité Financière & Authentification WhatsAds :**\n\n" +
          "• **Code OTP (5 min)** : Lors de votre inscription ou vérification, le code envoyé par e-mail ou SMS expire après 5 minutes.\n" +
          "• **Code PIN Financier (4 à 6 chiffres)** : Configurable dans l'onglet « Sécurité », il sécurise vos retraits et dépôts sans jamais dépendre de la réception d'un SMS.\n" +
          "• **Passkey / Biométrie (WebAuthn FIDO2)** : Associez l'empreinte ou FaceID de votre appareil pour vous connecter et approuver vos transactions en 1 seconde.",
        escalatedToHuman: false,
        confidenceScore: 0.95,
        matchedTopic: 'security_auth_pin',
      }),
    });
  }

  // Intent J: Publisher Payout / Mobile Money
  if (
    hasAny(normalizedMsg, ['retrait', 'retirer', 'pioneer', 'seuil', 'momo', 'mtn', 'moov', 'wave', 'orange', 'feexpay']) ||
    (isPublisher && hasAny(normalizedMsg, ['paiement', 'payer', 'argent', 'commission']))
  ) {
    const score =
      countMatches(normalizedMsg, ['retrait', 'retirer', 'pioneer', 'seuil', 'momo', 'mtn', 'moov', 'wave', 'orange', 'feexpay']) * 3 +
      (isPublisher ? 2 : 0);
    if (score >= 3) {
      candidates.push({
        topic: 'publisher_payout',
        score,
        build: () => ({
          reply:
            "**Guide Complet des Retraits Éditeurs WhatsAds :**\n\n" +
            `• **Seuil d'accessibilité** : Dès **${ctx.pioneerMinPayout} FCFA** pour les créateurs pionniers (Pioneer 100), et **${formatFr(
              ctx.standardMinPayout
            )} FCFA** en palier standard.\n` +
            `• **Moyens disponibles** : ${ctx.paymentNames.join(', ')}.\n` +
            "• **Transparence tarifaire** : **0% de commission cachée** retenue par WhatsAds sur votre retrait (seuls les frais techniques d'opérateur Mobile Money d'environ 1,5% s'appliquent).\n" +
            "• **Étape pratique** : Allez dans « Portefeuille & Gains », sélectionnez votre opérateur, saisissez votre montant et validez avec votre Code PIN financier (0 SMS requis).",
          escalatedToHuman: false,
          confidenceScore: 0.95,
          matchedTopic: 'publisher_payout',
          suggestedQuickActions: [
            { label: 'Configurer mon Code PIN', action: 'open_security' },
            { label: 'Règles des captures de preuve', action: 'proof_rules' },
          ],
        }),
      });
    }
  }

  // Intent K: Advertiser Deposit & Currencies
  if (hasAny(normalizedMsg, ['recharger', 'depot', 'approvisionner', 'carte bancaire', 'visa', 'mastercard', 'devise', 'paiement'])) {
    const score = countMatches(normalizedMsg, ['recharger', 'depot', 'approvisionner', 'carte', 'visa', 'mastercard', 'devise', 'paiement']) * 3;
    if (score >= 3) {
      candidates.push({
        topic: 'advertiser_deposit',
        score,
        build: () => ({
          reply:
            "**Rechargement & Protection Financière Annonceur / Agence :**\n\n" +
            `• **Méthodes instantanées** : ${ctx.paymentNames.join(', ')}.\n` +
            "• **Garantie Séquestre** : Vos fonds restent protégés sur votre portefeuille WhatsAds et ne sont consommés qu'à mesure que les vues ou clics réels sont certifiés.\n" +
            "• **Facturation locale (Pays X) & Ciblage international (Pays Y)** : Vous réglez toujours dans la devise locale de votre pays de facturation (XOF, XAF, EUR, USD, CAD, GNF, NGN…) avec vos moyens locaux, même en ciblant un ou plusieurs pays étrangers dont les planchers sont convertis de façon transparente.\n\n" +
            (ctx.ownSummary ? `📊 *Votre état actuel :* ${ctx.ownSummary}` : ''),
          escalatedToHuman: false,
          confidenceScore: 0.93,
          matchedTopic: 'advertiser_deposit',
        }),
      });
    }
  }

  // Intent L: Agency Multi-Brand Specific Guidance (ONLY when user explicitly mentions agency concepts, NEVER just because role === 'agency')
  if (hasAny(normalizedMsg, ['agence', 'mes clients', 'comptes clients', 'client agence', 'honoraires', 'rapport public', 'rapport partageable', 'sous-compte'])) {
    candidates.push({
      topic: 'agency_guide',
      score: countMatches(normalizedMsg, ['agence', 'mes clients', 'comptes clients', 'client', 'honoraires', 'rapport']) * 3 + 3,
      build: () => ({
        reply:
          "**Espace Agence & Gestion Multi-Marques WhatsAds :**\n\n" +
          "• **Portefeuille centralisé & Sous-comptes** : Créez les fiches de vos clients annonceurs, attribuez des budgets dédiés (ou plafonds) et générez des **rapports publics certifiés par lien partageable** en un clic.\n" +
          "• **Tarification Agence** : Accédez à la création de campagnes multi-réseaux dès **1 000 vues minimum** en CPV/CPM (ou CPC/CPL/CPA/Forfait) pour piloter vos honoraires d'agence.\n" +
          "• **Délégation de chaînes sociales** : Connectez les comptes YouTube/TikTok/Meta autorisés de vos clients en toute sécurité.",
        escalatedToHuman: false,
        confidenceScore: 0.94,
        matchedTopic: 'agency_guide',
      }),
    });
  }

  // Intent M: Referral Program
  if (hasAny(normalizedMsg, ['parrain', 'parrainage', 'filleul', 'invitation', 'code promo'])) {
    candidates.push({
      topic: 'referral_program',
      score: 9,
      build: () => ({
        reply:
          "**Programme de Parrainage WhatsAds :**\n\n" +
          "• Partagez votre code de parrainage personnel (format `WA-...`) depuis votre espace avec d'autres créateurs, commerçants ou annonceurs.\n" +
          "• Lorsqu'un filleul s'inscrit avec votre code, l'attribution est enregistrée de façon sécurisée (avec contrôle anti-auto-parrainage) et génère vos bonus selon l'activité validée.",
        escalatedToHuman: false,
        confidenceScore: 0.93,
        matchedTopic: 'referral_program',
      }),
    });
  }

  // Intent N: Legal / Jurist & Compliance Coach
  if (
    hasAny(normalizedMsg, [
      'juridi',
      'legal',
      'contrat',
      'cgu',
      'rgpd',
      'kyc',
      'confidential',
      'interdit',
      'loi',
      'sequestre',
      'escrow',
      'rembours',
      'litige',
      'certificat',
    ]) ||
    (/\bconditions?\s+(generales|d[' ]utilisation|legales)\b/i.test(normalizedMsg))
  ) {
    candidates.push({
      topic: 'legal_compliance',
      score:
        countMatches(normalizedMsg, [
          'juridi',
          'legal',
          'contrat',
          'cgu',
          'rgpd',
          'kyc',
          'confidential',
          'interdit',
          'loi',
          'sequestre',
          'escrow',
          'rembours',
          'litige',
          'certificat',
        ]) *
          3 +
        2,
      build: () => ({
        reply:
          "**Volet Juridique, Protection & Conformité WhatsAds (Groupe Genuis Box) :**\n\n" +
          "1. **Séquestre Financier (Escrow)** : Le budget déposé par l'annonceur reste protégé sous séquestre WhatsAds et n'est libéré au profit des éditeurs qu'après validation de diffusions conformes. Chaque réservation peut générer un certificat vérifiable.\n" +
          "2. **Politique Anti-Monopole & Clôture Auto 100 %** : Sur les 8 canaux, lorsqu'au moins 2 éditeurs participent, un partage solidaire temporaire de 12h (65 % / 60 %) évite le monopole d'un seul compte, puis l'annonce se clôture automatiquement à 100 % avec paiement exact jusqu'à la clôture.\n" +
          "3. **Contrats & Engagements** : Chaque mission engage au respect intégral du visuel, du lien traçable et de la durée prévue (20h-24h sur statut WhatsApp).\n" +
          "4. **Contenus strictement interdits** : Jeux d'argent non agréés, produits médicaux mensongers, haine, escroqueries financières ou contenus adultes entraînent un blocage immédiat.\n" +
          "5. **Confidentialité & KYC** : Vos justificatifs et coordonnées restent chiffrés et strictement cloisonnés.",
        escalatedToHuman: false,
        confidenceScore: 0.93,
        matchedTopic: 'legal_compliance',
        suggestedQuickActions: [
          { label: 'Politique Anti-Monopole', action: 'ask_anti_monopoly' },
          { label: 'Règles de diffusion', action: 'proof_rules' },
          { label: 'Parler à un responsable', action: 'call_human' },
        ],
      }),
    });
  }

  // Intent O: Publisher Proof, Calibration & Growth Coaching
  if (
    hasAny(normalizedMsg, ['capture', 'preuve', 'calibr', 'compteur', 'score de confiance', 'certifie', 'augmenter mes gains', 'mission']) ||
    (isPublisher && hasAny(normalizedMsg, ['valider', 'gagner']))
  ) {
    candidates.push({
      topic: 'publisher_coaching',
      score:
        countMatches(normalizedMsg, ['capture', 'preuve', 'calibr', 'compteur', 'score', 'certifie', 'gains', 'mission']) * 3 +
        (isPublisher ? 2 : 0),
      build: () => ({
        reply:
          "**Coaching Créateur : Valider vos Preuves & Maximiser vos Gains :**\n\n" +
          "1. **Respectez l'attente optimale** : Laissez votre statut WhatsApp actif **20h à 24h** afin de capter le maximum de vues avant de prendre la capture (ou activez le renouvellement 24h sur les campagnes multi-jours).\n" +
          "2. **Netteté & Intégrité** : Montrez clairement le compteur de vues sans rogner, flouter ni retoucher l'image.\n" +
          "3. **Calibrage d'Audience** : Partagez votre lien de calibrage pour prouver la réalité géographique de vos contacts et débloquer le badge **Créateur Certifié**.\n" +
          "4. **Multi-canaux & Amis** : Vous ne recevez que les campagnes des canaux activés sur votre profil (0 canal = 0 annonce). Ajoutez vos autres canaux (TikTok, Chaîne WhatsApp, YouTube, Instagram, Facebook) en suivant le compteur d'annonces disponibles par canal et invitez vos amis à vous suivre.",
        escalatedToHuman: false,
        confidenceScore: 0.95,
        matchedTopic: 'publisher_coaching',
      }),
    });
  }

  // Intent P: CMO Marketing & Channel Strategy Coach (ONLY when user asks to compare/choose channels)
  if (isAskingStrategyComparison) {
    candidates.push({
      topic: 'marketing_coaching',
      score: 8,
      build: () => ({
        reply:
          "**Stratégie Marketing WhatsAds — Choisir le Meilleur Levier :**\n\n" +
          "• **WhatsApp Status & Chaînes WhatsApp** : Le roi de la **conversion directe** (e-commerce, restauration, mode, services locaux) grâce à la recommandation par des contacts de confiance.\n" +
          "• **TikTok & Instagram Reels** : Le meilleur format pour la **viralité rapide** auprès des 18–35 ans (vidéo courte 15–30s avec lien bio/QR).\n" +
          "• **YouTube & Facebook** : Idéal pour la **crédibilité, le B2B, l'immobilier et les formations** (vues qualifiées, abonnés et leads durables).\n" +
          "• **Telegram & Web Partenaire** : Parfait pour les communautés tech, finance, offres éducatives et trafic continu.\n\n" +
          "🎯 *Recommandation d'expert :* Activez toujours le lien traçable WhatsAds + ciblage par pays/ville et démarrez avec au moins **1 000 vues garanties** (CPV/CPM) par test créatif.",
        escalatedToHuman: false,
        confidenceScore: 0.93,
        matchedTopic: 'marketing_coaching',
        suggestedQuickActions: [
          { label: 'Estimer mon budget', action: 'view_pricing' },
          { label: 'Lancer une campagne', action: 'open_builder' },
        ],
      }),
    });
  }

  // Pick the highest scoring deterministic intent
  candidates.sort((a, b) => b.score - a.score);
  const topIntent = candidates[0];

  // Prefer deterministic specialized intents when strongly matched (>= 7); use general FAQ entries when intent is absent or weak
  if (topKnowledge && topKnowledge.score >= 8 && (!topIntent || topIntent.score < 7)) {
    const audioNoteLine =
      topKnowledge.docType === 'audio_note' && topKnowledge.fileUrl
        ? `\n\n🔊 *Document audio officiel associé disponible dans l'espace d'administration.*`
        : '';
    return {
      reply:
        `Voici l'information officielle issue de notre base de connaissances (**${topKnowledge.question}**) :\n\n` +
        `${renderTemplatePlaceholders(topKnowledge.answer, ctx)}${audioNoteLine}\n\nSouhaitez-vous une précision complémentaire ou passer à l'action ?`,
      escalatedToHuman: false,
      confidenceScore: Math.min(0.94, 0.65 + topKnowledge.score * 0.03),
      matchedTopic: `knowledge:${topKnowledge.category}`,
      suggestedQuickActions: [
        { label: 'C’est clair, merci !', action: 'satisfied' },
        { label: 'Parler à un conseiller humain', action: 'call_human' },
      ],
    };
  }

  if (topIntent && topIntent.score >= 5) {
    return topIntent.build();
  }

  // 9. General Admin Knowledge Base / FAQ fallback (for scores >= 3)
  if (topKnowledge && topKnowledge.score >= 3) {
    const audioNoteLine =
      topKnowledge.docType === 'audio_note' && topKnowledge.fileUrl
        ? `\n\n🔊 *Document audio officiel associé disponible dans l'espace d'administration.*`
        : '';
    return {
      reply:
        `Voici l'information officielle issue de notre base de connaissances (**${topKnowledge.question}**) :\n\n` +
        `${renderTemplatePlaceholders(topKnowledge.answer, ctx)}${audioNoteLine}\n\nSouhaitez-vous une précision complémentaire ou passer à l'action ?`,
      escalatedToHuman: false,
      confidenceScore: Math.min(0.9, 0.55 + topKnowledge.score * 0.05),
      matchedTopic: `knowledge:${topKnowledge.category}`,
      suggestedQuickActions: [
        { label: 'C’est clair, merci !', action: 'satisfied' },
        { label: 'Parler à un conseiller humain', action: 'call_human' },
      ],
    };
  }

  // 10. Poorly understood / complex / unmapped question -> Automatic Human Escalation with Sound Alert!
  const recentAdvisorTurns = input.conversationHistory.filter((m) => m.senderRole === 'advisor');
  const wordCount = tokenizeText(rawMsg, true).length;
  const looksUnintelligibleOrNiche = wordCount === 0 || topKnowledge === undefined;

  if (looksUnintelligibleOrNiche || recentAdvisorTurns.length >= 2) {
    return {
      reply:
        "Je veux être absolument certain de vous donner une réponse exacte et conforme à votre besoin. Comme votre question porte sur un cas très spécifique ou que je ne suis pas sûr à 100 % de l'interprétation, je viens de **faire appel automatiquement à un responsable physique WhatsAds** (alerte sonore et visuelle envoyée avec notre discussion).\n\nUn membre de notre équipe va vous répondre directement ici sous peu. Vous pouvez déjà lui préciser votre numéro de campagne ou le détail de votre situation.",
      escalatedToHuman: true,
      confidenceScore: 0.3,
      matchedTopic: 'auto_human_escalation_low_confidence',
      suggestedQuickActions: [
        { label: 'Ajouter une précision', action: 'detail_problem' },
        { label: 'Revoir le guide d’accueil', action: 'open_guide' },
      ],
    };
  }

  // 11. General Multi-Role Orientation Proposal
  return {
    reply:
      `Bonjour ${input.userName || 'partenaire'} ! Je suis votre conseiller polyvalent WhatsAds (support, finance, marketing & conformité).\n\n` +
      (isPublisher
        ? "Je peux vous aider à connecter vos réseaux (WhatsApp, TikTok, YouTube...), comprendre les règles de capture, optimiser vos gains (dès 1 FCFA/vue) ou lancer un retrait Mobile Money."
        : isAgency
        ? "Je peux vous orienter sur la création de comptes clients, le fonctionnement de chaque réseau, la tarification dès 1 000 vues ou l'envoi de rapports certifiés."
        : "Je peux vous expliquer le fonctionnement précis de chaque canal (WhatsApp, TikTok, YouTube, Meta, Telegram), chiffrer votre budget CPV/CPM (minimum 1 000 vues / 2 500 FCFA) ou débloquer votre compte.") +
      "\n\nPrécisez-moi simplement votre besoin ou demandez-moi « Parler à un humain » à tout moment.",
    escalatedToHuman: false,
    confidenceScore: 0.65,
    matchedTopic: 'general_welcome',
    suggestedQuickActions: [
      { label: 'Comment marche TikTok ?', action: 'ask_tiktok' },
      { label: 'Tarifs (1 000 vues min)', action: 'view_pricing' },
      { label: 'Paiements & Retraits', action: 'view_payments' },
      { label: 'Parler à un conseiller humain', action: 'call_human' },
    ],
  };
}
