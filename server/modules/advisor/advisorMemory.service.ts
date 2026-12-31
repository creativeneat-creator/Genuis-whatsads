import { getDb } from '../../db/client.ts';
import { deleteRemotePostgresRow, schedulePostgresRowSync } from '../../db/sync.service.ts';
import {
  getCachedUserMemoryContext,
  invalidateUserMemoryContext,
  setCachedUserMemoryContext,
} from './advisorCache.service.ts';
import type { AdvisorMessage } from './advisorEngine.service.ts';

export const ADVISOR_MEMORY_HASH_PREFIX = 'advisor_user_memory:';
const LAST_SYNCED_MEMORY_META = new Map<string, { sig: string; at: number }>();

export function getAdvisorMemoryCacheHash(userId: string): string {
  return `${ADVISOR_MEMORY_HASH_PREFIX}${userId}`;
}

export interface AdvisorUserMemory {
  preferredChannels: string[];
  preferredBillingModels: string[];
  businessSector?: string | null;
  targetCountries: string[];
  lastDiscussedTopic?: string | null;
  recurringGoals: string[];
  recentTopics: string[];
  preferredLanguage: string;
  recentSummary?: string | null;
  interactionCount: number;
  pastSessionsCount: number;
  lastScreen?: string | null;
  lastTab?: string | null;
  lastErrorArea?: string | null;
  frictionCount?: number;
  lastSeenAt?: string | null;
  updatedAt?: string | null;
}

export interface LoadedUserMemoryContext {
  memory: AdvisorUserMemory;
  crossSessionHistory: AdvisorMessage[];
  pastSessionsCount: number;
}

function defaultMemory(): AdvisorUserMemory {
  return {
    preferredChannels: [],
    preferredBillingModels: [],
    businessSector: null,
    targetCountries: [],
    lastDiscussedTopic: null,
    recurringGoals: [],
    recentTopics: [],
    preferredLanguage: 'fr',
    recentSummary: null,
    interactionCount: 0,
    pastSessionsCount: 0,
    lastScreen: null,
    lastTab: null,
    lastErrorArea: null,
    frictionCount: 0,
    lastSeenAt: null,
    updatedAt: null,
  };
}

export function parseAdvisorMemoryJson(raw?: string | null): AdvisorUserMemory {
  const base = defaultMemory();
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw) as Partial<AdvisorUserMemory>;
    return {
      preferredChannels: Array.isArray(parsed.preferredChannels) ? parsed.preferredChannels.slice(0, 8) : [],
      preferredBillingModels: Array.isArray(parsed.preferredBillingModels)
        ? parsed.preferredBillingModels.slice(0, 8)
        : [],
      businessSector: typeof parsed.businessSector === 'string' && parsed.businessSector ? parsed.businessSector : null,
      targetCountries: Array.isArray(parsed.targetCountries) ? parsed.targetCountries.slice(0, 10) : [],
      lastDiscussedTopic:
        typeof parsed.lastDiscussedTopic === 'string' && parsed.lastDiscussedTopic ? parsed.lastDiscussedTopic : null,
      recurringGoals: Array.isArray(parsed.recurringGoals) ? parsed.recurringGoals.slice(0, 8) : [],
      recentTopics: Array.isArray(parsed.recentTopics) ? parsed.recentTopics.slice(0, 10) : [],
      preferredLanguage:
        typeof parsed.preferredLanguage === 'string' && parsed.preferredLanguage.trim()
          ? parsed.preferredLanguage.trim()
          : 'fr',
      recentSummary: typeof parsed.recentSummary === 'string' && parsed.recentSummary ? parsed.recentSummary : null,
      interactionCount: Number(parsed.interactionCount || 0),
      pastSessionsCount: Number(parsed.pastSessionsCount || 0),
      lastScreen: typeof parsed.lastScreen === 'string' && parsed.lastScreen ? parsed.lastScreen : null,
      lastTab: typeof parsed.lastTab === 'string' && parsed.lastTab ? parsed.lastTab : null,
      lastErrorArea: typeof parsed.lastErrorArea === 'string' && parsed.lastErrorArea ? parsed.lastErrorArea : null,
      frictionCount: Number(parsed.frictionCount || 0),
      lastSeenAt: typeof parsed.lastSeenAt === 'string' ? parsed.lastSeenAt : null,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : null,
    };
  } catch {
    return base;
  }
}

