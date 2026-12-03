import { randomUUID } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { logAudit } from '../audit/audit.service.ts';
import { sendNotification } from '../notifications/notifications.service.ts';

export interface VerificationCriterion {
  key: string;
  label: string;
  passed: boolean;
  actual: string | number;
  required: string | number;
  detail: string;
}

export interface VerifiedBadgeEvaluation {
  publisherId: string;
  userId: string;
  currentStatus: string;
  verificationSource: string;
  autoVerifiedAt: string | null;
  eligible: boolean;
  shouldRevoke: boolean;
  progressPercent: number;
  passedCriteria: number;
  totalCriteria: number;
  criteria: VerificationCriterion[];
  statusChanged?: 'awarded' | 'revoked' | null;
}

export function evaluatePublisherVerifiedBadge(
  publisherId: string,
  opts?: { applySync?: boolean }
): VerifiedBadgeEvaluation {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT pp.id, pp.user_id, pp.public_name, pp.trust_score, pp.verification_status,
             COALESCE(pp.verification_source, 'manual') as verification_source,
             pp.auto_verified_at, pp.calibration_clicks,
             u.created_at as user_created_at, u.status as user_status
      FROM publisher_profiles pp
      JOIN users u ON u.id = pp.user_id
      WHERE pp.id = ?
    `)
    .get(publisherId) as
    | {
        id: string;
        user_id: string;
        public_name: string;
        trust_score: number;
        verification_status: string;
        verification_source: string;
        auto_verified_at: string | null;
        calibration_clicks: number | null;
        user_created_at: string;
        user_status: string;
      }
    | undefined;

  if (!row) {
    throw new Error('Profil éditeur introuvable pour l’évaluation du badge vérifié.');
  }

  // 1. Account age in days
  const createdMs = new Date(row.user_created_at).getTime();
  const accountAgeDays = Number.isFinite(createdMs)
    ? Math.max(0, Math.floor((Date.now() - createdMs) / (24 * 3600 * 1000)))
    : 0;

  // 2. Completed / published missions & verified views volume
  const resAgg = db
    .prepare(`
      SELECT
        SUM(CASE WHEN status IN ('published_declared', 'completed') THEN 1 ELSE 0 END) as fulfilled_missions,
        COALESCE(SUM(verified_views), 0) as verified_views_sum
      FROM reservations
      WHERE publisher_id = ?
    `)
    .get(publisherId) as { fulfilled_missions: number | null; verified_views_sum: number | null };

  const completedMissions = Number(resAgg?.fulfilled_missions || 0);
  const reservationVerifiedViews = Number(resAgg?.verified_views_sum || 0);

  // 3. Real anti-bot tracking clicks / traffic & validated impressions
  const trackAgg = db
    .prepare(`
      SELECT
        SUM(CASE WHEN status = 'validated' AND is_bot_flagged = 0 AND event_type IN ('click', 'lead', 'conversion') THEN 1 ELSE 0 END) as valid_actions,
        SUM(CASE WHEN status = 'validated' AND is_bot_flagged = 0 AND event_type = 'impression' THEN 1 ELSE 0 END) as valid_impressions,
        SUM(CASE WHEN status = 'rejected' OR is_bot_flagged = 1 THEN 1 ELSE 0 END) as rejected_or_bot
      FROM tracking_events
      WHERE publisher_id = ?
    `)
    .get(publisherId) as {
    valid_actions: number | null;
    valid_impressions: number | null;
    rejected_or_bot: number | null;
  };

  const validActions = Number(trackAgg?.valid_actions || 0);
  const validImpressions = Number(trackAgg?.valid_impressions || 0);
  const rejectedOrBot = Number(trackAgg?.rejected_or_bot || 0);
  const calibrationClicks = Number(row.calibration_clicks || 0);

  const combinedRealClicks = validActions + calibrationClicks;
  const totalTrafficChecked = validActions + validImpressions + rejectedOrBot;
  const trafficValidityPct =
    totalTrafficChecked > 0
      ? Math.round(((validActions + validImpressions) / totalTrafficChecked) * 100)
      : 100;
  const totalRealViews = reservationVerifiedViews + validImpressions;

  // 4. Clean Forensics Record (0 confirmed manipulation or AI synthesis)
  const tamperAgg = db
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
    .get(publisherId) as { cnt: number | null };
  const tamperRejections = Number(tamperAgg?.cnt || 0);

  // 5. Lost disputes against advertiser
  const disputeAgg = db
    .prepare(`SELECT COUNT(*) as cnt FROM disputes WHERE publisher_id = ? AND status = 'resolved_advertiser'`)
    .get(publisherId) as { cnt: number | null };
  const lostDisputes = Number(disputeAgg?.cnt || 0);

  const trustScore = Number(row.trust_score || 0);
  const isAccountActive = row.user_status === 'active';

  const criteria: VerificationCriterion[] = [
    {
      key: 'account_age_days',
      label: 'Ancienneté du compte (≥ 7 jours)',
      passed: accountAgeDays >= 7,
      actual: `${accountAgeDays} j`,
      required: '7 j',
      detail: 'Observation temporelle minimale pour confirmer la régularité de diffusion.',
    },
    {
      key: 'completed_missions',
      label: 'Campagnes diffusées (≥ 2 missions)',
      passed: completedMissions >= 2,
      actual: completedMissions,
      required: 2,
      detail: 'Missions acceptées et publiées dans les délais sans annulation.',
    },
    {
      key: 'verified_views_volume',
      label: 'Vues réelles documentées (≥ 300 vues)',
      passed: totalRealViews >= 300,
      actual: totalRealViews,
      required: 300,
      detail: 'Cumul des vues P3 validées par captures WhatsAds et impressions trackées.',
    },
    {
      key: 'real_traffic_clicks',
      label: 'Trafic & clics anti-bot (≥ 15 clics, ≥ 80% sains)',
      passed: combinedRealClicks >= 15 && trafficValidityPct >= 80,
      actual: `${combinedRealClicks} clics (${trafficValidityPct}%)`,
      required: '15 clics (≥ 80%)',
      detail: 'Clics réels mesurés via liens courts WhatsAds et calibrage Statut sans trafic robot.',
    },
    {
      key: 'clean_forensics_record',
      label: 'Intégrité Forensics (0 capture retouchée / IA)',
      passed: tamperRejections === 0,
      actual: tamperRejections === 0 ? '0 anomalie' : `${tamperRejections} rejet(s)`,
      required: '0 rejet',
      detail: 'Aucune retouche logicielle, falsification de compteur ou image IA détectée.',
    },
    {
      key: 'trust_and_disputes',
      label: 'Score de confiance ≥ 75 & 0 litige perdu',
      passed: trustScore >= 75 && lostDisputes === 0 && isAccountActive,
      actual: `${trustScore}/100 · ${lostDisputes} litige(s)`,
      required: '≥ 75/100 · 0 litige',
      detail: 'Compte actif, fiable et sans litige résolu en faveur de l’annonceur.',
    },
  ];

  const passedCriteria = criteria.filter((c) => c.passed).length;
  const totalCriteria = criteria.length;
  const progressPercent = Math.round((passedCriteria / totalCriteria) * 100);
  const eligible = passedCriteria === totalCriteria;
  const shouldRevoke = tamperRejections > 0 || trustScore < 50 || !isAccountActive;

  let statusChanged: 'awarded' | 'revoked' | null = null;
  const now = new Date().toISOString();

  if (opts?.applySync) {
    if (shouldRevoke && row.verification_status === 'verified') {
      db.prepare(`
        UPDATE publisher_profiles
        SET verification_status = 'revoked', verification_source = 'auto_revoked', updated_at = ?
        WHERE id = ?
      `).run(now, publisherId);

      db.prepare(`
        INSERT INTO reputation_history (id, publisher_id, score, factors_json, computed_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        randomUUID(),
        publisherId,
        trustScore,
        JSON.stringify([
          {
            label: 'Badge Vérifié révoqué automatiquement',
            delta: 0,
            detail: `Révocation suite à alerte Forensics (${tamperRejections} rejet(s)) ou score (${trustScore}/100).`,
          },
        ]),
        now
      );

      sendNotification({
        userId: row.user_id,
        title: '⚠️ Badge « Vérifié » suspendu',
        body: 'Votre badge Vérifié a été retiré automatiquement suite à une anomalie Forensics ou une baisse critique de confiance.',
        channel: 'in_app',
        linkView: 'publisher',
      });

      logAudit({
        actorUserId: 'system_auto_verification',
        actorRole: 'system',
        action: 'AUTO_VERIFIED_BADGE_REVOKED',
        targetType: 'publisher_profile',
        targetId: publisherId,
        details: { tamperRejections, trustScore, userStatus: row.user_status },
      });

      statusChanged = 'revoked';
      row.verification_status = 'revoked';
      row.verification_source = 'auto_revoked';
    } else if (eligible && row.verification_status !== 'verified') {
      // Award badge automatically once meritocratic criteria are satisfied (do not override manual revocation unless clean)
      db.prepare(`
        UPDATE publisher_profiles
        SET verification_status = 'verified', verification_source = 'auto_merit', auto_verified_at = ?, updated_at = ?
        WHERE id = ?
      `).run(now, now, publisherId);

      db.prepare(`
        INSERT INTO reputation_history (id, publisher_id, score, factors_json, computed_at)
        VALUES (?, ?, ?, ?, ?)
      `).run(
        randomUUID(),
        publisherId,
        trustScore,
        JSON.stringify([
          {
            label: 'Badge « Vérifié » obtenu au mérite',
            delta: 0,
            detail: `${totalRealViews} vues documentées, ${combinedRealClicks} clics réels (${trafficValidityPct}% sains), 0% retouche.`,
          },
        ]),
        now
      );

      sendNotification({
        userId: row.user_id,
        title: '🏅 Félicitations : Badge « Vérifié » attribué !',
        body: 'Votre régularité, vos vues documentées et la qualité réelle de votre trafic vous ont permis d’obtenir automatiquement le badge Éditeur Vérifié WhatsAds.',
        channel: 'in_app',
        linkView: 'publisher',
      });

      logAudit({
        actorUserId: 'system_auto_verification',
        actorRole: 'system',
        action: 'AUTO_VERIFIED_BADGE_AWARDED',
        targetType: 'publisher_profile',
        targetId: publisherId,
        details: { accountAgeDays, completedMissions, totalRealViews, combinedRealClicks, trustScore },
      });

      statusChanged = 'awarded';
      row.verification_status = 'verified';
      row.verification_source = 'auto_merit';
      row.auto_verified_at = now;
    }
  }

  return {
    publisherId: row.id,
    userId: row.user_id,
    currentStatus: row.verification_status,
    verificationSource: row.verification_source,
    autoVerifiedAt: row.auto_verified_at,
    eligible,
    shouldRevoke,
    progressPercent,
    passedCriteria,
    totalCriteria,
    criteria,
    statusChanged,
  };
}

export function runAutoVerifiedBadgeSweep(): {
  scanned: number;
  newlyVerified: number;
  revoked: number;
  alreadyVerified: number;
} {
  const db = getDb();
  const profiles = db.prepare('SELECT id, verification_status FROM publisher_profiles').all() as Array<{
    id: string;
    verification_status: string;
  }>;

  let newlyVerified = 0;
  let revoked = 0;
  let alreadyVerified = 0;

  for (const p of profiles) {
    try {
      const wasVerified = p.verification_status === 'verified';
      const evalRes = evaluatePublisherVerifiedBadge(p.id, { applySync: true });
      if (evalRes.statusChanged === 'awarded') {
        newlyVerified++;
      } else if (evalRes.statusChanged === 'revoked') {
        revoked++;
      } else if (wasVerified && evalRes.currentStatus === 'verified') {
        alreadyVerified++;
      }
    } catch {
      // Skip malformed profile safely
    }
  }

  return {
    scanned: profiles.length,
    newlyVerified,
    revoked,
    alreadyVerified,
  };
}
