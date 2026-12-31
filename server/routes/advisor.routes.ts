import { Router, type Request, type Response } from 'express';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { getDb } from '../db/client.ts';
import {
  authenticateSession,
  extractSessionTokenFromRequest,
  isSameOriginCookieMutation,
  parseCookieHeader,
  requireRoles,
  type AuthRequest,
} from '../modules/identity/auth.middleware.ts';
import { hashToken } from '../modules/identity/auth.service.ts';
import {
  evaluateAdvisorMessageIntelligent,
  type AdvisorMessage,
} from '../modules/advisor/advisorEngine.service.ts';
import {
  clearAdvisorUserMemory,
  formatMemorySummaryForPrompt,
  loadAdvisorUserMemoryContext,
  type AdvisorUserMemory,
} from '../modules/advisor/advisorMemory.service.ts';
import { extractDocumentTextFromBase64 } from '../modules/advisor/documentParser.ts';
import {
  isConciergeAdminRole,
  sanitizeErrorForClient,
  sanitizePublicAdvisorReply,
  type AdvisorUiContext,
} from '../modules/advisor/advisorPrivacyGuard.ts';
import {
  deleteFromCloudflareR2,
  inferDocumentMimeFromFilename,
  isAllowedDocumentMime,
  uploadBufferToCloudflareR2,
} from '../modules/media/cloudflare.service.ts';
import { optimizeMediaBufferBeforeCloudflare } from '../modules/media/mediaOptimizer.service.ts';
import {
  broadcastSystemEvent,
  broadcastToAdminSockets,
  sendNotification,
} from '../modules/notifications/notifications.service.ts';
import {
  deleteRemotePostgresRow,
  schedulePostgresRowSync,
  syncSinglePostgresRowNow,
} from '../db/sync.service.ts';
import {
  ensureAdvisorConversationFreshFromSupabase,
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
  ensureUserByIdentifierFreshFromSupabase,
  ensureUserSessionFreshFromSupabase,
  invalidateAdvisorConversationCache,
  invalidateDynamicConfigCache,
} from '../db/supabaseCache.service.ts';
import {
  detectTextLanguage,
  getTranslatorHealthStats,
  normalizeLangCode,
  translateTextFree,
} from '../modules/i18n/freeTranslator.service.ts';
import {
  bumpAdminInboxVersion,
  compactMessagesForStorage,
  getAdvisorCacheStats,
  getCachedAdminConversationDetail,
  getCachedAdminConversations,
  getCachedUserSession,
  getFrictionRadarSnapshot,
  invalidateKnowledgeCache,
  invalidateUserAdvisorCache,
  maskDynamicValuesForSkeletonCache,
  recordFeedbackVote,
  recordFrictionRadarEvent,
  recordInbox304,
  recordSession304,
  recordUnansweredRadarQuestion,
  restoreDynamicValuesFromSkeleton,
  runAdvisorRetentionCleanupIfDue,
  setCachedAdminConversationDetail,
  setCachedAdminConversations,
  setCachedUserSession,
} from '../modules/advisor/advisorCache.service.ts';
import type { UserRole } from '../../src/types/whatsads.ts';

// Lightweight bounded in-memory rate limiters (zero DB/disk egress)
const TRANSLATE_SNIPPET_BUCKETS = new Map<string, { count: number; resetAt: number }>();
const TYPING_RELAY_BUCKETS = new Map<string, number>();
const CHAT_RATE_BUCKETS = new Map<string, { count: number; resetAt: number }>();

function checkTranslateRateLimit(key: string): boolean {
  const now = Date.now();
  if (TRANSLATE_SNIPPET_BUCKETS.size > 1500) {
    for (const [k, v] of TRANSLATE_SNIPPET_BUCKETS) {
      if (v.resetAt <= now) TRANSLATE_SNIPPET_BUCKETS.delete(k);
    }
  }
  const existing = TRANSLATE_SNIPPET_BUCKETS.get(key);
  if (!existing || existing.resetAt <= now) {
    TRANSLATE_SNIPPET_BUCKETS.set(key, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (existing.count >= 20) return false;
  existing.count += 1;
  return true;
}

function checkTypingCooldown(key: string, minGapMs = 1500): boolean {
  const now = Date.now();
  if (TYPING_RELAY_BUCKETS.size > 1500) {
    for (const [k, ts] of TYPING_RELAY_BUCKETS) {
      if (now - ts > 15_000) TYPING_RELAY_BUCKETS.delete(k);
    }
  }
  const last = TYPING_RELAY_BUCKETS.get(key) || 0;
  if (now - last < minGapMs) return false;
  TYPING_RELAY_BUCKETS.set(key, now);
  return true;
}

export const advisorRouter = Router();

const ADVISOR_ADMIN_ROLES: UserRole[] = [
  'super_admin',
  'ops_admin',
  'finance_admin',
  'support',
  'moderator',
  'superviseur',
];

interface VisitorChatPayload {
  conversation: AdvisorMessage[];
  requiresHuman: boolean;
  assignedAgentId: string | null;
  unreadAdmin: boolean;
  unreadUser: boolean;
  roleContext: string;
  updatedAt: string;
  visitorMemory?: AdvisorUserMemory;
  clientLang?: string;
}

function resolveRequestSiteLanguage(req: Request): string {
  const bodyLang = (req.body as { siteLanguage?: string } | undefined)?.siteLanguage;
  const queryLang = typeof req.query?.lang === 'string' ? req.query.lang : '';
  const headerLang = String(req.headers['x-whatsads-language'] || '').trim();
  const acceptLang = String(req.headers['accept-language'] || '').split(',')[0]?.trim() || '';
  const candidate = bodyLang || queryLang || headerLang || acceptLang;
  return candidate ? normalizeLangCode(candidate) : 'fr';
}

function resolveConversationClientLang(
  messages: AdvisorMessage[],
  fallbackLang?: string | null,
  userId?: string
): string {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i];
    if (m?.senderRole === 'user') {
      if (m.detectedLang) return normalizeLangCode(m.detectedLang);
      const det = detectTextLanguage(m.content || '');
      if (det.confidence >= 0.6) return normalizeLangCode(det.lang);
    }
  }
  if (fallbackLang) return normalizeLangCode(fallbackLang);
  if (userId && !userId.startsWith('visitor_')) {
    try {
      const row = getDb()
        .prepare('SELECT preferred_language FROM users WHERE id = ?')
        .get(userId) as { preferred_language?: string | null } | undefined;
      if (row?.preferred_language) return normalizeLangCode(row.preferred_language);
    } catch {}
  }
  return 'fr';
}

async function enrichMessagesWithAdminTranslation(
  messages: AdvisorMessage[]
): Promise<AdvisorMessage[]> {
  return Promise.all(
    messages.map(async (m) => {
      if (m.senderRole !== 'user' || !m.content) return m;
      const det = m.detectedLang
        ? { lang: normalizeLangCode(m.detectedLang), confidence: 0.9 }
        : detectTextLanguage(m.content);
      if (det.lang !== 'fr' && det.confidence >= 0.6 && !m.translatedForAdmin) {
        const translatedRes = await translateTextFree({
          text: m.content,
          targetLang: 'fr',
          sourceLang: det.confidence >= 0.72 ? det.lang : 'auto',
        });
        const translated = translatedRes.text;
        if (translated && translated.trim() && translated.trim() !== m.content.trim()) {
          return {
            ...m,
            detectedLang: det.lang,
            translatedForAdmin: translated.trim(),
          };
        }
      }
      return m.detectedLang ? m : { ...m, detectedLang: det.lang };
    })
  );
}

const VISITOR_PROOF_COOKIE = 'whatsads_visitor_proof';
let cachedVisitorProofSecret: string | null = null;

function getVisitorProofSecret(): string {
  const envSecret = process.env.SESSION_SECRET?.trim();
  if (envSecret) return envSecret;
  if (cachedVisitorProofSecret) return cachedVisitorProofSecret;
  try {
    const db = getDb();
    const row = db
      .prepare("SELECT value FROM system_settings WHERE key = 'advisor_visitor_proof_salt'")
      .get() as { value?: string } | undefined;
    if (row?.value && row.value.length >= 32) {
      cachedVisitorProofSecret = row.value;
      return row.value;
    }
    const generated = randomBytes(32).toString('hex');
    db.prepare(
      "INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('advisor_visitor_proof_salt', ?, ?)"
    ).run(generated, new Date().toISOString());
    schedulePostgresRowSync('system_settings', 'advisor_visitor_proof_salt', 1000);
    cachedVisitorProofSecret = generated;
    return generated;
  } catch {
    cachedVisitorProofSecret = randomBytes(32).toString('hex');
    return cachedVisitorProofSecret;
  }
}

function signVisitorId(visitorId: string): string {
  return createHmac('sha256', getVisitorProofSecret()).update(visitorId).digest('hex');
}

function sanitizeIncomingUiContext(raw: unknown): AdvisorUiContext | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as Record<string, unknown>;
  const str = (v: unknown, max = 64): string | undefined =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
  const recentErrors = Array.isArray(o.recentErrors)
    ? o.recentErrors.slice(0, 5).map((e) => {
        const er = (e || {}) as Record<string, unknown>;
        return {
          code: typeof er.code === 'number' || typeof er.code === 'string' ? er.code : undefined,
          message: str(er.message, 140),
          area: str(er.area, 48),
          at: str(er.at, 40),
        };
      })
    : undefined;
  const lastActions = Array.isArray(o.lastActions)
    ? o.lastActions.slice(0, 12).map((a) => String(a || '').slice(0, 80)).filter(Boolean)
    : undefined;
  return {
    view: str(o.view, 40),
    activeTab: str(o.activeTab, 48),
    subTab: str(o.subTab, 48),
    adminSection: str(o.adminSection, 48),
    modal: str(o.modal, 48) || null,
    builderStep: typeof o.builderStep === 'number' && Number.isFinite(o.builderStep) ? o.builderStep : null,
    stagedMediaCount:
      typeof o.stagedMediaCount === 'number' && Number.isFinite(o.stagedMediaCount)
        ? Math.max(0, Math.min(50, Math.round(o.stagedMediaCount)))
        : 0,
    recentErrors,
    lastActions,
    dwellSeconds: typeof o.dwellSeconds === 'number' && Number.isFinite(o.dwellSeconds) ? Math.max(0, o.dwellSeconds) : 0,
    rageClicks: typeof o.rageClicks === 'number' && Number.isFinite(o.rageClicks) ? Math.max(0, o.rageClicks) : 0,
    urlPath: str(o.urlPath, 120),
  };
}

// Compact persistent friction radar (batched flush every 5 min, < 8 KB JSON, survives restarts)
function pushFrictionRadarEvent(entry: { eventType: string; screen: string }): void {
  recordFrictionRadarEvent(entry);
}

function pushUnansweredQuestion(q: { question: string; role: string; screen: string; at: string }): void {
  recordUnansweredRadarQuestion(q);
}

function sanitizeSafeAttachmentUrl(raw?: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500) return undefined;
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return parsed.toString();
  } catch {}
  return undefined;
}

