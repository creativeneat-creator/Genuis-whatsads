import { getDb, withTransaction } from '../../db/client.ts';
import { sendNotification } from '../notifications/notifications.service.ts';
import { logAudit } from '../audit/audit.service.ts';
import {
  getCampaignEscrowBreakdown,
  settleCpdDayReservation,
  settleForfaitReservation,
} from '../finance/ledger.service.ts';
import {
  checkAndAutoCloseCampaignIfGoalReached,
  getAntiMonopolyBaseGraceHours,
  reconcileStoppedCampaignEscrow,
  resolveAdaptiveGraceHours,
} from './collectiveGoal.service.ts';
import { processWebCampaignLifecycle } from '../web-ads/webAds.service.ts';

const TWENTY_FOUR_HOURS_MS = 24 * 3600 * 1000;

export interface RenewalRunSummary {
  expiredCampaigns: number;
  renewedReservations: number;
  settledCpdDays?: number;
  solidarityRemindersSent?: number;
}

/**
 * Processes campaign expirations, daily CPD proof-gated settlements, and 24-hour automatic status renewals.
 * - For active CPD campaigns, settles each completed 24h window ONLY if a valid daily Worth proof (A/B) or verified views exists.
 * - Any active campaign past its `end_date` is marked `completed` along with active reservations.
 * - Any accepted/published reservation with `auto_renew = 1` on a multi-day (> 24h) active campaign
 *   that has not expired yet is automatically renewed every 24h up to `end_date`.
 */
