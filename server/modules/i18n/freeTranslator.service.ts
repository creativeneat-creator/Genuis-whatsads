import { createHash } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { schedulePostgresRowSync } from '../../db/sync.service.ts';
import { getPgPool, isPgCircuitOpen, pgQuery } from '../../db/postgres.ts';
import { detectUnifiedLanguage, normalizeUnifiedLang } from '../../../shared/langDetect.ts';

export interface LanguageDetectionResult {
  lang: string;
  confidence: number;
  script: string;
  codeSwitched?: boolean;
}

const RAM_TRANSLATION_CACHE = new Map<string, string>();
const INFLIGHT_TRANSLATIONS = new Map<string, Promise<{ text: string | null; provider: string }>>();
const PENDING_HIT_COUNTS = new Map<string, number>();
const PENDING_DIRTY_CACHE_KEYS = new Set<string>();
const MAX_RAM_CACHE = 4_000;
const MAX_DB_CACHE_ROWS = 2_500;
let pendingTranslationSyncTimer: ReturnType<typeof setTimeout> | null = null;
let pendingTranslationWritesSincePrune = 0;
let hasDirtyTranslationWrites = false;

// Provider circuit-breaker (quarantine failing providers for 3 minutes to cut tail latency!)
interface ProviderHealthEntry {
  consecutiveFailures: number;
  openUntil: number;
  successes: number;
  failures: number;
  lastErrorAt: string | null;
}
const PROVIDER_HEALTH = new Map<string, ProviderHealthEntry>();
const CB_FAILURE_THRESHOLD = 3;
const CB_OPEN_MS = 3 * 60_000;

function isProviderHealthy(provider: string): boolean {
  const entry = PROVIDER_HEALTH.get(provider);
  if (!entry) return true;
  if (entry.openUntil > Date.now()) return false;
  return true;
}

function recordProviderOutcome(provider: string, ok: boolean): void {
  const cur: ProviderHealthEntry = PROVIDER_HEALTH.get(provider) || {
    consecutiveFailures: 0,
    openUntil: 0,
    successes: 0,
    failures: 0,
    lastErrorAt: null,
  };
  if (ok) {
    cur.consecutiveFailures = 0;
    cur.openUntil = 0;
    cur.successes += 1;
  } else {
    cur.consecutiveFailures += 1;
    cur.failures += 1;
    cur.lastErrorAt = new Date().toISOString();
    if (cur.consecutiveFailures >= CB_FAILURE_THRESHOLD) {
      cur.openUntil = Date.now() + CB_OPEN_MS;
    }
  }
  PROVIDER_HEALTH.set(provider, cur);
}

export function getTranslatorHealthStats(): Array<{
  provider: string;
  status: 'ok' | 'degraded' | 'quarantined';
  successes: number;
  failures: number;
  quarantinedUntil: string | null;
}> {
  const now = Date.now();
  return Array.from(PROVIDER_HEALTH.entries()).map(([provider, h]) => ({
    provider,
    status: h.openUntil > now ? 'quarantined' : h.consecutiveFailures > 0 ? 'degraded' : 'ok',
    successes: h.successes,
    failures: h.failures,
    quarantinedUntil: h.openUntil > now ? new Date(h.openUntil).toISOString() : null,
  }));
}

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
  return normalizeUnifiedLang(raw);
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
  const r = detectUnifiedLanguage(text);
  return {
    lang: r.lang,
    confidence: r.confidence,
    script: r.script,
    codeSwitched: r.codeSwitched,
  };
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
    /\b(?:WhatsAds|Genuis Box|Express Checkout|Smart Links|Studio Créa|TikTok|YouTube|WhatsApp|Telegram|Instagram|Facebook|Mobile Money|Pioneer 100|WebAuthn|Backblaze B2)\b/g,
    /\b(?:CPV|CPM|CPC|CPL|CPA|CPD|SLA|KYC|OTP|MFA|CAPI|S2S|ROI|ROAS|QR|GPS|XP|P1|P2|P3|P4)\b/g,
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

function setRamCache(cacheKey: string, value: string): void {
  if (RAM_TRANSLATION_CACHE.has(cacheKey)) {
    RAM_TRANSLATION_CACHE.delete(cacheKey);
  } else if (RAM_TRANSLATION_CACHE.size >= MAX_RAM_CACHE) {
    const oldest = RAM_TRANSLATION_CACHE.keys().next().value;
    if (oldest) RAM_TRANSLATION_CACHE.delete(oldest);
  }
  RAM_TRANSLATION_CACHE.set(cacheKey, value);
}

function bumpPendingHit(cacheKey: string): void {
  const next = (PENDING_HIT_COUNTS.get(cacheKey) || 0) + 1;
  if (PENDING_HIT_COUNTS.size < 2000 || PENDING_HIT_COUNTS.has(cacheKey)) {
    PENDING_HIT_COUNTS.set(cacheKey, next);
  }
  scheduleDebouncedTranslationSync();
}