function hasValidVisitorProof(req: Request, visitorId: string): boolean {
  const cookies = parseCookieHeader(req.headers.cookie);
  const raw = cookies[VISITOR_PROOF_COOKIE];
  if (!raw) return false;
  const sep = raw.indexOf('.');
  if (sep <= 0) return false;
  const cookieVid = raw.slice(0, sep);
  const cookieSig = raw.slice(sep + 1);
  if (cookieVid !== visitorId) return false;
  const expected = signVisitorId(visitorId);
  const a = Buffer.from(cookieSig, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

function setVisitorProofCookie(req: Request, res: Response, visitorId: string): void {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').toLowerCase();
  const isHttps =
    req.secure ||
    String(req.headers['x-forwarded-proto'] || '').includes('https') ||
    (!host.includes('localhost') && !host.includes('127.0.0.1'));
  const value = encodeURIComponent(`${visitorId}.${signVisitorId(visitorId)}`);
  const parts = [
    `${VISITOR_PROOF_COOKIE}=${value}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${60 * 60 * 24 * 30}`,
    isHttps ? 'SameSite=None' : 'SameSite=Lax',
  ];
  if (isHttps) {
    parts.push('Secure', 'Partitioned');
  }
  res.append('Set-Cookie', parts.join('; '));
}

/**
 * Resolves either an authenticated WhatsAds user (from Bearer/cookie session)
 * or a persistent guest visitor tracked via HMAC-verified cookie / X-WhatsAds-Visitor-Id.
 */
async function resolveUserOrVisitor(
  req: Request,
  res?: Response
): Promise<{
  userId: string;
  isVisitor: boolean;
  role: string;
  fullName: string;
  csrfRejected?: boolean;
}> {
  const { token: rawToken, source } = extractSessionTokenFromRequest(req);
  if (rawToken) {
    if (
      source === 'cookie' &&
      ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase()) &&
      !isSameOriginCookieMutation(req)
    ) {
      return {
        userId: '',
        isVisitor: false,
        role: 'visitor',
        fullName: '',
        csrfRejected: true,
      };
    }
    try {
      const tokenHash = hashToken(rawToken);
      await ensureUserSessionFreshFromSupabase(tokenHash);
      const db = getDb();
      const row = db
        .prepare(`
          SELECT s.expires_at, s.revoked_at, u.id, u.role, u.full_name, u.status
          FROM sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.token_hash = ?
        `)
        .get(tokenHash) as
        | {
            expires_at: string;
            revoked_at: string | null;
            id: string;
            role: string;
            full_name: string;
            status: string;
          }
        | undefined;

      if (row && !row.revoked_at && new Date(row.expires_at).getTime() > Date.now() && row.status === 'active') {
        return {
          userId: row.id,
          isVisitor: false,
          role: row.role || 'advertiser',
          fullName: row.full_name || 'Partenaire',
        };
      }
    } catch {
      // Fallback to visitor mode if token lookup fails
    }
  }

  const visitorHeader = String(req.headers['x-whatsads-visitor-id'] || '').trim();
  const validHeader = visitorHeader && /^[a-zA-Z0-9_-]{8,64}$/.test(visitorHeader) ? visitorHeader : '';
  let visitorId = '';

  if (validHeader) {
    if (hasValidVisitorProof(req, validHeader)) {
      visitorId = validHeader;
    } else {
      // Prevent spoofing an already-existing visitor's conversation without matching HMAC cookie
      try {
        const existing = getDb()
          .prepare(
            "SELECT id FROM contact_messages WHERE email = ? AND topic = 'advisor_visitor_chat' LIMIT 1"
          )
          .get(`${validHeader}@visitor.whatsads.local`);
        if (!existing) {
          visitorId = validHeader;
        }
      } catch {
        visitorId = '';
      }
    }
  }

  if (!visitorId) {
    const cookies = parseCookieHeader(req.headers.cookie);
    const rawCookie = cookies[VISITOR_PROOF_COOKIE];
    if (rawCookie) {
      const sep = rawCookie.indexOf('.');
      const cookieVid = sep > 0 ? rawCookie.slice(0, sep) : '';
      if (cookieVid && /^[a-zA-Z0-9_-]{8,64}$/.test(cookieVid) && hasValidVisitorProof(req, cookieVid)) {
        visitorId = cookieVid;
      }
    }
  }

  if (!visitorId) {
    visitorId = 'visitor_' + randomUUID().slice(0, 12);
  }

  if (res) {
    setVisitorProofCookie(req, res, visitorId);
  }

  return {
    userId: visitorId,
    isVisitor: true,
    role: 'visitor',
    fullName: 'Visiteur WhatsAds',
  };
}

function parseVisitorMessagePayload(raw: string): VisitorChatPayload {
  try {
    const parsed = JSON.parse(raw) as Partial<VisitorChatPayload>;
    return {
      conversation: Array.isArray(parsed.conversation) ? parsed.conversation : [],
      requiresHuman: Boolean(parsed.requiresHuman),
      assignedAgentId: parsed.assignedAgentId || null,
      unreadAdmin: Boolean(parsed.unreadAdmin),
      unreadUser: Boolean(parsed.unreadUser),
      roleContext: parsed.roleContext || 'visitor',
      updatedAt: parsed.updatedAt || new Date().toISOString(),
      visitorMemory: parsed.visitorMemory,
      clientLang: parsed.clientLang,
    };
  } catch {
    return {
      conversation: [],
      requiresHuman: false,
      assignedAgentId: null,
      unreadAdmin: false,
      unreadUser: false,
      roleContext: 'visitor',
      updatedAt: new Date().toISOString(),
    };
  }
}

function notifyAdminsForEscalation(params: {
  ticketId: string;
  userId: string;
  fullName: string;
  role: string;
  lastMessage: string;
  now: string;
}) {
  broadcastToAdminSockets('advisor:human_requested', {
    ticketId: params.ticketId,
    userId: params.userId,
    userFullName: params.fullName,
    userRole: params.role,
    lastMessage: params.lastMessage,
    priority: 'urgent',
    timestamp: params.now,
  });

  const db = getDb();
  const adminUsers = db
    .prepare("SELECT id FROM users WHERE role LIKE '%admin%' OR role IN ('support', 'moderator', 'superviseur') LIMIT 8")
    .all() as Array<{ id: string }>;
  for (const adm of adminUsers) {
    sendNotification({
      userId: adm.id,
      title: '🚨 Demande de Conseiller Humain WhatsAds',
      body: `${params.fullName} (${params.role}) demande un relais humain : "${params.lastMessage.slice(0, 100)}"`,
      channel: 'in_app',
      linkView: 'admin',
    });
  }
}

// 1. Post a new message into the Advisor Live Chat (authenticated users -> support_tickets, guests -> contact_messages)
advisorRouter.post('/chat', async (req: Request, res: Response): Promise<void> => {
  try {
    const {
      message,
      ticketId,
      uiContext: rawUiContext,
      attachmentUrl: rawAttachmentUrl,
      preferredReplyLang,
      intentId,
      compactResponse,
    } = req.body as {
      message?: string;
      ticketId?: string;
      siteLanguage?: string;
      preferredReplyLang?: string;
      intentId?: string;
      attachmentUrl?: string;
      uiContext?: unknown;
      compactResponse?: boolean;
    };
    const explicitIntentId = typeof intentId === 'string' ? intentId.trim().slice(0, 64) : undefined;
    const attachmentUrl = sanitizeSafeAttachmentUrl(rawAttachmentUrl);
    const uiContext = sanitizeIncomingUiContext(rawUiContext);
    const rawMsg = String(message || '').trim();
    if (!rawMsg) {
      res.status(400).json({ error: 'Message requis.' });
      return;
    }

    const siteLanguage = resolveRequestSiteLanguage(req);
    const lockedReplyLang =
      typeof preferredReplyLang === 'string' && preferredReplyLang.trim() && preferredReplyLang !== 'auto'
        ? normalizeLangCode(preferredReplyLang)
        : '';
    const msgDetection = detectTextLanguage(rawMsg);

    const { userId, isVisitor, role, fullName, csrfRejected } = await resolveUserOrVisitor(req, res);
    if (csrfRejected) {
      res.status(403).json({ error: 'Vérification d’origine requise pour cette action.' });
      return;
    }

    const rateKey = `${userId || req.ip || 'anon'}:${req.ip || 'local'}`;
    if (!checkSimpleRateLimit(CHAT_RATE_BUCKETS, rateKey, 18, 60_000)) {
      res.status(429).json({
        error: sanitizeErrorForClient(
          'Trop de messages envoyés en quelques secondes. Patientez un instant.',
          role,
          lockedReplyLang || (msgDetection.confidence >= 0.6 ? normalizeLangCode(msgDetection.lang) : siteLanguage)
        ),
      });
      return;
    }

    await Promise.all([
      ensureDynamicConfigFreshFromSupabase(),
      ensureAdvisorConversationFreshFromSupabase({
        userId,
        isVisitor,
        ttlMs: 15_000,
      }),
    ]);
    const db = getDb();
    const now = new Date().toISOString();
    runAdvisorRetentionCleanupIfDue();

    const isShortOrNumericReply =
      /^[\d\s.,:%+\-–—/·•€$()!?#ok]+$/i.test(rawMsg) || rawMsg.split(/\s+/).length <= 3;

    const buildUserMsgObj = (stickyLang?: string | null): { lang: string; msg: AdvisorMessage } => {
      const lang = lockedReplyLang
        ? lockedReplyLang
        : msgDetection.confidence >= 0.6 && msgDetection.lang
        ? normalizeLangCode(msgDetection.lang)
        : stickyLang && isShortOrNumericReply
        ? normalizeLangCode(stickyLang)
        : siteLanguage;
      return {
        lang,
        msg: {
          id: randomUUID(),
          senderRole: 'user',
          content: rawMsg,
          createdAt: now,
          detectedLang: lang,
          ...(attachmentUrl ? { attachmentUrl } : {}),
        },
      };
    };

    // A. Guest visitor storage path in contact_messages (ignore CLOSED tickets so "Nouvelle discussion" stays fresh on reload!)
    if (isVisitor) {
      const visitorEmail = `${userId}@visitor.whatsads.local`;
      const row = (ticketId
        ? db
            .prepare("SELECT * FROM contact_messages WHERE id = ? AND email = ? AND topic = 'advisor_visitor_chat' AND status != 'closed'")
            .get(ticketId, visitorEmail)
        : db
            .prepare(
              "SELECT * FROM contact_messages WHERE email = ? AND topic = 'advisor_visitor_chat' AND status != 'closed' ORDER BY created_at DESC LIMIT 1"
            )
            .get(visitorEmail)) as
        | { id: string; message: string; status: string; created_at: string }
        | undefined;

      const currentId = row?.id || randomUUID();
      const existingParsed = row ? parseVisitorMessagePayload(row.message) : null;
      const prevVisitorLang = existingParsed
        ? resolveConversationClientLang(existingParsed.conversation, existingParsed.clientLang)
        : null;
      const { lang: detectedUserLang, msg: userMsgObj } = buildUserMsgObj(prevVisitorLang);

      const payload = existingParsed || {
        conversation: [] as AdvisorMessage[],
        requiresHuman: false,
        assignedAgentId: null as string | null,
        unreadAdmin: false,
        unreadUser: false,
        roleContext: 'visitor',
        updatedAt: now,
        clientLang: detectedUserLang,
      };

      payload.clientLang = detectedUserLang;

      if (payload.requiresHuman && payload.assignedAgentId) {
        if (detectedUserLang !== 'fr') {
          const translatedRes = await translateTextFree({
            text: rawMsg,
            targetLang: 'fr',
            sourceLang: msgDetection.confidence >= 0.72 ? msgDetection.lang : 'auto',
          });
          const translatedFr = translatedRes.text;
          if (translatedFr && translatedFr.trim() !== rawMsg) {
            userMsgObj.translatedForAdmin = translatedFr.trim();
          }
        }
        payload.conversation = compactMessagesForStorage([...payload.conversation, userMsgObj]);
        payload.unreadAdmin = true;
        payload.updatedAt = now;
        db.prepare('UPDATE contact_messages SET message = ?, status = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(payload),
          'in_progress',
          now,
          currentId
        );

        broadcastSystemEvent(payload.assignedAgentId, 'advisor:user_message', {
          ticketId: currentId,
          userFullName: fullName,
          message: rawMsg,
          translatedForAdmin: userMsgObj.translatedForAdmin,
          detectedLang: detectedUserLang,
          ...(attachmentUrl ? { attachmentUrl } : {}),
          createdAt: now,
        });
        broadcastToAdminSockets('advisor:user_message', {
          ticketId: currentId,
          userFullName: fullName,
          message: rawMsg,
          translatedForAdmin: userMsgObj.translatedForAdmin,
          detectedLang: detectedUserLang,
          ...(attachmentUrl ? { attachmentUrl } : {}),
          createdAt: now,
        });

        bumpAdminInboxVersion(currentId);
        invalidateUserAdvisorCache(userId);
        invalidateAdvisorConversationCache(userId);
        schedulePostgresRowSync('contact_messages', currentId, 2_000);
        res.json({
          ticketId: currentId,
          visitorId: userId,
          ...(compactResponse
            ? { deltaMessages: [userMsgObj] }
            : { messages: payload.conversation }),
          requiresHuman: true,
          assignedAgent: true,
          waitingForHuman: true,
          detectedLang: detectedUserLang,
          replyLang: detectedUserLang,
        });
        return;
      }

      payload.conversation.push(userMsgObj);

      const evaluation = await evaluateAdvisorMessageIntelligent({
        userMessage: rawMsg,
        conversationHistory: payload.conversation,
        userRole: 'visitor',
        userName: fullName,
        userId,
        visitorMemory: payload.visitorMemory,
        siteLanguage,
        preferredReplyLang: lockedReplyLang || undefined,
        explicitIntentId,
        uiContext,
      });

      if (evaluation.matchedTopic === 'auto_human_escalation_low_confidence' || (evaluation.confidenceScore || 0) < 0.45) {
        pushUnansweredQuestion({
          question: rawMsg.slice(0, 200),
          role: 'visitor',
          screen: uiContext?.activeTab || uiContext?.view || 'public',
          at: now,
        });
      }

      const resolvedReplyLang = evaluation.replyLang || detectedUserLang;
      payload.clientLang = resolvedReplyLang;

      const botMsgObj: AdvisorMessage = {
        id: randomUUID(),
        senderRole: 'advisor',
        content: evaluation.reply,
        createdAt: new Date().toISOString(),
        agentName: 'Conseiller WhatsAds',
        suggestedQuickActions: evaluation.suggestedQuickActions,
        copyableTemplates: evaluation.copyableTemplates,
        contextualBadges: evaluation.contextualBadges,
        replyLang: resolvedReplyLang,
      };
      payload.conversation = compactMessagesForStorage([...payload.conversation, botMsgObj]);
      if (evaluation.memoryContext) {
        payload.visitorMemory = evaluation.memoryContext;
      }
      if (evaluation.escalatedToHuman) {
        payload.requiresHuman = true;
        payload.unreadAdmin = true;
      }
      payload.updatedAt = now;

      const statusVal = payload.requiresHuman ? 'urgent' : 'open';
      if (!row) {
        db.prepare(`
          INSERT INTO contact_messages (id, name, email, phone, topic, message, status, created_at, updated_at)
          VALUES (?, ?, ?, NULL, 'advisor_visitor_chat', ?, ?, ?, ?)
        `).run(currentId, fullName, visitorEmail, JSON.stringify(payload), statusVal, now, now);
      } else {
        db.prepare('UPDATE contact_messages SET message = ?, status = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(payload),
          statusVal,
          now,
          currentId
        );
      }

      if (evaluation.escalatedToHuman) {
        notifyAdminsForEscalation({
          ticketId: currentId,
          userId,
          fullName,
          role: 'visitor',
          lastMessage: rawMsg,
          now,
        });
      }

      bumpAdminInboxVersion(currentId);
      invalidateUserAdvisorCache(userId);
      invalidateAdvisorConversationCache(userId);
      schedulePostgresRowSync('contact_messages', currentId, 2_500);
      res.json({
        ticketId: currentId,
        visitorId: userId,
        ...(compactResponse
          ? { deltaMessages: [userMsgObj, botMsgObj] }
          : { messages: payload.conversation }),
        reply: evaluation.reply,
        requiresHuman: payload.requiresHuman,
        suggestedQuickActions: evaluation.suggestedQuickActions || [],
        copyableTemplates: evaluation.copyableTemplates || [],
        contextualBadges: evaluation.contextualBadges || [],
        advisorMemory: evaluation.memoryContext || null,
        detectedLang: evaluation.detectedLang || detectedUserLang,
        replyLang: resolvedReplyLang,
        gpsTourId: evaluation.gpsTourId || null,
      });
      return;
    }

    // B. Authenticated User storage path in support_tickets
    const ticketRow = (ticketId
      ? db.prepare('SELECT * FROM support_tickets WHERE id = ? AND user_id = ?').get(ticketId, userId)
      : db
          .prepare(
            "SELECT * FROM support_tickets WHERE user_id = ? AND is_live_chat = 1 AND status IN ('open', 'in_progress') ORDER BY created_at DESC LIMIT 1"
          )
          .get(userId)) as
      | {
          id: string;
          user_id: string;
          subject: string;
          status: string;
          conversation_json: string | null;
          role_context: string;
          requires_human: number;
          assigned_agent_id: string | null;
        }
      | undefined;

    let conversation: AdvisorMessage[] = [];
    const currentTicketId = ticketRow?.id || randomUUID();

    if (ticketRow?.conversation_json) {
      try {
        conversation = JSON.parse(ticketRow.conversation_json) as AdvisorMessage[];
      } catch {
        conversation = [];
      }
    }

    if (!ticketRow) {
      const subject = `Conseiller WhatsAds (${role})`;
      db.prepare(`
        INSERT INTO support_tickets (
          id, user_id, subject, category, message, status, role_context, is_live_chat, requires_human, unread_admin, unread_user, created_at, updated_at
        ) VALUES (?, ?, ?, 'advisor_live', ?, 'open', ?, 1, 0, 0, 0, ?, ?)
      `).run(currentTicketId, userId, subject, rawMsg.slice(0, 500), role, now, now);
    }

    const prevTicketLang = resolveConversationClientLang(conversation, null, userId);
    const { lang: detectedUserLang, msg: userMsgObj } = buildUserMsgObj(prevTicketLang);

    conversation.push(userMsgObj);

    const isHumanActive = Boolean(ticketRow?.requires_human && ticketRow.assigned_agent_id);
    if (isHumanActive) {
      if (detectedUserLang !== 'fr') {
        const translatedRes = await translateTextFree({
          text: rawMsg,
          targetLang: 'fr',
          sourceLang: msgDetection.confidence >= 0.72 ? msgDetection.lang : 'auto',
        });
        const translatedFr = translatedRes.text;
        if (translatedFr && translatedFr.trim() !== rawMsg) {
          userMsgObj.translatedForAdmin = translatedFr.trim();
        }
      }
      conversation = compactMessagesForStorage(conversation);
      db.prepare(`
        UPDATE support_tickets
        SET conversation_json = ?, role_context = ?, unread_admin = 1, updated_at = ?
        WHERE id = ?
      `).run(JSON.stringify(conversation), role, now, currentTicketId);

      broadcastSystemEvent(ticketRow!.assigned_agent_id!, 'advisor:user_message', {
        ticketId: currentTicketId,
        userFullName: fullName,
        message: rawMsg,
        translatedForAdmin: userMsgObj.translatedForAdmin,
        detectedLang: detectedUserLang,
        ...(attachmentUrl ? { attachmentUrl } : {}),
        createdAt: now,
      });
      broadcastToAdminSockets('advisor:user_message', {
        ticketId: currentTicketId,
        userFullName: fullName,
        message: rawMsg,
        translatedForAdmin: userMsgObj.translatedForAdmin,
        detectedLang: detectedUserLang,
        ...(attachmentUrl ? { attachmentUrl } : {}),
        createdAt: now,
      });

      bumpAdminInboxVersion(currentTicketId);
      invalidateUserAdvisorCache(userId);
      invalidateAdvisorConversationCache(userId);
      schedulePostgresRowSync('support_tickets', currentTicketId, 2_000);
      res.json({
        ticketId: currentTicketId,
        ...(compactResponse
          ? { deltaMessages: [userMsgObj] }
          : { messages: conversation }),
        requiresHuman: true,
        assignedAgent: true,
        waitingForHuman: true,
        detectedLang: detectedUserLang,
        replyLang: detectedUserLang,
      });
      return;
    }

    const evaluation = await evaluateAdvisorMessageIntelligent({
      userMessage: rawMsg,
      conversationHistory: conversation,
      userRole: role,
      userName: fullName,
      userId,
      currentTicketId,
      siteLanguage,
      preferredReplyLang: lockedReplyLang || undefined,
      explicitIntentId,
      uiContext,
    });

    if (evaluation.matchedTopic === 'auto_human_escalation_low_confidence' || (evaluation.confidenceScore || 0) < 0.45) {
      pushUnansweredQuestion({
        question: rawMsg.slice(0, 200),
        role,
        screen: uiContext?.adminSection || uiContext?.activeTab || uiContext?.view || 'workspace',
        at: now,
      });
    }

    const resolvedReplyLang = evaluation.replyLang || detectedUserLang;

    const botMsgObj: AdvisorMessage = {
      id: randomUUID(),
      senderRole: 'advisor',
      content: evaluation.reply,
      createdAt: new Date().toISOString(),
      agentName: 'Conseiller WhatsAds',
      suggestedQuickActions: evaluation.suggestedQuickActions,
      copyableTemplates: evaluation.copyableTemplates,
      contextualBadges: evaluation.contextualBadges,
      replyLang: resolvedReplyLang,
    };
    conversation = compactMessagesForStorage([...conversation, botMsgObj]);

    const requiresHuman = evaluation.escalatedToHuman ? 1 : (ticketRow?.requires_human ?? 0);
    const unreadAdmin = evaluation.escalatedToHuman ? 1 : 0;

    db.prepare(`
      UPDATE support_tickets
      SET conversation_json = ?, role_context = ?, requires_human = ?, unread_admin = ?, updated_at = ?
      WHERE id = ?
    `).run(JSON.stringify(conversation), role, requiresHuman, unreadAdmin, now, currentTicketId);

    if (evaluation.escalatedToHuman) {
      notifyAdminsForEscalation({
        ticketId: currentTicketId,
        userId,
        fullName,
        role,
        lastMessage: rawMsg,
        now,
      });
    }

    bumpAdminInboxVersion(currentTicketId);
    invalidateUserAdvisorCache(userId);
    invalidateAdvisorConversationCache(userId);
    schedulePostgresRowSync('support_tickets', currentTicketId, 2_500);

    res.json({
      ticketId: currentTicketId,
      ...(compactResponse
        ? { deltaMessages: [userMsgObj, botMsgObj] }
        : { messages: conversation }),
      reply: evaluation.reply,
      requiresHuman: Boolean(requiresHuman),
      suggestedQuickActions: evaluation.suggestedQuickActions || [],
      copyableTemplates: evaluation.copyableTemplates || [],
      contextualBadges: evaluation.contextualBadges || [],
      advisorMemory: evaluation.memoryContext || null,
      detectedLang: evaluation.detectedLang || detectedUserLang,
      replyLang: resolvedReplyLang,
      gpsTourId: evaluation.gpsTourId || null,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({
      error: 'Une difficulté temporaire est survenue. Veuillez réessayer dans un instant.',
    });
  }
});

// 1b. Explicitly close active ticket so "Recommencer" starts a fresh conversation on reload
advisorRouter.post('/close-ticket', async (req: Request, res: Response): Promise<void> => {
  try {
    const { ticketId } = req.body as { ticketId?: string };
    const { userId, isVisitor, csrfRejected } = await resolveUserOrVisitor(req, res);
    if (csrfRejected) {
      res.status(403).json({ error: 'Vérification d’origine requise.' });
      return;
    }
    const db = getDb();
    const now = new Date().toISOString();
    if (isVisitor) {
      const visitorEmail = `${userId}@visitor.whatsads.local`;
      if (ticketId) {
        db.prepare(
          "UPDATE contact_messages SET status = 'closed', updated_at = ? WHERE id = ? AND email = ? AND topic = 'advisor_visitor_chat'"
        ).run(now, ticketId, visitorEmail);
        schedulePostgresRowSync('contact_messages', ticketId, 1_500);
      } else {
        const openIds = db
          .prepare("SELECT id FROM contact_messages WHERE email = ? AND topic = 'advisor_visitor_chat' AND status != 'closed'")
          .all(visitorEmail) as Array<{ id: string }>;
        db.prepare(
          "UPDATE contact_messages SET status = 'closed', updated_at = ? WHERE email = ? AND topic = 'advisor_visitor_chat' AND status != 'closed'"
        ).run(now, visitorEmail);
        for (const r of openIds) {
          schedulePostgresRowSync('contact_messages', r.id, 1_500);
        }
      }
    } else if (userId) {
      if (ticketId) {
        db.prepare(
          "UPDATE support_tickets SET status = 'closed', updated_at = ? WHERE id = ? AND user_id = ? AND is_live_chat = 1"
        ).run(now, ticketId, userId);
        schedulePostgresRowSync('support_tickets', ticketId, 1_500);
      } else {
        const openIds = db
          .prepare("SELECT id FROM support_tickets WHERE user_id = ? AND is_live_chat = 1 AND status IN ('open', 'in_progress')")
          .all(userId) as Array<{ id: string }>;
        db.prepare(
          "UPDATE support_tickets SET status = 'closed', updated_at = ? WHERE user_id = ? AND is_live_chat = 1 AND status IN ('open', 'in_progress')"
        ).run(now, userId);
        for (const r of openIds) {
          schedulePostgresRowSync('support_tickets', r.id, 1_500);
        }
      }
    }
    invalidateUserAdvisorCache(userId);
    invalidateAdvisorConversationCache(userId);
    bumpAdminInboxVersion(ticketId);
    broadcastToAdminSockets('advisor:ticket_closed', { ticketId: ticketId || null, userId, closedAt: now });
    res.json({ ok: true });
  } catch (err: unknown) {
    console.error('[WhatsAds API 500]', err);
    res.status(500).json({ error: 'Impossible de fermer la conversation.' });
  }
});

const telemetryRateMap = new Map<string, { count: number; resetAt: number }>();

// 1c. Lightweight Friction Telemetry Beacon (rate-limited, powers persistent compact Admin Friction Radar)
advisorRouter.post('/telemetry', (req: Request, res: Response): void => {
  try {
    const ipKey = req.ip || 'anon';
    if (!checkSimpleRateLimit(telemetryRateMap, ipKey, 40, 60_000)) {
      res.status(429).json({ ok: false });
      return;
    }
    const body = (req.body || {}) as { eventType?: string; screen?: string };
    const eventType = String(body.eventType || '').slice(0, 32);
    const screen = String(body.screen || 'unknown').slice(0, 48);
    if (eventType) {
      pushFrictionRadarEvent({ eventType, screen });
    }
    res.json({ ok: true });
  } catch {
    res.json({ ok: true });
  }
});

// 1c-bis. Fast 1-click per-message translation toggle (rate-limited, scrubbed, RAM + DB skeleton cached)
advisorRouter.post('/translate-snippet', async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId, role } = await resolveUserOrVisitor(req).catch(() => ({ userId: '', role: 'visitor' }));
    const rlKey = userId || req.ip || 'anon';
    if (!checkTranslateRateLimit(rlKey)) {
      res.status(429).json({ error: 'Trop de demandes de traduction. Patientez quelques secondes.' });
      return;
    }
    const { text, targetLang, sourceLang } = (req.body || {}) as {
      text?: string;
      targetLang?: string;
      sourceLang?: string;
    };
    const clean = String(text || '').trim().slice(0, 2400);
    const target = normalizeLangCode(targetLang || 'fr');
    if (!clean) {
      res.status(400).json({ error: 'Texte requis.' });
      return;
    }
    const result = await translateTextFree({
      text: clean,
      targetLang: target,
      sourceLang: sourceLang ? normalizeLangCode(sourceLang) : 'auto',
    });
    const safeText = sanitizePublicAdvisorReply(result.text, role, target);
    res.json({ ok: true, translatedText: safeText, targetLang: target, cached: result.cached });
  } catch {
    res.status(500).json({ error: 'Traduction indisponible.' });
  }
});

const feedbackRateMap = new Map<string, { count: number; resetAt: number }>();
const screenshotRateMap = new Map<string, { count: number; resetAt: number }>();

function checkSimpleRateLimit(
  store: Map<string, { count: number; resetAt: number }>,
  key: string,
  maxCount: number,
  windowMs: number
): boolean {
  const now = Date.now();
  const entry = store.get(key);
  if (!entry || now > entry.resetAt) {
    if (store.size > 4000) {
      for (const [k, v] of store.entries()) {
        if (now > v.resetAt) store.delete(k);
      }
    }
    store.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  if (entry.count >= maxCount) return false;
  entry.count += 1;
  return true;
}

function hasValidImageMagicBytes(buf: Buffer, mime: string): boolean {
  if (buf.byteLength < 12) return false;
  if (mime === 'image/png') {
    return buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  }
  if (mime === 'image/jpeg' || mime === 'image/jpg') {
    return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  }
  if (mime === 'image/gif') {
    return buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38;
  }
  if (mime === 'image/webp') {
    return (
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  return false;
}

// 1c-ter. Message 👍/👎 Feedback (rate-limited compact Friction Radar + stored on message without bloat)
advisorRouter.post('/feedback', async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId, isVisitor, role, csrfRejected } = await resolveUserOrVisitor(req, res);
    if (csrfRejected) {
      res.status(403).json({ error: 'Vérification d’origine requise.' });
      return;
    }
    if (!checkSimpleRateLimit(feedbackRateMap, userId || req.ip || 'anon', 12, 60_000)) {
      res.status(429).json({ error: 'Trop de votes rapides. Patientez quelques secondes.' });
      return;
    }
    const { messageId, vote, ticketId, questionSnippet, screen } = (req.body || {}) as {
      messageId?: string;
      vote?: 'up' | 'down';
      ticketId?: string;
      questionSnippet?: string;
      screen?: string;
    };
    if (!messageId || (vote !== 'up' && vote !== 'down')) {
      res.status(400).json({ error: 'Vote invalide.' });
      return;
    }
    const db = getDb();
    if (ticketId) {
      if (isVisitor) {
        const visitorEmail = `${userId}@visitor.whatsads.local`;
        const row = db
          .prepare("SELECT id, message FROM contact_messages WHERE id = ? AND email = ? AND topic = 'advisor_visitor_chat'")
          .get(ticketId, visitorEmail) as { id: string; message: string } | undefined;
        if (row) {
          const parsed = parseVisitorMessagePayload(row.message);
          let updated = false;
          parsed.conversation = parsed.conversation.map((m) => {
            if (m.id === messageId) {
              updated = true;
              return { ...m, feedback: vote };
            }
            return m;
          });
          if (updated) {
            db.prepare('UPDATE contact_messages SET message = ?, updated_at = ? WHERE id = ?').run(
              JSON.stringify(parsed),
              new Date().toISOString(),
              row.id
            );
            schedulePostgresRowSync('contact_messages', row.id, 10_000);
          }
        }
      } else {
        const row = db
          .prepare('SELECT id, conversation_json FROM support_tickets WHERE id = ? AND user_id = ?')
          .get(ticketId, userId) as { id: string; conversation_json: string | null } | undefined;
        if (row?.conversation_json) {
          try {
            const list = JSON.parse(row.conversation_json) as AdvisorMessage[];
            let updated = false;
            const next = list.map((m) => {
              if (m.id === messageId) {
                updated = true;
                return { ...m, feedback: vote };
              }
              return m;
            });
            if (updated) {
              db.prepare('UPDATE support_tickets SET conversation_json = ?, updated_at = ? WHERE id = ?').run(
                JSON.stringify(next),
                new Date().toISOString(),
                row.id
              );
              schedulePostgresRowSync('support_tickets', row.id, 10_000);
            }
          } catch {}
        }
      }
      invalidateUserAdvisorCache(userId);
    }
    recordFeedbackVote(vote, questionSnippet, role, String(screen || 'chat').slice(0, 48));
    res.json({ ok: true, vote });
  } catch {
    res.status(500).json({ error: 'Impossible d’enregistrer votre avis.' });
  }
});

// 1c-quater. Zero-DB live typing indicator relay over WebSocket (rate-limited 1.5s)
advisorRouter.post('/typing', async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId, role, fullName } = await resolveUserOrVisitor(req).catch(() => ({
      userId: '',
      role: 'visitor',
      fullName: 'Visiteur',
    }));
    const { ticketId, targetUserId } = (req.body || {}) as {
      ticketId?: string;
      targetUserId?: string;
    };
    const cleanTicketId = String(ticketId || '').trim().slice(0, 80);
    if (!cleanTicketId || !userId) {
      res.json({ ok: true });
      return;
    }
    if (!checkTypingCooldown(`${userId}:${cleanTicketId}`)) {
      res.json({ ok: true, throttled: true });
      return;
    }
    const isAdmin = isConciergeAdminRole(role);
    const payload = {
      ticketId: cleanTicketId,
      senderRole: isAdmin ? 'admin' : 'user',
      senderName: isAdmin ? fullName : undefined,
      at: Date.now(),
    };
    if (isAdmin && targetUserId) {
      broadcastSystemEvent(String(targetUserId).slice(0, 80), 'advisor:typing', payload);
    } else if (!isAdmin) {
      // Verify ticket belongs to caller before relaying typing events to admin sockets
      const db = getDb();
      const ownsAuthTicket = db
        .prepare('SELECT 1 FROM support_tickets WHERE id = ? AND user_id = ? LIMIT 1')
        .get(cleanTicketId, userId);
      const ownsVisitorTicket = ownsAuthTicket
        ? true
        : Boolean(
            db
              .prepare("SELECT 1 FROM contact_messages WHERE id = ? AND email = ? AND topic = 'advisor_visitor_chat' LIMIT 1")
              .get(cleanTicketId, `${userId}@visitor.whatsads.local`)
          );
      if (ownsAuthTicket || ownsVisitorTicket) {
        broadcastToAdminSockets('advisor:typing', payload);
      }
    }
    res.json({ ok: true });
  } catch {
    res.json({ ok: true });
  }
});

