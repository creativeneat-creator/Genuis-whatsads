import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { getDb } from '../../db/client.ts';
import { schedulePostgresTablesSync, deleteRemotePostgresRow } from '../../db/sync.service.ts';
import { invalidateDynamicConfigCache } from '../../db/supabaseCache.service.ts';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof import('web-push');

let vapidKeysCache: { publicKey: string; privateKey: string; subject: string } | null = null;

export function getOrProvisionVapidKeys(): { publicKey: string; privateKey: string; subject: string } {
  if (vapidKeysCache) return vapidKeysCache;

  const subject = process.env.VAPID_SUBJECT?.trim() || 'mailto:security@whatsads.app';
  const envPublic = process.env.VAPID_PUBLIC_KEY?.trim();
  const envPrivate = process.env.VAPID_PRIVATE_KEY?.trim();

  if (envPublic && envPrivate) {
    vapidKeysCache = { publicKey: envPublic, privateKey: envPrivate, subject };
    webpush.setVapidDetails(subject, envPublic, envPrivate);
    return vapidKeysCache;
  }

  const db = getDb();
  const pubRow = db.prepare("SELECT value FROM system_settings WHERE key = 'vapid_public_key'").get() as { value: string } | undefined;
  const privRow = db.prepare("SELECT value FROM system_settings WHERE key = 'vapid_private_key'").get() as { value: string } | undefined;

  if (pubRow?.value && privRow?.value) {
    vapidKeysCache = { publicKey: pubRow.value, privateKey: privRow.value, subject };
    webpush.setVapidDetails(subject, pubRow.value, privRow.value);
    return vapidKeysCache;
  }

  const generated = webpush.generateVAPIDKeys();
  const now = new Date().toISOString();
  db.prepare(`INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('vapid_public_key', ?, ?)`).run(
    generated.publicKey,
    now
  );
  db.prepare(`INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES ('vapid_private_key', ?, ?)`).run(
    generated.privateKey,
    now
  );
  invalidateDynamicConfigCache(['system_settings']);
  schedulePostgresTablesSync(['system_settings'], 250);

  vapidKeysCache = { publicKey: generated.publicKey, privateKey: generated.privateKey, subject };
  webpush.setVapidDetails(subject, generated.publicKey, generated.privateKey);
  return vapidKeysCache;
}

export function savePushSubscription(params: {
  userId: string;
  endpoint: string;
  p256dh: string;
  authSecret: string;
  userAgent?: string | null;
}) {
  const db = getDb();
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT id FROM push_subscriptions WHERE endpoint = ?')
    .get(params.endpoint) as { id: string } | undefined;

  if (existing) {
    db.prepare(`
      UPDATE push_subscriptions
      SET user_id = ?, p256dh = ?, auth_secret = ?, user_agent = ?, active = 1, updated_at = ?
      WHERE id = ?
    `).run(params.userId, params.p256dh, params.authSecret, params.userAgent || null, now, existing.id);
    schedulePostgresTablesSync(['push_subscriptions'], 400);
    return { id: existing.id, updated: true };
  }

  const id = randomUUID();
  db.prepare(`
    INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth_secret, user_agent, active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
  `).run(id, params.userId, params.endpoint, params.p256dh, params.authSecret, params.userAgent || null, now, now);

  // Ensure web_push preference is enabled when user subscribes explicitly
  db.prepare(`UPDATE notification_preferences SET web_push = 1, updated_at = ? WHERE user_id = ?`).run(now, params.userId);
  schedulePostgresTablesSync(['push_subscriptions', 'notification_preferences'], 400);
  return { id, updated: false };
}

export function removePushSubscription(userId: string, endpoint?: string | null): number {
  const db = getDb();
  if (endpoint) {
    const existing = db
      .prepare('SELECT id FROM push_subscriptions WHERE user_id = ? AND endpoint = ?')
      .all(userId, endpoint) as Array<{ id: string }>;
    const res = db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(userId, endpoint);
    for (const s of existing) {
      void deleteRemotePostgresRow('push_subscriptions', s.id).catch(() => {});
    }
    if (res.changes > 0) schedulePostgresTablesSync(['push_subscriptions'], 600);
    return Number(res.changes);
  }
  const existing = db
    .prepare('SELECT id FROM push_subscriptions WHERE user_id = ?')
    .all(userId) as Array<{ id: string }>;
  const res = db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(userId);
  for (const s of existing) {
    void deleteRemotePostgresRow('push_subscriptions', s.id).catch(() => {});
  }
  if (res.changes > 0) schedulePostgresTablesSync(['push_subscriptions'], 600);
  return Number(res.changes);
}

export function getUserPushSubscriptionStatus(userId: string) {
  const db = getDb();
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM push_subscriptions WHERE user_id = ? AND active = 1')
    .get(userId) as { cnt: number };
  const vapid = getOrProvisionVapidKeys();
  return {
    subscribed: Number(countRow.cnt || 0) > 0,
    activeSubscriptionsCount: Number(countRow.cnt || 0),
    publicKey: vapid.publicKey,
  };
}

export async function dispatchWebPushForUser(
  userId: string,
  payload: { title: string; body: string; linkView?: string | null; tag?: string }
): Promise<{ sent: number; failed: number }> {
  const db = getDb();
  const subs = db
    .prepare('SELECT id, endpoint, p256dh, auth_secret FROM push_subscriptions WHERE user_id = ? AND active = 1')
    .all(userId) as Array<{ id: string; endpoint: string; p256dh: string; auth_secret: string }>;

  if (subs.length === 0) return { sent: 0, failed: 0 };

  getOrProvisionVapidKeys();
  const jsonPayload = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: payload.linkView ? `/?view=${encodeURIComponent(payload.linkView)}` : '/',
    tag: payload.tag || 'whatsads-alert',
    timestamp: Date.now(),
  });

  let sent = 0;
  let failed = 0;
  const now = new Date().toISOString();

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth_secret },
          },
          jsonPayload,
          { TTL: 3600 }
        );
        db.prepare('UPDATE push_subscriptions SET last_notified_at = ?, updated_at = ? WHERE id = ?').run(now, now, sub.id);
        sent += 1;
      } catch (err: unknown) {
        failed += 1;
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
          void deleteRemotePostgresRow('push_subscriptions', sub.id).catch(() => {});
        }
      }
    })
  );

  return { sent, failed };
}
