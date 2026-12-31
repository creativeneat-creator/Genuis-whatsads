// Single Source of Truth — Zero-AI, 0ms Universal Language Detector
// Imported identically by BOTH frontend (src/lib/liveLangDetect.ts) and backend
// (server/modules/i18n/freeTranslator.service.ts) so the live composer pill and
// the server's actual reply language ALWAYS agree 100%.

export interface UnifiedLangMeta {
  label: string;
  flag: string;
  rtl: boolean;
  speechLocale: string;
}

export interface UnifiedLangDetection {
  lang: string;
  confidence: number;
  script: string;
  label: string;
  flag: string;
  rtl: boolean;
  speechLocale: string;
  codeSwitched?: boolean;
}

const LANG_META: Record<string, { label: string; flag: string; rtl?: boolean; speech: string }> = {
  fr: { label: 'Français', flag: '🇫🇷', speech: 'fr-FR' },
  en: { label: 'English', flag: '🇬🇧', speech: 'en-US' },
  es: { label: 'Español', flag: '🇪🇸', speech: 'es-ES' },
  de: { label: 'Deutsch', flag: '🇩🇪', speech: 'de-DE' },
  pt: { label: 'Português', flag: '🇵🇹', speech: 'pt-BR' },
  it: { label: 'Italiano', flag: '🇮🇹', speech: 'it-IT' },
  nl: { label: 'Nederlands', flag: '🇳🇱', speech: 'nl-NL' },
  ar: { label: 'العربية', flag: '🇸🇦', rtl: true, speech: 'ar-SA' },
  he: { label: 'עברית', flag: '🇮🇱', rtl: true, speech: 'he-IL' },
  fa: { label: 'فارسی', flag: '🇮🇷', rtl: true, speech: 'fa-IR' },
  ur: { label: 'اردو', flag: '🇵🇰', rtl: true, speech: 'ur-PK' },
  tr: { label: 'Türkçe', flag: '🇹🇷', speech: 'tr-TR' },
  ru: { label: 'Русский', flag: '🇷🇺', speech: 'ru-RU' },
  uk: { label: 'Українська', flag: '🇺🇦', speech: 'uk-UA' },
  sr: { label: 'Српски', flag: '🇷🇸', speech: 'sr-RS' },
  pl: { label: 'Polski', flag: '🇵🇱', speech: 'pl-PL' },
  ro: { label: 'Română', flag: '🇷🇴', speech: 'ro-RO' },
  cs: { label: 'Čeština', flag: '🇨🇿', speech: 'cs-CZ' },
  hu: { label: 'Magyar', flag: '🇭🇺', speech: 'hu-HU' },
  sv: { label: 'Svenska', flag: '🇸🇪', speech: 'sv-SE' },
  sw: { label: 'Kiswahili', flag: '🇰🇪', speech: 'sw-KE' },
  wo: { label: 'Wolof', flag: '🇸🇳', speech: 'wo-SN' },
  yo: { label: 'Yorùbá', flag: '🇳🇬', speech: 'yo-NG' },
  ha: { label: 'Hausa', flag: '🇳🇬', speech: 'ha-NG' },
  ln: { label: 'Lingála', flag: '🇨🇩', speech: 'ln-CD' },
  vi: { label: 'Tiếng Việt', flag: '🇻🇳', speech: 'vi-VN' },
  id: { label: 'Bahasa Indonesia', flag: '🇮🇩', speech: 'id-ID' },
  ms: { label: 'Bahasa Melayu', flag: '🇲🇾', speech: 'ms-MY' },
  hi: { label: 'हिन्दी', flag: '🇮🇳', speech: 'hi-IN' },
  bn: { label: 'বাংলা', flag: '🇧🇩', speech: 'bn-BD' },
  ta: { label: 'தமிழ்', flag: '🇮🇳', speech: 'ta-IN' },
  te: { label: 'తెలుగు', flag: '🇮🇳', speech: 'te-IN' },
  gu: { label: 'ગુજરાતી', flag: '🇮🇳', speech: 'gu-IN' },
  pa: { label: 'ਪੰਜਾਬੀ', flag: '🇮🇳', speech: 'pa-IN' },
  th: { label: 'ไทย', flag: '🇹🇭', speech: 'th-TH' },
  lo: { label: 'ລາວ', flag: '🇱🇦', speech: 'lo-LA' },
  km: { label: 'ខ្មែរ', flag: '🇰🇭', speech: 'km-KH' },
  my: { label: 'မြန်မာ', flag: '🇲🇲', speech: 'my-MM' },
  el: { label: 'Ελληνικά', flag: '🇬🇷', speech: 'el-GR' },
  ka: { label: 'ქართული', flag: '🇬🇪', speech: 'ka-GE' },
  hy: { label: 'Հայերեն', flag: '🇦🇲', speech: 'hy-AM' },
  am: { label: 'አማርኛ', flag: '🇪🇹', speech: 'am-ET' },
  'zh-CN': { label: '中文', flag: '🇨🇳', speech: 'zh-CN' },
  'zh-TW': { label: '繁體中文', flag: '🇹🇼', speech: 'zh-TW' },
  ja: { label: '日本語', flag: '🇯🇵', speech: 'ja-JP' },
  ko: { label: '한국어', flag: '🇰🇷', speech: 'ko-KR' },
};

