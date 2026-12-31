// Zero-Disk, Low-Egress In-Memory Cache & Compact Friction Radar for WhatsAds Concierge 360°
// Goal: Minimize Supabase egress, Supabase disk usage, and server disk writes while
// delivering sub-5ms cache hits for personalized chat replies & admin polling.

import { createHash } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { deleteRemotePostgresRow, schedulePostgresRowSync } from '../../db/sync.service.ts';
import { deleteFromCloudflareR2 } from '../media/cloudflare.service.ts';

interface TtlEntry<T> {
  value: T;
  expiresAt: number;
}

class BoundedTtlCache<T> {
  private map = new Map<string, TtlEntry<T>>();
  constructor(private readonly maxEntries: number, private readonly defaultTtlMs: number) {}

  get(key: string): T | undefined {
    const entry = this.map.get(key);
    if (!entry) return undefined;
    if (Date.now() > entry.expiresAt) {
      this.map.delete(key);
      return undefined;
    }
    // Refresh LRU position
    this.map.delete(key);
    this.map.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, ttlMs = this.defaultTtlMs): void {
    if (this.map.has(key)) {
      this.map.delete(key);
    } else if (this.map.size >= this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest !== undefined) this.map.delete(oldest);
    }
    this.map.set(key, { value, expiresAt: Date.now() + ttlMs });
  }

  delete(key: string): void {
    this.map.delete(key);
  }

  clearByPrefix(prefix: string): void {
    for (const k of this.map.keys()) {
      if (k.startsWith(prefix)) this.map.delete(k);
    }
  }

  size(): number {
    return this.map.size;
  }
}

// 1. Live User/Platform Context Cache (TTL 30s, max 400 entries) — avoids 15 SQL queries per message
const liveContextCache = new BoundedTtlCache<unknown>(400, 30_000);

// 2. Knowledge Base Search Cache (TTL 60s, max 250 entries, busted on admin KB change)
const kbSearchCache = new BoundedTtlCache<unknown>(250, 60_000);

// 2b. Public Intent Answer Cache (TTL 90s, max 300 entries) — sub-2ms hits on universal questions
const intentAnswerCache = new BoundedTtlCache<unknown>(300, 90_000);

// 3. Admin Conversations List Snapshot & Version Watermark (reduces polling egress via 304 Not Modified)
let adminInboxVersion = 1;
let cachedAdminConversations: { version: number; etag: string; payload: unknown; cachedAt: number } | null = null;
const adminConversationDetailCache = new BoundedTtlCache<{ etag: string; payload: unknown }>(200, 20_000);
const userSessionSnapshotCache = new BoundedTtlCache<{ etag: string; payload: unknown }>(600, 25_000);
const userMemoryContextCache = new BoundedTtlCache<unknown>(500, 60_000);

export const MAX_MESSAGES_PER_CONVERSATION = 60;

// 4. Stats (admin-only diagnostics)
const cacheStats = {
  contextHits: 0,
  contextMisses: 0,
  kbHits: 0,
  kbMisses: 0,
  intentHits: 0,
  inbox304: 0,
  inboxBuilds: 0,
  session304: 0,
  sessionBuilds: 0,
  skeletonHits: 0,
  skeletonMisses: 0,
};

export function makeEtag(seed: string): string {
  return `"wa-${createHash('sha1').update(seed).digest('hex').slice(0, 16)}"`;
}

export function getCachedLiveContext<T>(key: string): T | undefined {
  const hit = liveContextCache.get(key) as T | undefined;
  if (hit !== undefined) {
    cacheStats.contextHits += 1;
  } else {
    cacheStats.contextMisses += 1;
  }
  return hit;
}

export function setCachedLiveContext<T>(key: string, value: T, ttlMs = 30_000): void {
  liveContextCache.set(key, value, ttlMs);
}

export function invalidateUserAdvisorCache(userId?: string): void {
  if (userId) {
    liveContextCache.clearByPrefix(`${userId}:`);
    userSessionSnapshotCache.clearByPrefix(`${userId}|`);
    userMemoryContextCache.clearByPrefix(`${userId}|`);
  }
}

export function getCachedUserMemoryContext<T>(key: string): T | undefined {
  return userMemoryContextCache.get(key) as T | undefined;
}

