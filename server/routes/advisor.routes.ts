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
import { schedulePostgresTablesSync, syncTablesToPostgresNow } from '../db/sync.service.ts';
import {
  ensureDynamicConfigFreshFromSupabase,
  ensureOperationalTablesFreshFromSupabase,
  ensureUserSessionFreshFromSupabase,
  invalidateDynamicConfigCache,
} from '../db/supabaseCache.service.ts';
import {
  detectTextLanguage,
  normalizeLangCode,
  translateTextFree,
} from '../modules/i18n/freeTranslator.service.ts';
import type { UserRole } from '../../src/types/whatsads.ts';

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
const VISITOR_PROOF_SECRET =
  process.env.SESSION_SECRET?.trim() || randomBytes(32).toString('hex');

function signVisitorId(visitorId: string): string {
  return createHmac('sha256', VISITOR_PROOF_SECRET).update(visitorId).digest('hex');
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
    const { message, ticketId } = req.body as {
      message?: string;
      ticketId?: string;
      siteLanguage?: string;
    };
    const rawMsg = String(message || '').trim();
    if (!rawMsg) {
      res.status(400).json({ error: 'Message requis.' });
      return;
    }

    const siteLanguage = resolveRequestSiteLanguage(req);
    const msgDetection = detectTextLanguage(rawMsg);
    const detectedUserLang =
      msgDetection.confidence >= 0.6 ? normalizeLangCode(msgDetection.lang) : siteLanguage;

    const { userId, isVisitor, role, fullName, csrfRejected } = await resolveUserOrVisitor(req, res);
    if (csrfRejected) {
      res.status(403).json({ error: 'Vérification d’origine requise pour cette action.' });
      return;
    }
    await Promise.all([
      ensureDynamicConfigFreshFromSupabase(),
      ensureOperationalTablesFreshFromSupabase(
        isVisitor ? 'advisor_visitor_msgs' : 'advisor_tickets',
        [isVisitor ? 'contact_messages' : 'support_tickets'],
        10_000
      ),
    ]);
    const db = getDb();
    const now = new Date().toISOString();

    const userMsgObj: AdvisorMessage = {
      id: randomUUID(),
      senderRole: 'user',
      content: rawMsg,
      createdAt: now,
      detectedLang: detectedUserLang,
    };

    // A. Guest visitor storage path in contact_messages (avoids support_tickets FK on users(id))
    if (isVisitor) {
      const visitorEmail = `${userId}@visitor.whatsads.local`;
      const row = (ticketId
        ? db.prepare("SELECT * FROM contact_messages WHERE id = ? AND topic = 'advisor_visitor_chat'").get(ticketId)
        : db
            .prepare(
              "SELECT * FROM contact_messages WHERE email = ? AND topic = 'advisor_visitor_chat' ORDER BY created_at DESC LIMIT 1"
            )
            .get(visitorEmail)) as
        | { id: string; message: string; status: string; created_at: string }
        | undefined;

      const currentId = row?.id || randomUUID();
      const payload = row
        ? parseVisitorMessagePayload(row.message)
        : {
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
        payload.conversation.push(userMsgObj);
        payload.unreadAdmin = true;
        payload.updatedAt = now;
        db.prepare('UPDATE contact_messages SET message = ?, status = ? WHERE id = ?').run(
          JSON.stringify(payload),
          'in_progress',
          currentId
        );

        broadcastSystemEvent(payload.assignedAgentId, 'advisor:user_message', {
          ticketId: currentId,
          userFullName: fullName,
          message: rawMsg,
          translatedForAdmin: userMsgObj.translatedForAdmin,
          detectedLang: detectedUserLang,
          createdAt: now,
        });
        broadcastToAdminSockets('advisor:user_message', {
          ticketId: currentId,
          userFullName: fullName,
          message: rawMsg,
          translatedForAdmin: userMsgObj.translatedForAdmin,
          detectedLang: detectedUserLang,
          createdAt: now,
        });

        schedulePostgresTablesSync(['contact_messages'], 200);
        res.json({
          ticketId: currentId,
          visitorId: userId,
          messages: payload.conversation,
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
      });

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
      payload.conversation.push(botMsgObj);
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
          INSERT INTO contact_messages (id, name, email, phone, topic, message, status, created_at)
          VALUES (?, ?, ?, NULL, 'advisor_visitor_chat', ?, ?, ?)
        `).run(currentId, fullName, visitorEmail, JSON.stringify(payload), statusVal, now);
      } else {
        db.prepare('UPDATE contact_messages SET message = ?, status = ? WHERE id = ?').run(
          JSON.stringify(payload),
          statusVal,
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

      schedulePostgresTablesSync(['contact_messages'], 200);
      res.json({
        ticketId: currentId,
        visitorId: userId,
        messages: payload.conversation,
        reply: evaluation.reply,
        requiresHuman: payload.requiresHuman,
        suggestedQuickActions: evaluation.suggestedQuickActions || [],
        copyableTemplates: evaluation.copyableTemplates || [],
        contextualBadges: evaluation.contextualBadges || [],
        advisorMemory: evaluation.memoryContext || null,
        detectedLang: evaluation.detectedLang || detectedUserLang,
        replyLang: resolvedReplyLang,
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
      // userMsgObj already pushed above? Notice push happens right before isHumanActive check below, let's keep single push cleanly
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
        createdAt: now,
      });
      broadcastToAdminSockets('advisor:user_message', {
        ticketId: currentTicketId,
        userFullName: fullName,
        message: rawMsg,
        translatedForAdmin: userMsgObj.translatedForAdmin,
        detectedLang: detectedUserLang,
        createdAt: now,
      });

      schedulePostgresTablesSync(['support_tickets'], 200);
      res.json({
        ticketId: currentTicketId,
        messages: conversation,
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
    });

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
    conversation.push(botMsgObj);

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

    schedulePostgresTablesSync(['support_tickets', 'users'], 200);

    res.json({
      ticketId: currentTicketId,
      messages: conversation,
      reply: evaluation.reply,
      requiresHuman: Boolean(requiresHuman),
      suggestedQuickActions: evaluation.suggestedQuickActions || [],
      copyableTemplates: evaluation.copyableTemplates || [],
      contextualBadges: evaluation.contextualBadges || [],
      advisorMemory: evaluation.memoryContext || null,
      detectedLang: evaluation.detectedLang || detectedUserLang,
      replyLang: resolvedReplyLang,
    });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({
      error: 'Erreur conseiller.',
    });
  }
});

// 2. Get current active conversation for signed-in user or guest visitor
advisorRouter.get('/my-session', async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId, isVisitor, role, fullName } = await resolveUserOrVisitor(req, res);
    await Promise.all([
      ensureDynamicConfigFreshFromSupabase(),
      ensureOperationalTablesFreshFromSupabase(
        isVisitor ? 'advisor_visitor_msgs' : 'advisor_tickets',
        [isVisitor ? 'contact_messages' : 'support_tickets'],
        10_000
      ),
    ]);
    const db = getDb();

    if (isVisitor) {
      const visitorEmail = `${userId}@visitor.whatsads.local`;
      const row = db
        .prepare(
          "SELECT id, message FROM contact_messages WHERE email = ? AND topic = 'advisor_visitor_chat' ORDER BY created_at DESC LIMIT 1"
        )
        .get(visitorEmail) as { id: string; message: string } | undefined;

      const parsed = row ? parseVisitorMessagePayload(row.message) : null;
      const vMem = parsed?.visitorMemory || null;
      res.json({
        ticketId: row?.id || null,
        visitorId: userId,
        messages: parsed?.conversation || [],
        requiresHuman: Boolean(parsed?.requiresHuman),
        isAssignedToHuman: Boolean(parsed?.assignedAgentId),
        role,
        fullName,
        advisorMemory: vMem,
        memorySummaryText: vMem ? formatMemorySummaryForPrompt(vMem) : '',
        clientLang: parsed?.clientLang || vMem?.preferredLanguage || 'fr',
      });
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
    const clientLang = resolveConversationClientLang(messages, memCtx.memory.preferredLanguage, userId);

    res.json({
      ticketId: row?.id || null,
      messages,
      requiresHuman: Boolean(row?.requires_human),
      isAssignedToHuman: Boolean(row?.assigned_agent_id),
      role,
      fullName,
      advisorMemory: memCtx.memory,
      memorySummaryText: formatMemorySummaryForPrompt(memCtx.memory),
      pastSessionsCount: memCtx.pastSessionsCount,
      clientLang,
    });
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
        db.prepare('UPDATE contact_messages SET message = ? WHERE id = ?').run(JSON.stringify(parsed), row.id);
        schedulePostgresTablesSync(['contact_messages'], 200);
      }
      res.json({ ok: true, advisorMemory: null });
      return;
    }

    const cleared = clearAdvisorUserMemory(userId);
    schedulePostgresTablesSync(['users'], 200);
    res.json({ ok: true, advisorMemory: cleared });
  } catch (err: unknown) {
    console.error("[WhatsAds API 500]", err);
    res.status(500).json({ error: 'Erreur suppression mémoire.' });
  }
});

// 3. Admin: List all live chats (authenticated users + visitor chats)
advisorRouter.get(
  '/admin/conversations',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (_req: AuthRequest, res: Response): Promise<void> => {
    try {
      await ensureOperationalTablesFreshFromSupabase(
        'advisor_admin_inbox',
        ['support_tickets', 'contact_messages', 'users'],
        10_000
      );
      const db = getDb();
      const ticketRows = db
        .prepare(`
          SELECT t.id, t.user_id, t.subject, t.status, t.role_context, t.requires_human,
                 t.assigned_agent_id, t.unread_admin, t.created_at, t.updated_at,
                 u.full_name as user_full_name, u.email as user_email, u.phone as user_phone,
                 t.conversation_json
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
          conversation_json: string | null;
        }>;

      const visitorRows = db
        .prepare(
          "SELECT id, name, email, message, status, created_at FROM contact_messages WHERE topic = 'advisor_visitor_chat' ORDER BY created_at DESC LIMIT 60"
        )
        .all() as Array<{
          id: string;
          name: string;
          email: string;
          message: string;
          status: string;
          created_at: string;
        }>;

      const authFormatted = ticketRows.map((r) => {
        let msgList: AdvisorMessage[] = [];
        try {
          if (r.conversation_json) msgList = JSON.parse(r.conversation_json) as AdvisorMessage[];
        } catch {}
        const lastMsg = msgList[msgList.length - 1];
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
          lastMessageSnippet: lastMsg ? lastMsg.content.slice(0, 90) : r.subject,
          lastMessageSender: lastMsg?.senderRole || 'system',
          updatedAt: r.updated_at,
          totalMessages: msgList.length,
        };
      });

      const visitorFormatted = visitorRows.map((vr) => {
        const parsed = parseVisitorMessagePayload(vr.message);
        const lastMsg = parsed.conversation[parsed.conversation.length - 1];
        const visitorId = vr.email.replace('@visitor.whatsads.local', '');
        return {
          id: vr.id,
          userId: visitorId,
          userName: vr.name || 'Visiteur WhatsAds',
          userEmail: 'Visiteur non inscrit',
          userPhone: null,
          roleContext: parsed.roleContext || 'visitor',
          status: parsed.assignedAgentId ? 'in_progress' : vr.status === 'urgent' ? 'open' : vr.status,
          requiresHuman: parsed.requiresHuman,
          assignedAgentId: parsed.assignedAgentId,
          unreadAdmin: parsed.unreadAdmin,
          lastMessageSnippet: lastMsg ? lastMsg.content.slice(0, 90) : 'Discussion visiteur',
          lastMessageSender: lastMsg?.senderRole || 'system',
          updatedAt: parsed.updatedAt || vr.created_at,
          totalMessages: parsed.conversation.length,
        };
      });

      const combined = [...authFormatted, ...visitorFormatted].sort((a, b) => {
        if (a.requiresHuman !== b.requiresHuman) return a.requiresHuman ? -1 : 1;
        if (a.unreadAdmin !== b.unreadAdmin) return a.unreadAdmin ? -1 : 1;
        return new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
      });

      res.json({ conversations: combined.slice(0, 100) });
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur chargement chats.' });
    }
  }
);