// 1d. Upload screenshot directly from user chat (strictly rate-limited, magic-bytes checked, compressed & stored in Backblaze B2)
advisorRouter.post('/upload-screenshot', async (req: Request, res: Response): Promise<void> => {
  const reqLang = String(req.headers['x-whatsads-language'] || 'fr');
  try {
    const { userId, role, csrfRejected } = await resolveUserOrVisitor(req, res);
    if (csrfRejected) {
      res.status(403).json({ error: 'Vérification d’origine requise.' });
      return;
    }
    const rateKey = `${userId || 'anon'}|${req.ip || 'ip'}`;
    if (!checkSimpleRateLimit(screenshotRateMap, rateKey, 6, 10 * 60_000)) {
      res.status(429).json({
        error: sanitizeErrorForClient('Too many screenshot uploads. Please wait a few minutes.', role, reqLang),
      });
      return;
    }
    const { filename, fileBase64, mimeType } = req.body as {
      filename?: string;
      fileBase64?: string;
      mimeType?: string;
    };
    if (!filename || typeof fileBase64 !== 'string' || !fileBase64) {
      res.status(400).json({ error: 'Image requise.' });
      return;
    }
    const allowedMime = String(mimeType || '').toLowerCase().trim();
    const ALLOWED_IMAGE_MIMES = new Set(['image/png', 'image/jpeg', 'image/jpg', 'image/webp', 'image/gif']);
    if (!ALLOWED_IMAGE_MIMES.has(allowedMime)) {
      res.status(400).json({ error: 'Formats acceptés : PNG, JPEG, WebP ou GIF uniquement.' });
      return;
    }
    const rawBase64 = fileBase64.includes(',') ? fileBase64.slice(fileBase64.indexOf(',') + 1) : fileBase64;
    // Reject oversized base64 strings BEFORE allocating decoded Buffer in RAM (prevents OOM spikes)
    const maxBytes = 12 * 1024 * 1024;
    if (rawBase64.length === 0 || rawBase64.length > Math.ceil(maxBytes * 1.4)) {
      res.status(400).json({ error: 'Image invalide ou supérieure à 12 Mo.' });
      return;
    }
    const decodedBuf = Buffer.from(rawBase64, 'base64');
    if (decodedBuf.byteLength === 0 || decodedBuf.byteLength > maxBytes) {
      res.status(400).json({ error: 'Image invalide ou supérieure à 12 Mo.' });
      return;
    }
    if (!hasValidImageMagicBytes(decodedBuf, allowedMime)) {
      res.status(400).json({ error: 'Contenu image invalide ou corrompu.' });
      return;
    }

    const stored = await storeHeavyDocumentToCloudflareIfNeeded({
      userId: userId || 'guest',
      filename,
      fileBase64,
      mimeType: allowedMime === 'image/jpg' ? 'image/jpeg' : allowedMime,
    });
    if (stored.assetId) {
      await syncSinglePostgresRowNow('media_assets', stored.assetId);
    }
    res.json({
      ok: true,
      fileUrl: stored.fileUrl,
      sizeBytes: stored.sizeBytes,
      savedPercent: stored.savedPercent,
      // Only return technical details to admins
      ...(isConciergeAdminRole(role) ? { provider: 'backblaze_b2' } : {}),
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erreur envoi capture.';
    const isStorageErr = msg.includes('Backblaze B2 indisponible');
    if (!isStorageErr) console.error('[WhatsAds API 500]', err);
    const { role: resolvedRole } = await resolveUserOrVisitor(req).catch(() => ({ role: 'visitor' }));
    res.status(isStorageErr ? 503 : 500).json({
      error: sanitizeErrorForClient(msg, resolvedRole, reqLang),
    });
  }
});

// 1e. Admin-only Concierge 360° Insights (Persistent Compact Friction Radar + Unanswered Questions)
advisorRouter.get(
  '/admin/insights',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  (_req: AuthRequest, res: Response): void => {
    res.json(getFrictionRadarSnapshot());
  }
);

// 1f. Admin-only Cache Efficiency + Translator Health Stats
advisorRouter.get(
  '/admin/cache-stats',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  (_req: AuthRequest, res: Response): void => {
    res.json({
      ...getAdvisorCacheStats(),
      translatorHealth: getTranslatorHealthStats(),
    });
  }
);

// 2. Get current active conversation for signed-in user or guest visitor (ETag 304 low-egress, stable across UI language toggles)
advisorRouter.get('/my-session', async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId, isVisitor, role, fullName } = await resolveUserOrVisitor(req, res);
    const reqLang = resolveRequestSiteLanguage(req);
    const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
    const cachedActiveSess = getCachedUserSession(userId, 'active');
    const cachedLangSess = getCachedUserSession(userId, reqLang);
    const matchedCached =
      cachedActiveSess && ifNoneMatch === cachedActiveSess.etag
        ? cachedActiveSess
        : cachedLangSess && ifNoneMatch === cachedLangSess.etag
        ? cachedLangSess
        : null;
    if (matchedCached) {
      recordSession304();
      res.status(304).end();
      return;
    }

    await Promise.all([
      ensureDynamicConfigFreshFromSupabase(),
      ensureAdvisorConversationFreshFromSupabase({
        userId,
        isVisitor,
        ttlMs: 20_000,
      }),
    ]);
    const db = getDb();

    if (isVisitor) {
      const visitorEmail = `${userId}@visitor.whatsads.local`;
      const row = db
        .prepare(
          "SELECT id, message FROM contact_messages WHERE email = ? AND topic = 'advisor_visitor_chat' AND status != 'closed' ORDER BY created_at DESC LIMIT 1"
        )
        .get(visitorEmail) as { id: string; message: string } | undefined;

      const parsed = row ? parseVisitorMessagePayload(row.message) : null;
      const vMem = parsed?.visitorMemory || null;
      const convMsgs = parsed?.conversation || [];
      const activeLang = parsed?.clientLang || vMem?.preferredLanguage || reqLang;
      const responsePayload = {
        ticketId: row?.id || null,
        visitorId: userId,
        messages: convMsgs,
        requiresHuman: Boolean(parsed?.requiresHuman),
        isAssignedToHuman: Boolean(parsed?.assignedAgentId),
        role,
        fullName,
        advisorMemory: vMem,
        memorySummaryText: vMem ? formatMemorySummaryForPrompt(vMem, activeLang) : '',
        clientLang: activeLang,
      };
      const cacheKeyLang = convMsgs.length > 0 ? 'active' : reqLang;
      const etag = setCachedUserSession(userId, responsePayload, cacheKeyLang);
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, no-cache');
      if (ifNoneMatch && ifNoneMatch === etag) {
        recordSession304();
        res.status(304).end();
        return;
      }
      res.json(responsePayload);
      return;
    }

    const row = db
      .prepare(
        "SELECT * FROM support_tickets WHERE user_id = ? AND is_live_chat = 1 AND status IN ('open', 'in_progress') ORDER BY created_at DESC LIMIT 1"
      )
      .get(userId) as
      | {
          id: string;
          status: string;
          conversation_json: string | null;
          requires_human: number;
          assigned_agent_id: string | null;
        }
      | undefined;

    let messages: AdvisorMessage[] = [];
    if (row?.conversation_json) {
      try {
        messages = JSON.parse(row.conversation_json) as AdvisorMessage[];
      } catch {
        messages = [];
      }
    }

    const memCtx = loadAdvisorUserMemoryContext(userId, row?.id);
    const clientLang = resolveConversationClientLang(messages, memCtx.memory.preferredLanguage || reqLang, userId);

    const responsePayload = {
      ticketId: row?.id || null,
      messages,
      requiresHuman: Boolean(row?.requires_human),
      isAssignedToHuman: Boolean(row?.assigned_agent_id),
      role,
      fullName,
      advisorMemory: memCtx.memory,
      memorySummaryText: formatMemorySummaryForPrompt(memCtx.memory, clientLang),
      pastSessionsCount: memCtx.pastSessionsCount,
      clientLang,
    };
    const cacheKeyLang = messages.length > 0 ? 'active' : reqLang;
    const etag = setCachedUserSession(userId, responsePayload, cacheKeyLang);
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'private, no-cache');
    if (ifNoneMatch && ifNoneMatch === etag) {
      recordSession304();
      res.status(304).end();
      return;
    }
    res.json(responsePayload);
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur chargement session.' });
  }
});

