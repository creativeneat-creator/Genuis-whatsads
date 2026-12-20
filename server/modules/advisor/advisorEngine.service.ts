import { getDb } from '../../db/client.ts';
import { getPublicSiteConfig } from '../site/siteConfig.service.ts';
import { ADMIN_ROLES } from '../identity/auth.middleware.ts';
import { getUserPayoutPinRecord } from '../identity/auth.service.ts';
import {
  getAiStudioAdminConfig,
  normalizeProviderRoutingMode,
  type AiStudioAdminConfig,
  type AiStudioUsageRule,
} from '../ai-studio/studioConfigAndBilling.service.ts';
import {
  detectTextLanguage,
  normalizeLangCode,
  translateBatchFree,
  translateTextFree,
} from '../i18n/freeTranslator.service.ts';
import {
  extractAndMergeAdvisorMemory,
  formatMemorySummaryForPrompt,
  loadAdvisorUserMemoryContext,
  saveAdvisorUserMemory,
  type AdvisorUserMemory,
} from './advisorMemory.service.ts';

export interface AdvisorQuickAction {
  label: string;
  action: string;
  prompt?: string;
  copyText?: string;
  variant?: 'primary' | 'copy' | 'secondary' | 'warning';
}

export interface AdvisorCopyableTemplate {
  id: string;
  title: string;
  badge?: string;
  text: string;
}

