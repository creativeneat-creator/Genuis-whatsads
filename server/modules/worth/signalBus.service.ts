import { randomUUID } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { applyPublisherSanction, getSanctionRules } from '../compliance/compliance.service.ts';
import { sendNotification } from '../notifications/notifications.service.ts';
import { evaluatePublisherVerifiedBadge } from '../reputation/verification.service.ts';
import { logWorthAudit } from './policy.service.ts';
import type { TamperVerdict } from './forensicsEngine.ts';

export type ForensicsSignalEvent =
  | {
      type: 'TAMPER_OR_FRAUD_DETECTED';
      proofId: string;
      publisherId: string;
      publisherUserId: string;
      campaignId: string;
      tamperVerdict: TamperVerdict;
      manipulationScore: number;
      flags: string[];
      ocrViewsExtracted: number | null;
      declaredViewsCount: number;
    }
  | {
      type: 'PROOF_VERIFIED_CLEAN';
      proofId: string;
      publisherId: string;
      publisherUserId: string;
      campaignId: string;
    };

export interface SignalBusResult {
  dispatched: boolean;
  reputationUpdated: boolean;
  sanctionApplied: string | null;
  badgeStatusChanged: 'awarded' | 'revoked' | null;
}

/**
 * Inter-Engine Signal Bus:
 * Propagates image forensics verdicts automatically across:
 * 1. Reputation Engine (trust_score + reputation_history)
 * 2. Meritocratic Badge Engine (revoke or award "Vérifié")
 * 3. Fraud Graph (worth_fraud_relations)
 * 4. Compliance & Auto-Sanctions Engine (applyPublisherSanction + admin alerts)
 */