// 2b. Reset / Clear persistent cross-session Advisor memory on user request
advisorRouter.delete('/memory', async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId, isVisitor, csrfRejected } = await resolveUserOrVisitor(req, res);
    if (csrfRejected) {
      res.status(403).json({ error: 'Vérification d’origine requise pour cette action.' });
      return;
    }
    const db = getDb();
    if (isVisitor) {
      const visitorEmail = `${userId}@visitor.whatsads.local`;
      const row = db
        .prepare(
          "SELECT id, message FROM contact_messages WHERE email = ? AND topic = 'advisor_visitor_chat' ORDER BY created_at DESC LIMIT 1"
        )
        .get(visitorEmail) as { id: string; message: string } | undefined;
      if (row) {
        const parsed = parseVisitorMessagePayload(row.message);
        delete parsed.visitorMemory;
        db.prepare('UPDATE contact_messages SET message = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(parsed),
          new Date().toISOString(),
          row.id
        );
        invalidateUserAdvisorCache(userId);
        schedulePostgresRowSync('contact_messages', row.id, 1_500);
      }
      res.json({ ok: true, advisorMemory: null });
      return;
    }

    const cleared = clearAdvisorUserMemory(userId);
    invalidateUserAdvisorCache(userId);
    schedulePostgresRowSync('users', userId, 15_000);
    res.json({ ok: true, advisorMemory: cleared });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression mémoire.' });
  }
});

