import { randomUUID } from 'node:crypto';
import { getDb } from '../../db/client.ts';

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
    db.prepare(`
      INSERT INTO audit_logs (id, actor_user_id, actor_role, action, target_type, target_id, details_json, ip_address, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      payload.actorUserId ?? null,
      payload.actorRole ?? null,
      payload.action,
      payload.targetType,
      payload.targetId ?? null,
      payload.details ? JSON.stringify(payload.details) : null,
      payload.ipAddress ?? null,
      new Date().toISOString()
    );
  } catch (err) {
    console.error('Audit logging error:', err);
  }
}