export interface AdvisorMessage {
  id: string;
  senderRole: 'user' | 'advisor' | 'human_agent';
  content: string;
  createdAt: string;
  agentName?: string;
  suggestedQuickActions?: AdvisorQuickAction[];
  copyableTemplates?: AdvisorCopyableTemplate[];
  contextualBadges?: string[];
  detectedLang?: string;
  replyLang?: string;
  translatedForAdmin?: string;
  originalContent?: string;
  targetLang?: string;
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

export interface TipKnowledgeItem {
  id: string;
  targetRole: string;
  category: string;
  title: string;
  badgeLabel: string | null;
  bodyText: string;
  copyTemplate: string | null;
  pinnedPriorityUntil: string | null;
  updatedAt: string | null;
  createdAt: string;
  score: number;
}

export interface AdvisorEvaluationResult {
  reply: string;
  escalatedToHuman: boolean;
  confidenceScore: number;
  matchedTopic?: string;
  suggestedQuickActions?: AdvisorQuickAction[];
  copyableTemplates?: AdvisorCopyableTemplate[];
  contextualBadges?: string[];
  usedGemini?: boolean;
  detectedLang?: string;
  replyLang?: string;
  memoryContext?: AdvisorUserMemory;
  memoryRecallBadges?: string[];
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
  /\b(parler [àa] un humain|conseiller humain|agent humain|un humain|une vraie personne|vrai conseiller|responsable|administrateur|support humain|parler [àa] quelqu[' ]?un|aide urgente|service client humain|appelez[- ]?moi|parler au patron|directeur|technicien|assistance humaine|talk to a human|human agent|real person|speak to support)\b/i;

// Greeting detection (FR + EN)
const GREETING_REGEX =
  /^(bonjour|bonsoir|salut|hello|hi|hey|coucou|cc|slt|bjr|bsr|salam|yo|bienvenue|good morning|good evening|good afternoon)[\s!.,?]*$/i;

// Satisfaction / Closing detection (FR + EN)
const SATISFIED_REGEX =
  /^(merci|merci beaucoup|c[' ]?est clair|compris|parfait|super|top|g[ée]nial|ok merci|d[' ]?accord merci|nickel|au revoir|bye|thank you|thanks|got it|awesome)[\s!.,?]*$/i;

// Blocker / troubleshooting detection
const BLOCKER_REGEX =
  /\b(bloqu[ée]|bloque|marche pas|ne fonctionne pas|erreur|impossible|refus[ée]|rejet[ée]|en attente|pending|probl[èe]me|souci|coinc[ée]|j[' ]?arrive pas|je n[' ]?arrive pas|comment d[ée]bloquer|aide[- ]?moi|blocked|error|cannot|problem|issue)\b/i;

const STOP_WORDS = new Set([
  'les', 'des', 'une', 'est', 'sont', 'dans', 'pour', 'avec', 'sur', 'par', 'que',
  'qui', 'quoi', 'quel', 'quelle', 'quels', 'quelles', 'mon', 'ton', 'son', 'mes',
  'tes', 'ses', 'notre', 'votre', 'leur', 'leurs', 'aux', 'moi', 'toi', 'vous',
  'nous', 'elle', 'ils', 'elles', 'mais', 'donc', 'alors', 'comment', 'pourquoi',
  'quand', 'puis', 'peut', 'etre', 'avoir', 'faire', 'chez', 'tout', 'tous', 'tres',
  'plus', 'moins', 'bien', 'bon', 'bonne', 'cest', 'cela', 'ceci', 'whatsads',
  'the', 'and', 'for', 'with', 'how', 'what', 'why', 'when', 'can', 'you', 'your',
]);

// Zero-network Multilingual Concept-Graph booster (maps major non-FR/non-Latin terms to canonical French concepts)
const MULTILINGUAL_CONCEPT_MAP: Array<[RegExp, string]> = [
  // Greetings & Thanks across CJK, JA, KO, AR, RU, HI, ES, PT, DE, IT, TR, SW, VI, ID
  [/(你好|您好|早上好|晚上好|こんにちは|こんばんは|안녕하세요|여보세요|مرحبا|السلام عليكم|اهلا|привет|здравствуйте|नमस्ते|hola|buenos dias|ola|olá|hallo|guten tag|ciao|merhaba|habari|jambo|xin chao|xin chào|halo|selamat)/i, 'bonjour'],
  [/(谢谢|感谢|多谢|ありがとう|감사합니다|شكرا|спасибо|धन्यवाद|gracias|obrigado|obrigada|danke|grazie|tesekkur|teşekkür|asante|cam on|cảm ơn|terima kasih)/i, 'merci'],
  // Human support / advisor escalation
  [/(人工|客服|真人|负责人|管理员|スタッフ|オペレーター|상담원|사람|موظف|بشري|خدمة العملاء|оператор|человек|поддержка|मदद|इंसान|humano|soporte|atendente|mitarbeiter|destek|msaada|bantuan)/i, 'parler a un humain'],
  // Pricing / cost / 1000 views
  [/(价格|费用|收费|多少钱|费率|千次|展示|料金|費用|いくら|가격|비용|요금|سعر|تكلفة|اسعار|كم يكلف|цена|стоимость|тариф|сколько стоит|просмотр|कीमत|मूल्य|कितना|precio|cuanto cuesta|tarifa|preco|preço|quanto custa|preis|kosten|wie viel|prezzo|fiyat|ne kadar|bei|berapa harga|bao nhieu)/i, 'tarifs cpv cpm 1000 vues'],
  // Withdrawals / Mobile Money / Payout / Minimum
  [/(提现|取款|提款|最低金额|结算|付款|出金|最低|출금|인출|최소|سحب|الحد الأدنى|الأرباح|вывод|вывести|снять|минимум|निकासी|retiro|retirar|minimo|saque|levantamento|auszahlung|prelievo|cekme|çekme|kutoa|penarikan|rut tien)/i, 'retrait mobile money seuil minimum'],
  // Campaigns / Ads / Launch
  [/(广告|推广|投放|活动|キャンペーン|広告|캠페인|광고|حملة|إعلان|реклама|кампания|विज्ञापन|अभियान|campana|campaña|campanha|kampagne|campagna|kampanya|kampeni|iklan|quang cao)/i, 'lancer campagne annonceur'],
  // Publishers / Creators / Earn money
  [/(赚钱|收益|变现|创作者|发布者|収益|クリエイター|수익|크리에이터|ربح|ناشر|заработок|заработать|блогер|आए|कमाई|editor|criador|ganar|ganhar|verdienen|guadagnare|kazanmak)/i, 'editeur gagner argent'],
  // Account / Blocker / Help
  [/(账户|账号|封禁|问题|帮助|怎么|为什么|アカウント|ヘルプ|계정|도움|حساب|مساعدة|аккаунт|помощь|проблема|почему|खाता|मदद|cuenta|ayuda|conta|ajuda|konto|hilfe|hesap|yardim)/i, 'aide compte probleme'],
  // Anti-monopoly / fairness / cap
  [/(反垄断|限额|公平|上限|独占禁止|독점|احتكار|монопол|monopol)/i, 'politique anti monopole'],
  // Proof / Capture / Verification
  [/(截图|证明|验证|审核|スクリーンショット|認証|인증|스크린샷|لقطة|توثيق|скриншот|проверка|प्रमाण|captura|comprobante|prova|nachweis)/i, 'regles preuve capture'],
  // AI Studio / Retouch / Cutout / Watermark / Voiceover
  [/(抠图|去背|背景除去|切り抜き|배경 제거|إزالة الخلفية|удалить фон|quitar fondo|remover fundo|remove background|background removal|cutout)/i, 'ai studio retouche detourage'],
  [/(水印|透かし|워터마크|علامة مائية|водяной знак|marca de agua|watermark)/i, 'ai studio filigrane telechargement'],
  [/(配音|ナレーション|더빙|تعليق صوتي|озвучка|locucion|locução|voiceover|voice over|text to speech)/i, 'ai studio voix off'],
  [/(模特|マネキン|마네킹|mannequin|try-on)/i, 'ai studio mannequin'],
];

function extractMultilingualConceptHints(text: string): string {
  const hints: string[] = [];
  for (const [rx, canonical] of MULTILINGUAL_CONCEPT_MAP) {
    if (rx.test(text)) hints.push(canonical);
  }
  return hints.join(' ');
}

function normalizeText(text: string): string {
  const base = String(text || '');
  const hints = extractMultilingualConceptHints(base);
  const combined = hints ? `${base} ${hints}` : base;
  return combined
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    // Gentle typo normalization for frequent FR/EN mobile typos
    .replace(/\btik\s*tock\b|\btiktock\b|\btiktoks\b/g, 'tiktok')
    .replace(/\bwhatsap+\b|\bwattsap+\b|\bwatsap+\b|\bwhtasapp\b/g, 'whatsapp')
    .replace(/\byoutub\b|\byutube\b/g, 'youtube')
    .replace(/\bcompagne(s)?\b/g, 'campagne$1')
    .replace(/\bwithdra?w(al|s)?\b|\bcashout\b/g, 'retrait')
    .replace(/\bprincing\b|\bpricing\b|\bprices?\b|\bcost\b/g, 'tarif')
    .replace(/\brewards?\b|\bchallenges?\b/g, 'community recompense defi')
    .replace(/\bhybride?s?\b|\bhybrid\b/g, 'hybride')
    .replace(/\b(?:studio\s*crea|ai\s*studio|studio\s*ia|aistudio|product\s*studio)\b/g, 'studio crea ai studio')
    .replace(/\b(?:retouches?|retouch(?:ing)?|sublimer?|sublimation)\b/g, 'retouche')
    .replace(/\b(?:detourer|detourage|remove\s*bg|background\s*removal|cutout)\b/g, 'detourage')
    .replace(/\b(?:watermarks?|filigranes?)\b/g, 'filigrane')
    .replace(/\b(?:voice\s*overs?|voix\s*offs?|synthese\s*vocale)\b/g, 'voix off')
    .replace(/\b(?:storyboards?|multi[-\s]*scenes?)\b/g, 'storyboard')
    .replace(/\b(?:wan\s*2(?:\.1)?|wan21)\b/g, 'wan 2 1')
    .replace(/\b(?:flux(?:\s*kontext|\s*inpaint(?:ing)?)?)\b/g, 'flux')
    .replace(/\b(?:ken\s*burns|2\.?5\s*d)\b/g, 'video 25d')
    .replace(/\b(?:telechargements?|downloads?)\b/g, 'telechargement');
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

const TIP_CATEGORY_META: Record<string, { label: string; keywords: string }> = {
  audience_growth: {
    label: 'Croissance d’audience propre',
    keywords: 'audience contacts wa me lien qr entraide enregistrement mutuel reponse automatique whatsapp business sonde quartier',
  },
  engagement: {
    label: 'Engagement & Horaires',
    keywords: 'engagement horaire heure forte audience 7h30 12h30 19h30 22h 3 pour 1 mur de publicite sondage question contexte statut',
  },
  validation_rules: {
    label: 'Preuves & Règles d’or',
    keywords: 'capture preuve non retouchee ocr 20h 24h cycle anti vpn proxy auto clic authentique',
  },
  multichannel: {
    label: 'Multi-Canaux (TikTok / YT)',
    keywords: 'tiktok bio 1er commentaire epingle brouillon 24h youtube 30s verrou 30 jours canaux actifs',
  },
  toolkit_payments: {
    label: 'Boîte à outils & Gains',
    keywords: 'modele copier groupe 6 astuces express pin financier pioneer 500 2500 retrait',
  },
  offer_creative: {
    label: 'Offre & Visuel 9:16',
    keywords: 'prix avantage accroche 1 message 1 action visuel vertical 9 16 brief ugc brouillon 24h studio crea retouche local flux pinceau vert rouge zero perte mannequinat templates 7 couleurs remix ab testing video 25d storyboard wan 2 1 prompt gemini',
  },
  whatsapp_conversion: {
    label: 'Conversion WhatsApp',
    keywords: 'message pre rempli whatsapp moins 5 minutes reponses rapides catalogue 3 messages +1 client studio crea catalogue qr 2 6 produits audio musique 646 voix off micro tts ia',
  },
  campaign_setup: {
    label: 'Paramétrage & A/B',
    keywords: 'ab testing 80 20 deux visuels cpv forfait cpc cpa week end paie fin mois geomatrix pays studio crea audio mixe video multi formats 9 16 4 5 1 1 16 9 liaison brouillon campagne',
  },
  budget_protection: {
    label: 'Budget, Preuves & Kit',
    keywords: 'sequestre esc arret 1 clic anti vpn 0 f p1 p4 memo express 5 astuces copier studio crea packs pro report 50 cashback essai gratuit filigrane telechargement 1x retention 30 jours script 3 plans',
  },
  agency_roi: {
    label: 'Preuve & ROI Client',
    keywords: 'agence roi preuve anti fraude offre test montee en puissance tunnel spectateurs 0 f rapport public',
  },
  agency_ops: {
    label: 'Gestion Multi-Clients',
    keywords: 'plafond budget_cap_minor sous client ab testing capi postback s2s oauth cloisonne ugc 24h',
  },
  agency_margin: {
    label: 'Marge & Marque Blanche',
    keywords: 'pack mensuel cm community management marque blanche pdf temps forts honoraires bps factures',
  },
  agency_kit: {
    label: 'Kit Prospection Agence',
    keywords: 'demarcher prospection kit copier 5 astuces agence cm',
  },
  general: {
    label: 'Conseils généraux',
    keywords: 'astuce conseil guide bonne pratique',
  },
  local_commerce: {
    label: 'Vitrines & Commerce Local',
    keywords: 'vitrine local commerce boutique catalogue qr comptoir a5 a4 roas wa-xxxx fallback web affiliation locale booster produit agency client',
  },
};

function isTipPriorityActiveServer(pinnedPriorityUntil?: string | null, nowMs = Date.now()): boolean {
  if (!pinnedPriorityUntil) return false;
  const untilMs = Date.parse(pinnedPriorityUntil);
  return Number.isFinite(untilMs) && untilMs > nowMs;
}

function getWhatsAppPeakHourSlot(date = new Date()): string | null {
  const mins = date.getHours() * 60 + date.getMinutes();
  if (mins >= 7 * 60 + 30 && mins <= 9 * 60) return 'Créneau fort en cours (7h30–9h)';
  if (mins >= 12 * 60 + 30 && mins <= 14 * 60) return 'Créneau fort en cours (12h30–14h)';
  if (mins >= 19 * 60 + 30 && mins <= 22 * 60) return 'Créneau fort en cours (19h30–22h)';
  return null;
}

function getHighPurchaseWindowSlot(date = new Date()): string | null {
  const day = date.getDay();
  const dom = date.getDate();
  const isWeekend = day === 0 || day === 5 || day === 6;
  const isPaydayWindow = dom >= 28 || dom <= 5;
  if (isWeekend && isPaydayWindow) return 'Week-end + période de paie en cours';
  if (isWeekend) return 'Fenêtre week-end favorable (Ven–Dim)';
  if (isPaydayWindow) return 'Période début/fin de mois favorable';
  return null;
}

function getMonthlyCycleWindowSlot(date = new Date()): string | null {
  const dom = date.getDate();
  if (dom >= 25 || dom <= 5) return 'Clôture mensuelle & temps forts clients en cours';
  return null;
}

function computeContextualBadges(role: string, matchedTips: TipKnowledgeItem[] = []): string[] {
  const badges: string[] = [];
  const nowMs = Date.now();
  const hasPriority = matchedTips.some((t) => isTipPriorityActiveServer(t.pinnedPriorityUntil, nowMs));
  if (hasPriority) {
    badges.push('Nouveauté · Épinglé 24h');
  }

  const normalizedRole = role.toLowerCase();
  const hasPubContext =
    normalizedRole === 'publisher' ||
    normalizedRole === 'creator' ||
    normalizedRole === 'influencer' ||
    matchedTips.some((t) => t.targetRole === 'publisher' || t.category === 'engagement');
  const hasAdvContext =
    normalizedRole === 'advertiser' ||
    normalizedRole === 'client' ||
    matchedTips.some((t) => t.targetRole === 'advertiser' || t.category === 'campaign_setup');
  const hasAgencyContext =
    normalizedRole === 'agency' ||
    matchedTips.some((t) => t.targetRole === 'agency' || t.category.startsWith('agency_'));

  if (hasPubContext) {
    const peak = getWhatsAppPeakHourSlot();
    if (peak) badges.push(peak);
  }
  if (hasAdvContext) {
    const buyWin = getHighPurchaseWindowSlot();
    if (buyWin) badges.push(buyWin);
  }
  if (hasAgencyContext) {
    const cycleWin = getMonthlyCycleWindowSlot();
    if (cycleWin) badges.push(cycleWin);
  }

  return Array.from(new Set(badges)).slice(0, 3);
}

/**
 * Dynamically searches active tips in `tips_and_tricks` (populated via migrations and Admin Studio),
 * strictly scoped to the caller's allowed role visibility.
 */
export function searchDatabaseTips(
  query: string,
  userRole: string,
  options?: { limit?: number; preferTemplates?: boolean; allowAllPublicForBroadGuide?: boolean }
): TipKnowledgeItem[] {
  const db = getDb();
  const limit = options?.limit ?? 4;
  const role = (userRole || 'visitor').toLowerCase();
  const isPublisher = role === 'publisher' || role === 'creator' || role === 'influencer';
  const isAdvertiser = role === 'advertiser' || role === 'client';
  const isAgency = role === 'agency';
  const isAdmin = (ADMIN_ROLES as readonly string[]).includes(role);

  const normQuery = normalizeText(query);
  const queryTokens = tokenizeText(normQuery, true);
  const asksPublisherExplicitly = hasAny(normQuery, ['editeur', 'createur', 'statut whatsapp', 'mes vues', 'gains']);
  const asksAdvertiserExplicitly = hasAny(normQuery, ['annonceur', 'client final', 'booster ventes', 'vendre plus', 'conversion']);
  const asksAgencyExplicitly = hasAny(normQuery, ['agence', 'community manager', 'cm', 'marque blanche', 'sous-client', 'sous client']);
  const asksStudioCreaTips = hasAny(normQuery, [
    'studio crea',
    'ai studio',
    'retouche',
    'detourage',
    'mannequin',
    'catalogue qr',
    'wan 2 1',
    'voix off',
    'filigrane',
    'storyboard',
    'video 25d',
    '7 couleurs',
    'remix',
    'pinceau',
  ]);

  const allowedRoles = new Set<string>(['all']);
  if (isAdmin) {
    allowedRoles.add('publisher');
    allowedRoles.add('advertiser');
    allowedRoles.add('agency');
  } else if (isPublisher) {
    allowedRoles.add('publisher');
  } else if (isAgency) {
    allowedRoles.add('agency');
    if (asksAdvertiserExplicitly || asksStudioCreaTips) allowedRoles.add('advertiser');
  } else if (isAdvertiser) {
    allowedRoles.add('advertiser');
  } else {
    // Visitor / pre-signup discovery
    if (asksPublisherExplicitly) allowedRoles.add('publisher');
    if (asksAgencyExplicitly) allowedRoles.add('agency');
    if (asksAdvertiserExplicitly || asksStudioCreaTips || (!asksPublisherExplicitly && !asksAgencyExplicitly)) {
      allowedRoles.add('advertiser');
    }
    if (options?.allowAllPublicForBroadGuide) {
      allowedRoles.add('publisher');
      allowedRoles.add('advertiser');
      allowedRoles.add('agency');
    }
  }

  const placeholders = Array.from(allowedRoles).map(() => '?').join(', ');
  let rows: Array<{
    id: string;
    target_role: string;
    category: string | null;
    title: string;
    badge_label: string | null;
    body_text: string;
    copy_template: string | null;
    pinned_priority_until: string | null;
    updated_at: string | null;
    created_at: string;
  }> = [];

  try {
    rows = db
      .prepare(
        `SELECT id, target_role, category, title, badge_label, body_text, copy_template, pinned_priority_until, updated_at, created_at
         FROM tips_and_tricks
         WHERE active = 1 AND target_role IN (${placeholders})`
      )
      .all(...Array.from(allowedRoles)) as typeof rows;
  } catch {
    return [];
  }

  const nowMs = Date.now();
  const scored: TipKnowledgeItem[] = [];

  for (const row of rows) {
    const category = row.category || 'general';
    const catMeta = TIP_CATEGORY_META[category] || TIP_CATEGORY_META.general;
    const titleTokens = tokenizeText(row.title, true);
    const bodyTokens = tokenizeText(row.body_text, true);
    const badgeTokens = tokenizeText(row.badge_label || '', true);
    const copyTokens = tokenizeText(row.copy_template || '', true);
    const catTokens = tokenizeText(`${catMeta.label} ${catMeta.keywords}`, true);

    let score = 0;
    let catBonus = 0;
    for (const token of queryTokens) {
      if (titleTokens.some((t) => t === token || t.startsWith(token))) score += 6;
      if (badgeTokens.some((t) => t === token || t.startsWith(token))) score += 5;
      if (catTokens.some((t) => t === token || t.startsWith(token))) catBonus += 1;
      if (bodyTokens.some((t) => t === token || t.startsWith(token))) score += 3;
      if (copyTokens.some((t) => t === token || t.startsWith(token))) score += 2;
    }
    score += Math.min(3, catBonus);

    if (isAdmin) {
      if (asksPublisherExplicitly && row.target_role === 'publisher') score += 4;
      if (asksAdvertiserExplicitly && row.target_role === 'advertiser') score += 4;
      if (asksAgencyExplicitly && row.target_role === 'agency') score += 4;
    }

    if (options?.preferTemplates && row.copy_template) {
      score += 5;
    }

    if (isTipPriorityActiveServer(row.pinned_priority_until, nowMs)) {
      score += 3;
    }

    if (score > 0 || options?.allowAllPublicForBroadGuide) {
      scored.push({
        id: row.id,
        targetRole: row.target_role,
        category,
        title: row.title,
        badgeLabel: row.badge_label || null,
        bodyText: row.body_text,
        copyTemplate: row.copy_template || null,
        pinnedPriorityUntil: row.pinned_priority_until || null,
        updatedAt: row.updated_at || null,
        createdAt: row.created_at,
        score: score > 0 ? score : row.copy_template ? 2 : 1,
      });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const aPrio = isTipPriorityActiveServer(a.pinnedPriorityUntil, nowMs) ? 1 : 0;
    const bPrio = isTipPriorityActiveServer(b.pinnedPriorityUntil, nowMs) ? 1 : 0;
    if (bPrio !== aPrio) return bPrio - aPrio;
    return Date.parse(b.updatedAt || b.createdAt) - Date.parse(a.updatedAt || a.createdAt);
  });

  return scored.slice(0, limit);
}

function buildTipTemplatesAndActions(
  role: string,
  tips: TipKnowledgeItem[]
): {
  copyableTemplates: AdvisorCopyableTemplate[];
  contextualBadges: string[];
  quickActions: AdvisorQuickAction[];
} {
  const normalizedRole = (role || 'visitor').toLowerCase();
  const isPublisher = normalizedRole === 'publisher' || normalizedRole === 'creator' || normalizedRole === 'influencer';
  const isAgency = normalizedRole === 'agency';
  const isAdmin = (ADMIN_ROLES as readonly string[]).includes(normalizedRole);

  const copyableTemplates: AdvisorCopyableTemplate[] = [];
  for (const tip of tips) {
    if (tip.copyTemplate && copyableTemplates.length < 2) {
      copyableTemplates.push({
        id: tip.id,
        title: tip.title,
        badge: tip.badgeLabel || undefined,
        text: tip.copyTemplate,
      });
    }
  }

  const contextualBadges = computeContextualBadges(role, tips);
  const quickActions: AdvisorQuickAction[] = [];

  const hasStudioCreaTips = tips.some(
    (t) => t.id.includes('studiocrea') || t.title.toLowerCase().includes('studio créa')
  );

  if (isAdmin) {
    quickActions.push({ label: 'Ouvrir Studio Astuces Admin', action: 'open_admin_tips', variant: 'primary' });
    if (hasStudioCreaTips) {
      quickActions.push({ label: 'Configurer Studio Créa Admin', action: 'open_admin_ai_studio', variant: 'secondary' });
    }
    quickActions.push({ label: 'Ouvrir Guide Admin (5 chapitres)', action: 'open_role_guide', variant: 'secondary' });
  } else {
    quickActions.push({ label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'primary' });
  }

  if (isPublisher) {
    quickActions.push({ label: 'Guide Éditeur (5 chapitres)', action: 'open_role_guide', variant: 'secondary' });
    quickActions.push({ label: 'Ouvrir Mes Audiences (/c/...)', action: 'open_publisher_contacts', variant: 'secondary' });
    quickActions.push({ label: 'Ouvrir Mes Canaux', action: 'open_channels', variant: 'secondary' });
  } else if (isAgency) {
    const hasSpectatorTip = tips.some((t) => t.id.includes('spectateurs') || t.category === 'agency_roi');
    const hasClientTip = tips.some((t) => t.id.includes('plafond_budget') || t.id.includes('marque_blanche') || t.category === 'agency_ops');
    const hasInvoiceTip = tips.some((t) => t.id.includes('honoraires_bps') || t.id.includes('pack_mensuel') || t.category === 'agency_margin');
    if (hasStudioCreaTips) {
      quickActions.push({ label: 'Ouvrir Studio Créa', action: 'open_ai_studio', variant: 'secondary' });
    }
    if (hasClientTip) {
      quickActions.push({ label: 'Ouvrir Clients & Plafonds', action: 'open_agency_clients', variant: 'secondary' });
    }
    if (hasSpectatorTip) {
      quickActions.push({ label: 'Ouvrir Spectateurs & Trafic', action: 'open_agency_spectators', variant: 'secondary' });
    }
    if (hasInvoiceTip) {
      quickActions.push({ label: 'Ouvrir Factures', action: 'open_agency_invoices', variant: 'secondary' });
    }
    if (!hasClientTip && !hasSpectatorTip && !hasInvoiceTip && !hasStudioCreaTips) {
      quickActions.push({ label: 'Ouvrir Clients & Plafonds', action: 'open_agency_clients', variant: 'secondary' });
    }
    quickActions.push({ label: 'Guide Agence (5 chapitres)', action: 'open_role_guide', variant: 'secondary' });
  } else if (!isAdmin) {
    if (hasStudioCreaTips) {
      quickActions.push({ label: 'Ouvrir Studio Créa', action: 'open_ai_studio', variant: 'secondary' });
    }
    quickActions.push({ label: 'Guide Annonceur (5 chapitres)', action: 'open_role_guide', variant: 'secondary' });
    quickActions.push({ label: 'Lancer une campagne', action: 'open_builder', variant: 'secondary' });
    quickActions.push({ label: 'Estimer mon budget', action: 'view_pricing', variant: 'secondary' });
  }

  return {
    copyableTemplates,
    contextualBadges,
    quickActions: quickActions.slice(0, 4),
  };
}

/**
 * Inspects live platform reference tables (pricing, payment methods, YouTube rules, publisher tiers, site settings)
 * AND strictly ONLY the current user's own account state (campaigns, reservations, payouts, worth cases, XP, tier).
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
  liveDetailsSummary: string;
  tierSummary: string;
  communitySummary: string;
  localCommerceSummary: string;
  aiStudioConfig: AiStudioAdminConfig | null;
  aiStudioUserSummary: string;
} {
  const db = getDb();

  let aiStudioConfig: AiStudioAdminConfig | null = null;
  try {
    aiStudioConfig = getAiStudioAdminConfig();
  } catch {}
  let aiStudioUserSummary = '';

  const siteCfg = getPublicSiteConfig();
  const siteName = siteCfg.siteName;
  const supportEmail = siteCfg.contactEmail;
  const supportPhone = siteCfg.contactPhonePrimary;
  const supportAddress = siteCfg.contactAddress;
  let ytMinWatchSeconds = 30;
  let ytRetentionDays = 30;

  try {
    const ytRow = db
      .prepare("SELECT value FROM system_settings WHERE key = 'youtube_protection_rules'")
      .get() as { value: string } | undefined;
    if (ytRow?.value) {
      try {
        const parsed = JSON.parse(ytRow.value) as { minWatchSeconds?: number; retentionDays?: number };
        if (parsed.minWatchSeconds) ytMinWatchSeconds = Number(parsed.minWatchSeconds);
        if (parsed.retentionDays) ytRetentionDays = Number(parsed.retentionDays);
      } catch {}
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
      .prepare('SELECT name FROM advertiser_payment_methods WHERE active = 1 ORDER BY sort_order ASC LIMIT 8')
      .all() as Array<{ name: string }>;
    if (pmRows.length > 0) paymentNames = pmRows.map((p) => p.name);
  } catch {}

  const userBlockers: string[] = [];
  const userTips: string[] = [];
  let ownSummary = '';
  const liveLines: string[] = [];
  let tierSummary = '';
  let communitySummary = '';
  let localCommerceSummary = '';

  if (userId && !userId.startsWith('visitor_')) {
    try {
      const u = db
        .prepare('SELECT id, role, email_verified, phone_verified, kyc_status, country_code FROM users WHERE id = ?')
        .get(userId) as
        | {
            id: string;
            role: string;
            email_verified: number;
            phone_verified: number;
            kyc_status: string;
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
        const pinRecord = getUserPayoutPinRecord(userId);
        if (!pinRecord?.hash) {
          userTips.push("Activez votre Code PIN financier (4-6 chiffres, 0 SMS requis) dans l'onglet Sécurité pour approuver vos paiements encore plus vite.");
        }

        const wallet = db
          .prepare('SELECT available_minor, reserved_minor, pending_minor, currency FROM wallets WHERE owner_id = ? LIMIT 1')
          .get(userId) as { available_minor: number; reserved_minor: number; pending_minor: number; currency: string } | undefined;

        const cur = wallet?.currency || 'XOF';
        const avail = Number(wallet?.available_minor || 0);
        const reserved = Number(wallet?.reserved_minor || 0);
        const pending = Number(wallet?.pending_minor || 0);
        liveLines.push(
          `• **Portefeuille (${cur})** : Disponible **${formatFr(avail)} ${cur}** · En séquestre/réservé **${formatFr(reserved)} ${cur}** · En attente **${formatFr(pending)} ${cur}** · KYC : **${u.kyc_status || 'unverified'}**`
        );

        // Community XP & Certifications for any logged-in user
        try {
          const comm = db
            .prepare(
              'SELECT xp_points, community_level, current_streak_weeks, commission_discount_bps, free_withdrawals_remaining FROM community_profiles WHERE user_id = ?'
            )
            .get(userId) as
            | {
                xp_points: number;
                community_level: string;
                current_streak_weeks: number;
                commission_discount_bps: number;
                free_withdrawals_remaining: number;
              }
            | undefined;
          const certRow = db
            .prepare('SELECT COUNT(*) as c FROM community_user_certifications WHERE user_id = ? AND passed = 1')
            .get(userId) as { c: number } | undefined;
          const certCount = Number(certRow?.c || 0);
          if (comm) {
            communitySummary = `Niveau **${comm.community_level.toUpperCase()}** · **${formatFr(comm.xp_points)} XP** · Série **${comm.current_streak_weeks} sem.** · **${certCount} certif(s)** · Retraits offerts : **${comm.free_withdrawals_remaining}**`;
            liveLines.push(`• **Community & Certifs** : ${communitySummary}`);
          }
        } catch {}

        // Local Commerce Hub (storefronts, confirmed sales, free fallback impressions)
        try {
          const bizStats = db
            .prepare(
              `SELECT
                 COUNT(*) as total_biz,
                 SUM(CASE WHEN status = 'published' THEN 1 ELSE 0 END) as published_biz,
                 COALESCE(SUM(fallback_impressions_count), 0) as fallback_views,
                 SUM(CASE WHEN affiliate_enabled = 1 THEN 1 ELSE 0 END) as affiliate_biz
               FROM businesses
               WHERE owner_user_id = ?`
            )
            .get(userId) as
            | {
                total_biz: number;
                published_biz: number;
                fallback_views: number;
                affiliate_biz: number;
              }
            | undefined;

          const totalBiz = Number(bizStats?.total_biz || 0);
          if (totalBiz > 0) {
            const ordStats = db
              .prepare(
                `SELECT
                   COUNT(*) as total_orders,
                   SUM(CASE WHEN o.status = 'confirmed_sale' THEN 1 ELSE 0 END) as confirmed_sales,
                   COALESCE(SUM(CASE WHEN o.status = 'confirmed_sale' THEN o.declared_amount_minor ELSE 0 END), 0) as confirmed_rev
                 FROM business_orders o
                 JOIN businesses b ON b.id = o.business_id
                 WHERE b.owner_user_id = ?`
              )
              .get(userId) as
              | {
                  total_orders: number;
                  confirmed_sales: number;
                  confirmed_rev: number;
                }
              | undefined;
            const confirmedSales = Number(ordStats?.confirmed_sales || 0);
            const confirmedRev = Number(ordStats?.confirmed_rev || 0);
            const fallbackViews = Number(bizStats?.fallback_views || 0);
            const affiliateBiz = Number(bizStats?.affiliate_biz || 0);
            localCommerceSummary = `**${totalBiz} vitrine(s)** (${Number(bizStats?.published_biz || 0)} publiée(s)) · **${Number(ordStats?.total_orders || 0)} demande(s)** · **${confirmedSales} vente(s) confirmée(s)** (**${formatFr(confirmedRev)} ${cur}**) · **${formatFr(fallbackViews)} vue(s) bonus Fallback Web**${affiliateBiz > 0 ? ` · Affiliation active sur **${affiliateBiz}**` : ''}`;
            liveLines.push(`• **Vitrines & Commerce Local** : ${localCommerceSummary}`);
          }
        } catch {}

        // Recent payouts for user
        try {
          const recentPayouts = db
            .prepare(
              'SELECT amount_minor, fee_minor, net_minor, currency, provider, status, rejection_reason, created_at FROM payouts WHERE user_id = ? ORDER BY created_at DESC LIMIT 3'
            )
            .all(userId) as Array<{
              amount_minor: number;
              fee_minor: number;
              net_minor: number;
              currency: string;
              provider: string;
              status: string;
              rejection_reason: string | null;
              created_at: string;
            }>;
          if (recentPayouts.length > 0) {
            const pText = recentPayouts
              .map(
                (p) =>
                  `${formatFr(p.net_minor)} ${p.currency} (${p.provider}) → **${p.status}**${
                    p.rejection_reason ? ` [${p.rejection_reason}]` : ''
                  }`
              )
              .join(' | ');
            liveLines.push(`• **Derniers retraits** : ${pText}`);
          }
        } catch {}

        if (u.role === 'advertiser' || u.role === 'agency') {
          const campCountRow = db
            .prepare('SELECT COUNT(*) as c FROM campaigns WHERE advertiser_user_id = ?')
            .get(userId) as { c: number } | undefined;
          const campCount = Number(campCountRow?.c || 0);
          if (avail < minXofCpm) {
            userBlockers.push(
              `Votre solde disponible (${formatFr(avail)} ${cur}) est inférieur au plancher de lancement d'une campagne CPV/CPM (1 000 vues = ${formatFr(minXofCpm)} FCFA).`
            );
          }
          if (campCount === 0) {
            userTips.push("Vous n'avez pas encore créé de campagne : utilisez l'onglet « Créer une campagne » pour démarrer dès 1 000 vues certifiées.");
          }
          try {
            const recentCampaigns = db
              .prepare(
                `SELECT title, billing_model, channel_type, status, moderation_status, budget_total_minor, budget_spent_minor, currency
                 FROM campaigns WHERE advertiser_user_id = ? ORDER BY updated_at DESC LIMIT 4`
              )
              .all(userId) as Array<{
                title: string;
                billing_model: string;
                channel_type: string;
                status: string;
                moderation_status: string;
                budget_total_minor: number;
                budget_spent_minor: number;
                currency: string;
              }>;
            if (recentCampaigns.length > 0) {
              const cLines = recentCampaigns.map(
                (c) =>
                  `« ${c.title} » (${c.channel_type.toUpperCase()} · ${c.billing_model.toUpperCase()}) : **${c.status}** / modération **${c.moderation_status}** (${formatFr(c.budget_spent_minor)}/${formatFr(c.budget_total_minor)} ${c.currency})`
              );
              liveLines.push(`• **Vos campagnes récentes (${campCount} au total)** :\n  - ${cLines.join('\n  - ')}`);
            }
          } catch {}
          ownSummary = `Solde disponible : ${formatFr(avail)} ${cur} • Campagnes lancées : ${campCount}`;
        } else if (u.role === 'publisher') {
          const pub = db
            .prepare(
              'SELECT id, verification_status, declared_audience_size, publisher_tier, trust_score, influencer_requested_tier FROM publisher_profiles WHERE user_id = ?'
            )
            .get(userId) as
            | {
                id: string;
                verification_status: string;
                declared_audience_size: number;
                publisher_tier: string | null;
                trust_score: number;
                influencer_requested_tier: string | null;
              }
            | undefined;
          const chanCountRow = pub
            ? (db.prepare('SELECT COUNT(*) as c FROM publisher_channels WHERE publisher_id = ?').get(pub.id) as { c: number } | undefined)
            : { c: 0 };
          const chanCount = Number(chanCountRow?.c || 0);
          if (chanCount === 0) {
            userBlockers.push("Aucun canal ou réseau social n'est encore connecté sur votre profil créateur. Ajoutez votre WhatsApp, TikTok, Instagram, Facebook ou YouTube pour recevoir des missions.");
          }
          if (pub && pub.verification_status !== 'verified') {
            userTips.push("Complétez le calibrage de votre audience pour obtenir le badge Créateur Certifié et accéder aux campagnes premium mieux rémunérées.");
          }
          if (pub) {
            tierSummary = `Palier **${(pub.publisher_tier || 'standard').toUpperCase()}** · Trust Score **${pub.trust_score}/100** · Vérification **${pub.verification_status}** · Audience déclarée **${formatFr(pub.declared_audience_size)}**${
              pub.influencer_requested_tier ? ` · Demande en cours : ${pub.influencer_requested_tier}` : ''
            }`;
            liveLines.push(`• **Statut Éditeur** : ${tierSummary}`);

            try {
              const recentRes = db
                .prepare(
                  `SELECT r.status, r.channel_type, r.allocated_budget_minor, c.title, c.currency
                   FROM reservations r
                   JOIN campaigns c ON c.id = r.campaign_id
                   WHERE r.publisher_id = ?
                   ORDER BY r.updated_at DESC LIMIT 4`
                )
                .all(pub.id) as Array<{
                  status: string;
                  channel_type: string;
                  allocated_budget_minor: number;
                  title: string;
                  currency: string;
                }>;
              if (recentRes.length > 0) {
                const rLines = recentRes.map(
                  (r) => `« ${r.title} » (${r.channel_type}) → **${r.status}** (allocation ${formatFr(r.allocated_budget_minor)} ${r.currency})`
                );
                liveLines.push(`• **Missions récentes** :\n  - ${rLines.join('\n  - ')}`);
              }

              const openCases = db
                .prepare(
                  "SELECT case_type, status, summary FROM worth_cases WHERE publisher_id = ? AND status IN ('open', 'in_review') ORDER BY created_at DESC LIMIT 3"
                )
                .all(pub.id) as Array<{ case_type: string; status: string; summary: string }>;
              if (openCases.length > 0) {
                liveLines.push(
                  `• **Dossiers / Preuves en cours de vérification** : ${openCases
                    .map((w) => `${w.case_type} (${w.status}) : ${w.summary}`)
                    .join(' | ')}`
                );
              }
            } catch {}
          }
          ownSummary = `Solde retirable : ${formatFr(avail)} ${cur} • Canaux connectés : ${chanCount}`;
        }

        // AI Studio personal wallet & assets summary (strictly scoped to user_id)
        if (u.role === 'advertiser' || u.role === 'agency' || (ADMIN_ROLES as readonly string[]).includes(String(u.role || '').toLowerCase())) {
          try {
            const stWallet = db
              .prepare(
                'SELECT credits_balance, monthly_credits_allowance, monthly_credits_used, active_plan_id, free_trial_used FROM ai_studio_wallets WHERE user_id = ?'
              )
              .get(userId) as
              | {
                  credits_balance: number;
                  monthly_credits_allowance: number;
                  monthly_credits_used: number;
                  active_plan_id: string;
                  free_trial_used: number;
                }
              | undefined;
            const stAssets = db
              .prepare(
                `SELECT
                   COUNT(*) as total,
                   SUM(CASE WHEN status = 'unlocked' THEN 1 ELSE 0 END) as unlocked,
                   SUM(CASE WHEN download_consumed = 1 THEN 1 ELSE 0 END) as downloaded
                 FROM ai_studio_assets
                 WHERE user_id = ? AND deleted_at IS NULL`
              )
              .get(userId) as { total: number; unlocked: number | null; downloaded: number | null } | undefined;

            const permCredits = Number(stWallet?.credits_balance || 0);
            const monthlyRem = Math.max(
              0,
              Number(stWallet?.monthly_credits_allowance || 0) - Number(stWallet?.monthly_credits_used || 0)
            );
            const planLabel = stWallet?.active_plan_id && stWallet.active_plan_id !== 'free' ? stWallet.active_plan_id.toUpperCase() : 'Gratuit';
            const totalAssets = Number(stAssets?.total || 0);
            const unlockedAssets = Number(stAssets?.unlocked || 0);
            const trialStatus = stWallet?.free_trial_used
              ? 'utilisé'
              : `${aiStudioConfig?.freeTrialUnlocks ?? 1} déblocage(s) disponible(s)`;
            aiStudioUserSummary = `**${permCredits} crédit(s) permanent(s)**${
              monthlyRem > 0 ? ` + **${monthlyRem} cr. mensuels**` : ''
            } · Plan **${planLabel}** · Essai gratuit : **${trialStatus}** · **${totalAssets} création(s)** (${unlockedAssets} débloquée(s))`;
            liveLines.push(`• **Studio Créa** : ${aiStudioUserSummary}`);
          } catch {}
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
    liveDetailsSummary: liveLines.join('\n'),
    tierSummary,
    communitySummary,
    localCommerceSummary,
    aiStudioConfig,
    aiStudioUserSummary,
  };
}

type InferredChannel =
  | 'tiktok'
  | 'youtube'
  | 'whatsapp_status'
  | 'whatsapp_channel'
  | 'facebook'
  | 'instagram'
  | 'telegram'
  | 'web_partner'
  | null;

function mapMemoryChannelToInferred(ch?: string): InferredChannel {
  const c = normalizeText(ch || '');
  if (c.includes('tiktok')) return 'tiktok';
  if (c.includes('youtube')) return 'youtube';
  if (c.includes('chaine whatsapp')) return 'whatsapp_channel';
  if (c.includes('whatsapp')) return 'whatsapp_status';
  if (c.includes('instagram')) return 'instagram';
  if (c.includes('facebook')) return 'facebook';
  if (c.includes('telegram')) return 'telegram';
  if (c.includes('web')) return 'web_partner';
  return null;
}

/**
 * Extracts active channel or topic context from recent conversation turns AND persistent cross-session user memory
 * so follow-ups like "et le prix ?", "et pour les éditeurs ?", or returning days later stay grounded in prior context.
 */
function inferConversationContext(
  history: AdvisorMessage[],
  normalizedCurrentMsg: string,
  userMemory?: AdvisorUserMemory
): {
  channel: InferredChannel;
  priorTopic: string | null;
  isShortFollowUp: boolean;
  isAiStudioFollowUp: boolean;
} {
  const explicitTopicNamed =
    /(tiktok|youtube|whatsapp|facebook|instagram|telegram|web|agence|parrain|community|xp|certif|pioneer|hybride|cpd|forfait|appel|litige|pwa|crypto|admin|ai studio|retouche|detourage|mannequin|catalogue|filigrane|wan 2 1|flux|voix off|video 25d|local commerce|commerce local|vitrine|roas|affiche qr|comptoir|pack vitrine|affiliation locale|fallback web|wa-)/i.test(
      normalizedCurrentMsg
    );

  const isShortFollowUp =
    normalizedCurrentMsg.length <= 72 &&
    (/\b(et |ca |cela|pour ca|la dessus|le prix|quel prix|combien|et les editeurs|et pour moi|et comment|plus de details|explique|pareil|meme chose|pourquoi|et l agence|et l admin|et maintenant|suite|on continue|reprendre|en local|avec l ia|et la video|et l audio|telecharger|what about|how much)\b/i.test(
      normalizedCurrentMsg
    ) ||
      !explicitTopicNamed);

  if (!isShortFollowUp) {
    return {
      channel: null,
      priorTopic: userMemory?.lastDiscussedTopic || null,
      isShortFollowUp: false,
      isAiStudioFollowUp: false,
    };
  }

  const recentText = normalizeText(
    history
      .slice(-6)
      .map((m) => m.content)
      .join(' ')
  );

  const isAiStudioInRecent =
    /(ai studio|detourage|retouche|filigrane|mannequin|catalogue qr|wan 2 1|flux|voix off|video 25d|pinceau proteger|zero-perte|telechargement unique)/i.test(
      recentText
    ) || Boolean(userMemory?.lastDiscussedTopic?.startsWith('ai_studio'));

  let channel: InferredChannel = null;
  if (!isAiStudioInRecent) {
    if (
      recentText.includes('tiktok') ||
      recentText.includes('brief createur') ||
      recentText.includes('1er commentaire') ||
      recentText.includes('sticker png')
    ) {
      channel = 'tiktok';
    } else if (recentText.includes('youtube') || recentText.includes('power-boost')) {
      channel = 'youtube';
    } else if (recentText.includes('chaine whatsapp')) {
      channel = 'whatsapp_channel';
    } else if (recentText.includes('statut whatsapp') || recentText.includes('whatsapp')) {
      channel = 'whatsapp_status';
    } else if (recentText.includes('telegram')) {
      channel = 'telegram';
    } else if (recentText.includes('instagram')) {
      channel = 'instagram';
    } else if (recentText.includes('facebook')) {
      channel = 'facebook';
    } else if (recentText.includes('web partenaire') || recentText.includes('sites')) {
      channel = 'web_partner';
    } else if (userMemory?.preferredChannels?.[0]) {
      channel = mapMemoryChannelToInferred(userMemory.preferredChannels[0]);
    }
  }

  return {
    channel,
    priorTopic: userMemory?.lastDiscussedTopic || null,
    isShortFollowUp: true,
    isAiStudioFollowUp: isAiStudioInRecent,
  };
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
  userMemory?: AdvisorUserMemory;
}): AdvisorEvaluationResult {
  const rawMsg = input.userMessage.trim();
  const normalizedMsg = normalizeText(rawMsg);
  const role = (input.userRole || 'visitor').toLowerCase();
  const isAdvertiser = role === 'advertiser' || role === 'client';
  const isPublisher = role === 'publisher' || role === 'creator' || role === 'influencer';
  const isAgency = role === 'agency';
  const isAdmin = (ADMIN_ROLES as readonly string[]).includes(role);

  const ctx = inspectPlatformAndOwnContext(input.userId, role);
  const memory = input.userMemory;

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

  // 5. Greeting or Closing Courtesy (with cross-session memory continuity!)
  if (GREETING_REGEX.test(rawMsg)) {
    const blockerNote =
      ctx.userBlockers.length > 0
        ? `\n\n💡 **Point d'attention détecté sur votre compte :**\n• ${ctx.userBlockers[0]}`
        : '';
    const memorySummaryLine = memory ? formatMemorySummaryForPrompt(memory) : '';
    const memoryWelcomeNote =
      memory && memory.interactionCount > 0 && memorySummaryLine
        ? `\n\n🧠 **Mémoire active (nous avons déjà échangé ensemble) :**\n${memorySummaryLine}`
        : '';
    const greetingTips = searchDatabaseTips('', role, { limit: 2, allowAllPublicForBroadGuide: true });
    const greetingBadges = computeContextualBadges(role, greetingTips);
    if (memoryWelcomeNote) greetingBadges.unshift('Mémoire utilisateur active');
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
          ? "Mode supervision interne prêt. Je peux résumer les règles tarifaires, la conformité, les astuces publiées ou tester la base de connaissances."
          : "Je peux vous présenter le fonctionnement de WhatsAds, nos tarifs dès 1 000 vues et la manière dont vous pouvez gagner en tant qu'annonceur, éditeur ou agence.") +
        memoryWelcomeNote +
        blockerNote +
        "\n\nComment puis-je vous aider aujourd'hui ?",
      escalatedToHuman: false,
      confidenceScore: 0.9,
      matchedTopic: 'greeting',
      contextualBadges: greetingBadges.slice(0, 3),
      suggestedQuickActions: isPublisher
        ? [
            { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'primary' },
            { label: 'Astuces + modèles à copier', action: 'ask_tips_copy_kits', variant: 'secondary' },
            { label: 'Seuil de retrait MoMo', action: 'view_payout', variant: 'secondary' },
          ]
        : isAgency
        ? [
            { label: 'Ouvrir Astuces Agence', action: 'open_tips', variant: 'primary' },
            { label: 'Kit Prospection & ROI', action: 'ask_tips_copy_kits', variant: 'secondary' },
            { label: 'Ouvrir Clients & Plafonds', action: 'open_agency_clients', variant: 'secondary' },
          ]
        : isAdmin
        ? [
            { label: 'Ouvrir Studio Astuces Admin', action: 'open_admin_tips', variant: 'primary' },
            { label: 'Politique Anti-Monopole', action: 'ask_anti_monopoly', variant: 'secondary' },
            { label: 'Tarifs & Minimum 1 000 vues', action: 'view_pricing', variant: 'secondary' },
          ]
        : [
            { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'primary' },
            { label: 'Astuces + modèles à copier', action: 'ask_tips_copy_kits', variant: 'secondary' },
            { label: 'Lancer une campagne', action: 'open_builder', variant: 'secondary' },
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

  // 7. Follow-up conversational context (with persistent memory fallback) + Blocker diagnosis
  const followUp = inferConversationContext(input.conversationHistory, normalizedMsg, memory);

  if (
    BLOCKER_REGEX.test(rawMsg) &&
    !hasAny(normalizedMsg, [
      '1000',
      '1 000',
      'retrait',
      'retirer',
      'tiktok',
      'youtube',
      'vpn',
      'proxy',
      'devise',
      'pays x',
      'pays y',
      'appel',
      'contester',
      'ai studio',
      'filigrane',
      'detourage',
      'retouche',
      'wan 2 1',
      'telechargement',
      'telecharger',
      'audio',
      'musique',
      'jingle',
    ])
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
  const hasAiStudioKeywords =
    hasAny(normalizedMsg, [
      'ai studio',
      'studio ia',
      'detourage',
      'retouche',
      'shoot studio',
      'mannequin',
      'catalogue qr',
      'multi-articles',
      'filigrane',
      'wan 2 1',
      'flux',
      'voix off',
      'video 25d',
      'pinceau',
      'anti-halo',
      'bokeh',
      'jingle',
      '646',
      'cashback credit',
      'credit studio',
      'credits studio',
      'pack studio',
      'abonnement studio',
      'remix',
      'preserve',
      'fidelite produit',
    ]) ||
    (/\b(credits?|packs?|telecharger|telechargement|essai gratuit|starter|pro|local|interne)\b/i.test(normalizedMsg) &&
      hasAny(normalizedMsg, ['studio', 'visuel', 'decor', 'produit', 'video', 'audio', 'musique', 'prompt', 'image'])) ||
    followUp.isAiStudioFollowUp;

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

  const hasCampaignViewPricingKeywords = hasAny(normalizedMsg, ['1000', '1 000', 'cpm', 'cpv', 'cpc', 'cpl', 'cpa', 'cpd', 'vues']);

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
    ]) ||
    (normalizedMsg.includes('storyboard') && !hasAiStudioKeywords && !hasAny(normalizedMsg, ['3 plans', 'xfade', 'video ia', 'multi-scenes']));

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
    !hasAiStudioKeywords &&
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
      build: () => {
        const waTipQuery = isPublisher
          ? 'statut whatsapp 3 pour 1 heures forte audience capture'
          : 'message pre rempli whatsapp moins 5 minutes';
        const waTips = searchDatabaseTips(waTipQuery, role, { limit: 2, preferTemplates: true });
        const kit = buildTipTemplatesAndActions(role, waTips);
        return {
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
          contextualBadges: kit.contextualBadges,
          copyableTemplates: kit.copyableTemplates,
          suggestedQuickActions: isPublisher
            ? [
                { label: 'Règles de capture WhatsApp', action: 'proof_rules', variant: 'secondary' },
                { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'primary' },
                { label: 'Seuil de retrait Mobile Money', action: 'view_payout', variant: 'secondary' },
              ]
            : [
                { label: 'Créer une campagne Statut', action: 'open_builder', variant: 'primary' },
                { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'secondary' },
                { label: 'Calculer mon budget', action: 'view_pricing', variant: 'secondary' },
              ],
        };
      },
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
  if (isAskingPricing && !(hasAiStudioKeywords && !hasCampaignViewPricingKeywords)) {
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
    !hasAiStudioKeywords &&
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
          "• **Cerveau métier connecté** : Le conseiller s'appuie sur la base de connaissances officielle (enrichie en continu par l'admin via textes, PDF, Word, Excel et notes audio), la matrice tarifaire en direct (min. **1 000 vues** CPV/CPM), la configuration live de Studio Créa, le contexte exact de votre rôle et le diagnostic de votre propre compte.\n" +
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
          "**Comment fonctionne WhatsAds en 3 étapes simples (+ Studio Créa intégré) :**\n\n" +
          "1. **Côté Annonceur / Agence** : Vous configurez votre campagne (WhatsApp, TikTok, YouTube, Instagram, Facebook, Telegram ou Web), vous ciblez votre pays/ville et votre budget est bloqué sous **séquestre (escrow)**. Besoin de visuels ou vidéos ? **WhatsAds Studio Créa** vous permet de créer, détourer, retoucher (Local ou IA FLUX), monter un catalogue QR ou une vidéo 2.5D/Wan 2.1 directement depuis l'atelier intégré.\n" +
          "2. **Côté Éditeur / Créateur** : Les créateurs et médias qualifiés de la zone publient votre annonce officielle avec lien traçable WhatsAds sur leurs statuts, vidéos, chaînes ou sites.\n" +
          "3. **Vérification & Paiement automatique** : WhatsAds vérifie la conformité des diffusions et clics, protège votre budget contre la fraude, puis crédite les éditeurs (retrait Mobile Money dès **500 FCFA** Pioneer 100 / **2 500 FCFA** standard).",
        escalatedToHuman: false,
        confidenceScore: 0.95,
        matchedTopic: 'how_whatsads_works',
        suggestedQuickActions: [
          { label: 'Découvrir Studio Créa', action: 'ask_ai_studio', prompt: 'Comment fonctionne Studio Créa et ses différents onglets ?' },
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
      build: () => {
        const agencyTips = searchDatabaseTips(rawMsg, isAgency ? 'agency' : role, { limit: 2, preferTemplates: true });
        const kit = buildTipTemplatesAndActions(isAgency ? 'agency' : role, agencyTips);
        return {
          reply:
            "**Espace Agence & Gestion Multi-Marques WhatsAds :**\n\n" +
            "• **Portefeuille centralisé & Sous-comptes** : Créez les fiches de vos clients annonceurs, fixez des plafonds budgétaires (`budget_cap_minor`) avec alertes 80 % / 100 % (campagnes CPV/CPM dès 1 000 vues) et générez des **rapports publics certifiés en marque blanche** sans exposer vos marges.\n" +
            "• **ROI, Anti-Fraude & A/B Testing 80/20** : Démontrez les clics bots/VPN filtrés à 0 F dans le Cockpit Spectateurs, lancez 2 variantes créatives automatiques et branchez le suivi CAPI / postback.\n" +
            "• **Honoraires bps & Délégation sécurisée** : Automatisez vos commissions bps et factures mensuelles groupées tout en cloisonnant les comptes TikTok/YouTube/Meta de chaque client.",
          escalatedToHuman: false,
          confidenceScore: 0.94,
          matchedTopic: 'agency_guide',
          contextualBadges: kit.contextualBadges,
          copyableTemplates: kit.copyableTemplates,
          suggestedQuickActions: isAgency
            ? [
                { label: 'Ouvrir Clients & Plafonds', action: 'open_agency_clients', variant: 'primary' },
                { label: 'Ouvrir Spectateurs & Trafic', action: 'open_agency_spectators', variant: 'secondary' },
                { label: 'Ouvrir Factures', action: 'open_agency_invoices', variant: 'secondary' },
                { label: 'Ouvrir Astuces Agence', action: 'open_tips', variant: 'secondary' },
              ]
            : [
                { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'primary' },
                { label: 'Tarifs 1 000 vues min', action: 'view_pricing', variant: 'secondary' },
              ],
        };
      },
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
      build: () => {
        const pubTips = searchDatabaseTips(rawMsg, 'publisher', { limit: 2, preferTemplates: true });
        const kit = buildTipTemplatesAndActions(role, pubTips);
        return {
          reply:
            "**Coaching Créateur : Valider vos Preuves & Maximiser vos Gains :**\n\n" +
            "1. **Respectez l'attente optimale & les créneaux forts** : Laissez votre statut actif **20h à 24h** et publiez aux heures de pointe (**7h30–9h**, **12h30–14h**, **19h30–22h**) en appliquant la **règle du 3 pour 1**.\n" +
            "2. **Netteté & Intégrité** : Envoyez toujours des captures originales, non rognées et non retouchées montrant clairement le compteur de vues.\n" +
            "3. **Sonde Quartier `/c/...` & Calibrage** : Certifiez vos quartiers dans **Mes Audiences** pour accéder aux campagnes géolocalisées premium.\n" +
            "4. **Multi-canaux & Amis** : 0 canal activé = 0 annonce sur ce canal. Connectez tous vos réseaux (WhatsApp, TikTok, Chaîne WhatsApp, YouTube, Instagram, Facebook) dans l'onglet **Canaux**.",
          escalatedToHuman: false,
          confidenceScore: 0.95,
          matchedTopic: 'publisher_coaching',
          contextualBadges: kit.contextualBadges,
          copyableTemplates: kit.copyableTemplates,
          suggestedQuickActions: isPublisher
            ? [
                { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'primary' },
                { label: 'Ouvrir Mes Audiences (/c/...)', action: 'open_publisher_contacts', variant: 'secondary' },
                { label: 'Ouvrir Mes Canaux', action: 'open_channels', variant: 'secondary' },
              ]
            : [{ label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'primary' }],
        };
      },
    });
  }

  // Intent P: CMO Marketing & Channel Strategy Coach (ONLY when user asks to compare/choose channels)
  if (isAskingStrategyComparison) {
    candidates.push({
      topic: 'marketing_coaching',
      score: 8,
      build: () => {
        const mktTips = searchDatabaseTips('conversion whatsapp visuel 9:16 ab testing', role, { limit: 2, preferTemplates: true });
        const kit = buildTipTemplatesAndActions(role, mktTips);
        return {
          reply:
            "**Stratégie Marketing WhatsAds — Choisir le Meilleur Levier :**\n\n" +
            "• **WhatsApp Status & Chaînes WhatsApp** : Le roi de la **conversion directe** (e-commerce, restauration, mode, services locaux) grâce à la recommandation par des contacts de confiance.\n" +
            "• **TikTok & Instagram Reels** : Le meilleur format pour la **viralité rapide** auprès des 18–35 ans (vidéo courte 15–30s avec lien bio/QR).\n" +
            "• **YouTube & Facebook** : Idéal pour la **crédibilité, le B2B, l'immobilier et les formations** (vues qualifiées, abonnés et leads durables).\n" +
            "• **Telegram & Web Partenaire** : Parfait pour les communautés tech, finance, offres éducatives et trafic continu.\n\n" +
            "🎯 *Recommandation d'expert :* Activez le message pré-rempli WhatsApp, répondez en **moins de 5 minutes**, testez **2 visuels (A/B 80/20)** et démarrez avec au moins **1 000 vues garanties** (CPV/CPM).",
          escalatedToHuman: false,
          confidenceScore: 0.93,
          matchedTopic: 'marketing_coaching',
          contextualBadges: kit.contextualBadges,
          copyableTemplates: kit.copyableTemplates,
          suggestedQuickActions: [
            { label: 'Lancer une campagne', action: 'open_builder', variant: 'primary' },
            { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'secondary' },
            { label: 'Estimer mon budget', action: 'view_pricing', variant: 'secondary' },
          ],
        };
      },
    });
  }

  // Intent Q: Dynamic Database Guides & Tips (tips_and_tricks + 5-Chapter Role Guides)
  const asksForRoleGuideOverview = hasAny(normalizedMsg, [
    'guide complet',
    'guide editeur',
    'guide de l editeur',
    'guide annonceur',
    'guide de l annonceur',
    'guide des annonceurs',
    'guide agence',
    'guide de l agence',
    'guide officiel',
    'chapitres',
    'chapitre 1',
    'chapitre 2',
    'chapitre 3',
    'chapitre 4',
    'chapitre 5',
  ]);

  const asksTipsOrGuideContent =
    asksForRoleGuideOverview ||
    hasAny(normalizedMsg, [
      'astuce',
      'bonne pratique',
      'bonnes pratiques',
      'conseil',
      '3 pour 1',
      '3 statuts',
      'mur de pub',
      'liste de rappel',
      'enregistrement mutuel',
      'heures de forte',
      'heure forte',
      '7h30',
      '12h30',
      '19h30',
      'reponse automatique',
      'whatsapp business',
      'sonde quartier',
      'modele a copier',
      'modele de prompt',
      'modeles de prompt',
      'copier-coller',
      'copier coller',
      'kit express',
      'script',
      'visuel 9:16',
      '9:16',
      'a/b testing',
      'ab testing',
      '80/20',
      'jours de paie',
      'fin de semaine',
      'repondre en moins de 5',
      'moins de 5 min',
      'catalogue whatsapp',
      'message pre-rempli',
      'message prerempli',
      'budget_cap_minor',
      'plafond budgetaire',
      'capi',
      'postback',
      'marque blanche',
      'pack mensuel',
      'community manager',
      'temps forts',
      'spectateurs',
      'prospection',
      'augmenter mes vues',
      'plus de vues',
      'booster mes vues',
      'multiplier mes clients',
      'convertir plus',
    ]);

  const asksForBillingGuide = hasAny(normalizedMsg, [
    'modeles de facturation',
    'modele de facturation',
    'guide de facturation',
    'guide facturation',
    '8 modeles',
    'huit modeles',
  ]);

  const asksForCopyKit =
    !asksForBillingGuide &&
    (hasAny(normalizedMsg, [
      'modele a copier',
      'modele de message',
      'modele de prompt',
      'modeles de prompt',
      'modele whatsapp',
      'modele de brief',
      'modele prospection',
      'copier',
      'script',
      'kit',
      'message pre-rempli',
      'message prerempli',
      'reponse auto',
      'liste de rappel',
      'memo express',
      'prospection',
      '6 astuces',
      '5 astuces',
      'prompt',
    ]) ||
      (normalizedMsg.includes('modele') &&
        !hasAny(normalizedMsg, ['facturation', 'cpv', 'cpm', 'cpc', 'cpl', 'cpa', 'cpd', 'forfait', 'hybride'])));

  const dbTipHits = searchDatabaseTips(rawMsg, role, {
    limit: 3,
    preferTemplates: asksForCopyKit,
    allowAllPublicForBroadGuide: asksTipsOrGuideContent,
  });

  if (
    !asksForBillingGuide &&
    (asksForRoleGuideOverview ||
      (dbTipHits.length > 0 &&
        (asksTipsOrGuideContent ||
          asksForCopyKit ||
          (dbTipHits[0].score >= 10 &&
            !isAskingPricing &&
            !isAskingAntiMonopoly &&
            !isAskingCrossBorderOrVpn &&
            !isAskingCampaignStop &&
            !hasAiStudioKeywords))))
  ) {
    const topTipScore = dbTipHits[0]?.score ?? 12;
    const intentScore =
      asksForRoleGuideOverview
        ? 26
        : asksTipsOrGuideContent || asksForCopyKit
        ? 15 + Math.min(18, topTipScore * 1.4)
        : Math.min(11, topTipScore);
    candidates.push({
      topic: 'tips_and_guides_db',
      score: intentScore,
      build: () => {
        const kit = buildTipTemplatesAndActions(role, dbTipHits);
        const nowMs = Date.now();
        const roleHeading = isPublisher
          ? 'Guide Éditeur & Bonnes Pratiques WhatsAds'
          : isAgency
          ? 'Guide Agence & Community Managers WhatsAds'
          : isAdvertiser
          ? 'Guide Annonceur & Conversion WhatsAds'
          : 'Guides & Bonnes Pratiques WhatsAds';

        const chaptersOverview = asksForRoleGuideOverview
          ? "**Sommaire des 5 Chapitres Officiels du Guide :**\n" +
            "• **Chapitre 1 — Vue globale & Rôle :** " +
            (isPublisher
              ? "Sélection des missions, captures P3 originales, Community XP et retraits Mobile Money.\n"
              : isAgency
              ? "Portefeuille multi-clients isolé (`budget_cap_minor`), mandats OAuth cloisonnés et rapports marque blanche.\n"
              : "Création guidée sur 8 canaux (dont **Studio Créa**), budget protégé sous **séquestre #ESC**, Arrêt 1 clic et attribution `+1 client`.\n") +
            "• **Chapitre 2 — TikTok (Relais vs UGC & Commentaires) :** Vidéo prête vs Brief Créateur UGC (Storyboard 3 scènes, Brouillon 24h) et code épinglé en 1er commentaire.\n" +
            `• **Chapitre 3 — YouTube, WhatsApp & 8 Canaux :** YouTube Power-Boost (CPV ≥ ${ctx.ytMinWatchSeconds}s + verrou ${ctx.ytRetentionDays}j), Statut WhatsApp 20h–24h, Chaînes, Meta, Telegram & Web.\n` +
            "• **Chapitre 4 — Tracking `/t/...`, Paiements & Conseiller Intégré :** Filtrage anti-VPN/bots à 0 F, Pont WhatsApp, dépôts/retraits sécurisés et assistance 24/7.\n" +
            "• **Chapitre 5 — Studio Créa (8 Onglets · Moteur Interne & IA) :** *Retouche & Décor* (**Local** 0 cr. Pinceaux Vert/Rouge vs **IA FLUX**), *Prompt* (Gemini), *Mannequinat*, *Templates 7 Couleurs/Remix*, *Catalogues QR* (2–6 produits), *646+ Musiques & Voix Off* (Micro 0 cr./TTS), *Vidéo 2.5D / Storyboard / Wan 2.1*, et *Téléchargement HD 1×* post-publication.\n\n"
          : '';

        const formattedTips = dbTipHits
          .map((tip, idx) => {
            const catLabel = (TIP_CATEGORY_META[tip.category] || TIP_CATEGORY_META.general).label;
            const prioTag = isTipPriorityActiveServer(tip.pinnedPriorityUntil, nowMs) ? '✨ NOUVEAU ÉPINGLÉ 24H · ' : '';
            const badgeStr = tip.badgeLabel ? ` [${tip.badgeLabel}]` : '';
            return `${idx + 1}. **${prioTag}${tip.title}** *(${catLabel}${badgeStr})*\n${tip.bodyText}`;
          })
          .join('\n\n');

        const copyHintLine =
          kit.copyableTemplates.length > 0
            ? '\n\n📋 *Modèle(s) prêt(s) à copier-coller ci-dessous en 1 clic !*'
            : '';

        const guideActions: AdvisorQuickAction[] = asksForRoleGuideOverview
          ? ([
              { label: 'Ouvrir le Guide Complet (5 chapitres)', action: 'open_role_guide', variant: 'primary' as const },
              ...kit.quickActions.filter((a) => a.action !== 'open_role_guide'),
            ] as AdvisorQuickAction[]).slice(0, 4)
          : kit.quickActions;

        return {
          reply:
            `**${roleHeading} (En direct de notre base officielle) :**\n\n` +
            chaptersOverview +
            (formattedTips ? (asksForRoleGuideOverview ? `**Astuces associées à votre demande :**\n\n${formattedTips}` : formattedTips) : '') +
            copyHintLine,
          escalatedToHuman: false,
          confidenceScore: Math.min(0.98, 0.8 + topTipScore * 0.02),
          matchedTopic: asksForRoleGuideOverview ? 'role_guide_and_tips' : `tips:${dbTipHits[0].category}`,
          contextualBadges: kit.contextualBadges,
          copyableTemplates: kit.copyableTemplates,
          suggestedQuickActions: guideActions,
        };
      },
    });
  }

  // Intent R1: Live Personal Account Status ("Où en est ma campagne / mon retrait / mon compte / mes preuves ?")
  if (
    hasAny(normalizedMsg, [
      'ou en est',
      'mon compte',
      'ma situation',
      'mes campagnes',
      'ma campagne',
      'mes retraits',
      'mon retrait',
      'mon solde',
      'mes gains',
      'mes missions',
      'mon statut actuel',
      'verifier mon compte',
      'etat de mon compte',
      'my status',
      'my campaign',
      'my balance',
    ])
  ) {
    candidates.push({
      topic: 'my_live_status',
      score: 18,
      build: () => {
        if (!input.userId || input.userId.startsWith('visitor_')) {
          return {
            reply:
              "Vous êtes actuellement en **mode Visiteur**. Connectez-vous à votre compte WhatsAds pour que j'inspecte en direct votre solde, vos campagnes, vos missions, votre niveau Community XP et vos demandes de retrait !",
            escalatedToHuman: false,
            confidenceScore: 0.95,
            matchedTopic: 'my_live_status',
            suggestedQuickActions: [
              { label: 'Comment fonctionne WhatsAds ?', action: 'open_tips' },
              { label: 'Voir les tarifs', action: 'view_pricing' },
            ],
          };
        }
        const details = ctx.liveDetailsSummary || ctx.ownSummary || 'Compte actif et opérationnel.';
        const blockersPart =
          ctx.userBlockers.length > 0
            ? `\n\n⚠️ **Points d'attention immédiats :**\n${ctx.userBlockers.map((b) => `• ${b}`).join('\n')}`
            : '\n\n✅ **Aucun blocage critique détecté sur votre compte.**';
        const tipsPart = ctx.userTips.length > 0 ? `\n\n💡 **Recommandation :** ${ctx.userTips[0]}` : '';
        return {
          reply:
            `**État en Direct de Votre Espace (${input.userName || 'Partenaire'}) :**\n\n` +
            `${details}${blockersPart}${tipsPart}`,
          escalatedToHuman: false,
          confidenceScore: 0.98,
          matchedTopic: 'my_live_status',
          suggestedQuickActions: isPublisher
            ? [
                { label: 'Ouvrir Portefeuille & Gains', action: 'open_wallet', variant: 'primary' },
                { label: 'Ouvrir Mes Canaux', action: 'open_channels', variant: 'secondary' },
                { label: 'Ouvrir Community & XP', action: 'open_community', variant: 'secondary' },
              ]
            : [
                { label: 'Ouvrir Mon Portefeuille', action: 'open_wallet', variant: 'primary' },
                { label: 'Ouvrir Studio Créa', action: 'open_ai_studio', variant: 'secondary' },
                { label: 'Lancer une campagne', action: 'open_builder', variant: 'secondary' },
              ],
        };
      },
    });
  }

  // Intent R2: WhatsAds Community, XP, Levels, Challenges, Rewards & Certifications
  if (
    hasAny(normalizedMsg, [
      'community',
      'communaute',
      'xp',
      'defi',
      'defis',
      'recompense',
      'recompenses',
      'certification',
      'certifications',
      'badge',
      'streak',
      'serie hebdo',
      'classement',
      'leaderboard',
      'bronze',
      'silver',
      'gold',
      'platinum',
      'legend',
      'retrait gratuit',
      'boost marketplace',
    ])
  ) {
    const score =
      countMatches(normalizedMsg, [
        'community',
        'communaute',
        'xp',
        'defi',
        'recompense',
        'certification',
        'classement',
        'leaderboard',
        'streak',
        'retrait gratuit',
      ]) *
        4 +
      4;
    candidates.push({
      topic: 'community_xp_certifs',
      score,
      build: () => ({
        reply:
          "**WhatsAds Community, XP, Défis, Récompenses & Certifications :**\n\n" +
          "1. **Points XP & Niveaux** : Chaque action régulière (missions validées, campagnes conformes, séries hebdomadaires *streaks*, parrainages et quiz réussis) vous fait gagner des **XP** et grimper à travers 5 paliers : **Bronze → Silver → Gold → Platinum → Legend**.\n" +
          "2. **Défis (Challenges)** : Réclamez vos défis hebdomadaires, mensuels ou permanents dans l'onglet **Community & XP** pour obtenir des XP et bonus.\n" +
          "3. **Boutique de Récompenses** : Échangez vos XP contre des avantages concrets : **Boost de visibilité Marketplace**, **Retraits gratuits sans frais**, **Réduction de commission (bps)** ou **Bonus portefeuille**.\n" +
          "4. **Certifications officielles** : Passez les quiz certifiants (score requis ≥ **75 %**) pour décrocher votre code certificat officiel et gagner **+150 XP**." +
          (ctx.communitySummary ? `\n\n🏆 **Votre progression actuelle :** ${ctx.communitySummary}` : ''),
        escalatedToHuman: false,
        confidenceScore: 0.97,
        matchedTopic: 'community_xp_certifs',
        suggestedQuickActions: [
          { label: 'Ouvrir Community & XP', action: 'open_community', variant: 'primary' },
          { label: 'Voir mes défis & certifs', action: 'check_my_status', prompt: 'Où en est mon compte actuellement ?' },
        ],
      }),
    });
  }

  // Intent R2b: Local Commerce Hub (Vitrines & Commerce Local, ROAS [WA-XXXX], QR A5/A4, Web Fallback, Affiliation Locale)
  if (
    hasAny(normalizedMsg, [
      'local commerce',
      'commerce local',
      'vitrine',
      'vitrines',
      'boutique locale',
      'roas',
      'wa-xxxx',
      'code wa',
      'pack vitrine',
      'affiche qr',
      'qr comptoir',
      'a5',
      'a4',
      'fallback web',
      'visibilite bonus',
      'affiliation locale',
      'recommander une vitrine',
      'booster ce produit',
      'booster produit',
      'concurrence social',
      'difference entre local commerce',
    ])
  ) {
    const score =
      countMatches(normalizedMsg, [
        'local commerce',
        'commerce local',
        'vitrine',
        'roas',
        'wa-xxxx',
        'affiche qr',
        'comptoir',
        'fallback web',
        'affiliation locale',
        'booster produit',
        'concurrence',
      ]) *
        4 +
      6;
    const isPub = role === 'publisher';
    const isAg = role === 'agency';
    candidates.push({
      topic: 'local_commerce_hub',
      score,
      build: () => ({
        reply:
          "**Vitrines & Commerce Local — Le Hub de Conversion WhatsAds :**\n\n" +
          "1. **Aucune concurrence avec les campagnes Social ou Sites Web** : les **Campagnes Social & Sites Web** assurent l'**Acquisition**. **Vitrines & Commerce Local** (accessible depuis le menu latéral Annonceur & Agence) assure la **Conversion** avec un **aperçu en direct responsive (Mobile / Desktop)** visible pendant la création.\n" +
          "2. **Produits phares, Options & Livraison dès la création** : ajoutez vos premiers articles dès le formulaire (prix, prix barré promo, mini-description, photo via bouton **Média** / Studio Créa, délai propre, mise en avant ★ et **options/variantes** comme Taille ou Couleur), plus vos règles **Livraison / Retrait sur place** (frais et seuil de livraison offerte).\n" +
          "3. **Vitrine publique hybride + Mini-Panier WhatsApp** : vos clients profitent d'une **Sélection en direct** horizontale, d'un catalogue filtrable/recherchable, de choix d'options en 1 tap et d'un **Mini-Panier WhatsApp** calculant automatiquement sous-total, livraison ou retrait avant l'envoi du message pré-rempli.\n" +
          "4. **Boucle ROAS fermée `[WA-XXXX]` & Carte des Visites** : chaque commande génère un code `[WA-XXXX]`. Après confirmation en 1 clic, WhatsAds calcule le **ROAS réel** par campagne et affiche tout le trafic dans **Carte des Visites → Vitrines Locales** (Annonceur, Agence par client, Admin global, et Éditeur filtré sur `?ref=PUB-XXXXXX`).\n" +
          "5. **Boost produit (`+ Social` / `+ Web`), Pack QR A5/A4 & Affiliation confidentielle** : boostez un produit précis (`?product=<id>`), imprimez l'affiche comptoir, ou activez l'affiliation (**manuel validé** ou **auto via portefeuille**). Le taux de commission est affiché **uniquement dans la carte vitrine chez l'éditeur** (jamais sur l'aperçu ni sur la vitrine publique)." +
          (isAg
            ? "\n\n🏢 **Astuce Agence :** passez par **Vitrines & Local** dans la barre latérale pour créer avec aperçu live la vitrine d'un **sous-client** (`clientId`), paramétrer ses produits/options/livraison et suivre son ROAS."
            : isPub
              ? "\n\n💰 **Astuce Éditeur :** ouvrez **Mes Canaux → Affiliation Locale** pour voir vos cartes vitrines (avec taux global et spéciaux par produit), copier votre lien `?ref=PUB-XXXXXX`, suivre vos vues/clics/ventes/commissions et cliquer sur **Carte de mon trafic**."
              : "\n\n🧭 **Guide intégré :** suivez le guide interactif en 4 étapes dans **Vitrines & Local** et le **Chapitre 7 du Guide par rôle**.") +
          (ctx.localCommerceSummary ? `\n\n🛍️ **Vos données locales en direct :** ${ctx.localCommerceSummary}` : ''),
        escalatedToHuman: false,
        confidenceScore: 0.98,
        matchedTopic: 'local_commerce_hub',
        suggestedQuickActions: isPub
          ? [
              { label: 'Ouvrir Mes Canaux (Affiliation)', action: 'open_local_commerce', variant: 'primary' },
              { label: 'Voir le Guide (Chap. 7)', action: 'open_role_guide', variant: 'secondary' },
            ]
          : [
              { label: 'Ouvrir Vitrines & Local', action: 'open_local_commerce', variant: 'primary' },
              { label: 'Guide par rôle (Chap. 7)', action: 'open_role_guide', variant: 'secondary' },
            ],
      }),
    });
  }

  // Intent R3: Publisher Tiers (Standard, Pioneer 100, Certifié, Élite, Influenceur)
  if (
    hasAny(normalizedMsg, [
      'palier',
      'paliers',
      'pioneer',
      'pionnier',
      'influenceur',
      'elite',
      'grade',
      'monter de niveau',
      'statut editeur',
      'creator tier',
    ]) &&
    !hasAny(normalizedMsg, ['retrait', 'retirer', 'momo', 'wave'])
  ) {
    candidates.push({
      topic: 'publisher_tiers_status',
      score: 16,
      build: () => ({
        reply:
          "**Les Paliers & Statuts Éditeurs WhatsAds :**\n\n" +
          "1. **Standard** : Palier d'accès dès l'inscription et la connexion d'au moins 1 canal (seuil de retrait standard : **2 500 FCFA**).\n" +
          "2. **Pioneer 100** : Statut privilégié des créateurs pionniers avec seuil de retrait abaissé à **500 FCFA** et priorisation sur les lancements.\n" +
          "3. **Créateur Certifié** : Débloqué après calibrage de votre audience (`/c/...`), vérification de votre identité mobile et maintien d'un **Score de Confiance** sain.\n" +
          "4. **Élite & Influenceur** : Débloque des rémunérations par vue/action plus élevées, l'accès prioritaire aux campagnes de grandes marques / agences et des invitations dédiées (demande possible depuis votre profil Éditeur)." +
          (ctx.tierSummary ? `\n\n🏅 **Votre statut actuel :** ${ctx.tierSummary}` : ''),
        escalatedToHuman: false,
        confidenceScore: 0.96,
        matchedTopic: 'publisher_tiers_status',
        suggestedQuickActions: isPublisher
          ? [
              { label: 'Ouvrir Mes Audiences (/c/...)', action: 'open_publisher_contacts', variant: 'primary' },
              { label: 'Ouvrir Community & XP', action: 'open_community', variant: 'secondary' },
            ]
          : [{ label: 'Consulter le Guide Rôles', action: 'open_guide' }],
      }),
    });
  }

  // Intent R4: Detailed 8 Billing Models + HYBRIDE + CPD + FORFAIT + S2S Postbacks / CAPI
  if (
    hasAny(normalizedMsg, [
      '8 modeles',
      'huit modeles',
      'modeles de facturation',
      'hybride',
      'forfait',
      'cpd',
      'cpl',
      'cpa',
      's2s',
      'postback',
      'capi',
      'webhook conversion',
      'difference entre',
      'quel modele choisir',
    ]) ||
    (normalizedMsg.includes('modele') && hasAny(normalizedMsg, ['facturation', 'campagne', 'choisir', 'cpv', 'cpc', 'forfait']))
  ) {
    const score =
      countMatches(normalizedMsg, [
        '8 modeles',
        'modeles de facturation',
        'hybride',
        'forfait',
        'cpd',
        'cpl',
        'cpa',
        's2s',
        'postback',
        'capi',
      ]) *
        4 +
      5;
    candidates.push({
      topic: 'billing_models_8',
      score,
      build: () => ({
        reply:
          "**Les 8 Modèles de Facturation Officiels WhatsAds & Tracking S2S/CAPI :**\n\n" +
          `1. **CPV** *(Coût Par Vue)* & **CPM** *(Coût Pour 1 000 Vues)* : Minimum strict **1 000 vues documentées** (plancher **${ctx.minXofCpv} FCFA/vue** soit **${formatFr(ctx.minXofCpm)} FCFA/1 000 vues**). Idéal pour notoriété & reach massif.\n` +
          "2. **CPC** *(Coût Par Clic)* : Vous payez uniquement chaque clic humain unique et vérifié sur votre lien `/t/...` ou QR.\n" +
          "3. **CPL** *(Coût Par Lead)* : Facturation par prospect qualifié (formulaire ou message WhatsApp/S2S validé).\n" +
          "4. **CPA** *(Coût Par Action / Vente)* : Facturation uniquement lorsqu'une vente ou action finale est confirmée via **Postback S2S / CAPI** ou attribution certifiée.\n" +
          "5. **CPD** *(Coût Par Jour)* : Réservation à la journée de diffusion garantie (idéal pour répartir une visibilité sur 7 jours exacts).\n" +
          "6. **FORFAIT** : Montant fixe négocié par publication/créateur (0h d'attente anti-monopole, allocation dédiée).\n" +
          "7. **HYBRIDE** : Combine une **part fixe garantie** (pour motiver le créateur) + une **prime variable à la performance** (clics/leads/ventes).\n\n" +
          "🔗 **Suivi S2S Postback / CAPI** : Depuis votre espace Annonceur/Agence, configurez votre URL de postback serveur-à-serveur sécurisée par signature HMAC pour valider automatiquement vos leads CPL et ventes CPA.",
        escalatedToHuman: false,
        confidenceScore: 0.97,
        matchedTopic: 'billing_models_8',
        suggestedQuickActions: [
          { label: 'Ouvrir Guide Facturation', action: 'open_billing_guide', variant: 'primary' },
          { label: 'Créer une campagne', action: 'open_builder', variant: 'secondary' },
        ],
      }),
    });
  }

  // Intent R5: WORTH Proof Verification, Decisions D/E/F, Appeals & Mobile CGNAT Shield
  if (
    hasAny(normalizedMsg, [
      'contester',
      'appel',
      'recours',
      'decision d',
      'decision e',
      'decision f',
      'preuve gelee',
      'preuve en attente',
      'capture rejetee',
      'pourquoi ma capture',
      'cgnat',
      'meme reseau',
      'operateur mobile',
      'double clic',
      'rejet preuve',
    ])
  ) {
    candidates.push({
      topic: 'proof_verification_and_appeals',
      score: 18,
      build: () => {
        if (isAdmin) {
          return {
            reply:
              "**Référentiel Admin — Contrôle Preuves (Décisions A–F), Appels & Tracking Mobile CGNAT :**\n\n" +
              "• **Décisions A / B / C** : Validation automatique ou contrôlée de la preuve (P1–P4) avec règlement ledger immédiat.\n" +
              "• **Décisions D / E** : Gel préventif sous `worth_cases` (revue manuelle nécessaire : incohérence partielle, faible netteté ou signal modéré) — l'admin tranche dans **WhatsAds Control Room**.\n" +
              "• **Décision F** : Rejet formel avec motif public transparent (`public_reason`), conservation d'intégrité dans `worth_audit_logs` et libération du reliquat escrow.\n" +
              "• **Protection CGNAT Opérateurs Africains (`tracking_events.device_sig_hash`)** : La déduplication des clics ne repose plus uniquement sur IP+UA (qui provoquerait des faux doublons en CGNAT opérateur) mais combine `device_sig_hash` / cookie visiteur + fenêtre temporelle, tout en journalisant les replays à faible gravité par groupement `group_key`.",
            escalatedToHuman: false,
            confidenceScore: 0.98,
            matchedTopic: 'proof_verification_and_appeals',
          };
        }
        return {
          reply:
            "**Vérification des Preuves, Recours & Protection des Clics Mobiles :**\n\n" +
            "1. **Décision transparente sur chaque preuve** : Selon la qualité et la conformité de votre soumission, une preuve est soit **validée immédiatement**, soit **mise en revue humaine temporaire**, soit **refusée avec un motif clair** affiché sur votre mission.\n" +
            "2. **Contester ou ouvrir un recours** : Si vous estimez qu'un rejet ou une retenue est injustifié, conservez votre capture/vidéo d'origine intacte et demandez une révision directe depuis le dossier de la mission — ou dites-moi **« Parler à un humain »** avec le titre de la campagne.\n" +
            "3. **Respect des vrais contacts mobiles** : WhatsAds distingue précisément les vrais abonnés partageant un même réseau mobile opérateur afin que chaque clic authentique de vos contacts soit bien comptabilisé.",
          escalatedToHuman: false,
          confidenceScore: 0.96,
          matchedTopic: 'proof_verification_and_appeals',
          suggestedQuickActions: [
            { label: 'Vérifier mon statut actuel', action: 'check_my_status', prompt: 'Où en est mon compte actuellement ?', variant: 'primary' },
            { label: 'Parler à un conseiller humain', action: 'call_human', variant: 'secondary' },
          ],
        };
      },
    });
  }

  // Intent R6: PWA Installation, Web Push Notifications & Crypto / WalletConnect
  if (
    hasAny(normalizedMsg, [
      'pwa',
      'installer application',
      'installer l appli',
      'application mobile',
      'android',
      'iphone',
      'ios',
      'ecran d accueil',
      'notification push',
      'web push',
      'crypto',
      'usdt',
      'walletconnect',
      'metamask',
      'blockchain',
    ])
  ) {
    candidates.push({
      topic: 'pwa_push_and_crypto',
      score: 15,
      build: () => ({
        reply:
          "**Application Mobile (PWA), Notifications Push & Paiements Crypto :**\n\n" +
          "• **Installer WhatsAds comme App (Android / iOS / PC)** : WhatsAds est une **Progressive Web App (PWA)** complète. Sur Chrome/Edge ou Safari iOS (« Partager → Sur l'écran d'accueil »), installez l'icône WhatsAds en 2 secondes sans passer par un store.\n" +
          "• **Notifications Web Push temps réel** : Activez les notifications push dans l'onglet **Sécurité / Préférences** pour recevoir instantanément les Flash Briefs, validations de campagnes et alertes de paiement.\n" +
          "• **Crypto & WalletConnect** : La disponibilité des règlements crypto dépend strictement de la réglementation de votre pays de facturation (`countries_compliance`) affichée dans votre Portefeuille.",
        escalatedToHuman: false,
        confidenceScore: 0.95,
        matchedTopic: 'pwa_push_and_crypto',
        suggestedQuickActions: [
          { label: 'Ouvrir Mon Portefeuille', action: 'open_wallet', variant: 'primary' },
          { label: 'Ouvrir Sécurité & Notifications', action: 'open_security', variant: 'secondary' },
        ],
      }),
    });
  }

  // Intent R7: Admin Back-Office Supervision Guide
  if (
    isAdmin &&
    !hasAiStudioKeywords &&
    hasAny(normalizedMsg, [
      'back-office',
      'backoffice',
      'admin',
      'funnel',
      'control room',
      'kill switch',
      'kill-switch',
      'grand livre',
      'ledger',
      'supabase',
      'sync',
      'utilisateurs 360',
      'seo war room',
      'forensic',
      'dossiers juridiques',
    ])
  ) {
    candidates.push({
      topic: 'admin_backoffice_guide',
      score: 16,
      build: () => ({
        reply:
          "**Cartographie du Back-Office Administrateur WhatsAds :**\n\n" +
          "• **Studio Créa (`Admin → Studio Créa`)** : Pilotage des 18 modes (tarifs individuels & groupés par famille, bascule Local vs IA FLUX, kill-switches, packs, abonnements Starter/Pro, essai gratuit, cashback, rétention R2 & santé Wan/FLUX/FFmpeg).\n" +
          "• **Conseiller Intégré & Support Direct** : Supervision des chats utilisateurs/visiteurs, prise de relais humain temps réel, ajout de connaissances (PDF, DOCX, XLSX, notes audio).\n" +
          "• **Gestion Financière & Demandes de Paiement** : Contrôle d'équilibre du Grand Livre (`DEBIT === CREDIT`), double validation sur les retraits élevés, gestion des modes de paiement.\n" +
          "• **Plan de Suivi & Funnel + Statistiques BI (30J)** : Pilotage des 8 modèles de facturation, coûts par canal et suivi de conversion.\n" +
          "• **WhatsAds Control Room, Conformité & Dossiers Juridiques** : Modération campagnes, revue des dossiers `worth_cases` (D/E/F), preuves scellées SHA-256 et kill-switches d'urgence.\n" +
          "• **Matrice des Prix, Statuts & Influenceurs, Community & Certifs, SEO War Room, Base & Supabase (89 tables)** : Paramétrage dynamique répliqué en temps réel sur PostgreSQL/Supabase.",
        escalatedToHuman: false,
        confidenceScore: 0.97,
        matchedTopic: 'admin_backoffice_guide',
        suggestedQuickActions: [
          { label: 'Configurer Studio Créa Admin', action: 'open_admin_ai_studio', variant: 'primary' },
          { label: 'Ouvrir Configuration Globale', action: 'open_admin_settings', variant: 'secondary' },
          { label: 'Ouvrir Studio Astuces Admin', action: 'open_admin_tips', variant: 'secondary' },
        ],
      }),
    });
  }

  // Intent R8: Explicit Persistent Memory Recall ("Tu te souviens de moi / de quoi on parlait ?")
  if (
    hasAny(normalizedMsg, [
      'tu te souviens',
      'rappelles',
      'rappelle',
      'memoire',
      'de quoi on parlait',
      'discussions passees',
      'historique',
      'mes preferences',
      'tu connais mon besoin',
      'remember me',
      'what did we discuss',
    ])
  ) {
    candidates.push({
      topic: 'memory_recall',
      score: 20,
      build: () => {
        const memText = memory ? formatMemorySummaryForPrompt(memory) : '';
        if (!memText) {
          return {
            reply:
              "Je suis prêt à mémoriser vos préférences (canaux favoris, secteur d'activité, pays ciblés, modèles de facturation et objectifs) au fil de nos échanges ! Pour l'instant, aucune préférence spécifique n'a encore été enregistrée sur votre profil.\n\nParlez-moi de votre projet ou de votre objectif du jour pour que je m'en souvienne lors de toutes vos prochaines visites.",
            escalatedToHuman: false,
            confidenceScore: 0.95,
            matchedTopic: 'memory_recall',
          };
        }
        return {
          reply:
            `🧠 **Voici tout ce que j'ai mémorisé de nos échanges précédents (${memory?.interactionCount || 1} interactions) :**\n\n` +
            `${memText}\n\n` +
            (ctx.ownSummary ? `📊 **État actuel de votre compte :** ${ctx.ownSummary}\n\n` : '') +
            "Souhaitez-vous reprendre directement sur ce sujet ou ajuster l'une de vos préférences ?",
          escalatedToHuman: false,
          confidenceScore: 0.98,
          matchedTopic: 'memory_recall',
        };
      },
    });
  }

  // ============================================================================
  // Intent Suite AS1–AS6: AI Product Studio Complete Mastery (Live Admin Config)
  // ============================================================================
  if (hasAiStudioKeywords) {
    const stCfg = ctx.aiStudioConfig;
    const fmtRule = (mode: keyof NonNullable<typeof stCfg>['usagePricing']): string => {
      const r: AiStudioUsageRule | undefined = stCfg?.usagePricing?.[mode];
      if (!r) return 'selon barème studio';
      const costStr = r.isFree || r.creditsCost === 0 ? '**0 crédit (Gratuit)**' : `**${r.creditsCost} crédit${r.creditsCost > 1 ? 's' : ''}**`;
      return r.enabled ? costStr : `${costStr} *(actuellement désactivé par l'admin)*`;
    };
    const routingMode = normalizeProviderRoutingMode(stCfg?.providerRoutingMode);
    const routingModeLabel =
      routingMode === 'local_zero_cost'
        ? '100 % Local Zéro Coût Externe (Kill-Switch actif)'
        : routingMode === 'flux_first'
        ? 'FLUX IA Prioritaire'
        : 'Hybride Intelligent (FLUX IA + Système Interne Local)';
    const studioEnabledNote =
      stCfg && !stCfg.enabled
        ? "⚠️ *Note : Le module Studio Créa est actuellement mis en pause par l'administration.*\n\n"
        : '';
    const studioActionsPrimary: AdvisorQuickAction[] = isPublisher
      ? [
          { label: 'Règles de capture & formats', action: 'proof_rules', variant: 'primary' },
          { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'secondary' },
        ]
      : isAdmin
      ? [
          { label: 'Configurer Studio Créa Admin', action: 'open_admin_ai_studio', variant: 'primary' },
          { label: 'Ouvrir Studio Créa', action: 'open_ai_studio', variant: 'secondary' },
          { label: 'Tarifs & Crédits Studio Créa', action: 'ai_studio_pricing', variant: 'secondary' },
        ]
      : [
          { label: 'Ouvrir Studio Créa', action: 'open_ai_studio', variant: 'primary' },
          { label: 'Mode Local vs IA FLUX', action: 'ai_studio_engines', variant: 'secondary' },
          { label: 'Crédits & Téléchargement 1×', action: 'ai_studio_pricing', variant: 'secondary' },
        ];

    // AS1: Vue d'ensemble Studio Créa (tabs, workflow, liaison campagne/brouillon)
    const overviewHits = countMatches(normalizedMsg, [
      'studio crea',
      'ai studio',
      'studio ia',
      'onglet',
      'comment marche',
      'fonctionne',
      'templates',
      'remix',
      'mannequin',
      'catalogue',
      'brouillon',
      'atelier',
      'utiliser',
    ]);
    candidates.push({
      topic: 'ai_studio_overview',
      score: 16 + overviewHits * 2 + (isAskingHowItWorks ? 4 : 0),
      build: () => {
        const studioCopyTips = searchDatabaseTips('studio crea prompt script modele', isPublisher ? 'advertiser' : role, {
          limit: 2,
          preferTemplates: true,
        });
        const studioCopyTemplates: AdvisorCopyableTemplate[] = [];
        for (const t of studioCopyTips) {
          if (t.copyTemplate && studioCopyTemplates.length < 2) {
            studioCopyTemplates.push({
              id: t.id,
              title: t.title,
              badge: t.badgeLabel || undefined,
              text: t.copyTemplate,
            });
          }
        }
        const roleAddOn = isPublisher
          ? "\n\n📣 **Pour vous (Éditeur) :** Vous ne générez pas de médias dans Studio Créa, mais vous bénéficiez directement des créas produites par les annonceurs : visuels parfaitement dimensionnés (**9:16** WhatsApp/TikTok, **16:9** YouTube) et bandes audio libres de droits — zéro rejet pour format coupé."
          : isAgency
          ? "\n\n🏢 **Pour votre Agence :** Adaptez en 1 clic les **7 couleurs maîtresses** et templates de chaque marque cliente, détourez leurs produits en Local à coût zéro ou via FLUX IA, et injectez les médias directement dans vos campagnes clients sans exposer vos coûts."
          : isAdmin
          ? `\n\n🛡️ **Vue Admin en direct :** Statut **${stCfg?.enabled !== false ? 'Actif' : 'Désactivé'}** · Routage **${routingModeLabel}** · Rétention **${stCfg?.retentionDays ?? 30} jours**.`
          : ctx.aiStudioUserSummary
          ? `\n\n🎨 **Votre espace Studio Créa actuel :** ${ctx.aiStudioUserSummary}`
          : '';

        return {
          reply:
            studioEnabledNote +
            "**WhatsAds Studio Créa — Maîtrise Complète des 8 Onglets (Moteur Interne & IA) :**\n\n" +
            "1. **Créer (Prompt)** : Génération d'affiche/visuel publicitaire depuis un texte — **Moteur interne Local** (" + fmtRule('prompt_local') + ") ou **IA FLUX** (" + fmtRule('prompt') + "), assistée par l'Optimiseur de prompt interne (gratuit) ou Gemini Flash Lite (`prompt_rewrite_ai` : " + fmtRule('prompt_rewrite_ai') + ").\n" +
            "2. **Retouche & Décor** : 3 sous-modes (*Shoot Studio*, *Détourage*, *Retouche HD*), chacun avec le sélecteur **Système Interne (Local)** vs **Moteur IA FLUX**, plus l'Éditeur Photo (pinceaux Vert/Rouge 0 cr., anti-halo, recadrage, flou bokeh) et verrouillage strict du produit réel.\n" +
            "3. **Mannequinat** : Mise en situation portée/utilisée avec choix **Local (ONNX + décor)** (" + fmtRule('mannequin_local') + ") ou **FLUX IA** (" + fmtRule('mannequin') + ").\n" +
            "4. **Catalogue QR** : Planche multi-articles (**2 à 6 produits**) avec prix locaux et QR Code traçable — **Local** (" + fmtRule('catalog') + ") ou **FLUX IA** (" + fmtRule('catalog_ai') + ").\n" +
            "5. **Audio & Voix Off** : **646+ musiques & jingles** libres de droits (" + fmtRule('audio') + "), Voix Off **Micro (0 cr.)** ou **TTS IA** (" + fmtRule('voiceover_tts') + ").\n" +
            "6. **Vidéo** : **Animation 2.5D HD** (" + fmtRule('video_compose') + "), **Storyboard 3 scènes** (" + fmtRule('video_storyboard') + ") et **Vidéo IA Pure Wan 2.1** (3s–15s).\n" +
            "7. **Templates & Remix** : Modèles sectoriels personnalisables sur **7 couleurs maîtresses** et **6 décors studio**.\n" +
            "8. **Mes créations** : Aperçus filigranés, déblocage par crédit/essai gratuit, injection directe en campagne et téléchargement HD 1× post-approbation.\n\n" +
            "🔒 **Règle de liaison obligatoire :** Par sécurité anti-abus, chaque création est obligatoirement rattachée à une **campagne existante** ou à un **brouillon de campagne**." +
            roleAddOn,
          escalatedToHuman: false,
          confidenceScore: 0.98,
          matchedTopic: 'ai_studio_overview',
          copyableTemplates: isPublisher ? undefined : studioCopyTemplates,
          suggestedQuickActions: studioActionsPrimary,
        };
      },
    });

    // AS2: Moteur Local (Système Interne) vs Moteur IA Externe (FLUX / Gemini / Wan 2.1)
    const engineHits = countMatches(normalizedMsg, [
      'local',
      'interne',
      'flux',
      'kontext',
      'inpaint',
      'moteur',
      'difference',
      'onnx',
      'sans api',
      'zero cout',
      'gemini',
      'externe',
      'routage',
    ]);
    if (engineHits >= 1) {
      candidates.push({
        topic: 'ai_studio_engines_local_vs_ai',
        score: 20 + engineHits * 4,
        build: () => ({
          reply:
            studioEnabledNote +
            `**Système Interne (Local) vs Moteur IA Externe (FLUX / Gemini / Wan 2.1) :**\n` +
            `*(Mode de routage global actuel : **${routingModeLabel}**)*\n\n` +
            "🟢 **1. Système Interne (Local WhatsAds — Zéro API tierce)** :\n" +
            "• **Ce qu'il couvre :** Prompt texte Local (`prompt_local` : " + fmtRule('prompt_local') + "), Détourage neuronal ONNX Zéro-Perte (`cutout_zero_loss` : " + fmtRule('cutout_zero_loss') + "), Retouche HD locale (" + fmtRule('enhance') + "), Détourage & Décor local (" + fmtRule('bg_replace_local') + "), Shoot Studio local (" + fmtRule('studio_shot_local') + "), Mannequin/Décor local (" + fmtRule('mannequin_local') + "), Catalogue grille locale (" + fmtRule('catalog') + "), Optimiseur de prompt interne (0 cr.), Voix Off Micro (0 cr.), Vidéo 2.5D & Storyboard FFmpeg.\n" +
            "• **Points forts :** Ultra-rapide, fonctionne même hors ligne API externe (kill-switch), coût nul ou minimal, et **100 % des pixels du produit** conservés.\n\n" +
            "🟣 **2. Moteur IA Externe (FLUX Kontext / Inpainting · Gemini · Wan 2.1)** :\n" +
            "• **Ce qu'il couvre :** Prompt texte IA (" + fmtRule('prompt') + "), Retouche & Sublimation créative IA (" + fmtRule('enhance_ai') + "), Décor créatif IA FLUX (" + fmtRule('bg_replace') + "), Shoot Studio IA FLUX (" + fmtRule('studio_shot') + "), Mannequin IA FLUX (" + fmtRule('mannequin') + "), Catalogue décor IA FLUX (" + fmtRule('catalog_ai') + "), Réécriture Prompt Gemini Flash Lite (" + fmtRule('prompt_rewrite_ai') + "), Voix Off TTS IA (" + fmtRule('voiceover_tts') + ") et Vidéo IA Pure Wan 2.1 (" + fmtRule('video_pure_ai') + ").\n" +
            "• **Points forts :** Rééclairage photoréaliste, ombres portées et reflets naturels autour de votre produit réel détouré, scènes sur-mesure à forte créativité.\n\n" +
            "💡 **Astuce :** Les onglets *Prompt*, *Retouche & Décor*, *Mannequinat* et *Catalogue* vous permettent chacun de basculer d'un clic entre **Local** et **IA FLUX** avec le coût exact affiché en temps réel !",
          escalatedToHuman: false,
          confidenceScore: 0.98,
          matchedTopic: 'ai_studio_engines_local_vs_ai',
          suggestedQuickActions: [
            ...(isAdmin
              ? [{ label: 'Configurer Studio Créa Admin', action: 'open_admin_ai_studio', variant: 'primary' as const }]
              : isPublisher
              ? []
              : [{ label: 'Ouvrir Studio Créa', action: 'open_ai_studio', variant: 'primary' as const }]),
            { label: 'Focus Retouche & Détourage', action: 'ai_studio_retouch', variant: 'secondary' },
            { label: 'Voir crédits & tarifs', action: 'ai_studio_pricing', variant: 'secondary' },
          ],
        }),
      });
    }

    // AS3: Onglet Retouche & Décor, Détourage Zéro-Perte & Fidélité Produit
    const retouchHits = countMatches(normalizedMsg, [
      'retouche',
      'decor',
      'detourage',
      'shoot studio',
      'pinceau',
      'proteger',
      'effacer',
      'anti-halo',
      'bokeh',
      'recadrage',
      'preserve',
      'fidelite produit',
      'logo',
      'etiquette',
    ]);
    if (retouchHits >= 1) {
      candidates.push({
        topic: 'ai_studio_retouch_and_cutout',
        score: 21 + retouchHits * 4,
        build: () => ({
          reply:
            studioEnabledNote +
            "**Onglet « Retouche & Décor » & Détourage Zéro-Perte :**\n\n" +
            "1. **3 sous-modes créatifs (chacun avec choix Local vs IA FLUX)** :\n" +
            "   • **Shoot Studio** : Mise en scène publicitaire studio — Local (" + fmtRule('studio_shot_local') + ") ou IA FLUX (" + fmtRule('studio_shot') + ").\n" +
            "   • **Détourage & Nouveau Décor** : Isolation produit + nouveau décor studio ou sur-mesure — Local (" + fmtRule('bg_replace_local') + ") ou IA FLUX (" + fmtRule('bg_replace') + ").\n" +
            "   • **Retouche HD** : Éclat/contraste/netteté en Local (" + fmtRule('enhance') + ") ou Sublimation & rééclairage créatif IA FLUX (" + fmtRule('enhance_ai') + ").\n\n" +
            "2. **Éditeur Photo & Pinceaux Zéro-Perte (`cutout_zero_loss` : " + fmtRule('cutout_zero_loss') + ")** :\n" +
            "   • Segmentation ONNX locale instantanée sur serveur WhatsAds.\n" +
            "   • **Pinceau Vert (Protéger)** & **Pinceau Rouge (Effacer)** gratuits (0 cr.) pour verrouiller anses/étiquettes ou nettoyer un détail.\n" +
            "   • **Cible Sujet + Anti-Halo + Flou Bokeh + Recadrage multi-formats** (`9:16`, `1:1`, `4:3`, `4:5`, `16:9`) et prévisualisation directe sur damier, blanc, noir ou décor final.\n\n" +
            "3. **Garantie Fidélité Produit (`preserveProductPixels`)** : Même en mode IA FLUX, WhatsAds protège les pixels, la marque, le packaging et le logo de votre produit réel.",
          escalatedToHuman: false,
          confidenceScore: 0.98,
          matchedTopic: 'ai_studio_retouch_and_cutout',
          suggestedQuickActions: studioActionsPrimary,
        }),
      });
    }

    // AS4: Vidéo 2.5D, Storyboard 3 plans, Wan 2.1, Musiques 646+ & Voix Off
    const videoAudioHits = countMatches(normalizedMsg, [
      'video 25d',
      'storyboard',
      'wan 2 1',
      'video',
      'musique',
      'audio',
      'jingle',
      'voix off',
      '646',
      'micro',
      'mp3',
      'parallaxe',
    ]);
    if (videoAudioHits >= 1) {
      candidates.push({
        topic: 'ai_studio_video_and_audio',
        score:
          20 +
          videoAudioHits * 4 +
          (hasAny(normalizedMsg, ['musique', 'audio', 'jingle', 'voix off', 'wan 2 1', 'storyboard']) ? 5 : 0),
        build: () => ({
          reply:
            studioEnabledNote +
            "**Vidéo (2.5D, Storyboard, Wan 2.1) & Audio / Voix Off dans Studio Créa :**\n\n" +
            "🎬 **Les 3 moteurs Vidéo :**\n" +
            "• **Animation Vidéo 2.5D HD (`video_compose` : " + fmtRule('video_compose') + ")** : Transforme votre image ou prompt en MP4 fluide (zoom Ken Burns, parallaxe, mixage audio/voix off). **Incluse en illimité** pour les abonnés Pro (" + (stCfg?.freeVideoComposeForSubscribers !== false ? 'active' : 'selon forfait') + ").\n" +
            "• **Storyboard Multi-Scènes (`video_storyboard` : " + fmtRule('video_storyboard') + ")** : Montage dynamique de **3 plans variés** avec transitions FFmpeg `xfade` et bande son.\n" +
            "• **Vidéo IA Pure Wan 2.1 (`video_pure_ai` : dès " + fmtRule('video_pure_ai') + ")** : Génération vidéo 100 % IA (**3s à 15s**, résolutions **360p / 480p / 720p / 1080p**). Tarif dynamique affiché avant lancement, pré-débit atomique et **remboursement automatique intégral** en cas d'échec technique.\n\n" +
            "🎵 **Musiques, Jingles & Voix Off :**\n" +
            "• **646+ Pistes Libres de Droits (`audio` : " + fmtRule('audio') + ")** : Double volet *Instrumentales* & *Mélodies*, lecture streaming sécurisée (HTTP 206).\n" +
            "• **Voix Off Micro vs IA** : L'enregistrement **Micro natif est gratuit (0 crédit)** ; la synthèse vocale réaliste **TTS IA** (`voiceover_tts`) coûte " + fmtRule('voiceover_tts') + ".\n" +
            "• **Règle Audio Stricte :** Aucune piste audio seule n'est téléchargeable en autonome et aucune campagne audio seul n'est autorisée — l'audio se mixe uniquement dans une **Vidéo 2.5D / Storyboard** pour vos campagnes.",
          escalatedToHuman: false,
          confidenceScore: 0.98,
          matchedTopic: 'ai_studio_video_and_audio',
          suggestedQuickActions: studioActionsPrimary,
        }),
      });
    }

    // AS5: Crédits, Packs, Abonnements, Essai gratuit, Cashback, Filigrane, Téléchargement 1× & Purge 30j
    const billingDownloadHits = countMatches(normalizedMsg, [
      'credit',
      'pack',
      'abonnement',
      'starter',
      'pro',
      'essai gratuit',
      'cashback',
      'filigrane',
      'telechargement',
      'telecharger',
      '1 fois',
      '1x',
      'debloquer',
      'purge',
      '30 jours',
      'tarif',
      'prix',
      'cout',
      'combien',
    ]);
    if (billingDownloadHits >= 1) {
      const packsText =
        stCfg?.packs
          ?.filter((p) => p.active)
          .map((p) => `**${p.label}** (${p.credits} cr. · ${formatFr(p.basePriceXofMinor)} FCFA)`)
          .join(' · ') || 'Packs 1 / 10 / 50 crédits';
      const plansText =
        stCfg?.plans
          ?.filter((p) => p.active)
          .map(
            (p) =>
              `**${p.label}** (${p.monthlyCredits} cr./mois · ${formatFr(p.baseMonthlyPriceXofMinor)} FCFA${
                p.includesUnlimitedVideoCompose ? ' · Audio + Vidéo 2.5D illimités' : p.includesUnlimitedAudio ? ' · Audio illimité' : ''
              })`
          )
          .join(' · ') || 'Starter & Pro Mensuel';

      candidates.push({
        topic: 'ai_studio_billing_and_download',
        score: 21 + billingDownloadHits * 4 + (followUp.isAiStudioFollowUp ? 6 : 0),
        build: () => ({
          reply:
            studioEnabledNote +
            "**Crédits, Packs, Filigrane & Téléchargement Unique (1×) Studio Créa :**\n\n" +
            (ctx.aiStudioUserSummary ? `💳 **Votre situation Studio Créa :** ${ctx.aiStudioUserSummary}\n\n` : '') +
            "1. **Essai gratuit, Packs & Abonnements (tarifs en direct)** :\n" +
            `   • **Essai gratuit :** **${stCfg?.freeTrialUnlocks ?? 1} déblocage(s) offert(s)**${stCfg?.requireVerifiedAccountForFreeTrial !== false ? ' (compte vérifié OTP requis)' : ''}.\n` +
            `   • **Packs permanents (n'expirent jamais) :** ${packsText}.\n` +
            `   • **Abonnements mensuels :** ${plansText} — avec **report de 50 %** des crédits mensuels non utilisés à l'expiration du cycle !\n` +
            `   • **Cashback Campagnes :** Dès qu'une campagne lancée atteint **${formatFr(stCfg?.campaignCashbackThresholdXofMinor ?? 10000)} FCFA**, vous recevez automatiquement **+${stCfg?.campaignCashbackCredits ?? 2} crédits Studio Créa**.\n\n` +
            "2. **Filigrane & Conditions strictes du Téléchargement HD (1×)** :\n" +
            "   • Tant qu'un visuel est en aperçu, il porte le filigrane *WhatsAds Preview*.\n" +
            "   • **Déblocage par crédit** : retire le filigrane pour utiliser librement le média en 1 clic dans vos campagnes WhatsAds.\n" +
            "   • **Téléchargement externe (1 seule fois atomique)** : autorisé **uniquement** si la création est liée à une **campagne lancée, approuvée par la modération** et comptant **au moins 1 publication/preuve active** (et jamais pour une piste audio seule).\n\n" +
            `3. **Rétention ${stCfg?.retentionDays ?? 30} jours** : Les médias lourds inutilisés sont purgés après **${stCfg?.retentionDays ?? 30} jours** (vignettes conservées ; médias liés à une campagne active ou un brouillon récent protégés).`,
          escalatedToHuman: false,
          confidenceScore: 0.98,
          matchedTopic: 'ai_studio_billing_and_download',
          suggestedQuickActions: studioActionsPrimary,
        }),
      });
    }

    // AS6: Admin Configuration AI Studio
    const adminStudioHits = isAdmin
      ? countMatches(normalizedMsg, [
          'admin',
          'configur',
          'parametr',
          'matrice',
          'plafond',
          'limite',
          'groupe',
          'kill',
          'r2',
          'routage',
          'tarif',
          'piece',
          'credit',
        ])
      : 0;
    if (adminStudioHits >= 1) {
      candidates.push({
        topic: 'ai_studio_admin_config',
        score: 24 + adminStudioHits * 5,
        build: () => ({
          reply:
            "**Console Admin Studio Créa (`Admin → Studio Créa`) — Contrôle Total en Direct :**\n\n" +
            `• **État & Routage :** Module **${stCfg?.enabled !== false ? 'Activé' : 'Désactivé'}** · Routage **${routingModeLabel}** · Essai gratuit **${stCfg?.freeTrialUnlocks ?? 1}** · Rétention **${stCfg?.retentionDays ?? 30}j** · Plafond global **${stCfg?.maxMonthlyGenerationsPerUser ?? 250} générations/mois/utilisateur**.\n` +
            "• **Tarification Individuelle des 19 Options (Local vs IA)** : Réglez indépendamment l'activation (kill-switch instantané), le coût exact en crédits (0 = gratuit ou N crédits) et le plafond mensuel par utilisateur pour chaque option — y compris séparément pour **Prompt Local** (`prompt_local`: " + fmtRule('prompt_local') + ") vs **Prompt IA FLUX** (`prompt`: " + fmtRule('prompt') + "), **Retouche HD Locale** (`enhance`: " + fmtRule('enhance') + ") vs **Retouche Créative IA FLUX** (`enhance_ai`: " + fmtRule('enhance_ai') + "), **Décor Local** (`bg_replace_local`: " + fmtRule('bg_replace_local') + ") vs **Décor IA FLUX** (`bg_replace`: " + fmtRule('bg_replace') + "), **Shoot Local** (`studio_shot_local`: " + fmtRule('studio_shot_local') + ") vs **Shoot IA** (`studio_shot`: " + fmtRule('studio_shot') + "), Mannequin Local/IA, Catalogue Local/IA et Vidéos.\n" +
            "• **Contrôles Groupés par 4 Familles** : Fixez un plafond mensuel partagé ou appliquez un tarif en lot pour *Système Interne*, *Créations Visuelles IA*, *Catalogues & Audio* et *Vidéo 2.5D & IA*.\n" +
            "• **Packs, Abonnements & Santé Moteurs** : Créez/modifiez les packs & abonnements, ajustez le cashback campagnes et vérifiez en direct FLUX, Gemini, Wan 2.1, FFmpeg, ONNX et Cloudflare R2.",
          escalatedToHuman: false,
          confidenceScore: 0.99,
          matchedTopic: 'ai_studio_admin_config',
          suggestedQuickActions: [
            { label: 'Configurer Studio Créa Admin', action: 'open_admin_ai_studio', variant: 'primary' },
            { label: 'Ouvrir Studio Créa', action: 'open_ai_studio', variant: 'secondary' },
          ],
        }),
      });
    }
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
        { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'primary' },
        { label: 'C’est clair, merci !', action: 'satisfied', variant: 'secondary' },
        { label: 'Parler à un conseiller humain', action: 'call_human', variant: 'secondary' },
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
        { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'primary' },
        { label: 'C’est clair, merci !', action: 'satisfied', variant: 'secondary' },
        { label: 'Parler à un conseiller humain', action: 'call_human', variant: 'secondary' },
      ],
    };
  }