export function dispatchForensicsSignal(event: ForensicsSignalEvent): SignalBusResult {
  const db = getDb();
  const now = new Date().toISOString();

  if (event.type === 'PROOF_VERIFIED_CLEAN') {
    let badgeChange: 'awarded' | 'revoked' | null = null;
    try {
      const badgeEval = evaluatePublisherVerifiedBadge(event.publisherId, { applySync: true });
      badgeChange = badgeEval.statusChanged ?? null;
    } catch {}
    return {
      dispatched: true,
      reputationUpdated: false,
      sanctionApplied: null,
      badgeStatusChanged: badgeChange,
    };
  }

  // TAMPER_OR_FRAUD_DETECTED propagation
  let reputationUpdated = false;
  let sanctionApplied: string | null = null;
  let badgeStatusChanged: 'awarded' | 'revoked' | null = null;

  const isConfirmedTamper =
    event.tamperVerdict === 'CONFIRMED_MANIPULATION' ||
    event.tamperVerdict === 'AI_SYNTHESIS_DETECTED' ||
    event.manipulationScore >= 58;

  // 1. Update Fraud Graph relation
  try {
    db.prepare(`
      INSERT INTO worth_fraud_relations (
        id, entity_a_type, entity_a_id, entity_b_type, entity_b_id, relation_type, weight, first_seen_at, last_seen_at
      ) VALUES (?, 'publisher', ?, 'tamper_signal', ?, 'TAMPER_DETECTED', 1, ?, ?)
      ON CONFLICT(entity_a_type, entity_a_id, entity_b_type, entity_b_id, relation_type)
      DO UPDATE SET weight = weight + 1, last_seen_at = excluded.last_seen_at
    `).run(randomUUID(), event.publisherId, event.tamperVerdict, now, now);
  } catch {}

  // 2. Penalize Reputation Trust Score proportionally
  try {
    const pubRow = db
      .prepare('SELECT id, public_name, trust_score FROM publisher_profiles WHERE id = ?')
      .get(event.publisherId) as { id: string; public_name: string; trust_score: number } | undefined;

    if (pubRow) {
      const penalty = Math.min(35, Math.max(12, Math.round(event.manipulationScore / 3)));
      const nextScore = Math.max(0, Number(pubRow.trust_score ?? 50) - penalty);
      db.prepare('UPDATE publisher_profiles SET trust_score = ?, updated_at = ? WHERE id = ?').run(
        nextScore,
        now,
        pubRow.id
      );
      db.prepare(`
        INSERT INTO reputation_history (id, publisher_id, score, factors_json, computed_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        randomUUID(),
        pubRow.id,
        nextScore,
        JSON.stringify([
          {
            label: `Alerte Forensics (${event.tamperVerdict})`,
            delta: -penalty,
            detail: `Score manipulation ${event.manipulationScore}/100 · Signaux : ${event.flags.join(', ') || 'AUCUN'}`,
          },
        ]),
        now
      );
      reputationUpdated = true;
    }
  } catch {}

  // 3. Immediate badge check / revocation if previously verified
  try {
    const badgeEval = evaluatePublisherVerifiedBadge(event.publisherId, { applySync: true });
    badgeStatusChanged = badgeEval.statusChanged ?? null;
  } catch {}

  // 4. Compliance Auto-Sanction escalation if auto-enforcement is active & tamper confirmed
  if (isConfirmedTamper) {
    try {
      const rules = getSanctionRules();
      const strikeRow = db
        .prepare(`
          SELECT COUNT(*) as cnt
          FROM worth_proofs wp
          LEFT JOIN worth_proof_analysis wpa ON wpa.proof_id = wp.id
          WHERE wp.publisher_id = ?
            AND (
              wpa.tamper_verdict IN ('CONFIRMED_MANIPULATION', 'AI_SYNTHESIS_DETECTED')
              OR wp.decision_code = 'E'
            )
        `)
        .get(event.publisherId) as { cnt: number | null };
      const strikeCount = Number(strikeRow?.cnt || 1);

      if (rules.autoEnforcementEnabled && (event.manipulationScore >= 70 || strikeCount >= 2)) {
        const useSuspension = rules.autoSuspendOnThirdInfraction && strikeCount >= 3;
        const sanctionType = useSuspension ? 'temporary_ban' : 'earnings_penalty';
        const severityLevel = useSuspension ? 3 : 2;
        const ocrNote =
          event.ocrViewsExtracted !== null
            ? ` (OCR=${event.ocrViewsExtracted} vs déclaré=${event.declaredViewsCount})`
            : '';

        applyPublisherSanction({
          publisherUserId: event.publisherUserId,
          campaignId: event.campaignId,
          sanctionType,
          severityLevel,
          reason: `[Signal Bus Forensics · ${event.tamperVerdict}] Capture altérée/retouchée détectée (${event.manipulationScore}/100)${ocrNote}.`,
          automatic: true,
        });
        sanctionApplied = sanctionType;
      }

      // Notify active compliance/ops admins
      const admins = db
        .prepare("SELECT id FROM users WHERE status = 'active' AND role IN ('super_admin', 'ops_admin', 'compliance_officer', 'superviseur')")
        .all() as Array<{ id: string }>;
      for (const adm of admins) {
        sendNotification({
          userId: adm.id,
          title: `🚨 Alerte Manipulation (${event.tamperVerdict})`,
          body: `Preuve ${event.proofId.slice(0, 8)} bloquée (score ${event.manipulationScore}/100 · ${event.flags.join(', ')}).${sanctionApplied ? ` Sanction auto : ${sanctionApplied}.` : ''}`,
          channel: 'in_app',
          linkView: 'admin',
        });
      }
    } catch {}
  }

  logWorthAudit({
    actorUserId: 'worth_signal_bus',
    actorRole: 'system',
    action: 'WORTH_SIGNAL_BUS_DISPATCHED',
    targetType: 'worth_proof',
    targetId: event.proofId,
    details: {
      tamperVerdict: event.tamperVerdict,
      manipulationScore: event.manipulationScore,
      flags: event.flags,
      reputationUpdated,
      sanctionApplied,
      badgeStatusChanged,
    },
  });

  return {
    dispatched: true,
    reputationUpdated,
    sanctionApplied,
    badgeStatusChanged,
  };
}
