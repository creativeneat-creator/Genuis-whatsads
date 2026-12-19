import { createHash } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';

export interface LanguageDetectionResult {
  lang: string;
  confidence: number;
  script: string;
}

const RAM_TRANSLATION_CACHE = new Map<string, string>();
const MAX_RAM_CACHE = 12_000;

export const COUNTRY_TO_DEFAULT_LANGUAGE: Record<string, string> = {
  // Francophone Africa, Europe, Americas
  FR: 'fr', BJ: 'fr', CI: 'fr', SN: 'fr', TG: 'fr', BF: 'fr', ML: 'fr', NE: 'fr',
  GN: 'fr', CM: 'fr', GA: 'fr', CG: 'fr', CD: 'fr', TD: 'fr', CF: 'fr', BI: 'fr',
  MG: 'fr', KM: 'fr', DJ: 'fr', MC: 'fr', LU: 'fr', HT: 'fr', BE: 'fr', CH: 'fr',
  // Asia & Middle East
  CN: 'zh-CN', TW: 'zh-TW', HK: 'zh-TW', MO: 'zh-TW',
  JP: 'ja', KR: 'ko', KP: 'ko',
  IN: 'hi', BD: 'bn', PK: 'ur', LK: 'ta', NP: 'hi',
  VN: 'vi', ID: 'id', MY: 'ms', BN: 'ms', TH: 'th', LA: 'lo', KH: 'km', MM: 'my',
  PH: 'en', SG: 'en',
  IR: 'fa', AF: 'fa', TJ: 'fa',
  IL: 'he',
  TR: 'tr', AZ: 'tr',
  SA: 'ar', AE: 'ar', EG: 'ar', MA: 'ar', DZ: 'ar', TN: 'ar', QA: 'ar', KW: 'ar',
  OM: 'ar', BH: 'ar', JO: 'ar', LB: 'ar', IQ: 'ar', SY: 'ar', YE: 'ar', LY: 'ar',
  SD: 'ar', MR: 'ar', PS: 'ar',
  // Europe & CIS
  DE: 'de', AT: 'de', LI: 'de',
  ES: 'es', MX: 'es', AR: 'es', CO: 'es', CL: 'es', PE: 'es', VE: 'es', EC: 'es',
  GT: 'es', CU: 'es', BO: 'es', DO: 'es', HN: 'es', PY: 'es', SV: 'es', NI: 'es',
  CR: 'es', PA: 'es', UY: 'es', GQ: 'es',
  PT: 'pt', BR: 'pt', AO: 'pt', MZ: 'pt', CV: 'pt', GW: 'pt', ST: 'pt', TL: 'pt',
  IT: 'it', SM: 'it', VA: 'it',
  NL: 'nl', SR: 'nl',
  PL: 'pl', RO: 'ro', MD: 'ro',
  RU: 'ru', BY: 'ru', KZ: 'ru', KG: 'ru',
  UA: 'uk', BG: 'bg', RS: 'sr',
  GR: 'el', CY: 'el',
  SE: 'sv', NO: 'no', DK: 'da', FI: 'fi', CZ: 'cs', SK: 'cs', HU: 'hu',
  GE: 'ka', AM: 'hy',
  // Africa (Anglophone / Swahili / Amharic)
  NG: 'en', GH: 'en', ZA: 'en', UG: 'en', RW: 'en', ZM: 'en', ZW: 'en', BW: 'en',
  NA: 'en', MW: 'en', SL: 'en', LR: 'en', GM: 'en', MU: 'en', SC: 'en',
  KE: 'sw', TZ: 'sw', ET: 'am',
  // Anglophone Americas & Oceania
  US: 'en', GB: 'en', CA: 'en', AU: 'en', NZ: 'en', IE: 'en', JM: 'en', TT: 'en',
};

export function resolveDefaultLanguageFromCountry(countryCode?: string | null): string {
  const code = String(countryCode || '').trim().toUpperCase();
  if (!code) return 'fr';
  return COUNTRY_TO_DEFAULT_LANGUAGE[code] || 'en';
}

export function normalizeLangCode(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return 'fr';
  const lower = clean.toLowerCase().replace('_', '-');
  if (lower === 'zh' || lower === 'zh-cn' || lower === 'zh-hans' || lower === 'zh-sg') return 'zh-CN';
  if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-mo' || lower === 'zh-hant') return 'zh-TW';
  if (lower === 'he' || lower === 'iw') return 'he';
  if (lower === 'jv') return 'id';
  const base = lower.split('-')[0];
  return base || 'fr';
}

// ============================================================
// 1. ZERO-AI UNIVERSAL LANGUAGE DETECTOR (Unicode + Latin Trigrams)
// ============================================================

const TRADITIONAL_HAN_SAMPLE =
  /[繁體萬與專業叢東絲兩嚴喪個臨為麗舉麼義烏樂喬習鄉書買亂乾爭雲亞產親億僅僕從倉儀們價眾優夥會傘偉傳傷倫偽偵側僑餘佛儲這還說點開門問關聽見覺語讀寫錯錢銀買賣給經網線絡總結設計讓試話請誰論變資費贈轉車輕輸農連進達過道選邊郵鄰醫鐘難電頭題風飛食飯飲館馬魚鳥龍]/;