export const RTL_LANG_SET = new Set(['ar', 'he', 'fa', 'ur']);

export function normalizeUnifiedLang(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return 'fr';
  const lower = clean.toLowerCase().replace('_', '-');
  if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh-hans' || lower === 'zh-sg') return 'zh-CN';
  if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo' || lower === 'zh-hant') return 'zh-TW';
  if (lower === 'he' || lower === 'iw') return 'he';
  if (lower === 'jv') return 'id';
  return lower.split('-')[0] || 'fr';
}

export function isRtlLangCode(code?: string | null): boolean {
  return RTL_LANG_SET.has(normalizeUnifiedLang(code).split('-')[0]);
}

export function getUnifiedLangMeta(code?: string | null): UnifiedLangMeta {
  const norm = normalizeUnifiedLang(code);
  const found = LANG_META[norm] || LANG_META[norm.split('-')[0]];
  return {
    label: found?.label || (norm ? norm.toUpperCase() : 'Français'),
    flag: found?.flag || '🌐',
    rtl: Boolean(found?.rtl || RTL_LANG_SET.has(norm.split('-')[0])),
    speechLocale: found?.speech || 'fr-FR',
  };
}

const TRADITIONAL_HAN_SAMPLE =
  /[繁體萬與專業叢東絲兩嚴喪個臨為麗舉麼義烏樂喬習鄉書買亂乾爭雲亞產親億僅僕從倉儀們價眾優夥會傘偉傳傷倫偽偵側僑餘佛儲這還說點開門問關聽見覺語讀寫錯錢銀買賣給經網線絡總結設計讓試話請誰論變資費贈轉車輕輸農連進達過道選邊郵鄰醫鐘難電頭題風飛食飯飲館馬魚鳥龍]/;

// Technical cognates shared across EN/FR/ES/DE/PT — stripped so they NEVER bias language scoring
const NEUTRAL_COGNATE_REGEX =
  /\b(WhatsAds|TikTok|YouTube|WhatsApp|Telegram|Instagram|Facebook|FCFA|XOF|XAF|USD|EUR|GBP|CPV|CPM|CPC|CPL|CPA|CPD|KYC|OTP|MFA|GPS|XP|ROI|ROAS|SLA|CAPI|S2S|QR|PWA|SDK|Express Checkout|Smart Links|Studio Cr[eé]a|Mobile Money|Pioneer 100)\b/gi;