  // 10. Poorly understood / complex / unmapped question -> Automatic Human Escalation with Sound Alert!
  const recentAdvisorTurns = input.conversationHistory.filter((m) => m.senderRole === 'advisor');
  const wordCount = tokenizeText(rawMsg, true).length;
  const hasNonAsciiLetters = /[^\u0000-\u007F\s]/.test(rawMsg);
  const looksUnintelligibleOrNiche = (wordCount === 0 && !hasNonAsciiLetters) || topKnowledge === undefined;

  if (looksUnintelligibleOrNiche || recentAdvisorTurns.length >= 2) {
    return {
      reply:
        "Je veux être absolument certain de vous donner une réponse exacte et conforme à votre besoin. Comme votre question porte sur un cas très spécifique ou que je ne suis pas sûr à 100 % de l'interprétation, je viens de **faire appel automatiquement à un responsable physique WhatsAds** (alerte sonore et visuelle envoyée avec notre discussion).\n\nUn membre de notre équipe va vous répondre directement ici sous peu. Vous pouvez déjà lui préciser votre numéro de campagne ou le détail de votre situation.",
      escalatedToHuman: true,
      confidenceScore: 0.3,
      matchedTopic: 'auto_human_escalation_low_confidence',
      suggestedQuickActions: [
        { label: 'Ajouter une précision', action: 'detail_problem' },
        { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'secondary' },
        { label: 'Revoir le guide d’accueil', action: 'open_guide' },
      ],
    };
  }