const LATIN_STOPWORDS: Record<string, string[]> = {
  fr: ['bonjour', 'bonsoir', 'salut', 'merci', 'comment', 'combien', 'pourquoi', 'quand', 'avec', 'dans', 'pour', 'vous', 'nous', 'mon', 'mes', 'votre', 'cest', 'etre', 'avoir', 'faire', 'campagne', 'retrait', 'editeur', 'annonceur', 'tarif', 'compte', 'vues', 'aide', 'clique', 'argent', 'payer', 'besoin', 'veuillez', 'suis', 'je', 'tu', 'te', 'on', 'et', 'est', 'les', 'des', 'du', 'de', 'le', 'la', 'que', 'qui', 'quoi', 'pas', 'une', 'mais', 'souviens', 'preferences', 'préférences'],
  en: ['hello', 'hi', 'hey', 'thanks', 'thank', 'how', 'what', 'why', 'when', 'where', 'with', 'from', 'that', 'this', 'your', 'have', 'does', 'can', 'will', 'please', 'help', 'campaign', 'withdraw', 'withdrawal', 'payout', 'pricing', 'price', 'cost', 'views', 'publisher', 'advertiser', 'account', 'money', 'issue', 'working'],
  es: ['hola', 'buenos', 'gracias', 'como', 'cuanto', 'porque', 'cuando', 'donde', 'para', 'con', 'tengo', 'puedo', 'quiero', 'ayuda', 'campana', 'campaña', 'retiro', 'retirar', 'precio', 'tarifa', 'cuenta', 'anunciante', 'editor', 'dinero', 'vistas', 'problema'],
  pt: ['ola', 'olá', 'obrigado', 'obrigada', 'como', 'quanto', 'porque', 'quando', 'onde', 'para', 'com', 'tenho', 'posso', 'quero', 'ajuda', 'campanha', 'saque', 'levantamento', 'retirar', 'preco', 'preço', 'conta', 'anunciante', 'editor', 'dinheiro', 'visualizacoes'],
  de: ['hallo', 'guten', 'danke', 'wie', 'was', 'warum', 'wann', 'wo', 'mit', 'fur', 'für', 'und', 'ich', 'sie', 'kann', 'mochte', 'möchte', 'hilfe', 'kampagne', 'auszahlung', 'preis', 'kosten', 'konto', 'werbetreibender', 'geld', 'problem'],
  it: ['ciao', 'buongiorno', 'grazie', 'come', 'quanto', 'perche', 'perché', 'quando', 'dove', 'per', 'con', 'voglio', 'posso', 'aiuto', 'campagna', 'prelievo', 'prezzo', 'conto', 'inserzionista', 'editore', 'soldi', 'problema'],
  nl: ['hallo', 'bedankt', 'hoe', 'wat', 'waarom', 'wanneer', 'waar', 'met', 'voor', 'een', 'van', 'het', 'mijn', 'kan', 'hulp', 'campagne', 'uitbetaling', 'prijs', 'kosten', 'account', 'geld', 'probleem'],
  tr: ['merhaba', 'selam', 'tesekkur', 'teşekkür', 'nasil', 'nasıl', 'neden', 'ne', 'zaman', 'icin', 'için', 'ile', 'bir', 'ben', 'yardim', 'yardım', 'kampanya', 'odeme', 'ödeme', 'fiyat', 'hesap', 'para', 'sorun'],
  pl: ['czesc', 'cześć', 'dzien', 'dzień', 'dziekuje', 'dziękuję', 'jak', 'dlaczego', 'kiedy', 'gdzie', 'dla', 'mam', 'chce', 'chcę', 'pomoc', 'kampania', 'wyplata', 'wypłata', 'cena', 'konto', 'pieniadze', 'pieniądze'],
  vi: ['xin', 'chao', 'chào', 'cam', 'cảm', 'on', 'ơn', 'nhu', 'như', 'the', 'thế', 'nao', 'nào', 'tai', 'tại', 'sao', 'khi', 'toi', 'tôi', 'muon', 'muốn', 'giup', 'giúp', 'chien', 'chiến', 'dich', 'dịch', 'rut', 'rút', 'tien', 'tiền', 'gia', 'giá'],
  id: ['halo', 'selamat', 'terima', 'kasih', 'bagaimana', 'mengapa', 'kapan', 'dimana', 'untuk', 'dengan', 'saya', 'bisa', 'bantuan', 'kampanye', 'penarikan', 'harga', 'akun', 'uang', 'masalah'],
  ms: ['hai', 'terima', 'kasih', 'bagaimana', 'mengapa', 'bila', 'untuk', 'dengan', 'saya', 'boleh', 'bantuan', 'kempen', 'pengeluaran', 'harga', 'akaun', 'wang', 'masalah'],
  sw: ['habari', 'jambo', 'asante', 'vipi', 'kwanini', 'lini', 'wapi', 'kwa', 'na', 'mimi', 'naweza', 'msaada', 'kampeni', 'kutoa', 'bei', 'akaunti', 'pesa', 'tatizo'],
  ro: ['buna', 'bună', 'salut', 'multumesc', 'mulțumesc', 'cum', 'cat', 'cât', 'de', 'ce', 'cand', 'când', 'pentru', 'cu', 'vreau', 'ajutor', 'campanie', 'retragere', 'pret', 'preț', 'cont', 'bani'],
  sv: ['hej', 'tack', 'hur', 'vad', 'varfor', 'varför', 'nar', 'när', 'med', 'for', 'för', 'och', 'jag', 'kan', 'hjalp', 'hjälp', 'kampanj', 'utbetalning', 'pris', 'konto', 'pengar'],
};