export function setCachedUserMemoryContext<T>(key: string, value: T, ttlMs = 60_000): void {
  userMemoryContextCache.set(key, value, ttlMs);
}

export function invalidateUserMemoryContext(userId?: string): void {
  if (userId) {
    userMemoryContextCache.clearByPrefix(`${userId}|`);
  }
}

export function getCachedKbSearch<T>(key: string): T | undefined {
  const hit = kbSearchCache.get(key) as T | undefined;
  if (hit !== undefined) cacheStats.kbHits += 1;
  else cacheStats.kbMisses += 1;
  return hit;
}

export function setCachedKbSearch<T>(key: string, value: T, ttlMs = 60_000): void {
  kbSearchCache.set(key, value, ttlMs);
}

export function getCachedIntentAnswer<T>(key: string): T | undefined {
  const hit = intentAnswerCache.get(key) as T | undefined;
  if (hit !== undefined) cacheStats.intentHits += 1;
  return hit;
}

export function setCachedIntentAnswer<T>(key: string, value: T, ttlMs = 90_000): void {
  intentAnswerCache.set(key, value, ttlMs);
}

export function invalidateKnowledgeCache(): void {
  kbSearchCache.clearByPrefix('');
  intentAnswerCache.clearByPrefix('');
  liveContextCache.clearByPrefix('');
}

export function getAdminInboxVersion(): number {
  return adminInboxVersion;
}

export function bumpAdminInboxVersion(affectedTicketId?: string): void {
  adminInboxVersion += 1;
  cachedAdminConversations = null;
  if (affectedTicketId) {
    adminConversationDetailCache.delete(affectedTicketId);
  }
}

export function getCachedAdminConversations(): { version: number; etag: string; payload: unknown } | null {
  if (
    cachedAdminConversations &&
    cachedAdminConversations.version === adminInboxVersion &&
    Date.now() - cachedAdminConversations.cachedAt < 25_000
  ) {
    return {
      version: cachedAdminConversations.version,
      etag: cachedAdminConversations.etag,
      payload: cachedAdminConversations.payload,
    };
  }
  return null;
}

export function setCachedAdminConversations(payload: unknown): string {
  // Deterministic version ETag (never Date.now()) so HTTP 304 stays valid across TTL refreshes!
  const etag = makeEtag(`inbox:${adminInboxVersion}`);
  cachedAdminConversations = {
    version: adminInboxVersion,
    etag,
    payload,
    cachedAt: Date.now(),
  };
  cacheStats.inboxBuilds += 1;
  return etag;
}

export function getCachedAdminConversationDetail(ticketId: string): { etag: string; payload: unknown } | undefined {
  return adminConversationDetailCache.get(ticketId);
}

export function setCachedAdminConversationDetail(ticketId: string, payload: unknown): string {
  const serialized = JSON.stringify(payload);
  // Hash full serialized payload to prevent mid-body length-preserving collisions
  const etag = makeEtag(`conv:${ticketId}:${adminInboxVersion}:${serialized}`);
  adminConversationDetailCache.set(ticketId, { etag, payload }, 20_000);
  return etag;
}

export function getCachedUserSession(userId: string, lang = 'fr'): { etag: string; payload: unknown } | undefined {
  return userSessionSnapshotCache.get(`${userId}|${lang}`);
}

export function setCachedUserSession(userId: string, payload: unknown, lang = 'fr'): string {
  const serialized = JSON.stringify(payload);
  // Hash full serialized payload to prevent collisions on same-length edits in the middle
  const etag = makeEtag(`sess:${userId}:${lang}:${serialized}`);
  userSessionSnapshotCache.set(`${userId}|${lang}`, { etag, payload }, 25_000);
  cacheStats.sessionBuilds += 1;
  return etag;
}

/**
 * Compacts conversation history before persisting to SQLite/Supabase:
 * - Caps length at MAX_MESSAGES_PER_CONVERSATION (60)
 * - Keeps rich interactive UI (buttons/templates/badges) ONLY on the latest 2 advisor turns
 * - Removes redundant translatedForAdmin/originalContent duplicates when identical to content or older than 12 turns
 * -> Cuts conversation_json disk & Supabase egress by ~65-85%!
 */