function readCachedTranslation(cacheKey: string): string | null {
  const ram = RAM_TRANSLATION_CACHE.get(cacheKey);
  if (ram !== undefined) {
    // LRU touch + batched LFU read hit tracking
    RAM_TRANSLATION_CACHE.delete(cacheKey);
    RAM_TRANSLATION_CACHE.set(cacheKey, ram);
    bumpPendingHit(cacheKey);
    return ram;
  }

  try {
    const db = getDb();
    const row = db
      .prepare('SELECT translated_text FROM translation_cache WHERE cache_key = ?')
      .get(cacheKey) as { translated_text: string } | undefined;
    if (row?.translated_text) {
      setRamCache(cacheKey, row.translated_text);
      bumpPendingHit(cacheKey);
      return row.translated_text;
    }
  } catch {
    // non-blocking if DB table not ready
  }
  return null;
}

function scheduleDebouncedTranslationSync(): void {
  if (pendingTranslationSyncTimer) return;
  pendingTranslationSyncTimer = setTimeout(() => {
    pendingTranslationSyncTimer = null;
    void (async () => {
      try {
        const db = getDb();
        // 1. Flush batched read hit counts locally ONLY — do NOT touch updated_at or trigger Supabase sync on pure reads!
        if (PENDING_HIT_COUNTS.size > 0) {
          const entries = Array.from(PENDING_HIT_COUNTS.entries());
          PENDING_HIT_COUNTS.clear();
          const incStmt = db.prepare(
            'UPDATE translation_cache SET hit_count = hit_count + ? WHERE cache_key = ?'
          );
          db.exec('BEGIN');
          try {
            for (const [k, delta] of entries) {
              incStmt.run(delta, k);
            }
            db.exec('COMMIT');
          } catch (txErr) {
            try {
              db.exec('ROLLBACK');
            } catch {}
            throw txErr;
          }
        }

        // 2. Skip Supabase sync completely when no new translations were written (zero egress on read-heavy traffic!)
        if (!hasDirtyTranslationWrites) {
          return;
        }
        hasDirtyTranslationWrites = false;
        const dirtyKeys = Array.from(PENDING_DIRTY_CACHE_KEYS);
        PENDING_DIRTY_CACHE_KEYS.clear();

        // 3. Keep DB cache lean locally AND await Supabase mirror prune BEFORE syncing dirty rows
        if (pendingTranslationWritesSincePrune >= 25) {
          pendingTranslationWritesSincePrune = 0;
          db.prepare(`
            DELETE FROM translation_cache
            WHERE cache_key NOT IN (
              SELECT cache_key FROM translation_cache
              ORDER BY hit_count DESC, updated_at DESC
              LIMIT ?
            )
          `).run(MAX_DB_CACHE_ROWS);

          if (getPgPool() && !isPgCircuitOpen()) {
            try {
              await pgQuery(
                `DELETE FROM translation_cache
                 WHERE cache_key NOT IN (
                   SELECT cache_key FROM translation_cache
                   ORDER BY hit_count DESC, updated_at DESC
                   LIMIT $1
                 )`,
                [MAX_DB_CACHE_ROWS]
              );
            } catch {
              // non-blocking
            }
          }
        }
        for (const k of dirtyKeys) {
          schedulePostgresRowSync('translation_cache', k, 5000);
        }
      } catch {}
    })();
  }, 60_000);
  if (typeof pendingTranslationSyncTimer.unref === 'function') {
    pendingTranslationSyncTimer.unref();
  }
}

function isEphemeralOrPiiText(text: string): boolean {
  return (
    text.length > 2200 ||
    /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i.test(text) ||
    /\+[1-9]\d{6,14}/.test(text) ||
    /#[A-Z]{2,8}-[A-Z0-9-]+/.test(text)
  );
}

function writeCachedTranslation(params: {
  cacheKey: string;
  sourceLang: string;
  targetLang: string;
  sourceText: string;
  translatedText: string;
  provider: string;
  ramOnly?: boolean;
}): void {
  if (!params.translatedText || !params.sourceText) return;
  setRamCache(params.cacheKey, params.translatedText);

  // Skip persisting ephemeral/PII strings to SQLite/Supabase to save disk & egress
  if (params.ramOnly || isEphemeralOrPiiText(params.sourceText)) return;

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
      params.sourceText.slice(0, 2200),
      params.translatedText.slice(0, 3200),
      params.provider,
      now,
      now
    );
    pendingTranslationWritesSincePrune += 1;
    hasDirtyTranslationWrites = true;
    PENDING_DIRTY_CACHE_KEYS.add(params.cacheKey);
    scheduleDebouncedTranslationSync();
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

  try {
    return await Promise.any(
      LINGVA_MIRRORS.map(async (host) => {
        const url = `${host}/api/v1/${encodeURIComponent(sl)}/${encodeURIComponent(tl)}/${encodeURIComponent(trimmed)}`;
        const res = await fetch(url, {
          headers: { Accept: 'application/json' },
          signal: AbortSignal.timeout(2800),
        });
        if (!res.ok) throw new Error('bad status');
        const json = (await res.json()) as { translation?: string };
        const out = json?.translation?.trim();
        if (!out) throw new Error('empty');
        return out;
      })
    );
  } catch {
    return null;
  }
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