const LATIN_TRIGRAMS: Record<string, string[]> = {
  fr: ['ion', 'ent', 'les', 'des', 'que', 'est', 'par', 'pou', 'our', 'comment', 'une', 'ais', 'ant', 'eur', 'oir'],
  en: ['the', 'and', 'ing', 'ion', 'tio', 'hat', 'tha', 'for', 'you', 'wit', 'ith', 'how', 'whi', 'his', 'out'],
  es: ['cio', 'ión', 'que', 'ent', 'est', 'los', 'las', 'par', 'ara', 'con', 'ado', 'ido', 'por', 'una', 'mos'],
  pt: ['ção', 'são', 'ões', 'que', 'ent', 'est', 'par', 'ara', 'com', 'uma', 'por', 'ado', 'ido', 'mos', 'nha'],
  de: ['sch', 'ich', 'ein', 'der', 'die', 'und', 'ung', 'che', 'ten', 'ver', 'ber', 'gen', 'ach', 'auf', 'mit'],
  it: ['che', 'ion', 'zio', 'per', 'con', 'ell', 'lla', 'ent', 'are', 'ere', 'ire', 'ato', 'uto', 'gli', 'non'],
  nl: ['een', 'van', 'het', 'hij', 'zij', 'ijk', 'sch', 'ver', 'aar', 'oor', 'met', 'aan', 'uit', 'ing', 'tie'],
  tr: ['lar', 'ler', 'yor', 'bir', 'ini', 'nın', 'nin', 'mak', 'mek', 'lik', 'lık', 'dir', 'dır', 'sin', 'sın'],
  pl: ['nie', 'prz', 'czy', 'jak', 'jest', 'dzi', 'sie', 'się', 'owa', 'cie', 'rzy', 'sze', 'ego', 'ym ', 'ych'],
  id: ['ang', 'yan', 'ber', 'men', 'kan', 'nya', 'dan', 'dar', 'ari', 'ter', 'per', 'unt', 'tuk', 'tid', 'dak'],
  sw: ['kwa', 'ana', 'ina', 'una', 'wal', 'nil', 'aka', 'taf', 'asa', 'hab', 'msa', 'kam', 'pes', 'kut', 'yaf'],
};