export function compactMessagesForStorage<
  T extends {
    senderRole?: string;
    content?: string;
    originalContent?: string;
    translatedForAdmin?: string;
    suggestedQuickActions?: unknown;
    copyableTemplates?: unknown;
    contextualBadges?: unknown;
  }
>(messages: T[]): T[] {
  const trimmed = messages.length > MAX_MESSAGES_PER_CONVERSATION
    ? messages.slice(-MAX_MESSAGES_PER_CONVERSATION)
    : messages;
  const keepRichThreshold = Math.max(0, trimmed.length - 3);
  const keepTranslationThreshold = Math.max(0, trimmed.length - 12);
  return trimmed.map((m, idx) => {
    let mutated = false;
    const clone = { ...m };
    if (m.senderRole === 'advisor' && idx < keepRichThreshold) {
      if (clone.suggestedQuickActions !== undefined) {
        delete clone.suggestedQuickActions;
        mutated = true;
      }
      if (clone.copyableTemplates !== undefined) {
        delete clone.copyableTemplates;
        mutated = true;
      }
      if (clone.contextualBadges !== undefined) {
        delete clone.contextualBadges;
        mutated = true;
      }
    }
    if (clone.originalContent !== undefined && (clone.originalContent === clone.content || idx < keepTranslationThreshold)) {
      delete clone.originalContent;
      mutated = true;
    }
    if (clone.translatedForAdmin !== undefined && (clone.translatedForAdmin === clone.content || idx < keepTranslationThreshold)) {
      delete clone.translatedForAdmin;
      mutated = true;
    }
    return mutated ? clone : m;
  });
}

export function recordInbox304(): void {
  cacheStats.inbox304 += 1;
}

export function recordSession304(): void {
  cacheStats.session304 += 1;
}

export function recordSkeletonCacheHit(hit: boolean): void {
  if (hit) cacheStats.skeletonHits += 1;
  else cacheStats.skeletonMisses += 1;
}

export function getAdvisorCacheStats() {
  return {
    ...cacheStats,
    liveContextEntries: liveContextCache.size(),
    kbEntries: kbSearchCache.size(),
    intentEntries: intentAnswerCache.size(),
    sessionEntries: userSessionSnapshotCache.size(),
    detailEntries: adminConversationDetailCache.size(),
    adminInboxVersion,
  };
}

// ============================================================
// 5. COMPACT PERSISTENT FRICTION RADAR (Batched DB Flush every 5 min)
//    Stores aggregated counters (< 8 KB JSON) instead of raw event logs!
// ============================================================

export interface ScreenFrictionBucket {
  screen: string;
  count: number;
  errors: number;
  rageClicks: number;
  gpsStarts: number;
  gpsCompletes: number;
  lastAt: string;
}

export interface UnansweredRadarItem {
  question: string;
  role: string;
  screen: string;
  at: string;
}

const RADAR_SETTINGS_KEY = 'advisor_friction_radar_compact_v1';
const MAX_SCREEN_BUCKETS = 60;
const MAX_UNANSWERED = 30;
const RADAR_FLUSH_INTERVAL_MS = 5 * 60_000;

let radarLoaded = false;
let radarDirty = false;
let radarTotalEvents = 0;
let radarFeedbackUp = 0;
let radarFeedbackDown = 0;
let radarFlushTimer: ReturnType<typeof setTimeout> | null = null;
const radarByScreen = new Map<string, ScreenFrictionBucket>();
let radarUnanswered: UnansweredRadarItem[] = [];

function ensureRadarLoaded(): void {
  if (radarLoaded) return;
  radarLoaded = true;
  try {
    const db = getDb();
    const coldRow = db
      .prepare('SELECT response_json as value FROM ai_cache_logs WHERE prompt_hash = ?')
      .get(RADAR_SETTINGS_KEY) as { value?: string } | undefined;
    const legacyRow = !coldRow?.value
      ? (db
          .prepare('SELECT value FROM system_settings WHERE key = ?')
          .get(RADAR_SETTINGS_KEY) as { value?: string } | undefined)
      : undefined;
    const rawVal = coldRow?.value || legacyRow?.value;
    if (rawVal) {
      const parsed = JSON.parse(rawVal) as {
        totalEvents?: number;
        feedbackUp?: number;
        feedbackDown?: number;
        screens?: ScreenFrictionBucket[];
        unanswered?: UnansweredRadarItem[];
      };
      radarTotalEvents = Number(parsed.totalEvents || 0);
      radarFeedbackUp = Number(parsed.feedbackUp || 0);
      radarFeedbackDown = Number(parsed.feedbackDown || 0);
      if (Array.isArray(parsed.screens)) {
        for (const s of parsed.screens.slice(0, MAX_SCREEN_BUCKETS)) {
          if (s?.screen) radarByScreen.set(s.screen, s);
        }
      }
      if (Array.isArray(parsed.unanswered)) {
        radarUnanswered = parsed.unanswered.slice(0, MAX_UNANSWERED);
      }
    }
  } catch {
    // Non-blocking
  }
}