  // 11. General Multi-Role Orientation Proposal
  return {
    reply:
      `Bonjour ${input.userName || 'partenaire'} ! Je suis votre conseiller polyvalent WhatsAds (support, finance, marketing, Studio Créa & conformité).\n\n` +
      (isPublisher
        ? "Je peux vous aider à connecter vos réseaux (WhatsApp, TikTok, YouTube...), appliquer les meilleures astuces pour booster vos vues, comprendre les règles de capture ou lancer un retrait Mobile Money."
        : isAgency
        ? "Je peux vous orienter sur la gestion multi-clients (`budget_cap_minor`), la création de médias multi-marques dans Studio Créa, le kit prospection CM, la tarification dès 1 000 vues ou l'envoi de rapports certifiés en marque blanche."
        : "Je peux vous présenter le fonctionnement complet de chaque canal (WhatsApp, TikTok, YouTube, Meta, Telegram, Web) et de Studio Créa (création, retouche Local ou IA FLUX, mannequinat, catalogues QR, vidéo 2.5D/Wan 2.1, audio), partager nos guides de conversion ou chiffrer votre budget (min. 1 000 vues).") +
      "\n\nPrécisez-moi simplement votre besoin ou demandez-moi « Parler à un humain » à tout moment.",
    escalatedToHuman: false,
    confidenceScore: 0.65,
    matchedTopic: 'general_welcome',
    suggestedQuickActions: isPublisher
      ? [
          { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'primary' },
          { label: 'Astuces + modèles à copier', action: 'ask_tips_copy_kits', variant: 'secondary' },
          { label: 'Comment marche TikTok ?', action: 'ask_tiktok', variant: 'secondary' },
          { label: 'Parler à un conseiller humain', action: 'call_human', variant: 'secondary' },
        ]
      : isAgency
      ? [
          { label: 'Ouvrir Studio Créa', action: 'open_ai_studio', variant: 'primary' },
          { label: 'Ouvrir Astuces Agence', action: 'open_tips', variant: 'secondary' },
          { label: 'Ouvrir Clients & Plafonds', action: 'open_agency_clients', variant: 'secondary' },
          { label: 'Parler à un conseiller humain', action: 'call_human', variant: 'secondary' },
        ]
      : [
          { label: 'Ouvrir Studio Créa', action: 'open_ai_studio', variant: 'primary' },
          { label: 'Ouvrir Astuces & Guides', action: 'open_tips', variant: 'secondary' },
          { label: 'Tarifs (1 000 vues min)', action: 'view_pricing', variant: 'secondary' },
          { label: 'Parler à un conseiller humain', action: 'call_human', variant: 'secondary' },
        ],
  };
}

function normalizeMarkdownAfterTranslation(text: string): string {
  return String(text || '')
    .replace(/\*\*\s+([^*\n]+?)\s+\*\*/g, '**$1**')
    .replace(/`([^`\n]+?)`/g, '`$1`')
    .trim();
}

/**
 * Zero-AI, Zero-Paid-API Multilingual Advisor Entry Point:
 * 1) Auto-detects user message language across ALL world scripts/languages (< 1 ms),
 * 2) Pivots non-French inputs to French via freeTranslator + offline Concept-Graph,
 * 3) Runs the complete deterministic WhatsAds rule/knowledge/DB engine (`evaluateAdvisorMessage`),
 * 4) Batch-translates reply, quick actions, templates & badges into the target language
 *    (cached permanently in SQLite + RAM so repeated phrasing costs 0ms & 0 network calls),
 * 5) Persists cross-session user memory automatically.
 */
export async function evaluateAdvisorMessageIntelligent(input: {
  userMessage: string;
  conversationHistory: AdvisorMessage[];
  userRole: string;
  userName?: string;
  userId?: string;
  currentTicketId?: string;
  visitorMemory?: AdvisorUserMemory;
  siteLanguage?: string;
}): Promise<AdvisorEvaluationResult> {
  const isAuthUser = Boolean(input.userId && !input.userId.startsWith('visitor_'));
  const loadedMem = isAuthUser
    ? loadAdvisorUserMemoryContext(input.userId, input.currentTicketId)
    : {
        memory: input.visitorMemory || {
          preferredChannels: [],
          preferredBillingModels: [],
          targetCountries: [],
          recurringGoals: [],
          recentTopics: [],
          preferredLanguage: normalizeLangCode(input.siteLanguage || 'fr'),
          interactionCount: 0,
          pastSessionsCount: 0,
        },
        crossSessionHistory: [] as AdvisorMessage[],
        pastSessionsCount: 0,
      };

  const combinedHistory = [...loadedMem.crossSessionHistory.slice(-10), ...input.conversationHistory];
  const rawMsg = input.userMessage.trim();

  // Step 1: Detect written message language (Unicode script + Latin stopword/trigram detector)
  const detected = detectTextLanguage(rawMsg);
  const fallbackSiteLang = normalizeLangCode(
    input.siteLanguage || loadedMem.memory.preferredLanguage || 'fr'
  );
  // If detection has strong signal (>= 0.65), reply in the written language even if site is in another language!
  const replyLang =
    detected.confidence >= 0.65 && detected.lang
      ? normalizeLangCode(detected.lang)
      : fallbackSiteLang;

  // Step 2: Pivot non-French message into French so the full deterministic engine matches 100% accurately
  let frenchInput = rawMsg;
  if (rawMsg && detected.lang !== 'fr' && (detected.confidence >= 0.5 || replyLang !== 'fr')) {
    const sourceHint = detected.confidence >= 0.72 ? detected.lang : 'auto';
    const translatedRes = await translateTextFree({
      text: rawMsg,
      targetLang: 'fr',
      sourceLang: sourceHint,
    });
    const translatedToFr = translatedRes.text;
    const conceptHints = extractMultilingualConceptHints(rawMsg);
    if (translatedToFr && translatedToFr.trim() && translatedToFr.trim() !== rawMsg) {
      frenchInput = translatedToFr.trim();
    } else if (conceptHints) {
      frenchInput = conceptHints;
    }
  }

  // Step 3: Run deterministic + live DB context evaluation on French pivot
  const det = evaluateAdvisorMessage({
    userMessage: frenchInput,
    conversationHistory: combinedHistory,
    userRole: input.userRole,
    userName: input.userName,
    userId: input.userId,
    userMemory: loadedMem.memory,
  });

  // Step 4: Persist cross-session memory automatically (storing detected language)
  const updatedMemory = extractAndMergeAdvisorMemory(loadedMem.memory, {
    userMessage: frenchInput || rawMsg,
    matchedTopic: det.matchedTopic,
    pastSessionsCount: loadedMem.pastSessionsCount,
    detectedLanguage: replyLang,
  });
  if (isAuthUser && input.userId) {
    saveAdvisorUserMemory(input.userId, updatedMemory);
  }

  const recallBadges: string[] = [];
  if (updatedMemory.interactionCount > 1 && updatedMemory.preferredChannels.length > 0) {
    recallBadges.push(`Mémoire · ${updatedMemory.preferredChannels[0]}`);
  } else if (updatedMemory.interactionCount > 1 && updatedMemory.businessSector) {
    recallBadges.push(`Mémoire · ${updatedMemory.businessSector.slice(0, 24)}`);
  }

  let finalResult: AdvisorEvaluationResult = {
    ...det,
    usedGemini: false,
    detectedLang: detected.confidence >= 0.6 ? normalizeLangCode(detected.lang) : replyLang,
    replyLang,
    memoryContext: updatedMemory,
    memoryRecallBadges: recallBadges,
  };

  if (recallBadges.length > 0) {
    finalResult.contextualBadges = Array.from(
      new Set([...(finalResult.contextualBadges || []), ...recallBadges])
    ).slice(0, 3);
  }

  // Step 5: Translate complete Advisor payload into `replyLang` when target is not French (0€ cached)
  if (replyLang !== 'fr') {
    const stringsToTranslate: string[] = [];
    const register = (s?: string): number => {
      if (!s || !s.trim()) return -1;
      const idx = stringsToTranslate.length;
      stringsToTranslate.push(s);
      return idx;
    };

    const replyIdx = register(finalResult.reply);
    const actionIndices = (finalResult.suggestedQuickActions || []).map((a) => ({
      labelIdx: register(a.label),
      promptIdx: a.prompt ? register(a.prompt) : -1,
    }));
    const templateIndices = (finalResult.copyableTemplates || []).map((t) => ({
      titleIdx: register(t.title),
      badgeIdx: t.badge ? register(t.badge) : -1,
      textIdx: register(t.text),
    }));
    const badgeIndices = (finalResult.contextualBadges || []).map((b) => register(b));

    if (stringsToTranslate.length > 0) {
      const { translations } = await translateBatchFree({
        texts: stringsToTranslate,
        targetLang: replyLang,
        sourceLang: 'fr',
      });

      if (replyIdx >= 0 && translations[replyIdx]) {
        finalResult.reply = normalizeMarkdownAfterTranslation(translations[replyIdx]);
      }
      if (finalResult.suggestedQuickActions) {
        finalResult.suggestedQuickActions = finalResult.suggestedQuickActions.map((act, i) => {
          const map = actionIndices[i];
          return {
            ...act,
            label: map.labelIdx >= 0 ? translations[map.labelIdx] || act.label : act.label,
            prompt: map.promptIdx >= 0 ? translations[map.promptIdx] || act.prompt : act.prompt,
          };
        });
      }
      if (finalResult.copyableTemplates) {
        finalResult.copyableTemplates = finalResult.copyableTemplates.map((tpl, i) => {
          const map = templateIndices[i];
          return {
            ...tpl,
            title: map.titleIdx >= 0 ? translations[map.titleIdx] || tpl.title : tpl.title,
            badge: map.badgeIdx >= 0 ? translations[map.badgeIdx] || tpl.badge : tpl.badge,
            text: map.textIdx >= 0 ? translations[map.textIdx] || tpl.text : tpl.text,
          };
        });
      }
      if (finalResult.contextualBadges) {
        finalResult.contextualBadges = finalResult.contextualBadges.map((b, i) => {
          const bIdx = badgeIndices[i];
          return bIdx >= 0 ? translations[bIdx] || b : b;
        });
      }
    }
  }

  return finalResult;
}