export function detectTextLanguage(text: string): LanguageDetectionResult {
  const clean = String(text || '').trim();
  if (!clean) {
    return { lang: 'fr', confidence: 0, script: 'empty' };
  }

  // Strip URLs, emails, #codes, numbers so they don't bias Latin detection
  const stripped = clean
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, ' ')
    .replace(/#[a-z0-9_-]+/gi, ' ')
    .replace(/\b(WhatsAds|TikTok|YouTube|WhatsApp|Telegram|Instagram|Facebook|FCFA|XOF|USD|EUR|CPV|CPM|CPC|CPL|CPA|CPD|KYC|OTP|MFA)\b/gi, ' ')
    .trim();

  if (!stripped || /^[\d\s.,:%+\-–—/·•€$()!?]+$/.test(stripped)) {
    return { lang: 'fr', confidence: 0.1, script: 'numeric' };
  }

  // Script counting
  const counts = {
    han: (stripped.match(/[\u4E00-\u9FFF\u3400-\u4DBF]/g) || []).length,
    kana: (stripped.match(/[\u3040-\u309F\u30A0-\u30FF]/g) || []).length,
    hangul: (stripped.match(/[\uAC00-\uD7AF\u1100-\u11FF\u3130-\u318F]/g) || []).length,
    arabic: (stripped.match(/[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/g) || []).length,
    cyrillic: (stripped.match(/[\u0400-\u04FF]/g) || []).length,
    devanagari: (stripped.match(/[\u0900-\u097F]/g) || []).length,
    bengali: (stripped.match(/[\u0980-\u09FF]/g) || []).length,
    tamil: (stripped.match(/[\u0B80-\u0BFF]/g) || []).length,
    telugu: (stripped.match(/[\u0C00-\u0C7F]/g) || []).length,
    gujarati: (stripped.match(/[\u0A80-\u0AFF]/g) || []).length,
    gurmukhi: (stripped.match(/[\u0A00-\u0A7F]/g) || []).length,
    thai: (stripped.match(/[\u0E00-\u0E7F]/g) || []).length,
    lao: (stripped.match(/[\u0E80-\u0EFF]/g) || []).length,
    khmer: (stripped.match(/[\u1780-\u17FF]/g) || []).length,
    myanmar: (stripped.match(/[\u1000-\u109F]/g) || []).length,
    hebrew: (stripped.match(/[\u0590-\u05FF]/g) || []).length,
    greek: (stripped.match(/[\u0370-\u03FF]/g) || []).length,
    georgian: (stripped.match(/[\u10A0-\u10FF]/g) || []).length,
    armenian: (stripped.match(/[\u0530-\u058F]/g) || []).length,
    ethiopic: (stripped.match(/[\u1200-\u137F]/g) || []).length,
    latin: (stripped.match(/[A-Za-z\u00C0-\u024F\u1E00-\u1EFF]/g) || []).length,
  };

  if (counts.kana >= 1) return { lang: 'ja', confidence: 0.98, script: 'japanese' };
  if (counts.hangul >= 1) return { lang: 'ko', confidence: 0.98, script: 'hangul' };
  if (counts.han >= 1) {
    const isTrad = TRADITIONAL_HAN_SAMPLE.test(stripped);
    return { lang: isTrad ? 'zh-TW' : 'zh-CN', confidence: 0.96, script: 'han' };
  }
  if (counts.arabic >= 2) {
    if (/[پچژگ]/.test(stripped)) return { lang: 'fa', confidence: 0.95, script: 'arabic' };
    if (/[ٹڈڑںےہ]/.test(stripped)) return { lang: 'ur', confidence: 0.93, script: 'arabic' };
    return { lang: 'ar', confidence: 0.97, script: 'arabic' };
  }
  if (counts.cyrillic >= 2) {
    if (/[іїєґІЇЄҐ]/.test(stripped)) return { lang: 'uk', confidence: 0.96, script: 'cyrillic' };
    if (/[ђћљњџЂЋЉЊЏ]/.test(stripped)) return { lang: 'sr', confidence: 0.94, script: 'cyrillic' };
    return { lang: 'ru', confidence: 0.95, script: 'cyrillic' };
  }
  if (counts.devanagari >= 2) return { lang: 'hi', confidence: 0.97, script: 'devanagari' };
  if (counts.bengali >= 2) return { lang: 'bn', confidence: 0.97, script: 'bengali' };
  if (counts.tamil >= 2) return { lang: 'ta', confidence: 0.97, script: 'tamil' };
  if (counts.telugu >= 2) return { lang: 'te', confidence: 0.97, script: 'telugu' };
  if (counts.gujarati >= 2) return { lang: 'gu', confidence: 0.97, script: 'gujarati' };
  if (counts.gurmukhi >= 2) return { lang: 'pa', confidence: 0.97, script: 'gurmukhi' };
  if (counts.thai >= 2) return { lang: 'th', confidence: 0.97, script: 'thai' };
  if (counts.lao >= 2) return { lang: 'lo', confidence: 0.97, script: 'lao' };
  if (counts.khmer >= 2) return { lang: 'km', confidence: 0.97, script: 'khmer' };
  if (counts.myanmar >= 2) return { lang: 'my', confidence: 0.97, script: 'myanmar' };
  if (counts.hebrew >= 2) return { lang: 'he', confidence: 0.97, script: 'hebrew' };
  if (counts.greek >= 2) return { lang: 'el', confidence: 0.97, script: 'greek' };
  if (counts.georgian >= 2) return { lang: 'ka', confidence: 0.97, script: 'georgian' };
  if (counts.armenian >= 2) return { lang: 'hy', confidence: 0.97, script: 'armenian' };
  if (counts.ethiopic >= 2) return { lang: 'am', confidence: 0.97, script: 'ethiopic' };

  // Level 2: Latin diacritics & stopword + trigram scorer
  const lower = stripped.toLowerCase();
  const scores: Record<string, number> = {};
  const addScore = (lang: string, pts: number) => {
    scores[lang] = (scores[lang] || 0) + pts;
  };

  // Unique diacritic signals
  if (/[ăâđêôơư]/i.test(lower) && /[àáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ]/i.test(lower)) {
    addScore('vi', 8);
  }
  if (/[ğşışİ]/i.test(lower)) addScore('tr', 7);
  if (/[łśźżąćęń]/i.test(lower)) addScore('pl', 7);
  if (/[ăîșț]/i.test(lower)) addScore('ro', 7);
  if (/[řčěů]/i.test(lower)) addScore('cs', 7);
  if (/[őű]/i.test(lower)) addScore('hu', 7);
  if (/[ñ¿¡]/i.test(lower)) addScore('es', 6);
  if (/[ãõ]/i.test(lower)) addScore('pt', 6);
  if (/[ß]/i.test(lower)) addScore('de', 7);
  if (/[äöü]/i.test(lower)) addScore('de', 3);
  if (/[éèêàçùœ]/i.test(lower)) addScore('fr', 2.5);
  if (/[áéíóú]/i.test(lower)) {
    addScore('es', 1.2);
    addScore('pt', 1.0);
  }

  const words = lower
    .replace(/[^a-z\u00C0-\u024F\u1E00-\u1EFF\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  for (const [lang, swList] of Object.entries(LATIN_STOPWORDS)) {
    for (const w of words) {
      if (swList.includes(w)) {
        addScore(lang, 3.5);
      }
    }
  }

  for (const [lang, triList] of Object.entries(LATIN_TRIGRAMS)) {
    for (const tri of triList) {
      if (lower.includes(tri)) {
        addScore(lang, 0.8);
      }
    }
  }

  let bestLang = 'fr';
  let bestScore = 0;
  let secondScore = 0;
  for (const [lang, sc] of Object.entries(scores)) {
    if (sc > bestScore) {
      secondScore = bestScore;
      bestScore = sc;
      bestLang = lang;
    } else if (sc > secondScore) {
      secondScore = sc;
    }
  }

  if (bestScore < 2.5) {
    return { lang: 'fr', confidence: 0.35, script: 'latin' };
  }

  const margin = bestScore - secondScore;
  const confidence = Math.min(0.95, 0.55 + margin * 0.08 + Math.min(bestScore, 12) * 0.02);
  return { lang: bestLang, confidence, script: 'latin' };
}

// ============================================================
// 2. PROTECTED TOKENS (Anonymize PII & preserve codes/prices/URLs)
// ============================================================

export function protectDynamicTokens(text: string): {
  masked: string;
  tokens: string[];
} {
  const tokens: string[] = [];
  const stash = (match: string): string => {
    const idx = tokens.length;
    tokens.push(match);
    return `[[W${idx}]]`;
  };

  let out = String(text || '');

  // Order matters: URLs, emails, phones, markdown code spans, #ESC/#TX codes, amounts+currency, technical codes/brands
  const patterns: RegExp[] = [
    /https?:\/\/[^\s)<>]+/gi,
    /\/(?:t|i|c|api)\/[a-zA-Z0-9_.-]+/g,
    /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi,
    /\+[1-9]\d{6,14}/g,
    /`[^`\n]{1,64}`/g,
    /#[A-Z]{2,8}-[A-Z0-9-]+/g,
    /\b\d[\d\s.,]*\s*(?:FCFA|XOF|XAF|USD|EUR|GBP|CAD|NGN|GHS|KES|MAD|CNY|JPY|KRW|INR|BRL)\b/gi,
    /\b(?:WhatsAds|Genuis Box|TikTok|YouTube|WhatsApp|Telegram|Instagram|Facebook|Mobile Money|Pioneer 100|WebAuthn|Supabase|Cloudflare R2)\b/g,
    /\b(?:CPV|CPM|CPC|CPL|CPA|CPD|SLA|KYC|OTP|MFA|CAPI|S2S|ROI|ROAS|QR|P1|P2|P3|P4)\b/g,
  ];

  for (const pat of patterns) {
    out = out.replace(pat, (m) => stash(m));
  }

  return { masked: out, tokens };
}

export function restoreDynamicTokens(translatedText: string, tokens: string[]): string {
  if (!tokens.length) return translatedText;
  return String(translatedText || '').replace(/[\[\［]{2}\s*W\s*(\d+)\s*[\]\］]{2}/gi, (full, idxStr) => {
    const idx = Number(idxStr);
    return Number.isInteger(idx) && tokens[idx] !== undefined ? tokens[idx] : full;
  });
}

// ============================================================
// 3. DB + RAM PERSISTENT CACHE (Translate Once Forever)
// ============================================================

function makeCacheKey(sourceLang: string, targetLang: string, text: string): string {
  return createHash('sha256')
    .update(`${normalizeLangCode(sourceLang)}|${normalizeLangCode(targetLang)}|${text}`)
    .digest('hex');
}

function readCachedTranslation(cacheKey: string): string | null {
  const ram = RAM_TRANSLATION_CACHE.get(cacheKey);
  if (ram !== undefined) return ram;

  try {
    const db = getDb();
    const row = db
      .prepare('SELECT translated_text FROM translation_cache WHERE cache_key = ?')
      .get(cacheKey) as { translated_text: string } | undefined;
    if (row?.translated_text) {
      if (RAM_TRANSLATION_CACHE.size >= MAX_RAM_CACHE) {
        const oldest = RAM_TRANSLATION_CACHE.keys().next().value;
        if (oldest) RAM_TRANSLATION_CACHE.delete(oldest);
      }
      RAM_TRANSLATION_CACHE.set(cacheKey, row.translated_text);
      return row.translated_text;
    }
  } catch {
    // non-blocking if DB table not ready
  }
  return null;
}

function writeCachedTranslation(params: {
  cacheKey: string;
  sourceLang: string;
  targetLang: string;
  sourceText: string;
  translatedText: string;
  provider: string;
}): void {
  if (!params.translatedText || !params.sourceText) return;
  if (RAM_TRANSLATION_CACHE.size >= MAX_RAM_CACHE) {
    const oldest = RAM_TRANSLATION_CACHE.keys().next().value;
    if (oldest) RAM_TRANSLATION_CACHE.delete(oldest);
  }
  RAM_TRANSLATION_CACHE.set(params.cacheKey, params.translatedText);

  try {
    const db = getDb();
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO translation_cache (
        cache_key, source_lang, target_lang, source_text, translated_text, provider, hit_count, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(cache_key) DO UPDATE SET
        translated_text = excluded.translated_text,
        provider = excluded.provider,
        hit_count = translation_cache.hit_count + 1,
        updated_at = excluded.updated_at
    `).run(
      params.cacheKey,
      normalizeLangCode(params.sourceLang),
      normalizeLangCode(params.targetLang),
      params.sourceText.slice(0, 4000),
      params.translatedText.slice(0, 6000),
      params.provider,
      now,
      now
    );
    schedulePostgresTablesSync(['translation_cache'], 5000);
  } catch {
    // non-blocking
  }
}