// 4. Admin: Get full conversation details
advisorRouter.get(
  '/admin/conversation/:id',
  authenticateSession,
  requireRoles(...ADVISOR_ADMIN_ROLES),
  async (req: AuthRequest, res: Response): Promise<void> => {
    try {
      await ensureOperationalTablesFreshFromSupabase(
        'advisor_admin_inbox',
        ['support_tickets', 'contact_messages', 'users'],
        10_000
      );
      const db = getDb();
      const row = db
        .prepare(`
          SELECT t.*, u.full_name as user_full_name, u.email as user_email, u.phone as user_phone
          FROM support_tickets t
          LEFT JOIN users u ON u.id = t.user_id
          WHERE t.id = ? AND t.is_live_chat = 1
        `)
        .get(req.params.id) as
        | {
            id: string;
            user_id: string;
            status: string;
            role_context: string;
            requires_human: number;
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
        db.prepare('UPDATE support_tickets SET unread_admin = 0 WHERE id = ?').run(row.id);
        schedulePostgresTablesSync(['support_tickets'], 300);
        let messages: AdvisorMessage[] = [];
        try {
          if (row.conversation_json) messages = JSON.parse(row.conversation_json) as AdvisorMessage[];
        } catch {}

        const enrichedMessages = await enrichMessagesWithAdminTranslation(messages);
        const clientLang = resolveConversationClientLang(enrichedMessages, null, row.user_id);

        res.json({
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
        });
        return;
      }

      const visitorRow = db
        .prepare("SELECT * FROM contact_messages WHERE id = ? AND topic = 'advisor_visitor_chat'")
        .get(req.params.id) as
        | { id: string; name: string; email: string; message: string; status: string; created_at: string }
        | undefined;

      if (!visitorRow) {
        res.status(404).json({ error: 'Conversation introuvable.' });
        return;
      }

      const parsed = parseVisitorMessagePayload(visitorRow.message);
      if (parsed.unreadAdmin) {
        parsed.unreadAdmin = false;
        db.prepare('UPDATE contact_messages SET message = ? WHERE id = ?').run(JSON.stringify(parsed), visitorRow.id);
        schedulePostgresTablesSync(['contact_messages'], 300);
      }

      const enrichedMessages = await enrichMessagesWithAdminTranslation(parsed.conversation);
      const clientLang = resolveConversationClientLang(enrichedMessages, parsed.clientLang);

      res.json({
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
      });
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
          const translatedRes = await translateTextFree({
            text: frenchTakeover,
            targetLang: clientLang,
            sourceLang: 'fr',
          });
          content = translatedRes.text || frenchTakeover;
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
        messages.push(takeoverMsg);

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
        schedulePostgresTablesSync(['support_tickets'], 200);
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
        const translatedRes = await translateTextFree({
          text: frenchTakeover,
          targetLang: clientLang,
          sourceLang: 'fr',
        });
        content = translatedRes.text || frenchTakeover;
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

      parsed.conversation.push(takeoverMsg);
      parsed.assignedAgentId = req.user!.id;
      parsed.requiresHuman = true;
      parsed.unreadAdmin = false;
      parsed.unreadUser = true;
      parsed.updatedAt = now;

      db.prepare('UPDATE contact_messages SET message = ?, status = ? WHERE id = ?').run(
        JSON.stringify(parsed),
        'in_progress',
        ticketId
      );

      const visitorId = visitorRow.email.replace('@visitor.whatsads.local', '');
      broadcastSystemEvent(visitorId, 'advisor:agent_joined', {
        ticketId,
        agentName: req.user!.fullName,
        message: takeoverMsg,
      });

      schedulePostgresTablesSync(['contact_messages'], 200);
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
          const translatedRes = await translateTextFree({
            text: cleanReply,
            targetLang: clientLang,
            sourceLang: 'fr',
          });
          translatedContent = translatedRes.text || cleanReply;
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
        messages.push(newMsg);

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
        schedulePostgresTablesSync(['support_tickets'], 200);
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
        const translatedRes = await translateTextFree({
          text: cleanReply,
          targetLang: clientLang,
          sourceLang: 'fr',
        });
        translatedContent = translatedRes.text || cleanReply;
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
      parsed.conversation.push(newMsg);
      parsed.unreadAdmin = false;
      parsed.unreadUser = true;
      parsed.updatedAt = now;

      db.prepare('UPDATE contact_messages SET message = ? WHERE id = ?').run(JSON.stringify(parsed), ticketId);

      const visitorId = visitorRow.email.replace('@visitor.whatsads.local', '');
      broadcastSystemEvent(visitorId, 'advisor:agent_message', {
        ticketId,
        agentName: req.user!.fullName,
        message: newMsg,
        createdAt: now,
      });

      schedulePostgresTablesSync(['contact_messages'], 200);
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
          const translatedRes = await translateTextFree({
            text: frenchHandoff,
            targetLang: clientLang,
            sourceLang: 'fr',
          });
          content = translatedRes.text || frenchHandoff;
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
        messages.push(handoffMsg);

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
        schedulePostgresTablesSync(['support_tickets'], 200);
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
        const translatedRes = await translateTextFree({
          text: frenchHandoff,
          targetLang: clientLang,
          sourceLang: 'fr',
        });
        content = translatedRes.text || frenchHandoff;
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
      parsed.conversation.push(handoffMsg);
      parsed.assignedAgentId = null;
      parsed.requiresHuman = false;
      parsed.unreadAdmin = false;
      parsed.unreadUser = true;
      parsed.updatedAt = now;

      db.prepare('UPDATE contact_messages SET message = ?, status = ? WHERE id = ?').run(
        JSON.stringify(parsed),
        'open',
        ticketId
      );

      const visitorId = visitorRow.email.replace('@visitor.whatsads.local', '');
      broadcastSystemEvent(visitorId, 'advisor:bot_resumed', {
        ticketId,
        message: handoffMsg,
      });

      schedulePostgresTablesSync(['contact_messages'], 200);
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
  sizeBytes: number;
  originalBytes: number;
  compressed: boolean;
  savedPercent: number;
  offloaded: boolean;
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

  const fallbackUrl = `/api/v1/campaigns/media/asset/${assetId}`;
  const secureUrl = r2.uploaded && r2.publicUrl ? r2.publicUrl : fallbackUrl;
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
    sizeBytes: optimized.compressedBytes,
    originalBytes: optimized.originalBytes,
    compressed: optimized.compressed,
    savedPercent: optimized.savedPercent,
    offloaded: true,
    storedInCloudflare: r2.uploaded,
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
      if (cloudflareInfo.offloaded) {
        await syncTablesToPostgresNow(['media_assets']);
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
        provider: cloudflareInfo.offloaded ? 'object_storage' : 'inline_text',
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

      if (!resolvedFileUrl && fileBase64 && sourceFilename && docType !== 'audio_note') {
        const cfRes = await storeHeavyDocumentToCloudflareIfNeeded({
          userId: req.user!.id,
          filename: sourceFilename,
          fileBase64,
          mimeType,
        });
        if (cfRes.offloaded && cfRes.fileUrl) {
          resolvedFileUrl = cfRes.fileUrl;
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
            }). Audio stocké sur Cloudflare R2 et indexé pour le conseiller.`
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
        offloadedHeavyDoc || resolvedFileUrl ? 'cloudflare_r2' : ''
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
      await syncTablesToPostgresNow(['faq_items', 'media_assets']);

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
      await syncTablesToPostgresNow(['faq_items']);
      res.json({ ok: true });
    } catch (err: unknown) {
      console.error("[WhatsAds API 500]", err);
      res.status(500).json({ error: 'Erreur suppression.' });
    }
  }
);
