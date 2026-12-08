import { randomUUID } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { queueIncrementalPostgresRow } from '../../db/sync.service.ts';

export interface AuditPayload {
  actorUserId?: string | null;
  actorRole?: string | null;
  action: string;
  targetType: string;
  targetId?: string | null;
  details?: Record<string, unknown>;
  ipAddress?: string | null;
}

export function logAudit(payload: AuditPayload): void {
  try {
    const db = getDb();
    const id = randomUUID();
    const actorUserId = payload.actorUserId ?? null;
    const actorRole = payload.actorRole ?? null;
    const targetId = payload.targetId ?? null;
    const detailsJson = payload.details ? JSON.stringify(payload.details) : null;
    const ipAddress = payload.ipAddress ?? null;
    const createdAt = new Date().toISOString();

    db.prepare(`
      INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      actorUserId,
      actorRole,
      payload.action,
      payload.targetType,
      targetId,
      detailsJson,
      ipAddress,
      createdAt
    );

    queueIncrementalPostgresRow('audit_logs', {
      id,
      actor_user_id: actorUserId,
      actor_role: actorRole,
      action: payload.action,
      target_type: payload.targetType,
      target_id: targetId,
      details_json: detailsJson,
      ip_address: ipAddress,
      created_at: createdAt,
    });
  } catch (err) {
    console.error('Audit logging error:', err);
  }
}