// ============================================================
// 4. 100% FREE MULTI-PROVIDER CASCADE (0 EUR, NO PAID KEY, NO LLM)
// ============================================================

function toGoogleLang(lang: string): string {
  const norm = normalizeLangCode(lang);
  if (norm === 'auto') return 'auto';
  return norm;
}

function toBaseLang(lang: string): string {
  const norm = normalizeLangCode(lang);
  if (norm.startsWith('zh')) return 'zh';
  return norm.split('-')[0] || 'en';
}

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';

let cachedDdgVqd: { vqd: string; fetchedAt: number } | null = null;
let ddgVqdInflight: Promise<string | null> | null = null;

function toDdgLang(lang: string): string {
  const norm = normalizeLangCode(lang);
  if (norm === 'zh-CN') return 'zh-Hans';
  if (norm === 'zh-TW') return 'zh-Hant';
  if (norm === 'no') return 'nb';
  if (norm === 'sr') return 'sr-Cyrl';
  return norm;
}

async function getDdgVqd(forceRefresh = false): Promise<string | null> {
  const now = Date.now();
  if (!forceRefresh && cachedDdgVqd && now - cachedDdgVqd.fetchedAt < 12 * 60 * 1000) {
    return cachedDdgVqd.vqd;
  }
  if (ddgVqdInflight) return ddgVqdInflight;

  ddgVqdInflight = (async () => {
    try {
      const res = await fetch('https://duckduckgo.com/?q=translate&ia=web', {
        headers: { 'User-Agent': BROWSER_UA },
        signal: AbortSignal.timeout(4500),
      });
      if (!res.ok) return null;
      const html = await res.text();
      const match = html.match(/vqd=["']?([0-9-]+)["']?/);
      if (match?.[1]) {
        cachedDdgVqd = { vqd: match[1], fetchedAt: Date.now() };
        return match[1];
      }
      return null;
    } catch {
      return null;
    } finally {
      ddgVqdInflight = null;
    }
  })();

  return ddgVqdInflight;
}

async function callDuckDuckGoFree(
  text: string,
  sourceLang: string,
  targetLang: string
): Promise<string | null> {
  const to = toDdgLang(targetLang);
  const fromParam = sourceLang === 'auto' ? '' : `&from=${encodeURIComponent(toDdgLang(sourceLang))}`;

  for (let attempt = 0; attempt < 2; attempt++) {
    const vqd = await getDdgVqd(attempt > 0);
    if (!vqd) return null;

    const url = `https://duckduckgo.com/translation.js?vqd=${encodeURIComponent(
      vqd
    )}&query=translate${fromParam}&to=${encodeURIComponent(to)}`;

    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'User-Agent': BROWSER_UA,
        'Content-Type': 'text/plain;charset=UTF-8',
        Origin: 'https://duckduckgo.com',
        Referer: 'https://duckduckgo.com/',
      },
      body: text,
      signal: AbortSignal.timeout(5500),
    });

    if (res.status === 403 || res.status === 418) {
      cachedDdgVqd = null;
      continue;
    }
    if (res.status === 400) {
      if (text.length > 950) return null;
      cachedDdgVqd = null;
      continue;
    }
    if (!res.ok) return null;
    const json = (await res.json()) as { translated?: string };
    const out = json?.translated?.trim();
    if (out) return out;
    return null;
  }
  return null;
}