// Strong interrogative / core grammar words (carry extra weight for code-switched sentences!)
const QUESTION_SIGNAL_WORDS: Record<string, Set<string>> = {
  fr: new Set(['comment', 'combien', 'pourquoi', 'quand', 'puis', 'peux', 'avez', 'est-ce', 'quel', 'quelle', 'quels', 'quelles', 'faire', 'retirer', 'veux', 'besoin', 'aide']),
  en: new Set(['how', 'what', 'why', 'when', 'where', 'which', 'much', 'can', 'could', 'does', 'need', 'want', 'withdraw', 'pricing', 'cost', 'help']),
  es: new Set(['como', 'cómo', 'cuanto', 'cuánto', 'porque', 'porqué', 'cuando', 'cuándo', 'donde', 'dónde', 'cual', 'cuál', 'puedo', 'quiero', 'necesito', 'retirar', 'precio', 'ayuda']),
  de: new Set(['wie', 'was', 'warum', 'wann', 'wo', 'welche', 'wieviel', 'kann', 'möchte', 'mochte', 'auszahlen', 'auszahlung', 'preis', 'kosten', 'hilfe']),
  pt: new Set(['como', 'quanto', 'porque', 'quando', 'onde', 'qual', 'posso', 'quero', 'preciso', 'sacar', 'saque', 'preço', 'preco', 'custa', 'ajuda']),
  it: new Set(['come', 'quanto', 'perché', 'perche', 'quando', 'dove', 'quale', 'posso', 'voglio', 'prelevare', 'prezzo', 'costa', 'aiuto']),
  sw: new Set(['vipi', 'kwanini', 'lini', 'wapi', 'gani', 'naweza', 'nataka', 'kutoa', 'msaada', 'bei']),
};

