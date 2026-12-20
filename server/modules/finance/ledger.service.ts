import { randomUUID } from 'node:crypto';
import { getDb, withTransaction } from '../../db/client.ts';
import { schedulePostgresTablesSync } from '../../db/sync.service.ts';
import { ensureUserWallet } from '../identity/auth.service.ts';
import { convertCurrencyMinor, getDefaultCurrencyForCountryCode, normalizeCurrencyCode } from './currencyPricing.service.ts';
import { triggerBridgeWebhookAsync } from '../bridge/geniisBridge.service.ts';
import type { LedgerIntegrityReport } from '../../../src/types/whatsads.ts';

export function getUserPrimaryCurrency(userId: string, fallbackCurrency: string = 'XOF'): string {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT u.country_code, cc.currency as country_currency
       FROM users u
       LEFT JOIN countries_compliance cc ON UPPER(cc.country_code) = UPPER(u.country_code)
       WHERE u.id = ?`
    )
    .get(userId) as { country_code?: string; country_currency?: string } | undefined;
  if (row?.country_currency) {
    return normalizeCurrencyCode(row.country_currency);
  }
  if (row?.country_code) {
    return getDefaultCurrencyForCountryCode(row.country_code);
  }
  return normalizeCurrencyCode(fallbackCurrency);
}

function postPublisherFxClearingLeg(params: {
  idempotencyKey: string;
  referenceType: string;
  referenceId: string;
  publisherUserId: string;
  campaignCurrency: string;
  publisherCurrency: string;
  publisherNetCampaignMinor: number;
}): { publisherLocalNetMinor: number } {
  if (params.publisherNetCampaignMinor <= 0 || params.publisherCurrency === params.campaignCurrency) {
    return { publisherLocalNetMinor: params.publisherNetCampaignMinor };
  }
  const publisherLocalNetMinor = convertCurrencyMinor(
    params.publisherNetCampaignMinor,
    params.campaignCurrency,
    params.publisherCurrency,
    { minOneIfPositive: true }
  );
  const platLocalWalletId = ensureUserWallet('platform', 'whatsads_platform', params.publisherCurrency);
  const pubLocalWalletId = ensureUserWallet('publisher', params.publisherUserId, params.publisherCurrency);

  postDoubleEntryTransaction({
    idempotencyKey: `${params.idempotencyKey}_fx_${params.publisherCurrency}`,
    txType: 'CROSS_CURRENCY_PUBLISHER_FX_CLEARING',
    referenceType: params.referenceType,
    referenceId: params.referenceId,
    currency: params.publisherCurrency,
    description: `Conversion auto gain éditeur (${params.campaignCurrency} → ${params.publisherCurrency})`,
    postings: [
      { walletId: platLocalWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: publisherLocalNetMinor },
      { walletId: pubLocalWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: publisherLocalNetMinor },
    ],
  });
  return { publisherLocalNetMinor };
}

function resolvePublisherWalletCurrencyForBucket(
  publisherUserId: string,
  campaignCurrency: string,
  bucket: 'available_minor' | 'locked_dispute_minor' | 'pending_minor'
): string {
  const db = getDb();
  const campCurr = normalizeCurrencyCode(campaignCurrency);
  const campWalletId = ensureUserWallet('publisher', publisherUserId, campCurr);
  const campRow = db.prepare(`SELECT ${bucket} as val FROM wallets WHERE id = ?`).get(campWalletId) as
    | { val: number }
    | undefined;
  if (Number(campRow?.val || 0) > 0) {
    return campCurr;
  }

  const pubPrimary = getUserPrimaryCurrency(publisherUserId, campCurr);
  if (pubPrimary !== campCurr) {
    const pubWalletId = ensureUserWallet('publisher', publisherUserId, pubPrimary);
    const pubRow = db.prepare(`SELECT ${bucket} as val FROM wallets WHERE id = ?`).get(pubWalletId) as
      | { val: number }
      | undefined;
    if (Number(pubRow?.val || 0) > 0) {
      return pubPrimary;
    }
  }
  return campCurr;
}

export interface LedgerPosting {
  walletId: string;
  bucket:
    | 'available_minor'
    | 'reserved_minor'
    | 'spent_minor'
    | 'disputed_minor'
    | 'pending_minor'
    | 'locked_dispute_minor'
    | 'paid_minor'
    | 'commissions_minor'
    | 'fees_minor';
  direction: 'DEBIT' | 'CREDIT';
  amountMinor: number;
}

export function postDoubleEntryTransaction(params: {
  idempotencyKey: string;
  txType: string;
  referenceType: string;
  referenceId: string;
  currency: string;
  description: string;
  createdBy?: string | null;
  postings: LedgerPosting[];
}): { transactionId: string; deduplicated: boolean } {
  const db = getDb();

  // Idempotency guard
  const existing = db
    .prepare('SELECT id FROM ledger_transactions WHERE idempotency_key = ?')
    .get(params.idempotencyKey) as { id: string } | undefined;
  if (existing) {
    return { transactionId: existing.id, deduplicated: true };
  }

  let totalDebits = 0;
  let totalCredits = 0;
  for (const p of params.postings) {
    if (!Number.isInteger(p.amountMinor) || p.amountMinor <= 0) {
      throw new Error(`Montant invalide dans le ledger (doit être un entier positif en unités mineures) : ${p.amountMinor}`);
    }
    if (p.direction === 'DEBIT') totalDebits += p.amountMinor;
    else totalCredits += p.amountMinor;
  }

  if (totalDebits !== totalCredits || totalDebits === 0) {
    throw new Error(`Écriture comptable déséquilibrée : DEBIT=${totalDebits} vs CREDIT=${totalCredits}`);
  }

  const txId = randomUUID();
  const now = new Date().toISOString();

  withTransaction((database) => {
    database
      .prepare(`
        INSERT INTO ledger_transactions (id, idempotency_key, tx_type, reference_type, reference_id, currency, description, created_by, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        txId,
        params.idempotencyKey,
        params.txType,
        params.referenceType,
        params.referenceId,
        params.currency,
        params.description,
        params.createdBy ?? null,
        now
      );

    const insertEntry = database.prepare(`
      INSERT INTO ledger_entries (id, transaction_id, wallet_id, bucket, direction, amount_minor, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);

    for (const p of params.postings) {
      insertEntry.run(randomUUID(), txId, p.walletId, p.bucket, p.direction, p.amountMinor, now);

      // Map virtual platform buckets to wallet columns
      const columnMap: Record<LedgerPosting['bucket'], string> = {
        available_minor: 'available_minor',
        reserved_minor: 'reserved_minor',
        spent_minor: 'spent_minor',
        disputed_minor: 'disputed_minor',
        pending_minor: 'pending_minor',
        locked_dispute_minor: 'locked_dispute_minor',
        paid_minor: 'paid_minor',
        commissions_minor: 'available_minor',
        fees_minor: 'reserved_minor',
      };

      const col = columnMap[p.bucket];
      if (!col) throw new Error(`Bucket wallet inconnu : ${p.bucket}`);

      const wallet = database.prepare(`SELECT ${col} as val FROM wallets WHERE id = ?`).get(p.walletId) as
        | { val: number }
        | undefined;
      if (!wallet) throw new Error(`Wallet introuvable : ${p.walletId}`);

      const delta = p.direction === 'CREDIT' ? p.amountMinor : -p.amountMinor;
      const nextVal = wallet.val + delta;

      // Prevent negative balances on user asset/escrow buckets (platform clearing allowed for topups)
      if (p.walletId !== `plat_wallet_${params.currency}` && nextVal < 0) {
        throw new Error(`Solde insuffisant sur ${p.bucket} (actuel: ${wallet.val}, requis: ${p.amountMinor}).`);
      }

      database.prepare(`UPDATE wallets SET ${col} = ?, updated_at = ? WHERE id = ?`).run(nextVal, now, p.walletId);
    }
  });

  schedulePostgresTablesSync(['wallets', 'ledger_transactions', 'ledger_entries'], 250);

  return { transactionId: txId, deduplicated: false };
}

export function depositToAdvertiserWallet(params: {
  userId: string;
  currency: string;
  amountMinor: number;
  idempotencyKey: string;
  paymentId: string;
  description: string;
}) {
  const advWalletId = ensureUserWallet('advertiser', params.userId, params.currency);
  const platWalletId = ensureUserWallet('platform', 'whatsads_platform', params.currency);

  return postDoubleEntryTransaction({
    idempotencyKey: params.idempotencyKey,
    txType: 'ADVERTISER_DEPOSIT',
    referenceType: 'payment',
    referenceId: params.paymentId,
    currency: params.currency,
    description: params.description,
    createdBy: params.userId,
    postings: [
      { walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: params.amountMinor },
      { walletId: advWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: params.amountMinor },
    ],
  });
}

export function settleLocalAffiliateWalletPayout(params: {
  ownerUserId: string;
  publisherUserId: string;
  currency: string;
  amountMinor: number;
  orderId: string;
  verificationCode: string;
  affiliateRef: string;
  createdBy?: string | null;
}): { transactionId: string; deduplicated: boolean; publisherCurrency: string; isCrossCurrency: boolean } {
  const cur = normalizeCurrencyCode(params.currency || 'XOF');
  const amt = Math.round(Number(params.amountMinor || 0));
  if (!Number.isInteger(amt) || amt <= 0) {
    throw new Error('Montant de commission invalide.');
  }
  const pubCurrency = getUserPrimaryCurrency(params.publisherUserId, cur);
  const isCrossCurrency = pubCurrency !== cur;
  const advWalletId = ensureUserWallet('advertiser', params.ownerUserId, cur);
  const platWalletId = ensureUserWallet('platform', 'whatsads_platform', cur);
  const pubWalletId = isCrossCurrency
    ? platWalletId
    : ensureUserWallet('publisher', params.publisherUserId, cur);

  const idempotencyKey = `local_aff_payout:${params.orderId}`;
  const tx = postDoubleEntryTransaction({
    idempotencyKey,
    txType: 'LOCAL_AFFILIATE_COMMISSION',
    referenceType: 'business_order',
    referenceId: params.orderId,
    currency: cur,
    description: `Commission Affiliation Locale [${params.verificationCode}] (${params.affiliateRef})`,
    createdBy: params.createdBy ?? params.ownerUserId,
    postings: [
      { walletId: advWalletId, bucket: 'available_minor', direction: 'DEBIT', amountMinor: amt },
      { walletId: pubWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: amt },
    ],
  });

  if (!tx.deduplicated && isCrossCurrency) {
    postPublisherFxClearingLeg({
      idempotencyKey,
      referenceType: 'business_order',
      referenceId: params.orderId,
      publisherUserId: params.publisherUserId,
      campaignCurrency: cur,
      publisherCurrency: pubCurrency,
      publisherNetCampaignMinor: amt,
    });
  }

  return { ...tx, publisherCurrency: pubCurrency, isCrossCurrency };
}

export function reserveCampaignBudget(params: {
  advertiserUserId: string;
  campaignId: string;
  currency: string;
  amountMinor: number;
}) {
  const advWalletId = ensureUserWallet('advertiser', params.advertiserUserId, params.currency);
  return postDoubleEntryTransaction({
    idempotencyKey: `reserve_campaign_${params.campaignId}`,
    txType: 'CAMPAIGN_BUDGET_RESERVE',
    referenceType: 'campaign',
    referenceId: params.campaignId,
    currency: params.currency,
    description: `Cantonnement budget campagne ${params.campaignId}`,
    createdBy: params.advertiserUserId,
    postings: [
      { walletId: advWalletId, bucket: 'available_minor', direction: 'DEBIT', amountMinor: params.amountMinor },
      { walletId: advWalletId, bucket: 'reserved_minor', direction: 'CREDIT', amountMinor: params.amountMinor },
    ],
  });
}

export function settleBillableTrackingEvent(params: {
  eventId: string;
  advertiserUserId: string;
  publisherUserId: string;
  currency: string;
  grossSpendMinor: number;
  commissionMinor: number;
  publisherNetMinor: number;
}) {
  const campCurrency = normalizeCurrencyCode(params.currency);
  const pubCurrency = getUserPrimaryCurrency(params.publisherUserId, campCurrency);
  const isCrossCurrency = pubCurrency !== campCurrency;
  const advWalletId = ensureUserWallet('advertiser', params.advertiserUserId, campCurrency);
  const pubWalletId = isCrossCurrency
    ? ensureUserWallet('platform', 'whatsads_platform', campCurrency)
    : ensureUserWallet('publisher', params.publisherUserId, campCurrency);
  const platWalletId = ensureUserWallet('platform', 'whatsads_platform', campCurrency);

  const postings: LedgerPosting[] = [
    { walletId: advWalletId, bucket: 'reserved_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor },
    { walletId: advWalletId, bucket: 'spent_minor', direction: 'CREDIT', amountMinor: params.grossSpendMinor },
    { walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor },
  ];

  if (params.publisherNetMinor > 0) {
    postings.push({
      walletId: pubWalletId,
      bucket: 'available_minor',
      direction: 'CREDIT',
      amountMinor: params.publisherNetMinor,
    });
  }
  if (params.commissionMinor > 0) {
    postings.push({
      walletId: platWalletId,
      bucket: 'commissions_minor',
      direction: 'CREDIT',
      amountMinor: params.commissionMinor,
    });
  }

  const tx = postDoubleEntryTransaction({
    idempotencyKey: `settle_event_${params.eventId}`,
    txType: 'TRACKING_EVENT_SETTLEMENT',
    referenceType: 'tracking_event',
    referenceId: params.eventId,
    currency: campCurrency,
    description: `Règlement événement validé ${params.eventId}`,
    postings,
  });

  if (!tx.deduplicated && isCrossCurrency && params.publisherNetMinor > 0) {
    postPublisherFxClearingLeg({
      idempotencyKey: `settle_event_${params.eventId}`,
      referenceType: 'tracking_event',
      referenceId: params.eventId,
      publisherUserId: params.publisherUserId,
      campaignCurrency: campCurrency,
      publisherCurrency: pubCurrency,
      publisherNetCampaignMinor: params.publisherNetMinor,
    });
  }

  return tx;
}

export function settleBillableWebAdEvent(params: {
  eventId: string;
  advertiserUserId: string;
  publisherUserId: string;
  currency: string;
  grossSpendMinor: number;
  commissionMinor: number;
  publisherNetMinor: number;
}) {
  if (!Number.isInteger(params.grossSpendMinor) || params.grossSpendMinor <= 0) {
    return null;
  }
  const db = getDb();
  const campCurrency = normalizeCurrencyCode(params.currency);
  const pubCurrency = getUserPrimaryCurrency(params.publisherUserId, campCurrency);
  const isCrossCurrency = pubCurrency !== campCurrency;
  const advWalletId = ensureUserWallet('advertiser', params.advertiserUserId, campCurrency);
  const platWalletId = ensureUserWallet('platform', 'whatsads_platform', campCurrency);
  const pubWalletId = isCrossCurrency
    ? platWalletId
    : ensureUserWallet('publisher', params.publisherUserId, campCurrency);

  const advWallet = db
    .prepare('SELECT available_minor, reserved_minor FROM wallets WHERE id = ?')
    .get(advWalletId) as { available_minor: number; reserved_minor: number } | undefined;

  const postings: LedgerPosting[] = [];
  if (Number(advWallet?.reserved_minor || 0) >= params.grossSpendMinor) {
    postings.push(
      { walletId: advWalletId, bucket: 'reserved_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor },
      { walletId: advWalletId, bucket: 'spent_minor', direction: 'CREDIT', amountMinor: params.grossSpendMinor },
      { walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor }
    );
  } else if (Number(advWallet?.available_minor || 0) >= params.grossSpendMinor) {
    postings.push(
      { walletId: advWalletId, bucket: 'available_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor },
      { walletId: advWalletId, bucket: 'spent_minor', direction: 'CREDIT', amountMinor: params.grossSpendMinor },
      { walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor }
    );
  } else {
    postings.push({ walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor });
  }

  if (params.publisherNetMinor > 0) {
    postings.push({
      walletId: pubWalletId,
      bucket: 'available_minor',
      direction: 'CREDIT',
      amountMinor: params.publisherNetMinor,
    });
  }
  if (params.commissionMinor > 0) {
    postings.push({
      walletId: platWalletId,
      bucket: 'commissions_minor',
      direction: 'CREDIT',
      amountMinor: params.commissionMinor,
    });
  }

  const tx = postDoubleEntryTransaction({
    idempotencyKey: `settle_web_event_${params.eventId}`,
    txType: 'WEB_AD_EVENT_SETTLEMENT',
    referenceType: 'web_ad_event',
    referenceId: params.eventId,
    currency: campCurrency,
    description: `Règlement événement Web Ads validé ${params.eventId}`,
    postings,
  });

  if (!tx.deduplicated && isCrossCurrency && params.publisherNetMinor > 0) {
    postPublisherFxClearingLeg({
      idempotencyKey: `settle_web_event_${params.eventId}`,
      referenceType: 'web_ad_event',
      referenceId: params.eventId,
      publisherUserId: params.publisherUserId,
      campaignCurrency: campCurrency,
      publisherCurrency: pubCurrency,
      publisherNetCampaignMinor: params.publisherNetMinor,
    });
  }

  return tx;
}

export function settleSponsoredAdminTrackingEvent(params: {
  eventId: string;
  publisherUserId: string;
  currency: string;
  grossSpendMinor: number;
  commissionMinor: number;
  publisherNetMinor: number;
}) {
  const campCurrency = normalizeCurrencyCode(params.currency);
  const pubCurrency = getUserPrimaryCurrency(params.publisherUserId, campCurrency);
  const isCrossCurrency = pubCurrency !== campCurrency;
  const platWalletId = ensureUserWallet('platform', 'whatsads_platform', campCurrency);
  const pubWalletId = isCrossCurrency
    ? platWalletId
    : ensureUserWallet('publisher', params.publisherUserId, campCurrency);

  const postings: LedgerPosting[] = [
    { walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor },
  ];

  if (params.publisherNetMinor > 0) {
    postings.push({
      walletId: pubWalletId,
      bucket: 'available_minor',
      direction: 'CREDIT',
      amountMinor: params.publisherNetMinor,
    });
  }
  if (params.commissionMinor > 0) {
    postings.push({
      walletId: platWalletId,
      bucket: 'commissions_minor',
      direction: 'CREDIT',
      amountMinor: params.commissionMinor,
    });
  }

  const tx = postDoubleEntryTransaction({
    idempotencyKey: `settle_sponsored_${params.eventId}`,
    txType: 'SPONSORED_ADMIN_EVENT_SETTLEMENT',
    referenceType: 'tracking_event',
    referenceId: params.eventId,
    currency: campCurrency,
    description: `Règlement sponsorisé Admin ${params.eventId}`,
    postings,
  });

  if (!tx.deduplicated && isCrossCurrency && params.publisherNetMinor > 0) {
    postPublisherFxClearingLeg({
      idempotencyKey: `settle_sponsored_${params.eventId}`,
      referenceType: 'tracking_event',
      referenceId: params.eventId,
      publisherUserId: params.publisherUserId,
      campaignCurrency: campCurrency,
      publisherCurrency: pubCurrency,
      publisherNetCampaignMinor: params.publisherNetMinor,
    });
  }

  return tx;
}

export function settleForfaitReservation(params: {
  reservationId: string;
  campaignId: string;
  advertiserUserId: string;
  publisherUserId: string;
  currency: string;
  grossSpendMinor: number;
  commissionBps: number;
  isAdminSponsored?: boolean;
}) {
  if (!Number.isInteger(params.grossSpendMinor) || params.grossSpendMinor <= 0) {
    return { transactionId: '', deduplicated: true, publisherNetMinor: 0, commissionMinor: 0 };
  }
  const db = getDb();
  const existing = db
    .prepare('SELECT id FROM ledger_transactions WHERE idempotency_key = ?')
    .get(`settle_forfait_${params.reservationId}`) as { id: string } | undefined;
  if (existing) {
    return { transactionId: existing.id, deduplicated: true, publisherNetMinor: 0, commissionMinor: 0 };
  }

  const campCurrency = normalizeCurrencyCode(params.currency);
  const pubCurrency = getUserPrimaryCurrency(params.publisherUserId, campCurrency);
  const isCrossCurrency = pubCurrency !== campCurrency;
  const commissionMinor = Math.round((params.grossSpendMinor * Math.max(0, params.commissionBps)) / 10000);
  const publisherNetMinor = Math.max(0, params.grossSpendMinor - commissionMinor);
  const platWalletId = ensureUserWallet('platform', 'whatsads_platform', campCurrency);
  const pubWalletId = isCrossCurrency
    ? platWalletId
    : ensureUserWallet('publisher', params.publisherUserId, campCurrency);

  const postings: LedgerPosting[] = [];
  if (params.isAdminSponsored) {
    postings.push({ walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor });
  } else {
    const advWalletId = ensureUserWallet('advertiser', params.advertiserUserId, campCurrency);
    postings.push(
      { walletId: advWalletId, bucket: 'reserved_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor },
      { walletId: advWalletId, bucket: 'spent_minor', direction: 'CREDIT', amountMinor: params.grossSpendMinor },
      { walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor }
    );
  }

  if (publisherNetMinor > 0) {
    postings.push({
      walletId: pubWalletId,
      bucket: 'available_minor',
      direction: 'CREDIT',
      amountMinor: publisherNetMinor,
    });
  }
  if (commissionMinor > 0) {
    postings.push({
      walletId: platWalletId,
      bucket: 'commissions_minor',
      direction: 'CREDIT',
      amountMinor: commissionMinor,
    });
  }

  const tx = postDoubleEntryTransaction({
    idempotencyKey: `settle_forfait_${params.reservationId}`,
    txType: 'FORFAIT_RESERVATION_SETTLEMENT',
    referenceType: 'reservation',
    referenceId: params.reservationId,
    currency: campCurrency,
    description: `Règlement Forfait diffusion encadrée (Campagne ${params.campaignId})`,
    postings,
  });

  if (!tx.deduplicated) {
    if (isCrossCurrency && publisherNetMinor > 0) {
      postPublisherFxClearingLeg({
        idempotencyKey: `settle_forfait_${params.reservationId}`,
        referenceType: 'reservation',
        referenceId: params.reservationId,
        publisherUserId: params.publisherUserId,
        campaignCurrency: campCurrency,
        publisherCurrency: pubCurrency,
        publisherNetCampaignMinor: publisherNetMinor,
      });
    }
    db.prepare('UPDATE campaigns SET budget_spent_minor = budget_spent_minor + ?, updated_at = ? WHERE id = ?').run(
      params.grossSpendMinor,
      new Date().toISOString(),
      params.campaignId
    );
  }

  return { ...tx, publisherNetMinor, commissionMinor };
}

export function computeEffectiveCommissionBps(billingModel: string): {
  commissionBps: number;
  publisherNetBps: number;
  gatewayChargeBps: number;
  platformAfterChargesBps: number;
} {
  const db = getDb();
  const rows = db
    .prepare(
      "SELECT key, value FROM system_settings WHERE key IN ('gateway_charge_bps', 'split_cpv_cpm_platform_bps', 'split_cpc_cpl_platform_bps', 'split_cpa_forfait_cpd_platform_bps')"
    )
    .all() as Array<{ key: string; value: string }>;
  const map = Object.fromEntries(rows.map((r) => [r.key, r.value]));

  const gatewayChargeBps = Math.max(0, Math.min(2000, Math.round(Number(map.gateway_charge_bps ?? 300))));
  const model = String(billingModel || 'CPC').toUpperCase();

  let platformAfterChargesBps = Math.max(0, Math.min(8000, Math.round(Number(map.split_cpc_cpl_platform_bps ?? 3000))));
  if (model === 'CPV' || model === 'CPM') {
    platformAfterChargesBps = Math.max(0, Math.min(8000, Math.round(Number(map.split_cpv_cpm_platform_bps ?? 5000))));
  } else if (model === 'CPA' || model === 'FORFAIT' || model === 'CPD') {
    platformAfterChargesBps = Math.max(
      0,
      Math.min(8000, Math.round(Number(map.split_cpa_forfait_cpd_platform_bps ?? 2500)))
    );
  }

  const distributableBps = Math.max(0, 10000 - gatewayChargeBps);
  const publisherNetBps = Math.round((distributableBps * (10000 - platformAfterChargesBps)) / 10000);
  const commissionBps = Math.max(0, 10000 - publisherNetBps);

  return {
    commissionBps,
    publisherNetBps,
    gatewayChargeBps,
    platformAfterChargesBps,
  };
}

export function settleCpdDayReservation(params: {
  reservationId: string;
  dayIndex: number;
  campaignId: string;
  advertiserUserId: string;
  publisherUserId: string;
  currency: string;
  grossSpendMinor: number;
  commissionBps: number;
  isAdminSponsored?: boolean;
}) {
  if (!Number.isInteger(params.grossSpendMinor) || params.grossSpendMinor <= 0 || params.dayIndex <= 0) {
    return { transactionId: '', deduplicated: true, publisherNetMinor: 0, commissionMinor: 0 };
  }
  const db = getDb();
  const idempotencyKey = `settle_cpd_${params.reservationId}_day_${params.dayIndex}`;
  const existing = db
    .prepare('SELECT id FROM ledger_transactions WHERE idempotency_key = ?')
    .get(idempotencyKey) as { id: string } | undefined;
  if (existing) {
    return { transactionId: existing.id, deduplicated: true, publisherNetMinor: 0, commissionMinor: 0 };
  }

  const campCurrency = normalizeCurrencyCode(params.currency);
  const pubCurrency = getUserPrimaryCurrency(params.publisherUserId, campCurrency);
  const isCrossCurrency = pubCurrency !== campCurrency;
  const commissionMinor = Math.round((params.grossSpendMinor * Math.max(0, params.commissionBps)) / 10000);
  const publisherNetMinor = Math.max(0, params.grossSpendMinor - commissionMinor);
  const platWalletId = ensureUserWallet('platform', 'whatsads_platform', campCurrency);
  const pubWalletId = isCrossCurrency
    ? platWalletId
    : ensureUserWallet('publisher', params.publisherUserId, campCurrency);

  const postings: LedgerPosting[] = [];
  if (params.isAdminSponsored) {
    postings.push({ walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor });
  } else {
    const advWalletId = ensureUserWallet('advertiser', params.advertiserUserId, campCurrency);
    postings.push(
      { walletId: advWalletId, bucket: 'reserved_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor },
      { walletId: advWalletId, bucket: 'spent_minor', direction: 'CREDIT', amountMinor: params.grossSpendMinor },
      { walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor }
    );
  }

  if (publisherNetMinor > 0) {
    postings.push({
      walletId: pubWalletId,
      bucket: 'available_minor',
      direction: 'CREDIT',
      amountMinor: publisherNetMinor,
    });
  }
  if (commissionMinor > 0) {
    postings.push({
      walletId: platWalletId,
      bucket: 'commissions_minor',
      direction: 'CREDIT',
      amountMinor: commissionMinor,
    });
  }

  const tx = postDoubleEntryTransaction({
    idempotencyKey,
    txType: 'CPD_DAILY_SETTLEMENT',
    referenceType: 'reservation',
    referenceId: params.reservationId,
    currency: campCurrency,
    description: `Règlement journalier CPD Jour #${params.dayIndex} (Campagne ${params.campaignId})`,
    postings,
  });

  if (!tx.deduplicated) {
    if (isCrossCurrency && publisherNetMinor > 0) {
      postPublisherFxClearingLeg({
        idempotencyKey,
        referenceType: 'reservation',
        referenceId: params.reservationId,
        publisherUserId: params.publisherUserId,
        campaignCurrency: campCurrency,
        publisherCurrency: pubCurrency,
        publisherNetCampaignMinor: publisherNetMinor,
      });
    }
    const now = new Date().toISOString();
    db.prepare('UPDATE campaigns SET budget_spent_minor = budget_spent_minor + ?, updated_at = ? WHERE id = ?').run(
      params.grossSpendMinor,
      now,
      params.campaignId
    );
    db.prepare(
      'UPDATE reservations SET cpd_days_settled = MAX(COALESCE(cpd_days_settled, 0), ?), cpd_last_settled_at = ?, updated_at = ? WHERE id = ?'
    ).run(params.dayIndex, now, now, params.reservationId);
  }

  return { ...tx, publisherNetMinor, commissionMinor };
}