async function callMozhiFree(
  text: string,
  sourceLang: string,
  targetLang: string
): Promise<string | null> {
  if (text.length > 1100) return null;
  const from = sourceLang === 'auto' ? 'auto' : toGoogleLang(sourceLang);
  const to = toGoogleLang(targetLang);
  const url = `https://mozhi.pussthecat.org/api/translate?engine=google&from=${encodeURIComponent(
    from
  )}&to=${encodeURIComponent(to)}&text=${encodeURIComponent(text)}`;

  const res = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/json' },
    signal: AbortSignal.timeout(4500),
  });
  if (!res.ok) return null;
  const json = (await res.json()) as { 'translated-text'?: string };
  const out = json?.['translated-text']?.trim();
  return out || null;
}

async function callGoogleFreeWithClient(
  client: 'at' | 'gtx',
  text: string,
  sourceLang: string,
  targetLang: string
): Promise<string | null> {
  const sl = sourceLang === 'auto' ? 'auto' : toGoogleLang(sourceLang);
  const tl = toGoogleLang(targetLang);
  const url = `https://translate.googleapis.com/translate_a/single?client=${client}&sl=${encodeURIComponent(
    sl
  )}&tl=${encodeURIComponent(tl)}&dt=t`;

  const body = new URLSearchParams({ q: text });
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
      'User-Agent': BROWSER_UA,
    },
    body: body.toString(),
    signal: AbortSignal.timeout(4500),
  });

  if (!res.ok) return null;
  const data = (await res.json()) as unknown;
  if (!Array.isArray(data) || !Array.isArray(data[0])) return null;
  const joined = (data[0] as Array<unknown>)
    .map((chunk) => (Array.isArray(chunk) && typeof chunk[0] === 'string' ? chunk[0] : ''))
    .join('');
  return joined.trim() || null;
}

const LINGVA_MIRRORS = [
  'https://lingva.ml',
  'https://lingva.garudalinux.org',
  'https://translate.plausibility.cloud',
];

async function callLingvaFree(text: string, sourceLang: string, targetLang: string): Promise<string | null> {
  const sl = sourceLang === 'auto' ? 'auto' : toBaseLang(sourceLang);
  const tl = toGoogleLang(targetLang).replace('-', '_');
  const trimmed = text.slice(0, 1800);

  for (const host of LINGVA_MIRRORS) {
    try {
      const url = `${host}/api/v1/${encodeURIComponent(sl)}/${encodeURIComponent(tl)}/${encodeURIComponent(trimmed)}`;
      const res = await fetch(url, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(4000),
      });
      if (!res.ok) continue;
      const json = (await res.json()) as { translation?: string };
      if (json?.translation && json.translation.trim()) {
        return json.translation.trim();
      }
    } catch {
      // try next free mirror
    }
  }
  return null;
}

async function callLibreTranslateIfConfigured(
  text: string,
  sourceLang: string,
  targetLang: string
): Promise<string | null> {
  const baseUrl = process.env.LIBRETRANSLATE_URL?.trim();
  if (!baseUrl) return null;
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/translate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        q: text,
        source: sourceLang === 'auto' ? 'auto' : toBaseLang(sourceLang),
        target: toBaseLang(targetLang),
        format: 'text',
      }),
      signal: AbortSignal.timeout(4500),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { translatedText?: string };
    return json?.translatedText?.trim() || null;
  } catch {
    return null;
  }
}