// 3. Admin: List all live chats (ETag/304 low-egress + includes clientLang badge per conversation)
advisorRouter.get(
  '/admin/conversations',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
      const cachedInbox = getCachedAdminConversations();
      if (cachedInbox) {
        res.setHeader('ETag', cachedInbox.etag);
        res.setHeader('Cache-Control', 'private, no-cache');
        if (ifNoneMatch && ifNoneMatch === cachedInbox.etag) {
          recordInbox304();
          res.status(304).end();
          return;
        }
        res.json(cachedInbox.payload);
        return;
      }

      runAdvisorRetentionCleanupIfDue();
      await ensureOperationalTablesFreshFromSupabase(
        'advisor_admin_inbox',
        ['support_tickets', 'contact_messages'],
        20_000
      );
      const db = getDb();
      // Project ONLY compact summary fields inside SQLite JSON1 — NEVER pull 160 full conversation JSON blobs into V8 heap!
      const ticketRows = db
        .prepare(`
          SELECT t.id, t.user_id, t.subject, t.status, t.role_context, t.requires_human,
                 t.assigned_agent_id, t.unread_admin, t.created_at, t.updated_at,
                 u.full_name as user_full_name, u.email as user_email, u.phone as user_phone,
                 u.preferred_language as user_preferred_lang,
                 CASE WHEN json_valid(t.conversation_json) THEN json_array_length(t.conversation_json) ELSE 0 END as msg_count,
                 CASE WHEN json_valid(t.conversation_json) THEN substr(COALESCE(json_extract(t.conversation_json, '$[#-1].content'), ''), 1, 90) ELSE '' END as last_snippet,
                 CASE WHEN json_valid(t.conversation_json) THEN COALESCE(json_extract(t.conversation_json, '$[#-1].senderRole'), 'system') ELSE 'system' END as last_sender,
                 CASE WHEN json_valid(t.conversation_json) THEN json_extract(t.conversation_json, '$[#-1].detectedLang') ELSE NULL END as last_detected_lang,
                 CASE WHEN json_valid(t.conversation_json) THEN json_extract(t.conversation_json, '$[#-1].replyLang') ELSE NULL END as last_reply_lang
          FROM support_tickets t
          LEFT JOIN users u ON u.id = t.user_id
          WHERE t.is_live_chat = 1
          ORDER BY t.requires_human DESC, t.unread_admin DESC, t.updated_at DESC
          LIMIT 100
        `)
        .all() as Array<{
          id: string;
          user_id: string;
          subject: string;
          status: string;
          role_context: string;
          requires_human: number;
          assigned_agent_id: string | null;
          unread_admin: number;
          created_at: string;
          updated_at: string;
          user_full_name: string | null;
          user_email: string | null;
          user_phone: string | null;
          user_preferred_lang: string | null;
          msg_count: number;
          last_snippet: string;
          last_sender: string;
          last_detected_lang: string | null;
          last_reply_lang: string | null;
        }>;

      const visitorRows = db
        .prepare(`
          SELECT id, name, email, status, created_at,
                 CASE WHEN json_valid(message) THEN COALESCE(json_extract(message, '$.roleContext'), 'visitor') ELSE 'visitor' END as role_context,
                 CASE WHEN json_valid(message) THEN COALESCE(json_extract(message, '$.requiresHuman'), 0) ELSE 0 END as requires_human,
                 CASE WHEN json_valid(message) THEN json_extract(message, '$.assignedAgentId') ELSE NULL END as assigned_agent_id,
                 CASE WHEN json_valid(message) THEN COALESCE(json_extract(message, '$.unreadAdmin'), 0) ELSE 0 END as unread_admin,
                 CASE WHEN json_valid(message) THEN json_extract(message, '$.clientLang') ELSE NULL END as client_lang,
                 CASE WHEN json_valid(message) THEN json_extract(message, '$.updatedAt') ELSE NULL END as payload_updated_at,
                 CASE WHEN json_valid(message) AND json_type(message, '$.conversation') = 'array' THEN json_array_length(message, '$.conversation') ELSE 0 END as msg_count,
                 CASE WHEN json_valid(message) AND json_type(message, '$.conversation') = 'array' THEN substr(COALESCE(json_extract(message, '$.conversation[#-1].content'), ''), 1, 90) ELSE '' END as last_snippet,
                 CASE WHEN json_valid(message) AND json_type(message, '$.conversation') = 'array' THEN COALESCE(json_extract(message, '$.conversation[#-1].senderRole'), 'system') ELSE 'system' END as last_sender,
                 CASE WHEN json_valid(message) AND json_type(message, '$.conversation') = 'array' THEN json_extract(message, '$.conversation[#-1].detectedLang') ELSE NULL END as last_detected_lang
          FROM contact_messages
          WHERE topic = 'advisor_visitor_chat'
          ORDER BY created_at DESC
          LIMIT 60
        `)
        .all() as Array<{
          id: string;
          name: string;
          email: string;
          status: string;
          created_at: string;
          role_context: string | null;
          requires_human: number;
          assigned_agent_id: string | null;
          unread_admin: number;
          client_lang: string | null;
          payload_updated_at: string | null;
          msg_count: number;
          last_snippet: string;
          last_sender: string;
          last_detected_lang: string | null;
        }>;

      const authFormatted = ticketRows.map((r) => {
        const clientLang = r.last_detected_lang || r.last_reply_lang || r.user_preferred_lang || 'fr';
        return {
          id: r.id,
          userId: r.user_id,
          userName: r.user_full_name || 'Utilisateur WhatsAds',
          userEmail: r.user_email || 'Non renseigné',
          userPhone: r.user_phone || null,
          roleContext: r.role_context || 'advertiser',
          status: r.status,
          requiresHuman: Boolean(r.requires_human),
          assignedAgentId: r.assigned_agent_id,
          unreadAdmin: Boolean(r.unread_admin),
          clientLang,
          lastMessageSnippet: r.last_snippet || r.subject,
          lastMessageSender: r.last_sender || 'system',
          updatedAt: r.updated_at,
          totalMessages: Number(r.msg_count || 0),
        };
      });

      const visitorFormatted = visitorRows.map((vr) => {
        const visitorId = vr.email.replace('@visitor.whatsads.local', '');
        const clientLang = vr.last_detected_lang || vr.client_lang || 'fr';
        return {
          id: vr.id,
          userId: visitorId,
          userName: vr.name || 'Visiteur WhatsAds',
          userEmail: 'Visiteur non inscrit',
          userPhone: null,
          roleContext: vr.role_context || 'visitor',
          status: vr.assigned_agent_id ? 'in_progress' : vr.status === 'urgent' ? 'open' : vr.status,
          requiresHuman: Boolean(vr.requires_human),
          assignedAgentId: vr.assigned_agent_id,
          unreadAdmin: Boolean(vr.unread_admin),
          clientLang,
          lastMessageSnippet: vr.last_snippet || 'Discussion visiteur',
          lastMessageSender: vr.last_sender || 'system',
          updatedAt: vr.payload_updated_at || vr.created_at,
          totalMessages: Number(vr.msg_count || 0),
        };
      });

      const combined = [...authFormatted, ...visitorFormatted].sort((a, b) => {
        if (a.requiresHuman !== b.requiresHuman) return a.requiresHuman ? -1 : 1;
        if (a.unreadAdmin !== b.unreadAdmin) return a.unreadAdmin ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });

      const payload = { conversations: combined.slice(0, 100) };
      const etag = setCachedAdminConversations(payload);
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, no-cache');
      if (ifNoneMatch && ifNoneMatch === etag) {
        recordInbox304();
        res.status(304).end();
        return;
      }
      res.json(payload);
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur chargement chats.' });
    }
  }
);

