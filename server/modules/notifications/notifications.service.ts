import { randomUUID } from 'node:crypto';
import type { WebSocket } from 'ws';
import { getDb } from '../../db/client.ts';
import { dispatchWebPushForUser } from './webPush.service.ts';

// Strictly Zero Firebase: In-App WebSocket + Email/SMS/WebPush/APNs/UnifiedPush adapters
const userSockets = new Map<string, Set<WebSocket>>();

export function registerUserSocket(userId: string, ws: WebSocket): void {
  if (!userSockets.has(userId)) {
    userSockets.set(userId, new Set());
  }
  userSockets.get(userId)!.add(ws);
}

export function unregisterUserSocket(userId: string, ws: WebSocket): void {
  const set = userSockets.get(userId);
  if (!set) return;
  set.delete(ws);
  if (set.size === 0) {
    userSockets.delete(userId);
  }
}

export interface NotificationInput {
  userId: string;
  title: string;
  body: string;
  channel?: 'in_app' | 'email' | 'sms' | 'web_push' | 'apns' | 'android_unifiedpush';
  dedupKey?: string;
  linkView?: string;
}

function normalizeNotificationBrandVersion(text: string): string {
  return String(text || '')
    .replace(/WhatsAds\s+V2(?:\.\d+)?/gi, 'WhatsAds V1')
    .replace(/\bV2\.3\b/gi, 'V1')
    .replace(/\bV2\.0\b/gi, 'V1');
}

export function sendNotification(input: NotificationInput): { id: string; deduplicated: boolean } {
  const db = getDb();
  const channel = input.channel ?? 'in_app';
  const now = new Date().toISOString();
  const normalizedTitle = normalizeNotificationBrandVersion(input.title);
  const normalizedBody = normalizeNotificationBrandVersion(input.body);

  // Check user preferences
  const pref = db
    .prepare('SELECT in_app, email, sms, web_push FROM notification_preferences WHERE user_id = ?')
    .get(input.userId) as { in_app: number; email: number; sms: number; web_push: number } | undefined;

  if (pref) {
    if (channel === 'in_app' && pref.in_app === 0) return { id: '', deduplicated: false };
    if (channel === 'email' && pref.email === 0) return { id: '', deduplicated: false };
    if (channel === 'sms' && pref.sms === 0) return { id: '', deduplicated: false };
    if (channel === 'web_push' && pref.web_push === 0) return { id: '', deduplicated: false };
  }

  // Deduplication check
  if (input.dedupKey) {
    const existing = db
      .prepare('SELECT id FROM notifications WHERE user_id = ? AND dedup_key = ?')
      .get(input.userId, input.dedupKey) as { id: string } | undefined;
    if (existing) {
      return { id: existing.id, deduplicated: true };
    }
  }

  const id = randomUUID();
  const deliveryStatus =
    channel === 'in_app' || channel === 'web_push'
      ? 'delivered'
      : 'queued_adapter_pending_credentials';

  db.prepare(`
    INSERT INTO notifications (id, user_id, dedup_key, channel, title, body, link_view, delivery_status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.userId,
    input.dedupKey ?? null,
    channel,
    normalizedTitle,
    normalizedBody,
    input.linkView ?? null,
    deliveryStatus,
    now
  );

  // Real-time WebSocket push (Zero Firebase FCM)
  const sockets = userSockets.get(input.userId);
  if (sockets && sockets.size > 0) {
    const payload = JSON.stringify({
      type: 'notification:new',
      data: {
        id,
        channel,
        title: normalizedTitle,
        body: normalizedBody,
        linkView: input.linkView ?? null,
        createdAt: now,
      },
    });
    for (const sock of sockets) {
      if (sock.readyState === 1) {
        sock.send(payload);
      }
    }
  }

  // Real VAPID Web Push delivery when user has active browser subscriptions
  if (channel === 'web_push' || (channel === 'in_app' && (!pref || pref.web_push !== 0))) {
    void dispatchWebPushForUser(input.userId, {
      title: normalizedTitle,
      body: normalizedBody,
      linkView: input.linkView ?? null,
      tag: input.dedupKey || id,
    }).catch(() => {});
  }

  return { id, deduplicated: false };
}

export function broadcastSystemEvent(userId: string, eventType: string, data: unknown): void {
  const sockets = userSockets.get(userId);
  if (!sockets || sockets.size === 0) return;
  const payload = JSON.stringify({ type: eventType, data });
  for (const sock of sockets) {
    if (sock.readyState === 1) {
      sock.send(payload);
    }
  }
}

export function broadcastToUsers(userIds: Iterable<string>, eventType: string, data: unknown): void {
  const payload = JSON.stringify({ type: eventType, data });
  const sent = new Set<string>();
  for (const uid of userIds) {
    if (!uid || sent.has(uid)) continue;
    sent.add(uid);
    const sockets = userSockets.get(uid);
    if (!sockets || sockets.size === 0) continue;
    for (const sock of sockets) {
      if (sock.readyState === 1) {
        sock.send(payload);
      }
    }
  }
}

export function broadcastToAdminSockets(eventType: string, data: unknown): void {
  try {
    const db = getDb();
    const rows = db
      .prepare(
        "SELECT id FROM users WHERE role LIKE '%admin%' OR role IN ('support', 'moderator', 'superviseur')"
      )
      .all() as Array<{ id: string }>;
    broadcastToUsers(rows.map((r) => r.id), eventType, data);
  } catch {}
}

export function broadcastGlobalEvent(eventType: string, data: unknown): void {
  if (userSockets.size === 0) return;
  const payload = JSON.stringify({ type: eventType, data });
  for (const sockets of userSockets.values()) {
    for (const sock of sockets) {
      if (sock.readyState === 1) {
        sock.send(payload);
      }
    }
  }
}