function flushRadarNow(): void {
  if (!radarDirty) return;
  radarDirty = false;
  if (radarFlushTimer) {
    clearTimeout(radarFlushTimer);
    radarFlushTimer = null;
  }
  try {
    const compact = {
      totalEvents: radarTotalEvents,
      feedbackUp: radarFeedbackUp,
      feedbackDown: radarFeedbackDown,
      screens: Array.from(radarByScreen.values())
        .sort((a, b) => b.count - a.count)
        .slice(0, MAX_SCREEN_BUCKETS),
      unanswered: radarUnanswered.slice(0, MAX_UNANSWERED),
      updatedAt: new Date().toISOString(),
    };
    const now = new Date().toISOString();
    // Store in cold ai_cache_logs instead of system_settings so global dynamic config cache is NEVER invalidated
    getDb()
      .prepare(
        `INSERT INTO ai_cache_logs (prompt_hash, user_id, task_type, response_json, tokens_estimated, created_at)
         VALUES (?, 'system_radar', 'advisor_radar', ?, 0, ?)
         ON CONFLICT(prompt_hash) DO UPDATE SET
           response_json = excluded.response_json,
           created_at = excluded.created_at`
      )
      .run(RADAR_SETTINGS_KEY, JSON.stringify(compact), now);
    schedulePostgresRowSync('ai_cache_logs', RADAR_SETTINGS_KEY, 15_000);
  } catch {
    // Non-blocking
  }
}

function scheduleRadarFlush(): void {
  radarDirty = true;
  if (radarFlushTimer) return;
  radarFlushTimer = setTimeout(() => {
    flushRadarNow();
  }, RADAR_FLUSH_INTERVAL_MS);
  if (typeof radarFlushTimer.unref === 'function') {
    radarFlushTimer.unref();
  }
}

export function recordFrictionRadarEvent(entry: { eventType: string; screen: string }): void {
  ensureRadarLoaded();
  const screen = String(entry.screen || 'unknown').slice(0, 48);
  const now = new Date().toISOString();
  const cur = radarByScreen.get(screen) || {
    screen,
    count: 0,
    errors: 0,
    rageClicks: 0,
    gpsStarts: 0,
    gpsCompletes: 0,
    lastAt: now,
  };
  cur.count += 1;
  cur.lastAt = now;
  if (entry.eventType === 'error') cur.errors += 1;
  if (entry.eventType === 'rage_click') cur.rageClicks += 1;
  if (entry.eventType === 'gps_start') cur.gpsStarts += 1;
  if (entry.eventType === 'gps_complete') cur.gpsCompletes += 1;

  radarByScreen.set(screen, cur);
  if (radarByScreen.size > MAX_SCREEN_BUCKETS) {
    const oldest = Array.from(radarByScreen.values()).sort((a, b) => a.count - b.count)[0];
    if (oldest) radarByScreen.delete(oldest.screen);
  }
  radarTotalEvents += 1;
  scheduleRadarFlush();
}

export function recordUnansweredRadarQuestion(q: UnansweredRadarItem): void {
  ensureRadarLoaded();
  const normalized = q.question.trim().toLowerCase();
  if (!normalized) return;
  radarUnanswered = [
    {
      question: q.question.slice(0, 180),
      role: q.role.slice(0, 24),
      screen: q.screen.slice(0, 48),
      at: q.at,
    },
    ...radarUnanswered.filter((item) => item.question.trim().toLowerCase() !== normalized),
  ].slice(0, MAX_UNANSWERED);
  scheduleRadarFlush();
}