async function callMyMemoryFree(text: string, sourceLang: string, targetLang: string): Promise<string | null> {
  const sl = sourceLang === 'auto' ? 'fr' : toGoogleLang(sourceLang);
  const tl = toGoogleLang(targetLang);
  if (sl === tl || text.length > 480) return null;

  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(
      `${sl}|${tl}`
    )}`;
    const res = await fetch(url, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { responseData?: { translatedText?: string }; responseStatus?: number };
    const out = json?.responseData?.translatedText?.trim();
    if (!out || json.responseStatus === 429 || out.toUpperCase().includes('MYMEMORY WARNING')) {
      return null;
    }
    return out;
  } catch {
    return null;
  }
}

async function runFreeTranslationCascade(
  maskedText: string,
  sourceLang: string,
  targetLang: string
): Promise<{ translated: string | null; provider: string }> {
  try {
    const libre = await callLibreTranslateIfConfigured(maskedText, sourceLang, targetLang);
    if (libre) return { translated: libre, provider: 'libretranslate' };
  } catch {}

  try {
    const ddg = await callDuckDuckGoFree(maskedText, sourceLang, targetLang);
    if (ddg) return { translated: ddg, provider: 'duckduckgo_free' };
  } catch {}

  try {
    const mozhi = await callMozhiFree(maskedText, sourceLang, targetLang);
    if (mozhi) return { translated: mozhi, provider: 'mozhi_free' };
  } catch {}

  try {
    const atRes = await callGoogleFreeWithClient('at', maskedText, sourceLang, targetLang);
    if (atRes) return { translated: atRes, provider: 'google_at_free' };
  } catch {}

  try {
    const gtx = await callGoogleFreeWithClient('gtx', maskedText, sourceLang, targetLang);
    if (gtx) return { translated: gtx, provider: 'google_gtx_free' };
  } catch {}

  try {
    const lingva = await callLingvaFree(maskedText, sourceLang, targetLang);
    if (lingva) return { translated: lingva, provider: 'lingva_free' };
  } catch {}

  try {
    const mm = await callMyMemoryFree(maskedText, sourceLang, targetLang);
    if (mm) return { translated: mm, provider: 'mymemory_free' };
  } catch {}

  return { translated: null, provider: 'fallback_local' };
}

function splitLongTextIntoSegments(text: string, maxLen = 820): string[] {
  if (text.length <= maxLen) return [text];

  const paragraphs = text.split(/(\n{2,}|\n)/);
  const chunks: string[] = [];
  let buffer = '';

  const pushSentenceChunks = (part: string) => {
    const sentences = part.split(/(?<=[.!?。！？])\s+/);
    let sentBuf = '';
    for (const s of sentences) {
      if (sentBuf && sentBuf.length + s.length + 1 > maxLen) {
        chunks.push(sentBuf);
        sentBuf = s;
      } else {
        sentBuf = sentBuf ? `${sentBuf} ${s}` : s;
      }
    }
    if (sentBuf) {
      // Hard slice fallback only if a single sentence has no punctuation and > maxLen
      for (let i = 0; i < sentBuf.length; i += maxLen) {
        chunks.push(sentBuf.slice(i, i + maxLen));
      }
    }
  };

  for (const part of paragraphs) {
    if (!part) continue;
    if (buffer.length + part.length <= maxLen) {
      buffer += part;
    } else {
      if (buffer) {
        chunks.push(buffer);
        buffer = '';
      }
      if (part.length <= maxLen) {
        buffer = part;
      } else {
        pushSentenceChunks(part);
      }
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks.length > 0 ? chunks : [text];
}

async function translateSingleSegment(params: {
  trimmed: string;
  sourceLang: string;
  targetLang: string;
  preserveTokens: boolean;
}): Promise<{ text: string | null; provider: string }> {
  const { masked, tokens } = params.preserveTokens
    ? protectDynamicTokens(params.trimmed)
    : { masked: params.trimmed, tokens: [] };

  const cascade = await runFreeTranslationCascade(masked, params.sourceLang, params.targetLang);
  if (!cascade.translated) {
    return { text: null, provider: cascade.provider };
  }
  return {
    text: restoreDynamicTokens(cascade.translated, tokens),
    provider: cascade.provider,
  };
}

export async function translateTextFree(params: {
  text: string;
  targetLang: string;
  sourceLang?: string;
  preserveTokens?: boolean;
}): Promise<{ text: string; cached: boolean; provider: string }> {
  const raw = String(params.text || '');
  const trimmed = raw.trim();
  const targetLang = normalizeLangCode(params.targetLang);
  const sourceLang = params.sourceLang ? normalizeLangCode(params.sourceLang) : 'auto';

  if (!trimmed || /^[\d\s.,:%+\-–—/·•€$()]+$/.test(trimmed)) {
    return { text: raw, cached: true, provider: 'noop' };
  }
  if (sourceLang !== 'auto' && sourceLang === targetLang) {
    return { text: raw, cached: true, provider: 'same_lang' };
  }

  const cacheKey = makeCacheKey(sourceLang, targetLang, trimmed);
  const hit = readCachedTranslation(cacheKey);
  if (hit !== null) {
    const ws = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return { text: ws ? `${ws[1]}${hit}${ws[3]}` : hit, cached: true, provider: 'cache' };
  }

  const preserveTokens = params.preserveTokens !== false;

  if (trimmed.length > 820) {
    const segments = splitLongTextIntoSegments(trimmed, 820);
    const translatedParts: string[] = [];
    let lastProvider = 'duckduckgo_free';
    let anyTranslated = false;

    for (let i = 0; i < segments.length; i += 3) {
      const slice = segments.slice(i, i + 3);
      const resList = await Promise.all(
        slice.map(async (seg) => {
          const segTrimmed = seg.trim();
          if (!segTrimmed) return { out: seg, ok: true, provider: 'noop' };
          const segRes = await translateSingleSegment({
            trimmed: segTrimmed,
            sourceLang,
            targetLang,
            preserveTokens,
          });
          if (!segRes.text) {
            return { out: seg, ok: false, provider: segRes.provider };
          }
          const ws = seg.match(/^(\s*)([\s\S]*?)(\s*)$/);
          return {
            out: ws ? `${ws[1]}${segRes.text}${ws[3]}` : segRes.text,
            ok: true,
            provider: segRes.provider,
          };
        })
      );
      for (const r of resList) {
        translatedParts.push(r.out);
        if (r.ok && r.provider !== 'noop') {
          anyTranslated = true;
          lastProvider = r.provider;
        }
      }
    }

    if (!anyTranslated) {
      return { text: raw, cached: false, provider: 'fallback_original' };
    }

    const joined = translatedParts.join('');
    writeCachedTranslation({
      cacheKey,
      sourceLang,
      targetLang,
      sourceText: trimmed,
      translatedText: joined,
      provider: lastProvider,
    });

    const ws = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
    return {
      text: ws ? `${ws[1]}${joined}${ws[3]}` : joined,
      cached: false,
      provider: lastProvider,
    };
  }

  const segRes = await translateSingleSegment({
    trimmed,
    sourceLang,
    targetLang,
    preserveTokens,
  });

  if (!segRes.text) {
    return { text: raw, cached: false, provider: 'fallback_original' };
  }

  writeCachedTranslation({
    cacheKey,
    sourceLang,
    targetLang,
    sourceText: trimmed,
    translatedText: segRes.text,
    provider: segRes.provider,
  });

  const ws = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
  return {
    text: ws ? `${ws[1]}${segRes.text}${ws[3]}` : segRes.text,
    cached: false,
    provider: segRes.provider,
  };
}

const BATCH_DELIMITER = '\n[[WA999]]\n';
const BATCH_SPLIT_REGEX = /\n*[\[\［]{2}\s*WA\s*999\s*[\]\］]{2}\n*/i;

export async function translateBatchFree(params: {
  texts: string[];
  targetLang: string;
  sourceLang?: string;
}): Promise<{ translations: string[]; cacheHits: number; translatedCount: number }> {
  const targetLang = normalizeLangCode(params.targetLang);
  const sourceLang = params.sourceLang ? normalizeLangCode(params.sourceLang) : 'fr';
  const inputs = Array.isArray(params.texts) ? params.texts.slice(0, 80) : [];
  if (inputs.length === 0) {
    return { translations: [], cacheHits: 0, translatedCount: 0 };
  }

  if (sourceLang !== 'auto' && sourceLang === targetLang) {
    return { translations: inputs, cacheHits: inputs.length, translatedCount: 0 };
  }

  const results = new Array<string>(inputs.length);
  const misses: Array<{ idx: number; raw: string; trimmed: string; cacheKey: string }> = [];
  let cacheHits = 0;

  for (let i = 0; i < inputs.length; i++) {
    const raw = String(inputs[i] ?? '');
    const trimmed = raw.trim();
    if (!trimmed || /^[\d\s.,:%+\-–—/·•€$()]+$/.test(trimmed)) {
      results[i] = raw;
      cacheHits += 1;
      continue;
    }
    const cacheKey = makeCacheKey(sourceLang, targetLang, trimmed);
    const hit = readCachedTranslation(cacheKey);
    if (hit !== null) {
      const ws = raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
      results[i] = ws ? `${ws[1]}${hit}${ws[3]}` : hit;
      cacheHits += 1;
    } else {
      misses.push({ idx: i, raw, trimmed, cacheKey });
    }
  }

  if (misses.length === 0) {
    return { translations: results, cacheHits, translatedCount: 0 };
  }

  // Group misses into chunks of <= 820 chars so every free provider accepts 100% of batches reliably
  const chunks: Array<typeof misses> = [];
  let currentChunk: typeof misses = [];
  let currentLen = 0;
  for (const m of misses) {
    if (m.trimmed.length > 720) {
      if (currentChunk.length > 0) {
        chunks.push(currentChunk);
        currentChunk = [];
        currentLen = 0;
      }
      chunks.push([m]);
      continue;
    }
    if (currentChunk.length >= 20 || (currentChunk.length > 0 && currentLen + m.trimmed.length > 820)) {
      chunks.push(currentChunk);
      currentChunk = [];
      currentLen = 0;
    }
    currentChunk.push(m);
    currentLen += m.trimmed.length + BATCH_DELIMITER.length;
  }
  if (currentChunk.length > 0) chunks.push(currentChunk);

  let translatedCount = 0;
  for (const chunk of chunks) {
    if (chunk.length === 1) {
      const item = chunk[0];
      const single = await translateTextFree({
        text: item.raw,
        sourceLang,
        targetLang,
        preserveTokens: true,
      });
      results[item.idx] = single.text;
      if (single.text !== item.raw) translatedCount += 1;
      continue;
    }

    const joined = chunk.map((c) => c.trimmed).join(BATCH_DELIMITER);
    const { masked, tokens } = protectDynamicTokens(joined);
    const cascade = await runFreeTranslationCascade(masked, sourceLang, targetLang);

    if (cascade.translated) {
      const parts = cascade.translated.split(BATCH_SPLIT_REGEX);
      if (parts.length === chunk.length) {
        for (let k = 0; k < chunk.length; k++) {
          const item = chunk[k];
          const restored = restoreDynamicTokens(parts[k].trim(), tokens);
          const finalTrimmed = restored || item.trimmed;
          writeCachedTranslation({
            cacheKey: item.cacheKey,
            sourceLang,
            targetLang,
            sourceText: item.trimmed,
            translatedText: finalTrimmed,
            provider: cascade.provider,
          });
          const ws = item.raw.match(/^(\s*)([\s\S]*?)(\s*)$/);
          results[item.idx] = ws ? `${ws[1]}${finalTrimmed}${ws[3]}` : finalTrimmed;
          translatedCount += 1;
        }
        continue;
      }
    }

    // Fallback: translate items individually (with concurrency cap 4) if delimiter split differed
    for (let k = 0; k < chunk.length; k += 4) {
      const slice = chunk.slice(k, k + 4);
      await Promise.all(
        slice.map(async (item) => {
          const single = await translateTextFree({
            text: item.raw,
            sourceLang,
            targetLang,
            preserveTokens: true,
          });
          results[item.idx] = single.text;
          if (single.text !== item.raw) translatedCount += 1;
        })
      );
    }
  }

  return { translations: results, cacheHits, translatedCount };
}