export function lockTargetedDisputeAmount(params: {
  disputeId: string;
  publisherUserId: string;
  currency: string;
  amountMinor: number;
  actorUserId: string;
}) {
  const pubWalletId = ensureUserWallet('publisher', params.publisherUserId, params.currency);
  return postDoubleEntryTransaction({
    idempotencyKey: `dispute_lock_${params.disputeId}`,
    txType: 'TARGETED_DISPUTE_LOCK',
    referenceType: 'dispute',
    referenceId: params.disputeId,
    currency: params.currency,
    description: `Cantonnement ciblé litige ${params.disputeId} (compte non gelé)`,
    createdBy: params.actorUserId,
    postings: [
      { walletId: pubWalletId, bucket: 'available_minor', direction: 'DEBIT', amountMinor: params.amountMinor },
      { walletId: pubWalletId, bucket: 'locked_dispute_minor', direction: 'CREDIT', amountMinor: params.amountMinor },
    ],
  });
}

export function resolveTargetedDispute(params: {
  disputeId: string;
  outcome: 'resolved_publisher' | 'resolved_advertiser';
  advertiserUserId: string;
  publisherUserId: string;
  currency: string;
  amountMinor: number;
  adminUserId: string;
}) {
  const pubWalletId = ensureUserWallet('publisher', params.publisherUserId, params.currency);
  const advWalletId = ensureUserWallet('advertiser', params.advertiserUserId, params.currency);

  if (params.outcome === 'resolved_publisher') {
    return postDoubleEntryTransaction({
      idempotencyKey: `dispute_release_${params.disputeId}`,
      txType: 'DISPUTE_RELEASE_TO_PUBLISHER',
      referenceType: 'dispute',
      referenceId: params.disputeId,
      currency: params.currency,
      description: `Libération cantonnement litige ${params.disputeId} en faveur éditeur`,
      createdBy: params.adminUserId,
      postings: [
        { walletId: pubWalletId, bucket: 'locked_dispute_minor', direction: 'DEBIT', amountMinor: params.amountMinor },
        { walletId: pubWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: params.amountMinor },
      ],
    });
  }

  return postDoubleEntryTransaction({
    idempotencyKey: `dispute_refund_${params.disputeId}`,
    txType: 'DISPUTE_REFUND_TO_ADVERTISER',
    referenceType: 'dispute',
    referenceId: params.disputeId,
    currency: params.currency,
    description: `Remboursement litige ${params.disputeId} vers annonceur`,
    createdBy: params.adminUserId,
    postings: [
      { walletId: pubWalletId, bucket: 'locked_dispute_minor', direction: 'DEBIT', amountMinor: params.amountMinor },
      { walletId: advWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: params.amountMinor },
    ],
  });
}