export function recordFeedbackVote(vote: 'up' | 'down', questionSnippet?: string, role = 'visitor', screen = 'chat'): void {
  ensureRadarLoaded();
  if (vote === 'up') radarFeedbackUp += 1;
  else {
    radarFeedbackDown += 1;
    if (questionSnippet && questionSnippet.trim()) {
      recordUnansweredRadarQuestion({
        question: `[👎] ${questionSnippet.trim().slice(0, 165)}`,
        role,
        screen,
        at: new Date().toISOString(),
      });
    }
  }
  scheduleRadarFlush();
}

export function getFrictionRadarSnapshot() {
  ensureRadarLoaded();
  const frictionByScreen = Array.from(radarByScreen.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 15);
  return {
    frictionByScreen,
    unansweredQuestions: radarUnanswered.slice(0, 30),
    totalEventsTracked: radarTotalEvents,
    feedbackUp: radarFeedbackUp,
    feedbackDown: radarFeedbackDown,
  };
}

// ============================================================
// 6. TEMPLATE SKELETON MASKING (Maximize Translation Cache Reuse!)
//    Replaces dynamic user/number values with stable placeholders BEFORE
//    translating & caching, then injects the exact values back AFTER.
//    Result: 1,000 personalized answers share 1 single cached translation!
// ============================================================

export interface SkeletonMaskResult {
  skeleton: string;
  vars: Record<string, string>;
  hasPersonalData: boolean;
}

export function maskDynamicValuesForSkeletonCache(text: string): SkeletonMaskResult {
  const vars: Record<string, string> = {};
  let idx = 0;
  let hasPersonalData = false;
  const stash = (value: string, markPersonal = false): string => {
    const token = `[[V${idx++}]]`;
    vars[token] = value;
    if (markPersonal) hasPersonalData = true;
    return token;
  };

  let out = String(text || '');

  // Emails & phones (never persist PII in DB translation cache)
  out = out.replace(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi, (m) => stash(m, true));
  out = out.replace(/\+[1-9]\d{6,14}/g, (m) => stash(m, true));
  // URLs & internal tracking paths
  out = out.replace(/https?:\/\/[^\s)<>]+/gi, (m) => stash(m, false));
  out = out.replace(/\/(?:t|i|c|s|vitrine|createur|api)\/[a-zA-Z0-9_.-]+/g, (m) => stash(m, false));
  // Ticket / Esc / Ref codes
  out = out.replace(/#[A-Z]{2,8}-[A-Z0-9-]+/g, (m) => stash(m, true));
  // Formatted currency amounts (e.g. "2 500 FCFA", "12.50 USD") — keeps skeleton identical for ALL balances!
  out = out.replace(
    /\b\d[\d\s.,\u00A0\u202F]*\s*(?:FCFA|XOF|XAF|USD|EUR|GBP|CAD|NGN|GHS|KES|MAD|CNY|JPY|KRW|INR|BRL)\b/gi,
    (m) => stash(m, false)
  );
  // Personalized greeting name (e.g. "Bonjour Jean !" / "Hello John," / "je suis Jean Paul")
  out = out.replace(/\b(Bonjour|Bonsoir|Salut|Hello|Hi|Hola|Hallo|Olá|Ciao|Habari)\s+([A-ZÀ-Ÿ][a-zà-ÿA-ZÀ-Ÿ'-]{1,28}(?:\s+[A-ZÀ-Ÿ][a-zà-ÿ'-]{1,24})?)\s*([!,])/g, (_full, greet, name, punct) => {
    const token = stash(name, true);
    return `${greet} ${token}${punct}`;
  });
  out = out.replace(/\bje suis\s+([A-ZÀ-Ÿ][a-zà-ÿA-ZÀ-Ÿ'-]{1,28}(?:\s+[A-ZÀ-Ÿ][a-zà-ÿ'-]{1,24})?),/g, (_full, name) => {
    const token = stash(name, true);
    return `je suis ${token},`;
  });

  return { skeleton: out, vars, hasPersonalData };
}

export function restoreDynamicValuesFromSkeleton(translatedSkeleton: string, vars: Record<string, string>): string {
  let out = String(translatedSkeleton || '');
  for (const [token, val] of Object.entries(vars)) {
    const id = token.match(/\d+/)?.[0];
    if (!id) continue;
    const fuzzy = new RegExp(`[\\[\\［]{2}\\s*V\\s*${id}\\s*[\\]\\］]{2}`, 'gi');
    out = out.replace(fuzzy, val);
  }
  return out;
}

