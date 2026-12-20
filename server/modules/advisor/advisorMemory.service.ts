import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import type { AdvisorMessage } from './advisorEngine.service.ts';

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

  const db = getDb();
  let memory = defaultMemory();
  try {
    const userRow = db
      .prepare('SELECT preferred_language, advisor_memory_json FROM users WHERE id = ?')
      .get(userId) as { preferred_language?: string | null; advisor_memory_json?: string | null } | undefined;
    if (userRow) {
      memory = parseAdvisorMemoryJson(userRow.advisor_memory_json);
      if (userRow.preferred_language && !userRow.advisor_memory_json) {
        memory.preferredLanguage = userRow.preferred_language;
      }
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

  return {
    memory,
    crossSessionHistory,
    pastSessionsCount,
  };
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

  // Detect business sector / niche if user expresses what they sell or run
  const sectorMatch = params.userMessage.match(
    /(?:je vends|ma boutique|mon entreprise|mon activité|mon business|secteur|domaine|je fais dans|i sell|my business is)\s+(?:de\s+|du\s+|des\s+|d['’]|l['’])?([a-zA-ZÀ-ÿ0-9 ,'-]{3,45})/i
  );
  if (sectorMatch && sectorMatch[1]) {
    next.businessSector = sectorMatch[1].trim().replace(/[.,!?]+$/, '');
  }

  // Detect recurring goals
  const goalDetections: Array<[RegExp, string]> = [
    [/\b(vendre|ventes|conversion|commander|clients|acheteurs|sales|leads)\b/i, 'Ventes & Conversions'],
    [/\b(notoriete|visibilite|vues|awareness|views|reach)\b/i, 'Notoriété & Vues'],
    [/\b(retrait|retirer|gagner|revenus|monetiser|payout|withdraw|earn)\b/i, 'Gains & Retraits'],
    [/\b(agence|clients|marque blanche|agency|white label)\b/i, 'Pilotage Agence'],
    [/\b(communaute|xp|certification|badge|defi|challenge|pioneer)\b/i, 'Community & Paliers'],
    [/\b(studio\s*cr[eé]a|ai\s*studio|studio\s*ia|detourage|retouche|mannequin|catalogue\s*qr|wan\s*2\.1|voix\s*off|filigrane|storyboard|video\s*2\.?5d|flux)\b/i, 'Création Médias Studio Créa'],
  ];
  for (const [rx, goal] of goalDetections) {
    if (rx.test(norm)) {
      next.recurringGoals = uniqPush(next.recurringGoals, goal, 5);
    }
  }

  // Language preference continuity across all world languages
  if (params.detectedLanguage && params.detectedLanguage.trim()) {
    next.preferredLanguage = params.detectedLanguage.trim();
  } else {
    const enMarkers = (norm.match(/\b(how|what|why|when|where|can i|does|pricing|withdraw|campaign|publisher|advertiser|hello|thanks|please)\b/g) || []).length;
    const frMarkers = (norm.match(/\b(comment|combien|pourquoi|quand|puis|campagne|tarif|retrait|bonjour|merci|editeur|annonceur|fonctionne)\b/g) || []).length;
    if (enMarkers > frMarkers && enMarkers >= 2) {
      next.preferredLanguage = 'en';
    } else if (frMarkers > 0) {
      next.preferredLanguage = 'fr';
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

export function saveAdvisorUserMemory(userId: string, memory: AdvisorUserMemory): void {
  if (!userId || userId.startsWith('visitor_')) return;
  try {
    const db = getDb();
    db.prepare('UPDATE users SET advisor_memory_json = ?, updated_at = ? WHERE id = ?').run(
      JSON.stringify(memory),
      new Date().toISOString(),
      userId
    );
    schedulePostgresTablesSync(['users'], 400);
  } catch {}
}

export function clearAdvisorUserMemory(userId: string): AdvisorUserMemory {
  const empty = defaultMemory();
  if (!userId || userId.startsWith('visitor_')) return empty;
  try {
    const db = getDb();
    db.prepare("UPDATE users SET advisor_memory_json = '{}', updated_at = ? WHERE id = ?").run(
      new Date().toISOString(),
      userId
    );
    schedulePostgresTablesSync(['users'], 400);
  } catch {}
  return empty;
}

/**
 * Formats a concise human-readable memory context summary for the Advisor engine & Gemini prompt.
 */
export function formatMemorySummaryForPrompt(memory: AdvisorUserMemory): string {
  const lines: string[] = [];
  if (memory.preferredChannels.length > 0) {
    lines.push(`• Canaux d'intérêt mémorisés : ${memory.preferredChannels.join(', ')}`);
  }
  if (memory.preferredBillingModels.length > 0) {
    lines.push(`• Modèles de facturation évoqués : ${memory.preferredBillingModels.join(', ')}`);
  }
  if (memory.businessSector) {
    lines.push(`• Secteur / activité de l'utilisateur : ${memory.businessSector}`);
  }
  if (memory.targetCountries.length > 0) {
    lines.push(`• Pays / marchés ciblés évoqués : ${memory.targetCountries.join(', ')}`);
  }
  if (memory.recurringGoals.length > 0) {
    lines.push(`• Objectifs principaux : ${memory.recurringGoals.join(', ')}`);
  }
  if (memory.lastDiscussedTopic) {
    lines.push(`• Dernier sujet approfondi : ${memory.lastDiscussedTopic}`);
  }
  if (memory.recentSummary) {
    lines.push(`• Mémo récent : ${memory.recentSummary}`);
  }
  if (lines.length === 0) return '';
  return lines.join('\n');
}