/**
 * Loads the persisted cross-session memory for a user (authenticated `users.advisor_memory_json`)
 * plus up to 24 recent messages across previous `support_tickets` (`is_live_chat = 1`) so
 * returning users never have to re-explain past discussions.
 */
export function loadAdvisorUserMemoryContext(userId?: string, excludeTicketId?: string): LoadedUserMemoryContext {
  if (!userId || userId.startsWith('visitor_')) {
    return { memory: defaultMemory(), crossSessionHistory: [], pastSessionsCount: 0 };
  }

  const cacheKey = `${userId}|${excludeTicketId || 'all'}`;
  const cached = getCachedUserMemoryContext<LoadedUserMemoryContext>(cacheKey);
  if (cached) {
    return {
      memory: {
        ...cached.memory,
        preferredChannels: [...cached.memory.preferredChannels],
        preferredBillingModels: [...cached.memory.preferredBillingModels],
        targetCountries: [...cached.memory.targetCountries],
        recurringGoals: [...cached.memory.recurringGoals],
        recentTopics: [...cached.memory.recentTopics],
      },
      crossSessionHistory: cached.crossSessionHistory,
      pastSessionsCount: cached.pastSessionsCount,
    };
  }

  const db = getDb();
  let memory = defaultMemory();
  try {
    const coldRow = db
      .prepare('SELECT response_json FROM ai_cache_logs WHERE prompt_hash = ? LIMIT 1')
      .get(getAdvisorMemoryCacheHash(userId)) as { response_json?: string | null } | undefined;
    const userRow = db
      .prepare('SELECT preferred_language, advisor_memory_json FROM users WHERE id = ?')
      .get(userId) as { preferred_language?: string | null; advisor_memory_json?: string | null } | undefined;
    const rawMemory = coldRow?.response_json || userRow?.advisor_memory_json;
    if (rawMemory) {
      memory = parseAdvisorMemoryJson(rawMemory);
    } else if (userRow?.preferred_language) {
      memory.preferredLanguage = userRow.preferred_language;
    }
  } catch {}

  const crossSessionHistory: AdvisorMessage[] = [];
  let pastSessionsCount = 0;

  try {
    const pastTickets = db
      .prepare(
        `SELECT id, conversation_json, updated_at
         FROM support_tickets
         WHERE user_id = ? AND is_live_chat = 1
         ORDER BY updated_at DESC
         LIMIT 6`
      )
      .all(userId) as Array<{ id: string; conversation_json: string | null; updated_at: string }>;

    pastSessionsCount = pastTickets.length;

    const collected: AdvisorMessage[] = [];
    // Walk oldest -> newest among the recent 6 tickets (excluding current active ticket if requested)
    for (const t of [...pastTickets].reverse()) {
      if (excludeTicketId && t.id === excludeTicketId) continue;
      if (!t.conversation_json) continue;
      try {
        const msgs = JSON.parse(t.conversation_json) as AdvisorMessage[];
        if (Array.isArray(msgs)) {
          for (const m of msgs.slice(-8)) {
            if (m && typeof m.content === 'string') {
              collected.push(m);
            }
          }
        }
      } catch {}
    }

    crossSessionHistory.push(...collected.slice(-24));
  } catch {}

  memory.pastSessionsCount = Math.max(memory.pastSessionsCount, pastSessionsCount);

  const result: LoadedUserMemoryContext = {
    memory,
    crossSessionHistory,
    pastSessionsCount,
  };
  setCachedUserMemoryContext(cacheKey, result, 60_000);
  return result;
}

