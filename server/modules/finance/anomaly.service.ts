import { randomUUID } from 'node:crypto';
import { getDb } from '../../db/client.ts';
import { verifyLedgerIntegrity } from './ledger.service.ts';
import { sendNotification } from '../notifications/notifications.service.ts';

export interface TreasuryAnomalyReport {
  checkedAt: string;
  ledgerBalanced: boolean;
  ledgerVarianceCount: number;
  hourlyPayoutCount: number;
  hourlyPayoutVolumeMinor: number;
  hourlyThresholdMinor: number;
  status: 'healthy' | 'warning' | 'critical';
  openAnomaliesCount: number;
  anomalies: Array<{
    id: string;
    severity: string;
    alertType: string;
    details: Record<string, unknown>;
    status: string;
    createdAt: string;
  }>;
}

function getTreasuryThresholdMinor(): number {
  const db = getDb();
  const row = db
    .prepare("SELECT value FROM system_settings WHERE key = 'treasury_alert_threshold_fcfa'")
    .get() as { value: string } | undefined;
  const parsed = Number(row?.value || 0);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1_000_000;
}

function notifyAllAdminsDedup(title: string, body: string, dedupSuffix: string): void {
  const db = getDb();
  const admins = db
    .prepare("SELECT id FROM users WHERE status = 'active' AND role IN ('super_admin', 'finance_admin', 'ops_admin')")
    .all() as Array<{ id: string }>;
  for (const admin of admins) {
    sendNotification({
      userId: admin.id,
      title,
      body,
      channel: 'in_app',
      dedupKey: `treasury_anomaly_${dedupSuffix}`,
      linkView: 'admin',
    });
  }
}

export function checkWithdrawalAnomaly(params: {
  userId: string;
  payoutId: string;
  amountMinor: number;
  currency: string;
}): { flagged: boolean; reasons: string[] } {
  const db = getDb();
  const now = new Date();
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const hourBucket = now.toISOString().slice(0, 13);
  const reasons: string[] = [];

  const thresholdMinor = getTreasuryThresholdMinor();

  const hourlyStats = db
    .prepare(`
      SELECT COUNT(*) as cnt, COALESCE(SUM(amount_minor), 0) as vol
      FROM payouts
      WHERE created_at >= ? AND status != 'rejected'
    `)
    .get(oneHourAgo) as { cnt: number; vol: number };

  if (Number(hourlyStats.vol || 0) >= thresholdMinor) {
    reasons.push(
      `Volume horaire de retraits élevé (${Number(hourlyStats.vol).toLocaleString()} >= seuil ${thresholdMinor.toLocaleString()}).`
    );
  }

  const userHourly = db
    .prepare(`
      SELECT COUNT(*) as cnt
      FROM payouts
      WHERE user_id = ? AND created_at >= ? AND status != 'rejected'
    `)
    .get(params.userId, oneHourAgo) as { cnt: number };

  if (Number(userHourly.cnt || 0) >= 3) {
    reasons.push(`Rafale de ${userHourly.cnt} retraits en moins d'une heure sur le même compte éditeur.`);
  }

  if (params.amountMinor >= thresholdMinor) {
    reasons.push(`Retrait unitaire critique de ${params.amountMinor.toLocaleString()} ${params.currency}.`);
  }

  if (reasons.length > 0) {
    const alertId = randomUUID();
    db.prepare(`
      INSERT INTO fraud_alerts (id, severity, alert_type, details_json, status, created_at)
      VALUES (?, ?, 'TREASURY_WITHDRAWAL_SPIKE', ?, 'open', ?)
    `).run(
      alertId,
      params.amountMinor >= thresholdMinor ? 'critical' : 'high',
      JSON.stringify({
        payoutId: params.payoutId,
        userId: params.userId,
        amountMinor: params.amountMinor,
        currency: params.currency,
        hourlyCount: hourlyStats.cnt,
        hourlyVolumeMinor: hourlyStats.vol,
        reasons,
      }),
      now.toISOString()
    );

    notifyAllAdminsDedup(
      'Alerte Anomalie Trésorerie (Retrait)',
      reasons.join(' '),
      `withdraw_${hourBucket}_${params.userId.slice(0, 8)}`
    );
    return { flagged: true, reasons };
  }

  return { flagged: false, reasons: [] };
}