const CORE_WORDS: Record<string, Set<string>> = {
  fr: new Set([
    'bonjour', 'bonsoir', 'salut', 'merci', 'comment', 'combien', 'pourquoi', 'quand', 'puis',
    'mon', 'mes', 'votre', 'notre', 'avec', 'dans', 'pour', 'vous', 'nous', 'suis', 'faire',
    'campagne', 'retrait', 'retirer', 'editeur', 'éditeur', 'annonceur', 'tarif', 'tarifs',
    'solde', 'compte', 'vues', 'aide', 'aider', 'probleme', 'problème', 'bloqué', 'bloque',
    'facture', 'boutique', 'vitrine', 'bjr', 'slt', 'svp', 'etre', 'être', 'avoir', 'clique',
    'argent', 'payer', 'besoin', 'veuillez', 'quel', 'quelle', 'mais', 'plus', 'cest', 'souviens',
    'préférences', 'preferences', 'astuces', 'parler', 'humain', 'conseiller', 'seuil',
  ]),
  en: new Set([
    'hello', 'hi', 'hey', 'thanks', 'thank', 'how', 'what', 'why', 'when', 'where', 'please',
    'help', 'price', 'pricing', 'cost', 'campaign', 'withdraw', 'withdrawal', 'payout', 'wallet',
    'balance', 'publisher', 'advertiser', 'account', 'views', 'money', 'working', 'problem',
    'issue', 'error', 'guide', 'english', 'speak', 'can', 'does', 'need', 'want', 'my', 'your',
    'the', 'this', 'that', 'with', 'from', 'about', 'much', 'check', 'show', 'open', 'human',
    'agent', 'support', 'earnings', 'invoice', 'store', 'shop', 'rules', 'rates', 'minimum',
  ]),
  es: new Set([
    'hola', 'buenos', 'buenas', 'gracias', 'como', 'cómo', 'cuanto', 'cuánto', 'precio', 'precios',
    'costo', 'tarifa', 'tarifas', 'porque', 'porqué', 'cuando', 'cuándo', 'donde', 'dónde', 'ayuda',
    'puedo', 'quiero', 'tengo', 'necesito', 'campaña', 'campana', 'retiro', 'retirar', 'saldo',
    'cuenta', 'anunciante', 'dinero', 'vistas', 'problema', 'error', 'español', 'espanol', 'para',
    'que', 'qué', 'cual', 'cuál', 'hacer', 'funciona', 'factura', 'tienda', 'humano', 'soporte',
    'pagos', 'retiros', 'ganancias', 'minimo', 'mínimo',
  ]),
  de: new Set([
    'hallo', 'guten', 'danke', 'wie', 'was', 'warum', 'wann', 'wo', 'preis', 'preise', 'kosten',
    'hilfe', 'bitte', 'kampagne', 'auszahlung', 'auszahlen', 'guthaben', 'konto', 'werbetreibender',
    'geld', 'aufrufe', 'deutsch', 'ich', 'kann', 'möchte', 'mochte', 'für', 'fur', 'und', 'mit',
    'nicht', 'oder', 'funktioniert', 'rechnung', 'mein', 'meine', 'wieviel', 'problem', 'mensch',
    'berater', 'zahlen', 'einnahmen', 'mindestbetrag',
  ]),
  pt: new Set([
    'ola', 'olá', 'obrigado', 'obrigada', 'quanto', 'preço', 'preco', 'custa', 'ajuda', 'quero',
    'posso', 'tenho', 'preciso', 'campanha', 'saque', 'sacar', 'levantamento', 'saldo', 'conta',
    'dinheiro', 'visualizacoes', 'visualizações', 'portugues', 'português', 'com', 'para', 'você',
    'voce', 'meu', 'minha', 'funciona', 'fatura', 'loja', 'porque', 'quando', 'onde', 'humano',
    'suporte', 'ganhos', 'minimo', 'mínimo',
  ]),
  it: new Set([
    'ciao', 'buongiorno', 'buonasera', 'grazie', 'come', 'quanto', 'prezzo', 'prezzi', 'costa',
    'aiuto', 'voglio', 'posso', 'campagna', 'prelievo', 'prelevare', 'saldo', 'conto', 'soldi',
    'visualizzazioni', 'italiano', 'perché', 'perche', 'quando', 'dove', 'con', 'non', 'mio',
    'mia', 'funziona', 'fattura', 'negozio', 'problema', 'umano', 'supporto', 'guadagni',
  ]),
  nl: new Set([
    'hallo', 'bedankt', 'hoe', 'wat', 'waarom', 'wanneer', 'waar', 'prijs', 'kosten', 'hulp',
    'campagne', 'uitbetaling', 'saldo', 'geld', 'nederlands', 'mijn', 'voor', 'met', 'een', 'het',
    'probleem', 'werkt', 'factuur',
  ]),
  tr: new Set([
    'merhaba', 'selam', 'tesekkur', 'teşekkür', 'nasil', 'nasıl', 'neden', 'fiyat', 'ücret',
    'yardim', 'yardım', 'kampanya', 'odeme', 'ödeme', 'bakiye', 'hesap', 'para', 'sorun', 'icin',
    'için', 'türkçe', 'turkce', 'ne', 'kadar',
  ]),
  pl: new Set([
    'czesc', 'cześć', 'dzien', 'dzień', 'dziekuje', 'dziękuję', 'jak', 'dlaczego', 'kiedy',
    'cena', 'koszt', 'pomoc', 'kampania', 'wyplata', 'wypłata', 'saldo', 'konto', 'pieniadze',
    'pieniądze', 'polski', 'problem',
  ]),
  ro: new Set([
    'buna', 'bună', 'salut', 'multumesc', 'mulțumesc', 'cum', 'cat', 'cât', 'pentru', 'vreau',
    'ajutor', 'campanie', 'retragere', 'pret', 'preț', 'cont', 'bani',
  ]),
  sv: new Set([
    'hej', 'tack', 'hur', 'vad', 'varfor', 'varför', 'nar', 'när', 'med', 'och', 'jag', 'hjalp',
    'hjälp', 'kampanj', 'utbetalning', 'pris', 'konto', 'pengar',
  ]),
  sw: new Set([
    'habari', 'jambo', 'asante', 'vipi', 'kwanini', 'lini', 'wapi', 'msaada', 'kampeni', 'kutoa',
    'bei', 'akaunti', 'pesa', 'tatizo', 'nataka', 'naweza', 'swahili', 'malipo', 'mapato', 'mwanadamu',
  ]),
  wo: new Set([
    'nanga', 'def', 'maa', 'ngi', 'fi', 'jerejef', 'jërëjëf', 'naka', 'lan', 'lu', 'tax', 'xaalis',
    'dimbali', 'ndax', 'mën', 'bëgg', 'waaw', 'déedéet',
  ]),
  yo: new Set([
    'bawo', 'báwo', 'ese', 'ẹṣe', 'kini', 'kíni', 'elo', 'èló', 'owo', 'owó', 'iranlowo', 'ìrànlọ́wọ́',
    'fe', 'fẹ́', 'jowo', 'jọ̀wọ́',
  ]),
  ha: new Set([
    'sannu', 'yaya', 'me', 'kudi', 'kuɗi', 'taimako', 'nawa', 'farashi', 'cire', 'asusu', 'ina', 'son',
  ]),
  ln: new Set([
    'mbote', 'boni', 'ndenge', 'sango', 'mbongo', 'lisungi', 'talo', 'nalingi', 'nakoki', 'melese',
  ]),
  cs: new Set([
    'ahoj', 'dobry', 'dobrý', 'dekuji', 'děkuji', 'dik', 'dík', 'jak', 'proc', 'proč', 'kdy',
    'kde', 'kolik', 'cena', 'pomoc', 'kampan', 'kampaň', 'vyplata', 'výplata', 'ucet', 'účet',
    'penize', 'peníze', 'problem', 'problém', 'chci', 'potrebuji', 'potřebuji',
  ]),
  hu: new Set([
    'szia', 'koszonom', 'köszönöm', 'hogyan', 'miert', 'miért', 'mikor', 'hol', 'mennyi',
    'ar', 'ár', 'segitseg', 'segítség', 'kampany', 'kampány', 'kifizetes', 'kifizetés',
    'egyenleg', 'fiok', 'fiók', 'penz', 'pénz', 'problema', 'probléma', 'szeretnek', 'szeretnék',
  ]),
  vi: new Set(['xin', 'chao', 'chào', 'cam', 'cảm', 'ơn', 'gia', 'giá', 'rut', 'rút', 'tien', 'tiền', 'chien', 'chiến', 'dich', 'dịch', 'giup', 'giúp', 'toi', 'tôi', 'muon', 'muốn', 'bao', 'nhieu', 'nhiêu']),
  id: new Set(['halo', 'selamat', 'terima', 'kasih', 'bagaimana', 'mengapa', 'berapa', 'harga', 'bantuan', 'kampanye', 'penarikan', 'saldo', 'akun', 'uang', 'masalah', 'saya', 'bisa']),
  ms: new Set(['hai', 'terima', 'kasih', 'bagaimana', 'mengapa', 'bila', 'untuk', 'dengan', 'saya', 'boleh', 'bantuan', 'kempen', 'pengeluaran', 'harga', 'akaun', 'wang', 'masalah']),
};