function normalizeStr(s: string): string {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function uniqPush(target: string[], item: string, maxLen = 8): string[] {
  const clean = item.trim();
  if (!clean) return target;
  const filtered = target.filter((x) => x.toLowerCase() !== clean.toLowerCase());
  return [clean, ...filtered].slice(0, maxLen);
}

/**
 * Extracts structured signals (channels, billing models, country codes, sector, goals, language, summary)
 * from a turn and updates the user's persistent cross-session memory profile.
 */
export function extractAndMergeAdvisorMemory(
  existing: AdvisorUserMemory,
  params: {
    userMessage: string;
    matchedTopic?: string;
    aiSummary?: string;
    pastSessionsCount?: number;
    detectedLanguage?: string;
    currentScreen?: string;
    currentTab?: string;
    recentErrorArea?: string;
  }
): AdvisorUserMemory {
  const next: AdvisorUserMemory = {
    ...existing,
    preferredChannels: [...existing.preferredChannels],
    preferredBillingModels: [...existing.preferredBillingModels],
    targetCountries: [...existing.targetCountries],
    recurringGoals: [...existing.recurringGoals],
    recentTopics: [...existing.recentTopics],
  };

  const norm = normalizeStr(params.userMessage);
  const now = new Date().toISOString();

  // Detect channels mentioned
  const channelDetections: Array<[RegExp, string]> = [
    [/\btik\s*tok\b/i, 'TikTok'],
    [/\byoutube\b|\byt\b/i, 'YouTube'],
    [/\bstatut\s*whatsapp\b|\bwhatsapp\s*status\b/i, 'Statut WhatsApp'],
    [/\bchaine\s*whatsapp\b|\bwhatsapp\s*channel\b/i, 'Chaîne WhatsApp'],
    [/\bwhatsapp\b/i, 'WhatsApp'],
    [/\binstagram\b|\breels\b/i, 'Instagram'],
    [/\bfacebook\b|\bmeta\b/i, 'Facebook'],
    [/\btelegram\b/i, 'Telegram'],
    [/\bweb\s*partenaire\b|\bsite\s*web\b/i, 'Web Partenaires'],
  ];
  for (const [rx, label] of channelDetections) {
    if (rx.test(norm)) {
      next.preferredChannels = uniqPush(next.preferredChannels, label, 6);
    }
  }

  // Detect billing models mentioned
  const modelDetections: Array<[RegExp, string]> = [
    [/\bcpv\b/i, 'CPV'],
    [/\bcpm\b/i, 'CPM'],
    [/\bcpc\b/i, 'CPC'],
    [/\bcpl\b/i, 'CPL'],
    [/\bcpa\b/i, 'CPA'],
    [/\bcpd\b/i, 'CPD'],
    [/\bforfait\b/i, 'FORFAIT'],
    [/\bhybride?\b|\bhybrid\b/i, 'HYBRIDE'],
  ];
  for (const [rx, label] of modelDetections) {
    if (rx.test(norm)) {
      next.preferredBillingModels = uniqPush(next.preferredBillingModels, label, 6);
    }
  }

  // Detect country / market mentions
  const countryDetections: Array<[RegExp, string]> = [
    [/\bbenin\b|\bcotonou\b/i, 'BJ (Bénin)'],
    [/\bcote\s*d[' ]?ivoire\b|\babidjan\b/i, "CI (Côte d'Ivoire)"],
    [/\bsenegal\b|\bdakar\b/i, 'SN (Sénégal)'],
    [/\btogo\b|\blome\b/i, 'TG (Togo)'],
    [/\bcameroun\b|\bdouala\b|\byaounde\b/i, 'CM (Cameroun)'],
    [/\bburkina\b|\bouagadougou\b/i, 'BF (Burkina Faso)'],
    [/\bmali\b|\bbamako\b/i, 'ML (Mali)'],
    [/\bfrance\b|\bparis\b/i, 'FR (France)'],
    [/\bcanada\b/i, 'CA (Canada)'],
    [/\bguinee\b|\bconakry\b/i, 'GN (Guinée)'],
    [/\bnigeria\b|\blagos\b/i, 'NG (Nigeria)'],
    [/\bcongo\b|\bkinshasa\b|\bbrazzaville\b/i, 'CD/CG (Congo)'],
  ];
  for (const [rx, label] of countryDetections) {
    if (rx.test(norm)) {
      next.targetCountries = uniqPush(next.targetCountries, label, 8);
    }
  }

  // Detect business sector / niche cleanly across FR/EN/ES/DE/PT
  const sectorMatch = params.userMessage.match(
    /(?:je vends|ma boutique|mon entreprise|mon activité|mon business|mon secteur|je fais dans|i sell|my business is|my shop sells|vendo|mi negocio es|ich verkaufe|mein geschäft|meu negócio)\s+(?:de\s+|du\s+|des\s+|d['’]|l['’]|les\s+|la\s+|le\s+|el\s+|los\s+|las\s+)?([a-zA-ZÀ-ÿ0-9 '-]{3,38})/i
  );
  if (sectorMatch && sectorMatch[1]) {
    const cleanedSector = sectorMatch[1]
      .replace(/\b(et je|mais je|pour|avec|sur|dans|qui|que|comment|combien|avec un|avec une|avec des|and i|but i|for|with|y yo|und ich|e eu)\b.*$/i, '')
      .trim()
      .replace(/[.,!?;:'"-]+$/, '');
    if (cleanedSector.length >= 3) {
      next.businessSector = cleanedSector;
    }
  }

  // Detect recurring goals
  const goalDetections: Array<[RegExp, string]> = [
    [/\b(vendre|ventes|conversion|commander|clients|acheteurs|sales|leads)\b/i, 'Ventes & Conversions'],
    [/\b(express\s*checkout|commande\s*express|fiche\s*produit|bundle|paliers?)\b/i, 'Express Checkout'],
    [/\b(notoriete|visibilite|vues|awareness|views|reach)\b/i, 'Notoriété & Vues'],
    [/\b(retrait|retirer|gagner|revenus|monetiser|payout|withdraw|earn)\b/i, 'Gains & Retraits'],
    [/\b(site\s*web|web\s*ads|monetiser\s*site|smart\s*link|sdk)\b/i, 'Écosystème Web & Liens'],
    [/\b(agence|marque blanche|agency|white label)\b/i, 'Pilotage Agence'],
    [/\b(communaute|xp|certification|badge|defi|challenge|pioneer)\b/i, 'Community & Paliers'],
    [/\b(studio\s*cr[eé]a|ai\s*studio|studio\s*ia|detourage|retouche|mannequin|catalogue\s*qr|voix\s*off|filigrane|storyboard|video\s*2\.?5d)\b/i, 'Création Médias Studio Créa'],
  ];
  for (const [rx, goal] of goalDetections) {
    if (rx.test(norm)) {
      next.recurringGoals = uniqPush(next.recurringGoals, goal, 5);
    }
  }

  if (params.currentScreen) next.lastScreen = params.currentScreen.slice(0, 48);
  if (params.currentTab) next.lastTab = params.currentTab.slice(0, 48);
  if (params.recentErrorArea) {
    next.lastErrorArea = params.recentErrorArea.slice(0, 48);
    next.frictionCount = Number(existing.frictionCount || 0) + 1;
  }

  // Language preference continuity across all world languages
  if (params.detectedLanguage && params.detectedLanguage.trim()) {
    next.preferredLanguage = params.detectedLanguage.trim();
  } else {
    const enMarkers = (norm.match(/\b(how|what|why|when|where|can i|does|pricing|withdraw|campaign|publisher|advertiser|hello|thanks|please)\b/g) || []).length;
    const frMarkers = (norm.match(/\b(comment|combien|pourquoi|quand|puis|campagne|tarif|retrait|bonjour|merci|editeur|annonceur|fonctionne)\b/g) || []).length;
    const esMarkers = (norm.match(/\b(hola|gracias|como|cuanto|precio|campana|retiro|ayuda|saldo|cuenta)\b/g) || []).length;
    const deMarkers = (norm.match(/\b(hallo|danke|wie|preis|kosten|kampagne|auszahlung|hilfe|guthaben|konto)\b/g) || []).length;
    const ptMarkers = (norm.match(/\b(ola|obrigado|quanto|preco|campanha|saque|ajuda|saldo|conta)\b/g) || []).length;
    const maxScore = Math.max(enMarkers, frMarkers, esMarkers, deMarkers, ptMarkers);
    if (maxScore > 0) {
      if (enMarkers === maxScore && enMarkers >= 1) next.preferredLanguage = 'en';
      else if (esMarkers === maxScore && esMarkers >= 1) next.preferredLanguage = 'es';
      else if (deMarkers === maxScore && deMarkers >= 1) next.preferredLanguage = 'de';
      else if (ptMarkers === maxScore && ptMarkers >= 1) next.preferredLanguage = 'pt';
      else if (frMarkers === maxScore) next.preferredLanguage = 'fr';
    }
  }

  if (params.matchedTopic && !['greeting', 'closing_satisfied', 'general_welcome'].includes(params.matchedTopic)) {
    next.lastDiscussedTopic = params.matchedTopic;
    next.recentTopics = uniqPush(next.recentTopics, params.matchedTopic, 8);
  }

  if (params.aiSummary && params.aiSummary.trim()) {
    next.recentSummary = params.aiSummary.trim().slice(0, 420);
  } else if (params.userMessage.trim().length > 18) {
    const snippet = params.userMessage.trim().slice(0, 180);
    const topicPart = next.lastDiscussedTopic ? `[${next.lastDiscussedTopic}] ` : '';
    next.recentSummary = `${topicPart}${snippet}`;
  }

  next.interactionCount = Number(existing.interactionCount || 0) + 1;
  if (typeof params.pastSessionsCount === 'number') {
    next.pastSessionsCount = params.pastSessionsCount;
  }
  next.lastSeenAt = now;
  next.updatedAt = now;

  return next;
}

function buildSemanticMemorySig(m: AdvisorUserMemory): string {
  return JSON.stringify([
    m.preferredChannels,
    m.preferredBillingModels,
    m.businessSector || '',
    m.targetCountries,
    m.lastDiscussedTopic || '',
    m.recurringGoals,
    m.preferredLanguage || 'fr',
    m.lastScreen || '',
    m.lastTab || '',
    m.lastErrorArea || '',
    m.recentSummary || '',
  ]);
}

export function saveAdvisorUserMemory(userId: string, memory: AdvisorUserMemory): void {
  if (!userId || userId.startsWith('visitor_')) return;
  try {
    const db = getDb();
    const serialized = JSON.stringify(memory);
    const now = new Date().toISOString();
    const memHash = getAdvisorMemoryCacheHash(userId);

    // Never bump users.updated_at for chat memory so global Marketplace/Creator user caches are never busted!
    db.prepare('UPDATE users SET advisor_memory_json = ? WHERE id = ?').run(serialized, userId);

    // Persist cross-container memory in cold ai_cache_logs row synced independently
    db.prepare(
      `INSERT INTO ai_cache_logs (prompt_hash, user_id, task_type, response_json, tokens_estimated, created_at)
       VALUES (?, ?, 'advisor_user_memory', ?, 0, ?)
       ON CONFLICT(prompt_hash) DO UPDATE SET
         response_json = excluded.response_json,
         created_at = excluded.created_at`
    ).run(memHash, userId, serialized, now);

    invalidateUserMemoryContext(userId);

    const sig = buildSemanticMemorySig(memory);
    const prev = LAST_SYNCED_MEMORY_META.get(userId);
    const nowMs = Date.now();
    // Only queue Supabase Postgres write when semantic preferences changed OR after 5 min cooldown
    if (!prev || prev.sig !== sig || nowMs - prev.at >= 5 * 60_000) {
      if (LAST_SYNCED_MEMORY_META.size > 1500) {
        LAST_SYNCED_MEMORY_META.clear();
      }
      LAST_SYNCED_MEMORY_META.set(userId, { sig, at: nowMs });
      schedulePostgresRowSync('ai_cache_logs', memHash, 15_000);
    }
  } catch {}
}

export function clearAdvisorUserMemory(userId: string): AdvisorUserMemory {
  const empty = defaultMemory();
  if (!userId || userId.startsWith('visitor_')) return empty;
  try {
    const db = getDb();
    const memHash = getAdvisorMemoryCacheHash(userId);
    db.prepare("UPDATE users SET advisor_memory_json = '{}' WHERE id = ?").run(userId);
    db.prepare('DELETE FROM ai_cache_logs WHERE prompt_hash = ?').run(memHash);
    LAST_SYNCED_MEMORY_META.delete(userId);
    invalidateUserMemoryContext(userId);
    void deleteRemotePostgresRow('ai_cache_logs', memHash).catch(() => {});
  } catch {}
  return empty;
}

/**
 * Formats a concise human-readable memory context summary in the user's active language.
 */
export function formatMemorySummaryForPrompt(memory: AdvisorUserMemory, lang = 'fr'): string {
  const base = String(lang || 'fr').toLowerCase().split('-')[0];
  const labels =
    base === 'en'
      ? { ch: 'Channels', bm: 'Billing models', sec: 'Business', co: 'Markets', gl: 'Goals', tp: 'Last topic', sm: 'Summary' }
      : base === 'es'
      ? { ch: 'Canales', bm: 'Modelos', sec: 'Sector', co: 'Mercados', gl: 'Objetivos', tp: 'Último tema', sm: 'Resumen' }
      : base === 'de'
      ? { ch: 'Kanäle', bm: 'Abrechnung', sec: 'Branche', co: 'Märkte', gl: 'Ziele', tp: 'Letztes Thema', sm: 'Notiz' }
      : base === 'pt'
      ? { ch: 'Canais', bm: 'Modelos', sec: 'Setor', co: 'Mercados', gl: 'Objetivos', tp: 'Último tema', sm: 'Resumo' }
      : base === 'ar'
      ? { ch: 'القنوات', bm: 'النماذج', sec: 'النشاط', co: 'الأسواق', gl: 'الأهداف', tp: 'آخر موضوع', sm: 'ملخص' }
      : { ch: 'Canaux', bm: 'Modèles', sec: 'Secteur', co: 'Marchés', gl: 'Objectifs', tp: 'Dernier sujet', sm: 'Mémo' };
  const lines: string[] = [];
  if (memory.preferredChannels.length > 0) lines.push(`• ${labels.ch} : ${memory.preferredChannels.join(', ')}`);
  if (memory.preferredBillingModels.length > 0) lines.push(`• ${labels.bm} : ${memory.preferredBillingModels.join(', ')}`);
  if (memory.businessSector) lines.push(`• ${labels.sec} : ${memory.businessSector}`);
  if (memory.targetCountries.length > 0) lines.push(`• ${labels.co} : ${memory.targetCountries.join(', ')}`);
  if (memory.recurringGoals.length > 0) lines.push(`• ${labels.gl} : ${memory.recurringGoals.join(', ')}`);
  if (memory.lastDiscussedTopic) lines.push(`• ${labels.tp} : ${memory.lastDiscussedTopic}`);
  if (memory.recentSummary) lines.push(`• ${labels.sm} : ${memory.recentSummary}`);
  return lines.join('\n');
}