export function inspectTreasuryAnomalies(): TreasuryAnomalyReport {
  const db = getDb();
  const now = new Date();
  const oneHourAgo = new Date(now.getTime() - 60 * 60 * 1000).toISOString();
  const hourBucket = now.toISOString().slice(0, 13);
  const integrity = verifyLedgerIntegrity();
  const hourlyThresholdMinor = getTreasuryThresholdMinor();

  const hourlyStats = db
    .prepare(`
      SELECT COUNT(*) as cnt, COALESCE(SUM(amount_minor), 0) as vol
      FROM payouts
      WHERE created_at >= ? AND status != 'rejected'
    `)
    .get(oneHourAgo) as { cnt: number; vol: number };

  const imbalancedRows = !integrity.balanced
    ? (db
        .prepare(`
          SELECT transaction_id,
                 SUM(CASE WHEN direction = 'DEBIT' THEN amount_minor ELSE 0 END) as debits,
                 SUM(CASE WHEN direction = 'CREDIT' THEN amount_minor ELSE 0 END) as credits
          FROM ledger_entries
          GROUP BY transaction_id
          HAVING SUM(CASE WHEN direction = 'DEBIT' THEN amount_minor ELSE 0 END) != SUM(CASE WHEN direction = 'CREDIT' THEN amount_minor ELSE 0 END)
          LIMIT 25
        `)
        .all() as Array<{ transaction_id: string; debits: number; credits: number }>)
    : [];

  if (!integrity.balanced) {
    const existingLedgerAlert = db
      .prepare(`SELECT id FROM fraud_alerts WHERE alert_type = 'LEDGER_VARIANCE_DETECTED' AND status = 'open' AND created_at >= ? LIMIT 1`)
      .get(oneHourAgo);
    if (!existingLedgerAlert) {
      const varianceCount = Math.max(1, imbalancedRows.length);
      db.prepare(`
        INSERT INTO fraud_alerts (id, severity, alert_type, details_json, status, created_at)
        VALUES (?, 'critical', 'LEDGER_VARIANCE_DETECTED', ?, 'open', ?)
      `).run(
        randomUUID(),
        JSON.stringify({
          imbalancedCount: varianceCount,
          netVarianceMinor: integrity.totalDebitsMinor - integrity.totalCreditsMinor,
          items: imbalancedRows,
        }),
        now.toISOString()
      );
      notifyAllAdminsDedup(
        'ALERTE CRITIQUE : Variance Grand Livre',
        `${varianceCount} écriture(s) comptable(s) déséquilibrée(s) détectée(s). Vérification immédiate requise.`,
        `ledger_${hourBucket}`
      );
    }
  }

  if (Number(hourlyStats.vol || 0) >= hourlyThresholdMinor) {
    const existingVolAlert = db
      .prepare(`SELECT id FROM fraud_alerts WHERE alert_type = 'TREASURY_HOURLY_VOLUME_ALERT' AND status = 'open' AND created_at >= ? LIMIT 1`)
      .get(oneHourAgo);
    if (!existingVolAlert) {
      db.prepare(`
        INSERT INTO fraud_alerts (id, severity, alert_type, details_json, status, created_at)
        VALUES (?, 'high', 'TREASURY_HOURLY_VOLUME_ALERT', ?, 'open', ?)
      `).run(
        randomUUID(),
        JSON.stringify({ hourlyCount: hourlyStats.cnt, hourlyVolumeMinor: hourlyStats.vol, thresholdMinor: hourlyThresholdMinor }),
        now.toISOString()
      );
      notifyAllAdminsDedup(
        'Seuil de trésorerie horaire dépassé',
        `Volume des retraits sur la dernière heure : ${Number(hourlyStats.vol).toLocaleString()} FCFA (${hourlyStats.cnt} demandes).`,
        `vol_${hourBucket}`
      );
    }
  }

  const rows = db
    .prepare(`
      SELECT id, severity, alert_type, details_json, status, created_at
      FROM fraud_alerts
      WHERE alert_type IN (
        'LEDGER_VARIANCE_DETECTED',
        'TREASURY_WITHDRAWAL_SPIKE',
        'TREASURY_HOURLY_VOLUME_ALERT'
      )
      ORDER BY CASE WHEN status = 'open' THEN 0 ELSE 1 END, created_at DESC
      LIMIT 30
    `)
    .all() as Array<{
    id: string;
    severity: string;
    alert_type: string;
    details_json: string;
    status: string;
    created_at: string;
  }>;

  const anomalies = rows.map((r) => {
    let details: Record<string, unknown> = {};
    try {
      details = JSON.parse(r.details_json || '{}');
    } catch {
      details = { raw: r.details_json };
    }
    return {
      id: r.id,
      severity: r.severity,
      alertType: r.alert_type,
      details,
      status: r.status,
      createdAt: r.created_at,
    };
  });

  const openAnomaliesCount = anomalies.filter((a) => a.status === 'open').length;
  const status: 'healthy' | 'warning' | 'critical' = !integrity.balanced
    ? 'critical'
    : openAnomaliesCount > 0 || Number(hourlyStats.vol || 0) >= hourlyThresholdMinor
    ? 'warning'
    : 'healthy';

  return {
    checkedAt: now.toISOString(),
    ledgerBalanced: integrity.balanced,
    ledgerVarianceCount: integrity.balanced ? 0 : Math.max(1, imbalancedRows.length),
    hourlyPayoutCount: Number(hourlyStats.cnt || 0),
    hourlyPayoutVolumeMinor: Number(hourlyStats.vol || 0),
    hourlyThresholdMinor,
    status,
    openAnomaliesCount,
    anomalies,
  };
}

export function acknowledgeTreasuryAnomaly(alertId: string, adminUserId: string): boolean {
  const db = getDb();
  const res = db
    .prepare(`UPDATE fraud_alerts SET status = 'resolved', resolved_by = ?, resolved_at = ? WHERE id = ?`)
    .run(adminUserId, new Date().toISOString(), alertId);
  return res.changes > 0;
}