const SHARED_WEAK_WORDS = new Set(['de', 'la', 'le', 'en', 'con', 'in', 'a', 'no', 'un', 'e', 'o', 'me', 'se', 'te', 'on', 'non', 'para', 'por', 'com', 'que', 'salut', 'problem', 'error', 'guide', 'support', 'account', 'saldo', 'ar']);

// Word-boundary / position-aware patterns prevent cross-language substring pollution
// (e.g., "der" inside "order/provider", "ein" inside "being", "the" inside "thé/méthode", "aux" inside "faux").
const SAFE_TRIGRAM_PATTERNS: Record<string, RegExp[]> = {
  fr: [/\boir\b/i, /\beurs?\b/i, /\baux\b/i, /ais\b/i, /eau\b/i, /\bcomment\b/i, /\bcombien\b/i, /tion\b/i],
  en: [/\bthe\b/i, /\w{2,}ing\b/i, /\byou\w*\b/i, /\bwith\b/i, /\bhow\b/i, /\bwhi(?:ch|le|te)\b/i, /\b(?:wo|co|sho)uld\b/i, /\bright\b|\bmight\b|\bnight\b/i],
  es: [/ión\b/i, /\bcio/i, /\blas\b/i, /\blos\b/i, /\w{2,}ado\b/i, /\w{2,}ido\b/i, /ñ/i],
  pt: [/ção\b/i, /são\b/i, /ões\b/i, /nha\b/i, /lho\b/i],
  de: [/\bsch\w+/i, /\w{2,}ung\b/i, /\bich\b/i, /\bein(?:e|en|er|es|em)?\b/i, /\bder\b/i, /\bdie\b/i, /\bauf\b/i, /\bnach\b|\bmach/i, /ß/i],
  it: [/zione\b/i, /\bgli\b/i, /\bdell[aeo']?\b/i, /\bnell[aeo']?\b/i, /\ball[aeo']?\b/i],
  nl: [/lijk\b/i, /\bmaar\b|\bwaar\b|\bnaar\b/i, /\bvoor\b|\bdoor\b/i, /\buit\b/i, /\bhet\b/i],
  tr: [/\w{2,}lar\b/i, /\w{2,}ler\b/i, /\w{2,}yor\b/i, /dır\b/i, /\w{2,}dir\b/i],
  pl: [/\bprz\w+/i, /\bczy\b/i, /\bdzi\w+/i, /\bsię\b|\bsie\b/i],
  sw: [/\bkwa\b/i, /\bana\w+/i, /\bina\w+/i, /\buna\w+/i, /\bmsaada\b/i],
};

export const UNIFIED_MIN_CONFIDENCE = 0.6;

export function detectUnifiedLanguage(text: string): UnifiedLangDetection {
  const clean = String(text || '').trim();
  const build = (lang: string, confidence: number, script: string, codeSwitched = false): UnifiedLangDetection => {
    const meta = getUnifiedLangMeta(lang || 'fr');
    return { lang, confidence, script, ...meta, codeSwitched };
  };

  if (!clean) return build('', 0, 'empty');

  const stripped = clean
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, ' ')
    .replace(/#[a-z0-9_-]+/gi, ' ')
    .replace(NEUTRAL_COGNATE_REGEX, ' ')
    .trim();

  if (!stripped || /^[\d\s.,:%+\-–—/·•€$()!?#]+$/.test(stripped)) {
    return build('', 0.1, 'numeric');
  }

  // 1. Non-Latin scripts (instant & 95-98% confident)
  if (/[\u3040-\u309F\u30A0-\u30FF]/.test(stripped)) return build('ja', 0.98, 'japanese');
  if (/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/.test(stripped)) return build('ko', 0.98, 'hangul');
  if (/[\u4E00-\u9FFF\u3400-\u4DBF]/.test(stripped)) {
    return build(TRADITIONAL_HAN_SAMPLE.test(stripped) ? 'zh-TW' : 'zh-CN', 0.96, 'han');
  }
  if ((stripped.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) || []).length >= 2) {
    if (/[پچژگ]/.test(stripped)) return build('fa', 0.95, 'arabic');
    if (/[ٹڈڑںےہ]/.test(stripped)) return build('ur', 0.93, 'arabic');
    return build('ar', 0.97, 'arabic');
  }
  if ((stripped.match(/[\u0400-\u04FF]/g) || []).length >= 2) {
    if (/[іїєґІЇЄҐ]/.test(stripped)) return build('uk', 0.96, 'cyrillic');
    if (/[ђћљњџЂЋЉЊЏ]/.test(stripped)) return build('sr', 0.94, 'cyrillic');
    return build('ru', 0.95, 'cyrillic');
  }
  if ((stripped.match(/[\u0900-\u097F]/g) || []).length >= 2) return build('hi', 0.97, 'devanagari');
  if ((stripped.match(/[\u0980-\u09FF]/g) || []).length >= 2) return build('bn', 0.97, 'bengali');
  if ((stripped.match(/[\u0B80-\u0BFF]/g) || []).length >= 2) return build('ta', 0.97, 'tamil');
  if ((stripped.match(/[\u0C00-\u0C7F]/g) || []).length >= 2) return build('te', 0.97, 'telugu');
  if ((stripped.match(/[\u0A80-\u0AFF]/g) || []).length >= 2) return build('gu', 0.97, 'gujarati');
  if ((stripped.match(/[\u0A00-\u0A7F]/g) || []).length >= 2) return build('pa', 0.97, 'gurmukhi');
  if ((stripped.match(/[\u0E00-\u0E7F]/g) || []).length >= 2) return build('th', 0.97, 'thai');
  if ((stripped.match(/[\u0E80-\u0EFF]/g) || []).length >= 2) return build('lo', 0.97, 'lao');
  if ((stripped.match(/[\u1780-\u17FF]/g) || []).length >= 2) return build('km', 0.97, 'khmer');
  if ((stripped.match(/[\u1000-\u109F]/g) || []).length >= 2) return build('my', 0.97, 'myanmar');
  if ((stripped.match(/[\u0590-\u05FF]/g) || []).length >= 2) return build('he', 0.97, 'hebrew');
  if ((stripped.match(/[\u0370-\u03FF]/g) || []).length >= 2) return build('el', 0.97, 'greek');
  if ((stripped.match(/[\u10A0-\u10FF]/g) || []).length >= 2) return build('ka', 0.97, 'georgian');
  if ((stripped.match(/[\u0530-\u058F]/g) || []).length >= 2) return build('hy', 0.97, 'armenian');
  if ((stripped.match(/[\u1200-\u137F]/g) || []).length >= 2) return build('am', 0.97, 'ethiopic');

  // 2. Latin diacritics + position-weighted words (handles code-switching: "Hello, comment faire un retrait ?")
  const lower = stripped.toLowerCase();
  const scores: Record<string, number> = {};
  const add = (lang: string, pts: number) => {
    scores[lang] = (scores[lang] || 0) + pts;
  };

  if (
    (/[ăâđêôơư]/i.test(lower) && /[àáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i.test(lower)) ||
    /\b(xin\s+chao|cam\s+on|gia\s+bao\s+nhieu|rut\s+tien|chien\s+dich|giup\s+toi)\b/i.test(lower)
  ) {
    add('vi', 8);
  }
  if (/[ğşışİ]/i.test(lower)) add('tr', 7);
  if (/[łśźżąćęń]/i.test(lower)) add('pl', 7);
  if (/[ăîșț]/i.test(lower)) add('ro', 7);
  if (/[řčěů]/i.test(lower)) add('cs', 7);
  if (/[őű]/i.test(lower)) add('hu', 7);
  if (/[ñ¿¡]/i.test(lower)) add('es', 6);
  if (/[ãõ]/i.test(lower)) add('pt', 6);
  if (/[ß]/i.test(lower)) add('de', 7);
  if (/[äöü]/i.test(lower)) add('de', 3.2);
  if (/[ẹọṣ]/i.test(lower)) add('yo', 6);
  if (/[ë]/i.test(lower) && /\b(jërëjëf|bëgg|mën|déedéet)\b/i.test(lower)) add('wo', 6);
  // Distinct French diacritics vs shared Romance/Turkish ones (avoid misclassifying PT "preço", IT "perché/città/più", TR "ç")
  if (/[œêîû]/i.test(lower)) add('fr', 2.8);
  if (/[ç]/i.test(lower)) {
    add('fr', 0.9);
    add('pt', 0.9);
    add('tr', 0.6);
  }
  if (/[èàù]/i.test(lower)) {
    add('fr', 1.1);
    add('it', 1.1);
  }
  if (/[é]/i.test(lower)) {
    add('fr', 1.0);
    add('es', 0.4);
    add('pt', 0.4);
  }
  if (/[áíóú]/i.test(lower)) {
    add('es', 1.4);
    add('pt', 1.1);
  }

  const words = lower
    .replace(/[^a-z\u00C0-\u024F\u1E00-\u1EFF\s'-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const total = words.length;
  const startsWithGreeting = /^(?:hello|hi|hey|bonjour|bonsoir|salut|hola|hallo|ol[aá]|ciao|habari|jambo)\b[,!\s]/i.test(lower);
  for (let i = 0; i < total; i++) {
    const w = words[i].replace(/^'+|'+$/g, '');
    if (!w) continue;
    // Apply main-clause boost ONLY after a leading greeting so trailing quoted foreign words don't hijack detection
    const clauseBoost = startsWithGreeting && total >= 4 && i >= 1 ? 1.25 : 1;

    for (const [lang, set] of Object.entries(CORE_WORDS)) {
      if (set.has(w)) {
        const isWeak = SHARED_WEAK_WORDS.has(w);
        const base = isWeak ? 1.0 : total <= 2 ? 5.0 : 3.4;
        const qBonus = QUESTION_SIGNAL_WORDS[lang]?.has(w) ? 1.6 : 0;
        add(lang, (base + qBonus) * clauseBoost);
      }
    }
  }

  for (const [lang, rxList] of Object.entries(SAFE_TRIGRAM_PATTERNS)) {
    for (const rx of rxList) {
      if (rx.test(lower)) add(lang, 0.75);
    }
  }

  const sorted = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const best = sorted[0];
  const second = sorted[1];
  if (!best || best[1] < 2.6) {
    return build('', 0.25, 'latin');
  }

  const margin = best[1] - (second ? second[1] : 0);
  const codeSwitched = Boolean(second && second[1] >= 3.2 && best[1] >= 3.2);
  const confidence = Math.min(0.96, 0.56 + margin * 0.08 + Math.min(best[1], 10) * 0.02);
  return build(best[0], confidence, 'latin', codeSwitched);
}