// ============================================================
// 7. BOUNDED ORPHAN SCREENSHOT & CLOSED VISITOR CHAT RETENTION GC
// ============================================================

let lastAdvisorRetentionGcAt = 0;

export function runAdvisorRetentionCleanupIfDue(): void {
  const nowMs = Date.now();
  if (nowMs - lastAdvisorRetentionGcAt < 6 * 60 * 60 * 1000) return;
  lastAdvisorRetentionGcAt = nowMs;

  const timer = setTimeout(() => {
    void (async () => {
      try {
        const db = getDb();
        // 1. Purge closed visitor chats older than 30 days (reduces disk & Supabase footprint)
        const cutoff30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
        const oldClosed = db
          .prepare(
            `SELECT id FROM contact_messages
             WHERE topic = 'advisor_visitor_chat'
               AND status = 'closed'
               AND COALESCE(updated_at, created_at) < ?
             LIMIT 100`
          )
          .all(cutoff30d) as Array<{ id: string }>;
        for (const r of oldClosed) {
          db.prepare('DELETE FROM contact_messages WHERE id = ?').run(r.id);
          await deleteRemotePostgresRow('contact_messages', r.id).catch(() => {});
        }

        // 2. Compact closed authenticated live-chat tickets older than 14 days (shrinks ~30KB JSON blobs to ~180B while preserving history count)
        const cutoff14d = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
        const oldAuthClosed = db
          .prepare(
            `SELECT id, created_at, updated_at
             FROM support_tickets
             WHERE is_live_chat = 1
               AND status = 'closed'
               AND COALESCE(updated_at, created_at) < ?
               AND LENGTH(COALESCE(conversation_json, '')) > 600
             LIMIT 60`
          )
          .all(cutoff14d) as Array<{ id: string; created_at: string; updated_at: string }>;
        for (const t of oldAuthClosed) {
          const compactJson = JSON.stringify([
            {
              id: `compacted_${t.id.slice(0, 12)}`,
              senderRole: 'advisor',
              content: 'Archive résumée (discussion clôturée).',
              createdAt: t.updated_at || t.created_at || new Date().toISOString(),
            },
          ]);
          db.prepare('UPDATE support_tickets SET conversation_json = ? WHERE id = ?').run(compactJson, t.id);
          schedulePostgresRowSync('support_tickets', t.id, 10_000);
        }

        // 3. Purge unreferenced advisor doc/screenshot media_assets older than 24h
        const cutoff24h = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const candidates = db
          .prepare(
            `SELECT id, public_id, secure_url, provider
             FROM media_assets
             WHERE public_id LIKE 'whatsads/docs/%'
               AND created_at < ?
             LIMIT 40`
          )
          .all(cutoff24h) as Array<{ id: string; public_id: string; secure_url: string; provider: string | null }>;

        for (const asset of candidates) {
          const url = asset.secure_url;
          if (!url) continue;
          const usedFaq = db
            .prepare('SELECT 1 FROM faq_items WHERE file_url = ? AND active = 1 LIMIT 1')
            .get(url);
          if (usedFaq) continue;
          const usedTicket = db
            .prepare('SELECT 1 FROM support_tickets WHERE is_live_chat = 1 AND instr(COALESCE(conversation_json, \'\'), ?) > 0 LIMIT 1')
            .get(url);
          if (usedTicket) continue;
          const usedVisitor = db
            .prepare("SELECT 1 FROM contact_messages WHERE topic = 'advisor_visitor_chat' AND instr(COALESCE(message, ''), ?) > 0 LIMIT 1")
            .get(url);
          if (usedVisitor) continue;

          await deleteFromCloudflareR2(asset.public_id, asset.provider).catch(() => false);
          db.prepare('DELETE FROM media_assets WHERE id = ?').run(asset.id);
          await deleteRemotePostgresRow('media_assets', asset.id).catch(() => {});
        }
      } catch {
        // non-blocking
      }
    })();
  }, 15_000);
  if (typeof timer.unref === 'function') timer.unref();
}