// 4. Admin: Get full conversation details (persists generated admin translations + ETag 304)
advisorRouter.get(
  '/admin/conversation/:id',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const convId = req.params.id;
      const ifNoneMatch = String(req.headers['if-none-match'] || '').trim();
      const cachedDetail = getCachedAdminConversationDetail(convId);
      if (cachedDetail && ifNoneMatch && ifNoneMatch === cachedDetail.etag) {
        res.status(304).end();
        return;
      }

      await ensureOperationalTablesFreshFromSupabase(
        'advisor_admin_inbox',
        ['support_tickets', 'contact_messages'],
        20_000
      );
      const db = getDb();
      let row = db
        .prepare(`
          SELECT t.*, u.full_name as user_full_name, u.email as user_email, u.phone as user_phone
          FROM support_tickets t
          LEFT JOIN users u ON u.id = t.user_id
          WHERE t.id = ? AND t.is_live_chat = 1
        `)
        .get(convId) as
        | {
            id: string;
            user_id: string;
            status: string;
            role_context: string;
            requires_human: number;
            unread_admin: number;
            assigned_agent_id: string | null;
            conversation_json: string | null;
            created_at: string;
            updated_at: string;
            user_full_name: string | null;
            user_email: string | null;
            user_phone: string | null;
          }
        | undefined;

      if (row) {
        if (!row.user_full_name && row.user_id) {
          await ensureUserByIdentifierFreshFromSupabase({ id: row.user_id });
          const refreshedUser = db
            .prepare('SELECT full_name, email, phone FROM users WHERE id = ?')
            .get(row.user_id) as { full_name: string | null; email: string | null; phone: string | null } | undefined;
          if (refreshedUser) {
            row = {
              ...row,
              user_full_name: refreshedUser.full_name,
              user_email: refreshedUser.email,
              user_phone: refreshedUser.phone,
            };
          }
        }
        let messages: AdvisorMessage[] = [];
        try {
          if (row.conversation_json) messages = JSON.parse(row.conversation_json) as AdvisorMessage[];
        } catch {}

        const prevJson = JSON.stringify(messages);
        const enrichedMessages = await enrichMessagesWithAdminTranslation(messages);
        const nextJson = JSON.stringify(enrichedMessages);
        const changed = Boolean(row.unread_admin) || prevJson !== nextJson;
        if (changed) {
          const updatedAt = new Date().toISOString();
          db.prepare('UPDATE support_tickets SET unread_admin = 0, conversation_json = ?, updated_at = ? WHERE id = ?').run(
            nextJson,
            updatedAt,
            row.id
          );
          bumpAdminInboxVersion(row.id);
          schedulePostgresRowSync('support_tickets', row.id, 5_000);
        }
        const clientLang = resolveConversationClientLang(enrichedMessages, null, row.user_id);

        const payload = {
          conversation: {
            id: row.id,
            userId: row.user_id,
            userName: row.user_full_name || 'Utilisateur WhatsAds',
            userEmail: row.user_email || 'Non renseigné',
            userPhone: row.user_phone,
            roleContext: row.role_context,
            status: row.status,
            requiresHuman: Boolean(row.requires_human),
            assignedAgentId: row.assigned_agent_id,
            clientLang,
            messages: enrichedMessages,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          },
        };
        const etag = setCachedAdminConversationDetail(row.id, payload);
        res.setHeader('ETag', etag);
        res.setHeader('Cache-Control', 'private, no-cache');
        res.json(payload);
        return;
      }

      const visitorRow = db
        .prepare("SELECT * FROM contact_messages WHERE id = ? AND topic = 'advisor_visitor_chat'")
        .get(convId) as
        | { id: string; name: string; email: string; message: string; status: string; created_at: string }
        | undefined;

      if (!visitorRow) {
        res.status(404).json({ error: 'Conversation introuvable.' });
        return;
      }

      const parsed = parseVisitorMessagePayload(visitorRow.message);
      const prevVisJson = JSON.stringify(parsed.conversation);
      const enrichedMessages = await enrichMessagesWithAdminTranslation(parsed.conversation);
      const nextVisJson = JSON.stringify(enrichedMessages);
      if (parsed.unreadAdmin || prevVisJson !== nextVisJson) {
        const nowIso = new Date().toISOString();
        parsed.unreadAdmin = false;
        parsed.conversation = enrichedMessages;
        parsed.updatedAt = nowIso;
        db.prepare('UPDATE contact_messages SET message = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(parsed),
          nowIso,
          visitorRow.id
        );
        bumpAdminInboxVersion(visitorRow.id);
        schedulePostgresRowSync('contact_messages', visitorRow.id, 5_000);
      }

      const clientLang = resolveConversationClientLang(enrichedMessages, parsed.clientLang);
      const payload = {
        conversation: {
          id: visitorRow.id,
          userId: visitorRow.email.replace('@visitor.whatsads.local', ''),
          userName: visitorRow.name || 'Visiteur WhatsAds',
          userEmail: 'Visiteur non inscrit',
          userPhone: null,
          roleContext: parsed.roleContext || 'visitor',
          status: parsed.assignedAgentId ? 'in_progress' : visitorRow.status,
          requiresHuman: parsed.requiresHuman,
          assignedAgentId: parsed.assignedAgentId,
          clientLang,
          messages: enrichedMessages,
          createdAt: visitorRow.created_at,
          updatedAt: parsed.updatedAt || visitorRow.created_at,
        },
      };
      const etag = setCachedAdminConversationDetail(visitorRow.id, payload);
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'private, no-cache');
      res.json(payload);
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur détail chat.' });
    }
  }
);

// 5. Admin: Take over the chat in real time
advisorRouter.post(
  '/admin/take-over',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { ticketId } = req.body as { ticketId: string };
      if (!ticketId) {
        res.status(400).json({ error: 'ticketId requis.' });
        return;
      }

      await ensureOperationalTablesFreshFromSupabase(
        'advisor_admin_inbox',
        ['support_tickets', 'contact_messages'],
        5_000
      );
      const db = getDb();
      const now = new Date().toISOString();
      const frenchTakeover = `👋 Bonjour, je suis ${req.user!.fullName}, responsable chez WhatsAds. Je prends personnellement le relais pour vous assister. Comment puis-je vous aider ?`;

      const ticket = db.prepare('SELECT id, user_id, conversation_json FROM support_tickets WHERE id = ?').get(ticketId) as
        | { id: string; user_id: string; conversation_json: string | null }
        | undefined;

      if (ticket) {
        let messages: AdvisorMessage[] = [];
        try {
          if (ticket.conversation_json) messages = JSON.parse(ticket.conversation_json) as AdvisorMessage[];
        } catch {}

        const clientLang = resolveConversationClientLang(messages, null, ticket.user_id);
        let content = frenchTakeover;
        if (clientLang !== 'fr') {
          const masked = maskDynamicValuesForSkeletonCache(frenchTakeover);
          const translatedRes = await translateTextFree({
            text: masked.skeleton,
            targetLang: clientLang,
            sourceLang: 'fr',
          });
          content = translatedRes.text
            ? restoreDynamicValuesFromSkeleton(translatedRes.text, masked.vars)
            : frenchTakeover;
        }
        const takeoverMsg: AdvisorMessage = {
          id: randomUUID(),
          senderRole: 'human_agent',
          content,
          createdAt: now,
          agentName: req.user!.fullName,
          originalContent: clientLang !== 'fr' ? frenchTakeover : undefined,
          targetLang: clientLang,
          replyLang: clientLang,
        };
        messages = compactMessagesForStorage([...messages, takeoverMsg]);

        db.prepare(`
          UPDATE support_tickets
          SET assigned_agent_id = ?, status = 'in_progress', requires_human = 1,
              conversation_json = ?, unread_admin = 0, unread_user = 1, updated_at = ?
          WHERE id = ?
        `).run(req.user!.id, JSON.stringify(messages), now, ticketId);

        broadcastSystemEvent(ticket.user_id, 'advisor:agent_joined', {
          ticketId,
          agentName: req.user!.fullName,
          message: takeoverMsg,
        });
        bumpAdminInboxVersion(ticketId);
        invalidateUserAdvisorCache(ticket.user_id);
        invalidateAdvisorConversationCache(ticket.user_id);
        schedulePostgresRowSync('support_tickets', ticketId, 1_500);
        res.json({ ok: true, messages, clientLang });
        return;
      }

      const visitorRow = db
        .prepare("SELECT id, email, message FROM contact_messages WHERE id = ? AND topic = 'advisor_visitor_chat'")
        .get(ticketId) as { id: string; email: string; message: string } | undefined;

      if (!visitorRow) {
        res.status(404).json({ error: 'Conversation introuvable.' });
        return;
      }

      const parsed = parseVisitorMessagePayload(visitorRow.message);
      const clientLang = resolveConversationClientLang(parsed.conversation, parsed.clientLang);
      let content = frenchTakeover;
      if (clientLang !== 'fr') {
        const masked = maskDynamicValuesForSkeletonCache(frenchTakeover);
        const translatedRes = await translateTextFree({
          text: masked.skeleton,
          targetLang: clientLang,
          sourceLang: 'fr',
        });
        content = translatedRes.text
          ? restoreDynamicValuesFromSkeleton(translatedRes.text, masked.vars)
          : frenchTakeover;
      }
      const takeoverMsg: AdvisorMessage = {
        id: randomUUID(),
        senderRole: 'human_agent',
        content,
        createdAt: now,
        agentName: req.user!.fullName,
        originalContent: clientLang !== 'fr' ? frenchTakeover : undefined,
        targetLang: clientLang,
        replyLang: clientLang,
      };

      parsed.conversation = compactMessagesForStorage([...parsed.conversation, takeoverMsg]);
      parsed.assignedAgentId = req.user!.id;
      parsed.requiresHuman = true;
      parsed.unreadAdmin = false;
      parsed.unreadUser = true;
      parsed.updatedAt = now;

      db.prepare('UPDATE contact_messages SET message = ?, status = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(parsed),
        'in_progress',
        now,
        ticketId
      );

      const visitorId = visitorRow.email.replace('@visitor.whatsads.local', '');
      broadcastSystemEvent(visitorId, 'advisor:agent_joined', {
        ticketId,
        agentName: req.user!.fullName,
        message: takeoverMsg,
      });

      bumpAdminInboxVersion(ticketId);
      invalidateUserAdvisorCache(visitorId);
      invalidateAdvisorConversationCache(visitorId);
      schedulePostgresRowSync('contact_messages', ticketId, 1_500);
      res.json({ ok: true, messages: parsed.conversation, clientLang });
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur prise de relais.' });
    }
  }
);