export function processCampaignAutoRenewals(): RenewalRunSummary {
  const db = getDb();
  const nowDate = new Date();
  const nowIso = nowDate.toISOString();
  const nowMs = nowDate.getTime();

  let expiredCampaigns = 0;
  let renewedReservations = 0;
  let settledCpdDays = 0;
  let solidarityRemindersSent = 0;

  try {
    // 0. Daily CPD (Coût par Jour) Settlement Loop (only released when daily Worth proof / verified views exists)
    const activeCpdRows = db
      .prepare(`
        SELECT r.id, r.campaign_id, r.publisher_id, r.allocated_budget_minor, COALESCE(r.cpd_days_settled, 0) as cpd_days_settled,
               r.published_declared_at, r.created_at, r.views_verification_status, r.views_reported_at,
               c.advertiser_user_id, c.title as campaign_title, c.currency, c.unit_price_minor, c.commission_bps,
               c.budget_total_minor, c.budget_spent_minor, COALESCE(c.duration_days, 1) as duration_days,
               COALESCE(c.is_admin_sponsored, 0) as is_admin_sponsored,
               pp.user_id as publisher_user_id
        FROM reservations r
        JOIN campaigns c ON c.id = r.campaign_id
        JOIN publisher_profiles pp ON pp.id = r.publisher_id
        WHERE UPPER(c.billing_model) = 'CPD'
          AND c.status IN ('active', 'stopping')
          AND r.status IN ('accepted', 'published_declared')
      `)
      .all() as Array<{
        id: string;
        campaign_id: string;
        publisher_id: string;
        allocated_budget_minor: number;
        cpd_days_settled: number;
        published_declared_at: string | null;
        created_at: string;
        views_verification_status: string | null;
        views_reported_at: string | null;
        advertiser_user_id: string;
        campaign_title: string;
        currency: string;
        unit_price_minor: number;
        commission_bps: number;
        budget_total_minor: number;
        budget_spent_minor: number;
        duration_days: number;
        is_admin_sponsored: number;
        publisher_user_id: string;
      }>;

    for (const cpd of activeCpdRows) {
      const anchorStr = cpd.published_declared_at || cpd.created_at;
      const anchorMs = new Date(anchorStr).getTime();
      if (Number.isNaN(anchorMs)) continue;

      const elapsedDays = Math.min(
        Math.max(1, Number(cpd.duration_days || 1)),
        Math.floor((nowMs - anchorMs) / TWENTY_FOUR_HOURS_MS)
      );
      if (elapsedDays <= Number(cpd.cpd_days_settled || 0)) continue;

      const cpdEscrow = getCampaignEscrowBreakdown(cpd.campaign_id);
      let remainingCampBudget =
        Number(cpd.is_admin_sponsored || 0) === 1
          ? Number.MAX_SAFE_INTEGER
          : cpdEscrow
          ? cpdEscrow.escrowRemainingMinor
          : Math.max(0, Number(cpd.budget_total_minor || 0) - Number(cpd.budget_spent_minor || 0));
      const alreadyAllocatedUsed = Number(cpd.cpd_days_settled || 0) * Number(cpd.unit_price_minor || 0);
      let remainingResBudget = Math.max(0, Number(cpd.allocated_budget_minor || 0) - alreadyAllocatedUsed);

      for (let dayIdx = Number(cpd.cpd_days_settled || 0) + 1; dayIdx <= elapsedDays; dayIdx += 1) {
        const winStartIso = new Date(anchorMs + (dayIdx - 1) * TWENTY_FOUR_HOURS_MS - 3600 * 1000).toISOString();
        const winEndIso = new Date(anchorMs + dayIdx * TWENTY_FOUR_HOURS_MS + 6 * 3600 * 1000).toISOString();

        const hasWorthProof = db
          .prepare(`
            SELECT 1 as ok FROM worth_proofs
            WHERE reservation_id = ? AND decision_code IN ('A', 'B')
              AND submitted_at >= ? AND submitted_at <= ?
            LIMIT 1
          `)
          .get(cpd.id, winStartIso, winEndIso) as { ok: number } | undefined;

        const hasVerifiedViewsInWindow =
          cpd.views_verification_status === 'verified' &&
          cpd.views_reported_at &&
          cpd.views_reported_at >= winStartIso &&
          cpd.views_reported_at <= winEndIso;

        const hasValidatedEventInWindow = db
          .prepare(`
            SELECT 1 as ok FROM tracking_events
            WHERE campaign_id = ? AND publisher_id = ? AND status = 'validated'
              AND created_at >= ? AND created_at <= ?
            LIMIT 1
          `)
          .get(cpd.campaign_id, cpd.publisher_id, winStartIso, winEndIso) as { ok: number } | undefined;

        if (!hasWorthProof && !hasVerifiedViewsInWindow && !hasValidatedEventInWindow) {
          sendNotification({
            userId: cpd.publisher_user_id,
            title: `Preuve journalière CPD requise : ${cpd.campaign_title}`,
            body: `Jour #${dayIdx} en attente de capture WhatsAds ou de vues vérifiées pour libérer la rémunération journalière.`,
            channel: 'in_app',
            dedupKey: `cpd_missing_proof_${cpd.id}_${dayIdx}`,
          });
          continue;
        }

        const dailyNominal = Number(cpd.unit_price_minor || 0) > 0
          ? Number(cpd.unit_price_minor)
          : Math.floor(Number(cpd.allocated_budget_minor || 0) / Math.max(1, Number(cpd.duration_days || 1)));
        const grossDay = Math.min(remainingCampBudget, remainingResBudget, dailyNominal);
        if (grossDay <= 0) break;

        try {
          const settled = settleCpdDayReservation({
            reservationId: cpd.id,
            dayIndex: dayIdx,
            campaignId: cpd.campaign_id,
            advertiserUserId: cpd.advertiser_user_id,
            publisherUserId: cpd.publisher_user_id,
            currency: cpd.currency || 'XOF',
            grossSpendMinor: grossDay,
            commissionBps: Number(cpd.commission_bps || 2500),
            isAdminSponsored: Number(cpd.is_admin_sponsored || 0) === 1,
          });
          if (!settled.deduplicated) {
            settledCpdDays += 1;
            remainingCampBudget -= grossDay;
            remainingResBudget -= grossDay;
            sendNotification({
              userId: cpd.publisher_user_id,
              title: `Jour #${dayIdx} CPD réglé : ${cpd.campaign_title}`,
              body: `+${settled.publisherNetMinor} ${cpd.currency || 'XOF'} crédités suite à la validation de votre preuve du jour.`,
              channel: 'in_app',
              dedupKey: `cpd_settled_${cpd.id}_${dayIdx}`,
            });
          }
        } catch {
          // ignore non-fatal CPD settlement conflict
        }
      }
    }

    // 1. Expire campaigns whose end_date has elapsed (handles both active and stopping campaigns)
    const dueCampaigns = db
      .prepare(`
        SELECT id, advertiser_user_id, title, status, billing_model, currency, commission_bps, budget_total_minor, budget_spent_minor, is_admin_sponsored, end_date
        FROM campaigns
        WHERE status IN ('active', 'stopping') AND end_date IS NOT NULL AND end_date <= ?
      `)
      .all(nowIso) as Array<{
        id: string;
        advertiser_user_id: string;
        title: string;
        status: string;
        billing_model: string;
        currency: string;
        commission_bps: number;
        budget_total_minor: number;
        budget_spent_minor: number;
        is_admin_sponsored?: number;
        end_date: string;
      }>;

    if (dueCampaigns.length > 0) {
      for (const camp of dueCampaigns) {
        const wasStopping = camp.status === 'stopping';
        const forfaitReservations =
          String(camp.billing_model || '').toUpperCase() === 'FORFAIT'
            ? (db
                .prepare(`
                  SELECT r.id, r.allocated_budget_minor, pp.user_id as publisher_user_id
                  FROM reservations r
                  JOIN publisher_profiles pp ON pp.id = r.publisher_id
                  WHERE r.campaign_id = ? AND r.status IN ('published_declared', 'accepted')
                `)
                .all(camp.id) as Array<{ id: string; allocated_budget_minor: number; publisher_user_id: string }>)
            : [];

        withTransaction((database) => {
          if (!wasStopping) {
            database
              .prepare("UPDATE campaigns SET status = 'completed', updated_at = ? WHERE id = ? AND status = 'active'")
              .run(nowIso, camp.id);
          }

          database
            .prepare(`
              UPDATE reservations
              SET status = 'completed', updated_at = ?
              WHERE campaign_id = ? AND status IN ('proposed', 'accepted', 'published_declared')
            `)
            .run(nowIso, camp.id);

          expiredCampaigns += 1;

          if (!wasStopping) {
            sendNotification({
              userId: camp.advertiser_user_id,
              title: `Campagne terminée : ${camp.title}`,
              body: 'La durée de validité de votre campagne est arrivée à expiration.',
              channel: 'in_app',
              dedupKey: `camp_exp_${camp.id}`,
            });
          }
        });

        // Settle FORFAIT reservations that were published before completion
        const dueEscrow = getCampaignEscrowBreakdown(camp.id);
        let remainingBudget =
          Number(camp.is_admin_sponsored || 0) === 1
            ? Number.MAX_SAFE_INTEGER
            : dueEscrow
            ? dueEscrow.escrowRemainingMinor
            : Math.max(0, Number(camp.budget_total_minor || 0) - Number(camp.budget_spent_minor || 0));
        for (const fRes of forfaitReservations) {
          const payoutGross = Math.min(remainingBudget, Number(fRes.allocated_budget_minor || 0));
          if (payoutGross > 0) {
            try {
              const settled = settleForfaitReservation({
                reservationId: fRes.id,
                campaignId: camp.id,
                advertiserUserId: camp.advertiser_user_id,
                publisherUserId: fRes.publisher_user_id,
                currency: camp.currency || 'XOF',
                grossSpendMinor: payoutGross,
                commissionBps: Number(camp.commission_bps || 1500),
                isAdminSponsored: Number(camp.is_admin_sponsored || 0) === 1,
              });
              if (!settled.deduplicated) {
                remainingBudget -= payoutGross;
              }
            } catch {
              // ignore non-fatal settlement conflicts
            }
          }
        }

        try {
          reconcileStoppedCampaignEscrow(camp.id, { forceFinalizeCompleted: !wasStopping });
        } catch (escrowErr) {
          console.warn('[WhatsAds Renewal] Erreur réconciliation séquestre expiration:', escrowErr);
        }
      }
    }

    // 2. Process 24h automatic renewals for multi-day campaigns still within end_date
    const activeAutoRenewRows = db
      .prepare(`
        SELECT r.id, r.campaign_id, r.publisher_id, r.status, r.last_renewed_at, r.published_declared_at, r.updated_at,
               r.assisted_share_payload_json,
               c.title as campaign_title, c.duration_days, c.end_date, c.advertiser_user_id,
               pp.user_id as publisher_user_id
        FROM reservations r
        JOIN campaigns c ON c.id = r.campaign_id
        JOIN publisher_profiles pp ON pp.id = r.publisher_id
        WHERE r.auto_renew = 1
          AND r.status IN ('accepted', 'published_declared')
          AND c.status = 'active'
          AND COALESCE(c.duration_days, 1) > 1
          AND (c.end_date IS NULL OR c.end_date > ?)
      `)
      .all(nowIso) as Array<{
        id: string;
        campaign_id: string;
        publisher_id: string;
        status: string;
        last_renewed_at: string | null;
        published_declared_at: string | null;
        updated_at: string;
        assisted_share_payload_json: string | null;
        campaign_title: string;
        duration_days: number;
        end_date: string | null;
        advertiser_user_id: string;
        publisher_user_id: string;
      }>;

    for (const row of activeAutoRenewRows) {
      const anchorStr = row.last_renewed_at || row.published_declared_at || row.updated_at;
      const anchorMs = new Date(anchorStr).getTime();
      if (Number.isNaN(anchorMs)) continue;

      const elapsedMs = nowMs - anchorMs;
      if (elapsedMs < TWENTY_FOUR_HOURS_MS) continue;

      const cyclesElapsed = Math.floor(elapsedMs / TWENTY_FOUR_HOURS_MS);
      const nextRenewIso = new Date(anchorMs + cyclesElapsed * TWENTY_FOUR_HOURS_MS).toISOString();

      let payloadObj: Record<string, unknown> = {};
      try {
        if (row.assisted_share_payload_json) {
          payloadObj = JSON.parse(row.assisted_share_payload_json);
        }
      } catch {
        payloadObj = {};
      }
      const prevCycles = Number(payloadObj.renewalCount || 0);
      const nextCycles = prevCycles + cyclesElapsed;
      payloadObj.renewalCount = nextCycles;
      payloadObj.lastRenewedAt = nextRenewIso;

      db.prepare(`
        UPDATE reservations
        SET last_renewed_at = ?, assisted_share_payload_json = ?, updated_at = ?
        WHERE id = ?
      `).run(nextRenewIso, JSON.stringify(payloadObj), nowIso, row.id);

      renewedReservations += 1;

      sendNotification({
        userId: row.publisher_user_id,
        title: `Renouvellement auto 24h : ${row.campaign_title}`,
        body: `Cycle #${nextCycles} activé automatiquement pour maintenir votre statut publicitaire actif jusqu’à expiration (${row.duration_days} jours).`,
        channel: 'in_app',
        dedupKey: `renew_${row.id}_${nextCycles}`,
      });

      logAudit({
        actorUserId: row.publisher_user_id,
        actorRole: 'publisher',
        action: 'RESERVATION_AUTO_RENEWED_24H',
        targetType: 'reservation',
        targetId: row.id,
        details: { campaignId: row.campaign_id, cycle: nextCycles, lastRenewedAt: nextRenewIso },
      });
    }
  } catch (err) {
    console.warn('[WhatsAds Renewal] Erreur cycle renouvellement auto 24h:', err);
  }

  try {
    // 2b. Pre-expiration solidarity inactivity reminders for multi-publisher active campaigns
    const configuredBaseHours = getAntiMonopolyBaseGraceHours();
    const pendingSolidarityRows = db
      .prepare(`
        SELECT r.id, r.campaign_id, r.publisher_id, r.status, r.created_at, COALESCE(r.verified_views, 0) as verified_views,
               c.title as campaign_title, c.billing_model, c.channel_type, COALESCE(c.duration_days, 3) as duration_days,
               pp.user_id as publisher_user_id,
               (SELECT COUNT(DISTINCT r2.publisher_id)
                FROM reservations r2
                WHERE r2.campaign_id = r.campaign_id
                  AND r2.status IN ('proposed', 'accepted', 'published_declared', 'completed')) as total_publishers,
               (SELECT COUNT(*)
                FROM tracking_events te
                WHERE te.campaign_id = r.campaign_id
                  AND te.publisher_id = r.publisher_id
                  AND te.status = 'validated'
                  AND te.payout_minor > 0) as validated_events
        FROM reservations r
        JOIN campaigns c ON c.id = r.campaign_id
        JOIN publisher_profiles pp ON pp.id = r.publisher_id
        WHERE c.status = 'active'
          AND UPPER(c.billing_model) NOT IN ('FORFAIT', 'CPD')
          AND r.status IN ('proposed', 'accepted', 'published_declared')
          AND COALESCE(r.verified_views, 0) = 0
      `)
      .all() as Array<{
        id: string;
        campaign_id: string;
        publisher_id: string;
        status: string;
        created_at: string;
        verified_views: number;
        campaign_title: string;
        billing_model: string;
        channel_type: string;
        duration_days: number;
        publisher_user_id: string;
        total_publishers: number;
        validated_events: number;
      }>;

    for (const row of pendingSolidarityRows) {
      if (Number(row.total_publishers || 0) < 2 || Number(row.validated_events || 0) > 0) continue;
      const { graceHours } = resolveAdaptiveGraceHours({
        billingModel: row.billing_model,
        channelType: row.channel_type,
        durationDays: row.duration_days,
        configuredBaseHours,
      });
      if (graceHours <= 0) continue;

      const createdMs = new Date(row.created_at).getTime();
      if (Number.isNaN(createdMs)) continue;
      const elapsedMs = Math.max(0, nowMs - createdMs);
      const graceMs = graceHours * 3600 * 1000;
      const halfGraceMs = graceMs * 0.5;
      if (elapsedMs >= halfGraceMs && elapsedMs < graceMs) {
        const hoursLeft = Math.max(1, Math.ceil((graceMs - elapsedMs) / (3600 * 1000)));
        const isManualCaptureChannel =
          row.channel_type === 'whatsapp_status' &&
          ['CPV', 'CPM'].includes(String(row.billing_model || '').toUpperCase());
        sendNotification({
          userId: row.publisher_user_id,
          title: `Rappel solidarité (${hoursLeft}h restantes) : ${row.campaign_title}`,
          body: isManualCaptureChannel
            ? `Votre réserve multi-éditeurs expire dans ~${hoursLeft}h : 0 capture validée = 0 F. Si vous avez raté un pointage, envoyez dès le créneau suivant avant la clôture collective pour rattraper vos vues cumulées.`
            : `Votre réserve solidaire multi-éditeurs expire dans ~${hoursLeft}h : publiez et déclenchez des interactions réelles avant que le plafond ne soit libéré pour vos confrères (0 action validée = 0 F).`,
          channel: 'in_app',
          linkView: 'publisher',
          dedupKey: `solidarity_reminder_${row.id}`,
        });
        solidarityRemindersSent += 1;
      }
    }
  } catch (reminderErr) {
    console.error(
      '[WhatsAds Renewal] Erreur lors de l’envoi des rappels de solidarité:',
      reminderErr instanceof Error ? reminderErr.message : reminderErr
    );
  }

  try {
    const activeCampIds = db
      .prepare("SELECT id FROM campaigns WHERE status = 'active'")
      .all() as Array<{ id: string }>;
    for (const c of activeCampIds) {
      const closed = checkAndAutoCloseCampaignIfGoalReached(c.id);
      if (closed.closed) expiredCampaigns += 1;
    }
  } catch (autoCloseErr) {
    console.error(
      '[WhatsAds Renewal] Erreur lors de la clôture automatique par objectif atteint:',
      autoCloseErr instanceof Error ? autoCloseErr.message : autoCloseErr
    );
  }

  try {
    const webLifecycle = processWebCampaignLifecycle();
    expiredCampaigns += Number(webLifecycle.expiredCampaigns || 0);
  } catch (webLifecycleErr) {
    console.error(
      '[WhatsAds Renewal] Erreur lors du cycle de vie des campagnes Web:',
      webLifecycleErr instanceof Error ? webLifecycleErr.message : webLifecycleErr
    );
  }

  return { expiredCampaigns, renewedReservations, settledCpdDays, solidarityRemindersSent };
}