async function raceProviders(
  tasks: Array<{ provider: string; run: () => Promise<string | null> }>
): Promise<{ translated: string; provider: string } | null> {
  const activeTasks = tasks.filter((t) => isProviderHealthy(t.provider));
  const pool = activeTasks.length > 0 ? activeTasks : tasks;
  if (pool.length === 0) return null;
  try {
    const wrapped = pool.map(async (t) => {
      try {
        const out = await t.run();
        if (!out || !out.trim()) {
          recordProviderOutcome(t.provider, false);
          throw new Error('empty');
        }
        recordProviderOutcome(t.provider, true);
        return { translated: out.trim(), provider: t.provider };
      } catch (err) {
        recordProviderOutcome(t.provider, false);
        throw err;
      }
    });
    return await Promise.any(wrapped);
  } catch {
    return null;
  }
}

async function runFreeTranslationCascade(
  maskedText: string,
  sourceLang: string,
  targetLang: string
): Promise<{ translated: string | null; provider: string }> {
  // Full SHA-256 hash prevents prefix collisions between distinct messages of equal length
  const flightKey = createHash('sha256')
    .update(`${sourceLang}|${targetLang}|${maskedText}`)
    .digest('hex');
  const inflight = INFLIGHT_TRANSLATIONS.get(flightKey);
  if (inflight) {
    const shared = await inflight;
    return { translated: shared.text, provider: shared.provider };
  }

  const exec = (async (): Promise<{ text: string | null; provider: string }> => {
    // Wave 1: Hedged parallel race of fastest reliable healthy providers
    const fastTasks: Array<{ provider: string; run: () => Promise<string | null> }> = [
      { provider: 'google_gtx_free', run: () => callGoogleFreeWithClient('gtx', maskedText, sourceLang, targetLang) },
      { provider: 'google_at_free', run: () => callGoogleFreeWithClient('at', maskedText, sourceLang, targetLang) },
    ];
    if (process.env.LIBRETRANSLATE_URL?.trim()) {
      fastTasks.unshift({
        provider: 'libretranslate',
        run: () => callLibreTranslateIfConfigured(maskedText, sourceLang, targetLang),
      });
    }

    const wave1 = await raceProviders(fastTasks);
    if (wave1) return { text: wave1.translated, provider: wave1.provider };

    // Wave 2: Secondary parallel race if Wave 1 providers are rate-limited/quarantined
    const wave2 = await raceProviders([
      { provider: 'duckduckgo_free', run: () => callDuckDuckGoFree(maskedText, sourceLang, targetLang) },
      { provider: 'mozhi_free', run: () => callMozhiFree(maskedText, sourceLang, targetLang) },
      { provider: 'lingva_free', run: () => callLingvaFree(maskedText, sourceLang, targetLang) },
      { provider: 'mymemory_free', run: () => callMyMemoryFree(maskedText, sourceLang, targetLang) },
    ]);
    if (wave2) return { text: wave2.translated, provider: wave2.provider };

    return { text: null, provider: 'fallback_local' };
  })();

  INFLIGHT_TRANSLATIONS.set(flightKey, exec);
  try {
    const result = await exec;
    return { translated: result.text, provider: result.provider };
  } finally {
    INFLIGHT_TRANSLATIONS.delete(flightKey);
  }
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

  if (
    !trimmed ||
    /^[\d\s.,:%+\-–—/·•€$()!?@#_]+$/.test(trimmed) ||
    /^https?:\/\/\S+$/i.test(trimmed) ||
    /^[a-zA-Z0-9_-]{8,48}$/.test(trimmed)
  ) {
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
  // Execute chunks in parallel (concurrency cap 3) for ultra-fast multilingual replies
  for (let c = 0; c < chunks.length; c += 3) {
    const batchSlice = chunks.slice(c, c + 3);
    await Promise.all(
      batchSlice.map(async (chunk) => {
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
          return;
        }

        const joined = chunk.map((cItem) => cItem.trimmed).join(BATCH_DELIMITER);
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
            return;
          }
        }

        // Fallback: translate items individually (with concurrency cap 4)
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
      })
    );
  }

  return { translations: results, cacheHits, translatedCount };
}