// 6. Admin: Reply to user (automatically translates French admin reply into customer's language!)
advisorRouter.post(
  '/admin/reply',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { ticketId, reply } = req.body as { ticketId: string; reply: string };
      const cleanReply = String(reply || '').trim();
      if (!ticketId || !cleanReply) {
        res.status(400).json({ error: 'ticketId et réponse requis.' });
        return;
      }

      await ensureOperationalTablesFreshFromSupabase(
        'advisor_admin_inbox',
        ['support_tickets', 'contact_messages'],
        5_000
      );
      const db = getDb();
      const now = new Date().toISOString();

      const ticket = db.prepare('SELECT id, user_id, conversation_json FROM support_tickets WHERE id = ?').get(ticketId) as
        | { id: string; user_id: string; conversation_json: string | null }
        | undefined;

      if (ticket) {
        let messages: AdvisorMessage[] = [];
        try {
          if (ticket.conversation_json) messages = JSON.parse(ticket.conversation_json) as AdvisorMessage[];
        } catch {}

        const clientLang = resolveConversationClientLang(messages, null, ticket.user_id);
        let translatedContent = cleanReply;
        if (clientLang !== 'fr') {
          const masked = maskDynamicValuesForSkeletonCache(cleanReply);
          const translatedRes = await translateTextFree({
            text: masked.skeleton,
            targetLang: clientLang,
            sourceLang: 'fr',
          });
          translatedContent = translatedRes.text
            ? restoreDynamicValuesFromSkeleton(translatedRes.text, masked.vars)
            : cleanReply;
        }

        const newMsg: AdvisorMessage = {
          id: randomUUID(),
          senderRole: 'human_agent',
          content: translatedContent,
          createdAt: now,
          agentName: req.user!.fullName,
          originalContent: clientLang !== 'fr' ? cleanReply : undefined,
          targetLang: clientLang,
          replyLang: clientLang,
        };
        messages = compactMessagesForStorage([...messages, newMsg]);

        db.prepare(`
          UPDATE support_tickets
          SET conversation_json = ?, unread_user = 1, unread_admin = 0, updated_at = ?
          WHERE id = ?
        `).run(JSON.stringify(messages), now, ticketId);

        broadcastSystemEvent(ticket.user_id, 'advisor:agent_message', {
          ticketId,
          agentName: req.user!.fullName,
          message: newMsg,
          createdAt: now,
        });
        bumpAdminInboxVersion(ticketId);
        invalidateUserAdvisorCache(ticket.user_id);
        invalidateAdvisorConversationCache(ticket.user_id);
        schedulePostgresRowSync('support_tickets', ticketId, 1_500);
        res.json({ ok: true, messages, clientLang });
        return;
      }

      const visitorRow = db
        .prepare("SELECT id, email, message FROM contact_messages WHERE id = ? AND topic = 'advisor_visitor_chat'")
        .get(ticketId) as { id: string; email: string; message: string } | undefined;

      if (!visitorRow) {
        res.status(404).json({ error: 'Conversation introuvable.' });
        return;
      }

      const parsed = parseVisitorMessagePayload(visitorRow.message);
      const clientLang = resolveConversationClientLang(parsed.conversation, parsed.clientLang);
      let translatedContent = cleanReply;
      if (clientLang !== 'fr') {
        const masked = maskDynamicValuesForSkeletonCache(cleanReply);
        const translatedRes = await translateTextFree({
          text: masked.skeleton,
          targetLang: clientLang,
          sourceLang: 'fr',
        });
        translatedContent = translatedRes.text
          ? restoreDynamicValuesFromSkeleton(translatedRes.text, masked.vars)
          : cleanReply;
      }

      const newMsg: AdvisorMessage = {
        id: randomUUID(),
        senderRole: 'human_agent',
        content: translatedContent,
        createdAt: now,
        agentName: req.user!.fullName,
        originalContent: clientLang !== 'fr' ? cleanReply : undefined,
        targetLang: clientLang,
        replyLang: clientLang,
      };
      parsed.conversation = compactMessagesForStorage([...parsed.conversation, newMsg]);
      parsed.unreadAdmin = false;
      parsed.unreadUser = true;
      parsed.updatedAt = now;

      db.prepare('UPDATE contact_messages SET message = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(parsed),
        now,
        ticketId
      );

      const visitorId = visitorRow.email.replace('@visitor.whatsads.local', '');
      broadcastSystemEvent(visitorId, 'advisor:agent_message', {
        ticketId,
        agentName: req.user!.fullName,
        message: newMsg,
        createdAt: now,
      });

      bumpAdminInboxVersion(ticketId);
      invalidateUserAdvisorCache(visitorId);
      invalidateAdvisorConversationCache(visitorId);
      schedulePostgresRowSync('contact_messages', ticketId, 1_500);
      res.json({ ok: true, messages: parsed.conversation, clientLang });
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur envoi réponse.' });
    }
  }
);

// 7. Admin: Return control back to the Advisor
advisorRouter.post(
  '/admin/release-to-bot',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { ticketId } = req.body as { ticketId: string };
      await ensureOperationalTablesFreshFromSupabase(
        'advisor_admin_inbox',
        ['support_tickets', 'contact_messages'],
        5_000
      );
      const db = getDb();
      const now = new Date().toISOString();
      const frenchHandoff = `🤖 Je reprends le relais ! J'espère que l'intervention de notre responsable a répondu à vos attentes. Je reste disponible 24/7 pour toute autre question sur WhatsAds.`;

      const ticket = db.prepare('SELECT id, user_id, conversation_json FROM support_tickets WHERE id = ?').get(ticketId) as
        | { id: string; user_id: string; conversation_json: string | null }
        | undefined;

      if (ticket) {
        let messages: AdvisorMessage[] = [];
        try {
          if (ticket.conversation_json) messages = JSON.parse(ticket.conversation_json) as AdvisorMessage[];
        } catch {}

        const clientLang = resolveConversationClientLang(messages, null, ticket.user_id);
        let content = frenchHandoff;
        if (clientLang !== 'fr') {
          const masked = maskDynamicValuesForSkeletonCache(frenchHandoff);
          const translatedRes = await translateTextFree({
            text: masked.skeleton,
            targetLang: clientLang,
            sourceLang: 'fr',
          });
          content = translatedRes.text
            ? restoreDynamicValuesFromSkeleton(translatedRes.text, masked.vars)
            : frenchHandoff;
        }
        const handoffMsg: AdvisorMessage = {
          id: randomUUID(),
          senderRole: 'advisor',
          content,
          createdAt: now,
          agentName: 'Conseiller WhatsAds',
          originalContent: clientLang !== 'fr' ? frenchHandoff : undefined,
          targetLang: clientLang,
          replyLang: clientLang,
        };
        messages = compactMessagesForStorage([...messages, handoffMsg]);

        db.prepare(`
          UPDATE support_tickets
          SET assigned_agent_id = NULL, requires_human = 0, status = 'open',
              conversation_json = ?, unread_user = 1, updated_at = ?
          WHERE id = ?
        `).run(JSON.stringify(messages), now, ticketId);

        broadcastSystemEvent(ticket.user_id, 'advisor:bot_resumed', {
          ticketId,
          message: handoffMsg,
        });
        bumpAdminInboxVersion(ticketId);
        invalidateUserAdvisorCache(ticket.user_id);
        invalidateAdvisorConversationCache(ticket.user_id);
        schedulePostgresRowSync('support_tickets', ticketId, 1_500);
        res.json({ ok: true, messages, clientLang });
        return;
      }

      const visitorRow = db
        .prepare("SELECT id, email, message FROM contact_messages WHERE id = ? AND topic = 'advisor_visitor_chat'")
        .get(ticketId) as { id: string; email: string; message: string } | undefined;

      if (!visitorRow) {
        res.status(404).json({ error: 'Conversation introuvable.' });
        return;
      }

      const parsed = parseVisitorMessagePayload(visitorRow.message);
      const clientLang = resolveConversationClientLang(parsed.conversation, parsed.clientLang);
      let content = frenchHandoff;
      if (clientLang !== 'fr') {
        const masked = maskDynamicValuesForSkeletonCache(frenchHandoff);
        const translatedRes = await translateTextFree({
          text: masked.skeleton,
          targetLang: clientLang,
          sourceLang: 'fr',
        });
        content = translatedRes.text
          ? restoreDynamicValuesFromSkeleton(translatedRes.text, masked.vars)
          : frenchHandoff;
      }
      const handoffMsg: AdvisorMessage = {
        id: randomUUID(),
        senderRole: 'advisor',
        content,
        createdAt: now,
        agentName: 'Conseiller WhatsAds',
        originalContent: clientLang !== 'fr' ? frenchHandoff : undefined,
        targetLang: clientLang,
        replyLang: clientLang,
      };
      parsed.conversation = compactMessagesForStorage([...parsed.conversation, handoffMsg]);
      parsed.assignedAgentId = null;
      parsed.requiresHuman = false;
      parsed.unreadAdmin = false;
      parsed.unreadUser = true;
      parsed.updatedAt = now;

      db.prepare('UPDATE contact_messages SET message = ?, status = ?, updated_at = ? WHERE id = ?').run(
        JSON.stringify(parsed),
        'open',
        now,
        ticketId
      );

      const visitorId = visitorRow.email.replace('@visitor.whatsads.local', '');
      broadcastSystemEvent(visitorId, 'advisor:bot_resumed', {
        ticketId,
        message: handoffMsg,
      });

      bumpAdminInboxVersion(ticketId);
      invalidateUserAdvisorCache(visitorId);
      invalidateAdvisorConversationCache(visitorId);
      schedulePostgresRowSync('contact_messages', ticketId, 1_500);
      res.json({ ok: true, messages: parsed.conversation, clientLang });
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur retour bot.' });
    }
  }
);

export async function storeHeavyDocumentToCloudflareIfNeeded(params: {
  userId: string;
  filename: string;
  fileBase64: string;
  mimeType?: string;
}): Promise<{
  assetId: string;
  sizeBytes: number;
  originalBytes: number;
  compressed: boolean;
  savedPercent: number;
  offloaded: boolean;
  storedInBackblaze: boolean;
  storedInCloudflare: boolean;
  fileUrl: string | null;
}> {
  const cleanBase64 = params.fileBase64.includes(',')
    ? params.fileBase64.slice(params.fileBase64.indexOf(',') + 1)
    : params.fileBase64;
  const rawBuffer = Buffer.from(cleanBase64, 'base64');

  const safeName =
    String(params.filename || 'document.bin')
      .replace(/[^a-zA-Z0-9._-]/g, '_')
      .slice(0, 80) || 'document.bin';
  const inferredMime = inferDocumentMimeFromFilename(safeName, params.mimeType);
  const resourceType = inferredMime.startsWith('image/')
    ? 'image'
    : inferredMime.startsWith('video/')
    ? 'video'
    : inferredMime.startsWith('audio/')
    ? 'audio'
    : 'document';

  const optimized = await optimizeMediaBufferBeforeCloudflare({
    buffer: rawBuffer,
    mimeType: inferredMime,
    resourceType,
  });

  const stem = safeName.replace(/\.[a-zA-Z0-9]{1,8}$/, '') || 'document';
  const finalName = `${stem}.${optimized.extension}`;
  const assetId = randomUUID();
  const objectKey = `whatsads/docs/${params.userId}/${assetId}_${finalName}`;

  const r2 = await uploadBufferToCloudflareR2({
    key: objectKey,
    buffer: optimized.buffer,
    contentType: optimized.mimeType,
  });

  if (!r2.uploaded || !r2.publicUrl) {
    throw new Error('Backblaze B2 indisponible pour enregistrer ce média. Aucun fichier local n’a été conservé.');
  }
  const secureUrl = r2.publicUrl;
  const now = new Date().toISOString();

  const db = getDb();
  db.prepare(`
    INSERT INTO media_assets (
      id, owner_user_id, provider, public_id, secure_url, thumbnail_url,
      data_base64, resource_type, mime_type, size_bytes, moderation_status, created_at
    ) VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?, 'approved', ?)
  `).run(
    assetId,
    params.userId,
    r2.provider,
    objectKey,
    secureUrl,
    optimized.resourceType,
    optimized.mimeType,
    optimized.compressedBytes,
    now
  );

  return {
    assetId,
    sizeBytes: optimized.compressedBytes,
    originalBytes: optimized.originalBytes,
    compressed: optimized.compressed,
    savedPercent: optimized.savedPercent,
    offloaded: true,
    storedInBackblaze: true,
    storedInCloudflare: true,
    fileUrl: secureUrl,
  };
}