export function settleWorthDocumentedViews(params: {
  proofId: string;
  campaignId: string;
  reservationId: string;
  advertiserUserId: string;
  publisherUserId: string;
  currency: string;
  grossSpendMinor: number;
  commissionBps: number;
  isAdminSponsored?: boolean;
}) {
  if (!Number.isInteger(params.grossSpendMinor) || params.grossSpendMinor <= 0) {
    return { transactionId: '', deduplicated: true, publisherNetMinor: 0, commissionMinor: 0 };
  }

  const db = getDb();
  const existing = db
    .prepare('SELECT id FROM ledger_transactions WHERE idempotency_key = ?')
    .get(`settle_worth_${params.proofId}`) as { id: string } | undefined;
  if (existing) {
    return { transactionId: existing.id, deduplicated: true, publisherNetMinor: 0, commissionMinor: 0 };
  }

  const campCurrency = normalizeCurrencyCode(params.currency);
  const pubCurrency = getUserPrimaryCurrency(params.publisherUserId, campCurrency);
  const isCrossCurrency = pubCurrency !== campCurrency;
  const commissionMinor = Math.round((params.grossSpendMinor * Math.max(0, params.commissionBps)) / 10000);
  const publisherNetMinor = Math.max(0, params.grossSpendMinor - commissionMinor);
  const platWalletId = ensureUserWallet('platform', 'whatsads_platform', campCurrency);
  const pubWalletId = isCrossCurrency
    ? platWalletId
    : ensureUserWallet('publisher', params.publisherUserId, campCurrency);

  const postings: LedgerPosting[] = [];
  if (params.isAdminSponsored) {
    postings.push({ walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor });
  } else {
    const advWalletId = ensureUserWallet('advertiser', params.advertiserUserId, campCurrency);
    postings.push(
      { walletId: advWalletId, bucket: 'reserved_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor },
      { walletId: advWalletId, bucket: 'spent_minor', direction: 'CREDIT', amountMinor: params.grossSpendMinor },
      { walletId: platWalletId, bucket: 'spent_minor', direction: 'DEBIT', amountMinor: params.grossSpendMinor }
    );
  }

  if (publisherNetMinor > 0) {
    postings.push({
      walletId: pubWalletId,
      bucket: 'available_minor',
      direction: 'CREDIT',
      amountMinor: publisherNetMinor,
    });
  }
  if (commissionMinor > 0) {
    postings.push({
      walletId: platWalletId,
      bucket: 'commissions_minor',
      direction: 'CREDIT',
      amountMinor: commissionMinor,
    });
  }

  const tx = postDoubleEntryTransaction({
    idempotencyKey: `settle_worth_${params.proofId}`,
    txType: 'WORTH_VIEWS_PROOF_SETTLEMENT',
    referenceType: 'worth_proof',
    referenceId: params.proofId,
    currency: campCurrency,
    description: `Règlement vues documentées WhatsAds P3 (Preuve ${params.proofId})`,
    postings,
  });

  if (!tx.deduplicated) {
    if (isCrossCurrency && publisherNetMinor > 0) {
      postPublisherFxClearingLeg({
        idempotencyKey: `settle_worth_${params.proofId}`,
        referenceType: 'worth_proof',
        referenceId: params.proofId,
        publisherUserId: params.publisherUserId,
        campaignCurrency: campCurrency,
        publisherCurrency: pubCurrency,
        publisherNetCampaignMinor: publisherNetMinor,
      });
    }
    db.prepare('UPDATE campaigns SET budget_spent_minor = budget_spent_minor + ?, updated_at = ? WHERE id = ?').run(
      params.grossSpendMinor,
      new Date().toISOString(),
      params.campaignId
    );
    triggerBridgeWebhookAsync({ campaignId: params.campaignId, event: 'campaign.stats_updated' });
  }

  return { ...tx, publisherNetMinor, commissionMinor };
}

export function holdWorthReservationGains(params: {
  caseId: string;
  publisherUserId: string;
  currency: string;
  amountMinor: number;
  actorUserId?: string;
}) {
  if (!Number.isInteger(params.amountMinor) || params.amountMinor <= 0) {
    return { transactionId: '', deduplicated: true };
  }
  const campCurr = normalizeCurrencyCode(params.currency);
  const holdCurr = resolvePublisherWalletCurrencyForBucket(params.publisherUserId, campCurr, 'available_minor');
  const targetAmount =
    holdCurr === campCurr
      ? params.amountMinor
      : convertCurrencyMinor(params.amountMinor, campCurr, holdCurr, { minOneIfPositive: true });

  const pubWalletId = ensureUserWallet('publisher', params.publisherUserId, holdCurr);
  const db = getDb();
  const wallet = db.prepare('SELECT available_minor FROM wallets WHERE id = ?').get(pubWalletId) as
    | { available_minor: number }
    | undefined;
  const safeHold = Math.min(targetAmount, Number(wallet?.available_minor || 0));
  if (safeHold <= 0) {
    return { transactionId: '', deduplicated: true };
  }

  return postDoubleEntryTransaction({
    idempotencyKey: `hold_worth_${params.caseId}`,
    txType: 'WORTH_GAINS_HOLD_REQUESTED',
    referenceType: 'worth_case',
    referenceId: params.caseId,
    currency: holdCurr,
    description: `Cantonnement ciblé dossier WhatsAds ${params.caseId}`,
    createdBy: params.actorUserId ?? null,
    postings: [
      { walletId: pubWalletId, bucket: 'available_minor', direction: 'DEBIT', amountMinor: safeHold },
      { walletId: pubWalletId, bucket: 'locked_dispute_minor', direction: 'CREDIT', amountMinor: safeHold },
    ],
  });
}

export function releaseWorthReservationGains(params: {
  caseId: string;
  outcome: 'release_publisher' | 'refund_advertiser';
  advertiserUserId: string;
  publisherUserId: string;
  currency: string;
  amountMinor: number;
  actorUserId: string;
}) {
  if (!Number.isInteger(params.amountMinor) || params.amountMinor <= 0) {
    return { transactionId: '', deduplicated: true };
  }
  const campCurr = normalizeCurrencyCode(params.currency);
  const heldCurr = resolvePublisherWalletCurrencyForBucket(params.publisherUserId, campCurr, 'locked_dispute_minor');
  const targetAmount =
    heldCurr === campCurr
      ? params.amountMinor
      : convertCurrencyMinor(params.amountMinor, campCurr, heldCurr, { minOneIfPositive: true });

  const pubWalletId = ensureUserWallet('publisher', params.publisherUserId, heldCurr);
  const advWalletId = ensureUserWallet('advertiser', params.advertiserUserId, campCurr);
  const db = getDb();
  const wallet = db.prepare('SELECT locked_dispute_minor FROM wallets WHERE id = ?').get(pubWalletId) as
    | { locked_dispute_minor: number }
    | undefined;
  const safeRelease = Math.min(targetAmount, Number(wallet?.locked_dispute_minor || 0));
  if (safeRelease <= 0) {
    return { transactionId: '', deduplicated: true };
  }

  if (params.outcome === 'release_publisher') {
    return postDoubleEntryTransaction({
      idempotencyKey: `release_worth_${params.caseId}_pub`,
      txType: 'WORTH_GAINS_RELEASE_REQUESTED',
      referenceType: 'worth_case',
      referenceId: params.caseId,
      currency: heldCurr,
      description: `Libération cantonnement WhatsAds ${params.caseId} vers éditeur`,
      createdBy: params.actorUserId,
      postings: [
        { walletId: pubWalletId, bucket: 'locked_dispute_minor', direction: 'DEBIT', amountMinor: safeRelease },
        { walletId: pubWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: safeRelease },
      ],
    });
  }

  if (heldCurr === campCurr) {
    return postDoubleEntryTransaction({
      idempotencyKey: `release_worth_${params.caseId}_adv`,
      txType: 'WORTH_GAINS_REFUND_REQUESTED',
      referenceType: 'worth_case',
      referenceId: params.caseId,
      currency: campCurr,
      description: `Restitution cantonnement WhatsAds ${params.caseId} vers annonceur`,
      createdBy: params.actorUserId,
      postings: [
        { walletId: pubWalletId, bucket: 'locked_dispute_minor', direction: 'DEBIT', amountMinor: safeRelease },
        { walletId: advWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: safeRelease },
      ],
    });
  }

  const platLocalWalletId = ensureUserWallet('platform', 'whatsads_platform', heldCurr);
  const platCampWalletId = ensureUserWallet('platform', 'whatsads_platform', campCurr);
  const campRefundMinor = Math.min(
    params.amountMinor,
    convertCurrencyMinor(safeRelease, heldCurr, campCurr, { minOneIfPositive: true })
  );

  const legA = postDoubleEntryTransaction({
    idempotencyKey: `release_worth_${params.caseId}_adv_fx_pub`,
    txType: 'WORTH_GAINS_REFUND_REQUESTED',
    referenceType: 'worth_case',
    referenceId: params.caseId,
    currency: heldCurr,
    description: `Restitution cantonnement cross-devise (${heldCurr} → ${campCurr}) dossier ${params.caseId}`,
    createdBy: params.actorUserId,
    postings: [
      { walletId: pubWalletId, bucket: 'locked_dispute_minor', direction: 'DEBIT', amountMinor: safeRelease },
      { walletId: platLocalWalletId, bucket: 'spent_minor', direction: 'CREDIT', amountMinor: safeRelease },
    ],
  });

  if (!legA.deduplicated && campRefundMinor > 0) {
    return postDoubleEntryTransaction({
      idempotencyKey: `release_worth_${params.caseId}_adv_fx_camp`,
      txType: 'WORTH_GAINS_REFUND_REQUESTED',
      referenceType: 'worth_case',
      referenceId: params.caseId,
      currency: campCurr,
      description: `Restitution annonceur cross-devise dossier ${params.caseId}`,
      createdBy: params.actorUserId,
      postings: [
        { walletId: platCampWalletId, bucket: 'available_minor', direction: 'DEBIT', amountMinor: campRefundMinor },
        { walletId: advWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: campRefundMinor },
      ],
    });
  }

  return legA;
}

export function verifyLedgerIntegrity(): LedgerIntegrityReport {
  const db = getDb();
  const debits = db
    .prepare("SELECT COALESCE(SUM(amount_minor), 0) as total FROM ledger_entries WHERE direction = 'DEBIT'")
    .get() as { total: number };
  const credits = db
    .prepare("SELECT COALESCE(SUM(amount_minor), 0) as total FROM ledger_entries WHERE direction = 'CREDIT'")
    .get() as { total: number };
  const txCount = db.prepare('SELECT COUNT(*) as cnt FROM ledger_transactions').get() as { cnt: number };

  return {
    balanced: debits.total === credits.total,
    totalDebitsMinor: debits.total,
    totalCreditsMinor: credits.total,
    transactionCount: txCount.cnt,
    checkedAt: new Date().toISOString(),
  };
}

const LEDGER_BUCKET_TO_WALLET_COLUMN: Record<string, string> = {
  available_minor: 'available_minor',
  reserved_minor: 'reserved_minor',
  spent_minor: 'spent_minor',
  disputed_minor: 'disputed_minor',
  pending_minor: 'pending_minor',
  locked_dispute_minor: 'locked_dispute_minor',
  paid_minor: 'paid_minor',
  commissions_minor: 'available_minor',
  fees_minor: 'reserved_minor',
};

export function reconcileWalletsWithLedger(): {
  ledgerBalanced: boolean;
  walletsChecked: number;
  walletsCorrected: number;
  corrections: Array<{ walletId: string; ownerType: string; currency: string; changedBuckets: string[] }>;
} {
  const integrity = verifyLedgerIntegrity();
  if (!integrity.balanced) {
    return { ledgerBalanced: false, walletsChecked: 0, walletsCorrected: 0, corrections: [] };
  }

  const db = getDb();
  const wallets = db.prepare('SELECT * FROM wallets').all() as Array<Record<string, any>>;
  const entries = db.prepare('SELECT wallet_id, bucket, direction, amount_minor FROM ledger_entries').all() as Array<{
    wallet_id: string;
    bucket: string;
    direction: 'DEBIT' | 'CREDIT';
    amount_minor: number;
  }>;

  const expectedByWallet = new Map<string, Record<string, number>>();
  for (const w of wallets) {
    expectedByWallet.set(String(w.id), {
      available_minor: 0,
      reserved_minor: 0,
      spent_minor: 0,
      disputed_minor: 0,
      pending_minor: 0,
      locked_dispute_minor: 0,
      paid_minor: 0,
    });
  }

  for (const e of entries) {
    const col = LEDGER_BUCKET_TO_WALLET_COLUMN[e.bucket];
    if (!col) continue;
    const map = expectedByWallet.get(e.wallet_id);
    if (!map) continue;
    const delta = e.direction === 'CREDIT' ? Number(e.amount_minor || 0) : -Number(e.amount_minor || 0);
    map[col] = (map[col] || 0) + delta;
  }

  const now = new Date().toISOString();
  const corrections: Array<{ walletId: string; ownerType: string; currency: string; changedBuckets: string[] }> = [];

  withTransaction((database) => {
    for (const w of wallets) {
      const id = String(w.id);
      const exp = expectedByWallet.get(id)!;
      const changedBuckets: string[] = [];
      for (const col of Object.keys(exp)) {
        if (Number(w[col] || 0) !== Number(exp[col] || 0)) {
          changedBuckets.push(`${col}: ${Number(w[col] || 0)} -> ${Number(exp[col] || 0)}`);
        }
      }
      if (changedBuckets.length > 0) {
        database
          .prepare(
            `UPDATE wallets
             SET available_minor = ?, reserved_minor = ?, spent_minor = ?, disputed_minor = ?,
                 pending_minor = ?, locked_dispute_minor = ?, paid_minor = ?, updated_at = ?
             WHERE id = ?`
          )
          .run(
            exp.available_minor,
            exp.reserved_minor,
            exp.spent_minor,
            exp.disputed_minor,
            exp.pending_minor,
            exp.locked_dispute_minor,
            exp.paid_minor,
            now,
            id
          );
        corrections.push({
          walletId: id,
          ownerType: String(w.owner_type || ''),
          currency: String(w.currency || 'XOF'),
          changedBuckets,
        });
      }
    }
  });

  if (corrections.length > 0) {
    schedulePostgresTablesSync(['wallets'], 250);
  }

  return {
    ledgerBalanced: true,
    walletsChecked: wallets.length,
    walletsCorrected: corrections.length,
    corrections,
  };
}

export function getLedgerReconciliationSnapshot() {
  const db = getDb();
  const integrity = verifyLedgerIntegrity();
  const wallets = db.prepare('SELECT * FROM wallets ORDER BY owner_type ASC, currency ASC').all() as Array<Record<string, any>>;
  const entries = db.prepare('SELECT wallet_id, bucket, direction, amount_minor FROM ledger_entries').all() as Array<{
    wallet_id: string;
    bucket: string;
    direction: 'DEBIT' | 'CREDIT';
    amount_minor: number;
  }>;

  const expectedByWallet = new Map<string, Record<string, number>>();
  for (const w of wallets) {
    expectedByWallet.set(String(w.id), {
      available_minor: 0,
      reserved_minor: 0,
      spent_minor: 0,
      disputed_minor: 0,
      pending_minor: 0,
      locked_dispute_minor: 0,
      paid_minor: 0,
    });
  }
  for (const e of entries) {
    const col = LEDGER_BUCKET_TO_WALLET_COLUMN[e.bucket];
    if (!col) continue;
    const map = expectedByWallet.get(e.wallet_id);
    if (!map) continue;
    const delta = e.direction === 'CREDIT' ? Number(e.amount_minor || 0) : -Number(e.amount_minor || 0);
    map[col] = (map[col] || 0) + delta;
  }

  let driftedWalletsCount = 0;
  for (const w of wallets) {
    const exp = expectedByWallet.get(String(w.id))!;
    const drifted = Object.keys(exp).some((col) => Number(w[col] || 0) !== Number(exp[col] || 0));
    if (drifted) driftedWalletsCount += 1;
  }

  const platformWallets = wallets
    .filter((w) => w.owner_type === 'platform')
    .map((w) => ({
      id: String(w.id),
      currency: String(w.currency || 'XOF'),
      commissionsAvailableMinor: Number(w.available_minor || 0),
      feesReservedMinor: Number(w.reserved_minor || 0),
      clearingSpentMinor: Number(w.spent_minor || 0),
    }));

  const userWalletsSummary = wallets
    .filter((w) => w.owner_type !== 'platform')
    .reduce(
      (acc, w) => {
        if (w.owner_type === 'advertiser') {
          acc.advertiserAvailableMinor += Number(w.available_minor || 0);
          acc.advertiserReservedMinor += Number(w.reserved_minor || 0);
          acc.advertiserSpentMinor += Number(w.spent_minor || 0);
        } else if (w.owner_type === 'publisher') {
          acc.publisherAvailableMinor += Number(w.available_minor || 0);
          acc.publisherPendingMinor += Number(w.pending_minor || 0);
          acc.publisherReservedWithdrawalMinor += Number(w.reserved_minor || 0);
          acc.publisherLockedDisputeMinor += Number(w.locked_dispute_minor || 0);
          acc.publisherPaidMinor += Number(w.paid_minor || 0);
        }
        return acc;
      },
      {
        advertiserAvailableMinor: 0,
        advertiserReservedMinor: 0,
        advertiserSpentMinor: 0,
        publisherAvailableMinor: 0,
        publisherPendingMinor: 0,
        publisherReservedWithdrawalMinor: 0,
        publisherLockedDisputeMinor: 0,
        publisherPaidMinor: 0,
      }
    );

  const recentLedgerEntries = db
    .prepare(`
      SELECT le.id, le.transaction_id, lt.tx_type, lt.reference_type, lt.reference_id, lt.currency,
             lt.description, le.wallet_id, w.owner_type, w.owner_id, u.full_name as owner_name, u.email as owner_email,
             le.bucket, le.direction, le.amount_minor, le.created_at
      FROM ledger_entries le
      JOIN ledger_transactions lt ON lt.id = le.transaction_id
      LEFT JOIN wallets w ON w.id = le.wallet_id
      LEFT JOIN users u ON u.id = w.owner_id
      ORDER BY le.created_at DESC, le.id DESC
      LIMIT 40
    `)
    .all() as Array<Record<string, any>>;

  return {
    integrity,
    walletSyncBalanced: integrity.balanced && driftedWalletsCount === 0,
    driftedWalletsCount,
    walletsCount: wallets.length,
    platformWallets,
    userWalletsSummary,
    recentLedgerEntries: recentLedgerEntries.map((r) => ({
      id: String(r.id),
      transactionId: String(r.transaction_id),
      txType: String(r.tx_type),
      referenceType: String(r.reference_type || ''),
      referenceId: String(r.reference_id || ''),
      currency: String(r.currency || 'XOF'),
      description: String(r.description || ''),
      walletId: String(r.wallet_id),
      ownerType: String(r.owner_type || ''),
      ownerName: r.owner_type === 'platform' ? 'WhatsAds Plateforme' : String(r.owner_name || r.owner_id || ''),
      ownerEmail: r.owner_email ? String(r.owner_email) : '',
      bucket: String(r.bucket),
      direction: String(r.direction) as 'DEBIT' | 'CREDIT',
      amountMinor: Number(r.amount_minor || 0),
      createdAt: String(r.created_at || ''),
    })),
  };
}

export function clawbackPublisherRewardMinor(params: {
  protectionId: string;
  publisherUserId: string;
  advertiserUserId?: string | null;
  currency: string;
  amountMinor: number;
  actorUserId?: string | null;
  reason: string;
}): { transactionId: string; deduplicated: boolean; recoveredMinor: number } {
  const requested = Math.round(Number(params.amountMinor || 0));
  if (!Number.isInteger(requested) || requested <= 0) {
    return { transactionId: '', deduplicated: true, recoveredMinor: 0 };
  }

  const db = getDb();
  const existing = db
    .prepare('SELECT id FROM ledger_transactions WHERE idempotency_key = ?')
    .get(`yt_clawback_${params.protectionId}`) as { id: string } | undefined;
  if (existing) {
    return { transactionId: existing.id, deduplicated: true, recoveredMinor: 0 };
  }

  const campCurr = normalizeCurrencyCode(params.currency);
  const heldCurr = resolvePublisherWalletCurrencyForBucket(params.publisherUserId, campCurr, 'available_minor');
  const requestedInHeldCurr =
    heldCurr === campCurr
      ? requested
      : convertCurrencyMinor(requested, campCurr, heldCurr, { minOneIfPositive: true });

  const pubWalletId = ensureUserWallet('publisher', params.publisherUserId, heldCurr);
  const wallet = db
    .prepare('SELECT available_minor, pending_minor FROM wallets WHERE id = ?')
    .get(pubWalletId) as { available_minor: number; pending_minor: number } | undefined;

  const avail = Math.max(0, Number(wallet?.available_minor || 0));
  const pending = Math.max(0, Number(wallet?.pending_minor || 0));
  const fromAvail = Math.min(requestedInHeldCurr, avail);
  const fromPending = Math.min(requestedInHeldCurr - fromAvail, pending);
  const recoveredMinor = fromAvail + fromPending;
  if (recoveredMinor <= 0) {
    return { transactionId: '', deduplicated: true, recoveredMinor: 0 };
  }

  if (heldCurr === campCurr) {
    const targetWalletId = params.advertiserUserId
      ? ensureUserWallet('advertiser', params.advertiserUserId, campCurr)
      : ensureUserWallet('platform', 'whatsads_platform', campCurr);

    const postings: LedgerPosting[] = [];
    if (fromAvail > 0) {
      postings.push({ walletId: pubWalletId, bucket: 'available_minor', direction: 'DEBIT', amountMinor: fromAvail });
    }
    if (fromPending > 0) {
      postings.push({ walletId: pubWalletId, bucket: 'pending_minor', direction: 'DEBIT', amountMinor: fromPending });
    }
    postings.push({
      walletId: targetWalletId,
      bucket: params.advertiserUserId ? 'available_minor' : 'commissions_minor',
      direction: 'CREDIT',
      amountMinor: recoveredMinor,
    });

    const tx = postDoubleEntryTransaction({
      idempotencyKey: `yt_clawback_${params.protectionId}`,
      txType: 'YOUTUBE_UNSUBSCRIBE_CLAWBACK',
      referenceType: 'youtube_action_protection',
      referenceId: params.protectionId,
      currency: campCurr,
      description: params.reason,
      createdBy: params.actorUserId ?? null,
      postings,
    });

    return { ...tx, recoveredMinor };
  }

  const platLocalWalletId = ensureUserWallet('platform', 'whatsads_platform', heldCurr);
  const postingsLocal: LedgerPosting[] = [];
  if (fromAvail > 0) {
    postingsLocal.push({ walletId: pubWalletId, bucket: 'available_minor', direction: 'DEBIT', amountMinor: fromAvail });
  }
  if (fromPending > 0) {
    postingsLocal.push({ walletId: pubWalletId, bucket: 'pending_minor', direction: 'DEBIT', amountMinor: fromPending });
  }
  postingsLocal.push({ walletId: platLocalWalletId, bucket: 'spent_minor', direction: 'CREDIT', amountMinor: recoveredMinor });

  const txLocal = postDoubleEntryTransaction({
    idempotencyKey: `yt_clawback_${params.protectionId}`,
    txType: 'YOUTUBE_UNSUBSCRIBE_CLAWBACK',
    referenceType: 'youtube_action_protection',
    referenceId: params.protectionId,
    currency: heldCurr,
    description: params.reason,
    createdBy: params.actorUserId ?? null,
    postings: postingsLocal,
  });

  const recoveredCampMinor = Math.min(
    requested,
    convertCurrencyMinor(recoveredMinor, heldCurr, campCurr, { minOneIfPositive: true })
  );
  if (!txLocal.deduplicated && params.advertiserUserId && recoveredCampMinor > 0) {
    const platCampWalletId = ensureUserWallet('platform', 'whatsads_platform', campCurr);
    const advCampWalletId = ensureUserWallet('advertiser', params.advertiserUserId, campCurr);
    postDoubleEntryTransaction({
      idempotencyKey: `yt_clawback_${params.protectionId}_camp`,
      txType: 'YOUTUBE_UNSUBSCRIBE_CLAWBACK',
      referenceType: 'youtube_action_protection',
      referenceId: params.protectionId,
      currency: campCurr,
      description: `${params.reason} (compensation annonceur ${campCurr})`,
      createdBy: params.actorUserId ?? null,
      postings: [
        { walletId: platCampWalletId, bucket: 'available_minor', direction: 'DEBIT', amountMinor: recoveredCampMinor },
        { walletId: advCampWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: recoveredCampMinor },
      ],
    });
  }

  return { ...txLocal, recoveredMinor: recoveredCampMinor };
}

export interface CampaignEscrowBreakdown {
  campaignId: string;
  title: string;
  advertiserUserId: string;
  status: string;
  currency: string;
  billingModel: string;
  isAdminSponsored: boolean;
  hasEscrowReservation: boolean;
  budgetTotalMinor: number;
  budgetSpentMinor: number;
  alreadyReleasedMinor: number;
  theoreticalRemainingMinor: number;
  advWalletReservedMinor: number;
  escrowRemainingMinor: number;
  lockedCommitmentMinor: number;
  releasableNowMinor: number;
  acceptedOrPublishedCount: number;
  openWorthCasesCount: number;
  pendingViewsReservationsCount: number;
  proposedReservationsCount: number;
  reservationsLockedCaps: Record<string, number>;
  releaseTxCount: number;
}

export function getCampaignReleasedEscrowMinor(campaignId: string): number {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT COALESCE(SUM(le.amount_minor), 0) as released_minor
      FROM ledger_transactions lt
      JOIN ledger_entries le ON le.transaction_id = lt.id
      WHERE lt.tx_type = 'CAMPAIGN_ESCROW_RELEASE'
        AND lt.reference_type = 'campaign'
        AND lt.reference_id = ?
        AND le.bucket = 'reserved_minor'
        AND le.direction = 'DEBIT'
    `)
    .get(campaignId) as { released_minor: number } | undefined;
  return Math.max(0, Number(row?.released_minor || 0));
}

export function getCampaignEscrowBreakdown(campaignId: string): CampaignEscrowBreakdown | null {
  const db = getDb();
  const camp = db
    .prepare(`
      SELECT id, title, advertiser_user_id, status, billing_model, currency,
             budget_total_minor, budget_spent_minor, unit_price_minor,
             COALESCE(is_admin_sponsored, 0) as is_admin_sponsored
      FROM campaigns
      WHERE id = ?
      LIMIT 1
    `)
    .get(campaignId) as
    | {
        id: string;
        title: string;
        advertiser_user_id: string;
        status: string;
        billing_model: string;
        currency: string;
        budget_total_minor: number;
        budget_spent_minor: number;
        unit_price_minor: number;
        is_admin_sponsored: number;
      }
    | undefined;

  if (!camp) return null;

  const currency = normalizeCurrencyCode(camp.currency || 'XOF');
  const billingUpper = String(camp.billing_model || 'CPC').toUpperCase();
  const isAdminSponsored = Number(camp.is_admin_sponsored || 0) === 1;
  const budgetTotalMinor = Math.max(0, Number(camp.budget_total_minor || 0));
  const budgetSpentMinor = Math.max(0, Number(camp.budget_spent_minor || 0));
  const unitPrice = Math.max(0, Number(camp.unit_price_minor || 0));

  const hasReserveTxRow = db
    .prepare('SELECT 1 as ok FROM ledger_transactions WHERE idempotency_key = ? LIMIT 1')
    .get(`reserve_campaign_${campaignId}`) as { ok: number } | undefined;
  const hasEscrowReservation = Boolean(hasReserveTxRow) || (camp.status !== 'draft' && !isAdminSponsored && budgetTotalMinor > 0);

  const releaseMetaRow = db
    .prepare(`
      SELECT COUNT(DISTINCT lt.id) as tx_count,
             COALESCE(SUM(le.amount_minor), 0) as released_minor
      FROM ledger_transactions lt
      JOIN ledger_entries le ON le.transaction_id = lt.id
      WHERE lt.tx_type = 'CAMPAIGN_ESCROW_RELEASE'
        AND lt.reference_type = 'campaign'
        AND lt.reference_id = ?
        AND le.bucket = 'reserved_minor'
        AND le.direction = 'DEBIT'
    `)
    .get(campaignId) as { tx_count: number; released_minor: number } | undefined;

  const alreadyReleasedMinor = Math.max(0, Number(releaseMetaRow?.released_minor || 0));
  const releaseTxCount = Math.max(0, Number(releaseMetaRow?.tx_count || 0));

  const advWalletId = ensureUserWallet('advertiser', camp.advertiser_user_id, currency);
  const advWalletRow = db
    .prepare('SELECT reserved_minor FROM wallets WHERE id = ?')
    .get(advWalletId) as { reserved_minor: number } | undefined;
  const advWalletReservedMinor = Math.max(0, Number(advWalletRow?.reserved_minor || 0));

  const isUnfundedDraft = camp.status === 'draft' && !hasReserveTxRow && budgetSpentMinor === 0;
  const theoreticalRemainingMinor =
    isAdminSponsored || isUnfundedDraft
      ? 0
      : Math.max(0, budgetTotalMinor - budgetSpentMinor - alreadyReleasedMinor);
  const escrowRemainingMinor =
    isAdminSponsored || isUnfundedDraft ? 0 : Math.min(theoreticalRemainingMinor, advWalletReservedMinor);

  const resRows = db
    .prepare(`
      SELECT id, publisher_id, status, allocated_budget_minor,
             COALESCE(reported_views, 0) as reported_views,
             COALESCE(verified_views, 0) as verified_views,
             views_verification_status
      FROM reservations
      WHERE campaign_id = ?
    `)
    .all(campaignId) as Array<{
    id: string;
    publisher_id: string;
    status: string;
    allocated_budget_minor: number;
    reported_views: number;
    verified_views: number;
    views_verification_status: string | null;
  }>;

  const worthSettledRows = db
    .prepare(`
      SELECT wp.reservation_id, COALESCE(SUM(wd.gross_settlement_minor), 0) as settled_minor
      FROM worth_decisions wd
      JOIN worth_proofs wp ON wp.id = wd.proof_id
      WHERE wp.campaign_id = ? AND wd.decision_code IN ('A', 'B') AND wp.reservation_id IS NOT NULL
      GROUP BY wp.reservation_id
    `)
    .all(campaignId) as Array<{ reservation_id: string; settled_minor: number }>;
  const worthSettledByRes = new Map(worthSettledRows.map((r) => [r.reservation_id, Number(r.settled_minor || 0)]));

  const trackSettledRows = db
    .prepare(`
      SELECT publisher_id, COALESCE(SUM(payout_minor + commission_minor), 0) as settled_minor
      FROM tracking_events
      WHERE campaign_id = ? AND status = 'validated' AND publisher_id IS NOT NULL
      GROUP BY publisher_id
    `)
    .all(campaignId) as Array<{ publisher_id: string; settled_minor: number }>;
  const trackSettledByPub = new Map(trackSettledRows.map((r) => [r.publisher_id, Number(r.settled_minor || 0)]));

  const forfaitCpdRows = db
    .prepare(`
      SELECT lt.reference_id as reservation_id, COALESCE(SUM(le.amount_minor), 0) as settled_minor
      FROM ledger_transactions lt
      JOIN ledger_entries le ON le.transaction_id = lt.id
      WHERE lt.tx_type IN ('FORFAIT_RESERVATION_SETTLEMENT', 'CPD_DAILY_SETTLEMENT')
        AND lt.reference_type = 'reservation'
        AND lt.reference_id IN (SELECT id FROM reservations WHERE campaign_id = ?)
        AND le.wallet_id = ?
        AND le.bucket = 'spent_minor'
        AND le.direction = 'CREDIT'
      GROUP BY lt.reference_id
    `)
    .all(campaignId, advWalletId) as Array<{ reservation_id: string; settled_minor: number }>;
  const forfaitCpdByRes = new Map(forfaitCpdRows.map((r) => [r.reservation_id, Number(r.settled_minor || 0)]));

  const openCaseRows = db
    .prepare(`
      SELECT wc.id, wc.held_amount_minor, wp.reservation_id, wp.decision_code,
             COALESCE(wp.declared_views_count, 0) as declared_views_count,
             COALESCE(wd.gross_settlement_minor, 0) as gross_settlement_minor
      FROM worth_cases wc
      LEFT JOIN worth_proofs wp ON wp.id = wc.proof_id
      LEFT JOIN worth_decisions wd ON wd.proof_id = wp.id
      WHERE wc.campaign_id = ? AND wc.status IN ('open', 'investigating', 'appealed')
    `)
    .all(campaignId) as Array<{
    id: string;
    held_amount_minor: number;
    reservation_id: string | null;
    decision_code: string | null;
    declared_views_count: number;
    gross_settlement_minor: number;
  }>;

  const isViewBilling = billingUpper === 'CPV' || billingUpper === 'CPM';
  const computeViewsExposure = (viewsCount: number): number => {
    if (!isViewBilling || viewsCount <= 0 || unitPrice <= 0) return 0;
    return billingUpper === 'CPV'
      ? Math.round(viewsCount * unitPrice)
      : Math.round((viewsCount * unitPrice) / 1000);
  };

  const openCaseUnpaidByRes = new Map<string, number>();
  let openCaseWithoutResExposure = 0;
  for (const wc of openCaseRows) {
    // Only C/D cases with 0 prior gross settlement will draw from advertiser reserved_minor if later approved
    const unpaidCaseExposure =
      Number(wc.gross_settlement_minor || 0) === 0
        ? Math.max(
            computeViewsExposure(Number(wc.declared_views_count || 0)),
            Number(wc.held_amount_minor || 0)
          )
        : 0;
    if (wc.reservation_id) {
      openCaseUnpaidByRes.set(
        wc.reservation_id,
        (openCaseUnpaidByRes.get(wc.reservation_id) || 0) + unpaidCaseExposure
      );
    } else {
      openCaseWithoutResExposure += unpaidCaseExposure;
    }
  }

  let acceptedOrPublishedCount = 0;
  let pendingViewsReservationsCount = 0;
  let proposedReservationsCount = 0;
  let rawCommittedMinor = openCaseWithoutResExposure;
  const reservationsLockedCaps: Record<string, number> = {};

  for (const r of resRows) {
    if (r.status === 'proposed') {
      proposedReservationsCount += 1;
      continue;
    }

    const alreadyAuditedViews = ['verified', 'rejected', 'worth_p3_verified', 'whatsads_tiktok_p3_verified'].includes(
      String(r.views_verification_status || '')
    );
    const unverifiedDelta =
      isViewBilling &&
      escrowRemainingMinor > 0 &&
      !['rejected', 'cancelled'].includes(r.status) &&
      !alreadyAuditedViews &&
      Number(r.reported_views || 0) > Number(r.verified_views || 0)
        ? Number(r.reported_views || 0) - Number(r.verified_views || 0)
        : 0;
    const unverifiedViewsExposure = computeViewsExposure(unverifiedDelta);
    if (unverifiedDelta > 0) {
      pendingViewsReservationsCount += 1;
    }
    const openCaseResExposure = openCaseUnpaidByRes.get(r.id) || 0;

    if (['accepted', 'published_declared', 'disputed'].includes(r.status)) {
      acceptedOrPublishedCount += 1;
      const settledOnRes =
        (worthSettledByRes.get(r.id) || 0) +
        (trackSettledByPub.get(r.publisher_id) || 0) +
        (forfaitCpdByRes.get(r.id) || 0);
      const allocated = Math.max(0, Number(r.allocated_budget_minor || 0));
      const baseRemainingAlloc =
        allocated > 0 ? Math.max(0, allocated - settledOnRes) : theoreticalRemainingMinor;
      const capForRes = Math.min(
        theoreticalRemainingMinor,
        Math.max(baseRemainingAlloc, unverifiedViewsExposure, openCaseResExposure)
      );
      reservationsLockedCaps[r.id] = capForRes;
      rawCommittedMinor += capForRes;
    } else if (r.status === 'completed') {
      const postCompletionExposure = Math.min(
        theoreticalRemainingMinor,
        Math.max(unverifiedViewsExposure, openCaseResExposure)
      );
      if (postCompletionExposure > 0) {
        reservationsLockedCaps[r.id] = postCompletionExposure;
        rawCommittedMinor += postCompletionExposure;
      }
    }
  }

  const lockedCommitmentMinor = isAdminSponsored
    ? 0
    : Math.min(escrowRemainingMinor, rawCommittedMinor);
  const releasableNowMinor = isAdminSponsored
    ? 0
    : Math.max(0, escrowRemainingMinor - lockedCommitmentMinor);

  return {
    campaignId: camp.id,
    title: camp.title,
    advertiserUserId: camp.advertiser_user_id,
    status: camp.status,
    currency,
    billingModel: billingUpper,
    isAdminSponsored,
    hasEscrowReservation,
    budgetTotalMinor,
    budgetSpentMinor,
    alreadyReleasedMinor,
    theoreticalRemainingMinor,
    advWalletReservedMinor,
    escrowRemainingMinor,
    lockedCommitmentMinor,
    releasableNowMinor,
    acceptedOrPublishedCount,
    openWorthCasesCount: openCaseRows.length,
    pendingViewsReservationsCount,
    proposedReservationsCount,
    reservationsLockedCaps,
    releaseTxCount,
  };
}

export function releaseCampaignUnusedEscrow(params: {
  advertiserUserId: string;
  campaignId: string;
  currency: string;
  amountMinor: number;
  seq: number;
  actorUserId?: string | null;
  reason: string;
}) {
  if (!Number.isInteger(params.amountMinor) || params.amountMinor <= 0) {
    return { transactionId: '', deduplicated: true, releasedMinor: 0 };
  }
  const currency = normalizeCurrencyCode(params.currency || 'XOF');
  const advWalletId = ensureUserWallet('advertiser', params.advertiserUserId, currency);
  const db = getDb();
  const wallet = db.prepare('SELECT reserved_minor FROM wallets WHERE id = ?').get(advWalletId) as
    | { reserved_minor: number }
    | undefined;
  const safeAmount = Math.min(params.amountMinor, Math.max(0, Number(wallet?.reserved_minor || 0)));
  if (safeAmount <= 0) {
    return { transactionId: '', deduplicated: true, releasedMinor: 0 };
  }

  const tx = postDoubleEntryTransaction({
    idempotencyKey: `release_campaign_${params.campaignId}_seq_${Math.max(1, params.seq)}`,
    txType: 'CAMPAIGN_ESCROW_RELEASE',
    referenceType: 'campaign',
    referenceId: params.campaignId,
    currency,
    description: params.reason,
    createdBy: params.actorUserId ?? params.advertiserUserId,
    postings: [
      { walletId: advWalletId, bucket: 'reserved_minor', direction: 'DEBIT', amountMinor: safeAmount },
      { walletId: advWalletId, bucket: 'available_minor', direction: 'CREDIT', amountMinor: safeAmount },
    ],
  });

  return { ...tx, releasedMinor: tx.deduplicated ? 0 : safeAmount };
}