// 8. Admin: Extract readable text from uploaded document (PDF, DOCX, XLSX, CSV, MD, TXT)
//    AND compress + store ALL documents in Backblaze B2 (zero local storage)
advisorRouter.post(
  '/admin/parse-document',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const { filename, fileBase64, mimeType } = req.body as {
        filename?: string;
        fileBase64?: string;
        mimeType?: string;
      };
      if (!filename || !fileBase64) {
        res.status(400).json({ error: 'Fichier et nom de fichier requis.' });
        return;
      }

      const rawBase64 = fileBase64.includes(',') ? fileBase64.slice(fileBase64.indexOf(',') + 1) : fileBase64;
      const byteLength = Buffer.from(rawBase64, 'base64').byteLength;
      if (byteLength === 0 || byteLength > 32 * 1024 * 1024) {
        res.status(400).json({ error: 'Document invalide ou supérieur à 32 Mo.' });
        return;
      }

      const resolvedMime = inferDocumentMimeFromFilename(filename, mimeType);
      const ext = filename.split('.').pop()?.toLowerCase() || '';
      const allowedExt = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'csv', 'md', 'txt', 'json'].includes(ext);
      if (!allowedExt && !isAllowedDocumentMime(resolvedMime)) {
        res.status(400).json({ error: 'Format de document non pris en charge.' });
        return;
      }

      const cloudflareInfo = await storeHeavyDocumentToCloudflareIfNeeded({
        userId: req.user!.id,
        filename,
        fileBase64,
        mimeType: resolvedMime,
      });

      const extractedText = extractDocumentTextFromBase64(filename, fileBase64).slice(0, 50000);
      if (cloudflareInfo.offloaded && cloudflareInfo.assetId) {
        await syncSinglePostgresRowNow('media_assets', cloudflareInfo.assetId);
      }

      res.json({
        ok: true,
        filename,
        extractedText,
        charCount: extractedText.length,
        sizeBytes: cloudflareInfo.sizeBytes,
        heavyDocumentOffloadedToCloudflare: cloudflareInfo.offloaded,
        storedInCloudflare: cloudflareInfo.storedInCloudflare,
        fileUrl: cloudflareInfo.fileUrl,
        provider: 'backblaze_b2',
        warning:
          ext === 'pdf' && extractedText.length < 20
            ? 'PDF scanné ou sans couche texte détectée : le fichier a bien été stocké dans Backblaze B2, mais veuillez saisir un résumé manuel dans le champ ci-dessous pour l’indexation.'
            : undefined,
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erreur extraction document.';
      const isStorageErr = msg.includes('Backblaze B2 indisponible');
      if (!isStorageErr) console.error('[WhatsAds API 500]', err);
      res.status(isStorageErr ? 503 : 500).json({
        error: isStorageErr ? msg : 'Erreur extraction document.',
        ...(isStorageErr ? { code: 'STORAGE_UNAVAILABLE' } : {}),
      });
    }
  }
);

// 9. Admin: Upload knowledge (Text, Markdown, PDF, Word, Excel — ALL compressed & stored in Backblaze B2)
advisorRouter.post(
  '/admin/upload-knowledge',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const {
        title,
        content,
        tags,
        docType = 'text',
        sourceFilename,
        fileBase64,
        fileUrl,
        mimeType,
        savedPercent,
      } = req.body as {
        title?: string;
        content?: string;
        tags?: string;
        docType?: 'text' | 'file_pdf' | 'file_word' | 'file_excel' | 'audio_note';
        sourceFilename?: string;
        fileBase64?: string;
        fileUrl?: string;
        mimeType?: string;
        savedPercent?: number;
      };

      const cleanTitle = String(title || sourceFilename || 'Nouvelle Connaissance').trim();
      let cleanContent = String(content || '').trim();
      let resolvedFileUrl = fileUrl || null;
      let offloadedHeavyDoc = false;
      let offloadedAssetId = '';

      if (!resolvedFileUrl && fileBase64 && sourceFilename && docType !== 'audio_note') {
        const cfRes = await storeHeavyDocumentToCloudflareIfNeeded({
          userId: req.user!.id,
          filename: sourceFilename,
          fileBase64,
          mimeType,
        });
        if (cfRes.offloaded && cfRes.fileUrl) {
          resolvedFileUrl = cfRes.fileUrl;
          offloadedAssetId = cfRes.assetId;
          offloadedHeavyDoc = true;
        }
      }

      if (!cleanContent && fileBase64 && sourceFilename && docType !== 'audio_note') {
        cleanContent = extractDocumentTextFromBase64(sourceFilename, fileBase64).slice(0, 50000);
      }

      if (docType === 'audio_note' && !cleanContent) {
        cleanContent = resolvedFileUrl || fileBase64
          ? `[Note Vocale / Audio Compressé] : ${cleanTitle} (${sourceFilename || 'audio'}${
              savedPercent ? `, gain compression ${savedPercent}%` : ''
            }). Audio stocké sur Backblaze B2 et indexé pour le conseiller.`
          : 'Note vocale administrative.';
      }

      if (!cleanContent && !resolvedFileUrl && !fileBase64) {
        res.status(400).json({ error: 'Le contenu textuel, document ou fichier audio est requis.' });
        return;
      }

      const db = getDb();
      const id = randomUUID();
      const now = new Date().toISOString();
      const extractedTokens = `${cleanTitle} ${tags || ''} ${sourceFilename || ''} ${
        offloadedHeavyDoc || resolvedFileUrl ? 'backblaze_b2' : ''
      }`
        .trim()
        .slice(0, 500);

      db.prepare(`
        INSERT INTO faq_items (
          id, category, question, answer, tags, sort_order, active, doc_type, source_filename, file_url, extracted_tokens, created_at, updated_at
        ) VALUES (?, 'advisor_knowledge', ?, ?, ?, 10, 1, ?, ?, ?, ?, ?, ?)
      `).run(
        id,
        cleanTitle,
        cleanContent,
        tags ? String(tags) : 'connaissance_admin',
        docType,
        sourceFilename || null,
        resolvedFileUrl,
        extractedTokens,
        now,
        now
      );

      invalidateDynamicConfigCache(['faq_items']);
      invalidateKnowledgeCache();
      await syncSinglePostgresRowNow('faq_items', id);
      if (offloadedAssetId) {
        await syncSinglePostgresRowNow('media_assets', offloadedAssetId);
      }

      res.json({
        ok: true,
        heavyDocumentOffloadedToCloudflare: Boolean(offloadedHeavyDoc || (resolvedFileUrl && docType !== 'audio_note')),
        knowledgeItem: {
          id,
          title: cleanTitle,
          content: cleanContent,
          docType,
          sourceFilename,
          fileUrl: resolvedFileUrl,
          createdAt: now,
        },
      });
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erreur ajout connaissance.';
      const isStorageErr = msg.includes('Backblaze B2 indisponible');
      if (!isStorageErr) console.error('[WhatsAds API 500]', err);
      res.status(isStorageErr ? 503 : 500).json({
        error: isStorageErr ? msg : 'Erreur ajout connaissance.',
        ...(isStorageErr ? { code: 'STORAGE_UNAVAILABLE' } : {}),
      });
    }
  }
);

// 10. Admin: List knowledge base items
advisorRouter.get(
  '/admin/knowledge',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
      await ensureDynamicConfigFreshFromSupabase();
      const db = getDb();
      const items = db
        .prepare(`
          SELECT id, question as title, answer as content, tags, doc_type, source_filename, file_url, created_at, updated_at
          FROM faq_items
          WHERE category = 'advisor_knowledge' AND active = 1
          ORDER BY updated_at DESC
        `)
        .all();

      res.json({ items });
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur chargement connaissances.' });
    }
  }
);

// 11. Admin: Delete knowledge item
advisorRouter.delete(
  '/admin/knowledge/:id',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const db = getDb();
      const now = new Date().toISOString();
      db.prepare("UPDATE faq_items SET active = 0, updated_at = ? WHERE id = ? AND category = 'advisor_knowledge'").run(
        now,
        req.params.id
      );
      invalidateDynamicConfigCache(['faq_items']);
      invalidateKnowledgeCache();
      await syncSinglePostgresRowNow('faq_items', req.params.id);
      res.json({ ok: true });
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur suppression.' });
    }
  }
);

// 12. Admin: Close a conversation cleanly from supervision inbox
advisorRouter.post(
  '/admin/close-ticket',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const ticketId = String((req.body as { ticketId?: string })?.ticketId || '').trim();
      if (!ticketId) {
        res.status(400).json({ error: 'ticketId requis.' });
        return;
      }
      const db = getDb();
      const now = new Date().toISOString();
      const tRow = db
        .prepare('SELECT id, user_id FROM support_tickets WHERE id = ? AND is_live_chat = 1')
        .get(ticketId) as { id: string; user_id: string } | undefined;
      if (tRow) {
        db.prepare(
          "UPDATE support_tickets SET status = 'closed', unread_admin = 0, assigned_agent_id = NULL, requires_human = 0, updated_at = ? WHERE id = ?"
        ).run(now, ticketId);
        broadcastSystemEvent(tRow.user_id, 'advisor:ticket_closed', { ticketId, closedAt: now });
        invalidateUserAdvisorCache(tRow.user_id);
        bumpAdminInboxVersion(ticketId);
        schedulePostgresRowSync('support_tickets', ticketId, 1_500);
        res.json({ ok: true, kind: 'user' });
        return;
      }
      const vRow = db
        .prepare("SELECT id, email, message FROM contact_messages WHERE id = ? AND topic = 'advisor_visitor_chat'")
        .get(ticketId) as { id: string; email: string; message: string } | undefined;
      if (!vRow) {
        res.status(404).json({ error: 'Conversation introuvable.' });
        return;
      }
      const parsed = parseVisitorMessagePayload(vRow.message);
      parsed.unreadAdmin = false;
      parsed.requiresHuman = false;
      parsed.assignedAgentId = null;
      parsed.updatedAt = now;
      db.prepare("UPDATE contact_messages SET status = 'closed', message = ?, updated_at = ? WHERE id = ?").run(
        JSON.stringify(parsed),
        now,
        ticketId
      );
      const visitorId = vRow.email.replace('@visitor.whatsads.local', '');
      broadcastSystemEvent(visitorId, 'advisor:ticket_closed', { ticketId, closedAt: now });
      invalidateUserAdvisorCache(visitorId);
      bumpAdminInboxVersion(ticketId);
      schedulePostgresRowSync('contact_messages', ticketId, 1_500);
      res.json({ ok: true, kind: 'visitor' });
    } catch (err: unknown) {
      console.error('[WhatsAds API 500]', err);
      res.status(500).json({ error: 'Impossible de clôturer la conversation.' });
    }
  }
);

// 13. Admin: Permanently delete a spam/obsolete visitor or live conversation (SQLite + Supabase mirror)
advisorRouter.delete(
  '/admin/conversation/:id',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const convId = String(req.params.id || '').trim();
      if (!convId) {
        res.status(400).json({ error: 'Identifiant requis.' });
        return;
      }
      const db = getDb();
      const vRow = db
        .prepare("SELECT id, email FROM contact_messages WHERE id = ? AND topic = 'advisor_visitor_chat'")
        .get(convId) as { id: string; email: string } | undefined;
      if (vRow) {
        db.prepare('DELETE FROM contact_messages WHERE id = ?').run(convId);
        deleteRemotePostgresRow('contact_messages', convId).catch(() => {});
        const visitorId = vRow.email.replace('@visitor.whatsads.local', '');
        invalidateUserAdvisorCache(visitorId);
        bumpAdminInboxVersion(convId);
        res.json({ ok: true, deleted: 'visitor' });
        return;
      }
      const tRow = db
        .prepare('SELECT id, user_id FROM support_tickets WHERE id = ? AND is_live_chat = 1')
        .get(convId) as { id: string; user_id: string } | undefined;
      if (tRow) {
        db.prepare('DELETE FROM support_tickets WHERE id = ?').run(convId);
        deleteRemotePostgresRow('support_tickets', convId).catch(() => {});
        invalidateUserAdvisorCache(tRow.user_id);
        bumpAdminInboxVersion(convId);
        res.json({ ok: true, deleted: 'user' });
        return;
      }
      res.status(404).json({ error: 'Conversation introuvable.' });
    } catch (err: unknown) {
      console.error('[WhatsAds API 500]', err);
      res.status(500).json({ error: 'Impossible de supprimer la conversation.' });
    }
  }
);

// 14. Admin: Discard an unsaved uploaded document/audio from Backblaze B2 + SQLite + Supabase
advisorRouter.post(
  '/admin/discard-upload',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      const fileUrl = String((req.body as { fileUrl?: string })?.fileUrl || '').trim();
      if (!fileUrl) {
        res.json({ ok: true, skipped: true });
        return;
      }
      const db = getDb();
      const asset = db
        .prepare('SELECT id, public_id, provider FROM media_assets WHERE secure_url = ?')
        .get(fileUrl) as { id: string; public_id: string; provider: string | null } | undefined;
      if (!asset) {
        res.json({ ok: true, notFound: true });
        return;
      }
      // Never delete if already referenced by an active FAQ knowledge item
      const used = db
        .prepare('SELECT id FROM faq_items WHERE file_url = ? AND active = 1 LIMIT 1')
        .get(fileUrl) as { id: string } | undefined;
      if (used) {
        res.json({ ok: true, keptReferenced: true });
        return;
      }
      await deleteFromCloudflareR2(asset.public_id, asset.provider).catch(() => false);
      db.prepare('DELETE FROM media_assets WHERE id = ?').run(asset.id);
      deleteRemotePostgresRow('media_assets', asset.id).catch(() => {});
      res.json({ ok: true, discarded: true });
    } catch (err: unknown) {
      console.error('[WhatsAds API 500]', err);
      res.status(500).json({ error: 'Nettoyage fichier temporaire impossible.' });
    }
  }
);
